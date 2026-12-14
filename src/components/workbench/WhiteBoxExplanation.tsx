import {
  Ban,
  CheckCircle2,
  FlaskConical,
  GitFork,
  Trophy,
} from "lucide-react";
import type { ThreeStageExplanation } from "@/engine";

export interface WhiteBoxExplanationProps {
  explanation: ThreeStageExplanation;
}

export function WhiteBoxExplanation({ explanation }: WhiteBoxExplanationProps) {
  return (
    <div className="space-y-4">
      {/* 三段式白盒决策解释 */}
      <section
        id="whitebox-explanation-section"
        className="print-break-avoid space-y-5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            三段式白盒决策解释（可直接用于客户汇报与立项评审）
          </h3>
        </div>

        {/* 第一段：为什么选它 */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Trophy className="h-4 w-4 text-amber-600" />
            一、为什么选它（胜出原因与核心维度排名）
          </div>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700">
            {explanation.why_chosen.bullets.map((bullet, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>{bullet}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* 第二段：为什么淘汰其他热门模型 */}
        <div className="space-y-2.5 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <Ban className="h-4 w-4 text-rose-600" />
            二、为什么淘汰其他热门模型（淘汰归因表）
          </div>
          {explanation.why_rejected.length === 0 ? (
            <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
              当前约束较为宽松，全部 15 个模型均进入量化打分池，未触发硬约束一票否决。
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] text-slate-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">被淘汰热门模型</th>
                    <th className="px-3 py-2 font-semibold">厂商</th>
                    <th className="px-3 py-2 font-semibold">触发硬红线原因</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {explanation.why_rejected.map((item) => (
                    <tr key={item.model_id} className="bg-white">
                      <td className="px-3 py-2 font-medium text-slate-900">
                        {item.display_name}
                      </td>
                      <td className="px-3 py-2 text-slate-600">
                        {item.provider}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {item.reasons.map((reason, idx) => (
                            <span
                              key={idx}
                              className="inline-block rounded bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-800"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* 第三段：架构与路由落地建议 */}
        <div className="space-y-2.5 border-t border-slate-100 pt-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <GitFork className="h-4 w-4 text-blue-700" />
            三、架构与流量路由落地建议
          </div>
          <p className="rounded-lg bg-blue-50/60 px-3 py-2 text-xs leading-relaxed text-slate-800">
            {explanation.architecture_and_routing.summary}
          </p>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-700">
            {explanation.architecture_and_routing.routing_steps.map(
              (step, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-white">
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ),
            )}
          </ul>
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            {explanation.architecture_and_routing.failover_plan}
          </div>
          {explanation.architecture_and_routing.cascade_suggestion && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-950">
              {explanation.architecture_and_routing.cascade_suggestion}
            </div>
          )}
        </div>
      </section>

      {/* B4：小样本 95% 实测降级指引卡片 */}
      <section
        id="small-sample-validation-card"
        className="print-break-avoid rounded-xl border border-slate-200 bg-slate-900 p-5 text-slate-100 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-white">
              小样本实测降级闭环指引（95% 通过率铁律）
            </h3>
          </div>
          <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
            {explanation.small_sample_validation.sample_size}
          </span>
        </div>

        <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-300">
          {explanation.small_sample_validation.steps.map((step, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-0.5 font-mono text-emerald-400">
                0{idx + 1}.
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
