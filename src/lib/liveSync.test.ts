import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadAllRegistries,
  validateBenchmarksTop10,
  validateModelsRegistry,
} from "@/schemas";
import {
  LIVE_SYNC_ENDPOINTS,
  mergeOpenRouterPricingInBrowser,
  mergeVectaraLiveData,
  parseVectaraLeaderboardMarkdown,
  runLiveBenchmarkSync,
  type LiveSyncProgressState,
} from "./liveSync";

const SAMPLE_VECTARA_MARKDOWN = `
# Hallucination Leaderboard

Last updated on November 30, 2026

|Model|Hallucination Rate|Factual Consistency Rate|Answer Rate|Average Summary Length (Words)|
|---|---|---|---|---|
|deepseek/deepseek-v4.1-flash|0.5%|99.5%|100.0%|95.2|
|openai/gpt-5.4-nano|0.7%|99.3%|99.8%|88.1|
|google/gemini-2.5-flash-lite|0.9%|99.1%|100.0%|91.0|
|qwen/qwen3-8b|1.1%|98.9%|100.0%|87.4|
|qwen/qwen3-14b|1.2%|98.8%|99.9%|90.1|
|anthropic/claude-fable-5.2|1.3%|98.7%|99.5%|92.3|
|meta/llama-4-maverick|1.4%|98.6%|99.7%|89.0|
|microsoft/phi-4-plus|1.5%|98.5%|99.6%|84.2|
|mistral/mistral-large-3|1.6%|98.4%|99.4%|93.7|
|snowflake/arctic-2|1.8%|98.2%|99.2%|86.5|
|invalid-row|N/A|N/A|N/A|0|
`;

describe("liveSync", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses Vectara HHEM-2.3 Markdown table and date accurately", () => {
    const parsed = parseVectaraLeaderboardMarkdown(SAMPLE_VECTARA_MARKDOWN);
    expect(parsed.snapshot_date).toBe("2026-11-30");
    expect(parsed.rows).toHaveLength(10);
    expect(parsed.rows[0]).toEqual({
      rank: 1,
      model_name: "deepseek/deepseek-v4.1-flash",
      hallucination_rate: 0.5,
      factual_consistency_rate: 99.5,
      answer_rate: 100,
    });
    expect(parsed.rows[9].rank).toBe(10);
    expect(parsed.rows[9].factual_consistency_rate).toBe(98.2);
  });

  it("merges Vectara Top 10 and updates matched model anti_hallucination scores", () => {
    const { modelsRegistry, benchmarksTop10 } = loadAllRegistries();
    const parsed = parseVectaraLeaderboardMarkdown(SAMPLE_VECTARA_MARKDOWN);

    const { nextBenchmarks, nextModels, updatedModelCount } =
      mergeVectaraLiveData(benchmarksTop10, modelsRegistry, parsed);

    expect(updatedModelCount).toBeGreaterThanOrEqual(5);

    const validatedBenchmarks = validateBenchmarksTop10(nextBenchmarks);
    const validatedModels = validateModelsRegistry(nextModels);

    const vectaraBoard = validatedBenchmarks.leaderboards.find(
      (lb) => lb.benchmark_id === "vectara_hallucination",
    );
    expect(vectaraBoard?.snapshot_date).toBe("2026-11-30");
    expect(vectaraBoard?.top10).toHaveLength(10);
    expect(vectaraBoard?.top10[0].model_name).toBe("deepseek/deepseek-v4.1-flash");
    expect(vectaraBoard?.top10[0].raw_score).toBe(99.5);

    const dsFlash = validatedModels.models.find(
      (m) => m.model_id === "deepseek-v4.1-flash",
    );
    expect(dsFlash?.benchmarks.anti_hallucination).toBe(99.5);
    expect(dsFlash?.raw_benchmarks?.anti_hallucination_raw).toContain("99.5%");
  });

  it("merges OpenRouter pricing into CNY/M and guards against 0/0 or negative pricing", () => {
    const { modelsRegistry } = loadAllRegistries();
    const { next, updatedModelIds } = mergeOpenRouterPricingInBrowser(
      modelsRegistry,
      [
        {
          id: "deepseek/deepseek-v4.1-flash-1214",
          context_length: 262144,
          pricing: {
            prompt: "0.00000028",
            completion: "0.00000042",
          },
        },
        {
          id: "openai/gpt-6.3-astra",
          context_length: 409600,
          pricing: {
            prompt: "0",
            completion: "0",
          },
        },
        {
          id: "anthropic/claude-fable-5.2",
          context_length: 204800,
          pricing: {
            prompt: "-1",
            completion: "-1",
          },
        },
      ],
      7.2,
      "2026-12-17",
    );

    expect(updatedModelIds).toEqual(["deepseek-v4.1-flash-api"]);
    const validated = validateModelsRegistry(next);
    const dsApi = validated.models.find(
      (m) => m.model_id === "deepseek-v4.1-flash-api",
    );
    // 0.00000028 * 1_000_000 * 7.2 = 2.016 -> 2.02
    expect(dsApi?.api_pricing_cny_per_m?.input).toBe(2.02);
    // 0.00000042 * 1_000_000 * 7.2 = 3.024 -> 3.02
    expect(dsApi?.api_pricing_cny_per_m?.output).toBe(3.02);
    expect(dsApi?.max_context_k).toBeGreaterThanOrEqual(256);
    expect(dsApi?.data_updated_at).toBe("2026-12-17");
  });

  it("runs end-to-end live sync with monotonic progress (0 -> 100%) when online", async () => {
    const { modelsRegistry, benchmarksTop10 } = loadAllRegistries();

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input) => {
        const url = String(input);
        if (url === LIVE_SYNC_ENDPOINTS.repoBenchmarks) {
          return new Response(JSON.stringify(benchmarksTop10), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url === LIVE_SYNC_ENDPOINTS.repoModels) {
          return new Response(JSON.stringify(modelsRegistry), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url === LIVE_SYNC_ENDPOINTS.vectaraReadme) {
          return new Response(SAMPLE_VECTARA_MARKDOWN, {
            status: 200,
            headers: { "Content-Type": "text/plain" },
          });
        }
        if (url === LIVE_SYNC_ENDPOINTS.openRouterModels) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: "deepseek/deepseek-v4.1-flash-1214",
                  context_length: 131072,
                  pricing: { prompt: "0.00000025", completion: "0.00000040" },
                },
              ],
            }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        return new Response("Not Found", { status: 404 });
      },
    );

    const progressEvents: LiveSyncProgressState[] = [];
    const result = await runLiveBenchmarkSync(
      modelsRegistry,
      benchmarksTop10,
      (state) => progressEvents.push(state),
    );

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(progressEvents.length).toBeGreaterThanOrEqual(8);

    // 进度百分比严格单调递增，最终到达 100% 且 running=false
    for (let i = 1; i < progressEvents.length; i++) {
      expect(progressEvents[i].percent).toBeGreaterThanOrEqual(
        progressEvents[i - 1].percent,
      );
    }
    const finalEvent = progressEvents[progressEvents.length - 1];
    expect(finalEvent.percent).toBe(100);
    expect(finalEvent.running).toBe(false);
    expect(finalEvent.succeeded_sources).toBe(3);
    expect(finalEvent.steps.every((s) => s.status === "done")).toBe(true);

    expect(result.repoSnapshotRefreshed).toBe(true);
    expect(result.updatedVectaraCount).toBeGreaterThan(0);
    expect(result.updatedPriceModelIds).toEqual(["deepseek-v4.1-flash-api"]);
    expect(() => validateModelsRegistry(result.modelsRegistry)).not.toThrow();
    expect(() => validateBenchmarksTop10(result.benchmarksTop10)).not.toThrow();
  });

  it("gracefully falls back to local snapshot when offline/unreachable", async () => {
    const { modelsRegistry, benchmarksTop10 } = loadAllRegistries();

    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new Error("Network unreachable"),
    );

    const progressEvents: LiveSyncProgressState[] = [];
    const result = await runLiveBenchmarkSync(
      modelsRegistry,
      benchmarksTop10,
      (state) => progressEvents.push(state),
    );

    const finalEvent = progressEvents[progressEvents.length - 1];
    expect(finalEvent.percent).toBe(100);
    expect(finalEvent.running).toBe(false);
    expect(finalEvent.succeeded_sources).toBe(0);
    expect(finalEvent.steps[0].status).toBe("skipped");
    expect(finalEvent.steps[1].status).toBe("skipped");
    expect(finalEvent.steps[2].status).toBe("skipped");
    expect(finalEvent.steps[3].status).toBe("done");
    expect(finalEvent.steps[4].status).toBe("done");

    expect(result.repoSnapshotRefreshed).toBe(false);
    expect(result.updatedPriceModelIds).toEqual([]);
    expect(result.modelsRegistry.models.length).toBe(
      modelsRegistry.models.length,
    );
    expect(result.benchmarksTop10.leaderboards.length).toBe(
      benchmarksTop10.leaderboards.length,
    );
    expect(result.summaryText).toContain("离线兜底完成");
  });
});
