import { z } from "zod";

const hexColorRegex = /^#[0-9A-Fa-f]{6}$/;

const optionalNumber = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((val) => {
    if (val === null || val === undefined || val === "") return null;
    const normalized = typeof val === "string" ? val.replace(",", ".").trim() : val;
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  })
  .refine((val) => val === null || (!Number.isNaN(val) && val >= 0), {
    message: "Informe um valor numérico válido maior ou igual a zero.",
  });

export const loginSchema = z.object({
  email: z.string().trim().email("Informe um e-mail válido."),
  password: z.string().min(6, "A senha deve ter pelo menos 6 caracteres."),
});

export const registerSchema = loginSchema.extend({
  full_name: z.string().trim().min(2, "Informe seu nome (mínimo 2 caracteres).").max(120),
});

export const productFormSchema = z
  .object({
    marketplace_id: z.string().uuid("Selecione um marketplace válido."),
    affiliate_account_id: z
      .string()
      .optional()
      .transform((v) => (v && v.trim() !== "" ? v.trim() : null))
      .refine((v) => v === null || z.string().uuid().safeParse(v).success, {
        message: "Conta de afiliado inválida.",
      }),
    title: z
      .string()
      .trim()
      .min(3, "Informe um título com pelo menos 3 caracteres.")
      .max(180, "Título muito longo (máximo 180 caracteres)."),
    description: z.string().trim().max(2000).optional().default(""),
    category: z.string().trim().max(80).optional().default(""),
    external_product_id: z.string().trim().max(120).optional().default(""),
    original_url: z.string().trim().url("Informe uma URL válida do produto."),
    affiliate_url: z.string().trim().url("Informe uma URL de afiliado válida."),
    original_price: optionalNumber,
    promo_price: optionalNumber,
    price_confirmed: z.boolean().optional().default(false),
    image_permission_confirmed: z.boolean().optional().default(false),
    data_source: z.enum(["manual", "official_api", "hybrid"]).optional().default("manual"),
    coupon_code: z.string().trim().max(60).optional().default(""),
    status: z.enum(["draft", "active", "paused", "archived"]).default("active"),
    notes: z.string().trim().max(1000).optional().default(""),
    utm_source: z.string().trim().max(60).optional().default(""),
    utm_medium: z.string().trim().max(60).optional().default(""),
    utm_campaign: z.string().trim().max(80).optional().default(""),
    create_publication_job: z.boolean().optional().default(false),
    social_channel_id: z
      .string()
      .optional()
      .transform((v) => (v && v.trim() !== "" ? v.trim() : null)),
    publication_caption: z.string().trim().max(2200).optional().default(""),
    publication_status: z.enum(["draft", "pending_approval"]).optional().default("pending_approval"),
  })
  .refine(
    (data) => {
      if (data.original_price !== null && data.promo_price !== null) {
        return data.promo_price <= data.original_price;
      }
      return true;
    },
    {
      path: ["promo_price"],
      message: "O preço promocional não pode ser maior que o preço original.",
    }
  )
  .refine(
    (data) => !data.create_publication_job || Boolean(data.social_channel_id),
    {
      path: ["social_channel_id"],
      message: "Selecione um canal para enviar a oferta à Central de Aprovação.",
    }
  );

export const affiliateAccountSchema = z.object({
  marketplace_id: z.string().uuid("Selecione um marketplace."),
  account_label: z.string().trim().min(2, "Informe um nome de identificação.").max(100),
  affiliate_tag: z.string().trim().min(2, "Informe o ID ou tag de afiliado.").max(120),
  tracking_id: z.string().trim().max(120).optional().default(""),
  status: z.enum(["active", "inactive", "pending_verification"]).default("active"),
  is_default: z.boolean().default(false),
  credential_env_ref: z
    .string()
    .trim()
    .max(80)
    .regex(/^[A-Z0-9_]*$/, "Use apenas letras maiúsculas, números e underline (ex.: AMAZON_PARTNER_TAG).")
    .optional()
    .default(""),
});

export const complianceRuleSchema = z.object({
  marketplace_id: z.string().uuid("Marketplace inválido."),
  rule_code: z
    .string()
    .trim()
    .min(3, "Código mínimo de 3 caracteres.")
    .max(60)
    .regex(/^[A-Z0-9_]+$/, "Use maiúsculas, números e underline (ex.: ML_REGRA_01)."),
  title: z.string().trim().min(3, "Informe um título.").max(120),
  description: z.string().trim().min(5, "Descreva a regra.").max(600),
  severity: z.enum(["info", "warning", "blocking"]).default("warning"),
});

export const socialChannelUpdateSchema = z.object({
  id: z.string().uuid("Canal inválido."),
  name: z.string().trim().min(2, "Informe o nome do canal.").max(100),
  handle_or_identifier: z.string().trim().max(120).optional().default(""),
  is_active: z.boolean(),
  notes: z.string().trim().max(500).optional().default(""),
});

export const publicationJobCreateSchema = z.object({
  product_id: z.string().uuid("Selecione um produto."),
  affiliate_link_id: z.string().uuid().nullable().optional(),
  social_channel_id: z.string().uuid("Selecione um canal."),
  caption: z.string().trim().min(5, "Escreva a legenda da publicação.").max(2200),
  template_name: z.string().trim().max(100).optional().default(""),
  status: z.enum(["draft", "pending_approval"]).default("pending_approval"),
  scheduled_for: z.string().optional().default(""),
});

export const publicationTemplateSchema = z.object({
  id: z.string().trim().min(1).max(60),
  name: z.string().trim().min(2, "Informe o nome do modelo.").max(80),
  channel: z.enum([
    "all",
    "instagram_business_feed",
    "instagram_business_stories",
    "whatsapp_business_status",
    "whatsapp_business_group",
    "whatsapp_official_api",
  ]),
  body: z.string().trim().min(5, "Informe o texto do modelo.").max(2000),
  cta: z.string().trim().max(160).default(""),
  hashtags: z.string().trim().max(300).default(""),
});

export const brandSettingsSchema = z.object({
  full_name: z.string().trim().max(120).optional().default(""),
  profile_name: z.string().trim().min(2, "Informe o nome do perfil.").max(80),
  instagram_handle: z
    .string()
    .trim()
    .max(60)
    .regex(/^@?[a-zA-Z0-9._]*$/, "Use apenas letras, números, ponto e underline.")
    .optional()
    .default(""),
  primary_color: z.string().regex(hexColorRegex, "Use uma cor hexadecimal válida (#RRGGBB)."),
  secondary_color: z.string().regex(hexColorRegex, "Use uma cor hexadecimal válida (#RRGGBB)."),
  accent_color: z.string().regex(hexColorRegex, "Use uma cor hexadecimal válida (#RRGGBB)."),
  typography_font: z.enum([
    "inter",
    "plus-jakarta-sans",
    "dm-sans",
    "poppins",
    "montserrat",
    "merriweather",
  ]),
  publication_templates: z.array(publicationTemplateSchema).max(20),
});

export const linkInspectSchema = z.object({
  url: z.string().trim().url("Cole uma URL válida começando com https://."),
});

export const aiContentFieldKeySchema = z.enum([
  "commercial_title",
  "short_description",
  "instagram_persuasive_text",
  "instagram_caption",
  "instagram_stories_text",
  "whatsapp_status_text",
  "whatsapp_group_message",
  "hashtags",
  "call_to_action",
]);

export const aiGenerateRequestSchema = z.object({
  mode: z.enum(["all", "field"]),
  field: aiContentFieldKeySchema.optional(),
  product_id: z.string().uuid().nullable().optional(),
  product_content_id: z.string().uuid().nullable().optional(),
  current_text: z.string().max(4000).optional(),
  custom_instruction: z.string().max(400).optional(),
  product: z.object({
    title: z.string().trim().min(3, "Informe o nome do produto antes de gerar com IA."),
    description: z.string().nullable().optional(),
    category: z.string().nullable().optional(),
    marketplaceName: z.string().trim().min(2),
    marketplaceSlug: z.string().trim().min(2),
    currentPrice: z.number().nonnegative().nullable().optional(),
    previousPrice: z.number().nonnegative().nullable().optional(),
    discountPercent: z.number().min(0).max(100).nullable().optional(),
    priceConfirmed: z.boolean().optional().default(false),
    couponCode: z.string().nullable().optional(),
    affiliateUrl: z.string().trim().url("Link de afiliado válido é obrigatório."),
  }),
});

export const productContentSaveSchema = z.object({
  product_id: z.string().uuid("Produto inválido."),
  affiliate_link_id: z.string().uuid().nullable().optional(),
  content_id: z.string().uuid().nullable().optional(),
  status: z
    .enum(["draft", "pending_approval", "approved", "rejected", "saved_for_future"])
    .default("draft"),
  generation_source: z.enum(["manual", "gemini", "hybrid"]).default("manual"),
  ai_model: z.string().max(80).nullable().optional(),
  commercial_title: z.string().trim().max(240).default(""),
  short_description: z.string().trim().max(1000).default(""),
  instagram_persuasive_text: z.string().trim().max(2200).default(""),
  instagram_caption: z.string().trim().max(2200).default(""),
  instagram_stories_text: z.string().trim().max(1000).default(""),
  whatsapp_status_text: z.string().trim().max(1000).default(""),
  whatsapp_group_message: z.string().trim().max(2200).default(""),
  hashtags: z.string().trim().max(500).default(""),
  call_to_action: z.string().trim().max(400).default(""),
  social_channel_id: z.string().uuid().nullable().optional(),
  send_to_approval: z.boolean().optional().default(false),
});

export const creativeAssetSaveSchema = z.object({
  product_id: z.string().uuid("Produto inválido."),
  product_content_id: z.string().uuid().nullable().optional(),
  format: z.enum(["feed", "stories", "status"]),
  headline: z.string().trim().min(2, "Informe o título principal da arte.").max(140),
  subheadline: z.string().trim().max(220).optional().default(""),
  show_price: z.boolean().default(false),
  show_discount: z.boolean().default(false),
  show_coupon: z.boolean().default(false),
  use_product_image: z.boolean().default(false),
  disclosure_badge: z.string().trim().min(3).max(80).default("Publi · Link de afiliado"),
  design_config: z.record(z.unknown()).default({}),
  exported_image_path: z.string().max(500).nullable().optional(),
  status: z
    .enum(["draft", "pending_approval", "saved_for_future"])
    .default("draft"),
  social_channel_id: z.string().uuid().nullable().optional(),
  caption: z.string().trim().max(2200).optional().default(""),
});
