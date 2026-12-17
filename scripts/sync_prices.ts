import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ModelsRegistrySchema, type ModelsRegistry } from "../src/schemas/models.ts";

export interface OpenRouterModelItem {
  id: string;
  context_length?: number;
  pricing?: {
    prompt?: string;
    completion?: string;
  };
}

/**
 * OpenRouter 模型 ID 与本地 models_registry.json 的映射表。
 * 价格单位：OpenRouter 返回美元/Token，脚本换算为人民币/百万 Token。
 */
const OPENROUTER_MODEL_MAP: Record<string, string[]> = {
  "deepseek-v4.1-flash-api": [
    "deepseek/deepseek-v4.1-flash-1214",
    "deepseek/deepseek-v4.1-flash-1017",
    "deepseek/deepseek-v4.1-flash",
    "deepseek/deepseek-chat",
  ],
  "qwen4-max-api": ["qwen/qwen4-max", "qwen/qwen-max"],
  "qwen3.5-flash-api": ["qwen/qwen3.5-flash", "qwen/qwen-turbo"],
  "step-5-api": ["stepfun/step-5", "stepfun/step-3"],
  "glm-5.4-api": ["z-ai/glm-5.4", "z-ai/glm-5"],
  "gpt-6.3-astra-api": ["openai/gpt-6.3-astra", "openai/gpt-6.3"],
  "claude-fable-5.2-api": [
    "anthropic/claude-fable-5.2",
    "anthropic/claude-opus-5.5",
  ],
  "gemini-4-neon-api": ["google/gemini-4-neon", "google/gemini-4-pro"],
  "claude-sonnet-5.5-api": [
    "anthropic/claude-sonnet-5.5",
    "anthropic/claude-sonnet-4",
  ],
  "gpt-6.2-sol-api": ["openai/gpt-6.2-sol", "openai/gpt-5"],
  "gemini-4-hydrogen-api": [
    "google/gemini-4-hydrogen",
    "google/gemini-2.5-flash",
  ],
  "gpt-5.4-nano-api": ["openai/gpt-5.4-nano", "openai/gpt-4o-mini"],
  "gemini-2.5-flash-lite-api": [
    "google/gemini-2.5-flash-lite",
    "google/gemini-2.5-flash-lite-preview",
  ],
};

const DEFAULT_USD_TO_CNY = 7.2;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * 纯函数：将上游聚合 API 快照合并到本地模型注册表，并执行全量 Zod 强类型校验。
 * 若校验失败直接抛出异常，确保不覆盖前一日可用快照。
 */
export function mergeOpenRouterPricing(
  current: ModelsRegistry,
  remoteModels: OpenRouterModelItem[],
  usdToCny = DEFAULT_USD_TO_CNY,
  today = new Date().toISOString().slice(0, 10),
): { next: ModelsRegistry; updatedModelIds: string[] } {
  const byId = new Map<string, OpenRouterModelItem>();
  for (const item of remoteModels) {
    if (item && typeof item.id === "string") {
      byId.set(item.id, item);
    }
  }

  const updatedModelIds: string[] = [];
  const nextModels = current.models.map((model) => {
    if (model.is_open_weight) return model;
    const candidates = OPENROUTER_MODEL_MAP[model.model_id];
    if (!candidates) return model;

    const matched = candidates
      .map((cid) => byId.get(cid))
      .find((item) => item !== undefined);
    if (!matched?.pricing?.prompt || !matched.pricing.completion) {
      return model;
    }

    const promptUsdPerToken = Number(matched.pricing.prompt);
    const completionUsdPerToken = Number(matched.pricing.completion);
    if (
      !Number.isFinite(promptUsdPerToken) ||
      !Number.isFinite(completionUsdPerToken) ||
      promptUsdPerToken < 0 ||
      completionUsdPerToken < 0
    ) {
      return model;
    }

    const inputCnyPerM = round2(promptUsdPerToken * 1_000_000 * usdToCny);
    const outputCnyPerM = round2(completionUsdPerToken * 1_000_000 * usdToCny);

    const nextContextK =
      typeof matched.context_length === "number" &&
      Number.isFinite(matched.context_length) &&
      matched.context_length >= 4096
        ? Math.max(model.max_context_k, Math.round(matched.context_length / 1024))
        : model.max_context_k;

    updatedModelIds.push(model.model_id);
    return {
      ...model,
      max_context_k: nextContextK,
      api_pricing_cny_per_m: {
        input: inputCnyPerM,
        output: outputCnyPerM,
      },
      data_updated_at: today,
    };
  });

  const candidateRegistry: ModelsRegistry = {
    ...current,
    updated_at: updatedModelIds.length > 0 ? today : current.updated_at,
    models: nextModels,
  };

  // 铁律：写入前必须通过 Zod 全量强类型校验
  const validated = ModelsRegistrySchema.parse(candidateRegistry);
  return { next: validated, updatedModelIds };
}

async function runCli() {
  const isDryRun = process.argv.includes("--dry-run");
  const usdToCny = Number(process.env.USD_TO_CNY ?? DEFAULT_USD_TO_CNY);
  const currentFile = fileURLToPath(import.meta.url);
  const registryPath = path.resolve(
    path.dirname(currentFile),
    "../data/models_registry.json",
  );

  const rawText = fs.readFileSync(registryPath, "utf-8");
  const current = ModelsRegistrySchema.parse(JSON.parse(rawText));

  const endpoint =
    process.env.OPENROUTER_MODELS_URL ?? "https://openrouter.ai/api/v1/models";
  console.log(`[sync_prices] Fetching ${endpoint} (dryRun=${isDryRun})...`);

  const response = await fetch(endpoint, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(
      `Upstream pricing API failed with HTTP ${response.status} ${response.statusText}`,
    );
  }

  const payload = (await response.json()) as { data?: OpenRouterModelItem[] };
  if (!Array.isArray(payload.data)) {
    throw new Error("Unexpected OpenRouter response format: missing data[]");
  }

  const { next, updatedModelIds } = mergeOpenRouterPricing(
    current,
    payload.data,
    usdToCny,
  );

  console.log(
    `[sync_prices] Zod validation passed. Matched ${updatedModelIds.length} models: ${updatedModelIds.join(", ") || "(none)"}`,
  );

  if (!isDryRun && updatedModelIds.length > 0) {
    fs.writeFileSync(
      registryPath,
      `${JSON.stringify(next, null, 2)}\n`,
      "utf-8",
    );
    console.log(`[sync_prices] Updated ${registryPath}`);
  } else {
    console.log("[sync_prices] Dry-run or no changes; file untouched.");
  }
}

const isDirectExec =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExec) {
  runCli().catch((err) => {
    console.error("[sync_prices] Aborted safely, previous snapshot preserved:", err);
    process.exitCode = 1;
  });
}
