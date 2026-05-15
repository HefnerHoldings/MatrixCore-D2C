// Task #2300 — Public CDP API: /api/v1/cdp/*
//
// Brukes av:
//   - Storefront-SDK (track, identify, page) — uten admin-auth, men bak
//     `frontMiddleware` slik at vi kan stamp tenant_id/front_id
//     SERVER-SIDE fra fronten som ble løst opp via host/header.
//   - Server-til-server-integrasjoner som vil pushe events.
//
// SIKKERHET (code-review feedback): klient-supplied `tenantId`/`frontId`
// blir IKKE lest. Tenant utledes alltid fra `req.front` → organization
// → tenant. Hvis fronten ikke kan resolves, returnerer vi 400 i stedet
// for å lagre uautoriserte events.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { logger } from "../logger";
import { db } from "../db";
import { ingestEvent, identifyProfile, cdpEventInputSchema } from "../services/cdp/ingest";
import { verifySourceKey } from "../services/cdp/source-keys";

// 60s in-memory cache for organization → tenant-oppslag.
const orgTenantCache = new Map<string, { tenantId: string; expiresAt: number }>();
const ORG_TTL_MS = 60_000;

async function lookupTenantForOrg(orgId: string): Promise<string | null> {
  const cached = orgTenantCache.get(orgId);
  if (cached && cached.expiresAt > Date.now()) return cached.tenantId;
  const rows = (await db.execute(
    sql`SELECT tenant_id FROM organizations WHERE id = ${orgId} LIMIT 1`,
  )) as unknown as { rows: Array<{ tenant_id: string }> };
  const tenantId = rows.rows?.[0]?.tenant_id ?? null;
  if (tenantId) {
    orgTenantCache.set(orgId, { tenantId, expiresAt: Date.now() + ORG_TTL_MS });
  }
  return tenantId;
}

interface ResolvedFront {
  frontId: string | null;
  tenantId: string | null;
}

async function resolveFrontStamps(req: Request): Promise<ResolvedFront> {
  const front = req.front?.front;
  if (!front) return { frontId: null, tenantId: null };
  const orgId = (front as unknown as { organizationId?: string | null }).organizationId ?? null;
  let tenantId: string | null = null;
  if (orgId) tenantId = await lookupTenantForOrg(orgId);
  return { frontId: front.id, tenantId };
}

// Klient-input — tenantId/frontId/profileId fjernet bevisst slik at
// kunder ikke kan stamp events med en annen tenants ID.
const publicEventSchema = cdpEventInputSchema.omit({
  tenantId: true,
  frontId: true,
});

export function registerCdpPublicRoutes(app: Express): void {
  const base = "/api/v1/cdp";

  app.post(`${base}/track`, async (req: Request, res: Response) => {
    const parsed = publicEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_event", issues: parsed.error.issues });
    }
    try {
      const stamps = await resolveFrontStamps(req);
      if (!stamps.frontId) {
        return res.status(400).json({ error: "front_not_resolved" });
      }
      const result = await ingestEvent({
        ...parsed.data,
        tenantId: stamps.tenantId,
        frontId: stamps.frontId,
        context: {
          ...(parsed.data.context ?? {}),
          ip: (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ?? req.ip ?? null,
          userAgent: req.headers["user-agent"] ?? null,
        },
      });
      res.json({ ok: true, eventId: result.event.id, profileId: result.profileId });
    } catch (err) {
      logger.error("CDP", "track failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "ingest_failed" });
    }
  });

  const identifyBody = z.object({
    anonymousId: z.string().nullable().optional(),
    email: z.string().email().nullable().optional(),
    phone: z.string().nullable().optional(),
    customerId: z.string().nullable().optional(),
    firstName: z.string().nullable().optional(),
    lastName: z.string().nullable().optional(),
    traits: z.record(z.unknown()).optional(),
  });
  app.post(`${base}/identify`, async (req: Request, res: Response) => {
    const parsed = identifyBody.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_identify", issues: parsed.error.issues });
    }
    try {
      const stamps = await resolveFrontStamps(req);
      if (!stamps.frontId) {
        return res.status(400).json({ error: "front_not_resolved" });
      }
      const result = await identifyProfile({
        ...parsed.data,
        tenantId: stamps.tenantId,
        frontId: stamps.frontId,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      logger.error("CDP", "identify failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "identify_failed" });
    }
  });

  app.post(`${base}/page`, async (req: Request, res: Response) => {
    const parsed = publicEventSchema.safeParse({ ...req.body, type: "page", eventName: req.body?.eventName ?? "page_viewed" });
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_page", issues: parsed.error.issues });
    }
    try {
      const stamps = await resolveFrontStamps(req);
      if (!stamps.frontId) {
        return res.status(400).json({ error: "front_not_resolved" });
      }
      const result = await ingestEvent({
        ...parsed.data,
        tenantId: stamps.tenantId,
        frontId: stamps.frontId,
      });
      res.json({ ok: true, eventId: result.event.id, profileId: result.profileId });
    } catch (err) {
      logger.error("CDP", "page failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "ingest_failed" });
    }
  });

  // Task #2305 — Predict-endpoint. Slår opp profil via customerId og
  // returnerer cached prediksjoner. Hvis ?refresh=1 re-scorer vi
  // umiddelbart (synkront, kun for én profil — billig).
  // Task #2440 — Batch-ingest med idempotency-key + valgfri source-key.
  //
  // Storefronts som kjører via front-resolver (Host/X-Front-Slug) trenger
  // ingen Authorization-header — front-stempelet brukes som før.
  // Server-til-server-klienter kan i stedet sende `Authorization: Bearer
  // sk_cdp_…`; nøkkelen verifiseres mot `cdp_source_keys` og overstyrer
  // tenant/front-stempelet.
  //
  // Header `Idempotency-Key: <ulid|uuid>` (eller per-event `messageId`)
  // dedupes på (tenantId, key). Allerede-prosesserte events returneres
  // med `status: "duplicate"` uten å skrive en ny rad.
  const batchEventSchema = publicEventSchema.extend({
    messageId: z.string().min(1).max(120).optional(),
  });
  const batchBodySchema = z.object({
    events: z.array(batchEventSchema).min(1).max(500),
  });

  app.post("/api/public/v1/cdp/events", async (req: Request, res: Response) => {
    const parsed = batchBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid_batch", issues: parsed.error.issues });
    }

    // 1) Auth — source-key OR front-resolver.
    let tenantId: string | null = null;
    let frontId: string | null = null;
    const authHeader = req.headers.authorization ?? "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    if (bearer) {
      const key = await verifySourceKey(bearer);
      if (!key) return res.status(401).json({ error: "invalid_source_key" });
      tenantId = key.tenantId;
      frontId = key.frontId;
    } else {
      const stamps = await resolveFrontStamps(req);
      if (!stamps.frontId) return res.status(401).json({ error: "auth_required" });
      tenantId = stamps.tenantId;
      frontId = stamps.frontId;
    }

    const tenantKey = tenantId ?? "__null__";
    const ip = (req.headers["x-forwarded-for"] as string | undefined)?.split(",")[0]?.trim() ?? req.ip ?? null;
    const userAgent = req.headers["user-agent"] ?? null;
    const headerIdemKey = typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : null;

    const results: Array<{ index: number; status: "accepted" | "duplicate" | "failed"; eventId?: string; profileId?: string | null; error?: string }> = [];

    for (let i = 0; i < parsed.data.events.length; i++) {
      const ev = parsed.data.events[i];
      const idemKey = ev.messageId ?? (parsed.data.events.length === 1 ? headerIdemKey : null);
      try {
        if (idemKey) {
          // Forsøk å reservere idempotency-rad. ON CONFLICT returnerer
          // den eksisterende event_id; vi behandler det som duplicate.
          const existing = await db.execute<{ event_id: string | null }>(sql`
            INSERT INTO cdp_ingest_idempotency (tenant_id, key, event_id)
            VALUES (${tenantKey}, ${idemKey}, NULL)
            ON CONFLICT (tenant_id, key) DO UPDATE SET tenant_id = EXCLUDED.tenant_id
            RETURNING event_id
          `);
          const rows = (existing as unknown as { rows: Array<{ event_id: string | null }> }).rows ?? [];
          const previousEventId = rows[0]?.event_id ?? null;
          if (previousEventId) {
            results.push({ index: i, status: "duplicate", eventId: previousEventId });
            continue;
          }
        }
        const result = await ingestEvent({
          ...ev,
          tenantId,
          frontId,
          context: { ...(ev.context ?? {}), ip, userAgent },
        });
        if (idemKey) {
          await db.execute(sql`
            UPDATE cdp_ingest_idempotency
            SET event_id = ${result.event.id}
            WHERE tenant_id = ${tenantKey} AND key = ${idemKey}
          `);
        }
        results.push({ index: i, status: "accepted", eventId: result.event.id, profileId: result.profileId });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error("CDP", "batch event failed", { index: i, error: msg });
        results.push({ index: i, status: "failed", error: msg });
      }
    }

    const accepted = results.filter((r) => r.status === "accepted").length;
    const duplicates = results.filter((r) => r.status === "duplicate").length;
    const failed = results.filter((r) => r.status === "failed").length;
    res.json({ ok: failed === 0, accepted, duplicates, failed, results });
  });

  app.get("/api/v1/customers/:id/predict", async (req: Request, res: Response) => {
    try {
      const customerId = req.params.id;
      const stamps = await resolveFrontStamps(req);
      // Lazy import for å unngå circular dep med profile-store.
      const { db: dbRef } = await import("../db");
      const profileRows = (await dbRef.execute(
        sql`SELECT id, tenant_id FROM unified_profiles
            WHERE customer_id = ${customerId} AND merged_into_id IS NULL
            LIMIT 1`,
      )) as unknown as { rows: Array<{ id: string; tenant_id: string | null }> };
      const profile = profileRows.rows?.[0];
      if (!profile) return res.status(404).json({ error: "profile_not_found" });
      // Hvis fronten ikke matcher tenant, avvis (forhindrer cross-tenant lookup).
      if (stamps.tenantId && profile.tenant_id && profile.tenant_id !== stamps.tenantId) {
        return res.status(403).json({ error: "wrong_tenant" });
      }
      const refresh = req.query.refresh === "1" || req.query.refresh === "true";
      const { getPredictionsForProfile, scoreSingleProfile } = await import("../services/cdp/predictions");
      if (refresh) {
        const fresh = await scoreSingleProfile(profile.id);
        return res.json({ profileId: profile.id, customerId, predictions: fresh, refreshed: true });
      }
      const predictions = await getPredictionsForProfile(profile.id);
      res.json({ profileId: profile.id, customerId, predictions, refreshed: false });
    } catch (err) {
      logger.error("CDP", "predict failed", { error: err instanceof Error ? err.message : String(err) });
      res.status(500).json({ error: "predict_failed" });
    }
  });
}
