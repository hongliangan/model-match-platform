import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  Code,
  Copy,
  Cpu,
  Download,
  FileCheck2,
  FileText,
  Layers,
  Printer,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ValidatedRegistries } from "@/schemas";
import type { MultiWorkloadSummary } from "@/engine";
import {
  aggregateAscendProcurement,
  buildMarkdownProposal,
  buildRoutingPolicyJson,
  triggerFileDownload,
} from "@/lib/export";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export interface FullProposalModalProps {
  open: boolean;
  onClose: () => void;
  summary: MultiWorkloadSummary;
  registries: ValidatedRegistries;
}

type ModalTab = "overview" | "markdown" | "routing_json";

function fmtCny(n: number): string {
  return `¥${Math.round(n).toLocaleString("zh-CN")}`;
}

export function FullProposalModal({
  open,
  onClose,
  summary,
  registries,
}: FullProposalModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>("overview");
  const [copiedTarget, setCopiedTarget] = useState<"md" | "json" | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const markdownText = useMemo(
    () => (open ? buildMarkdownProposal(summary, registries) : ""),
    [open, summary, registries],
  );

  const routingJsonText = useMemo(
    () => (open ? JSON.stringify(buildRoutingPolicyJson(summary), null, 2) : ""),
    [open, summary],
  );

  const procurement = useMemo(
    () => (open ? aggregateAscendProcurement(summary) : []),
    [open, summary],
  );

  if (!open || typeof document === "undefined") {
    return null;
  }

  const today = new Date().toISOString().slice(0, 10);

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(markdownText);
      setCopiedTarget("md");
      window.setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      triggerFileDownload(
        markdownText,
        `完整混合大模型与算力配置方案_${today}.md`,
        "text/markdown;charset=utf-8",
      );
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(routingJsonText);
      setCopiedTarget("json");
      window.setTimeout(() => setCopiedTarget(null), 2000);
    } catch {
      triggerFileDownload(
        routingJsonText,
        `ai_gateway_routing_policy_${today}.json`,
        "application/json;charset=utf-8",
      );
    }
  };

  const handleDownloadMarkdown = () => {
    triggerFileDownload(
      markdownText,
      `完整混合大模型与算力配置方案_${today}.md`,
      "text/markdown;charset=utf-8",
    );
  };

  const handleDownloadJson = () => {
    triggerFileDownload(
      routingJsonText,
      `ai_gateway_routing_policy_${today}.json`,
      "application/json;charset=utf-8",
    );
  };

  const handlePrint = () => {
    onClose();
    window.setTimeout(() => window.print(), 120);
  };

  return createPortal(
    <div
      id="full-proposal-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="full-proposal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-xs sm:p-5"
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        {/* 顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-blue-600" />
              <h2
                id="full-proposal-title"
                className="text-base font-bold text-slate-950"
              >
                企业级混合大模型与算力完整配置方案（共 {summary.results.length} 个子环节）
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              自动汇总全项目架构、跨环节月度 TCO 预算、昇腾采购清单、白盒决策依据与 AI 网关多路路由 JSON
            </p>
          </div>

          <button
            id="close-full-proposal-modal-btn"
            type="button"
            aria-label="关闭完整方案弹窗"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 视图切换标签 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-2.5">
          <div className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5">
            {(
              [
                { id: "overview", label: "方案总览与采购清单", icon: Layers },
                { id: "markdown", label: "完整 Markdown 方案书", icon: FileText },
                { id: "routing_json", label: "AI 网关路由 JSON", icon: Code },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`proposal-tab-${tab.id}`}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "bg-white text-slate-950 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          <span className="text-[11px] font-mono text-slate-400">
            快照日期 {registries.modelsRegistry.updated_at} · 耗时{" "}
            {summary.compute_time_ms}ms
          </span>
        </div>

        {/* 主内容区 */}
        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === "overview" && (
            <div className="space-y-5">
              {/* KPI 总览 */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-500">
                    推荐总体架构
                  </div>
                  <div className="mt-1 text-xs font-bold leading-snug text-slate-950">
                    {summary.combined_architecture_label}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    月流量 {summary.total_monthly_millions_tokens.toFixed(1)}M Tokens
                  </div>
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3.5">
                  <div className="text-[11px] font-medium text-blue-700">
                    一次性硬件采购总价 (CapEx)
                  </div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-blue-950">
                    {summary.total_hardware_capex_cny > 0
                      ? `¥${(summary.total_hardware_capex_cny / 10000).toFixed(1)} 万`
                      : "¥0（纯按量 MaaS）"}
                  </div>
                  <div className="text-[11px] text-blue-700/80">
                    {summary.total_hardware_capex_cny > 0
                      ? `${fmtCny(summary.total_hardware_capex_cny)}（整机 8 卡起步）`
                      : "无本地买卡投入"}
                  </div>
                </div>

                <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 p-3.5">
                  <div className="text-[11px] font-medium text-indigo-700">
                    项目月度总预算（分摊 TCO）
                  </div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-indigo-950">
                    {fmtCny(summary.total_monthly_cost_cny)}/月
                  </div>
                  <div className="text-[11px] text-indigo-700/80">
                    区间 {fmtCny(summary.total_monthly_cost_range_cny[0])} –{" "}
                    {fmtCny(summary.total_monthly_cost_range_cny[1])}
                  </div>
                </div>

                <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3.5">
                  <div className="text-[11px] font-medium text-emerald-700">
                    私有化昇腾整机规模
                  </div>
                  <div className="mt-1 text-lg font-bold tabular-nums text-emerald-950">
                    {summary.total_ascend_nodes} 台整机（{summary.total_ascend_cards} 卡）
                  </div>
                  <div className="text-[11px] text-emerald-700/80">
                    {procurement.length > 0
                      ? `涉及 ${procurement.length} 类昇腾商用机型`
                      : "全外部 MaaS，无本地买卡需求"}
                  </div>
                </div>
              </div>

              {/* 全项目子环节配置总表 */}
              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  各子环节模型与部署配置清单
                </h3>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="px-3 py-2.5">环节</th>
                        <th className="px-3 py-2.5">部署形态 / 安全</th>
                        <th className="px-3 py-2.5">主推模型</th>
                        <th className="px-3 py-2.5">互备 / 峰值溢出</th>
                        <th className="px-3 py-2.5">昇腾整机 / 计费</th>
                        <th className="px-3 py-2.5 text-right">采购总价 (CapEx)</th>
                        <th className="px-3 py-2.5 text-right">月成本</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {summary.results.map((res, idx) => {
                        const dep = res.deployment;
                        const primary = res.primary;
                        const privSizing =
                          dep?.primary_private_candidate?.ascend_sizing ??
                          primary?.ascend_sizing ??
                          null;

                        return (
                          <tr
                            key={res.workload.id}
                            className="hover:bg-slate-50/70"
                          >
                            <td className="px-3 py-2.5">
                              <div className="font-semibold text-slate-900">
                                #{idx + 1} {res.workload.name}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                月 {res.traffic.monthly_millions_tokens.toFixed(1)}M
                                Tokens · {res.traffic.estimated_peak_concurrency} 并发
                              </div>
                            </td>

                            <td className="px-3 py-2.5">
                              {dep ? (
                                <div className="space-y-1">
                                  <Badge variant="secondary" className="text-[10px]">
                                    {dep.mode_label}
                                  </Badge>
                                  {res.workload.constraints
                                    .strict_data_residency && (
                                    <div className="text-[10px] font-medium text-emerald-700">
                                      涉密严格不出域
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <Badge variant="destructive" className="text-[10px]">
                                  无合格模型
                                </Badge>
                              )}
                            </td>

                            <td className="px-3 py-2.5">
                              {primary ? (
                                <div>
                                  <div className="font-semibold text-slate-900">
                                    {primary.model.display_name}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    综合 {primary.final_score.toFixed(1)} · 能力{" "}
                                    {primary.capability_score.toFixed(1)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>

                            <td className="px-3 py-2.5 text-[11px] text-slate-600">
                              {dep?.overflow_maas_candidate ? (
                                <div>
                                  溢出：
                                  {dep.overflow_maas_candidate.model.display_name}
                                </div>
                              ) : null}
                              {dep?.failover_candidate ? (
                                <div>
                                  主备：{dep.failover_candidate.model.display_name}
                                </div>
                              ) : (
                                !dep?.overflow_maas_candidate && (
                                  <span className="text-slate-400">单路部署</span>
                                )
                              )}
                            </td>

                            <td className="px-3 py-2.5 text-[11px]">
                              {dep && dep.mode !== "pure_maas" && privSizing ? (
                                <div>
                                  <div className="font-medium text-slate-900">
                                    {privSizing.partner_sku
                                      ? `${privSizing.partner_sku.display_name} + ${privSizing.primary_sku.display_name}`
                                      : privSizing.primary_sku.display_name}
                                  </div>
                                  <div className="text-slate-500">
                                    {privSizing.recommended_nodes} 台整机（
                                    {privSizing.recommended_cards} 卡）
                                  </div>
                                </div>
                              ) : (
                                <span className="text-indigo-700">
                                  外部 MaaS 按 Token 计费
                                </span>
                              )}
                            </td>

                            <td className="px-3 py-2.5 text-right font-mono font-semibold text-blue-800">
                              {dep && dep.mode !== "pure_maas" && privSizing
                                ? `¥${(privSizing.hardware_capex_est_cny / 10000).toFixed(1)} 万`
                                : "¥0"}
                            </td>

                            <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-950">
                              {dep
                                ? `${fmtCny(dep.estimated_monthly_cost_cny)}/月`
                                : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 昇腾采购汇总表 */}
              {procurement.length > 0 && (
                <div className="space-y-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Cpu className="h-4 w-4 text-emerald-600" />
                    昇腾国产化硬件采购汇总清单（整机 8 卡起步 · 跨子环节聚合）
                  </h3>
                  <div className="overflow-x-auto rounded-lg border border-emerald-200/80 bg-emerald-50/20">
                    <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-emerald-200/70 bg-emerald-50/60 text-[11px] font-semibold text-emerald-900">
                          <th className="px-3 py-2">芯片型号</th>
                          <th className="px-3 py-2">显存与介质</th>
                          <th className="px-3 py-2">整机台数</th>
                          <th className="px-3 py-2">汇总卡数</th>
                          <th className="px-3 py-2 text-right">单台整机参考价</th>
                          <th className="px-3 py-2 text-right">采购总价 (CapEx)</th>
                          <th className="px-3 py-2">服务业务环节</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-emerald-100">
                        {procurement.map((item) => (
                          <tr key={item.chip_id}>
                            <td className="px-3 py-2 font-semibold text-slate-900">
                              {item.display_name}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-700">
                              {item.vram_gb}GB {item.memory_type}
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                              {item.total_nodes} 台（{item.cards_per_node}卡/台）
                            </td>
                            <td className="px-3 py-2 font-mono font-bold text-emerald-800">
                              {item.total_cards} 卡
                            </td>
                            <td className="px-3 py-2 text-right font-mono text-slate-700">
                              ¥{(item.node_price_est_cny / 10000).toFixed(1)} 万/台
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-blue-900">
                              {fmtCny(item.total_capex_cny)}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {item.workloads.join("、")}
                            </td>
                          </tr>
                        ))}
                        <tr className="border-t-2 border-emerald-200 bg-emerald-50/80 font-bold text-slate-950">
                          <td className="px-3 py-2">合计</td>
                          <td className="px-3 py-2">—</td>
                          <td className="px-3 py-2 font-mono">
                            {summary.total_ascend_nodes} 台整机
                          </td>
                          <td className="px-3 py-2 font-mono text-emerald-900">
                            {summary.total_ascend_cards} 卡
                          </td>
                          <td className="px-3 py-2 text-right">—</td>
                          <td className="px-3 py-2 text-right font-mono text-blue-950">
                            {fmtCny(summary.total_hardware_capex_cny)}（¥
                            {(summary.total_hardware_capex_cny / 10000).toFixed(1)} 万）
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            含形态系数折算
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeTab === "markdown" && (
            <pre className="max-h-[58vh] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs leading-relaxed whitespace-pre-wrap text-slate-100">
              <code>{markdownText}</code>
            </pre>
          )}

          {activeTab === "routing_json" && (
            <pre className="max-h-[58vh] overflow-auto rounded-lg border border-slate-200 bg-slate-950 p-4 text-xs leading-relaxed text-slate-100">
              <code>{routingJsonText}</code>
            </pre>
          )}
        </div>

        {/* 底部一键交付操作栏 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <span className="text-[11px] text-slate-500">
            提示：完整方案书自动包含全部 {summary.results.length} 个子环节的选型、算力、淘汰归因与 95% 小样本实测指引
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="modal-copy-md-btn"
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyMarkdown}
            >
              {copiedTarget === "md" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  已复制 Markdown
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  复制完整 Markdown
                </>
              )}
            </Button>

            <Button
              id="modal-copy-json-btn"
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyJson}
            >
              {copiedTarget === "json" ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  已复制 JSON
                </>
              ) : (
                <>
                  <Code className="h-3.5 w-3.5" />
                  复制路由 JSON
                </>
              )}
            </Button>

            <Button
              id="modal-download-json-btn"
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadJson}
            >
              <Download className="h-3.5 w-3.5" />
              下载 .json
            </Button>

            <Button
              id="modal-print-pdf-btn"
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrint}
            >
              <Printer className="h-3.5 w-3.5" />
              打印 / PDF
            </Button>

            <Button
              id="modal-download-md-btn"
              type="button"
              size="sm"
              onClick={handleDownloadMarkdown}
            >
              <Download className="h-3.5 w-3.5" />
              下载完整方案书 (.md)
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
