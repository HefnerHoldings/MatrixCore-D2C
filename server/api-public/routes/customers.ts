// /api/v1/customers — list, get, create, update.
import type { Express } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { customers } from "@shared/schema";
import { requireBaasKey, requireScope } from "../middleware/api-key-auth";
import { idempotencyMiddleware } from "../middleware/idempotency";
import { rateLimitMiddleware } from "../middleware/rate-limit";
import { ApiProblem, sendProblem, problemFromError } from "../middleware/problem-details";
import { parseListParams, encodeCursor, decodeCursor, projectFields, requireApiContext } from "../helpers";
import { dispatchWebhookEvent } from "../../services/webhook-dispatcher";

const customerInputSchema = z.object({
  email: z.string().email().optional(),
  phone: z.string().min(1).optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
  countryCode: z.string().length(2).optional(),
  customerType: z.enum(["b2c", "b2b"]).optional(),
  companyName: z.string().optional(),
  orgNumber: z.string().optional(),
});

function toCamel(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k.replace(/_([a-z])/g, (_m, c) => c.toUpperCase())] = v;
  return out;
}

function shape(row: Record<string, unknown>) {
  return {
    id: row.id,
    tenant_id: row.tenantId,
    email: row.email,
    phone: row.phone,
    first_name: row.firstName,
    last_name: row.lastName,
    country_code: row.countryCode,
    customer_type: row.customerType,
    company_name: row.companyName,
    org_number: row.orgNumber,
    total_orders: row.totalOrders,
    total_revenue_ore: row.totalRevenue,
    rfm_segment: row.rfmSegment,
    is_blocked: row.isBlocked,
    created_at: row.createdAt ?? row.firstOrderAt ?? null,
  };
}

export function registerCustomersV1(app: Express): void {
  app.get(
    "/api/v1/customers",
    requireBaasKey, rateLimitMiddleware, requireScope("customers:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const params = parseListParams(req);
        const cursor = decodeCursor(params.cursor);
        const email = params.filters.email ?? null;
        const phone = params.filters.phone ?? null;
        const rows = await db.execute(sql`
          SELECT * FROM customers
          WHERE tenant_id = ${ctx.tenantId}
            ${email ? sql`AND email = ${email}` : sql``}
            ${phone ? sql`AND phone = ${phone}` : sql``}
            ${cursor ? sql`AND (COALESCE(first_order_at, '1970-01-01'::timestamp), id) < (${cursor.ts ?? "1970-01-01"}, ${cursor.id})` : sql``}
          ORDER BY first_order_at DESC NULLS LAST, id DESC
          LIMIT ${params.limit + 1}
        `);
        const data = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? []).map(toCamel);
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

  app.get(
    "/api/v1/customers/:id",
    requireBaasKey, rateLimitMiddleware, requireScope("customers:read"),
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const rows = await db.execute(sql`
          SELECT * FROM customers WHERE id = ${req.params.id}
            AND tenant_id = ${ctx.tenantId} LIMIT 1
        `);
        const row = ((rows as unknown as { rows?: Array<Record<string, unknown>> }).rows ?? [])[0];
        if (!row) throw new ApiProblem({ status: 404, code: "customer_not_found", title: "Customer not found" });
        res.json({ data: shape(toCamel(row)) });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );

  app.post(
    "/api/v1/customers",
    requireBaasKey, rateLimitMiddleware, requireScope("customers:write"), idempotencyMiddleware,
    async (req, res) => {
      try {
        const ctx = requireApiContext(req);
        const parsed = customerInputSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ApiProblem({
            status: 422, code: "validation_error", title: "Invalid customer payload",
            errors: parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message })),
          });
        }
        const inserted = await db.insert(customers).values({
          ...parsed.data,
          tenantId: ctx.tenantId,
        } as never).returning();
        const row = inserted[0] as Record<string, unknown>;
        const shaped = shape(row);
        dispatchWebhookEvent({ tenantId: ctx.tenantId, eventType: "customer.created", data: shaped }).catch(() => {});
        res.status(201).json({ data: shaped });
      } catch (err) {
        sendProblem(res, problemFromError(err, req));
      }
    },
  );
}
