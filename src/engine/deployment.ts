import {
  CAPABILITY_DIMENSIONS,
  CAPABILITY_DIMENSION_LABELS,
} from "@/schemas";
import type {
  DeploymentDecision,
  DeploymentMode,
  DimensionAdvantage,
  ParetoAlternative,
  PruningSummary,
  RejectedCompetitorItem,
  ScoredCandidate,
  ThreeStageExplanation,
  TranslatedTraffic,
  WorkloadConfig,
} from "./types";

const DEPLOYMENT_MODE_LABELS: Record<DeploymentMode, string> = {
  pure_private: "纯私有化部署",
  hybrid_elastic: "混合弹性路由",
  pure_maas: "纯外部 MaaS API",
};

/**
 * 轴 2：部署形态判定树（纯私有化 / 混合弹性路由 / 纯外部 MaaS API）。
 *
 * 严格遵守 GEMINI.md 3.1 & 3.3 铁律：
 * - 涉密不出域：100% 强制锁定纯私有化，严禁溢出至外部 MaaS。
 * - 允许出域且利用率 ≥ 45% 且峰谷比 ≤ 3:1 且核心链路不容忍限流 -> 纯私有化。
 * - 允许脱敏出域且基线利用率 ≥ 40% 且峰谷比 > 3:1 -> 混合弹性路由（基线私有化 + 峰值溢出 MaaS）。
 * - 允许出域且利用率 < 40%，或峰谷比 > 5:1（且基线未达门槛），或需私有化无法承载的前沿能力 -> 纯外部 MaaS API。
 */
export function decideDeploymentMode(
  ranked: ScoredCandidate[],
  workload: WorkloadConfig,
  traffic: TranslatedTraffic,
): DeploymentDecision | null {
  if (ranked.length === 0) return null;

  const primary = ranked[0];
  const bestPrivate = ranked.find((c) => c.model.is_open_weight) ?? null;
  const bestMaas = ranked.find((c) => !c.model.is_open_weight) ?? null;

  const peakRatio = workload.volume_uncertain
    ? 3
    : workload.traffic.peak_to_valley_ratio;
  const strictResidency = workload.constraints.strict_data_residency;
  const requireHa = workload.constraints.require_ha_failover;

  const privateUtilPct =
    bestPrivate?.ascend_sizing?.estimated_utilization_pct ?? 0;

  // 估算混合弹性方案月成本：基线保留整机（至少 1 台完整 8 卡整机，不可买 0.65 台）+ 峰值溢出至外部 MaaS
  const baselineRatio = peakRatio >= 5 ? 65 : 70;
  const overflowRatio = 100 - baselineRatio;

  const purePrivateCost = bestPrivate ? bestPrivate.monthly_cost_cny : null;
  const pureMaasCost = bestMaas ? bestMaas.monthly_cost_cny : null;
  const privateNodes = bestPrivate?.ascend_sizing?.recommended_nodes ?? 1;
  const hybridPrivateNodeRatio =
    privateNodes <= 1
      ? 1.0
      : Math.max(1, Math.ceil(privateNodes * 0.65)) / privateNodes;
  const hybridCost =
    !strictResidency && bestPrivate && bestMaas
      ? Math.round(
          bestPrivate.monthly_cost_cny * hybridPrivateNodeRatio +
            bestMaas.monthly_cost_cny * (overflowRatio / 100),
        )
      : null;

  let mode: DeploymentMode;
  let rationale: string;
  let chosenBaselinePct = 100;
  let chosenOverflowPct = 0;

  if (strictResidency) {
    mode = "pure_private";
    chosenBaselinePct = 100;
    chosenOverflowPct = 0;
    rationale =
      "已开启「数据严格不出域」红线，强制锁定纯私有化昇腾部署，100% 流量在内网闭环运行，严禁任何请求溢出至外部 MaaS。";
  } else if (!bestMaas) {
    mode = "pure_private";
    chosenBaselinePct = 100;
    chosenOverflowPct = 0;
    rationale =
      "当前合格候选池仅包含开源私有化模型，采用纯私有化部署以保障架构一致性与成本可控。";
  } else if (!bestPrivate) {
    mode = "pure_maas";
    chosenBaselinePct = 0;
    chosenOverflowPct = 100;
    rationale =
      "当前合格候选池均为外部 MaaS 旗舰 API（私有化受显存或能力红线限制），采用纯外部 MaaS API 实现轻资产快速上线。";
  } else {
    // 既有合格私有化模型，也有合格外部 MaaS，按轴 2 量化边界决策树判定
    const needsFrontierCapability =
      !primary.model.is_open_weight &&
      bestPrivate.capability_score < primary.capability_score - 4 &&
      workload.alpha >= 0.75;

    if (needsFrontierCapability && (privateUtilPct < 45 || workload.alpha >= 0.9)) {
      mode = "pure_maas";
      chosenBaselinePct = 0;
      chosenOverflowPct = 100;
      rationale = `该场景追求顶级前沿能力（偏好 α=${workload.alpha.toFixed(2)}，主推「${primary.model.display_name}」领先最优私有开源模型 ${(primary.capability_score - bestPrivate.capability_score).toFixed(1)} 分），推荐纯外部旗舰 MaaS API 直连并配置跨厂商主备；如需控本或代码涉密可平滑切换至私有化「${bestPrivate.model.display_name}」。`;
    } else if (privateUtilPct >= 45 && peakRatio <= 3 && requireHa) {
      mode = "pure_private";
      chosenBaselinePct = 100;
      chosenOverflowPct = 0;
      rationale = `私有化算力预估利用率达 ${privateUtilPct.toFixed(1)}%（≥ 45%）、流量平稳（峰谷比 ${peakRatio}:1 ≤ 3:1）且核心链路要求零限流高可用，纯私有化 TCO 最优。`;
    } else if (privateUtilPct >= 40 && peakRatio > 3) {
      mode = "hybrid_elastic";
      chosenBaselinePct = baselineRatio;
      chosenOverflowPct = overflowRatio;
      rationale = `基线负载满足私有化利用率拐点（${privateUtilPct.toFixed(1)}% ≥ 40%），但存在明显潮汐波动（峰谷比 ${peakRatio}:1 > 3:1），推荐「基线 ${baselineRatio}% 昇腾私有化 + 峰值 ${overflowRatio}% 脱敏溢出外部 MaaS」。`;
    } else if (
      privateUtilPct >= 45 &&
      peakRatio <= 3 &&
      purePrivateCost !== null &&
      pureMaasCost !== null &&
      purePrivateCost <= pureMaasCost * 1.15
    ) {
      mode = "pure_private";
      chosenBaselinePct = 100;
      chosenOverflowPct = 0;
      rationale = `离线/稳态高吞吐场景下算力利用率达 ${privateUtilPct.toFixed(1)}% 且无明显潮汐波动（峰谷比 ${peakRatio}:1），纯私有化单百万 Token 成本更具长期优势。`;
    } else if (
      peakRatio >= 5 &&
      traffic.monthly_millions_tokens >= 300 &&
      hybridCost !== null &&
      pureMaasCost !== null &&
      hybridCost < pureMaasCost * 0.92
    ) {
      // 超大流量强潮汐客服：即便平均利用率略低，基线流量绝对值足够大时混合弹性仍显著省钱
      mode = "hybrid_elastic";
      chosenBaselinePct = baselineRatio;
      chosenOverflowPct = overflowRatio;
      rationale = `月总流量达 ${traffic.monthly_millions_tokens.toFixed(0)}M Tokens 且呈强潮汐特征（峰谷比 ${peakRatio}:1），混合弹性架构相比全量外部 API 更具成本与稳定性优势。`;
    } else {
      mode = "pure_maas";
      chosenBaselinePct = 0;
      chosenOverflowPct = 100;
      rationale = `当前允许脱敏出域，私有化算力预估利用率约 ${privateUtilPct.toFixed(1)}%（低于 40% 盈亏拐点）或潮汐比偏高（${peakRatio}:1），采用纯外部 MaaS 按量付费可避免重资产闲置。`;
    }
  }

  // 跨厂商 / 异构主备容灾模型选取
  const activePrimary =
    mode === "pure_private"
      ? (bestPrivate ?? primary)
      : mode === "pure_maas"
        ? (bestMaas ?? primary)
        : primary;

  const failoverCandidate =
    ranked.find(
      (c) =>
        c.model.model_id !== activePrimary.model.model_id &&
        c.model.provider !== activePrimary.model.provider &&
        (strictResidency ? c.model.is_open_weight : true),
    ) ??
    ranked.find(
      (c) =>
        c.model.model_id !== activePrimary.model.model_id &&
        (strictResidency ? c.model.is_open_weight : true),
    ) ??
    null;

  const estimatedMonthlyCostCny =
    mode === "pure_private"
      ? (purePrivateCost ?? primary.monthly_cost_cny)
      : mode === "hybrid_elastic"
        ? (hybridCost ?? primary.monthly_cost_cny)
        : (pureMaasCost ?? primary.monthly_cost_cny);

  const spread = mode === "pure_maas" ? 0.1 : 0.15;

  return {
    mode,
    mode_label: DEPLOYMENT_MODE_LABELS[mode],
    rationale,
    baseline_ratio_pct: chosenBaselinePct,
    overflow_ratio_pct: chosenOverflowPct,
    primary_private_candidate: mode === "pure_maas" ? null : bestPrivate,
    overflow_maas_candidate: mode === "pure_private" ? null : bestMaas,
    failover_candidate: failoverCandidate,
    estimated_monthly_cost_cny: estimatedMonthlyCostCny,
    estimated_monthly_cost_range_cny: [
      Math.round(estimatedMonthlyCostCny * (1 - spread)),
      Math.round(estimatedMonthlyCostCny * (1 + spread)),
    ],
    cost_comparison: {
      pure_private_cny: purePrivateCost,
      hybrid_elastic_cny: hybridCost,
      pure_maas_cny: strictResidency ? null : pureMaasCost,
    },
  };
}

/**
 * 三段式白盒决策解释 + 50–100 条小样本 95% 通过率降级实测指引生成器。
 */
export function buildThreeStageExplanation(
  ranked: ScoredCandidate[],
  pareto: ParetoAlternative[],
  pruning: PruningSummary,
  deployment: DeploymentDecision,
  workload: WorkloadConfig,
): ThreeStageExplanation | null {
  if (ranked.length === 0) return null;

  const primary = ranked[0];

  // 1. 为什么选它（提取权重最高的 Top 2 维度与池内排名）
  const sortedDims = [...CAPABILITY_DIMENSIONS]
    .filter((d) => workload.capability_weights[d] > 0)
    .sort((a, b) => workload.capability_weights[b] - workload.capability_weights[a])
    .slice(0, 2);

  const topDimensions: DimensionAdvantage[] = sortedDims.map((dim) => {
    const score = primary.model.benchmarks[dim];
    const validPeers = ranked
      .filter((c) => c.model.benchmarks[dim] !== null)
      .sort(
        (a, b) =>
          (b.model.benchmarks[dim] as number) -
          (a.model.benchmarks[dim] as number),
      );
    const rankIdx =
      score !== null
        ? validPeers.findIndex((c) => c.model.model_id === primary.model.model_id)
        : -1;

    return {
      dimension: dim,
      label: CAPABILITY_DIMENSION_LABELS[dim],
      weight_pct: Math.round(workload.capability_weights[dim] * 100),
      score,
      rank_in_pool: rankIdx >= 0 ? rankIdx + 1 : null,
      pool_size: validPeers.length,
    };
  });

  const whyBullets: string[] = [];
  for (const td of topDimensions) {
    if (td.score !== null && td.rank_in_pool !== null) {
      whyBullets.push(
        `在核心权重维度「${td.label}（权重 ${td.weight_pct}%）」得分 ${td.score} 分，位列当前合格候选池第 ${td.rank_in_pool}/${td.pool_size} 名。`,
      );
    } else {
      whyBullets.push(
        `维度「${td.label}」暂无公开评测，已自动将该维度权重按比例重分配至其余有效维度，综合能力分 ${primary.capability_score.toFixed(1)} 分。`,
      );
    }
  }

  whyBullets.push(
    `在当前策略偏好（α=${workload.alpha.toFixed(2)}）下，综合匹配分 ${primary.final_score.toFixed(1)} 分（能力 ${primary.capability_score.toFixed(1)} · 成本 ${primary.cost_score.toFixed(1)} · 速度 ${primary.speed_score.toFixed(1)}），等效单价约 ¥${primary.effective_unit_price_cny_per_m.toFixed(2)} / 百万 Token。`,
  );

  if (primary.ascend_sizing) {
    const sz = primary.ascend_sizing;
    const skuDesc = sz.partner_sku
      ? `${sz.primary_sku.display_name} + ${sz.partner_sku.display_name}（异构 1:1 PD 分离）`
      : sz.primary_sku.display_name;
    whyBullets.push(
      `国产化昇腾配型推荐 ${skuDesc} × ${sz.recommended_cards} 卡（${sz.form_factor_label}），综合加速倍率 ${sz.total_acceleration_multiplier.toFixed(2)}×，优化后预估 TTFT 约 ${sz.optimized_ttft_ms}ms。`,
    );
  }

  // 2. 为什么淘汰其他热门模型（优先展示最具代表性的 2–4 个被剪枝热门模型）
  const tierPriority: Record<string, number> = {
    overseas_maas: 1,
    domestic_maas: 2,
    open_flagship_moe: 3,
    open_mid_dense: 4,
    open_lightweight: 5,
  };
  const whyRejected: RejectedCompetitorItem[] = [...pruning.rejected]
    .sort((a, b) => {
      const pA = tierPriority[a.model.tier_group] ?? 9;
      const pB = tierPriority[b.model.tier_group] ?? 9;
      if (pA !== pB) return pA - pB;
      return b.reject_reasons.length - a.reject_reasons.length;
    })
    .slice(0, 4)
    .map((r) => ({
      model_id: r.model.model_id,
      display_name: r.model.display_name,
      provider: r.model.provider,
      tier_group: r.model.tier_group,
      reasons: r.reject_reasons,
    }));

  // 3. 架构与路由落地建议
  const routingSteps: string[] = [];
  if (deployment.mode === "pure_private") {
    const priv = deployment.primary_private_candidate ?? primary;
    routingSteps.push(
      `100% 生产流量路由至内网私有化集群「${priv.model.display_name}」，所有请求不经过公网出口。`,
    );
    if (priv.ascend_sizing?.pd_mode === "heterogeneous_1to1_950") {
      routingSteps.push(
        `采用 950PR（${priv.ascend_sizing.prefill_cards} 卡，84GB DDR5）专责 Prefill + 950DT（${priv.ascend_sizing.decode_cards} 卡，96GB HBM）专责 Decode 的异构 1:1 PD 分离集群，通过灵衢 2.0 高速总线传输 KV Cache。`,
      );
    } else if (priv.ascend_sizing?.pd_mode === "homogeneous_1to1") {
      const intraNode = priv.ascend_sizing.recommended_nodes === 1;
      routingSteps.push(
        intraNode
          ? `采用单机内同构 1:1 PD 分离架构（1 台 ${priv.ascend_sizing.recommended_cards} 卡整机内划分 ${priv.ascend_sizing.prefill_cards} 卡 Prefill + ${priv.ascend_sizing.decode_cards} 卡 Decode，走机内 HCCS 高速互联），无需多买整机即可隔离首字计算对逐字生成的干扰。`
          : `采用跨机同构 1:1 PD 分离架构（共 ${priv.ascend_sizing.recommended_nodes} 台整机，${priv.ascend_sizing.prefill_cards} 卡 Prefill + ${priv.ascend_sizing.decode_cards} 卡 Decode），隔离长文本首字计算对逐字生成时延的干扰。`,
      );
    }
  } else if (deployment.mode === "hybrid_elastic") {
    const priv = deployment.primary_private_candidate;
    const maas = deployment.overflow_maas_candidate;
    routingSteps.push(
      `基线 ${deployment.baseline_ratio_pct}% 稳定流量及敏感字段请求优先走内网私有化「${priv?.model.display_name ?? primary.model.display_name}」。`,
    );
    routingSteps.push(
      `高峰期超出私有算力水位（并发 > 85%）的 ${deployment.overflow_ratio_pct}% 脱敏流量自动溢出至外部 MaaS「${maas?.model.display_name ?? "外部备选 API"}」，削峰填谷避免买卡闲置。`,
    );
  } else {
    const maas = deployment.overflow_maas_candidate ?? primary;
    routingSteps.push(
      `常规与峰值流量统一通过企业 AI 网关接入外部 MaaS「${maas.model.display_name}」，前置脱敏网关过滤 PII 与机密字段。`,
    );
  }

  const failoverPlan = deployment.failover_candidate
    ? `主备容灾：当主推节点出现超时（TTFT > ${workload.traffic.ttft_limit_ms ?? 5000}ms）或 429/5xx 异常时，AI 网关自动在 300ms 内切换至异构备选「${deployment.failover_candidate.model.display_name}（${deployment.failover_candidate.model.provider}）」。`
    : "主备容灾：建议在内网部署至少 2 个独立推理副本，配合健康检查与熔断重试保障核心 SLA。";

  const lowCostAlt = pareto.find((p) => p.role === "low_cost");
  const cascadeSuggestion = lowCostAlt
    ? `大小模型级联建议：可将简单条款抽取/常规问答（约 60%–70% L1 请求）下沉至「${lowCostAlt.candidate.model.display_name}」初筛，低置信度或高风险复杂请求（约 30%–40% L3）再升级至「${primary.model.display_name}」复核，进一步压降综合推理成本。`
    : null;

  return {
    why_chosen: {
      headline: `综合匹配最优：${primary.model.display_name}（${deployment.mode_label}）`,
      top_dimensions: topDimensions,
      bullets: whyBullets,
    },
    why_rejected: whyRejected,
    architecture_and_routing: {
      summary: deployment.rationale,
      routing_steps: routingSteps,
      failover_plan: failoverPlan,
      cascade_suggestion: cascadeSuggestion,
    },
    small_sample_validation: {
      sample_size: "50–100 条真实历史脱敏样本",
      pass_rate_threshold_pct: 95,
      primary_model: primary.model.display_name,
      downgrade_target: lowCostAlt?.candidate.model.display_name ?? null,
      steps: [
        "抽取 50–100 条覆盖典型长尾与边界场景的历史脱敏业务样本，构建黄金评测集。",
        lowCostAlt
          ? `同步使用主推模型「${primary.model.display_name}」与低成本平替「${lowCostAlt.candidate.model.display_name}」运行双盲评测（LLM-as-a-Judge + 业务专家抽检 20%）。`
          : `使用主推模型「${primary.model.display_name}」运行真机基线压测，核验首字时延 TTFT 与业务准确率。`,
        "降级铁律：若低成本平替在黄金样本上的核心通过率达到主推模型的 95% 及以上，即可安全执行流量降级或级联路由，显著压降月度成本。",
      ],
    },
  };
}
