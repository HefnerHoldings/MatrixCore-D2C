// Task #2501 — Adapter for Instagram DM + TikTok DM. Konverterer
// innkommende webhook-payload til ticket-message via `appendMessage` /
// `createTicket`, og eksponerer `sendSocialDmReply` for outbound svar
// fra agentens reply-flyt.
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  helpdeskChannelCredentials,
  helpdeskInboundIdempotency,
  helpdeskTickets,
} from "@shared/schema";
import { logger } from "../../logger";
import { appendMessage, createTicket, findCustomerForTicket } from "./ticket-store";

const TAG = "SocialDmAdapter";

export interface InboundSocialMessage {
  tenantId: string;
  provider: "instagram_dm" | "facebook_dm" | "tiktok_dm";
  externalAccountId: string;        // vår side / page id
  conversationId: string;            // sender / channel-thread id
  externalMessageId: string;
  contactHandle: string | null;
  contactName: string | null;
  bodyText: string;
}

export async function ingestSocialDm(input: InboundSocialMessage): Promise<{ ticketId: string; deduped: boolean } | null> {
  // Idempotens: samme externalMessageId må ikke gi to ticket-messages.
  try {
    await db.insert(helpdeskInboundIdempotency).values({
      tenantId: input.tenantId,
      channel: input.provider,
      externalId: input.externalMessageId,
    });
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (msg.includes("helpdesk_inbound_idem_uq")) {
      return { ticketId: "", deduped: true };
    }
    throw err;
  }

  // Finn aktiv ticket for samme conversationId, ellers opprett.
  const [existing] = await db.select().from(helpdeskTickets)
    .where(and(
      eq(helpdeskTickets.tenantId, input.tenantId),
      eq(helpdeskTickets.channel, input.provider),
      eq(helpdeskTickets.channelExternalId, input.conversationId),
    )).limit(1);

  let ticketId: string;
  if (existing && existing.status !== "closed" && existing.status !== "solved") {
    ticketId = existing.id;
  } else {
    const customerId = await findCustomerForTicket(input.tenantId, null, null);
    const ticket = await createTicket({
      tenantId: input.tenantId,
      subject: input.bodyText.slice(0, 80) || `${input.provider} fra ${input.contactHandle ?? "ukjent"}`,
      channel: input.provider,
      channelExternalId: input.conversationId,
      contactHandle: input.contactHandle,
      contactName: input.contactName,
      customerId,
      metadata: { externalAccountId: input.externalAccountId },
    });
    ticketId = ticket.id;
  }

  await appendMessage({
    tenantId: input.tenantId,
    ticketId,
    authorKind: "customer",
    bodyText: input.bodyText,
    channelMessageId: input.externalMessageId,
  });
  return { ticketId, deduped: false };
}

async function getCredential(tenantId: string, provider: "instagram_dm" | "facebook_dm" | "tiktok_dm", externalAccountId: string) {
  const [row] = await db.select().from(helpdeskChannelCredentials)
    .where(and(
      eq(helpdeskChannelCredentials.tenantId, tenantId),
      eq(helpdeskChannelCredentials.provider, provider),
      eq(helpdeskChannelCredentials.externalAccountId, externalAccountId),
    )).limit(1);
  return row ?? null;
}

// Task #2842 — Eksponer test-modus-status for et DM-kanal-credential så
// ticket-detalj-endepunktet kan varsle agenten FØR de trykker "Send svar"
// at svaret blir logget som dry-run i stedet for å nå kunden.
export async function getChannelTestModeStatus(
  tenantId: string,
  provider: "instagram_dm" | "facebook_dm" | "tiktok_dm",
  externalAccountId: string,
): Promise<{ hasCredential: boolean; testMode: boolean }> {
  const cred = await getCredential(tenantId, provider, externalAccountId);
  if (!cred) return { hasCredential: false, testMode: false };
  return { hasCredential: true, testMode: cred.testMode === true };
}

export interface SendDmResult {
  ok: boolean;
  externalMessageId?: string;
  error?: string;
  // Task #2805 — true når credentialen står i test-modus og vi
  // logget payload i stedet for å kalle Graph/TikTok.
  dryRun?: boolean;
  // Task #2846 — speil e-post-adapterens leverings-detaljer slik at
  // ticket-tråden viser hvilken side/konto svaret ble sendt fra,
  // hvilken samtale/PSID det gikk til, og hvorfor en dry-run trigget.
  from?: string;
  to?: string;
  reason?: string;
}

export async function sendSocialDmReply(args: {
  tenantId: string;
  provider: "instagram_dm" | "facebook_dm" | "tiktok_dm";
  externalAccountId: string;
  conversationId: string;       // sender id (IG/FB) eller chat id (TikTok)
  bodyText: string;
}): Promise<SendDmResult> {
  const cred = await getCredential(args.tenantId, args.provider, args.externalAccountId);
  if (!cred) return { ok: false, error: "missing_credential", to: args.conversationId };

  // Task #2846 — "from" vises i ticket-tråden: foretrekk lagret display-
  // navn (f.eks. "Ditt Produkt IG") og fall tilbake til side-/konto-id.
  const fromLabel = cred.displayName?.trim() || cred.externalAccountId;

  // Task #2805 — test-modus: hopp over alle eksterne Graph/TikTok-kall.
  // Logg payloaden og returner et syntetisk svar-objekt slik at reply-
  // flyten (audit, ticket-melding, UI-bekreftelse) fortsatt fungerer.
  if (cred.testMode) {
    const syntheticId = `dryrun_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    logger.info(TAG, "sendSocialDmReply test-modus — payload ikke sendt", {
      tenantId: args.tenantId,
      provider: args.provider,
      externalAccountId: args.externalAccountId,
      conversationId: args.conversationId,
      bodyPreview: args.bodyText.slice(0, 200),
      bodyLength: args.bodyText.length,
      syntheticMessageId: syntheticId,
    });
    return {
      ok: true,
      dryRun: true,
      externalMessageId: syntheticId,
      from: fromLabel,
      to: args.conversationId,
      reason: "test_mode",
    };
  }

  if (!cred.accessToken) return { ok: false, error: "missing_credential", from: fromLabel, to: args.conversationId };

  try {
    if (args.provider === "instagram_dm") {
      // Meta Graph API — Send messages.
      const url = `https://graph.facebook.com/v19.0/${encodeURIComponent(cred.externalAccountId)}/messages`;
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "instagram",
          recipient: { id: args.conversationId },
          message: { text: args.bodyText },
          access_token: cred.accessToken,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: `meta:${r.status}:${(j as { error?: { message?: string } })?.error?.message ?? "unknown"}`, from: fromLabel, to: args.conversationId };
      return { ok: true, externalMessageId: (j as { message_id?: string }).message_id, from: fromLabel, to: args.conversationId };
    }
    if (args.provider === "facebook_dm") {
      // Task #2762 — Facebook Messenger Send API (Meta Graph). Page-id
      // er externalAccountId, recipient.id er PSID-en til kunden
      // (lagret som conversationId i ticket).
      const url = `https://graph.facebook.com/v19.0/${encodeURIComponent(cred.externalAccountId)}/messages`;
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "messenger",
          recipient: { id: args.conversationId },
          message: { text: args.bodyText },
          messaging_type: "RESPONSE",
          access_token: cred.accessToken,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: `meta:${r.status}:${(j as { error?: { message?: string } })?.error?.message ?? "unknown"}`, from: fromLabel, to: args.conversationId };
      return { ok: true, externalMessageId: (j as { message_id?: string }).message_id, from: fromLabel, to: args.conversationId };
    }
    if (args.provider === "tiktok_dm") {
      // TikTok Business Messaging API.
      const url = "https://business-api.tiktok.com/open_api/v1.3/message/send/";
      const r = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Access-Token": cred.accessToken,
        },
        body: JSON.stringify({
          business_account_id: cred.externalAccountId,
          conversation_id: args.conversationId,
          message: { type: "text", text: args.bodyText },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: `tiktok:${r.status}`, from: fromLabel, to: args.conversationId };
      const data = j as { data?: { message_id?: string }; message?: string; code?: number };
      if (data.code && data.code !== 0) return { ok: false, error: `tiktok:${data.code}:${data.message}`, from: fromLabel, to: args.conversationId };
      return { ok: true, externalMessageId: data.data?.message_id, from: fromLabel, to: args.conversationId };
    }
  } catch (err) {
    logger.warn(TAG, "sendSocialDmReply kastet", { error: String(err) });
    return { ok: false, error: String(err), from: fromLabel, to: args.conversationId };
  }
  return { ok: false, error: "unsupported_provider", from: fromLabel, to: args.conversationId };
}
