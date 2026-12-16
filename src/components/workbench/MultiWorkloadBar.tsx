import { FileCheck2, Layers, Plus, Trash2 } from "lucide-react";
import type { MultiWorkloadSummary, WorkloadConfig } from "@/engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const MAX_SUB_WORKLOADS = 12;

export interface MultiWorkloadBarProps {
  workloads: WorkloadConfig[];
  activeId: string;
  summary: MultiWorkloadSummary;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
  onOpenFullProposal: () => void;
}

export function MultiWorkloadBar({
  workloads,
  activeId,
  summary,
  onSelect,
  onAdd,
  onRemove,
  onOpenFullProposal,
}: MultiWorkloadBarProps) {
  return (
    <div className="no-print rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span
            title="一个企业 AI 项目常包含多个不同难度与流量的业务环节（如 L1 票据提取 + L3 风险深审），可分别选型后统一汇总总预算与昇腾总卡数"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"
          >
            <Layers className="h-3.5 w-3.5 text-primary" />
            项目子环节负载（{workloads.length}/{MAX_SUB_WORKLOADS}）：
          </span>
          {workloads.map((wl, idx) => {
            const isActive = wl.id === activeId;
            return (
              <div
                key={wl.id}
                className={cn(
                  "inline-flex items-center rounded-lg border text-xs transition-colors",
                  isActive
                    ? "border-primary bg-primary text-white"
                    : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100",
                )}
              >
                <button
                  id={`subworkload-tab-${idx}`}
                  type="button"
                  onClick={() => onSelect(wl.id)}
                  className="px-2.5 py-1 font-medium"
                >
                  #{idx + 1} {wl.name}
                </button>
                {workloads.length > 1 && (
                  <button
                    id={`subworkload-remove-${idx}`}
                    type="button"
                    aria-label={`删除子环节 ${wl.name}`}
                    onClick={() => onRemove(wl.id)}
                    className={cn(
                      "mr-1 rounded p-1 transition-colors",
                      isActive
                        ? "hover:bg-white/20"
                        : "text-slate-400 hover:text-rose-600",
                    )}
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
          {workloads.length < MAX_SUB_WORKLOADS && (
            <Button
              id="add-subworkload-btn"
              type="button"
              variant="outline"
              size="sm"
              onClick={onAdd}
              className="h-7 gap-1 px-2.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              添加子环节（最多 {MAX_SUB_WORKLOADS} 个）
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(workloads.length > 1 || summary.total_hardware_capex_cny > 0) && (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              {workloads.length > 1 && (
                <div>
                  <span className="text-slate-500">组合架构：</span>
                  <span className="font-semibold text-slate-900">
                    {summary.combined_architecture_label}
                  </span>
                </div>
              )}
              <div>
                <span className="text-slate-500">月总成本：</span>
                <span className="font-bold tabular-nums text-primary">
                  ¥{summary.total_monthly_cost_cny.toLocaleString("zh-CN")}/月
                </span>
              </div>
              {summary.total_hardware_capex_cny > 0 && (
                <div>
                  <span className="text-slate-500">采购总价：</span>
                  <span className="font-bold tabular-nums text-blue-700">
                    ¥{(summary.total_hardware_capex_cny / 10000).toFixed(1)} 万
                  </span>
                </div>
              )}
              {summary.total_ascend_cards > 0 && (
                <div>
                  <span className="text-slate-500">昇腾规模：</span>
                  <span className="font-bold tabular-nums text-emerald-700">
                    {summary.total_ascend_cards} 卡（{summary.total_ascend_nodes} 台整机）
                  </span>
                </div>
              )}
            </div>
          )}

          <Button
            id="output-full-proposal-btn"
            type="button"
            size="sm"
            onClick={onOpenFullProposal}
            className="h-8 gap-1.5 bg-blue-600 px-3 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            输出完整方案{workloads.length > 1 ? `（${workloads.length} 环节）` : ""}
          </Button>
        </div>
      </div>
    </div>
  );
}
