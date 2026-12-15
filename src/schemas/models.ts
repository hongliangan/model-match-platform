import { z } from "zod";
import {
  ASCEND_SKU_IDS,
  CAPABILITY_DIMENSIONS,
  IsoDateSchema,
  NullableScoreSchema,
  QuantizationSchema,
} from "./common.ts";

export const BenchmarksSchema = z.object({
  reasoning: NullableScoreSchema,
  coding: NullableScoreSchema,
  chinese_long_context: NullableScoreSchema,
  anti_hallucination: NullableScoreSchema,
  instruction_tool: NullableScoreSchema,
  multimodal_ocr: NullableScoreSchema,
});

export type Benchmarks = z.infer<typeof BenchmarksSchema>;

export const BenchmarkSourceSchema = z.object({
  name: z.string().min(1),
  url: z.string().url(),
});

export const ApiPricingSchema = z.object({
  input: z.number().finite().nonnegative(),
  output: z.number().finite().nonnegative(),
});

export const LatencyProfileSchema = z.object({
  ttft_ms_p50: z.number().finite().positive(),
  tps_p50: z.number().finite().positive(),
  rate_limit_risk: z.enum(["none", "low", "medium", "high"]),
});

export const RawBenchmarksSchema = z.object({
  reasoning_raw: z.string().nullable(),
  coding_raw: z.string().nullable(),
  chinese_long_context_raw: z.string().nullable(),
  anti_hallucination_raw: z.string().nullable(),
  instruction_tool_raw: z.string().nullable(),
  multimodal_ocr_raw: z.string().nullable(),
});

export type RawBenchmarks = z.infer<typeof RawBenchmarksSchema>;

export const ModelEntrySchema = z
  .object({
    model_id: z.string().min(1),
    display_name: z.string().min(1),
    provider: z.string().min(1),
    tier_group: z.enum([
      "open_flagship_moe",
      "open_mid_dense",
      "open_lightweight",
      "domestic_maas",
      "overseas_maas",
    ]),
    is_open_weight: z.boolean(),
    region: z.enum(["domestic", "overseas"]),
    domestic_chip_support: z.enum(["full", "partial", "none"]),
    architecture: z.enum(["dense", "moe", "unknown"]),
    total_params_b: z.number().finite().positive().nullable(),
    active_params_b: z.number().finite().positive().nullable(),
    max_context_k: z.number().int().positive(),
    supports_vision: z.boolean(),
    supports_tool_calling: z.boolean(),
    min_vram_gb_fp16: z.number().finite().positive().nullable(),
    min_vram_gb_fp8: z.number().finite().positive().nullable(),
    min_vram_gb_int4: z.number().finite().positive().nullable(),
    default_quantization: QuantizationSchema.nullable(),
    api_pricing_cny_per_m: ApiPricingSchema.nullable(),
    latency_profile: LatencyProfileSchema,
    benchmarks: BenchmarksSchema,
    raw_benchmarks: RawBenchmarksSchema.optional(),
    benchmark_sources: z.array(BenchmarkSourceSchema).min(1),
    data_updated_at: IsoDateSchema,
    recommended_ascend_sku: z.enum(ASCEND_SKU_IDS).nullable(),
    notes: z.string().min(1),
  })
  .superRefine((model, ctx) => {
    // 开源可私有化模型必须提供参数量与显存下限
    if (model.is_open_weight) {
      if (model.total_params_b === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["total_params_b"],
          message: `开源私有化模型 ${model.model_id} 必须填写 total_params_b`,
        });
      }
      if (
        model.min_vram_gb_fp8 === null ||
        model.min_vram_gb_fp16 === null ||
        model.min_vram_gb_int4 === null
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["min_vram_gb_fp8"],
          message: `开源私有化模型 ${model.model_id} 必须填写 FP16/FP8/INT4 最低显存估算值`,
        });
      }
    } else {
      // 外部 MaaS API 模型必须提供公开单价
      if (model.api_pricing_cny_per_m === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["api_pricing_cny_per_m"],
          message: `外部 MaaS API 模型 ${model.model_id} 必须填写 api_pricing_cny_per_m`,
        });
      }
    }

    // 至少有一项非空 Benchmark，避免全空模型进入排序引擎
    const hasAtLeastOneScore = CAPABILITY_DIMENSIONS.some(
      (dim) => model.benchmarks[dim] !== null,
    );
    if (!hasAtLeastOneScore) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["benchmarks"],
        message: `模型 ${model.model_id} 至少需要一项非空 Benchmark 评分`,
      });
    }
  });

export type ModelEntry = z.infer<typeof ModelEntrySchema>;

export const ModelsRegistrySchema = z
  .object({
    schema_version: z.string().min(1),
    updated_at: IsoDateSchema,
    scoring_methodology: z.string().min(1),
    models: z.array(ModelEntrySchema).min(1),
  })
  .superRefine((registry, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < registry.models.length; i++) {
      const id = registry.models[i].model_id;
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["models", i, "model_id"],
          message: `存在重复的 model_id: ${id}`,
        });
      }
      seen.add(id);
    }
  });

export type ModelsRegistry = z.infer<typeof ModelsRegistrySchema>;
