import { describe, expect, it } from "vitest";
import {
  computePublicationContentHash,
  createSignedOAuthState,
  decryptSecret,
  encryptSecret,
  verifySignedOAuthState,
} from "@/lib/security/crypto";
import { evaluatePublicationCompliance } from "@/lib/compliance/validator";
import { computeNextRetryIso, parseSaoPauloDateTimeToIso } from "@/lib/scheduler/timezone";
import { buildPublicationIdempotencyKey } from "@/lib/scheduler/timezone.server";
import { buildWhatsAppAssistedShare } from "@/lib/social/whatsapp";

describe("Fase 3 — Segurança de tokens OAuth e integridade de aprovação", () => {
  it("criptografa e descriptografa tokens OAuth com AES-256-GCM sem perda", () => {
    const key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    const encrypted = encryptSecret("EAAG_test_token_value", key);
    expect(encrypted.ciphertext).not.toContain("EAAG");
    expect(decryptSecret(encrypted, key)).toBe("EAAG_test_token_value");
  });

  it("valida assinatura HMAC-SHA256 do state OAuth e rejeita manipulação", () => {
    const secret = "test_oauth_state_secret_key_123456";
    const state = createSignedOAuthState(
      { userId: "user-123", nonce: "abc", issuedAt: Date.now() },
      secret
    );
    const valid = verifySignedOAuthState(state, secret);
    expect(valid.valid).toBe(true);
    expect(valid.userId).toBe("user-123");

    const tampered = verifySignedOAuthState(`${state}x`, secret);
    expect(tampered.valid).toBe(false);
  });

  it("11 e 12. Bloqueia publicação sem aprovação e invalida aprovação após edição do conteúdo", () => {
    const baseInput = {
      caption: "Fone Bluetooth em oferta! #publi Link de afiliado — preço sujeito a alteração.",
      mediaUrls: ["https://cdn.example.com/art.png"],
      mediaType: "image" as const,
      socialChannelId: "chan-ig-feed",
      channelPlatform: "instagram" as const,
      channelType: "instagram_business_feed" as const,
      affiliateLinkId: "link-1",
      affiliateUrl: "https://meli.la/abc",
      marketplaceSlug: "mercadolivre" as const,
      productPriceConfirmed: true,
      productPromoPrice: 129.9,
      productCouponCode: null,
      productImagePermissionConfirmed: true,
      rules: [],
    };

    // Sem aprovação -> bloqueado
    const unapproved = evaluatePublicationCompliance({
      ...baseInput,
      status: "pending_approval",
      approvedBy: null,
      approvedContentHash: null,
    });
    expect(unapproved.canAutoPublish).toBe(false);
    expect(unapproved.blockingIssues.some((i) => i.code === "APPROVAL_REQUIRED")).toBe(true);

    // Aprovado com hash válido -> liberado
    const approvedHash = computePublicationContentHash({
      caption: baseInput.caption,
      mediaUrls: baseInput.mediaUrls,
      socialChannelId: baseInput.socialChannelId,
      affiliateLinkId: baseInput.affiliateLinkId,
      mediaType: baseInput.mediaType,
    });
    const approved = evaluatePublicationCompliance({
      ...baseInput,
      status: "approved",
      approvedBy: "owner-1",
      approvedContentHash: approvedHash,
    });
    expect(approved.canAutoPublish).toBe(true);
    expect(approved.approvalValid).toBe(true);

    // Editado após aprovação -> hash diverge -> bloqueado exigindo nova aprovação!
    const editedAfterApproval = evaluatePublicationCompliance({
      ...baseInput,
      caption: `${baseInput.caption} Texto alterado depois!`,
      status: "approved",
      approvedBy: "owner-1",
      approvedContentHash: approvedHash,
    });
    expect(editedAfterApproval.canAutoPublish).toBe(false);
    expect(
      editedAfterApproval.blockingIssues.some((i) => i.code === "APPROVAL_INVALIDATED_BY_EDIT")
    ).toBe(true);
  });

  it("bloqueia publicação automática quando regra obrigatória não foi confirmada ou falta divulgação", () => {
    const captionNoDisclosure = "Confira este produto hoje por R$ 99,90!";
    const hash = computePublicationContentHash({
      caption: captionNoDisclosure,
      mediaUrls: ["https://cdn.example.com/art.png"],
      socialChannelId: "chan-ig",
      affiliateLinkId: "link-1",
      mediaType: "image",
    });

    const res = evaluatePublicationCompliance({
      status: "approved",
      approvedBy: "owner-1",
      approvedContentHash: hash,
      caption: captionNoDisclosure,
      mediaUrls: ["https://cdn.example.com/art.png"],
      mediaType: "image",
      socialChannelId: "chan-ig",
      channelPlatform: "instagram",
      channelType: "instagram_business_feed",
      affiliateLinkId: "link-1",
      affiliateUrl: "https://amzn.to/abc",
      marketplaceSlug: "amazon",
      productPriceConfirmed: false,
      productPromoPrice: 99.9,
      productCouponCode: null,
      productImagePermissionConfirmed: true,
      rules: [
        {
          rule_code: "AMAZON_CHANNEL_CONFIRM",
          title: "Confirmar canal autorizado Amazon",
          severity: "blocking",
          channel_platform: "instagram",
          confirmed_by_owner: false,
          is_active: true,
        },
      ],
    });

    expect(res.canAutoPublish).toBe(false);
    const codes = res.blockingIssues.map((i) => i.code);
    expect(codes).toContain("MISSING_AFFILIATE_DISCLOSURE");
    expect(codes).toContain("UNCONFIRMED_PRICE_IN_CAPTION");
    expect(codes).toContain("UNCONFIRMED_RULE_AMAZON_CHANNEL_CONFIRM");
  });
});

describe("Fase 3 — Motor de agendamento (America/Sao_Paulo), idempotência e WhatsApp assistido", () => {
  it("6 e 9. Converte horário America/Sao_Paulo, gera chave de idempotência determinística e backoff", () => {
    const iso = parseSaoPauloDateTimeToIso("2026-12-01T14:30");
    expect(iso).toBe("2026-12-01T17:30:00.000Z");

    const k1 = buildPublicationIdempotencyKey({
      publicationJobId: "job-1",
      approvedContentHash: "hash-abc",
      channelId: "ch-1",
      scheduledForIso: iso,
    });
    const k2 = buildPublicationIdempotencyKey({
      publicationJobId: "job-1",
      approvedContentHash: "hash-abc",
      channelId: "ch-1",
      scheduledForIso: iso,
    });
    expect(k1).toBe(k2);

    const retry1 = new Date(computeNextRetryIso(1, 0)).getTime();
    const retry2 = new Date(computeNextRetryIso(2, 0)).getTime();
    expect(retry2).toBeGreaterThan(retry1);
  });

  it("10. Monta compartilhamento assistido do WhatsApp preservando link de afiliado e aviso oficial", () => {
    const affiliate = "https://www.amazon.com.br/dp/B0BSHF7WHW?tag=meuperfil-20&linkCode=ll1";
    const share = buildWhatsAppAssistedShare({
      mode: "group",
      productTitle: "Echo Dot",
      caption: "Achadinho do dia! #publi Como associado da Amazon, ganho com compras qualificadas.",
      affiliateUrl: affiliate,
    });

    expect(share.messageText).toContain(affiliate);
    expect(share.waMeUrl).toContain("https://wa.me/?text=");
    expect(share.disclaimer).toContain("não envia livremente em grupos");
  });
});
