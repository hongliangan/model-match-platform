import { Plus, Trash2, Layers } from "lucide-react";
import type { MultiWorkloadSummary, WorkloadConfig } from "@/engine";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface MultiWorkloadBarProps {
  workloads: WorkloadConfig[];
  activeId: string;
  summary: MultiWorkloadSummary;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}

export function MultiWorkloadBar({
  workloads,
  activeId,
  summary,
  onSelect,
  onAdd,
  onRemove,
}: MultiWorkloadBarProps) {
  return (
    <div className="no-print rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
            <Layers className="h-3.5 w-3.5 text-primary" />
            项目子环节负载（{workloads.length}）：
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
          {workloads.length < 4 && (
            <Button
              id="add-subworkload-btn"
              type="button"
              variant="outline"
              size="sm"
              onClick={onAdd}
              className="h-7 gap-1 px-2.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              添加子环节（如 L1+L3 级联）
            </Button>
          )}
        </div>

        {workloads.length > 1 && (
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <span className="text-slate-500">组合架构：</span>
              <span className="font-semibold text-slate-900">
                {summary.combined_architecture_label}
              </span>
            </div>
            <div>
              <span className="text-slate-500">项目月总成本：</span>
              <span className="font-bold tabular-nums text-primary">
                ¥{summary.total_monthly_cost_cny.toLocaleString("zh-CN")}/月
              </span>
            </div>
            {summary.total_ascend_cards > 0 && (
              <div>
                <span className="text-slate-500">昇腾总卡数：</span>
                <span className="font-bold tabular-nums text-emerald-700">
                  {summary.total_ascend_cards} 卡
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
