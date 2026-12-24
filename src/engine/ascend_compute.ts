import type {
  FormFactor,
  HardwareRegistry,
  HardwareSku,
  ModelEntry,
} from "@/schemas";
import type {
  AscendSizingResult,
  TranslatedTraffic,
  WorkloadConfig,
} from "./types";

const QUANT_BYTE_FACTORS: Record<"FP16" | "FP8" | "INT8" | "INT4", number> = {
  FP16: 2.2,
  FP8: 1.15,
  INT8: 1.15,
  INT4: 0.65,
};

const QUANT_SPEED_MULTIPLIER: Record<"FP16" | "FP8" | "INT8" | "INT4", number> = {
  FP16: 1.0,
  FP8: 1.35,
  INT8: 1.25,
  INT4: 1.65,
};

const FORM_FACTOR_LABELS: Record<FormFactor, string> = {
  standard_8card: "普通 8 卡服务器形态（机内 HCCS + 跨机 RoCE）",
  superpod_air: "风冷超节点形态（Atlas 850E，无需液冷改造）",
  superpod_liquid: "液冷整机柜超节点（Atlas 900 A3 / Atlas 950 SuperPoD）",
};

const FORM_FACTOR_TCO_OVERHEAD: Record<FormFactor, number> = {
  standard_8card: 1.0,
  superpod_air: 1.08,
  superpod_liquid: 1.12,
};

/**
 * 商用昇腾服务器按整机节点采购（最小 1 台整机 = cardsPerNode，默认 8 卡起步），
 * 严禁推荐市场上无法采购的 1/2/4 张散卡配置。
 */
function roundUpToCardStep(rawCards: number, cardsPerNode: number): number {
  const nodeSize = Math.max(8, Math.round(cardsPerNode));
  const safeCards = Math.max(1, Math.ceil(rawCards));
  return Math.ceil(safeCards / nodeSize) * nodeSize;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function findSku(registry: HardwareRegistry, chipId: string): HardwareSku {
  const found = registry.skus.find((s) => s.chip_id === chipId);
  if (!found) {
    return registry.skus[0];
  }
  return found;
}

function selectPrimarySku(
  model: ModelEntry,
  workload: WorkloadConfig,
  traffic: TranslatedTraffic,
  registry: HardwareRegistry,
): HardwareSku {
  if (workload.ascend.preferred_chip !== "auto") {
    return findSku(registry, workload.ascend.preferred_chip);
  }

  const paramsB = model.total_params_b ?? 32;
  const isLargeMoE = model.architecture === "moe" && paramsB >= 200;

  if (isLargeMoE) {
    // 大参数 MoE（如 235B / 671B）：优先 950DT（支持 FP8 + 96GB HBM + 风冷/液冷超节点），中等 MoE 也可配 910C
    if (
      paramsB >= 400 ||
      workload.ascend.enable_pd_1to1 ||
      workload.ascend.air_cooled_only
    ) {
      return findSku(registry, "950dt_96g_hbm");
    }
    return findSku(registry, "910c_64g");
  }

  if (paramsB <= 14) {
    return findSku(registry, "910b_32g");
  }

  // 27B–72B 中等模型：常规 64K 优先单机 910B 64G（性价比最优）；仅高并发或超长文（≥128K）且参数 ≥40B 才升配 950DT/910C
  if (
    paramsB >= 40 &&
    workload.ascend.enable_pd_1to1 &&
    (traffic.peak_qps >= 8 || workload.constraints.required_context_k >= 128)
  ) {
    return findSku(registry, "950dt_96g_hbm");
  }

  if (traffic.peak_qps >= 15) {
    return findSku(registry, "910c_64g");
  }

  return findSku(registry, "910b_64g");
}

function selectQuantization(
  model: ModelEntry,
  sku: HardwareSku,
): "FP16" | "FP8" | "INT8" | "INT4" {
  const supportsFp8 =
    sku.supported_quantizations.includes("FP8") ||
    sku.supported_quantizations.includes("HiF8");
  const paramsB = model.total_params_b ?? 32;

  if (supportsFp8) {
    return "FP8";
  }

  // 910B / 910C 仅原生支持 FP16 / BF16 / INT8
  if (paramsB >= 70 || model.default_quantization === "INT8") {
    return "INT8";
  }

  return "FP16";
}

function selectFormFactor(
  model: ModelEntry,
  sku: HardwareSku,
  estimatedMinVramGb: number,
  workload: WorkloadConfig,
  traffic: TranslatedTraffic,
): { formFactor: FormFactor; fallbackNote: string | null } {
  const { form_factor, air_cooled_only } = workload.ascend;
  const supported = sku.supported_form_factors;
  const singleNodeVram = sku.vram_gb * sku.cards_per_node;

  if (form_factor !== "auto") {
    // 若用户显式开启无液冷改造约束但选择了液冷超节点，优先降级到风冷超节点或普通 8 卡
    if (air_cooled_only && form_factor === "superpod_liquid") {
      if (supported.includes("superpod_air")) {
        return {
          formFactor: "superpod_air",
          fallbackNote:
            "已开启无液冷机房约束，自动由液冷超节点切换为风冷超节点（Atlas 850E）。",
        };
      }
      return {
        formFactor: "standard_8card",
        fallbackNote: `${sku.display_name} 无风冷超节点形态且受无液冷约束，自动回退为普通 8 卡服务器形态。`,
      };
    }

    if (supported.includes(form_factor)) {
      return { formFactor: form_factor, fallbackNote: null };
    }

    // SKU 不支持所选形态时的优雅降级
    if (form_factor === "superpod_air" && supported.includes("superpod_liquid") && !air_cooled_only) {
      return {
        formFactor: "superpod_liquid",
        fallbackNote: `${sku.display_name} 仅支持液冷超节点（Atlas 900 A3），已自动切换。`,
      };
    }

    if (supported.includes("standard_8card")) {
      return {
        formFactor: "standard_8card",
        fallbackNote: `${sku.display_name} 仅支持普通 8 卡服务器形态，已自动回退。`,
      };
    }

    const fallbackForm = supported[0] ?? "superpod_liquid";
    return {
      formFactor: fallbackForm,
      fallbackNote: `${sku.display_name} 仅支持${FORM_FACTOR_LABELS[fallbackForm]}，已自动切换。`,
    };
  }

  // 自动形态推荐：大参数 MoE、超长上下文、超单机显存或超高并发优先超节点
  const paramsB = model.total_params_b ?? 32;
  const needsSuperpod =
    (model.architecture === "moe" && paramsB >= 200) ||
    workload.constraints.required_context_k >= 64 ||
    estimatedMinVramGb > singleNodeVram * 0.85 ||
    traffic.estimated_peak_concurrency >= 32;

  if (needsSuperpod) {
    if (air_cooled_only) {
      if (supported.includes("superpod_air")) {
        return { formFactor: "superpod_air", fallbackNote: null };
      }
      if (supported.includes("standard_8card")) {
        return {
          formFactor: "standard_8card",
          fallbackNote: `${sku.display_name} 不支持风冷超节点，在无液冷约束下采用普通 8 卡形态。`,
        };
      }
    }

    if (supported.includes("superpod_liquid")) {
      return { formFactor: "superpod_liquid", fallbackNote: null };
    }
    if (supported.includes("superpod_air")) {
      return { formFactor: "superpod_air", fallbackNote: null };
    }
  }

  if (supported.includes("standard_8card")) {
    return { formFactor: "standard_8card", fallbackNote: null };
  }
  const defaultSupported = supported[0] ?? "superpod_liquid";
  return {
    formFactor: defaultSupported,
    fallbackNote: `${sku.display_name} 为液冷整机柜形态，已自动匹配${FORM_FACTOR_LABELS[defaultSupported]}。`,
  };
}

/**
 * 昇腾国产化算力匹配与推理加速量化引擎（无状态纯函数）。
 *
 * 严格实现 GEMINI.md 铁律：
 * - 显存估算：参数量(B) × 量化字节系数(FP16=2.2, FP8/HiF8=1.15, INT4/FP4=0.65) + 并发 KV Cache 预留
 * - 分布式 KV Cache TTFT 削减：优化后 TTFT ≈ 原始 TTFT × (1 - 0.75 × 前缀命中率)
 * - 有效吞吐汇总：单卡基准吞吐 × 卡数 × 形态通信效率系数 × PD分离增益系数 × 分布式KVCache增益系数
 * - PD 分离仅支持固定 1:1 配比（950 系列为 950PR+950DT 异构 1:1 黄金配比；910B/910C 为同构 1:1）
 * - 小流量单机可满足时，必须提示"当前流量规模单机混部更省钱，建议关闭 PD 分离"
 */
function estimateAscendComputeSingle(
  model: ModelEntry,
  workload: WorkloadConfig,
  traffic: TranslatedTraffic,
  registry: HardwareRegistry,
): AscendSizingResult | null {
  if (!model.is_open_weight || model.total_params_b === null) {
    return null;
  }

  const primarySku = selectPrimarySku(model, workload, traffic, registry);
  const quantization = selectQuantization(model, primarySku);
  const quantByteFactor = QUANT_BYTE_FACTORS[quantization];

  const paramsB = model.total_params_b;
  const activeParamsB = model.active_params_b ?? paramsB;

  // 1. 显存估算
  const modelWeightsVramGb = paramsB * quantByteFactor;
  const effectiveContextK = Math.min(
    model.max_context_k,
    Math.max(4, workload.constraints.required_context_k),
  );
  const kvGbPerConcurrentReq = Math.max(
    0.4,
    (activeParamsB / 32) * (effectiveContextK / 32) * 1.6,
  );
  const rawKvCacheVramGb =
    traffic.estimated_peak_concurrency * kvGbPerConcurrentReq;

  const distKvEnabled = workload.ascend.enable_dist_kv_cache;
  const prefixHitRate = clamp(
    workload.traffic.prefix_cache_hit_rate,
    0,
    0.95,
  );

  // 开启分布式 KV Cache 后按前缀命中率折减单卡 HBM KV 占用（最多折减 60% * 命中率）
  const kvHbmReductionRatio = distKvEnabled ? 0.6 * prefixHitRate : 0;
  const kvCacheVramGb = rawKvCacheVramGb * (1 - kvHbmReductionRatio);
  const kvCacheHbmSavingsGb = rawKvCacheVramGb - kvCacheVramGb;
  const estimatedMinVramGb = modelWeightsVramGb + kvCacheVramGb;

  // 2. 部署形态判定（普通 8 卡 / 风冷超节点 / 液冷超节点）
  const { formFactor, fallbackNote } = selectFormFactor(
    model,
    primarySku,
    estimatedMinVramGb,
    workload,
    traffic,
  );

  const firstSupportedForm = primarySku.supported_form_factors[0] ?? "standard_8card";
  const commEfficiencyFactor =
    primarySku.comm_efficiency_factor[formFactor] ??
    primarySku.comm_efficiency_factor[firstSupportedForm] ??
    0.7;

  // 3. 分布式 KV Cache 性能与 TTFT 增益
  const distKvGainFactor = distKvEnabled
    ? 1 + (primarySku.dist_kv_gain_cap - 1) * clamp(prefixHitRate / 0.8, 0, 1)
    : 1.0;

  // 4. 固定 1:1 PD 分离配比判定（950 系列为异构 1:1，910B/910C 为同构 1:1）
  const pdAutoRecommended =
    traffic.avg_input_tokens_per_call >= 4000 ||
    (!workload.traffic.is_offline_batch &&
      traffic.estimated_peak_concurrency >= 12);

  const pdEnabled = workload.ascend.enable_pd_1to1;
  const isHeterogeneous950 =
    pdEnabled &&
    (primarySku.chip_family === "950pr" || primarySku.chip_family === "950dt");

  let partnerSku: HardwareSku | null = null;
  let prefillSku = primarySku;
  let decodeSku = primarySku;

  if (isHeterogeneous950) {
    prefillSku = findSku(registry, "950pr_84g_ddr5");
    decodeSku = findSku(registry, "950dt_96g_hbm");
    partnerSku =
      primarySku.chip_id === prefillSku.chip_id ? decodeSku : prefillSku;
  }

  const pdMode: AscendSizingResult["pd_mode"] = !pdEnabled
    ? "disabled"
    : isHeterogeneous950
      ? "heterogeneous_1to1_950"
      : "homogeneous_1to1";

  const pdGainFactor = pdEnabled
    ? (primarySku.pd_1to1_gain_factor[formFactor] ??
      primarySku.pd_1to1_gain_factor[firstSupportedForm] ??
      1.15)
    : 1.0;

  // 5. 单卡基准吞吐（按激活参数与量化系数折算，充分体现 3B–8B 小体量与低激活 MoE 的高吞吐经济性）
  const singleCardBaseTps =
    primarySku.base_tokens_per_sec_70b_equiv *
    (70 / Math.max(activeParamsB, 3)) *
    QUANT_SPEED_MULTIPLIER[quantization];

  // 6. 卡数估算：先算不开启 PD 的基线混部卡数，用于判断是否属于"单机即可吃满的小流量"
  const usableVramPerCard = primarySku.vram_gb * 0.85;
  const cardsForVramNoPd = roundUpToCardStep(
    estimatedMinVramGb / usableVramPerCard,
    primarySku.cards_per_node,
  );
  const effectivePerCardTpsNoPd =
    singleCardBaseTps * commEfficiencyFactor * distKvGainFactor;
  const cardsForThroughputNoPd = roundUpToCardStep(
    traffic.peak_output_tps_required / Math.max(effectivePerCardTpsNoPd, 1),
    primarySku.cards_per_node,
  );
  const baseCardsNoPd = Math.max(cardsForVramNoPd, cardsForThroughputNoPd);

  const singleNodeMaxTps =
    effectivePerCardTpsNoPd * primarySku.cards_per_node;
  const fitsSingleNodeComfortably =
    baseCardsNoPd <= primarySku.cards_per_node &&
    traffic.peak_output_tps_required <= singleNodeMaxTps * 0.85;

  let recommendedCards: number;
  let prefillCards = 0;
  let decodeCards = 0;
  let pdSmallTrafficWarning: string | null = null;

  if (pdEnabled) {
    // 严格 1:1 配比：Prefill 侧与 Decode 侧各至少装下完整模型权重，且卡数相等。
    // - 异构 1:1（950PR + 950DT）：属于两款不同芯片独立整机，单侧至少 1 台整机（8P + 8D = 2 台 16 卡起）。
    // - 同构 1:1（910B / 910C / 同型自定义机）：若单侧 4 卡（半机）装得下权重+KV 且单机 8 卡吞吐足够，
    //   支持 1 台 8 卡整机内做 4P + 4D（机内 HCCS 高速互联），整机采购仍为 1 台 8 卡，严禁散卡。
    const nodeSize = Math.max(8, Math.round(primarySku.cards_per_node));
    const halfNode = Math.floor(nodeSize / 2);
    const minSideVram = Math.min(prefillSku.vram_gb, decodeSku.vram_gb) * 0.85;
    const effectivePerCardTpsWithPd =
      singleCardBaseTps *
      commEfficiencyFactor *
      pdGainFactor *
      distKvGainFactor;

    const rawCardsPerSideForWeights = modelWeightsVramGb / minSideVram;
    const rawCardsPerSideForVram =
      (modelWeightsVramGb + kvCacheVramGb * 0.55) / minSideVram;
    const rawCardsPerSideForThroughput =
      traffic.peak_output_tps_required / Math.max(effectivePerCardTpsWithPd, 1) / 2;
    const rawCardsPerSide = Math.max(
      rawCardsPerSideForWeights,
      rawCardsPerSideForVram,
      rawCardsPerSideForThroughput,
    );

    let cardsPerSide: number;
    if (!isHeterogeneous950 && rawCardsPerSide <= halfNode) {
      // 同构单机内 4P + 4D（合计 1 台 8 卡整机）
      cardsPerSide = halfNode;
    } else {
      // 跨机整机配对（8P+8D、16P+16D...）
      cardsPerSide = roundUpToCardStep(rawCardsPerSide, nodeSize);
    }

    prefillCards = cardsPerSide;
    decodeCards = cardsPerSide;
    recommendedCards = prefillCards + decodeCards;

    if (fitsSingleNodeComfortably && recommendedCards > baseCardsNoPd) {
      pdSmallTrafficWarning = "当前流量规模单机混部更省钱，建议关闭 PD 分离";
    }
  } else {
    recommendedCards = baseCardsNoPd;
  }

  const recommendedNodes = Math.max(
    1,
    Math.ceil(recommendedCards / primarySku.cards_per_node),
  );

  // 7. 集群有效吞吐（严格按 GEMINI.md 2.3 公式汇总，使用与白盒展示一致的因子确保可验算）
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  const reportedSingleCardBaseTps = round2(singleCardBaseTps);
  const reportedPdGainFactor = round3(pdGainFactor);
  const reportedDistKvGainFactor = round3(distKvGainFactor);

  const totalAccelerationMultiplier =
    commEfficiencyFactor * reportedPdGainFactor * reportedDistKvGainFactor;
  const clusterEffectiveTps =
    reportedSingleCardBaseTps * recommendedCards * totalAccelerationMultiplier;

  // 8. 分布式 KV Cache TTFT 削减（严格按 GEMINI.md 2.3 公式）及单路 TPOT / TTOT 估算
  const rawTtftMs = model.latency_profile.ttft_ms_p50;
  const optimizedTtftMs = distKvEnabled
    ? Math.max(50, rawTtftMs * (1 - 0.75 * prefixHitRate))
    : rawTtftMs;
  const ttftReductionPct =
    rawTtftMs > 0 ? ((rawTtftMs - optimizedTtftMs) / rawTtftMs) * 100 : 0;

  // 单路生成速率（tok/s）：受模型基准 TPS、1:1 PD 消除干扰增益（+18%）及超节点带宽加成影响，同时受集群并发均值制约
  const pdDecodeBoost = pdEnabled ? (isHeterogeneous950 ? 1.25 : 1.15) : 1.0;
  const formDecodeBoost = formFactor === "standard_8card" ? 1.0 : 1.1;
  const nominalStreamTps =
    model.latency_profile.tps_p50 * pdDecodeBoost * formDecodeBoost;
  const perConcurrencyClusterTps =
    clusterEffectiveTps / Math.max(1, traffic.estimated_peak_concurrency);
  const effectiveStreamTps = Math.max(
    8,
    Math.min(nominalStreamTps, perConcurrencyClusterTps * 1.15),
  );
  const estimatedTpotMs = round2(1000 / effectiveStreamTps);
  const estimatedTtotMs = Math.round(
    optimizedTtftMs + estimatedTpotMs * traffic.avg_output_tokens_per_call,
  );

  // 9. 月度 TCO 与硬件采购估算
  const formOverhead = FORM_FACTOR_TCO_OVERHEAD[formFactor];
  let monthlyTcoCny: number;
  let hardwareCapexEstCny: number;

  if (isHeterogeneous950) {
    monthlyTcoCny =
      (prefillCards * prefillSku.monthly_amortized_ops_cny +
        decodeCards * decodeSku.monthly_amortized_ops_cny) *
      formOverhead;
    hardwareCapexEstCny =
      (prefillCards * prefillSku.unit_price_est_cny +
        decodeCards * decodeSku.unit_price_est_cny) *
      formOverhead;
  } else {
    monthlyTcoCny =
      recommendedCards * primarySku.monthly_amortized_ops_cny * formOverhead;
    hardwareCapexEstCny =
      recommendedCards * primarySku.unit_price_est_cny * formOverhead;
  }

  // 10. 算力利用率估算（基于月总吞吐需求 / 集群有效工作时段吞吐能力）
  const monthlyActiveCapacityTokens =
    clusterEffectiveTps * (workload.traffic.active_hours_per_day * 3600) * 30;
  // 等效生成/计算负载折算：输出按 1.0，输入按 0.15 折算至输出吞吐等效口径
  const monthlyEquivalentLoadTokens =
    traffic.monthly_output_tokens + traffic.monthly_input_tokens * 0.15;
  const estimatedUtilizationPct = clamp(
    (monthlyEquivalentLoadTokens / Math.max(monthlyActiveCapacityTokens, 1)) *
      100,
    1,
    98,
  );

  const effectiveUnitPriceCnyPerM =
    monthlyTcoCny / Math.max(traffic.monthly_millions_tokens, 0.05);

  const pdRatioLabel = !pdEnabled
    ? "未开启（整机混部）"
    : isHeterogeneous950
      ? `异构 1:1（${prefillCards}P 950PR + ${decodeCards}D 950DT）`
      : recommendedNodes === 1
        ? `单机内 1:1（${prefillCards}P + ${decodeCards}D，机内 HCCS）`
        : `跨机 1:1（${prefillCards}P + ${decodeCards}D）`;

  return {
    primary_sku: primarySku,
    partner_sku: partnerSku,
    form_factor: formFactor,
    form_factor_label: FORM_FACTOR_LABELS[formFactor],
    form_factor_fallback_note: fallbackNote,
    quantization,
    quant_byte_factor: quantByteFactor,
    model_weights_vram_gb: round2(modelWeightsVramGb),
    kv_cache_vram_gb: round2(kvCacheVramGb),
    kv_cache_hbm_savings_gb: round2(kvCacheHbmSavingsGb),
    estimated_min_vram_gb: round2(estimatedMinVramGb),
    recommended_cards: recommendedCards,
    prefill_cards: prefillCards,
    decode_cards: decodeCards,
    recommended_nodes: recommendedNodes,
    pd_mode: pdMode,
    pd_ratio_label: pdRatioLabel,
    pd_auto_recommended: pdAutoRecommended,
    pd_small_traffic_warning: pdSmallTrafficWarning,
    dist_kv_enabled: distKvEnabled,
    prefix_cache_hit_rate: prefixHitRate,
    raw_ttft_ms: Math.round(rawTtftMs),
    optimized_ttft_ms: Math.round(optimizedTtftMs),
    ttft_reduction_pct: round2(ttftReductionPct),
    estimated_tpot_ms: estimatedTpotMs,
    estimated_ttot_ms: estimatedTtotMs,
    single_card_base_tps: reportedSingleCardBaseTps,
    comm_efficiency_factor: commEfficiencyFactor,
    pd_gain_factor: reportedPdGainFactor,
    dist_kv_gain_factor: reportedDistKvGainFactor,
    total_acceleration_multiplier: round2(totalAccelerationMultiplier),
    cluster_effective_tps: round2(clusterEffectiveTps),
    gain_contributions: {
      comm_efficiency_pct: round2(commEfficiencyFactor * 100),
      pd_1to1_pct: round2((reportedPdGainFactor - 1) * 100),
      dist_kv_pct: round2((reportedDistKvGainFactor - 1) * 100),
    },
    estimated_utilization_pct: round2(estimatedUtilizationPct),
    monthly_tco_cny: Math.round(monthlyTcoCny),
    monthly_tco_range_cny: [
      Math.round(monthlyTcoCny * 0.85),
      Math.round(monthlyTcoCny * 1.15),
    ],
    effective_unit_price_cny_per_m: round2(effectiveUnitPriceCnyPerM),
    hardware_capex_est_cny: Math.round(hardwareCapexEstCny),
    estimation_disclaimer:
      "基于公开规格与经验模型估算（真实负载可能存在 15%–30% 波动，建议结合 50–100 条黄金样本真机 PoC 校准）。",
  };
}

function describeSizingCompact(sz: AscendSizingResult): string {
  const skuLabel =
    sz.pd_mode === "heterogeneous_1to1_950" && sz.partner_sku
      ? "950PR+950DT 1:1 PD"
      : `${sz.primary_sku.display_name}${sz.pd_mode !== "disabled" ? " 1:1 PD" : " 混部"}`;
  return `${sz.recommended_nodes} 台（${sz.recommended_cards} 卡）${skuLabel}`;
}

/**
 * 昇腾国产化算力匹配入口：
 * - 若未设置采购总价上限或默认方案已在预算内，直接返回最优配置；
 * - 若设置了「硬件采购总价上限（CapEx）」且默认方案超预算，则自动在整机 8 卡起步前提下
 *   搜索满足预算的最高吞吐可行组合（关闭 PD 避免整机翻倍 / 回退普通 8 卡形态 / 选用更经济 SKU），
 *   并在白盒说明中清晰标注预算优化路径；若全部可行组合均超预算，则返回最低价可行方案供剪枝器留痕。
 */
export function estimateAscendCompute(
  model: ModelEntry,
  workload: WorkloadConfig,
  traffic: TranslatedTraffic,
  registry: HardwareRegistry,
): AscendSizingResult | null {
  const base = estimateAscendComputeSingle(model, workload, traffic, registry);
  if (!base) return null;

  const maxCapex = workload.constraints.max_hardware_capex_cny ?? null;
  if (
    maxCapex === null ||
    !Number.isFinite(maxCapex) ||
    maxCapex <= 0 ||
    base.hardware_capex_est_cny <= maxCapex
  ) {
    return base;
  }

  const candidateChips: string[] =
    workload.ascend.preferred_chip !== "auto"
      ? [workload.ascend.preferred_chip]
      : registry.skus
          .filter((s) => (s.vendor ?? "ascend") === "ascend")
          .map((s) => s.chip_id);

  const pdOptions: boolean[] = workload.ascend.enable_pd_1to1
    ? [true, false]
    : [false];

  const formOptions: Array<"auto" | FormFactor> =
    workload.ascend.form_factor === "standard_8card"
      ? ["standard_8card"]
      : [workload.ascend.form_factor, "standard_8card"];

  const feasibleWithinBudget: AscendSizingResult[] = [];
  let cheapestOverall: AscendSizingResult = base;

  for (const chipId of candidateChips) {
    for (const enablePd of pdOptions) {
      for (const ff of formOptions) {
        const trialWorkload: WorkloadConfig = {
          ...workload,
          ascend: {
            ...workload.ascend,
            preferred_chip: chipId,
            enable_pd_1to1: enablePd,
            form_factor: ff,
          },
        };
        const trial = estimateAscendComputeSingle(
          model,
          trialWorkload,
          traffic,
          registry,
        );
        if (!trial) continue;
        if (trial.hardware_capex_est_cny < cheapestOverall.hardware_capex_est_cny) {
          cheapestOverall = trial;
        }
        if (trial.hardware_capex_est_cny <= maxCapex) {
          feasibleWithinBudget.push(trial);
        }
      }
    }
  }

  if (feasibleWithinBudget.length === 0) {
    return cheapestOverall;
  }

  // 在预算内优先选集群有效吞吐最高、其次采购总价更低的整机方案
  feasibleWithinBudget.sort((a, b) => {
    if (Math.abs(b.cluster_effective_tps - a.cluster_effective_tps) > 1e-6) {
      return b.cluster_effective_tps - a.cluster_effective_tps;
    }
    return a.hardware_capex_est_cny - b.hardware_capex_est_cny;
  });

  const best = feasibleWithinBudget[0];
  const savedWan = (
    (base.hardware_capex_est_cny - best.hardware_capex_est_cny) /
    10000
  ).toFixed(1);
  const capexNote = `已按采购总价上限（≤ ¥${(maxCapex / 10000).toFixed(1)} 万）自动优化：由「${describeSizingCompact(base)}，¥${(base.hardware_capex_est_cny / 10000).toFixed(1)} 万」调整为「${describeSizingCompact(best)}，¥${(best.hardware_capex_est_cny / 10000).toFixed(1)} 万」，节省一次性投资 ¥${savedWan} 万。`;

  return {
    ...best,
    form_factor_fallback_note: best.form_factor_fallback_note
      ? `${capexNote} ${best.form_factor_fallback_note}`
      : capexNote,
  };
}
