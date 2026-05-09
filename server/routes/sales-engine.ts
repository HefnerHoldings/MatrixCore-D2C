// Salgsmotor-API (Task #451). Manuelle ordre, salgs-tilbud (drafts) med
// betalingslenke, B2B-prislister, MVA per land + OSS/IOSS-rapport.
//
// Alle admin-endepunkter krever requireAdmin. Public-endepunkter
// (/api/sales/offers/by-token/...) bruker token i URL.

import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { eq, and, sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { asyncHandler, publicLimiter } from "./shared";
import * as salesStore from "../storage/sales-engine";
import {
  computeOfferTotals,
  createOfferInputSchema,
  validateNorwegianOrgNumber,
  defaultOfferExpiry,
  buildOfferPublicUrl,
  offerLineSchema,
  type OfferLine,
} from "../services/sales/offers";
import { issueInvoice } from "../services/billing/invoice-service";
import { sendOfferEmail } from "../services/sales/offer-notifications";
import {
  orders, orderItems, customers, salesOffers,
  insertPriceListSchema, insertPriceListItemSchema, insertPriceListAssignmentSchema,
  insertCountryVatRateSchema,
} from "@shared/schema";
import { logger } from "../logger";

const TAG = "SalesEngine";

// ------------------------- Manuell ordre -------------------------------

const manualOrderSchema = z.object({
  customerId: z.string().nullable().optional(),
  customerType: z.enum(["b2c", "b2b"]).default("b2c"),
  // Hvis customerId mangler, lag/bruk på telefon — krev disse:
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  email: z.string().email().nullable().optional(),
  phone: z.string().min(3),
  companyName: z.string().nullable().optional(),
  orgNumber: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  zipCode: z.string().nullable().optional(),
  city: z.string().nullable().optional(),
  countryCode: z.string().length(2).default("NO"),
  frontId: z.string().nullable().optional(),
  paymentMethod: z.enum(["invoice", "stripe", "vipps", "klarna", "manual"]).default("invoice"),
  // 14/30/60 (B2B). For B2C settes typisk 14.
  dueDays: z.number().int().min(0).max(180).optional(),
  // Markér som B2B-ordre uavhengig av customerType (brukes for filtrene).
  markAsB2B: z.boolean().default(false),
  internalNote: z.string().nullable().optional(),
  lines: z.array(offerLineSchema).min(1),
  // Hvis true, utsted faktura umiddelbart etter at ordre er opprettet.
  issueInvoiceImmediately: z.boolean().default(false),
});

function parseLineTotals(lines: OfferLine[]): { totalIncVat: number } {
  return { totalIncVat: computeOfferTotals(lines).totalIncVat };
}

async function ensureCustomer(input: z.infer<typeof manualOrderSchema>): Promise<string> {
  if (input.customerId) return input.customerId;
  // Finn på telefon — unique. Opprett hvis ikke finnes.
  const [existing] = await db.select().from(customers).where(eq(customers.phone, input.phone));
  if (existing) {
    // Patche B2B-felter hvis vi har dem og kunden ikke har dem.
    const updates: Record<string, unknown> = {};
    if (input.companyName && !existing.companyName) updates.companyName = input.companyName;
    if (input.orgNumber && !existing.orgNumber) updates.orgNumber = input.orgNumber;
    if (input.customerType === "b2b" && existing.customerType !== "b2b") updates.customerType = "b2b";
    if (input.dueDays && !existing.defaultDueDays) updates.defaultDueDays = input.dueDays;
    if (input.countryCode && !existing.countryCode) updates.countryCode = input.countryCode;
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = new Date();
      await db.update(customers).set(updates).where(eq(customers.id, existing.id));
    }
    return existing.id;
  }
  const [created] = await db.insert(customers).values({
    phone: input.phone,
    email: input.email ?? null,
    firstName: input.firstName,
    lastName: input.lastName,
    customerType: input.customerType,
    companyName: input.companyName ?? null,
    orgNumber: input.orgNumber ?? null,
    defaultDueDays: input.dueDays ?? null,
    countryCode: input.countryCode,
  }).returning();
  return created.id;
}

export function registerSalesEngineRoutes(app: Express): void {
  // ====================================================================
  // POST /api/admin/sales/manual-orders — opprett manuell ordre
  // ====================================================================
  app.post("/api/admin/sales/manual-orders", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const parsed = manualOrderSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const input = parsed.data;

    if (input.orgNumber) {
      const v = validateNorwegianOrgNumber(input.orgNumber);
      if (!v.ok) return res.status(400).json({ error: "invalid_org_number", reason: v.reason });
      input.orgNumber = v.normalized;
    }

    const customerId = await ensureCustomer(input);
    const totals = computeOfferTotals(input.lines);

    // Resolve OSS for landet — snapshot som `ossScheme` på ordre/faktura.
    const vatRes = await salesStore.resolveVatForCountry(input.countryCode);
    const ossScheme = vatRes.ossScheme && vatRes.countryCode !== "NO" ? vatRes.ossScheme : null;
    const isB2B = input.markAsB2B || input.customerType === "b2b";
    const kind = isB2B ? "b2b" : "manual";

    const adminId = req.session?.userId ?? null;

    const [order] = await db.insert(orders).values({
      tenantId: "matrixcore",
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email ?? "",
      phone: input.phone,
      address: input.address ?? null,
      zipCode: input.zipCode ?? null,
      city: input.city ?? null,
      orderValue: totals.totalIncVat,
      currency: "NOK",
      status: "pending",
      customerId,
      frontId: input.frontId ?? null,
      paymentMethod: input.paymentMethod,
      paymentStatus: "pending",
      engine: "internal",
      deliveryMethod: "email",
      kind,
      countryCode: input.countryCode,
      vatRateOverride: vatRes.rate,
      ossScheme,
      orgNumber: input.orgNumber ?? null,
      sourceKind: "manual",
      createdByAdmin: adminId,
      internalNote: input.internalNote ?? null,
    }).returning();

    if (input.lines.length > 0) {
      await db.insert(orderItems).values(input.lines.map((l) => ({
        orderId: order.id,
        productId: null,
        productName: l.productName,
        productSlug: l.productSlug ?? null,
        sku: l.sku ?? null,
        quantity: l.qty,
        // unitPrice i orderItems = pris EKS. mva (øre). invoice-service
        // legger på mva via computeVatBreakdown(items, vatRate). Hadde vi
        // lagret inkl. mva her ville fakturaen dobbel-talt mva. Order-
        // summen `orderValue` over holder fortsatt inkl. mva.
        unitPrice: l.unitPriceExVat,
      })));
    }

    let invoice = null;
    if (input.issueInvoiceImmediately) {
      try {
        invoice = await issueInvoice(order.id);
      } catch (err) {
        logger.error(TAG, "Failed to issue invoice for manual order", { orderId: order.id, error: String(err) });
      }
    }

    res.status(201).json({ order, totals, invoice });
  }));

  // ====================================================================
  // SALES OFFERS (utkast/tilbud)
  // ====================================================================

  app.get("/api/admin/sales/offers", requireAdmin, asyncHandler(async (req: Request, res: Response) => {
    const status = (req.query.status as string | undefined)?.split(",").filter(Boolean);
    const search = req.query.q as string | undefined;
    const limit = parseInt((req.query.limit as string) ?? "50", 10);
    const offset = parseInt((req.query.offset as string) ?? "0", 10);
    const sortByRaw = req.query.sortBy as string | undefined;
    const sortDirRaw = req.query.sortDir as string | undefined;
    const sortBy = sortByRaw === "expiresAt" || sortByRaw === "totalIncVat" || sortByRaw === "createdAt"
      ? sortByRaw
      : "createdAt";
    const sortDir = sortDirRaw === "asc" ? "asc" : "desc";
    const { rows, total } = await salesStore.listSalesOffers({
      status, search, limit, offset, sortBy, sortDir,
    });
    // Map til stabilt frontend-DTO. Beløp er ØRE i DB (integer-felter på sales_offers).
    const offers = rows.map((r) => ({
      id: r.id,
      token: r.token,
      customerName: r.customerName ?? null,
      companyName: r.customerCompanyName ?? null,
      orgNumber: r.customerOrgNumber ?? null,
      email: r.customerEmail ?? null,
      phone: r.customerPhone ?? null,
      subtotalExVatOre: r.subtotalExVat,
      vatTotalOre: r.vatTotal,
      totalIncVatOre: r.totalIncVat,
      currency: r.currency,
      status: r.status,
      kind: r.kind,
      expiresAt: r.expiresAt,
      createdAt: r.createdAt,
      sentAt: r.sentAt,
      viewedAt: r.viewedAt,
      acceptedAt: r.acceptedAt,
      paymentLinkUrl: r.paymentLinkUrl ?? null,
      publicUrl: buildOfferPublicUrl(r.token),
      // Task #1941 — UI skjuler "Til ordre" og viser "Se ordre →" når satt.
      convertedOrderId: r.convertedOrderId ?? null,
    }));
    res.json({ offers, total, limit, offset });
  }));

  app.get("/api/admin/sales/offers/:id", requireAdmin, asyncHandler(async (req, res) => {
    const offer = await salesStore.getSalesOffer(req.params.id);
    if (!offer) return res.status(404).json({ error: "not_found" });
    res.json({ offer, publicUrl: buildOfferPublicUrl(offer.token) });
  }));

  app.post("/api/admin/sales/offers", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = createOfferInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const input = parsed.data;

    if (input.customerOrgNumber) {
      const v = validateNorwegianOrgNumber(input.customerOrgNumber);
      if (!v.ok) return res.status(400).json({ error: "invalid_org_number", reason: v.reason });
      input.customerOrgNumber = v.normalized;
    }

    const totals = computeOfferTotals(input.lines);
    const vatRes = await salesStore.resolveVatForCountry(input.customerCountryCode);
    const offerOss = input.ossScheme ?? (vatRes.ossScheme && vatRes.countryCode !== "NO" ? (vatRes.ossScheme as "oss" | "ioss") : null);
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : defaultOfferExpiry();

    const offer = await salesStore.createSalesOffer({
      customerId: input.customerId ?? null,
      customerName: input.customerName,
      customerEmail: input.customerEmail ?? null,
      customerPhone: input.customerPhone ?? null,
      customerCompanyName: input.customerCompanyName ?? null,
      customerOrgNumber: input.customerOrgNumber ?? null,
      customerAddress: input.customerAddress ?? null,
      customerZipCode: input.customerZipCode ?? null,
      customerCity: input.customerCity ?? null,
      customerCountryCode: input.customerCountryCode,
      frontId: input.frontId ?? null,
      kind: input.kind,
      lines: input.lines as unknown as object,
      subtotalExVat: totals.subtotalExVat,
      vatTotal: totals.vatTotal,
      totalIncVat: totals.totalIncVat,
      currency: "NOK",
      vatTreatment: input.vatTreatment,
      ossScheme: offerOss ?? null,
      paymentMethod: input.paymentMethod,
      paymentTerms: input.paymentTerms,
      paymentLinkUrl: input.paymentLinkUrl ?? null,
      expiresAt,
      notes: input.notes ?? null,
      internalNotes: input.internalNotes ?? null,
      createdBy: req.session?.userId ?? null,
      status: "draft",
    });

    res.status(201).json({ offer, publicUrl: buildOfferPublicUrl(offer.token) });
  }));

  app.patch("/api/admin/sales/offers/:id", requireAdmin, asyncHandler(async (req, res) => {
    const offer = await salesStore.getSalesOffer(req.params.id);
    if (!offer) return res.status(404).json({ error: "not_found" });
    if (offer.status === "accepted" || offer.status === "expired") {
      return res.status(409).json({ error: "offer_locked", status: offer.status });
    }
    const updated = await salesStore.updateSalesOffer(req.params.id, req.body);
    res.json({ offer: updated });
  }));

  app.post("/api/admin/sales/offers/:id/send", requireAdmin, asyncHandler(async (req, res) => {
    const offer = await salesStore.getSalesOffer(req.params.id);
    if (!offer) return res.status(404).json({ error: "not_found" });
    if (offer.status !== "draft" && offer.status !== "viewed") {
      return res.status(409).json({ error: "cannot_send", status: offer.status });
    }
    const updated = await salesStore.markOfferStatus(req.params.id, "sent", { sentAt: new Date() });
    // Task #1939 — send faktisk e-post med public-lenken. Feiler aldri
    // /send-endepunktet; ved manglende e-post returneres warning slik at
    // UI kan vise det. Andre feil logges men status forblir 'sent'.
    const emailResult = await sendOfferEmail(req.params.id);
    const warning = emailResult.ok ? undefined : emailResult.reason;
    res.json({ offer: updated, publicUrl: buildOfferPublicUrl(offer.token), warning });
  }));

  app.post("/api/admin/sales/offers/:id/cancel", requireAdmin, asyncHandler(async (req, res) => {
    const updated = await salesStore.markOfferStatus(req.params.id, "cancelled");
    if (!updated) return res.status(404).json({ error: "not_found" });
    res.json({ offer: updated });
  }));

  // Konverter tilbud → ordre (manuell aksept fra admin).
  app.post("/api/admin/sales/offers/:id/convert", requireAdmin, asyncHandler(async (req, res) => {
    const offer = await salesStore.getSalesOffer(req.params.id);
    if (!offer) return res.status(404).json({ error: "not_found" });
    if (offer.convertedOrderId) {
      return res.json({ offer, orderId: offer.convertedOrderId, alreadyConverted: true });
    }

    const lines = offer.lines as OfferLine[];
    const adminId = req.session?.userId ?? null;
    const isB2B = !!offer.customerOrgNumber || (offer.vatTreatment === "reverse_charge");
    const kind = isB2B ? "b2b" : "draft";

    const [order] = await db.insert(orders).values({
      tenantId: "matrixcore",
      firstName: offer.customerName.split(" ")[0] || offer.customerName,
      lastName: offer.customerName.split(" ").slice(1).join(" ") || "",
      email: offer.customerEmail ?? "",
      phone: offer.customerPhone ?? "",
      address: offer.customerAddress ?? null,
      zipCode: offer.customerZipCode ?? null,
      city: offer.customerCity ?? null,
      orderValue: offer.totalIncVat,
      currency: offer.currency ?? "NOK",
      status: "pending",
      customerId: offer.customerId ?? null,
      frontId: offer.frontId ?? null,
      paymentMethod: offer.paymentMethod ?? "invoice",
      paymentStatus: "pending",
      engine: "internal",
      deliveryMethod: "email",
      kind,
      countryCode: offer.customerCountryCode,
      ossScheme: offer.ossScheme ?? null,
      orgNumber: offer.customerOrgNumber ?? null,
      salesOfferId: offer.id,
      sourceKind: "manual",
      createdByAdmin: adminId,
      internalNote: offer.internalNotes ?? null,
    }).returning();

    if (lines.length > 0) {
      await db.insert(orderItems).values(lines.map((l) => ({
        orderId: order.id,
        productId: null,
        productName: l.productName,
        productSlug: l.productSlug ?? null,
        sku: l.sku ?? null,
        quantity: l.qty,
        unitPrice: l.unitPriceExVat, // EKS. mva (øre) — invoice-service legger på mva
      })));
    }

    let invoiceId: string | null = null;
    if (offer.paymentMethod === "invoice") {
      try {
        const inv = await issueInvoice(order.id);
        invoiceId = inv.invoice.id;
      } catch (err) {
        logger.error(TAG, "Convert: invoice issue failed", { orderId: order.id, error: String(err) });
      }
    }

    await salesStore.markOfferStatus(offer.id, "accepted", {
      acceptedAt: new Date(),
      convertedOrderId: order.id,
      convertedInvoiceId: invoiceId,
    });

    res.status(201).json({ orderId: order.id, invoiceId });
  }));

  // Public — kunde åpner tilbudet via token-URL.
  app.get("/api/sales/offers/by-token/:token", publicLimiter, asyncHandler(async (req, res) => {
    const offer = await salesStore.getSalesOfferByToken(req.params.token);
    if (!offer) return res.status(404).json({ error: "not_found" });
    if (offer.expiresAt && offer.expiresAt < new Date() && offer.status !== "accepted") {
      await salesStore.markOfferStatus(offer.id, "expired");
      return res.status(410).json({ error: "expired" });
    }
    if (offer.status === "sent") {
      await salesStore.markOfferStatus(offer.id, "viewed", { viewedAt: new Date() });
    }
    // Returner et trygt subset (skjul interne notater).
    res.json({
      offer: {
        token: offer.token,
        kind: offer.kind,
        status: offer.status,
        customerName: offer.customerName,
        customerCompanyName: offer.customerCompanyName,
        customerOrgNumber: offer.customerOrgNumber,
        customerCountryCode: offer.customerCountryCode,
        currency: offer.currency,
        lines: offer.lines,
        subtotalExVat: offer.subtotalExVat,
        vatTotal: offer.vatTotal,
        totalIncVat: offer.totalIncVat,
        vatTreatment: offer.vatTreatment,
        ossScheme: offer.ossScheme,
        paymentMethod: offer.paymentMethod,
        paymentTerms: offer.paymentTerms,
        paymentLinkUrl: offer.paymentLinkUrl,
        expiresAt: offer.expiresAt,
        notes: offer.notes,
      },
    });
  }));

  app.post("/api/sales/offers/by-token/:token/accept", publicLimiter, asyncHandler(async (req, res) => {
    const offer = await salesStore.getSalesOfferByToken(req.params.token);
    if (!offer) return res.status(404).json({ error: "not_found" });
    if (offer.status === "accepted") return res.json({ alreadyAccepted: true });
    if (offer.status === "cancelled" || offer.status === "expired") {
      return res.status(409).json({ error: "offer_locked", status: offer.status });
    }
    if (offer.expiresAt && offer.expiresAt < new Date()) {
      await salesStore.markOfferStatus(offer.id, "expired");
      return res.status(410).json({ error: "expired" });
    }

    const lines = offer.lines as OfferLine[];
    const isB2B = !!offer.customerOrgNumber;
    const [order] = await db.insert(orders).values({
      tenantId: "matrixcore",
      firstName: offer.customerName.split(" ")[0] || offer.customerName,
      lastName: offer.customerName.split(" ").slice(1).join(" ") || "",
      email: offer.customerEmail ?? "",
      phone: offer.customerPhone ?? "",
      address: offer.customerAddress ?? null,
      zipCode: offer.customerZipCode ?? null,
      city: offer.customerCity ?? null,
      orderValue: offer.totalIncVat,
      currency: offer.currency ?? "NOK",
      status: "pending",
      customerId: offer.customerId ?? null,
      frontId: offer.frontId ?? null,
      paymentMethod: offer.paymentMethod ?? "invoice",
      paymentStatus: "pending",
      engine: "internal",
      deliveryMethod: "email",
      kind: isB2B ? "b2b" : "draft",
      countryCode: offer.customerCountryCode,
      ossScheme: offer.ossScheme ?? null,
      orgNumber: offer.customerOrgNumber ?? null,
      salesOfferId: offer.id,
      sourceKind: "manual",
    }).returning();

    if (lines.length > 0) {
      await db.insert(orderItems).values(lines.map((l) => ({
        orderId: order.id,
        productId: null,
        productName: l.productName,
        productSlug: l.productSlug ?? null,
        sku: l.sku ?? null,
        quantity: l.qty,
        unitPrice: l.unitPriceExVat, // EKS. mva (øre) — invoice-service legger på mva
      })));
    }

    let invoiceId: string | null = null;
    if (offer.paymentMethod === "invoice") {
      try {
        const inv = await issueInvoice(order.id);
        invoiceId = inv.invoice.id;
      } catch (err) {
        logger.error(TAG, "Public accept: invoice issue failed", { orderId: order.id, error: String(err) });
      }
    }

    await salesStore.markOfferStatus(offer.id, "accepted", {
      acceptedAt: new Date(),
      convertedOrderId: order.id,
      convertedInvoiceId: invoiceId,
    });

    res.json({ orderId: order.id, invoiceId });
  }));

  // ====================================================================
  // PRICE LISTS
  // ====================================================================

  app.get("/api/admin/sales/price-lists", requireAdmin, asyncHandler(async (req, res) => {
    const lists = await salesStore.listPriceLists({
      activeOnly: req.query.active === "true",
    });
    res.json({ priceLists: lists });
  }));

  app.get("/api/admin/sales/price-lists/:id", requireAdmin, asyncHandler(async (req, res) => {
    const pl = await salesStore.getPriceList(req.params.id);
    if (!pl) return res.status(404).json({ error: "not_found" });
    const items = await salesStore.listPriceListItems(req.params.id);
    const assignments = await salesStore.listPriceListAssignments(req.params.id);
    res.json({ priceList: pl, items, assignments });
  }));

  app.post("/api/admin/sales/price-lists", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertPriceListSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const created = await salesStore.createPriceList(parsed.data);
    res.status(201).json({ priceList: created });
  }));

  app.patch("/api/admin/sales/price-lists/:id", requireAdmin, asyncHandler(async (req, res) => {
    const patchSchema = insertPriceListSchema.partial();
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const updated = await salesStore.updatePriceList(req.params.id, parsed.data);
    if (!updated) return res.status(404).json({ error: "not_found" });
    res.json({ priceList: updated });
  }));

  app.delete("/api/admin/sales/price-lists/:id", requireAdmin, asyncHandler(async (req, res) => {
    await salesStore.deletePriceList(req.params.id);
    res.status(204).end();
  }));

  // Items
  app.post("/api/admin/sales/price-lists/:id/items", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertPriceListItemSchema.safeParse({ ...req.body, priceListId: req.params.id });
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const created = await salesStore.upsertPriceListItem(parsed.data);
    res.status(201).json({ item: created });
  }));

  // Task #1943 — bulk-import av prislinjer fra CSV (dry-run + commit).
  app.post("/api/admin/sales/price-lists/:id/items/bulk", requireAdmin, asyncHandler(async (req, res) => {
    const bulkSchema = z.object({
      items: z.array(z.object({
        productName: z.string().min(1),
        productSlug: z.string().nullable().optional(),
        sku: z.string().nullable().optional(),
        unitPriceExVat: z.number().int().nonnegative(),
        minQty: z.number().int().min(1).optional(),
      })).min(1).max(2000),
      dryRun: z.boolean().optional(),
    });
    const parsed = bulkSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const list = await salesStore.getPriceList(req.params.id);
    if (!list) return res.status(404).json({ error: "not_found" });

    const rows = parsed.data.items.map((r) => ({
      productName: r.productName.trim(),
      productSlug: r.productSlug?.trim() || null,
      sku: r.sku?.trim() || null,
      unitPriceExVat: r.unitPriceExVat,
      minQty: r.minQty ?? 1,
    }));

    if (parsed.data.dryRun) {
      // Beregn duplikater uten å skrive.
      const existing = await salesStore.listPriceListItems(req.params.id);
      const seen = new Set<string>();
      for (const e of existing) {
        if (e.productSlug) seen.add(`slug:${e.productSlug.toLowerCase()}`);
        if (e.sku) seen.add(`sku:${e.sku.toLowerCase()}`);
        if (!e.productSlug && !e.sku) seen.add(`name:${e.productName.toLowerCase()}`);
      }
      let inserted = 0; let skipped = 0;
      for (const r of rows) {
        const key = r.productSlug ? `slug:${r.productSlug.toLowerCase()}`
          : r.sku ? `sku:${r.sku.toLowerCase()}`
          : `name:${r.productName.toLowerCase()}`;
        if (seen.has(key)) { skipped++; continue; }
        seen.add(key);
        inserted++;
      }
      return res.json({ dryRun: true, inserted, skipped, total: rows.length });
    }

    const result = await salesStore.bulkInsertPriceListItems(req.params.id, rows);
    res.status(201).json({ ...result, total: rows.length });
  }));

  app.patch("/api/admin/sales/price-list-items/:itemId", requireAdmin, asyncHandler(async (req, res) => {
    const updated = await salesStore.updatePriceListItem(req.params.itemId, req.body);
    if (!updated) return res.status(404).json({ error: "not_found" });
    res.json({ item: updated });
  }));

  app.delete("/api/admin/sales/price-list-items/:itemId", requireAdmin, asyncHandler(async (req, res) => {
    await salesStore.deletePriceListItem(req.params.itemId);
    res.status(204).end();
  }));

  // Assignments
  app.post("/api/admin/sales/price-lists/:id/assignments", requireAdmin, asyncHandler(async (req, res) => {
    const body = { ...req.body, priceListId: req.params.id };
    if (body.orgNumber) {
      const v = validateNorwegianOrgNumber(String(body.orgNumber));
      if (!v.ok) return res.status(400).json({ error: "invalid_org_number", reason: v.reason });
      body.orgNumber = v.normalized;
    }
    const parsed = insertPriceListAssignmentSchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const created = await salesStore.createPriceListAssignment(parsed.data);
    res.status(201).json({ assignment: created });
  }));

  app.delete("/api/admin/sales/price-list-assignments/:id", requireAdmin, asyncHandler(async (req, res) => {
    await salesStore.deletePriceListAssignment(req.params.id);
    res.status(204).end();
  }));

  app.get("/api/admin/sales/resolve-price-list", requireAdmin, asyncHandler(async (req, res) => {
    const customerId = req.query.customerId as string | undefined;
    const orgNumber = req.query.orgNumber as string | undefined;
    const pl = await salesStore.resolvePriceListForCustomer({ customerId, orgNumber });
    if (!pl) return res.json({ priceList: null });
    const items = await salesStore.listPriceListItems(pl.id);
    res.json({ priceList: pl, items });
  }));

  // ====================================================================
  // COUNTRY VAT
  // ====================================================================

  app.get("/api/admin/sales/vat-countries", requireAdmin, asyncHandler(async (req, res) => {
    const rows = await salesStore.listCountryVatRates({
      activeOnly: req.query.active === "true",
    });
    res.json({ countries: rows });
  }));

  app.post("/api/admin/sales/vat-countries", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertCountryVatRateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const row = await salesStore.upsertCountryVatRate(parsed.data);
    res.status(201).json({ country: row });
  }));

  app.patch("/api/admin/sales/vat-countries/:code", requireAdmin, asyncHandler(async (req, res) => {
    // Delvis oppdatering. Vi tillater de samme feltene som insert-skjemaet
    // tar (unntatt PK), men gjør alle felter valgfrie.
    const partial = insertCountryVatRateSchema.partial().safeParse(req.body);
    if (!partial.success) return res.status(400).json({ error: "validation_failed", details: partial.error.flatten() });
    const code = req.params.code.toUpperCase();
    // Hent eksisterende, slå sammen, og upsert.
    const existing = await salesStore.getCountryVatRate(code);
    if (!existing) return res.status(404).json({ error: "not_found" });
    const merged = { ...existing, ...partial.data, countryCode: code };
    const row = await salesStore.upsertCountryVatRate(merged);
    res.json({ country: row });
  }));

  app.delete("/api/admin/sales/vat-countries/:code", requireAdmin, asyncHandler(async (req, res) => {
    await db.execute(sql`DELETE FROM country_vat_rates WHERE country_code = ${req.params.code.toUpperCase()}`);
    res.status(204).end();
  }));

  // ====================================================================
  // OSS-RAPPORT (kvartalsvis)
  // ====================================================================

  app.get("/api/admin/sales/oss-report", requireAdmin, asyncHandler(async (req, res) => {
    const fromStr = req.query.from as string | undefined;
    const toStr = req.query.to as string | undefined;
    const now = new Date();
    const from = fromStr ? new Date(fromStr) : new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
    const to = toStr ? new Date(toStr) : now;
    const rows = await salesStore.buildOssReport({ from, to });

    if (req.query.format === "csv") {
      const header = "country_code,scheme,invoice_count,total_net_nok,total_vat_nok\n";
      const body = rows.map((r) =>
        `${r.countryCode},${r.scheme},${r.invoiceCount},${(r.totalNetOre / 100).toFixed(2)},${(r.totalVatOre / 100).toFixed(2)}`
      ).join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="oss-${from.toISOString().slice(0, 10)}.csv"`);
      return res.send("\uFEFF" + header + body + "\n");
    }
    res.json({ from, to, rows });
  }));

  // ====================================================================
  // CUSTOMER SEARCH (for manuell ordre / tilbud)
  // ====================================================================

  app.get("/api/admin/sales/customers/search", requireAdmin, asyncHandler(async (req, res) => {
    const search = req.query.q as string | undefined;
    const customerType = (req.query.type as string | undefined) === "b2b" ? "b2b" : (req.query.type === "b2c" ? "b2c" : undefined);
    const rows = await salesStore.searchCustomersForSales({ search, customerType, limit: 25 });
    res.json({ customers: rows });
  }));
}
