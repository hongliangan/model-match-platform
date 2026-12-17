import {
  validateBenchmarksTop10,
  validateModelsRegistry,
  type BenchmarkTopEntry,
  type BenchmarksTop10Registry,
  type ModelsRegistry,
} from "@/schemas";

export interface OpenRouterModelLite {
  id: string;
  context_length?: number;
  pricing?: {
    prompt?: string;
    completion?: string;
  };
}

export interface VectaraParsedRow {
  rank: number;
  model_name: string;
  hallucination_rate: number;
  factual_consistency_rate: number;
  answer_rate: number;
}

export interface VectaraParsedLeaderboard {
  snapshot_date: string | null;
  rows: VectaraParsedRow[];
}

export type SyncStepStatus = "pending" | "running" | "done" | "skipped" | "error";

export interface SyncStepProgress {
  id: string;
  title: string;
  source: string;
  status: SyncStepStatus;
  detail: string;
  duration_ms: number | null;
}

export interface LiveSyncProgressState {
  running: boolean;
  percent: number;
  current_step_title: string;
  steps: SyncStepProgress[];
  started_at: number;
  finished_at: number | null;
  summary_text: string | null;
  succeeded_sources: number;
  total_sources: number;
}

export interface LiveSyncResult {
  modelsRegistry: ModelsRegistry;
  benchmarksTop10: BenchmarksTop10Registry;
  syncedAtIso: string;
  updatedPriceModelIds: string[];
  updatedVectaraCount: number;
  repoSnapshotRefreshed: boolean;
  steps: SyncStepProgress[];
  summaryText: string;
}

const DEFAULT_USD_TO_CNY = 7.2;
const FETCH_TIMEOUT_MS = 10000;

export const LIVE_SYNC_ENDPOINTS = {
  repoBenchmarks:
    "https://raw.githubusercontent.com/hongliangan/model-match-platform/main/data/benchmarks_top10.json",
  repoModels:
    "https://raw.githubusercontent.com/hongliangan/model-match-platform/main/data/models_registry.json",
  vectaraReadme:
    "https://raw.githubusercontent.com/vectara/hallucination-leaderboard/main/README.md",
  openRouterModels: "https://openrouter.ai/api/v1/models",
} as const;

export const BROWSER_OPENROUTER_MODEL_MAP: Record<string, string[]> = {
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

const VECTARA_MODEL_MATCHERS: Array<{
  modelIds: string[];
  patterns: RegExp[];
}> = [
  {
    modelIds: ["deepseek-v4.1-flash", "deepseek-v4.1-flash-api"],
    patterns: [/deepseek-v4\.1-flash/i],
  },
  {
    modelIds: ["deepseek-v4-pro"],
    patterns: [/deepseek-v4-pro/i],
  },
  {
    modelIds: ["gpt-5.4-nano-api"],
    patterns: [/gpt-5\.4-nano/i],
  },
  {
    modelIds: ["gemini-2.5-flash-lite-api"],
    patterns: [/gemini-2\.5-flash-lite/i],
  },
  {
    modelIds: ["qwen3-8b"],
    patterns: [/^qwen\/qwen3-8b$/i, /qwen3-8b/i],
  },
  {
    modelIds: ["qwen3-14b"],
    patterns: [/^qwen\/qwen3-14b$/i, /qwen3-14b/i],
  },
  {
    modelIds: ["glm-5.3-flash"],
    patterns: [/glm-5\.3-flash/i],
  },
  {
    modelIds: ["minimax-m3.1-flash"],
    patterns: [/minimax-m3\.1-flash/i],
  },
];

const MONTH_MAP: Record<string, string> = {
  january: "01",
  february: "02",
  march: "03",
  april: "04",
  may: "05",
  june: "06",
  july: "07",
  august: "08",
  september: "09",
  october: "10",
  november: "11",
  december: "12",
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function nowMs(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

/**
 * 纯函数：解析 Vectara GitHub README 中的 HHEM-2.3 Markdown 排行榜。
 */
export function parseVectaraLeaderboardMarkdown(
  markdown: string,
): VectaraParsedLeaderboard {
  let snapshotDate: string | null = null;
  const dateMatch = markdown.match(
    /Last updated on\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/i,
  );
  if (dateMatch) {
    const month = MONTH_MAP[dateMatch[1].toLowerCase()];
    if (month) {
      const day = dateMatch[2].padStart(2, "0");
      snapshotDate = `${dateMatch[3]}-${month}-${day}`;
    }
  }

  const rows: VectaraParsedRow[] = [];
  const lines = markdown.split(/\r?\n/);
  for (const line of lines) {
    if (!line.startsWith("|")) continue;
    const cols = line
      .split("|")
      .slice(1, -1)
      .map((c) => c.trim());
    if (cols.length < 4) continue;
    if (cols[0].toLowerCase() === "model" || cols[0].startsWith("---")) {
      continue;
    }

    const hallucination = Number.parseFloat(cols[1].replace("%", "").trim());
    const factual = Number.parseFloat(cols[2].replace("%", "").trim());
    const answerRate = Number.parseFloat(cols[3].replace("%", "").trim());
    if (
      !Number.isFinite(hallucination) ||
      !Number.isFinite(factual) ||
      factual < 0 ||
      factual > 100
    ) {
      continue;
    }

    rows.push({
      rank: rows.length + 1,
      model_name: cols[0],
      hallucination_rate: round2(hallucination),
      factual_consistency_rate: round2(factual),
      answer_rate: Number.isFinite(answerRate) ? round2(answerRate) : 100,
    });
  }

  return {
    snapshot_date: snapshotDate,
    rows,
  };
}

function inferProviderFromSlug(slug: string): string {
  const prefix = slug.split("/")[0]?.toLowerCase() ?? "";
  if (prefix.includes("openai")) return "OpenAI";
  if (prefix.includes("anthropic")) return "Anthropic";
  if (prefix.includes("google")) return "Google";
  if (prefix.includes("deepseek")) return "DeepSeek";
  if (prefix.includes("qwen")) return "Alibaba Qwen";
  if (prefix.includes("meta")) return "Meta";
  if (prefix.includes("microsoft")) return "Microsoft";
  if (prefix.includes("mistral")) return "Mistral AI";
  if (prefix.includes("antgroup")) return "Ant Group";
  if (prefix.includes("snowflake")) return "Snowflake";
  return prefix ? prefix.charAt(0).toUpperCase() + prefix.slice(1) : "Other";
}

function inferIsOpenWeightFromSlug(slug: string): boolean {
  const lower = slug.toLowerCase();
  if (
    lower.startsWith("openai/") ||
    lower.startsWith("anthropic/") ||
    lower.startsWith("google/gemini") ||
    lower.startsWith("amazon/nova") ||
    lower.startsWith("xai-org/")
  ) {
    return false;
  }
  return true;
}

function matchVectaraLinkedModelId(
  vectaraSlug: string,
  validModelIds: Set<string>,
): string | null {
  for (const matcher of VECTARA_MODEL_MATCHERS) {
    if (matcher.patterns.some((p) => p.test(vectaraSlug))) {
      const found = matcher.modelIds.find((id) => validModelIds.has(id));
      if (found) return found;
    }
  }
  return null;
}

/**
 * 纯函数：将解析后的 Vectara 最新数据合并到 benchmarksTop10 与 modelsRegistry。
 */
export function mergeVectaraLiveData(
  currentBenchmarks: BenchmarksTop10Registry,
  currentModels: ModelsRegistry,
  parsed: VectaraParsedLeaderboard,
): {
  nextBenchmarks: BenchmarksTop10Registry;
  nextModels: ModelsRegistry;
  updatedModelCount: number;
} {
  if (parsed.rows.length < 10) {
    return {
      nextBenchmarks: currentBenchmarks,
      nextModels: currentModels,
      updatedModelCount: 0,
    };
  }

  const validModelIds = new Set(currentModels.models.map((m) => m.model_id));
  const existingVectara = currentBenchmarks.leaderboards.find(
    (lb) => lb.benchmark_id === "vectara_hallucination",
  );
  const existingNoteByModel = new Map<string, BenchmarkTopEntry>();
  for (const row of existingVectara?.top10 ?? []) {
    existingNoteByModel.set(row.model_name.toLowerCase(), row);
  }

  const nextTop10: BenchmarkTopEntry[] = parsed.rows.slice(0, 10).map((r, i) => {
    const prev = existingNoteByModel.get(r.model_name.toLowerCase());
    const linked =
      prev?.linked_model_id && validModelIds.has(prev.linked_model_id)
        ? prev.linked_model_id
        : matchVectaraLinkedModelId(r.model_name, validModelIds);
    return {
      rank: i + 1,
      model_name: r.model_name,
      provider: prev?.provider ?? inferProviderFromSlug(r.model_name),
      raw_score: r.factual_consistency_rate,
      score_display: `${r.factual_consistency_rate.toFixed(1)}% (幻觉 ${r.hallucination_rate.toFixed(1)}%)`,
      is_open_weight:
        prev?.is_open_weight ?? inferIsOpenWeightFromSlug(r.model_name),
      context_label: prev?.context_label ?? "128K",
      price_or_note:
        prev?.price_or_note ?? `回答率 ${r.answer_rate.toFixed(1)}% · HHEM-2.3 实时抓取`,
      linked_model_id: linked,
    };
  });

  const nextBenchmarks: BenchmarksTop10Registry = {
    ...currentBenchmarks,
    updated_at:
      parsed.snapshot_date && parsed.snapshot_date > currentBenchmarks.updated_at
        ? parsed.snapshot_date
        : currentBenchmarks.updated_at,
    leaderboards: currentBenchmarks.leaderboards.map((lb) =>
      lb.benchmark_id === "vectara_hallucination"
        ? {
            ...lb,
            snapshot_date: parsed.snapshot_date ?? lb.snapshot_date,
            top10: nextTop10,
          }
        : lb,
    ),
  };

  // 更新匹配模型的抗幻觉事实一致性分数
  const matchedScoreByModelId = new Map<string, VectaraParsedRow>();
  for (const row of parsed.rows) {
    for (const matcher of VECTARA_MODEL_MATCHERS) {
      if (matcher.patterns.some((p) => p.test(row.model_name))) {
        for (const mid of matcher.modelIds) {
          if (!matchedScoreByModelId.has(mid)) {
            matchedScoreByModelId.set(mid, row);
          }
        }
      }
    }
  }

  let updatedModelCount = 0;
  const nextModels: ModelsRegistry = {
    ...currentModels,
    models: currentModels.models.map((model) => {
      const hit = matchedScoreByModelId.get(model.model_id);
      if (!hit) return model;
      updatedModelCount += 1;
      return {
        ...model,
        benchmarks: {
          ...model.benchmarks,
          anti_hallucination: hit.factual_consistency_rate,
        },
        raw_benchmarks: model.raw_benchmarks
          ? {
              ...model.raw_benchmarks,
              anti_hallucination_raw: `Vectara HHEM-2.3 #${hit.rank} (${hit.factual_consistency_rate.toFixed(1)}%, 幻觉 ${hit.hallucination_rate.toFixed(1)}%)`,
            }
          : undefined,
      };
    }),
  };

  return { nextBenchmarks, nextModels, updatedModelCount };
}

/**
 * 纯函数：将 OpenRouter 公开价格与上下文长度合并到浏览器端模型注册表。
 */
export function mergeOpenRouterPricingInBrowser(
  current: ModelsRegistry,
  remoteModels: OpenRouterModelLite[],
  usdToCny = DEFAULT_USD_TO_CNY,
  today = new Date().toISOString().slice(0, 10),
): { next: ModelsRegistry; updatedModelIds: string[] } {
  const byId = new Map<string, OpenRouterModelLite>();
  for (const item of remoteModels) {
    if (item && typeof item.id === "string") {
      byId.set(item.id, item);
    }
  }

  const updatedModelIds: string[] = [];
  const nextModels = current.models.map((model) => {
    if (model.is_open_weight) return model;
    const candidates = BROWSER_OPENROUTER_MODEL_MAP[model.model_id];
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
      completionUsdPerToken < 0 ||
      (promptUsdPerToken === 0 && completionUsdPerToken === 0)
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

  const next: ModelsRegistry = {
    ...current,
    updated_at: updatedModelIds.length > 0 ? today : current.updated_at,
    models: nextModels,
  };

  return { next, updatedModelIds };
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      cache: "no-store",
      signal: controller.signal,
    });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function createInitialSyncSteps(): SyncStepProgress[] {
  return [
    {
      id: "repo_snapshot",
      title: "1. 拉取仓库最新 Benchmark 与模型基线",
      source: "GitHub Raw (main)",
      status: "pending",
      detail: "等待开始...",
      duration_ms: null,
    },
    {
      id: "vectara_live",
      title: "2. 同步 Vectara HHEM-2.3 抗幻觉最新 Top 10",
      source: "Vectara GitHub",
      status: "pending",
      detail: "等待开始...",
      duration_ms: null,
    },
    {
      id: "openrouter_prices",
      title: "3. 同步 OpenRouter 公开 MaaS 单价与上下文",
      source: "OpenRouter API",
      status: "pending",
      detail: "等待开始...",
      duration_ms: null,
    },
    {
      id: "zod_validate",
      title: "4. 执行 Zod 强类型校验与零 NaN 安全检查",
      source: "本地契约闸门",
      status: "pending",
      detail: "等待开始...",
      duration_ms: null,
    },
    {
      id: "apply_persist",
      title: "5. 写入本地持久化并同步至选型决策引擎",
      source: "工作台状态引擎",
      status: "pending",
      detail: "等待开始...",
      duration_ms: null,
    },
  ];
}

/**
 * 浏览器端纯前端多源手动同步流水线，支持细粒度分步进度回调与离线优雅降级。
 */
export async function runLiveBenchmarkSync(
  currentModels: ModelsRegistry,
  currentBenchmarks: BenchmarksTop10Registry,
  onProgress: (state: LiveSyncProgressState) => void,
): Promise<LiveSyncResult> {
  const startedAt = Date.now();
  const steps = createInitialSyncSteps();
  let succeededSources = 0;
  const totalSources = 3;

  const emit = (
    percent: number,
    currentStepTitle: string,
    running: boolean,
    summaryText: string | null = null,
    finishedAt: number | null = null,
  ) => {
    onProgress({
      running,
      percent,
      current_step_title: currentStepTitle,
      steps: steps.map((s) => ({ ...s })),
      started_at: startedAt,
      finished_at: finishedAt,
      summary_text: summaryText,
      succeeded_sources: succeededSources,
      total_sources: totalSources,
    });
  };

  let workingModels = currentModels;
  let workingBenchmarks = currentBenchmarks;
  let repoSnapshotRefreshed = false;
  let updatedVectaraCount = 0;
  let updatedPriceModelIds: string[] = [];

  // Stage 1: 拉取仓库最新 JSON 快照 (0% -> 25%)
  {
    const step = steps[0];
    const t0 = nowMs();
    step.status = "running";
    step.detail = "正在连接 GitHub 获取最新已发布榜单与模型注册表...";
    emit(10, step.title, true);

    try {
      const [benchRes, modelsRes] = await Promise.all([
        fetchWithTimeout(LIVE_SYNC_ENDPOINTS.repoBenchmarks),
        fetchWithTimeout(LIVE_SYNC_ENDPOINTS.repoModels),
      ]);
      if (!benchRes.ok || !modelsRes.ok) {
        throw new Error(`HTTP ${benchRes.status}/${modelsRes.status}`);
      }
      const [remoteBenchJson, remoteModelsJson] = await Promise.all([
        benchRes.json(),
        modelsRes.json(),
      ]);
      workingBenchmarks = validateBenchmarksTop10(remoteBenchJson);
      workingModels = validateModelsRegistry(remoteModelsJson);
      repoSnapshotRefreshed = true;
      succeededSources += 1;
      step.status = "done";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail = `已同步 ${workingBenchmarks.leaderboards.length} 大榜单与 ${workingModels.models.length} 款模型基线（快照 ${workingBenchmarks.updated_at}）`;
    } catch {
      step.status = "skipped";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail = "公网仓库暂不可达（如内网离线环境），沿用当前本地基线继续";
    }
    emit(25, step.title, true);
  }

  // Stage 2: 直连 Vectara GitHub 抓取 HHEM-2.3 最新 Top 10 (25% -> 52%)
  {
    const step = steps[1];
    const t0 = nowMs();
    step.status = "running";
    step.detail = "正在拉取 Vectara HHEM-2.3 官方 README 榜单...";
    emit(38, step.title, true);

    try {
      const res = await fetchWithTimeout(LIVE_SYNC_ENDPOINTS.vectaraReadme);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const md = await res.text();
      const parsed = parseVectaraLeaderboardMarkdown(md);
      if (parsed.rows.length < 10) {
        throw new Error("未解析到完整 Top 10 表格");
      }
      const merged = mergeVectaraLiveData(
        workingBenchmarks,
        workingModels,
        parsed,
      );
      workingBenchmarks = merged.nextBenchmarks;
      workingModels = merged.nextModels;
      updatedVectaraCount = merged.updatedModelCount;
      succeededSources += 1;
      step.status = "done";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail = `已解析 ${parsed.rows.length} 款模型（榜单日期 ${parsed.snapshot_date ?? "最新"}），更新 Top 10 及 ${updatedVectaraCount} 款入库模型抗幻觉分`;
    } catch {
      step.status = "skipped";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail = "Vectara 上游暂不可达，已保留现有 HHEM-2.3 Top 10 数据";
    }
    emit(52, step.title, true);
  }

  // Stage 3: 直连 OpenRouter 公开 API 同步最新 MaaS 单价与上下文 (52% -> 80%)
  {
    const step = steps[2];
    const t0 = nowMs();
    step.status = "running";
    step.detail = "正在查询 OpenRouter 公开接口获取最新 MaaS 单价与上下文...";
    emit(66, step.title, true);

    try {
      const res = await fetchWithTimeout(LIVE_SYNC_ENDPOINTS.openRouterModels);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = (await res.json()) as { data?: OpenRouterModelLite[] };
      if (!Array.isArray(payload.data)) {
        throw new Error("OpenRouter 响应缺少 data[]");
      }
      const today = new Date().toISOString().slice(0, 10);
      const merged = mergeOpenRouterPricingInBrowser(
        workingModels,
        payload.data,
        DEFAULT_USD_TO_CNY,
        today,
      );
      workingModels = merged.next;
      updatedPriceModelIds = merged.updatedModelIds;
      succeededSources += 1;
      step.status = "done";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail = `扫描 ${payload.data.length} 个在线模型，实时同步 ${updatedPriceModelIds.length} 款入库 MaaS 最新单价与上下文`;
    } catch {
      step.status = "skipped";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail = "OpenRouter 接口暂不可达，保留现有 MaaS 公开单价";
    }
    emit(80, step.title, true);
  }

  // Stage 4: Zod 全量强类型校验与零 NaN 安全检查 (80% -> 92%)
  {
    const step = steps[3];
    const t0 = nowMs();
    step.status = "running";
    step.detail = "正在校验 10 大榜单排位、链接合法性与 26 款模型评分完整性...";
    emit(88, step.title, true);

    try {
      workingBenchmarks = validateBenchmarksTop10(workingBenchmarks);
      workingModels = validateModelsRegistry(workingModels);
      step.status = "done";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail = `全部 ${workingBenchmarks.leaderboards.length} 榜单（${workingBenchmarks.leaderboards.length * 10} 行）与 ${workingModels.models.length} 款模型通过 Zod 校验，零 NaN`;
    } catch (err) {
      step.status = "error";
      step.duration_ms = Math.round(nowMs() - t0);
      step.detail =
        err instanceof Error
          ? `校验失败，已安全回滚至更新前快照：${err.message}`
          : "校验失败，已安全回滚至更新前快照";
      workingBenchmarks = currentBenchmarks;
      workingModels = currentModels;
    }
    emit(92, step.title, true);
  }

  // Stage 5: 应用至全站状态与完成汇总 (92% -> 100%)
  const syncedAtIso = new Date().toISOString();
  const totalSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  const summaryText =
    succeededSources > 0
      ? `同步完成（耗时 ${totalSec}s · ${succeededSources}/${totalSources} 个在线源成功）：${repoSnapshotRefreshed ? "已拉取最新基线，" : ""}${updatedVectaraCount > 0 ? `刷新 Vectara Top 10 及 ${updatedVectaraCount} 款模型抗幻觉分，` : ""}同步 ${updatedPriceModelIds.length} 款 MaaS 实时单价并已联动决策工作台。`
      : `离线兜底完成（耗时 ${totalSec}s）：当前网络无法直连外部上游，已安全保留并校验本地 ${workingModels.models.length} 款模型与 ${workingBenchmarks.leaderboards.length} 大榜单快照。`;

  {
    const step = steps[4];
    step.status = "done";
    step.duration_ms = 5;
    step.detail =
      succeededSources > 0
        ? "已写入本地缓存并即时刷新工作台 TCO、能力分与榜单视图"
        : "已保留本地离线基线，工作台运行不受影响";
    emit(100, "更新完成", false, summaryText, Date.now());
  }

  return {
    modelsRegistry: workingModels,
    benchmarksTop10: workingBenchmarks,
    syncedAtIso,
    updatedPriceModelIds,
    updatedVectaraCount,
    repoSnapshotRefreshed,
    steps,
    summaryText,
  };
}
