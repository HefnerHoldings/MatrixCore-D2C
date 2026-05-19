// Admin-API for DSAR-saker (GDPR) — Task #449 + Task #2488.
// Brukes av MatrixCore → GDPR-saker-skjermen. List, detalj, godkjenn
// (eksporter / slett), avvis, og legg til admin-notat. SLA-nedtelling
// beregnes klient-side fra `slaDeadline`.
//
// Task #2488: bruker `buildExport`-workeren som lagrer ZIP i privat
// object-storage og `scrubCustomer`-workeren som maskerer PII på tvers
// av tabeller idempotent. Audit-logger hver state-overgang. Scopes
// kø-lista på `req.tenantContext.tenantId` slik at superadmin på
// platform-nivå ser alt, mens tenant-admins kun ser egne tenants.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { withTenantScope, PLATFORM_SUPERADMIN_TENANT_SENTINEL } from "../db-scope";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  dsarRequests,
  customers,
  customerDocuments,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { buildExport, signDownloadUrl } from "../services/gdpr/export-worker";
import { scrubCustomer, buildPiiSnapshotHash } from "../services/gdpr/delete-worker";
import { sendDsrCompletion } from "../services/gdpr/email";

const TAG = "DsarAdmin";

export function registerDsarAdminRoutes(app: Express): void {
  // GET /api/admin/dsar — kø-liste med filter på status og kind.
  // Task #2488: scoper på tenant_id når en non-platform admin er innlogget.
  app.get("/api/admin/dsar", requireAdmin, async (req: Request, res: Response) => {
    try {
      const status = (req.query.status as string | undefined)?.split(",").filter(Boolean);
      const kind = req.query.kind as string | undefined;
      const limit = Math.min(parseInt((req.query.limit as string) ?? "100", 10), 500);

      const conds = [];
      if (status && status.length > 0) conds.push(inArray(dsarRequests.status, status));
      if (kind) conds.push(eq(dsarRequests.kind, kind));

      // Tenant-scoping: fail-closed. Platform-superadmin ser alt; alle
      // andre admins MÅ ha både tenantContext og tenantId — ellers nektes
      // tilgang. Dette hindrer cross-tenant-lekkasje hvis en route
      // glemmer å sette tenantContext.
      //
      // Task #2867: kjør i `withTenantScope` slik at også Postgres
      // RLS-policy på dsar_requests/customers håndhever isolasjon når
      // RLS_ENFORCED=true.
      const ctx = req.tenantContext ?? null;
      const isPlatformSuper = ctx?.roles.includes("platform_super_admin") ?? false;
      let scopeTenant: string;
      if (isPlatformSuper) {
        scopeTenant = PLATFORM_SUPERADMIN_TENANT_SENTINEL;
      } else {
        if (!ctx || !ctx.tenantId) {
          res.status(403).json({ error: "tenant_context_required" });
          return;
        }
        scopeTenant = ctx.tenantId;
        conds.push(eq(dsarRequests.tenantId, ctx.tenantId));
      }

      const rows = await withTenantScope(scopeTenant, (tx) =>
        tx
          .select({ dsar: dsarRequests, customer: customers })
          .from(dsarRequests)
          .leftJoin(customers, eq(customers.id, dsarRequests.customerId))
          .where(conds.length > 0 ? and(...conds) : undefined)
          .orderBy(desc(dsarRequests.requestedAt))
          .limit(limit),
      );

      res.json({ requests: rows });
    } catch (err) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // GET /api/admin/dsar/:id — full detalj inkl. relaterte dokumenter +
  // signed download-URL for ZIP når eksporten er klar (Task #2488).
  app.get("/api/admin/dsar/:id", requireAdmin, async (req, res) => {
    try {
      // Task #2867: fail-closed tenant-resolusjon FØR vi rører DB.
      const ctx = req.tenantContext ?? null;
      const isPlatformSuper = ctx?.roles.includes("platform_super_admin") ?? false;
      let scopeTenant: string;
      if (isPlatformSuper) {
        scopeTenant = PLATFORM_SUPERADMIN_TENANT_SENTINEL;
      } else {
        if (!ctx || !ctx.tenantId) {
          res.status(403).json({ error: "tenant_context_required" });
          return;
        }
        scopeTenant = ctx.tenantId;
      }

      const result = await withTenantScope(scopeTenant, async (tx) => {
        const [row] = await tx
          .select()
          .from(dsarRequests)
          .where(eq(dsarRequests.id, req.params.id))
          .limit(1);
        if (!row) return { status: 404 as const };
        if (!isPlatformSuper && (!row.tenantId || row.tenantId !== ctx!.tenantId)) {
          return { status: 403 as const, error: "cross_tenant_denied" };
        }
        const customer = row.customerId
          ? (await tx.select().from(customers).where(eq(customers.id, row.customerId)).limit(1))[0]
          : null;
        const exportDoc = row.exportDocumentId
          ? (await tx.select().from(customerDocuments).where(eq(customerDocuments.id, row.exportDocumentId)).limit(1))[0]
          : null;
        return { status: 200 as const, row, customer, exportDoc };
      });

      if (result.status === 404) { res.status(404).json({ error: "not found" }); return; }
      if (result.status === 403) { res.status(403).json({ error: result.error }); return; }
      const { row, customer, exportDoc } = result;
      let downloadUrl: string | null = null;
      if (row.exportObjectPath && row.status === "completed") {
        downloadUrl = await signDownloadUrl(row.exportObjectPath);
      }
      res.json({ dsar: row, customer, exportDoc, downloadUrl });
    } catch (err) {
      logger.error(TAG, "detail failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });

  // PATCH /api/admin/dsar/:id — handle DSAR.
  // action='process_export' → bygger ZIP via export-worker, lagrer i privat
  //                          object-storage med 30 d TTL, sender ferdig-mail.
  // action='process_delete' → kjører scrub-worker (idempotent), audit-logger
  //                          PII-snapshot-hash, sender ferdig-mail.
  // action='reject'         → markerer rejected med rejectReason.
  // action='note'           → bare admin-notat.
  const patchSchema = z.object({
    action: z.enum(["process_export", "process_delete", "reject", "note"]),
    adminNote: z.string().max(2000).optional(),
    rejectReason: z.string().max(2000).optional(),
    processedBy: z.string().max(100).optional(),
    overrideGracePeriod: z.boolean().optional(),
  });
  app.patch("/api/admin/dsar/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = patchSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }

      // Task #2867: fail-closed scope FØR DB-tilgang.
      const ctx = req.tenantContext ?? null;
      const isPlatformSuper = ctx?.roles.includes("platform_super_admin") ?? false;
      let scopeTenant: string;
      if (isPlatformSuper) {
        scopeTenant = PLATFORM_SUPERADMIN_TENANT_SENTINEL;
      } else {
        if (!ctx || !ctx.tenantId) {
          res.status(403).json({ error: "tenant_context_required" });
          return;
        }
        scopeTenant = ctx.tenantId;
      }

      const row = await withTenantScope(scopeTenant, async (tx) => {
        const [r] = await tx
          .select()
          .from(dsarRequests)
          .where(eq(dsarRequests.id, req.params.id))
          .limit(1);
        return r ?? null;
      });
      if (!row) { res.status(404).json({ error: "not found" }); return; }
      if (!isPlatformSuper && (!row.tenantId || row.tenantId !== ctx!.tenantId)) {
        res.status(403).json({ error: "cross_tenant_denied" });
        return;
      }

      const actor = req.session?.userId ?? parsed.data.processedBy ?? "admin";
      const updates: Record<string, unknown> = {
        adminNote: parsed.data.adminNote ?? row.adminNote,
        processedBy: parsed.data.processedBy ?? actor,
        updatedAt: new Date(),
      };

      if (parsed.data.action === "process_export") {
        if (row.kind !== "export") {
          res.status(400).json({ error: "Kan kun prosessere export på export-saker" });
          return;
        }
        const result = await buildExport(row.id);
        // Lagre referanse-rad i customer_documents for sporbarhet (samme
        // pattern som før, men selve filen ligger nå i object-storage).
        const [doc] = await db.insert(customerDocuments).values({
          customerId: row.customerId,
          frontId: row.frontId,
          kind: "dsar_export",
          pdfPath: result.objectPath,
          recipientEmail: row.email,
          metadata: { dsarId: row.id, kind: "export", sha256: result.sha256, sizeBytes: result.sizeBytes },
        }).returning();
        updates.exportDocumentId = doc.id;
        updates.exportObjectPath = result.objectPath;
        updates.exportExpiresAt = result.expiresAt;
        updates.status = "completed";
        updates.completedAt = new Date();
        updates.auditPayload = {
          generatedAt: new Date().toISOString(),
          objectPath: result.objectPath,
          sha256: result.sha256,
          sizeBytes: result.sizeBytes,
          ttlDays: 30,
        };
      } else if (parsed.data.action === "process_delete") {
        if (row.kind !== "delete") {
          res.status(400).json({ error: "Kan kun prosessere delete på delete-saker" });
          return;
        }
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
        if (!customerId) {
          res.status(400).json({ error: "DSR mangler customer_id — kan ikke slettes automatisk." });
          return;
        }
        // Snapshot PII-hash FØR scrub for audit (umulig i ettertid).
        const piiHash = await buildPiiSnapshotHash(customerId);
        const scrubResult = await scrubCustomer(customerId);
        updates.status = "completed";
        updates.completedAt = new Date();
        updates.auditPayload = {
          processedAt: new Date().toISOString(),
          alreadyAnonymized: scrubResult.alreadyAnonymized,
          tablesScrubbed: scrubResult.tablesScrubbed,
          rowsAffected: scrubResult.rowsAffected,
          piiSnapshotHash: piiHash,
          overrideGracePeriod: parsed.data.overrideGracePeriod ?? false,
          financialRecordsRetained: "5 år anonymisert (regnskapslov NS 4102)",
        };
      } else if (parsed.data.action === "reject") {
        updates.status = "rejected";
        updates.rejectReason = parsed.data.rejectReason ?? "Ikke spesifisert";
        updates.completedAt = new Date();
      } else if (parsed.data.action === "note") {
        // Kun notat — ingen statusendring.
      }

      const [updated] = await withTenantScope(scopeTenant, (tx) =>
        tx.update(dsarRequests).set(updates).where(eq(dsarRequests.id, row.id)).returning(),
      );

      // Audit-logg — hver state-overgang.
      try {
        await logAudit(req, `dsr.${parsed.data.action}`, "dsar_request", row.id, {
          tenantId: row.tenantId,
          frontId: row.frontId,
          fromStatus: row.status,
          toStatus: updates.status ?? row.status,
          overrideGracePeriod: parsed.data.overrideGracePeriod ?? false,
        });
      } catch { /* non-fatal */ }

      // Send ferdig-varsel ved fullført export/delete. For eksport krever
      // vi en gyldig signed download-URL — ellers ville kunden få en mail
      // med tom lenke. I så fall logges varselet og må sendes manuelt.
      if (updates.status === "completed") {
        try {
          if (parsed.data.action === "process_export") {
            const dl = updated.exportObjectPath
              ? await signDownloadUrl(updated.exportObjectPath)
              : null;
            if (dl) {
              await sendDsrCompletion(updated, dl);
            } else {
              logger.warn(TAG, "completion email skipped — kunne ikke signere download-URL", {
                dsrId: updated.id,
                objectPath: updated.exportObjectPath,
              });
            }
          } else {
            await sendDsrCompletion(updated);
          }
        } catch (err) {
          logger.warn(TAG, "completion email failed", { dsrId: updated.id, error: String(err) });
        }
      }

      res.json({ dsar: updated });
    } catch (err) {
      logger.error(TAG, "patch failed", { error: String(err) });
      res.status(500).json({ error: String(err) });
    }
  });
}

// Eksportert for scheduler-jobben — finner DSR-er som mangler ack > 72 t.
export async function findUnackedDsrs(): Promise<typeof dsarRequests.$inferSelect[]> {
  const cutoff = new Date(Date.now() - 72 * 3600_000);
  const rows = await db
    .select()
    .from(dsarRequests)
    .where(and(
      sql`${dsarRequests.ackedAt} IS NULL`,
      sql`${dsarRequests.requestedAt} < ${cutoff}`,
      inArray(dsarRequests.status, ["pending", "in_progress"]),
    ))
    .limit(50);
  return rows;
}
