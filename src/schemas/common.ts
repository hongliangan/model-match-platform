import { z } from "zod";

export const CAPABILITY_DIMENSIONS = [
  "reasoning",
  "coding",
  "chinese_long_context",
  "anti_hallucination",
  "instruction_tool",
  "multimodal_ocr",
] as const;

export type CapabilityDimension = (typeof CAPABILITY_DIMENSIONS)[number];

export const CAPABILITY_DIMENSION_LABELS: Record<CapabilityDimension, string> = {
  reasoning: "复杂推理",
  coding: "代码工程",
  chinese_long_context: "中文与长文",
  anti_hallucination: "抗幻觉/事实性",
  instruction_tool: "指令遵循/工具调用",
  multimodal_ocr: "多模态/OCR",
};

export const ASCEND_SKU_IDS = [
  "910b_32g",
  "910b_64g",
  "910c_64g",
  "950pr_84g_ddr5",
  "950dt_96g_hbm",
] as const;

export type AscendSkuId = (typeof ASCEND_SKU_IDS)[number];

/**
 * 铁律：昇腾 5 个商用 SKU 显存与介质严格锁定，不可在运行时或数据配置中漂移。
 */
export const LOCKED_ASCEND_SKU_SPECS: Record<
  AscendSkuId,
  { vram_gb: number; memory_type: "HBM" | "DDR5" }
> = {
  "910b_32g": { vram_gb: 32, memory_type: "HBM" },
  "910b_64g": { vram_gb: 64, memory_type: "HBM" },
  "910c_64g": { vram_gb: 64, memory_type: "HBM" },
  "950pr_84g_ddr5": { vram_gb: 84, memory_type: "DDR5" },
  "950dt_96g_hbm": { vram_gb: 96, memory_type: "HBM" },
};

export const HardwareVendorSchema = z.enum(["ascend", "nvidia", "other"]);
export type HardwareVendor = z.infer<typeof HardwareVendorSchema>;

export const AscendChipFamilySchema = z.enum([
  "910b",
  "910c",
  "950pr",
  "950dt",
  "nvidia_h20",
  "nvidia_h200",
  "nvidia_b200",
  "nvidia_b300",
  "nvidia_gb300",
]);
export type AscendChipFamily = z.infer<typeof AscendChipFamilySchema>;

export const FormFactorSchema = z.enum([
  "standard_8card",
  "superpod_air",
  "superpod_liquid",
]);
export type FormFactor = z.infer<typeof FormFactorSchema>;

export const MemoryTypeSchema = z.enum(["HBM", "DDR5"]);
export type MemoryType = z.infer<typeof MemoryTypeSchema>;

export const InterconnectTypeSchema = z.enum([
  "HCCS_RoCE",
  "UB_LingQu",
  "NVLink_IB",
  "NVLink_NVSwitch",
]);
export type InterconnectType = z.infer<typeof InterconnectTypeSchema>;

export const QuantizationSchema = z.enum([
  "FP16",
  "BF16",
  "FP8",
  "HiF8",
  "INT8",
  "INT4",
  "MXFP4",
  "FP4",
]);
export type Quantization = z.infer<typeof QuantizationSchema>;

export const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "日期必须为 YYYY-MM-DD 格式");

export const FiniteScoreSchema = z
  .number()
  .finite()
  .min(0)
  .max(100);

export const NullableScoreSchema = FiniteScoreSchema.nullable();
