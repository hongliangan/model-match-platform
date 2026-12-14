import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { BarChart3, Radar as RadarIcon } from "lucide-react";
import {
  CAPABILITY_DIMENSIONS,
  CAPABILITY_DIMENSION_LABELS,
} from "@/schemas";
import type { DecisionResult } from "@/engine";

export interface ChartsSectionProps {
  result: DecisionResult;
}

export function ChartsSection({ result }: ChartsSectionProps) {
  if (!result.primary || !result.deployment) return null;

  const primary = result.primary;
  const alt1 = result.pareto_alternatives[0]?.candidate ?? null;
  const dep = result.deployment;

  // 1. 6 维能力雷达图数据（缺失维度在雷达图内以 0 占位但旁侧表格明示"暂无公开评测"）
  const radarData = CAPABILITY_DIMENSIONS.map((dim) => ({
    dimension: CAPABILITY_DIMENSION_LABELS[dim],
    primary: primary.model.benchmarks[dim] ?? 0,
    primaryMissing: primary.model.benchmarks[dim] === null,
    alt: alt1 ? (alt1.model.benchmarks[dim] ?? 0) : undefined,
    weightPct: Math.round(result.workload.capability_weights[dim] * 100),
    effectiveWeightPct: Math.round(primary.effective_weights[dim] * 100),
    rawPrimary: primary.model.benchmarks[dim],
  }));

  // 2. 部署形态月度成本对比柱状图数据
  const costBarData = [
    {
      mode: "pure_private",
      name: "纯私有化",
      cost: dep.cost_comparison.pure_private_cny ?? 0,
      available: dep.cost_comparison.pure_private_cny !== null,
      isSelected: dep.mode === "pure_private",
    },
    {
      mode: "hybrid_elastic",
      name: "混合弹性",
      cost: dep.cost_comparison.hybrid_elastic_cny ?? 0,
      available: dep.cost_comparison.hybrid_elastic_cny !== null,
      isSelected: dep.mode === "hybrid_elastic",
    },
    {
      mode: "pure_maas",
      name: "纯外部 MaaS",
      cost: dep.cost_comparison.pure_maas_cny ?? 0,
      available: dep.cost_comparison.pure_maas_cny !== null,
      isSelected: dep.mode === "pure_maas",
    },
  ];

  return (
    <section className="print-break-avoid grid grid-cols-1 gap-4 xl:grid-cols-2">
      {/* 6 维能力雷达图 + 空值权重重分配明示 */}
      <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <RadarIcon className="h-4 w-4 text-primary" />
            6 维能力雷达与空值重分配明细
          </h3>
          <span className="text-[11px] text-slate-500">0–100 标准分</span>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <RadarChart data={radarData} outerRadius="72%">
              <PolarGrid stroke="#e2e8f0" />
              <PolarAngleAxis
                dataKey="dimension"
                tick={{ fontSize: 11, fill: "#334155" }}
              />
              <PolarRadiusAxis
                angle={30}
                domain={[0, 100]}
                tick={{ fontSize: 10, fill: "#94a3b8" }}
              />
              <Radar
                name={primary.model.display_name}
                dataKey="primary"
                stroke="#0f294d"
                fill="#1d4ed8"
                fillOpacity={0.22}
                strokeWidth={2}
              />
              {alt1 && (
                <Radar
                  name={alt1.model.display_name}
                  dataKey="alt"
                  stroke="#059669"
                  fill="#10b981"
                  fillOpacity={0.12}
                  strokeWidth={1.75}
                />
              )}
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Tooltip
                formatter={(value, name) => {
                  const num = typeof value === "number" ? value : Number(value ?? 0);
                  return [
                    num === 0 ? "暂无公开评测" : `${num} 分`,
                    String(name ?? ""),
                  ];
                }}
              />
            </RadarChart>
          </ResponsiveContainer>
        </div>

        {/* 空值与有效权重透明表（GEMINI.md 3.2 要求明确展示"暂无公开评测"） */}
        <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-3 text-[11px] sm:grid-cols-3">
          {radarData.map((row) => (
            <div
              key={row.dimension}
              className="rounded-md bg-slate-50 px-2.5 py-1.5"
            >
              <div className="truncate text-slate-500">{row.dimension}</div>
              <div className="mt-0.5 flex items-baseline justify-between gap-1 tabular-nums">
                {row.rawPrimary === null ? (
                  <span className="font-medium text-amber-700">
                    暂无公开评测
                  </span>
                ) : (
                  <span className="font-bold text-slate-900">
                    {row.rawPrimary} 分
                  </span>
                )}
                <span className="text-[10px] text-slate-400">
                  权 {row.effectiveWeightPct}%
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 私有化 / 混合 / MaaS 月度成本对比柱状图 */}
      <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <BarChart3 className="h-4 w-4 text-primary" />
            三种部署形态月度成本对比（估算）
          </h3>
          <span className="text-[11px] text-slate-500">单位：人民币 / 月</span>
        </div>

        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={costBarData}
              margin={{ top: 12, right: 16, left: 8, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 12, fill: "#334155" }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#64748b" }}
                tickFormatter={(v: number) =>
                  v >= 10000 ? `${(v / 10000).toFixed(1)}万` : `${v}`
                }
              />
              <Tooltip
                formatter={(value, _name, item) => {
                  const payload = item?.payload as { available?: boolean } | undefined;
                  if (!payload?.available) {
                    return ["涉密红线禁用 / 无适用候选", "月度成本"];
                  }
                  const num = typeof value === "number" ? value : Number(value ?? 0);
                  return [
                    `¥${Math.round(num).toLocaleString("zh-CN")}/月`,
                    "预估月度成本",
                  ];
                }}
              />
              <Bar dataKey="cost" radius={[6, 6, 0, 0]} maxBarSize={56}>
                {costBarData.map((entry) => (
                  <Cell
                    key={entry.mode}
                    fill={
                      !entry.available
                        ? "#e2e8f0"
                        : entry.isSelected
                          ? "#0f294d"
                          : "#94a3b8"
                    }
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-[11px]">
          {costBarData.map((item) => (
            <div
              key={item.mode}
              className="rounded-md bg-slate-50 px-2.5 py-1.5 text-center"
            >
              <div className="text-slate-500">
                {item.name}
                {item.isSelected && (
                  <span className="ml-1 rounded bg-primary px-1 py-0.5 text-[9px] text-white">
                    推荐
                  </span>
                )}
              </div>
              <div className="mt-0.5 font-bold tabular-nums text-slate-900">
                {item.available
                  ? `¥${Math.round(item.cost).toLocaleString("zh-CN")}`
                  : "涉密/约束禁用"}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
