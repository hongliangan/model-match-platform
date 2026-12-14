import { ArrowDownRight, ArrowUpRight, Scale } from "lucide-react";
import type { ParetoAlternative, ScoredCandidate } from "@/engine";
import { cn } from "@/lib/utils";

export interface ParetoComparisonProps {
  primary: ScoredCandidate;
  alternatives: ParetoAlternative[];
}

function fmtCny(n: number): string {
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
}

export function ParetoComparison({
  primary,
  alternatives,
}: ParetoComparisonProps) {
  if (alternatives.length === 0) return null;

  return (
    <section
      id="pareto-comparison-section"
      className="print-break-avoid space-y-3"
    >
      <div className="flex items-center justify-between">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
          <Scale className="h-4 w-4 text-primary" />
          帕累托备选方案对比（辅助权衡决策）
        </h3>
        <span className="text-xs text-slate-500">
          对比基准：{primary.model.display_name}（¥
          {primary.monthly_cost_cny.toLocaleString("zh-CN")}/月）
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {alternatives.map((alt) => {
          const isHighSpec = alt.role === "high_spec";
          return (
            <div
              key={alt.candidate.model.model_id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold",
                      isHighSpec
                        ? "bg-indigo-50 text-indigo-800"
                        : "bg-emerald-50 text-emerald-800",
                    )}
                  >
                    {isHighSpec ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {alt.label}
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-slate-600">
                    综合分 {alt.candidate.final_score.toFixed(1)}
                  </span>
                </div>

                <div>
                  <div className="text-sm font-bold text-slate-950">
                    {alt.candidate.model.display_name}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {alt.candidate.model.provider} ·{" "}
                    {alt.candidate.model.is_open_weight
                      ? "开源私有化"
                      : "外部 MaaS API"}{" "}
                    · 上下文 {alt.candidate.model.max_context_k}K
                  </div>
                </div>

                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                  {alt.summary}
                </p>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-[11px] tabular-nums">
                <div>
                  <div className="text-slate-500">能力分差</div>
                  <div
                    className={cn(
                      "font-semibold",
                      alt.capability_delta >= 0
                        ? "text-indigo-700"
                        : "text-amber-700",
                    )}
                  >
                    {alt.capability_delta >= 0 ? "+" : ""}
                    {alt.capability_delta.toFixed(1)} 分
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">预估月成本</div>
                  <div className="font-semibold text-slate-900">
                    {fmtCny(alt.candidate.monthly_cost_cny)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">预估 TTFT</div>
                  <div className="font-semibold text-slate-900">
                    {alt.candidate.estimated_ttft_ms}ms
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
