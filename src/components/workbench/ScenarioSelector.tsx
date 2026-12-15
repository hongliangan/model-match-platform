import {
  ShieldCheck,
  Sparkles,
  Waves,
  Layers,
  Code2,
  Cpu,
  Terminal,
} from "lucide-react";
import type { ScenarioPreset } from "@/schemas";
import { cn } from "@/lib/utils";

const SCENARIO_ICONS: Record<string, typeof ShieldCheck> = {
  contract_deep_review: ShieldCheck,
  high_concurrency_cs: Waves,
  enterprise_rag_office: Layers,
  code_assistant_debug: Code2,
  batch_ocr_processing: Cpu,
  complex_agent_strategy: Sparkles,
  high_freq_ai_coding: Terminal,
};

export interface ScenarioSelectorProps {
  scenarios: ScenarioPreset[];
  activeScenarioId: string;
  onSelect: (scenario: ScenarioPreset) => void;
}

export function ScenarioSelector({
  scenarios,
  activeScenarioId,
  onSelect,
}: ScenarioSelectorProps) {
  return (
    <section aria-labelledby="scenario-selector-heading" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2
          id="scenario-selector-heading"
          className="text-sm font-semibold tracking-tight text-slate-900"
        >
          1. 行业场景蓝图（一键抄作业）
        </h2>
        <span className="text-xs text-slate-500">自动填充红线与权重</span>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {scenarios.map((sc) => {
          const Icon = SCENARIO_ICONS[sc.scenario_id] ?? Sparkles;
          const isActive = sc.scenario_id === activeScenarioId;

          return (
            <button
              key={sc.scenario_id}
              id={`scenario-btn-${sc.scenario_id}`}
              type="button"
              onClick={() => onSelect(sc)}
              className={cn(
                "group flex flex-col items-start rounded-lg border p-3 text-left transition-all",
                isActive
                  ? "border-primary bg-primary/[0.04] shadow-xs ring-1 ring-primary/20"
                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70",
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 text-xs font-semibold",
                    isActive ? "text-primary" : "text-slate-800",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  {sc.name}
                </span>
              </div>
              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">
                {sc.summary}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {sc.core_dimension_redline >= 90 && (
                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                    顶级旗舰红线 {sc.core_dimension_redline}+
                  </span>
                )}
                {sc.default_constraints.strict_data_residency && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                    数据不出域
                  </span>
                )}
                {sc.traffic_profile.is_offline_batch && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                    离线批处理
                  </span>
                )}
                {sc.traffic_profile.peak_to_valley_ratio >= 5 && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
                    强潮汐 {sc.traffic_profile.peak_to_valley_ratio}:1
                  </span>
                )}
                {sc.default_constraints.require_vision && (
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                    多模态 OCR
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
