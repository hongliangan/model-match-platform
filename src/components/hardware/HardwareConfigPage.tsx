import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  Lock,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
} from "lucide-react";
import {
  ASCEND_SKU_IDS,
  validateHardwareRegistry,
  type HardwareRegistry,
  type HardwareSku,
} from "@/schemas";
import { triggerFileDownload } from "@/lib/export";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface HardwareConfigPageProps {
  hardwareRegistry: HardwareRegistry;
  isCustomized: boolean;
  onUpdateRegistry: (next: HardwareRegistry) => void;
  onResetDefault: () => void;
  onBackToWorkbench: () => void;
}

function fmtCny(n: number): string {
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
}

function fmtWan(n: number): string {
  return `${(n / 10000).toFixed(1)} 万`;
}

function calcRecommendedMonthlyTco(
  unitPriceCny: number,
  depreciationMonths: number,
  opsOverheadPct: number,
): number {
  const safeMonths = Math.max(12, depreciationMonths);
  const safeOps = Math.max(0, opsOverheadPct) / 100;
  return Math.max(100, Math.round((unitPriceCny / safeMonths) * (1 + safeOps)));
}

export function HardwareConfigPage({
  hardwareRegistry,
  isCustomized,
  onUpdateRegistry,
  onResetDefault,
  onBackToWorkbench,
}: HardwareConfigPageProps) {
  const [depreciationMonths, setDepreciationMonths] = useState<number>(36);
  const [opsOverheadPct, setOpsOverheadPct] = useState<number>(25);
  const [autoSyncMonthlyTco, setAutoSyncMonthlyTco] = useState<boolean>(true);
  const [expandedSkuIds, setExpandedSkuIds] = useState<Record<string, boolean>>(
    {},
  );
  const [vendorFilter, setVendorFilter] = useState<"all" | "ascend" | "nvidia">(
    "all",
  );
  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const builtInIds = new Set<string>(ASCEND_SKU_IDS);
  const filteredSkus = hardwareRegistry.skus.filter((sku) => {
    if (vendorFilter === "all") return true;
    return (sku.vendor ?? "ascend") === vendorFilter;
  });
  const ascendSkuCount = hardwareRegistry.skus.filter(
    (s) => (s.vendor ?? "ascend") === "ascend",
  ).length;
  const nvidiaSkuCount = hardwareRegistry.skus.filter(
    (s) => s.vendor === "nvidia",
  ).length;

  const applyUpdatedSkus = (nextSkus: HardwareSku[], successNote?: string) => {
    try {
      const candidate: HardwareRegistry = {
        ...hardwareRegistry,
        updated_at: new Date().toISOString().slice(0, 10),
        skus: nextSkus,
      };
      const validated = validateHardwareRegistry(candidate);
      onUpdateRegistry(validated);
      if (successNote) {
        setStatusMessage({ type: "success", text: successNote });
      } else {
        setStatusMessage(null);
      }
    } catch (err) {
      setStatusMessage({
        type: "error",
        text:
          err instanceof Error
            ? `配置未通过校验：${err.message}`
            : "配置参数无效，请检查输入数值。",
      });
    }
  };

  const updateSku = (
    chipId: string,
    updater: (sku: HardwareSku) => HardwareSku,
  ) => {
    const nextSkus = hardwareRegistry.skus.map((sku) =>
      sku.chip_id === chipId ? updater(sku) : sku,
    );
    applyUpdatedSkus(nextSkus);
  };

  const handleRecalcAllMonthlyTco = () => {
    const nextSkus = hardwareRegistry.skus.map((sku) => ({
      ...sku,
      monthly_amortized_ops_cny: calcRecommendedMonthlyTco(
        sku.unit_price_est_cny,
        depreciationMonths,
        opsOverheadPct,
      ),
    }));
    applyUpdatedSkus(
      nextSkus,
      `已按 ${depreciationMonths} 个月折旧 + ${opsOverheadPct}% 电费运维占比重算全部机型月摊销 TCO。`,
    );
  };

  const handleAddCustomSku = () => {
    const customIndex =
      hardwareRegistry.skus.filter((s) => !builtInIds.has(s.chip_id)).length +
      1;
    const newId = `custom_ascend_server_${Date.now().toString().slice(-4)}`;
    const defaultUnitPrice = 100000;
    const newSku: HardwareSku = {
      chip_id: newId,
      vendor: "other",
      chip_family: "910b",
      display_name: `自定义算力整机 #${customIndex}（64GB HBM）`,
      vram_gb: 64,
      memory_type: "HBM",
      cards_per_node: 8,
      mem_bandwidth_tbps: 1.6,
      fp16_tflops: 320,
      fp8_tflops: null,
      int8_tops: 640,
      fp4_tflops: null,
      supported_quantizations: ["FP16", "BF16", "INT8"],
      supported_form_factors: ["standard_8card"],
      interconnect_type: "HCCS_RoCE",
      comm_efficiency_factor: {
        standard_8card: 0.72,
        superpod_air: null,
        superpod_liquid: null,
      },
      pd_1to1_gain_factor: {
        standard_8card: 1.18,
        superpod_air: null,
        superpod_liquid: null,
      },
      pd_role: "homogeneous",
      pd_partner_chip_id: null,
      dist_kv_gain_cap: 1.3,
      base_tokens_per_sec_70b_equiv: 30,
      unit_price_est_cny: defaultUnitPrice,
      monthly_amortized_ops_cny: calcRecommendedMonthlyTco(
        defaultUnitPrice,
        depreciationMonths,
        opsOverheadPct,
      ),
      tdp_w: 400,
      positioning: "用户自定义整机机型（最小 8 卡整机起步）",
    };

    applyUpdatedSkus(
      [...hardwareRegistry.skus, newSku],
      `已新增自定义机型「${newSku.display_name}」，可直接修改价格与算力规格。`,
    );
  };

  const handleDeleteCustomSku = (chipId: string) => {
    if (builtInIds.has(chipId)) return;
    const nextSkus = hardwareRegistry.skus.filter((s) => s.chip_id !== chipId);
    applyUpdatedSkus(nextSkus, "已删除自定义机型。");
  };

  const handleExportJson = () => {
    triggerFileDownload(
      `${JSON.stringify(hardwareRegistry, null, 2)}\n`,
      `hardware_registry_custom_${new Date().toISOString().slice(0, 10)}.json`,
      "application/json;charset=utf-8",
    );
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validated = validateHardwareRegistry(parsed);
      onUpdateRegistry(validated);
      setStatusMessage({
        type: "success",
        text: `已成功导入硬件配置文件（共 ${validated.skus.length} 款机型），并已实时同步至选型引擎。`,
      });
    } catch (err) {
      setStatusMessage({
        type: "error",
        text:
          err instanceof Error
            ? `导入失败（需符合硬件契约且不可篡改内置 5 SKU 显存/介质）：${err.message}`
            : "导入文件解析失败。",
      });
    } finally {
      e.target.value = "";
    }
  };

  return (
    <div className="space-y-5">
      {/* 顶部工具与全局折旧口径条 */}
      <Card className="border-slate-200/90 bg-white">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="flex items-center gap-2 text-base font-bold text-slate-950">
                  <Cpu className="h-4 w-4 text-emerald-700" />
                  硬件机器配置与采购报价维护（实时联动选型引擎）
                </CardTitle>
                {isCustomized ? (
                  <Badge className="bg-blue-600 text-white">
                    已启用自定义报价 · 本地持久化
                  </Badge>
                ) : (
                  <Badge variant="secondary">默认商用参考基线</Badge>
                )}
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                商用昇腾服务器严格按<strong>整机起步（默认最小 8 卡/台，严禁 1/2/4 卡散卡）</strong>计价与配型。您可以直接维护每台整机的<strong>采购总价（万元/台）</strong>、单卡价、月均分摊 TCO 及真机实测吞吐/加速系数，修改后立即同步到工作台与完整方案书。
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                id="hw-add-custom-btn"
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddCustomSku}
              >
                <Plus className="h-3.5 w-3.5" />
                新增自定义机型
              </Button>
              <Button
                id="hw-export-json-btn"
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportJson}
              >
                <Download className="h-3.5 w-3.5" />
                导出配置 JSON
              </Button>
              <Button
                id="hw-import-json-btn"
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                导入配置 JSON
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportJson}
                className="hidden"
              />
              {isCustomized && (
                <Button
                  id="hw-reset-default-btn"
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onResetDefault();
                    setStatusMessage({
                      type: "success",
                      text: "已恢复平台默认昇腾商用参考报价与配置。",
                    });
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  恢复默认报价
                </Button>
              )}
              <Button
                id="hw-back-workbench-btn"
                type="button"
                size="sm"
                onClick={onBackToWorkbench}
              >
                返回工作台查看测算
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 pt-0">
          {/* 全局月 TCO 折旧换算口径条 */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="hw-depreciation-months"
                  className="font-medium text-slate-700"
                >
                  资产折旧周期
                </label>
                <input
                  id="hw-depreciation-months"
                  type="number"
                  min={12}
                  max={72}
                  step={6}
                  value={depreciationMonths}
                  onChange={(e) =>
                    setDepreciationMonths(
                      Math.max(12, Math.min(72, Number(e.target.value) || 36)),
                    )
                  }
                  className="w-16 rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono font-semibold text-slate-900"
                />
                <span className="text-slate-500">个月</span>
              </div>

              <div className="flex items-center gap-2">
                <label
                  htmlFor="hw-ops-overhead-pct"
                  className="font-medium text-slate-700"
                >
                  电费/机柜/运维附加
                </label>
                <input
                  id="hw-ops-overhead-pct"
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={opsOverheadPct}
                  onChange={(e) =>
                    setOpsOverheadPct(
                      Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                    )
                  }
                  className="w-16 rounded border border-slate-200 bg-white px-2 py-1 text-right font-mono font-semibold text-slate-900"
                />
                <span className="text-slate-500">%</span>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={autoSyncMonthlyTco}
                  onChange={(e) => setAutoSyncMonthlyTco(e.target.checked)}
                  className="rounded border-slate-300"
                />
                改采购价时自动重算月 TCO
              </label>
            </div>

            <Button
              id="hw-recalc-all-tco-btn"
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRecalcAllMonthlyTco}
              className="h-7 text-xs"
            >
              按上述口径批量重算月 TCO
            </Button>
          </div>

          {statusMessage && (
            <div
              className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs ${
                statusMessage.type === "success"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                  : "border-rose-200 bg-rose-50 text-rose-900"
              }`}
            >
              {statusMessage.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 厂商筛选栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              {
                id: "all",
                label: `全部机型 (${hardwareRegistry.skus.length})`,
              },
              { id: "ascend", label: `华为昇腾 Ascend (${ascendSkuCount})` },
              { id: "nvidia", label: `NVIDIA GPU (${nvidiaSkuCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setVendorFilter(tab.id)}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                vendorFilter === tab.id
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500">
          全机型算力统一采用稠密（Dense，无 2:4 稀疏翻倍）口径
        </span>
      </div>

      {/* 各硬件机型可编辑卡片列表 */}
      <div className="grid grid-cols-1 gap-4">
        {filteredSkus.map((sku) => {
          const isBuiltIn = builtInIds.has(sku.chip_id);
          const isNvidia = sku.vendor === "nvidia";
          const unitLabel = sku.cards_per_node >= 32 ? "整柜" : "台";
          const nodePriceCny = sku.unit_price_est_cny * sku.cards_per_node;
          const nodeMonthlyTcoCny =
            sku.monthly_amortized_ops_cny * sku.cards_per_node;
          const isExpanded = Boolean(expandedSkuIds[sku.chip_id]);

          return (
            <Card
              key={sku.chip_id}
              id={`hw-card-${sku.chip_id}`}
              className="border-slate-200/90 bg-white"
            >
              <CardHeader className="border-b border-slate-100 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                      {sku.chip_id}
                    </span>
                    <input
                      type="text"
                      aria-label={`${sku.chip_id} 机型名称`}
                      value={sku.display_name}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val.trim()) return;
                        updateSku(sku.chip_id, (s) => ({
                          ...s,
                          display_name: val,
                        }));
                      }}
                      className="min-w-[220px] rounded border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-bold text-slate-950 hover:border-slate-200 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    {isBuiltIn ? (
                      <Badge
                        variant="outline"
                        className="gap-1 border-emerald-200 bg-emerald-50 text-emerald-800"
                      >
                        <Lock className="h-3 w-3" />
                        昇腾内置 SKU（显存 {sku.vram_gb}GB {sku.memory_type}{" "}
                        锁定）
                      </Badge>
                    ) : isNvidia ? (
                      <Badge
                        variant="outline"
                        className="border-lime-300 bg-lime-50 text-lime-900"
                      >
                        NVIDIA GPU · {sku.vram_gb}GB {sku.memory_type}
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="border-blue-200 bg-blue-50 text-blue-800"
                      >
                        自定义机型
                      </Badge>
                    )}
                    {sku.pd_role !== "homogeneous" && (
                      <Badge variant="secondary" className="text-[10px]">
                        {sku.pd_role === "prefill_specialized"
                          ? "1:1 PD Prefill 特化"
                          : "1:1 PD Decode 特化"}
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="text-right text-xs">
                      <span className="text-slate-500">
                        整{unitLabel === "整柜" ? "柜" : "机"}采购参考：
                      </span>
                      <span className="font-mono font-bold text-blue-700">
                        {fmtCny(nodePriceCny)}（{fmtWan(nodePriceCny)}/
                        {unitLabel}）
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setExpandedSkuIds((prev) => ({
                          ...prev,
                          [sku.chip_id]: !prev[sku.chip_id],
                        }))
                      }
                      className="h-7 gap-1 px-2 text-xs text-slate-600"
                    >
                      <Sliders className="h-3.5 w-3.5" />
                      {isExpanded ? "收起进阶参数" : "算力 / 带宽 / PD 系数"}
                    </Button>
                    {!isBuiltIn && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteCustomSku(sku.chip_id)}
                        className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                {/* 稠密算力速览条 */}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-600">
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">
                    FP16: {sku.fp16_tflops}T
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">
                    FP8: {sku.fp8_tflops !== null ? `${sku.fp8_tflops}T` : "—"}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">
                    INT8: {sku.int8_tops !== null ? `${sku.int8_tops}T` : "—"}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5">
                    FP4/MXFP4:{" "}
                    {sku.fp4_tflops !== null ? `${sku.fp4_tflops}T` : "—"}
                  </span>
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-800">
                    带宽: {sku.mem_bandwidth_tbps} TB/s
                  </span>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-4">
                {/* 第一行：核心采购价格与整机规格 */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  {/* 单台整机采购总价（万元/台） */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-blue-900">
                      单{unitLabel}采购价（万元/{unitLabel}）
                    </label>
                    <input
                      id={`hw-node-price-wan-${sku.chip_id}`}
                      type="number"
                      min={10}
                      max={10000}
                      step={1}
                      value={Number((nodePriceCny / 10000).toFixed(2))}
                      onChange={(e) => {
                        const wan = Number(e.target.value);
                        if (!Number.isFinite(wan) || wan <= 0) return;
                        const nextUnit = Math.round(
                          (wan * 10000) / sku.cards_per_node,
                        );
                        updateSku(sku.chip_id, (s) => ({
                          ...s,
                          unit_price_est_cny: nextUnit,
                          monthly_amortized_ops_cny: autoSyncMonthlyTco
                            ? calcRecommendedMonthlyTco(
                                nextUnit,
                                depreciationMonths,
                                opsOverheadPct,
                              )
                            : s.monthly_amortized_ops_cny,
                        }));
                      }}
                      className="w-full rounded-md border border-blue-200 bg-blue-50/40 px-2.5 py-1.5 font-mono text-xs font-bold text-slate-950 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <span className="block text-[10px] text-slate-500">
                      = {fmtCny(nodePriceCny)} / {sku.cards_per_node}卡
                      {unitLabel}
                    </span>
                  </div>

                  {/* 单卡采购参考价（元/卡） */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      折合单卡采购价（元/卡）
                    </label>
                    <input
                      id={`hw-unit-price-${sku.chip_id}`}
                      type="number"
                      min={5000}
                      max={2000000}
                      step={5000}
                      value={sku.unit_price_est_cny}
                      onChange={(e) => {
                        const unit = Number(e.target.value);
                        if (!Number.isFinite(unit) || unit <= 0) return;
                        updateSku(sku.chip_id, (s) => ({
                          ...s,
                          unit_price_est_cny: Math.round(unit),
                          monthly_amortized_ops_cny: autoSyncMonthlyTco
                            ? calcRecommendedMonthlyTco(
                                Math.round(unit),
                                depreciationMonths,
                                opsOverheadPct,
                              )
                            : s.monthly_amortized_ops_cny,
                        }));
                      }}
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <span className="block text-[10px] text-slate-500">
                      与整{unitLabel === "整柜" ? "柜" : "机"}采购价双向联动
                    </span>
                  </div>

                  {/* 单卡月摊销 TCO（元/卡·月） */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      单卡月均 TCO（元/卡·月）
                    </label>
                    <input
                      id={`hw-monthly-tco-${sku.chip_id}`}
                      type="number"
                      min={200}
                      max={100000}
                      step={100}
                      value={sku.monthly_amortized_ops_cny}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val) || val <= 0) return;
                        updateSku(sku.chip_id, (s) => ({
                          ...s,
                          monthly_amortized_ops_cny: Math.round(val),
                        }));
                      }}
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <span className="block text-[10px] text-slate-500">
                      单{unitLabel}月均 {fmtCny(nodeMonthlyTcoCny)}/{unitLabel}·月
                    </span>
                  </div>

                  {/* 整机每节点卡数（最小起步卡数） */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      单{unitLabel}卡数（起步卡数）
                    </label>
                    <input
                      id={`hw-cards-per-node-${sku.chip_id}`}
                      type="number"
                      min={8}
                      max={128}
                      step={8}
                      value={sku.cards_per_node}
                      onChange={(e) => {
                        const cards = Math.max(
                          8,
                          Math.round(Number(e.target.value) || 8),
                        );
                        updateSku(sku.chip_id, (s) => ({
                          ...s,
                          cards_per_node: cards,
                        }));
                      }}
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <span className="block text-[10px] text-slate-500">
                      单{unitLabel}总显存{" "}
                      {(sku.vram_gb * sku.cards_per_node).toLocaleString()} GB
                    </span>
                  </div>

                  {/* 单卡 70B 等效吞吐 */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      70B 等效基准吞吐（tok/s）
                    </label>
                    <input
                      type="number"
                      min={5}
                      max={500}
                      step={1}
                      value={sku.base_tokens_per_sec_70b_equiv}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isFinite(val) || val <= 0) return;
                        updateSku(sku.chip_id, (s) => ({
                          ...s,
                          base_tokens_per_sec_70b_equiv: val,
                        }));
                      }}
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <span className="block text-[10px] text-slate-500">
                      显存带宽 {sku.mem_bandwidth_tbps} TB/s
                    </span>
                  </div>

                  {/* 显存/功耗（昇腾 5 锁定 SKU 仅改功耗，NVIDIA 与自定义可改显存与介质） */}
                  <div className="space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-700">
                      {isBuiltIn ? "单卡功耗 TDP（W）" : "单卡显存（GB）/ 介质"}
                    </label>
                    {isBuiltIn ? (
                      <>
                        <input
                          type="number"
                          min={100}
                          max={2000}
                          step={10}
                          value={sku.tdp_w}
                          onChange={(e) => {
                            const val = Math.round(Number(e.target.value));
                            if (!Number.isFinite(val) || val <= 0) return;
                            updateSku(sku.chip_id, (s) => ({
                              ...s,
                              tdp_w: val,
                            }));
                          }}
                          className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none"
                        />
                        <span className="block text-[10px] text-slate-500">
                          单{unitLabel}约{" "}
                          {((sku.tdp_w * sku.cards_per_node) / 1000).toFixed(1)}{" "}
                          kW
                        </span>
                      </>
                    ) : (
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={16}
                          max={512}
                          step={8}
                          value={sku.vram_gb}
                          onChange={(e) => {
                            const val = Math.round(Number(e.target.value));
                            if (!Number.isFinite(val) || val <= 0) return;
                            updateSku(sku.chip_id, (s) => ({
                              ...s,
                              vram_gb: val,
                            }));
                          }}
                          className="w-20 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-xs font-semibold text-slate-900"
                        />
                        <select
                          value={sku.memory_type}
                          onChange={(e) =>
                            updateSku(sku.chip_id, (s) => ({
                              ...s,
                              memory_type: e.target.value as "HBM" | "DDR5",
                            }))
                          }
                          className="flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs font-semibold text-slate-900"
                        >
                          <option value="HBM">HBM</option>
                          <option value="DDR5">DDR5</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>

                {/* 可展开：各精度稠密算力 / 带宽 / 通信效率 / 1:1 PD 增益 / 分布式 KV 上限 / 机型备注 */}
                {isExpanded && (
                  <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        单卡 FP16 稠密算力（TFLOPS）
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={20000}
                        step={10}
                        value={sku.fp16_tflops}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isFinite(val) || val <= 0) return;
                          updateSku(sku.chip_id, (s) => ({
                            ...s,
                            fp16_tflops: val,
                          }));
                        }}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        单卡 FP8 稠密算力（留空=不支持）
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={50000}
                        step={50}
                        placeholder="不支持"
                        value={sku.fp8_tflops ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const val = raw === "" ? null : Number(raw);
                          if (val !== null && (!Number.isFinite(val) || val <= 0)) {
                            return;
                          }
                          updateSku(sku.chip_id, (s) => ({
                            ...s,
                            fp8_tflops: val,
                          }));
                        }}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        单卡 INT8 稠密算力（TOPS）
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={50000}
                        step={20}
                        placeholder="未填"
                        value={sku.int8_tops ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const val = raw === "" ? null : Number(raw);
                          if (val !== null && (!Number.isFinite(val) || val <= 0)) {
                            return;
                          }
                          updateSku(sku.chip_id, (s) => ({
                            ...s,
                            int8_tops: val,
                          }));
                        }}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        单卡 FP4/MXFP4 稠密算力（TFLOPS）
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={50000}
                        step={100}
                        placeholder="不支持"
                        value={sku.fp4_tflops ?? ""}
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          const val = raw === "" ? null : Number(raw);
                          if (val !== null && (!Number.isFinite(val) || val <= 0)) {
                            return;
                          }
                          updateSku(sku.chip_id, (s) => ({
                            ...s,
                            fp4_tflops: val,
                          }));
                        }}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        单卡显存带宽（TB/s）
                      </label>
                      <input
                        type="number"
                        min={0.2}
                        max={20}
                        step={0.1}
                        value={sku.mem_bandwidth_tbps}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isFinite(val) || val <= 0) return;
                          updateSku(sku.chip_id, (s) => ({
                            ...s,
                            mem_bandwidth_tbps: val,
                          }));
                        }}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>

                    {sku.comm_efficiency_factor.standard_8card !== null && (
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-600">
                          普通 8 卡通信效率系数
                        </label>
                        <input
                          type="number"
                          min={0.3}
                          max={1.0}
                          step={0.01}
                          value={sku.comm_efficiency_factor.standard_8card}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isFinite(val) || val <= 0 || val > 1) return;
                            updateSku(sku.chip_id, (s) => ({
                              ...s,
                              comm_efficiency_factor: {
                                ...s.comm_efficiency_factor,
                                standard_8card: val,
                              },
                            }));
                          }}
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                        />
                      </div>
                    )}

                    {sku.comm_efficiency_factor.superpod_liquid !== null && (
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-slate-600">
                          超节点通信效率系数
                        </label>
                        <input
                          type="number"
                          min={0.5}
                          max={1.0}
                          step={0.01}
                          value={sku.comm_efficiency_factor.superpod_liquid}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isFinite(val) || val <= 0 || val > 1) return;
                            updateSku(sku.chip_id, (s) => ({
                              ...s,
                              comm_efficiency_factor: {
                                ...s.comm_efficiency_factor,
                                superpod_liquid: val,
                                superpod_air:
                                  s.comm_efficiency_factor.superpod_air !== null
                                    ? val
                                    : null,
                              },
                            }));
                          }}
                          className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        1:1 PD 分离增益（普通 / 超节点）
                      </label>
                      <div className="flex gap-1.5">
                        {sku.pd_1to1_gain_factor.standard_8card !== null && (
                          <input
                            type="number"
                            min={1.0}
                            max={2.0}
                            step={0.01}
                            value={sku.pd_1to1_gain_factor.standard_8card}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (!Number.isFinite(val) || val < 1) return;
                              updateSku(sku.chip_id, (s) => ({
                                ...s,
                                pd_1to1_gain_factor: {
                                  ...s.pd_1to1_gain_factor,
                                  standard_8card: val,
                                },
                              }));
                            }}
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                          />
                        )}
                        {sku.pd_1to1_gain_factor.superpod_liquid !== null && (
                          <input
                            type="number"
                            min={1.0}
                            max={2.5}
                            step={0.01}
                            value={sku.pd_1to1_gain_factor.superpod_liquid}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              if (!Number.isFinite(val) || val < 1) return;
                              updateSku(sku.chip_id, (s) => ({
                                ...s,
                                pd_1to1_gain_factor: {
                                  ...s.pd_1to1_gain_factor,
                                  superpod_liquid: val,
                                  superpod_air:
                                    s.pd_1to1_gain_factor.superpod_air !== null
                                      ? val
                                      : null,
                                },
                              }));
                            }}
                            className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                          />
                        )}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-600">
                        分布式 KV Cache 增益上限
                      </label>
                      <input
                        type="number"
                        min={1.0}
                        max={2.5}
                        step={0.05}
                        value={sku.dist_kv_gain_cap}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (!Number.isFinite(val) || val < 1 || val > 2.5) return;
                          updateSku(sku.chip_id, (s) => ({
                            ...s,
                            dist_kv_gain_cap: val,
                          }));
                        }}
                        className="w-full rounded border border-slate-200 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1 sm:col-span-2 lg:col-span-4">
                      <label className="text-[11px] font-medium text-slate-600">
                        机型定位与采购备注
                      </label>
                      <input
                        type="text"
                        value={sku.positioning}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (!val.trim()) return;
                          updateSku(sku.chip_id, (s) => ({
                            ...s,
                            positioning: val,
                          }));
                        }}
                        className="w-full rounded border border-slate-200 bg-white px-2.5 py-1 text-xs"
                      />
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
