// Admin-API for angrerett-saker — Task #224 (T3). Brukes av
// Returbehandling-skjermen (admin-shell). Liste, detalj, godkjenn,
// avslå, og marker som refundert. Alle beslutninger speiles til kunden
// som e-post via EmailDispatcher.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, desc, and, inArray, sql } from "drizzle-orm";
import {
  withdrawalRequests, orders, customers, customerDocuments, fronts,
  shipmentTrackingEvents, auditLogs, emailOutbox,
} from "@shared/schema";
import { users } from "@shared/schema/core";
import { asc } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { sendOrderEmail } from "../services/email/dispatcher";
import { buildSingleAmountVar } from "../email";
import { logger } from "../logger";
import { applyReturnMethodAndNotify } from "../services/return-method-apply";
import { cancelSubscriptionIfPendingFirstDeliveryWithdrawal } from "../services/return-first-delivery-cancel";
import { buildReturnStatusUrl } from "../services/return-status-token";

const TAG = "WithdrawalsAdmin";

export function registerWithdrawalsAdminRoutes(app: Express): void {
  // GET /api/admin/withdrawals — listing med filtre.
  app.get("/api/admin/withdrawals", requireAdmin, async (req: Request, res: Response) => {
    try {
      const status = (req.query.status as string | undefined)?.split(",").filter(Boolean);
      const frontId = req.query.frontId as string | undefined;
      const limit = Math.min(parseInt((req.query.limit as string) ?? "100", 10), 500);

      const conds = [];
      if (status && status.length > 0) conds.push(inArray(withdrawalRequests.status, status));
      if (frontId) conds.push(eq(withdrawalRequests.frontId, frontId));
      // Task #2004 (RR-2) — filter på auto-decision (auto_approve, manual_review,
      // auto_reject, snoozed). Komma-separert. "none" matcher rader uten avgjørelse.
      const autoDecision = (req.query.autoDecision as string | undefined)?.split(",").filter(Boolean);
      if (autoDecision && autoDecision.length > 0) {
        const includeNone = autoDecision.includes("none");
        const concrete = autoDecision.filter((d) => d !== "none");
        if (includeNone && concrete.length > 0) {
          conds.push(sql`(${withdrawalRequests.autoDecision} IS NULL OR ${inArray(withdrawalRequests.autoDecision, concrete)})`);
        } else if (includeNone) {
          conds.push(sql`${withdrawalRequests.autoDecision} IS NULL`);
        } else {
          conds.push(inArray(withdrawalRequests.autoDecision, concrete));
        }
      }

      const rows = await db
        .select({
          withdrawal: withdrawalRequests,
          order: orders,
          customer: customers,
          front: fronts,
          // Task #630 — siste e-postvarsling for return_label_ready (én rad
          // per (orderId, kind) takket være unique index i email_outbox).
          // UI i Returbehandling viser pille "E-post sendt / Levert / Bounce".
          notification: {
            id: emailOutbox.id,
            status: emailOutbox.status,
            toEmail: emailOutbox.toEmail,
            sentAt: emailOutbox.sentAt,
            deliveredAt: emailOutbox.deliveredAt,
            bouncedAt: emailOutbox.bouncedAt,
            complainedAt: emailOutbox.complainedAt,
            lastError: emailOutbox.lastError,
            updatedAt: emailOutbox.updatedAt,
          },
        })
        .from(withdrawalRequests)
        .leftJoin(orders, eq(orders.id, withdrawalRequests.orderId))
        .leftJoin(customers, eq(customers.id, withdrawalRequests.customerId))
        .leftJoin(fronts, eq(fronts.id, withdrawalRequests.frontId))
        .leftJoin(emailOutbox, and(
          eq(emailOutbox.relatedOrderId, withdrawalRequests.orderId),
          eq(emailOutbox.kind, "return_label_ready"),
        ))
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(withdrawalRequests.requestedAt))
        .limit(limit);

      // Drizzle returnerer alle felter som null på no-match leftJoin —
      // normaliser slik at `notification` blir null i stedet for et
      // objekt fullt av null-felter (lettere å sjekke i UI).
      const normalized = rows.map((r) => ({
        ...r,
        notification: r.notification && r.notification.id ? r.notification : null,
      }));

      res.json({ withdrawals: normalized });
    } catch (err: unknown) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/withdrawals/:id — detalj inkl. dokumenter.
  app.get("/api/admin/withdrawals/:id", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
      const customer = row.customerId
        ? (await db.select().from(customers).where(eq(customers.id, row.customerId)).limit(1))[0]
        : null;
      const docs = await db.select().from(customerDocuments).where(eq(customerDocuments.relatedOrderId, row.orderId)).orderBy(desc(customerDocuments.createdAt));
      // Task #615 — tracking-events for retur-pakka.
      const events = await db.select().from(shipmentTrackingEvents)
        .where(and(
          eq(shipmentTrackingEvents.subjectType, "withdrawal"),
          eq(shipmentTrackingEvents.subjectId, row.id),
        ))
        .orderBy(asc(shipmentTrackingEvents.occurredAt));
      // Task #1044 — siste re-sendinger av returlapp-e-post fra audit-
      // loggen. Vises i rad-utvidelsen så admin ser «Sendt på nytt N
      // ganger — sist av X kl. tidspunkt» og unngår å trykke knappen
      // i parallell med en annen admin.
      const resendRows = await db.select({
        id: auditLogs.id,
        createdAt: auditLogs.createdAt,
        adminUser: auditLogs.adminUser,
        details: auditLogs.details,
        userDisplayName: users.displayName,
        userUsername: users.username,
      })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.adminUser))
        .where(and(
          eq(auditLogs.action, "return_label.resend"),
          eq(auditLogs.entityType, "withdrawal_request"),
          eq(auditLogs.entityId, row.id),
        ))
        .orderBy(desc(auditLogs.createdAt))
        .limit(5);
      res.json({
        withdrawal: row,
        order,
        customer,
        documents: docs,
        events: events.map((ev) => ({
          type: ev.type,
          status: ev.status,
          occurredAt: ev.occurredAt,
          location: ev.location,
          description: ev.description,
        })),
        resendHistory: resendRows.map((r) => ({
          id: r.id,
          at: r.createdAt,
          adminLabel: r.userDisplayName || r.userUsername || r.adminUser,
          recipient: (r.details as Record<string, unknown> | null)?.recipient ?? null,
          dispatchStatus: (r.details as Record<string, unknown> | null)?.dispatchStatus ?? null,
        })),
      });
    } catch (err: unknown) {
      logger.error(TAG, "detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // PATCH /api/admin/withdrawals/:id — godkjenn/avslå/marker refundert.
  const patchSchema = z.object({
    // Task #2004 (RR-2) — `received_inspecting` lagt til som mellomstatus
    // mellom 'received' (lager mottok) og 'refunded' (penger sendt). RR-3
    // bygger inspeksjons-skjermen som flytter saker mellom inspecting →
    // approved-for-refund. Vi støtter handlingen her allerede så admin kan
    // sette statusen manuelt under utrulling.
    action: z.enum(["approve", "reject", "mark_refunded", "mark_inspecting"]),
    adminNote: z.string().max(2000).optional(),
    rejectionReason: z.string().max(2000).optional(),
    refundAmount: z.number().int().min(0).optional(),
    refundReference: z.string().max(200).optional(),
  });
  app.patch("/api/admin/withdrawals/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = patchSchema.safeParse(req.body ?? {});
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() }); return; }

      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }

      const updates: Record<string, unknown> = { adminNote: parsed.data.adminNote ?? row.adminNote, updatedAt: new Date() };
      let emailKind: "withdrawal_rejected" | "refund_receipt" | "withdrawal_received_inspecting" | null = null;
      let extraVars: Record<string, string> = {};
      // Refusjons-beløp i øre (minor units). Brukes nedenfor til å bygge
      // både den gamle `refundAmount`-strengen og — Task #935 — den
      // valuta-aware `refundAmountFormatted` etter at vi har lastet ordren.
      let refundAmountMinor: number | null = null;

      if (parsed.data.action === "approve") {
        if (row.status === "pending") updates.status = "approved";
        // Task #2006 (RR-4): IKKE send legacy `withdrawal_approved`-mal her —
        // `applyReturnMethodAndNotify()` nedenfor sender en metode-spesifikk
        // approval-epost (printable_label/dropoff_qr/...) som inneholder
        // statusUrl + frist + carrier. To eposter ville vært forvirrende.
        refundAmountMinor = parsed.data.refundAmount ?? null;
        extraVars.refundAmount = refundAmountMinor !== null
          ? (refundAmountMinor / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : "";
      } else if (parsed.data.action === "reject") {
        if (row.status === "pending") updates.status = "rejected";
        emailKind = "withdrawal_rejected";
        extraVars.rejectionReason = parsed.data.rejectionReason ?? parsed.data.adminNote ?? "Saken oppfyller ikke vilkårene for angrerett.";
      } else if (parsed.data.action === "mark_inspecting") {
        // RR-2 → RR-3: lager flytter saken til "under inspeksjon".
        if (["received", "approved", "in_transit"].includes(row.status)) {
          updates.status = "received_inspecting";
        }
        // Task #2006 (RR-4) — egen status-overgangs-epost.
        emailKind = "withdrawal_received_inspecting" as never;
        extraVars.statusUrl = buildReturnStatusUrl(row.id);
      } else if (parsed.data.action === "mark_refunded") {
        updates.status = "refunded";
        updates.refundedAt = new Date();
        if (parsed.data.refundAmount) updates.refundAmount = parsed.data.refundAmount;
        if (parsed.data.refundReference) updates.refundReference = parsed.data.refundReference;
        emailKind = "refund_receipt";
        refundAmountMinor = parsed.data.refundAmount ?? 0;
        extraVars.refundAmount = (refundAmountMinor / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        extraVars.refundReference = parsed.data.refundReference ?? "";
      }

      const [updated] = await db.update(withdrawalRequests).set(updates).where(eq(withdrawalRequests.id, row.id)).returning();

      if (emailKind) {
        // Task #935 — bygg valuta-aware `refundAmountFormatted` ved å
        // lese ordrens displayCurrency / displayLocale. Dette speiler
        // hva kunden så i kassen så kvitterings-eposten matcher
        // takk-siden og order_confirmation. Vi setter alltid feltet for
        // approved/receipt-kindene (selv om refundAmount mangler — da
        // til tom streng) så defaultmalens {{refundAmountFormatted}}
        // aldri rendres uinterpolert.
        if (emailKind === "refund_receipt") {
          if (refundAmountMinor !== null) {
            try {
              const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
              const baseCcy = order?.currency ?? "NOK";
              const displayCcy = order?.displayCurrency ?? null;
              const displayLocale = order?.displayLocale ?? "nb-NO";
              extraVars.refundAmountFormatted = await buildSingleAmountVar({
                amountMinor: refundAmountMinor,
                orderCurrency: baseCcy,
                displayCurrency: displayCcy,
                locale: displayLocale,
              });
            } catch (err: unknown) {
              logger.warn(TAG, "refundAmountFormatted build failed", { withdrawalId: row.id, error: String(err) });
              extraVars.refundAmountFormatted = extraVars.refundAmount ? `kr ${extraVars.refundAmount}` : "";
            }
          } else {
            extraVars.refundAmountFormatted = "";
          }
        }

        try {
          await sendOrderEmail({
            kind: emailKind,
            orderId: row.orderId,
            variables: extraVars,
          });
        } catch (err: unknown) {
          logger.error(TAG, `${emailKind} email failed`, { withdrawalId: row.id, error: String(err) });
        }
      }

      // Task #2006 (RR-4) — manuell approve trigger samme metode-velger
      // som auto-flow. Idempotent (no-op hvis returnMethod allerede satt).
      if (parsed.data.action === "approve" && updated.status === "approved") {
        try { await applyReturnMethodAndNotify(updated.id); }
        catch (err: unknown) { logger.warn(TAG, "applyReturnMethod failed", { withdrawalId: updated.id, error: String(err) }); }
      }

      // Task #2006 (RR-4) — refund på første-leverans-angrerett kansellerer
      // det tilhørende abonnementet umiddelbart (RR-2 satte flagget i
      // evaluateAndPersist). No-op hvis sub-en ikke har flagget.
      if (parsed.data.action === "mark_refunded") {
        try { await cancelSubscriptionIfPendingFirstDeliveryWithdrawal(updated.orderId); }
        catch (err: unknown) { logger.warn(TAG, "first-delivery cancel failed", { withdrawalId: updated.id, error: String(err) }); }
      }

      // Task #2007 (RR-5) — best-effort NPS-trigger når saken er lukket.
      if (parsed.data.action === "mark_refunded" || parsed.data.action === "reject") {
        try {
          const { triggerReturnNpsSurvey } = await import("../services/return-nps-trigger");
          await triggerReturnNpsSurvey({
            withdrawalId: updated.id,
            customerId: updated.customerId ?? null,
            orderId: updated.orderId,
            outcome: parsed.data.action === "mark_refunded" ? "refunded" : "rejected",
          });
        } catch (err: unknown) {
          logger.warn(TAG, "NPS trigger failed", { withdrawalId: updated.id, error: String(err) });
        }
      }

      res.json({ withdrawal: updated });
    } catch (err: unknown) {
      logger.error(TAG, "patch failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/withdrawals/:id/return-label/resend — Task #628.
  // «Send på nytt» av returlapp-e-post når kunden har mistet
  // bekreftelsen. Overstyrer dispatcher-en sin idempotens-lås på
  // (orderId, kind=return_label_ready) og kjører sendOrderEmail på
  // nytt med PDF-vedlegget hentet fra eksisterende withdrawal-rad.
  // Audit-loggføres.
  app.post("/api/admin/withdrawals/:id/return-label/resend", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      if (!row.trackingNumber || !row.shippingLabelUrl) {
        res.status(409).json({ error: "Returlappen er ikke bestilt ennå — bruk «Hent ny fraktlapp» først" });
        return;
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
      if (!order) { res.status(409).json({ error: "Tilknyttet ordre finnes ikke" }); return; }
      if (!order.email && !req.body?.recipientOverride) {
        res.status(409).json({ error: "Ordren mangler e-post" });
        return;
      }

      const { fetchLabelPdfBytes, carrierDisplayName, shippingLabelFilename } =
        await import("../services/email/shipping-label-attachment");
      const { shippingService } = await import("../services/shipping");

      const pdfBytes = await fetchLabelPdfBytes(row.shippingLabelUrl);
      const trackingUrl = row.carrier && row.trackingNumber
        ? shippingService.buildTrackingUrl(row.carrier as "postnord" | "bring", row.trackingNumber)
        : null;

      const recipientOverride = typeof req.body?.recipientOverride === "string" && req.body.recipientOverride.trim()
        ? req.body.recipientOverride.trim()
        : undefined;

      const result = await sendOrderEmail({
        kind: "return_label_ready",
        orderId: row.orderId,
        forceResend: true,
        recipientOverride,
        variables: {
          trackingNumber: row.trackingNumber ?? "",
          trackingUrl: trackingUrl ?? "",
          carrierName: carrierDisplayName(row.carrier),
        },
        attachments: pdfBytes
          ? [{
              kind: "shipping_label",
              pdf: pdfBytes,
              filename: shippingLabelFilename({ trackingNumber: row.trackingNumber, prefix: "returlapp" }),
              metadata: {
                carrier: row.carrier,
                trackingNumber: row.trackingNumber,
                labelId: row.shippingLabelId,
                returnRequestId: row.id,
                resend: true,
              },
            }]
          : undefined,
      });

      try {
        const { logAudit } = await import("../audit");
        await logAudit(req, "return_label.resend", "withdrawal_request", row.id, {
          kind: "return_label_ready",
          orderId: row.orderId,
          trackingNumber: row.trackingNumber,
          carrier: row.carrier,
          recipient: recipientOverride ?? order.email,
          dispatchStatus: result.status,
          messageId: result.messageId,
          hadAttachment: !!pdfBytes,
        });
      } catch (auditErr) {
        logger.warn(TAG, "return-label resend audit log failed", { withdrawalId: row.id, error: String(auditErr) });
      }

      if (result.status === "failed") {
        res.status(502).json({
          error: "Kunne ikke sende e-post på nytt",
          reason: result.reason ?? "send_failed",
          dispatch: result,
        });
        return;
      }

      res.json({
        ok: true,
        dispatch: result,
        recipient: recipientOverride ?? order.email,
        trackingNumber: row.trackingNumber,
        trackingUrl,
        attachmentIncluded: !!pdfBytes,
      });
    } catch (err: unknown) {
      logger.error(TAG, "return-label resend handler error", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/withdrawals/:id/retry-label — Task #611. Brukes når
  // returlapp-bestillingen feilet under create-flyt eller når PostNord/
  // Bring var nede. Idempotent: returnerer eksisterende label hvis vi
  // allerede har en trackingNumber på raden.
  app.post("/api/admin/withdrawals/:id/retry-label", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      if (row.trackingNumber && row.shippingLabelUrl && row.carrierState !== "label_failed") {
        res.json({ withdrawal: row, retried: false, reason: "already_issued" });
        return;
      }
      const [order] = await db.select().from(orders).where(eq(orders.id, row.orderId)).limit(1);
      if (!order) { res.status(409).json({ error: "Tilknyttet ordre finnes ikke" }); return; }

      const { shippingService, getDefaultCarrier, orderAddressToShippingAddress } = await import("../services/shipping");
      // Task #1971 — lag-spesifikk mottak-adresse for retur.
      const { getShipFromAddressForWarehouse } = await import("../services/warehouse-router");
      const toAddress = orderAddressToShippingAddress(order);
      if (!toAddress) {
        await db.update(withdrawalRequests).set({ carrierState: "label_failed", carrierUpdatedAt: new Date() }).where(eq(withdrawalRequests.id, row.id));
        res.status(409).json({ error: "Ordren mangler leveringsadresse" });
        return;
      }
      const carrier = (row.carrier as "postnord" | "bring" | null) ?? getDefaultCarrier();
      const safeCarrier: "postnord" | "bring" = carrier === "bring" ? "bring" : "postnord";
      try {
        const label = await shippingService.createLabel({
          carrier: safeCarrier,
          fromAddress: toAddress,
          toAddress: await getShipFromAddressForWarehouse(order.warehouseId ?? null),
          parcel: { weightGrams: 500, description: "Retur" },
          reference: `ret-${row.id}-r${Date.now()}`,
          isReturn: true,
        });
        const [updated] = await db.update(withdrawalRequests).set({
          shippingLabelId: label.labelId,
          shippingLabelUrl: label.labelUrl,
          trackingNumber: label.trackingNumber,
          carrier: label.carrier,
          carrierState: label.isStub ? "label_issued_stub" : "label_issued",
          carrierUpdatedAt: new Date(),
          updatedAt: new Date(),
        }).where(eq(withdrawalRequests.id, row.id)).returning();
        res.json({ withdrawal: updated, retried: true, isStub: label.isStub });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        await db.update(withdrawalRequests).set({ carrierState: "label_failed", carrierUpdatedAt: new Date() }).where(eq(withdrawalRequests.id, row.id));
        logger.error(TAG, "retry label failed", { withdrawalId: row.id, error: message });
        res.status(502).json({ error: "Kunne ikke bestille fraktlapp", detail: message });
      }
    } catch (err: unknown) {
      logger.error(TAG, "retry-label failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // POST /api/admin/withdrawals/:id/auto-decision/override — Task #2004 (RR-2).
  // Tre handlinger:
  //   - "rerun"         kjør motoren på nytt (etter policy-endring)
  //   - "force_approve" overstyr til auto_approve uavhengig av gates
  //   - "force_reject"  overstyr til auto_reject (gir én begrunnelse)
  const overrideSchema = z.object({
    action: z.enum(["rerun", "force_approve", "force_reject"]),
    reason: z.string().max(500).optional(),
  });
  app.post("/api/admin/withdrawals/:id/auto-decision/override", requireAdmin, async (req, res) => {
    try {
      const parsed = overrideSchema.safeParse(req.body ?? {});
      if (!parsed.success) { res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() }); return; }
      const [row] = await db.select().from(withdrawalRequests).where(eq(withdrawalRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }

      const adminUserId = (req as Request & { user?: { id?: string } }).user?.id ?? null;
      const now = new Date();

      if (parsed.data.action === "rerun") {
        const { evaluateAndPersist } = await import("../services/return-auto-decision");
        await db.update(withdrawalRequests).set({
          autoDecisionRetryCount: 0,
          autoDecisionOverriddenAt: now,
          autoDecisionOverriddenBy: adminUserId,
        }).where(eq(withdrawalRequests.id, row.id));
        const result = await evaluateAndPersist(row.id, { triggeredBy: "override", adminUserId });
        res.json({ ok: true, result });
        return;
      }

      const decision = parsed.data.action === "force_approve" ? "auto_approve" : "auto_reject";
      const newStatus = decision === "auto_approve" ? "approved" : "rejected";
      const overrideReason = {
        ...((row.autoDecisionReason ?? {}) as Record<string, unknown>),
        rr2Override: {
          decision,
          adminUserId,
          reason: parsed.data.reason ?? null,
          overriddenAt: now.toISOString(),
        },
      };
      await db.update(withdrawalRequests).set({
        autoDecision: decision,
        autoDecisionAt: now,
        autoDecisionReason: overrideReason,
        autoDecisionOverriddenAt: now,
        autoDecisionOverriddenBy: adminUserId,
        status: newStatus,
        updatedAt: now,
      }).where(eq(withdrawalRequests.id, row.id));

      try {
        await db.execute(sql`
          INSERT INTO audit_logs (action, entity_type, entity_id, admin_user, details)
          VALUES ('return_auto_decision_override', 'withdrawal_request', ${row.id}, ${adminUserId},
            ${JSON.stringify({ decision, reason: parsed.data.reason ?? null })}::jsonb)
        `);
      } catch (auditErr) {
        logger.warn(TAG, "override audit log failed", { withdrawalId: row.id, error: String(auditErr) });
      }

      res.json({ ok: true, decision, status: newStatus });
    } catch (err) {
      logger.error(TAG, "auto-decision override failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
