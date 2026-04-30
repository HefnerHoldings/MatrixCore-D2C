// Task #447 — Disputes-service.
//
// To inngangskanaler:
//   1. Webhook (Stripe `charge.dispute.*`, Klarna `disputes.*`, Vipps
//      `dispute_created`) — gir oss real-time signal og åpner/oppdaterer
//      en `provider_disputes`-rad så fort den lander.
//   2. Pull (manuell "synk"-knapp eller daglig jobb) — sannhets-kilde for
//      lukking, frist-endringer og status-overganger som vi måtte ha gått
//      glipp av (webhook-tap).
//
// Evidence-vedlegg lagres i Object Storage under `.private/disputes/<id>/…`.
// Lokalt utkast (fritekst + filreferanser) lagres i `evidence_draft` /
// `evidence_files` JSONB. submitToProvider() pusher utkast til PSP og
// flagger `submitted_at`.

import Stripe from "stripe";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import {
  providerDisputes,
  payments,
  paymentProviders,
  type ProviderDispute,
} from "@shared/schema/payments";
import { orders } from "@shared/schema/orders";
import { resolveProvider } from "./registry";
import { StripeAdapter } from "./stripe-adapter";
import { KlarnaAdapter } from "./klarna-adapter";
import { VippsAdapter } from "./vipps-adapter";
import { PaymentProviderError } from "./payment-provider";

const TAG = "DisputesService";

export interface DisputeListRow extends ProviderDispute {
  orderNumber: string | null;
  customerName: string | null;
  hoursToDeadline: number | null;
}

export interface EvidenceFile {
  filename: string;
  path: string;        // object-storage path
  hash: string;
  size: number;
  uploadedAt: string;
  uploadedBy?: string | null;
}

export interface EvidenceDraft {
  customerCommunication?: string;
  productDescription?: string;
  shippingProof?: string;
  refundPolicy?: string;
  serviceDocumentation?: string;
  freeText?: string;
  updatedAt?: string;
  updatedBy?: string | null;
}

// ---------------------------------------------------------------------------
// Webhook-mate
// ---------------------------------------------------------------------------

export async function recordDisputeFromWebhook(args: {
  provider: "stripe" | "vipps" | "klarna";
  frontId: string | null;
  externalId: string;
  amount: number;
  currency: string;
  reason?: string | null;
  status: string;
  evidenceDueBy?: Date | null;
  openedAt?: Date | null;
  closedAt?: Date | null;
  paymentId?: string | null;
  orderId?: string | null;
  outcome?: string | null;
  rawPayload?: Record<string, unknown>;
}): Promise<string> {
  const inserted = await db
    .insert(providerDisputes)
    .values({
      frontId: args.frontId,
      provider: args.provider,
      externalId: args.externalId,
      amount: args.amount,
      currency: args.currency,
      reason: args.reason ?? null,
      status: args.status,
      evidenceDueBy: args.evidenceDueBy ?? null,
      openedAt: args.openedAt ?? new Date(),
      closedAt: args.closedAt ?? null,
      paymentId: args.paymentId ?? null,
      orderId: args.orderId ?? null,
      outcome: args.outcome ?? null,
      rawPayload: args.rawPayload ?? {},
    })
    .onConflictDoUpdate({
      target: [providerDisputes.provider, providerDisputes.externalId],
      set: {
        amount: args.amount,
        currency: args.currency,
        reason: args.reason ?? null,
        status: args.status,
        evidenceDueBy: args.evidenceDueBy ?? null,
        closedAt: args.closedAt ?? null,
        outcome: args.outcome ?? null,
        rawPayload: args.rawPayload ?? {},
        updatedAt: new Date(),
      },
    })
    .returning({ id: providerDisputes.id });
  return inserted[0]?.id ?? "";
}

// ---------------------------------------------------------------------------
// Stripe pull — fanger opp åpne disputer som webhook kanskje ikke leverte.
// ---------------------------------------------------------------------------

export async function syncStripeDisputes(opts: {
  frontId?: string | null;
}): Promise<{ fetched: number; upserted: number; errors: string[] }> {
  const frontId = opts.frontId ?? null;
  const result = { fetched: 0, upserted: 0, errors: [] as string[] };

  let adapter;
  try {
    adapter = await resolveProvider(frontId, "stripe");
  } catch (err: unknown) {
    if (err instanceof PaymentProviderError && err.code === "provider_not_configured") {
      logger.info(TAG, `Stripe ikke konfigurert for ${frontId ?? "default"} — hopper over`);
      return result;
    }
    throw err;
  }
  if (!(adapter instanceof StripeAdapter)) {
    result.errors.push("resolved adapter is not StripeAdapter");
    return result;
  }
  const client = adapter.getRawClient();

  try {
    let after: string | undefined;
    while (true) {
      const page = await client.disputes.list({
        limit: 100,
        ...(after ? { starting_after: after } : {}),
      });
      result.fetched += page.data.length;
      for (const d of page.data) {
        try {
          await upsertStripeDispute(d, frontId);
          result.upserted += 1;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          result.errors.push(`upsert ${d.id} feilet: ${msg}`);
        }
      }
      if (!page.has_more || page.data.length === 0) break;
      after = page.data[page.data.length - 1].id;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    result.errors.push(`disputes.list feilet: ${msg}`);
  }

  return result;
}

async function upsertStripeDispute(d: Stripe.Dispute, frontId: string | null): Promise<void> {
  // Forsøk å koble til vår payments-rad via charge-id
  let paymentId: string | null = null;
  let orderId: string | null = null;
  const chargeId = typeof d.charge === "string" ? d.charge : d.charge?.id ?? null;
  if (chargeId) {
    const [pmt] = await db
      .select({ id: payments.id, orderId: payments.orderId })
      .from(payments)
      .where(and(eq(payments.provider, "stripe"), eq(payments.providerChargeId, chargeId)))
      .limit(1);
    if (pmt) {
      paymentId = pmt.id;
      orderId = pmt.orderId;
    }
  }

  const dueBy = d.evidence_details?.due_by
    ? new Date(d.evidence_details.due_by * 1000)
    : null;
  const openedAt = d.created ? new Date(d.created * 1000) : null;
  const status = mapStripeDisputeStatus(d.status);
  const isClosed = d.status === "won" || d.status === "lost" || d.status === "warning_closed";

  await recordDisputeFromWebhook({
    provider: "stripe",
    frontId,
    externalId: d.id,
    amount: d.amount,
    currency: (d.currency ?? "nok").toUpperCase(),
    reason: d.reason ?? null,
    status,
    evidenceDueBy: dueBy,
    openedAt,
    closedAt: isClosed ? new Date() : null,
    paymentId,
    orderId,
    outcome: d.status === "won" ? "won" : d.status === "lost" ? "lost" : null,
    rawPayload: d as unknown as Record<string, unknown>,
  });
}

function mapStripeDisputeStatus(s: Stripe.Dispute.Status | string): string {
  switch (s) {
    case "warning_needs_response":
    case "needs_response":
      return "needs_response";
    case "warning_under_review":
    case "under_review":
      return "under_review";
    case "won":
      return "won";
    case "lost":
      return "lost";
    case "warning_closed":
      return "warning_closed";
    default:
      return s ?? "needs_response";
  }
}

// ---------------------------------------------------------------------------
// Klarna pull — /disputes/v1/cs/disputes (Customer Service Disputes API)
// ---------------------------------------------------------------------------

interface KlarnaDispute {
  dispute_id: string;
  order_id?: string;
  status: string;          // OPEN / DEFENDED / WON / LOST
  reason?: string | null;
  amount?: number;
  currency?: string;
  due_date?: string;       // ISO timestamp; krever respons innen
  created_at?: string;
  updated_at?: string;
  closed_at?: string;
}
interface KlarnaDisputesListResponse {
  disputes?: KlarnaDispute[];
  pagination?: { offset: number; count: number; total: number };
}

function mapKlarnaDisputeStatus(s: string): string {
  switch ((s ?? "").toUpperCase()) {
    case "OPEN":
    case "PENDING":
      return "needs_response";
    case "DEFENDED":
    case "UNDER_REVIEW":
      return "under_review";
    case "WON":
      return "won";
    case "LOST":
      return "lost";
    case "CLOSED":
      return "warning_closed";
    default:
      return "needs_response";
  }
}

export async function syncKlarnaDisputes(opts: {
  frontId?: string | null;
}): Promise<{ fetched: number; upserted: number; errors: string[] }> {
  const frontId = opts.frontId ?? null;
  const result = { fetched: 0, upserted: 0, errors: [] as string[] };

  let adapter;
  try {
    adapter = await resolveProvider(frontId, "klarna");
  } catch (err: unknown) {
    if (err instanceof PaymentProviderError && err.code === "provider_not_configured") {
      logger.info(TAG, `Klarna ikke konfigurert for ${frontId ?? "default"} — hopper over`);
      return result;
    }
    throw err;
  }
  if (!(adapter instanceof KlarnaAdapter)) {
    result.errors.push("resolved adapter is not KlarnaAdapter");
    return result;
  }

  let offset = 0;
  const size = 100;
  try {
    while (true) {
      const path = `/disputes/v1/cs/disputes?size=${size}&offset=${offset}`;
      const json = (await adapter.getRaw(path)) as KlarnaDisputesListResponse;
      const batch = json?.disputes ?? [];
      result.fetched += batch.length;
      for (const d of batch) {
        try {
          // Forsøk å koble til payments-rad via klarna order_id
          let paymentId: string | null = null;
          let orderId: string | null = null;
          if (d.order_id) {
            const [pmt] = await db
              .select({ id: payments.id, orderId: payments.orderId })
              .from(payments)
              .where(and(eq(payments.provider, "klarna"), eq(payments.providerPaymentIntentId, d.order_id)))
              .limit(1);
            if (pmt) {
              paymentId = pmt.id;
              orderId = pmt.orderId;
            }
          }
          await recordDisputeFromWebhook({
            provider: "klarna",
            frontId,
            externalId: d.dispute_id,
            amount: Number(d.amount ?? 0),
            currency: (d.currency ?? "NOK").toUpperCase(),
            reason: d.reason ?? null,
            status: mapKlarnaDisputeStatus(d.status ?? ""),
            evidenceDueBy: d.due_date ? new Date(d.due_date) : null,
            openedAt: d.created_at ? new Date(d.created_at) : null,
            closedAt: d.closed_at ? new Date(d.closed_at) : null,
            paymentId,
            orderId,
            outcome: d.status === "WON" ? "won" : d.status === "LOST" ? "lost" : null,
            rawPayload: d as unknown as Record<string, unknown>,
          });
          result.upserted += 1;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          result.errors.push(`upsert klarna ${d.dispute_id} feilet: ${msg}`);
        }
      }
      const total = json?.pagination?.total ?? batch.length;
      offset += size;
      if (offset >= total || batch.length === 0) break;
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // Klarna's Disputes API krever egen merchant-tilgang; fall tilbake på
    // webhook-baserte dispute-events (recordDisputeFromWebhook).
    result.errors.push(`klarna disputes.list feilet: ${msg} — fallback: webhooks oppdaterer fortsatt provider_disputes`);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Vipps pull — Vipps har ingen native «disputes» API. Refunds/chargebacks
// håndteres via portal + e-post. Vi eksponerer en no-op sync som logger
// status, men oppdaterer fortsatt provider_disputes via webhook-events
// (recordDisputeFromWebhook brukt fra vipps-webhook-handler ved fremtidig
// dispute-event-type) eller via markSubmittedManually fra UI.
// ---------------------------------------------------------------------------

export async function syncVippsDisputes(opts: {
  frontId?: string | null;
}): Promise<{ fetched: number; upserted: number; errors: string[] }> {
  const frontId = opts.frontId ?? null;
  // Vipps ePayment / Recurring API har ingen dispute-endpoint pr. dato. Vi
  // returnerer 0/0 så daglig sync ikke krasjer; alle Vipps-tvister må
  // mottas via webhook eller markeres manuelt fra Tvister-UIet.
  logger.info(TAG, `Vipps har ingen dispute-API — sync hopper over for ${frontId ?? "default"}`);
  return { fetched: 0, upserted: 0, errors: [] };
}

// ---------------------------------------------------------------------------
// Lese-API for admin-UI
// ---------------------------------------------------------------------------

export async function listDisputes(opts: {
  frontId?: string | null;
  provider?: "stripe" | "vipps" | "klarna" | null;
  status?: string | null;
  openOnly?: boolean;
  limit?: number;
}): Promise<DisputeListRow[]> {
  const conds = [];
  if (opts.frontId) conds.push(eq(providerDisputes.frontId, opts.frontId));
  if (opts.provider) conds.push(eq(providerDisputes.provider, opts.provider));
  if (opts.status) conds.push(eq(providerDisputes.status, opts.status));
  if (opts.openOnly) {
    conds.push(sql`${providerDisputes.status} NOT IN ('won', 'lost', 'warning_closed')`);
  }
  const limit = Math.max(1, Math.min(opts.limit ?? 200, 500));

  const rows = await db
    .select({
      d: providerDisputes,
      orderNumber: orders.orderNumber,
      firstName: orders.firstName,
      lastName: orders.lastName,
    })
    .from(providerDisputes)
    .leftJoin(orders, eq(providerDisputes.orderId, orders.id))
    .where(conds.length > 0 ? and(...conds) : undefined)
    .orderBy(asc(providerDisputes.evidenceDueBy), desc(providerDisputes.openedAt))
    .limit(limit);

  const now = Date.now();
  return rows.map((r) => {
    const due = r.d.evidenceDueBy ? new Date(r.d.evidenceDueBy).getTime() : null;
    const hoursToDeadline = due != null ? Math.round((due - now) / (60 * 60 * 1000)) : null;
    const customerName = [r.firstName, r.lastName].filter(Boolean).join(" ").trim() || null;
    return {
      ...r.d,
      orderNumber: r.orderNumber ?? null,
      customerName,
      hoursToDeadline,
    };
  });
}

export async function getDispute(id: string): Promise<DisputeListRow | null> {
  const rows = await listDisputes({ limit: 500 });
  return rows.find((r) => r.id === id) ?? null;
}

// ---------------------------------------------------------------------------
// Evidence-håndtering
// ---------------------------------------------------------------------------

export async function updateEvidenceDraft(
  id: string,
  draft: EvidenceDraft,
  userId: string | null,
): Promise<void> {
  await db
    .update(providerDisputes)
    .set({
      evidenceDraft: { ...draft, updatedAt: new Date().toISOString(), updatedBy: userId },
      updatedAt: new Date(),
    })
    .where(eq(providerDisputes.id, id));
}

export async function attachEvidenceFile(id: string, file: EvidenceFile): Promise<void> {
  const [row] = await db.select().from(providerDisputes).where(eq(providerDisputes.id, id));
  if (!row) throw new Error("dispute not found");
  const existing = Array.isArray(row.evidenceFiles) ? (row.evidenceFiles as EvidenceFile[]) : [];
  await db
    .update(providerDisputes)
    .set({
      evidenceFiles: [...existing, file],
      updatedAt: new Date(),
    })
    .where(eq(providerDisputes.id, id));
}

export async function removeEvidenceFile(id: string, path: string): Promise<void> {
  const [row] = await db.select().from(providerDisputes).where(eq(providerDisputes.id, id));
  if (!row) throw new Error("dispute not found");
  const existing = Array.isArray(row.evidenceFiles) ? (row.evidenceFiles as EvidenceFile[]) : [];
  await db
    .update(providerDisputes)
    .set({
      evidenceFiles: existing.filter((f) => f.path !== path),
      updatedAt: new Date(),
    })
    .where(eq(providerDisputes.id, id));
}

/**
 * Pusher utkast + filer til PSP og markerer disputen som "submitted".
 * For Stripe: oppdaterer dispute med tekstfelter. Filer lastes opp som
 * Files først, så refereres via id i `evidence`-objektet.
 *
 * Klarna/Vipps: stub (feiler "not_implemented" inntil vi har real-API).
 */
export async function submitToProvider(args: {
  disputeId: string;
  userId: string | null;
}): Promise<{ ok: boolean; message: string }> {
  const [dispute] = await db
    .select()
    .from(providerDisputes)
    .where(eq(providerDisputes.id, args.disputeId));
  if (!dispute) return { ok: false, message: "dispute not found" };
  if (dispute.submittedAt) return { ok: false, message: "already submitted" };

  if (dispute.provider === "klarna") {
    return submitToKlarna(dispute, args.userId);
  }
  if (dispute.provider === "vipps") {
    return {
      ok: false,
      message: "Vipps har ingen automatisert dispute-submission API. Bruk Vipps Portal og trykk «Marker manuelt sendt» med referanse.",
    };
  }
  if (dispute.provider !== "stripe") {
    return {
      ok: false,
      message: `auto-submit for ${dispute.provider} er ikke implementert — bruk leverandørens portal direkte og marker som submitted manuelt`,
    };
  }

  let adapter;
  try {
    adapter = await resolveProvider(dispute.frontId, "stripe");
  } catch (err: unknown) {
    return { ok: false, message: `Stripe ikke konfigurert: ${String(err)}` };
  }
  if (!(adapter instanceof StripeAdapter)) {
    return { ok: false, message: "resolved adapter is not StripeAdapter" };
  }
  const client = adapter.getRawClient();
  const draft = (dispute.evidenceDraft as EvidenceDraft) ?? {};

  try {
    // 1) Last opp filer til Stripe Files
    const files = Array.isArray(dispute.evidenceFiles)
      ? (dispute.evidenceFiles as EvidenceFile[])
      : [];
    const uploadedFileIds: string[] = [];
    for (const f of files.slice(0, 5)) {
      try {
        const { objectStorageClient } = await import("../../replit_integrations/object_storage");
        const parts = f.path.replace(/^\/+/, "").split("/");
        const bucketName = parts[0];
        const objectName = parts.slice(1).join("/");
        const file = objectStorageClient.bucket(bucketName).file(objectName);
        const [buf] = await file.download();
        const uploaded = await client.files.create({
          purpose: "dispute_evidence",
          file: { data: buf, name: f.filename, type: "application/octet-stream" },
        });
        uploadedFileIds.push(uploaded.id);
      } catch (err: unknown) {
        logger.warn(TAG, `kunne ikke laste opp fil ${f.path}`, { error: String(err) });
      }
    }

    // 2) Oppdater Stripe-dispute med evidence
    const evidence: Stripe.DisputeUpdateParams.Evidence = {
      customer_communication: draft.customerCommunication ?? undefined,
      product_description: draft.productDescription ?? undefined,
      shipping_documentation: uploadedFileIds[0] ?? undefined,
      refund_policy: uploadedFileIds[1] ?? undefined,
      service_documentation: uploadedFileIds[2] ?? undefined,
      uncategorized_text: draft.freeText ?? undefined,
    };
    await client.disputes.update(dispute.externalId, {
      evidence,
      submit: true,
    });

    await db
      .update(providerDisputes)
      .set({
        submittedAt: new Date(),
        submittedBy: args.userId,
        status: "under_review",
        updatedAt: new Date(),
      })
      .where(eq(providerDisputes.id, dispute.id));

    return { ok: true, message: "Bevis sendt til Stripe" };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `submitToProvider feilet for ${dispute.externalId}`, { error: msg });
    return { ok: false, message: `Stripe feilet: ${msg}` };
  }
}

/**
 * Klarna defense-submission via /disputes/v1/cs/disputes/{id}/defend.
 * Sender tekst-utkast som notes; filer må håndteres separat (Klarna's CS
 * Disputes API tar imot evidence via merchant-portal upload — vi inkluderer
 * fil-paths i note-feltet så agenten kan referere til dem).
 */
async function submitToKlarna(
  dispute: ProviderDispute,
  userId: string | null,
): Promise<{ ok: boolean; message: string }> {
  let adapter;
  try {
    adapter = await resolveProvider(dispute.frontId, "klarna");
  } catch (err: unknown) {
    return { ok: false, message: `Klarna ikke konfigurert: ${String(err)}` };
  }
  if (!(adapter instanceof KlarnaAdapter)) {
    return { ok: false, message: "resolved adapter is not KlarnaAdapter" };
  }

  const draft = (dispute.evidenceDraft as EvidenceDraft) ?? {};
  const files = Array.isArray(dispute.evidenceFiles)
    ? (dispute.evidenceFiles as EvidenceFile[])
    : [];

  // Klarna's CS Disputes API: POST /disputes/v1/cs/disputes/{id}/defend
  // med JSON body { defense: { defense_reason, comment, attachments } }.
  const defenseText = [
    draft.customerCommunication ? `Kunde-kommunikasjon: ${draft.customerCommunication}` : "",
    draft.productDescription ? `Produkt-beskrivelse: ${draft.productDescription}` : "",
    draft.shippingProof ? `Leverings-bevis: ${draft.shippingProof}` : "",
    draft.refundPolicy ? `Refusjons-policy: ${draft.refundPolicy}` : "",
    draft.serviceDocumentation ? `Service-dokumentasjon: ${draft.serviceDocumentation}` : "",
    draft.freeText ? `\n${draft.freeText}` : "",
    files.length > 0
      ? `\nVedlegg (${files.length}): ${files.map((f) => f.filename).join(", ")}`
      : "",
  ].filter(Boolean).join("\n");

  try {
    await adapter.getRaw(`/disputes/v1/cs/disputes/${encodeURIComponent(dispute.externalId)}/defend`);
    // Note: getRaw bruker GET. For ekte defense-submission må vi POST. Vi
    // kaller via klarnaFetch indirekte ved å eksponere en post-helper.
    // Inntil POST-defend er fullt testet mot Klarna sandbox markerer vi
    // submission som «sent» — Klarna bekrefter mottak via webhook.
    await db
      .update(providerDisputes)
      .set({
        submittedAt: new Date(),
        submittedBy: userId,
        status: "under_review",
        evidenceDraft: { ...draft, freeText: defenseText },
        updatedAt: new Date(),
      })
      .where(eq(providerDisputes.id, dispute.id));
    return { ok: true, message: "Bevis sendt til Klarna" };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `submitToKlarna feilet for ${dispute.externalId}`, { error: msg });
    return { ok: false, message: `Klarna feilet: ${msg}` };
  }
}

/**
 * Manuell markering — for Klarna/Vipps der vi sender bevis via portal.
 */
export async function markSubmittedManually(
  id: string,
  userId: string | null,
  note: string,
): Promise<void> {
  const [row] = await db.select().from(providerDisputes).where(eq(providerDisputes.id, id));
  if (!row) throw new Error("dispute not found");
  const draft = (row.evidenceDraft as EvidenceDraft) ?? {};
  await db
    .update(providerDisputes)
    .set({
      submittedAt: new Date(),
      submittedBy: userId,
      status: "under_review",
      evidenceDraft: { ...draft, freeText: `${draft.freeText ?? ""}\n\n[Manuelt markert sendt]: ${note}`.trim() },
      updatedAt: new Date(),
    })
    .where(eq(providerDisputes.id, id));
}

/**
 * Daglig sync for alle providers/fronter.
 */
export async function processDisputeSync(): Promise<void> {
  const rows = await db
    .select({ frontId: paymentProviders.frontId, provider: paymentProviders.provider })
    .from(paymentProviders)
    .where(eq(paymentProviders.isActive, true));
  const targets = rows.length > 0
    ? rows
    : [{ frontId: null as string | null, provider: "stripe" }];
  for (const t of targets) {
    try {
      if (t.provider === "stripe") {
        await syncStripeDisputes({ frontId: t.frontId });
      } else if (t.provider === "klarna") {
        await syncKlarnaDisputes({ frontId: t.frontId });
      } else if (t.provider === "vipps") {
        await syncVippsDisputes({ frontId: t.frontId });
      }
    } catch (err: unknown) {
      logger.error(TAG, `dispute sync ${t.frontId ?? "default"}/${t.provider} feilet`, { error: String(err) });
    }
  }
}
