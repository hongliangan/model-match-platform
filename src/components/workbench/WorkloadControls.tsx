import {
  Activity,
  Cpu,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import {
  CAPABILITY_DIMENSIONS,
  CAPABILITY_DIMENSION_LABELS,
  type CapabilityDimension,
  type FormFactor,
  type HardwareSku,
  type ScenarioPreset,
} from "@/schemas";
import type { DecisionResult, TranslatedTraffic, WorkloadConfig } from "@/engine";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";

export interface WorkloadControlsProps {
  workload: WorkloadConfig;
  scenario: ScenarioPreset;
  traffic: TranslatedTraffic;
  decisionResult?: DecisionResult;
  hardwareSkus: HardwareSku[];
  expertMode: boolean;
  onChange: (next: WorkloadConfig) => void;
  onOpenHardwareConfig?: () => void;
}

const VOLUME_RANGES: Record<
  string,
  { min: number; max: number; step: number }
> = {
  contract_deep_review: { min: 10, max: 5000, step: 10 },
  high_concurrency_cs: { min: 500, max: 200000, step: 500 },
  enterprise_rag_office: { min: 20, max: 10000, step: 20 },
  code_assistant_debug: { min: 10, max: 2000, step: 10 },
  batch_ocr_processing: { min: 1000, max: 500000, step: 1000 },
  complex_agent_strategy: { min: 5, max: 1000, step: 5 },
  high_freq_ai_coding: { min: 5, max: 1000, step: 5 },
};

export function WorkloadControls({
  workload,
  scenario,
  traffic,
  decisionResult,
  hardwareSkus,
  expertMode,
  onChange,
  onOpenHardwareConfig,
}: WorkloadControlsProps) {
  const range = VOLUME_RANGES[workload.scenario_id] ?? {
    min: 10,
    max: 10000,
    step: 10,
  };

  const alphaLabel =
    workload.alpha <= 0.3
      ? "极致省钱优先"
      : workload.alpha >= 0.7
        ? "极致效果优先"
        : "五维均衡推荐";

  const updateConstraints = (
    patch: Partial<WorkloadConfig["constraints"]>,
  ) => {
    onChange({
      ...workload,
      constraints: { ...workload.constraints, ...patch },
    });
  };

  const updateTraffic = (patch: Partial<WorkloadConfig["traffic"]>) => {
    onChange({
      ...workload,
      traffic: { ...workload.traffic, ...patch },
    });
  };

  const updateAscend = (patch: Partial<WorkloadConfig["ascend"]>) => {
    onChange({
      ...workload,
      ascend: { ...workload.ascend, ...patch },
    });
  };

  const isSlaCustomized =
    traffic.is_concurrency_overridden ||
    workload.traffic.ttft_limit_ms !== scenario.traffic_profile.ttft_limit_ms ||
    workload.traffic.tpot_limit_ms !== scenario.traffic_profile.tpot_limit_ms ||
    workload.traffic.ttot_limit_ms !== scenario.traffic_profile.ttot_limit_ms;

  const handleResetSlaToScenario = () => {
    updateTraffic({
      concurrency_override: null,
      recommended_concurrency: scenario.traffic_profile.recommended_concurrency,
      ttft_limit_ms: scenario.traffic_profile.ttft_limit_ms,
      tpot_limit_ms: scenario.traffic_profile.tpot_limit_ms,
      ttot_limit_ms: scenario.traffic_profile.ttot_limit_ms,
      is_offline_batch: scenario.traffic_profile.is_offline_batch,
    });
  };

  const handleWeightSlider = (dim: CapabilityDimension, pct: number) => {
    const clampedPct = Math.max(0, Math.min(100, pct));
    const nextWeights = { ...workload.capability_weights };
    const newVal = clampedPct / 100;
    const otherDims = CAPABILITY_DIMENSIONS.filter((d) => d !== dim);
    const otherSum = otherDims.reduce((acc, d) => acc + nextWeights[d], 0);
    const remaining = Math.max(0, 1 - newVal);

    nextWeights[dim] = newVal;
    if (otherSum > 1e-6) {
      for (const d of otherDims) {
        nextWeights[d] = (nextWeights[d] / otherSum) * remaining;
      }
    } else if (otherDims.length > 0) {
      const share = remaining / otherDims.length;
      for (const d of otherDims) {
        nextWeights[d] = share;
      }
    }

    onChange({ ...workload, capability_weights: nextWeights });
  };

  return (
    <div className="space-y-5">
      {/* 2. 业务语言翻译器 */}
      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            2. 业务负载规模（业务语言翻译器）
          </h2>
          <label
            htmlFor="volume-uncertain-toggle"
            className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600"
          >
            <input
              id="volume-uncertain-toggle"
              type="checkbox"
              checked={workload.volume_uncertain}
              onChange={(e) =>
                onChange({ ...workload, volume_uncertain: e.target.checked })
              }
              className="h-3.5 w-3.5 rounded border-slate-300 accent-primary"
            />
            暂不清楚
          </label>
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <label
              htmlFor="business-volume-input"
              className="text-xs font-medium text-slate-700"
            >
              {scenario.business_unit_label}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id="business-volume-input"
                type="number"
                min={1}
                disabled={workload.volume_uncertain}
                value={
                  workload.volume_uncertain
                    ? traffic.effective_volume
                    : workload.business_volume
                }
                onChange={(e) => {
                  const val = Math.max(1, Number(e.target.value) || 1);
                  onChange({ ...workload, business_volume: val });
                }}
                className="w-24 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-right text-sm font-semibold tabular-nums text-slate-900 focus:border-primary focus:bg-white focus:outline-none disabled:opacity-60"
              />
              <span className="text-xs text-slate-500">
                {scenario.business_unit_short}
              </span>
            </div>
          </div>

          <input
            id="business-volume-slider"
            type="range"
            min={range.min}
            max={range.max}
            step={range.step}
            disabled={workload.volume_uncertain}
            value={Math.min(
              range.max,
              Math.max(range.min, traffic.effective_volume),
            )}
            onChange={(e) =>
              onChange({
                ...workload,
                business_volume: Number(e.target.value),
              })
            }
            className="workbench-slider w-full disabled:opacity-40"
          />

          <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px]">
            <div>
              <div className="text-slate-500">折合月总流量</div>
              <div className="font-semibold tabular-nums text-slate-900">
                {traffic.monthly_millions_tokens.toFixed(1)}M Tok
              </div>
            </div>
            <div>
              <div className="text-slate-500">预估峰值 QPS</div>
              <div className="font-semibold tabular-nums text-slate-900">
                {traffic.peak_qps.toFixed(2)} req/s
              </div>
            </div>
            <div>
              <div className="text-slate-500">当前峰值并发</div>
              <div className="font-semibold tabular-nums text-slate-900">
                {traffic.estimated_peak_concurrency} 路
                {traffic.is_concurrency_overridden ? "（手工）" : ""}
              </div>
            </div>
          </div>

          {workload.volume_uncertain && (
            <p className="rounded-md bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
              已启用保守兜底：套用行业中位值（{traffic.effective_volume.toLocaleString("zh-CN")}{" "}
              {scenario.business_unit_short}，峰谷比 3:1），结果中已标注估算口径。
            </p>
          )}
        </div>
      </section>

      {/* 2.5 并发与时延 SLA 参数（场景建议值 · 可手工调节） */}
      <section
        id="sla-concurrency-panel"
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Activity className="h-4 w-4 text-blue-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              并发与时延 SLA 参数（可手工调节）
            </h2>
          </div>
          {isSlaCustomized ? (
            <button
              id="reset-sla-defaults-btn"
              type="button"
              onClick={handleResetSlaToScenario}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              <RotateCcw className="h-3 w-3" />
              恢复建议值
            </button>
          ) : (
            <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
              已按场景填建议值
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          {/* 峰值并发 */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label
                htmlFor="sla-concurrency-input"
                className="text-[11px] font-semibold text-slate-700"
              >
                峰值并发（路）
              </label>
              <span className="text-[10px] text-slate-400 tabular-nums">
                建议 {traffic.recommended_concurrency} 路
              </span>
            </div>
            <input
              id="sla-concurrency-input"
              type="number"
              min={1}
              max={2000}
              step={1}
              value={traffic.estimated_peak_concurrency}
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (raw === "") {
                  updateTraffic({ concurrency_override: null });
                  return;
                }
                const num = Math.max(1, Math.min(2000, Math.round(Number(raw) || 1)));
                updateTraffic({ concurrency_override: num });
              }}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-900 focus:border-primary focus:bg-white focus:outline-none"
            />
          </div>

          {/* TTFT */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label
                htmlFor="sla-ttft-input"
                className="text-[11px] font-semibold text-slate-700"
              >
                首字延迟 TTFT（ms）
              </label>
              <span className="text-[10px] text-slate-400 tabular-nums">
                建议{" "}
                {scenario.traffic_profile.ttft_limit_ms
                  ? `≤${scenario.traffic_profile.ttft_limit_ms}ms`
                  : "不限"}
              </span>
            </div>
            <input
              id="sla-ttft-input"
              type="number"
              min={100}
              max={30000}
              step={100}
              placeholder="留空=离线不限"
              value={workload.traffic.ttft_limit_ms ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const nextTtft = raw === "" ? null : Math.max(100, Number(raw));
                updateTraffic({
                  ttft_limit_ms: nextTtft,
                  is_offline_batch:
                    nextTtft === null &&
                    workload.traffic.tpot_limit_ms === null &&
                    workload.traffic.ttot_limit_ms === null,
                });
              }}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-900 focus:border-primary focus:bg-white focus:outline-none"
            />
          </div>

          {/* TPOT */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label
                htmlFor="sla-tpot-input"
                className="text-[11px] font-semibold text-slate-700"
              >
                单字延迟 TPOT（ms/tok）
              </label>
              <span className="text-[10px] text-slate-400 tabular-nums">
                {workload.traffic.tpot_limit_ms
                  ? `≈${Math.round(1000 / workload.traffic.tpot_limit_ms)} tok/s`
                  : "建议 不限"}
              </span>
            </div>
            <input
              id="sla-tpot-input"
              type="number"
              min={5}
              max={500}
              step={5}
              placeholder="留空=不限"
              value={workload.traffic.tpot_limit_ms ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const nextTpot = raw === "" ? null : Math.max(5, Number(raw));
                updateTraffic({
                  tpot_limit_ms: nextTpot,
                  is_offline_batch:
                    workload.traffic.ttft_limit_ms === null &&
                    nextTpot === null &&
                    workload.traffic.ttot_limit_ms === null,
                });
              }}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-900 focus:border-primary focus:bg-white focus:outline-none"
            />
          </div>

          {/* TTOT */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1">
              <label
                htmlFor="sla-ttot-input"
                className="text-[11px] font-semibold text-slate-700"
              >
                总输出耗时 TTOT（ms）
              </label>
              <span className="text-[10px] text-slate-400 tabular-nums">
                {workload.traffic.ttot_limit_ms
                  ? `=${(workload.traffic.ttot_limit_ms / 1000).toFixed(1)}s`
                  : "建议 不限"}
              </span>
            </div>
            <input
              id="sla-ttot-input"
              type="number"
              min={500}
              max={300000}
              step={500}
              placeholder="留空=不限"
              value={workload.traffic.ttot_limit_ms ?? ""}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const nextTtot = raw === "" ? null : Math.max(500, Number(raw));
                updateTraffic({
                  ttot_limit_ms: nextTtot,
                  is_offline_batch:
                    workload.traffic.ttft_limit_ms === null &&
                    workload.traffic.tpot_limit_ms === null &&
                    nextTtot === null,
                });
              }}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-900 focus:border-primary focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <p className="text-[10px] leading-relaxed text-slate-500">
          口径：TTOT ≈ TTFT + TPOT × 单次平均输出（当前约{" "}
          {Math.round(traffic.avg_output_tokens_per_call)} Tokens）；调高并发或收紧
          TPOT/TTFT 会实时重算显存 KV 占用、昇腾卡数与候选排序。
        </p>
      </section>

      {/* 3. 五维策略偏好与合规红线 */}
      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-1.5">
          <ShieldAlert className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold text-slate-900">
            3. 五维策略偏好与硬约束闸门
          </h2>
        </div>

        {/* 偏好滑块 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="alpha-slider" className="font-medium text-slate-700">
              效果与成本平衡偏好
            </label>
            <span className="rounded bg-primary/10 px-2 py-0.5 font-semibold tabular-nums text-primary">
              {alphaLabel}（{Math.round(workload.alpha * 100)}）
            </span>
          </div>
          <input
            id="alpha-slider"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(workload.alpha * 100)}
            onChange={(e) =>
              onChange({ ...workload, alpha: Number(e.target.value) / 100 })
            }
            className="workbench-slider w-full"
          />
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>极致省钱 (0)</span>
            <span>均衡推荐 (50)</span>
            <span>极致效果 (100)</span>
          </div>
        </div>

        {/* 约束开关 */}
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/60 px-3">
          <div className="flex items-center justify-between py-2.5">
            <div>
              <label
                htmlFor="switch-strict-residency"
                className="block text-xs font-semibold text-slate-800"
              >
                数据严格不出域（涉密强制私有化）
              </label>
              <span className="text-[11px] text-slate-500">
                开启后一票否决所有闭源外部 API，禁止溢出至 MaaS
              </span>
            </div>
            <Switch
              id="switch-strict-residency"
              checked={workload.constraints.strict_data_residency}
              onCheckedChange={(checked) =>
                updateConstraints({ strict_data_residency: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <label
                htmlFor="switch-domestic-chip"
                className="block text-xs font-semibold text-slate-800"
              >
                要求国产算力 / 信创适配
              </label>
              <span className="text-[11px] text-slate-500">
                淘汰无成熟国产算力推理适配的海外闭源模型
              </span>
            </div>
            <Switch
              id="switch-domestic-chip"
              checked={workload.constraints.domestic_chip_required}
              onCheckedChange={(checked) =>
                updateConstraints({ domestic_chip_required: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <label
                htmlFor="switch-ha-failover"
                className="block text-xs font-semibold text-slate-800"
              >
                核心生产链路需主备容灾
              </label>
              <span className="text-[11px] text-slate-500">
                不容忍高峰限流（429），自动生成跨厂商/多副本兜底
              </span>
            </div>
            <Switch
              id="switch-ha-failover"
              checked={workload.constraints.require_ha_failover}
              onCheckedChange={(checked) =>
                updateConstraints({ require_ha_failover: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <label
                htmlFor="switch-require-vision"
                className="block text-xs font-semibold text-slate-800"
              >
                必须原生看图 / 票据 OCR
              </label>
              <span className="text-[11px] text-slate-500">
                仅保留支持视觉多模态输入的候选模型
              </span>
            </div>
            <Switch
              id="switch-require-vision"
              checked={workload.constraints.require_vision}
              onCheckedChange={(checked) =>
                updateConstraints({ require_vision: checked })
              }
            />
          </div>
        </div>
      </section>

      {/* 4. 国产化昇腾算力、采购总价预算与推理加速配置面板 */}
      <section className="space-y-3.5 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Cpu className="h-4 w-4 text-emerald-700" />
            <h2 className="text-sm font-semibold text-slate-900">
              4. 国产化昇腾算力与采购总价设置
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
              整机 8 卡起步
            </span>
            {onOpenHardwareConfig && (
              <button
                id="open-hardware-config-shortcut"
                type="button"
                onClick={onOpenHardwareConfig}
                className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
              >
                维护机器与报价 →
              </button>
            )}
          </div>
        </div>

        {/* 硬件采购总价预算上限（CapEx） */}
        <div className="space-y-1.5 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="max-capex-wan-input"
              className="text-xs font-semibold text-blue-950"
            >
              硬件采购总价上限（CapEx，万元）
            </label>
            <span className="text-[10px] font-semibold text-blue-700">
              {workload.constraints.max_hardware_capex_cny
                ? `≤ ¥${Number((workload.constraints.max_hardware_capex_cny / 10000).toFixed(1))} 万`
                : "不限采购总价"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              id="max-capex-wan-input"
              type="number"
              min={1}
              max={50000}
              step={10}
              placeholder="留空=不限（例：120 表示 120 万以内）"
              value={
                workload.constraints.max_hardware_capex_cny
                  ? Number(
                      (
                        workload.constraints.max_hardware_capex_cny / 10000
                      ).toFixed(1),
                    )
                  : ""
              }
              onChange={(e) => {
                const raw = e.target.value.trim();
                if (raw === "") {
                  updateConstraints({ max_hardware_capex_cny: null });
                  return;
                }
                const num = Number(raw);
                if (!Number.isFinite(num) || num <= 0) {
                  updateConstraints({ max_hardware_capex_cny: null });
                  return;
                }
                updateConstraints({
                  max_hardware_capex_cny: Math.round(num * 10000),
                });
              }}
              className="flex-1 rounded-md border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
            />
            <span className="text-xs text-slate-600">万元</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {(
              [
                { label: "不限", wan: null },
                { label: "80万", wan: 80 },
                { label: "120万", wan: 120 },
                { label: "200万", wan: 200 },
                { label: "350万", wan: 350 },
              ] as const
            ).map((preset) => {
              const currentWan = workload.constraints.max_hardware_capex_cny
                ? Math.round(workload.constraints.max_hardware_capex_cny / 10000)
                : null;
              const active = currentWan === preset.wan;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    updateConstraints({
                      max_hardware_capex_cny:
                        preset.wan === null ? null : preset.wan * 10000,
                    })
                  }
                  className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                    active
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
          {workload.constraints.max_hardware_capex_cny && decisionResult && (() => {
            const capexPruned = decisionResult.pruning.rejected.filter((r) =>
              r.triggered_rules.includes("capex_budget"),
            ).length;
            const dep = decisionResult.deployment;
            const privSizing =
              dep?.primary_private_candidate?.ascend_sizing ??
              decisionResult.primary?.ascend_sizing ??
              null;

            if (decisionResult.has_empty_pool) {
              return (
                <p
                  id="capex-budget-status"
                  className="rounded bg-rose-50 px-2 py-1 text-[10px] font-medium text-rose-800"
                >
                  ✕ 当前预算低于最低整机（8 卡）采购门槛，已过滤 {capexPruned} 款超预算模型
                </p>
              );
            }
            if (dep?.mode === "pure_maas") {
              return (
                <p
                  id="capex-budget-status"
                  className="rounded bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-800"
                >
                  ✓ 当前为纯外部 MaaS（自购硬件 ¥0）
                  {capexPruned > 0
                    ? `，预算上限已过滤 ${capexPruned} 款超预算私有化模型`
                    : "，完全满足采购预算"}
                </p>
              );
            }
            if (privSizing) {
              return (
                <p
                  id="capex-budget-status"
                  className="rounded bg-emerald-50 px-2 py-1 text-[10px] font-medium text-emerald-800"
                >
                  ✓ 预算已生效：当前整机采购 ¥
                  {(privSizing.hardware_capex_est_cny / 10000).toFixed(1)} 万
                  （{privSizing.recommended_nodes} 台 / {privSizing.recommended_cards} 卡）
                  {capexPruned > 0 ? `，已淘汰 ${capexPruned} 款超预算大模型` : ""}
                </p>
              );
            }
            return null;
          })()}
        </div>

        {/* 芯片 SKU 偏好 */}
        <div className="space-y-1">
          <label
            htmlFor="ascend-chip-select"
            className="block text-xs font-medium text-slate-700"
          >
            昇腾算力芯片 / 机型偏好
          </label>
          <select
            id="ascend-chip-select"
            value={workload.ascend.preferred_chip}
            onChange={(e) =>
              updateAscend({
                preferred_chip: e.target
                  .value as WorkloadConfig["ascend"]["preferred_chip"],
              })
            }
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-primary focus:bg-white focus:outline-none"
          >
            <option value="auto">系统自动按模型规模推荐最优 SKU</option>
            {hardwareSkus.map((sku) => (
              <option key={sku.chip_id} value={sku.chip_id}>
                {sku.display_name} — {sku.cards_per_node}卡整机约 ¥
                {((sku.unit_price_est_cny * sku.cards_per_node) / 10000).toFixed(0)}万
              </option>
            ))}
          </select>
        </div>

        {/* 部署形态与机房约束 */}
        <div className="space-y-1">
          <label
            htmlFor="ascend-form-factor-select"
            className="block text-xs font-medium text-slate-700"
          >
            部署形态（普通 8 卡 vs 超节点）
          </label>
          <select
            id="ascend-form-factor-select"
            value={workload.ascend.form_factor}
            onChange={(e) =>
              updateAscend({
                form_factor: e.target.value as "auto" | FormFactor,
              })
            }
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-900 focus:border-primary focus:bg-white focus:outline-none"
          >
            <option value="auto">系统自动判定（普通 / 风冷超节点 / 液冷超节点）</option>
            <option value="standard_8card">普通 8 卡服务器（机内 HCCS + 跨机 RoCE）</option>
            <option value="superpod_air">风冷超节点（Atlas 850E，无需液冷改造）</option>
            <option value="superpod_liquid">液冷整机柜超节点（Atlas 900 A3 / 950 SuperPoD）</option>
          </select>
        </div>

        {/* 机房与推理加速特性开关 */}
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-100 bg-slate-50/60 px-3">
          <div className="flex items-center justify-between py-2.5">
            <div>
              <label
                htmlFor="switch-air-cooled"
                className="block text-xs font-semibold text-slate-800"
              >
                机房无液冷改造条件（仅限风冷）
              </label>
              <span className="text-[11px] text-slate-500">
                优先风冷超节点（Atlas 850E）或普通风冷服务器
              </span>
            </div>
            <Switch
              id="switch-air-cooled"
              checked={workload.ascend.air_cooled_only}
              onCheckedChange={(checked) =>
                updateAscend({ air_cooled_only: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <label
                htmlFor="switch-pd-1to1"
                className="flex items-center gap-1 text-xs font-semibold text-slate-800"
              >
                <Zap className="h-3.5 w-3.5 text-amber-600" />
                启用 PD 分离（固定 1:1 配比）
              </label>
              <span className="text-[11px] text-slate-500">
                950 系列自动启用 950PR+950DT 异构 1:1 黄金配比
              </span>
            </div>
            <Switch
              id="switch-pd-1to1"
              checked={workload.ascend.enable_pd_1to1}
              onCheckedChange={(checked) =>
                updateAscend({ enable_pd_1to1: checked })
              }
            />
          </div>

          <div className="flex items-center justify-between py-2.5">
            <div>
              <label
                htmlFor="switch-dist-kv"
                className="block text-xs font-semibold text-slate-800"
              >
                启用分布式 KV Cache（Prefix Caching）
              </label>
              <span className="text-[11px] text-slate-500">
                长文与多轮 RAG 显著削减首字延迟 TTFT 与 HBM 占用
              </span>
            </div>
            <Switch
              id="switch-dist-kv"
              checked={workload.ascend.enable_dist_kv_cache}
              onCheckedChange={(checked) =>
                updateAscend({ enable_dist_kv_cache: checked })
              }
            />
          </div>
        </div>
      </section>

      {/* 5. 专家参数模式（按需展开） */}
      {expertMode && (
        <section
          id="expert-mode-panel"
          className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/30 p-4"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-4 w-4 text-blue-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                专家参数精调（6 维权重 · 红线 · 显存预算）
              </h2>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                onChange({
                  ...workload,
                  capability_weights: { ...scenario.capability_weights },
                  core_dimension_redline: scenario.core_dimension_redline,
                  constraints: { ...scenario.default_constraints },
                  traffic: { ...scenario.traffic_profile },
                })
              }
            >
              重置默认
            </Button>
          </div>

          {/* 6 维权重滑块 */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-slate-700">
              6 维能力权重（拖动自动保持总和 100%）
            </div>
            {CAPABILITY_DIMENSIONS.map((dim) => {
              const pct = Math.round(workload.capability_weights[dim] * 100);
              return (
                <div key={dim} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-700">
                      {CAPABILITY_DIMENSION_LABELS[dim]}
                      {pct >= 25 && (
                        <span className="ml-1 rounded bg-rose-50 px-1 text-[10px] font-medium text-rose-700">
                          核心红线维
                        </span>
                      )}
                    </span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {pct}%
                    </span>
                  </div>
                  <input
                    id={`weight-slider-${dim}`}
                    type="range"
                    min={0}
                    max={80}
                    step={5}
                    value={pct}
                    onChange={(e) =>
                      handleWeightSlider(dim, Number(e.target.value))
                    }
                    className="workbench-slider w-full"
                  />
                </div>
              );
            })}
          </div>

          {/* 关键数值参数 */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <label
                htmlFor="expert-redline"
                className="block text-[11px] font-medium text-slate-700"
              >
                核心维度及格红线（分）
              </label>
              <input
                id="expert-redline"
                type="number"
                min={0}
                max={95}
                value={workload.core_dimension_redline}
                onChange={(e) =>
                  onChange({
                    ...workload,
                    core_dimension_redline: Math.max(
                      0,
                      Math.min(95, Number(e.target.value) || 0),
                    ),
                  })
                }
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="expert-context-k"
                className="block text-[11px] font-medium text-slate-700"
              >
                上下文窗口底线（K）
              </label>
              <select
                id="expert-context-k"
                value={workload.constraints.required_context_k}
                onChange={(e) =>
                  updateConstraints({
                    required_context_k: Number(e.target.value),
                  })
                }
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value={8}>8K</option>
                <option value={16}>16K</option>
                <option value={32}>32K</option>
                <option value={64}>64K</option>
                <option value={128}>128K</option>
                <option value={256}>256K</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="expert-peak-ratio"
                className="block text-[11px] font-medium text-slate-700"
              >
                潮汐峰谷比（N:1）
              </label>
              <input
                id="expert-peak-ratio"
                type="number"
                min={1}
                max={15}
                step={0.5}
                value={workload.traffic.peak_to_valley_ratio}
                onChange={(e) =>
                  updateTraffic({
                    peak_to_valley_ratio: Math.max(
                      1,
                      Math.min(15, Number(e.target.value) || 1),
                    ),
                  })
                }
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="expert-active-hours"
                className="block text-[11px] font-medium text-slate-700"
              >
                每日业务活跃时长（小时）
              </label>
              <input
                id="expert-active-hours"
                type="number"
                min={1}
                max={24}
                step={1}
                value={workload.traffic.active_hours_per_day}
                onChange={(e) =>
                  updateTraffic({
                    active_hours_per_day: Math.max(
                      1,
                      Math.min(24, Number(e.target.value) || 10),
                    ),
                  })
                }
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="expert-max-vram"
                className="block text-[11px] font-medium text-slate-700"
              >
                私有显存上限（GB，留空不限）
              </label>
              <input
                id="expert-max-vram"
                type="number"
                min={16}
                max={4096}
                step={16}
                placeholder="不限制"
                value={workload.constraints.max_vram_gb ?? ""}
                onChange={(e) => {
                  const v = e.target.value.trim();
                  updateConstraints({
                    max_vram_gb: v === "" ? null : Math.max(16, Number(v)),
                  });
                }}
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="expert-prefix-hit"
                className="block text-[11px] font-medium text-slate-700"
              >
                KV 前缀命中率（%）
              </label>
              <input
                id="expert-prefix-hit"
                type="number"
                min={0}
                max={95}
                step={5}
                value={Math.round(workload.traffic.prefix_cache_hit_rate * 100)}
                onChange={(e) =>
                  updateTraffic({
                    prefix_cache_hit_rate:
                      Math.max(0, Math.min(95, Number(e.target.value) || 0)) /
                      100,
                  })
                }
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums"
              />
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
