import type {
  FormFactor,
  HardwareRegistry,
  HardwareSku,
  HardwareVendor,
  ModelEntry,
} from "@/schemas";

export type CalculatorQuantization = "FP16" | "FP8" | "INT8" | "INT4";
export type KvCacheQuantization = "FP16" | "FP8" | "INT8";

export interface ReverseSizingInput {
  model_name: string;
  source_model_id: string | null;
  architecture: "dense" | "moe";
  total_params_b: number;
  active_params_b: number;
  quantization: CalculatorQuantization;
  avg_input_tokens: number;
  avg_output_tokens: number;
  context_length_k: number;
  // 并发与 SLA（TTFT/TTFP、TPOT、TTOT/TTOP）
  concurrency: number;
  target_ttft_ms: number;
  target_tpot_ms: number;
  // P/D 分离参数（严格遵循 GEMINI.md：固定 1:1 配比）
  enable_pd_1to1: boolean;
  form_factor: FormFactor;
  // KV Cache 参数
  kv_cache_quant: KvCacheQuantization;
  enable_dist_kv_cache: boolean;
  prefix_cache_hit_rate: number;
  vram_utilization_cap: number;
}

export type BottleneckType =
  | "vram"
  | "bandwidth_tpot"
  | "compute_ttft"
  | "throughput";

export interface MinimumHardwareSpec {
  // 1. 显存需求
  quant_byte_factor: number;
  model_weights_vram_gb: number;
  kv_gb_per_request: number;
  raw_kv_cache_vram_gb: number;
  kv_cache_vram_gb: number;
  kv_cache_hbm_savings_gb: number;
  min_usable_vram_gb: number;
  framework_reserve_vram_gb: number;
  min_physical_vram_gb: number;
  pd_prefill_side_vram_gb: number | null;
  pd_decode_side_vram_gb: number | null;
  // 2. 带宽需求（TPOT / Decode 驱动）
  min_cluster_mem_bandwidth_tbps: number;
  // 3. 算力需求（TTFT / Prefill + Decode 驱动）
  prefill_compute_factor: number;
  min_effective_tflops: number;
  min_nominal_tflops: number;
  assumed_mfu: number;
  // 4. 吞吐与 SLA 联动指标
  target_stream_tps: number;
  target_ttot_ms: number;
  implied_peak_qps: number;
  required_prefill_tps: number;
  required_total_output_tps: number;
  // 5. 推荐互联与系统级最低门槛
  recommended_interconnect: string;
  primary_bottleneck: BottleneckType;
  primary_bottleneck_label: string;
  bottleneck_explanation: string;
}

export interface SkuMinimumOption {
  option_id: string;
  vendor: HardwareVendor;
  display_name: string;
  chip_id: string;
  partner_chip_id: string | null;
  is_heterogeneous_950: boolean;
  cards_per_node: number;
  single_card_tflops: number;
  effective_quantization: CalculatorQuantization;
  quant_note: string | null;
  effective_form_factor: FormFactor;
  form_factor_label: string;
  form_factor_note: string | null;
  // 最小可采购整机规模（严格按整机 nodes × cards_per_node，默认 8 卡/整柜起步）
  min_nodes: number;
  min_cards: number;
  prefill_cards: number;
  decode_cards: number;
  pd_layout_label: string;
  // 各维度理论最小卡数分解（用于白盒溯源）
  raw_cards_by_dim: {
    vram: number;
    bandwidth: number;
    compute: number;
    throughput: number;
  };
  limiting_factor: BottleneckType;
  limiting_factor_label: string;
  // 实际提供硬件物理参数
  provided_vram_gb: number;
  provided_bandwidth_tbps: number;
  provided_nominal_tflops: number;
  estimated_power_kw: number;
  // 加速系数与预估实测 SLA
  comm_efficiency_factor: number;
  pd_gain_factor: number;
  dist_kv_gain_factor: number;
  cluster_effective_tps: number;
  est_ttft_ms: number;
  est_tpot_ms: number;
  est_ttot_ms: number;
  meets_ttft: boolean;
  meets_tpot: boolean;
  meets_all_sla: boolean;
  // 成本估算
  hardware_capex_cny: number;
  monthly_tco_cny: number;
  pd_small_traffic_warning: string | null;
}

export interface ReverseSizingResult {
  normalized_input: ReverseSizingInput;
  min_hardware_spec: MinimumHardwareSpec;
  sku_options: SkuMinimumOption[];
  recommended_option: SkuMinimumOption | null;
  cheapest_option: SkuMinimumOption | null;
  small_traffic_pd_tip: string | null;
  compute_time_ms: number;
}

const QUANT_BYTE_FACTORS: Record<CalculatorQuantization, number> = {
  FP16: 2.2,
  FP8: 1.15,
  INT8: 1.15,
  INT4: 0.65,
};

const RAW_WEIGHT_BYTES_PER_PARAM: Record<CalculatorQuantization, number> = {
  FP16: 2.0,
  FP8: 1.0,
  INT8: 1.0,
  INT4: 0.5,
};

const QUANT_SPEED_MULTIPLIER: Record<CalculatorQuantization, number> = {
  FP16: 1.0,
  FP8: 1.35,
  INT8: 1.25,
  INT4: 1.65,
};

const KV_QUANT_MULTIPLIER: Record<KvCacheQuantization, number> = {
  FP16: 1.0,
  FP8: 0.55,
  INT8: 0.55,
};

const FORM_FACTOR_LABELS: Record<FormFactor, string> = {
  standard_8card: "普通 8 卡服务器（HCCS + RoCE）",
  superpod_air: "风冷超节点（Atlas 850E）",
  superpod_liquid: "液冷超节点（Atlas 900 A3 / 950 SuperPoD）",
};

const FORM_FACTOR_TCO_OVERHEAD: Record<FormFactor, number> = {
  standard_8card: 1.0,
  superpod_air: 1.08,
  superpod_liquid: 1.12,
};

const BOTTLENECK_LABELS: Record<BottleneckType, string> = {
  vram: "显存容量受限（VRAM-Bound）",
  bandwidth_tpot: "显存带宽 / TPOT 受限（Bandwidth-Bound）",
  compute_ttft: "Prefill 算力 / TTFT 受限（Compute-Bound）",
  throughput: "集群聚合吞吐受限（Throughput-Bound）",
};

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function round1(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10) / 10;
}

function round2(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 100) / 100;
}

function round3(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 1000) / 1000;
}

function nowMs(): number {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  ) {
    return performance.now();
  }
  return Date.now();
}

/**
 * 整机采购卡数向上取整（最小 1 台整机 = cardsPerNode，默认 8 卡起步，杜绝散卡推荐）。
 */
function roundUpToNodeCards(rawCards: number, cardsPerNode: number): number {
  const nodeSize = Math.max(8, Math.round(cardsPerNode));
  const safeCards = Math.max(1, Math.ceil(rawCards));
  return Math.ceil(safeCards / nodeSize) * nodeSize;
}

/**
 * 从入库开源模型创建默认算力反向测算输入参数。
 */
export function createReverseSizingInputFromModel(
  model: ModelEntry,
  overrides?: Partial<ReverseSizingInput>,
): ReverseSizingInput {
  const totalParams = model.total_params_b ?? 32;
  const isMoe = model.architecture === "moe";
  const activeParams = isMoe
    ? (model.active_params_b ?? Math.max(4, round1(totalParams * 0.1)))
    : totalParams;

  const defaultQuant: CalculatorQuantization =
    model.default_quantization === "FP16" ||
    model.default_quantization === "FP8" ||
    model.default_quantization === "INT8" ||
    model.default_quantization === "INT4"
      ? model.default_quantization
      : totalParams >= 70
        ? "FP8"
        : "FP16";

  const targetTpot = Math.max(
    12,
    Math.min(80, Math.round(1000 / Math.max(model.latency_profile.tps_p50, 15))),
  );
  const targetTtft = Math.max(
    400,
    Math.min(4000, Math.round(model.latency_profile.ttft_ms_p50 * 1.4)),
  );

  return {
    model_name: model.display_name,
    source_model_id: model.model_id,
    architecture: isMoe ? "moe" : "dense",
    total_params_b: totalParams,
    active_params_b: activeParams,
    quantization: defaultQuant,
    avg_input_tokens: 4096,
    avg_output_tokens: 1024,
    context_length_k: Math.min(model.max_context_k, 32),
    concurrency: 32,
    target_ttft_ms: targetTtft,
    target_tpot_ms: targetTpot,
    enable_pd_1to1: totalParams >= 100,
    form_factor: totalParams >= 200 ? "superpod_air" : "standard_8card",
    kv_cache_quant: "FP8",
    enable_dist_kv_cache: true,
    prefix_cache_hit_rate: 0.45,
    vram_utilization_cap: 0.85,
    ...overrides,
  };
}

function normalizeInput(raw: ReverseSizingInput): ReverseSizingInput {
  const totalParamsB = clamp(raw.total_params_b, 0.5, 5000);
  const architecture = raw.architecture === "moe" ? "moe" : "dense";
  const activeParamsB =
    architecture === "moe"
      ? clamp(raw.active_params_b, 0.5, totalParamsB)
      : totalParamsB;
  const avgInput = Math.round(clamp(raw.avg_input_tokens, 64, 512000));
  const avgOutput = Math.round(clamp(raw.avg_output_tokens, 16, 65536));
  const minContextK = Math.ceil((avgInput + avgOutput) / 1024);
  const contextK = Math.max(
    minContextK,
    Math.round(clamp(raw.context_length_k, 2, 2048)),
  );

  return {
    model_name: raw.model_name.trim() || "自定义大模型",
    source_model_id: raw.source_model_id,
    architecture,
    total_params_b: round2(totalParamsB),
    active_params_b: round2(activeParamsB),
    quantization: raw.quantization,
    avg_input_tokens: avgInput,
    avg_output_tokens: avgOutput,
    context_length_k: contextK,
    concurrency: Math.round(clamp(raw.concurrency, 1, 10000)),
    target_ttft_ms: Math.round(clamp(raw.target_ttft_ms, 50, 60000)),
    target_tpot_ms: round1(clamp(raw.target_tpot_ms, 5, 1000)),
    enable_pd_1to1: Boolean(raw.enable_pd_1to1),
    form_factor: raw.form_factor,
    kv_cache_quant: raw.kv_cache_quant,
    enable_dist_kv_cache: Boolean(raw.enable_dist_kv_cache),
    prefix_cache_hit_rate: round2(clamp(raw.prefix_cache_hit_rate, 0, 0.95)),
    vram_utilization_cap: round2(clamp(raw.vram_utilization_cap, 0.65, 0.92)),
  };
}

function resolveSkuQuantization(
  requested: CalculatorQuantization,
  sku: HardwareSku,
): { effective: CalculatorQuantization; note: string | null } {
  const supportsFp8 =
    sku.supported_quantizations.includes("FP8") ||
    sku.supported_quantizations.includes("HiF8");
  const supportsInt8 = sku.supported_quantizations.includes("INT8");
  const supportsInt4 =
    sku.supported_quantizations.includes("INT4") ||
    sku.supported_quantizations.includes("FP4") ||
    sku.supported_quantizations.includes("MXFP4");

  if (requested === "FP8" && !supportsFp8) {
    return {
      effective: "INT8",
      note: `${sku.display_name} 不原生支持 FP8，自动采用等效 W8A8 INT8 量化`,
    };
  }
  if (requested === "INT8" && !supportsInt8 && supportsFp8) {
    return {
      effective: "FP8",
      note: `${sku.display_name} 已精简高速 INT8 单元，自动采用原生 FP8（等效显存）`,
    };
  }
  if (requested === "INT4" && !supportsInt4) {
    return {
      effective: supportsFp8 ? "FP8" : "INT8",
      note: `${sku.display_name} 不原生支持 FP4/INT4，自动回退为 ${supportsFp8 ? "FP8" : "INT8"}`,
    };
  }
  return { effective: requested, note: null };
}

function resolveSkuFormFactor(
  requested: FormFactor,
  sku: HardwareSku,
): { effective: FormFactor; note: string | null } {
  if (sku.supported_form_factors.includes(requested)) {
    return { effective: requested, note: null };
  }
  if (
    requested === "superpod_air" &&
    sku.supported_form_factors.includes("superpod_liquid")
  ) {
    return {
      effective: "superpod_liquid",
      note: `${sku.display_name} 无风冷超节点形态，自动改用液冷超节点`,
    };
  }
  if (sku.supported_form_factors.includes("standard_8card")) {
    return {
      effective: "standard_8card",
      note: `${sku.display_name} 仅支持普通 8 卡服务器形态，已自动回退`,
    };
  }
  const fallbackForm = sku.supported_form_factors[0] ?? "superpod_liquid";
  return {
    effective: fallbackForm,
    note: `${sku.display_name} 为液冷整机柜超节点（${sku.cards_per_node} 卡/柜），已自动切换`,
  };
}

function getSkuCardTflops(
  sku: HardwareSku,
  quant: CalculatorQuantization,
): number {
  if (quant === "FP16") {
    return sku.fp16_tflops;
  }
  if (quant === "FP8") {
    return sku.fp8_tflops ?? sku.fp16_tflops;
  }
  if (quant === "INT8") {
    return sku.int8_tops ?? sku.fp8_tflops ?? sku.fp16_tflops * 2;
  }
  // INT4 / FP4 / MXFP4（均采用稠密 Dense 标称值）
  return (
    sku.fp4_tflops ??
    (sku.fp8_tflops !== null ? sku.fp8_tflops * 2 : sku.fp16_tflops * 4)
  );
}

function evaluateSingleSkuOption(
  input: ReverseSizingInput,
  minSpec: MinimumHardwareSpec,
  primarySku: HardwareSku,
  partnerSku: HardwareSku | null,
  isHeterogeneous950: boolean,
): SkuMinimumOption {
  const prefillSku = isHeterogeneous950 && partnerSku ? primarySku : primarySku;
  const decodeSku = isHeterogeneous950 && partnerSku ? partnerSku : primarySku;

  const { effective: effQuant, note: quantNote } = resolveSkuQuantization(
    input.quantization,
    decodeSku,
  );
  const { effective: effForm, note: formNote } = resolveSkuFormFactor(
    input.form_factor,
    decodeSku,
  );

  const firstSupportedForm =
    decodeSku.supported_form_factors[0] ?? "standard_8card";

  const commEff =
    decodeSku.comm_efficiency_factor[effForm] ??
    decodeSku.comm_efficiency_factor[firstSupportedForm] ??
    0.7;

  const pdGain = input.enable_pd_1to1
    ? (decodeSku.pd_1to1_gain_factor[effForm] ??
      decodeSku.pd_1to1_gain_factor[firstSupportedForm] ??
      1.15)
    : 1.0;

  const distKvGain = input.enable_dist_kv_cache
    ? 1 +
      (decodeSku.dist_kv_gain_cap - 1) *
        clamp(input.prefix_cache_hit_rate / 0.8, 0, 1)
    : 1.0;

  // 若回退了量化精度，需按实际量化重算权重显存
  const skuQuantByteFactor = QUANT_BYTE_FACTORS[effQuant];
  const skuModelWeightsGb = input.total_params_b * skuQuantByteFactor;
  const skuTotalUsableVramNoPd = skuModelWeightsGb + minSpec.kv_cache_vram_gb;

  // 有效单卡吞吐（遵循 GEMINI.md 2.3）
  const singleCardBaseTps =
    decodeSku.base_tokens_per_sec_70b_equiv *
    (70 / Math.max(input.active_params_b, 3)) *
    QUANT_SPEED_MULTIPLIER[effQuant];

  const effectivePerCardTpsNoPd = singleCardBaseTps * commEff * distKvGain;
  const effectivePerCardTpsWithPd =
    singleCardBaseTps * commEff * pdGain * distKvGain;

  const nodeSize = Math.max(8, Math.round(decodeSku.cards_per_node));
  const halfNode = Math.floor(nodeSize / 2);

  // 先计算不开启 PD 的基线混部卡数，用于判断是否触发小流量 PD 提示
  const rawVramCardsNoPd =
    skuTotalUsableVramNoPd / (decodeSku.vram_gb * input.vram_utilization_cap);
  const rawBwCardsNoPd =
    minSpec.min_cluster_mem_bandwidth_tbps /
    Math.max(decodeSku.mem_bandwidth_tbps * 0.9, 0.1);
  const cardTflopsNoPd = getSkuCardTflops(decodeSku, effQuant);
  const rawComputeCardsNoPd =
    minSpec.min_nominal_tflops / Math.max(cardTflopsNoPd, 1);
  const rawTpsCardsNoPd =
    minSpec.required_total_output_tps / Math.max(effectivePerCardTpsNoPd, 1);
  const baseCardsNoPd = roundUpToNodeCards(
    Math.max(
      rawVramCardsNoPd,
      rawBwCardsNoPd,
      rawComputeCardsNoPd,
      rawTpsCardsNoPd,
    ),
    nodeSize,
  );

  let rawCardsVram: number;
  let rawCardsBw: number;
  let rawCardsCompute: number;
  let rawCardsThroughput: number;
  let minCards: number;
  let prefillCards = 0;
  let decodeCards = 0;

  if (input.enable_pd_1to1) {
    // 严格 1:1 PD 分离：Prefill 侧与 Decode 侧卡数严格相等
    const prefillUsableVramPerCard =
      prefillSku.vram_gb * input.vram_utilization_cap;
    const decodeUsableVramPerCard =
      decodeSku.vram_gb * input.vram_utilization_cap;

    const prefillSideVramReq =
      skuModelWeightsGb + minSpec.kv_cache_vram_gb * 0.25;
    const decodeSideVramReq =
      skuModelWeightsGb + minSpec.kv_cache_vram_gb * 0.85;

    const sideVramCards = Math.max(
      prefillSideVramReq / prefillUsableVramPerCard,
      decodeSideVramReq / decodeUsableVramPerCard,
    );
    // Decode 侧承载全部带宽需求，Prefill 侧承载 Prefill 算力需求
    const sideBwCards =
      minSpec.min_cluster_mem_bandwidth_tbps /
      Math.max(decodeSku.mem_bandwidth_tbps * 0.95, 0.1);

    const prefillCardTflops = getSkuCardTflops(prefillSku, effQuant);
    const decodeCardTflops = getSkuCardTflops(decodeSku, effQuant);
    const prefillNominalReq =
      (2 * input.active_params_b * minSpec.required_prefill_tps) /
      1000 /
      minSpec.assumed_mfu;
    const decodeNominalReq =
      (2 * input.active_params_b * minSpec.required_total_output_tps) /
      1000 /
      minSpec.assumed_mfu;
    const sideComputeCards = Math.max(
      prefillNominalReq / Math.max(prefillCardTflops, 1),
      decodeNominalReq / Math.max(decodeCardTflops, 1),
    );
    const sideThroughputCards =
      minSpec.required_total_output_tps /
      Math.max(effectivePerCardTpsWithPd, 1) /
      2;

    rawCardsVram = sideVramCards * 2;
    rawCardsBw = sideBwCards * 2;
    rawCardsCompute = sideComputeCards * 2;
    rawCardsThroughput = sideThroughputCards * 2;

    const rawCardsPerSide = Math.max(
      sideVramCards,
      sideBwCards,
      sideComputeCards,
      sideThroughputCards,
    );

    let cardsPerSide: number;
    if (!isHeterogeneous950 && rawCardsPerSide <= halfNode) {
      // 同构单机内 4P + 4D（1 台 8 卡整机，机内 HCCS 高速互联）
      cardsPerSide = halfNode;
    } else {
      // 跨机整机配对（8P + 8D 起步）
      cardsPerSide = roundUpToNodeCards(rawCardsPerSide, nodeSize);
    }

    prefillCards = cardsPerSide;
    decodeCards = cardsPerSide;
    minCards = prefillCards + decodeCards;
  } else {
    rawCardsVram = rawVramCardsNoPd;
    rawCardsBw = rawBwCardsNoPd;
    rawCardsCompute = rawComputeCardsNoPd;
    rawCardsThroughput = rawTpsCardsNoPd;
    minCards = baseCardsNoPd;
  }

  const minNodes = Math.max(1, Math.ceil(minCards / nodeSize));

  // 识别主导瓶颈维度
  const dimEntries: Array<[BottleneckType, number]> = [
    ["vram", rawCardsVram],
    ["bandwidth_tpot", rawCardsBw],
    ["compute_ttft", rawCardsCompute],
    ["throughput", rawCardsThroughput],
  ];
  dimEntries.sort((a, b) => b[1] - a[1]);
  const limitingFactor = dimEntries[0][0];

  // 实际提供的物理资源总量
  const providedVramGb = isHeterogeneous950
    ? prefillCards * prefillSku.vram_gb + decodeCards * decodeSku.vram_gb
    : minCards * decodeSku.vram_gb;

  const providedBandwidthTbps = isHeterogeneous950
    ? prefillCards * prefillSku.mem_bandwidth_tbps +
      decodeCards * decodeSku.mem_bandwidth_tbps
    : minCards * decodeSku.mem_bandwidth_tbps;

  const providedNominalTflops = isHeterogeneous950
    ? prefillCards * getSkuCardTflops(prefillSku, effQuant) +
      decodeCards * getSkuCardTflops(decodeSku, effQuant)
    : minCards * getSkuCardTflops(decodeSku, effQuant);

  const totalTdpW = isHeterogeneous950
    ? prefillCards * prefillSku.tdp_w + decodeCards * decodeSku.tdp_w
    : minCards * decodeSku.tdp_w;
  // 整机含 CPU/主板/风扇/电源转换开销约 ×1.28
  const estimatedPowerKw = round1((totalTdpW * 1.28) / 1000);

  // 集群有效吞吐（严格按 GEMINI.md 2.3）
  const clusterEffectiveTps = round1(
    singleCardBaseTps * minCards * commEff * pdGain * distKvGain,
  );

  // 反算该硬件配置下的预估实测 TTFT / TPOT / TTOT（与反向推导口径严格自洽）
  const decodeEffectiveTflops =
    (2 * input.active_params_b * minSpec.required_total_output_tps) / 1000;
  const prefillTflopsAvailable = input.enable_pd_1to1
    ? prefillCards * getSkuCardTflops(prefillSku, effQuant) * minSpec.assumed_mfu
    : Math.max(
        1,
        providedNominalTflops * minSpec.assumed_mfu - decodeEffectiveTflops,
      );
  const effectivePrefillTokens =
    input.avg_input_tokens * minSpec.prefill_compute_factor;
  const singleReqPrefillFlopsT =
    (2 * input.active_params_b * effectivePrefillTokens) / 1000;
  const frameworkFixedLatencyMs = Math.min(
    40,
    Math.round(input.target_ttft_ms * 0.12),
  );
  const prefillLoadRatio = clamp(
    (2 * input.active_params_b * minSpec.required_prefill_tps) /
      1000 /
      Math.max(prefillTflopsAvailable, 1),
    0.05,
    0.95,
  );
  const queuePenalty = 1 + 0.18 * Math.pow(prefillLoadRatio, 2);
  const rawEstTtftMs =
    (singleReqPrefillFlopsT / Math.max(prefillTflopsAvailable, 0.1)) *
      1000 *
      queuePenalty +
    frameworkFixedLatencyMs;
  const estTtftMs = Math.max(35, Math.round(rawEstTtftMs));

  const decodeBwAvailableTbps = input.enable_pd_1to1
    ? decodeCards * decodeSku.mem_bandwidth_tbps * 0.65
    : (providedBandwidthTbps * 0.65) / 1.15;
  const rawWeightBytes = RAW_WEIGHT_BYTES_PER_PARAM[effQuant];
  const effectiveBatchWeightGb =
    input.architecture === "moe"
      ? Math.min(
          input.total_params_b,
          input.active_params_b *
            (1 + 0.35 * Math.log2(Math.max(1, Math.min(input.concurrency, 64)))),
        ) * rawWeightBytes
      : input.active_params_b * rawWeightBytes;
  const bytesPerStepGb = effectiveBatchWeightGb + minSpec.kv_cache_vram_gb;
  const bwLimitedStreamTps =
    (decodeBwAvailableTbps * 1000) / Math.max(bytesPerStepGb, 0.5);
  const clusterPerStreamTps =
    clusterEffectiveTps / Math.max(1, input.concurrency);
  const estStreamTps = Math.max(
    4,
    Math.min(bwLimitedStreamTps, clusterPerStreamTps * 1.15, 220),
  );
  const estTpotMs = round1(1000 / estStreamTps);
  const estTtotMs = Math.round(estTtftMs + estTpotMs * input.avg_output_tokens);

  const meetsTtft = estTtftMs <= input.target_ttft_ms * 1.08;
  const meetsTpot = estTpotMs <= input.target_tpot_ms * 1.08;
  const meetsAllSla =
    meetsTtft &&
    meetsTpot &&
    clusterEffectiveTps >= minSpec.required_total_output_tps * 0.95;

  // 成本估算
  const formOverhead = FORM_FACTOR_TCO_OVERHEAD[effForm];
  const hardwareCapexCny = isHeterogeneous950
    ? Math.round(
        (prefillCards * prefillSku.unit_price_est_cny +
          decodeCards * decodeSku.unit_price_est_cny) *
          formOverhead,
      )
    : Math.round(minCards * decodeSku.unit_price_est_cny * formOverhead);

  const monthlyTcoCny = isHeterogeneous950
    ? Math.round(
        (prefillCards * prefillSku.monthly_amortized_ops_cny +
          decodeCards * decodeSku.monthly_amortized_ops_cny) *
          formOverhead,
      )
    : Math.round(
        minCards * decodeSku.monthly_amortized_ops_cny * formOverhead,
      );

  const unitLabel = nodeSize >= 32 ? "整柜" : "台";
  const intraInterconnect =
    decodeSku.vendor === "nvidia" ? "NVLink 域内" : "机内 HCCS";

  const pdLayoutLabel = !input.enable_pd_1to1
    ? `${nodeSize >= 32 ? "整机柜混部" : "整机混部"}（${minNodes} ${unitLabel} × ${nodeSize} 卡）`
    : isHeterogeneous950
      ? `异构 1:1 PD（${prefillCards}P 950PR + ${decodeCards}D 950DT）`
      : minNodes === 1
        ? `单${unitLabel}内 1:1 PD（${prefillCards}P + ${decodeCards}D，${intraInterconnect}）`
        : `跨${unitLabel} 1:1 PD（${prefillCards}P + ${decodeCards}D）`;

  const pdSmallTrafficWarning =
    input.enable_pd_1to1 &&
    baseCardsNoPd <= nodeSize &&
    minCards > baseCardsNoPd
      ? "当前流量规模单机混部更省钱，建议关闭 PD 分离"
      : null;

  return {
    option_id: isHeterogeneous950
      ? "950pr_950dt_hetero_1to1"
      : decodeSku.chip_id,
    vendor: decodeSku.vendor ?? "ascend",
    display_name: isHeterogeneous950
      ? "Ascend 950PR + 950DT（异构 1:1 黄金配比）"
      : decodeSku.display_name,
    chip_id: decodeSku.chip_id,
    partner_chip_id: isHeterogeneous950 ? prefillSku.chip_id : null,
    is_heterogeneous_950: isHeterogeneous950,
    cards_per_node: nodeSize,
    single_card_tflops: Math.round(getSkuCardTflops(decodeSku, effQuant)),
    effective_quantization: effQuant,
    quant_note: quantNote,
    effective_form_factor: effForm,
    form_factor_label: FORM_FACTOR_LABELS[effForm],
    form_factor_note: formNote,
    min_nodes: minNodes,
    min_cards: minCards,
    prefill_cards: prefillCards,
    decode_cards: decodeCards,
    pd_layout_label: pdLayoutLabel,
    raw_cards_by_dim: {
      vram: round2(rawCardsVram),
      bandwidth: round2(rawCardsBw),
      compute: round2(rawCardsCompute),
      throughput: round2(rawCardsThroughput),
    },
    limiting_factor: limitingFactor,
    limiting_factor_label: BOTTLENECK_LABELS[limitingFactor],
    provided_vram_gb: providedVramGb,
    provided_bandwidth_tbps: round1(providedBandwidthTbps),
    provided_nominal_tflops: Math.round(providedNominalTflops),
    estimated_power_kw: estimatedPowerKw,
    comm_efficiency_factor: commEff,
    pd_gain_factor: round3(pdGain),
    dist_kv_gain_factor: round3(distKvGain),
    cluster_effective_tps: clusterEffectiveTps,
    est_ttft_ms: estTtftMs,
    est_tpot_ms: estTpotMs,
    est_ttot_ms: estTtotMs,
    meets_ttft: meetsTtft,
    meets_tpot: meetsTpot,
    meets_all_sla: meetsAllSla,
    hardware_capex_cny: hardwareCapexCny,
    monthly_tco_cny: monthlyTcoCny,
    pd_small_traffic_warning: pdSmallTrafficWarning,
  };
}

/**
 * 纯函数：根据自定义或入库大模型参数、P/D 分离、KV Cache、并发、TTFT/TPOT/TTOT，
 * 反向推导出最低底层硬件物理参数（显存/带宽/算力/互联）以及全量昇腾 SKU 最小整机落地配置。
 */
export function calculateMinimumHardwareRequirements(
  rawInput: ReverseSizingInput,
  hardwareRegistry: HardwareRegistry,
): ReverseSizingResult {
  const t0 = nowMs();
  const input = normalizeInput(rawInput);

  // 1. SLA 与吞吐目标
  const targetStreamTps = 1000 / input.target_tpot_ms;
  const targetTtotMs = Math.round(
    input.target_ttft_ms + input.target_tpot_ms * input.avg_output_tokens,
  );
  const avgCallDurationS = Math.max(targetTtotMs / 1000, 0.2);
  const impliedPeakQps = input.concurrency / avgCallDurationS;
  const requiredTotalOutputTps = input.concurrency * targetStreamTps;

  // 分布式 KV Cache 按 GEMINI.md 2.3 公式削减 Prefill 计算与 TTFT：1 - 0.75 × 命中率
  const prefillComputeFactor = input.enable_dist_kv_cache
    ? 1 - 0.75 * input.prefix_cache_hit_rate
    : 1.0;

  const singleReqPrefillTps =
    (input.avg_input_tokens * prefillComputeFactor) /
    (input.target_ttft_ms / 1000);
  const sustainedPrefillTps =
    impliedPeakQps * input.avg_input_tokens * prefillComputeFactor;
  const requiredPrefillTps = Math.max(singleReqPrefillTps, sustainedPrefillTps);

  // 2. 最低显存需求（严格按 GEMINI.md 2.3 量化系数）
  const quantByteFactor = QUANT_BYTE_FACTORS[input.quantization];
  const modelWeightsVramGb = input.total_params_b * quantByteFactor;

  const activeSeqK = Math.max(
    1,
    (input.avg_input_tokens + input.avg_output_tokens) / 1024,
  );
  const kvQuantMult = KV_QUANT_MULTIPLIER[input.kv_cache_quant];
  const kvGbPerRequest = Math.max(
    0.12,
    (input.active_params_b / 32) * (activeSeqK / 8) * 1.2 * kvQuantMult,
  );
  const rawKvCacheVramGb = input.concurrency * kvGbPerRequest;
  const kvHbmReductionRatio = input.enable_dist_kv_cache
    ? 0.6 * input.prefix_cache_hit_rate
    : 0;
  const kvCacheVramGb = rawKvCacheVramGb * (1 - kvHbmReductionRatio);
  const kvCacheHbmSavingsGb = rawKvCacheVramGb - kvCacheVramGb;

  const minUsableVramGb = input.enable_pd_1to1
    ? modelWeightsVramGb * 2 + kvCacheVramGb * 1.1
    : modelWeightsVramGb + kvCacheVramGb;
  const minPhysicalVramGb = minUsableVramGb / input.vram_utilization_cap;
  const frameworkReserveVramGb = minPhysicalVramGb - minUsableVramGb;

  const pdPrefillSideVramGb = input.enable_pd_1to1
    ? (modelWeightsVramGb + kvCacheVramGb * 0.25) / input.vram_utilization_cap
    : null;
  const pdDecodeSideVramGb = input.enable_pd_1to1
    ? (modelWeightsVramGb + kvCacheVramGb * 0.85) / input.vram_utilization_cap
    : null;

  // 3. 最低集群显存带宽需求（Decode / TPOT 驱动）
  const rawWeightBytes = RAW_WEIGHT_BYTES_PER_PARAM[input.quantization];
  const effectiveBatchWeightGb =
    input.architecture === "moe"
      ? Math.min(
          input.total_params_b,
          input.active_params_b *
            (1 + 0.35 * Math.log2(Math.max(1, Math.min(input.concurrency, 64)))),
        ) * rawWeightBytes
      : input.active_params_b * rawWeightBytes;

  const pdBwContentionFactor = input.enable_pd_1to1 ? 1.0 : 1.15;
  const minClusterMemBandwidthTbps =
    (((effectiveBatchWeightGb + kvCacheVramGb) * targetStreamTps) /
      1000 /
      0.65) *
    pdBwContentionFactor;

  // 4. 最低算力需求（Prefill TTFT + Decode 持续吞吐）
  const prefillEffectiveTflops =
    (2 * input.active_params_b * requiredPrefillTps) / 1000;
  const decodeEffectiveTflops =
    (2 * input.active_params_b * requiredTotalOutputTps) / 1000;
  const minEffectiveTflops = prefillEffectiveTflops + decodeEffectiveTflops;
  const assumedMfu = input.form_factor === "standard_8card" ? 0.38 : 0.48;
  const minNominalTflops = minEffectiveTflops / assumedMfu;

  // 5. 推荐互联拓扑
  const recommendedInterconnect =
    minPhysicalVramGb > 768 ||
    input.total_params_b >= 200 ||
    input.form_factor !== "standard_8card"
      ? "超节点 UB 高速互联（≥ 200GB/s 跨卡池化带宽，支持大专家并行与低延迟 KV 传输）"
      : minPhysicalVramGb > 256 || input.enable_pd_1to1
        ? "机内 HCCS 高速互联 + 跨机 200G/400G RoCE RDMA（保障 TP/EP 与 KV Cache 迁移低时延）"
        : "单机 8 卡机内 HCCS 互联即可满足（无跨机通信损耗）";

  // 6. 芯片无关的瓶颈预判（按参考单卡 64GB HBM / 2.4 TB/s / 600 TFLOPS 归一化比较相对压力）
  const vramPressure = minPhysicalVramGb / 64;
  const bwPressure = minClusterMemBandwidthTbps / 2.4;
  const computePressure = minNominalTflops / 600;
  const tpsPressure = requiredTotalOutputTps / 120;

  const pressureRank: Array<[BottleneckType, number]> = [
    ["vram", vramPressure],
    ["bandwidth_tpot", bwPressure],
    ["compute_ttft", computePressure],
    ["throughput", tpsPressure],
  ];
  pressureRank.sort((a, b) => b[1] - a[1]);
  const primaryBottleneck = pressureRank[0][0];

  const bottleneckExplanationMap: Record<BottleneckType, string> = {
    vram: `模型权重（${round1(modelWeightsVramGb)}GB）与 ${input.concurrency} 路并发 KV Cache（${round1(kvCacheVramGb)}GB）共同推高显存门槛，建议优先关注大显存机型、FP8/INT4 量化或开启分布式 KV Cache。`,
    bandwidth_tpot: `目标单字延迟 TPOT ≤ ${input.target_tpot_ms}ms（${round1(targetStreamTps)} tok/s）在 ${input.concurrency} 并发下需 ≥ ${round2(minClusterMemBandwidthTbps)} TB/s 聚合带宽，建议选用高带宽 HBM 机型或开启 1:1 PD 分离消除 Prefill 干扰。`,
    compute_ttft: `目标首字延迟 TTFT ≤ ${input.target_ttft_ms}ms（平均输入 ${input.avg_input_tokens} tokens）拉高了 Prefill 算力门槛（≥ ${Math.round(minNominalTflops)} TFLOPS），建议开启分布式 KV Cache 提高前缀命中率或增加 Prefill 算力。`,
    throughput: `${input.concurrency} 并发 × ${round1(targetStreamTps)} tok/s 产生 ${Math.round(requiredTotalOutputTps)} tok/s 峰值总吞吐，需依靠超节点通信效率或横向扩增整机节点满足吞吐。`,
  };

  const minSpec: MinimumHardwareSpec = {
    quant_byte_factor: quantByteFactor,
    model_weights_vram_gb: round2(modelWeightsVramGb),
    kv_gb_per_request: round2(kvGbPerRequest),
    raw_kv_cache_vram_gb: round2(rawKvCacheVramGb),
    kv_cache_vram_gb: round2(kvCacheVramGb),
    kv_cache_hbm_savings_gb: round2(kvCacheHbmSavingsGb),
    min_usable_vram_gb: round2(minUsableVramGb),
    framework_reserve_vram_gb: round2(frameworkReserveVramGb),
    min_physical_vram_gb: round1(minPhysicalVramGb),
    pd_prefill_side_vram_gb:
      pdPrefillSideVramGb !== null ? round1(pdPrefillSideVramGb) : null,
    pd_decode_side_vram_gb:
      pdDecodeSideVramGb !== null ? round1(pdDecodeSideVramGb) : null,
    min_cluster_mem_bandwidth_tbps: round2(minClusterMemBandwidthTbps),
    prefill_compute_factor: round3(prefillComputeFactor),
    min_effective_tflops: round1(minEffectiveTflops),
    min_nominal_tflops: Math.round(minNominalTflops),
    assumed_mfu: assumedMfu,
    target_stream_tps: round1(targetStreamTps),
    target_ttot_ms: targetTtotMs,
    implied_peak_qps: round2(impliedPeakQps),
    required_prefill_tps: Math.round(requiredPrefillTps),
    required_total_output_tps: Math.round(requiredTotalOutputTps),
    recommended_interconnect: recommendedInterconnect,
    primary_bottleneck: primaryBottleneck,
    primary_bottleneck_label: BOTTLENECK_LABELS[primaryBottleneck],
    bottleneck_explanation: bottleneckExplanationMap[primaryBottleneck],
  };

  // 7. 针对注册表中全部昇腾 SKU 计算最小整机落地方案
  const skuOptions: SkuMinimumOption[] = [];
  const sku950Pr = hardwareRegistry.skus.find(
    (s) => s.chip_id === "950pr_84g_ddr5",
  );
  const sku950Dt = hardwareRegistry.skus.find(
    (s) => s.chip_id === "950dt_96g_hbm",
  );

  // 开启 1:1 PD 分离时，首先评估 950PR + 950DT 异构 1:1 黄金配比
  if (input.enable_pd_1to1 && sku950Pr && sku950Dt) {
    skuOptions.push(
      evaluateSingleSkuOption(input, minSpec, sku950Pr, sku950Dt, true),
    );
  }

  for (const sku of hardwareRegistry.skus) {
    // 若开启 1:1 PD 且已添加 950 异构黄金配比，950PR/950DT 无需重复按同构列出
    if (
      input.enable_pd_1to1 &&
      sku950Pr &&
      sku950Dt &&
      (sku.chip_id === "950pr_84g_ddr5" || sku.chip_id === "950dt_96g_hbm")
    ) {
      continue;
    }
    skuOptions.push(evaluateSingleSkuOption(input, minSpec, sku, null, false));
  }

  // 按“全 SLA 达标优先 → 采购总价由低到高 → 整机台数由少到多”排序
  skuOptions.sort((a, b) => {
    if (a.meets_all_sla !== b.meets_all_sla) {
      return a.meets_all_sla ? -1 : 1;
    }
    if (a.hardware_capex_cny !== b.hardware_capex_cny) {
      return a.hardware_capex_cny - b.hardware_capex_cny;
    }
    return a.min_nodes - b.min_nodes;
  });

  const recommendedOption = skuOptions[0] ?? null;
  const cheapestOption =
    [...skuOptions].sort(
      (a, b) => a.hardware_capex_cny - b.hardware_capex_cny,
    )[0] ?? null;

  const smallTrafficPdTip =
    recommendedOption?.pd_small_traffic_warning ??
    skuOptions.find((o) => o.pd_small_traffic_warning !== null)
      ?.pd_small_traffic_warning ??
    null;

  return {
    normalized_input: input,
    min_hardware_spec: minSpec,
    sku_options: skuOptions,
    recommended_option: recommendedOption,
    cheapest_option: cheapestOption,
    small_traffic_pd_tip: smallTrafficPdTip,
    compute_time_ms: Math.max(0.1, round2(nowMs() - t0)),
  };
}
