// Admin-API for DSAR-saker (GDPR) — Task #449. Brukes av MatrixCore →
// GDPR-saker-skjermen. List, detalj, godkjenn (eksporter / slett),
// avvis, og legg til admin-notat. SLA-nedtelling beregnes klient-side
// fra `slaDeadline`.
//
// Sletting i V1 er konservativ: vi ANONYMISERER kunden i vår egen DB
// (PII byttes med uuid-baserte placeholders) og merker DSAR som
// completed. Eksterne system (Tripletex, Resend) håndteres manuelt
// inntil videre — markeres i `auditPayload`.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  dsarRequests,
  customers,
  customerDocuments,
  orders,
  subscriptions,
  consentLog,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";

const TAG = "DsarAdmin";

export function registerDsarAdminRoutes(app: Express): void {
  // GET /api/admin/dsar — kø-liste med filter på status og kind.
  app.get("/api/admin/dsar", requireAdmin, async (req: Request, res: Response) => {
    try {
      const status = (req.query.status as string | undefined)?.split(",").filter(Boolean);
      const kind = req.query.kind as string | undefined;
      const limit = Math.min(parseInt((req.query.limit as string) ?? "100", 10), 500);

      const conds = [];
      if (status && status.length > 0) conds.push(inArray(dsarRequests.status, status));
      if (kind) conds.push(eq(dsarRequests.kind, kind));

      const rows = await db
        .select({ dsar: dsarRequests, customer: customers })
        .from(dsarRequests)
        .leftJoin(customers, eq(customers.id, dsarRequests.customerId))
        .where(conds.length > 0 ? and(...conds) : undefined)
        .orderBy(desc(dsarRequests.requestedAt))
        .limit(limit);

      res.json({ requests: rows });
    } catch (err) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/dsar/:id — full detalj inkl. relaterte dokumenter.
  app.get("/api/admin/dsar/:id", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(dsarRequests).where(eq(dsarRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      const customer = row.customerId
        ? (await db.select().from(customers).where(eq(customers.id, row.customerId)).limit(1))[0]
        : null;
      const exportDoc = row.exportDocumentId
        ? (await db.select().from(customerDocuments).where(eq(customerDocuments.id, row.exportDocumentId)).limit(1))[0]
        : null;
      res.json({ dsar: row, customer, exportDoc });
    } catch (err) {
      logger.error(TAG, "detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // PATCH /api/admin/dsar/:id — handle DSAR.
  // action='process_export' → bygger JSON-eksport av alt vi har om kunden,
  //                          lagrer som customer_document (kind='dsar_export'),
  //                          markerer completed.
  // action='process_delete' → anonymiserer kunden og markerer completed.
  // action='reject'         → markerer rejected med rejectReason.
  // action='note'           → bare admin-notat.
  const patchSchema = z.object({
    action: z.enum(["process_export", "process_delete", "reject", "note"]),
    adminNote: z.string().max(2000).optional(),
    rejectReason: z.string().max(2000).optional(),
    processedBy: z.string().max(100).optional(),
    // Task #449 — admin-overstyrer 30-dagers vente-vinduet (kun for
    // dokumenterte tilfeller der kunden eksplisitt ber om umiddelbar
    // sletting og verifisering er gjort manuelt).
    overrideGracePeriod: z.boolean().optional(),
  });
  app.patch("/api/admin/dsar/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = patchSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }

      const [row] = await db.select().from(dsarRequests).where(eq(dsarRequests.id, req.params.id)).limit(1);
      if (!row) { res.status(404).json({ error: "not found" }); return; }

      const updates: Record<string, unknown> = {
        adminNote: parsed.data.adminNote ?? row.adminNote,
        processedBy: parsed.data.processedBy ?? row.processedBy ?? "admin",
        updatedAt: new Date(),
      };

      if (parsed.data.action === "process_export") {
        if (row.kind !== "export") {
          res.status(400).json({ error: "Kan kun prosessere export på export-saker" });
          return;
        }
        // Hent alt vi har om kunden.
        const customerId = row.customerId;
        const exportPayload: Record<string, unknown> = { generatedAt: new Date().toISOString(), dsarId: row.id };
        if (customerId) {
          const [cust] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
          exportPayload.customer = cust ?? null;
          exportPayload.orders = await db.select().from(orders).where(eq(orders.customerId, customerId));
          exportPayload.subscriptions = await db.select().from(subscriptions).where(eq(subscriptions.customerId, customerId));
          // Task #588 — eksporten skiller nå mellom kundens GJELDENDE
          // samtykke (én rad per front, basert på `is_current`-flagget) og
          // hele audit-historikken. Rapport-mottakere kan dermed lese den
          // dedupert listen direkte uten å gjøre egen filtrering, mens den
          // fulle historikken fortsatt er tilgjengelig for sporbarhet.
          const allConsents = await db
            .select()
            .from(consentLog)
            .where(eq(consentLog.customerId, customerId))
            .orderBy(desc(consentLog.createdAt));
          exportPayload.consentCurrent = allConsents.filter((c) => c.isCurrent);
          exportPayload.consentHistory = allConsents.map((c) => ({ ...c, isCurrent: c.isCurrent }));
          exportPayload.dsarHistory = await db.select().from(dsarRequests).where(eq(dsarRequests.customerId, customerId));
        }
        // Lagre som customer_document (vi bruker pdfPath som "logical path",
        // selve dataene ligger i auditPayload — JSON last ned via portalen).
        const [doc] = await db.insert(customerDocuments).values({
          customerId: row.customerId,
          frontId: row.frontId,
          kind: "dsar_export",
          pdfPath: `dsar/${row.id}.json`,
          recipientEmail: row.email,
          metadata: { dsarId: row.id, kind: "export" },
        }).returning();
        updates.exportDocumentId = doc.id;
        updates.status = "completed";
        updates.completedAt = new Date();
        updates.auditPayload = exportPayload;
      } else if (parsed.data.action === "process_delete") {
        if (row.kind !== "delete") {
          res.status(400).json({ error: "Kan kun prosessere delete på delete-saker" });
          return;
        }
        // Task #449 — håndhev 30-dagers vente-vindu (scheduledDeleteAt).
        // Kunden kan trekke tilbake DELETE i grace-perioden via portalen.
        // Admin kan overstyre med `overrideGracePeriod=true` ved dokumentert
        // verifisering (auditeres).
        const now = new Date();
        const scheduled = row.scheduledDeleteAt ? new Date(row.scheduledDeleteAt) : null;
        if (scheduled && now < scheduled && !parsed.data.overrideGracePeriod) {
          const daysLeft = Math.ceil((scheduled.getTime() - now.getTime()) / 86400000);
          res.status(409).json({
            error: `Sletting kan tidligst utføres ${scheduled.toISOString().slice(0, 10)} (${daysLeft} dager igjen av grace-perioden). Send overrideGracePeriod=true for å overstyre etter manuell verifisering.`,
            scheduledDeleteAt: row.scheduledDeleteAt,
            daysLeft,
          });
          return;
        }
        const customerId = row.customerId;
        const audit: Record<string, unknown> = { processedAt: new Date().toISOString(), tablesScrubbed: [] as string[] };
        if (customerId) {
          // Anonymiser kunden — bytt PII med placeholders.
          const anonId = `anon-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
          await db.update(customers).set({
            firstName: "[slettet]",
            lastName: "[slettet]",
            email: `${anonId}@deleted.local`,
            phone: anonId,
            address: null,
            zipCode: null,
            city: null,
            updatedAt: new Date(),
          }).where(eq(customers.id, customerId));
          (audit.tablesScrubbed as string[]).push("customers");
          audit.customerId = customerId;
        }
        audit.externalSystemsNote = "Tripletex/Resend må håndteres manuelt — V1 begrensning";
        updates.status = "completed";
        updates.completedAt = new Date();
        updates.auditPayload = audit;
      } else if (parsed.data.action === "reject") {
        updates.status = "rejected";
        updates.rejectReason = parsed.data.rejectReason ?? "Ikke spesifisert";
        updates.completedAt = new Date();
      } else if (parsed.data.action === "note") {
        // Kun notat — ingen statusendring.
      }

      const [updated] = await db.update(dsarRequests).set(updates).where(eq(dsarRequests.id, row.id)).returning();
      res.json({ dsar: updated });
    } catch (err) {
      logger.error(TAG, "patch failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}
