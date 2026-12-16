import { describe, expect, it } from "vitest";
import {
  CAPABILITY_DIMENSIONS,
  loadAllRegistries,
  type ModelEntry,
} from "@/schemas";
import {
  computeCapabilityScore,
  computeLogCostScore,
  createWorkloadFromScenario,
  estimateAscendCompute,
  evaluateMultiWorkloads,
  evaluateWorkload,
  pruneModels,
  translateBusinessWorkload,
} from "./index";

const registries = loadAllRegistries();

function getScenarioWorkload(scenarioId: string) {
  const sc = registries.scenariosPresets.scenarios.find(
    (s) => s.scenario_id === scenarioId,
  );
  if (!sc) throw new Error(`Scenario not found: ${scenarioId}`);
  return createWorkloadFromScenario(sc);
}

describe("M2 核心决策引擎单元测试", () => {
  describe("6 套行业默认场景全链路端到端验证（≤ 50ms & 零 NaN）", () => {
    for (const sc of registries.scenariosPresets.scenarios) {
      it(`场景「${sc.name}」正常产出推荐方案且耗时 ≤ 50ms、无 NaN`, () => {
        const wl = createWorkloadFromScenario(sc);
        const res = evaluateWorkload(wl, registries);

        expect(res.has_empty_pool).toBe(false);
        expect(res.primary).not.toBeNull();
        expect(res.deployment).not.toBeNull();
        expect(res.explanation).not.toBeNull();
        expect(res.compute_time_ms).toBeLessThanOrEqual(50);

        // 主推模型属性必须与轴 2 部署形态严格自洽（绝不出现“开源模型 + 纯外部 MaaS”矛盾）
        if (res.deployment!.mode === "pure_maas") {
          expect(res.primary!.model.is_open_weight).toBe(false);
        } else {
          expect(res.primary!.model.is_open_weight).toBe(true);
          expect(res.primary!.ascend_sizing).not.toBeNull();
          expect(res.primary!.ascend_sizing!.recommended_cards % 8).toBe(0);
        }

        for (const c of res.ranked_candidates) {
          expect(Number.isFinite(c.capability_score)).toBe(true);
          expect(Number.isFinite(c.cost_score)).toBe(true);
          expect(Number.isFinite(c.speed_score)).toBe(true);
          expect(Number.isFinite(c.final_score)).toBe(true);
          expect(Number.isFinite(c.monthly_cost_cny)).toBe(true);
        }
      });
    }
  });

  describe("铁律 1：涉密不出域 100% 一票否决闭源模型", () => {
    it("strict_data_residency=true 时闭源模型零误放，并锁定纯私有化部署", () => {
      const wl = getScenarioWorkload("contract_deep_review");
      wl.constraints.strict_data_residency = true;

      const pruning = pruneModels(registries.modelsRegistry.models, wl);
      const closedModels = registries.modelsRegistry.models.filter(
        (m) => !m.is_open_weight,
      );

      expect(closedModels.length).toBeGreaterThan(0);
      for (const closed of closedModels) {
        const rec = pruning.all.find((r) => r.model.model_id === closed.model_id);
        expect(rec?.eligible).toBe(false);
        expect(rec?.reject_reasons).toContain("触发涉密数据不出域红线");
      }

      expect(pruning.eligible.every((r) => r.model.is_open_weight)).toBe(true);

      const res = evaluateWorkload(wl, registries);
      expect(res.primary?.model.is_open_weight).toBe(true);
      expect(res.deployment?.mode).toBe("pure_private");
      expect(res.deployment?.overflow_maas_candidate).toBeNull();
      expect(res.deployment?.cost_comparison.pure_maas_cny).toBeNull();
    });
  });

  describe("铁律 2：Benchmark 空值按比例重分配权重，全链路严禁 NaN", () => {
    it("存在 null 维度时有效权重重新归一化之和严格等于 1.0 且不按 0 分惩罚", () => {
      const kimi = registries.modelsRegistry.models.find(
        (m) => m.model_id === "kimi-k3.1-pro",
      )!;
      // 该模型 anti_hallucination 尚未入选 Vectara 榜单，严格为 null
      expect(kimi.benchmarks.anti_hallucination).toBeNull();

      const weights = {
        reasoning: 0.4,
        coding: 0.2,
        chinese_long_context: 0.2,
        anti_hallucination: 0.2,
        instruction_tool: 0.0,
        multimodal_ocr: 0.0,
      };

      const cap = computeCapabilityScore(kimi, weights);
      const effectiveSum = CAPABILITY_DIMENSIONS.reduce(
        (acc, d) => acc + cap.effective_weights[d],
        0,
      );
      expect(effectiveSum).toBeCloseTo(1.0, 6);
      expect(cap.effective_weights.anti_hallucination).toBe(0);
      expect(cap.effective_weights.reasoning).toBeCloseTo(0.5, 6); // 0.4 / 0.8
      expect(cap.capability_score).toBeGreaterThan(85);
      expect(Number.isNaN(cap.capability_score)).toBe(false);
    });

    it("极端边界：所有加权维度全为空或单价全部相等时绝不输出 NaN", () => {
      const base = registries.modelsRegistry.models[0];
      const allNullWeighted: ModelEntry = {
        ...base,
        benchmarks: {
          reasoning: null,
          coding: null,
          chinese_long_context: 80,
          anti_hallucination: null,
          instruction_tool: null,
          multimodal_ocr: null,
        },
      };
      const cap1 = computeCapabilityScore(allNullWeighted, {
        reasoning: 0.5,
        coding: 0.5,
        chinese_long_context: 0,
        anti_hallucination: 0,
        instruction_tool: 0,
        multimodal_ocr: 0,
      });
      expect(cap1.capability_score).toBe(80);
      expect(Number.isFinite(cap1.capability_score)).toBe(true);

      const allSixNull: ModelEntry = {
        ...base,
        benchmarks: {
          reasoning: null,
          coding: null,
          chinese_long_context: null,
          anti_hallucination: null,
          instruction_tool: null,
          multimodal_ocr: null,
        },
      };
      const cap2 = computeCapabilityScore(allSixNull, {
        reasoning: 1,
        coding: 0,
        chinese_long_context: 0,
        anti_hallucination: 0,
        instruction_tool: 0,
        multimodal_ocr: 0,
      });
      expect(cap2.capability_score).toBe(50);

      // P_max === P_min 对数成本分安全兜底
      expect(computeLogCostScore(10, 10, 10)).toBe(80);
      expect(Number.isFinite(computeLogCostScore(0, 0, 0))).toBe(true);
    });
  });

  describe("铁律 3：昇腾国产化算力、超节点、1:1 PD 分离与分布式 KV Cache 量化引擎", () => {
    it("合同深审 64K 场景下切换普通/超节点、950PR+950DT 异构 1:1 PD 与分布式 KV Cache 数值严格联动", () => {
      const wlBase = getScenarioWorkload("contract_deep_review");
      wlBase.business_volume = 800; // 中高并发，确保发挥超节点与 PD 分离效应
      wlBase.ascend.preferred_chip = "950dt_96g_hbm";

      const flagship = registries.modelsRegistry.models.find(
        (m) => m.model_id === "deepseek-v4.1-flash",
      )!;
      const traffic = translateBusinessWorkload(
        wlBase,
        registries.scenariosPresets,
      );

      // 1) 普通形态 + 关闭 PD + 关闭分布式 KV
      const wlStdOff = structuredClone(wlBase);
      wlStdOff.ascend.form_factor = "standard_8card";
      wlStdOff.ascend.enable_pd_1to1 = false;
      wlStdOff.ascend.enable_dist_kv_cache = false;
      const szStdOff = estimateAscendCompute(
        flagship,
        wlStdOff,
        traffic,
        registries.hardwareRegistry,
      )!;

      expect(szStdOff.comm_efficiency_factor).toBe(0.75);
      expect(szStdOff.pd_gain_factor).toBe(1.0);
      expect(szStdOff.dist_kv_gain_factor).toBe(1.0);
      expect(szStdOff.optimized_ttft_ms).toBe(szStdOff.raw_ttft_ms);

      // 2) 液冷超节点 + 开启 1:1 PD（950PR+950DT 异构）+ 开启分布式 KV
      const wlPodOn = structuredClone(wlBase);
      wlPodOn.ascend.form_factor = "superpod_liquid";
      wlPodOn.ascend.enable_pd_1to1 = true;
      wlPodOn.ascend.enable_dist_kv_cache = true;
      const szPodOn = estimateAscendCompute(
        flagship,
        wlPodOn,
        traffic,
        registries.hardwareRegistry,
      )!;

      expect(szPodOn.pd_mode).toBe("heterogeneous_1to1_950");
      expect(szPodOn.partner_sku?.chip_id).toBe("950pr_84g_ddr5");
      expect(szPodOn.prefill_cards).toBe(szPodOn.decode_cards);
      expect(szPodOn.prefill_cards + szPodOn.decode_cards).toBe(
        szPodOn.recommended_cards,
      );
      expect(szPodOn.comm_efficiency_factor).toBe(0.94);
      expect(szPodOn.pd_gain_factor).toBe(1.48);
      expect(szPodOn.dist_kv_gain_factor).toBeGreaterThan(1.4);

      // 验证分布式 KV Cache TTFT 削减公式：raw * (1 - 0.75 * hit_rate)
      const expectedTtft = Math.round(
        szPodOn.raw_ttft_ms * (1 - 0.75 * wlPodOn.traffic.prefix_cache_hit_rate),
      );
      expect(szPodOn.optimized_ttft_ms).toBe(expectedTtft);
      expect(szPodOn.kv_cache_hbm_savings_gb).toBeGreaterThan(0);

      // 超节点 + PD + KV 的综合加速倍率远高于普通无加速形态
      expect(szPodOn.total_acceleration_multiplier).toBeGreaterThan(
        szStdOff.total_acceleration_multiplier * 2,
      );

      // 验证集群有效吞吐公式严格对齐
      const expectedClusterTps =
        szPodOn.single_card_base_tps *
        szPodOn.recommended_cards *
        szPodOn.comm_efficiency_factor *
        szPodOn.pd_gain_factor *
        szPodOn.dist_kv_gain_factor;
      expect(szPodOn.cluster_effective_tps).toBeCloseTo(expectedClusterTps, 0);
    });

    it("同构 1:1 PD 支持单机 8 卡内 4P+4D（180B/27B 仅需 1 台 910B 64G）；单侧超 4 卡时才升 2 台并触发小流量省钱警告", () => {
      // 1) Qwen3.8-Flash-Next (180B, INT8 207GB) 在 910B 64G 上单侧 4 卡可用 217.6GB，支持 1 台 8 卡机内 4P+4D
      const wl180 = getScenarioWorkload("enterprise_rag_office");
      wl180.business_volume = 300;
      wl180.ascend.preferred_chip = "910b_64g";
      wl180.ascend.form_factor = "standard_8card";
      wl180.ascend.enable_pd_1to1 = true;

      const model180b = registries.modelsRegistry.models.find(
        (m) => m.model_id === "qwen3.8-flash-next",
      )!;
      const traffic180 = translateBusinessWorkload(wl180, registries.scenariosPresets);
      const sz180 = estimateAscendCompute(
        model180b,
        wl180,
        traffic180,
        registries.hardwareRegistry,
      )!;
      expect(sz180.pd_mode).toBe("homogeneous_1to1");
      expect(sz180.recommended_nodes).toBe(1);
      expect(sz180.recommended_cards).toBe(8);
      expect(sz180.prefill_cards).toBe(4);
      expect(sz180.decode_cards).toBe(4);
      expect(sz180.pd_ratio_label).toContain("单机内 1:1");

      // 2) GLM-5.3-Flash (320B, INT8 368GB) 单机混部 1 台 910B 64G（可用 435GB）装得下，但单侧 4 卡装不下，开启 PD 翻倍成 2 台 16 卡并触发省钱警告
      const wl320 = getScenarioWorkload("enterprise_rag_office");
      wl320.business_volume = 50; // 极小流量
      wl320.ascend.preferred_chip = "910b_64g";
      wl320.ascend.form_factor = "standard_8card";
      wl320.ascend.enable_pd_1to1 = true;

      const model320b = registries.modelsRegistry.models.find(
        (m) => m.model_id === "glm-5.3-flash",
      )!;
      const traffic320 = translateBusinessWorkload(wl320, registries.scenariosPresets);
      const sz320 = estimateAscendCompute(
        model320b,
        wl320,
        traffic320,
        registries.hardwareRegistry,
      )!;

      expect(sz320.pd_mode).toBe("homogeneous_1to1");
      expect(sz320.recommended_nodes).toBe(2);
      expect(sz320.prefill_cards).toBe(8);
      expect(sz320.decode_cards).toBe(8);
      expect(sz320.pd_small_traffic_warning).toBe(
        "当前流量规模单机混部更省钱，建议关闭 PD 分离",
      );
    });

    it("无液冷机房约束下 950 系列自动选用风冷超节点（Atlas 850E），910C 回退普通 8 卡", () => {
      const wl = getScenarioWorkload("contract_deep_review");
      wl.ascend.air_cooled_only = true;
      wl.ascend.form_factor = "superpod_liquid";

      const flagship = registries.modelsRegistry.models.find(
        (m) => m.model_id === "deepseek-v4.1-flash",
      )!;
      const traffic = translateBusinessWorkload(wl, registries.scenariosPresets);

      wl.ascend.preferred_chip = "950dt_96g_hbm";
      const sz950 = estimateAscendCompute(
        flagship,
        wl,
        traffic,
        registries.hardwareRegistry,
      )!;
      expect(sz950.form_factor).toBe("superpod_air");
      expect(sz950.form_factor_fallback_note).toContain("Atlas 850E");

      wl.ascend.preferred_chip = "910c_64g";
      const sz910c = estimateAscendCompute(
        flagship,
        wl,
        traffic,
        registries.hardwareRegistry,
      )!;
      expect(sz910c.form_factor).toBe("standard_8card");
    });
  });

  describe("轴 2 部署形态判定与多子环节组合评估", () => {
    it("低频复杂战略 Agent（50 次/日）判定为纯外部 MaaS API 避免买卡闲置", () => {
      const wl = getScenarioWorkload("complex_agent_strategy");
      const res = evaluateWorkload(wl, registries);
      expect(res.deployment?.mode).toBe("pure_maas");
      expect(res.primary?.model.is_open_weight).toBe(false);
    });

    it("高并发强潮汐智能客服支持混合弹性路由且提供三段式成本对比", () => {
      const wl = getScenarioWorkload("high_concurrency_cs");
      wl.business_volume = 50000;
      const res = evaluateWorkload(wl, registries);
      expect(["hybrid_elastic", "pure_maas"]).toContain(res.deployment?.mode);
      expect(res.deployment?.cost_comparison.pure_private_cny).not.toBeNull();
      expect(res.deployment?.cost_comparison.pure_maas_cny).not.toBeNull();
    });

    it("暂不清楚兜底模式套用保守中位值并附带估算口径说明", () => {
      const wl = getScenarioWorkload("contract_deep_review");
      wl.volume_uncertain = true;
      const res = evaluateWorkload(wl, registries);
      expect(res.traffic.used_conservative_fallback).toBe(true);
      expect(res.traffic.effective_volume).toBe(100);
      expect(res.traffic.estimation_notes[0]).toContain("保守中位值");
    });

    it("多子环节组合负载（L1 提取 + L3 风险深审）正确汇总月成本与昇腾总卡数", () => {
      const wlL1 = getScenarioWorkload("batch_ocr_processing");
      wlL1.id = "sub_l1";
      wlL1.name = "子环节 1：条款与票据初筛（L1）";
      wlL1.constraints.strict_data_residency = true;

      const wlL3 = getScenarioWorkload("contract_deep_review");
      wlL3.id = "sub_l3";
      wlL3.name = "子环节 2：高风险合同深审（L3）";

      const summary = evaluateMultiWorkloads([wlL1, wlL3], registries);
      expect(summary.results).toHaveLength(2);
      expect(summary.total_monthly_cost_cny).toBeGreaterThan(0);
      expect(summary.total_ascend_cards).toBeGreaterThan(0);
      expect(summary.compute_time_ms).toBeLessThanOrEqual(50);
    });

    it("高频 AI Coding 默认主推海外顶级代码旗舰（GPT-6.3/Claude Fable/Gemini 4 Neon），涉密私有化主推 DeepSeek-V4.1 Flash", () => {
      const wl = getScenarioWorkload("high_freq_ai_coding");
      const res = evaluateWorkload(wl, registries);

      expect(res.has_empty_pool).toBe(false);
      expect(res.primary).not.toBeNull();
      const frontierCodingIds = [
        "gpt-6.3-astra-api",
        "claude-fable-5.2-api",
        "gemini-4-neon-api",
      ];
      // 允许出域时，TOP 1 必须是 2026-12 前沿顶级代码旗舰，且跨厂商主备同样为顶级旗舰
      expect(frontierCodingIds).toContain(res.primary!.model.model_id);
      expect(frontierCodingIds).toContain(
        res.deployment?.failover_candidate?.model.model_id,
      );
      expect(res.deployment?.failover_candidate?.model.provider).not.toBe(
        res.primary!.model.provider,
      );
      expect(res.deployment?.mode).toBe("pure_maas");

      // 开启涉密不出域时，无空池并主推高速低时延私有化代码 MoE：DeepSeek-V4.1 Flash
      wl.constraints.strict_data_residency = true;
      const secretRes = evaluateWorkload(wl, registries);
      expect(secretRes.has_empty_pool).toBe(false);
      expect(secretRes.deployment?.mode).toBe("pure_private");
      expect(secretRes.primary?.model.model_id).toBe("deepseek-v4.1-flash");
      expect(secretRes.primary?.ascend_sizing?.pd_mode).toBe(
        "heterogeneous_1to1_950",
      );
    });

    it("手工调节并发、TPOT、TTOT 参数实时联动 KV 显存、昇腾卡数与速度 SLA 得分", () => {
      const wlDefault = getScenarioWorkload("contract_deep_review");
      const baseRes = evaluateWorkload(wlDefault, registries);

      expect(baseRes.traffic.is_concurrency_overridden).toBe(false);
      expect(baseRes.traffic.recommended_concurrency).toBeGreaterThanOrEqual(12);
      expect(baseRes.primary?.estimated_tpot_ms).toBeGreaterThan(0);
      expect(baseRes.primary?.estimated_ttot_ms).toBeGreaterThan(
        baseRes.primary!.estimated_ttft_ms,
      );

      // 手工调高并发至 400 路并收紧 TPOT 至 12ms/tok、TTOT 至 10s
      const wlHighSla = getScenarioWorkload("contract_deep_review");
      wlHighSla.traffic.concurrency_override = 400;
      wlHighSla.traffic.tpot_limit_ms = 12;
      wlHighSla.traffic.ttot_limit_ms = 10000;
      const highRes = evaluateWorkload(wlHighSla, registries);

      expect(highRes.traffic.is_concurrency_overridden).toBe(true);
      expect(highRes.traffic.estimated_peak_concurrency).toBe(400);
      // 并发飙升后 KV 显存占用与推荐卡数必然大于默认配置
      expect(highRes.primary!.ascend_sizing!.kv_cache_vram_gb).toBeGreaterThan(
        baseRes.primary!.ascend_sizing!.kv_cache_vram_gb,
      );
      expect(highRes.primary!.ascend_sizing!.recommended_cards).toBeGreaterThan(
        baseRes.primary!.ascend_sizing!.recommended_cards,
      );
    });

    it("经济性原则与最小整机 8 卡起步铁律：严禁推荐买不到的散卡，且支持采购总价预算上限与自定义报价联动", () => {
      // 1) 涉密批量票据 OCR（alpha=0 极致省钱）：主推 ≤14B 轻量多模态模型，但必须整机 8 卡起步（1 台 910B 32G，绝不出现 1/2/4 张散卡）
      const wlOcrPrivate = getScenarioWorkload("batch_ocr_processing");
      wlOcrPrivate.alpha = 0;
      wlOcrPrivate.constraints.strict_data_residency = true;
      const ocrRes = evaluateWorkload(wlOcrPrivate, registries);
      expect(ocrRes.has_empty_pool).toBe(false);
      expect(ocrRes.primary!.model.total_params_b).toBeLessThanOrEqual(14);
      expect(ocrRes.primary!.ascend_sizing?.primary_sku.chip_id).toBe("910b_32g");
      expect(ocrRes.primary!.ascend_sizing?.recommended_cards).toBe(8);
      expect(ocrRes.primary!.ascend_sizing?.recommended_nodes).toBe(1);

      // 2) 开启 1:1 PD 分离时：同构可机内 4P+4D（总计 ≥ 8 卡整机），异构 950PR+950DT 至少 8P+8D（≥ 16 卡 2 台）
      const wlCode = getScenarioWorkload("code_assistant_debug");
      wlCode.alpha = 0;
      wlCode.ascend.enable_pd_1to1 = true;
      const codeRes = evaluateWorkload(wlCode, registries);
      expect(codeRes.has_empty_pool).toBe(false);
      const codeSz = codeRes.primary!.ascend_sizing!;
      expect(codeSz.prefill_cards).toBe(codeSz.decode_cards);
      expect(codeSz.recommended_cards).toBeGreaterThanOrEqual(8);
      expect(codeSz.recommended_cards % 8).toBe(0);
      if (codeSz.pd_mode === "heterogeneous_1to1_950") {
        expect(codeSz.recommended_cards).toBeGreaterThanOrEqual(16);
      } else {
        expect(codeSz.prefill_cards).toBeGreaterThanOrEqual(4);
      }

      // 3) 采购总价预算上限（100 万元）剪枝超出预算的昂贵机型，保留单台 910B 32G/64G
      const wlCapex = getScenarioWorkload("enterprise_rag_office");
      wlCapex.constraints.max_hardware_capex_cny = 1_000_000;
      const capexRes = evaluateWorkload(wlCapex, registries);
      expect(capexRes.has_empty_pool).toBe(false);
      expect(
        capexRes.primary!.ascend_sizing!.hardware_capex_est_cny,
      ).toBeLessThanOrEqual(1_000_000);
      const capexRejected = capexRes.pruning.rejected.filter((r) =>
        r.triggered_rules.includes("capex_budget"),
      );
      expect(capexRejected.length).toBeGreaterThan(0);

      // 4) 手工调整硬件单卡报价实时联动整机采购总价
      const customHw = structuredClone(registries.hardwareRegistry);
      const sku32 = customHw.skus.find((s) => s.chip_id === "910b_32g")!;
      sku32.unit_price_est_cny = 50000; // 8 卡整机 = 40 万
      const customRegistries = { ...registries, hardwareRegistry: customHw };
      const customOcrRes = evaluateWorkload(wlOcrPrivate, customRegistries);
      expect(
        customOcrRes.primary!.ascend_sizing!.hardware_capex_est_cny,
      ).toBe(400_000);

      // 5) 允许出域高并发客服（alpha=0.20）：主推极低价经济 API 或轻量模型，绝不选用高价旗舰
      const wlCs = getScenarioWorkload("high_concurrency_cs");
      const csRes = evaluateWorkload(wlCs, registries);
      expect(csRes.has_empty_pool).toBe(false);
      expect(["gpt-6.3-astra-api", "claude-fable-5.2-api"]).not.toContain(
        csRes.primary!.model.model_id,
      );
      expect(csRes.primary!.effective_unit_price_cny_per_m).toBeLessThanOrEqual(5);
    });

    it("采购总价上限阶梯联动：合同深审在 200万 / 120万 / 80万 / 50万 下自动降配整机并白盒留痕", () => {
      // 不限预算：默认走 950PR+950DT 1:1 PD 超节点（约 318.1 万）
      const wlUnlimited = getScenarioWorkload("contract_deep_review");
      const resUnlimited = evaluateWorkload(wlUnlimited, registries);
      const unlimitedCapex = resUnlimited.primary!.ascend_sizing!.hardware_capex_est_cny;
      expect(unlimitedCapex).toBeGreaterThan(2_000_000);

      // 200 万上限：自动降配为单机混部（≤ 200 万）且附带节省说明，绝不误清空候选池
      const wl200 = getScenarioWorkload("contract_deep_review");
      wl200.constraints.max_hardware_capex_cny = 2_000_000;
      const res200 = evaluateWorkload(wl200, registries);
      expect(res200.has_empty_pool).toBe(false);
      expect(res200.primary!.ascend_sizing!.hardware_capex_est_cny).toBeLessThanOrEqual(
        2_000_000,
      );
      expect(res200.primary!.ascend_sizing!.form_factor_fallback_note).toContain(
        "已按采购总价上限",
      );

      // 120 万上限：自动匹配单台 910B 64G / 950PR 84G 整机（≤ 120 万）
      const wl120 = getScenarioWorkload("contract_deep_review");
      wl120.constraints.max_hardware_capex_cny = 1_200_000;
      const res120 = evaluateWorkload(wl120, registries);
      expect(res120.has_empty_pool).toBe(false);
      expect(res120.primary!.ascend_sizing!.hardware_capex_est_cny).toBeLessThanOrEqual(
        1_200_000,
      );

      // 80 万上限：自动匹配单台 910B 32G（68 万）及 256GB 显存内合格模型
      const wl80 = getScenarioWorkload("contract_deep_review");
      wl80.constraints.max_hardware_capex_cny = 800_000;
      const res80 = evaluateWorkload(wl80, registries);
      expect(res80.has_empty_pool).toBe(false);
      expect(res80.primary!.ascend_sizing!.hardware_capex_est_cny).toBeLessThanOrEqual(
        800_000,
      );
      expect(res80.primary!.ascend_sizing!.primary_sku.chip_id).toBe("910b_32g");

      // 50 万上限（涉密不出域）：低于最低单台 8 卡 910B 32G（68 万），触发空池并给出采购预算建议
      const wl50 = getScenarioWorkload("contract_deep_review");
      wl50.constraints.max_hardware_capex_cny = 500_000;
      const res50 = evaluateWorkload(wl50, registries);
      expect(res50.has_empty_pool).toBe(true);
      expect(res50.empty_pool_suggestions[0]).toContain("硬件采购总价预算上限");
    });
  });
});
