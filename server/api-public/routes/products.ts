// /api/v1/products — list, get, create, update.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { products } from "@shared/schema";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { idempotencyMiddleware } from "../middleware/idempotency";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import { parseListParams, encodeCursor, decodeCursor, projectFields, requireApiContext } from "../helpers";
import { dispatchWebhookEvent } from "../../services/webhook-dispatcher";

const productInputSchema = z.object({
  name: z.string().min(1),
  slug: z.string().min(1),
  description: z.string().optional(),
  status: z.enum(["active", "draft", "archived"]).default("active"),
  basePriceOre: z.number().int().nonnegative().optional(),
  compareAtPriceOre: z.number().int().nonnegative().optional(),
  costPriceOre: z.number().int().nonnegative().optional(),
  currency: z.string().default("NOK"),
  brandId: z.string().optional(),
});

function shape(row: Record<string, unknown>) {
  return {
    id: row.id,
    tenant_id: row.tenantId,
    organization_id: row.organizationId,
    brand_id: row.brandId,
    name: row.name,
    slug: row.slug,
    description: row.description,
    status: row.status,
    base_price_ore: row.basePriceOre,
    compare_at_price_ore: row.compareAtPriceOre,
    cost_price_ore: row.costPriceOre,
    currency: row.currency,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
  };
}

function toCamel(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    out[k.replace(/_([a-z])/g, (_m, c) => c.toUpperCase())] = v;
  }
  return out;
}

export function registerProductsV1(app: Express): void {
  app.get(
    "/api/v1/products",
    requireBaasKey, rateLimitMiddleware, requireScope("products:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const params = parseListParams(req);
        const cursor = decodeCursor(params.cursor);
        const status = params.filters.status ?? null;
        const rows = await db.execute(sql`
          SELECT * FROM products
          WHERE tenant_id = ${ctx.tenantId}
            ${status ? sql`AND status = ${status}` : sql``}
            ${cursor ? sql`AND (created_at, id) < (${cursor.ts}, ${cursor.id})` : sql``}
          ORDER BY created_at DESC, id DESC
          LIMIT ${params.limit + 1}
        `);
        const data = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []).map(toCamel);
        const hasMore = data.length > params.limit;
        const items = data.slice(0, params.limit).map(shape);
        const last = items[items.length - 1];
        const nextCursor = hasMore && last ? encodeCursor({ id: String(last.id), ts: last.created_at as string | Date | null }) : null;
        res.json({
          data: items.map((r) => projectFields(r, params.fields)),
          next_cursor: nextCursor,
          has_more: hasMore,
        });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.get(
    "/api/v1/products/:id",
    requireBaasKey, rateLimitMiddleware, requireScope("products:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const rows = await db.execute(sql`
          SELECT * FROM products WHERE id = ${req.params.id}
            AND tenant_id = ${ctx.tenantId} LIMIT 1
        `);
        const row = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) throw new ApiProblem({ status: 404, code: "product_not_found", title: "Product not found" });
        res.json({ data: shape(toCamel(row)) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.post(
    "/api/v1/products",
    requireBaasKey, rateLimitMiddleware, requireScope("products:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = productInputSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid product payload",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        const inserted = await db.insert(products).values({
          ...parsed.data,
          tenantId: ctx.tenantId,
          organizationId: ctx.organizationId ?? undefined,
        } as never).returning();
        const row = inserted[0] as Record<string, unknown>;
        dispatchWebhookEvent({ tenantId: ctx.tenantId, eventType: "product.created", data: shape(row) }).catch(() => {});
        res.status(201).json({ data: shape(row) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.patch(
    "/api/v1/products/:id",
    requireBaasKey, rateLimitMiddleware, requireScope("products:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = productInputSchema.partial().safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid product payload",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        const set = parsed.data;
        const updated = await db.execute(sql`
          UPDATE products SET
            name = COALESCE(${set.name ?? null}, name),
            slug = COALESCE(${set.slug ?? null}, slug),
            description = COALESCE(${set.description ?? null}, description),
            status = COALESCE(${set.status ?? null}, status),
            base_price_ore = COALESCE(${set.basePriceOre ?? null}, base_price_ore),
            compare_at_price_ore = COALESCE(${set.compareAtPriceOre ?? null}, compare_at_price_ore),
            cost_price_ore = COALESCE(${set.costPriceOre ?? null}, cost_price_ore),
            currency = COALESCE(${set.currency ?? null}, currency),
            updated_at = NOW()
          WHERE id = ${req.params.id}
            AND tenant_id = ${ctx.tenantId}
          RETURNING *
        `);
        const row = ((updated as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) throw new ApiProblem({ status: 404, code: "product_not_found", title: "Product not found" });
        const shaped = shape(toCamel(row));
        dispatchWebhookEvent({ tenantId: ctx.tenantId, eventType: "product.updated", data: shaped }).catch(() => {});
        res.json({ data: shaped });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
