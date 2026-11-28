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
  | "publishing"
  | "published"
  | "failed"
  | "rejected"
  | "cancelled";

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

export interface Product {
  id: string;
  user_id: string;
  marketplace_id: string;
  title: string;
  description: string | null;
  category: string | null;
  external_product_id: string | null;
  original_url: string;
  image_url: string | null;
  original_price: number | null;
  promo_price: number | null;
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

export interface ComplianceRule {
  id: string;
  user_id: string;
  marketplace_id: string;
  rule_code: string;
  title: string;
  description: string;
  severity: ComplianceSeverity;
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
  status: PublicationJobStatus;
  caption: string;
  template_name: string | null;
  media_urls: string[];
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
