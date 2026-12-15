import {
  CAPABILITY_DIMENSIONS,
  type CapabilityDimension,
  type CapabilityWeights,
  type HardwareRegistry,
  type ModelEntry,
} from "@/schemas";
import { estimateAscendCompute } from "./ascend_compute";
import type {
  AscendSizingResult,
  ParetoAlternative,
  ScoredCandidate,
  TranslatedTraffic,
  WorkloadConfig,
} from "./types";

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

/**
 * 计算 Benchmark 综合能力分（严格遵守 GEMINI.md 3.2 空值权重按比例重分配铁律，严禁 NaN）。
 */
export function computeCapabilityScore(
  model: ModelEntry,
  weights: CapabilityWeights,
): {
  capability_score: number;
  effective_weights: Record<CapabilityDimension, number>;
  missing_dimensions: CapabilityDimension[];
} {
  const missingDimensions: CapabilityDimension[] = [];
  const effectiveWeights: Record<CapabilityDimension, number> = {
    reasoning: 0,
    coding: 0,
    chinese_long_context: 0,
    anti_hallucination: 0,
    instruction_tool: 0,
    multimodal_ocr: 0,
  };

  let validWeightSum = 0;
  for (const dim of CAPABILITY_DIMENSIONS) {
    const score = model.benchmarks[dim];
    const w = Number.isFinite(weights[dim]) ? Math.max(0, weights[dim]) : 0;
    if (score === null) {
      missingDimensions.push(dim);
    } else if (w > 0) {
      validWeightSum += w;
    }
  }

  if (validWeightSum > 0) {
    let weightedSum = 0;
    for (const dim of CAPABILITY_DIMENSIONS) {
      const score = model.benchmarks[dim];
      const w = Number.isFinite(weights[dim]) ? Math.max(0, weights[dim]) : 0;
      if (score !== null && w > 0) {
        const normalizedW = w / validWeightSum;
        effectiveWeights[dim] = normalizedW;
        weightedSum += score * normalizedW;
      }
    }
    return {
      capability_score: round2(clamp(weightedSum, 0, 100)),
      effective_weights: effectiveWeights,
      missing_dimensions: missingDimensions,
    };
  }

  // 极端兜底：所有有权重的维度均为空值时，使用模型其余非空维度等权均值，绝不产生 NaN
  const availableDims = CAPABILITY_DIMENSIONS.filter(
    (dim) => model.benchmarks[dim] !== null,
  );
  if (availableDims.length > 0) {
    const equalW = 1 / availableDims.length;
    let sum = 0;
    for (const dim of availableDims) {
      effectiveWeights[dim] = equalW;
      sum += (model.benchmarks[dim] as number) * equalW;
    }
    return {
      capability_score: round2(clamp(sum, 0, 100)),
      effective_weights: effectiveWeights,
      missing_dimensions: missingDimensions,
    };
  }

  // 终极安全兜底（正常 Schema 下不会触发，保障全链路零 NaN）
  return {
    capability_score: 50,
    effective_weights: effectiveWeights,
    missing_dimensions: missingDimensions,
  };
}

/**
 * 计算等效综合单价 P（元 / 百万 Token）及月度成本估算。
 * 针对外部 MaaS API，按场景前缀缓存命中率计入 Prompt Caching 输入折扣（命中部分享 75% 折扣），
 * 与私有化分布式 KV Cache 保持同一估算口径。
 */
export function computeEffectivePriceAndMonthlyCost(
  model: ModelEntry,
  traffic: TranslatedTraffic,
  ascendSizing: AscendSizingResult | null,
  prefixCacheHitRate = 0,
): {
  unitPriceCnyPerM: number;
  monthlyCostCny: number;
  monthlyCostRangeCny: [number, number];
} {
  if (model.is_open_weight && ascendSizing) {
    return {
      unitPriceCnyPerM: Math.max(0.05, ascendSizing.effective_unit_price_cny_per_m),
      monthlyCostCny: ascendSizing.monthly_tco_cny,
      monthlyCostRangeCny: ascendSizing.monthly_tco_range_cny,
    };
  }

  const pricing = model.api_pricing_cny_per_m ?? { input: 5, output: 15 };
  const safeHitRate = clamp(prefixCacheHitRate, 0, 0.9);
  // 主流 MaaS（Claude / OpenAI / Gemini / DeepSeek）均支持前缀缓存折扣（命中部分折减约 75%）
  const effectiveInputPrice = pricing.input * (1 - 0.75 * safeHitRate);

  const rIn = Math.max(0.01, traffic.io_ratio);
  const rOut = 1;
  const pMaas =
    (rIn * effectiveInputPrice + rOut * pricing.output) / (rIn + rOut);

  const monthlyCost =
    (traffic.monthly_input_tokens / 1_000_000) * effectiveInputPrice +
    (traffic.monthly_output_tokens / 1_000_000) * pricing.output;

  const roundedMonthly = Math.round(monthlyCost);
  return {
    unitPriceCnyPerM: round2(Math.max(0.05, pMaas)),
    monthlyCostCny: roundedMonthly,
    monthlyCostRangeCny: [
      Math.round(roundedMonthly * 0.9),
      Math.round(roundedMonthly * 1.1),
    ],
  };
}

/**
 * 对数归一化成本分（GEMINI.md 3.3）：
 * CostScore = clamp(100 × (ln(P_max) - ln(P)) / (ln(P_max) - ln(P_min)), 0, 100)
 */
export function computeLogCostScore(
  price: number,
  pMin: number,
  pMax: number,
): number {
  const safeP = Math.max(0.01, Number.isFinite(price) ? price : 1);
  const safeMin = Math.max(0.01, Number.isFinite(pMin) ? pMin : 1);
  const safeMax = Math.max(safeMin, Number.isFinite(pMax) ? pMax : safeMin);

  const lnMin = Math.log(safeMin);
  const lnMax = Math.log(safeMax);
  const denom = lnMax - lnMin;

  // 安全边界兜底：当候选池仅 1 个模型或所有模型单价相等时避免 0/0 NaN
  if (Math.abs(denom) < 1e-9) {
    return 80;
  }

  const raw = (100 * (lnMax - Math.log(safeP))) / denom;
  return round2(clamp(raw, 0, 100));
}

/**
 * 速度与稳定性分（0–100）：按 PRD 4.3 分段映射 TTFT，同时结合 TPOT（单字延迟）、TTOT（总生成耗时）
 * 以及核心链路高可用约束下的限流风险（429），离线批处理场景速度权重置为 0。
 */
export function computeSpeedScore(
  ttftMs: number,
  workload: WorkloadConfig,
  model?: ModelEntry,
  estimatedTpotMs?: number,
  estimatedTtotMs?: number,
): number {
  if (
    workload.traffic.is_offline_batch ||
    (workload.traffic.ttft_limit_ms === null &&
      workload.traffic.tpot_limit_ms === null &&
      workload.traffic.ttot_limit_ms === null)
  ) {
    return 100;
  }

  const safeTtft = Math.max(50, Number.isFinite(ttftMs) ? ttftMs : 1500);
  let base: number;

  if (safeTtft <= 500) {
    base = 95 + (5 * (500 - safeTtft)) / 500;
  } else if (safeTtft <= 1500) {
    base = 75 + (20 * (1500 - safeTtft)) / 1000;
  } else if (safeTtft <= 3000) {
    base = 50 + (25 * (3000 - safeTtft)) / 1500;
  } else {
    base = clamp((50 * 3000) / safeTtft, 15, 50);
  }

  const ttftLimit = workload.traffic.ttft_limit_ms;
  if (ttftLimit !== null && ttftLimit > 0 && safeTtft > ttftLimit) {
    const overrunRatio = Math.min(1, (safeTtft - ttftLimit) / ttftLimit);
    base -= 15 * overrunRatio;
  }

  // TPOT（单 Token 生成延迟，ms/tok）SLA 扣分
  const tpotLimit = workload.traffic.tpot_limit_ms;
  if (
    tpotLimit !== null &&
    tpotLimit > 0 &&
    estimatedTpotMs !== undefined &&
    Number.isFinite(estimatedTpotMs) &&
    estimatedTpotMs > tpotLimit
  ) {
    const overrunRatio = Math.min(1, (estimatedTpotMs - tpotLimit) / tpotLimit);
    base -= 18 * overrunRatio;
  }

  // TTOT（端到端总输出耗时，ms）SLA 扣分
  const ttotLimit = workload.traffic.ttot_limit_ms;
  if (
    ttotLimit !== null &&
    ttotLimit > 0 &&
    estimatedTtotMs !== undefined &&
    Number.isFinite(estimatedTtotMs) &&
    estimatedTtotMs > ttotLimit
  ) {
    const overrunRatio = Math.min(1, (estimatedTtotMs - ttotLimit) / ttotLimit);
    base -= 12 * overrunRatio;
  }

  if (model) {
    // 交互式高吞吐加成/慢生成惩罚（如高频 AI Coding 逐文件输出对 TPS 敏感）
    const tps = model.latency_profile.tps_p50;
    if (tps >= 110) {
      base += 4;
    } else if (tps < 50) {
      base -= 8;
    }

    // 核心链路要求主备容灾/不容忍限流时，对高峰高限流风险 API 扣减稳定性分
    if (workload.constraints.require_ha_failover) {
      if (model.latency_profile.rate_limit_risk === "high") {
        base -= 25;
      } else if (model.latency_profile.rate_limit_risk === "medium") {
        base -= 8;
      }
    }
  }

  return round2(clamp(base, 0, 100));
}

/**
 * 最终综合推荐分（GEMINI.md 3.3）：
 * FinalScore = (0.4 + 0.5 × alpha) × CapabilityScore + (0.6 - 0.5 × alpha) × (0.65 × CostScore + 0.35 × SpeedScore)
 * （离线批处理场景速度权重置为 0，成本项权重为 1.0）
 */
export function computeFinalScore(
  capabilityScore: number,
  costScore: number,
  speedScore: number,
  alpha: number,
  isOfflineBatch: boolean,
): number {
  const safeAlpha = clamp(alpha, 0, 1);
  const capWeight = 0.4 + 0.5 * safeAlpha;
  const effWeight = 0.6 - 0.5 * safeAlpha;
  const efficiencySubScore = isOfflineBatch
    ? costScore
    : 0.65 * costScore + 0.35 * speedScore;

  return round2(
    clamp(capWeight * capabilityScore + effWeight * efficiencySubScore, 0, 100),
  );
}

/**
 * 市场全局参考单价上下界（元 / 百万 Token），防止仅剩少数顶级模型时将旗舰单价人为压至 0 分造成量纲失真。
 */
const MARKET_PRICE_FLOOR_CNY = 0.5;
const MARKET_PRICE_CEIL_CNY = 120;

/**
 * 对合格候选池进行全链路量化打分并按综合推荐分降序排序。
 */
export function scoreAndRankCandidates(
  eligibleModels: ModelEntry[],
  workload: WorkloadConfig,
  traffic: TranslatedTraffic,
  hardwareRegistry: HardwareRegistry,
): ScoredCandidate[] {
  if (eligibleModels.length === 0) {
    return [];
  }

  const prepped = eligibleModels.map((model) => {
    const ascendSizing = model.is_open_weight
      ? estimateAscendCompute(model, workload, traffic, hardwareRegistry)
      : null;

    const cap = computeCapabilityScore(model, workload.capability_weights);
    const priceInfo = computeEffectivePriceAndMonthlyCost(
      model,
      traffic,
      ascendSizing,
      workload.traffic.prefix_cache_hit_rate,
    );
    const estimatedTtftMs =
      ascendSizing?.optimized_ttft_ms ?? model.latency_profile.ttft_ms_p50;
    const estimatedTpotMs =
      ascendSizing?.estimated_tpot_ms ??
      round2(1000 / Math.max(1, model.latency_profile.tps_p50));
    const estimatedTtotMs =
      ascendSizing?.estimated_ttot_ms ??
      Math.round(
        estimatedTtftMs + estimatedTpotMs * traffic.avg_output_tokens_per_call,
      );

    return {
      model,
      ascendSizing,
      cap,
      priceInfo,
      estimatedTtftMs,
      estimatedTpotMs,
      estimatedTtotMs,
    };
  });

  const prices = prepped.map((p) => p.priceInfo.unitPriceCnyPerM);
  const pMin = Math.min(MARKET_PRICE_FLOOR_CNY, ...prices);
  const pMax = Math.max(MARKET_PRICE_CEIL_CNY, ...prices);

  const scored: ScoredCandidate[] = prepped.map((item) => {
    const costScore = computeLogCostScore(
      item.priceInfo.unitPriceCnyPerM,
      pMin,
      pMax,
    );
    const speedScore = computeSpeedScore(
      item.estimatedTtftMs,
      workload,
      item.model,
      item.estimatedTpotMs,
      item.estimatedTtotMs,
    );
    const finalScore = computeFinalScore(
      item.cap.capability_score,
      costScore,
      speedScore,
      workload.alpha,
      workload.traffic.is_offline_batch,
    );

    return {
      model: item.model,
      capability_score: item.cap.capability_score,
      effective_weights: item.cap.effective_weights,
      missing_dimensions: item.cap.missing_dimensions,
      cost_score: costScore,
      speed_score: speedScore,
      final_score: finalScore,
      effective_unit_price_cny_per_m: item.priceInfo.unitPriceCnyPerM,
      monthly_cost_cny: item.priceInfo.monthlyCostCny,
      monthly_cost_range_cny: item.priceInfo.monthlyCostRangeCny,
      estimated_ttft_ms: item.estimatedTtftMs,
      estimated_tpot_ms: item.estimatedTpotMs,
      estimated_ttot_ms: item.estimatedTtotMs,
      ascend_sizing: item.ascendSizing,
    };
  });

  return scored.sort((a, b) => {
    if (b.final_score !== a.final_score) return b.final_score - a.final_score;
    if (b.capability_score !== a.capability_score) {
      return b.capability_score - a.capability_score;
    }
    return a.monthly_cost_cny - b.monthly_cost_cny;
  });
}

/**
 * 提取最多 2 个帕累托备选方案：
 * - 高配前沿备选：能力分高于主推，展示分差与月度成本增量
 * - 低成本平替备选：月成本显著低于主推，展示分差与月度节省金额
 */
export function extractParetoAlternatives(
  ranked: ScoredCandidate[],
): ParetoAlternative[] {
  if (ranked.length <= 1) return [];

  const primary = ranked[0];
  const others = ranked.slice(1);
  const alternatives: ParetoAlternative[] = [];

  // 1. 高配前沿备选：能力分最高且高于主推的模型
  const higherCapCandidates = others
    .filter((c) => c.capability_score > primary.capability_score + 0.3)
    .sort((a, b) => {
      if (b.capability_score !== a.capability_score) {
        return b.capability_score - a.capability_score;
      }
      return a.monthly_cost_cny - b.monthly_cost_cny;
    });

  const formatInt = (n: number) =>
    Math.round(n)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (higherCapCandidates.length > 0) {
    const highSpec = higherCapCandidates[0];
    const capDelta = round2(
      highSpec.capability_score - primary.capability_score,
    );
    const costDelta = highSpec.monthly_cost_cny - primary.monthly_cost_cny;
    const costDeltaPct =
      primary.monthly_cost_cny > 0
        ? round2((costDelta / primary.monthly_cost_cny) * 100)
        : 0;

    alternatives.push({
      role: "high_spec",
      label: "高配前沿备选",
      candidate: highSpec,
      capability_delta: capDelta,
      monthly_cost_delta_cny: costDelta,
      monthly_cost_delta_pct: costDeltaPct,
      summary: `能力分提升 +${capDelta.toFixed(1)} 分，月度预估成本${costDelta >= 0 ? `增加 ¥${formatInt(costDelta)}` : `反而降低 ¥${formatInt(Math.abs(costDelta))}`}`,
    });
  }

  // 2. 低成本平替备选：月成本低于主推（优先节省 25%+ 且综合分靠前的候选）
  const usedIds = new Set(alternatives.map((a) => a.candidate.model.model_id));
  const cheaperCandidates = others
    .filter(
      (c) =>
        !usedIds.has(c.model.model_id) &&
        c.monthly_cost_cny < primary.monthly_cost_cny * 0.9,
    )
    .sort((a, b) => {
      // 优先选择兼顾成本降幅与能力保持的帕累托最优平替
      const scoreA =
        ((primary.monthly_cost_cny - a.monthly_cost_cny) /
          Math.max(1, primary.monthly_cost_cny)) *
          60 +
        a.capability_score * 0.4;
      const scoreB =
        ((primary.monthly_cost_cny - b.monthly_cost_cny) /
          Math.max(1, primary.monthly_cost_cny)) *
          60 +
        b.capability_score * 0.4;
      return scoreB - scoreA;
    });

  if (cheaperCandidates.length > 0) {
    const lowCost = cheaperCandidates[0];
    const capDelta = round2(
      lowCost.capability_score - primary.capability_score,
    );
    const costDelta = lowCost.monthly_cost_cny - primary.monthly_cost_cny;
    const savingsPct =
      primary.monthly_cost_cny > 0
        ? round2((Math.abs(costDelta) / primary.monthly_cost_cny) * 100)
        : 0;

    alternatives.push({
      role: "low_cost",
      label: "低成本平替备选",
      candidate: lowCost,
      capability_delta: capDelta,
      monthly_cost_delta_cny: costDelta,
      monthly_cost_delta_pct: -savingsPct,
      summary: `月度预估成本下降 ${savingsPct.toFixed(0)}%（省 ¥${formatInt(Math.abs(costDelta))}/月），核心能力分差 ${capDelta >= 0 ? `+${capDelta.toFixed(1)}` : capDelta.toFixed(1)} 分`,
    });
  }

  return alternatives;
}
