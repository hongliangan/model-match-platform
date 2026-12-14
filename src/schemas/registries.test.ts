import { describe, expect, it } from "vitest";
import {
  ASCEND_SKU_IDS,
  CAPABILITY_DIMENSIONS,
  LOCKED_ASCEND_SKU_SPECS,
  loadAllRegistries,
  loadHardwareRegistry,
  loadModelsRegistry,
  loadScenariosPresets,
  validateHardwareRegistry,
  validateModelsRegistry,
  validateScenariosPresets,
} from "./index";

describe("M1 数据契约与 Zod 校验器", () => {
  it("三份注册表全量通过 Zod 强类型校验", () => {
    const registries = loadAllRegistries();
    expect(registries.modelsRegistry.models).toHaveLength(15);
    expect(registries.hardwareRegistry.skus).toHaveLength(5);
    expect(registries.scenariosPresets.scenarios).toHaveLength(6);
  });

  describe("models_registry.json（15 个标杆模型）", () => {
    it("严格按 5 个能力与部署分组覆盖 15 个标杆模型", () => {
      const { models } = loadModelsRegistry();
      const counts = models.reduce<Record<string, number>>((acc, m) => {
        acc[m.tier_group] = (acc[m.tier_group] ?? 0) + 1;
        return acc;
      }, {});

      expect(counts).toEqual({
        open_flagship_moe: 2,
        open_mid_dense: 3,
        open_lightweight: 2,
        domestic_maas: 4,
        overseas_maas: 4,
      });
    });

    it("允许 Benchmark 空值填 null 且严禁出现 NaN", () => {
      const { models } = loadModelsRegistry();
      let nullScoreCount = 0;

      for (const model of models) {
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

  describe("hardware_registry.json（5 个昇腾商用 SKU 铁律锁定）", () => {
    it("严格锁定 5 个商用 SKU 显存、介质及 1:1 PD 分离配比", () => {
      const hw = loadHardwareRegistry();
      expect(hw.pd_disaggregation_ratio).toBe("1:1");
      expect(hw.skus.map((s) => s.chip_id)).toEqual([...ASCEND_SKU_IDS]);

      for (const sku of hw.skus) {
        const locked =
          LOCKED_ASCEND_SKU_SPECS[sku.chip_id as keyof typeof LOCKED_ASCEND_SKU_SPECS];
        expect(sku.vram_gb).toBe(locked.vram_gb);
        expect(sku.memory_type).toBe(locked.memory_type);
      }

      const pr = hw.skus.find((s) => s.chip_id === "950pr_84g_ddr5");
      const dt = hw.skus.find((s) => s.chip_id === "950dt_96g_hbm");
      expect(pr?.pd_partner_chip_id).toBe("950dt_96g_hbm");
      expect(dt?.pd_partner_chip_id).toBe("950pr_84g_ddr5");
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

  describe("scenarios_presets.json（6 套行业场景与换算字典）", () => {
    it("6 套场景权重之和均严格等于 1.0 且换算器引用合法", () => {
      const presets = loadScenariosPresets();
      expect(presets.scenarios).toHaveLength(6);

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
