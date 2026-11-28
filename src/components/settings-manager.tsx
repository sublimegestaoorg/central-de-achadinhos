"use client";

import { useState, useTransition, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  ImagePlus,
  Palette,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Type,
  UserCircle2,
} from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  Textarea,
} from "@/components/ui/primitives";
import { updateBrandSettingsAction } from "@/app/(app)/actions";
import {
  getContrastingTextColor,
  TYPOGRAPHY_OPTIONS,
} from "@/lib/brand";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { sanitizeStorageFileName } from "@/lib/utils";
import type {
  Profile,
  PublicationTemplate,
  SocialChannelType,
  TypographyFontKey,
} from "@/types/database";

export function SettingsManager({
  userId,
  userEmail,
  profile,
  signedLogoUrl,
  signedAvatarUrl,
}: {
  userId: string;
  userEmail: string;
  profile: Profile | null;
  signedLogoUrl: string | null;
  signedAvatarUrl: string | null;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const [fullName, setFullName] = useState(profile?.full_name ?? "");
  const [profileName, setProfileName] = useState(
    profile?.profile_name ?? "Central de Achadinhos"
  );
  const [instagramHandle, setInstagramHandle] = useState(profile?.instagram_handle ?? "");
  const [primaryColor, setPrimaryColor] = useState(profile?.primary_color ?? "#18181B");
  const [secondaryColor, setSecondaryColor] = useState(profile?.secondary_color ?? "#F4F4F5");
  const [accentColor, setAccentColor] = useState(profile?.accent_color ?? "#3F3F46");
  const [typographyFont, setTypographyFont] = useState<TypographyFontKey>(
    profile?.typography_font ?? "inter"
  );
  const [templates, setTemplates] = useState<PublicationTemplate[]>(
    Array.isArray(profile?.publication_templates) ? profile.publication_templates : []
  );

  const [logoPath, setLogoPath] = useState<string | null | undefined>(undefined);
  const [logoPreview, setLogoPreview] = useState<string | null>(signedLogoUrl);
  const [avatarPath, setAvatarPath] = useState<string | null | undefined>(undefined);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(signedAvatarUrl);
  const [uploadingAsset, setUploadingAsset] = useState<"logo" | "avatar" | null>(null);

  async function handleAssetUpload(
    kind: "logo" | "avatar",
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(file.type)) {
      setFeedback({ ok: false, message: "Formato inválido. Use PNG, JPG, WebP ou SVG." });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setFeedback({ ok: false, message: "Arquivo muito grande. Limite de 5 MB." });
      return;
    }

    setUploadingAsset(kind);
    setFeedback(null);
    try {
      const supabase = createSupabaseBrowserClient();
      const storagePath = `${userId}/${kind}/${Date.now()}-${sanitizeStorageFileName(file.name)}`;
      const { error } = await supabase.storage.from("brand-assets").upload(storagePath, file, {
        cacheControl: "3600",
        upsert: false,
      });

      if (error) {
        setFeedback({
          ok: false,
          message: `Erro ao enviar arquivo para o Storage: ${error.message}`,
        });
        return;
      }

      const preview = URL.createObjectURL(file);
      if (kind === "logo") {
        setLogoPath(storagePath);
        setLogoPreview(preview);
      } else {
        setAvatarPath(storagePath);
        setAvatarPreview(preview);
      }
      setFeedback({
        ok: true,
        message: "Imagem enviada! Clique em \"Salvar identidade visual\" para aplicar.",
      });
    } catch (err) {
      setFeedback({
        ok: false,
        message: err instanceof Error ? err.message : "Erro ao enviar imagem.",
      });
    } finally {
      setUploadingAsset(null);
    }
  }

  function addTemplate() {
    const next: PublicationTemplate = {
      id: `tpl-${Date.now()}`,
      name: "Novo modelo de publicação",
      channel: "all",
      body: "{{titulo}}\n\nPor {{preco_promocional}} {{cupom}}\n{{link}}\n\n*Link de afiliado — preço sujeito a alteração.",
      cta: "Acesse o link oficial",
      hashtags: "#achadinhos #ofertas",
    };
    setTemplates((prev) => [...prev, next]);
  }

  function updateTemplate(index: number, patch: Partial<PublicationTemplate>) {
    setTemplates((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item))
    );
  }

  function removeTemplate(index: number) {
    setTemplates((prev) => prev.filter((_, idx) => idx !== index));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFeedback(null);

    startTransition(async () => {
      const res = await updateBrandSettingsAction({
        full_name: fullName,
        profile_name: profileName,
        instagram_handle: instagramHandle,
        ...(logoPath !== undefined ? { logo_url: logoPath } : {}),
        ...(avatarPath !== undefined ? { avatar_url: avatarPath } : {}),
        primary_color: primaryColor,
        secondary_color: secondaryColor,
        accent_color: accentColor,
        typography_font: typographyFont,
        publication_templates: templates,
      });

      setFeedback({ ok: res.ok, message: res.message });
      if (res.ok) {
        router.refresh();
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {feedback ? (
        <Alert tone={feedback.ok ? "success" : "danger"}>{feedback.message}</Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Identidade e Perfil */}
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center gap-2">
              <UserCircle2 className="h-4 w-4 text-slate-600" />
              <CardTitle>Perfil e identidade base</CardTitle>
            </div>
            <CardDescription>
              Personalize o sistema com a identidade do seu Instagram — nenhuma marca fixa é
              imposta.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="profile_name" className="mb-1.5">
                  Nome do perfil / marca *
                </Label>
                <Input
                  id="profile_name"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder="Nome exibido no painel"
                  required
                />
              </div>
              <div>
                <Label htmlFor="instagram_handle" className="mb-1.5">
                  Perfil do Instagram (@)
                </Label>
                <Input
                  id="instagram_handle"
                  value={instagramHandle}
                  onChange={(e) => setInstagramHandle(e.target.value)}
                  placeholder="@seu_instagram"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="full_name" className="mb-1.5">
                  Nome do proprietário
                </Label>
                <Input
                  id="full_name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Seu nome completo"
                />
              </div>
              <div>
                <Label className="mb-1.5">E-mail da conta</Label>
                <Input value={userEmail} disabled />
              </div>
            </div>

            {/* Uploads de Logotipo e Imagem de Perfil */}
            <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Logotipo</Label>
                <div className="flex items-center gap-3">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                    {logoPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={logoPreview}
                        alt="Prévia do logotipo"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="h-5 w-5 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/svg+xml"
                      onChange={(e) => handleAssetUpload("logo", e)}
                      disabled={uploadingAsset !== null}
                      className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 py-1 file:text-xs file:font-medium"
                    />
                    <p className="text-[11px] text-slate-400">
                      {uploadingAsset === "logo"
                        ? "Enviando logotipo..."
                        : "PNG, JPG, WebP ou SVG (até 5 MB)"}
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Imagem de perfil</Label>
                <div className="flex items-center gap-3">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-slate-200 bg-slate-50">
                    {avatarPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={avatarPreview}
                        alt="Prévia da imagem de perfil"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UserCircle2 className="h-6 w-6 text-slate-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleAssetUpload("avatar", e)}
                      disabled={uploadingAsset !== null}
                      className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-slate-100 file:px-2.5 py-1 file:text-xs file:font-medium"
                    />
                    <p className="text-[11px] text-slate-400">
                      {uploadingAsset === "avatar"
                        ? "Enviando avatar..."
                        : "Foto do perfil do Instagram (até 5 MB)"}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Preview ao vivo da identidade visual */}
        <Card>
          <CardHeader>
            <CardTitle>Pré-visualização</CardTitle>
            <CardDescription>Como sua identidade aparece no sistema</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div
              className="rounded-xl border border-slate-200 p-4"
              style={{ backgroundColor: secondaryColor }}
            >
              <div className="flex items-center gap-3">
                {logoPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={logoPreview}
                    alt="Logo"
                    className="h-10 w-10 rounded-lg border border-white/50 object-cover"
                  />
                ) : (
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-lg text-xs font-bold"
                    style={{
                      backgroundColor: primaryColor,
                      color: getContrastingTextColor(primaryColor),
                    }}
                  >
                    {profileName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p
                    className="truncate text-sm font-semibold"
                    style={{ color: getContrastingTextColor(secondaryColor) }}
                  >
                    {profileName}
                  </p>
                  <p
                    className="truncate text-xs opacity-75"
                    style={{ color: getContrastingTextColor(secondaryColor) }}
                  >
                    {instagramHandle ? `@${instagramHandle.replace(/^@/, "")}` : "@seu_perfil"}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <span
                  className="inline-flex rounded-lg px-3 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: primaryColor,
                    color: getContrastingTextColor(primaryColor),
                  }}
                >
                  Botão principal
                </span>
                <span
                  className="inline-flex rounded-lg px-3 py-1.5 text-xs font-medium text-white"
                  style={{ backgroundColor: accentColor }}
                >
                  Destaque
                </span>
              </div>
            </div>

            <div className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-600">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800">
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                Segurança da conta
              </div>
              <p className="mt-1">
                Seus arquivos de marca são salvos em bucket privado no Supabase Storage com acesso
                restrito por RLS ao seu usuário.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Cores e Tipografia */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-slate-600" />
              <CardTitle>Cores principais e secundárias</CardTitle>
            </div>
            <CardDescription>
              Defina a paleta alinhada ao seu perfil do Instagram
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <Label className="mb-1.5">Cor principal</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                />
                <Input
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <Label className="mb-1.5">Cor secundária</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                />
                <Input
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <Label className="mb-1.5">Cor de destaque</Label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="h-10 w-12 cursor-pointer rounded-lg border border-slate-200 bg-white p-1"
                />
                <Input
                  value={accentColor}
                  onChange={(e) => setAccentColor(e.target.value)}
                  className="font-mono text-xs"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Type className="h-4 w-4 text-slate-600" />
              <CardTitle>Tipografia</CardTitle>
            </div>
            <CardDescription>Escolha a família tipográfica aplicada à interface</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select
              value={typographyFont}
              onChange={(e) => setTypographyFont(e.target.value as TypographyFontKey)}
              aria-label="Selecionar tipografia"
            >
              {TYPOGRAPHY_OPTIONS.map((font) => (
                <option key={font.key} value={font.key}>
                  {font.label} — {font.description}
                </option>
              ))}
            </Select>
            <div className="flex flex-wrap gap-1.5">
              {TYPOGRAPHY_OPTIONS.map((font) => (
                <Badge
                  key={font.key}
                  tone={typographyFont === font.key ? "brand" : "neutral"}
                >
                  {font.label}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Modelos de publicação */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-slate-600" />
              <CardTitle>Modelos de publicação</CardTitle>
            </div>
            <CardDescription>
              Variáveis disponíveis:{" "}
              <code className="font-mono">{"{{titulo}}"}</code>,{" "}
              <code className="font-mono">{"{{preco_original}}"}</code>,{" "}
              <code className="font-mono">{"{{preco_promocional}}"}</code>,{" "}
              <code className="font-mono">{"{{cupom}}"}</code> e{" "}
              <code className="font-mono">{"{{link}}"}</code>.
            </CardDescription>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={addTemplate}>
            <Plus className="h-3.5 w-3.5" />
            Adicionar modelo
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          {templates.length === 0 ? (
            <p className="text-xs text-slate-500">
              Nenhum modelo cadastrado. Clique em &quot;Adicionar modelo&quot; para criar templates
              reutilizáveis de legenda.
            </p>
          ) : (
            templates.map((tpl, idx) => (
              <div
                key={tpl.id}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Label className="mb-1">Nome do modelo</Label>
                    <Input
                      value={tpl.name}
                      onChange={(e) => updateTemplate(idx, { name: e.target.value })}
                    />
                  </div>
                  <div className="sm:w-64">
                    <Label className="mb-1">Canal alvo</Label>
                    <Select
                      value={tpl.channel}
                      onChange={(e) =>
                        updateTemplate(idx, {
                          channel: e.target.value as SocialChannelType | "all",
                        })
                      }
                    >
                      <option value="all">Todos os canais</option>
                      <option value="instagram_business_feed">Instagram Feed</option>
                      <option value="instagram_business_stories">Instagram Stories</option>
                      <option value="whatsapp_business_status">WhatsApp Status</option>
                      <option value="whatsapp_business_group">WhatsApp Grupos</option>
                      <option value="whatsapp_official_api">WhatsApp API Oficial</option>
                    </Select>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => removeTemplate(idx)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  </Button>
                </div>

                <div>
                  <Label className="mb-1">Corpo da legenda</Label>
                  <Textarea
                    rows={4}
                    value={tpl.body}
                    onChange={(e) => updateTemplate(idx, { body: e.target.value })}
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <Label className="mb-1">Chamada para ação (CTA)</Label>
                    <Input
                      value={tpl.cta}
                      onChange={(e) => updateTemplate(idx, { cta: e.target.value })}
                    />
                  </div>
                  <div>
                    <Label className="mb-1">Hashtags</Label>
                    <Input
                      value={tpl.hashtags}
                      onChange={(e) => updateTemplate(idx, { hashtags: e.target.value })}
                    />
                  </div>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" size="lg" disabled={isPending || uploadingAsset !== null}>
          <Save className="h-4 w-4" />
          {isPending ? "Salvando configurações..." : "Salvar identidade visual"}
        </Button>
      </div>
    </form>
  );
}
