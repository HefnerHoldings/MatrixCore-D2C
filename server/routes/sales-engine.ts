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
// Task #1949 — invalider storefront-side prisliste-cache når admin endrer
// lister, linjer eller tildelinger så endringene er synlige umiddelbart.
import { invalidatePriceListResolverCache } from "../services/storefront/price-resolver";
import {
  computeOfferTotals,
  createOfferInputSchema,
  updateOfferInputSchema,
  validateNorwegianOrgNumber,
  defaultOfferExpiry,
  buildOfferPublicUrl,
  offerLineSchema,
  type OfferLine,
} from "../services/sales/offers";
import { issueInvoice } from "../services/billing/invoice-service";
import { sendOfferEmail } from "../services/sales/offer-notifications";
import {
  orders, orderItems, customers, salesOffers, auditLogs,
  insertPriceListSchema, insertPriceListItemSchema, insertPriceListAssignmentSchema,
  updatePriceListItemSchema,
  insertCountryVatRateSchema,
} from "@shared/schema";
import { logger } from "../logger";
import { withCacheInvalidation } from "../services/cache-invalidation";
import { products } from "@shared/schema";
// Task #2410 — Unified pris-resolver bak UNIFIED_PRICING_ENABLED.
import { tryResolveUnifiedPriceForProduct } from "../services/profit-engine/unified-pricing-shim";

const TAG = "SalesEngine";

// Task #1944 — slå opp produktets basePriceOre på slug så
// `lookupPriceListItemPrice` kan bruke `defaultDiscountPct`-fallback
// når listen ikke har en eksplisitt linje for produktet.
async function basePriceForSlug(slug: string | null | undefined): Promise<number | null> {
  if (!slug) return null;
  const [row] = await db.select({ basePriceOre: products.basePriceOre }).from(products).where(eq(products.slug, slug)).limit(1);
  return row?.basePriceOre ?? null;
}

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

// Task #1940 — sentinel-bruker som lagres i `audit_logs.admin_user` når
// public-token-flowen (kunden) trigger en handling. Tabellen har NOT NULL
// på admin_user, så vi kan ikke skrive null. Vi trenger en stabil
// streng som kan filtreres på i etterforskning.
export const PUBLIC_OFFER_AUDIT_USER = "public:offer-token";

/**
 * Task #1940 — sentral audit-logger for salgs-tilbud. Brukes av både
 * admin-route-handlerne og public-token-aksept slik at alle tilbud-
 * lifecycle-hendelser (sent/cancelled/converted) havner i `audit_logs`
 * med samme `entity_type`-streng. Errors swallow'es med en warn-log slik
 * at en feilende audit-skriving aldri blokkerer selve forretnings-
 * handlingen — det er bedre å miste en linje i loggen enn å feile en
 * faktura-utstedelse.
 *
 * @param action  fritekst-handlingsnavn (f.eks. "offer.sent")
 * @param offerId ID-en på sales_offer-raden
 * @param adminId session.userId hvis admin trigger; null for public-token
 * @param meta    valgfri JSON-payload (orderId, invoiceId, …)
 */
/**
 * Task #1945 — sentral audit-logger for prislister/items/assignments.
 * Speiler `logOfferAction` slik at alle CRUD-mutasjoner i prisliste-modulen
 * havner i `audit_logs` med konsistent `entity_type` ("price_list" |
 * "price_list_item" | "price_list_assignment") og handlingsnavn på
 * formen "<entity>.created|updated|deleted". Errors swallow'es med en
 * warn-log så en feilet audit-skriving aldri blokkerer selve mutasjonen.
 */
export async function logPriceListAction(
  action: string,
  entityType: "price_list" | "price_list_item" | "price_list_assignment",
  entityId: string,
  adminId: string | null,
  meta?: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      adminUser: adminId ?? "unknown",
      action,
      entityType,
      entityId,
      details: meta ? (meta as Record<string, unknown>) : null,
    });
  } catch (err) {
    logger.warn(TAG, "Failed to write price-list audit log", {
      action,
      entityType,
      entityId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// Task #1945 — gjenkjenn Postgres unique-violation (23505) på
// price_list_items-unike-indekser. Brukes av POST/PATCH-rutene for å gi
// et tydelig 409 i stedet for en silent crash når samme SKU/slug legges
// to ganger på samme prisliste.
function isPriceListItemUniqueViolation(err: unknown): { field: "sku" | "productSlug" } | null {
  if (!err || typeof err !== "object") return null;
  const e = err as { code?: string; constraint?: string; message?: string; cause?: { code?: string; constraint?: string; message?: string } };
  const code = e.code ?? e.cause?.code;
  if (code !== "23505") return null;
  const constraint = e.constraint ?? e.cause?.constraint ?? "";
  const message = e.message ?? e.cause?.message ?? "";
  if (constraint.includes("price_list_items_list_sku_uq") || /price_list_items_list_sku_uq/.test(message)) {
    return { field: "sku" };
  }
  if (constraint.includes("price_list_items_list_slug_uq") || /price_list_items_list_slug_uq/.test(message)) {
    return { field: "productSlug" };
  }
  return null;
}

export async function logOfferAction(
  action: string,
  offerId: string,
  adminId: string | null,
  meta?: Record<string, unknown>,
): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      adminUser: adminId ?? PUBLIC_OFFER_AUDIT_USER,
      action,
      entityType: "sales_offer",
      entityId: offerId,
      details: meta ? (meta as Record<string, unknown>) : null,
    });
  } catch (err) {
    logger.warn(TAG, "Failed to write offer audit log", {
      action,
      offerId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

// Task #1940 — ensureCustomer-variant for tilbud-konvertering. Tilbud
// har snapshot av kunde-feltene (ikke nødvendigvis et komplett
// manualOrderSchema-payload), så vi kan ikke gjenbruke ensureCustomer()
// over direkte. Returnerer eksisterende customerId hvis offer.customerId
// er satt; ellers slår vi opp på telefon (unique) og oppretter hvis
// nødvendig. Hvis tilbudet mangler både customerId OG telefon
// returnerer vi null — orders.customerId er nullable, så ordren kan
// fortsatt opprettes. Bruker `tx` slik at oppslag/insert på customers
// deltar i samme transaksjon som offer-låsing (ingen race der to
// parallelle konverteringer av samme telefonnummer-løse offer
// dobbeltoppretter en customer).
async function ensureCustomerForOffer(
  tx: typeof db,
  offer: typeof salesOffers.$inferSelect,
): Promise<string> {
  if (offer.customerId) return offer.customerId;
  // Task #1940 — KREVER alltid en customer-rad på konverterte ordre
  // (code-review feedback). Hvis tilbudet mangler både customerId OG
  // telefon, syntetiserer vi en deterministisk placeholder-telefon
  // bundet til offer.id slik at:
  //   1. orders.customerId er ALDRI null fra denne flowen
  //      (gjør downstream-kode — RFM, fraud-engine, kunde-360 —
  //      enklere og hindrer NULL-feller).
  //   2. customers.phone (notnull + unique) holder.
  //   3. Idempotent: gjentatt convert av samme offer treffer den
  //      samme placeholder-raden via UNIQUE(phone).
  // Admin kan rette opp telefonen i etterkant via kunde-CRUD.
  const phone = offer.customerPhone?.trim() || `offer:${offer.id}`;

  const [existing] = await tx.select().from(customers).where(eq(customers.phone, phone));
  if (existing) return existing.id;

  const firstName = offer.customerName.split(" ")[0] || offer.customerName;
  const lastName = offer.customerName.split(" ").slice(1).join(" ") || "";
  const isB2B = !!offer.customerOrgNumber;
  const [created] = await tx.insert(customers).values({
    phone,
    email: offer.customerEmail ?? null,
    firstName,
    lastName,
    customerType: isB2B ? "b2b" : "b2c",
    companyName: offer.customerCompanyName ?? null,
    orgNumber: offer.customerOrgNumber ?? null,
    countryCode: offer.customerCountryCode,
  }).returning();
  return created.id;
}

// Task #1940 — kjernen i convert/accept. Brukes av både admin-flowen
// og public-token-flowen slik at race-håndtering og audit-logging er
// implementert ett sted. Returnerer { orderId, invoiceId, alreadyConverted }
// — caller-en bestemmer status-koden.
//
// Idempotens: vi låser sales_offers-raden med `SELECT ... FOR UPDATE`
// og re-leser `convertedOrderId` etter låsen. Hvis raden allerede er
// konvertert returnerer vi den eksisterende ordren uten å lage en ny.
// Dette dekker race-en der to klienter sender samme aksept-request
// nesten samtidig (den første låser, den andre venter, og når den
// andre får låsen ser den at convertedOrderId allerede er satt).
//
// Faktura-utstedelse skjer UTENFOR transaksjonen fordi `issueInvoice`
// gjør egne db-skrivinger (invoice-nummer-sekvens, pdf-rendring) som
// vi ikke vil rulle tilbake hvis vi senere bestemmer oss for å feile.
// Hvis fakturaen feiler etter at ordren er opprettet beholdes
// convertedOrderId, og en admin kan trigge faktura manuelt fra
// ordre-siden — bedre enn å rulle tilbake hele konverteringen.
async function convertOfferToOrder(
  offerId: string,
  adminId: string | null,
): Promise<{
  orderId: string;
  invoiceId: string | null;
  alreadyConverted: boolean;
}> {
  const txResult = await db.transaction(async (tx) => {
    // Lock raden så ingen annen samtidig convert/accept slipper inn.
    const [locked] = await tx
      .select()
      .from(salesOffers)
      .where(eq(salesOffers.id, offerId))
      .for("update");

    if (!locked) {
      throw new Error("offer_not_found");
    }

    if (locked.convertedOrderId) {
      return {
        orderId: locked.convertedOrderId,
        invoiceId: locked.convertedInvoiceId ?? null,
        alreadyConverted: true,
      };
    }

    if (locked.status === "cancelled" || locked.status === "expired") {
      throw new Error(`offer_locked:${locked.status}`);
    }

    const customerId = await ensureCustomerForOffer(tx, locked);
    const lines = locked.lines as OfferLine[];
    const isB2B = !!locked.customerOrgNumber || locked.vatTreatment === "reverse_charge";
    const kind = isB2B ? "b2b" : "draft";

    // Task #1944 — snapshot priceListId på den konverterte ordren så audit-rapporten kan svare på "hvilken liste ga denne kunden denne prisen?". Selve linjeprisene er allerede låst inn i tilbudet, så vi overstyrer ikke prisene her.
    const priceListSnapshot = await salesStore.resolvePriceListForCustomer({
      customerId: locked.customerId ?? null,
      orgNumber: locked.customerOrgNumber ?? null,
    });

    const [order] = await tx.insert(orders).values({
      tenantId: "matrixcore",
      firstName: locked.customerName.split(" ")[0] || locked.customerName,
      lastName: locked.customerName.split(" ").slice(1).join(" ") || "",
      email: locked.customerEmail ?? "",
      phone: locked.customerPhone ?? "",
      address: locked.customerAddress ?? null,
      zipCode: locked.customerZipCode ?? null,
      city: locked.customerCity ?? null,
      orderValue: locked.totalIncVat,
      currency: locked.currency ?? "NOK",
      status: "pending",
      customerId,
      frontId: locked.frontId ?? null,
      paymentMethod: locked.paymentMethod ?? "invoice",
      paymentStatus: "pending",
      engine: "internal",
      deliveryMethod: "email",
      kind,
      countryCode: locked.customerCountryCode,
      ossScheme: locked.ossScheme ?? null,
      orgNumber: locked.customerOrgNumber ?? null,
      priceListId: priceListSnapshot?.id ?? null,
      salesOfferId: locked.id,
      sourceKind: "manual",
      createdByAdmin: adminId,
      internalNote: locked.internalNotes ?? null,
    }).returning();

    if (lines.length > 0) {
      await tx.insert(orderItems).values(lines.map((l) => ({
        orderId: order.id,
        productId: null,
        productName: l.productName,
        productSlug: l.productSlug ?? null,
        sku: l.sku ?? null,
        quantity: l.qty,
        unitPrice: l.unitPriceExVat, // EKS. mva (øre) — invoice-service legger på mva
      })));
    }

    // Markér akseptert + lagre order-id MENS vi fortsatt holder låsen.
    await tx.update(salesOffers)
      .set({
        status: "accepted",
        acceptedAt: new Date(),
        convertedOrderId: order.id,
        updatedAt: new Date(),
      })
      .where(eq(salesOffers.id, offerId));

    return { orderId: order.id, invoiceId: null as string | null, alreadyConverted: false };
  });

  // Allerede konvertert i en tidligere kjøring — ingen audit/invoice-
  // utstedelse behøves nå.
  if (txResult.alreadyConverted) return txResult;

  // Faktura-utstedelse utenfor tx (egen db-skriving).
  let invoiceId: string | null = null;
  const offer = await salesStore.getSalesOffer(offerId);
  if (offer && offer.paymentMethod === "invoice") {
    try {
      const inv = await issueInvoice(txResult.orderId);
      invoiceId = inv.invoice.id;
      await db.update(salesOffers)
        .set({ convertedInvoiceId: invoiceId, updatedAt: new Date() })
        .where(eq(salesOffers.id, offerId));
    } catch (err) {
      logger.error(TAG, "Convert: invoice issue failed", {
        orderId: txResult.orderId,
        offerId,
        error: String(err),
      });
    }
  }

  await logOfferAction("offer.converted", offerId, adminId, {
    orderId: txResult.orderId,
    invoiceId,
  });

  return { orderId: txResult.orderId, invoiceId, alreadyConverted: false };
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

    // Task #1944 — resolve B2B-prislisten for denne kunden (via customerId
    // eller org.nr) og overstyr linjeprisene før vi regner totaler. Hvis
    // ingen liste matcher kjører vi videre med admin-input (forrige
    // oppførsel). minQty enforces — hvis admin har bestilt færre enn
    // listen krever, faller vi tilbake til admin-input for den linjen.
    // Task #2410 — Konsulter unified-resolveren først per linje (bak
    // UNIFIED_PRICING_ENABLED). channel = b2b når kunde-org er satt eller
    // typen er b2b, ellers b2c. Faller tilbake til legacy ved null.
    const isB2BManual = input.markAsB2B || input.customerType === "b2b" || !!input.orgNumber;
    const priceList = await salesStore.resolvePriceListForCustomer({
      customerId,
      orgNumber: input.orgNumber ?? null,
    });
    let priceListId: string | null = priceList?.id ?? null;
    const newLines: OfferLine[] = [];
    for (const l of input.lines) {
      const basePriceOre = await basePriceForSlug(l.productSlug);
      const unified = await tryResolveUnifiedPriceForProduct({
        productLookup: { slug: l.productSlug ?? null, sku: l.sku ?? null },
        customerId,
        orgNumber: input.orgNumber ?? null,
        quantity: l.qty,
        channel: isB2BManual ? "b2b" : "b2c",
      });
      if (unified) {
        newLines.push({ ...l, unitPriceExVat: unified.unitPriceOre });
        if (!priceListId) priceListId = unified.priceListId;
        continue;
      }
      if (priceList) {
        const lookup = await salesStore.lookupPriceListItemPrice(
          priceList.id,
          { sku: l.sku ?? null, productSlug: l.productSlug ?? null },
          { qty: l.qty, basePriceOre, enforceMinQty: true },
        );
        if (lookup) {
          newLines.push({ ...l, unitPriceExVat: lookup.unitPriceExVat });
          continue;
        }
      }
      newLines.push(l);
    }
    input.lines = newLines;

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
      priceListId,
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

  // Task #1940 — strikt PATCH: kun trygge felter (notes, customer-snapshot,
  // expiresAt, payment*, lines). Body valideres med `updateOfferInputSchema`
  // (`.strict()`), så ukjente felter — inkludert `id`/`token`/
  // `convertedOrderId`/`convertedInvoiceId`/`status` — får valideringsfeil
  // (400) i stedet for å bli skrevet til DB. Hvis caller-en sender
  // `lines`, beregnes totalene på nytt så body-totaler ikke kan brukes
  // for å skrive falske summer.
  app.patch("/api/admin/sales/offers/:id", requireAdmin, asyncHandler(async (req, res) => {
    const offer = await salesStore.getSalesOffer(req.params.id);
    if (!offer) return res.status(404).json({ error: "not_found" });
    if (offer.status === "accepted" || offer.status === "expired") {
      return res.status(409).json({ error: "offer_locked", status: offer.status });
    }
    const parsed = updateOfferInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    const data = parsed.data;
    const updates: Record<string, unknown> = { ...data };
    if (data.lines) {
      const totals = computeOfferTotals(data.lines);
      updates.lines = data.lines as unknown as object;
      updates.subtotalExVat = totals.subtotalExVat;
      updates.vatTotal = totals.vatTotal;
      updates.totalIncVat = totals.totalIncVat;
    }
    if (data.expiresAt !== undefined) {
      updates.expiresAt = data.expiresAt === null ? null : new Date(data.expiresAt as string | Date);
    }
    if (data.customerOrgNumber) {
      const v = validateNorwegianOrgNumber(data.customerOrgNumber);
      if (!v.ok) return res.status(400).json({ error: "invalid_org_number", reason: v.reason });
      updates.customerOrgNumber = v.normalized;
    }
    const updated = await salesStore.updateSalesOffer(req.params.id, updates as never);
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
    await logOfferAction("offer.sent", req.params.id, req.session?.userId ?? null, {
      previousStatus: offer.status,
      emailOk: emailResult.ok,
      emailWarning: warning,
    });
    res.json({ offer: updated, publicUrl: buildOfferPublicUrl(offer.token), warning });
  }));

  app.post("/api/admin/sales/offers/:id/cancel", requireAdmin, asyncHandler(async (req, res) => {
    const existing = await salesStore.getSalesOffer(req.params.id);
    if (!existing) return res.status(404).json({ error: "not_found" });
    const updated = await salesStore.markOfferStatus(req.params.id, "cancelled");
    if (!updated) return res.status(404).json({ error: "not_found" });
    await logOfferAction("offer.cancelled", req.params.id, req.session?.userId ?? null, {
      previousStatus: existing.status,
    });
    res.json({ offer: updated });
  }));

  // Konverter tilbud → ordre (manuell aksept fra admin).
  app.post("/api/admin/sales/offers/:id/convert", requireAdmin, asyncHandler(async (req, res) => {
    const adminId = req.session?.userId ?? null;
    try {
      const result = await convertOfferToOrder(req.params.id, adminId);
      if (result.alreadyConverted) {
        return res.json({
          orderId: result.orderId,
          invoiceId: result.invoiceId,
          alreadyConverted: true,
        });
      }
      res.status(201).json({ orderId: result.orderId, invoiceId: result.invoiceId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "offer_not_found") return res.status(404).json({ error: "not_found" });
      if (msg.startsWith("offer_locked:")) {
        return res.status(409).json({ error: "offer_locked", status: msg.split(":")[1] });
      }
      throw err;
    }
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
    if (offer.expiresAt && offer.expiresAt < new Date() && offer.status !== "accepted") {
      await salesStore.markOfferStatus(offer.id, "expired");
      return res.status(410).json({ error: "expired" });
    }
    try {
      const result = await convertOfferToOrder(offer.id, null);
      if (result.alreadyConverted) {
        return res.json({
          orderId: result.orderId,
          invoiceId: result.invoiceId,
          alreadyAccepted: true,
        });
      }
      res.json({ orderId: result.orderId, invoiceId: result.invoiceId });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "offer_not_found") return res.status(404).json({ error: "not_found" });
      if (msg.startsWith("offer_locked:")) {
        return res.status(409).json({ error: "offer_locked", status: msg.split(":")[1] });
      }
      throw err;
    }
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

  // Task #1944 — alle CRUD-mutasjoner på prislister/items/assignments
  // wrappes i `withCacheInvalidation("price-lists", …)` så storefront-
  // listen og admin-react-query-cachen invalideres samtidig.
  app.post("/api/admin/sales/price-lists", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertPriceListSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const created = await withCacheInvalidation("price-lists", () => salesStore.createPriceList(parsed.data));
    invalidatePriceListResolverCache();
    await logPriceListAction("price_list.created", "price_list", created.id, req.session?.userId ?? null, {
      name: created.name,
      currency: created.currency,
      customerType: created.customerType,
    });
    res.status(201).json({ priceList: created });
  }));

  app.patch("/api/admin/sales/price-lists/:id", requireAdmin, asyncHandler(async (req, res) => {
    const patchSchema = insertPriceListSchema.partial();
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    const updated = await withCacheInvalidation("price-lists", () => salesStore.updatePriceList(req.params.id, parsed.data));
    if (!updated) return res.status(404).json({ error: "not_found" });
    invalidatePriceListResolverCache();
    await logPriceListAction("price_list.updated", "price_list", updated.id, req.session?.userId ?? null, {
      changedFields: Object.keys(parsed.data),
    });
    res.json({ priceList: updated });
  }));

  app.delete("/api/admin/sales/price-lists/:id", requireAdmin, asyncHandler(async (req, res) => {
    const before = await salesStore.getPriceList(req.params.id);
    await withCacheInvalidation("price-lists", () => salesStore.deletePriceList(req.params.id));
    invalidatePriceListResolverCache();
    await logPriceListAction("price_list.deleted", "price_list", req.params.id, req.session?.userId ?? null, {
      name: before?.name ?? null,
    });
    res.status(204).end();
  }));

  // Items
  app.post("/api/admin/sales/price-lists/:id/items", requireAdmin, asyncHandler(async (req, res) => {
    const parsed = insertPriceListItemSchema.safeParse({ ...req.body, priceListId: req.params.id });
    if (!parsed.success) return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    try {
      const created = await withCacheInvalidation("price-lists", () => salesStore.upsertPriceListItem(parsed.data));
      invalidatePriceListResolverCache();
      await logPriceListAction("price_list_item.created", "price_list_item", created.id, req.session?.userId ?? null, {
        priceListId: created.priceListId,
        productName: created.productName,
        sku: created.sku,
        productSlug: created.productSlug,
      });
      return res.status(201).json({ item: created });
    } catch (err) {
      const dup = isPriceListItemUniqueViolation(err);
      if (dup) {
        return res.status(409).json({
          error: "duplicate_item",
          field: dup.field,
          message: dup.field === "sku"
            ? "Denne SKU-en finnes allerede i prislisten."
            : "Denne produkt-slugen finnes allerede i prislisten.",
        });
      }
      throw err;
    }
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
    invalidatePriceListResolverCache();
    res.status(201).json({ ...result, total: rows.length });
  }));

  app.patch("/api/admin/sales/price-list-items/:itemId", requireAdmin, asyncHandler(async (req, res) => {
    // Task #1945 — Zod-allow-list. Avviser `id`, `priceListId`,
    // tidsstempler og enhver annen ukjent nøkkel via `.strict()` så en
    // klient ikke kan flytte en linje til en annen liste eller endre
    // primærnøkkelen via PATCH.
    const parsed = updatePriceListItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "validation_failed", details: parsed.error.flatten() });
    }
    try {
      const updated = await withCacheInvalidation("price-lists", () => salesStore.updatePriceListItem(req.params.itemId, parsed.data));
      if (!updated) return res.status(404).json({ error: "not_found" });
      invalidatePriceListResolverCache();
      await logPriceListAction("price_list_item.updated", "price_list_item", updated.id, req.session?.userId ?? null, {
        priceListId: updated.priceListId,
        changedFields: Object.keys(parsed.data),
      });
      return res.json({ item: updated });
    } catch (err) {
      const dup = isPriceListItemUniqueViolation(err);
      if (dup) {
        return res.status(409).json({
          error: "duplicate_item",
          field: dup.field,
          message: dup.field === "sku"
            ? "Denne SKU-en finnes allerede i prislisten."
            : "Denne produkt-slugen finnes allerede i prislisten.",
        });
      }
      throw err;
    }
  }));

  app.delete("/api/admin/sales/price-list-items/:itemId", requireAdmin, asyncHandler(async (req, res) => {
    const before = await salesStore.getPriceListItem(req.params.itemId);
    await withCacheInvalidation("price-lists", () => salesStore.deletePriceListItem(req.params.itemId));
    invalidatePriceListResolverCache();
    await logPriceListAction("price_list_item.deleted", "price_list_item", req.params.itemId, req.session?.userId ?? null, {
      priceListId: before?.priceListId ?? null,
      productName: before?.productName ?? null,
      sku: before?.sku ?? null,
      productSlug: before?.productSlug ?? null,
    });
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
    const created = await withCacheInvalidation("price-lists", () => salesStore.createPriceListAssignment(parsed.data));
    invalidatePriceListResolverCache();
    await logPriceListAction("price_list_assignment.created", "price_list_assignment", created.id, req.session?.userId ?? null, {
      priceListId: created.priceListId,
      customerId: created.customerId,
      orgNumber: created.orgNumber,
    });
    res.status(201).json({ assignment: created });
  }));

  app.delete("/api/admin/sales/price-list-assignments/:id", requireAdmin, asyncHandler(async (req, res) => {
    const before = await salesStore.getPriceListAssignment(req.params.id);
    await withCacheInvalidation("price-lists", () => salesStore.deletePriceListAssignment(req.params.id));
    invalidatePriceListResolverCache();
    await logPriceListAction("price_list_assignment.deleted", "price_list_assignment", req.params.id, req.session?.userId ?? null, {
      priceListId: before?.priceListId ?? null,
      customerId: before?.customerId ?? null,
      orgNumber: before?.orgNumber ?? null,
    });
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
