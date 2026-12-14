import { describe, expect, it } from "vitest";
import { loadAllRegistries } from "@/schemas";
import {
  createWorkloadFromScenario,
  evaluateMultiWorkloads,
} from "@/engine";
import {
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
          id: "google/gemini-2.5-flash",
          context_length: 1048576,
          pricing: {
            prompt: "0.00000015",
            completion: "0.0000006",
          },
        },
      ],
      7.2,
      "2026-12-15",
    );

    expect(updatedModelIds).toContain("gemini-2.5-flash-api");
    const flash = next.models.find((m) => m.model_id === "gemini-2.5-flash-api");
    expect(flash?.api_pricing_cny_per_m?.input).toBeCloseTo(1.08, 2);
    expect(flash?.api_pricing_cny_per_m?.output).toBeCloseTo(4.32, 2);
    expect(next.updated_at).toBe("2026-12-15");
  });
});
