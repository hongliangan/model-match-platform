import { z } from "zod";
import {
  ASCEND_SKU_IDS,
  CAPABILITY_DIMENSIONS,
  FormFactorSchema,
  IsoDateSchema,
} from "./common";

export const BusinessConverterSchema = z.object({
  converter_id: z.string().min(1),
  label: z.string().min(1),
  unit_name: z.string().min(1),
  input_tokens_per_unit: z.number().int().positive(),
  output_tokens_per_unit: z.number().int().positive(),
  calls_per_unit: z.number().int().positive(),
  typical_io_ratio_label: z.string().min(1),
  notes: z.string().min(1),
});

export type BusinessConverter = z.infer<typeof BusinessConverterSchema>;

export const CapabilityWeightsSchema = z
  .object({
    reasoning: z.number().finite().min(0).max(1),
    coding: z.number().finite().min(0).max(1),
    chinese_long_context: z.number().finite().min(0).max(1),
    anti_hallucination: z.number().finite().min(0).max(1),
    instruction_tool: z.number().finite().min(0).max(1),
    multimodal_ocr: z.number().finite().min(0).max(1),
  })
  .superRefine((weights, ctx) => {
    const sum = CAPABILITY_DIMENSIONS.reduce((acc, dim) => acc + weights[dim], 0);
    if (Math.abs(sum - 1) > 1e-6) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `6 维能力权重之和必须等于 1.0，当前之和为 ${sum.toFixed(4)}`,
      });
    }
  });

export type CapabilityWeights = z.infer<typeof CapabilityWeightsSchema>;

export const ScenarioConstraintsSchema = z.object({
  strict_data_residency: z.boolean(),
  domestic_chip_required: z.boolean(),
  required_context_k: z.number().int().positive(),
  require_vision: z.boolean(),
  max_vram_gb: z.number().finite().positive().nullable(),
  max_hardware_capex_cny: z.number().finite().positive().nullable().optional(),
  require_ha_failover: z.boolean(),
});

export type ScenarioConstraints = z.infer<typeof ScenarioConstraintsSchema>;

export const TrafficProfileSchema = z.object({
  peak_to_valley_ratio: z.number().finite().min(1).max(20),
  recommended_concurrency: z.number().int().positive(),
  concurrency_override: z.number().int().positive().nullable().optional(),
  ttft_limit_ms: z.number().finite().positive().nullable(),
  tpot_limit_ms: z.number().finite().positive().nullable(),
  ttot_limit_ms: z.number().finite().positive().nullable(),
  is_offline_batch: z.boolean(),
  active_hours_per_day: z.number().finite().min(1).max(24),
  prefix_cache_hit_rate: z.number().finite().min(0).max(0.95),
});

export type TrafficProfile = z.infer<typeof TrafficProfileSchema>;

export const AscendDefaultsSchema = z.object({
  preferred_chip: z.union([
    z.literal("auto"),
    z.enum(ASCEND_SKU_IDS),
    z.string().min(1),
  ]),
  form_factor: z.union([z.literal("auto"), FormFactorSchema]),
  air_cooled_only: z.boolean(),
  enable_pd_1to1: z.boolean(),
  enable_dist_kv_cache: z.boolean(),
});

export type AscendDefaults = z.infer<typeof AscendDefaultsSchema>;

export const ScenarioPresetSchema = z.object({
  scenario_id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string().min(1),
  converter_id: z.string().min(1),
  business_unit_label: z.string().min(1),
  business_unit_short: z.string().min(1),
  default_volume: z.number().finite().positive(),
  fallback_volume: z.number().finite().positive(),
  default_alpha: z.number().finite().min(0).max(1),
  core_dimension_redline: z.number().finite().min(0).max(100),
  capability_weights: CapabilityWeightsSchema,
  default_constraints: ScenarioConstraintsSchema,
  traffic_profile: TrafficProfileSchema,
  ascend_defaults: AscendDefaultsSchema,
  recommended_direction: z.string().min(1),
});

export type ScenarioPreset = z.infer<typeof ScenarioPresetSchema>;

export const ConservativeDefaultsSchema = z.object({
  peak_to_valley_ratio: z.number().finite().min(1),
  input_output_ratio: z.number().finite().positive(),
  active_hours_per_day: z.number().finite().min(1).max(24),
  prefix_cache_hit_rate: z.number().finite().min(0).max(0.95),
  estimation_label: z.string().min(1),
});

export const ScenariosPresetsSchema = z
  .object({
    schema_version: z.string().min(1),
    updated_at: IsoDateSchema,
    conservative_defaults: ConservativeDefaultsSchema,
    business_converters: z.array(BusinessConverterSchema).min(1),
    scenarios: z.array(ScenarioPresetSchema).min(1),
  })
  .superRefine((data, ctx) => {
    const converterIds = new Set<string>();
    for (let i = 0; i < data.business_converters.length; i++) {
      const id = data.business_converters[i].converter_id;
      if (converterIds.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["business_converters", i, "converter_id"],
          message: `存在重复的 converter_id: ${id}`,
        });
      }
      converterIds.add(id);
    }

    const scenarioIds = new Set<string>();
    for (let i = 0; i < data.scenarios.length; i++) {
      const sc = data.scenarios[i];
      if (scenarioIds.has(sc.scenario_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scenarios", i, "scenario_id"],
          message: `存在重复的 scenario_id: ${sc.scenario_id}`,
        });
      }
      scenarioIds.add(sc.scenario_id);

      if (!converterIds.has(sc.converter_id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["scenarios", i, "converter_id"],
          message: `场景 ${sc.scenario_id} 引用的换算器 ${sc.converter_id} 不存在`,
        });
      }
    }
  });

export type ScenariosPresets = z.infer<typeof ScenariosPresetsSchema>;
