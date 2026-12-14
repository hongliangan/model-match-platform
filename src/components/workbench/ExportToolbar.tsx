import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Code, Copy, Download, FileText, Printer, X } from "lucide-react";
import type { ValidatedRegistries } from "@/schemas";
import type { MultiWorkloadSummary } from "@/engine";
import {
  buildMarkdownProposal,
  buildRoutingPolicyJson,
  triggerFileDownload,
} from "@/lib/export";
import { Button } from "@/components/ui/button";

export interface ExportToolbarProps {
  summary: MultiWorkloadSummary;
  registries: ValidatedRegistries;
}

export function ExportToolbar({ summary, registries }: ExportToolbarProps) {
  const [showJsonModal, setShowJsonModal] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!showJsonModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowJsonModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showJsonModal]);

  const handleExportMarkdown = () => {
    const md = buildMarkdownProposal(summary, registries);
    triggerFileDownload(
      md,
      `混合大模型与算力配置建议书_${new Date().toISOString().slice(0, 10)}.md`,
      "text/markdown;charset=utf-8",
    );
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const routingJsonText = JSON.stringify(
    buildRoutingPolicyJson(summary),
    null,
    2,
  );

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(routingJsonText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      triggerFileDownload(
        routingJsonText,
        "ai_gateway_routing_policy.json",
        "application/json;charset=utf-8",
      );
    }
  };

  const handleDownloadJson = () => {
    triggerFileDownload(
      routingJsonText,
      `ai_gateway_routing_policy_${new Date().toISOString().slice(0, 10)}.json`,
      "application/json;charset=utf-8",
    );
  };

  return (
    <>
      <div className="no-print flex flex-wrap items-center gap-2">
        <Button
          id="export-markdown-btn"
          type="button"
          variant="outline"
          size="sm"
          onClick={handleExportMarkdown}
        >
          <FileText className="h-3.5 w-3.5" />
          导出 Markdown 建议书
        </Button>

        <Button
          id="export-pdf-btn"
          type="button"
          variant="outline"
          size="sm"
          onClick={handlePrintPdf}
        >
          <Printer className="h-3.5 w-3.5" />
          打印 / PDF 建议书
        </Button>

        <Button
          id="export-routing-json-btn"
          type="button"
          variant="default"
          size="sm"
          onClick={() => setShowJsonModal(true)}
        >
          <Code className="h-3.5 w-3.5" />
          路由策略 JSON
        </Button>
      </div>

      {showJsonModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            id="routing-json-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="routing-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowJsonModal(false);
            }}
            className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
          >
            <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
                <div>
                  <h3
                    id="routing-modal-title"
                    className="text-sm font-semibold text-slate-900"
                  >
                    AI 网关路由策略 JSON 草案（供研发直接对接）
                  </h3>
                  <p className="text-xs text-slate-500">
                    含主推路由、峰值溢出规则、跨厂商超时容灾与涉密分流策略
                  </p>
                </div>
                <button
                  id="close-routing-modal-btn"
                  type="button"
                  aria-label="关闭弹窗"
                  onClick={() => setShowJsonModal(false)}
                  className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <pre className="flex-1 overflow-auto bg-slate-950 p-4 text-xs leading-relaxed text-slate-100">
                <code>{routingJsonText}</code>
              </pre>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
                <Button
                  id="copy-routing-json-btn"
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleCopyJson}
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      已复制 JSON
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      一键复制 JSON
                    </>
                  )}
                </Button>
                <Button
                  id="download-routing-json-btn"
                  type="button"
                  size="sm"
                  onClick={handleDownloadJson}
                >
                  <Download className="h-3.5 w-3.5" />
                  下载 .json 文件
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
