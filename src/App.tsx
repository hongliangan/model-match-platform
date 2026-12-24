import { useMemo, useState } from "react";
import {
  Award,
  Calculator,
  Cpu,
  LayoutDashboard,
  SlidersHorizontal,
} from "lucide-react";
import {
  loadAllRegistries,
  validateBenchmarksTop10,
  validateHardwareRegistry,
  validateModelsRegistry,
  type BenchmarksTop10Registry,
  type HardwareRegistry,
  type ModelsRegistry,
  type ScenarioPreset,
} from "@/schemas";
import type { LiveSyncResult } from "@/lib/liveSync";
import {
  createWorkloadFromScenario,
  evaluateMultiWorkloads,
  type WorkloadConfig,
} from "@/engine";
import { ScenarioSelector } from "@/components/workbench/ScenarioSelector";
import { WorkloadControls } from "@/components/workbench/WorkloadControls";
import {
  MultiWorkloadBar,
  MAX_SUB_WORKLOADS,
} from "@/components/workbench/MultiWorkloadBar";
import { FullProposalModal } from "@/components/workbench/FullProposalModal";
import { ExportToolbar } from "@/components/workbench/ExportToolbar";
import { PrimaryRecommendationCard } from "@/components/workbench/PrimaryRecommendationCard";
import { ParetoComparison } from "@/components/workbench/ParetoComparison";
import { AscendComputePanel } from "@/components/workbench/AscendComputePanel";
import { ChartsSection } from "@/components/workbench/ChartsSection";
import { WhiteBoxExplanation } from "@/components/workbench/WhiteBoxExplanation";
import { ModelsAndBenchmarksPage } from "@/components/benchmarks/ModelsAndBenchmarksPage";
import { HardwareConfigPage } from "@/components/hardware/HardwareConfigPage";
import { HardwareCalculatorPage } from "@/components/calculator/HardwareCalculatorPage";
import { Switch } from "@/components/ui/switch";

const baseRegistries = loadAllRegistries();
const defaultScenario = baseRegistries.scenariosPresets.scenarios[0];
const HARDWARE_STORAGE_KEY = "model_match_custom_hardware_registry_v1";
const SYNCED_BENCHMARKS_STORAGE_KEY = "model_match_synced_benchmarks_v1";

interface SyncedBenchmarksState {
  modelsRegistry: ModelsRegistry;
  benchmarksTop10: BenchmarksTop10Registry;
  syncedAtIso: string | null;
  synced: boolean;
}

function loadInitialHardwareState(): {
  registry: HardwareRegistry;
  customized: boolean;
} {
  if (typeof window === "undefined") {
    return { registry: baseRegistries.hardwareRegistry, customized: false };
  }
  try {
    const raw = window.localStorage.getItem(HARDWARE_STORAGE_KEY);
    if (!raw) {
      return { registry: baseRegistries.hardwareRegistry, customized: false };
    }
    const validated = validateHardwareRegistry(JSON.parse(raw));
    const baseById = new Map(
      baseRegistries.hardwareRegistry.skus.map((s) => [s.chip_id, s]),
    );
    const savedIds = new Set(validated.skus.map((s) => s.chip_id));
    // 保留用户自定义价格，同时自动补齐新字段与新增内置 NVIDIA SKU
    const migratedSkus = validated.skus.map((sku) => {
      const base = baseById.get(sku.chip_id);
      if (!base) return sku;
      return {
        ...sku,
        vendor: base.vendor,
        int8_tops: sku.int8_tops ?? base.int8_tops,
        fp4_tflops: sku.fp4_tflops ?? base.fp4_tflops,
      };
    });
    for (const baseSku of baseRegistries.hardwareRegistry.skus) {
      if (!savedIds.has(baseSku.chip_id)) {
        migratedSkus.push(baseSku);
      }
    }
    return {
      registry: validateHardwareRegistry({
        ...validated,
        skus: migratedSkus,
      }),
      customized: true,
    };
  } catch {
    return { registry: baseRegistries.hardwareRegistry, customized: false };
  }
}

function loadInitialSyncedBenchmarksState(): SyncedBenchmarksState {
  if (typeof window === "undefined") {
    return {
      modelsRegistry: baseRegistries.modelsRegistry,
      benchmarksTop10: baseRegistries.benchmarksTop10,
      syncedAtIso: null,
      synced: false,
    };
  }
  try {
    const raw = window.localStorage.getItem(SYNCED_BENCHMARKS_STORAGE_KEY);
    if (!raw) {
      return {
        modelsRegistry: baseRegistries.modelsRegistry,
        benchmarksTop10: baseRegistries.benchmarksTop10,
        syncedAtIso: null,
        synced: false,
      };
    }
    const parsed = JSON.parse(raw) as {
      modelsRegistry?: unknown;
      benchmarksTop10?: unknown;
      syncedAtIso?: unknown;
    };
    const validatedModels = validateModelsRegistry(parsed.modelsRegistry);
    const validatedBenchmarks = validateBenchmarksTop10(parsed.benchmarksTop10);
    return {
      modelsRegistry: validatedModels,
      benchmarksTop10: validatedBenchmarks,
      syncedAtIso:
        typeof parsed.syncedAtIso === "string" ? parsed.syncedAtIso : null,
      synced: true,
    };
  } catch {
    return {
      modelsRegistry: baseRegistries.modelsRegistry,
      benchmarksTop10: baseRegistries.benchmarksTop10,
      syncedAtIso: null,
      synced: false,
    };
  }
}

type ActiveView = "workbench" | "calculator" | "benchmarks" | "hardware";

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>("workbench");
  const [hardwareState, setHardwareState] = useState(loadInitialHardwareState);
  const [syncedState, setSyncedState] = useState(
    loadInitialSyncedBenchmarksState,
  );
  const [workloads, setWorkloads] = useState<WorkloadConfig[]>(() => [
    createWorkloadFromScenario(defaultScenario, "wl_1"),
  ]);
  const [activeId, setActiveId] = useState<string>("wl_1");
  const [expertMode, setExpertMode] = useState<boolean>(false);
  const [showFullProposal, setShowFullProposal] = useState<boolean>(false);

  const registries = useMemo(
    () => ({
      ...baseRegistries,
      hardwareRegistry: hardwareState.registry,
      modelsRegistry: syncedState.modelsRegistry,
      benchmarksTop10: syncedState.benchmarksTop10,
    }),
    [
      hardwareState.registry,
      syncedState.modelsRegistry,
      syncedState.benchmarksTop10,
    ],
  );

  const handleUpdateHardwareRegistry = (next: HardwareRegistry) => {
    setHardwareState({ registry: next, customized: true });
    try {
      window.localStorage.setItem(HARDWARE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 忽略无痕/配额受限存储异常，内存态仍实时生效
    }
  };

  const handleResetHardwareRegistry = () => {
    setHardwareState({
      registry: baseRegistries.hardwareRegistry,
      customized: false,
    });
    try {
      window.localStorage.removeItem(HARDWARE_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleApplySyncedData = (result: LiveSyncResult) => {
    const nextState: SyncedBenchmarksState = {
      modelsRegistry: result.modelsRegistry,
      benchmarksTop10: result.benchmarksTop10,
      syncedAtIso: result.syncedAtIso,
      synced: true,
    };
    setSyncedState(nextState);
    try {
      window.localStorage.setItem(
        SYNCED_BENCHMARKS_STORAGE_KEY,
        JSON.stringify({
          modelsRegistry: result.modelsRegistry,
          benchmarksTop10: result.benchmarksTop10,
          syncedAtIso: result.syncedAtIso,
        }),
      );
    } catch {
      // 忽略无痕/配额受限存储异常，内存态仍实时生效
    }
  };

  const handleResetSyncedData = () => {
    setSyncedState({
      modelsRegistry: baseRegistries.modelsRegistry,
      benchmarksTop10: baseRegistries.benchmarksTop10,
      syncedAtIso: null,
      synced: false,
    });
    try {
      window.localStorage.removeItem(SYNCED_BENCHMARKS_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const summary = useMemo(
    () => evaluateMultiWorkloads(workloads, registries),
    [workloads, registries],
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
    if (workloads.length >= MAX_SUB_WORKLOADS) return;
    const nextIdx = workloads.length + 1;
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

  const modelCount = registries.modelsRegistry.models.length;
  const leaderboardCount = registries.benchmarksTop10.leaderboards.length;
  const skuCount = registries.hardwareRegistry.skus.length;

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* 顶部工作台导航栏 */}
      <header className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-4">
            <div className="space-y-0.5">
              <h1 className="text-base font-bold tracking-tight text-slate-950 sm:text-lg">
                企业级混合大模型与算力按需匹配决策平台
              </h1>
              <p className="text-xs text-slate-500">
                白盒选型工作台 · {modelCount} 标杆模型 · {leaderboardCount} 权威
                Benchmark Top 10 · {skuCount} 算力机型（整机 8 卡起步）
              </p>
            </div>

            <nav
              aria-label="主视图切换"
              className="no-print inline-flex flex-wrap items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5"
            >
              <button
                id="nav-tab-workbench"
                type="button"
                onClick={() => setActiveView("workbench")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeView === "workbench"
                    ? "bg-white text-slate-950 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                决策选型工作台
              </button>
              <button
                id="nav-tab-calculator"
                type="button"
                onClick={() => setActiveView("calculator")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeView === "calculator"
                    ? "bg-white text-slate-950 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Calculator className="h-3.5 w-3.5" />
                算力反向测算
              </button>
              <button
                id="nav-tab-benchmarks"
                type="button"
                onClick={() => setActiveView("benchmarks")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeView === "benchmarks"
                    ? "bg-white text-slate-950 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Award className="h-3.5 w-3.5" />
                模型库与 Benchmark 榜单
                {syncedState.synced && (
                  <span
                    title="已同步最新在线数据"
                    className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                  />
                )}
              </button>
              <button
                id="nav-tab-hardware"
                type="button"
                onClick={() => setActiveView("hardware")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  activeView === "hardware"
                    ? "bg-white text-slate-950 shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <Cpu className="h-3.5 w-3.5" />
                硬件机器与报价
                {hardwareState.customized && (
                  <span
                    title="已使用自定义机器报价"
                    className="h-1.5 w-1.5 rounded-full bg-blue-600"
                  />
                )}
              </button>
            </nav>
          </div>

          {activeView === "workbench" && (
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
          )}
        </div>
      </header>

      {/* 主体：按主视图渲染工作台、算力反向测算器、模型库或硬件机器与报价维护页 */}
      <main className="mx-auto max-w-[1440px] space-y-4 px-4 py-5 sm:px-6">
        {activeView === "calculator" ? (
          <HardwareCalculatorPage
            registries={registries}
            onOpenHardwareConfig={() => setActiveView("hardware")}
          />
        ) : activeView === "benchmarks" ? (
          <ModelsAndBenchmarksPage
            registries={registries}
            lastSyncedAt={syncedState.syncedAtIso}
            isSynced={syncedState.synced}
            onApplySyncedData={handleApplySyncedData}
            onResetSyncedData={handleResetSyncedData}
          />
        ) : activeView === "hardware" ? (
          <HardwareConfigPage
            hardwareRegistry={hardwareState.registry}
            isCustomized={hardwareState.customized}
            onUpdateRegistry={handleUpdateHardwareRegistry}
            onResetDefault={handleResetHardwareRegistry}
            onBackToWorkbench={() => setActiveView("workbench")}
          />
        ) : (
          <>
            <MultiWorkloadBar
              workloads={workloads}
              activeId={activeWorkload.id}
              summary={summary}
              onSelect={setActiveId}
              onAdd={handleAddSubWorkload}
              onRemove={handleRemoveSubWorkload}
              onOpenFullProposal={() => setShowFullProposal(true)}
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
                  decisionResult={activeResult}
                  hardwareSkus={registries.hardwareRegistry.skus}
                  expertMode={expertMode}
                  onChange={handleUpdateActiveWorkload}
                  onOpenHardwareConfig={() => setActiveView("hardware")}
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
                              activeResult.deployment
                                .primary_private_candidate ??
                              activeResult.primary
                            ).model.display_name
                          }
                          onEditHardware={() => setActiveView("hardware")}
                          onDisablePd={() =>
                            handleUpdateActiveWorkload({
                              ...activeWorkload,
                              ascend: {
                                ...activeWorkload.ascend,
                                enable_pd_1to1: false,
                              },
                            })
                          }
                        />
                      )}

                    <ChartsSection result={activeResult} />

                    {activeResult.explanation && (
                      <WhiteBoxExplanation
                        explanation={activeResult.explanation}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </main>

      <FullProposalModal
        open={showFullProposal}
        onClose={() => setShowFullProposal(false)}
        summary={summary}
        registries={registries}
      />
    </div>
  );
}
