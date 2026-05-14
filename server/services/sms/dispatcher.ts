// Task #629 — SMS-dispatcher for ordre-bundne SMS-er.
//
// Speiler `EmailDispatcher` (server/services/email/dispatcher.ts) sin
// idempotens-modell, men for SMS via Twilio. Bruker `sms_outbox` med
// UNIQUE (related_order_id, kind) som backstop slik at en re-POST av
// f.eks. /api/admin/orders/:id/shipping-label ikke fører til duplikat-SMS
// — selv ved samtidige requests.
//
// Flyt:
//   1) Last ordre + kunde + front-kontekst.
//   2) Slå opp eksisterende sms_outbox-rad for (orderId, kind).
//      - status `sent`/`sending`        -> returner `duplicate`
//      - status `skipped` (no_consent)  -> returner `skipped`
//      - status `failed`                -> slett raden, vi prøver på nytt
//   3) Sjekk samtykke i consent_log: hvis `transactional === false`
//      eller `marketing === false` er eksplisitt satt for kunden, hopp
//      over og lagre `skipped` med årsak. (`undefined` = lov å sende.)
//   4) Reservér en outbox-rad med status `sending` (UNIQUE-conflict
//      håndteres som `duplicate`).
//   5) Render mal-body fra `sms-templates-defaults.ts` med variabler.
//   6) Send via Twilio (gjenbruker fra-nummer fra `server/sms.ts`).
//   7) Oppdater outbox-raden med `sent` + providerSid + segmentCount.
//
// Feilen logges men kaster aldri ut av kalleren — varsling er best-effort
// og må aldri velte selve shipping-label-flyten.

import twilio from "twilio";
import { and, eq } from "drizzle-orm";
import { db } from "../../db";
import {
  orders,
  customers,
  consentLog,
  smsOutbox,
  type Order,
  type Customer,
  type SmsOutbox,
} from "@shared/schema";
import { logger } from "../../logger";
import {
  getResolvedSmsTemplate,
  interpolateSmsTemplate,
} from "../../sms-templates-defaults";

const TAG = "SmsDispatcher";

export interface SendOrderSmsArgs {
  kind: string;
  orderId: string;
  variables?: Record<string, string>;
  // Overstyr mottaker (admin-tester osv.).
  recipientOverride?: string;
}

export interface SmsDispatchResult {
  outboxId: string | null;
  providerSid: string | null;
  status: "sent" | "failed" | "skipped" | "duplicate" | "blocked_dev";
  reason?: string;
}

interface TwilioCredentials {
  accountSid: string;
  apiKey: string;
  apiKeySecret: string;
  phoneNumber: string;
  authToken?: string;
}

let cachedTwilio: TwilioCredentials | null = null;

async function getTwilioCredentials(): Promise<TwilioCredentials> {
  if (cachedTwilio) return cachedTwilio;
  const { requireConnectorSettings } = await import("../../lib/replit-connector");
  const settings = await requireConnectorSettings("twilio");
  if (!settings.account_sid || !settings.api_key || !settings.api_key_secret) {
    throw new Error("Twilio not connected");
  }
  cachedTwilio = {
    accountSid: settings.account_sid,
    apiKey: settings.api_key,
    apiKeySecret: settings.api_key_secret,
    phoneNumber: settings.phone_number,
    authToken: settings.auth_token,
  };
  return cachedTwilio;
}

function formatNorwegianPhone(phone: string): string {
  let cleaned = phone.replace(/\s+/g, "").replace(/[^+\d]/g, "");
  if (cleaned.startsWith("00")) cleaned = "+" + cleaned.slice(2);
  if (!cleaned.startsWith("+")) {
    if (cleaned.startsWith("47")) cleaned = "+" + cleaned;
    else cleaned = "+47" + cleaned;
  }
  return cleaned;
}

async function loadOrder(orderId: string): Promise<Order | null> {
  const [row] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  return row ?? null;
}

async function loadCustomer(customerId: string | null): Promise<Customer | null> {
  if (!customerId) return null;
  const [row] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  return row ?? null;
}

/**
 * Sjekk om kunden har eksplisitt slått av `transactional`- eller
 * `marketing`-samtykke. Returnerer `null` hvis vi har lov til å sende,
 * eller en tekstlig årsak hvis vi må hoppe over.
 *
 * NB: `undefined` (ingen rad / ikke nevnt i purposes) tolkes som "lov å
 * sende" — fraktvarsler er transaksjonelle og er default-på.
 */
// Task #1045 — kinds som regnes som "tracking-SMS" og som derfor kan
// slås av separat via `purposes.tracking_sms = false` uten at kunden
// mister andre transaksjonelle SMS-er (faktura, fraktlapp osv.).
const TRACKING_SMS_KINDS = new Set<string>([
  "shipment_out_for_delivery_sms",
  "shipment_delivered_sms",
  "withdrawal_returned_at_warehouse_sms",
]);

async function consentBlockReason(
  customerId: string | null,
  frontId: string | null,
  kind: string,
): Promise<string | null> {
  if (!customerId) return null;
  const conditions = [
    eq(consentLog.customerId, customerId),
    eq(consentLog.isCurrent, true),
  ];
  if (frontId) conditions.push(eq(consentLog.frontId, frontId));
  const [latest] = await db
    .select()
    .from(consentLog)
    .where(and(...conditions))
    .limit(1);
  if (!latest) return null;
  const purposes = (latest.purposes as Record<string, boolean> | null) ?? {};
  if (purposes.transactional === false) return "consent_transactional_off";
  if (purposes.marketing === false) return "consent_marketing_off";
  // Task #1045 — finkornet opt-out kun for tracking-varsler. Default
  // (undefined) = lov å sende; eksplisitt false = hopp over.
  if (TRACKING_SMS_KINDS.has(kind) && purposes.tracking_sms === false) {
    return "consent_tracking_sms_off";
  }
  return null;
}

async function buildSmsVariables(args: {
  order: Order;
  customer: Customer | null;
  extra?: Record<string, string>;
}): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  out.orderNumber = args.order.wooOrderId ?? args.order.id;
  out.firstName =
    args.customer?.firstName?.trim() ||
    args.order.firstName?.trim() ||
    "kunde";
  // Fjern karakterer som er upassende i SMS (newlines, kontroll-tegn).
  out.firstName = out.firstName.replace(/[\r\n\t]+/g, " ").slice(0, 40);
  // Task #2248 — front-aware brand-tokens før template-spesifikke vars
  // slik at {{brandName}} / {{brandUrl}} i sms-templates-defaults.ts
  // resolverer per-tenant og ikke etterlater literal placeholders.
  try {
    const { resolveFrontBrand } = await import("../front-brand");
    const brand = await resolveFrontBrand(args.order.frontId ?? null);
    out.brandName = brand.brandName;
    out.brandUrl = brand.brandUrl;
    out.brandFromEmail = brand.brandFromEmail;
  } catch {
    // best-effort — interpolatoren erstatter manglende variabler med tomt
  }
  if (args.extra) {
    for (const [k, v] of Object.entries(args.extra)) out[k] = v;
  }
  return out;
}

/**
 * Task #786 — direkte SMS uten ordre-binding. Brukes av re-bestillings-
 * invitasjoner (kanalen er kunde-bundet, ikke ordre-bundet) og andre
 * fremtidige "kalde" varslingsflyter. Skipper smsOutbox-idempotens og
 * consent-sjekk — kalleren har ansvar for begge deler.
 */
export async function sendDirectSms(args: {
  to: string;
  body: string;
  kind: string;
}): Promise<SmsDispatchResult> {
  let recipient: string;
  try {
    recipient = formatNorwegianPhone(args.to);
  } catch {
    return { outboxId: null, providerSid: null, status: "skipped", reason: "invalid_phone" };
  }
  // Task #634 — respekter STOP/opt-out også på direkte SMS (kalde
  // invitasjoner, re-bestillinger osv.). Hvis nummeret er på
  // suppressions-listen returnerer vi `skipped` uten å kalle Twilio.
  try {
    const { storage } = await import("../../storage");
    if (await storage.isSmsSuppressed(recipient)) {
      logger.info(TAG, "sendDirectSms skipped — recipient_opted_out", {
        kind: args.kind,
        to: recipient.slice(0, -4) + "****",
      });
      return {
        outboxId: null,
        providerSid: null,
        status: "skipped",
        reason: "recipient_opted_out",
      };
    }
  } catch (err) {
    logger.warn(TAG, "suppression check failed (sendDirectSms) — fail-open", {
      error: String(err),
    });
  }
  try {
    const creds = await getTwilioCredentials();
    if (!creds.phoneNumber) throw new Error("Twilio from-number ikke konfigurert");
    const client = twilio(creds.apiKey, creds.apiKeySecret, { accountSid: creds.accountSid });
    const { blockTwilioSend } = await import("../../lib/outbound-guard");
    if (blockTwilioSend(recipient)) {
      return { outboxId: null, providerSid: null, status: "blocked_dev" };
    }
    const sent = await client.messages.create({
      body: args.body,
      from: creds.phoneNumber,
      to: recipient,
    });
    logger.info(TAG, `Direkte SMS sendt (${args.kind}) til ${recipient.slice(0, -4)}****`);
    return { outboxId: null, providerSid: sent.sid, status: "sent" };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logger.warn(TAG, "sendDirectSms feilet", { kind: args.kind, error: reason });
    return { outboxId: null, providerSid: null, status: "failed", reason };
  }
}

/**
 * Send en ordre-bundet SMS. Idempotent på (orderId, kind).
 */
export async function sendOrderSms(args: SendOrderSmsArgs): Promise<SmsDispatchResult> {
  const order = await loadOrder(args.orderId);
  if (!order) {
    return { outboxId: null, providerSid: null, status: "skipped", reason: "order_not_found" };
  }

  const recipientRaw = args.recipientOverride ?? order.phone;
  if (!recipientRaw) {
    return { outboxId: null, providerSid: null, status: "skipped", reason: "no_phone" };
  }
  let recipient: string;
  try {
    recipient = formatNorwegianPhone(recipientRaw);
  } catch {
    return { outboxId: null, providerSid: null, status: "skipped", reason: "invalid_phone" };
  }

  const customer = await loadCustomer(order.customerId);
  const frontId = order.frontId ?? null;

  // Task #634 — Sjekk suppressions-listen før Twilio-kall. Hvis kunden
  // har svart STOP (eller manuelt blitt lagt til i sms_suppressions)
  // hopper vi over og persisterer en `skipped`-rad i sms_outbox slik at
  // idempotens-sjekken ikke ber consent-/suppression-oppslaget igjen
  // ved neste forsøk.
  let isSuppressed = false;
  try {
    const { storage: storageMod } = await import("../../storage");
    isSuppressed = await storageMod.isSmsSuppressed(recipient);
  } catch (err) {
    logger.warn(TAG, "suppression check failed — fail-open", {
      orderId: args.orderId,
      kind: args.kind,
      error: String(err),
    });
  }

  // Idempotens — sjekk for eksisterende rad før dyre operasjoner.
  const [existing] = await db
    .select()
    .from(smsOutbox)
    .where(and(
      eq(smsOutbox.relatedOrderId, args.orderId),
      eq(smsOutbox.kind, args.kind),
    ))
    .limit(1);
  if (existing) {
    if (existing.status === "sent" || existing.status === "sending") {
      return {
        outboxId: existing.id,
        providerSid: existing.providerSid ?? null,
        status: "duplicate",
        reason: "already_sent",
      };
    }
    if (existing.status === "skipped") {
      return {
        outboxId: existing.id,
        providerSid: null,
        status: "skipped",
        reason: existing.lastError ?? "previously_skipped",
      };
    }
    // Failed — slett og prøv på nytt med fersk attempt-spor.
    await db.delete(smsOutbox).where(eq(smsOutbox.id, existing.id));
  }

  const tpl = await getResolvedSmsTemplate(args.kind);
  if (!tpl) {
    return { outboxId: null, providerSid: null, status: "skipped", reason: "no_template" };
  }

  const consentReason = isSuppressed
    ? "recipient_opted_out"
    : await consentBlockReason(order.customerId, frontId, args.kind);
  if (consentReason) {
    // Persistér en `skipped`-rad slik at idempotens-sjekken over
    // returnerer `skipped` på neste forsøk i stedet for å spamme
    // consent-oppslaget.
    try {
      const [skipped] = await db
        .insert(smsOutbox)
        .values({
          frontId,
          toNumber: recipient,
          fromNumber: null,
          body: "",
          status: "skipped",
          kind: args.kind,
          relatedOrderId: args.orderId,
          relatedCustomerId: order.customerId,
          lastError: consentReason,
          metadata: { reason: consentReason },
        })
        .returning();
      return { outboxId: skipped.id, providerSid: null, status: "skipped", reason: consentReason };
    } catch {
      return { outboxId: null, providerSid: null, status: "skipped", reason: consentReason };
    }
  }

  const variables = await buildSmsVariables({ order, customer, extra: args.variables });
  const body = interpolateSmsTemplate(tpl.body, variables);

  // Reservér outbox-rad med UNIQUE-constraint som backstop mot races.
  let outboxRow: SmsOutbox;
  try {
    const [created] = await db
      .insert(smsOutbox)
      .values({
        frontId,
        toNumber: recipient,
        fromNumber: null,
        body,
        status: "sending",
        kind: args.kind,
        relatedOrderId: args.orderId,
        relatedCustomerId: order.customerId,
        metadata: { templateSource: "default" },
      })
      .returning();
    outboxRow = created;
  } catch (err: unknown) {
    // UNIQUE conflict — en parallel send vant. Hent eksisterende.
    const [conflict] = await db
      .select()
      .from(smsOutbox)
      .where(and(
        eq(smsOutbox.relatedOrderId, args.orderId),
        eq(smsOutbox.kind, args.kind),
      ))
      .limit(1);
    if (conflict) {
      return {
        outboxId: conflict.id,
        providerSid: conflict.providerSid ?? null,
        status: "duplicate",
        reason: "race_conflict",
      };
    }
    throw err;
  }

  // Check dev-mode outbound block before hitting Twilio.
  const { blockTwilioSend } = await import("../../lib/outbound-guard");
  if (blockTwilioSend(recipient)) {
    await db
      .update(smsOutbox)
      .set({ status: "blocked_dev", updatedAt: new Date() })
      .where(eq(smsOutbox.id, outboxRow.id));
    try {
      const { storage } = await import("../../storage");
      await storage.createCommunicationLog({
        channel: "sms",
        type: args.kind,
        recipientAddress: recipient,
        recipientName: customer?.firstName ?? order.firstName ?? null,
        senderAddress: "blocked",
        subject: null,
        textContent: body,
        status: "blocked_dev",
        relatedEntityType: "order",
        relatedEntityId: args.orderId,
        metadata: { providerSid: null, kind: args.kind, frontId },
      });
    } catch (_e) {}
    return { outboxId: outboxRow.id, providerSid: null, status: "blocked_dev" };
  }

  // Send via Twilio.
  let providerSid: string | null = null;
  let segmentCount: number | null = null;
  let fromNumber: string | null = null;
  try {
    const creds = await getTwilioCredentials();
    fromNumber = creds.phoneNumber;
    if (!fromNumber) throw new Error("Twilio from-number ikke konfigurert");
    const client = twilio(creds.apiKey, creds.apiKeySecret, { accountSid: creds.accountSid });
    const callbackUrl =
      process.env.TWILIO_STATUS_CALLBACK_URL ||
      ((process.env.PUBLIC_BASE_URL || process.env.BASE_URL)
        ? `${(process.env.PUBLIC_BASE_URL || process.env.BASE_URL)!.replace(/\/+$/, "")}/api/webhooks/twilio-dlr`
        : undefined);
    const sent = await client.messages.create({
      body,
      from: fromNumber,
      to: recipient,
      ...(callbackUrl ? { statusCallback: callbackUrl } : {}),
    });
    providerSid = sent.sid;
    segmentCount = sent.numSegments ? Number(sent.numSegments) : null;
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    // Task #634 — Defense-in-depth: Twilio kan kaste 21610 synkront hvis
    // suppressions-listen vår er ute av sync (f.eks. en STOP som kom
    // mellom vårt forrige sjekk og selve send-kallet, eller en DLR vi
    // aldri mottok). Når det skjer markerer vi outbox-raden som
    // `skipped` (i stedet for `failed`) OG legger nummeret til
    // suppressions-listen slik at neste send hopper over uten å treffe
    // Twilio.
    const errorCode = (err as { code?: number | string } | null)?.code;
    const isOptedOut = String(errorCode ?? "") === "21610";
    if (isOptedOut) {
      await db
        .update(smsOutbox)
        .set({
          status: "skipped",
          lastError: "recipient_opted_out",
          attemptCount: (outboxRow.attemptCount ?? 0) + 1,
          updatedAt: new Date(),
        })
        .where(eq(smsOutbox.id, outboxRow.id));
      try {
        const { storage: storageMod } = await import("../../storage");
        await storageMod.addSmsSuppression({
          phone: recipient,
          reason: "twilio_stop_21610",
          source: "twilio_send_error",
          metadata: { orderId: args.orderId, kind: args.kind },
        });
      } catch (sErr) {
        logger.warn(TAG, "failed to add suppression after 21610", {
          error: String(sErr),
        });
      }
      logger.info(TAG, "Twilio 21610 — suppressed recipient", {
        orderId: args.orderId,
        kind: args.kind,
      });
      return {
        outboxId: outboxRow.id,
        providerSid: null,
        status: "skipped",
        reason: "recipient_opted_out",
      };
    }
    await db
      .update(smsOutbox)
      .set({
        status: "failed",
        lastError: reason.slice(0, 1000),
        attemptCount: (outboxRow.attemptCount ?? 0) + 1,
        updatedAt: new Date(),
      })
      .where(eq(smsOutbox.id, outboxRow.id));
    logger.warn(TAG, "Twilio send failed", { orderId: args.orderId, kind: args.kind, error: reason });
    return { outboxId: outboxRow.id, providerSid: null, status: "failed", reason };
  }

  // Marker som sent + best-effort speil til sms_log/communicationLogs.
  await db
    .update(smsOutbox)
    .set({
      status: "sent",
      providerSid,
      segmentCount,
      fromNumber,
      sentAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(smsOutbox.id, outboxRow.id));

  try {
    const { storage } = await import("../../storage");
    if (providerSid && fromNumber) {
      await storage.upsertSmsLogOnSend({
        providerSid,
        fromNumber,
        toNumber: recipient,
        type: args.kind,
        body,
        initialStatus: "queued",
        segmentCount,
        relatedEntityType: "order",
        relatedEntityId: args.orderId,
      });
    }
    await storage.createCommunicationLog({
      channel: "sms",
      type: args.kind,
      recipientAddress: recipient,
      recipientName: customer?.firstName ?? order.firstName ?? null,
      senderAddress: fromNumber ?? "unknown",
      subject: null,
      textContent: body,
      status: "sent",
      relatedEntityType: "order",
      relatedEntityId: args.orderId,
      metadata: { providerSid, kind: args.kind, frontId },
    });
  } catch (err: unknown) {
    logger.warn(TAG, "communicationLog/sms_log mirror failed", { error: String(err) });
  }

  return { outboxId: outboxRow.id, providerSid, status: "sent" };
}
