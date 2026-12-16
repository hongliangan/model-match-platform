import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  ShieldCheck,
  Server,
  Cloud,
  GitBranch,
} from "lucide-react";
import type { DecisionResult } from "@/engine";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface PrimaryRecommendationCardProps {
  result: DecisionResult;
}

const MODE_STYLE = {
  pure_private: {
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    icon: Server,
  },
  hybrid_elastic: {
    badge: "bg-blue-50 text-blue-800 border-blue-200",
    icon: GitBranch,
  },
  pure_maas: {
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    icon: Cloud,
  },
} as const;

function fmtCny(n: number): string {
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
}

export function PrimaryRecommendationCard({
  result,
}: PrimaryRecommendationCardProps) {
  if (result.has_empty_pool || !result.primary || !result.deployment) {
    return (
      <section
        id="empty-pool-card"
        className="rounded-xl border border-rose-200 bg-rose-50/60 p-6"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-rose-950">
              当前硬约束条件下无合格候选模型（全部 {result.pruning.all.length} 个模型已被一票否决）
            </h2>
            <p className="text-xs text-rose-800">
              系统严格执行合规与能力红线，未降级绕过约束。建议参考以下调整方向：
            </p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-rose-900">
              {result.empty_pool_suggestions.map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    );
  }

  const primary = result.primary;
  const dep = result.deployment;
  const modeMeta = MODE_STYLE[dep.mode];
  const ModeIcon = modeMeta.icon;
  const privSizing =
    dep.primary_private_candidate?.ascend_sizing ?? primary.ascend_sizing;

  return (
    <section
      id="primary-recommendation-card"
      className="print-break-avoid rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      {/* 顶部标签栏：部署形态 + 鲜度角标 + 引擎耗时 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            id="deployment-mode-badge"
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold",
              modeMeta.badge,
            )}
          >
            <ModeIcon className="h-3.5 w-3.5" />
            {dep.mode_label}
          </span>

          {result.workload.constraints.strict_data_residency && (
            <Badge className="bg-emerald-700 text-white">
              <ShieldCheck className="mr-1 h-3 w-3" />
              涉密数据 100% 不出域
            </Badge>
          )}

          <Badge variant="outline" className="text-slate-600">
            合格候选 {result.pruning.eligible.length} / {result.pruning.all.length}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <Database className="h-3 w-3" />
            榜单快照：{primary.model.data_updated_at}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Clock className="h-3 w-3" />
            引擎耗时 {result.compute_time_ms.toFixed(1)}ms
          </span>
        </div>
      </div>

      {/* 主推模型标题与综合得分 */}
      <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1.5">
          <div className="text-xs font-medium uppercase tracking-wider text-slate-500">
            TOP 1 主推模型与落地形态
          </div>
          <h2
            id="primary-model-name"
            className="text-2xl font-bold tracking-tight text-slate-950"
          >
            {primary.model.display_name}
          </h2>
          <p className="text-xs text-slate-600">
            厂商：{primary.model.provider} · 最大上下文{" "}
            {primary.model.max_context_k}K
            {primary.model.total_params_b !== null
              ? ` · 参数规模 ${primary.model.total_params_b}B${primary.model.architecture === "moe" && primary.model.active_params_b ? `（激活 ${primary.model.active_params_b}B MoE）` : " 稠密"}`
              : " · 托管 MaaS API"}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <div className="text-[11px] font-medium text-slate-500">
              综合匹配分
            </div>
            <div
              id="primary-final-score"
              className="text-3xl font-bold leading-none tabular-nums text-primary"
            >
              {primary.final_score.toFixed(1)}
              <span className="ml-0.5 text-xs font-normal text-slate-400">
                /100
              </span>
            </div>
          </div>
          <div className="h-9 w-px bg-slate-200" />
          <div className="space-y-0.5 text-[11px] tabular-nums text-slate-600">
            <div>能力分：{primary.capability_score.toFixed(1)}</div>
            <div>成本分：{primary.cost_score.toFixed(1)}</div>
            <div>
              速度分：
              {result.workload.traffic.is_offline_batch
                ? "离线不计权"
                : primary.speed_score.toFixed(1)}
            </div>
          </div>
        </div>
      </div>

      {/* 核心量化指标网格 */}
      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3.5">
          <div className="text-[11px] font-medium text-slate-500">
            预估月度综合成本 / 硬件采购总价
          </div>
          <div
            id="primary-monthly-cost"
            className="mt-1 text-lg font-bold tabular-nums text-slate-900"
          >
            {fmtCny(dep.estimated_monthly_cost_range_cny[0])} –{" "}
            {fmtCny(dep.estimated_monthly_cost_range_cny[1])}
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-slate-500">
            基准 {fmtCny(dep.estimated_monthly_cost_cny)}/月 · 单价 ¥
            {primary.effective_unit_price_cny_per_m.toFixed(2)}/M
          </div>
          {dep.mode !== "pure_maas" && privSizing && (
            <div className="mt-1 text-[11px] font-semibold tabular-nums text-blue-700">
              硬件采购总价：¥{(privSizing.hardware_capex_est_cny / 10000).toFixed(1)} 万（
              {fmtCny(privSizing.hardware_capex_est_cny)}）
            </div>
          )}
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3.5">
          <div className="text-[11px] font-medium text-slate-500">
            {dep.mode === "pure_maas"
              ? "预估首字响应与并发稳定性"
              : "私有化昇腾算力规模（整机 8 卡起步）"}
          </div>
          {dep.mode !== "pure_maas" && privSizing ? (
            <>
              <div
                id="primary-ascend-summary"
                className="mt-1 text-lg font-bold tabular-nums text-emerald-800"
              >
                {privSizing.recommended_nodes} 台整机 · {privSizing.recommended_cards} 卡
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {privSizing.partner_sku
                  ? `${privSizing.primary_sku.chip_family.toUpperCase()}+${privSizing.partner_sku.chip_family.toUpperCase()} 异构 1:1`
                  : privSizing.primary_sku.display_name}{" "}
                · 显存 {privSizing.estimated_min_vram_gb}GB · 利用率约{" "}
                {privSizing.estimated_utilization_pct.toFixed(0)}%
              </div>
            </>
          ) : (
            <>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-900">
                TTFT 约 {primary.estimated_ttft_ms}ms
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                吞吐约 {primary.model.latency_profile.tps_p50} tok/s · 限流风险：
                {primary.model.latency_profile.rate_limit_risk}
              </div>
            </>
          )}
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-3.5">
          <div className="text-[11px] font-medium text-slate-500">
            流量分配与数据溯源
          </div>
          <div className="mt-1 text-sm font-semibold text-slate-900">
            基线私有 {dep.baseline_ratio_pct}% / 外部溢出 {dep.overflow_ratio_pct}%
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {primary.model.benchmark_sources.map((src) => (
              <a
                key={src.name}
                href={src.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-blue-700 ring-1 ring-slate-200 hover:bg-blue-50"
              >
                {src.name}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* 实时并发与时延 SLA 达标看板（TTFT / TPOT / TTOT / 并发） */}
      <div
        id="primary-sla-strip"
        className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4"
      >
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px]">
          <div className="text-slate-500">承载峰值并发</div>
          <div className="mt-0.5 font-bold tabular-nums text-slate-900">
            {result.traffic.estimated_peak_concurrency} 路
          </div>
          <div className="text-[10px] text-slate-400">
            {result.traffic.is_concurrency_overridden
              ? `手工指定（建议 ${result.traffic.recommended_concurrency}）`
              : "按场景建议值"}
          </div>
        </div>

        {(() => {
          const ttftLim = result.workload.traffic.ttft_limit_ms;
          const ttftOk = ttftLim === null || primary.estimated_ttft_ms <= ttftLim;
          return (
            <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px]">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">预估 TTFT</span>
                <span
                  className={cn(
                    "rounded px-1 py-0.2 text-[9px] font-semibold",
                    ttftOk
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-100 text-amber-800",
                  )}
                >
                  {ttftLim === null ? "离线" : ttftOk ? "达标" : "超限"}
                </span>
              </div>
              <div className="mt-0.5 font-bold tabular-nums text-slate-900">
                {primary.estimated_ttft_ms}ms
              </div>
              <div className="text-[10px] tabular-nums text-slate-400">
                目标 {ttftLim ? `≤${ttftLim}ms` : "不限"}
              </div>
            </div>
          );
        })()}

        {(() => {
          const tpotLim = result.workload.traffic.tpot_limit_ms;
          const tpotOk = tpotLim === null || primary.estimated_tpot_ms <= tpotLim;
          return (
            <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px]">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">预估 TPOT</span>
                <span
                  className={cn(
                    "rounded px-1 py-0.2 text-[9px] font-semibold",
                    tpotOk
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-100 text-amber-800",
                  )}
                >
                  {tpotLim === null ? "离线" : tpotOk ? "达标" : "超限"}
                </span>
              </div>
              <div className="mt-0.5 font-bold tabular-nums text-slate-900">
                {primary.estimated_tpot_ms.toFixed(1)}ms/tok
              </div>
              <div className="text-[10px] tabular-nums text-slate-400">
                目标 {tpotLim ? `≤${tpotLim}ms` : "不限"}
              </div>
            </div>
          );
        })()}

        {(() => {
          const ttotLim = result.workload.traffic.ttot_limit_ms;
          const ttotOk = ttotLim === null || primary.estimated_ttot_ms <= ttotLim;
          return (
            <div className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-[11px]">
              <div className="flex items-center justify-between gap-1">
                <span className="text-slate-500">预估 TTOT</span>
                <span
                  className={cn(
                    "rounded px-1 py-0.2 text-[9px] font-semibold",
                    ttotOk
                      ? "bg-emerald-50 text-emerald-700"
                      : "bg-amber-100 text-amber-800",
                  )}
                >
                  {ttotLim === null ? "离线" : ttotOk ? "达标" : "超限"}
                </span>
              </div>
              <div className="mt-0.5 font-bold tabular-nums text-slate-900">
                {(primary.estimated_ttot_ms / 1000).toFixed(1)}s
              </div>
              <div className="text-[10px] tabular-nums text-slate-400">
                目标 {ttotLim ? `≤${(ttotLim / 1000).toFixed(1)}s` : "不限"}
              </div>
            </div>
          );
        })()}
      </div>

      {/* 业务量换算与保守兜底口径提示 */}
      <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
        <div className="space-y-0.5">
          {result.traffic.estimation_notes.map((n, i) => (
            <div key={i}>{n}</div>
          ))}
        </div>
      </div>
    </section>
  );
}
