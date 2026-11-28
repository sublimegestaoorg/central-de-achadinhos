export type RadarSourceType =
  | "official_api"
  | "authorized_feed"
  | "affiliate_portal"
  | "manual";

export type RadarSourceStatus =
  | "ready"
  | "not_configured"
  | "rate_limited"
  | "error"
  | "manual_only";

export type OfferAvailability = "in_stock" | "low_stock" | "out_of_stock" | "unknown";

export type OfferDiscoveryStatus =
  | "new"
  | "reviewing"
  | "approved_for_content"
  | "converted"
  | "discarded"
  | "expired";

export type OfferScoreClassification = "excellent" | "good" | "regular" | "weak";

export type RadarAlertType =
  | "price_drop"
  | "coupon_found"
  | "high_score"
  | "monitored_target_reached"
  | "expiring_soon";

export interface ScoringWeights {
  discount_verified: number;
  price_evolution: number;
  source_reliability: number;
  availability: number;
  coupon_available: number;
  affiliate_commission: number;
  category_relevance: number;
  editorial_potential: number;
  freshness: number;
}

export interface ClassificationThresholds {
  excellent: number;
  good: number;
  regular: number;
}

export interface RadarAlertSettings {
  min_score: number;
  min_discount_percent: number;
  priority_categories: string[];
  min_price: number | null;
  max_price: number | null;
  monitored_marketplaces: string[];
  frequency: "immediate" | "hourly" | "daily";
}

export interface RadarAiBudgetSettings {
  monthly_limit_usd: number;
  daily_max_calls: number;
  enabled: boolean;
}

export interface RadarSettings {
  scoring_weights: ScoringWeights;
  classification_thresholds: ClassificationThresholds;
  alerts: RadarAlertSettings;
  ai_budget: RadarAiBudgetSettings;
}

export const DEFAULT_RADAR_SETTINGS: RadarSettings = {
  scoring_weights: {
    discount_verified: 25,
    price_evolution: 15,
    source_reliability: 10,
    availability: 10,
    coupon_available: 10,
    affiliate_commission: 5,
    category_relevance: 10,
    editorial_potential: 10,
    freshness: 5,
  },
  classification_thresholds: {
    excellent: 80,
    good: 60,
    regular: 40,
  },
  alerts: {
    min_score: 70,
    min_discount_percent: 20,
    priority_categories: ["Tecnologia", "Casa e decoração", "Eletrodomésticos"],
    min_price: null,
    max_price: null,
    monitored_marketplaces: ["mercadolivre", "shopee", "amazon"],
    frequency: "immediate",
  },
  ai_budget: {
    monthly_limit_usd: 5.0,
    daily_max_calls: 30,
    enabled: true,
  },
};

export interface ScoreFactorBreakdown {
  key: keyof ScoringWeights;
  label: string;
  points: number;
  maxPoints: number;
  explanation: string;
}

export interface OfferAiAnalysis {
  recommend_publish: boolean;
  summary: string;
  why_attention: string;
  inconsistencies: string[];
  suggested_title: string;
  commercial_arguments: string[];
  category_assessment: string;
  analyzed_at: string;
  model: string;
}

export interface MarketplaceSource {
  id: string;
  user_id: string;
  marketplace_id: string;
  source_type: RadarSourceType;
  display_name: string;
  endpoint_url: string | null;
  is_enabled: boolean;
  max_requests_per_hour: number;
  cache_ttl_minutes: number;
  requests_window_count: number;
  requests_window_reset_at: string | null;
  last_synced_at: string | null;
  last_status: RadarSourceStatus;
  last_error: string | null;
  limitations_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface MonitoredKeyword {
  id: string;
  user_id: string;
  marketplace_id: string | null;
  keyword: string;
  category: string | null;
  min_price: number | null;
  max_price: number | null;
  min_discount_percent: number | null;
  only_with_coupon: boolean;
  sort_preference: "relevance" | "discount" | "price_asc" | "popularity";
  interval_minutes: number;
  priority: "low" | "normal" | "high";
  is_active: boolean;
  last_run_at: string | null;
  next_run_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OfferDiscovery {
  id: string;
  user_id: string;
  marketplace_id: string;
  source_id: string | null;
  monitored_keyword_id: string | null;
  canonical_key: string;
  external_product_id: string | null;
  title: string;
  description: string | null;
  category: string | null;
  image_url: string | null;
  original_url: string;
  affiliate_url: string | null;
  current_price: number | null;
  source_previous_price: number | null;
  observed_lowest_price: number | null;
  observed_highest_price: number | null;
  observed_points_count: number;
  discount_percent: number | null;
  shipping_cost: number | null;
  free_shipping: boolean | null;
  currency: string;
  commission_rate: number | null;
  availability_status: OfferAvailability;
  source_type: RadarSourceType;
  status: OfferDiscoveryStatus;
  is_featured: boolean;
  expires_at: string | null;
  data_fetched_at: string;
  converted_product_id: string | null;
  ai_analysis: OfferAiAnalysis | null;
  last_scored_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PriceHistoryPoint {
  id: string;
  offer_discovery_id: string | null;
  product_id: string | null;
  marketplace_id: string;
  current_price: number;
  source_previous_price: number | null;
  shipping_cost: number | null;
  coupon_code: string | null;
  discount_percent: number | null;
  source_type: string;
  recorded_at: string;
}

export interface ProductMonitoringItem {
  id: string;
  user_id: string;
  product_id: string | null;
  offer_discovery_id: string | null;
  marketplace_id: string;
  product_name: string;
  product_url: string;
  target_price: number | null;
  min_discount_percent: number | null;
  last_observed_price: number | null;
  last_checked_at: string | null;
  status: "active" | "paused" | "triggered";
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CouponItem {
  id: string;
  marketplace_id: string;
  offer_discovery_id: string | null;
  product_id: string | null;
  code: string;
  description: string | null;
  discount_type: "percent" | "fixed" | "free_shipping";
  discount_value: number | null;
  min_order_value: number | null;
  valid_until: string | null;
  is_verified: boolean;
  is_active: boolean;
}

export interface OfferScoreRecord {
  id: string;
  offer_discovery_id: string;
  total_score: number;
  classification: OfferScoreClassification;
  factors: ScoreFactorBreakdown[];
  scored_at: string;
}

export interface RadarAlertItem {
  id: string;
  offer_discovery_id: string | null;
  product_monitoring_id: string | null;
  coupon_id: string | null;
  alert_type: RadarAlertType;
  severity: "info" | "high" | "urgent";
  title: string;
  message: string;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface RadarExecutionLog {
  id: string;
  marketplace_id: string | null;
  execution_type: "scheduled_scan" | "manual_scan" | "monitoring_check" | "ai_analysis";
  status: "success" | "partial" | "skipped_cache" | "not_configured" | "rate_limited" | "error";
  items_scanned: number;
  items_saved: number;
  alerts_created: number;
  api_calls_count: number;
  cache_hits: number;
  ai_calls_count: number;
  ai_estimated_cost_usd: number;
  error_message: string | null;
  started_at: string;
  finished_at: string;
}
