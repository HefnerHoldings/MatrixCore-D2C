// Task #2492 — Vendor-portal API. Mountet på /api/vendor med isolert
// session (setupVendorPortalSession). Vendor-brukere ser kun egne data
// for sin vendor — alle queries scopes på req.session.vendorId.

import type { Express, Request, Response, NextFunction } from "express";
import { z } from "zod";
import { db } from "../db";
import { and, eq, desc, inArray, sql } from "drizzle-orm";
import {
  vendors,
  vendorUsers,
  vendorKycDocs,
  vendorPayouts,
  vendorPayoutLines,
  vendorFulfillmentOrders,
  orderItems,
  orders,
  products,
  stockPerWarehouse,
  warehouses,
  automationRuns,
  VENDOR_FULFILLMENT_STATUSES,
  type VendorFulfillmentStatus,
} from "@shared/schema";
import {
  authenticateVendorUser,
  setVendorUserPassword,
  listKycDocs,
  uploadKycDoc,
} from "../services/marketplace/vendors";
import {
  listFulfillmentForVendor,
  getFulfillmentWithItems,
  updateFulfillmentStatus,
} from "../services/marketplace/fulfillment";
import { ensureMarketplaceTables } from "../services/marketplace/ensure-tables";
import { logger } from "../logger";

function bad(res: Response, status: number, error: string, details?: unknown) {
  return res.status(status).json({ error, details });
}

function requireVendor(req: Request, res: Response, next: NextFunction) {
  if (!req.session?.vendorId || !req.session?.vendorUserId) {
    return res.status(401).json({ error: "Ikke innlogget" });
  }
  next();
}

export function registerVendorPortalRoutes(app: Express) {
  ensureMarketplaceTables().catch((err) =>
    logger.warn("vendor-portal", "ensureMarketplaceTables failed", { error: (err as Error).message }),
  );

  // -----------------------------------------------------------------
  // AUTH.
  // -----------------------------------------------------------------
  app.post("/api/vendor/auth/activate", async (req, res) => {
    const parsed = z.object({
      token: z.string().min(8),
      password: z.string().min(8),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const user = await setVendorUserPassword(parsed.data.token, parsed.data.password);
    if (!user) return bad(res, 400, "Ugyldig eller utløpt invitasjon");
    res.json({ ok: true, email: user.email });
  });

  app.post("/api/vendor/auth/login", async (req, res) => {
    const parsed = z.object({
      email: z.string().email(),
      password: z.string().min(1),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const out = await authenticateVendorUser(parsed.data.email, parsed.data.password);
    if (!out) return bad(res, 401, "Feil e-post eller passord");
    req.session.regenerate((err) => {
      if (err) return bad(res, 500, "Sesjons-feil");
      req.session.vendorUserId = out.user.id;
      req.session.vendorId = out.vendor.id;
      req.session.vendorRole = out.user.role;
      req.session.save((err2) => {
        if (err2) return bad(res, 500, "Sesjons-feil");
        res.json({
          user: { id: out.user.id, email: out.user.email, role: out.user.role },
          vendor: { id: out.vendor.id, name: out.vendor.name, slug: out.vendor.slug, status: out.vendor.status },
        });
      });
    });
  });

  app.post("/api/vendor/auth/logout", (req, res) => {
    req.session.destroy(() => res.json({ ok: true }));
  });

  app.get("/api/vendor/auth/me", requireVendor, async (req, res) => {
    const vendor = await db.select().from(vendors).where(eq(vendors.id, req.session.vendorId!)).limit(1);
    const user = await db.select().from(vendorUsers).where(eq(vendorUsers.id, req.session.vendorUserId!)).limit(1);
    if (!vendor[0] || !user[0]) return bad(res, 401, "Ikke innlogget");
    res.json({
      user: { id: user[0].id, email: user[0].email, role: user[0].role },
      vendor: { id: vendor[0].id, name: vendor[0].name, slug: vendor[0].slug, status: vendor[0].status, stripeAccountId: vendor[0].stripeAccountId, payoutsEnabled: vendor[0].stripePayoutsEnabled },
    });
  });

  // -----------------------------------------------------------------
  // DASHBOARD: salg + payout-status.
  // -----------------------------------------------------------------
  app.get("/api/vendor/dashboard", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const sinceDays = Math.min(365, Math.max(7, Number(req.query.days) || 30));
    const since = new Date(Date.now() - sinceDays * 24 * 60 * 60 * 1000);

    const items = await db.select({
      vendorAmountOre: orderItems.vendorAmountOre,
      platformCommissionOre: orderItems.platformCommissionOre,
      orderCreatedAt: orders.createdAt,
      orderStatus: orders.status,
    }).from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(eq(orderItems.vendorId, vendorId), eq(orders.status, "paid")));

    const recent = items.filter((i) => i.orderCreatedAt && i.orderCreatedAt >= since);
    const grossOre = recent.reduce((s, i) => s + (i.vendorAmountOre ?? 0), 0);
    const feeOre = recent.reduce((s, i) => s + (i.platformCommissionOre ?? 0), 0);

    // Vendor-portalen vil se alle payouts for sin vendor uavhengig av
    // tenant — gå direkte mot tabellen i stedet for tenant-scoped helper.
    const allPayouts = await db.select().from(vendorPayouts)
      .where(eq(vendorPayouts.vendorId, vendorId))
      .orderBy(desc(vendorPayouts.createdAt))
      .limit(20);

    const pendingNetOre = allPayouts
      .filter((p) => p.status === "pending" || p.status === "processing")
      .reduce((s, p) => s + p.netOre, 0);
    const paidNetOre = allPayouts
      .filter((p) => p.status === "paid")
      .reduce((s, p) => s + p.netOre, 0);

    res.json({
      windowDays: sinceDays,
      sales: { lineCount: recent.length, grossOre, feeOre },
      payouts: { pendingNetOre, paidNetOre, recent: allPayouts.slice(0, 10) },
    });
  });

  // -----------------------------------------------------------------
  // Task #3000 — BLOKKERTE ORDRER. Returnerer automation_runs med
  // kind=fulfillment_split_retry og status=pending der details->vendorId
  // matcher innlogget vendor. Vendor-portalen viser disse øverst på
  // dashboardet som et handlingspunkt.
  // -----------------------------------------------------------------
  app.get("/api/vendor/blocked-orders", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    try {
      const rows = await db.select({
        id: automationRuns.id,
        referenceId: automationRuns.referenceId,
        details: automationRuns.details,
        startedAt: automationRuns.startedAt,
      }).from(automationRuns)
        .where(and(
          eq(automationRuns.kind, "fulfillment_split_retry"),
          eq(automationRuns.status, "pending"),
          sql`${automationRuns.details}->>'vendorId' = ${vendorId}`,
        ))
        .orderBy(desc(automationRuns.startedAt))
        .limit(50);

      const items = rows.map((r) => {
        const d = (r.details ?? {}) as Record<string, unknown>;
        return {
          id: r.id,
          orderId: r.referenceId,
          orderRef: r.referenceId.slice(0, 8),
          code: (d.code as string | undefined) ?? null,
          attempts: (d.attempts as number | undefined) ?? 0,
          startedAt: r.startedAt,
        };
      });

      res.json({ items, count: items.length });
    } catch (err) {
      logger.warn("vendor-portal", "blocked-orders lookup failed", { error: (err as Error).message });
      res.json({ items: [], count: 0 });
    }
  });

  // -----------------------------------------------------------------
  // ORDRE-LISTE (egne linjer).
  // -----------------------------------------------------------------
  app.get("/api/vendor/orders", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const rows = await db.select({
      orderItemId: orderItems.id,
      orderId: orders.id,
      orderStatus: orders.status,
      orderCreatedAt: orders.createdAt,
      productName: orderItems.productName,
      sku: orderItems.sku,
      quantity: orderItems.quantity,
      unitPrice: orderItems.unitPrice,
      vendorAmountOre: orderItems.vendorAmountOre,
      platformCommissionOre: orderItems.platformCommissionOre,
    }).from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(eq(orderItems.vendorId, vendorId))
      .orderBy(desc(orders.createdAt))
      .limit(limit);
    res.json({ items: rows });
  });

  // -----------------------------------------------------------------
  // PAYOUTS.
  // -----------------------------------------------------------------
  app.get("/api/vendor/payouts", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const items = await db.select().from(vendorPayouts)
      .where(eq(vendorPayouts.vendorId, vendorId))
      .orderBy(desc(vendorPayouts.createdAt));
    res.json({ items });
  });

  // -----------------------------------------------------------------
  // KYC self-upload (vendor laster opp egne dokumenter).
  // -----------------------------------------------------------------
  app.get("/api/vendor/kyc", requireVendor, async (req, res) => {
    const items = await listKycDocs(req.session.vendorId!);
    res.json({ items });
  });

  app.post("/api/vendor/kyc", requireVendor, async (req, res) => {
    const parsed = z.object({
      kind: z.enum(["company_registration", "owner_id", "bank_proof", "tax_certificate", "other"]),
      fileName: z.string().min(1).max(255),
      storageKey: z.string().min(1),
      contentType: z.string().nullable().optional(),
      sizeBytes: z.number().int().nullable().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    try {
      const row = await uploadKycDoc({
        vendorId: req.session.vendorId!,
        kind: parsed.data.kind,
        fileName: parsed.data.fileName,
        storageKey: parsed.data.storageKey,
        contentType: parsed.data.contentType ?? null,
        sizeBytes: parsed.data.sizeBytes ?? null,
        status: "uploaded",
      } as Parameters<typeof uploadKycDoc>[0]);
      res.status(201).json(row);
    } catch (err) { bad(res, 500, (err as Error).message); }
  });

  // -----------------------------------------------------------------
  // PRODUCTS — vendor ser og kan oppdatere egne produkter.
  // -----------------------------------------------------------------
  app.get("/api/vendor/products", requireVendor, async (req, res) => {
    const rows = await db.select({
      id: products.id,
      name: products.name,
      slug: products.slug,
      basePriceOre: products.basePriceOre,
      status: products.status,
      category: products.category,
      vendorCommissionBps: products.vendorCommissionBps,
    }).from(products)
      .where(eq(products.vendorId, req.session.vendorId!))
      .limit(500);
    res.json({ items: rows });
  });

  app.patch("/api/vendor/products/:id", requireVendor, async (req, res) => {
    const parsed = z.object({
      name: z.string().min(1).max(255).optional(),
      description: z.string().max(20000).nullable().optional(),
      basePriceOre: z.number().int().nonnegative().optional(),
      status: z.enum(["active", "draft", "archived"]).optional(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    // Tenant-/vendor-isolasjon: kun produkter som tilhører denne
    // vendoren kan oppdateres.
    const [row] = await db.update(products)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(and(eq(products.id, req.params.id), eq(products.vendorId, req.session.vendorId!)))
      .returning();
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  // -----------------------------------------------------------------
  // Task #2873 — VENDOR PROFILE (storefront-ansikt). Egne presentasjons-
  // felter (beskrivelse, logo, banner, frakt-/retur-policy). Vendor kan
  // kun oppdatere sin egen rad — vendorId hentes fra session.
  // -----------------------------------------------------------------
  app.get("/api/vendor/profile", requireVendor, async (req, res) => {
    const rows = await db.select().from(vendors).where(eq(vendors.id, req.session.vendorId!)).limit(1);
    if (!rows[0]) return bad(res, 404, "Ikke funnet");
    const v = rows[0];
    res.json({
      id: v.id, name: v.name, slug: v.slug,
      description: v.description, logoUrl: v.logoUrl, bannerUrl: v.bannerUrl,
      shippingPolicy: v.shippingPolicy, returnPolicy: v.returnPolicy,
      contactName: v.contactName, contactEmail: v.contactEmail, contactPhone: v.contactPhone,
      status: v.status, kycCompletedAt: v.kycCompletedAt,
      payoutsEnabled: v.stripePayoutsEnabled, stripeAccountId: v.stripeAccountId,
    });
  });

  app.patch("/api/vendor/profile", requireVendor, async (req, res) => {
    const parsed = z.object({
      description: z.string().max(20000).nullable().optional(),
      logoUrl: z.string().url().nullable().optional(),
      bannerUrl: z.string().url().nullable().optional(),
      shippingPolicy: z.string().max(20000).nullable().optional(),
      returnPolicy: z.string().max(20000).nullable().optional(),
      contactName: z.string().max(255).nullable().optional(),
      contactPhone: z.string().max(64).nullable().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig payload", parsed.error.flatten());
    const [row] = await db.update(vendors)
      .set({ ...parsed.data, updatedAt: new Date() })
      .where(eq(vendors.id, req.session.vendorId!))
      .returning();
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });

  // -----------------------------------------------------------------
  // Task #2873 — Payout-rapporter (PDF + CSV) i leverandør-portalen.
  // Vendor kan KUN laste ned rapporter for sine egne payouts.
  // -----------------------------------------------------------------
  app.get("/api/vendor/payouts/:id/report.pdf", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const rows = await db.select().from(vendorPayouts).where(and(
      eq(vendorPayouts.id, req.params.id),
      eq(vendorPayouts.vendorId, vendorId),
    )).limit(1);
    if (!rows[0]) return bad(res, 404, "Ikke funnet");
    const { getPayoutReportUrl, generatePayoutReport } = await import("../services/marketplace/payout-pdf");
    let url = await getPayoutReportUrl(req.params.id, rows[0].tenantId);
    if (!url) {
      await generatePayoutReport(req.params.id, rows[0].tenantId);
      url = await getPayoutReportUrl(req.params.id, rows[0].tenantId);
    }
    if (!url) return bad(res, 500, "Kunne ikke generere PDF");
    res.json({ url });
  });

  app.get("/api/vendor/payouts/:id/report.csv", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const rows = await db.select().from(vendorPayouts).where(and(
      eq(vendorPayouts.id, req.params.id),
      eq(vendorPayouts.vendorId, vendorId),
    )).limit(1);
    if (!rows[0]) return bad(res, 404, "Ikke funnet");
    const { buildPayoutCsvBuffer } = await import("../services/marketplace/payout-csv");
    const buf = await buildPayoutCsvBuffer(req.params.id, rows[0].tenantId);
    if (!buf) return bad(res, 404, "Ikke funnet");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="payout-${req.params.id}.csv"`);
    res.send(buf);
  });

  app.get("/api/vendor/payouts/:id", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const rows = await db.select().from(vendorPayouts).where(and(
      eq(vendorPayouts.id, req.params.id),
      eq(vendorPayouts.vendorId, vendorId),
    )).limit(1);
    if (!rows[0]) return bad(res, 404, "Ikke funnet");
    const lines = await db.select().from(vendorPayoutLines)
      .where(eq(vendorPayoutLines.payoutId, req.params.id));
    res.json({ payout: rows[0], lines });
  });

  // -----------------------------------------------------------------
  // LAGER — Task #2763. Join vendorens produkter mot stock_per_warehouse
  // pr. SKU og aggreger fri/reservert kvantitet pr. SKU + pr. warehouse.
  // -----------------------------------------------------------------
  app.get("/api/vendor/inventory", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const productRows = await db.select({
      id: products.id,
      name: products.name,
      sku: products.sku,
    }).from(products).where(eq(products.vendorId, vendorId));

    const skus = productRows.map((p) => p.sku).filter(Boolean) as string[];
    const stockRows = skus.length > 0
      ? await db.select({
          sku: stockPerWarehouse.sku,
          warehouseId: stockPerWarehouse.warehouseId,
          warehouseName: warehouses.name,
          quantity: stockPerWarehouse.quantity,
          reserved: stockPerWarehouse.reserved,
        }).from(stockPerWarehouse)
          .leftJoin(warehouses, eq(warehouses.id, stockPerWarehouse.warehouseId))
          .where(inArray(stockPerWarehouse.sku, skus))
      : [];

    const bySku = new Map<string, { totalQty: number; totalReserved: number; perWarehouse: Array<{ warehouseId: string; warehouseName: string | null; quantity: number; reserved: number }> }>();
    for (const r of stockRows) {
      const cur = bySku.get(r.sku) ?? { totalQty: 0, totalReserved: 0, perWarehouse: [] };
      cur.totalQty += r.quantity ?? 0;
      cur.totalReserved += r.reserved ?? 0;
      cur.perWarehouse.push({
        warehouseId: r.warehouseId,
        warehouseName: r.warehouseName,
        quantity: r.quantity ?? 0,
        reserved: r.reserved ?? 0,
      });
      bySku.set(r.sku, cur);
    }

    const items = productRows.map((p) => {
      const s = p.sku ? bySku.get(p.sku) : undefined;
      return {
        productId: p.id,
        name: p.name,
        sku: p.sku,
        totalQuantity: s?.totalQty ?? 0,
        totalReserved: s?.totalReserved ?? 0,
        available: (s?.totalQty ?? 0) - (s?.totalReserved ?? 0),
        warehouses: s?.perWarehouse ?? [],
      };
    });
    res.json({ items });
  });

  // -----------------------------------------------------------------
  // FULFILLMENT — Task #2763. Vendoren ser sine egne pakke-ordrer
  // splittet ut fra felles handlekurv. Kan oppdatere status / tracking.
  // -----------------------------------------------------------------
  app.get("/api/vendor/fulfillment", requireVendor, async (req, res) => {
    const vendorId = req.session.vendorId!;
    const statusParam = typeof req.query.status === "string" ? req.query.status : undefined;
    const status = statusParam && (VENDOR_FULFILLMENT_STATUSES as readonly string[]).includes(statusParam)
      ? (statusParam as VendorFulfillmentStatus)
      : undefined;
    const items = await listFulfillmentForVendor(vendorId, { status, limit: 200 });
    res.json({ items });
  });

  app.get("/api/vendor/fulfillment/:id", requireVendor, async (req, res) => {
    const out = await getFulfillmentWithItems(req.params.id, req.session.vendorId!);
    if (!out) return bad(res, 404, "Ikke funnet");
    res.json(out);
  });

  app.patch("/api/vendor/fulfillment/:id", requireVendor, async (req, res) => {
    const parsed = z.object({
      status: z.enum(VENDOR_FULFILLMENT_STATUSES).optional(),
      carrier: z.string().max(64).nullable().optional(),
      trackingNumber: z.string().max(128).nullable().optional(),
    }).safeParse(req.body);
    if (!parsed.success) return bad(res, 400, "Ugyldig input", parsed.error.flatten());
    const row = await updateFulfillmentStatus(req.params.id, req.session.vendorId!, parsed.data);
    if (!row) return bad(res, 404, "Ikke funnet");
    res.json(row);
  });
}
