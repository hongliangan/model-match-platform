import { z } from "zod";
import {
  ASCEND_SKU_IDS,
  AscendChipFamilySchema,
  FormFactorSchema,
  HardwareVendorSchema,
  InterconnectTypeSchema,
  IsoDateSchema,
  LOCKED_ASCEND_SKU_SPECS,
  MemoryTypeSchema,
  QuantizationSchema,
  type AscendSkuId,
} from "./common";

const FormFactorFactorMapSchema = z.object({
  standard_8card: z.number().finite().positive().nullable(),
  superpod_air: z.number().finite().positive().nullable(),
  superpod_liquid: z.number().finite().positive().nullable(),
});

export const HardwareSkuSchema = z
  .object({
    chip_id: z.string().min(1),
    vendor: HardwareVendorSchema.optional().default("ascend"),
    chip_family: AscendChipFamilySchema,
    display_name: z.string().min(1),
    vram_gb: z.number().int().positive(),
    memory_type: MemoryTypeSchema,
    cards_per_node: z.number().int().positive(),
    mem_bandwidth_tbps: z.number().finite().positive(),
    fp16_tflops: z.number().finite().positive(),
    fp8_tflops: z.number().finite().positive().nullable(),
    int8_tops: z.number().finite().positive().nullable().optional().default(null),
    fp4_tflops: z.number().finite().positive().nullable().optional().default(null),
    supported_quantizations: z.array(QuantizationSchema).min(1),
    supported_form_factors: z.array(FormFactorSchema).min(1),
    interconnect_type: InterconnectTypeSchema,
    comm_efficiency_factor: FormFactorFactorMapSchema,
    pd_1to1_gain_factor: FormFactorFactorMapSchema,
    pd_role: z.enum([
      "homogeneous",
      "prefill_specialized",
      "decode_specialized",
    ]),
    pd_partner_chip_id: z.string().min(1).nullable(),
    dist_kv_gain_cap: z.number().finite().min(1).max(2.5),
    base_tokens_per_sec_70b_equiv: z.number().finite().positive(),
    unit_price_est_cny: z.number().finite().positive(),
    monthly_amortized_ops_cny: z.number().finite().positive(),
    tdp_w: z.number().int().positive(),
    positioning: z.string().min(1),
  })
  .superRefine((sku, ctx) => {
    // 若为内置 5 个锁定商用 SKU，严格校验显存与介质
    if ((ASCEND_SKU_IDS as readonly string[]).includes(sku.chip_id)) {
      const locked = LOCKED_ASCEND_SKU_SPECS[sku.chip_id as AscendSkuId];
      if (sku.vram_gb !== locked.vram_gb) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["vram_gb"],
          message: `铁律违背：${sku.chip_id} 显存必须锁定为 ${locked.vram_gb}GB，实际为 ${sku.vram_gb}GB`,
        });
      }
      if (sku.memory_type !== locked.memory_type) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["memory_type"],
          message: `铁律违背：${sku.chip_id} 显存介质必须锁定为 ${locked.memory_type}，实际为 ${sku.memory_type}`,
        });
      }
    }

    // 校验每个支持的形态均配置了有效通信系数与 1:1 PD 分离增益
    for (const ff of sku.supported_form_factors) {
      if (sku.comm_efficiency_factor[ff] === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["comm_efficiency_factor", ff],
          message: `${sku.chip_id} 支持形态 ${ff}，必须提供通信效率系数`,
        });
      }
      if (sku.pd_1to1_gain_factor[ff] === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pd_1to1_gain_factor", ff],
          message: `${sku.chip_id} 支持形态 ${ff}，必须提供 1:1 PD 分离增益系数`,
        });
      }
    }

    // 异构特化芯片必须声明 1:1 搭档芯片
    if (sku.pd_role !== "homogeneous" && !sku.pd_partner_chip_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pd_partner_chip_id"],
        message: `${sku.chip_id} 为异构 PD 角色（${sku.pd_role}），必须指定 1:1 搭档芯片`,
      });
    }
  });

export type HardwareSku = z.infer<typeof HardwareSkuSchema>;

export const HardwareRegistrySchema = z
  .object({
    schema_version: z.string().min(1),
    updated_at: IsoDateSchema,
    pd_disaggregation_ratio: z.literal("1:1"),
    estimation_disclaimer: z.string().min(1),
    skus: z.array(HardwareSkuSchema).min(5),
  })
  .superRefine((registry, ctx) => {
    const seen = new Set<string>();
    for (let i = 0; i < registry.skus.length; i++) {
      const id = registry.skus[i].chip_id;
      if (seen.has(id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["skus", i, "chip_id"],
          message: `存在重复的昇腾 SKU 标识: ${id}`,
        });
      }
      seen.add(id);
    }

    // 铁律：5 个核心商用 SKU 必须全部存在
    for (const requiredId of ASCEND_SKU_IDS) {
      if (!seen.has(requiredId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["skus"],
          message: `缺少必需的昇腾商用 SKU: ${requiredId}`,
        });
      }
    }

    // 校验 pd_partner_chip_id 指向合法 SKU
    for (let i = 0; i < registry.skus.length; i++) {
      const partner = registry.skus[i].pd_partner_chip_id;
      if (partner && !seen.has(partner)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["skus", i, "pd_partner_chip_id"],
          message: `PD 搭档芯片 ${partner} 不存在于硬件注册表中`,
        });
      }
    }
  });

export type HardwareRegistry = z.infer<typeof HardwareRegistrySchema>;
