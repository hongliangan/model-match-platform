import { describe, expect, it } from "vitest";
import { loadAllRegistries } from "@/schemas";
import {
  calculateMinimumHardwareRequirements,
  createReverseSizingInputFromModel,
  type ReverseSizingInput,
} from "./hardware_calculator";

const registries = loadAllRegistries();

describe("hardware_calculator (reverse minimum hardware sizing)", () => {
  it("computes minimum physical VRAM, bandwidth, TFLOPS, and SKU options for a preset MoE model within 50ms", () => {
    const deepseek = registries.modelsRegistry.models.find(
      (m) => m.model_id === "deepseek-v4.1-flash",
    )!;
    const input = createReverseSizingInputFromModel(deepseek, {
      quantization: "FP8",
      concurrency: 32,
      enable_pd_1to1: true,
    });
    const res = calculateMinimumHardwareRequirements(
      input,
      registries.hardwareRegistry,
    );

    expect(res.compute_time_ms).toBeLessThanOrEqual(50);
    // GEMINI.md 2.3: FP8 字节系数 = 1.15
    expect(res.min_hardware_spec.quant_byte_factor).toBe(1.15);
    expect(res.min_hardware_spec.model_weights_vram_gb).toBeCloseTo(
      (deepseek.total_params_b ?? 685) * 1.15,
      1,
    );
    expect(res.min_hardware_spec.min_physical_vram_gb).toBeGreaterThan(
      res.min_hardware_spec.min_usable_vram_gb,
    );
    expect(res.min_hardware_spec.min_cluster_mem_bandwidth_tbps).toBeGreaterThan(0);
    expect(res.min_hardware_spec.min_nominal_tflops).toBeGreaterThan(0);
    expect(res.sku_options.length).toBeGreaterThanOrEqual(4);

    // 全部选项严格整机 8 卡起步，且开启 PD 时严格 1:1
    for (const opt of res.sku_options) {
      expect(opt.min_cards).toBeGreaterThanOrEqual(8);
      expect(opt.min_cards % 8).toBe(0);
      expect(opt.prefill_cards).toBe(opt.decode_cards);
      expect(opt.prefill_cards + opt.decode_cards).toBe(opt.min_cards);
      expect(Number.isFinite(opt.hardware_capex_cny)).toBe(true);
      expect(Number.isFinite(opt.est_ttft_ms)).toBe(true);
      expect(Number.isFinite(opt.est_tpot_ms)).toBe(true);
    }

    // 异构 950PR+950DT 1:1 黄金配比存在且至少 2 台 16 卡
    const hetero = res.sku_options.find((o) => o.is_heterogeneous_950);
    expect(hetero).toBeDefined();
    expect(hetero!.min_nodes).toBeGreaterThanOrEqual(2);
    expect(hetero!.min_cards).toBeGreaterThanOrEqual(16);
  });

  it("supports homogeneous intra-node 4P+4D (1 server = 8 cards) and emits small-traffic PD warning when nodes double", () => {
    const customSmall: ReverseSizingInput = {
      model_name: "自定义 32B Dense",
      source_model_id: null,
      architecture: "dense",
      total_params_b: 32,
      active_params_b: 32,
      quantization: "FP8",
      avg_input_tokens: 2048,
      avg_output_tokens: 512,
      context_length_k: 16,
      concurrency: 8,
      target_ttft_ms: 1500,
      target_tpot_ms: 40,
      enable_pd_1to1: true,
      form_factor: "standard_8card",
      kv_cache_quant: "FP8",
      enable_dist_kv_cache: true,
      prefix_cache_hit_rate: 0.4,
      vram_utilization_cap: 0.85,
    };

    const res = calculateMinimumHardwareRequirements(
      customSmall,
      registries.hardwareRegistry,
    );

    const opt910b64 = res.sku_options.find((o) => o.chip_id === "910b_64g");
    expect(opt910b64).toBeDefined();
    expect(opt910b64!.min_nodes).toBe(1);
    expect(opt910b64!.min_cards).toBe(8);
    expect(opt910b64!.prefill_cards).toBe(4);
    expect(opt910b64!.decode_cards).toBe(4);
    expect(opt910b64!.pd_layout_label).toContain("4P + 4D");

    // 异构 950PR+950DT 在小流量下被迫 2 台 16 卡，必须触发 GEMINI.md 2.2 提示
    const hetero = res.sku_options.find((o) => o.is_heterogeneous_950);
    expect(hetero?.pd_small_traffic_warning).toBe(
      "当前流量规模单机混部更省钱，建议关闭 PD 分离",
    );
  });

  it("reduces VRAM and Prefill compute accurately when distributed KV Cache hit rate increases", () => {
    const base: ReverseSizingInput = {
      model_name: "自定义 72B",
      source_model_id: null,
      architecture: "dense",
      total_params_b: 72,
      active_params_b: 72,
      quantization: "INT8",
      avg_input_tokens: 8192,
      avg_output_tokens: 1024,
      context_length_k: 32,
      concurrency: 40,
      target_ttft_ms: 1200,
      target_tpot_ms: 35,
      enable_pd_1to1: false,
      form_factor: "standard_8card",
      kv_cache_quant: "FP16",
      enable_dist_kv_cache: false,
      prefix_cache_hit_rate: 0.8,
      vram_utilization_cap: 0.85,
    };

    const offRes = calculateMinimumHardwareRequirements(
      base,
      registries.hardwareRegistry,
    );
    const onRes = calculateMinimumHardwareRequirements(
      { ...base, enable_dist_kv_cache: true },
      registries.hardwareRegistry,
    );

    // GEMINI.md 2.3: 1 - 0.75 * 0.8 = 0.4
    expect(onRes.min_hardware_spec.prefill_compute_factor).toBeCloseTo(0.4, 3);
    expect(onRes.min_hardware_spec.kv_cache_vram_gb).toBeLessThan(
      offRes.min_hardware_spec.kv_cache_vram_gb,
    );
    expect(onRes.min_hardware_spec.min_physical_vram_gb).toBeLessThan(
      offRes.min_hardware_spec.min_physical_vram_gb,
    );
    expect(onRes.min_hardware_spec.min_nominal_tflops).toBeLessThan(
      offRes.min_hardware_spec.min_nominal_tflops,
    );
  });

  it("responds monotonically to concurrency, TTFT, and TPOT tightening with zero NaN on extreme inputs", () => {
    const base: ReverseSizingInput = {
      model_name: "Custom 70B",
      source_model_id: null,
      architecture: "dense",
      total_params_b: 70,
      active_params_b: 70,
      quantization: "FP16",
      avg_input_tokens: 4096,
      avg_output_tokens: 1024,
      context_length_k: 32,
      concurrency: 16,
      target_ttft_ms: 2000,
      target_tpot_ms: 50,
      enable_pd_1to1: false,
      form_factor: "standard_8card",
      kv_cache_quant: "FP8",
      enable_dist_kv_cache: true,
      prefix_cache_hit_rate: 0.3,
      vram_utilization_cap: 0.85,
    };

    const baseRes = calculateMinimumHardwareRequirements(
      base,
      registries.hardwareRegistry,
    );
    const tightTtftRes = calculateMinimumHardwareRequirements(
      { ...base, target_ttft_ms: 400 },
      registries.hardwareRegistry,
    );
    const tightTpotRes = calculateMinimumHardwareRequirements(
      { ...base, target_tpot_ms: 15 },
      registries.hardwareRegistry,
    );
    const highConcRes = calculateMinimumHardwareRequirements(
      { ...base, concurrency: 128 },
      registries.hardwareRegistry,
    );

    expect(tightTtftRes.min_hardware_spec.min_nominal_tflops).toBeGreaterThan(
      baseRes.min_hardware_spec.min_nominal_tflops,
    );
    expect(
      tightTpotRes.min_hardware_spec.min_cluster_mem_bandwidth_tbps,
    ).toBeGreaterThan(baseRes.min_hardware_spec.min_cluster_mem_bandwidth_tbps);
    expect(highConcRes.min_hardware_spec.min_physical_vram_gb).toBeGreaterThan(
      baseRes.min_hardware_spec.min_physical_vram_gb,
    );

    // 极端/非法输入零 NaN 防护
    const extremeRes = calculateMinimumHardwareRequirements(
      {
        ...base,
        total_params_b: Number.NaN,
        active_params_b: -10,
        concurrency: 0,
        target_ttft_ms: -5,
        target_tpot_ms: 0,
        prefix_cache_hit_rate: 99,
        vram_utilization_cap: 0,
      },
      registries.hardwareRegistry,
    );
    expect(Number.isFinite(extremeRes.min_hardware_spec.min_physical_vram_gb)).toBe(
      true,
    );
    expect(
      Number.isFinite(extremeRes.min_hardware_spec.min_cluster_mem_bandwidth_tbps),
    ).toBe(true);
    expect(Number.isFinite(extremeRes.min_hardware_spec.min_nominal_tflops)).toBe(
      true,
    );
    expect(extremeRes.sku_options.every((o) => o.min_cards >= 8)).toBe(true);
  });

  it("uses exact dense FP4/MXFP4/INT8 TFLOPS for Ascend 950DT and NVIDIA H20/H200/B200/B300/GB300 NVL72", () => {
    const inputFp4: ReverseSizingInput = {
      model_name: "DeepSeek-V4.1 Flash (FP4)",
      source_model_id: "deepseek-v4.1-flash",
      architecture: "moe",
      total_params_b: 685,
      active_params_b: 37,
      quantization: "INT4",
      avg_input_tokens: 4096,
      avg_output_tokens: 1024,
      context_length_k: 32,
      concurrency: 64,
      target_ttft_ms: 1000,
      target_tpot_ms: 25,
      enable_pd_1to1: true,
      form_factor: "superpod_liquid",
      kv_cache_quant: "FP8",
      enable_dist_kv_cache: true,
      prefix_cache_hit_rate: 0.5,
      vram_utilization_cap: 0.85,
    };

    const resFp4 = calculateMinimumHardwareRequirements(
      inputFp4,
      registries.hardwareRegistry,
    );

    // 950PR+950DT 异构 1:1 在 INT4/MXFP4 下应使用 2000 TFLOPS（不再误退回 1000T FP8）
    const ascend950Pair = resFp4.sku_options.find((o) => o.is_heterogeneous_950);
    expect(ascend950Pair).toBeDefined();
    expect(ascend950Pair!.effective_quantization).toBe("INT4");
    expect(ascend950Pair!.single_card_tflops).toBe(2000);

    // NVIDIA 5 款商用 GPU 均应产出结果且算力与整柜/整机步长精确
    const h20 = resFp4.sku_options.find((o) => o.chip_id === "nvidia_h20_96g");
    const h200 = resFp4.sku_options.find((o) => o.chip_id === "nvidia_h200_141g");
    const b200 = resFp4.sku_options.find((o) => o.chip_id === "nvidia_b200_192g");
    const b300 = resFp4.sku_options.find((o) => o.chip_id === "nvidia_b300_288g");
    const gb300 = resFp4.sku_options.find(
      (o) => o.chip_id === "nvidia_gb300_nvl72",
    );

    expect(h20?.single_card_tflops).toBe(296); // H20 无 FP4 回退 FP8 296T
    expect(h200?.single_card_tflops).toBe(1979); // H200 无 FP4 回退 FP8 1979T
    expect(b200?.single_card_tflops).toBe(9000); // B200 Dense NVFP4 9000T
    expect(b300?.single_card_tflops).toBe(13500); // B300 Dense NVFP4 13500T
    expect(gb300?.single_card_tflops).toBe(15000); // GB300 NVL72 Dense NVFP4 15000T
    expect(gb300?.cards_per_node).toBe(72);
    expect(gb300?.min_nodes).toBe(1);
    expect(gb300?.min_cards).toBe(72);
    expect(gb300?.prefill_cards).toBe(36);
    expect(gb300?.decode_cards).toBe(36);
    expect(gb300?.pd_layout_label).toContain("36P + 36D");
  });
});
