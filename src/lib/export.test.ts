import { describe, expect, it } from "vitest";
import { loadAllRegistries } from "@/schemas";
import {
  createWorkloadFromScenario,
  evaluateMultiWorkloads,
} from "@/engine";
import {
  aggregateAscendProcurement,
  buildMarkdownProposal,
  buildRoutingPolicyJson,
} from "./export";
import { mergeOpenRouterPricing } from "../../scripts/sync_prices";

const registries = loadAllRegistries();

describe("M4 导出模块与价格同步校验", () => {
  it("导出的 Markdown 建议书包含完整章节、昇腾拆解、淘汰归因与 95% 实测指引", () => {
    const sc = registries.scenariosPresets.scenarios[0]; // 合同与标书风险深审
    const wl = createWorkloadFromScenario(sc, "wl_contract");
    const summary = evaluateMultiWorkloads([wl], registries);

    const md = buildMarkdownProposal(summary, registries);
    expect(md).toContain("# 企业级混合大模型与算力配置建议书");
    expect(md).toContain("国产化昇腾算力与加速增益拆解");
    expect(md).toContain("为什么淘汰其他热门模型");
    expect(md).toContain("触发涉密数据不出域红线");
    expect(md).toContain("95%");
    expect(md).not.toContain("NaN");
  });

  it("多子环节完整方案（7 个环节并行）正确汇总总表、整机 8 卡起步与采购总价清单", () => {
    const workloads = registries.scenariosPresets.scenarios.map((sc, idx) =>
      createWorkloadFromScenario(sc, `wl_multi_${idx + 1}`),
    );
    const summary = evaluateMultiWorkloads(workloads, registries);
    const procurement = aggregateAscendProcurement(summary);
    const aggregatedTotalCards = procurement.reduce(
      (acc, item) => acc + item.total_cards,
      0,
    );
    const aggregatedTotalCapex = procurement.reduce(
      (acc, item) => acc + item.total_capex_cny,
      0,
    );

    expect(summary.results).toHaveLength(7);
    expect(aggregatedTotalCards).toBe(summary.total_ascend_cards);
    expect(procurement.length).toBeGreaterThan(0);
    for (const item of procurement) {
      expect(item.total_cards).toBeGreaterThanOrEqual(8);
      expect(item.total_cards % item.cards_per_node).toBe(0);
      expect(item.total_nodes).toBeGreaterThanOrEqual(1);
    }
    expect(Math.abs(aggregatedTotalCapex - summary.total_hardware_capex_cny)).toBeLessThanOrEqual(
      procurement.length * 2,
    );

    const md = buildMarkdownProposal(summary, registries);
    expect(md).toContain("### 全项目子环节配置汇总表");
    expect(md).toContain("### 昇腾硬件采购汇总清单（整机 8 卡起步）");
    expect(md).toContain("一次性硬件采购总价（CapEx）");
    expect(md).toContain("## 环节 7：");
    expect(md).not.toContain("NaN");
  });

  it("导出的 AI 网关路由策略 JSON 在涉密场景下严禁外部溢出", () => {
    const sc = registries.scenariosPresets.scenarios[0];
    const wl = createWorkloadFromScenario(sc, "wl_secret");
    wl.constraints.strict_data_residency = true;

    const summary = evaluateMultiWorkloads([wl], registries);
    const policy = buildRoutingPolicyJson(summary);

    expect(policy.workloads).toHaveLength(1);
    expect(policy.workloads[0].deployment_mode).toBe("pure_private");
    expect(policy.workloads[0].data_residency_policy.strict_data_residency).toBe(true);
    expect(policy.workloads[0].data_residency_policy.allow_external_overflow).toBe(false);
    expect(policy.workloads[0].overflow_route).toBeNull();
    expect(policy.workloads[0].primary_route.target).toBe("private_ascend_cluster");
  });

  it("sync_prices 合并函数正确换算 OpenRouter 价格并通过 Zod 强校验", () => {
    const { next, updatedModelIds } = mergeOpenRouterPricing(
      registries.modelsRegistry,
      [
        {
          id: "google/gemini-4-hydrogen",
          context_length: 1048576,
          pricing: {
            prompt: "0.0000015",
            completion: "0.0000075",
          },
        },
      ],
      7.2,
      "2026-12-15",
    );

    expect(updatedModelIds).toContain("gemini-4-hydrogen-api");
    const hydrogen = next.models.find(
      (m) => m.model_id === "gemini-4-hydrogen-api",
    );
    expect(hydrogen?.api_pricing_cny_per_m?.input).toBeCloseTo(10.8, 2);
    expect(hydrogen?.api_pricing_cny_per_m?.output).toBeCloseTo(54.0, 2);
    expect(next.updated_at).toBe("2026-12-15");
  });
});
