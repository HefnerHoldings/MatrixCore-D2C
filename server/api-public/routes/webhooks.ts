// /api/v1/webhooks — tenanten kan registrere/oppdatere/slette egne endpoints.
import type { Express } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { randomBytes } from "crypto";
import { db } from "../../db";
import { baasWebhookEndpoints, BAAS_EVENT_TYPES } from "@shared/schema";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { idempotencyMiddleware } from "../middleware/idempotency";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import { requireApiContext } from "../helpers";
import { assertSafeImportUrl, assertResolvedHostIsPublic } from "../../services/store-import/url-guard";
import { dispatchTestWebhookToEndpoint } from "../../services/webhook-dispatcher";

// SSRF-vern: tenant-leverte webhook-URLer skal aldri kunne treffe interne
// IP-er eller cloud-metadata. Gjenbruker store-import sin guard.
async function assertSafePublicWebhookUrl(rawUrl: string): Promise<void> {
  const parsed = assertSafeImportUrl(rawUrl);
  await assertResolvedHostIsPublic(parsed.hostname);
}

const eventTypeSchema = z.string().refine(
  (v) => v === "*" || (BAAS_EVENT_TYPES as readonly string[]).includes(v),
  { message: "unknown event type" },
);

const createSchema = z.object({
  url: z.string().url(),
  eventTypes: z.array(eventTypeSchema).min(1).default(["*"]),
  description: z.string().optional(),
  enabled: z.boolean().default(true),
});

const patchSchema = z.object({
  url: z.string().url().optional(),
  eventTypes: z.array(eventTypeSchema).min(1).optional(),
  description: z.string().nullable().optional(),
  enabled: z.boolean().optional(),
});

function shape(row: Record<string, unknown>) {
  return {
    id: row.id,
    url: row.url,
    event_types: row.eventTypes ?? row.event_types,
    description: row.description,
    enabled: row.enabled,
    consecutive_failures: row.consecutiveFailures ?? row.consecutive_failures,
    disabled_reason: row.disabledReason ?? row.disabled_reason,
    created_at: row.createdAt ?? row.created_at,
  };
}

export function registerWebhooksV1(app: Express): void {
  app.get(
    "/api/v1/webhooks",
    requireBaasKey, rateLimitMiddleware, requireScope("webhooks:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const rows = await db.select().from(baasWebhookEndpoints)
          .where(sql`${baasWebhookEndpoints.tenantId} = ${ctx.tenantId}`);
        res.json({ data: rows.map((r) => shape(r as Record<string, unknown>)) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.post(
    "/api/v1/webhooks",
    requireBaasKey, rateLimitMiddleware, requireScope("webhooks:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = createSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid webhook payload",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        try { await assertSafePublicWebhookUrl(parsed.data.url); }
        catch (e) {
          throw new ApiProblem({
            status: 422, code: "unsafe_webhook_url", title: "Unsafe webhook URL",
            detail: e instanceof Error ? e.message : String(e),
          });
        }
        const secret = `whsec_${randomBytes(24).toString("base64url")}`;
        const inserted = await db.insert(baasWebhookEndpoints).values({
          tenantId: ctx.tenantId,
          url: parsed.data.url,
          secret,
          eventTypes: parsed.data.eventTypes,
          description: parsed.data.description,
          enabled: parsed.data.enabled,
        } as never).returning();
        const row = inserted[0] as Record<string, unknown>;
        // Secret returned ONCE on creation only.
        res.status(201).json({ data: { ...shape(row), secret } });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.patch(
    "/api/v1/webhooks/:id",
    requireBaasKey, rateLimitMiddleware, requireScope("webhooks:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = patchSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid webhook patch",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        if (parsed.data.url) {
          try { await assertSafePublicWebhookUrl(parsed.data.url); }
          catch (e) {
            throw new ApiProblem({
              status: 422, code: "unsafe_webhook_url", title: "Unsafe webhook URL",
              detail: e instanceof Error ? e.message : String(e),
            });
          }
        }
        const sets: ReturnType<typeof sql>[] = [];
        if (parsed.data.url !== undefined) sets.push(sql`url = ${parsed.data.url}`);
        if (parsed.data.eventTypes !== undefined) sets.push(sql`event_types = ${parsed.data.eventTypes}`);
        if (parsed.data.description !== undefined) sets.push(sql`description = ${parsed.data.description}`);
        if (parsed.data.enabled !== undefined) {
          sets.push(sql`enabled = ${parsed.data.enabled}`);
          // Re-enable nullstiller disabled_reason og consecutive_failures.
          if (parsed.data.enabled) {
            sets.push(sql`disabled_reason = NULL`);
            sets.push(sql`consecutive_failures = 0`);
          }
        }
        if (!sets.length) {
          throw new ApiProblem({ status: 422, code: "validation_error", title: "No fields to update" });
        }
        sets.push(sql`updated_at = NOW()`);
        const setClause = sql.join(sets, sql`, `);
        const result = await db.execute(sql`
          UPDATE baas_webhook_endpoints SET ${setClause}
          WHERE id = ${req.params.id} AND tenant_id = ${ctx.tenantId}
          RETURNING *
        `);
        const rows = (result as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [];
        if (!rows.length) throw new ApiProblem({ status: 404, code: "webhook_not_found", title: "Webhook not found" });
        res.json({ data: shape(rows[0]) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.post(
    "/api/v1/webhooks/:id/test",
    requireBaasKey, rateLimitMiddleware, requireScope("webhooks:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const result = await dispatchTestWebhookToEndpoint(req.params.id, ctx.tenantId);
        if (!result) {
          throw new ApiProblem({
            status: 404, code: "webhook_not_found",
            title: "Webhook not found or disabled",
          });
        }
        res.status(202).json({ data: { delivery_id: result.deliveryId, event_type: "webhook.test" } });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.delete(
    "/api/v1/webhooks/:id",
    requireBaasKey, rateLimitMiddleware, requireScope("webhooks:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const result = await db.execute(sql`
          DELETE FROM baas_webhook_endpoints
          WHERE id = ${req.params.id} AND tenant_id = ${ctx.tenantId}
          RETURNING id
        `);
        const rows = (result as unknown as { rows?: Array<{ id: string }> }).rows ?? [];
        if (!rows.length) throw new ApiProblem({ status: 404, code: "webhook_not_found", title: "Webhook not found" });
        res.status(204).end();
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
