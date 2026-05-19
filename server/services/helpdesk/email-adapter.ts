// Task #2445 — Email adapter: parse Resend Inbound payload → ingest as ticket.
// Re-uses signature verification from webhooks-resend-inbound conventions
// (svix HMAC). Threading via In-Reply-To / References → matches existing
// channelExternalId. New conversation creates a ticket; reply appends.

import { createHmac, timingSafeEqual } from "crypto";
import { logger } from "../../logger";
import { isOutboundBlocked, makeResend } from "../../lib/outbound-guard";
import { createTicket, appendMessage, findTicketByExternalId, findCustomerForTicket, reserveInboundIdempotencyKey } from "./ticket-store";

const TAG = "HelpdeskEmail";

interface ResendInboundEmail {
  from?: string | { email?: string; name?: string } | null;
  to?: string | string[] | null;
  subject?: string | null;
  text?: string | null;
  html?: string | null;
  email_id?: string | null;
  message_id?: string | null;
  in_reply_to?: string | null;
  headers?: Array<{ name?: string; value?: string }> | Record<string, string> | null;
}

export interface ResendInboundPayload {
  type?: string;
  data?: ResendInboundEmail | null;
}

export function verifySvixSignature(
  rawBody: Buffer,
  headers: { svixId?: string; svixTimestamp?: string; svixSignature?: string },
  secret: string,
): boolean {
  if (!headers.svixId || !headers.svixTimestamp || !headers.svixSignature) return false;
  const secretKey = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  let key: Buffer;
  try { key = Buffer.from(secretKey, "base64"); } catch { return false; }
  const toSign = `${headers.svixId}.${headers.svixTimestamp}.${rawBody.toString("utf8")}`;
  const computed = createHmac("sha256", key).update(toSign).digest("base64");
  const expected = `v1,${computed}`;
  for (const cand of headers.svixSignature.split(" ").map((s) => s.trim()).filter(Boolean)) {
    if (cand.length === expected.length) {
      try { if (timingSafeEqual(Buffer.from(cand), Buffer.from(expected))) return true; } catch { /* */ }
    }
  }
  return false;
}

function readHeader(headers: ResendInboundEmail["headers"], name: string): string | null {
  if (!headers) return null;
  const target = name.toLowerCase();
  if (Array.isArray(headers)) {
    for (const h of headers) if (h?.name?.toLowerCase() === target && typeof h.value === "string") return h.value;
    return null;
  }
  for (const [k, v] of Object.entries(headers)) if (k.toLowerCase() === target && typeof v === "string") return v;
  return null;
}

function parseFrom(raw: ResendInboundEmail["from"]): { address: string; name: string | null } {
  if (!raw) return { address: "", name: null };
  if (typeof raw === "object") return { address: String(raw.email ?? "").trim(), name: raw.name ?? null };
  const s = String(raw).trim();
  const m = s.match(/^(.*?)<\s*([^>]+)\s*>\s*$/);
  if (m) return { address: m[2].trim(), name: m[1].replace(/"/g, "").trim() || null };
  return { address: s, name: null };
}

function parseReferences(headerValue: string | null): string[] {
  if (!headerValue) return [];
  return headerValue.split(/\s+/).map((s) => s.replace(/^<|>$/g, "").trim()).filter(Boolean);
}

function htmlToText(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface SendEmailReplyArgs {
  tenantId: string;
  ticketId: string;
  toEmail: string;
  toName?: string | null;
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
  inReplyTo?: string | null;
  references?: string[];
}

export interface SendEmailReplyResult {
  ok: boolean;
  externalMessageId?: string;
  error?: string;
  // Task #2841 — true når Resend ikke er konfigurert eller når
  // BLOCK_OUTBOUND_COMMS er på (dev/test-modus). Vi logger payloaden
  // og returnerer et syntetisk id slik at reply-flyten fortsatt
  // appendMessage-er og UI-et kan vise dry-run-merkelappen.
  dryRun?: boolean;
  // Task #2843 — fra-/til-adresse som faktisk ble brukt (eller ville
  // blitt brukt ved dry-run), slik at agenten i ticket-tråden ser hvor
  // svaret gikk.
  from?: string;
  to?: string;
  // Task #2844 — Forklarer hvorfor sendingen ikke nådde kunden. Brukes
  // av retry-scheduleren for å skille mellom "transient Resend nede"
  // (`resend_unavailable`, skal prøves på nytt) og "outbound globalt
  // blokkert i dev" (`outbound_blocked`, skal ikke prøves på nytt).
  reason?: "resend_unavailable" | "outbound_blocked" | "missing_recipient";
}

function ensureSubjectRe(subject: string): string {
  const trimmed = subject.trim();
  if (/^re:\s*/i.test(trimmed)) return trimmed;
  return `Re: ${trimmed}`;
}

export async function sendEmailReply(args: SendEmailReplyArgs): Promise<SendEmailReplyResult> {
  const toEmail = args.toEmail?.trim();
  if (!toEmail) return { ok: false, error: "missing_recipient", reason: "missing_recipient" };

  const subject = ensureSubjectRe(args.subject || "(uten emne)");
  const refsList = (args.references ?? []).filter(Boolean);
  const headers: Record<string, string> = {};
  if (args.inReplyTo) headers["In-Reply-To"] = args.inReplyTo;
  if (refsList.length) {
    headers["References"] = refsList
      .map((r) => (r.startsWith("<") ? r : `<${r}>`))
      .join(" ");
  }

  // Test-modus #1: outbound globalt blokkert (dev/test).
  if (isOutboundBlocked()) {
    const syntheticId = `dryrun_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    // Vi forsøker fortsatt å hente from-adressen fra credentialen slik
    // at dry-run-loggen viser hvilken avsender svaret ville hatt.
    const { requireConnectorSettings: req1 } = await import("../../lib/replit-connector");
    const settings1 = await req1("resend").catch(() => null) as
      | { from_email?: string }
      | null;
    const from1 = settings1?.from_email ?? "noreply@hefnerholdings.com";
    logger.info(TAG, "sendEmailReply dry-run (outbound blocked)", {
      tenantId: args.tenantId,
      ticketId: args.ticketId,
      to: toEmail,
      from: from1,
      subject,
      bodyLength: args.bodyText.length,
      syntheticMessageId: syntheticId,
    });
    return {
      ok: true,
      dryRun: true,
      externalMessageId: syntheticId,
      from: from1,
      to: toEmail,
      reason: "outbound_blocked",
    };
  }

  // Test-modus #2: Resend-credentialen er ikke konfigurert.
  const { requireConnectorSettings } = await import("../../lib/replit-connector");
  const settings = await requireConnectorSettings("resend").catch(() => null) as
    | { api_key?: string; from_email?: string }
    | null;
  if (!settings?.api_key) {
    const syntheticId = `dryrun_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const fromFallback = settings?.from_email ?? "noreply@hefnerholdings.com";
    logger.warn(TAG, "sendEmailReply dry-run (resend not configured)", {
      tenantId: args.tenantId,
      ticketId: args.ticketId,
      to: toEmail,
      from: fromFallback,
      subject,
      syntheticMessageId: syntheticId,
    });
    return {
      ok: true,
      dryRun: true,
      externalMessageId: syntheticId,
      from: fromFallback,
      to: toEmail,
      reason: "resend_unavailable",
    };
  }

  const from = settings.from_email ?? "noreply@hefnerholdings.com";
  try {
    const client = makeResend(settings.api_key);
    const html = args.bodyHtml ?? `<p>${args.bodyText.replace(/\n/g, "<br/>")}</p>`;
    const res = await client.emails.send({
      from,
      to: toEmail,
      subject,
      text: args.bodyText,
      html,
      headers: Object.keys(headers).length ? headers : undefined,
    } as Parameters<ReturnType<typeof makeResend>["emails"]["send"]>[0]);
    const data = (res as { data?: { id?: string } | null; error?: { message?: string } | null });
    if (data?.error) {
      return { ok: false, error: data.error.message ?? "resend_error" };
    }
    const id = data?.data?.id ?? null;
    // makeResend gir id="blocked_dev" når BLOCK_OUTBOUND_COMMS=true — det
    // er allerede dekket av isOutboundBlocked()-grenen over, men vi tar
    // det også her som en sikkerhetslinje.
    if (id === "blocked_dev") {
      return {
        ok: true,
        dryRun: true,
        externalMessageId: id,
        from,
        to: toEmail,
        reason: "outbound_blocked",
      };
    }
    return { ok: true, externalMessageId: id ?? undefined, from, to: toEmail };
  } catch (err) {
    logger.warn(TAG, "sendEmailReply kastet", {
      ticketId: args.ticketId,
      error: String(err),
    });
    return { ok: false, error: String(err instanceof Error ? err.message : err) };
  }
}

export interface IngestEmailArgs {
  tenantId: string;
  payload: ResendInboundPayload;
}

export interface IngestEmailResult {
  ok: boolean;
  ignored?: string;
  ticketId?: string;
  messageId?: string;
  ticketCreated?: boolean;
}

export async function ingestEmail(args: IngestEmailArgs): Promise<IngestEmailResult> {
  const data = args.payload.data ?? null;
  if (!data) return { ok: true, ignored: "no_data" };

  const from = parseFrom(data.from);
  if (!from.address) return { ok: false, ignored: "missing_from" };

  const subject = data.subject ?? "(uten emne)";
  const messageIdHeader = readHeader(data.headers, "Message-Id");
  const inReplyToHeader = readHeader(data.headers, "In-Reply-To");
  const referencesHeader = readHeader(data.headers, "References");

  const providerMessageId = data.email_id ?? data.message_id ?? messageIdHeader ?? `${Date.now()}@resend`;
  const inReplyTo = data.in_reply_to ?? inReplyToHeader ?? null;
  const references = parseReferences(referencesHeader);

  // Idempotency by provider message-id.
  const fresh = await reserveInboundIdempotencyKey(args.tenantId, "email", providerMessageId);
  if (!fresh) {
    logger.info(TAG, "duplicate inbound dropped", { providerMessageId });
    return { ok: true, ignored: "duplicate" };
  }

  const body = data.text ?? (data.html ? htmlToText(data.html) : "");
  const customerId = await findCustomerForTicket(args.tenantId, from.address, null);

  // Threading: try in_reply_to and each reference id.
  let existing = null as Awaited<ReturnType<typeof findTicketByExternalId>>;
  for (const candidate of [inReplyTo, ...references].filter(Boolean) as string[]) {
    existing = await findTicketByExternalId(args.tenantId, "email", candidate);
    if (existing) break;
  }

  if (existing) {
    const msg = await appendMessage({
      tenantId: args.tenantId,
      ticketId: existing.id,
      authorKind: "customer",
      bodyText: body || "(tom melding)",
      bodyHtml: data.html ?? null,
      channelMessageId: providerMessageId,
    });
    return { ok: true, ticketId: existing.id, messageId: msg.id, ticketCreated: false };
  }

  const ticket = await createTicket({
    tenantId: args.tenantId,
    subject,
    channel: "email",
    channelExternalId: providerMessageId,
    contactEmail: from.address,
    contactName: from.name,
    customerId,
  });
  const msg = await appendMessage({
    tenantId: args.tenantId,
    ticketId: ticket.id,
    authorKind: "customer",
    bodyText: body || "(tom melding)",
    bodyHtml: data.html ?? null,
    channelMessageId: providerMessageId,
  });
  return { ok: true, ticketId: ticket.id, messageId: msg.id, ticketCreated: true };
}
