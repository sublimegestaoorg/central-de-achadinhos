export type AnalyticsPeriodKey =
  | "today"
  | "last_7d"
  | "last_30d"
  | "this_month"
  | "last_month"
  | "custom";

export type DataOriginType =
  | "official_api"
  | "csv_import"
  | "xlsx_import"
  | "manual";

export type MetricOriginType =
  | "platform_api"
  | "system_tracked"
  | "manual"
  | "report_import";

export type SaleStatus = "pending" | "approved" | "cancelled" | "refunded";

export type CommissionStatus =
  | "estimated"
  | "pending"
  | "approved"
  | "paid"
  | "cancelled";

export type ChannelFormatKey =
  | "instagram_feed"
  | "instagram_stories"
  | "instagram_reels"
  | "whatsapp_status"
  | "whatsapp_group"
  | "whatsapp_individual";

export type RecommendationType =
  | "republish_winner"
  | "replace_expired"
  | "monitor_price_drop"
  | "prioritize_marketplace"
  | "test_format"
  | "review_low_campaign";

export type RecommendationStatus = "pending" | "executed" | "ignored";

export interface AffiliateSaleRow {
  id: string;
  marketplace_id: string;
  product_id: string | null;
  affiliate_link_id: string | null;
  publication_job_id: string | null;
  report_import_id: string | null;
  external_order_id: string | null;
  row_fingerprint: string;
  product_title_snapshot: string | null;
  campaign_code: string | null;
  quantity: number;
  order_amount: number;
  currency: string;
  sale_status: SaleStatus;
  sale_date: string;
  approved_date: string | null;
  data_origin: DataOriginType;
  attribution_verified: boolean;
  created_at: string;
}

export interface AffiliateCommissionRow {
  id: string;
  marketplace_id: string;
  affiliate_sale_id: string | null;
  product_id: string | null;
  report_import_id: string | null;
  row_fingerprint: string;
  product_title_snapshot: string | null;
  sale_amount: number;
  commission_amount: number;
  commission_rate: number | null;
  currency: string;
  status: CommissionStatus;
  sale_date: string;
  approval_date: string | null;
  payment_date: string | null;
  payment_reference: string | null;
  data_origin: DataOriginType;
  notes: string | null;
  created_at: string;
}

export interface ReportImportRow {
  id: string;
  marketplace_id: string;
  file_name: string;
  file_format: "csv" | "xlsx";
  storage_file_path: string | null;
  total_rows: number;
  imported_rows: number;
  duplicate_rows: number;
  invalid_rows: number;
  status: "previewed" | "completed" | "undone" | "failed";
  error_summary: string | null;
  imported_at: string;
  undone_at: string | null;
}

export interface ChannelInsightRow {
  id: string;
  social_channel_id: string | null;
  publication_job_id: string | null;
  format_key: ChannelFormatKey;
  metric_date: string;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  clicks: number | null;
  attributed_sales: number | null;
  metric_origin: "platform_api" | "system_tracked" | "manual";
  notes: string | null;
  synced_at: string;
}

export interface AnalyticsEventRow {
  id: string;
  marketplace_id: string | null;
  product_id: string | null;
  affiliate_link_id: string | null;
  publication_job_id: string | null;
  social_channel_id: string | null;
  event_type: "click" | "assisted_share" | "report_click_sync";
  campaign_code: string | null;
  channel_source: string | null;
  metric_origin: MetricOriginType;
  event_count: number;
  occurred_at: string;
}

export interface AiInsightRow {
  id: string;
  insight_type: "daily" | "weekly" | "monthly" | "qa" | "marketplace_comparison";
  period_start: string;
  period_end: string;
  question: string | null;
  answer_summary: string;
  supporting_data: Record<string, unknown>;
  limitations: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
  created_at: string;
}

export interface AiRecommendationRow {
  id: string;
  recommendation_type: RecommendationType;
  title: string;
  description: string;
  suggested_action: string;
  supporting_metrics: Record<string, unknown>;
  product_id: string | null;
  marketplace_id: string | null;
  campaign_code: string | null;
  priority: "low" | "normal" | "high";
  status: RecommendationStatus;
  acted_at: string | null;
  created_at: string;
}
