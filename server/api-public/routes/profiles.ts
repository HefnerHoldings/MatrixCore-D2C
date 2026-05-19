// Task #2500 — Unified Profile API.
//
// GET /api/v1/profiles/:customer_id  → full CDP-profil for én kunde,
// inkludert identity-links, computed-attributes (RFM o.l.), siste 10
// events, og alle prediksjoner (churn/CLV/next_purchase/...).
//
// Returnerer ETag basert på (profile.version, max(prediction.computed_at),
// max(event.occurred_at)) for billig conditional GET (304).
import type { Express } from "express";
import { createHash } from "crypto";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import { requireApiContext } from "../helpers";

interface ProfileRow {
  id: string; tenant_id: string | null; customer_id: string | null;
  primary_email: string | null; primary_phone: string | null;
  first_name: string | null; last_name: string | null;
  traits: Record<string, unknown> | null;
  computed_attributes: Record<string, unknown> | null;
  first_seen_at: Date; last_seen_at: Date;
  version: number; created_at: Date; updated_at: Date;
}

export function registerProfilesV1(app: Express): void {
  app.get(
    "/api/v1/profiles/:customer_id",
    // Task #2869 — `profile:read` er den kanoniske scopen for Unified
    // Profile API. `customers:read` aksepteres som fallback for å unngå
    // bryte tredjeparts-integrasjoner som ble etablert før scopet ble
    // splittet ut.
    requireBaasKey, rateLimitMiddleware, requireScope("profile:read", "customers:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const customerId = req.params.customer_id;

        // Hent profil — enten via customer_id direkte eller via identity_links.
        const profileResult = await db.execute<ProfileRow>(sql`
          SELECT up.* FROM unified_profiles up
          WHERE up.tenant_id = ${ctx.tenantId}
            AND up.merged_into_id IS NULL
            AND (
              up.customer_id = ${customerId}
              OR up.id IN (
                SELECT profile_id FROM identity_links
                WHERE tenant_id = ${ctx.tenantId}
                  AND identifier_type = 'customer_id'
                  AND identifier_value = ${customerId}
              )
            )
          LIMIT 1
        `);
        const pRows = (profileResult as unknown as { rows: ProfileRow[] }).rows ?? [];
        const profile = pRows[0];
        if (!profile) {
          throw new ApiProblem({
            status: 404, code: "profile_not_found",
            title: "Unified profile not found for this customer_id",
          });
        }

        // Identity-links.
        const linksResult = await db.execute<{
          identifier_type: string; identifier_value: string;
          confidence: number; linked_at: Date;
        }>(sql`
          SELECT identifier_type, identifier_value, confidence, linked_at
          FROM identity_links
          WHERE profile_id = ${profile.id} AND tenant_id = ${ctx.tenantId}
          ORDER BY linked_at DESC
        `);
        const links = (linksResult as unknown as { rows: Array<{
          identifier_type: string; identifier_value: string;
          confidence: number; linked_at: Date;
        }> }).rows ?? [];

        // Predictions. Eksplisitt tenant-filter for defense-in-depth selv om
        // profile_id allerede er tenant-scopet via lookup over.
        const predResult = await db.execute<{
          model: string; score: number;
          outcome: Record<string, unknown> | null;
          model_version: string; computed_at: Date;
        }>(sql`
          SELECT p.model, p.score, p.outcome, p.model_version, p.computed_at
          FROM cdp_predictions p
          JOIN unified_profiles up ON up.id = p.profile_id
          WHERE p.profile_id = ${profile.id}
            AND up.tenant_id = ${ctx.tenantId}
          ORDER BY p.model
        `);
        const predRows = (predResult as unknown as { rows: Array<{
          model: string; score: number;
          outcome: Record<string, unknown> | null;
          model_version: string; computed_at: Date;
        }> }).rows ?? [];

        // Recent events. Task #2761 — pagineres via events_limit + events_offset
        // slik at tredjeparts-apper kan hente full historikk uten å treffe
        // egne event-endepunkter. Default 10, maks 200 pr. kall.
        const rawLimit = Number(req.query.events_limit ?? 10);
        const rawOffset = Number(req.query.events_offset ?? 0);
        const eventsLimit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200) : 10;
        const eventsOffset = Number.isFinite(rawOffset) ? Math.max(Math.trunc(rawOffset), 0) : 0;
        const eventsResult = await db.execute<{
          id: string; type: string; event_name: string;
          properties: Record<string, unknown> | null;
          occurred_at: Date;
        }>(sql`
          SELECT id, type, event_name, properties, occurred_at
          FROM cdp_events
          WHERE profile_id = ${profile.id}
            AND tenant_id = ${ctx.tenantId}
          ORDER BY occurred_at DESC
          LIMIT ${eventsLimit} OFFSET ${eventsOffset}
        `);
        const events = (eventsResult as unknown as { rows: Array<{
          id: string; type: string; event_name: string;
          properties: Record<string, unknown> | null;
          occurred_at: Date;
        }> }).rows ?? [];
        const eventCountResult = await db.execute<{ count: string }>(sql`
          SELECT COUNT(*)::text AS count FROM cdp_events
          WHERE profile_id = ${profile.id} AND tenant_id = ${ctx.tenantId}
        `);
        const eventTotal = Number(
          ((eventCountResult as unknown as { rows: Array<{ count: string }> }).rows?.[0]?.count) ?? 0,
        );

        // Segment-medlemskap.
        const segResult = await db.execute<{ id: string; name: string }>(sql`
          SELECT s.id, s.name
          FROM cdp_segment_memberships m
          JOIN cdp_segments s ON s.id = m.segment_id
          WHERE m.profile_id = ${profile.id}
            AND s.tenant_id = ${ctx.tenantId}
          ORDER BY s.name
        `);
        const segments = (segResult as unknown as { rows: Array<{ id: string; name: string }> }).rows ?? [];

        // ETag — versjon + nyeste prediksjon + nyeste event.
        const newestPred = predRows.reduce<number>((acc, r) => Math.max(acc, new Date(r.computed_at).getTime()), 0);
        const newestEvent = events.reduce<number>((acc, r) => Math.max(acc, new Date(r.occurred_at).getTime()), 0);
        const etagSrc = `${profile.version}|${newestPred}|${newestEvent}|${profile.updated_at instanceof Date ? profile.updated_at.getTime() : 0}`;
        const etag = `W/"${createHash("sha1").update(etagSrc).digest("hex").slice(0, 16)}"`;
        res.setHeader("ETag", etag);
        res.setHeader("Cache-Control", "private, max-age=30");
        if (req.headers["if-none-match"] === etag) {
          return res.status(304).end();
        }

        const predictions: Record<string, {
          score: number;
          outcome: Record<string, unknown>;
          modelVersion: string;
          computedAt: Date;
        }> = {};
        for (const p of predRows) {
          predictions[p.model] = {
            score: p.score,
            outcome: p.outcome ?? {},
            modelVersion: p.model_version,
            computedAt: p.computed_at,
          };
        }

        res.json({
          data: {
            profile_id: profile.id,
            tenant_id: profile.tenant_id,
            customer_id: profile.customer_id,
            primary_email: profile.primary_email,
            primary_phone: profile.primary_phone,
            first_name: profile.first_name,
            last_name: profile.last_name,
            traits: profile.traits ?? {},
            computed_attributes: profile.computed_attributes ?? {},
            first_seen_at: profile.first_seen_at,
            last_seen_at: profile.last_seen_at,
            version: profile.version,
            identity_links: links.map((l) => ({
              type: l.identifier_type,
              value: l.identifier_value,
              confidence: l.confidence,
              linked_at: l.linked_at,
            })),
            predictions,
            segments: segments.map((s) => ({ id: s.id, name: s.name })),
            recent_events: events.map((e) => ({
              id: e.id, type: e.type, event_name: e.event_name,
              properties: e.properties ?? {}, occurred_at: e.occurred_at,
            })),
            events_pagination: {
              limit: eventsLimit,
              offset: eventsOffset,
              total: eventTotal,
              has_more: eventsOffset + events.length < eventTotal,
            },
          },
        });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
