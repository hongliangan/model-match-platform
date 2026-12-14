import type { ValidatedRegistries } from "@/schemas";
import { buildThreeStageExplanation, decideDeploymentMode } from "./deployment";
import { pruneModels } from "./pruning";
import { extractParetoAlternatives, scoreAndRankCandidates } from "./scoring";
import type {
  DecisionResult,
  MultiWorkloadSummary,
  WorkloadConfig,
} from "./types";
import { translateBusinessWorkload } from "./workload";

export * from "./ascend_compute";
export * from "./deployment";
export * from "./pruning";
export * from "./scoring";
export * from "./types";
export * from "./workload";

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

function buildEmptyPoolSuggestions(workload: WorkloadConfig): string[] {
  const tips: string[] = [];
  if (workload.constraints.max_vram_gb !== null) {
    tips.push(
      `当前单机显存预算上限为 ${workload.constraints.max_vram_gb}GB，可适当提高显存预算或取消显存上限限制。`,
    );
  }
  if (workload.core_dimension_redline >= 85) {
    tips.push(
      `当前核心维度及格红线（${workload.core_dimension_redline} 分）偏严格，可适当下调 5–10 分以释放开源候选池。`,
    );
  }
  if (workload.constraints.strict_data_residency && workload.constraints.require_vision) {
    tips.push(
      "同时开启「数据严格不出域」与「原生视觉 OCR」会大幅收窄开源多模态候选池，可考虑拆分为文本推理与视觉 OCR 两个子环节。",
    );
  }
  if (workload.constraints.required_context_k > 128 && workload.constraints.strict_data_residency) {
    tips.push(
      "当前开源私有化模型最大上下文为 128K，若需 256K+ 超长文且允许脱敏，可关闭「数据严格不出域」或采用分段 RAG。",
    );
  }
  if (tips.length === 0) {
    tips.push("请适当放宽上下文长度、视觉多模态或核心能力红线约束后重试。");
  }
  return tips;
}

/**
 * 端到端单负载白盒决策流水线（无状态纯函数，单次计算 ≤ 50ms）。
 */
export function evaluateWorkload(
  workload: WorkloadConfig,
  registries: ValidatedRegistries,
): DecisionResult {
  const t0 = nowMs();

  const traffic = translateBusinessWorkload(
    workload,
    registries.scenariosPresets,
  );
  const pruning = pruneModels(registries.modelsRegistry.models, workload);
  const eligibleModels = pruning.eligible.map((r) => r.model);

  const ranked = scoreAndRankCandidates(
    eligibleModels,
    workload,
    traffic,
    registries.hardwareRegistry,
  );

  const primary = ranked[0] ?? null;
  const pareto = extractParetoAlternatives(ranked);
  const deployment = decideDeploymentMode(ranked, workload, traffic);
  const explanation =
    deployment !== null
      ? buildThreeStageExplanation(ranked, pareto, pruning, deployment, workload)
      : null;

  const computeTimeMs = Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100);

  return {
    workload,
    traffic,
    pruning,
    ranked_candidates: ranked,
    primary,
    pareto_alternatives: pareto,
    deployment,
    explanation,
    compute_time_ms: computeTimeMs,
    has_empty_pool: ranked.length === 0,
    empty_pool_suggestions:
      ranked.length === 0 ? buildEmptyPoolSuggestions(workload) : [],
  };
}

/**
 * 多子环节组合负载评估（PRD A4）：汇总多环节架构、总月度成本与昇腾总卡数。
 */
export function evaluateMultiWorkloads(
  workloads: WorkloadConfig[],
  registries: ValidatedRegistries,
): MultiWorkloadSummary {
  const t0 = nowMs();
  const results = workloads.map((wl) => evaluateWorkload(wl, registries));

  let totalMonthlyCost = 0;
  let totalMin = 0;
  let totalMax = 0;
  let totalMillionsTokens = 0;
  let totalAscendCards = 0;
  let hasAnyPrivate = false;
  let hasAnyMaas = false;

  for (const res of results) {
    totalMillionsTokens += res.traffic.monthly_millions_tokens;
    if (res.deployment) {
      totalMonthlyCost += res.deployment.estimated_monthly_cost_cny;
      totalMin += res.deployment.estimated_monthly_cost_range_cny[0];
      totalMax += res.deployment.estimated_monthly_cost_range_cny[1];

      if (res.deployment.mode === "pure_private") {
        hasAnyPrivate = true;
        totalAscendCards +=
          res.deployment.primary_private_candidate?.ascend_sizing
            ?.recommended_cards ?? 0;
      } else if (res.deployment.mode === "hybrid_elastic") {
        hasAnyPrivate = true;
        hasAnyMaas = true;
        totalAscendCards +=
          res.deployment.primary_private_candidate?.ascend_sizing
            ?.recommended_cards ?? 0;
      } else {
        hasAnyMaas = true;
      }
    }
  }

  const combinedArchitectureLabel =
    hasAnyPrivate && hasAnyMaas
      ? "混合多环节组合架构（私有化昇腾 + 外部 MaaS 协同）"
      : hasAnyPrivate
        ? "全内网私有化多模型组合架构（昇腾国产化算力）"
        : hasAnyMaas
          ? "全外部 MaaS 多模型路由架构"
          : "待调整约束条件";

  return {
    results,
    total_monthly_cost_cny: Math.round(totalMonthlyCost),
    total_monthly_cost_range_cny: [Math.round(totalMin), Math.round(totalMax)],
    total_monthly_millions_tokens:
      Math.round(totalMillionsTokens * 100) / 100,
    total_ascend_cards: totalAscendCards,
    has_any_private: hasAnyPrivate,
    has_any_maas: hasAnyMaas,
    combined_architecture_label: combinedArchitectureLabel,
    compute_time_ms: Math.max(0.1, Math.round((nowMs() - t0) * 100) / 100),
  };
}
