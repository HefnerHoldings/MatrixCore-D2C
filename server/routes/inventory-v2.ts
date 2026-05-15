// Task #450 — Lager-utvidelser API.
//
// Eksponerer admin-endepunkter for:
//   - Warehouses (lokasjoner)
//   - Lager per warehouse (multi-lokasjon-syn)
//   - Stock transfers (overføringer mellom lokasjoner)
//   - Bundles (kit-produkter)
//   - Purchase orders + receipts (innkjøp + mottak som oppdaterer lager)
//   - Bulk-pris import (Excel/CSV) med diff-preview
//   - Stock adjustments audit logg
//
// Alle endepunkter er bak `requireAdmin`. Skjema-bootstrap skjer via
// `ensureInventoryExtTables()` ved første kall — så denne ruteren er
// trygg å mounte uavhengig av drizzle-push-historikk.

import type { Express, Request, Response } from "express";
import { db } from "../db";
import { sql, eq, desc, and, inArray, gte, lte } from "drizzle-orm";
import multer from "multer";
import * as XLSX from "xlsx";
import {
  validatePOReceiptLines,
  canTransitionPO,
  canTransitionTransfer,
  findInsufficientStock,
  type POStatus,
  type TransferStatus,
} from "../services/inventory-service";
import PDFDocument from "pdfkit";
import { z } from "zod";
import { logAudit } from "../audit";
import { requireAdmin, currentSessionFrontId } from "../auth";
import { logger } from "../logger";
import { ensureInventoryExtTables } from "../services/inventory-ext-ensure";
import {
  buildDemandForecast,
  getLatestDemandForecast,
  computeStockoutRisk,
} from "../services/demand-forecast";
import { invalidateStorefrontProductsCache } from "../storage/storefront";
import { withCacheInvalidation } from "../services/cache-invalidation";
import { InventoryVersionMismatchError } from "../services/inventory-service";
import {
  warehouses,
  stockPerWarehouse,
  stockTransfers,
  stockTransferItems,
  bundles,
  bundleComponents,
  bundleAuditLog,
  BUNDLE_KINDS,
  BUNDLE_DISCOUNT_KINDS,
  purchaseOrders,
  purchaseOrderLines,
  poReceipts,
  stockAdjustments,
  inventoryEvent,
  bulkPriceImports,
  bulkPriceImportDrafts,
  type BulkPriceDiffEntry,
  productInventory,
  fronts,
  suppliers,
  productHsCodes,
  customsEntries,
  inventorySettingsPerSkuWarehouse,
  insertProductHsCodeSchema,
  transportModeSchema,
  TRANSPORT_MODES,
  products,
  forecastAccuracySnapshots,
  inventoryBalancingSuggestions,
} from "@shared/schema";
import { createHash } from "crypto";

const TAG = "InventoryV2";

// ---------------------------------------------------------------------------
// Hjelpere
// ---------------------------------------------------------------------------

function adminUser(req: Request): string {
  const u = (req as Request & { user?: { username?: string; email?: string } }).user;
  return u?.username ?? u?.email ?? "admin";
}

async function withSchema<T>(fn: () => Promise<T>): Promise<T> {
  await ensureInventoryExtTables();
  return fn();
}

function makeReference(prefix: string): string {
  // Lesbar referanse for transfers/PO. Format: PREFIX-YYMMDD-XXXX.
  const d = new Date();
  const yy = d.getFullYear().toString().slice(-2);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const rand = Math.floor(Math.random() * 10000).toString().padStart(4, "0");
  return `${prefix}-${yy}${mm}${dd}-${rand}`;
}

// ---------------------------------------------------------------------------
// Zod-skjema for input-validering
// ---------------------------------------------------------------------------

const warehouseInput = z.object({
  code: z.string().min(1).max(64),
  name: z.string().min(1).max(200),
  type: z.string().optional(),
  address: z.string().nullish(),
  city: z.string().nullish(),
  zipCode: z.string().nullish(),
  country: z.string().nullish(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
  notes: z.string().nullish(),
  // Task #727 — Knytter lager til en spesifikk partner-front. null/undefined
  // = arves til default-fronten (bakoverkompatibelt med lager opprettet før
  // front_id ble innført i Task #717). Tom streng (fra UI-select med
  // "— Default-front —"-option) normaliseres til null FØR validering, ellers
  // ville `min(1)` gitt 400 i tilfeller der vi egentlig vil frigjøre
  // koblingen. Task #737 dekker dette i integrasjonstesten.
  frontId: z.preprocess((v) => (v === "" ? null : v), z.string().min(1).nullish()),
  // Task #1973 — 3PL-flagg + kapasitet (volum/vekt). Brukes i Lokasjoner-
  // tabellen og i kapasitet-varsler ved PO-/transfer-mottak.
  isThreepl: z.boolean().optional(),
  capacityVolumeMl: z.number().int().nonnegative().nullish(),
  capacityWeightG: z.number().int().nonnegative().nullish(),
});

// Slår opp fronten for å validere at frontId faktisk peker på en eksisterende
// rad. Vi gjør dette eksplisitt i tillegg til FK-constraint så feilmeldingen
// blir 400 (klient-feil) istedenfor 500 (DB-feil).
async function assertFrontExistsOrNull(frontId: string | null | undefined): Promise<void> {
  if (frontId === null || frontId === undefined || frontId === "") return;
  const [row] = await db.select({ id: fronts.id }).from(fronts).where(eq(fronts.id, frontId)).limit(1);
  if (!row) {
    throw new z.ZodError([{
      code: "custom",
      path: ["frontId"],
      message: `Front med id '${frontId}' finnes ikke`,
    }]);
  }
}

// Task #736 — Hent settet med warehouse-id-er som tilhører den innloggede
// partner-fronten. Returnerer `null` for super-admin (uten frontId), som
// signaliserer "ingen filtrering — se alt". Returnerer en (potensielt tom)
// liste for partner-admins så de kun ser sine egne lagre.
async function ownedWarehouseIds(req: Request): Promise<string[] | null> {
  const sessionFrontId = currentSessionFrontId(req);
  if (!sessionFrontId) return null;
  const rows = await db.select({ id: warehouses.id })
    .from(warehouses)
    .where(eq(warehouses.frontId, sessionFrontId));
  return rows.map((r) => r.id);
}

// Task #736 — Validerer at en oppgitt warehouseId ligger innenfor partner-
// fronten sitt scope. Returnerer 403 hvis ikke, eller `null` hvis ok / ingen
// scope (super-admin). Brukes på write-endepunktene som mottar warehouseId i
// body (justeringer, transfers) så partner-A ikke kan skrive til partner-B.
async function ensureWarehouseInScope(
  req: Request,
  warehouseId: string | null | undefined,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const sessionFrontId = currentSessionFrontId(req);
  if (!sessionFrontId) return { ok: true };
  if (!warehouseId) {
    // Partner-admin må alltid være eksplisitt om hvilket lager — vi tillater
    // ikke "default-fronten"-fallback for å forhindre at man treffer et
    // lager utenfor egen front via NULL-routing.
    return { ok: false, status: 400, error: "warehouseId er påkrevd for partner-admin" };
  }
  const [row] = await db.select({ frontId: warehouses.frontId })
    .from(warehouses)
    .where(eq(warehouses.id, warehouseId))
    .limit(1);
  if (!row) return { ok: false, status: 404, error: "Lokasjon ikke funnet" };
  if (row.frontId !== sessionFrontId) {
    return { ok: false, status: 403, error: "Lokasjonen tilhører en annen front" };
  }
  return { ok: true };
}

const transferInput = z.object({
  fromWarehouseId: z.string().min(1),
  toWarehouseId: z.string().min(1),
  notes: z.string().nullish(),
  items: z.array(z.object({
    sku: z.string().min(1),
    quantity: z.number().int().positive(),
  })).min(1),
});

const bundleInput = z.object({
  bundleSku: z.string().min(1).max(120),
  name: z.string().min(1).max(200),
  description: z.string().nullish(),
  status: z.enum(["active", "inactive"]).optional(),
  priceOre: z.number().int().nullish(),
  // Task #1974 — Additive felter. Alle valgfrie så eksisterende klienter
  // (Bundles.tsx før B-2) fortsetter å validere uten endring.
  productId: z.string().min(1).nullish(),
  kind: z.enum(BUNDLE_KINDS).optional(),
  validFrom: z.string().datetime().nullish(),
  validTo: z.string().datetime().nullish(),
  discountKind: z.enum(BUNDLE_DISCOUNT_KINDS).nullish(),
  discountValue: z.number().int().nullish(),
  imageUrl: z.string().max(2000).nullish(),
  pickInstructions: z.string().max(2000).nullish(),
  components: z.array(z.object({
    componentSku: z.string().min(1),
    quantity: z.number().int().positive(),
    // Task #1974 — Additive komponent-felter (alle valgfrie).
    productId: z.string().min(1).nullish(),
    isOptional: z.boolean().optional(),
    minQuantity: z.number().int().nonnegative().optional(),
    maxQuantity: z.number().int().positive().optional(),
  })).min(1),
});

// Task #1974 — Sentral audit-skriving. Trygg å bruke fra alle CRUD-rutene;
// feiler stille (logges) for å aldri blokkere selve bundle-mutasjonen.
async function writeBundleAudit(args: {
  bundleId: string;
  bundleSku: string | null;
  action: "create" | "update" | "delete" | "status_toggle";
  actor: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  notes?: string | null;
}): Promise<void> {
  try {
    const before = args.before ?? undefined;
    const after = args.after ?? undefined;
    const changedFields: string[] = [];
    if (before && after) {
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      for (const k of keys) {
        if (JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((after as Record<string, unknown>)[k])) {
          changedFields.push(k);
        }
      }
    }
    await db.insert(bundleAuditLog).values({
      bundleId: args.bundleId,
      bundleSku: args.bundleSku,
      action: args.action,
      actor: args.actor,
      diff: { before, after, changedFields },
      notes: args.notes ?? null,
    });
  } catch (err) {
    logger.warn(TAG, "writeBundleAudit failed", { err: String(err), bundleId: args.bundleId });
  }
}

const purchaseOrderInput = z.object({
  supplierName: z.string().min(1).max(200),
  supplierEmail: z.string().email().nullish().or(z.literal("")),
  supplierContact: z.string().nullish(),
  supplierId: z.string().nullish(),
  warehouseId: z.string().nullish(),
  expectedDelivery: z.string().nullish(), // ISO date
  notes: z.string().nullish(),
  currency: z.string().default("NOK").optional(),
  // Task #1972 — Transport- og toll-felter (alle nullish for legacy-PO).
  transportMode: transportModeSchema.nullish(),
  etd: z.string().nullish(), // ISO date
  eta: z.string().nullish(), // ISO date
  incoterm: z.string().max(8).nullish(),
  customsValueOre: z.number().int().nonnegative().nullish(),
  customsCurrency: z.string().max(3).nullish(),
  lines: z.array(z.object({
    sku: z.string().min(1),
    productName: z.string().min(1),
    quantity: z.number().int().positive(),
    unitPriceOre: z.number().int().nonnegative(),
  })).min(1),
});

const receiptInput = z.object({
  warehouseId: z.string().nullish(),
  notes: z.string().nullish(),
  lines: z.array(z.object({
    lineId: z.string().min(1),
    sku: z.string().min(1),
    quantity: z.number().int().positive(),
  })).min(1),
});

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export function registerInventoryV2Routes(app: Express) {
  // Bootstrap én gang ved oppstart så første request ikke betaler latens.
  ensureInventoryExtTables().catch((err) => {
    logger.error(TAG, "tabell-bootstrap feilet ved oppstart", { err: String(err) });
  });

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

  // -------------------------------------------------------------------------
  // Warehouses
  // -------------------------------------------------------------------------

  app.get("/api/admin/warehouses", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      // Task #736 — Partner-admins (frontId i session) ser kun sine egne
      // lagre. Super-admin (frontId=null) ser alle, slik admin-flaten alltid
      // har gjort.
      // Task #979 — Joiner inn `frontName` (LEFT JOIN på fronts) slik at
      // super-admin kan se på et øyekast hvilken partner-front hvert lager
      // hører til. Partner-admins får også feltet, men det er alltid deres
      // egen front (eller null).
      const sessionFrontId = currentSessionFrontId(req);
      const baseSelect = db.select({
        id: warehouses.id,
        code: warehouses.code,
        name: warehouses.name,
        type: warehouses.type,
        address: warehouses.address,
        city: warehouses.city,
        zipCode: warehouses.zipCode,
        country: warehouses.country,
        isDefault: warehouses.isDefault,
        isActive: warehouses.isActive,
        notes: warehouses.notes,
        frontId: warehouses.frontId,
        createdAt: warehouses.createdAt,
        updatedAt: warehouses.updatedAt,
        frontName: fronts.name,
      })
        .from(warehouses)
        .leftJoin(fronts, eq(fronts.id, warehouses.frontId));
      const rows = sessionFrontId
        ? await baseSelect.where(eq(warehouses.frontId, sessionFrontId))
            .orderBy(desc(warehouses.isDefault), warehouses.name)
        : await baseSelect.orderBy(desc(warehouses.isDefault), warehouses.name);
      res.json({ warehouses: rows });
    } catch (err) {
      logger.error(TAG, "list warehouses failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente lokasjoner" });
    }
  });

  app.post("/api/admin/warehouses", requireAdmin, async (req, res) => {
    try {
      const body = warehouseInput.parse(req.body);
      await ensureInventoryExtTables();
      // Task #736 — Partner-admin kan ikke spoofe `body.frontId` for å lage
      // et lager hos en annen partner. Vi tvinger frontId = session-front
      // når sesjonen er front-bundet.
      const sessionFrontId = currentSessionFrontId(req);
      const effectiveFrontId = sessionFrontId ?? (body.frontId ?? null);
      await assertFrontExistsOrNull(effectiveFrontId);
      // Hvis isDefault=true skal alle andre defaultes til false (én default).
      if (body.isDefault) {
        await db.update(warehouses).set({ isDefault: false });
      }
      const [created] = await db.insert(warehouses).values({
        code: body.code,
        name: body.name,
        type: body.type ?? "internal",
        address: body.address ?? null,
        city: body.city ?? null,
        zipCode: body.zipCode ?? null,
        country: body.country ?? "NO",
        isDefault: body.isDefault ?? false,
        isActive: body.isActive ?? true,
        notes: body.notes ?? null,
        frontId: effectiveFrontId,
        isThreepl: body.isThreepl ?? false,
        capacityVolumeMl: body.capacityVolumeMl ?? null,
        capacityWeightG: body.capacityWeightG ?? null,
      }).returning();
      await logAudit(req, "warehouse.create", "warehouse", created.id, {
        code: created.code,
        name: created.name,
        frontId: created.frontId,
      });
      res.status(201).json(created);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "create warehouse failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke opprette lokasjon" });
    }
  });

  app.patch("/api/admin/warehouses/:id", requireAdmin, async (req, res) => {
    try {
      const partial = warehouseInput.partial().parse(req.body);
      await ensureInventoryExtTables();
      // Task #736 — Partner-admin må eie lageret før de får endre det. Vi
      // returnerer 404 (ikke 403) ved cross-front for å unngå å avsløre at
      // raden eksisterer i en annen front.
      const sessionFrontId = currentSessionFrontId(req);
      const [existing] = await db.select({ frontId: warehouses.frontId })
        .from(warehouses)
        .where(eq(warehouses.id, req.params.id))
        .limit(1);
      if (!existing) {
        res.status(404).json({ error: "Lokasjon ikke funnet" });
        return;
      }
      if (sessionFrontId && existing.frontId !== sessionFrontId) {
        res.status(404).json({ error: "Lokasjon ikke funnet" });
        return;
      }
      // Bare valider front-eksistens hvis frontId faktisk er sendt inn (ikke
      // bare partial). Klienten kan eksplisitt sende `null` for å frigjøre
      // koblingen — det skal fortsatt godtas.
      if (Object.prototype.hasOwnProperty.call(partial, "frontId")) {
        // Partner-admin kan ikke flytte lageret til en annen front via PATCH.
        if (sessionFrontId && partial.frontId && partial.frontId !== sessionFrontId) {
          res.status(403).json({ error: "Kan ikke flytte lager til annen front" });
          return;
        }
        await assertFrontExistsOrNull(partial.frontId ?? null);
      }
      if (partial.isDefault === true) {
        await db.update(warehouses).set({ isDefault: false });
      }
      const updateValues: Partial<typeof warehouses.$inferInsert> & { updatedAt: Date } = {
        ...partial,
        updatedAt: new Date(),
      };
      // Normaliser tomme strenger til null så ON DELETE SET NULL-semantikken
      // fungerer fra UI ("— Default-front —" select option). Partner-admin
      // får ikke fjerne front-tilhørigheten (ville lekket lageret til
      // default-fronten).
      if (Object.prototype.hasOwnProperty.call(partial, "frontId")) {
        if (sessionFrontId) {
          updateValues.frontId = sessionFrontId;
        } else {
          updateValues.frontId = partial.frontId ? partial.frontId : null;
        }
      }
      const [updated] = await db.update(warehouses)
        .set(updateValues)
        .where(eq(warehouses.id, req.params.id))
        .returning();
      if (!updated) {
        res.status(404).json({ error: "Lokasjon ikke funnet" });
        return;
      }
      await logAudit(req, "warehouse.update", "warehouse", updated.id, {
        fields: Object.keys(partial),
      });
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "update warehouse failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke oppdatere lokasjon" });
    }
  });

  // -------------------------------------------------------------------------
  // Lager per warehouse
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Task #1970 — Stykk-forecast per SKU (eventuelt avgrenset til warehouse).
  //
  // Henter siste persisterte forecast hvis den finnes, ellers regner vi
  // on-demand så admin alltid får et svar selv før første scheduler-kjøring.
  // Returnerer P50/P90 i ANTALL ENHETER per dag pluss aggregat-totaler.
  // -------------------------------------------------------------------------
  app.get("/api/admin/inventory/forecast", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const sku = String(req.query.sku ?? "").trim();
      if (!sku) {
        return res.status(400).json({ error: "sku er påkrevd" });
      }
      const warehouseRaw = req.query.warehouseId;
      const warehouseId = typeof warehouseRaw === "string" && warehouseRaw.length > 0
        ? warehouseRaw
        : null;
      const horizonRaw = Number(req.query.horizon ?? 90);
      const horizon = Number.isFinite(horizonRaw)
        ? Math.max(7, Math.min(180, Math.round(horizonRaw)))
        : 90;

      // Front-scope: partner-admins MÅ alltid sende warehouseId og kun
      // mot lagre som tilhører deres front. Global-scope (warehouseId=null)
      // er superadmin-only — ellers ville en partner-admin kunne lese
      // demand-data på tvers av fronts.
      const sessionFrontId = currentSessionFrontId(req);
      if (sessionFrontId) {
        if (!warehouseId) {
          return res.status(400).json({
            error: "warehouseId er påkrevd for partner-admin",
          });
        }
        const wh = await db
          .select({ frontId: warehouses.frontId })
          .from(warehouses)
          .where(eq(warehouses.id, warehouseId))
          .limit(1);
        // Streng eierskaps-sjekk: lageret må ha eksplisitt frontId som
        // matcher session. null-front-lagre (eldre/usatte rader) er
        // implisitt superadmin-only og skal ikke eksponere demand-data
        // til partner-admins.
        if (!wh[0] || wh[0].frontId !== sessionFrontId) {
          return res.status(403).json({ error: "Mangler tilgang til dette lageret" });
        }
      }

      const cached = await getLatestDemandForecast(sku, warehouseId, horizon);
      if (cached) {
        return res.json({ forecast: cached, source: "cache" });
      }
      const fresh = await buildDemandForecast(sku, warehouseId, horizon);
      return res.json({ forecast: fresh, source: "fresh" });
    } catch (err) {
      logger.error(TAG, "forecast endpoint failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne forecast" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1978 — Stockout-risiko + foreslått auto-påfyll basert på prognosen.
  // Kobler `demand_forecasts` mot `product_inventory.stock` +
  // `inventory_settings_per_sku_warehouse.lead_time_days_override` og
  // returnerer "tom om X dager" (P50/P90), status og forslag til antall.
  // -------------------------------------------------------------------------
  app.get("/api/admin/inventory/stockout-risk", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const sku = String(req.query.sku ?? "").trim();
      if (!sku) return res.status(400).json({ error: "sku er påkrevd" });
      const warehouseRaw = req.query.warehouseId;
      const warehouseId = typeof warehouseRaw === "string" && warehouseRaw.length > 0
        ? warehouseRaw
        : null;
      const horizonRaw = Number(req.query.horizon ?? 90);
      const horizon = Number.isFinite(horizonRaw)
        ? Math.max(7, Math.min(180, Math.round(horizonRaw)))
        : 90;

      // Samme front-scope-policy som /forecast: partner-admins MÅ sende
      // warehouseId mot et lager de eier. Globalt scope er superadmin-only.
      const sessionFrontId = currentSessionFrontId(req);
      if (sessionFrontId) {
        if (!warehouseId) {
          return res.status(400).json({
            error: "warehouseId er påkrevd for partner-admin",
          });
        }
        const wh = await db
          .select({ frontId: warehouses.frontId })
          .from(warehouses)
          .where(eq(warehouses.id, warehouseId))
          .limit(1);
        if (!wh[0] || wh[0].frontId !== sessionFrontId) {
          return res.status(403).json({ error: "Mangler tilgang til dette lageret" });
        }
      }

      const risk = await computeStockoutRisk(sku, warehouseId, { horizonDays: horizon });
      return res.json({ risk });
    } catch (err) {
      logger.error(TAG, "stockout-risk endpoint failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne stockout-risiko" });
    }
  });

  app.get("/api/admin/inventory/by-warehouse", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      // Returner matrise: rader = SKU (fra product_inventory), kolonner = warehouses.
      // Stock_per_warehouse kan være tom i nye miljøer; vi bygger matrisen
      // serverside slik at frontend kun trenger å rendere.
      // Task #736 — Begrens kolonner (warehouses) til den innloggede partner-
      // fronten. Allokeringer filtreres deretter til samme sett, slik at
      // lavt-lager-tabellen ikke avslører beholdning på andre partneres
      // lagre.
      const sessionFrontId = currentSessionFrontId(req);
      // Task #979 — Inkluder `frontName` (LEFT JOIN) så Lokasjoner-tabellen
      // i admin kan vise partner-front pr. lager direkte.
      const whBase = db.select({
        id: warehouses.id,
        code: warehouses.code,
        name: warehouses.name,
        type: warehouses.type,
        address: warehouses.address,
        city: warehouses.city,
        zipCode: warehouses.zipCode,
        country: warehouses.country,
        isDefault: warehouses.isDefault,
        isActive: warehouses.isActive,
        notes: warehouses.notes,
        frontId: warehouses.frontId,
        // Task #1973 — 3PL-flagg + kapasitet eksponeres i Lokasjoner-tabellen.
        isThreepl: warehouses.isThreepl,
        capacityVolumeMl: warehouses.capacityVolumeMl,
        capacityWeightG: warehouses.capacityWeightG,
        createdAt: warehouses.createdAt,
        updatedAt: warehouses.updatedAt,
        frontName: fronts.name,
      })
        .from(warehouses)
        .leftJoin(fronts, eq(fronts.id, warehouses.frontId));
      const wh = sessionFrontId
        ? await whBase.where(eq(warehouses.frontId, sessionFrontId))
            .orderBy(desc(warehouses.isDefault), warehouses.name)
        : await whBase.orderBy(desc(warehouses.isDefault), warehouses.name);
      const inv = await db.select({
        sku: productInventory.sku,
        productName: productInventory.productName,
        totalStock: productInventory.stockQuantity,
        priceOre: productInventory.priceOre,
        threshold: productInventory.lowStockThreshold,
      }).from(productInventory).orderBy(productInventory.productName);

      const whIds = wh.map((w) => w.id);
      const allocations = sessionFrontId
        ? (whIds.length > 0
            ? await db.select().from(stockPerWarehouse)
                .where(inArray(stockPerWarehouse.warehouseId, whIds))
            : [])
        : await db.select().from(stockPerWarehouse);
      const allocBy: Record<string, Record<string, { quantity: number; reserved: number }>> = {};
      for (const a of allocations) {
        allocBy[a.sku] ??= {};
        allocBy[a.sku][a.warehouseId] = { quantity: a.quantity, reserved: a.reserved };
      }

      // Task #1973 — In-transit pr. (sku, warehouse) ≤ 30 dager fra åpne PO-er.
      const transitCutoff = new Date(Date.now() + 30 * 86400_000);
      const transitRows = await db.execute<{ sku: string; warehouse_id: string; in_transit: number }>(sql`
        SELECT pol.sku,
               COALESCE(po.warehouse_id, '') AS warehouse_id,
               COALESCE(SUM(pol.quantity - pol.received_quantity), 0)::int AS in_transit
        FROM purchase_order_lines pol
        JOIN purchase_orders po ON po.id = pol.purchase_order_id
        WHERE po.status IN ('sent','partially_received')
          AND COALESCE(po.eta, po.expected_delivery) <= ${transitCutoff}
        GROUP BY pol.sku, po.warehouse_id
      `);
      const transitBy: Record<string, Record<string, number>> = {};
      for (const r of transitRows.rows) {
        const sku = String(r.sku);
        const whId = String(r.warehouse_id || "");
        transitBy[sku] ??= {};
        transitBy[sku][whId] = Number(r.in_transit) || 0;
      }

      // Task #1561 — beriker hver SKU-rad med primær-bilde-URL slik at
      // lager-matrisen kan vise thumbnail. Bruker felles helper (SKU →
      // product_inventory.product_id → product_images) for å unngå N+1.
      const { getPrimaryImageMapBySkus } = await import("../services/product-image-lookup");
      const skuImageMap = await getPrimaryImageMapBySkus(inv.map((r) => r.sku));

      res.json({
        warehouses: wh,
        rows: inv.map((r) => ({
          sku: r.sku,
          productName: r.productName,
          totalStock: r.totalStock,
          priceOre: r.priceOre,
          threshold: r.threshold,
          primaryImageUrl: skuImageMap.get(r.sku) ?? null,
          perWarehouse: wh.map((w) => ({
            warehouseId: w.id,
            warehouseCode: w.code,
            quantity: allocBy[r.sku]?.[w.id]?.quantity ?? 0,
            reserved: allocBy[r.sku]?.[w.id]?.reserved ?? 0,
            // Task #1973 — Ledig nå = quantity − reserved (clamped ≥ 0).
            available: Math.max(0, (allocBy[r.sku]?.[w.id]?.quantity ?? 0) - (allocBy[r.sku]?.[w.id]?.reserved ?? 0)),
            inTransit30d: transitBy[r.sku]?.[w.id] ?? 0,
          })),
        })),
      });
    } catch (err) {
      logger.error(TAG, "by-warehouse failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke bygge lager-matrise" });
    }
  });

  // Manuell justering — logges i stock_adjustments + oppdaterer
  // stock_per_warehouse (og holder product_inventory som sum-speil
  // implicitly via separate justering).
  //
  // Task #1883: Hele justeringen kjører nå i én db.transaction så
  // stock_per_warehouse, product_inventory og audit-loggen aldri
  // havner i ulike tilstander ved crash midt i flyten. `expectedVersion`
  // (valgfri) brukes som optimistic-locking-guard mot
  // product_inventory.version — ved mismatch returnerer vi 409 med
  // error_code=INVENTORY_VERSION_MISMATCH istedenfor å overskrive
  // en parallell endring.
  app.post("/api/admin/inventory/adjustments", requireAdmin, async (req, res) => {
    try {
      const body = z.object({
        warehouseId: z.string().nullish(),
        sku: z.string().min(1),
        delta: z.number().int(),
        reason: z.string().min(1),
        reference: z.string().nullish(),
        notes: z.string().nullish(),
        expectedVersion: z.number().int().nonnegative().optional(),
      }).parse(req.body);
      await ensureInventoryExtTables();
      // Task #736 — Partner-admin kan kun justere lager innenfor egen front.
      const scope = await ensureWarehouseInScope(req, body.warehouseId ?? null);
      if (!scope.ok) {
        res.status(scope.status).json({ error: scope.error });
        return;
      }
      await withCacheInvalidation("inventory", () =>
        db.transaction(async (tx) => {
          await applyStockMovement({
            warehouseId: body.warehouseId ?? null,
            sku: body.sku,
            delta: body.delta,
            reason: body.reason,
            reference: body.reference ?? null,
            notes: body.notes ?? null,
            performedBy: adminUser(req),
            expectedVersion: body.expectedVersion,
          }, tx);
        }),
      );
      await logAudit(req, "inventory.adjustment", "inventory", body.sku, {
        warehouseId: body.warehouseId ?? null,
        delta: body.delta,
        reason: body.reason,
        reference: body.reference ?? null,
      });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof InventoryVersionMismatchError) {
        res.status(409).json({
          error_code: "INVENTORY_VERSION_MISMATCH",
          error: err.message,
          sku: err.sku,
          currentVersion: err.currentVersion,
        });
        return;
      }
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "adjustment failed", { err: String(err) });
      res.status(500).json({ error: "Justering feilet" });
    }
  });

  app.get("/api/admin/inventory/adjustments", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const limit = Math.min(Number(req.query.limit) || 100, 500);
      // Task #736 — Partner-admin ser bare audit-rader for sine egne lagre.
      const owned = await ownedWarehouseIds(req);
      const baseQuery = db.select().from(stockAdjustments);
      let rows: Array<typeof stockAdjustments.$inferSelect>;
      if (owned === null) {
        rows = await baseQuery.orderBy(desc(stockAdjustments.createdAt)).limit(limit);
      } else if (owned.length === 0) {
        rows = [];
      } else {
        rows = await baseQuery
          .where(inArray(stockAdjustments.warehouseId, owned))
          .orderBy(desc(stockAdjustments.createdAt))
          .limit(limit);
      }
      res.json({ adjustments: rows });
    } catch (err) {
      logger.error(TAG, "list adjustments failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente audit-logg" });
    }
  });

  // Task #1886 — Inventory event historikk med før/etter-snapshots.
  // Returnerer rader fra `inventory_event` med filter på SKU + dato-intervall
  // og pagination. Partner-admins ser kun events for egne lagre. Med
  // `before_qty/after_qty/before_version/after_version` lar dette lager-
  // ansvarlig rekonstruere lager-tilstand på et gitt tidspunkt uten å
  // summere alle delta fra start.
  app.get("/api/admin/inventory/events", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const query = z.object({
        sku: z.string().trim().min(1).optional(),
        from: z.string().datetime().optional(),
        to: z.string().datetime().optional(),
        limit: z.coerce.number().int().positive().max(200).optional(),
        offset: z.coerce.number().int().nonnegative().optional(),
      }).parse(req.query);

      const limit = query.limit ?? 50;
      const offset = query.offset ?? 0;

      const owned = await ownedWarehouseIds(req);
      const conds: ReturnType<typeof eq>[] = [];
      if (query.sku) conds.push(eq(inventoryEvent.sku, query.sku));
      if (query.from) conds.push(gte(inventoryEvent.createdAt, new Date(query.from)));
      if (query.to) conds.push(lte(inventoryEvent.createdAt, new Date(query.to)));
      if (owned !== null) {
        if (owned.length === 0) {
          res.json({ events: [], total: 0, limit, offset });
          return;
        }
        conds.push(inArray(inventoryEvent.warehouseId, owned));
      }
      const where = conds.length > 0 ? and(...conds) : undefined;

      const baseSelect = db
        .select({
          id: inventoryEvent.id,
          actor: inventoryEvent.actor,
          sku: inventoryEvent.sku,
          warehouseId: inventoryEvent.warehouseId,
          warehouseCode: warehouses.code,
          warehouseName: warehouses.name,
          delta: inventoryEvent.delta,
          beforeQty: inventoryEvent.beforeQty,
          afterQty: inventoryEvent.afterQty,
          beforeVersion: inventoryEvent.beforeVersion,
          afterVersion: inventoryEvent.afterVersion,
          reason: inventoryEvent.reason,
          reference: inventoryEvent.reference,
          notes: inventoryEvent.notes,
          createdAt: inventoryEvent.createdAt,
        })
        .from(inventoryEvent)
        .leftJoin(warehouses, eq(warehouses.id, inventoryEvent.warehouseId));

      const rows = where
        ? await baseSelect.where(where).orderBy(desc(inventoryEvent.createdAt)).limit(limit).offset(offset)
        : await baseSelect.orderBy(desc(inventoryEvent.createdAt)).limit(limit).offset(offset);

      const baseCount = db.select({ n: sql<number>`count(*)::int` }).from(inventoryEvent);
      const [countRow] = where
        ? await baseCount.where(where)
        : await baseCount;
      const total = Number(countRow?.n ?? 0);

      res.json({ events: rows, total, limit, offset });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "list inventory events failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente lager-historikk" });
    }
  });

  // -------------------------------------------------------------------------
  // Stock transfers
  // -------------------------------------------------------------------------

  app.get("/api/admin/inventory/transfers", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      // Task #736 — Partner-admin ser bare overføringer der BÅDE kilde-
      // og destinasjons-lager tilhører deres front. Kryss-front-overføringer
      // (bare lovlige som super-admin) må aldri lekke til en partner. Vi
      // pusher filteret inn i SQL FØR limit, ellers kunne en travel super-
      // admin-historikk skjule lovlige partner-rader.
      const owned = await ownedWarehouseIds(req);
      let transfers: Array<typeof stockTransfers.$inferSelect>;
      if (owned === null) {
        transfers = await db.select().from(stockTransfers)
          .orderBy(desc(stockTransfers.createdAt)).limit(200);
      } else if (owned.length === 0) {
        transfers = [];
      } else {
        transfers = await db.select().from(stockTransfers)
          .where(and(
            inArray(stockTransfers.fromWarehouseId, owned),
            inArray(stockTransfers.toWarehouseId, owned),
          ))
          .orderBy(desc(stockTransfers.createdAt)).limit(200);
      }
      const ids = transfers.map((t) => t.id);
      const items = ids.length
        ? await db.select().from(stockTransferItems).where(inArray(stockTransferItems.transferId, ids))
        : [];
      const byTransfer: Record<string, typeof items> = {};
      for (const it of items) {
        (byTransfer[it.transferId] ??= []).push(it);
      }
      res.json({
        transfers: transfers.map((t) => ({ ...t, items: byTransfer[t.id] ?? [] })),
      });
    } catch (err) {
      logger.error(TAG, "list transfers failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente overføringer" });
    }
  });

  app.post("/api/admin/inventory/transfers", requireAdmin, async (req, res) => {
    try {
      const body = transferInput.parse(req.body);
      if (body.fromWarehouseId === body.toWarehouseId) {
        res.status(400).json({ error: "Fra- og til-lokasjon må være ulike" });
        return;
      }
      await ensureInventoryExtTables();
      // Task #736 — Partner-admin kan kun overføre mellom lagre i egen front.
      // Vi sjekker begge endepunktene; en cross-front-overføring ville
      // effektivt flyttet lager mellom partnere.
      const fromScope = await ensureWarehouseInScope(req, body.fromWarehouseId);
      if (!fromScope.ok) {
        res.status(fromScope.status).json({ error: fromScope.error });
        return;
      }
      const toScope = await ensureWarehouseInScope(req, body.toWarehouseId);
      if (!toScope.ok) {
        res.status(toScope.status).json({ error: toScope.error });
        return;
      }
      const reference = makeReference("TR");
      const [transfer] = await db.insert(stockTransfers).values({
        reference,
        fromWarehouseId: body.fromWarehouseId,
        toWarehouseId: body.toWarehouseId,
        status: "draft",
        notes: body.notes ?? null,
        createdBy: adminUser(req),
      }).returning();
      const itemsRows = await db.insert(stockTransferItems).values(
        body.items.map((it) => ({
          transferId: transfer.id,
          sku: it.sku,
          quantity: it.quantity,
        })),
      ).returning();
      await logAudit(req, "stock_transfer.create", "stock_transfer", transfer.id, {
        reference: transfer.reference,
        fromWarehouseId: transfer.fromWarehouseId,
        toWarehouseId: transfer.toWarehouseId,
        itemCount: itemsRows.length,
      });
      res.status(201).json({ transfer, items: itemsRows });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "create transfer failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke opprette overføring" });
    }
  });

  // PATCH endrer status. ship → trekker fra "from", receive → legger til "to".
  app.patch("/api/admin/inventory/transfers/:id", requireAdmin, async (req, res) => {
    try {
      const body = z.object({
        action: z.enum(["ship", "receive", "cancel"]),
      }).parse(req.body);
      await ensureInventoryExtTables();
      const [transfer] = await db.select().from(stockTransfers).where(eq(stockTransfers.id, req.params.id)).limit(1);
      if (!transfer) {
        res.status(404).json({ error: "Overføring ikke funnet" });
        return;
      }
      // Task #736 — Partner-admin må eie BÅDE kilde- og destinasjons-lageret
      // for å få endre overføringen. ship/receive flytter faktisk lager, så
      // hvis bare ett endepunkt eies kunne en partner endret en annen front
      // sin beholdning. Returnerer 404 ved cross-front for å unngå
      // eksistens-leak (samme mønster som warehouse-PATCH).
      const owned = await ownedWarehouseIds(req);
      if (owned !== null) {
        const ownedSet = new Set(owned);
        if (!ownedSet.has(transfer.fromWarehouseId) || !ownedSet.has(transfer.toWarehouseId)) {
          res.status(404).json({ error: "Overføring ikke funnet" });
          return;
        }
      }
      const items = await db.select().from(stockTransferItems).where(eq(stockTransferItems.transferId, transfer.id));

      if (!canTransitionTransfer(transfer.status as TransferStatus, body.action)) {
        res.status(409).json({ error: `Kan ikke '${body.action}' overføring med status '${transfer.status}'` });
        return;
      }

      if (body.action === "ship") {
        // Stock-conservation: valider at fra-lokasjon har dekning for *alle*
        // linjer FØR vi gjør noen bevegelse. applyStockMovement bruker
        // GREATEST(0, ...) som ellers ville klampet uten varsel og laget
        // fantom-stock på mottak.
        const availableMap = new Map<string, number>();
        for (const it of items) {
          if (availableMap.has(it.sku)) continue;
          availableMap.set(it.sku, await getAvailableStock(transfer.fromWarehouseId, it.sku));
        }
        const insufficient = findInsufficientStock(items, availableMap);
        if (insufficient.length > 0) {
          res.status(409).json({
            error: "Utilstrekkelig lager på fra-lokasjon",
            insufficient,
          });
          return;
        }
        // Atomisk: alle utgående bevegelser + status-endring i én tx, så
        // partial failure ikke etterlater status og stock i ulike tilstander.
        // Task #1883 — wrappes i withCacheInvalidation slik at storefront-
        // list-cachen bumpes etter commit (ellers ville lager-tall vist
        // gammel verdi i opp til 60s etter en transfer-ship).
        await withCacheInvalidation("inventory", () =>
          db.transaction(async (tx) => {
            for (const it of items) {
              await applyStockMovement({
                warehouseId: transfer.fromWarehouseId,
                sku: it.sku,
                delta: -it.quantity,
                reason: "transfer_out",
                reference: transfer.reference,
                notes: null,
                performedBy: adminUser(req),
              }, tx);
            }
            await tx.update(stockTransfers)
              .set({ status: "in_transit", shippedAt: new Date(), updatedAt: new Date() })
              .where(eq(stockTransfers.id, transfer.id));
          }),
        );
      } else if (body.action === "receive") {
        // Bruk lagrede linje-mengder (det som faktisk ble shipet) — aldri
        // klient-input ved mottak. Atomisk i én tx + cache-invalidering
        // etter commit (samme begrunnelse som ship).
        await withCacheInvalidation("inventory", () =>
          db.transaction(async (tx) => {
            for (const it of items) {
              await applyStockMovement({
                warehouseId: transfer.toWarehouseId,
                sku: it.sku,
                delta: it.quantity,
                reason: "transfer_in",
                reference: transfer.reference,
                notes: null,
                performedBy: adminUser(req),
              }, tx);
              await tx.update(stockTransferItems)
                .set({ receivedQuantity: it.quantity })
                .where(eq(stockTransferItems.id, it.id));
            }
            await tx.update(stockTransfers)
              .set({ status: "received", receivedAt: new Date(), updatedAt: new Date() })
              .where(eq(stockTransfers.id, transfer.id));
          }),
        );
        // Task #1973 — Kapasitets-varsel for til-lokasjon etter mottak.
        let capacityWarning: import("../services/inventory-capacity").CapacityStatus | null = null;
        try {
          const { evaluateWarehouseCapacity } = await import("../services/inventory-capacity");
          const cap = await evaluateWarehouseCapacity(transfer.toWarehouseId);
          if (cap?.overCapacity) capacityWarning = cap;
        } catch (capErr) {
          logger.error(TAG, "capacity check failed (non-blocking)", { warehouseId: transfer.toWarehouseId, err: String(capErr) });
        }
        res.json({ ok: true, capacityWarning });
        return;
      } else {
        // cancel — hvis overføringen er in_transit må vi reversere
        // bevegelsen tilbake til fra-lokasjon for å bevare
        // stock-conservation. canTransitionTransfer har allerede sperret
        // cancel fra received/cancelled. Atomisk i én tx + invalidering.
        await withCacheInvalidation("inventory", () =>
          db.transaction(async (tx) => {
            if (transfer.status === "in_transit") {
              for (const it of items) {
                await applyStockMovement({
                  warehouseId: transfer.fromWarehouseId,
                  sku: it.sku,
                  delta: it.quantity,
                  reason: "transfer_cancel_reverse",
                  reference: transfer.reference,
                  notes: null,
                  performedBy: adminUser(req),
                }, tx);
              }
            }
            await tx.update(stockTransfers)
              .set({ status: "cancelled", updatedAt: new Date() })
              .where(eq(stockTransfers.id, transfer.id));
          }),
        );
      }
      await logAudit(req, `stock_transfer.${body.action}`, "stock_transfer", transfer.id, {
        reference: transfer.reference,
        previousStatus: transfer.status,
      });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "transfer action failed", { err: String(err) });
      res.status(500).json({ error: "Operasjon feilet" });
    }
  });

  // -------------------------------------------------------------------------
  // Bundles
  // -------------------------------------------------------------------------

  app.get("/api/admin/bundles", requireAdmin, async (_req, res) => {
    try {
      await ensureInventoryExtTables();
      const all = await db.select().from(bundles).orderBy(bundles.name);
      const ids = all.map((b) => b.id);
      const components = ids.length
        ? await db.select().from(bundleComponents).where(inArray(bundleComponents.bundleId, ids))
        : [];
      const byBundle: Record<string, typeof components> = {};
      for (const c of components) (byBundle[c.bundleId] ??= []).push(c);
      // Task #1975 — Berik med produktslug fra koblet produkt slik at
      // "Forhåndsvis i butikk"-knappen i admin kan bygge storefront-PDP-URL
      // uten et ekstra rundtur per rad.
      const productIds = Array.from(new Set(all.map((b) => b.productId).filter((x): x is string => !!x)));
      const slugMap = new Map<string, string>();
      if (productIds.length) {
        const rows = await db.select({ id: products.id, slug: products.slug }).from(products).where(inArray(products.id, productIds));
        for (const r of rows) slugMap.set(r.id, r.slug);
      }
      res.json({
        bundles: all.map((b) => ({
          ...b,
          components: byBundle[b.id] ?? [],
          productSlug: b.productId ? (slugMap.get(b.productId) ?? null) : null,
        })),
      });
    } catch (err) {
      logger.error(TAG, "list bundles failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente bundles" });
    }
  });

  app.post("/api/admin/bundles", requireAdmin, async (req, res) => {
    try {
      const body = bundleInput.parse(req.body);
      await ensureInventoryExtTables();
      // Task #1907 — pakker hele opprett-sekvensen i
      // withCacheInvalidation("bundles") så storefront-list-cachen
      // bumpes etter commit. Tidligere lint kjørte per fil og
      // godkjente denne handler-en falskt fordi andre handlere i
      // samme fil bruker helperen.
      const { created, components } = await withCacheInvalidation(
        ["bundles"],
        async () => {
          const [createdBundle] = await db.insert(bundles).values({
            bundleSku: body.bundleSku,
            name: body.name,
            description: body.description ?? null,
            status: body.status ?? "active",
            priceOre: body.priceOre ?? null,
            // Task #1974 — additive felter.
            productId: body.productId ?? null,
            kind: body.kind ?? "static",
            validFrom: body.validFrom ? new Date(body.validFrom) : null,
            validTo: body.validTo ? new Date(body.validTo) : null,
            discountKind: body.discountKind ?? null,
            discountValue: body.discountValue ?? null,
            imageUrl: body.imageUrl ?? null,
            pickInstructions: body.pickInstructions ?? null,
          }).returning();
          // Task #1974 — `bundle_components.product_id` er NOT NULL etter
          // backfill. Hvis klienten ikke sender productId, slå opp via
          // `product_inventory.sku` og resolve automatisk; dette holder
          // den eksisterende admin-API-kontrakten bakover-kompatibel.
          const skusNeedingResolve = body.components.filter((c) => !c.productId).map((c) => c.componentSku);
          const resolvedMap = new Map<string, string>();
          if (skusNeedingResolve.length) {
            const invRows = await db
              .select({ sku: productInventory.sku, productId: productInventory.productId })
              .from(productInventory)
              .where(inArray(productInventory.sku, skusNeedingResolve));
            for (const r of invRows) {
              if (r.productId) resolvedMap.set(r.sku, r.productId);
            }
          }
          const componentRows = body.components.map((c) => {
            const productId = c.productId ?? resolvedMap.get(c.componentSku) ?? null;
            if (!productId) {
              throw new Error(`Mangler productId for komponent-SKU '${c.componentSku}' (ingen match i product_inventory)`);
            }
            return {
              bundleId: createdBundle.id,
              componentSku: c.componentSku,
              quantity: c.quantity,
              productId,
              isOptional: c.isOptional ?? false,
              minQuantity: c.minQuantity ?? 1,
              maxQuantity: c.maxQuantity ?? 1,
            };
          });
          const createdComponents = await db.insert(bundleComponents).values(componentRows).returning();
          return { created: createdBundle, components: createdComponents };
        },
      );
      // Task #1974 — Audit-spor for opprettelse. Skrives utenfor cache-
      // invalidation-wrapperen så en feil i audit ikke ruller tilbake selve
      // bundle-opprettelsen (writeBundleAudit feiler stille internt).
      await writeBundleAudit({
        bundleId: created.id,
        bundleSku: created.bundleSku,
        action: "create",
        actor: adminUser(req),
        after: { ...created, components },
      });
      res.status(201).json({ ...created, components });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "create bundle failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke opprette bundle" });
    }
  });

  app.patch("/api/admin/bundles/:id", requireAdmin, async (req, res) => {
    try {
      const body = bundleInput.partial().parse(req.body);
      await ensureInventoryExtTables();
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (body.name !== undefined) updates.name = body.name;
      if (body.bundleSku !== undefined) updates.bundleSku = body.bundleSku;
      if (body.description !== undefined) updates.description = body.description;
      if (body.status !== undefined) updates.status = body.status;
      if (body.priceOre !== undefined) updates.priceOre = body.priceOre;
      // Task #1907 — pakker oppdatering + komponent-rebuild i
      // withCacheInvalidation("bundles") så storefront-list-cachen
      // bumpes etter commit. Returner både `updated` og en 404-flagg
      // ut av callbacken så vi kan sende riktig HTTP-status uten å
      // hoppe ut av wrapperen midt i.
      // Task #1974 — Additive felter på update.
      if (body.productId !== undefined) updates.productId = body.productId ?? null;
      if (body.kind !== undefined) updates.kind = body.kind;
      if (body.validFrom !== undefined) updates.validFrom = body.validFrom ? new Date(body.validFrom) : null;
      if (body.validTo !== undefined) updates.validTo = body.validTo ? new Date(body.validTo) : null;
      if (body.discountKind !== undefined) updates.discountKind = body.discountKind ?? null;
      if (body.discountValue !== undefined) updates.discountValue = body.discountValue ?? null;
      if (body.imageUrl !== undefined) updates.imageUrl = body.imageUrl ?? null;
      if (body.pickInstructions !== undefined) updates.pickInstructions = body.pickInstructions ?? null;
      // Task #1974 — fang før-state for audit-diff (utenfor wrapperen så
      // en evt. ROLLBACK ikke gjør at vi logger en endring som ikke skjedde).
      const [beforeRow] = await db.select().from(bundles).where(eq(bundles.id, req.params.id)).limit(1);
      const beforeComponents = beforeRow
        ? await db.select().from(bundleComponents).where(eq(bundleComponents.bundleId, beforeRow.id))
        : [];
      const result = await withCacheInvalidation(
        "bundles",
        async () => {
          const [updatedBundle] = await db.update(bundles).set(updates).where(eq(bundles.id, req.params.id)).returning();
          if (!updatedBundle) return { updated: null as typeof updatedBundle | null, components: [] as typeof beforeComponents };
          if (body.components) {
            await db.delete(bundleComponents).where(eq(bundleComponents.bundleId, updatedBundle.id));
            if (body.components.length > 0) {
              // Task #1974 — auto-resolve productId fra product_inventory
              // når klienten ikke sender det (NOT NULL-kolonne).
              const skusNeedingResolve = body.components.filter((c) => !c.productId).map((c) => c.componentSku);
              const resolvedMap = new Map<string, string>();
              if (skusNeedingResolve.length) {
                const invRows = await db
                  .select({ sku: productInventory.sku, productId: productInventory.productId })
                  .from(productInventory)
                  .where(inArray(productInventory.sku, skusNeedingResolve));
                for (const r of invRows) if (r.productId) resolvedMap.set(r.sku, r.productId);
              }
              await db.insert(bundleComponents).values(
                body.components.map((c) => {
                  const productId = c.productId ?? resolvedMap.get(c.componentSku) ?? null;
                  if (!productId) {
                    throw new Error(`Mangler productId for komponent-SKU '${c.componentSku}' (ingen match i product_inventory)`);
                  }
                  return {
                    bundleId: updatedBundle.id,
                    componentSku: c.componentSku,
                    quantity: c.quantity,
                    productId,
                    isOptional: c.isOptional ?? false,
                    minQuantity: c.minQuantity ?? 1,
                    maxQuantity: c.maxQuantity ?? 1,
                  };
                }),
              );
            }
          }
          const afterComponents = await db.select().from(bundleComponents).where(eq(bundleComponents.bundleId, updatedBundle.id));
          return { updated: updatedBundle, components: afterComponents };
        },
      );
      if (!result.updated) {
        res.status(404).json({ error: "Bundle ikke funnet" });
        return;
      }
      // Task #1974 — Audit-spor for oppdatering. Egen status_toggle-action
      // når status er det eneste som ble endret, så B-2-rapporten kan
      // skille manuelle aktiver/deaktiver fra større editeringer.
      const isStatusOnly =
        beforeRow !== undefined
        && body.status !== undefined
        && beforeRow.status !== result.updated.status
        && Object.keys(updates).filter((k) => k !== "status" && k !== "updatedAt").length === 0;
      await writeBundleAudit({
        bundleId: result.updated.id,
        bundleSku: result.updated.bundleSku,
        action: isStatusOnly ? "status_toggle" : "update",
        actor: adminUser(req),
        before: beforeRow ? { ...beforeRow, components: beforeComponents } : null,
        after: { ...result.updated, components: result.components },
      });
      res.json(result.updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "update bundle failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke oppdatere bundle" });
    }
  });

  // Task #1975 — Dupliser-handling fra tabellen. Lager en kopi med
  // "(kopi)" i navn og "-COPY" + tidsstempel i SKU så unik-constraint
  // holder. Komponenter kopieres en-til-en. Status defaultes til
  // "inactive" så admin må aktivt aktivere kopien.
  app.post("/api/admin/bundles/:id/duplicate", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const [src] = await db.select().from(bundles).where(eq(bundles.id, req.params.id)).limit(1);
      if (!src) {
        res.status(404).json({ error: "Bundle ikke funnet" });
        return;
      }
      const srcComponents = await db.select().from(bundleComponents).where(eq(bundleComponents.bundleId, src.id));
      const stamp = Date.now().toString(36).toUpperCase();
      const newSku = `${src.bundleSku}-COPY-${stamp}`;
      const result = await withCacheInvalidation(["bundles"], async () => {
        const [created] = await db.insert(bundles).values({
          bundleSku: newSku,
          name: `${src.name} (kopi)`,
          description: src.description,
          status: "inactive",
          priceOre: src.priceOre,
          productId: src.productId,
          kind: src.kind,
          validFrom: src.validFrom,
          validTo: src.validTo,
          discountKind: src.discountKind,
          discountValue: src.discountValue,
          imageUrl: src.imageUrl,
          pickInstructions: src.pickInstructions,
        }).returning();
        let createdComponents: typeof srcComponents = [];
        if (srcComponents.length) {
          createdComponents = await db.insert(bundleComponents).values(
            srcComponents.map((c) => ({
              bundleId: created.id,
              componentSku: c.componentSku,
              quantity: c.quantity,
              productId: c.productId,
              isOptional: c.isOptional,
              minQuantity: c.minQuantity,
              maxQuantity: c.maxQuantity,
            })),
          ).returning();
        }
        return { created, components: createdComponents };
      });
      await writeBundleAudit({
        bundleId: result.created.id,
        bundleSku: result.created.bundleSku,
        action: "create",
        actor: adminUser(req),
        after: { ...result.created, components: result.components },
        notes: `duplicated from ${src.bundleSku}`,
      });
      res.status(201).json({ ...result.created, components: result.components });
    } catch (err) {
      logger.error(TAG, "duplicate bundle failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke duplisere bundle" });
    }
  });

  // Task #1974 — DELETE for bundles. Kaskade-sletter komponentene via FK,
  // og logger en `delete`-audit-rad med før-state intakt så vi kan
  // gjenskape bundlen i admin-historikken om noen sletter ved feil.
  app.delete("/api/admin/bundles/:id", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const [beforeRow] = await db.select().from(bundles).where(eq(bundles.id, req.params.id)).limit(1);
      if (!beforeRow) {
        res.status(404).json({ error: "Bundle ikke funnet" });
        return;
      }
      const beforeComponents = await db.select().from(bundleComponents).where(eq(bundleComponents.bundleId, beforeRow.id));
      await withCacheInvalidation(["bundles"], async () => {
        await db.delete(bundles).where(eq(bundles.id, beforeRow.id));
      });
      await writeBundleAudit({
        bundleId: beforeRow.id,
        bundleSku: beforeRow.bundleSku,
        action: "delete",
        actor: adminUser(req),
        before: { ...beforeRow, components: beforeComponents },
        after: null,
      });
      res.status(204).end();
    } catch (err) {
      logger.error(TAG, "DELETE /api/admin/bundles/:id feilet", { err: String(err) });
      res.status(500).json({ error: "internal_error" });
    }
  });

  // Task #938 — klikk-fordeling per komponent for én bundle, siste 30 dager.
  // Komponentene (også de uten klikk) returneres så UI kan rendre side-om-side.
  app.get("/api/admin/bundles/:id/component-clicks", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const [bundle] = await db.select().from(bundles).where(eq(bundles.id, req.params.id)).limit(1);
      if (!bundle) {
        res.status(404).json({ error: "Bundle ikke funnet" });
        return;
      }
      // Task #1975 — Periodevelger fra UI: 7/30/90 dager. Andre verdier
      // klampes til 1..365 dager så vi ikke trenger en egen whitelist.
      const daysRaw = Number(req.query.days ?? 30);
      const days = Number.isFinite(daysRaw) ? Math.max(1, Math.min(365, Math.round(daysRaw))) : 30;
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const components = await db.select().from(bundleComponents).where(eq(bundleComponents.bundleId, bundle.id));
      const counts = await db.execute<{ component_sku: string; clicks: string }>(sql`
        SELECT component_sku, COUNT(*)::text AS clicks
        FROM bundle_component_clicks
        WHERE bundle_id = ${bundle.id} AND created_at >= ${since}
        GROUP BY component_sku
      `);
      const totalRow = await db.execute<{ clicks: string }>(sql`
        SELECT COUNT(*)::text AS clicks
        FROM bundle_component_clicks
        WHERE bundle_id = ${bundle.id} AND created_at >= ${since}
      `);
      const bySku = new Map<string, number>();
      for (const row of counts.rows ?? []) {
        bySku.set(row.component_sku, Number(row.clicks) || 0);
      }
      // Inkluder også klikk for SKU-er som ikke (lenger) er definert i bundle
      // — vi viser dem som "ukjent komponent" så ingen data går tapt.
      const knownSkus = new Set(components.map((c) => c.componentSku));
      const orphanRows: { componentSku: string; quantity: number; clicks: number; orphan: boolean }[] = [];
      for (const [sku, clicks] of bySku) {
        if (!knownSkus.has(sku)) orphanRows.push({ componentSku: sku, quantity: 0, clicks, orphan: true });
      }
      res.json({
        bundleId: bundle.id,
        bundleSku: bundle.bundleSku,
        windowDays: days,
        since: since.toISOString(),
        totalClicks: Number(totalRow.rows?.[0]?.clicks ?? "0") || 0,
        components: [
          ...components.map((c) => ({
            componentSku: c.componentSku,
            quantity: c.quantity,
            clicks: bySku.get(c.componentSku) ?? 0,
            orphan: false,
          })),
          ...orphanRows,
        ],
      });
    } catch (err) {
      logger.error(TAG, "bundle component-clicks failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente klikk" });
    }
  });

  // Task #1976 — Audit-historikk pr. bundle (drawer i Bundles.tsx).
  app.get("/api/admin/bundles/:id/audit", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
      const rows = await db.execute<{
        id: string;
        bundle_id: string;
        bundle_sku: string | null;
        action: string;
        actor: string | null;
        diff: unknown;
        notes: string | null;
        created_at: string;
      }>(sql`
        SELECT id, bundle_id, bundle_sku, action, actor, diff, notes, created_at
        FROM bundle_audit_log
        WHERE bundle_id = ${req.params.id}
        ORDER BY created_at DESC
        LIMIT ${limit}
      `);
      res.json({ entries: rows.rows ?? [] });
    } catch (err) {
      logger.error(TAG, "bundle audit fetch failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente audit-logg" });
    }
  });

  // Task #1976 — Kannibaliserings-rapport (bundle vs. enkeltkomponent-salg).
  app.get("/api/admin/bundles/insights/cannibalization", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
      const sessionFrontId = currentSessionFrontId(req);
      const requestedFront = typeof req.query.frontId === "string" && req.query.frontId
        ? req.query.frontId
        : null;
      // Front-scoped admin må holde seg innenfor egen front; super-admin
      // kan be om en spesifikk front eller la stå tom for "alle fronter".
      const frontId = sessionFrontId ?? requestedFront;
      const { getCannibalizationReport } = await import("../services/bundle-insights");
      const report = await getCannibalizationReport(days, frontId);
      res.json(report);
    } catch (err) {
      logger.error(TAG, "bundle cannibalization failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente rapport" });
    }
  });

  // Task #1976 — Funnel pr. bundle: klikk → cart → kjøp via session_id.
  app.get("/api/admin/bundles/:id/funnel", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
      const { getBundleFunnel } = await import("../services/bundle-insights");
      const report = await getBundleFunnel(req.params.id, days);
      if (!report) {
        res.status(404).json({ error: "Bundle ikke funnet" });
        return;
      }
      res.json(report);
    } catch (err) {
      logger.error(TAG, "bundle funnel failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente funnel" });
    }
  });

  // -------------------------------------------------------------------------
  // Purchase orders
  // -------------------------------------------------------------------------

  app.get("/api/admin/purchase-orders", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      // Task #1558 — Joiner inn front-info via warehouses → fronts slik at
      // super-admin ser hvilken partner-front hver PO tilhører direkte i
      // listen. Partner-admins (sessionFrontId satt) ser kun PO på sine egne
      // lagre — i tråd med scope-logikken på øvrige inventory-endepunkter.
      const sessionFrontId = currentSessionFrontId(req);
      const baseSelect = db.select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        supplierName: purchaseOrders.supplierName,
        supplierEmail: purchaseOrders.supplierEmail,
        supplierContact: purchaseOrders.supplierContact,
        warehouseId: purchaseOrders.warehouseId,
        status: purchaseOrders.status,
        expectedDelivery: purchaseOrders.expectedDelivery,
        sentAt: purchaseOrders.sentAt,
        closedAt: purchaseOrders.closedAt,
        totalOre: purchaseOrders.totalOre,
        currency: purchaseOrders.currency,
        notes: purchaseOrders.notes,
        createdBy: purchaseOrders.createdBy,
        createdAt: purchaseOrders.createdAt,
        updatedAt: purchaseOrders.updatedAt,
        frontId: warehouses.frontId,
        frontName: fronts.name,
      })
        .from(purchaseOrders)
        .leftJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
        .leftJoin(fronts, eq(fronts.id, warehouses.frontId));
      const orders = sessionFrontId
        ? await baseSelect.where(eq(warehouses.frontId, sessionFrontId))
            .orderBy(desc(purchaseOrders.createdAt))
            .limit(200)
        : await baseSelect.orderBy(desc(purchaseOrders.createdAt)).limit(200);
      const ids = orders.map((o) => o.id);
      const lines = ids.length
        ? await db.select().from(purchaseOrderLines).where(inArray(purchaseOrderLines.purchaseOrderId, ids))
        : [];
      const receipts = ids.length
        ? await db.select().from(poReceipts).where(inArray(poReceipts.purchaseOrderId, ids))
        : [];
      // Task #1561 — beriker PO-linjer med primær-bilde-URL via SKU-oppslag
      // slik at "motta innkjøpsordre"-skjemaet kan vise thumbnail per linje.
      const { getPrimaryImageMapBySkus } = await import("../services/product-image-lookup");
      const poImageMap = await getPrimaryImageMapBySkus(lines.map((l) => l.sku));

      const linesBy: Record<string, Array<typeof lines[number] & { primaryImageUrl: string | null }>> = {};
      for (const l of lines) {
        (linesBy[l.purchaseOrderId] ??= []).push({ ...l, primaryImageUrl: poImageMap.get(l.sku) ?? null });
      }
      const receiptsBy: Record<string, typeof receipts> = {};
      for (const r of receipts) (receiptsBy[r.purchaseOrderId] ??= []).push(r);
      res.json({
        purchaseOrders: orders.map((o) => ({
          ...o,
          lines: linesBy[o.id] ?? [],
          receipts: receiptsBy[o.id] ?? [],
        })),
      });
    } catch (err) {
      logger.error(TAG, "list PO failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente innkjøpsordrer" });
    }
  });

  app.post("/api/admin/purchase-orders", requireAdmin, async (req, res) => {
    try {
      const body = purchaseOrderInput.parse(req.body);
      await ensureInventoryExtTables();
      const totalOre = body.lines.reduce((sum, l) => sum + l.quantity * l.unitPriceOre, 0);
      const poNumber = makeReference("PO");
      const [created] = await db.insert(purchaseOrders).values({
        poNumber,
        supplierName: body.supplierName,
        supplierEmail: body.supplierEmail || null,
        supplierContact: body.supplierContact ?? null,
        supplierId: body.supplierId ?? null,
        warehouseId: body.warehouseId ?? null,
        status: "draft",
        // Task #1972 — transport- og toll-felter.
        transportMode: body.transportMode ?? null,
        etd: body.etd ? new Date(body.etd) : null,
        eta: body.eta ? new Date(body.eta) : null,
        incoterm: body.incoterm ?? null,
        customsValueOre: body.customsValueOre ?? null,
        customsCurrency: body.customsCurrency ?? null,
        expectedDelivery: body.expectedDelivery ? new Date(body.expectedDelivery) : null,
        totalOre,
        currency: body.currency ?? "NOK",
        notes: body.notes ?? null,
        createdBy: adminUser(req),
      }).returning();
      const lines = await db.insert(purchaseOrderLines).values(
        body.lines.map((l) => ({
          purchaseOrderId: created.id,
          sku: l.sku,
          productName: l.productName,
          quantity: l.quantity,
          unitPriceOre: l.unitPriceOre,
        })),
      ).returning();
      await logAudit(req, "purchase_order.create", "purchase_order", created.id, {
        poNumber: created.poNumber,
        supplierName: created.supplierName,
        warehouseId: created.warehouseId,
        totalOre: created.totalOre,
        lineCount: lines.length,
      });
      res.status(201).json({ ...created, lines });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "create PO failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke opprette innkjøpsordre" });
    }
  });

  app.patch("/api/admin/purchase-orders/:id", requireAdmin, async (req, res) => {
    try {
      const body = z.object({
        action: z.enum(["send", "cancel"]).optional(),
        notes: z.string().nullish(),
      }).parse(req.body);
      await ensureInventoryExtTables();
      // Hent eksisterende PO først for å validere lifecycle-overganger.
      const [existing] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id)).limit(1);
      if (!existing) {
        res.status(404).json({ error: "Innkjøpsordre ikke funnet" });
        return;
      }
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (body.notes !== undefined) updates.notes = body.notes;
      if (body.action) {
        if (!canTransitionPO(existing.status as POStatus, body.action)) {
          res.status(409).json({ error: `Kan ikke '${body.action}' PO med status '${existing.status}'` });
          return;
        }
        if (body.action === "send") {
          updates.status = "sent";
          updates.sentAt = new Date();
        } else if (body.action === "cancel") {
          updates.status = "cancelled";
          updates.closedAt = new Date();
        }
      }
      const [updated] = await db.update(purchaseOrders).set(updates).where(eq(purchaseOrders.id, req.params.id)).returning();
      if (!updated) {
        res.status(404).json({ error: "Innkjøpsordre ikke funnet" });
        return;
      }
      await logAudit(req, body.action ? `purchase_order.${body.action}` : "purchase_order.update", "purchase_order", updated.id, {
        poNumber: updated.poNumber,
        previousStatus: existing.status,
        nextStatus: updated.status,
        notesChanged: body.notes !== undefined,
      });
      res.json(updated);
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "update PO failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke oppdatere innkjøpsordre" });
    }
  });

  // PDF for PO — sendt til leverandør.
  app.get("/api/admin/purchase-orders/:id/pdf", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id)).limit(1);
      if (!po) {
        res.status(404).json({ error: "Ikke funnet" });
        return;
      }
      const lines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, po.id));

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${po.poNumber}.pdf"`);

      const doc = new PDFDocument({ size: "A4", margin: 50 });
      doc.pipe(res);
      doc.fontSize(20).text("Innkjøpsordre", { align: "left" });
      doc.moveDown();
      doc.fontSize(12).text(`PO-nr: ${po.poNumber}`);
      doc.text(`Leverandør: ${po.supplierName}`);
      if (po.supplierEmail) doc.text(`E-post: ${po.supplierEmail}`);
      if (po.expectedDelivery) doc.text(`Forventet levering: ${new Date(po.expectedDelivery).toLocaleDateString("nb-NO")}`);
      doc.text(`Status: ${po.status}`);
      doc.moveDown();

      doc.fontSize(11).text("Linjer:", { underline: true });
      doc.moveDown(0.5);
      for (const l of lines) {
        const sumOre = l.quantity * l.unitPriceOre;
        doc.text(`${l.sku}  —  ${l.productName}`);
        doc.text(`  Antall: ${l.quantity}   Pris/stk: ${(l.unitPriceOre / 100).toFixed(2)} kr   Sum: ${(sumOre / 100).toFixed(2)} kr`);
        doc.moveDown(0.3);
      }
      doc.moveDown();
      doc.fontSize(13).text(`Totalt: ${(po.totalOre / 100).toFixed(2)} ${po.currency}`, { align: "right" });
      if (po.notes) {
        doc.moveDown();
        doc.fontSize(10).text(`Notater: ${po.notes}`);
      }
      doc.end();
    } catch (err) {
      logger.error(TAG, "PDF generation failed", { err: String(err) });
      if (!res.headersSent) res.status(500).json({ error: "PDF feilet" });
    }
  });

  // Mottak — oppdaterer received_quantity, lagrer receipt-rad og kjører
  // applyStockMovement med reason='po_receipt' for hver linje.
  app.post("/api/admin/purchase-orders/:id/receipts", requireAdmin, async (req, res) => {
    try {
      const body = receiptInput.parse(req.body);
      await ensureInventoryExtTables();
      const [po] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, req.params.id)).limit(1);
      if (!po) {
        res.status(404).json({ error: "Ikke funnet" });
        return;
      }
      if (!canTransitionPO(po.status as POStatus, "receive")) {
        res.status(409).json({ error: `Kan ikke motta på PO med status '${po.status}'` });
        return;
      }
      const targetWarehouse = body.warehouseId ?? po.warehouseId ?? null;

      // Last alle linjer fra DB og bygg en betrodd map. validatePOReceiptLines
      // avviser hvis lineId ikke tilhører denne PO-en, hvis sku ikke matcher,
      // eller hvis mengden overstiger (quantity − receivedQuantity).
      const dbLines = await db.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, po.id));
      const validation = validatePOReceiptLines(dbLines, body.lines);
      if (!validation.ok) {
        res.status(400).json({ error: `Mottak avvist: ${validation.reason}` });
        return;
      }
      const nonZero = validation.lines.filter((v) => v.quantity > 0);
      if (nonZero.length === 0) {
        res.status(400).json({ error: "Ingen linjer med positiv mengde å motta" });
        return;
      }

      // Atomisk: receipt + linje-oppdateringer + stock-bevegelser + status
      // i én tx, så et midt-i-løpet-feil ikke etterlater receivedQuantity
      // ute av sync med stock_per_warehouse. Task #1883 — wrappes i
      // withCacheInvalidation så storefront-list-cachen bumpes etter
      // commit (PO-mottak øker lager → må reflekteres på fronten).
      const { receipt, newStatus } = await withCacheInvalidation("inventory", () =>
        db.transaction(async (tx) => {
        const [created] = await tx.insert(poReceipts).values({
          purchaseOrderId: po.id,
          receivedBy: adminUser(req),
          warehouseId: targetWarehouse,
          notes: body.notes ?? null,
          lines: nonZero,
        }).returning();

        for (const l of nonZero) {
          await tx.update(purchaseOrderLines)
            .set({ receivedQuantity: sql`${purchaseOrderLines.receivedQuantity} + ${l.quantity}` })
            .where(eq(purchaseOrderLines.id, l.lineId));
          await applyStockMovement({
            warehouseId: targetWarehouse,
            sku: l.sku,
            delta: l.quantity,
            reason: "po_receipt",
            reference: po.poNumber,
            notes: null,
            performedBy: adminUser(req),
          }, tx);
        }

        // Sjekk om alle linjer fullt mottatt → status='received', ellers
        // 'partially_received'. Les fra tx så vi ser de nye verdiene.
        const allLines = await tx.select().from(purchaseOrderLines).where(eq(purchaseOrderLines.purchaseOrderId, po.id));
        const fullyReceived = allLines.every((l) => l.receivedQuantity >= l.quantity);
        const partiallyReceived = allLines.some((l) => l.receivedQuantity > 0);
        const next = fullyReceived ? "received" : partiallyReceived ? "partially_received" : po.status;
        await tx.update(purchaseOrders).set({
          status: next,
          closedAt: fullyReceived ? new Date() : po.closedAt,
          updatedAt: new Date(),
        }).where(eq(purchaseOrders.id, po.id));

        return { receipt: created, newStatus: next };
      }),
      );

      // Task #1972 — Toll-/MVA-bilag for ikke-EØS-mottak. Beste-innsats —
      // feil her etterlater receipt + lager intakt; admin kan re-poste senere.
      let customs: { posted: boolean; reason?: string; voucherNumber?: string; dutyOre?: number; vatOre?: number } | undefined;
      try {
        const { postCustomsEntryForReceipt } = await import("../services/customs-calc");
        const [poFresh] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, po.id)).limit(1);
        if (poFresh) {
          customs = await postCustomsEntryForReceipt({
            po: poFresh,
            receipt,
            receiptLines: nonZero,
          });
        }
      } catch (customsErr) {
        logger.error(TAG, "customs posting failed (non-blocking)", {
          poId: po.id, receiptId: receipt.id, err: String(customsErr),
        });
      }

      // Task #1973 — Kapasitets-varsel: hvis mottaket dyttet lokasjonen
      // over registrert vekt-kapasitet, returnér capacityWarning slik at
      // admin-UI kan vise rødt banner. Best-innsats — feil her blokkerer
      // ikke mottaket.
      let capacityWarning: import("../services/inventory-capacity").CapacityStatus | null = null;
      if (targetWarehouse) {
        try {
          const { evaluateWarehouseCapacity } = await import("../services/inventory-capacity");
          const cap = await evaluateWarehouseCapacity(targetWarehouse);
          if (cap?.overCapacity) capacityWarning = cap;
        } catch (capErr) {
          logger.error(TAG, "capacity check failed (non-blocking)", { warehouseId: targetWarehouse, err: String(capErr) });
        }
      }

      await logAudit(req, "purchase_order.receipt", "purchase_order", po.id, {
        poNumber: po.poNumber,
        receiptId: receipt.id,
        warehouseId: targetWarehouse,
        nextStatus: newStatus,
        lineCount: nonZero.length,
      });
      res.status(201).json({ receipt, status: newStatus, customs, capacityWarning });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "receipt failed", { err: String(err) });
      res.status(500).json({ error: "Mottak feilet" });
    }
  });

  // -------------------------------------------------------------------------
  // Bulk-pris import
  // -------------------------------------------------------------------------

  app.get("/api/admin/inventory/bulk-price/export", requireAdmin, async (_req, res) => {
    try {
      await ensureInventoryExtTables();
      const rows = await db.select({
        sku: productInventory.sku,
        productName: productInventory.productName,
        priceOre: productInventory.priceOre,
        stock: productInventory.stockQuantity,
      }).from(productInventory).orderBy(productInventory.productName);

      const data = rows.map((r) => ({
        SKU: r.sku,
        Produktnavn: r.productName,
        "Pris (kr)": r.priceOre != null ? Number((r.priceOre / 100).toFixed(2)) : "",
        "Lager": r.stock,
      }));
      const ws = XLSX.utils.json_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Priser");
      const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="priser-${new Date().toISOString().slice(0, 10)}.xlsx"`);
      res.send(buf);
    } catch (err) {
      logger.error(TAG, "bulk-price export failed", { err: String(err) });
      res.status(500).json({ error: "Eksport feilet" });
    }
  });

  app.post("/api/admin/inventory/bulk-price/preview", requireAdmin, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Mangler fil" });
        return;
      }
      await ensureInventoryExtTables();
      const wb = XLSX.read(req.file.buffer, { type: "buffer" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const parsed = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);

      // Forventede kolonner: SKU + "Pris (kr)" (samme som eksport-format).
      // Vi godtar også "pris", "price", "price_ore" som alias.
      const inventoryRows = await db.select({
        sku: productInventory.sku,
        productName: productInventory.productName,
        priceOre: productInventory.priceOre,
      }).from(productInventory);
      const invBySku = new Map(inventoryRows.map((r) => [r.sku, r]));

      const diff: Array<{ sku: string; productName: string | null; oldPriceOre: number | null; newPriceOre: number | null }> = [];
      let rowsTotal = 0;
      let rowsChanged = 0;

      for (const row of parsed) {
        rowsTotal += 1;
        const sku = String(row.SKU ?? row.sku ?? "").trim();
        if (!sku) continue;
        const priceCell = row["Pris (kr)"] ?? row.pris ?? row.price ?? row.price_kr;
        const priceOreCell = row.price_ore ?? row.priceOre;
        let newPriceOre: number | null = null;
        if (priceOreCell != null && priceOreCell !== "") {
          newPriceOre = Math.round(Number(priceOreCell));
        } else if (priceCell != null && priceCell !== "") {
          const parsedNum = Number(String(priceCell).replace(",", "."));
          if (Number.isFinite(parsedNum)) newPriceOre = Math.round(parsedNum * 100);
        }
        if (newPriceOre == null || !Number.isFinite(newPriceOre)) continue;

        const existing = invBySku.get(sku);
        const oldPriceOre = existing?.priceOre ?? null;
        if (oldPriceOre !== newPriceOre) {
          rowsChanged += 1;
          diff.push({
            sku,
            productName: existing?.productName ?? null,
            oldPriceOre,
            newPriceOre,
          });
        }
      }

      const [created] = await db.insert(bulkPriceImports).values({
        filename: req.file.originalname ?? null,
        status: "preview",
        rowsTotal,
        rowsChanged,
        rowsApplied: 0,
        diff,
        createdBy: adminUser(req),
      }).returning();

      res.json({ id: created.id, rowsTotal, rowsChanged, diff });
    } catch (err) {
      logger.error(TAG, "bulk-price preview failed", { err: String(err) });
      res.status(500).json({ error: "Preview feilet" });
    }
  });

  app.post("/api/admin/inventory/bulk-price/apply", requireAdmin, async (req, res) => {
    try {
      const body = z.object({ id: z.string().min(1) }).parse(req.body);
      await ensureInventoryExtTables();
      const [imp] = await db.select().from(bulkPriceImports).where(eq(bulkPriceImports.id, body.id)).limit(1);
      if (!imp) {
        res.status(404).json({ error: "Ikke funnet" });
        return;
      }
      if (imp.status !== "preview") {
        res.status(400).json({ error: `Kan ikke kjøre — status er '${imp.status}'` });
        return;
      }

      // Task #1883 — alle pris-UPDATEs + status-oppdatering på import-
      // raden i én tx så vi ikke ender opp med "applied"-status mens
      // halvparten av prisene mangler. Versjonen bumpes på samme
      // måte som ved stock-bevegelser, slik at klient som har lest
      // gamle priser oppdager parallell endring.
      const applied = await withCacheInvalidation(["inventory", "products"], () =>
        db.transaction(async (tx) => {
          let appliedCount = 0;
          for (const d of imp.diff) {
            if (d.newPriceOre == null) continue;
            const result = await tx.update(productInventory)
              .set({
                priceOre: d.newPriceOre,
                version: sql`${productInventory.version} + 1`,
                updatedAt: new Date(),
              })
              .where(eq(productInventory.sku, d.sku))
              .returning({ id: productInventory.id });
            if (result.length > 0) appliedCount += 1;
          }

          await tx.update(bulkPriceImports).set({
            status: "applied",
            rowsApplied: appliedCount,
            appliedAt: new Date(),
          }).where(eq(bulkPriceImports.id, imp.id));

          return appliedCount;
        }),
      );

      res.json({ ok: true, applied });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "bulk-price apply failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke aktivere prisene" });
    }
  });

  app.get("/api/admin/inventory/bulk-price/history", requireAdmin, async (_req, res) => {
    try {
      await ensureInventoryExtTables();
      const rows = await db.select().from(bulkPriceImports)
        .orderBy(desc(bulkPriceImports.createdAt))
        .limit(50);
      res.json({ imports: rows });
    } catch (err) {
      logger.error(TAG, "bulk-price history failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1884 — Two-step bulk price import med eksplisitt confirm + rollback
  // -------------------------------------------------------------------------

  // Klassifiser et diff-element. Brukes både i preview og rollback-konstruksjon.
  function classifyDiff(oldOre: number | null, newOre: number | null, knownSku: boolean): BulkPriceDiffEntry["kind"] {
    if (!knownSku) return "unknown";
    if (oldOre == null && newOre != null) return "new";
    if (oldOre === newOre) return "unchanged";
    if (oldOre != null && newOre != null && newOre > oldOre) return "increase";
    return "decrease";
  }

  // POST /api/admin/inventory/bulk-price-imports — last opp fil, lag draft.
  // Body: multipart med `file` (Excel/CSV). Returnerer draft-id + diff.
  app.post("/api/admin/inventory/bulk-price-imports", requireAdmin, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: "Mangler fil" });
        return;
      }
      await ensureInventoryExtTables();
      const fileHash = createHash("sha256").update(req.file.buffer).digest("hex");
      const wb = XLSX.read(req.file.buffer, { type: "buffer" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const parsed = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);

      const inventoryRows = await db.select({
        sku: productInventory.sku,
        productName: productInventory.productName,
        priceOre: productInventory.priceOre,
      }).from(productInventory);
      const invBySku = new Map(inventoryRows.map((r) => [r.sku, r]));

      const diff: BulkPriceDiffEntry[] = [];
      let rowsTotal = 0;
      let rowsChanged = 0;

      for (const row of parsed) {
        rowsTotal += 1;
        const sku = String(row.SKU ?? row.sku ?? "").trim();
        if (!sku) continue;
        const priceCell = row["Pris (kr)"] ?? row.pris ?? row.price ?? row.price_kr;
        const priceOreCell = row.price_ore ?? row.priceOre;
        let newPriceOre: number | null = null;
        if (priceOreCell != null && priceOreCell !== "") {
          newPriceOre = Math.round(Number(priceOreCell));
        } else if (priceCell != null && priceCell !== "") {
          const parsedNum = Number(String(priceCell).replace(",", "."));
          if (Number.isFinite(parsedNum)) newPriceOre = Math.round(parsedNum * 100);
        }
        if (newPriceOre == null || !Number.isFinite(newPriceOre)) continue;

        const existing = invBySku.get(sku);
        const oldPriceOre = existing?.priceOre ?? null;
        const knownSku = !!existing;
        const kind = classifyDiff(oldPriceOre, newPriceOre, knownSku);
        if (kind !== "unchanged") rowsChanged += 1;
        diff.push({
          sku,
          productName: existing?.productName ?? null,
          oldPriceOre,
          newPriceOre,
          kind,
        });
      }

      const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
      const [created] = await db.insert(bulkPriceImportDrafts).values({
        filename: req.file.originalname ?? null,
        fileHash,
        status: "draft",
        rowsTotal,
        rowsChanged,
        rowsApplied: 0,
        diff,
        createdBy: adminUser(req),
        expiresAt,
      }).returning();

      res.json({
        id: created.id,
        rowsTotal,
        rowsChanged,
        diff,
        fileHash,
        expiresAt: expiresAt.toISOString(),
      });
    } catch (err) {
      logger.error(TAG, "bulk-price draft failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke lage utkast" });
    }
  });

  // GET /api/admin/inventory/bulk-price-imports — historikk + audit.
  app.get("/api/admin/inventory/bulk-price-imports", requireAdmin, async (_req, res) => {
    try {
      await ensureInventoryExtTables();
      const rows = await db.select().from(bulkPriceImportDrafts)
        .orderBy(desc(bulkPriceImportDrafts.createdAt))
        .limit(100);
      res.json({ drafts: rows });
    } catch (err) {
      logger.error(TAG, "bulk-price drafts list failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente historikk" });
    }
  });

  // GET /api/admin/inventory/bulk-price-imports/:id — full draft (for modal).
  app.get("/api/admin/inventory/bulk-price-imports/:id", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const [d] = await db.select().from(bulkPriceImportDrafts).where(eq(bulkPriceImportDrafts.id, req.params.id)).limit(1);
      if (!d) return res.status(404).json({ error: "Ikke funnet" });
      res.json({ draft: d });
    } catch (err) {
      logger.error(TAG, "bulk-price draft get failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente utkast" });
    }
  });

  // POST /api/admin/inventory/bulk-price-imports/:id/confirm — kjør UPDATE.
  // Body: { fileHash } — hindrer at en draft commits etter at filen er endret.
  app.post("/api/admin/inventory/bulk-price-imports/:id/confirm", requireAdmin, async (req, res) => {
    try {
      const body = z.object({ fileHash: z.string().optional() }).parse(req.body ?? {});
      await ensureInventoryExtTables();
      const [draft] = await db.select().from(bulkPriceImportDrafts)
        .where(eq(bulkPriceImportDrafts.id, req.params.id)).limit(1);
      if (!draft) return res.status(404).json({ error: "Ikke funnet" });
      if (draft.status !== "draft") {
        return res.status(400).json({ error: `Kan ikke aktivere — status er '${draft.status}'` });
      }
      if (draft.expiresAt && draft.expiresAt.getTime() < Date.now()) {
        await db.update(bulkPriceImportDrafts).set({ status: "expired" }).where(eq(bulkPriceImportDrafts.id, draft.id));
        return res.status(410).json({ error: "Utkastet er utgått" });
      }
      if (body.fileHash && draft.fileHash && body.fileHash !== draft.fileHash) {
        return res.status(409).json({ error: "Filhash matcher ikke draften" });
      }

      let applied = 0;
      // Atomisk: alle pris-oppdateringer i én tx så et midt-i-løpet-feil
      // ikke etterlater priser halvveis applied.
      // Task #1887 — bumper også `version` og logger til `inventory_event`
      // (delta=0 fordi qty ikke endres) så bulk-prisendringer er sporbare
      // og last-write-wins-konflikter er synlige i auditen.
      await db.transaction(async (tx) => {
        for (const d of draft.diff) {
          if (d.newPriceOre == null) continue;
          if (d.kind === "unchanged" || d.kind === "unknown") continue;
          const [before] = await tx.select({
            stockQuantity: productInventory.stockQuantity,
            version: productInventory.version,
          }).from(productInventory).where(eq(productInventory.sku, d.sku)).limit(1);
          const result = await tx.update(productInventory)
            .set({
              priceOre: d.newPriceOre,
              version: sql`${productInventory.version} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(productInventory.sku, d.sku))
            .returning({ id: productInventory.id, version: productInventory.version });
          if (result.length > 0) {
            applied += 1;
            if (before) {
              try {
                await tx.execute(sql`
                  INSERT INTO inventory_event
                    (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
                  VALUES
                    (${adminUser(req)}, ${d.sku}, NULL, 0,
                     ${before.stockQuantity}, ${before.stockQuantity},
                     ${before.version}, ${result[0].version},
                     ${"bulk_price_apply"}, ${`bulk_price_draft:${draft.id}`},
                     ${`price_ore:${before ? "" : "?"}→${d.newPriceOre}`})
                `);
              } catch (logErr) {
                logger.error(TAG, "inventory_event insert failed (bulk-price apply)", { sku: d.sku, err: String(logErr) });
              }
            }
          }
        }
        await tx.update(bulkPriceImportDrafts).set({
          status: "applied",
          rowsApplied: applied,
          appliedAt: new Date(),
          rollbackUntil: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        }).where(eq(bulkPriceImportDrafts.id, draft.id));
      });

      if (applied > 0) invalidateStorefrontProductsCache();
      res.json({ ok: true, applied });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig input", details: err.issues });
      }
      logger.error(TAG, "bulk-price confirm failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke aktivere prisene" });
    }
  });

  // POST /api/admin/inventory/bulk-price-imports/:id/rollback — auto-reverse.
  // Lager en ny draft (`reverses_id` = original) som umiddelbart applies.
  // Tillates kun innen 7 dager etter applied (rollback_until).
  app.post("/api/admin/inventory/bulk-price-imports/:id/rollback", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const [original] = await db.select().from(bulkPriceImportDrafts)
        .where(eq(bulkPriceImportDrafts.id, req.params.id)).limit(1);
      if (!original) return res.status(404).json({ error: "Ikke funnet" });
      if (original.status !== "applied") {
        return res.status(400).json({ error: `Kan ikke rulle tilbake — status er '${original.status}'` });
      }
      if (original.reversesId) {
        return res.status(400).json({ error: "Kan ikke rulle tilbake en reverse-draft" });
      }
      if (original.reversedById) {
        return res.status(400).json({ error: "Allerede rullet tilbake" });
      }
      if (original.rollbackUntil && original.rollbackUntil.getTime() < Date.now()) {
        return res.status(410).json({ error: "Rollback-vinduet (7 dager) er utløpt" });
      }

      // Bygg reverse-diff: gammel pris ↔ ny pris byttet, kun for entries
      // som faktisk ble applied (kind ∈ increase|decrease|new).
      const reverseDiff: BulkPriceDiffEntry[] = original.diff
        .filter((d) => d.kind === "increase" || d.kind === "decrease" || d.kind === "new")
        .map((d) => ({
          sku: d.sku,
          productName: d.productName,
          oldPriceOre: d.newPriceOre,
          newPriceOre: d.oldPriceOre,
          kind: d.oldPriceOre == null
            ? "decrease"
            : d.newPriceOre == null || d.oldPriceOre < d.newPriceOre
              ? "decrease"
              : "increase",
        }));

      let applied = 0;
      const reverseId = await db.transaction(async (tx) => {
        const [reverse] = await tx.insert(bulkPriceImportDrafts).values({
          filename: `rollback-of-${original.id.slice(0, 8)}`,
          status: "applied",
          rowsTotal: reverseDiff.length,
          rowsChanged: reverseDiff.length,
          rowsApplied: 0,
          diff: reverseDiff,
          createdBy: adminUser(req),
          appliedAt: new Date(),
          reversesId: original.id,
          notes: `Reverserer ${original.filename ?? original.id}`,
        }).returning();

        // Task #1884 — symmetrisk rollback: når original.kind='new'
        // (oldPriceOre=null) skal reversen sette price_ore tilbake til null.
        // Vi tillater derfor newPriceOre=null her (price_ore er nullable).
        // Task #1887 — bumper også `version` og logger til `inventory_event`
        // så rollback er sporbar og last-write-wins-konflikter er synlige.
        for (const d of reverseDiff) {
          const [before] = await tx.select({
            stockQuantity: productInventory.stockQuantity,
            version: productInventory.version,
          }).from(productInventory).where(eq(productInventory.sku, d.sku)).limit(1);
          const result = await tx.update(productInventory)
            .set({
              priceOre: d.newPriceOre,
              version: sql`${productInventory.version} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(productInventory.sku, d.sku))
            .returning({ id: productInventory.id, version: productInventory.version });
          if (result.length > 0) {
            applied += 1;
            if (before) {
              try {
                await tx.execute(sql`
                  INSERT INTO inventory_event
                    (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
                  VALUES
                    (${adminUser(req)}, ${d.sku}, NULL, 0,
                     ${before.stockQuantity}, ${before.stockQuantity},
                     ${before.version}, ${result[0].version},
                     ${"bulk_price_rollback"}, ${`bulk_price_draft:${reverse.id}`},
                     ${`reverses:${original.id}`})
                `);
              } catch (logErr) {
                logger.error(TAG, "inventory_event insert failed (bulk-price rollback)", { sku: d.sku, err: String(logErr) });
              }
            }
          }
        }
        await tx.update(bulkPriceImportDrafts)
          .set({ rowsApplied: applied })
          .where(eq(bulkPriceImportDrafts.id, reverse.id));
        await tx.update(bulkPriceImportDrafts)
          .set({ status: "reversed", reversedById: reverse.id })
          .where(eq(bulkPriceImportDrafts.id, original.id));
        return reverse.id;
      });

      if (applied > 0) invalidateStorefrontProductsCache();
      res.json({ ok: true, applied, reverseId });
    } catch (err) {
      logger.error(TAG, "bulk-price rollback failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke rulle tilbake" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1972 — Leverandører (lett-liste for PO-modal)
  // -------------------------------------------------------------------------

  app.get("/api/admin/suppliers", requireAdmin, async (_req, res) => {
    try {
      await ensureInventoryExtTables();
      const rows = await db.select({
        id: suppliers.id,
        name: suppliers.name,
        country: suppliers.country,
        contactEmail: suppliers.contactEmail,
        defaultTransportModes: suppliers.defaultTransportModes,
        leadTimeMinDays: suppliers.leadTimeMinDays,
        leadTimeMaxDays: suppliers.leadTimeMaxDays,
        currency: suppliers.currency,
        incoterm: suppliers.incoterm,
        isActive: suppliers.isActive,
      }).from(suppliers)
        .where(eq(suppliers.isActive, true))
        .orderBy(suppliers.name);
      res.json({ suppliers: rows });
    } catch (err) {
      logger.error(TAG, "list suppliers failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente leverandører" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1972 — HS-koder pr. SKU (CRUD)
  // -------------------------------------------------------------------------

  app.get("/api/admin/products/hs-codes", requireAdmin, async (_req, res) => {
    try {
      await ensureInventoryExtTables();
      const rows = await db.select().from(productHsCodes).orderBy(productHsCodes.sku);
      res.json({ hsCodes: rows });
    } catch (err) {
      logger.error(TAG, "list hs-codes failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente HS-koder" });
    }
  });

  app.put("/api/admin/products/:sku/hs-code", requireAdmin, async (req, res) => {
    try {
      const sku = req.params.sku;
      const body = insertProductHsCodeSchema.omit({ sku: true }).parse(req.body);
      await ensureInventoryExtTables();
      const [existing] = await db.select().from(productHsCodes).where(eq(productHsCodes.sku, sku)).limit(1);
      if (existing) {
        const [updated] = await db.update(productHsCodes)
          .set({ ...body, updatedAt: new Date() })
          .where(eq(productHsCodes.sku, sku))
          .returning();
        res.json(updated);
      } else {
        const [created] = await db.insert(productHsCodes).values({ sku, ...body }).returning();
        res.status(201).json(created);
      }
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "upsert hs-code failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke lagre HS-kode" });
    }
  });

  app.delete("/api/admin/products/:sku/hs-code", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      await db.delete(productHsCodes).where(eq(productHsCodes.sku, req.params.sku));
      res.status(204).send();
    } catch (err) {
      logger.error(TAG, "delete hs-code failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke slette HS-kode" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1972 — Transport-strategi-simulator + suggest-modus
  // -------------------------------------------------------------------------

  app.get("/api/admin/purchase-orders/suggest-transport", requireAdmin, async (req, res) => {
    try {
      const needByDays = Math.max(1, Number(req.query.needByDays ?? 30));
      const supplierId = (req.query.supplierId as string | undefined) ?? null;
      let supplierCtx = null;
      if (supplierId) {
        const [s] = await db.select().from(suppliers).where(eq(suppliers.id, supplierId)).limit(1);
        if (s) {
          supplierCtx = {
            defaultTransportModes: s.defaultTransportModes,
            leadTimeMinDays: s.leadTimeMinDays,
            leadTimeMaxDays: s.leadTimeMaxDays,
          };
        }
      }
      const { suggestTransportMode, TRANSPORT_DEFAULTS } = await import("../services/transport-strategy");
      const result = suggestTransportMode(needByDays, supplierCtx);
      res.json({
        ...result,
        defaults: TRANSPORT_DEFAULTS[result.mode],
        availableModes: TRANSPORT_MODES,
      });
    } catch (err) {
      logger.error(TAG, "suggest-transport failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke foreslå transport" });
    }
  });

  app.post("/api/admin/purchase-orders/simulate-strategy", requireAdmin, async (req, res) => {
    try {
      const body = z.object({
        qty: z.number().int().positive(),
        needByDays: z.number().int().positive(),
        unitWeightGrams: z.number().int().positive().default(500),
        supplierId: z.string().nullish(),
        sku: z.string().nullish(),
      }).parse(req.body);

      let supplierCtx = null;
      if (body.supplierId) {
        const [s] = await db.select().from(suppliers).where(eq(suppliers.id, body.supplierId)).limit(1);
        if (s) {
          supplierCtx = {
            defaultTransportModes: s.defaultTransportModes,
            leadTimeMinDays: s.leadTimeMinDays,
            leadTimeMaxDays: s.leadTimeMaxDays,
          };
        }
      }

      // Hvis SKU er satt, bruk vekten fra HS-koden hvis vi ikke fikk den i body.
      let weight = body.unitWeightGrams;
      if (body.sku) {
        const [hs] = await db.select().from(productHsCodes).where(eq(productHsCodes.sku, body.sku)).limit(1);
        if (hs?.unitWeightGrams) weight = hs.unitWeightGrams;
      }

      const { simulateStrategies } = await import("../services/transport-strategy");
      const scenarios = simulateStrategies({
        qty: body.qty,
        needByDays: body.needByDays,
        unitWeightGrams: weight,
        supplier: supplierCtx,
      });
      res.json({ scenarios, unitWeightGramsUsed: weight });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "simulate-strategy failed", { err: String(err) });
      res.status(500).json({ error: "Simulering feilet" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1972 — In-transit kanban (åpne PO-er gruppert pr. ankomst-uke)
  // -------------------------------------------------------------------------

  app.get("/api/admin/purchase-orders/in-transit", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const sessionFrontId = currentSessionFrontId(req);
      const baseSelect = db.select({
        id: purchaseOrders.id,
        poNumber: purchaseOrders.poNumber,
        supplierName: purchaseOrders.supplierName,
        status: purchaseOrders.status,
        transportMode: purchaseOrders.transportMode,
        etd: purchaseOrders.etd,
        eta: purchaseOrders.eta,
        expectedDelivery: purchaseOrders.expectedDelivery,
        warehouseId: purchaseOrders.warehouseId,
        totalOre: purchaseOrders.totalOre,
        currency: purchaseOrders.currency,
        frontId: warehouses.frontId,
        frontName: fronts.name,
      })
        .from(purchaseOrders)
        .leftJoin(warehouses, eq(warehouses.id, purchaseOrders.warehouseId))
        .leftJoin(fronts, eq(fronts.id, warehouses.frontId));
      const conditions = [inArray(purchaseOrders.status, ["sent", "partially_received"])];
      if (sessionFrontId) conditions.push(eq(warehouses.frontId, sessionFrontId));
      const rows = await baseSelect.where(and(...conditions))
        .orderBy(purchaseOrders.eta, purchaseOrders.expectedDelivery);

      // Linjer summert pr. PO (sum(quantity − receivedQuantity)).
      const ids = rows.map((r) => r.id);
      const lines = ids.length
        ? await db.select({
            poId: purchaseOrderLines.purchaseOrderId,
            sku: purchaseOrderLines.sku,
            productName: purchaseOrderLines.productName,
            outstanding: sql<number>`(${purchaseOrderLines.quantity} - ${purchaseOrderLines.receivedQuantity})`.as("outstanding"),
          }).from(purchaseOrderLines).where(inArray(purchaseOrderLines.purchaseOrderId, ids))
        : [];
      const linesBy = new Map<string, Array<{ sku: string; productName: string; outstanding: number }>>();
      for (const l of lines) {
        if (l.outstanding <= 0) continue;
        const arr = linesBy.get(l.poId) ?? [];
        arr.push({ sku: l.sku, productName: l.productName, outstanding: Number(l.outstanding) });
        linesBy.set(l.poId, arr);
      }

      // Grupper pr. ISO-uke av eta (eller expectedDelivery som fallback).
      const isoWeek = (d: Date): string => {
        const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
        const dayNr = (target.getUTCDay() + 6) % 7;
        target.setUTCDate(target.getUTCDate() - dayNr + 3);
        const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
        const week = 1 + Math.round(((target.getTime() - firstThursday.getTime()) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
        return `${target.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
      };

      const buckets = new Map<string, Array<typeof rows[number] & { lines: Array<{ sku: string; productName: string; outstanding: number }>; arrivalIso: string | null }>>();
      for (const r of rows) {
        const arrival = r.eta ?? r.expectedDelivery ?? null;
        const key = arrival ? isoWeek(new Date(arrival)) : "ukjent";
        const arr = buckets.get(key) ?? [];
        arr.push({
          ...r,
          lines: linesBy.get(r.id) ?? [],
          arrivalIso: arrival ? new Date(arrival).toISOString().slice(0, 10) : null,
        });
        buckets.set(key, arr);
      }

      const columns = Array.from(buckets.entries())
        .map(([weekKey, items]) => ({
          weekKey,
          itemCount: items.length,
          totalOutstandingUnits: items.reduce((s, x) => s + x.lines.reduce((a, b) => a + b.outstanding, 0), 0),
          orders: items,
        }))
        .sort((a, b) => a.weekKey.localeCompare(b.weekKey));

      res.json({ columns });
    } catch (err) {
      logger.error(TAG, "in-transit failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente in-transit" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1972 — Tilgjengelighet 30d pr. SKU (stock + in-transit < 30d − forecast)
  // -------------------------------------------------------------------------

  app.get("/api/admin/inventory/availability-30d", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const skuFilter = (req.query.sku as string | undefined) ?? null;
      const warehouseFilter = (req.query.warehouseId as string | undefined) ?? null;

      // Code-review-fix: håndhev partner/front-warehouse-scope likt
      // som /stock-out-risk og øvrige scopede inventory-routes — ellers
      // kan en front-scopet admin se data fra lagre utenfor egen
      // tilordning. owned===null ⇒ superadmin (alle), [] ⇒ ingen.
      const owned = await ownedWarehouseIds(req);
      // Hvis klient ber om et spesifikt warehouseId må det være innenfor
      // scope; ellers tom respons.
      if (warehouseFilter && owned !== null && !owned.includes(warehouseFilter)) {
        res.json({ items: [] });
        return;
      }
      const scopeCond = owned === null
        ? sql`true`
        : (owned.length === 0 ? sql`false` : inArray(stockPerWarehouse.warehouseId, owned));

      // Stock pr. (sku, warehouse)
      const stockRows = await db.select({
        sku: stockPerWarehouse.sku,
        warehouseId: stockPerWarehouse.warehouseId,
        quantity: stockPerWarehouse.quantity,
      }).from(stockPerWarehouse)
        .where(and(
          scopeCond,
          ...(skuFilter ? [eq(stockPerWarehouse.sku, skuFilter)] : []),
          ...(warehouseFilter ? [eq(stockPerWarehouse.warehouseId, warehouseFilter)] : []),
        ));

      const cutoff = new Date(Date.now() + 30 * 86400_000);
      // In-transit innen 30 dager (eta ≤ cutoff).
      const transitRows = await db.execute<{ sku: string; warehouse_id: string; in_transit_30d: number }>(sql`
        SELECT pol.sku,
               COALESCE(po.warehouse_id, '') AS warehouse_id,
               COALESCE(SUM(pol.quantity - pol.received_quantity), 0)::int AS in_transit_30d
        FROM purchase_order_lines pol
        JOIN purchase_orders po ON po.id = pol.purchase_order_id
        WHERE po.status IN ('sent','partially_received')
          AND COALESCE(po.eta, po.expected_delivery) <= ${cutoff}
        GROUP BY pol.sku, po.warehouse_id
      `);
      const transitMap = new Map<string, number>();
      for (const r of transitRows.rows) {
        transitMap.set(`${r.sku}::${r.warehouse_id}`, Number(r.in_transit_30d));
      }

      // Forecast 30d P50 — én lookup pr. (sku, warehouse).
      const result: Array<{
        sku: string;
        warehouseId: string;
        currentStock: number;
        inTransit30d: number;
        forecast30dP50: number;
        availableIn30d: number;
      }> = [];
      for (const row of stockRows) {
        const fc = await getLatestDemandForecast(row.sku, row.warehouseId, 90)
          ?? await getLatestDemandForecast(row.sku, null, 90);
        const forecast30 = fc?.total30P50 ?? 0;
        const inTransit = transitMap.get(`${row.sku}::${row.warehouseId}`) ?? 0;
        result.push({
          sku: row.sku,
          warehouseId: row.warehouseId,
          currentStock: row.quantity,
          inTransit30d: inTransit,
          forecast30dP50: forecast30,
          availableIn30d: row.quantity + inTransit - forecast30,
        });
      }

      res.json({ items: result });
    } catch (err) {
      logger.error(TAG, "availability-30d failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne tilgjengelighet" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1973 — Stock-out-risk dashboard
  //
  // For hver (sku, warehouse) der current_stock + in_transit(≤horizon)
  // < forecast_p50_units(horizon dager), regn ut antall dager til lager
  // går tomt (lineær P50-rate). Returner sortert (mest kritisk først).
  // -------------------------------------------------------------------------

  app.get("/api/admin/inventory/stock-out-risk", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const horizonRaw = Number(req.query.days ?? 30);
      const horizon = Number.isFinite(horizonRaw)
        ? Math.max(7, Math.min(180, Math.round(horizonRaw)))
        : 30;
      // Task #1973 — sannsynlighets-terskel (0..1). Default 0.5 =
      // "mer enn 50 % sjanse for stock-out i horisonten". Klient
      // kan justere; horisont 7/30/60d kobles med threshold.
      const thresholdRaw = Number(req.query.threshold ?? 0.5);
      const threshold = Number.isFinite(thresholdRaw)
        ? Math.max(0, Math.min(0.99, thresholdRaw))
        : 0.5;
      const owned = await ownedWarehouseIds(req);
      const stockRows = await db.select({
        sku: stockPerWarehouse.sku,
        warehouseId: stockPerWarehouse.warehouseId,
        quantity: stockPerWarehouse.quantity,
        reserved: stockPerWarehouse.reserved,
      }).from(stockPerWarehouse)
        .where(owned === null ? sql`true` : (owned.length === 0 ? sql`false` : inArray(stockPerWarehouse.warehouseId, owned)));

      const cutoff = new Date(Date.now() + horizon * 86400_000);
      const transitRows = await db.execute<{ sku: string; warehouse_id: string; in_transit: number }>(sql`
        SELECT pol.sku,
               COALESCE(po.warehouse_id, '') AS warehouse_id,
               COALESCE(SUM(pol.quantity - pol.received_quantity), 0)::int AS in_transit
        FROM purchase_order_lines pol
        JOIN purchase_orders po ON po.id = pol.purchase_order_id
        WHERE po.status IN ('sent','partially_received')
          AND COALESCE(po.eta, po.expected_delivery) <= ${cutoff}
        GROUP BY pol.sku, po.warehouse_id
      `);
      const transitMap = new Map<string, number>();
      for (const r of transitRows.rows) {
        transitMap.set(`${r.sku}::${r.warehouse_id}`, Number(r.in_transit) || 0);
      }

      const whRows = await db.select({ id: warehouses.id, name: warehouses.name, code: warehouses.code })
        .from(warehouses);
      const whName = new Map(whRows.map((w) => [w.id, { name: w.name, code: w.code }]));

      type Item = {
        sku: string;
        warehouseId: string;
        warehouseName: string;
        currentStock: number;
        reserved: number;
        availableNow: number;
        inTransitInHorizon: number;
        forecastP50InHorizon: number;
        netInHorizon: number;
        daysUntilStockOut: number | null;
        // Task #1973 — sannsynlighet for stock-out i horisonten.
        // Modellerer etterspørsel som Poisson(λ=horizonP50) og bruker
        // normal-approks (P(X > supply) ≈ 1 − Φ((supply+0.5−λ)/√λ)).
        // Grovt, men skiller "rolig nedgang under prognose" fra
        // "garantert tom om 5 dager" — som var hele poenget.
        stockOutProbability: number;
        risk: "kritisk" | "hoy" | "moderat" | "ok";
      };
      const items: Item[] = [];
      for (const row of stockRows) {
        const fc = await getLatestDemandForecast(row.sku, row.warehouseId, 90)
          ?? await getLatestDemandForecast(row.sku, null, 90);
        if (!fc) continue;
        const p50Series = fc.forecastP50 ?? [];
        const horizonP50 = p50Series.slice(0, horizon).reduce((a, b) => a + (Number(b) || 0), 0);
        const inTransit = transitMap.get(`${row.sku}::${row.warehouseId}`) ?? 0;
        const available = Math.max(0, row.quantity - row.reserved);
        const supply = available + inTransit;
        const lambda = horizonP50;
        // Stock-out-probability: P(demand > supply) over horisonten.
        let prob: number;
        if (lambda <= 0) {
          prob = 0;
        } else if (supply <= 0) {
          prob = 1;
        } else {
          // Normal-approks med kontinuitets-korreksjon.
          const z = (supply + 0.5 - lambda) / Math.sqrt(lambda);
          // Φ(z) via erf-tilnærming (Abramowitz & Stegun 7.1.26).
          const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
          const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429;
          const erf = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-(z * z) / 2);
          const phi = 0.5 * (1 + (z >= 0 ? erf : -erf));
          prob = Math.max(0, Math.min(1, 1 - phi));
        }
        if (prob < threshold) continue; // under terskel → ikke risiko

        // Estimer dager til null: kumulativ P50 til supply er brukt opp.
        let cum = 0;
        let daysUntil: number | null = null;
        for (let i = 0; i < p50Series.length; i++) {
          cum += Number(p50Series[i]) || 0;
          if (cum >= supply) { daysUntil = i + 1; break; }
        }
        const risk: Item["risk"] = prob >= 0.85
          ? "kritisk"
          : prob >= 0.65
          ? "hoy"
          : prob >= 0.4
          ? "moderat"
          : "ok";
        items.push({
          sku: row.sku,
          warehouseId: row.warehouseId,
          warehouseName: whName.get(row.warehouseId)?.name ?? row.warehouseId,
          currentStock: row.quantity,
          reserved: row.reserved,
          availableNow: available,
          inTransitInHorizon: inTransit,
          forecastP50InHorizon: horizonP50,
          netInHorizon: supply - lambda,
          daysUntilStockOut: daysUntil,
          stockOutProbability: Math.round(prob * 1000) / 1000,
          risk,
        });
      }
      items.sort((a, b) => b.stockOutProbability - a.stockOutProbability);
      res.json({ horizonDays: horizon, threshold, items });
    } catch (err) {
      logger.error(TAG, "stock-out-risk failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne stock-out-risiko" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1973 — Cross-warehouse balansering (utkast-forslag)
  // -------------------------------------------------------------------------

  app.get("/api/admin/inventory/balancing-suggestions", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const status = (req.query.status as string | undefined) ?? "pending";
      const owned = await ownedWarehouseIds(req);
      const baseQuery = db.select().from(inventoryBalancingSuggestions);
      const all = await baseQuery
        .where(eq(inventoryBalancingSuggestions.status, status))
        .orderBy(desc(inventoryBalancingSuggestions.generatedAt))
        .limit(200);
      const filtered = owned === null
        ? all
        : all.filter((s) => owned.includes(s.fromWarehouseId) && owned.includes(s.toWarehouseId));
      const whRows = await db.select({ id: warehouses.id, name: warehouses.name, code: warehouses.code }).from(warehouses);
      const whName = new Map(whRows.map((w) => [w.id, { name: w.name, code: w.code }]));
      res.json({
        items: filtered.map((s) => ({
          ...s,
          fromWarehouseName: whName.get(s.fromWarehouseId)?.name ?? s.fromWarehouseId,
          toWarehouseName: whName.get(s.toWarehouseId)?.name ?? s.toWarehouseId,
        })),
      });
    } catch (err) {
      logger.error(TAG, "balancing-suggestions list failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke hente balanseringsforslag" });
    }
  });

  app.post("/api/admin/inventory/balancing-suggestions/run", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const owned = await ownedWarehouseIds(req);
      const stockRows = await db.select({
        sku: stockPerWarehouse.sku,
        warehouseId: stockPerWarehouse.warehouseId,
        quantity: stockPerWarehouse.quantity,
        reserved: stockPerWarehouse.reserved,
      }).from(stockPerWarehouse)
        .where(owned === null ? sql`true` : (owned.length === 0 ? sql`false` : inArray(stockPerWarehouse.warehouseId, owned)));

      // Samle pr. SKU på tvers av warehouses.
      const bySku: Record<string, Array<{ warehouseId: string; available: number; forecast30: number }>> = {};
      for (const row of stockRows) {
        const fc = await getLatestDemandForecast(row.sku, row.warehouseId, 90)
          ?? await getLatestDemandForecast(row.sku, null, 90);
        const f30 = fc?.total30P50 ?? 0;
        bySku[row.sku] ??= [];
        bySku[row.sku].push({
          warehouseId: row.warehouseId,
          available: Math.max(0, row.quantity - row.reserved),
          forecast30: f30,
        });
      }

      let created = 0;
      for (const [sku, rows] of Object.entries(bySku)) {
        if (rows.length < 2) continue;
        // Identifiser overskudd (available > 1.5x forecast30) og underskudd (available < forecast30).
        const surplus = rows
          .map((r) => ({ ...r, surplusUnits: r.available - Math.ceil(r.forecast30 * 1.5) }))
          .filter((r) => r.surplusUnits > 0)
          .sort((a, b) => b.surplusUnits - a.surplusUnits);
        const deficit = rows
          .map((r) => ({ ...r, deficitUnits: r.forecast30 - r.available }))
          .filter((r) => r.deficitUnits > 0)
          .sort((a, b) => b.deficitUnits - a.deficitUnits);
        if (surplus.length === 0 || deficit.length === 0) continue;
        for (const d of deficit) {
          let need = d.deficitUnits;
          for (const s of surplus) {
            if (need <= 0) break;
            if (s.surplusUnits <= 0) continue;
            if (s.warehouseId === d.warehouseId) continue;
            const move = Math.min(need, s.surplusUnits);
            // Sjekk at det ikke allerede finnes pending-forslag for samme rute+SKU.
            const exists = await db.select({ id: inventoryBalancingSuggestions.id })
              .from(inventoryBalancingSuggestions)
              .where(and(
                eq(inventoryBalancingSuggestions.sku, sku),
                eq(inventoryBalancingSuggestions.fromWarehouseId, s.warehouseId),
                eq(inventoryBalancingSuggestions.toWarehouseId, d.warehouseId),
                eq(inventoryBalancingSuggestions.status, "pending"),
              ))
              .limit(1);
            if (exists[0]) {
              need -= move;
              s.surplusUnits -= move;
              continue;
            }
            await db.insert(inventoryBalancingSuggestions).values({
              sku,
              fromWarehouseId: s.warehouseId,
              toWarehouseId: d.warehouseId,
              suggestedQuantity: move,
              reason: `Overskudd på avsender (${s.available} ledig vs prognose ${s.forecast30}/30d) — underskudd på mottaker (${d.available} ledig vs prognose ${d.forecast30}/30d).`,
              status: "pending",
            });
            created += 1;
            need -= move;
            s.surplusUnits -= move;
          }
        }
      }
      res.json({ created });
    } catch (err) {
      logger.error(TAG, "balancing run failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke kjøre balanseringsjobb" });
    }
  });

  app.patch("/api/admin/inventory/balancing-suggestions/:id", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const body = z.object({
        action: z.enum(["approve", "reject"]),
        notes: z.string().nullish(),
      }).parse(req.body);
      const [s] = await db.select().from(inventoryBalancingSuggestions)
        .where(eq(inventoryBalancingSuggestions.id, req.params.id))
        .limit(1);
      if (!s) {
        res.status(404).json({ error: "Forslag ikke funnet" });
        return;
      }
      if (s.status !== "pending") {
        res.status(409).json({ error: `Forslag er allerede ${s.status}` });
        return;
      }
      // Front-scope-sjekk: partner-admin må eie begge lagre.
      const owned = await ownedWarehouseIds(req);
      if (owned !== null) {
        if (!owned.includes(s.fromWarehouseId) || !owned.includes(s.toWarehouseId)) {
          res.status(404).json({ error: "Forslag ikke funnet" });
          return;
        }
      }

      if (body.action === "reject") {
        await db.update(inventoryBalancingSuggestions)
          .set({ status: "rejected", decidedAt: new Date(), decidedBy: adminUser(req), notes: body.notes ?? null })
          .where(eq(inventoryBalancingSuggestions.id, s.id));
        res.json({ ok: true });
        return;
      }

      // approve → opprett draft transfer.
      const reference = makeReference("TR");
      const [tr] = await db.insert(stockTransfers).values({
        reference,
        fromWarehouseId: s.fromWarehouseId,
        toWarehouseId: s.toWarehouseId,
        status: "draft",
        notes: `Auto-balansering — ${s.reason}`,
        createdBy: adminUser(req),
      }).returning();
      await db.insert(stockTransferItems).values({
        transferId: tr.id,
        sku: s.sku,
        quantity: s.suggestedQuantity,
      });
      await db.update(inventoryBalancingSuggestions)
        .set({
          status: "approved",
          approvedTransferId: tr.id,
          decidedAt: new Date(),
          decidedBy: adminUser(req),
          notes: body.notes ?? null,
        })
        .where(eq(inventoryBalancingSuggestions.id, s.id));
      res.json({ ok: true, transferId: tr.id, transferReference: reference });
    } catch (err) {
      if (err instanceof z.ZodError) {
        res.status(400).json({ error: "Ugyldig input", details: err.issues });
        return;
      }
      logger.error(TAG, "balancing decide failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke behandle forslag" });
    }
  });

  // -------------------------------------------------------------------------
  // Task #1973 — Forecast-treffsikkerhet (MAPE)
  // -------------------------------------------------------------------------

  // Tar et snapshot for "i går": for hver (sku, wh) hvor vi har en forecast,
  // les forecastP50[0] (dvs. dagen den ble generert for) og sammenlign mot
  // gårsdagens faktiske units (sum delta < 0 i adjustments med reason like
  // 'order' / 'sale'). Skriver UPSERT i forecast_accuracy_snapshots.
  app.post("/api/admin/inventory/forecast-accuracy/snapshot", requireAdmin, async (_req, res) => {
    try {
      await ensureInventoryExtTables();
      const yesterdayStart = new Date(); yesterdayStart.setUTCHours(0, 0, 0, 0); yesterdayStart.setUTCDate(yesterdayStart.getUTCDate() - 1);
      const yesterdayEnd = new Date(yesterdayStart.getTime() + 86400_000);
      const dateStr = yesterdayStart.toISOString().slice(0, 10);

      // Hent siste forecast per (sku, warehouseId) generert FØR yesterdayStart.
      const fcRows = await db.execute<{ sku: string; warehouse_id: string | null; forecast_p50: unknown; history_dates: unknown; history_units: unknown; model_version: string }>(sql`
        SELECT DISTINCT ON (sku, warehouse_id)
          sku, warehouse_id, forecast_p50, history_dates, history_units, model_version
        FROM demand_forecasts
        WHERE generated_at < ${yesterdayStart}
        ORDER BY sku, warehouse_id, generated_at DESC
      `);

      // Faktisk units pr. (sku, warehouseId) i går = sum(-delta) hvor delta<0 i stock_adjustments
      // Task #1973 — Faktisk units = ekte salgs-/ordre-konsum, ikke
      // generelle minus-justeringer. Vi filtrerer på reason='order'
      // (slik inventory-service.ts:463 logger ordre-uttrekk) og
      // 'sale' (reservert for evt. eksternt salgs-system). Manuell
      // korreksjon, transfer_out, damage og count holdes utenfor —
      // de representerer ikke etterspørsel og ville ellers blåst
      // opp MAPE.
      const actualRows = await db.execute<{ sku: string; warehouse_id: string | null; units: number }>(sql`
        SELECT sku, warehouse_id, COALESCE(SUM(GREATEST(-delta, 0)), 0)::int AS units
        FROM stock_adjustments
        WHERE created_at >= ${yesterdayStart} AND created_at < ${yesterdayEnd}
          AND delta < 0
          AND reason IN ('order', 'sale')
        GROUP BY sku, warehouse_id
      `);
      const actualMap = new Map<string, number>();
      for (const a of actualRows.rows) {
        actualMap.set(`${a.sku}::${a.warehouse_id ?? ""}`, Number(a.units) || 0);
      }

      let snapshots = 0;
      for (const r of fcRows.rows) {
        const arr = Array.isArray(r.forecast_p50) ? (r.forecast_p50 as number[]) : [];
        const p50 = Number(arr[0] ?? 0);
        const actual = actualMap.get(`${r.sku}::${r.warehouse_id ?? ""}`) ?? 0;
        await db.execute(sql`
          INSERT INTO forecast_accuracy_snapshots (sku, warehouse_id, snapshot_date, forecast_p50_units, actual_units, model_version)
          VALUES (${r.sku}, ${r.warehouse_id}, ${yesterdayStart}, ${Math.round(p50)}, ${actual}, ${r.model_version})
          ON CONFLICT (sku, warehouse_id, snapshot_date)
          DO UPDATE SET forecast_p50_units = EXCLUDED.forecast_p50_units, actual_units = EXCLUDED.actual_units, model_version = EXCLUDED.model_version
        `);
        snapshots += 1;
      }
      res.json({ snapshots, date: dateStr });
    } catch (err) {
      logger.error(TAG, "forecast-accuracy snapshot failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke ta snapshot" });
    }
  });

  app.get("/api/admin/inventory/forecast-accuracy", requireAdmin, async (req, res) => {
    try {
      await ensureInventoryExtTables();
      const daysRaw = Number(req.query.days ?? 30);
      const days = Number.isFinite(daysRaw) ? Math.max(7, Math.min(180, Math.round(daysRaw))) : 30;
      const since = new Date(Date.now() - days * 86400_000);
      const owned = await ownedWarehouseIds(req);
      const rows = await db.select().from(forecastAccuracySnapshots)
        .where(and(
          gte(forecastAccuracySnapshots.snapshotDate, since),
          ...(owned === null ? [] : owned.length === 0 ? [sql`false`] : [inArray(forecastAccuracySnapshots.warehouseId, owned)]),
        ))
        .orderBy(desc(forecastAccuracySnapshots.snapshotDate))
        .limit(5000);

      // Aggregér MAPE pr. SKU.
      const bySku = new Map<string, { sku: string; sumAbsPctErr: number; n: number; totalForecast: number; totalActual: number }>();
      for (const r of rows) {
        const actual = r.actualUnits;
        const forecast = r.forecastP50Units;
        if (actual <= 0 && forecast <= 0) continue;
        const pctErr = actual > 0 ? Math.abs(forecast - actual) / actual : (forecast > 0 ? 1 : 0);
        const cur = bySku.get(r.sku) ?? { sku: r.sku, sumAbsPctErr: 0, n: 0, totalForecast: 0, totalActual: 0 };
        cur.sumAbsPctErr += pctErr;
        cur.n += 1;
        cur.totalForecast += forecast;
        cur.totalActual += actual;
        bySku.set(r.sku, cur);
      }
      const items = Array.from(bySku.values()).map((s) => ({
        sku: s.sku,
        samples: s.n,
        totalForecast: s.totalForecast,
        totalActual: s.totalActual,
        mape: s.n > 0 ? Math.round((s.sumAbsPctErr / s.n) * 1000) / 10 : 0, // %, 1 desimal
        bias: s.totalForecast - s.totalActual,
      })).sort((a, b) => b.mape - a.mape);
      res.json({ days, items });
    } catch (err) {
      logger.error(TAG, "forecast-accuracy report failed", { err: String(err) });
      res.status(500).json({ error: "Kunne ikke beregne MAPE" });
    }
  });
}

// ---------------------------------------------------------------------------
// Stock-movement helper
// ---------------------------------------------------------------------------
//
// Bokfører én bevegelse: oppdaterer stock_per_warehouse (UPSERT med
// GREATEST(0, ...)), justerer product_inventory.stock_quantity som
// summerings-speil, og logger i stock_adjustments. Brukt av:
//   - PO receipts (delta > 0)
//   - Stock transfers (delta -= ut, += inn)
//   - Manuelle justeringer
//
// Felles vei garanterer at audit-loggen alltid ser hver bevegelse, og
// at multi-lokasjons-summen alltid er konsistent med totalen.

interface StockMovementInput {
  warehouseId: string | null;
  sku: string;
  delta: number;
  reason: string;
  reference: string | null;
  notes: string | null;
  performedBy: string;
  // Task #1883: Optimistic-locking. Når satt sjekker vi mot
  // product_inventory.version FØR vi muterer; mismatch → 409.
  expectedVersion?: number;
}

// Aksepterer enten global `db` eller en transaksjons-`tx` så kallere kan
// bokføre flere bevegelser + status-oppdateringer atomisk.
type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

// Task #1883 — eksponert under et test-only-alias nederst i fila
// (`applyStockMovementForTests`) så integrasjons-testen kan kjøre
// race-/rollback-scenarier uten å sette opp hele Express-laget.
async function applyStockMovement(
  input: StockMovementInput,
  executor: DbExecutor = db,
): Promise<void> {
  // cache-invalidation-lint: caller-wraps — alle kallere av denne
  // helperen pakker bevegelsen i `withCacheInvalidation("inventory", …)`
  // (transfer ship/receive/cancel, bulk-price apply, PO receipt). Vi
  // gjør IKKE invalidering her selv fordi funksjonen kjører inne i en
  // åpen tx (executor=tx) og en mid-transaksjons-invalidering ville
  // bumpe cachen før commit — en parallell SELECT kunne da fylle
  // cachen med pre-commit-data. Lint-en (`scripts/check-cache-
  // invalidation.mjs`, task #1907) leter etter denne markøren i
  // funksjons-kroppen for å akseptere de raw-SQL-mutasjonene under.
  const { warehouseId, sku, delta, reason, reference, notes, performedBy, expectedVersion } = input;

  if (warehouseId) {
    // UPSERT på stock_per_warehouse. Hvis ny rad → quantity = max(0, delta).
    // Hvis eksisterende → quantity = max(0, gammel + delta).
    await executor.execute(sql`
      INSERT INTO stock_per_warehouse (warehouse_id, sku, quantity, reserved, updated_at)
      VALUES (${warehouseId}, ${sku}, GREATEST(0, ${delta}), 0, NOW())
      ON CONFLICT (warehouse_id, sku)
      DO UPDATE SET
        quantity = GREATEST(0, stock_per_warehouse.quantity + ${delta}),
        updated_at = NOW()
    `);
  }

  // Task #1883 — True optimistic locking via predikat i selve UPDATE-en
  // istedenfor "SELECT FOR UPDATE → if-check → UPDATE". Vi gjør én
  // CTE-spørring som a) snapshotter før-tilstand for audit, b) gjør
  // UPDATE betinget av at version matcher expectedVersion (hvis
  // klienten sendte den), og c) returnerer både før- og etter-rad.
  // Hvis `before` finnes men `after` mangler → versjonen i DB var
  // forskjellig fra `expectedVersion` → 409 INVENTORY_VERSION_MISMATCH.
  // Hvis `before` mangler → SKU finnes ikke / manage_stock=false →
  // ingen rad å oppdatere; vi gjør ingenting (samme adferd som før).
  const expVer = expectedVersion ?? null;
  const result = (await executor.execute<{
    before_qty: number | string | null;
    before_version: number | string | null;
    after_qty: number | string | null;
    after_version: number | string | null;
  }>(sql`
    WITH before_row AS (
      SELECT stock_quantity, version
      FROM product_inventory
      WHERE sku = ${sku} AND manage_stock = true
    ),
    upd AS (
      UPDATE product_inventory
      SET stock_quantity = GREATEST(0, stock_quantity + ${delta}),
          stock_status = CASE
            WHEN GREATEST(0, stock_quantity + ${delta}) = 0 THEN 'outofstock'
            ELSE 'instock'
          END,
          version = version + 1,
          updated_at = NOW()
      WHERE sku = ${sku}
        AND manage_stock = true
        AND (${expVer}::int IS NULL OR version = ${expVer}::int)
      RETURNING stock_quantity AS new_qty, version AS new_version
    )
    SELECT
      before_row.stock_quantity AS before_qty,
      before_row.version       AS before_version,
      upd.new_qty              AS after_qty,
      upd.new_version          AS after_version
    FROM before_row
    LEFT JOIN upd ON true
  `)) as unknown as { rows: Array<{
    before_qty: number | string | null;
    before_version: number | string | null;
    after_qty: number | string | null;
    after_version: number | string | null;
  }> };

  const row = result.rows?.[0] ?? null;
  const beforeQty = row?.before_qty != null ? Number(row.before_qty) : null;
  const beforeVersion = row?.before_version != null ? Number(row.before_version) : null;
  const afterQty = row?.after_qty != null ? Number(row.after_qty) : null;
  const afterVersion = row?.after_version != null ? Number(row.after_version) : null;

  // Optimistic conflict: rad finnes, men UPDATE-en plukket den ikke opp
  // (version-predikatet feilet). Kast — ruten mapper dette til 409.
  if (row && beforeVersion !== null && afterVersion === null) {
    throw new InventoryVersionMismatchError(sku, expectedVersion ?? -1, beforeVersion);
  }

  await executor.insert(stockAdjustments).values({
    warehouseId,
    sku,
    delta,
    reason,
    reference,
    notes,
    performedBy,
  });

  // Task #1883 — rikere audit i inventory_event (before/after-snapshot).
  // stock_adjustments beholdes for bakover-kompatibilitet med eksisterende
  // admin-vy.
  await executor.execute(sql`
    INSERT INTO inventory_event
      (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
    VALUES
      (${performedBy}, ${sku}, ${warehouseId}, ${delta}, ${beforeQty}, ${afterQty}, ${beforeVersion}, ${afterVersion}, ${reason}, ${reference}, ${notes})
  `);
}

// Slår opp aktuell tilgjengelig (quantity − reserved) for én SKU på en
// gitt lokasjon. Returnerer 0 hvis ingen rad finnes ennå. Brukes til å
// validere at vi ikke shipper mer enn vi har — kritisk for å bevare
// stock-conservation invarianten ved overføringer.
async function getAvailableStock(warehouseId: string, sku: string): Promise<number> {
  const rows = await db.execute<{ available: number }>(sql`
    SELECT GREATEST(0, COALESCE(quantity, 0) - COALESCE(reserved, 0)) AS available
    FROM stock_per_warehouse
    WHERE warehouse_id = ${warehouseId} AND sku = ${sku}
    LIMIT 1
  `);
  const r = (rows as { rows?: Array<{ available: number | string }> }).rows ?? [];
  if (r.length === 0) return 0;
  const a = r[0].available;
  return typeof a === "number" ? a : Number(a) || 0;
}

// Task #1883 — Test-only re-eksport. Vi vil ikke gjøre `applyStockMovement`
// til en del av det offentlige API-et (det forutsetter at kallere kjenner
// til `inventory_event` + version-bumping), men integrasjons-testen for
// race + rollback må kunne kalle helperen direkte. Suffikset signaliserer
// "ikke for produksjonskode".
export const applyStockMovementForTests = applyStockMovement;
