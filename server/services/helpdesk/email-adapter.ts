// Task #2445 — Email adapter: parse Resend Inbound payload → ingest as ticket.
// Re-uses signature verification from webhooks-resend-inbound conventions
// (svix HMAC). Threading via In-Reply-To / References → matches existing
// channelExternalId. New conversation creates a ticket; reply appends.

import { createHmac, timingSafeEqual } from "crypto";
import { logger } from "../../logger";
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
