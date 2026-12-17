import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Cpu,
  Database,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import {
  CAPABILITY_DIMENSIONS,
  CAPABILITY_DIMENSION_LABELS,
  type CapabilityDimension,
  type ModelEntry,
  type ValidatedRegistries,
} from "@/schemas";
import {
  runLiveBenchmarkSync,
  type LiveSyncProgressState,
  type LiveSyncResult,
  type SyncStepStatus,
} from "@/lib/liveSync";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface ModelsAndBenchmarksPageProps {
  registries: ValidatedRegistries;
  lastSyncedAt: string | null;
  isSynced: boolean;
  onApplySyncedData: (result: LiveSyncResult) => void;
  onResetSyncedData: () => void;
}

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function renderStepStatusIcon(status: SyncStepStatus) {
  switch (status) {
    case "running":
      return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-blue-600" />;
    case "done":
      return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />;
    case "skipped":
      return <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />;
    case "error":
      return <XCircle className="h-4 w-4 shrink-0 text-red-600" />;
    case "pending":
    default:
      return <Circle className="h-4 w-4 shrink-0 text-slate-300" />;
  }
}

function getStepStatusLabel(status: SyncStepStatus): {
  text: string;
  className: string;
} {
  switch (status) {
    case "running":
      return {
        text: "执行中",
        className: "border-blue-200 bg-blue-50 text-blue-700",
      };
    case "done":
      return {
        text: "已完成",
        className: "border-emerald-200 bg-emerald-50 text-emerald-700",
      };
    case "skipped":
      return {
        text: "已降级跳过",
        className: "border-amber-200 bg-amber-50 text-amber-700",
      };
    case "error":
      return {
        text: "异常回滚",
        className: "border-red-200 bg-red-50 text-red-700",
      };
    case "pending":
    default:
      return {
        text: "等待中",
        className: "border-slate-200 bg-slate-50 text-slate-500",
      };
  }
}

type ModelFilter =
  | "all"
  | "economic_small"
  | "open_weight"
  | "domestic_maas"
  | "overseas_maas";

function isEconomicSmallModel(m: ModelEntry): boolean {
  if (m.tier_group === "open_lightweight") return true;
  if (m.is_open_weight && m.total_params_b !== null && m.total_params_b <= 14) {
    return true;
  }
  if (
    !m.is_open_weight &&
    m.api_pricing_cny_per_m !== null &&
    m.api_pricing_cny_per_m.input <= 2.5
  ) {
    return true;
  }
  return false;
}

const TIER_LABELS: Record<ModelEntry["tier_group"], string> = {
  open_flagship_moe: "开源旗舰 MoE",
  open_mid_dense: "开源主力/中等",
  open_lightweight: "开源轻量（≤14B）",
  domestic_maas: "国内 MaaS API",
  overseas_maas: "海外 MaaS API",
};

const RAW_KEY_BY_DIMENSION: Record<
  CapabilityDimension,
  keyof NonNullable<ModelEntry["raw_benchmarks"]>
> = {
  reasoning: "reasoning_raw",
  coding: "coding_raw",
  chinese_long_context: "chinese_long_context_raw",
  anti_hallucination: "anti_hallucination_raw",
  instruction_tool: "instruction_tool_raw",
  multimodal_ocr: "multimodal_ocr_raw",
};

function formatContextLabel(contextK: number): string {
  if (contextK >= 1000) {
    const m = contextK / 1000;
    return `${Number.isInteger(m) ? m : m.toFixed(2)}M`;
  }
  return `${contextK}K`;
}

function getRankBadgeClass(rank: number): string {
  if (rank === 1) {
    return "border-amber-300 bg-amber-100 text-amber-900 font-bold";
  }
  if (rank === 2) {
    return "border-slate-300 bg-slate-100 text-slate-800 font-bold";
  }
  if (rank === 3) {
    return "border-orange-300 bg-orange-100 text-orange-900 font-bold";
  }
  return "border-slate-200 bg-white text-slate-600";
}

function getScoreBadgeClass(score: number): string {
  if (score >= 95) return "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (score >= 90) return "bg-blue-50 text-blue-800 border-blue-200";
  if (score >= 82) return "bg-slate-100 text-slate-800 border-slate-200";
  return "bg-slate-50 text-slate-600 border-slate-200";
}

export function ModelsAndBenchmarksPage({
  registries,
  lastSyncedAt,
  isSynced,
  onApplySyncedData,
  onResetSyncedData,
}: ModelsAndBenchmarksPageProps) {
  const { modelsRegistry, benchmarksTop10, hardwareRegistry } = registries;
  const leaderboards = benchmarksTop10.leaderboards;

  const [activeBenchmarkId, setActiveBenchmarkId] = useState<string>(
    leaderboards[0]?.benchmark_id ?? "",
  );
  const [modelFilter, setModelFilter] = useState<ModelFilter>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [highlightedModelId, setHighlightedModelId] = useState<string | null>(
    null,
  );
  const [syncProgress, setSyncProgress] =
    useState<LiveSyncProgressState | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const isSyncing = syncProgress?.running ?? false;

  useEffect(() => {
    if (!isSyncing) return;
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 120);
    return () => window.clearInterval(timer);
  }, [isSyncing]);

  const handleManualSync = async () => {
    if (isSyncing) return;
    setNowTick(Date.now());
    const result = await runLiveBenchmarkSync(
      modelsRegistry,
      benchmarksTop10,
      (progress) => {
        setSyncProgress(progress);
      },
    );
    onApplySyncedData(result);
  };

  const handleResetSnapshot = () => {
    if (isSyncing) return;
    onResetSyncedData();
    setSyncProgress(null);
  };

  const elapsedSec = syncProgress
    ? Math.max(
        0,
        ((syncProgress.finished_at ?? nowTick) - syncProgress.started_at) /
          1000,
      ).toFixed(1)
    : "0.0";

  const activeLeaderboard =
    leaderboards.find((lb) => lb.benchmark_id === activeBenchmarkId) ??
    leaderboards[0];

  const modelsById = useMemo(() => {
    const map = new Map<string, ModelEntry>();
    for (const m of modelsRegistry.models) {
      map.set(m.model_id, m);
    }
    return map;
  }, [modelsRegistry.models]);

  const skuLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const sku of hardwareRegistry.skus) {
      map.set(sku.chip_id, sku.display_name);
    }
    return map;
  }, [hardwareRegistry.skus]);

  const counts = useMemo(() => {
    let open = 0;
    let domesticMaas = 0;
    let overseasMaas = 0;
    let economicSmall = 0;
    for (const m of modelsRegistry.models) {
      if (isEconomicSmallModel(m)) economicSmall += 1;
      if (m.is_open_weight) open += 1;
      else if (m.tier_group === "domestic_maas") domesticMaas += 1;
      else overseasMaas += 1;
    }
    return {
      total: modelsRegistry.models.length,
      open,
      domesticMaas,
      overseasMaas,
      economicSmall,
    };
  }, [modelsRegistry.models]);

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return modelsRegistry.models.filter((m) => {
      if (modelFilter === "economic_small" && !isEconomicSmallModel(m)) {
        return false;
      }
      if (modelFilter === "open_weight" && !m.is_open_weight) return false;
      if (modelFilter === "domestic_maas" && m.tier_group !== "domestic_maas") {
        return false;
      }
      if (modelFilter === "overseas_maas" && m.tier_group !== "overseas_maas") {
        return false;
      }
      if (!q) return true;
      return (
        m.display_name.toLowerCase().includes(q) ||
        m.model_id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q)
      );
    });
  }, [modelsRegistry.models, modelFilter, searchQuery]);

  const handleJumpToModel = (modelId: string) => {
    setModelFilter("all");
    setSearchQuery("");
    setHighlightedModelId(modelId);
    window.setTimeout(() => {
      const el = document.getElementById(`model-row-${modelId}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 60);
  };

  return (
    <div className="space-y-6">
      {/* 顶部手动实时更新控制条 + 分步进度面板 */}
      <Card className="border-slate-200/90 bg-white">
        <CardContent className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-slate-950">
                  Benchmark 榜单与 MaaS 单价实时更新
                </h2>
                {isSynced && lastSyncedAt ? (
                  <Badge
                    variant="outline"
                    className="border-emerald-200 bg-emerald-50 font-mono text-[11px] text-emerald-800"
                  >
                    <Clock className="mr-1 h-3 w-3" />
                    最近同步：{formatSyncTimestamp(lastSyncedAt)}
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-600"
                  >
                    当前使用内置快照（{benchmarksTop10.updated_at}）
                  </Badge>
                )}
              </div>
              <p className="text-xs text-slate-600">
                点击右侧按钮可从浏览器直连拉取 GitHub 最新基线、Vectara HHEM-2.3
                抗幻觉最新 Top 10 与 OpenRouter 公开 MaaS 单价，并通过 Zod
                强类型校验后即时同步至选型决策工作台（内网离线时自动安全保留本地快照）。
              </p>
            </div>

            <div className="no-print flex flex-wrap items-center gap-2">
              {isSynced && (
                <button
                  id="reset-benchmarks-btn"
                  type="button"
                  disabled={isSyncing}
                  onClick={handleResetSnapshot}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  恢复内置快照
                </button>
              )}
              <button
                id="sync-benchmarks-btn"
                type="button"
                disabled={isSyncing}
                onClick={handleManualSync}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-400"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`}
                />
                {isSyncing
                  ? `正在更新... (${syncProgress?.percent ?? 0}%)`
                  : "手动更新最新数据"}
              </button>
            </div>
          </div>

          {syncProgress && (
            <div
              id="benchmark-sync-progress-panel"
              className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3.5"
            >
              {/* 总进度条头部 */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  {syncProgress.running ? (
                    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  ) : syncProgress.succeeded_sources > 0 ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-500" />
                  )}
                  <span>{syncProgress.current_step_title}</span>
                </div>
                <div className="flex items-center gap-2.5 text-xs">
                  <span className="font-mono font-bold text-slate-900">
                    {syncProgress.percent}%
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    耗时 {elapsedSec}s
                  </span>
                  {!syncProgress.running && (
                    <button
                      type="button"
                      onClick={() => setSyncProgress(null)}
                      title="收起进度面板"
                      className="rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* 进度条本体 */}
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={syncProgress.percent}
                className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/90"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    syncProgress.running
                      ? "bg-blue-600"
                      : syncProgress.succeeded_sources > 0
                        ? "bg-emerald-600"
                        : "bg-amber-500"
                  }`}
                  style={{ width: `${syncProgress.percent}%` }}
                />
              </div>

              {/* 5 步流水线明细 */}
              <ol className="space-y-1.5">
                {syncProgress.steps.map((step) => {
                  const statusBadge = getStepStatusLabel(step.status);
                  return (
                    <li
                      key={step.id}
                      className={`flex flex-wrap items-start justify-between gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                        step.status === "running"
                          ? "border-blue-300 bg-blue-50/70"
                          : "border-slate-200/80 bg-white"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2">
                        <div className="mt-0.5">
                          {renderStepStatusIcon(step.status)}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900">
                              {step.title}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600">
                              {step.source}
                            </span>
                          </div>
                          <p className="text-[11px] leading-relaxed text-slate-600">
                            {step.detail}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {step.duration_ms !== null && (
                          <span className="font-mono text-[10px] text-slate-400">
                            {step.duration_ms}ms
                          </span>
                        )}
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusBadge.className}`}
                        >
                          {statusBadge.text}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>

              {/* 最终汇总横幅 */}
              {!syncProgress.running && syncProgress.summary_text && (
                <div
                  className={`rounded-md border px-3 py-2 text-xs leading-relaxed ${
                    syncProgress.succeeded_sources > 0
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : "border-amber-200 bg-amber-50 text-amber-900"
                  }`}
                >
                  {syncProgress.summary_text}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 顶部指标概览条 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="border-slate-200/90 bg-white">
          <CardContent className="flex items-start justify-between p-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                平台入库标杆模型
              </p>
              <p className="text-2xl font-bold tracking-tight text-slate-950">
                {counts.total}{" "}
                <span className="text-xs font-normal text-slate-500">款</span>
              </p>
              <p className="text-[11px] text-slate-500">
                开源私有化 {counts.open} · 国内 API {counts.domesticMaas} · 海外
                API {counts.overseasMaas}
              </p>
            </div>
            <div className="rounded-lg bg-blue-50 p-2 text-blue-700">
              <Database className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 bg-white">
          <CardContent className="flex items-start justify-between p-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                权威 Benchmark 榜单
              </p>
              <p className="text-2xl font-bold tracking-tight text-slate-950">
                {leaderboards.length}{" "}
                <span className="text-xs font-normal text-slate-500">
                  个 Top 10 榜
                </span>
              </p>
              <p className="text-[11px] text-slate-500">
                共收录 {leaderboards.length * 10} 条公开原始排行记录
              </p>
            </div>
            <div className="rounded-lg bg-amber-50 p-2 text-amber-700">
              <Award className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 bg-white">
          <CardContent className="flex items-start justify-between p-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                最新采集快照日期
              </p>
              <p className="text-2xl font-bold tracking-tight text-slate-950">
                {benchmarksTop10.updated_at}
              </p>
              <p className="text-[11px] text-slate-500">
                所有榜单均附官方直链，可一键核验原页
              </p>
            </div>
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-700">
              <Globe className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/90 bg-white">
          <CardContent className="flex items-start justify-between p-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500">
                白盒评分与空值治理
              </p>
              <p className="text-base font-bold tracking-tight text-slate-950">
                原始分 + 0–100 标准分
              </p>
              <p className="text-[11px] text-slate-500">
                缺失评测严格置 null（展示“暂无公开评测”），绝不按 0 分惩罚
              </p>
            </div>
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-700">
              <ShieldCheck className="h-4 w-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 榜单采集口径说明 + 权威榜单官方直链速查 */}
      <Card className="border-slate-200/90 bg-white">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-950">
              <BookOpen className="h-4 w-4 text-blue-600" />
              权威 Benchmark 官方榜单直链速查（{leaderboards.length} 个核心榜单）
            </CardTitle>
            <Badge
              variant="outline"
              className="border-blue-200 bg-blue-50 text-blue-800"
            >
              Schema v{modelsRegistry.schema_version} · 实时可溯源
            </Badge>
          </div>
          <p className="text-xs leading-relaxed text-slate-600">
            {benchmarksTop10.methodology_note}
          </p>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {leaderboards.map((lb) => {
              const isSelected = lb.benchmark_id === activeLeaderboard?.benchmark_id;
              return (
                <div
                  key={lb.benchmark_id}
                  className={`flex flex-col justify-between gap-2 rounded-lg border p-3 transition-colors ${
                    isSelected
                      ? "border-blue-400 bg-blue-50/50 shadow-xs"
                      : "border-slate-200 bg-slate-50/50 hover:border-slate-300"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveBenchmarkId(lb.benchmark_id)}
                        className="text-left text-xs font-semibold text-slate-900 hover:text-blue-700"
                      >
                        {lb.name}
                      </button>
                      <span className="shrink-0 text-[10px] font-mono text-slate-500">
                        {lb.snapshot_date}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {lb.dimension_label} · #1：{lb.top10[0]?.model_name}（
                      {lb.top10[0]?.score_display}）
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setActiveBenchmarkId(lb.benchmark_id)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        isSelected
                          ? "bg-blue-600 text-white"
                          : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {isSelected ? "当前查看 Top 10" : "查看 Top 10"}
                    </button>
                    <div className="flex items-center gap-2">
                      <a
                        href={lb.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                      >
                        官方原榜
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      {lb.secondary_url && (
                        <a
                          href={lb.secondary_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-0.5 text-[11px] text-slate-500 hover:text-slate-800 hover:underline"
                        >
                          参考源
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Section 1: 选定 Benchmark 的 Top 10 明细表 */}
      {activeLeaderboard && (
        <Card className="border-slate-200/90 bg-white">
          <CardHeader className="space-y-3 border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center gap-1.5">
              {leaderboards.map((lb) => {
                const active = lb.benchmark_id === activeLeaderboard.benchmark_id;
                return (
                  <button
                    key={lb.benchmark_id}
                    type="button"
                    onClick={() => setActiveBenchmarkId(lb.benchmark_id)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    {lb.source_name}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base font-bold text-slate-950">
                    {activeLeaderboard.name} · Top 10
                  </CardTitle>
                  <Badge variant="secondary">
                    {activeLeaderboard.dimension_label}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    快照 {activeLeaderboard.snapshot_date}
                  </Badge>
                </div>
                <p className="text-xs leading-relaxed text-slate-600">
                  {activeLeaderboard.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={activeLeaderboard.source_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-blue-700"
                >
                  打开 {activeLeaderboard.source_name} 官方榜单
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                {activeLeaderboard.secondary_url && (
                  <a
                    href={activeLeaderboard.secondary_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    次级核验源
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                    <th className="w-16 px-4 py-2.5">排名</th>
                    <th className="px-4 py-2.5">模型名称</th>
                    <th className="px-4 py-2.5">厂商</th>
                    <th className="px-4 py-2.5">权重性质</th>
                    <th className="px-4 py-2.5">上下文</th>
                    <th className="px-4 py-2.5">
                      原始成绩（{activeLeaderboard.metric_name}）
                    </th>
                    <th className="px-4 py-2.5">价格 / 实测亮点</th>
                    <th className="px-4 py-2.5 text-right">平台入库</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeLeaderboard.top10.map((row) => {
                    const linkedModel = row.linked_model_id
                      ? modelsById.get(row.linked_model_id)
                      : undefined;
                    return (
                      <tr
                        key={`${activeLeaderboard.benchmark_id}-${row.rank}`}
                        className="transition-colors hover:bg-slate-50/80"
                      >
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex h-6 w-8 items-center justify-center rounded border text-xs ${getRankBadgeClass(row.rank)}`}
                          >
                            #{row.rank}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900">
                          {row.model_name}
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {row.provider}
                        </td>
                        <td className="px-4 py-2.5">
                          {row.is_open_weight ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-200 bg-emerald-50 text-emerald-800"
                            >
                              开源权重
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-slate-200 bg-slate-50 text-slate-600"
                            >
                              闭源 API
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700">
                          {row.context_label}
                        </td>
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50/80 px-2 py-0.5 font-mono font-semibold text-blue-900">
                            {row.score_display}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-slate-600">
                          {row.price_or_note}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {linkedModel ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleJumpToModel(linkedModel.model_id)
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                            >
                              <CheckCircle2 className="h-3 w-3" />
                              已入库 · 定位
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              榜单参照
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Section 2: 平台入库全量模型列表 */}
      <Card className="border-slate-200/90 bg-white">
        <CardHeader className="space-y-3 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-950">
                <Sparkles className="h-4 w-4 text-indigo-600" />
                平台入库模型全量表（{filteredModels.length} / {counts.total} 款）
              </CardTitle>
              <p className="text-xs text-slate-600">
                {modelsRegistry.scoring_methodology}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: `全部模型 (${counts.total})` },
                  {
                    id: "economic_small",
                    label: `小体量经济模型 (${counts.economicSmall})`,
                  },
                  { id: "open_weight", label: `开源可私有化 (${counts.open})` },
                  {
                    id: "domestic_maas",
                    label: `国内 MaaS API (${counts.domesticMaas})`,
                  },
                  {
                    id: "overseas_maas",
                    label: `海外 MaaS API (${counts.overseasMaas})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setModelFilter(tab.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    modelFilter === tab.id
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索模型名 / 厂商 / 特性..."
                className="w-full rounded-md border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1160px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                  <th className="w-64 px-4 py-2.5">模型与厂商</th>
                  <th className="w-52 px-3 py-2.5">形态 / 显存或公开单价</th>
                  {CAPABILITY_DIMENSIONS.map((dim) => (
                    <th key={dim} className="px-2.5 py-2.5">
                      {CAPABILITY_DIMENSION_LABELS[dim]}
                    </th>
                  ))}
                  <th className="w-44 px-3 py-2.5">官方 Benchmark 链接</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredModels.map((model) => {
                  const isHighlighted = highlightedModelId === model.model_id;
                  return (
                    <tr
                      key={model.model_id}
                      id={`model-row-${model.model_id}`}
                      className={`align-top transition-colors ${
                        isHighlighted
                          ? "bg-blue-50/70 ring-1 ring-inset ring-blue-300"
                          : "hover:bg-slate-50/70"
                      }`}
                    >
                      {/* 模型基础信息 */}
                      <td className="px-4 py-3">
                        <div className="space-y-1">
                          <div className="font-semibold text-slate-950">
                            {model.display_name}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-medium text-slate-600">
                              {model.provider}
                            </span>
                            <Badge
                              variant="outline"
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {TIER_LABELS[model.tier_group]}
                            </Badge>
                            <Badge
                              variant="secondary"
                              className="px-1.5 py-0 font-mono text-[10px]"
                            >
                              {formatContextLabel(model.max_context_k)}
                            </Badge>
                            {model.supports_vision && (
                              <Badge
                                variant="outline"
                                className="border-purple-200 bg-purple-50 px-1.5 py-0 text-[10px] text-purple-800"
                              >
                                Vision
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] leading-snug text-slate-500">
                            {model.notes}
                          </p>
                        </div>
                      </td>

                      {/* 规格/显存/API单价 */}
                      <td className="px-3 py-3">
                        <div className="space-y-1.5 text-[11px]">
                          {model.is_open_weight ? (
                            <>
                              <div className="flex items-center gap-1 font-medium text-emerald-800">
                                <Server className="h-3 w-3 shrink-0" />
                                <span>
                                  {model.total_params_b}B
                                  {model.architecture === "moe" &&
                                  model.active_params_b
                                    ? ` MoE (${model.active_params_b}B 激活)`
                                    : " Dense"}
                                </span>
                              </div>
                              <div className="font-mono text-slate-700">
                                FP8 {model.min_vram_gb_fp8}GB · INT4{" "}
                                {model.min_vram_gb_int4}GB
                              </div>
                              {model.recommended_ascend_sku && (
                                <div className="flex items-center gap-1 text-slate-600">
                                  <Cpu className="h-3 w-3 shrink-0 text-blue-600" />
                                  <span>
                                    推荐{" "}
                                    {skuLabelById.get(
                                      model.recommended_ascend_sku,
                                    ) ?? model.recommended_ascend_sku}
                                  </span>
                                </div>
                              )}
                            </>
                          ) : (
                            <>
                              <div className="font-medium text-indigo-800">
                                {model.region === "domestic"
                                  ? "国内云端 MaaS"
                                  : "海外前沿 MaaS"}
                              </div>
                              {model.api_pricing_cny_per_m && (
                                <div className="font-mono text-slate-800">
                                  入 ¥{model.api_pricing_cny_per_m.input}/M · 出
                                  ¥{model.api_pricing_cny_per_m.output}/M
                                </div>
                              )}
                            </>
                          )}
                          <div className="font-mono text-[10px] text-slate-500">
                            TTFT {model.latency_profile.ttft_ms_p50}ms ·{" "}
                            {model.latency_profile.tps_p50} tok/s
                          </div>
                        </div>
                      </td>

                      {/* 6 维能力分 + 原始分 */}
                      {CAPABILITY_DIMENSIONS.map((dim) => {
                        const score = model.benchmarks[dim];
                        const rawVal =
                          model.raw_benchmarks?.[RAW_KEY_BY_DIMENSION[dim]] ??
                          null;
                        return (
                          <td key={dim} className="px-2.5 py-3">
                            {score === null ? (
                              <div className="space-y-1">
                                <span className="inline-flex rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                                  暂无公开评测
                                </span>
                              </div>
                            ) : (
                              <div className="space-y-1">
                                <span
                                  className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold ${getScoreBadgeClass(score)}`}
                                >
                                  {score}
                                </span>
                                {rawVal && (
                                  <p className="max-w-[130px] text-[10px] leading-tight text-slate-500">
                                    {rawVal}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}

                      {/* 榜单来源直链 */}
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-1">
                          {model.benchmark_sources.map((src) => (
                            <a
                              key={`${model.model_id}-${src.name}`}
                              href={src.url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                            >
                              <span className="truncate">{src.name}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          ))}
                          <span className="pt-0.5 font-mono text-[10px] text-slate-400">
                            更新于 {model.data_updated_at}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredModels.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="px-4 py-8 text-center text-xs text-slate-500"
                    >
                      未找到匹配的模型，请调整筛选条件或清空搜索词。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
