// Task #301 — Admin-API for adferds-motoren.
//
// Endepunkter:
//   GET  /api/admin/behavioral/profiles            — siste profiler m/ score
//   GET  /api/admin/behavioral/profiles/:id        — én profil + breakdown
//   POST /api/admin/behavioral/profiles/:id/label  — confirm_fraud / confirm_safe
//   GET  /api/admin/behavioral/signatures          — alle signaturer
//   POST /api/admin/behavioral/signatures/:id/label — confirm_fraud / retire
//
// Alle krever requireAdmin.
import type { Express } from "express";
import { db } from "../db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { ensureBehavioralTables, promoteSignatures, getModelStatus, trainSupervisedModel } from "../services/behavior-engine";

const labelSchema = z.object({
  label: z.enum(["confirmed_fraud", "confirmed_safe", "retire"]),
  reason: z.string().max(500).optional(),
});

export function registerAdminBehavioralFraudRoutes(app: Express) {
  // GET — liste
  app.get("/api/admin/behavioral/profiles", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const tenantId = String(req.query.tenantId ?? "matrixcore");
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 50)));
    const minScore = req.query.minScore ? Number(req.query.minScore) : null;
    const labelFilter = typeof req.query.label === "string" ? req.query.label : null;
    // Task #310 — `visitorId` brukes av lenker fra ordre-detalj og review-kø
    // for å hente riktig profil uten å scrolle gjennom listen. Filtreres på
    // server-side slik at oppslag fungerer selv om visitor-en ligger utenfor
    // de første 100 høyest-scorende profilene.
    const visitorIdFilter = typeof req.query.visitorId === "string" && req.query.visitorId.length > 0
      ? req.query.visitorId
      : null;

    const rows = await db.execute<Record<string, unknown>>(sql`
      SELECT id, tenant_id, visitor_id, customer_id, session_count, order_count,
             median_dwell_ms, median_flight_ms, paste_ratio, correction_ratio,
             mouse_linearity_median, last_composite_score, last_score_breakdown,
             last_score_at, manual_label, label_reason, labeled_by, labeled_at,
             first_seen_at, last_seen_at
        FROM behavioral_profiles
        WHERE tenant_id = ${tenantId}
          AND (${minScore}::int IS NULL OR last_composite_score >= ${minScore}::int)
          AND (${labelFilter}::text IS NULL OR manual_label = ${labelFilter}::text)
          AND (${visitorIdFilter}::text IS NULL OR visitor_id = ${visitorIdFilter}::text)
        ORDER BY COALESCE(last_composite_score, 0) DESC, last_seen_at DESC
        LIMIT ${limit}
    `);

    // Task #344 — når oppslaget er på en spesifikk visitor (typisk fra
    // OrderDetailDialog), vedlegger vi hele label-historikken slik at
    // saksbehandleren kan se om profilen har vippet frem og tilbake.
    // For listevisning (uten visitorId) hopper vi over dette for å unngå
    // én ekstra query per rad.
    let profiles = rows.rows as Array<Record<string, unknown> & { id: string; tenant_id: string }>;
    if (visitorIdFilter && profiles.length > 0) {
      const profile = profiles[0];
      const history = await db.execute<Record<string, unknown>>(sql`
        SELECT id, label, reason, labeled_by, labeled_at
          FROM analyst_labels
          WHERE tenant_id = ${profile.tenant_id}
            AND reference_kind = 'profile'
            AND reference_id = ${profile.id}
          ORDER BY labeled_at DESC
          LIMIT 50
      `);
      profiles = [{ ...profile, labelHistory: history.rows }, ...profiles.slice(1)];
    }

    res.json({ profiles });
  }));

  app.get("/api/admin/behavioral/profiles/:id", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const id = String(req.params.id);
    const profile = await db.execute<Record<string, unknown> & { tenant_id: string; visitor_id: string }>(sql`
      SELECT * FROM behavioral_profiles WHERE id = ${id} LIMIT 1
    `);
    const row = profile.rows[0];
    if (!row) return res.status(404).json({ error: "ikke funnet" });

    const labels = await db.execute<Record<string, unknown>>(sql`
      SELECT id, label, reason, labeled_by, labeled_at
        FROM analyst_labels
        WHERE tenant_id = ${row.tenant_id}
          AND reference_kind = 'profile'
          AND reference_id = ${id}
        ORDER BY labeled_at DESC
        LIMIT 50
    `);

    const sessions = await db.execute<Record<string, unknown>>(sql`
      SELECT id, session_id, total_duration_ms, paste_event_count, field_correction_count,
             submit_time_ms, mouse_linearity_score, honeypot_filled, webdriver_detected,
             first_event_at, last_event_at, updated_at
        FROM behavioral_session_metrics
        WHERE tenant_id = ${row.tenant_id} AND visitor_id = ${row.visitor_id}
        ORDER BY updated_at DESC
        LIMIT 20
    `);

    res.json({
      profile: row,
      labels: labels.rows,
      sessions: sessions.rows,
    });
  }));

  app.post("/api/admin/behavioral/profiles/:id/label", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const parsed = labelSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "ugyldig etikett" });
    const id = String(req.params.id);

    const profile = await db.execute<{ tenant_id: string; visitor_id: string }>(sql`
      SELECT tenant_id, visitor_id FROM behavioral_profiles WHERE id = ${id} LIMIT 1
    `);
    const p = profile.rows[0];
    if (!p) return res.status(404).json({ error: "profil ikke funnet" });

    const sess = (req as unknown as { session?: { adminUserId?: string; userId?: string } }).session;
    const adminId = sess?.adminUserId ?? sess?.userId;
    if (!adminId) {
      return res.status(401).json({ error: "Ikke autorisert" });
    }
    const label = parsed.data.label;

    if (label === "retire") {
      // For profiler tolker vi 'retire' som å fjerne label
      await db.execute(sql`
        UPDATE behavioral_profiles
          SET manual_label = NULL, label_reason = NULL, labeled_by = NULL, labeled_at = NULL,
              updated_at = NOW()
          WHERE id = ${id}
      `);
    } else {
      await db.execute(sql`
        UPDATE behavioral_profiles
          SET manual_label = ${label},
              label_source = 'admin_ui',
              label_reason = ${parsed.data.reason ?? null},
              labeled_by = ${String(adminId)},
              labeled_at = NOW(),
              updated_at = NOW()
          WHERE id = ${id}
      `);
    }

    await db.execute(sql`
      INSERT INTO analyst_labels (tenant_id, reference_kind, reference_id, label, reason, labeled_by)
      VALUES (${p.tenant_id}, 'profile', ${id}, ${label}, ${parsed.data.reason ?? null}, ${String(adminId)})
    `);

    res.json({ ok: true });
  }));

  app.get("/api/admin/behavioral/signatures", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const tenantId = String(req.query.tenantId ?? "matrixcore");
    const status = typeof req.query.status === "string" ? req.query.status : null;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit ?? 100)));

    const rows = await db.execute<Record<string, unknown>>(sql`
      SELECT id, tenant_id, signature_hash, schema_version,
             fingerprint_hashes, ip_prefixes, contact_hashes,
             status, observation_count, fraud_hit_count, precision,
             promoted_at, retired_at, is_shareable, notes,
             created_at, updated_at
        FROM behavioral_signatures
        WHERE tenant_id = ${tenantId}
          AND (${status}::text IS NULL OR status = ${status}::text)
        ORDER BY (status = 'active') DESC, fraud_hit_count DESC, updated_at DESC
        LIMIT ${limit}
    `);
    res.json({ signatures: rows.rows });
  }));

  app.post("/api/admin/behavioral/signatures/:id/label", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const parsed = labelSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "ugyldig etikett" });
    const id = String(req.params.id);

    const sig = await db.execute<{ tenant_id: string }>(sql`
      SELECT tenant_id FROM behavioral_signatures WHERE id = ${id} LIMIT 1
    `);
    const s = sig.rows[0];
    if (!s) return res.status(404).json({ error: "signatur ikke funnet" });
    const sess = (req as unknown as { session?: { adminUserId?: string; userId?: string } }).session;
    const adminId = sess?.adminUserId ?? sess?.userId;
    if (!adminId) {
      return res.status(401).json({ error: "Ikke autorisert" });
    }

    if (parsed.data.label === "retire") {
      await db.execute(sql`
        UPDATE behavioral_signatures
          SET status = 'retired', retired_at = NOW(), updated_at = NOW()
          WHERE id = ${id}
      `);
    } else if (parsed.data.label === "confirmed_fraud") {
      await db.execute(sql`
        UPDATE behavioral_signatures
          SET status = 'active',
              fraud_hit_count = fraud_hit_count + 1,
              promoted_at = COALESCE(promoted_at, NOW()),
              updated_at = NOW()
          WHERE id = ${id}
      `);
    } else {
      // confirmed_safe → marker som retired med notat
      await db.execute(sql`
        UPDATE behavioral_signatures
          SET status = 'retired', retired_at = NOW(),
              notes = COALESCE(notes, '') || E'\n[safe] ' || ${parsed.data.reason ?? ""},
              updated_at = NOW()
          WHERE id = ${id}
      `);
    }

    await db.execute(sql`
      INSERT INTO analyst_labels (tenant_id, reference_kind, reference_id, label, reason, labeled_by)
      VALUES (${s.tenant_id}, 'signature', ${id}, ${parsed.data.label}, ${parsed.data.reason ?? null}, ${String(adminId)})
    `);

    res.json({ ok: true });
  }));

  // Manuell promotering — nyttig for admin når man vil tvinge jobb-kjøring
  app.post("/api/admin/behavioral/signatures/promote", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const result = await promoteSignatures({ tenantId: String(req.body?.tenantId ?? "matrixcore") });
    res.json({ ok: true, ...result });
  }));

  // Task #309 — Status for det superviserte laget (versjon, treningsdato,
  // presisjon) + label-tellere. UI bruker dette for å vise "modell aktiv"-
  // banneret over profil-listen.
  app.get("/api/admin/behavioral/model", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const tenantId = String(req.query.tenantId ?? "matrixcore");
    const status = await getModelStatus(tenantId);
    res.json(status);
  }));

  // Manuell trening — nyttig for analytikere som nettopp har bekreftet en
  // bunke etiketter og vil se effekten umiddelbart i stedet for å vente på
  // den daglige jobben.
  app.post("/api/admin/behavioral/model/train", requireAdmin, asyncHandler(async (req, res) => {
    await ensureBehavioralTables();
    const tenantId = String(req.body?.tenantId ?? "matrixcore");
    const result = await trainSupervisedModel({ tenantId, force: true });
    if (!result.trained) {
      return res.status(400).json({ ok: false, reason: result.reason ?? "unknown" });
    }
    res.json({
      ok: true,
      version: result.model!.version,
      rowCount: result.model!.rowCount,
      metrics: result.model!.metrics,
    });
  }));
}
