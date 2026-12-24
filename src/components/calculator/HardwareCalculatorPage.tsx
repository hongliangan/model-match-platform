import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Gauge,
  HardDrive,
  Info,
  Layers,
  Network,
  RotateCcw,
  Server,
  Sliders,
  Zap,
} from "lucide-react";
import type { FormFactor, ValidatedRegistries } from "@/schemas";
import {
  calculateMinimumHardwareRequirements,
  createReverseSizingInputFromModel,
  type CalculatorQuantization,
  type KvCacheQuantization,
  type ReverseSizingInput,
  type ReverseSizingResult,
} from "@/engine";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";

interface HardwareCalculatorPageProps {
  registries: ValidatedRegistries;
  onOpenHardwareConfig: () => void;
}

const PARAM_QUICK_PRESETS = [7, 14, 32, 72, 180, 397, 685] as const;

const QUANT_OPTIONS: Array<{
  id: CalculatorQuantization;
  label: string;
  factor: string;
}> = [
  { id: "FP16", label: "FP16 / BF16", factor: "2.2B/参" },
  { id: "FP8", label: "FP8 / HiF8", factor: "1.15B/参" },
  { id: "INT8", label: "INT8 (W8A8)", factor: "1.15B/参" },
  { id: "INT4", label: "INT4 / FP4", factor: "0.65B/参" },
];

const KV_QUANT_OPTIONS: Array<{
  id: KvCacheQuantization;
  label: string;
}> = [
  { id: "FP16", label: "FP16（无损）" },
  { id: "FP8", label: "FP8（省 45%）" },
  { id: "INT8", label: "INT8（省 45%）" },
];

const FORM_FACTOR_OPTIONS: Array<{
  id: FormFactor;
  label: string;
  desc: string;
}> = [
  { id: "standard_8card", label: "普通 8 卡服务器", desc: "机内 HCCS + 跨机 RoCE" },
  { id: "superpod_air", label: "风冷超节点", desc: "Atlas 850E，免液冷" },
  { id: "superpod_liquid", label: "液冷超节点", desc: "Atlas 900 A3 / 950" },
];

function formatWan(cny: number): string {
  return `¥${(cny / 10000).toFixed(1)} 万`;
}

function formatMsOrSec(ms: number): string {
  if (ms >= 10000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  return `${Math.round(ms)}ms`;
}

function buildMarkdownSpecReport(result: ReverseSizingResult): string {
  const { normalized_input: inp, min_hardware_spec: spec, sku_options } = result;
  const lines: string[] = [
    `# 大模型推理最小硬件参数测算单`,
    ``,
    `## 1. 输入负载与模型参数`,
    `- **模型**：${inp.model_name}（${inp.architecture === "moe" ? `MoE 总参 ${inp.total_params_b}B / 激活 ${inp.active_params_b}B` : `Dense ${inp.total_params_b}B`}，权重精度 ${inp.quantization}）`,
    `- **上下文与序列**：平均输入 ${inp.avg_input_tokens} tokens / 平均输出 ${inp.avg_output_tokens} tokens（上下文窗口 ${inp.context_length_k}K）`,
    `- **并发与 SLA**：${inp.concurrency} 路并发 · TTFT/TTFP ≤ ${inp.target_ttft_ms}ms · TPOT ≤ ${inp.target_tpot_ms}ms/tok（${spec.target_stream_tps} tok/s）· TTOT/TTOP ≈ ${spec.target_ttot_ms}ms`,
    `- **P/D 分离与形态**：${inp.enable_pd_1to1 ? "开启固定 1:1 PD 分离" : "关闭（整机混部）"} · ${FORM_FACTOR_OPTIONS.find((f) => f.id === inp.form_factor)?.label ?? inp.form_factor}`,
    `- **KV Cache**：KV 精度 ${inp.kv_cache_quant} · 分布式 KV Cache ${inp.enable_dist_kv_cache ? `开启（前缀命中率 ${Math.round(inp.prefix_cache_hit_rate * 100)}%）` : "关闭"} · 单卡显存安全水位 ${Math.round(inp.vram_utilization_cap * 100)}%`,
    ``,
    `## 2. 硬件最低底层物理参数（芯片无关下限）`,
    `- **最低物理总显存**：**${spec.min_physical_vram_gb} GB**（权重 ${spec.model_weights_vram_gb} GB + 并发 KV Cache ${spec.kv_cache_vram_gb} GB + 框架/激活预留 ${spec.framework_reserve_vram_gb} GB）`,
    ...(spec.pd_prefill_side_vram_gb !== null &&
    spec.pd_decode_side_vram_gb !== null
      ? [
          `  - 其中 1:1 PD 分离下：Prefill 侧物理显存 ≥ ${spec.pd_prefill_side_vram_gb} GB，Decode 侧物理显存 ≥ ${spec.pd_decode_side_vram_gb} GB`,
        ]
      : []),
    `- **最低聚合显存带宽**：**${spec.min_cluster_mem_bandwidth_tbps} TB/s**（保障 TPOT ≤ ${inp.target_tpot_ms}ms）`,
    `- **最低标称算力需求**：**${spec.min_nominal_tflops} TFLOPS**（有效算力 ${spec.min_effective_tflops} TFLOPS，MFU ${Math.round(spec.assumed_mfu * 100)}%）`,
    `- **最低峰值吞吐**：输出 **${spec.required_total_output_tps} tok/s** · Prefill **${spec.required_prefill_tps} tok/s**`,
    `- **主导瓶颈**：${spec.primary_bottleneck_label}`,
    `- **互联建议**：${spec.recommended_interconnect}`,
    ``,
    `## 3. 昇腾商用 SKU 最小整机落地方案（整机 8 卡起步）`,
    `| 机型配置 | 最小整机规模 | 实际显存 / 带宽 / 算力 | 预估实测 TTFT / TPOT / TTOT | 采购总价 (CapEx) | 月度 TCO |`,
    `| :--- | :--- | :--- | :--- | ---: | ---: |`,
  ];

  for (const opt of sku_options) {
    lines.push(
      `| ${opt.display_name} (${opt.effective_quantization}) | ${opt.min_nodes} 台 / ${opt.min_cards} 卡 · ${opt.pd_layout_label} | ${opt.provided_vram_gb}GB / ${opt.provided_bandwidth_tbps}TB/s / ${opt.provided_nominal_tflops}T | ${opt.est_ttft_ms}ms / ${opt.est_tpot_ms}ms / ${formatMsOrSec(opt.est_ttot_ms)} | ${formatWan(opt.hardware_capex_cny)} | ${formatWan(opt.monthly_tco_cny)}/月 |`,
    );
  }

  return lines.join("\n");
}

export function HardwareCalculatorPage({
  registries,
  onOpenHardwareConfig,
}: HardwareCalculatorPageProps) {
  const openWeightModels = useMemo(
    () =>
      registries.modelsRegistry.models.filter(
        (m) => m.is_open_weight && m.total_params_b !== null,
      ),
    [registries.modelsRegistry.models],
  );

  const defaultModel =
    openWeightModels.find((m) => m.model_id === "deepseek-v4.1-flash") ??
    openWeightModels[0];

  const [input, setInput] = useState<ReverseSizingInput>(() =>
    defaultModel
      ? createReverseSizingInputFromModel(defaultModel)
      : {
          model_name: "自定义 32B 模型",
          source_model_id: null,
          architecture: "dense",
          total_params_b: 32,
          active_params_b: 32,
          quantization: "FP8",
          avg_input_tokens: 4096,
          avg_output_tokens: 1024,
          context_length_k: 32,
          concurrency: 32,
          target_ttft_ms: 1200,
          target_tpot_ms: 35,
          enable_pd_1to1: false,
          form_factor: "standard_8card",
          kv_cache_quant: "FP8",
          enable_dist_kv_cache: true,
          prefix_cache_hit_rate: 0.45,
          vram_utilization_cap: 0.85,
        },
  );

  const [copied, setCopied] = useState(false);
  const [vendorFilter, setVendorFilter] = useState<"all" | "ascend" | "nvidia">(
    "all",
  );

  const result = useMemo(
    () =>
      calculateMinimumHardwareRequirements(input, registries.hardwareRegistry),
    [input, registries.hardwareRegistry],
  );

  const visibleSkuOptions = useMemo(() => {
    if (vendorFilter === "all") return result.sku_options;
    return result.sku_options.filter((opt) => opt.vendor === vendorFilter);
  }, [result.sku_options, vendorFilter]);

  const ascendCount = useMemo(
    () => result.sku_options.filter((o) => o.vendor === "ascend").length,
    [result.sku_options],
  );
  const nvidiaCount = useMemo(
    () => result.sku_options.filter((o) => o.vendor === "nvidia").length,
    [result.sku_options],
  );

  const { min_hardware_spec: spec, normalized_input: norm } = result;

  const updateInput = (
    patch: Partial<ReverseSizingInput>,
    markCustom = false,
  ) => {
    setInput((prev) => {
      const next = { ...prev, ...patch };
      if (markCustom && prev.source_model_id !== null) {
        next.source_model_id = null;
        if (!prev.model_name.includes("自定义")) {
          next.model_name = `${prev.model_name}（自定义）`;
        }
      }
      if (next.architecture === "dense") {
        next.active_params_b = next.total_params_b;
      } else if (next.active_params_b > next.total_params_b) {
        next.active_params_b = next.total_params_b;
      }
      return next;
    });
  };

  const handleSelectModelPreset = (modelId: string) => {
    if (modelId === "__custom__") {
      setInput((prev) => ({
        ...prev,
        source_model_id: null,
        model_name: prev.model_name.includes("自定义")
          ? prev.model_name
          : "自定义大模型",
      }));
      return;
    }
    const found = openWeightModels.find((m) => m.model_id === modelId);
    if (!found) return;
    setInput((prev) =>
      createReverseSizingInputFromModel(found, {
        concurrency: prev.concurrency,
        avg_input_tokens: prev.avg_input_tokens,
        avg_output_tokens: prev.avg_output_tokens,
      }),
    );
  };

  const handleChangeTtot = (nextTtotMs: number) => {
    if (!Number.isFinite(nextTtotMs)) return;
    const clampedTtot = Math.max(norm.target_ttft_ms + 100, nextTtotMs);
    const derivedTpot =
      (clampedTtot - norm.target_ttft_ms) / Math.max(norm.avg_output_tokens, 1);
    updateInput({
      target_tpot_ms: Math.round(Math.max(5, Math.min(1000, derivedTpot)) * 10) / 10,
    });
  };

  const handleCopyMarkdown = async () => {
    const md = buildMarkdownSpecReport(result);
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // 忽略剪贴板权限受限
    }
  };

  const handleReset = () => {
    if (defaultModel) {
      setInput(createReverseSizingInputFromModel(defaultModel));
    }
  };

  // 显存占比条计算（确保总和 100%）
  const weightsBarPct =
    spec.min_physical_vram_gb > 0
      ? Math.min(
          100,
          ((norm.enable_pd_1to1
            ? spec.model_weights_vram_gb * 2
            : spec.model_weights_vram_gb) /
            spec.min_physical_vram_gb) *
            100,
        )
      : 0;
  const kvBarPct =
    spec.min_physical_vram_gb > 0
      ? Math.min(
          100 - weightsBarPct,
          ((norm.enable_pd_1to1
            ? spec.kv_cache_vram_gb * 1.1
            : spec.kv_cache_vram_gb) /
            spec.min_physical_vram_gb) *
            100,
        )
      : 0;
  const reserveBarPct = Math.max(0, 100 - weightsBarPct - kvBarPct);

  return (
    <div className="space-y-5">
      {/* 顶部功能横幅 */}
      <Card className="border-slate-200/90 bg-white">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Calculator className="h-4 w-4 text-blue-600" />
              <h2 className="text-base font-bold text-slate-950">
                大模型算力反向测算器（输入模型与 SLA → 直出硬件最小参数）
              </h2>
              <Badge
                variant="outline"
                className="border-blue-200 bg-blue-50 font-mono text-[11px] text-blue-800"
              >
                纯前端实时计算 · {result.compute_time_ms}ms
              </Badge>
            </div>
            <p className="text-xs text-slate-600">
              支持直接选择平台已入库开源模型或手工录入任意模型参数，自由调节
              1:1 P/D 分离、KV Cache、目标并发与 TTFT/TTFP、TPOT、TTOT/TTOP
              延迟指标，即时反向推导芯片无关的最低硬件物理门槛及昇腾商用整机最小落地配置。
            </p>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2">
            <button
              id="calc-reset-btn"
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重置示例
            </button>
            <button
              id="calc-edit-hw-btn"
              type="button"
              onClick={onOpenHardwareConfig}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Cpu className="h-3.5 w-3.5 text-blue-600" />
              维护机器与报价
            </button>
            <button
              id="calc-copy-md-btn"
              type="button"
              onClick={handleCopyMarkdown}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  已复制规格单
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  复制最小硬件规格单
                </>
              )}
            </button>
          </div>
        </CardContent>
      </Card>

      {/* 主体左右双栏 */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* 左侧：4 组参数配置区 */}
        <aside className="space-y-4 lg:col-span-5 xl:col-span-4">
          {/* 1. 大模型参数 */}
          <Card className="border-slate-200/90 bg-white">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-1.5 text-sm font-bold text-slate-950">
                  <Layers className="h-4 w-4 text-blue-600" />
                  1. 大模型参数
                </CardTitle>
                <Badge
                  variant="outline"
                  className={
                    input.source_model_id
                      ? "border-emerald-200 bg-emerald-50 text-[10px] text-emerald-800"
                      : "border-indigo-200 bg-indigo-50 text-[10px] text-indigo-800"
                  }
                >
                  {input.source_model_id ? "已带入现有模型" : "手工自定义参数"}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3.5 pt-0 text-xs">
              <div className="space-y-1">
                <label
                  htmlFor="calc-model-preset"
                  className="font-medium text-slate-700"
                >
                  快速带入平台现有模型 / 或切自定义
                </label>
                <select
                  id="calc-model-preset"
                  value={input.source_model_id ?? "__custom__"}
                  onChange={(e) => handleSelectModelPreset(e.target.value)}
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  <option value="__custom__">✏️ 手工自定义大模型参数</option>
                  <optgroup label="平台已入库开源私有化模型">
                    {openWeightModels.map((m) => (
                      <option key={m.model_id} value={m.model_id}>
                        {m.display_name}（{m.total_params_b}B{" "}
                        {m.architecture === "moe"
                          ? `MoE / ${m.active_params_b}B 激活`
                          : "Dense"}
                        ）
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="calc-model-name"
                  className="font-medium text-slate-700"
                >
                  模型名称备注
                </label>
                <input
                  id="calc-model-name"
                  type="text"
                  value={input.model_name}
                  onChange={(e) =>
                    setInput((prev) => ({
                      ...prev,
                      model_name: e.target.value,
                    }))
                  }
                  className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              {/* 架构选择 */}
              <div className="space-y-1">
                <span className="font-medium text-slate-700">模型架构</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: "dense", label: "Dense（稠密模型）" },
                      { id: "moe", label: "MoE（混合专家）" },
                    ] as const
                  ).map((arch) => (
                    <button
                      key={arch.id}
                      type="button"
                      onClick={() =>
                        updateInput(
                          {
                            architecture: arch.id,
                            active_params_b:
                              arch.id === "dense"
                                ? input.total_params_b
                                : Math.min(
                                    input.total_params_b,
                                    Math.max(
                                      4,
                                      Math.round(input.total_params_b * 0.1),
                                    ),
                                  ),
                          },
                          true,
                        )
                      }
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        input.architecture === arch.id
                          ? "border-blue-600 bg-blue-50 text-blue-800"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {arch.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 总参数量 & 激活参数量 */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor="calc-total-params"
                    className="font-medium text-slate-700"
                  >
                    总参数量（B / 十亿）
                  </label>
                  <input
                    id="calc-total-params"
                    type="number"
                    min={0.5}
                    max={5000}
                    step={0.5}
                    value={input.total_params_b}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        updateInput({ total_params_b: v }, true);
                      }
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="calc-active-params"
                    className="font-medium text-slate-700"
                  >
                    激活参数量（B）
                  </label>
                  <input
                    id="calc-active-params"
                    type="number"
                    min={0.5}
                    max={input.total_params_b}
                    step={0.5}
                    disabled={input.architecture === "dense"}
                    value={
                      input.architecture === "dense"
                        ? input.total_params_b
                        : input.active_params_b
                    }
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        updateInput({ active_params_b: v }, true);
                      }
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </div>
              </div>

              {/* 常用参数规模快捷选择 */}
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-slate-500">常用规模：</span>
                {PARAM_QUICK_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() =>
                      updateInput(
                        {
                          total_params_b: p,
                          architecture: p >= 180 ? "moe" : "dense",
                          active_params_b:
                            p >= 600 ? 37 : p >= 350 ? 17 : p >= 180 ? 22 : p,
                        },
                        true,
                      )
                    }
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                      Math.abs(input.total_params_b - p) < 0.1
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {p}B
                  </button>
                ))}
              </div>

              {/* 量化精度 */}
              <div className="space-y-1">
                <span className="font-medium text-slate-700">权重加载精度</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {QUANT_OPTIONS.map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => updateInput({ quantization: q.id })}
                      className={`flex items-center justify-between rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                        input.quantization === q.id
                          ? "border-blue-600 bg-blue-50 text-blue-900"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span>{q.label}</span>
                      <span className="font-mono text-[10px] text-slate-500">
                        {q.factor}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 输入/输出/上下文长度 */}
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label
                    htmlFor="calc-avg-input"
                    className="text-[11px] font-medium text-slate-700"
                  >
                    平均输入(tok)
                  </label>
                  <input
                    id="calc-avg-input"
                    type="number"
                    min={64}
                    max={512000}
                    step={256}
                    value={input.avg_input_tokens}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        updateInput({ avg_input_tokens: v });
                      }
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="calc-avg-output"
                    className="text-[11px] font-medium text-slate-700"
                  >
                    平均输出(tok)
                  </label>
                  <input
                    id="calc-avg-output"
                    type="number"
                    min={16}
                    max={65536}
                    step={64}
                    value={input.avg_output_tokens}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        updateInput({ avg_output_tokens: v });
                      }
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="calc-context-k"
                    className="text-[11px] font-medium text-slate-700"
                  >
                    上下文窗口(K)
                  </label>
                  <input
                    id="calc-context-k"
                    type="number"
                    min={2}
                    max={2048}
                    step={4}
                    value={input.context_length_k}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        updateInput({ context_length_k: v });
                      }
                    }}
                    className="w-full rounded-md border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 2. 并发与 SLA 延迟指标（并发、TTFT/TTFP、TPOT、TTOT/TTOP） */}
          <Card className="border-slate-200/90 bg-white">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-1.5 text-sm font-bold text-slate-950">
                <Gauge className="h-4 w-4 text-emerald-600" />
                2. 并发与 SLA 延迟目标（TTFT / TPOT / TTOT）
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5 pt-0 text-xs">
              {/* 并发数 */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="calc-concurrency"
                    className="font-medium text-slate-700"
                  >
                    峰值目标并发数（路）
                  </label>
                  <input
                    id="calc-concurrency"
                    type="number"
                    min={1}
                    max={10000}
                    value={input.concurrency}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) updateInput({ concurrency: v });
                    }}
                    className="w-24 rounded-md border border-slate-200 px-2 py-1 text-right font-mono text-xs font-semibold text-slate-900"
                  />
                </div>
                <input
                  type="range"
                  min={1}
                  max={256}
                  step={1}
                  value={Math.min(256, input.concurrency)}
                  onChange={(e) =>
                    updateInput({ concurrency: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
              </div>

              {/* TTFT / TTFP */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="calc-ttft"
                    className="font-medium text-slate-700"
                  >
                    首字延迟目标 TTFT / TTFP（ms）
                  </label>
                  <input
                    id="calc-ttft"
                    type="number"
                    min={50}
                    max={60000}
                    step={50}
                    value={input.target_ttft_ms}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (Number.isFinite(v)) {
                        updateInput({ target_ttft_ms: v });
                      }
                    }}
                    className="w-24 rounded-md border border-slate-200 px-2 py-1 text-right font-mono text-xs font-semibold text-slate-900"
                  />
                </div>
                <input
                  type="range"
                  min={100}
                  max={5000}
                  step={50}
                  value={Math.min(5000, input.target_ttft_ms)}
                  onChange={(e) =>
                    updateInput({ target_ttft_ms: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
              </div>

              {/* TPOT */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="calc-tpot"
                    className="font-medium text-slate-700"
                  >
                    单字延迟目标 TPOT（ms/token）
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] text-emerald-700">
                      ≈ {spec.target_stream_tps} tok/s
                    </span>
                    <input
                      id="calc-tpot"
                      type="number"
                      min={5}
                      max={1000}
                      step={1}
                      value={input.target_tpot_ms}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          updateInput({ target_tpot_ms: v });
                        }
                      }}
                      className="w-20 rounded-md border border-slate-200 px-2 py-1 text-right font-mono text-xs font-semibold text-slate-900"
                    />
                  </div>
                </div>
                <input
                  type="range"
                  min={10}
                  max={150}
                  step={1}
                  value={Math.min(150, input.target_tpot_ms)}
                  onChange={(e) =>
                    updateInput({ target_tpot_ms: Number(e.target.value) })
                  }
                  className="w-full accent-blue-600"
                />
              </div>

              {/* TTOT / TTOP 联动 */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label
                      htmlFor="calc-ttot"
                      className="font-medium text-slate-800"
                    >
                      整句总耗时 TTOT / TTOP（ms）
                    </label>
                    <p className="text-[10px] text-slate-500">
                      TTFT + TPOT × {norm.avg_output_tokens} tok，修改可反推 TPOT
                    </p>
                  </div>
                  <input
                    id="calc-ttot"
                    type="number"
                    min={norm.target_ttft_ms + 100}
                    max={600000}
                    step={500}
                    value={spec.target_ttot_ms}
                    onChange={(e) => handleChangeTtot(Number(e.target.value))}
                    className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-right font-mono text-xs font-semibold text-slate-900"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 3. P/D 分离参数（严格 1:1 配比） */}
          <Card className="border-slate-200/90 bg-white">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-1.5 text-sm font-bold text-slate-950">
                <Server className="h-4 w-4 text-indigo-600" />
                3. P/D 分离与硬件形态参数
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-0 text-xs">
              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div className="space-y-0.5">
                  <label
                    htmlFor="calc-pd-switch"
                    className="cursor-pointer font-semibold text-slate-900"
                  >
                    开启 P/D 分离（固定 1:1 配比）
                  </label>
                  <p className="text-[11px] text-slate-500">
                    950 系列为 950PR+950DT 异构 1:1；910B/910C 为同构 1:1（小规模支持单机 4P+4D）
                  </p>
                </div>
                <Switch
                  id="calc-pd-switch"
                  checked={input.enable_pd_1to1}
                  onCheckedChange={(checked) =>
                    updateInput({ enable_pd_1to1: checked })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <span className="font-medium text-slate-700">目标部署形态</span>
                <div className="space-y-1.5">
                  {FORM_FACTOR_OPTIONS.map((ff) => (
                    <button
                      key={ff.id}
                      type="button"
                      onClick={() => updateInput({ form_factor: ff.id })}
                      className={`flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left transition-colors ${
                        input.form_factor === ff.id
                          ? "border-blue-600 bg-blue-50 text-blue-900"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <span className="font-medium">{ff.label}</span>
                      <span className="text-[10px] text-slate-500">
                        {ff.desc}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 4. KV Cache 参数 */}
          <Card className="border-slate-200/90 bg-white">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-1.5 text-sm font-bold text-slate-950">
                <Sliders className="h-4 w-4 text-amber-600" />
                4. KV Cache 与显存水位参数
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5 pt-0 text-xs">
              <div className="space-y-1">
                <span className="font-medium text-slate-700">
                  KV Cache 存储精度
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {KV_QUANT_OPTIONS.map((kq) => (
                    <button
                      key={kq.id}
                      type="button"
                      onClick={() => updateInput({ kv_cache_quant: kq.id })}
                      className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                        input.kv_cache_quant === kq.id
                          ? "border-blue-600 bg-blue-50 text-blue-900"
                          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {kq.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                <div className="space-y-0.5">
                  <label
                    htmlFor="calc-dist-kv-switch"
                    className="cursor-pointer font-semibold text-slate-900"
                  >
                    开启分布式 KV Cache 池化
                  </label>
                  <p className="text-[11px] text-slate-500">
                    按命中率削减 Prefill 计算与 TTFT（1 - 0.75 × 命中率）并释放单卡 HBM
                  </p>
                </div>
                <Switch
                  id="calc-dist-kv-switch"
                  checked={input.enable_dist_kv_cache}
                  onCheckedChange={(checked) =>
                    updateInput({ enable_dist_kv_cache: checked })
                  }
                />
              </div>

              {input.enable_dist_kv_cache && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="calc-hit-rate"
                      className="font-medium text-slate-700"
                    >
                      前缀缓存命中率
                    </label>
                    <span className="font-mono font-semibold text-emerald-700">
                      {Math.round(norm.prefix_cache_hit_rate * 100)}%（省{" "}
                      {spec.kv_cache_hbm_savings_gb}GB HBM · TTFT -
                      {Math.round((1 - spec.prefill_compute_factor) * 100)}%）
                    </span>
                  </div>
                  <input
                    id="calc-hit-rate"
                    type="range"
                    min={0}
                    max={95}
                    step={5}
                    value={Math.round(input.prefix_cache_hit_rate * 100)}
                    onChange={(e) =>
                      updateInput({
                        prefix_cache_hit_rate: Number(e.target.value) / 100,
                      })
                    }
                    className="w-full accent-emerald-600"
                  />
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="calc-vram-cap"
                    className="font-medium text-slate-700"
                  >
                    单卡显存安全水位上限
                  </label>
                  <span className="font-mono font-semibold text-slate-800">
                    {Math.round(norm.vram_utilization_cap * 100)}%（预留{" "}
                    {Math.round((1 - norm.vram_utilization_cap) * 100)}%
                    框架与激活）
                  </span>
                </div>
                <input
                  id="calc-vram-cap"
                  type="range"
                  min={70}
                  max={92}
                  step={1}
                  value={Math.round(input.vram_utilization_cap * 100)}
                  onChange={(e) =>
                    updateInput({
                      vram_utilization_cap: Number(e.target.value) / 100,
                    })
                  }
                  className="w-full accent-blue-600"
                />
              </div>
            </CardContent>
          </Card>
        </aside>

        {/* 右侧：实时反向推导结果区 */}
        <div className="space-y-5 lg:col-span-7 xl:col-span-8">
          {/* 小流量 PD 分离性价比提醒（严格遵循 GEMINI.md 2.2） */}
          {result.small_traffic_pd_tip && (
            <div
              id="calc-small-traffic-pd-warning"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span className="font-semibold">
                  {result.small_traffic_pd_tip}
                </span>
              </div>
              <button
                type="button"
                onClick={() => updateInput({ enable_pd_1to1: false })}
                className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
              >
                一键关闭 PD 改单机混部
              </button>
            </div>
          )}

          {/* 卡片 1：芯片无关 · 硬件需要的最小物理参数 */}
          <Card className="border-slate-200/90 bg-white">
            <CardHeader className="border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-950">
                  <HardDrive className="h-4 w-4 text-blue-600" />
                  硬件需要的最小底层参数（芯片无关硬门槛）
                </CardTitle>
                <Badge
                  variant="outline"
                  className="border-amber-200 bg-amber-50 text-xs font-semibold text-amber-900"
                >
                  主导瓶颈：{spec.primary_bottleneck_label}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 p-4">
              {/* 4 大核心最小物理参数卡片 */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div
                  id="calc-min-vram-card"
                  className="rounded-lg border border-blue-200/80 bg-blue-50/40 p-3.5"
                >
                  <div className="flex items-center justify-between text-[11px] font-medium text-blue-800">
                    <span>最低物理总显存</span>
                    <HardDrive className="h-3.5 w-3.5" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-950">
                    {spec.min_physical_vram_gb}{" "}
                    <span className="text-xs font-normal text-slate-600">
                      GB
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] leading-snug text-slate-600">
                    有效占用 {spec.min_usable_vram_gb}GB（按{" "}
                    {Math.round(norm.vram_utilization_cap * 100)}% 水位折算）
                  </p>
                </div>

                <div
                  id="calc-min-bw-card"
                  className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-3.5"
                >
                  <div className="flex items-center justify-between text-[11px] font-medium text-emerald-800">
                    <span>最低聚合显存带宽</span>
                    <Activity className="h-3.5 w-3.5" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-950">
                    {spec.min_cluster_mem_bandwidth_tbps}{" "}
                    <span className="text-xs font-normal text-slate-600">
                      TB/s
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] leading-snug text-slate-600">
                    保障 TPOT ≤ {norm.target_tpot_ms}ms（{spec.target_stream_tps}{" "}
                    tok/s）
                  </p>
                </div>

                <div
                  id="calc-min-tflops-card"
                  className="rounded-lg border border-indigo-200/80 bg-indigo-50/40 p-3.5"
                >
                  <div className="flex items-center justify-between text-[11px] font-medium text-indigo-800">
                    <span>最低标称算力（{norm.quantization}）</span>
                    <Zap className="h-3.5 w-3.5" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-950">
                    {spec.min_nominal_tflops.toLocaleString()}{" "}
                    <span className="text-xs font-normal text-slate-600">
                      TFLOPS
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] leading-snug text-slate-600">
                    有效算力 {spec.min_effective_tflops}T · MFU{" "}
                    {Math.round(spec.assumed_mfu * 100)}%
                  </p>
                </div>

                <div
                  id="calc-min-tps-card"
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5"
                >
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-700">
                    <span>最低峰值聚合吞吐</span>
                    <Gauge className="h-3.5 w-3.5" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold text-slate-950">
                    {spec.required_total_output_tps.toLocaleString()}{" "}
                    <span className="text-xs font-normal text-slate-600">
                      tok/s
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] leading-snug text-slate-600">
                    Prefill {spec.required_prefill_tps.toLocaleString()} tok/s ·
                    峰值 {spec.implied_peak_qps} QPS
                  </p>
                </div>
              </div>

              {/* 显存构成拆解条 + 1:1 PD 两侧显存门槛 */}
              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900">
                    最小显存构成拆解（合计 {spec.min_physical_vram_gb} GB）
                  </span>
                  <span className="font-mono text-[11px] text-slate-600">
                    单路 KV ≈ {spec.kv_gb_per_request} GB × {norm.concurrency} 并发
                    {spec.kv_cache_hbm_savings_gb > 0
                      ? `（分布式 KV 释放 ${spec.kv_cache_hbm_savings_gb} GB）`
                      : ""}
                  </span>
                </div>

                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="bg-blue-600 transition-all"
                    style={{ width: `${weightsBarPct}%` }}
                    title="模型权重显存"
                  />
                  <div
                    className="bg-emerald-500 transition-all"
                    style={{ width: `${kvBarPct}%` }}
                    title="并发 KV Cache 显存"
                  />
                  <div
                    className="bg-slate-400 transition-all"
                    style={{ width: `${reserveBarPct}%` }}
                    title="框架与激活预留"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" />
                    权重显存：
                    <strong className="font-mono">
                      {norm.enable_pd_1to1
                        ? `${(spec.model_weights_vram_gb * 2).toFixed(1)}GB（P/D 双份 × ${spec.model_weights_vram_gb}GB）`
                        : `${spec.model_weights_vram_gb}GB`}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-emerald-500" />
                    并发 KV Cache：
                    <strong className="font-mono">
                      {spec.kv_cache_vram_gb}GB
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-slate-400" />
                    框架/激活预留：
                    <strong className="font-mono">
                      {spec.framework_reserve_vram_gb}GB
                    </strong>
                  </span>
                </div>

                {spec.pd_prefill_side_vram_gb !== null &&
                  spec.pd_decode_side_vram_gb !== null && (
                    <div className="grid grid-cols-1 gap-2 border-t border-slate-200 pt-2 sm:grid-cols-2">
                      <div className="rounded bg-white px-2.5 py-1.5 text-[11px] text-slate-700 ring-1 ring-slate-200/80">
                        <span className="font-semibold text-indigo-700">
                          Prefill 侧最低物理显存：
                        </span>
                        <span className="font-mono font-bold text-slate-950">
                          ≥ {spec.pd_prefill_side_vram_gb} GB
                        </span>
                        <span className="ml-1 text-slate-500">
                          （完整权重 + 25% 瞬态 KV）
                        </span>
                      </div>
                      <div className="rounded bg-white px-2.5 py-1.5 text-[11px] text-slate-700 ring-1 ring-slate-200/80">
                        <span className="font-semibold text-emerald-700">
                          Decode 侧最低物理显存：
                        </span>
                        <span className="font-mono font-bold text-slate-950">
                          ≥ {spec.pd_decode_side_vram_gb} GB
                        </span>
                        <span className="ml-1 text-slate-500">
                          （完整权重 + 85% 常驻 KV）
                        </span>
                      </div>
                    </div>
                  )}
              </div>

              {/* 互联拓扑建议 + 瓶颈诊断 */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <Network className="h-3.5 w-3.5 text-blue-600" />
                    最低互联拓扑建议
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-600">
                    {spec.recommended_interconnect}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                    <Info className="h-3.5 w-3.5 text-amber-600" />
                    瓶颈诊断与降本建议
                  </div>
                  <p className="mt-1 leading-relaxed text-slate-600">
                    {spec.bottleneck_explanation}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* 卡片 2：主流商用算力 SKU 最小整机/整柜落地对照（昇腾 + NVIDIA） */}
          <Card className="border-slate-200/90 bg-white">
            <CardHeader className="space-y-2.5 border-b border-slate-100 pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-950">
                  <Cpu className="h-4 w-4 text-emerald-600" />
                  主流商用算力 SKU 最小整机 / 整柜落地对照（全稠密 Dense 口径）
                </CardTitle>
                <span className="text-[11px] text-slate-500">
                  实时联动「硬件机器与报价」中的自定义算力与价格
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    {
                      id: "all",
                      label: `全部机型 (${result.sku_options.length})`,
                    },
                    { id: "ascend", label: `华为昇腾 Ascend (${ascendCount})` },
                    { id: "nvidia", label: `NVIDIA GPU (${nvidiaCount})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setVendorFilter(tab.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                      vendorFilter === tab.id
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-600">
                      <th className="px-4 py-2.5">硬件机型与运行规格</th>
                      <th className="px-3 py-2.5">最小整机 / 整柜</th>
                      <th className="px-3 py-2.5">4 维理论最小卡数</th>
                      <th className="px-3 py-2.5">实际硬件规格</th>
                      <th className="px-3 py-2.5">预估实测 SLA</th>
                      <th className="px-4 py-2.5 text-right">
                        采购总价 / 月 TCO
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleSkuOptions.map((opt, idx) => {
                      const isRecommended = idx === 0;
                      const unitLabel = opt.cards_per_node >= 32 ? "整柜" : "台";
                      return (
                        <tr
                          key={opt.option_id}
                          className={`align-top transition-colors ${
                            isRecommended
                              ? "bg-emerald-50/40"
                              : "hover:bg-slate-50/80"
                          }`}
                        >
                          <td className="px-4 py-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge
                                  variant="outline"
                                  className={
                                    opt.vendor === "nvidia"
                                      ? "border-lime-300 bg-lime-50 px-1.5 py-0 text-[10px] font-semibold text-lime-900"
                                      : "border-rose-200 bg-rose-50 px-1.5 py-0 text-[10px] font-semibold text-rose-800"
                                  }
                                >
                                  {opt.vendor === "nvidia" ? "NVIDIA" : "昇腾"}
                                </Badge>
                                <span className="font-semibold text-slate-950">
                                  {opt.display_name}
                                </span>
                                {isRecommended && (
                                  <Badge className="bg-emerald-600 px-1.5 py-0 text-[10px] text-white">
                                    综合最优推荐
                                  </Badge>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1 text-[10px]">
                                <Badge
                                  variant="outline"
                                  className="px-1.5 py-0 font-mono text-[10px]"
                                >
                                  {opt.effective_quantization} · 单卡{" "}
                                  {opt.single_card_tflops.toLocaleString()}T
                                </Badge>
                                <span className="text-slate-500">
                                  {opt.form_factor_label}
                                </span>
                              </div>
                              {(opt.quant_note || opt.form_factor_note) && (
                                <p className="text-[10px] text-amber-700">
                                  {opt.quant_note ?? opt.form_factor_note}
                                </p>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-3">
                            <div className="space-y-1">
                              <div className="font-mono text-sm font-bold text-slate-950">
                                {opt.min_nodes} {unitLabel} / {opt.min_cards} 卡
                              </div>
                              <div className="text-[11px] text-slate-600">
                                {opt.pd_layout_label}
                              </div>
                              <div className="text-[10px] text-slate-500">
                                制约项：{opt.limiting_factor_label.split("（")[0]}
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3 font-mono text-[11px] text-slate-700">
                            <div className="space-y-0.5">
                              <div>显存：{opt.raw_cards_by_dim.vram} 卡</div>
                              <div>带宽：{opt.raw_cards_by_dim.bandwidth} 卡</div>
                              <div>算力：{opt.raw_cards_by_dim.compute} 卡</div>
                              <div>
                                吞吐：{opt.raw_cards_by_dim.throughput} 卡
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3 font-mono text-[11px] text-slate-700">
                            <div className="space-y-0.5">
                              <div>
                                显存：{opt.provided_vram_gb.toLocaleString()} GB
                              </div>
                              <div>带宽：{opt.provided_bandwidth_tbps} TB/s</div>
                              <div>
                                算力：{opt.provided_nominal_tflops.toLocaleString()}{" "}
                                T
                              </div>
                              <div className="text-slate-500">
                                功耗：≈ {opt.estimated_power_kw} kW
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-3 text-[11px]">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1">
                                {opt.meets_all_sla ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                ) : (
                                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                                )}
                                <span
                                  className={`font-semibold ${
                                    opt.meets_all_sla
                                      ? "text-emerald-800"
                                      : "text-amber-800"
                                  }`}
                                >
                                  {opt.meets_all_sla ? "SLA 全面达标" : "需关注裕度"}
                                </span>
                              </div>
                              <div className="font-mono text-slate-700">
                                TTFT {opt.est_ttft_ms}ms · TPOT{" "}
                                {opt.est_tpot_ms}ms
                              </div>
                              <div className="font-mono text-slate-500">
                                TTOT {formatMsOrSec(opt.est_ttot_ms)} · 吞吐{" "}
                                {opt.cluster_effective_tps.toLocaleString()} tok/s
                              </div>
                            </div>
                          </td>

                          <td className="px-4 py-3 text-right">
                            <div className="font-mono text-sm font-bold text-slate-950">
                              {formatWan(opt.hardware_capex_cny)}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                              {formatWan(opt.monthly_tco_cny)}/月
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>

          {/* 卡片 3：白盒公式溯源 */}
          <Card className="border-slate-200/90 bg-slate-50/70">
            <CardContent className="space-y-1.5 p-4 text-[11px] leading-relaxed text-slate-600">
              <div className="font-semibold text-slate-800">
                白盒估算公式与工程口径说明（可手工验算）
              </div>
              <p>
                1.{" "}
                <strong>显存估算</strong>：
                <code className="rounded bg-white px-1 py-0.5 font-mono text-slate-800">
                  权重显存 = {norm.total_params_b}B × {spec.quant_byte_factor} ={" "}
                  {spec.model_weights_vram_gb}GB
                </code>
                ；并发 KV Cache 经分布式 KV 折减后为{" "}
                <strong className="font-mono text-slate-800">
                  {spec.kv_cache_vram_gb}GB
                </strong>
                ，按 {Math.round(norm.vram_utilization_cap * 100)}%
                安全水位折算最低物理显存{" "}
                <strong className="font-mono text-slate-800">
                  {spec.min_physical_vram_gb}GB
                </strong>
                。
              </p>
              <p>
                2.{" "}
                <strong>分布式 KV Cache 与 1:1 PD 加速</strong>：TTFT 削减因子{" "}
                <code className="rounded bg-white px-1 py-0.5 font-mono text-slate-800">
                  1 - 0.75 × {norm.enable_dist_kv_cache ? norm.prefix_cache_hit_rate : 0} ={" "}
                  {spec.prefill_compute_factor}
                </code>
                ；集群有效吞吐严格遵循{" "}
                <code className="rounded bg-white px-1 py-0.5 font-mono text-slate-800">
                  单卡基准吞吐 × 卡数 × 形态通信效率 × 1:1 PD 增益 × 分布式 KV 增益
                </code>
                。
              </p>
              <p>
                3.{" "}
                <strong>整机采购约束</strong>
                ：商用服务器按整机（默认 8 卡/台）起步采购，同构 1:1 PD
                在单侧 ≤ 4 卡时支持 1 台整机内 4P+4D（机内 HCCS），异构
                950PR+950DT 按 8P+8D 两台起步；真实业务建议结合黄金样本真机 PoC
                校准。
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
