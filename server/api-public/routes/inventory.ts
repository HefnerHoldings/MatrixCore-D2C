// /api/v1/inventory — list, get-by-sku, adjust.
import type { Express } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { idempotencyMiddleware } from "../middleware/idempotency";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import { parseListParams, requireApiContext, decodeCursor, encodeCursor } from "../helpers";
import { dispatchWebhookEvent } from "../../services/webhook-dispatcher";

const adjustSchema = z.object({
  // Set to absolute or delta (use one).
  stockQuantity: z.number().int().nonnegative().optional(),
  delta: z.number().int().optional(),
  lowStockThreshold: z.number().int().nonnegative().optional(),
  reason: z.string().optional(),
}).refine((d) => d.stockQuantity != null || d.delta != null || d.lowStockThreshold != null, {
  message: "Provide stockQuantity, delta, or lowStockThreshold.",
});

function shape(row: Record<string, unknown>) {
  return {
    sku: row.sku,
    product_id: row.product_id ?? row.productId,
    product_name: row.product_name ?? row.productName,
    stock_quantity: row.stock_quantity ?? row.stockQuantity,
    low_stock_threshold: row.low_stock_threshold ?? row.lowStockThreshold,
    stock_status: row.stock_status ?? row.stockStatus,
    price_ore: row.price_ore ?? row.priceOre,
    version: row.version,
    updated_at: row.updated_at ?? row.updatedAt,
  };
}

export function registerInventoryV1(app: Express): void {
  app.get(
    "/api/v1/inventory",
    requireBaasKey, rateLimitMiddleware, requireScope("inventory:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const params = parseListParams(req);
        const lowOnly = params.filters.low === "true";
        // Cursor på sku ASC for stabil paginering (samme mønster som
        // products/customers, men med sku som sorterings-nøkkel).
        const cursor = decodeCursor(params.cursor);
        const rows = await db.execute(sql`
          SELECT pi.* FROM product_inventory pi
          JOIN products p ON p.id = pi.product_id
          WHERE p.tenant_id = ${ctx.tenantId}
            ${lowOnly ? sql`AND pi.stock_quantity <= pi.low_stock_threshold` : sql``}
            ${cursor ? sql`AND pi.sku > ${cursor.id}` : sql``}
          ORDER BY pi.sku ASC
          LIMIT ${params.limit + 1}
        `);
        const all = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []).map(shape);
        const hasMore = all.length > params.limit;
        const data = all.slice(0, params.limit);
        const last = data[data.length - 1] as { sku?: string } | undefined;
        const nextCursor = hasMore && last?.sku ? encodeCursor({ id: String(last.sku) }) : null;
        res.json({ data, has_more: hasMore, next_cursor: nextCursor });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.get(
    "/api/v1/inventory/:sku",
    requireBaasKey, rateLimitMiddleware, requireScope("inventory:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        // Tenant-scope via produkt-join. Rader uten tilknyttet produkt
        // matcher ikke (SKU-er må eies av tenant-en for å være synlige).
        const rows = await db.execute(sql`
          SELECT pi.* FROM product_inventory pi
          JOIN products p ON p.id = pi.product_id
          WHERE pi.sku = ${req.params.sku} AND p.tenant_id = ${ctx.tenantId}
          LIMIT 1
        `);
        const row = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) throw new ApiProblem({ status: 404, code: "sku_not_found", title: "SKU not found" });
        res.json({ data: shape(row) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.patch(
    "/api/v1/inventory/:sku",
    requireBaasKey, rateLimitMiddleware, requireScope("inventory:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = adjustSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid inventory payload",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        const set = parsed.data;
        // Tenant-scope: bare SKU-er hvis produkt tilhører kallerens tenant.
        const updated = await db.execute(sql`
          UPDATE product_inventory pi SET
            stock_quantity = CASE
              WHEN ${set.stockQuantity ?? null}::int IS NOT NULL THEN ${set.stockQuantity ?? null}::int
              WHEN ${set.delta ?? null}::int IS NOT NULL THEN GREATEST(0, pi.stock_quantity + ${set.delta ?? null}::int)
              ELSE pi.stock_quantity END,
            low_stock_threshold = COALESCE(${set.lowStockThreshold ?? null}::int, pi.low_stock_threshold),
            version = pi.version + 1,
            updated_at = NOW()
          FROM products p
          WHERE pi.product_id = p.id
            AND pi.sku = ${req.params.sku}
            AND p.tenant_id = ${ctx.tenantId}
          RETURNING pi.*
        `);
        const row = ((updated as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) throw new ApiProblem({ status: 404, code: "sku_not_found", title: "SKU not found" });
        const shaped = shape(row);
        dispatchWebhookEvent({ tenantId: ctx.tenantId, eventType: "inventory.adjusted", data: shaped }).catch(() => {});
        // Task #2438 — alias-event så abonnenter på den kanoniske
        // `inventory.updated` (matcher BaaS-spec) også får leveringen.
        dispatchWebhookEvent({ tenantId: ctx.tenantId, eventType: "inventory.updated", data: shaped }).catch(() => {});
        const stock = Number(shaped.stock_quantity ?? 0);
        const threshold = Number(shaped.low_stock_threshold ?? 0);
        if (stock <= threshold) {
          dispatchWebhookEvent({ tenantId: ctx.tenantId, eventType: "inventory.low", data: shaped }).catch(() => {});
        }
        res.json({ data: shaped });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
