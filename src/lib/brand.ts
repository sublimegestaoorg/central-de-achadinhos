import type { Profile, PublicationTemplate, TypographyFontKey } from "@/types/database";

export interface BrandConfig {
  profileName: string;
  instagramHandle: string | null;
  logoUrl: string | null;
  avatarUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  typographyFont: TypographyFontKey;
  publicationTemplates: PublicationTemplate[];
}

export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  profileName: "Central de Achadinhos",
  instagramHandle: null,
  logoUrl: null,
  avatarUrl: null,
  primaryColor: "#18181B",
  secondaryColor: "#F4F4F5",
  accentColor: "#3F3F46",
  typographyFont: "inter",
  publicationTemplates: [],
};

export const TYPOGRAPHY_OPTIONS: Array<{
  key: TypographyFontKey;
  label: string;
  cssVar: string;
  description: string;
}> = [
  {
    key: "inter",
    label: "Inter",
    cssVar: "var(--font-inter)",
    description: "Neutra, moderna e de alta legibilidade para painéis",
  },
  {
    key: "plus-jakarta-sans",
    label: "Plus Jakarta Sans",
    cssVar: "var(--font-plus-jakarta-sans)",
    description: "Geométrica contemporânea, ótima para marcas digitais",
  },
  {
    key: "dm-sans",
    label: "DM Sans",
    cssVar: "var(--font-dm-sans)",
    description: "Limpa e equilibrada em telas desktop e mobile",
  },
  {
    key: "poppins",
    label: "Poppins",
    cssVar: "var(--font-poppins)",
    description: "Expressiva e arredondada, popular em perfis de ofertas",
  },
  {
    key: "montserrat",
    label: "Montserrat",
    cssVar: "var(--font-montserrat)",
    description: "Forte presença visual para títulos e destaques",
  },
  {
    key: "merriweather",
    label: "Merriweather",
    cssVar: "var(--font-merriweather)",
    description: "Serifada editorial para perfis de curadoria sofisticada",
  },
];

export function getContrastingTextColor(hexColor: string): "#FFFFFF" | "#18181B" {
  const clean = hexColor.replace("#", "");
  if (clean.length !== 6) return "#FFFFFF";
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return "#FFFFFF";
  // Luminância relativa simplificada (YIQ)
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 150 ? "#18181B" : "#FFFFFF";
}

export function getFontCssVar(font: TypographyFontKey): string {
  const found = TYPOGRAPHY_OPTIONS.find((opt) => opt.key === font);
  return found ? found.cssVar : "var(--font-inter)";
}

export function profileToBrandConfig(
  profile: Profile | null,
  signedLogoUrl: string | null = null,
  signedAvatarUrl: string | null = null
): BrandConfig {
  if (!profile) return DEFAULT_BRAND_CONFIG;

  return {
    profileName: profile.profile_name || DEFAULT_BRAND_CONFIG.profileName,
    instagramHandle: profile.instagram_handle,
    logoUrl: signedLogoUrl,
    avatarUrl: signedAvatarUrl,
    primaryColor: profile.primary_color || DEFAULT_BRAND_CONFIG.primaryColor,
    secondaryColor: profile.secondary_color || DEFAULT_BRAND_CONFIG.secondaryColor,
    accentColor: profile.accent_color || DEFAULT_BRAND_CONFIG.accentColor,
    typographyFont: profile.typography_font || DEFAULT_BRAND_CONFIG.typographyFont,
    publicationTemplates: Array.isArray(profile.publication_templates)
      ? profile.publication_templates
      : [],
  };
}

export function renderPublicationTemplate(
  template: PublicationTemplate,
  variables: {
    titulo: string;
    preco_original?: string;
    preco_promocional?: string;
    cupom?: string;
    link?: string;
  }
): string {
  const replacements: Record<string, string> = {
    "{{titulo}}": variables.titulo,
    "{{preco_original}}": variables.preco_original || "—",
    "{{preco_promocional}}": variables.preco_promocional || "Consulte no link",
    "{{cupom}}": variables.cupom ? `Cupom: ${variables.cupom}` : "",
    "{{link}}": variables.link || "",
  };

  let output = template.body;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }

  const parts = [output.trim()];
  if (template.cta.trim()) parts.push(template.cta.trim());
  if (template.hashtags.trim()) parts.push(template.hashtags.trim());

  return parts.join("\n\n").replace(/\n{3,}/g, "\n\n").trim();
}
