// Task #2305 — Admin API for CDP V2: destinasjoner + prediksjoner.
//
// Mountes under /api/admin/cdp og deler tenant-scope-middlewaren med
// admin-cdp.ts. Credentials returneres ALDRI ut av API-et — kun et
// boolsk `hasCredentials`-flagg.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  cdpDestinations,
  CDP_DESTINATION_TYPES,
  CDP_SYNC_FREQUENCIES,
  CDP_PREDICTION_MODELS,
  type CdpDestination,
  type CdpPredictionModel,
} from "@shared/schema";
import {
  requireTenantContext,
  type TenantContext,
} from "../middleware/tenant-scope";
import {
  runDestinationSync,
  listDestinationSyncs,
} from "../services/cdp/reverse-etl";
import {
  scoreModelForTenant,
  scoreAllModels,
  scoreSingleProfile,
  getPredictionsForProfile,
  getModelRuns,
} from "../services/cdp/predictions";
import { listDestinationTypes } from "../services/cdp/destinations";
import {
  persistDestinationCredentials,
  deleteDestinationCredentials,
  isSecretStoreRef,
  buildCredentialsRef,
  CDP_DESTINATION_CREDENTIAL_KEYS,
} from "../services/cdp/destination-credentials";
import {
  listSecretsForConnector,
  rotateSecret,
  deleteSecret,
  ensureSecretStoreSchemaForBoot,
} from "../services/connectors/secret-store";
import { recordAudit } from "../services/connectors/audit";

interface ScopedAdmin { ctx: TenantContext; isSuperAdmin: boolean }

function scopedAdmin(req: Request, res: Response): ScopedAdmin | null {
  const ctx = requireTenantContext(req);
  if (!ctx) { res.status(403).json({ error: "tenant_context_required" }); return null; }
  if (!ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
    res.status(403).json({ error: "tenant_required" }); return null;
  }
  return { ctx, isSuperAdmin: ctx.roles.includes("platform_super_admin") };
}

function destinationBelongsToScope(d: Pick<CdpDestination, "tenantId">, s: ScopedAdmin): boolean {
  if (s.isSuperAdmin) return true;
  return (d.tenantId ?? null) === (s.ctx.tenantId ?? null);
}

function redactCredentials(
  d: CdpDestination,
): Omit<CdpDestination, "credentials"> & { hasCredentials: boolean; credentialsInSecretStore: boolean } {
  const { credentials, ...rest } = d;
  const credentialsInSecretStore = isSecretStoreRef(d.credentialsRef);
  const hasCredentials =
    credentialsInSecretStore ||
    (!!credentials && Object.keys(credentials as Record<string, unknown>).length > 0);
  return { ...rest, hasCredentials, credentialsInSecretStore };
}

const destinationCreateSchema = z.object({
  type: z.enum(CDP_DESTINATION_TYPES),
  name: z.string().min(1).max(120),
  segmentId: z.string().min(1).nullable().optional(),
  syncFrequency: z.enum(CDP_SYNC_FREQUENCIES).default("daily"),
  status: z.enum(["active", "paused", "error"]).default("active"),
  settings: z.record(z.string(), z.unknown()).default({}),
  credentials: z.record(z.string(), z.unknown()).optional(),
  credentialsRef: z.string().optional().nullable(),
  respectSuppression: z.boolean().default(true),
});

const destinationUpdateSchema = destinationCreateSchema.partial();

export function registerAdminCdpV2Routes(app: Express): void {
  // ---------- destinations ----------
  app.get("/api/admin/cdp/destination-types", requireAdmin, (_req, res) => {
    res.json({ types: listDestinationTypes() });
  });

  app.get("/api/admin/cdp/destinations", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = scope.isSuperAdmin
        ? await db.select().from(cdpDestinations)
        : await db.select().from(cdpDestinations).where(sql`${cdpDestinations.tenantId} = ${scope.ctx.tenantId ?? null}`);
      res.json({ destinations: rows.map(redactCredentials) });
    } catch (err) {
      logger.error("AdminCDP", "list destinations failed", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });

  app.get("/api/admin/cdp/destinations/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const d = rows[0]; if (!d) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(d, scope)) return res.status(404).json({ error: "not_found" });
      res.json(redactCredentials(d));
    } catch (err) {
      res.status(500).json({ error: "load_failed" });
    }
  });

  app.post("/api/admin/cdp/destinations", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    const parsed = destinationCreateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      // Task #2324 — opprett først raden uten secrets, så vi får en
      // stabil id å lagre under i SecretStore. Deretter skriv secrets
      // og oppdater credentials_ref.
      const inserted = await db.insert(cdpDestinations).values({
        tenantId: scope.ctx.tenantId ?? null,
        type: parsed.data.type,
        name: parsed.data.name,
        segmentId: parsed.data.segmentId ?? null,
        syncFrequency: parsed.data.syncFrequency,
        status: parsed.data.status,
        settings: parsed.data.settings,
        credentials: {},
        credentialsRef: null,
        respectSuppression: parsed.data.respectSuppression,
        createdByUserId: userId,
      }).returning();
      const row = inserted[0]!;
      if (parsed.data.credentials && Object.keys(parsed.data.credentials).length > 0) {
        await persistDestinationCredentials(row.id, row.type, parsed.data.credentials);
        await db.execute(sql`
          UPDATE cdp_destinations
          SET credentials_ref = ${buildCredentialsRef(row.id)},
              credentials = '{}'::jsonb,
              updated_at = now()
          WHERE id = ${row.id}
        `);
        row.credentialsRef = buildCredentialsRef(row.id);
        row.credentials = {} as Record<string, unknown>;
      }
      res.json(redactCredentials(row));
    } catch (err) {
      logger.error("AdminCDP", "create destination failed", { error: String(err) });
      res.status(500).json({ error: "create_failed" });
    }
  });

  app.put("/api/admin/cdp/destinations/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    const parsed = destinationUpdateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const existing = rows[0]; if (!existing) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      // Task #2324 — nye credentials skal alltid skrives til
      // SecretStore. Tomt objekt i body = "behold eksisterende".
      const newCreds = parsed.data.credentials && Object.keys(parsed.data.credentials).length > 0
        ? parsed.data.credentials
        : null;
      if (newCreds) {
        await persistDestinationCredentials(existing.id, parsed.data.type ?? existing.type, newCreds);
      }
      const nextCredentialsRef = newCreds
        ? buildCredentialsRef(existing.id)
        : (parsed.data.credentialsRef === undefined ? existing.credentialsRef : parsed.data.credentialsRef);
      const nextCredentialsJson = newCreds || isSecretStoreRef(nextCredentialsRef)
        ? {}
        : existing.credentials;
      const next: Partial<CdpDestination> = {
        type: parsed.data.type ?? existing.type,
        name: parsed.data.name ?? existing.name,
        segmentId: parsed.data.segmentId === undefined ? existing.segmentId : parsed.data.segmentId,
        syncFrequency: parsed.data.syncFrequency ?? existing.syncFrequency,
        status: parsed.data.status ?? existing.status,
        settings: parsed.data.settings ?? existing.settings,
        credentials: nextCredentialsJson,
        credentialsRef: nextCredentialsRef,
        respectSuppression: parsed.data.respectSuppression ?? existing.respectSuppression,
      };
      await db.execute(sql`
        UPDATE cdp_destinations SET
          type = ${next.type}, name = ${next.name}, segment_id = ${next.segmentId ?? null},
          sync_frequency = ${next.syncFrequency}, status = ${next.status},
          settings = ${JSON.stringify(next.settings)}::jsonb,
          credentials = ${JSON.stringify(next.credentials)}::jsonb,
          credentials_ref = ${next.credentialsRef ?? null},
          respect_suppression = ${next.respectSuppression},
          updated_at = now()
        WHERE id = ${req.params.id}
      `);
      const after = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      res.json(redactCredentials(after[0]!));
    } catch (err) {
      logger.error("AdminCDP", "update destination failed", { error: String(err) });
      res.status(500).json({ error: "update_failed" });
    }
  });

  app.delete("/api/admin/cdp/destinations/:id", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const existing = rows[0]; if (!existing) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      await db.execute(sql`DELETE FROM cdp_destinations WHERE id = ${req.params.id}`);
      // Task #2324 — rydd opp i SecretStore så roterte/forlatte
      // hemmeligheter ikke blir liggende kryptert uten eier.
      await deleteDestinationCredentials(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: "delete_failed" });
    }
  });

  // ---------- per-felt secret-rotasjon (Task #2333) ----------
  // Lar admin rotere én og én credential-nøkkel uten å lime inn alle
  // på nytt. Verdier returneres ALDRI — kun metadata + maskert preview.
  app.get("/api/admin/cdp/destinations/:id/secrets", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const existing = rows[0]; if (!existing) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(existing, scope)) return res.status(404).json({ error: "not_found" });
      const knownKeys = CDP_DESTINATION_CREDENTIAL_KEYS[existing.type] ?? [];
      const stored = await listSecretsForConnector(existing.id);
      const storedByKey = new Map(stored.map((s) => [s.key, s]));
      // Slå sammen: kjente felter for typen + eventuelle ekstra som
      // ligger i SecretStore (f.eks. eldre/utvidede felt).
      const seen = new Set<string>();
      const merged: Array<{ key: string; isSet: boolean; lastRotatedAt: string | null; keyVersion: number | null; preview: string | null }>= [];
      for (const k of knownKeys) {
        const s = storedByKey.get(k);
        merged.push({
          key: k,
          isSet: !!s,
          lastRotatedAt: s ? s.lastRotatedAt.toISOString() : null,
          keyVersion: s ? s.keyVersion : null,
          preview: s ? s.preview : null,
        });
        seen.add(k);
      }
      for (const s of stored) {
        if (seen.has(s.key)) continue;
        merged.push({
          key: s.key,
          isSet: true,
          lastRotatedAt: s.lastRotatedAt.toISOString(),
          keyVersion: s.keyVersion,
          preview: s.preview,
        });
      }
      res.json({ destinationId: existing.id, type: existing.type, secrets: merged });
    } catch (err) {
      logger.error("AdminCDP", "list destination secrets failed", { error: String(err) });
      res.status(500).json({ error: "list_failed" });
    }
  });

  const rotateBody = z.object({ value: z.string().min(1) });
  app.put("/api/admin/cdp/destinations/:id/secrets/:key", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    const parsed = rotateBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const existing = rows[0]; if (!existing) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      const known = CDP_DESTINATION_CREDENTIAL_KEYS[existing.type] ?? [];
      if (known.length > 0 && !known.includes(req.params.key)) {
        return res.status(400).json({ error: "unknown_key", allowed: known });
      }
      await ensureSecretStoreSchemaForBoot();
      const { existed } = await rotateSecret(existing.id, req.params.key, parsed.data.value);
      // Sørg for at credentials_ref peker til SecretStore + nullstill
      // legacy JSON-felt hvis dette er første nøkkel som lagres.
      if (!isSecretStoreRef(existing.credentialsRef)) {
        await db.execute(sql`
          UPDATE cdp_destinations
          SET credentials_ref = ${buildCredentialsRef(existing.id)},
              credentials = '{}'::jsonb,
              updated_at = now()
          WHERE id = ${existing.id}
        `);
      } else {
        await db.execute(sql`UPDATE cdp_destinations SET updated_at = now() WHERE id = ${existing.id}`);
      }
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      await recordAudit({
        connectorId: existing.id,
        action: existed ? "secret_rotated" : "secret_set",
        actorUserId: userId,
        details: { scope: "cdp_destination", destinationType: existing.type, key: req.params.key },
      });
      res.json({ ok: true, rotated: existed });
    } catch (err) {
      logger.error("AdminCDP", "rotate destination secret failed", { error: String(err) });
      res.status(500).json({ error: "rotate_failed" });
    }
  });

  app.delete("/api/admin/cdp/destinations/:id/secrets/:key", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const existing = rows[0]; if (!existing) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      await deleteSecret(existing.id, req.params.key);
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      await recordAudit({
        connectorId: existing.id,
        action: "secret_deleted",
        actorUserId: userId,
        details: { scope: "cdp_destination", destinationType: existing.type, key: req.params.key },
      });
      res.json({ ok: true });
    } catch (err) {
      logger.error("AdminCDP", "delete destination secret failed", { error: String(err) });
      res.status(500).json({ error: "delete_failed" });
    }
  });

  app.post("/api/admin/cdp/destinations/:id/sync", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const existing = rows[0]; if (!existing) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(existing, scope)) return res.status(403).json({ error: "out_of_scope" });
      const userId = (req.session as { userId?: string } | undefined)?.userId ?? null;
      const result = await runDestinationSync(req.params.id, { trigger: "manual", triggeredByUserId: userId });
      res.json(result);
    } catch (err) {
      logger.error("AdminCDP", "manual sync failed", { error: String(err) });
      res.status(500).json({ error: "sync_failed" });
    }
  });

  app.get("/api/admin/cdp/destinations/:id/syncs", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const rows = await db.select().from(cdpDestinations).where(sql`${cdpDestinations.id} = ${req.params.id}`).limit(1);
      const existing = rows[0]; if (!existing) return res.status(404).json({ error: "not_found" });
      if (!destinationBelongsToScope(existing, scope)) return res.status(404).json({ error: "not_found" });
      const limit = Math.min(Number(req.query.limit ?? 50) || 50, 500);
      const syncs = await listDestinationSyncs(req.params.id, limit);
      res.json({ syncs });
    } catch (err) {
      res.status(500).json({ error: "list_failed" });
    }
  });

  // ---------- predictions ----------
  app.get("/api/admin/cdp/predictions/models", requireAdmin, (_req, res) => {
    res.json({ models: CDP_PREDICTION_MODELS });
  });

  app.get("/api/admin/cdp/predictions/profile/:profileId", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const predictions = await getPredictionsForProfile(req.params.profileId);
      res.json({ predictions });
    } catch (err) {
      res.status(500).json({ error: "load_failed" });
    }
  });

  const scoreBody = z.object({
    model: z.enum(CDP_PREDICTION_MODELS).optional(),
    limit: z.number().int().positive().max(50_000).optional(),
  });
  app.post("/api/admin/cdp/predictions/score", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    const parsed = scoreBody.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      if (parsed.data.model) {
        const r = await scoreModelForTenant(parsed.data.model, tenantId, { limit: parsed.data.limit });
        res.json({ runs: [r] });
      } else {
        const runs = await scoreAllModels(tenantId, { limit: parsed.data.limit });
        res.json({ runs });
      }
    } catch (err) {
      logger.error("AdminCDP", "score failed", { error: String(err) });
      res.status(500).json({ error: "score_failed" });
    }
  });

  app.post("/api/admin/cdp/predictions/score-profile/:profileId", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const out = await scoreSingleProfile(req.params.profileId);
      res.json({ predictions: out });
    } catch (err) {
      res.status(500).json({ error: "score_failed" });
    }
  });

  app.get("/api/admin/cdp/predictions/runs", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const model = typeof req.query.model === "string" ? req.query.model as CdpPredictionModel : null;
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      const runs = await getModelRuns(model, tenantId, 100);
      res.json({ runs });
    } catch (err) {
      res.status(500).json({ error: "load_failed" });
    }
  });

  // Task #2326 — aktive ML-artefakter pr. modell (for UI-badge "ML vs statistisk").
  app.get("/api/admin/cdp/predictions/artifacts", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const { listArtifactSummary } = await import("../services/cdp/ml-models");
      const all = await listArtifactSummary();
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      const filtered = scope.isSuperAdmin
        ? all
        : all.filter((a) => (a.tenantId ?? null) === (tenantId ?? null));
      res.json({ artifacts: filtered });
    } catch (err) {
      logger.error("AdminCDP", "list artifacts failed", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  // Task #2338 — historiske drift-evaluering pr. modell. Brukes til å
  // tegne "treffsikkerhet siste 30/90 dager"-graf på CdpPrediksjoner.
  app.get("/api/admin/cdp/predictions/accuracy-history", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const days = Math.max(1, Math.min(365, parseInt(String(req.query.days ?? "90"), 10) || 90));
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      const tenantClause = tenantId
        ? sql`AND tenant_id = ${tenantId}`
        : sql``;
      const r = await db.execute<{
        model: string;
        metric_bp: number | null;
        sample_size: number;
        evaluated_at: Date;
        model_version: string | null;
      }>(sql`
        SELECT model, metric_bp, sample_size, evaluated_at, model_version
        FROM cdp_model_accuracy_history
        WHERE evaluated_at > now() - (${days}::int * interval '1 day')
          ${tenantClause}
        ORDER BY evaluated_at ASC
        LIMIT 5000
      `);
      const rows = (r as unknown as { rows: Array<{
        model: string; metric_bp: number | null; sample_size: number;
        evaluated_at: Date | string; model_version: string | null;
      }> }).rows ?? [];
      const series: Record<string, Array<{
        evaluatedAt: string; metricBp: number | null; sampleSize: number; modelVersion: string | null;
      }>> = {};
      for (const row of rows) {
        const key = row.model;
        if (!series[key]) series[key] = [];
        series[key].push({
          evaluatedAt: typeof row.evaluated_at === "string" ? row.evaluated_at : row.evaluated_at.toISOString(),
          metricBp: row.metric_bp != null ? Number(row.metric_bp) : null,
          sampleSize: Number(row.sample_size ?? 0),
          modelVersion: row.model_version ?? null,
        });
      }
      // Task #2359 — eksponer terskel + per-modell regresjons-status så
      // admin-UI-en kan vise "OK / I forverring"-badge ved siden av sparkline.
      try {
        const {
          loadRegressionThresholds,
          evaluateAccuracyRegression,
        } = await import("../scheduler/cdp-accuracy-regression-alert");
        const thresholds = await loadRegressionThresholds();
        const candidates = evaluateAccuracyRegression(series, thresholds, tenantId ?? null);
        const regressions: Record<string, {
          regressionPct: number;
          baselineMetricBp: number;
          latestMetricBp: number;
          lowerIsBetter: boolean;
        }> = {};
        for (const c of candidates) {
          regressions[c.model] = {
            regressionPct: c.regressionPct,
            baselineMetricBp: c.baselineMetricBp,
            latestMetricBp: c.latestMetricBp,
            lowerIsBetter: c.lowerIsBetter,
          };
        }
        res.json({ days, series, thresholds, regressions });
        return;
      } catch (err) {
        logger.warn("AdminCDP", "regression status failed", { error: String(err) });
      }
      res.json({ days, series });
    } catch (err) {
      logger.error("AdminCDP", "accuracy history failed", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  // Task #2326 — manuell trigger av nattlig ML-trening (admin sjekker fra UI).
  app.post("/api/admin/cdp/predictions/train", requireAdmin, async (req: Request, res: Response) => {
    const scope = scopedAdmin(req, res); if (!scope) return;
    try {
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId;
      const { trainAllCdpModels } = await import("../services/cdp/training");
      const results = await trainAllCdpModels(tenantId);
      res.json({ results });
    } catch (err) {
      logger.error("AdminCDP", "manual train failed", { error: String(err) });
      res.status(500).json({ error: "train_failed" });
    }
  });
}
