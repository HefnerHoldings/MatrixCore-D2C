// EmailDispatcher — Task #224 (T3). Sentral inngang for alle ordre-bundne
// e-poster. Ansvarlig for:
//   - Per-front avsender-profil (FrontContext)
//   - Mal-arv: front-overstyring → admin-redigert global → kompilert default
//   - Engine-aware utsending (woo / hybrid / standalone)
//   - Idempotens via UNIQUE INDEX (related_order_id, kind) i email_outbox
//   - Vedlegg som lagres i customer_documents og refereres fra outbox-raden
//   - Webhook-kompatibel messageId-lagring fra Resend
//
// Se docs/architecture/03b-email-and-withdrawal.md.

import { makeResend } from "../../lib/outbound-guard";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import {
  orders,
  customers,
  fronts,
  emailTemplateOverrides,
  emailTemplates,
  emailOutbox,
  customerDocuments,
  systemSettings,
  invoices,
  type Order,
  type Customer,
  type EmailOutbox,
} from "@shared/schema";
import { resolveFrontById, resolveDefaultFront, type FrontContext } from "../front-resolver";
import { FRONT_BRAND_FALLBACK } from "../front-brand";
import { getDefaultTemplate, interpolateTemplate, type DefaultTemplate } from "../../email-templates-defaults";
import { objectStorageClient } from "../../replit_integrations/object_storage";
import { logger } from "../../logger";

const TAG = "EmailDispatcher";

// Hvilke maler som tilhører ordre-livssyklusen og hvordan engine-aware
// policy oppfører seg på dem som default. Per-front-overstyring kan endre.
export const DEFAULT_ENGINE_POLICIES: Record<string, "always" | "never" | "if_woo_off"> = {
  order_confirmation: "if_woo_off",
  shipping_confirmation: "if_woo_off",
  invoice_issued: "if_woo_off",
  withdrawal_received: "always",
  withdrawal_approved: "always",
  withdrawal_rejected: "always",
  refund_receipt: "always",
  // Task #1093 — refusjons-flyten i admin-refunds (refunds-tabellen).
  refund_approved: "always",
  refund_rejected: "always",
  refund_received: "always",
  shipping_label_ready: "always",
  return_label_ready: "always",
  // Task #631 — proaktive sporings-varsler. Sendes uavhengig av engine
  // siden Woo ikke har tilsvarende live-sporings-trigger.
  shipment_out_for_delivery: "always",
  shipment_delivered: "always",
  withdrawal_returned_at_warehouse: "always",
  // Task #1129 — kunden la til en linje på Takk-siden etter at ordren
  // var opprettet. Woo har ingen tilsvarende trigger, så vi sender alltid.
  order_addition: "always",
};

export interface EmailAttachment {
  // Hva slags dokument er dette? Lagres i customer_documents.kind.
  kind: "invoice" | "credit_note" | "withdrawal_form" | "shipping_label" | "other";
  // Object-storage-path eller direkte buffer.
  pdfPath?: string;
  pdf?: Buffer;
  filename: string;
  pdfHash?: string;
  metadata?: Record<string, unknown>;
}

export interface SendOrderEmailArgs {
  kind: string;
  orderId: string;
  attachments?: EmailAttachment[];
  // Ekstra render-variabler (ut over auto-collected order-felt).
  variables?: Record<string, string>;
  // Overstyr mottaker (admin-tester osv.).
  recipientOverride?: string;
  // Task #628 — admin-handling «Send på nytt» når kunden har mistet
  // e-posten. Sletter eksisterende outbox-rad uansett status før vi
  // sender på nytt, slik at idempotens-låsen på (orderId, kind) kan
  // overstyres bevisst.
  forceResend?: boolean;
}

export interface SendCustomerEmailArgs {
  kind: string;
  customerId: string;
  frontId?: string | null;
  variables?: Record<string, string>;
  recipientOverride?: string;
  attachments?: EmailAttachment[];
}

export interface EmailDispatchResult {
  outboxId: string | null;
  messageId: string | null;
  status: "sent" | "failed" | "skipped" | "duplicate" | "blocked_dev";
  reason?: string;
  attachmentDocumentIds: string[];
}

export class EmailDispatcherError extends Error {
  constructor(message: string, public code = "dispatch_error") {
    super(message);
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

interface ResolvedTemplate {
  source: "front_override" | "admin" | "default";
  subject: string;
  htmlContent: string;
  isActive: boolean;
  engineMode: "always" | "never" | "if_woo_off";
}

async function resolveTemplate(kind: string, frontId: string | null): Promise<ResolvedTemplate | null> {
  // 1) Front-overstyring (krever frontId).
  if (frontId) {
    const [override] = await db
      .select()
      .from(emailTemplateOverrides)
      .where(and(
        eq(emailTemplateOverrides.frontId, frontId),
        eq(emailTemplateOverrides.templateType, kind),
        eq(emailTemplateOverrides.language, "nb-NO"),
      ))
      .limit(1);
    if (override) {
      if (override.isActive === false) return { ...emptyTpl(), isActive: false, engineMode: (override.engineMode as ResolvedTemplate["engineMode"]) ?? "always", source: "front_override" };
      const def = getDefaultTemplate(kind);
      return {
        source: "front_override",
        subject: override.subject ?? def?.subject ?? kind,
        htmlContent: override.htmlContent ?? def?.htmlContent ?? "",
        isActive: true,
        engineMode: (override.engineMode as ResolvedTemplate["engineMode"]) ?? DEFAULT_ENGINE_POLICIES[kind] ?? "always",
      };
    }
  }

  // 2) Admin-redigert global mal.
  const [admin] = await db
    .select()
    .from(emailTemplates)
    .where(eq(emailTemplates.type, kind))
    .limit(1);
  if (admin) {
    if (admin.isActive === false) {
      return { ...emptyTpl(), isActive: false, engineMode: DEFAULT_ENGINE_POLICIES[kind] ?? "always", source: "admin" };
    }
    return {
      source: "admin",
      subject: admin.subject,
      htmlContent: admin.htmlContent,
      isActive: true,
      engineMode: DEFAULT_ENGINE_POLICIES[kind] ?? "always",
    };
  }

  // 3) Kompilert default.
  const def = getDefaultTemplate(kind);
  if (!def) return null;
  return {
    source: "default",
    subject: def.subject,
    htmlContent: def.htmlContent,
    isActive: true,
    engineMode: DEFAULT_ENGINE_POLICIES[kind] ?? "always",
  };
}

function emptyTpl(): Omit<ResolvedTemplate, "isActive" | "engineMode" | "source"> {
  return { subject: "", htmlContent: "" };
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

interface ResendCredentials {
  apiKey: string;
  fromEmail: string;
}

let cachedResend: ResendCredentials | null = null;

async function getResendCredentials(): Promise<ResendCredentials> {
  if (cachedResend) return cachedResend;
  // Bevarer original feilklassifisering:
  //   env mangler   → "no_connector"
  //   alt annet     → "no_resend" (manglende settings, ugyldig token,
  //                    nettverksfeil, manglende api_key)
  // `requireConnectorSettings` skiller disse via ReplitConnectorError.code.
  const { requireConnectorSettings, ReplitConnectorError } = await import("../../lib/replit-connector");
  let settings: Record<string, string>;
  try {
    settings = await requireConnectorSettings("resend");
  } catch (err) {
    if (err instanceof ReplitConnectorError && err.code === "no_connector") {
      throw new EmailDispatcherError("Replit connector not configured", "no_connector");
    }
    throw new EmailDispatcherError("Resend not connected", "no_resend");
  }
  const apiKey = settings.api_key;
  if (!apiKey) throw new EmailDispatcherError("Resend not connected", "no_resend");
  cachedResend = { apiKey, fromEmail: settings.from_email ?? "Ditt Produkt <noreply@betakaroten.plus>" };
  return cachedResend;
}

function fromHeader(ctx: FrontContext | null, fallback: string): string {
  const sender = ctx?.emailSender;
  if (sender?.fromName && sender?.fromEmail) return `${sender.fromName} <${sender.fromEmail}>`;
  if (sender?.fromEmail) return sender.fromEmail;
  return fallback;
}

function shouldSendForEngine(
  policy: ResolvedTemplate["engineMode"],
  engine: string,
  platformMode: string,
): { send: boolean; reason?: string } {
  if (policy === "never") return { send: false, reason: "policy_never" };
  if (policy === "always") return { send: true };
  // if_woo_off
  if (engine === "internal") return { send: true };
  if (platformMode === "standalone") return { send: true };
  // woo eller hybrid med engine='woo' → Woo sender selv
  return { send: false, reason: "woo_sends_this" };
}

async function loadObjectBuffer(objectPath: string): Promise<Buffer> {
  const path = objectPath.startsWith("/") ? objectPath : `/${objectPath}`;
  const parts = path.split("/").filter((p) => p.length > 0);
  if (parts.length < 2) throw new EmailDispatcherError(`Invalid object path: ${objectPath}`, "bad_path");
  const [bucketName, ...rest] = parts;
  const objectName = rest.join("/");
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  const [bytes] = await file.download();
  return bytes;
}

async function persistAttachmentDocument(args: {
  attachment: EmailAttachment;
  frontId: string | null;
  customerId: string | null;
  relatedOrderId: string | null;
  recipientEmail: string;
  emailMessageId: string | null;
  pdfBytes: Buffer;
  uploadedPath: string;
  pdfHash?: string;
}): Promise<string> {
  const [row] = await db
    .insert(customerDocuments)
    .values({
      frontId: args.frontId,
      customerId: args.customerId,
      relatedOrderId: args.relatedOrderId,
      kind: args.attachment.kind,
      pdfPath: args.uploadedPath,
      pdfHash: args.pdfHash ?? args.attachment.pdfHash ?? null,
      byteLength: args.pdfBytes.byteLength,
      recipientEmail: args.recipientEmail,
      emailMessageId: args.emailMessageId,
      sentAt: new Date(),
      metadata: args.attachment.metadata ?? {},
    })
    .returning();
  return row.id;
}

function buildVariableSet(args: {
  order?: Order | null;
  customer?: Customer | null;
  ctx: FrontContext | null;
  extra?: Record<string, string>;
}): Record<string, string> {
  const out: Record<string, string> = {};
  const baseUrl = process.env.PUBLIC_BASE_URL || "https://betakaroten.plus";
  out.baseUrl = baseUrl;
  // Front-aware: bruk front-navn fra ctx; fallback via resolveFrontBrand
  // hentes nedenfor om ctx mangler. (Synkron her — vi henter fra
  // FRONT_BRAND_FALLBACK.brandName for å unngå async i denne hjelperen.)
  out.brandName = args.ctx?.front.name ?? FRONT_BRAND_FALLBACK.brandName;
  out.companyName = args.ctx?.company?.name ?? "Ditt Selskap AS";
  out.companyOrgNumber = args.ctx?.company?.orgNumber ?? "";
  out.supportEmail = args.ctx?.emailSender?.replyToEmail ?? args.ctx?.company?.email ?? "support@vitapura.com";
  out.minSideUrl = `${baseUrl}/min-side`;

  if (args.customer) {
    out.firstName = escapeHtml(args.customer.firstName ?? "");
    out.lastName = escapeHtml(args.customer.lastName ?? "");
    out["customer.firstName"] = out.firstName;
    out["customer.lastName"] = out.lastName;
    out["customer.email"] = escapeHtml(args.customer.email ?? "");
  }

  if (args.order) {
    out.orderNumber = escapeHtml(args.order.wooOrderId ?? args.order.id);
    out["order.id"] = escapeHtml(args.order.id);
    out["order.ref"] = escapeHtml(args.order.wooOrderId ?? args.order.id);
    out["order.total"] = String(args.order.orderValue ?? 0);
    out.totalPrice = String(args.order.orderValue ?? 0);
    if (!out.firstName && args.order.firstName) {
      out.firstName = escapeHtml(args.order.firstName);
      out["customer.firstName"] = out.firstName;
    }
    if (args.order.withdrawalDeadline) {
      const date = new Date(args.order.withdrawalDeadline);
      out.withdrawalDeadline = date.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric" });
    }
  }

  if (args.extra) {
    for (const [k, v] of Object.entries(args.extra)) out[k] = v;
  }
  return out;
}

async function loadPlatformMode(): Promise<string> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, "platform_mode")).limit(1);
  if (!row) return "hybrid";
  const value = row.value as { mode?: string };
  return value?.mode ?? "hybrid";
}

async function uploadAttachmentToStorage(buffer: Buffer, filename: string, orderId: string): Promise<string> {
  const dir = (process.env.PRIVATE_OBJECT_DIR ?? "").replace(/\/+$/, "");
  if (!dir) throw new EmailDispatcherError("PRIVATE_OBJECT_DIR not configured", "no_storage");
  const objectPath = `${dir}/email-attachments/${orderId}/${Date.now()}-${filename}`;
  const path = objectPath.startsWith("/") ? objectPath : `/${objectPath}`;
  const parts = path.split("/").filter((p) => p.length > 0);
  const [bucketName, ...rest] = parts;
  const objectName = rest.join("/");
  const file = objectStorageClient.bucket(bucketName).file(objectName);
  await file.save(buffer, {
    contentType: "application/pdf",
    resumable: false,
  });
  return objectPath;
}

/**
 * Send en ordre-bundet e-post. Idempotent på (orderId, kind).
 */
export async function sendOrderEmail(args: SendOrderEmailArgs): Promise<EmailDispatchResult> {
  const order = await loadOrder(args.orderId);
  if (!order) throw new EmailDispatcherError(`Order ${args.orderId} not found`, "order_not_found");

  const recipient = args.recipientOverride ?? order.email;
  if (!recipient) {
    return { outboxId: null, messageId: null, status: "skipped", reason: "no_recipient", attachmentDocumentIds: [] };
  }

  const customer = await loadCustomer(order.customerId);
  const frontId = order.frontId ?? null;
  const ctx = frontId ? await resolveFrontById(frontId) : await resolveDefaultFront();

  // Task #1046 — kundens opt-out for proaktive sporings-varsler. Sjekkes
  // før vi reserverer outbox-rad slik at det ikke etterlates noe spor av
  // utsendelsen (kravet i task: "uten å skrive outbox-rad"). De tre
  // kindene under er de eneste som kan skrus av — andre maler er
  // forretningskritiske og påvirkes ikke.
  if (
    customer &&
    customer.trackingNotificationsEnabled === false &&
    (args.kind === "shipment_out_for_delivery" ||
      args.kind === "shipment_delivered" ||
      args.kind === "withdrawal_returned_at_warehouse")
  ) {
    return {
      outboxId: null,
      messageId: null,
      status: "skipped",
      reason: "customer_opted_out",
      attachmentDocumentIds: [],
    };
  }

  // Sjekk for eksisterende rad — idempotens før vi gjør noe dyrt.
  const [existing] = await db
    .select()
    .from(emailOutbox)
    .where(and(
      eq(emailOutbox.relatedOrderId, args.orderId),
      eq(emailOutbox.kind, args.kind),
    ))
    .limit(1);
  if (existing) {
    if (!args.forceResend && (existing.status === "sent" || existing.status === "sending")) {
      return {
        outboxId: existing.id,
        messageId: existing.messageId ?? null,
        status: "duplicate",
        reason: "already_sent",
        attachmentDocumentIds: existing.attachmentRefs ?? [],
      };
    }
    // Hvis raden er failed, eller forceResend (Task #628 — admin-«Send
    // på nytt»), sletter vi raden så ny insert med UNIQUE-constraint
    // går gjennom uten attempt-spor-blanding.
    await db.delete(emailOutbox).where(eq(emailOutbox.id, existing.id));
  }

  const tpl = await resolveTemplate(args.kind, frontId);
  if (!tpl) {
    return { outboxId: null, messageId: null, status: "skipped", reason: "no_template", attachmentDocumentIds: [] };
  }
  if (!tpl.isActive) {
    return { outboxId: null, messageId: null, status: "skipped", reason: "template_inactive", attachmentDocumentIds: [] };
  }

  const platformMode = await loadPlatformMode();
  const engineDecision = shouldSendForEngine(tpl.engineMode, order.engine ?? "woo", platformMode);
  if (!engineDecision.send) {
    return { outboxId: null, messageId: null, status: "skipped", reason: engineDecision.reason ?? "engine_skip", attachmentDocumentIds: [] };
  }

  const variables = buildVariableSet({ order, customer, ctx, extra: args.variables });
  const subject = interpolateTemplate(tpl.subject, variables);
  const html = interpolateTemplate(tpl.htmlContent, variables);

  const creds = await getResendCredentials();
  const fromAddress = fromHeader(ctx, creds.fromEmail);

  // Reservér outbox-rad med UNIQUE-constraint som backstop mot races.
  let outboxRow: EmailOutbox;
  try {
    const [created] = await db.insert(emailOutbox).values({
      frontId,
      emailSenderProfileId: ctx?.emailSender?.id ?? null,
      toEmail: recipient,
      toName: customer?.firstName ? `${customer.firstName} ${customer.lastName ?? ""}`.trim() : null,
      fromEmail: ctx?.emailSender?.fromEmail ?? null,
      fromName: ctx?.emailSender?.fromName ?? null,
      subject,
      bodyHtml: html,
      status: "sending",
      templateKey: args.kind,
      kind: args.kind,
      relatedOrderId: args.orderId,
      relatedCustomerId: order.customerId,
      metadata: {
        templateSource: tpl.source,
        engineMode: tpl.engineMode,
        engineAtSend: order.engine ?? "woo",
        platformMode,
        attachmentCount: (args.attachments ?? []).length,
      },
    }).returning();
    outboxRow = created;
  } catch (err: unknown) {
    // UNIQUE conflict — en parallel send vant. Hent eksisterende.
    const [conflict] = await db
      .select()
      .from(emailOutbox)
      .where(and(
        eq(emailOutbox.relatedOrderId, args.orderId),
        eq(emailOutbox.kind, args.kind),
      ))
      .limit(1);
    if (conflict) {
      return {
        outboxId: conflict.id,
        messageId: conflict.messageId ?? null,
        status: "duplicate",
        reason: "race_conflict",
        attachmentDocumentIds: conflict.attachmentRefs ?? [],
      };
    }
    throw err;
  }

  // Forbered vedlegg + last opp dokumenter til storage.
  const documentIds: string[] = [];
  const attachmentPayload: Array<{ filename: string; content: string }> = [];
  const attachmentBuffers: Array<{ att: EmailAttachment; bytes: Buffer; storedPath: string }> = [];
  try {
    for (const att of args.attachments ?? []) {
      let bytes: Buffer;
      let storedPath: string;
      if (att.pdf) {
        bytes = att.pdf;
        storedPath = await uploadAttachmentToStorage(bytes, att.filename, args.orderId);
      } else if (att.pdfPath) {
        bytes = await loadObjectBuffer(att.pdfPath);
        storedPath = att.pdfPath;
      } else {
        continue;
      }
      attachmentBuffers.push({ att, bytes, storedPath });
      attachmentPayload.push({ filename: att.filename, content: bytes.toString("base64") });
    }
  } catch (err: unknown) {
    await markOutboxFailed(outboxRow.id, `attachment_load_failed: ${String(err)}`);
    throw err;
  }

  // Send via Resend.
  let messageId: string | null = null;
  try {
    const client = makeResend(creds.apiKey);
    const result = await client.emails.send({
      from: fromAddress,
      to: recipient,
      subject,
      html,
      attachments: attachmentPayload.length > 0 ? attachmentPayload : undefined,
    });
    messageId = result?.data?.id ?? null;
  } catch (err: unknown) {
    await markOutboxFailed(outboxRow.id, String(err));
    logger.error(TAG, "Resend send failed", { orderId: args.orderId, kind: args.kind, error: String(err) });
    return { outboxId: outboxRow.id, messageId: null, status: "failed", reason: String(err), attachmentDocumentIds: [] };
  }

  if (messageId === "blocked_dev") {
    await db.update(emailOutbox).set({ status: "blocked_dev", messageId: null, updatedAt: new Date() }).where(eq(emailOutbox.id, outboxRow.id));
    try {
      const { storage } = await import("../../storage");
      await storage.createCommunicationLog({
        channel: "email",
        type: args.kind,
        recipientAddress: recipient,
        recipientName: customer?.firstName ?? null,
        senderAddress: fromAddress,
        subject,
        htmlContent: html,
        status: "blocked_dev",
        relatedEntityType: "order",
        relatedEntityId: args.orderId,
        metadata: { messageId: null, kind: args.kind, frontId },
      });
    } catch (_e) {}
    return { outboxId: outboxRow.id, messageId: null, status: "blocked_dev", attachmentDocumentIds: [] };
  }

  // Lagre dokument-rader nå som vi har messageId å linke mot.
  for (const buf of attachmentBuffers) {
    try {
      const docId = await persistAttachmentDocument({
        attachment: buf.att,
        frontId,
        customerId: order.customerId,
        relatedOrderId: args.orderId,
        recipientEmail: recipient,
        emailMessageId: messageId,
        pdfBytes: buf.bytes,
        uploadedPath: buf.storedPath,
      });
      documentIds.push(docId);
    } catch (err: unknown) {
      logger.warn(TAG, "Failed to persist customer_documents row", { orderId: args.orderId, error: String(err) });
    }
  }

  await db.update(emailOutbox).set({
    status: "sent",
    messageId,
    sentAt: new Date(),
    attachmentRefs: documentIds,
    updatedAt: new Date(),
  }).where(eq(emailOutbox.id, outboxRow.id));
  await emitEmailCostBestEffort({ frontId, kind: args.kind, outboxId: outboxRow.id });

  // Backward-compat: skriv også communicationLog så Kunde-360-eldre views virker.
  try {
    const { storage } = await import("../../storage");
    await storage.createCommunicationLog({
      channel: "email",
      type: args.kind,
      recipientAddress: recipient,
      recipientName: customer?.firstName ?? null,
      senderAddress: fromAddress,
      subject,
      htmlContent: html,
      status: "sent",
      relatedEntityType: "order",
      relatedEntityId: args.orderId,
      metadata: { messageId, kind: args.kind, frontId },
    });
  } catch (err: unknown) {
    logger.warn(TAG, "communicationLog backfill failed", { error: String(err) });
  }

  return {
    outboxId: outboxRow.id,
    messageId,
    status: "sent",
    attachmentDocumentIds: documentIds,
  };
}

async function markOutboxFailed(id: string, reason: string): Promise<void> {
  await db.update(emailOutbox).set({
    status: "failed",
    lastError: reason.slice(0, 1000),
    attemptCount: sql`${emailOutbox.attemptCount} + 1`,
    updatedAt: new Date(),
  }).where(eq(emailOutbox.id, id));
}

/**
 * Send en kunde-bundet e-post (ikke koblet til en spesifikk ordre — f.eks.
 * GDPR-eksport, intern admin-melding).
 */
export async function sendCustomerEmail(args: SendCustomerEmailArgs): Promise<EmailDispatchResult> {
  const customer = await loadCustomer(args.customerId);
  if (!customer) throw new EmailDispatcherError(`Customer ${args.customerId} not found`, "customer_not_found");
  const recipient = args.recipientOverride ?? customer.email;
  if (!recipient) return { outboxId: null, messageId: null, status: "skipped", reason: "no_recipient", attachmentDocumentIds: [] };

  const ctx = args.frontId ? await resolveFrontById(args.frontId) : await resolveDefaultFront();
  const tpl = await resolveTemplate(args.kind, args.frontId ?? null);
  if (!tpl || !tpl.isActive) {
    return { outboxId: null, messageId: null, status: "skipped", reason: tpl ? "template_inactive" : "no_template", attachmentDocumentIds: [] };
  }

  const variables = buildVariableSet({ customer, ctx, extra: args.variables });
  const subject = interpolateTemplate(tpl.subject, variables);
  const html = interpolateTemplate(tpl.htmlContent, variables);
  const creds = await getResendCredentials();
  const fromAddress = fromHeader(ctx, creds.fromEmail);

  const [created] = await db.insert(emailOutbox).values({
    frontId: args.frontId ?? null,
    emailSenderProfileId: ctx?.emailSender?.id ?? null,
    toEmail: recipient,
    toName: customer.firstName ?? null,
    fromEmail: ctx?.emailSender?.fromEmail ?? null,
    fromName: ctx?.emailSender?.fromName ?? null,
    subject,
    bodyHtml: html,
    status: "sending",
    templateKey: args.kind,
    kind: args.kind,
    relatedCustomerId: args.customerId,
    metadata: {
      templateSource: tpl.source,
      attachmentCount: (args.attachments ?? []).length,
    },
  }).returning();

  // Last vedlegg fra object-storage / inline buffer på samme måte som
  // sendOrderEmail. Brukes blant annet av inkasso-varsel-flushen som
  // attacher arkiverte faktura-PDF-er på kunder uten orderId.
  const attachmentPayload: Array<{ filename: string; content: string }> = [];
  const attachmentBuffers: Array<{ att: EmailAttachment; bytes: Buffer; storedPath: string }> = [];
  try {
    for (const att of args.attachments ?? []) {
      let bytes: Buffer;
      let storedPath: string;
      if (att.pdf) {
        bytes = att.pdf;
        storedPath = await uploadAttachmentToStorage(bytes, att.filename, args.customerId);
      } else if (att.pdfPath) {
        bytes = await loadObjectBuffer(att.pdfPath);
        storedPath = att.pdfPath;
      } else {
        continue;
      }
      attachmentBuffers.push({ att, bytes, storedPath });
      attachmentPayload.push({ filename: att.filename, content: bytes.toString("base64") });
    }
  } catch (err: unknown) {
    await markOutboxFailed(created.id, `attachment_load_failed: ${String(err)}`);
    return { outboxId: created.id, messageId: null, status: "failed", reason: `attachment_load_failed: ${String(err)}`, attachmentDocumentIds: [] };
  }

  let messageId: string | null = null;
  try {
    const client = makeResend(creds.apiKey);
    const result = await client.emails.send({
      from: fromAddress,
      to: recipient,
      subject,
      html,
      attachments: attachmentPayload.length > 0 ? attachmentPayload : undefined,
    });
    messageId = result?.data?.id ?? null;
  } catch (err: unknown) {
    await markOutboxFailed(created.id, String(err));
    return { outboxId: created.id, messageId: null, status: "failed", reason: String(err), attachmentDocumentIds: [] };
  }

  if (messageId === "blocked_dev") {
    await db.update(emailOutbox).set({ status: "blocked_dev", messageId: null, updatedAt: new Date() }).where(eq(emailOutbox.id, created.id));
    try {
      const { storage } = await import("../../storage");
      await storage.createCommunicationLog({
        channel: "email",
        type: args.kind,
        recipientAddress: recipient,
        recipientName: customer?.firstName ?? null,
        senderAddress: fromAddress,
        subject,
        htmlContent: html,
        status: "blocked_dev",
        relatedEntityType: "customer",
        relatedEntityId: args.customerId,
        metadata: { messageId: null, kind: args.kind, frontId: args.frontId ?? null },
      });
    } catch (_e) {}
    return { outboxId: created.id, messageId: null, status: "blocked_dev", attachmentDocumentIds: [] };
  }

  // Persister vedleggs-metadata i customer_documents — samme audit-spor
  // som ordre-bundne e-poster. Best-effort: en feil her stopper ikke
  // selve send-bekreftelsen.
  const documentIds: string[] = [];
  for (const buf of attachmentBuffers) {
    try {
      const docId = await persistAttachmentDocument({
        attachment: buf.att,
        frontId: args.frontId ?? null,
        customerId: args.customerId,
        relatedOrderId: null,
        recipientEmail: recipient,
        emailMessageId: messageId,
        pdfBytes: buf.bytes,
        uploadedPath: buf.storedPath,
      });
      documentIds.push(docId);
    } catch (err: unknown) {
      logger.warn(TAG, "Failed to persist customer attachment document", {
        customerId: args.customerId,
        kind: args.kind,
        error: String(err),
      });
    }
  }

  await db.update(emailOutbox).set({
    status: "sent",
    messageId,
    sentAt: new Date(),
    attachmentRefs: documentIds,
    updatedAt: new Date(),
  }).where(eq(emailOutbox.id, created.id));

  return { outboxId: created.id, messageId, status: "sent", attachmentDocumentIds: documentIds };
}

/**
 * Task #2772 — Direkte sending til en e-postadresse uten krav til at
 * det finnes en kunde-rad. Brukes av gave-/overførings-flyten der
 * mottakeren typisk ikke er kunde ennå. Følger samme outbox- og
 * communicationLog-mønster som sendCustomerEmail.
 */
export interface SendDirectEmailArgs {
  kind: string;
  toEmail: string;
  toName?: string | null;
  frontId?: string | null;
  variables?: Record<string, string>;
  relatedCustomerId?: string | null;
}

export async function sendDirectEmail(args: SendDirectEmailArgs): Promise<EmailDispatchResult> {
  const recipient = args.toEmail;
  if (!recipient) return { outboxId: null, messageId: null, status: "skipped", reason: "no_recipient", attachmentDocumentIds: [] };

  const ctx = args.frontId ? await resolveFrontById(args.frontId) : await resolveDefaultFront();
  const tpl = await resolveTemplate(args.kind, args.frontId ?? null);
  if (!tpl || !tpl.isActive) {
    return { outboxId: null, messageId: null, status: "skipped", reason: tpl ? "template_inactive" : "no_template", attachmentDocumentIds: [] };
  }

  const variables = buildVariableSet({ ctx, extra: args.variables });
  const subject = interpolateTemplate(tpl.subject, variables);
  const html = interpolateTemplate(tpl.htmlContent, variables);
  const creds = await getResendCredentials();
  const fromAddress = fromHeader(ctx, creds.fromEmail);

  const [created] = await db.insert(emailOutbox).values({
    frontId: args.frontId ?? null,
    emailSenderProfileId: ctx?.emailSender?.id ?? null,
    toEmail: recipient,
    toName: args.toName ?? null,
    fromEmail: ctx?.emailSender?.fromEmail ?? null,
    fromName: ctx?.emailSender?.fromName ?? null,
    subject,
    bodyHtml: html,
    status: "sending",
    templateKey: args.kind,
    kind: args.kind,
    relatedCustomerId: args.relatedCustomerId ?? null,
    metadata: { templateSource: tpl.source, direct: true },
  }).returning();

  let messageId: string | null = null;
  try {
    const client = makeResend(creds.apiKey);
    const result = await client.emails.send({
      from: fromAddress,
      to: recipient,
      subject,
      html,
    });
    messageId = result?.data?.id ?? null;
  } catch (err: unknown) {
    await markOutboxFailed(created.id, String(err));
    return { outboxId: created.id, messageId: null, status: "failed", reason: String(err), attachmentDocumentIds: [] };
  }

  if (messageId === "blocked_dev") {
    await db.update(emailOutbox).set({ status: "blocked_dev", messageId: null, updatedAt: new Date() }).where(eq(emailOutbox.id, created.id));
    return { outboxId: created.id, messageId: null, status: "blocked_dev", attachmentDocumentIds: [] };
  }

  await db.update(emailOutbox).set({
    status: "sent",
    messageId,
    sentAt: new Date(),
    updatedAt: new Date(),
  }).where(eq(emailOutbox.id, created.id));
  await emitEmailCostBestEffort({ frontId: args.frontId ?? null, kind: args.kind, outboxId: created.id });

  return { outboxId: created.id, messageId, status: "sent", attachmentDocumentIds: [] };
}

// Task #2866 — fan ut til unified tenant_cost_events. Best-effort:
// observability skal aldri blokkere e-post-utsending.
async function emitEmailCostBestEffort(args: {
  frontId: string | null;
  kind: string;
  outboxId: string;
}): Promise<void> {
  try {
    if (!args.frontId) return;
    const { fronts } = await import("@shared/schema");
    const [row] = await db.select({ tenantId: fronts.tenantId }).from(fronts).where(eq(fronts.id, args.frontId)).limit(1);
    if (!row?.tenantId) return;
    const { recordTenantCost } = await import("../observability/tenant-cost-emitter");
    await recordTenantCost({
      tenantId: row.tenantId,
      frontId: args.frontId,
      category: "email",
      subCategory: args.kind,
      quantity: 1,
      unit: "messages",
      refType: "email_outbox",
      refId: args.outboxId,
    });
  } catch {
    /* ignore */
  }
}

/**
 * Webhook-handlers — kalles fra /api/webhooks/resend. Looker opp rad ved
 * messageId og oppdaterer status/timestamp.
 */
export async function recordWebhookEvent(args: {
  type: "delivered" | "bounced" | "complained";
  messageId: string;
  occurredAt?: Date;
}): Promise<{ orderId: string | null; kind: string | null }> {
  const [row] = await db
    .select()
    .from(emailOutbox)
    .where(eq(emailOutbox.messageId, args.messageId))
    .limit(1);
  if (!row) {
    return { orderId: null, kind: null };
  }
  const ts = args.occurredAt ?? new Date();
  const updates: Partial<typeof emailOutbox.$inferInsert> = { updatedAt: new Date() };
  if (args.type === "delivered") {
    updates.deliveredAt = ts;
  } else if (args.type === "bounced") {
    updates.bouncedAt = ts;
    updates.status = "bounced";
  } else if (args.type === "complained") {
    updates.complainedAt = ts;
  }
  await db.update(emailOutbox).set(updates).where(eq(emailOutbox.id, row.id));
  return { orderId: row.relatedOrderId ?? null, kind: row.kind ?? row.templateKey ?? null };
}
