// Task #1892 — Innboks P2: Inbound e-post + SMS + AI-kategori.
//
// Felles helper for inbound-webhooks (Resend + Twilio). Matcher en
// inbound-melding mot en eksisterende `support_threads`-rad eller
// oppretter en ny tråd. Skriver inbound-meldingen til
// `communication_logs` (for utboks + Kunde-Hub) og `support_messages`
// (for tråd-visning), og oppdaterer `lastCustomerMessageAt` på tråden.
//
// AI-kategori-utledning ved nye tråder gjenbruker mønsteret fra
// `routes/support.ts:aiMatchFaq` — best-effort med OpenAI
// gpt-4o-mini, fallback til "default" + medium ved feil.
//
// Auto-kvittering ("vi har mottatt din henvendelse") sendes idempotent
// per tråd: `support_messages.metadata.autoAck=true` markerer den
// utgående auto-svar-meldingen, og ny inbound på samme tråd sender
// ikke ny auto-ack.

import { and, desc, eq, gte, ilike, or, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import {
  customers,
  supportThreads,
  supportMessages,
  communicationLogs,
} from "@shared/schema";
import { storage } from "../storage";
import { getDefaultTemplate, interpolateTemplate } from "../email-templates-defaults";

const TAG = "InboundThreadResolver";

export type SupportChannel = "email" | "sms";

export interface ResolveOrCreateThreadInput {
  channel: SupportChannel;
  /** Avsenderens e-post eller telefonnummer (E.164). */
  fromAddress: string;
  /** Mottaker hos oss (vår support-adresse / SMS-kortnummer). Lagres på inbound-loggen. */
  toAddress?: string | null;
  /** Subject (e-post). For SMS er dette tom/null. */
  subject?: string | null;
  /** Provider-side message-id på inbound-meldingen (Resend email_id / Twilio sid). */
  providerMessageId?: string | null;
  /** In-Reply-To-headeren fra inbound-eposten. */
  inReplyTo?: string | null;
  /** Eventuelle ekstra header-id-er (References-headeren). */
  references?: string[];
  /** Selve melding-teksten (kan være lang — vi sanitizer før lagring). */
  body: string;
  /** Visningsnavn fra avsender, om kjent (e-post: From-displayName). */
  fromName?: string | null;
}

export interface ResolveOrCreateThreadResult {
  threadId: string;
  isNew: boolean;
  matchKind: "in_reply_to" | "subject_recent" | "phone_recent" | "new";
  customerId: string | null;
  communicationLogId: string;
  supportMessageId: string;
  /** Tråd-rad som den ser ut etter inbound-skrivingen. */
  thread: typeof supportThreads.$inferSelect;
}

const EMAIL_LOOKBACK_DAYS = 30;
const SMS_LOOKBACK_DAYS = 14;
const MAX_BODY_BYTES = 64 * 1024; // 64 KB sanitize-cap

// Task #1913 — Spam-/loop-vern for inbound webhooks.
//
// Resend Inbound og Twilio Inbound kaller `resolveOrCreateThread` for
// alle payloader som passerer signaturverifisering. Uten ekstra
// guards kunne en forwardet bounce eller en auto-reply-loop spawne
// uendelig mange tomme tråder + auto-acks. `evaluateInboundGuards`
// kjøres FØR resolver-en og dropper meldinger som matcher:
//
//  1. **self_reply**: avsender = en av VÅRE egne outbound-adresser
//     (f.eks. `support@betakaroten.plus`, `noreply@…`). Disse oppstår
//     når en mottaker sin epost-server speiler videre eller når en
//     auto-responder svarer på vår noreply-adresse.
//
//  2. **auto_generated**: e-post med `Auto-Submitted: auto-*`,
//     `Precedence: bulk|junk|auto_reply|list`, `List-Unsubscribe`
//     eller `X-Auto-Response-Suppress` headers. Disse er per RFC 3834
//     genererte meldinger som ikke skal threades — vi logger dem som
//     audit-spor men oppretter ikke ny tråd.
//
//  3. **rate_limited**: en avsender som har skapt mer enn N nye
//     tråder den siste timen (default 10, override via
//     `INBOUND_THREAD_RATE_LIMIT_PER_HOUR`) blir droppet til
//     time-vinduet ruller videre. Forhindrer thread-floods fra
//     misbruk eller bounce-loops.
//
// Webhookene returnerer 200 OK med `dropped: <reason>` i body slik at
// avsendende provider ikke retrier. Hvert drop får en
// `inbound_<channel>_dropped` rad i `communication_logs` for
// revisjonsspor og innsikt.

const SUPPORT_OUTBOUND_FALLBACK = [
  "support@betakaroten.plus",
  "noreply@betakaroten.plus",
];

function listOurOutboundAddresses(): Set<string> {
  const out = new Set<string>();
  const push = (val: string | undefined | null) => {
    if (!val) return;
    // Trekk ut bare adressedelen ("Navn <addr@x>" → "addr@x").
    const cleaned = String(val).trim();
    const m = cleaned.match(/<\s*([^>]+)\s*>\s*$/);
    const addr = (m ? m[1] : cleaned).trim().toLowerCase();
    if (addr && addr.includes("@")) out.add(addr);
  };
  push(process.env.SUPPORT_INBOUND_EMAIL);
  push(process.env.RESEND_FROM_EMAIL);
  for (const fallback of SUPPORT_OUTBOUND_FALLBACK) push(fallback);
  // Komma-separert override for ekstra adresser.
  const extra = process.env.SUPPORT_OUTBOUND_ADDRESSES;
  if (extra) {
    for (const part of extra.split(",")) push(part);
  }
  return out;
}

function pickHeader(
  headers: Record<string, string> | undefined | null,
  name: string,
): string | null {
  if (!headers) return null;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target && typeof v === "string") return v;
  }
  return null;
}

function isAutoGenerated(headers: Record<string, string> | undefined | null): boolean {
  if (!headers) return false;
  const autoSubmitted = pickHeader(headers, "Auto-Submitted");
  if (autoSubmitted && autoSubmitted.trim().toLowerCase() !== "no") {
    return true;
  }
  const precedence = pickHeader(headers, "Precedence");
  if (precedence) {
    const v = precedence.trim().toLowerCase();
    if (v === "bulk" || v === "junk" || v === "list" || v === "auto_reply") return true;
  }
  if (pickHeader(headers, "List-Unsubscribe")) return true;
  if (pickHeader(headers, "X-Auto-Response-Suppress")) return true;
  if (pickHeader(headers, "X-Autoreply")) return true;
  if (pickHeader(headers, "X-Autorespond")) return true;
  return false;
}

function getRateLimitPerHour(): number {
  const raw = process.env.INBOUND_THREAD_RATE_LIMIT_PER_HOUR;
  const n = raw ? Number(raw) : NaN;
  if (Number.isFinite(n) && n > 0) return Math.floor(n);
  return 10;
}

async function countRecentThreadsBySender(
  channel: SupportChannel,
  fromAddress: string,
): Promise<number> {
  const cutoff = new Date(Date.now() - 60 * 60 * 1000);
  try {
    const [row] = await db
      .select({ n: sql<number>`COUNT(*)::int` })
      .from(supportThreads)
      .where(
        and(
          eq(supportThreads.channel, channel),
          gte(supportThreads.createdAt, cutoff),
          channel === "email"
            ? sql`LOWER(${supportThreads.metadata} ->> 'recipientAddress') = ${fromAddress.toLowerCase()}`
            : sql`${supportThreads.metadata} ->> 'recipientAddress' = ${fromAddress}`,
        ),
      );
    return Number(row?.n ?? 0);
  } catch (err) {
    logger.warn(TAG, "rate-limit count failed", { error: String(err) });
    return 0;
  }
}

export type InboundGuardReason =
  | "self_reply"
  | "auto_generated"
  | "rate_limited"
  | "empty_body";

export interface InboundGuardInput {
  channel: SupportChannel;
  fromAddress: string;
  toAddress?: string | null;
  subject?: string | null;
  providerMessageId?: string | null;
  body?: string;
  /** Email-headers (case-insensitive). Brukes til auto-submitted-deteksjon. */
  headers?: Record<string, string> | null;
}

export interface InboundGuardResult {
  drop: boolean;
  reason?: InboundGuardReason;
  detail?: string;
}

export async function evaluateInboundGuards(
  input: InboundGuardInput,
): Promise<InboundGuardResult> {
  const fromAddress = (input.fromAddress ?? "").trim();
  if (!fromAddress) return { drop: false };

  // 1. Self-reply — vår egen outbound-adresse svarer "tilbake" til oss.
  if (input.channel === "email") {
    const ours = listOurOutboundAddresses();
    if (ours.has(fromAddress.toLowerCase())) {
      return { drop: true, reason: "self_reply", detail: fromAddress.toLowerCase() };
    }
  }

  // 2. Auto-generert (RFC 3834 + bulk/list-headere).
  if (input.channel === "email" && isAutoGenerated(input.headers ?? null)) {
    return { drop: true, reason: "auto_generated" };
  }

  // 3. Tom melding — bounces og forwarded auto-replies har ofte ingen
  //    meningsfull body. Vi tråder ikke disse; resolver-en ville ellers
  //    skrevet "(tom melding)" som synlig kunde-svar i innboksen.
  //    Sanitize-stripping speiler `sanitizeBody()` i resolver-en.
  const cleanedBody = String(input.body ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .trim();
  if (cleanedBody.length === 0) {
    return { drop: true, reason: "empty_body" };
  }

  // 4. Per-sender rate-limit.
  const limit = getRateLimitPerHour();
  const recent = await countRecentThreadsBySender(input.channel, fromAddress);
  if (recent >= limit) {
    return { drop: true, reason: "rate_limited", detail: `count=${recent} limit=${limit}` };
  }

  return { drop: false };
}

/** Skriver en audit-rad i communication_logs for et droppet inbound-payload. */
export async function logDroppedInbound(
  input: InboundGuardInput,
  result: InboundGuardResult,
): Promise<void> {
  if (!result.drop || !result.reason) return;
  try {
    await storage.createCommunicationLog({
      channel: input.channel,
      type: input.channel === "email" ? "inbound_email_dropped" : "inbound_sms_dropped",
      recipientAddress: input.toAddress ?? "support",
      recipientName: null,
      senderAddress: input.fromAddress,
      subject: input.subject ?? null,
      htmlContent: null,
      textContent: input.body ? input.body.slice(0, 4000) : null,
      status: "dropped",
      relatedEntityType: null,
      relatedEntityId: null,
      metadata: {
        direction: "inbound",
        droppedReason: result.reason,
        droppedDetail: result.detail ?? null,
        providerMessageId: input.providerMessageId ?? null,
        from: input.fromAddress,
        to: input.toAddress ?? null,
      },
    });
  } catch (err) {
    logger.warn(TAG, "failed to write dropped-inbound audit log", {
      error: String(err),
      reason: result.reason,
    });
  }
}

function sanitizeBody(raw: string): string {
  // Strip control-chars (utenom \n, \r, \t) og kapp lengden.
  let cleaned = String(raw ?? "");
  // eslint-disable-next-line no-control-regex
  cleaned = cleaned.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "");
  if (Buffer.byteLength(cleaned, "utf8") > MAX_BODY_BYTES) {
    cleaned = cleaned.slice(0, MAX_BODY_BYTES) + "\n\n[avkortet]";
  }
  return cleaned.trim();
}

export function normalizeSubject(subject: string | null | undefined): string {
  if (!subject) return "";
  return subject
    .replace(/^(\s*(re|sv|svar|fwd|vs|aw)\s*:\s*)+/i, "")
    .trim()
    .toLowerCase();
}

async function findCustomerByContact(
  channel: SupportChannel,
  address: string,
): Promise<string | null> {
  try {
    const lower = address.toLowerCase();
    if (channel === "email") {
      const [c] = await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.email, lower))
        .limit(1);
      return c?.id ?? null;
    }
    const [c] = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.phone, address))
      .limit(1);
    return c?.id ?? null;
  } catch (err) {
    logger.warn(TAG, "customer lookup failed", { error: String(err) });
    return null;
  }
}

async function findThreadByInReplyTo(
  inReplyTo: string,
  references: string[],
): Promise<string | null> {
  // Inbound webhooks normaliserer typisk bort angle-brackets før de kaller
  // oss, men utgående svar fra `admin-support-threads.ts` lagrer
  // `providerMessageId` på rfc-form (`<id@domain>`) — så når en kundes svar
  // har `In-Reply-To: <id@domain>`, blir kandidaten den bare formen mens
  // den lagrede verdien har brackets. Vi prøver derfor BÅDE bare og
  // bracket-form for hver kandidat så threading matcher i begge retninger.
  const stripped = [inReplyTo, ...references]
    .filter(Boolean)
    .map((s) => s.replace(/^<|>$/g, ""));
  const candidates = Array.from(
    new Set(stripped.flatMap((s) => [s, `<${s}>`])),
  );
  if (candidates.length === 0) return null;
  try {
    // Match enten på support_messages.metadata.providerMessageId (utgående
    // mail vi sendte tidligere) eller på communication_logs.metadata
    // (samme felt, eldre messages skrevet før P1 var ferdig).
    for (const id of candidates) {
      const [hit] = await db
        .select({ threadId: supportMessages.threadId })
        .from(supportMessages)
        .where(
          or(
            sql`${supportMessages.metadata} ->> 'providerMessageId' = ${id}`,
            sql`${supportMessages.metadata} ->> 'inReplyToId' = ${id}`,
          ),
        )
        .orderBy(desc(supportMessages.createdAt))
        .limit(1);
      if (hit?.threadId) return hit.threadId;
      // Fallback: communication_logs kobling.
      const [logHit] = await db
        .select({ id: supportMessages.threadId })
        .from(supportMessages)
        .innerJoin(communicationLogs, eq(communicationLogs.id, supportMessages.communicationLogId))
        .where(sql`${communicationLogs.metadata} ->> 'providerMessageId' = ${id}`)
        .orderBy(desc(supportMessages.createdAt))
        .limit(1);
      if (logHit?.id) return logHit.id;
    }
  } catch (err) {
    logger.warn(TAG, "in-reply-to lookup failed", { error: String(err) });
  }
  return null;
}

async function findThreadBySubjectAndFrom(
  fromAddress: string,
  subject: string | null,
): Promise<string | null> {
  const norm = normalizeSubject(subject);
  if (!norm) return null;
  const cutoff = new Date(Date.now() - EMAIL_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  try {
    const [hit] = await db
      .select({ id: supportThreads.id })
      .from(supportThreads)
      .where(
        and(
          eq(supportThreads.channel, "email"),
          gte(supportThreads.createdAt, cutoff),
          // Subject-match (fjern Re:/Sv: prefiks og ignorer case).
          ilike(supportThreads.subject, `%${norm}%`),
          // Fra-adresse må matche enten kunden på tråden eller
          // metadata.recipientAddress (lagres av bootstrap + ny tråd).
          sql`(
            LOWER(${supportThreads.metadata} ->> 'recipientAddress') = ${fromAddress.toLowerCase()}
            OR EXISTS (
              SELECT 1 FROM customers cu
               WHERE cu.id = ${supportThreads.customerId}
                 AND LOWER(cu.email) = ${fromAddress.toLowerCase()}
            )
          )`,
        ),
      )
      .orderBy(desc(supportThreads.lastCustomerMessageAt), desc(supportThreads.createdAt))
      .limit(1);
    return hit?.id ?? null;
  } catch (err) {
    logger.warn(TAG, "subject+from lookup failed", { error: String(err) });
    return null;
  }
}

async function findThreadByPhone(phone: string): Promise<string | null> {
  const cutoff = new Date(Date.now() - SMS_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  try {
    const [hit] = await db
      .select({ id: supportThreads.id })
      .from(supportThreads)
      .where(
        and(
          eq(supportThreads.channel, "sms"),
          gte(supportThreads.createdAt, cutoff),
          sql`(
            ${supportThreads.metadata} ->> 'recipientAddress' = ${phone}
            OR EXISTS (
              SELECT 1 FROM customers cu
               WHERE cu.id = ${supportThreads.customerId}
                 AND cu.phone = ${phone}
            )
          )`,
        ),
      )
      .orderBy(desc(supportThreads.lastCustomerMessageAt), desc(supportThreads.createdAt))
      .limit(1);
    return hit?.id ?? null;
  } catch (err) {
    logger.warn(TAG, "phone lookup failed", { error: String(err) });
    return null;
  }
}

export interface AiCategoryResult {
  slaCategory: string;
  priority: "low" | "normal" | "high" | "urgent";
  reasoning?: string;
}

const VALID_CATEGORIES = new Set(["frakt", "refusjon", "faktura", "reklamasjon", "ordre", "default"]);
const VALID_PRIORITIES = new Set(["low", "normal", "high", "urgent"]);

// Eksportert + overstyrbar for tester.
export const __aiCategoryDeps: { run: (subject: string, body: string) => Promise<AiCategoryResult> } = {
  run: defaultAiCategoryRun,
};

export async function defaultAiCategoryRun(subject: string, body: string): Promise<AiCategoryResult> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return { slaCategory: "default", priority: "normal", reasoning: "no_api_key" };
  }
  try {
    const { default: OpenAI } = await import("openai");
    const openai = new OpenAI({ apiKey });
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      max_completion_tokens: 200,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content:
            "Du klassifiserer kundeservice-henvendelser for en norsk nettbutikk. Svar KUN med JSON: {\"slaCategory\":\"frakt|refusjon|faktura|reklamasjon|ordre|default\",\"priority\":\"low|normal|high|urgent\"}.",
        },
        {
          role: "user",
          content: `Emne: ${subject || "(ingen)"}\n\nMelding:\n${body.slice(0, 1500)}`,
        },
      ],
    });
    const text = response.choices[0]?.message?.content || "";
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      const parsed = JSON.parse(m[0]) as { slaCategory?: string; priority?: string };
      const slaCategory = VALID_CATEGORIES.has(String(parsed.slaCategory)) ? String(parsed.slaCategory) : "default";
      const priority = VALID_PRIORITIES.has(String(parsed.priority))
        ? (String(parsed.priority) as AiCategoryResult["priority"])
        : "normal";
      return { slaCategory, priority };
    }
  } catch (err) {
    logger.warn(TAG, "AI category inference failed", { error: String(err) });
  }
  return { slaCategory: "default", priority: "normal", reasoning: "fallback" };
}

export async function inferInboundCategory(
  subject: string | null,
  body: string,
): Promise<AiCategoryResult> {
  // Task #1911: fail-soft — hvis __aiCategoryDeps.run kaster (f.eks. fordi
  // OpenAI er nede / nettverksfeil / 5xx), skal vi IKKE la inbound-routingen
  // krasje. Returnér default-kategorien så tråden fortsatt opprettes med
  // priority="normal" og slaCategory="default".
  try {
    return await __aiCategoryDeps.run(subject ?? "", body);
  } catch (err) {
    logger.warn(TAG, "inferInboundCategory fallback (deps threw)", {
      error: String(err),
    });
    return { slaCategory: "default", priority: "normal", reasoning: "deps_threw" };
  }
}

export async function resolveOrCreateThread(
  input: ResolveOrCreateThreadInput,
): Promise<ResolveOrCreateThreadResult> {
  const channel = input.channel;
  const fromAddress = (input.fromAddress ?? "").trim();
  if (!fromAddress) throw new Error("fromAddress required");
  const sanitizedBody = sanitizeBody(input.body ?? "");
  const subject = input.subject ?? null;
  const providerMessageId = input.providerMessageId ?? null;
  const inReplyTo = (input.inReplyTo ?? "").trim();
  const references = (input.references ?? []).filter(Boolean);

  // 1. Tråd-resolusjon — In-Reply-To → subject+from → telefon → ny.
  let threadId: string | null = null;
  let matchKind: ResolveOrCreateThreadResult["matchKind"] = "new";
  if (channel === "email") {
    if (inReplyTo || references.length > 0) {
      threadId = await findThreadByInReplyTo(inReplyTo, references);
      if (threadId) matchKind = "in_reply_to";
    }
    if (!threadId) {
      threadId = await findThreadBySubjectAndFrom(fromAddress, subject);
      if (threadId) matchKind = "subject_recent";
    }
  } else if (channel === "sms") {
    threadId = await findThreadByPhone(fromAddress);
    if (threadId) matchKind = "phone_recent";
  }

  const customerId = await findCustomerByContact(channel, fromAddress);

  // 2. Opprett tråd ved miss.
  let isNew = false;
  let aiCategory: AiCategoryResult | null = null;
  if (!threadId) {
    isNew = true;
    aiCategory = await inferInboundCategory(subject, sanitizedBody);
    const subjectForRow = subject?.trim() || (channel === "sms" ? `SMS fra ${fromAddress}` : `Henvendelse fra ${fromAddress}`);
    const [created] = await db
      .insert(supportThreads)
      .values({
        frontId: null,
        customerId,
        channel,
        subject: subjectForRow,
        // Task #1892: nye inbound-tråder får status='new' så admin kan
        // skille mellom uadresserte saker og åpne saker en agent allerede
        // har plukket. status-kolonnen er en åpen `text`-kolonne (ingen
        // enum-constraint), så det er trygt å innføre en ny verdi her.
        status: "new",
        priority: aiCategory.priority,
        slaCategory: aiCategory.slaCategory,
        lastCustomerMessageAt: new Date(),
        metadata: {
          source: "inbound",
          isNew: true,
          recipientAddress: fromAddress,
          recipientName: input.fromName ?? null,
          aiCategory: aiCategory.slaCategory,
          aiPriority: aiCategory.priority,
          aiReasoning: aiCategory.reasoning ?? null,
        },
      })
      .returning();
    threadId = created.id;
  }

  // 3. Skriv inbound-loggen + support_messages.
  const log = await storage.createCommunicationLog({
    channel,
    type: channel === "email" ? "inbound_email" : "inbound_sms",
    recipientAddress: input.toAddress ?? "support",
    recipientName: null,
    senderAddress: fromAddress,
    subject: subject ?? null,
    htmlContent: null,
    textContent: sanitizedBody,
    status: "received",
    relatedEntityType: "support_thread",
    relatedEntityId: threadId,
    metadata: {
      direction: "inbound",
      providerMessageId,
      inReplyTo: inReplyTo || null,
      references,
      from: fromAddress,
      to: input.toAddress ?? null,
      threadId,
      matchKind,
    },
  });

  const [msg] = await db
    .insert(supportMessages)
    .values({
      threadId: threadId!,
      direction: "in",
      channel,
      body: sanitizedBody || "(tom melding)",
      sender: fromAddress,
      communicationLogId: log.id,
      metadata: {
        providerMessageId,
        inReplyTo: inReplyTo || null,
        references,
        matchKind,
      },
    })
    .returning();

  // 4. Oppdater lastCustomerMessageAt + status (re-open hvis closed/resolved).
  const [updated] = await db
    .update(supportThreads)
    .set({
      lastCustomerMessageAt: new Date(),
      // Re-åpne ved nytt kunde-svar på en lukket sak.
      status: sql`CASE WHEN ${supportThreads.status} IN ('resolved','closed') THEN 'open' ELSE ${supportThreads.status} END`,
    })
    .where(eq(supportThreads.id, threadId!))
    .returning();

  return {
    threadId: threadId!,
    isNew,
    matchKind,
    customerId,
    communicationLogId: log.id,
    supportMessageId: msg.id,
    thread: updated,
  };
}

// ---------------------------------------------------------------------
// Auto-kvittering — idempotent per tråd.
// ---------------------------------------------------------------------

export interface SendAutoAckInput {
  threadId: string;
  channel: SupportChannel;
  toAddress: string;
  recipientName?: string | null;
  /** Inbound-meldingens emne (bare brukt for e-post-svar-emne). */
  originalSubject?: string | null;
  /** Hvis caller allerede vet at tråden er ny — sparer en lookup. */
  forceSend?: boolean;
}

export interface SendAutoAckResult {
  sent: boolean;
  reason?: string;
}

/** Sjekker om en utgående auto-ack allerede finnes på tråden. */
async function hasAutoAck(threadId: string): Promise<boolean> {
  try {
    const [hit] = await db
      .select({ id: supportMessages.id })
      .from(supportMessages)
      .where(
        and(
          eq(supportMessages.threadId, threadId),
          eq(supportMessages.direction, "out"),
          sql`${supportMessages.metadata} ->> 'autoAck' = 'true'`,
        ),
      )
      .limit(1);
    return !!hit;
  } catch {
    return false;
  }
}

const DEFAULT_AUTO_ACK_BODY_EMAIL =
  "Hei!\n\nTakk for at du tok kontakt. Vi har mottatt henvendelsen din og kommer tilbake til deg så snart som mulig — vanligvis innen én virkedag.\n\nVennlig hilsen\nKundeservice";

const DEFAULT_AUTO_ACK_BODY_SMS =
  "Hei! Vi har mottatt meldingen din og svarer så snart vi kan. Hilsen Kundeservice.";

export async function sendSupportAutoAck(
  input: SendAutoAckInput,
): Promise<SendAutoAckResult> {
  if (!input.forceSend) {
    if (await hasAutoAck(input.threadId)) {
      return { sent: false, reason: "already_acked" };
    }
  }

  // Hent malen — admin-overstyring (email_templates) trumfer default.
  // Begge bærer `subject` + `htmlContent`, og vi interpolerer
  // {{firstName}} / {{originalSubject}} / {{supportEmail}} per
  // template-kontrakten i email-templates-defaults.ts.
  const cleanedOriginal = (input.originalSubject ?? "").replace(/^(re|sv|svar|fwd|vs|aw)\s*:\s*/i, "").trim();
  const firstName =
    (input.recipientName ?? "").split(/\s+/)[0]?.trim() ||
    (input.toAddress.includes("@") ? input.toAddress.split("@")[0] : "") ||
    "der";
  const variables: Record<string, string> = {
    firstName,
    originalSubject: cleanedOriginal || "Henvendelsen din",
    supportEmail: process.env.SUPPORT_INBOUND_EMAIL || "support@betakaroten.plus",
  };

  let subjectTemplate: string;
  let bodyTemplate: string;
  if (input.channel === "email") {
    let tpl: { subject: string; htmlContent: string; isActive?: boolean | null } | null = null;
    try {
      const dbTpl = await storage.getEmailTemplateByType("support_auto_ack");
      if (dbTpl && dbTpl.isActive !== false && dbTpl.htmlContent && dbTpl.subject) {
        tpl = { subject: dbTpl.subject, htmlContent: dbTpl.htmlContent, isActive: dbTpl.isActive };
      }
    } catch { /* ignore — fall back to default */ }
    if (!tpl) {
      const def = getDefaultTemplate("support_auto_ack");
      if (def) tpl = { subject: def.subject, htmlContent: def.htmlContent };
    }
    subjectTemplate = tpl?.subject ?? `Re: {{originalSubject}} — vi har mottatt henvendelsen din`;
    bodyTemplate = tpl?.htmlContent ?? DEFAULT_AUTO_ACK_BODY_EMAIL;
  } else {
    subjectTemplate = "";
    bodyTemplate = DEFAULT_AUTO_ACK_BODY_SMS;
  }

  const subject = interpolateTemplate(subjectTemplate, variables);
  const body = interpolateTemplate(bodyTemplate, variables);

  let providerMessageId: string | null = null;
  let sendStatus: "sent" | "failed" = "sent";
  let errorMessage: string | null = null;

  try {
    if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
      // Dev / test-modus: ikke initialiser Resend/Twilio-klienter — bare
      // marker som "sent" og skriv autoAck-flagget. Sikrer at idempotens-
      // testene fungerer uten ekte API-nøkler.
      sendStatus = "sent";
    } else if (input.channel === "email") {
      const { getResendClient } = await import("../email");
      const { client, fromEmail } = await getResendClient();
      const result = await client.emails.send({
        from: fromEmail || "Ditt Produkt <noreply@betakaroten.plus>",
        to: input.toAddress,
        subject,
        // body kan være ren tekst eller HTML — Resend håndterer begge via
        // hhv. text/html-feltet. Vi sender som html for enkelhets skyld
        // (default-malen er enkel tekst).
        html: body.includes("<") ? body : `<pre style="font-family:inherit;white-space:pre-wrap">${body}</pre>`,
      });
      providerMessageId = result?.data?.id ?? null;
    } else {
      const { sendSmsRaw } = await import("../sms");
      const result = await sendSmsRaw({ to: input.toAddress, body });
      providerMessageId = result.providerSid;
    }
  } catch (err) {
    sendStatus = "failed";
    errorMessage = err instanceof Error ? err.message : String(err);
    logger.warn(TAG, "auto-ack send failed", { error: errorMessage, channel: input.channel });
  }

  // Skriv utgående logg + support_messages med autoAck=true (idempotens-flag).
  const log = await storage.createCommunicationLog({
    channel: input.channel,
    type: input.channel === "email" ? "support_auto_ack" : "support_auto_ack_sms",
    recipientAddress: input.toAddress,
    recipientName: input.recipientName ?? null,
    senderAddress: null,
    subject: input.channel === "email" ? subject : null,
    htmlContent: input.channel === "email" ? body : null,
    textContent: input.channel === "email" ? null : body,
    status: sendStatus,
    errorMessage,
    relatedEntityType: "support_thread",
    relatedEntityId: input.threadId,
    metadata: {
      direction: "outbound",
      autoAck: true,
      provider: input.channel === "email" ? "resend" : "twilio",
      providerMessageId,
    },
  });

  // Idempotens-flagget settes BARE når sendingen faktisk lyktes —
  // ellers vil neste inbound på samme tråd lov-lig prøve å sende
  // auto-ack-en på nytt. communication_logs-raden lagres uansett
  // (også for failed) så vi har et revisjonsspor.
  await db.insert(supportMessages).values({
    threadId: input.threadId,
    direction: "out",
    channel: input.channel,
    body,
    sender: "auto-ack",
    communicationLogId: log.id,
    metadata: {
      autoAck: sendStatus === "sent",
      autoAckAttempt: true,
      providerMessageId,
      sendStatus,
      errorMessage,
    },
  });

  await db
    .update(supportThreads)
    .set({ lastAgentMessageAt: new Date() })
    .where(eq(supportThreads.id, input.threadId));

  return { sent: sendStatus === "sent" };
}
