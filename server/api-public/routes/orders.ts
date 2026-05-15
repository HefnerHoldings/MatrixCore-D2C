// /api/v1/orders — list, get, create.
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { orders, orderItems } from "@shared/schema";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { idempotencyMiddleware } from "../middleware/idempotency";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import {
  parseListParams,
  encodeCursor,
  decodeCursor,
  projectFields,
  requireApiContext,
} from "../helpers";
import { dispatchWebhookEvent } from "../../services/webhook-dispatcher";

const createOrderSchema = z.object({
  email: z.string().email(),
  phone: z.string().min(1),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  address: z.string().optional(),
  zipCode: z.string().optional(),
  city: z.string().optional(),
  currency: z.string().default("NOK"),
  orderValueOre: z.number().int().nonnegative(),
  status: z.enum(["pending", "processing", "completed", "cancelled"]).default("pending"),
  metadata: z.record(z.string(), z.unknown()).optional(),
  items: z.array(z.object({
    productId: z.string().optional(),
    sku: z.string().optional(),
    name: z.string().min(1),
    quantity: z.number().int().positive(),
    priceOre: z.number().int().nonnegative(),
  })).optional(),
});

function shape(row: Record<string, unknown>) {
  return {
    id: row.id,
    tenant_id: row.tenantId,
    status: row.status,
    email: row.email,
    phone: row.phone,
    first_name: row.firstName,
    last_name: row.lastName,
    address: row.address,
    zip_code: row.zipCode,
    city: row.city,
    currency: row.currency,
    order_value_ore: row.orderValue,
    payment_method: row.paymentMethod,
    payment_status: row.paymentStatus,
    fraud_score: row.fraudScore,
    created_at: row.createdAt,
  };
}

export function registerOrdersV1(app: Express): void {
  // GET /api/v1/orders
  app.get(
    "/api/v1/orders",
    requireBaasKey,
    rateLimitMiddleware,
    requireScope("orders:read"),
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        const params = parseListParams(req, { defaultLimit: 25, maxLimit: 100 });
        const cursor = decodeCursor(params.cursor);
        const status = params.filters.status ?? null;
        const createdGte = params.filters["created_at[gte]"] ?? null;
        const createdLte = params.filters["created_at[lte]"] ?? null;

        const rows = await db.execute(sql`
          SELECT * FROM orders
          WHERE tenant_id = ${ctx.tenantId}
            ${status ? sql`AND status = ${status}` : sql``}
            ${createdGte ? sql`AND created_at >= ${createdGte}` : sql``}
            ${createdLte ? sql`AND created_at <= ${createdLte}` : sql``}
            ${cursor ? sql`AND (created_at, id) < (${cursor.ts}, ${cursor.id})` : sql``}
          ORDER BY created_at DESC, id DESC
          LIMIT ${params.limit + 1}
        `);
        const data = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []).map((r) => {
          const cc: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(r)) {
            const camel = k.replace(/_([a-z])/g, (_m, c) => c.toUpperCase());
            cc[camel] = v;
          }
          return cc;
        });
        const hasMore = data.length > params.limit;
        const items = data.slice(0, params.limit).map(shape);
        const last = items[items.length - 1];
        const nextCursor = hasMore && last
          ? encodeCursor({ id: String(last.id), ts: last.created_at as string | Date | null })
          : null;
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

  // GET /api/v1/orders/:id
  app.get(
    "/api/v1/orders/:id",
    requireBaasKey,
    rateLimitMiddleware,
    requireScope("orders:read"),
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        const id = req.params.id;
        const rows = await db.execute(sql`
          SELECT * FROM orders WHERE tenant_id = ${ctx.tenantId} AND id = ${id} LIMIT 1
        `);
        const row = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) {
          throw new ApiProblem({ status: 404, code: "order_not_found", title: "Order not found" });
        }
        const cc: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(row)) cc[k.replace(/_([a-z])/g, (_m, c) => c.toUpperCase())] = v;
        res.json({ data: shape(cc) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  // POST /api/v1/orders
  app.post(
    "/api/v1/orders",
    requireBaasKey,
    rateLimitMiddleware,
    requireScope("orders:write"),
    idempotencyMiddleware,
    async (req: Request, res: Response) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = createOrderSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422,
            code: "validation_error",
            title: "Invalid order payload",
            errors: parsed.error.issues.map((i) => ({
              field: i.path.join("."),
              message: i.message,
            })),
          });
        }
        const body = parsed.data;
        const inserted = await db.insert(orders).values({
          tenantId: ctx.tenantId,
          firstName: body.firstName,
          lastName: body.lastName,
          email: body.email,
          phone: body.phone,
          address: body.address,
          zipCode: body.zipCode,
          city: body.city,
          orderValue: body.orderValueOre,
          currency: body.currency,
          status: body.status,
        }).returning();
        const order = inserted[0];
        if (body.items?.length) {
          await db.insert(orderItems).values(body.items.map((it) => ({
            orderId: order.id,
            name: it.name,
            quantity: it.quantity,
            price: it.priceOre,
            sku: it.sku,
            productId: it.productId,
          } as never)));
        }
        // Fire webhook (async, fire-and-forget).
        dispatchWebhookEvent({
          tenantId: ctx.tenantId,
          eventType: "order.created",
          data: shape({ ...order } as Record<string, unknown>),
        }).catch(() => {});
        res.status(201).json({ data: shape({ ...order } as Record<string, unknown>) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
