import {
  CAPABILITY_DIMENSIONS,
  CAPABILITY_DIMENSION_LABELS,
  type ValidatedRegistries,
} from "@/schemas";
import type { DecisionResult, MultiWorkloadSummary } from "@/engine";

function fmtCny(n: number): string {
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
}

export interface GatewayRoutingPolicy {
  schema_version: string;
  generated_at: string;
  project_architecture: string;
  workloads: Array<{
    workload_id: string;
    workload_name: string;
    deployment_mode: string;
    data_residency_policy: {
      strict_data_residency: boolean;
      allow_external_overflow: boolean;
      pii_redaction_required: boolean;
    };
    primary_route: {
      model_id: string;
      display_name: string;
      provider: string;
      target: "private_ascend_cluster" | "external_maas_api";
      traffic_weight_pct: number;
      ascend_spec: {
        primary_sku: string;
        partner_sku: string | null;
        form_factor: string;
        recommended_cards: number;
        pd_mode: string;
        dist_kv_cache: boolean;
      } | null;
    };
    overflow_route: {
      model_id: string;
      display_name: string;
      provider: string;
      trigger_condition: string;
      traffic_weight_pct: number;
    } | null;
    failover_route: {
      model_id: string;
      display_name: string;
      provider: string;
      timeout_ms: number;
      retry_on_status: number[];
    } | null;
    cascade_downgrade_candidate: {
      model_id: string;
      display_name: string;
      validation_rule: string;
    } | null;
  }>;
}

/**
 * 生成结构化 AI 网关路由策略 JSON（PRD 模块 C - P1）。
 */
export function buildRoutingPolicyJson(
  summary: MultiWorkloadSummary,
): GatewayRoutingPolicy {
  return {
    schema_version: "1.0.0",
    generated_at: new Date().toISOString().slice(0, 10),
    project_architecture: summary.combined_architecture_label,
    workloads: summary.results
      .filter((r) => r.primary !== null && r.deployment !== null)
      .map((res) => {
        const primary = res.primary!;
        const dep = res.deployment!;
        const isPrivatePrimary =
          dep.mode === "pure_private" || dep.mode === "hybrid_elastic";
        const activePrimary = isPrivatePrimary
          ? (dep.primary_private_candidate ?? primary)
          : (dep.overflow_maas_candidate ?? primary);
        const lowCostAlt = res.pareto_alternatives.find(
          (p) => p.role === "low_cost",
        );

        return {
          workload_id: res.workload.id,
          workload_name: res.workload.name,
          deployment_mode: dep.mode,
          data_residency_policy: {
            strict_data_residency: res.workload.constraints.strict_data_residency,
            allow_external_overflow:
              !res.workload.constraints.strict_data_residency &&
              dep.mode !== "pure_private",
            pii_redaction_required:
              !res.workload.constraints.strict_data_residency,
          },
          primary_route: {
            model_id: activePrimary.model.model_id,
            display_name: activePrimary.model.display_name,
            provider: activePrimary.model.provider,
            target: activePrimary.model.is_open_weight
              ? "private_ascend_cluster"
              : "external_maas_api",
            traffic_weight_pct: isPrivatePrimary
              ? dep.baseline_ratio_pct
              : 100,
            ascend_spec: activePrimary.ascend_sizing
              ? {
                  primary_sku: activePrimary.ascend_sizing.primary_sku.chip_id,
                  partner_sku:
                    activePrimary.ascend_sizing.partner_sku?.chip_id ?? null,
                  form_factor: activePrimary.ascend_sizing.form_factor,
                  recommended_cards:
                    activePrimary.ascend_sizing.recommended_cards,
                  pd_mode: activePrimary.ascend_sizing.pd_mode,
                  dist_kv_cache: activePrimary.ascend_sizing.dist_kv_enabled,
                }
              : null,
          },
          overflow_route:
            dep.mode === "hybrid_elastic" && dep.overflow_maas_candidate
              ? {
                  model_id: dep.overflow_maas_candidate.model.model_id,
                  display_name: dep.overflow_maas_candidate.model.display_name,
                  provider: dep.overflow_maas_candidate.model.provider,
                  trigger_condition:
                    "private_cluster_concurrency_pct > 85 && payload_sensitivity != 'confidential'",
                  traffic_weight_pct: dep.overflow_ratio_pct,
                }
              : null,
          failover_route: dep.failover_candidate
            ? {
                model_id: dep.failover_candidate.model.model_id,
                display_name: dep.failover_candidate.model.display_name,
                provider: dep.failover_candidate.model.provider,
                timeout_ms: res.workload.traffic.ttft_limit_ms ?? 5000,
                retry_on_status: [429, 502, 503, 504],
              }
            : null,
          cascade_downgrade_candidate: lowCostAlt
            ? {
                model_id: lowCostAlt.candidate.model.model_id,
                display_name: lowCostAlt.candidate.model.display_name,
                validation_rule:
                  "50-100 golden samples blind eval pass_rate >= 95% of primary",
              }
            : null,
        };
      }),
  };
}

function renderSingleWorkloadMarkdown(
  res: DecisionResult,
  index: number,
  total: number,
): string {
  const prefix = total > 1 ? `## 环节 ${index + 1}：${res.workload.name}` : `## 1. 业务场景与输入摘要`;
  const lines: string[] = [];

  lines.push(prefix);
  lines.push("");
  lines.push(`- **场景负载**：${res.workload.name}`);
  lines.push(
    `- **业务规模**：${res.traffic.effective_volume.toLocaleString("zh-CN")} / 日（折合月总流量约 **${res.traffic.monthly_millions_tokens.toFixed(1)}M Tokens**，峰值 QPS 约 **${res.traffic.peak_qps.toFixed(2)}**，峰值并发 **${res.traffic.estimated_peak_concurrency} 路**${res.traffic.is_concurrency_overridden ? "（手工指定）" : "（场景建议）"}）`,
  );
  lines.push(
    `- **时延 SLA 目标**：TTFT ${res.workload.traffic.ttft_limit_ms ? `≤ ${res.workload.traffic.ttft_limit_ms}ms` : "不限"} ｜ TPOT ${res.workload.traffic.tpot_limit_ms ? `≤ ${res.workload.traffic.tpot_limit_ms}ms/tok` : "不限"} ｜ TTOT ${res.workload.traffic.ttot_limit_ms ? `≤ ${(res.workload.traffic.ttot_limit_ms / 1000).toFixed(1)}s` : "不限"}`,
  );
  lines.push(
    `- **核心约束**：数据严格不出域=${res.workload.constraints.strict_data_residency ? "开启" : "关闭"} ｜ 信创国产算力=${res.workload.constraints.domestic_chip_required ? "要求" : "不限"} ｜ 上下文≥${res.workload.constraints.required_context_k}K ｜ 原生视觉=${res.workload.constraints.require_vision ? "必须" : "不限"} ｜ 策略偏好 α=${res.workload.alpha.toFixed(2)}`,
  );
  for (const note of res.traffic.estimation_notes) {
    lines.push(`- **估算口径**：${note}`);
  }
  lines.push("");

  if (!res.primary || !res.deployment || !res.explanation) {
    lines.push("> 当前硬约束条件下无合格模型，建议放宽约束后重新评估。");
    for (const tip of res.empty_pool_suggestions) {
      lines.push(`- ${tip}`);
    }
    lines.push("");
    return lines.join("\n");
  }

  const primary = res.primary;
  const dep = res.deployment;
  const exp = res.explanation;

  lines.push("### 主推模型与部署方案");
  lines.push("");
  lines.push("| 指标项 | 推荐结果 |");
  lines.push("| :--- | :--- |");
  lines.push(`| 主推模型 | **${primary.model.display_name}**（${primary.model.provider}） |`);
  lines.push(`| 部署形态 | **${dep.mode_label}**（基线 ${dep.baseline_ratio_pct}% / 峰值溢出 ${dep.overflow_ratio_pct}%） |`);
  lines.push(
    `| 综合匹配分 | **${primary.final_score.toFixed(1)} / 100**（能力 ${primary.capability_score.toFixed(1)} · 成本 ${primary.cost_score.toFixed(1)} · 速度 ${primary.speed_score.toFixed(1)}） |`,
  );
  lines.push(
    `| 预估月度成本 | **${fmtCny(dep.estimated_monthly_cost_range_cny[0])} – ${fmtCny(dep.estimated_monthly_cost_range_cny[1])}**（基准 ${fmtCny(dep.estimated_monthly_cost_cny)}，经验估算口径） |`,
  );
  lines.push(
    `| 数据来源与鲜度 | ${primary.model.benchmark_sources.map((s) => s.name).join(" / ")}（快照日期 ${primary.model.data_updated_at}） |`,
  );
  lines.push("");

  // 6 维能力明细（含 null 明示）
  lines.push("### 6 维能力评测明细");
  lines.push("");
  lines.push("| 能力维度 | 业务权重 | 有效归一化权重 | 公开标准分 |");
  lines.push("| :--- | :--- | :--- | :--- |");
  for (const dim of CAPABILITY_DIMENSIONS) {
    const score = primary.model.benchmarks[dim];
    lines.push(
      `| ${CAPABILITY_DIMENSION_LABELS[dim]} | ${Math.round(res.workload.capability_weights[dim] * 100)}% | ${Math.round(primary.effective_weights[dim] * 100)}% | ${score === null ? "暂无公开评测（权重已重分配）" : `${score} 分`} |`,
    );
  }
  lines.push("");

  // 昇腾算力拆解（如涉及私有化）
  const privSizing =
    dep.primary_private_candidate?.ascend_sizing ?? primary.ascend_sizing;
  if (privSizing && dep.mode !== "pure_maas") {
    lines.push("### 国产化昇腾算力与加速增益拆解");
    lines.push("");
    const skuTitle = privSizing.partner_sku
      ? `${privSizing.primary_sku.display_name} + ${privSizing.partner_sku.display_name}（异构 1:1 黄金配比）`
      : privSizing.primary_sku.display_name;
    lines.push(`- **推荐芯片与显存**：${skuTitle}`);
    lines.push(`- **部署形态**：${privSizing.form_factor_label}`);
    lines.push(
      `- **推荐卡数与显存**：共 **${privSizing.recommended_cards} 卡**（${privSizing.recommended_nodes} 节点；${privSizing.pd_mode !== "disabled" ? `Prefill ${privSizing.prefill_cards} 卡 : Decode ${privSizing.decode_cards} 卡，严格 1:1` : "单机/集群混部"}），预估最低显存 **${privSizing.estimated_min_vram_gb} GB**（权重 ${privSizing.model_weights_vram_gb} GB + 并发 KV ${privSizing.kv_cache_vram_gb} GB，量化 ${privSizing.quantization}）`,
    );
    lines.push(
      `- **吞吐加速倍率**：通信效率 ${privSizing.comm_efficiency_factor} × PD 1:1 增益 ${privSizing.pd_gain_factor} × 分布式 KV 增益 ${privSizing.dist_kv_gain_factor} = **${privSizing.total_acceleration_multiplier}×**（集群有效吞吐约 **${privSizing.cluster_effective_tps.toFixed(0)} tok/s**）`,
    );
    lines.push(
      `- **TTFT 时延优化**：原始 ${privSizing.raw_ttft_ms}ms → 优化后 **${privSizing.optimized_ttft_ms}ms**（降幅 ${privSizing.ttft_reduction_pct.toFixed(1)}%）`,
    );
    if (privSizing.pd_small_traffic_warning) {
      lines.push(`- **架构提示**：⚠️ ${privSizing.pd_small_traffic_warning}`);
    }
    lines.push(`- **估算口径声明**：${privSizing.estimation_disclaimer}`);
    lines.push("");
  }

  // 帕累托备选对比
  if (res.pareto_alternatives.length > 0) {
    lines.push("### 帕累托备选方案对比");
    lines.push("");
    lines.push("| 定位 | 模型型号 | 综合分 | 能力分 | 预估月成本 | 对比主推差异 |");
    lines.push("| :--- | :--- | :--- | :--- | :--- | :--- |");
    lines.push(
      `| **主推方案** | ${primary.model.display_name} | ${primary.final_score.toFixed(1)} | ${primary.capability_score.toFixed(1)} | ${fmtCny(primary.monthly_cost_cny)} | 基准方案 |`,
    );
    for (const alt of res.pareto_alternatives) {
      lines.push(
        `| ${alt.label} | ${alt.candidate.model.display_name} | ${alt.candidate.final_score.toFixed(1)} | ${alt.candidate.capability_score.toFixed(1)} | ${fmtCny(alt.candidate.monthly_cost_cny)} | ${alt.summary} |`,
      );
    }
    lines.push("");
  }

  // 三段式白盒解释
  lines.push("### 三段式白盒决策解释");
  lines.push("");
  lines.push("#### 1）为什么选它");
  for (const b of exp.why_chosen.bullets) {
    lines.push(`- ${b}`);
  }
  lines.push("");

  if (exp.why_rejected.length > 0) {
    lines.push("#### 2）为什么淘汰其他热门模型（淘汰归因表）");
    lines.push("");
    lines.push("| 淘汰模型 | 厂商 | 触发红线原因 |");
    lines.push("| :--- | :--- | :--- |");
    for (const rej of exp.why_rejected) {
      lines.push(
        `| ${rej.display_name} | ${rej.provider} | ${rej.reasons.join("；")} |`,
      );
    }
    lines.push("");
  }

  lines.push("#### 3）架构与路由落地建议");
  lines.push(`- **部署判定依据**：${exp.architecture_and_routing.summary}`);
  for (const step of exp.architecture_and_routing.routing_steps) {
    lines.push(`- ${step}`);
  }
  lines.push(`- ${exp.architecture_and_routing.failover_plan}`);
  if (exp.architecture_and_routing.cascade_suggestion) {
    lines.push(`- ${exp.architecture_and_routing.cascade_suggestion}`);
  }
  lines.push("");

  lines.push("### 小样本实测降级指引（95% 铁律）");
  for (let i = 0; i < exp.small_sample_validation.steps.length; i++) {
    lines.push(`${i + 1}. ${exp.small_sample_validation.steps[i]}`);
  }
  lines.push("");

  return lines.join("\n");
}

export interface AscendProcurementItem {
  chip_id: string;
  display_name: string;
  vram_gb: number;
  memory_type: string;
  cards_per_node: number;
  total_cards: number;
  total_nodes: number;
  unit_price_est_cny: number;
  node_price_est_cny: number;
  total_capex_cny: number;
  workloads: string[];
}

const FORM_FACTOR_CAPEX_OVERHEAD: Record<string, number> = {
  standard_8card: 1.0,
  superpod_air: 1.08,
  superpod_liquid: 1.12,
};

/**
 * 跨多子环节汇总昇腾硬件采购清单（按芯片型号聚合卡数、整机台数与采购总价，精确拆分 950PR + 950DT 异构 1:1 配比）。
 */
export function aggregateAscendProcurement(
  summary: MultiWorkloadSummary,
): AscendProcurementItem[] {
  const map = new Map<string, AscendProcurementItem>();

  const addCards = (
    chipId: string,
    displayName: string,
    vramGb: number,
    memoryType: string,
    cardsPerNode: number,
    unitPriceCny: number,
    cards: number,
    capexCny: number,
    workloadName: string,
  ) => {
    if (cards <= 0) return;
    const nodeSize = Math.max(8, cardsPerNode);
    const nodes = Math.max(1, Math.ceil(cards / nodeSize));
    const existing = map.get(chipId);
    if (existing) {
      existing.total_cards += cards;
      existing.total_nodes = Math.ceil(existing.total_cards / existing.cards_per_node);
      existing.total_capex_cny += Math.round(capexCny);
      if (!existing.workloads.includes(workloadName)) {
        existing.workloads.push(workloadName);
      }
    } else {
      map.set(chipId, {
        chip_id: chipId,
        display_name: displayName,
        vram_gb: vramGb,
        memory_type: memoryType,
        cards_per_node: nodeSize,
        total_cards: cards,
        total_nodes: nodes,
        unit_price_est_cny: unitPriceCny,
        node_price_est_cny: unitPriceCny * nodeSize,
        total_capex_cny: Math.round(capexCny),
        workloads: [workloadName],
      });
    }
  };

  for (const res of summary.results) {
    if (!res.deployment || res.deployment.mode === "pure_maas") continue;
    const sizing =
      res.deployment.primary_private_candidate?.ascend_sizing ??
      res.primary?.ascend_sizing;
    if (!sizing) continue;

    const overhead = FORM_FACTOR_CAPEX_OVERHEAD[sizing.form_factor] ?? 1.0;

    if (sizing.partner_sku && sizing.pd_mode === "heterogeneous_1to1_950") {
      // 异构 1:1：partner_sku 承担 Prefill，primary_sku 承担 Decode
      const prefillCapex =
        sizing.prefill_cards * sizing.partner_sku.unit_price_est_cny * overhead;
      const decodeCapex =
        sizing.decode_cards * sizing.primary_sku.unit_price_est_cny * overhead;
      addCards(
        sizing.partner_sku.chip_id,
        sizing.partner_sku.display_name,
        sizing.partner_sku.vram_gb,
        sizing.partner_sku.memory_type,
        sizing.partner_sku.cards_per_node,
        sizing.partner_sku.unit_price_est_cny,
        sizing.prefill_cards,
        prefillCapex,
        res.workload.name,
      );
      addCards(
        sizing.primary_sku.chip_id,
        sizing.primary_sku.display_name,
        sizing.primary_sku.vram_gb,
        sizing.primary_sku.memory_type,
        sizing.primary_sku.cards_per_node,
        sizing.primary_sku.unit_price_est_cny,
        sizing.decode_cards,
        decodeCapex,
        res.workload.name,
      );
    } else {
      addCards(
        sizing.primary_sku.chip_id,
        sizing.primary_sku.display_name,
        sizing.primary_sku.vram_gb,
        sizing.primary_sku.memory_type,
        sizing.primary_sku.cards_per_node,
        sizing.primary_sku.unit_price_est_cny,
        sizing.recommended_cards,
        sizing.hardware_capex_est_cny,
        res.workload.name,
      );
    }
  }

  return Array.from(map.values()).sort((a, b) => b.total_cards - a.total_cards);
}

/**
 * 生成排版规范的 Markdown 《混合大模型与算力配置建议书》（PRD 模块 C - P0）。
 */
export function buildMarkdownProposal(
  summary: MultiWorkloadSummary,
  registries: ValidatedRegistries,
): string {
  const lines: string[] = [];
  lines.push("# 企业级混合大模型与算力配置建议书");
  lines.push("");
  lines.push(
    `> 生成日期：${new Date().toISOString().slice(0, 10)} ｜ 模型与价格快照：${registries.modelsRegistry.updated_at} ｜ 昇腾硬件基线：${registries.hardwareRegistry.updated_at}`,
  );
  lines.push("");
  lines.push("## 项目总览");
  lines.push("");
  lines.push(`- **推荐总体架构**：${summary.combined_architecture_label}`);
  lines.push(`- **包含子环节数**：${summary.results.length} 个`);
  lines.push(
    `- **预估月度总成本区间**：**${fmtCny(summary.total_monthly_cost_range_cny[0])} – ${fmtCny(summary.total_monthly_cost_range_cny[1])}**（基准 ${fmtCny(summary.total_monthly_cost_cny)}/月）`,
  );
  if (summary.total_hardware_capex_cny > 0) {
    lines.push(
      `- **一次性硬件采购总价（CapEx）**：**${fmtCny(summary.total_hardware_capex_cny)}**（约 ${(summary.total_hardware_capex_cny / 10000).toFixed(1)} 万元，整机 8 卡起步）`,
    );
  }
  lines.push(
    `- **预估月度总 Token 量**：${summary.total_monthly_millions_tokens.toFixed(1)}M Tokens`,
  );
  if (summary.total_ascend_cards > 0) {
    lines.push(
      `- **私有化昇腾算力总规模**：${summary.total_ascend_cards} 卡（共 ${summary.total_ascend_nodes} 台整机）`,
    );
  }
  lines.push("");

  // 全项目子环节汇总表（多环节时一目了然）
  if (summary.results.length > 1) {
    lines.push("### 全项目子环节配置汇总表");
    lines.push("");
    lines.push(
      "| 序号 | 子环节名称 | 部署形态 | 主推模型 | 昇腾算力 / 计费 | 采购总价 (CapEx) | 预估月成本 |",
    );
    lines.push("| :--- | :--- | :--- | :--- | :--- | :--- | :--- |");
    summary.results.forEach((res, idx) => {
      if (!res.primary || !res.deployment) {
        lines.push(
          `| #${idx + 1} | ${res.workload.name} | 约束过严（无候选） | — | — | — | — |`,
        );
        return;
      }
      const dep = res.deployment;
      const priv =
        dep.primary_private_candidate?.ascend_sizing ?? res.primary.ascend_sizing;
      const computeLabel =
        dep.mode === "pure_maas"
          ? "按量 MaaS API"
          : priv
            ? `${priv.partner_sku ? `${priv.partner_sku.display_name}+${priv.primary_sku.display_name}` : priv.primary_sku.display_name}（${priv.recommended_cards} 卡 / ${priv.recommended_nodes} 台）`
            : "私有化部署";
      const capexLabel =
        dep.mode === "pure_maas" || !priv
          ? "¥0（按量）"
          : fmtCny(priv.hardware_capex_est_cny);
      lines.push(
        `| #${idx + 1} | ${res.workload.name} | ${dep.mode_label} | ${res.primary.model.display_name} | ${computeLabel} | ${capexLabel} | ${fmtCny(dep.estimated_monthly_cost_cny)}/月 |`,
      );
    });
    lines.push("");
  }

  // 昇腾硬件采购汇总清单
  const procurement = aggregateAscendProcurement(summary);
  if (procurement.length > 0) {
    lines.push("### 昇腾硬件采购汇总清单（整机 8 卡起步）");
    lines.push("");
    lines.push(
      "| 芯片型号 | 显存与介质 | 整机台数 | 汇总卡数 | 单台参考价 | 采购总价 (CapEx) | 涉及业务环节 |",
    );
    lines.push("| :--- | :--- | :--- | :--- | :--- | :--- | :--- |");
    for (const item of procurement) {
      lines.push(
        `| ${item.display_name} | ${item.vram_gb}GB ${item.memory_type} | ${item.total_nodes} 台（${item.cards_per_node}卡/台） | **${item.total_cards} 卡** | ${fmtCny(item.node_price_est_cny)}/台 | **${fmtCny(item.total_capex_cny)}** | ${item.workloads.join("、")} |`,
      );
    }
    lines.push(
      `| **合计** | — | **${summary.total_ascend_nodes} 台** | **${summary.total_ascend_cards} 卡** | — | **${fmtCny(summary.total_hardware_capex_cny)}** | — |`,
    );
    lines.push("");
  }

  summary.results.forEach((res, idx) => {
    lines.push(renderSingleWorkloadMarkdown(res, idx, summary.results.length));
  });

  lines.push("---");
  lines.push(
    "*注：本建议书由纯前端无状态白盒决策引擎基于公开权威榜单与昇腾商用 SKU 经验公式生成，正式采购前建议结合 50–100 条企业脱敏样本完成真机 PoC 校准。*",
  );
  lines.push("");

  return lines.join("\n");
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
