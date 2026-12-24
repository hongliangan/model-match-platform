import { describe, expect, it } from "vitest";
import {
  ASCEND_SKU_IDS,
  CAPABILITY_DIMENSIONS,
  LOCKED_ASCEND_SKU_SPECS,
  loadAllRegistries,
  loadBenchmarksTop10,
  loadHardwareRegistry,
  loadModelsRegistry,
  loadScenariosPresets,
  validateBenchmarksTop10,
  validateHardwareRegistry,
  validateModelsRegistry,
  validateScenariosPresets,
} from "./index";

describe("M1 数据契约与 Zod 校验器", () => {
  it("四份注册表全量通过 Zod 强类型校验", () => {
    const registries = loadAllRegistries();
    expect(registries.modelsRegistry.models).toHaveLength(26);
    expect(registries.hardwareRegistry.skus).toHaveLength(10);
    expect(registries.scenariosPresets.scenarios).toHaveLength(7);
    expect(registries.benchmarksTop10.leaderboards).toHaveLength(10);
  });

  describe("models_registry.json（26 个 2026-12 最新标杆与经济小体量模型）", () => {
    it("严格按 5 个能力与部署分组覆盖 26 个标杆模型（含 5 款 ≤14B 开源轻量与极低价 API）", () => {
      const { models } = loadModelsRegistry();
      const counts = models.reduce<Record<string, number>>((acc, m) => {
        acc[m.tier_group] = (acc[m.tier_group] ?? 0) + 1;
        return acc;
      }, {});

      expect(counts).toEqual({
        open_flagship_moe: 5,
        open_mid_dense: 3,
        open_lightweight: 5,
        domestic_maas: 5,
        overseas_maas: 8,
      });
    });

    it("允许 Benchmark 空值填 null 且严禁出现 NaN，且每个模型含原始分与权威榜单链接", () => {
      const { models } = loadModelsRegistry();
      let nullScoreCount = 0;

      for (const model of models) {
        expect(model.raw_benchmarks).toBeDefined();
        expect(model.benchmark_sources.length).toBeGreaterThanOrEqual(1);

        for (const dim of CAPABILITY_DIMENSIONS) {
          const val = model.benchmarks[dim];
          if (val === null) {
            nullScoreCount++;
          } else {
            expect(Number.isFinite(val)).toBe(true);
            expect(val).toBeGreaterThanOrEqual(0);
            expect(val).toBeLessThanOrEqual(100);
          }
        }
      }

      // 确保存在真实公开榜单缺失维度（null），便于验证空值权重重分配逻辑
      expect(nullScoreCount).toBeGreaterThan(0);
    });

    it("拒绝 NaN 评分或缺少价格/显存字段的异常数据", () => {
      const valid = loadModelsRegistry();
      const corruptedNan = structuredClone(valid);
      corruptedNan.models[0].benchmarks.reasoning = Number.NaN;
      expect(() => validateModelsRegistry(corruptedNan)).toThrow();

      const missingPricing = structuredClone(valid);
      const maasIndex = missingPricing.models.findIndex(
        (m) => !m.is_open_weight,
      );
      missingPricing.models[maasIndex].api_pricing_cny_per_m = null;
      expect(() => validateModelsRegistry(missingPricing)).toThrow();
    });
  });

  describe("benchmarks_top10.json（10 大最新权威 Benchmark Top 10）", () => {
    it("每个榜单严格包含 1..10 排名，且所有 linked_model_id 均存在于模型注册表", () => {
      const top10Registry = loadBenchmarksTop10();
      const { models } = loadModelsRegistry();
      const modelIds = new Set(models.map((m) => m.model_id));

      expect(top10Registry.leaderboards).toHaveLength(10);

      let linkedCount = 0;
      for (const lb of top10Registry.leaderboards) {
        expect(lb.top10).toHaveLength(10);
        expect(lb.source_url.startsWith("https://")).toBe(true);
        lb.top10.forEach((row, idx) => {
          expect(row.rank).toBe(idx + 1);
          expect(Number.isFinite(row.raw_score)).toBe(true);
          if (row.linked_model_id !== null) {
            expect(modelIds.has(row.linked_model_id)).toBe(true);
            linkedCount++;
          }
        });
      }

      expect(linkedCount).toBeGreaterThanOrEqual(20);
    });

    it("排名乱序或非法榜单链接时 Zod 校验必须报错", () => {
      const valid = loadBenchmarksTop10();

      const badRank = structuredClone(valid);
      badRank.leaderboards[0].top10[0].rank = 2;
      expect(() => validateBenchmarksTop10(badRank)).toThrow(/rank/);

      const badUrl = structuredClone(valid);
      badUrl.leaderboards[0].source_url = "not-a-valid-url";
      expect(() => validateBenchmarksTop10(badUrl)).toThrow();
    });
  });

  describe("hardware_registry.json（5 个昇腾锁定 SKU + 5 款 NVIDIA 商用 GPU）", () => {
    it("严格锁定 5 个昇腾商用 SKU 显存、介质及 1:1 PD 分离配比，并包含 H20/H200/B200/B300/GB300 NVL72", () => {
      const hw = loadHardwareRegistry();
      expect(hw.pd_disaggregation_ratio).toBe("1:1");
      const skuIds = hw.skus.map((s) => s.chip_id);

      for (const ascendId of ASCEND_SKU_IDS) {
        expect(skuIds).toContain(ascendId);
        const sku = hw.skus.find((s) => s.chip_id === ascendId)!;
        const locked = LOCKED_ASCEND_SKU_SPECS[ascendId];
        expect(sku.vram_gb).toBe(locked.vram_gb);
        expect(sku.memory_type).toBe(locked.memory_type);
      }

      const pr = hw.skus.find((s) => s.chip_id === "950pr_84g_ddr5");
      const dt = hw.skus.find((s) => s.chip_id === "950dt_96g_hbm");
      expect(pr?.pd_partner_chip_id).toBe("950dt_96g_hbm");
      expect(dt?.pd_partner_chip_id).toBe("950pr_84g_ddr5");
      expect(pr?.fp8_tflops).toBe(1000);
      expect(pr?.int8_tops).toBe(1000);
      expect(pr?.fp4_tflops).toBe(2000);
      expect(dt?.fp8_tflops).toBe(1000);
      expect(dt?.int8_tops).toBe(1000);
      expect(dt?.fp4_tflops).toBe(2000);

      for (const nvId of [
        "nvidia_h20_96g",
        "nvidia_h200_141g",
        "nvidia_b200_192g",
        "nvidia_b300_288g",
        "nvidia_gb300_nvl72",
      ]) {
        expect(skuIds).toContain(nvId);
      }
      const gb300 = hw.skus.find((s) => s.chip_id === "nvidia_gb300_nvl72");
      expect(gb300?.cards_per_node).toBe(72);
      expect(gb300?.fp4_tflops).toBe(15000);
    });

    it("篡改任一锁定 SKU 显存、介质或 PD 配比时 Zod 校验必须报错", () => {
      const valid = loadHardwareRegistry();

      const tamperedVram = structuredClone(valid);
      tamperedVram.skus[3].vram_gb = 128; // 950pr_84g_ddr5 必须锁定 84GB
      expect(() => validateHardwareRegistry(tamperedVram)).toThrow(/铁律违背/);

      const tamperedMem = structuredClone(valid);
      tamperedMem.skus[3].memory_type = "HBM"; // 950pr_84g_ddr5 必须锁定 DDR5
      expect(() => validateHardwareRegistry(tamperedMem)).toThrow(/铁律违背/);

      const tamperedPd = {
        ...structuredClone(valid),
        pd_disaggregation_ratio: "2:1",
      };
      expect(() => validateHardwareRegistry(tamperedPd)).toThrow();
    });
  });

  describe("scenarios_presets.json（7 套行业场景与换算字典）", () => {
    it("7 套场景权重之和均严格等于 1.0 且换算器引用合法", () => {
      const presets = loadScenariosPresets();
      expect(presets.scenarios).toHaveLength(7);

      for (const sc of presets.scenarios) {
        const weightSum = CAPABILITY_DIMENSIONS.reduce(
          (acc, dim) => acc + sc.capability_weights[dim],
          0,
        );
        expect(weightSum).toBeCloseTo(1.0, 6);
      }
    });

    it("权重之和不为 1.0 或换算器缺失时校验必须报错", () => {
      const valid = loadScenariosPresets();

      const badWeights = structuredClone(valid);
      badWeights.scenarios[0].capability_weights.reasoning = 0.9;
      expect(() => validateScenariosPresets(badWeights)).toThrow(/权重之和必须等于/);

      const badConverter = structuredClone(valid);
      badConverter.scenarios[0].converter_id = "non_existent_converter";
      expect(() => validateScenariosPresets(badConverter)).toThrow(/不存在/);
    });
  });
});
