import { AlertTriangle, Cpu, Gauge, Info, Layers, Settings2, Zap } from "lucide-react";
import type { AscendSizingResult } from "@/engine";

export interface AscendComputePanelProps {
  sizing: AscendSizingResult;
  modelName: string;
  onEditHardware?: () => void;
  onDisablePd?: () => void;
}

function fmtCny(n: number): string {
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
}

export function AscendComputePanel({
  sizing,
  modelName,
  onEditHardware,
  onDisablePd,
}: AscendComputePanelProps) {
  const isHetero950 = sizing.pd_mode === "heterogeneous_1to1_950";

  return (
    <section
      id="ascend-compute-panel"
      className="print-break-avoid space-y-4 rounded-xl border border-emerald-200/80 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <Cpu className="h-4 w-4 text-emerald-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            国产化昇腾算力配型与加速增益白盒拆解
          </h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="rounded bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">
            {modelName}
          </span>
          <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
            量化精度：{sizing.quantization}（×{sizing.quant_byte_factor}）
          </span>
          {onEditHardware && (
            <button
              type="button"
              onClick={onEditHardware}
              className="no-print inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-medium text-blue-700 transition-colors hover:bg-blue-100"
            >
              <Settings2 className="h-3 w-3" />
              调整机器报价
            </button>
          )}
        </div>
      </div>

      {/* 小流量开启 PD 分离主动省钱警告（GEMINI.md 2.2 铁律） */}
      {sizing.pd_small_traffic_warning && (
        <div
          id="pd-small-traffic-warning"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div>
              <span className="font-semibold">PD 分离成本提示：</span>
              {sizing.pd_small_traffic_warning}（当前 1:1 分离配置为 Prefill{" "}
              {sizing.prefill_cards} 卡 + Decode {sizing.decode_cards} 卡，起步整机台数翻倍）。
            </div>
          </div>
          {onDisablePd && (
            <button
              id="disable-pd-quick-btn"
              type="button"
              onClick={onDisablePd}
              className="no-print shrink-0 rounded-md border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
            >
              一键关闭 PD 改单机混部
            </button>
          )}
        </div>
      )}

      {/* 形态回退提示（例如无液冷约束自动切至风冷超节点 Atlas 850E） */}
      {sizing.form_factor_fallback_note && (
        <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
          <span>{sizing.form_factor_fallback_note}</span>
        </div>
      )}

      {/* 核心芯片、卡数、形态与显存 4 格指标 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-100 bg-slate-50/80 p-3">
          <div className="text-[11px] text-slate-500">推荐昇腾 SKU 与介质</div>
          <div
            id="ascend-sku-label"
            className="mt-1 text-sm font-bold text-slate-950"
          >
            {isHetero950 && sizing.partner_sku
              ? "950PR (84GB DDR5) + 950DT (96GB HBM)"
              : sizing.primary_sku.display_name}
          </div>
          <div className="mt-0.5 text-[11px] text-emerald-700">
            {isHetero950
              ? "异构 1:1 黄金配比（Prefill+Decode）"
              : `${sizing.primary_sku.vram_gb}GB ${sizing.primary_sku.memory_type} · ${sizing.primary_sku.interconnect_type}`}
          </div>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/80 p-3">
          <div className="text-[11px] text-slate-500">整机规模（最小 {sizing.primary_sku.cards_per_node} 卡起步）</div>
          <div
            id="ascend-card-count"
            className="mt-1 text-lg font-bold tabular-nums text-slate-950"
          >
            {sizing.recommended_nodes} 台整机（{sizing.recommended_cards} 卡）
          </div>
          <div className="mt-0.5 text-[11px] text-slate-600">
            {sizing.pd_ratio_label}
          </div>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/80 p-3">
          <div className="text-[11px] text-slate-500">预估最低显存需求</div>
          <div
            id="ascend-vram-est"
            className="mt-1 text-lg font-bold tabular-nums text-slate-950"
          >
            {sizing.estimated_min_vram_gb} GB
          </div>
          <div className="mt-0.5 text-[11px] tabular-nums text-slate-600">
            权重 {sizing.model_weights_vram_gb}G + KV {sizing.kv_cache_vram_gb}G
            {sizing.kv_cache_hbm_savings_gb > 0
              ? `（省 ${sizing.kv_cache_hbm_savings_gb}G）`
              : ""}
          </div>
        </div>

        <div className="rounded-lg border border-blue-100 bg-blue-50/50 p-3">
          <div className="text-[11px] text-blue-700">硬件采购总价 (CapEx) 与月 TCO</div>
          <div
            id="ascend-capex-total"
            className="mt-1 text-lg font-bold tabular-nums text-blue-950"
          >
            ¥{(sizing.hardware_capex_est_cny / 10000).toFixed(1)} 万
          </div>
          <div
            id="ascend-monthly-tco"
            className="mt-0.5 text-[11px] tabular-nums text-slate-600"
          >
            分摊月 TCO {fmtCny(sizing.monthly_tco_cny)}/月（{fmtCny(sizing.hardware_capex_est_cny)}）
          </div>
        </div>
      </div>

      {/* 加速增益公式与贡献比例拆解（PRD 7.2 #7 核心验收项） */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="space-y-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
            <span className="inline-flex items-center gap-1.5">
              <Gauge className="h-3.5 w-3.5 text-primary" />
              有效吞吐增益拆解
            </span>
            <span
              id="ascend-cluster-tps"
              className="font-bold tabular-nums text-primary"
            >
              集群有效吞吐 {sizing.cluster_effective_tps.toFixed(0)} tok/s
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center text-[11px] tabular-nums">
            <div className="rounded-md bg-white p-2 ring-1 ring-slate-200/70">
              <div className="text-slate-500">形态通信效率</div>
              <div className="mt-0.5 text-sm font-bold text-slate-900">
                {sizing.comm_efficiency_factor}×
              </div>
              <div className="text-[10px] text-slate-500">
                有效率 {sizing.gain_contributions.comm_efficiency_pct}%
              </div>
            </div>

            <div className="rounded-md bg-white p-2 ring-1 ring-slate-200/70">
              <div className="text-slate-500">1:1 PD 分离增益</div>
              <div className="mt-0.5 text-sm font-bold text-indigo-700">
                {sizing.pd_gain_factor}×
              </div>
              <div className="text-[10px] text-indigo-600">
                +{sizing.gain_contributions.pd_1to1_pct}% 吞吐
              </div>
            </div>

            <div className="rounded-md bg-white p-2 ring-1 ring-slate-200/70">
              <div className="text-slate-500">分布式 KV 增益</div>
              <div className="mt-0.5 text-sm font-bold text-emerald-700">
                {sizing.dist_kv_gain_factor}×
              </div>
              <div className="text-[10px] text-emerald-600">
                +{sizing.gain_contributions.dist_kv_pct}% 吞吐
              </div>
            </div>
          </div>

          <div className="text-[11px] tabular-nums text-slate-600">
            公式：{sizing.single_card_base_tps} tok/s（单卡基准）×{" "}
            {sizing.recommended_cards} 卡 × {sizing.comm_efficiency_factor} ×{" "}
            {sizing.pd_gain_factor} × {sizing.dist_kv_gain_factor} ={" "}
            <strong>{sizing.cluster_effective_tps.toFixed(0)} tok/s</strong>
          </div>
        </div>

        <div className="space-y-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-3.5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-800">
            <span className="inline-flex items-center gap-1.5">
              <Zap className="h-3.5 w-3.5 text-amber-600" />
              分布式 KV Cache 首字延迟（TTFT）削减
            </span>
            <span
              id="ascend-optimized-ttft"
              className="font-bold tabular-nums text-emerald-700"
            >
              {sizing.optimized_ttft_ms}ms
              {sizing.ttft_reduction_pct > 0
                ? `（↓${sizing.ttft_reduction_pct.toFixed(1)}%）`
                : "（未启用削减）"}
            </span>
          </div>

          <div className="space-y-1.5 text-[11px] text-slate-600">
            <div className="flex justify-between tabular-nums">
              <span>原始 TTFT：{sizing.raw_ttft_ms}ms</span>
              <span>
                场景前缀命中率：{Math.round(sizing.prefix_cache_hit_rate * 100)}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full bg-emerald-600 transition-all"
                style={{
                  width: `${Math.max(12, Math.round((sizing.optimized_ttft_ms / Math.max(1, sizing.raw_ttft_ms)) * 100))}%`,
                }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-2.5 py-1.5 text-[11px] tabular-nums ring-1 ring-slate-200/70">
              <span>
                预估单字 TPOT：
                <strong className="text-slate-900">
                  {sizing.estimated_tpot_ms.toFixed(1)}ms/tok
                </strong>
              </span>
              <span>
                预估总耗时 TTOT：
                <strong className="text-slate-900">
                  {(sizing.estimated_ttot_ms / 1000).toFixed(1)}s
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] text-slate-500">
              <Layers className="h-3 w-3 shrink-0" />
              部署形态：{sizing.form_factor_label}
            </div>
          </div>
        </div>
      </div>

      <p className="text-[11px] text-slate-500">
        估算口径声明：{sizing.estimation_disclaimer}
      </p>
    </section>
  );
}
