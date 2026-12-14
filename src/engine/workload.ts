import type { ScenarioPreset, ScenariosPresets } from "@/schemas";
import type { TranslatedTraffic, WorkloadConfig } from "./types";

const DAYS_PER_MONTH = 30;

/**
 * 根据场景预设构造可编辑的默认工作负载配置。
 */
export function createWorkloadFromScenario(
  scenario: ScenarioPreset,
  id = `wl_${scenario.scenario_id}`,
): WorkloadConfig {
  return {
    id,
    name: scenario.name,
    scenario_id: scenario.scenario_id,
    converter_id: scenario.converter_id,
    business_volume: scenario.default_volume,
    volume_uncertain: false,
    alpha: scenario.default_alpha,
    core_dimension_redline: scenario.core_dimension_redline,
    capability_weights: { ...scenario.capability_weights },
    constraints: { ...scenario.default_constraints },
    traffic: { ...scenario.traffic_profile },
    ascend: { ...scenario.ascend_defaults },
  };
}

/**
 * 业务语言翻译器：将直观业务量（合同份数/客服人次/研发人数等）换算为 Token、QPS 与并发需求。
 * 当用户勾选"暂不清楚"时，自动套用保守中位值并留痕估算口径。
 */
export function translateBusinessWorkload(
  workload: WorkloadConfig,
  presets: ScenariosPresets,
): TranslatedTraffic {
  const scenario = presets.scenarios.find(
    (s) => s.scenario_id === workload.scenario_id,
  );
  const converter = presets.business_converters.find(
    (c) => c.converter_id === workload.converter_id,
  );

  const conservative = presets.conservative_defaults;
  const estimationNotes: string[] = [];

  const rawVolume = Number.isFinite(workload.business_volume)
    ? Math.max(1, workload.business_volume)
    : 1;

  const effectiveVolume = workload.volume_uncertain
    ? (scenario?.fallback_volume ?? Math.max(1, rawVolume))
    : rawVolume;

  const effectivePeakToValley = workload.volume_uncertain
    ? conservative.peak_to_valley_ratio
    : Math.max(1, workload.traffic.peak_to_valley_ratio);

  const effectiveActiveHours = workload.volume_uncertain
    ? conservative.active_hours_per_day
    : Math.min(24, Math.max(1, workload.traffic.active_hours_per_day));

const formatInt = (n: number) =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  if (workload.volume_uncertain) {
    estimationNotes.push(
      `业务量已套用行业保守中位值（${formatInt(effectiveVolume)} ${scenario?.business_unit_short ?? "单位"}），默认峰谷比 ${effectivePeakToValley}:1`,
    );
  }

  const inputPerUnit = converter?.input_tokens_per_unit ?? 3000;
  const outputPerUnit = converter?.output_tokens_per_unit ?? 600;
  const callsPerUnit = converter?.calls_per_unit ?? 1;

  if (converter) {
    estimationNotes.push(
      `按「${converter.label}」换算：单次约 ${formatInt(inputPerUnit)} 输入 + ${formatInt(outputPerUnit)} 输出 Tokens（输入:输出 ${converter.typical_io_ratio_label}）`,
    );
  } else {
    estimationNotes.push(
      `按默认保守换算口径（输入:输出 ${conservative.input_output_ratio}:1）估算`,
    );
  }

  const dailyInputTokens = effectiveVolume * inputPerUnit;
  const dailyOutputTokens = effectiveVolume * outputPerUnit;
  const dailyTotalTokens = dailyInputTokens + dailyOutputTokens;

  const monthlyInputTokens = dailyInputTokens * DAYS_PER_MONTH;
  const monthlyOutputTokens = dailyOutputTokens * DAYS_PER_MONTH;
  const monthlyTotalTokens = dailyTotalTokens * DAYS_PER_MONTH;
  const monthlyMillionsTokens = monthlyTotalTokens / 1_000_000;

  const avgInputTokensPerCall = inputPerUnit / Math.max(1, callsPerUnit);
  const avgOutputTokensPerCall = outputPerUnit / Math.max(1, callsPerUnit);
  const ioRatio =
    outputPerUnit > 0
      ? inputPerUnit / outputPerUnit
      : conservative.input_output_ratio;

  const activeSeconds = effectiveActiveHours * 3600;
  const dailyCalls = effectiveVolume * callsPerUnit;
  const avgQps = dailyCalls / activeSeconds;
  const peakQps = workload.traffic.is_offline_batch
    ? avgQps
    : avgQps * effectivePeakToValley;

  // 单次请求平均占用时长（秒）：按 45 tokens/s 输出 + 1s 首字开销估算
  const avgCallDurationSec = Math.max(
    1.2,
    avgOutputTokensPerCall / 45 + 1.0,
  );
  const estimatedPeakConcurrency = Math.max(
    1,
    Math.ceil(peakQps * avgCallDurationSec),
  );

  const avgOutputTps = dailyOutputTokens / activeSeconds;
  const peakOutputTpsRequired = Math.max(
    1,
    workload.traffic.is_offline_batch
      ? avgOutputTps
      : avgOutputTps * effectivePeakToValley,
  );

  return {
    effective_volume: effectiveVolume,
    used_conservative_fallback: workload.volume_uncertain,
    estimation_notes: estimationNotes,
    daily_input_tokens: dailyInputTokens,
    daily_output_tokens: dailyOutputTokens,
    daily_total_tokens: dailyTotalTokens,
    monthly_input_tokens: monthlyInputTokens,
    monthly_output_tokens: monthlyOutputTokens,
    monthly_total_tokens: monthlyTotalTokens,
    monthly_millions_tokens: monthlyMillionsTokens,
    avg_input_tokens_per_call: avgInputTokensPerCall,
    avg_output_tokens_per_call: avgOutputTokensPerCall,
    io_ratio: ioRatio,
    avg_qps: avgQps,
    peak_qps: peakQps,
    estimated_peak_concurrency: estimatedPeakConcurrency,
    avg_output_tps: avgOutputTps,
    peak_output_tps_required: peakOutputTpsRequired,
  };
}
