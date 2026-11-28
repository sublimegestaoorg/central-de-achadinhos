export type UserRole = "owner" | "admin" | "editor" | "viewer";

export type TypographyFontKey =
  | "inter"
  | "plus-jakarta-sans"
  | "dm-sans"
  | "poppins"
  | "montserrat"
  | "merriweather";

export type MarketplaceSlug = "mercadolivre" | "shopee" | "amazon" | "other";

export type IntegrationStatus = "not_configured" | "ready" | "connected" | "error";

export type AffiliateAccountStatus = "active" | "inactive" | "pending_verification";

export type SocialPlatform = "instagram" | "whatsapp";

export type SocialChannelType =
  | "instagram_business_feed"
  | "instagram_business_stories"
  | "whatsapp_business_status"
  | "whatsapp_business_group"
  | "whatsapp_official_api";

export type ChannelConnectionStatus = "not_connected" | "pending_auth" | "connected" | "error";

export type ChannelAuthProvider = "meta_graph_api" | "whatsapp_cloud_api" | "manual_share";

export type ProductStatus = "draft" | "active" | "paused" | "archived";

export type ComplianceSeverity = "info" | "warning" | "blocking";

export type PublicationJobStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "scheduled"
  | "saved_for_future"
  | "publishing"
  | "published"
  | "failed"
  | "rejected"
  | "cancelled";

export type ProductDataSource = "manual" | "official_api" | "hybrid";

export type ContentGenerationSource = "manual" | "gemini" | "hybrid";

export type ContentVersionStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "saved_for_future"
  | "archived";

export type CreativeFormat = "feed" | "stories" | "status";

export type CreativeAssetStatus =
  | "draft"
  | "pending_approval"
  | "approved"
  | "rejected"
  | "saved_for_future";

export type PublicationMediaType =
  | "image"
  | "video"
  | "reel"
  | "story_image"
  | "story_video"
  | "text_only";

export type SocialAccountStatus =
  | "connected"
  | "expired"
  | "insufficient_permissions"
  | "disconnected"
  | "error";

export type ScheduledPublicationStatus =
  | "queued"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export type WhatsAppShareState =
  | "not_started"
  | "initiated"
  | "shared_confirmed"
  | "cancelled";

export type WhatsAppShareMode =
  | "status"
  | "group"
  | "individual_assisted"
  | "cloud_api_optional";

export type AiContentFieldKey =
  | "commercial_title"
  | "short_description"
  | "instagram_persuasive_text"
  | "instagram_caption"
  | "instagram_stories_text"
  | "whatsapp_status_text"
  | "whatsapp_group_message"
  | "hashtags"
  | "call_to_action";

export type LogLevel = "info" | "warning" | "error" | "audit";

export interface PublicationTemplate {
  id: string;
  name: string;
  channel: SocialChannelType | "all";
  body: string;
  cta: string;
  hashtags: string;
}

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string | null;
  profile_name: string;
  instagram_handle: string | null;
  logo_url: string | null;
  avatar_url: string | null;
  primary_color: string;
  secondary_color: string;
  accent_color: string;
  typography_font: TypographyFontKey;
  publication_templates: PublicationTemplate[];
  created_at: string;
  updated_at: string;
}

export interface Marketplace {
  id: string;
  user_id: string;
  slug: MarketplaceSlug;
  name: string;
  code: string;
  adapter_key: "mercadolivre" | "shopee" | "amazon" | "custom";
  base_url: string | null;
  is_active: boolean;
  integration_status: IntegrationStatus;
  config: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface AffiliateAccount {
  id: string;
  user_id: string;
  marketplace_id: string;
  account_label: string;
  affiliate_tag: string;
  tracking_id: string | null;
  status: AffiliateAccountStatus;
  is_default: boolean;
  credential_env_ref: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface SocialChannel {
  id: string;
  user_id: string;
  social_account_id: string | null;
  platform: SocialPlatform;
  channel_type: SocialChannelType;
  name: string;
  handle_or_identifier: string | null;
  connection_status: ChannelConnectionStatus;
  auth_provider: ChannelAuthProvider;
  is_active: boolean;
  settings: Record<string, unknown>;
  last_verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SocialAccount {
  id: string;
  user_id: string;
  social_channel_id: string | null;
  platform: SocialPlatform;
  external_account_id: string;
  facebook_page_id: string | null;
  username: string | null;
  display_name: string | null;
  profile_picture_url: string | null;
  account_type: string;
  granted_scopes: string[];
  missing_scopes: string[];
  connection_status: SocialAccountStatus;
  token_expires_at: string | null;
  last_verified_at: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  user_id: string;
  marketplace_id: string;
  title: string;
  description: string | null;
  category: string | null;
  external_product_id: string | null;
  canonical_key: string | null;
  original_url: string;
  image_url: string | null;
  original_price: number | null;
  promo_price: number | null;
  discount_percent: number | null;
  price_confirmed: boolean;
  image_permission_confirmed: boolean;
  data_source: ProductDataSource;
  last_synced_at: string;
  currency: string;
  coupon_code: string | null;
  status: ProductStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface AffiliateLink {
  id: string;
  user_id: string;
  product_id: string;
  marketplace_id: string;
  affiliate_account_id: string | null;
  affiliate_url: string;
  raw_affiliate_url: string | null;
  preserved_params: Record<string, string>;
  short_code: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  clicks_count: number;
  is_active: boolean;
  last_clicked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductContentFields {
  commercial_title: string;
  short_description: string;
  instagram_persuasive_text: string;
  instagram_caption: string;
  instagram_stories_text: string;
  whatsapp_status_text: string;
  whatsapp_group_message: string;
  hashtags: string;
  call_to_action: string;
}

export interface ProductContent extends ProductContentFields {
  id: string;
  user_id: string;
  product_id: string;
  affiliate_link_id: string | null;
  version_number: number;
  status: ContentVersionStatus;
  disclosure_included: boolean;
  generation_source: ContentGenerationSource;
  ai_model: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface CreativeAsset {
  id: string;
  user_id: string;
  product_id: string;
  product_content_id: string | null;
  format: CreativeFormat;
  headline: string;
  subheadline: string | null;
  show_price: boolean;
  show_discount: boolean;
  show_coupon: boolean;
  use_product_image: boolean;
  disclosure_badge: string;
  design_config: Record<string, unknown>;
  exported_image_path: string | null;
  status: CreativeAssetStatus;
  created_at: string;
  updated_at: string;
}

export interface AiUsageLog {
  id: string;
  user_id: string;
  product_id: string | null;
  product_content_id: string | null;
  provider: string;
  model: string;
  operation: string;
  input_tokens: number;
  output_tokens: number;
  estimated_cost_usd: number;
  status: "success" | "error" | "not_configured";
  error_message: string | null;
  created_at: string;
}

export interface ComplianceRule {
  id: string;
  user_id: string;
  marketplace_id: string;
  rule_code: string;
  title: string;
  description: string;
  severity: ComplianceSeverity;
  channel_platform: "all" | "instagram" | "whatsapp";
  confirmed_by_owner: boolean;
  rule_config: Record<string, unknown>;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PublicationJob {
  id: string;
  user_id: string;
  product_id: string;
  affiliate_link_id: string | null;
  social_channel_id: string;
  product_content_id: string | null;
  creative_asset_id: string | null;
  status: PublicationJobStatus;
  media_type: PublicationMediaType;
  caption: string;
  template_name: string | null;
  media_urls: string[];
  content_hash: string | null;
  approved_content_hash: string | null;
  idempotency_key: string | null;
  compliance_verified: boolean;
  compliance_issues: Array<{ code: string; severity: string; message: string }>;
  whatsapp_share_state: WhatsAppShareState | null;
  whatsapp_share_mode: WhatsAppShareMode | null;
  whatsapp_shared_at: string | null;
  scheduled_for: string | null;
  published_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  error_message: string | null;
  external_post_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApprovalRecord {
  id: string;
  user_id: string;
  publication_job_id: string;
  approved_by: string;
  decision: "approved" | "rejected" | "invalidated";
  content_hash: string;
  compliance_snapshot: Record<string, unknown>;
  notes: string | null;
  approved_at: string;
  invalidated_at: string | null;
  invalidation_reason: string | null;
  created_at: string;
}

export interface ScheduledPublication {
  id: string;
  user_id: string;
  publication_job_id: string;
  social_channel_id: string;
  idempotency_key: string;
  timezone: string;
  scheduled_for: string;
  status: ScheduledPublicationStatus;
  attempt_count: number;
  max_attempts: number;
  next_retry_at: string | null;
  locked_at: string | null;
  processed_at: string | null;
  last_error: string | null;
  external_reference_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicationLog {
  id: string;
  user_id: string;
  publication_job_id: string | null;
  level: LogLevel;
  event_type: string;
  message: string;
  payload: Record<string, unknown>;
  created_at: string;
}
