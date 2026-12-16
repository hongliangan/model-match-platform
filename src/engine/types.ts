import type {
  AscendDefaults,
  CapabilityDimension,
  CapabilityWeights,
  FormFactor,
  HardwareSku,
  ModelEntry,
  ScenarioConstraints,
  TrafficProfile,
} from "@/schemas";

export interface WorkloadConfig {
  id: string;
  name: string;
  scenario_id: string;
  converter_id: string;
  business_volume: number;
  volume_uncertain: boolean;
  alpha: number; // 0 = 极致省钱, 0.5 = 均衡, 1.0 = 极致效果
  core_dimension_redline: number;
  capability_weights: CapabilityWeights;
  constraints: ScenarioConstraints;
  traffic: TrafficProfile;
  ascend: AscendDefaults;
}

export interface TranslatedTraffic {
  effective_volume: number;
  used_conservative_fallback: boolean;
  estimation_notes: string[];
  daily_input_tokens: number;
  daily_output_tokens: number;
  daily_total_tokens: number;
  monthly_input_tokens: number;
  monthly_output_tokens: number;
  monthly_total_tokens: number;
  monthly_millions_tokens: number;
  avg_input_tokens_per_call: number;
  avg_output_tokens_per_call: number;
  io_ratio: number;
  avg_qps: number;
  peak_qps: number;
  recommended_concurrency: number;
  is_concurrency_overridden: boolean;
  estimated_peak_concurrency: number;
  avg_output_tps: number;
  peak_output_tps_required: number;
}

export type PruningRuleId =
  | "strict_data_residency"
  | "domestic_chip_required"
  | "context_window"
  | "vision_required"
  | "vram_limit"
  | "capex_budget"
  | "core_capability_redline";

export interface PrunedModelRecord {
  model: ModelEntry;
  eligible: boolean;
  reject_reasons: string[];
  triggered_rules: PruningRuleId[];
}

export interface PruningSummary {
  eligible: PrunedModelRecord[];
  rejected: PrunedModelRecord[];
  all: PrunedModelRecord[];
}

export interface AscendSizingResult {
  primary_sku: HardwareSku;
  partner_sku: HardwareSku | null;
  form_factor: FormFactor;
  form_factor_label: string;
  form_factor_fallback_note: string | null;
  quantization: "FP16" | "FP8" | "INT8" | "INT4";
  quant_byte_factor: number;
  model_weights_vram_gb: number;
  kv_cache_vram_gb: number;
  kv_cache_hbm_savings_gb: number;
  estimated_min_vram_gb: number;
  recommended_cards: number;
  prefill_cards: number;
  decode_cards: number;
  recommended_nodes: number;
  pd_mode: "disabled" | "homogeneous_1to1" | "heterogeneous_1to1_950";
  pd_ratio_label: string;
  pd_auto_recommended: boolean;
  pd_small_traffic_warning: string | null;
  dist_kv_enabled: boolean;
  prefix_cache_hit_rate: number;
  raw_ttft_ms: number;
  optimized_ttft_ms: number;
  ttft_reduction_pct: number;
  estimated_tpot_ms: number;
  estimated_ttot_ms: number;
  single_card_base_tps: number;
  comm_efficiency_factor: number;
  pd_gain_factor: number;
  dist_kv_gain_factor: number;
  total_acceleration_multiplier: number;
  cluster_effective_tps: number;
  gain_contributions: {
    comm_efficiency_pct: number;
    pd_1to1_pct: number;
    dist_kv_pct: number;
  };
  estimated_utilization_pct: number;
  monthly_tco_cny: number;
  monthly_tco_range_cny: [number, number];
  effective_unit_price_cny_per_m: number;
  hardware_capex_est_cny: number;
  estimation_disclaimer: string;
}

export interface ScoredCandidate {
  model: ModelEntry;
  capability_score: number;
  effective_weights: Record<CapabilityDimension, number>;
  missing_dimensions: CapabilityDimension[];
  cost_score: number;
  speed_score: number;
  final_score: number;
  effective_unit_price_cny_per_m: number;
  monthly_cost_cny: number;
  monthly_cost_range_cny: [number, number];
  estimated_ttft_ms: number;
  estimated_tpot_ms: number;
  estimated_ttot_ms: number;
  ascend_sizing: AscendSizingResult | null;
}

export interface ParetoAlternative {
  role: "high_spec" | "low_cost";
  label: string;
  candidate: ScoredCandidate;
  capability_delta: number;
  monthly_cost_delta_cny: number;
  monthly_cost_delta_pct: number;
  summary: string;
}

export type DeploymentMode = "pure_private" | "hybrid_elastic" | "pure_maas";

export interface DeploymentDecision {
  mode: DeploymentMode;
  mode_label: string;
  rationale: string;
  baseline_ratio_pct: number;
  overflow_ratio_pct: number;
  primary_private_candidate: ScoredCandidate | null;
  overflow_maas_candidate: ScoredCandidate | null;
  failover_candidate: ScoredCandidate | null;
  estimated_monthly_cost_cny: number;
  estimated_monthly_cost_range_cny: [number, number];
  cost_comparison: {
    pure_private_cny: number | null;
    hybrid_elastic_cny: number | null;
    pure_maas_cny: number | null;
  };
}

export interface DimensionAdvantage {
  dimension: CapabilityDimension;
  label: string;
  weight_pct: number;
  score: number | null;
  rank_in_pool: number | null;
  pool_size: number;
}

export interface RejectedCompetitorItem {
  model_id: string;
  display_name: string;
  provider: string;
  tier_group: ModelEntry["tier_group"];
  reasons: string[];
}

export interface ThreeStageExplanation {
  why_chosen: {
    headline: string;
    top_dimensions: DimensionAdvantage[];
    bullets: string[];
  };
  why_rejected: RejectedCompetitorItem[];
  architecture_and_routing: {
    summary: string;
    routing_steps: string[];
    failover_plan: string;
    cascade_suggestion: string | null;
  };
  small_sample_validation: {
    sample_size: string;
    pass_rate_threshold_pct: number;
    primary_model: string;
    downgrade_target: string | null;
    steps: string[];
  };
}

export interface DecisionResult {
  workload: WorkloadConfig;
  traffic: TranslatedTraffic;
  pruning: PruningSummary;
  ranked_candidates: ScoredCandidate[];
  primary: ScoredCandidate | null;
  pareto_alternatives: ParetoAlternative[];
  deployment: DeploymentDecision | null;
  explanation: ThreeStageExplanation | null;
  compute_time_ms: number;
  has_empty_pool: boolean;
  empty_pool_suggestions: string[];
}

export interface MultiWorkloadSummary {
  results: DecisionResult[];
  total_monthly_cost_cny: number;
  total_monthly_cost_range_cny: [number, number];
  total_hardware_capex_cny: number;
  total_monthly_millions_tokens: number;
  total_ascend_cards: number;
  total_ascend_nodes: number;
  has_any_private: boolean;
  has_any_maas: boolean;
  combined_architecture_label: string;
  compute_time_ms: number;
}
