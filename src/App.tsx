import { useMemo, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { loadAllRegistries, type ScenarioPreset } from "@/schemas";
import {
  createWorkloadFromScenario,
  evaluateMultiWorkloads,
  type WorkloadConfig,
} from "@/engine";
import { ScenarioSelector } from "@/components/workbench/ScenarioSelector";
import { WorkloadControls } from "@/components/workbench/WorkloadControls";
import { MultiWorkloadBar } from "@/components/workbench/MultiWorkloadBar";
import { ExportToolbar } from "@/components/workbench/ExportToolbar";
import { PrimaryRecommendationCard } from "@/components/workbench/PrimaryRecommendationCard";
import { ParetoComparison } from "@/components/workbench/ParetoComparison";
import { AscendComputePanel } from "@/components/workbench/AscendComputePanel";
import { ChartsSection } from "@/components/workbench/ChartsSection";
import { WhiteBoxExplanation } from "@/components/workbench/WhiteBoxExplanation";
import { Switch } from "@/components/ui/switch";

const registries = loadAllRegistries();
const defaultScenario = registries.scenariosPresets.scenarios[0];

export default function App() {
  const [workloads, setWorkloads] = useState<WorkloadConfig[]>(() => [
    createWorkloadFromScenario(defaultScenario, "wl_1"),
  ]);
  const [activeId, setActiveId] = useState<string>("wl_1");
  const [expertMode, setExpertMode] = useState<boolean>(false);

  const summary = useMemo(
    () => evaluateMultiWorkloads(workloads, registries),
    [workloads],
  );

  const activeIndex = Math.max(
    0,
    workloads.findIndex((w) => w.id === activeId),
  );
  const activeWorkload = workloads[activeIndex];
  const activeResult = summary.results[activeIndex];
  const activeScenario =
    registries.scenariosPresets.scenarios.find(
      (s) => s.scenario_id === activeWorkload.scenario_id,
    ) ?? defaultScenario;

  const handleSelectScenario = (scenario: ScenarioPreset) => {
    setWorkloads((prev) =>
      prev.map((wl) =>
        wl.id === activeWorkload.id
          ? createWorkloadFromScenario(scenario, wl.id)
          : wl,
      ),
    );
  };

  const handleUpdateActiveWorkload = (next: WorkloadConfig) => {
    setWorkloads((prev) =>
      prev.map((wl) => (wl.id === activeWorkload.id ? next : wl)),
    );
  };

  const handleAddSubWorkload = () => {
    const nextIdx = workloads.length + 1;
    // 默认选择一套互补场景（如当前为合同深审，添加批量初筛或智能客服，方便体验 L1+L3 级联组合）
    const nextScenario =
      registries.scenariosPresets.scenarios[
        workloads.length % registries.scenariosPresets.scenarios.length
      ];
    const newId = `wl_${Date.now()}_${nextIdx}`;
    const created = createWorkloadFromScenario(nextScenario, newId);
    setWorkloads((prev) => [...prev, created]);
    setActiveId(newId);
  };

  const handleRemoveSubWorkload = (id: string) => {
    setWorkloads((prev) => {
      if (prev.length <= 1) return prev;
      const filtered = prev.filter((w) => w.id !== id);
      if (id === activeId) {
        setActiveId(filtered[0].id);
      }
      return filtered;
    });
  };

  const activePrivSizing =
    activeResult.deployment?.primary_private_candidate?.ascend_sizing ??
    activeResult.primary?.ascend_sizing ??
    null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* 顶部工作台导航栏 */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="space-y-0.5">
            <h1 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg">
              企业级混合大模型与算力按需匹配决策平台
            </h1>
            <p className="text-xs text-slate-500">
              白盒选型工作台 · 15 标杆模型 · 5 昇腾商用 SKU（含 950PR/950DT 1:1 PD 分离与分布式 KV Cache）
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-600" />
              <label
                htmlFor="expert-mode-switch"
                className="cursor-pointer text-xs font-medium text-slate-700"
              >
                专家参数模式
              </label>
              <Switch
                id="expert-mode-switch"
                checked={expertMode}
                onCheckedChange={setExpertMode}
              />
            </div>

            <ExportToolbar summary={summary} registries={registries} />
          </div>
        </div>
      </header>

      {/* 主体：多子环节栏 + 左右响应式双栏工作台 */}
      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6">
        <MultiWorkloadBar
          workloads={workloads}
          activeId={activeWorkload.id}
          summary={summary}
          onSelect={setActiveId}
          onAdd={handleAddSubWorkload}
          onRemove={handleRemoveSubWorkload}
        />

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 左侧：场景蓝图库与业务负载配置区（桌面端 5 列） */}
          <aside className="no-print space-y-5 lg:col-span-5 xl:col-span-4">
            <ScenarioSelector
              scenarios={registries.scenariosPresets.scenarios}
              activeScenarioId={activeWorkload.scenario_id}
              onSelect={handleSelectScenario}
            />

            <WorkloadControls
              workload={activeWorkload}
              scenario={activeScenario}
              traffic={activeResult.traffic}
              hardwareSkus={registries.hardwareRegistry.skus}
              expertMode={expertMode}
              onChange={handleUpdateActiveWorkload}
            />
          </aside>

          {/* 右侧：实时联动白盒推荐与报告区（桌面端 7 列） */}
          <div className="print-full-width space-y-5 lg:col-span-7 xl:col-span-8">
            <PrimaryRecommendationCard result={activeResult} />

            {activeResult.primary && activeResult.deployment && (
              <>
                <ParetoComparison
                  primary={activeResult.primary}
                  alternatives={activeResult.pareto_alternatives}
                />

                {activePrivSizing &&
                  activeResult.deployment.mode !== "pure_maas" && (
                    <AscendComputePanel
                      sizing={activePrivSizing}
                      modelName={
                        (
                          activeResult.deployment.primary_private_candidate ??
                          activeResult.primary
                        ).model.display_name
                      }
                    />
                  )}

                <ChartsSection result={activeResult} />

                {activeResult.explanation && (
                  <WhiteBoxExplanation explanation={activeResult.explanation} />
                )}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
