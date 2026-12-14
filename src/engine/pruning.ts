import {
  CAPABILITY_DIMENSIONS,
  CAPABILITY_DIMENSION_LABELS,
  type ModelEntry,
} from "@/schemas";
import type {
  PrunedModelRecord,
  PruningRuleId,
  PruningSummary,
  WorkloadConfig,
} from "./types";

const CORE_DIMENSION_WEIGHT_THRESHOLD = 0.25;

/**
 * 第一道闸门：6 项硬约束剪枝与淘汰留痕（无状态纯函数）。
 *
 * 严格遵循 GEMINI.md 铁律：
 * 1. strict_data_residency === true 时，所有 is_open_weight === false 闭源模型 100% 一票否决，
 *    原因必须包含 "触发涉密数据不出域红线"。
 * 2. Benchmark 为 null 的维度绝不按 0 分惩罚，不触发核心能力及格红线误杀。
 */
export function pruneModels(
  models: ModelEntry[],
  workload: WorkloadConfig,
): PruningSummary {
  const { constraints, capability_weights, core_dimension_redline } = workload;

  const coreDimensions = CAPABILITY_DIMENSIONS.filter(
    (dim) => capability_weights[dim] >= CORE_DIMENSION_WEIGHT_THRESHOLD,
  );

  const all: PrunedModelRecord[] = models.map((model) => {
    const rejectReasons: string[] = [];
    const triggeredRules: PruningRuleId[] = [];

    // 规则 1：数据严格不出域 / 内网隔离（一票否决闭源模型）
    if (constraints.strict_data_residency && !model.is_open_weight) {
      rejectReasons.push("触发涉密数据不出域红线");
      triggeredRules.push("strict_data_residency");
    }

    // 规则 2：国产算力 / 信创适配要求
    if (
      constraints.domestic_chip_required &&
      model.domestic_chip_support === "none"
    ) {
      rejectReasons.push("缺少成熟国产算力推理适配");
      triggeredRules.push("domestic_chip_required");
    }

    // 规则 3：上下文窗口底线
    if (model.max_context_k < constraints.required_context_k) {
      rejectReasons.push(
        `最大上下文不足（支持 ${model.max_context_k}K，需求 ${constraints.required_context_k}K）`,
      );
      triggeredRules.push("context_window");
    }

    // 规则 4：多模态视觉 / OCR 硬需求
    if (constraints.require_vision && !model.supports_vision) {
      rejectReasons.push("不支持原生视觉多模态");
      triggeredRules.push("vision_required");
    }

    // 规则 5：现有私有化显存上限（仅作用于私有化开源候选模型）
    if (
      constraints.max_vram_gb !== null &&
      model.is_open_weight &&
      model.min_vram_gb_fp8 !== null &&
      model.min_vram_gb_fp8 > constraints.max_vram_gb
    ) {
      rejectReasons.push(
        `超出当前私有算力显存上限（FP8 最低约 ${model.min_vram_gb_fp8}GB，预算上限 ${constraints.max_vram_gb}GB）`,
      );
      triggeredRules.push("vram_limit");
    }

    // 规则 6：核心能力及格红线（权重 ≥ 25% 的维度；null 值不按 0 分惩罚）
    for (const dim of coreDimensions) {
      const score = model.benchmarks[dim];
      if (score !== null && score < core_dimension_redline) {
        rejectReasons.push(
          `核心维度能力低于业务及格线（${CAPABILITY_DIMENSION_LABELS[dim]} ${score} 分 < 红线 ${core_dimension_redline} 分）`,
        );
        if (!triggeredRules.includes("core_capability_redline")) {
          triggeredRules.push("core_capability_redline");
        }
      }
    }

    return {
      model,
      eligible: rejectReasons.length === 0,
      reject_reasons: rejectReasons,
      triggered_rules: triggeredRules,
    };
  });

  return {
    eligible: all.filter((r) => r.eligible),
    rejected: all.filter((r) => !r.eligible),
    all,
  };
}
