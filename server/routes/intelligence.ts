import type { Express, Request, Response } from "express";
import { storage } from "../storage";
import { requireAdmin, currentSessionFrontId } from "../auth";
import { clampInt, parseIncludeAdmin } from "./shared";
import { db } from "../db";
import { orders, orderItems, audienceSegments, audienceSegmentHistory, audienceSegmentMembers, audienceSegmentEvents, audienceSegmentDailySizeSnapshots, audienceSegmentTriggers, dataExportAudit, audienceSyncRuns, insertAudienceSegmentSchema, subscriptions, customers, customerHistory, communicationLogs, pageViews, funnelEvents, touchpoints, sessions, products, productImages, productInventory, productEconomics, productReviews, wooSyncLog, behavioralProfiles, behavioralSessionMetrics, signalEventBuffer, identityNodes, identityEdges, stockPerWarehouse, warehouses, articles, campaignPages, campaignLandingBlocks, subscriptionCampaigns, marketingFlows, automationFlows, crossChannelSends, adCampaigns } from "@shared/schema";
import { eq, sql, count, desc, or, and, inArray, gte, lte, isNull, type SQLWrapper } from "drizzle-orm";
import multer from "multer";
import { z } from "zod";
import { withCacheInvalidation } from "../services/cache-invalidation";
import { InventoryVersionMismatchError } from "../services/inventory-service";

import {
  handleFraudReviewApprove,
  handleFraudReviewReject,
  processBulkOrderAction,
  getBadgeCounts,
  getActionItems,
  mapVisitorProfile,
  generateCustomerInsights,
  generateFraudInsights,
  generateFraudAssessment,
  retryWooCommerceOrder,
  importFraudCsv,
} from "../services/intelligence-service";

import {
  estimateSegmentSize,
  previewSegment,
  syncSegment,
  exportSegmentCsv,
  seedDefaultSegments,
  querySegmentCustomers,
} from "../services/segment-service";

export function registerIntelligenceRoutes(app: Express) {

  // Combined activity stream — last orders + new customers + new reviews in one timeline
  app.get("/api/admin/activity-stream", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 20, 1, 100);

      const recentOrders = await db.select({
        id: orders.id,
        ts: orders.createdAt,
        firstName: orders.firstName,
        lastName: orders.lastName,
        orderValue: orders.orderValue,
        status: orders.status,
      }).from(orders).orderBy(desc(orders.createdAt)).limit(limit);

      const recentCustomers = await db.select({
        id: customers.id,
        ts: customers.createdAt,
        firstName: customers.firstName,
        lastName: customers.lastName,
        phone: customers.phone,
      }).from(customers).orderBy(desc(customers.createdAt)).limit(limit);

      const recentReviews = await db.select({
        id: productReviews.id,
        ts: productReviews.createdAt,
        customerName: productReviews.customerName,
        rating: productReviews.rating,
        status: productReviews.status,
      }).from(productReviews).orderBy(desc(productReviews.createdAt)).limit(limit);

      type ActivityEvent = {
        id: string;
        kind: "order" | "customer" | "review";
        ts: string;
        label: string;
        sub: string;
        hub: "nettbutikk" | "innhold";
        link: string;
      };

      const events: ActivityEvent[] = [];

      for (const o of recentOrders) {
        const name = `${(o.firstName || "").trim()} ${(o.lastName || "").trim()}`.trim() || "Ukjent kunde";
        events.push({
          id: `order:${o.id}`,
          kind: "order",
          ts: (o.ts ?? new Date()).toISOString(),
          label: `Ny ordre fra ${name}`,
          sub: `${(o.orderValue ?? 0).toLocaleString("nb-NO")} kr · ${o.status ?? "ukjent"}`,
          hub: "nettbutikk",
          link: `/admin/p/OrdreDetalj?id=${o.id}`,
        });
      }

      for (const c of recentCustomers) {
        const name = `${(c.firstName || "").trim()} ${(c.lastName || "").trim()}`.trim() || c.phone;
        events.push({
          id: `customer:${c.id}`,
          kind: "customer",
          ts: (c.ts ?? new Date()).toISOString(),
          label: `Ny kunde: ${name}`,
          sub: c.phone,
          hub: "nettbutikk",
          link: `/admin/salg/kunder/${c.id}`,
        });
      }

      for (const r of recentReviews) {
        events.push({
          id: `review:${r.id}`,
          kind: "review",
          ts: (r.ts ?? new Date()).toISOString(),
          label: `Ny anmeldelse fra ${r.customerName}`,
          sub: `${r.rating}★ · ${r.status ?? "pending"}`,
          hub: "innhold",
          link: `/admin/p/Anmeldelser?id=${r.id}`,
        });
      }

      events.sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());
      res.json(events.slice(0, limit));
    } catch (error) {
      console.error("Activity stream error:", error);
      res.status(500).json({ error: "Kunne ikke hente aktivitetsstrøm" });
    }
  });

  // Task #167 — La administratorer endre lagerterskel (low_stock_threshold)
  // og evt. utløpsdato per SKU direkte fra Lager-siden. Standardverdien
  // (10) settes ved første WooCommerce-synk, og PATCHen overlever
  // etterfølgende synker fordi `syncInventory()` aldri overskriver
  // `lowStockThreshold`/`expiresAt` på UPDATE (kun stock/status/manageStock).
  app.patch("/api/admin/inventory/:sku", requireAdmin, async (req, res) => {
    try {
      const sku = String(req.params.sku || "").trim();
      if (!sku) {
        return res.status(400).json({ error: "Mangler SKU" });
      }

      // Tillat enten lowStockThreshold, expiresAt (ISO eller null), eller begge.
      // expiresAt = null betyr "fjern utløpsdato".
      // Task #1887 — `expectedVersion` aktiverer optimistic-locking-guard
      // mot `product_inventory.version`. Når satt og DB-versjonen er
      // forskjellig, returnerer vi 409 INVENTORY_VERSION_MISMATCH istedenfor
      // å overskrive en parallell endring (samme mønster som
      // /api/admin/inventory/adjustments i inventory-v2.ts).
      const bodySchema = z.object({
        lowStockThreshold: z.coerce.number().int().min(0).max(1_000_000).optional(),
        expiresAt: z.union([
          z.string().datetime({ offset: true }),
          z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          z.null(),
        ]).optional(),
        expectedVersion: z.number().int().nonnegative().optional(),
      }).refine((v) => v.lowStockThreshold !== undefined || v.expiresAt !== undefined, {
        message: "Må sende lowStockThreshold eller expiresAt",
      });

      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Ugyldig input", details: parsed.error.flatten() });
      }

      const updates: Partial<typeof productInventory.$inferInsert> = { updatedAt: new Date() };
      if (parsed.data.lowStockThreshold !== undefined) {
        updates.lowStockThreshold = parsed.data.lowStockThreshold;
      }
      if (parsed.data.expiresAt !== undefined) {
        updates.expiresAt = parsed.data.expiresAt === null ? null : new Date(parsed.data.expiresAt);
      }
      const expectedVersion = parsed.data.expectedVersion;

      // Task #1883 — Tidligere glemte denne PATCHen å kalle
      // `invalidateStorefrontProductsCache()` selv om endring av
      // `lowStockThreshold` påvirker `inStock`-utlededelsen i
      // `mapRow()` (når terskel-svinging tar et produkt inn/ut av
      // "lite på lager"-varsling). Vi pakker mutasjonen i den nye
      // helperen så scope-en er eksplisitt og lint-scriptet kan
      // verifisere kontrakten på tvers av alle inventory-mutasjoner.
      // Task #1887 — bumper også `version` og logger til
      // `inventory_event` slik at endringen er sporbar og parallelle
      // skrivinger kan oppdages.
      const row = await withCacheInvalidation("inventory", async () => {
        // Snapshot før-tilstand for audit + version-conflict-check.
        const [before] = await db.select({
          sku: productInventory.sku,
          stockQuantity: productInventory.stockQuantity,
          version: productInventory.version,
        }).from(productInventory).where(eq(productInventory.sku, sku)).limit(1);
        if (!before) return { conflict: false as const, row: undefined };
        if (expectedVersion !== undefined && before.version !== expectedVersion) {
          return { conflict: true as const, currentVersion: before.version };
        }

        const [updated] = await db.update(productInventory)
          .set({ ...updates, version: sql`${productInventory.version} + 1` })
          .where(
            and(
              eq(productInventory.sku, sku),
              expectedVersion !== undefined
                ? eq(productInventory.version, expectedVersion)
                : sql`true`,
            ),
          )
          .returning({
            sku: productInventory.sku,
            lowStockThreshold: productInventory.lowStockThreshold,
            expiresAt: productInventory.expiresAt,
            stockQuantity: productInventory.stockQuantity,
            version: productInventory.version,
          });

        if (!updated) {
          // Konflikt etter snapshot (race mellom select og update).
          const [latest] = await db.select({ version: productInventory.version })
            .from(productInventory).where(eq(productInventory.sku, sku)).limit(1);
          return { conflict: true as const, currentVersion: latest?.version ?? -1 };
        }

        await db.execute(sql`
          INSERT INTO inventory_event
            (actor, sku, warehouse_id, delta, before_qty, after_qty, before_version, after_version, reason, reference, notes)
          VALUES
            (${"admin"}, ${sku}, NULL, 0, ${before.stockQuantity}, ${updated.stockQuantity}, ${before.version}, ${updated.version}, ${"threshold_update"}, NULL, NULL)
        `);

        return { conflict: false as const, row: updated };
      });

      if (row.conflict) {
        throw new InventoryVersionMismatchError(sku, expectedVersion ?? -1, row.currentVersion);
      }
      if (!row.row) {
        return res.status(404).json({ error: "SKU ikke funnet", sku });
      }

      res.json({
        sku: row.row.sku,
        lowStockThreshold: Number(row.row.lowStockThreshold ?? 0),
        expiresAt: row.row.expiresAt ? row.row.expiresAt.toISOString() : null,
        version: row.row.version,
      });
    } catch (error) {
      if (error instanceof InventoryVersionMismatchError) {
        return res.status(409).json({
          error_code: "INVENTORY_VERSION_MISMATCH",
          error: error.message,
          sku: error.sku,
          currentVersion: error.currentVersion,
        });
      }
      console.error("Update inventory threshold error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere lagerterskel" });
    }
  });

  // Inventory alerts — products with low/expiring stock.
  // Reads from the `product_inventory` table populated by the periodic
  // WooCommerce inventory sync (server/scheduler/ecommerce-jobs.ts ::
  // processInventorySync). Returns synced=false only when no successful
  // inventory sync has ever run, so the UI can show an "ikke synkronisert"
  // state. Otherwise emits real "lite på lager", "utsolgt" and "utløper snart"
  // rows.
  app.get("/api/admin/inventory/alerts", requireAdmin, async (req, res) => {
    try {
      type Alert = {
        productId: string;
        productName: string;
        sku: string;
        stock: number;
        threshold: number;
        severity: "low" | "out" | "expiring";
        expiresAt?: string;
      };

      const [latestInventorySync] = await db.select({
        syncType: wooSyncLog.syncType,
        status: wooSyncLog.status,
        startedAt: wooSyncLog.startedAt,
      }).from(wooSyncLog)
        .where(sql`${wooSyncLog.syncType} IN ('inventory', 'products', 'product') AND ${wooSyncLog.status} = 'success'`)
        .orderBy(desc(wooSyncLog.startedAt))
        .limit(1);

      if (!latestInventorySync) {
        return res.json({
          synced: false,
          alerts: [] as Alert[],
          lastSyncedAt: null,
          message: "Lagersynk er ikke konfigurert. Kjør WooCommerce-lagersynk for å se varsler.",
        });
      }

      // 30-day expiry horizon for "expiring" severity.
      const expiryHorizon = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

      // Task #978 — Filtrer per front for partner-admins. Etter Task #717/#727/#736
      // er hvert `warehouse` koblet til en `front_id`, og lagerbeholdning ligger
      // i `stock_per_warehouse`. For en partner-admin (frontId i sesjon) bygger
      // vi en per-SKU-sum av beholdning kun fra deres egne lagre, og bruker den
      // summen mot `lowStockThreshold`. SKUer som kun har lager i andre fronter
      // skal ikke gi varsel hos partneren. Super-admin (frontId=null) ser alle
      // SKUer som før.
      const sessionFrontId = currentSessionFrontId(req);

      let rows: Array<{
        id: string;
        sku: string;
        productName: string;
        stockQuantity: number;
        lowStockThreshold: number;
        stockStatus: string;
        manageStock: boolean;
        expiresAt: Date | null;
      }>;

      if (sessionFrontId) {
        // Per-front sum av stock_per_warehouse for SKUer der partner-fronten
        // faktisk har minst ett lager med en rad for SKU-en.
        const frontStockRows = await db.select({
          id: productInventory.id,
          sku: productInventory.sku,
          productName: productInventory.productName,
          frontStock: sql<number>`coalesce(sum(${stockPerWarehouse.quantity}), 0)::int`,
          lowStockThreshold: productInventory.lowStockThreshold,
          stockStatus: productInventory.stockStatus,
          manageStock: productInventory.manageStock,
          expiresAt: productInventory.expiresAt,
        }).from(productInventory)
          .innerJoin(stockPerWarehouse, eq(stockPerWarehouse.sku, productInventory.sku))
          .innerJoin(warehouses, eq(warehouses.id, stockPerWarehouse.warehouseId))
          .where(eq(warehouses.frontId, sessionFrontId))
          .groupBy(
            productInventory.id,
            productInventory.sku,
            productInventory.productName,
            productInventory.lowStockThreshold,
            productInventory.stockStatus,
            productInventory.manageStock,
            productInventory.expiresAt,
          );

        rows = frontStockRows
          .filter((r) => {
            const stock = Number(r.frontStock ?? 0);
            const threshold = Number(r.lowStockThreshold ?? 0);
            const isOut = stock <= 0;
            const isLow = r.manageStock && stock <= threshold;
            const isExpiring = r.expiresAt !== null && r.expiresAt.getTime() <= expiryHorizon.getTime();
            return isOut || isLow || isExpiring;
          })
          .map((r) => ({
            id: r.id,
            sku: r.sku,
            productName: r.productName,
            stockQuantity: Number(r.frontStock ?? 0),
            lowStockThreshold: Number(r.lowStockThreshold ?? 0),
            // Når front-summen er 0 markerer vi som outofstock for fronten,
            // uavhengig av WooCommerce-status (som er global).
            stockStatus: Number(r.frontStock ?? 0) <= 0 ? "outofstock" : r.stockStatus,
            manageStock: r.manageStock,
            expiresAt: r.expiresAt,
          }))
          .sort((a, b) => a.stockQuantity - b.stockQuantity);
      } else {
        rows = await db.select({
          id: productInventory.id,
          sku: productInventory.sku,
          productName: productInventory.productName,
          stockQuantity: productInventory.stockQuantity,
          lowStockThreshold: productInventory.lowStockThreshold,
          stockStatus: productInventory.stockStatus,
          manageStock: productInventory.manageStock,
          expiresAt: productInventory.expiresAt,
        }).from(productInventory)
          .where(
            or(
              eq(productInventory.stockStatus, "outofstock"),
              and(
                eq(productInventory.manageStock, true),
                lte(productInventory.stockQuantity, productInventory.lowStockThreshold),
              ),
              and(
                sql`${productInventory.expiresAt} IS NOT NULL`,
                lte(productInventory.expiresAt, expiryHorizon),
              ),
            ),
          )
          .orderBy(productInventory.stockQuantity);
      }

      const alerts: Alert[] = rows.map((r) => {
        let severity: Alert["severity"] = "low";
        if (r.stockStatus === "outofstock" || r.stockQuantity <= 0) {
          severity = "out";
        } else if (r.expiresAt && r.expiresAt.getTime() <= expiryHorizon.getTime()) {
          severity = "expiring";
        }
        return {
          productId: r.id,
          productName: r.productName,
          sku: r.sku,
          stock: Number(r.stockQuantity ?? 0),
          threshold: Number(r.lowStockThreshold ?? 0),
          severity,
          ...(r.expiresAt ? { expiresAt: r.expiresAt.toISOString() } : {}),
        };
      });

      res.json({
        synced: true,
        alerts,
        lastSyncedAt: latestInventorySync.startedAt?.toISOString() ?? null,
        message: alerts.length === 0 ? "Ingen produkter under terskel." : `${alerts.length} produkt(er) trenger oppmerksomhet.`,
      });
    } catch (error) {
      console.error("Inventory alerts error:", error);
      res.status(500).json({ error: "Kunne ikke hente lagervarsler" });
    }
  });

  app.get("/api/admin/products", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 500);
      const search = String(req.query.search ?? "").trim();
      // Task #1885 — Server-side cursor-paginering. Når `cursor` er sendt
      // returnerer vi `{ rows, nextCursor }`-form for useInfiniteQuery,
      // ellers beholder vi den eksisterende flate array-responsen for
      // bakoverkompatibilitet med den gamle Produkter.tsx hooken.
      const cursorRaw = String(req.query.cursor ?? "").trim();
      const useCursor = cursorRaw.length > 0 || String(req.query.paginate ?? "") === "cursor";
      const statusFilter = String(req.query.status ?? "").trim();
      let cursorUpdatedAt: Date | null = null;
      let cursorId: string | null = null;
      if (cursorRaw.length > 0) {
        try {
          const decoded = JSON.parse(Buffer.from(cursorRaw, "base64url").toString("utf8")) as { u?: string; i?: string };
          if (decoded?.u) cursorUpdatedAt = new Date(decoded.u);
          if (decoded?.i) cursorId = decoded.i;
        } catch {
          // Ugyldig cursor → start fra toppen.
        }
      }
      // Task #1424 — `missingImage=true` filtrerer katalogen til kun
      // produkter uten bilder slik at admin kan jobbe seg gjennom
      // etterslepet av bildeløse produkter uten å skumme hele listen.
      const missingImage = String(req.query.missingImage ?? "").toLowerCase() === "true";
      // Task #958 — inkluder primær-bilde-URL i listen så Produkter-grid-en
      // kan vise ekte produktbilder i stedet for gradient-plassholdere
      // uten N+1-kall mot /images-routen. Vi velger primær-flagget først,
      // deretter sortOrder og createdAt for stabil rangering — samme
      // sortering som `fetchProductImages` i storefront-storaget.
      const primaryImageUrl = sql<string | null>`(
        SELECT ${productImages.url}
        FROM ${productImages}
        WHERE ${productImages.productId} = ${products.id}
          AND ${productImages.deletedAt} IS NULL
        ORDER BY ${productImages.isPrimary} DESC,
                 ${productImages.sortOrder} ASC,
                 ${productImages.createdAt} ASC
        LIMIT 1
      )`.as("primary_image_url");
      const baseQuery = db.select({
        id: products.id,
        name: products.name,
        slug: products.slug,
        description: products.description,
        status: products.status,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
        basePriceOre: products.basePriceOre,
        compareAtPriceOre: products.compareAtPriceOre,
        costPriceOre: products.costPriceOre,
        costBasisSource: products.costBasisSource,
        currency: products.currency,
        primaryImageUrl,
      }).from(products);
      // Task #1424 — `missingImage`-filteret bruker NOT EXISTS mot
      // `productImages` slik at vi treffer eksakt det samme datagrunnlaget
      // som badge-en "Mangler bilde" i grid-en (rad uten primaryImageUrl).
      const missingImageCond = sql`NOT EXISTS (
        SELECT 1 FROM ${productImages}
        WHERE ${productImages.productId} = ${products.id}
          AND ${productImages.deletedAt} IS NULL
      )`;
      const searchCond = search.length > 0
        ? or(
            sql`${products.name} ILIKE ${"%" + search + "%"}`,
            sql`${products.slug} ILIKE ${"%" + search + "%"}`,
          )
        : undefined;
      const statusCond = statusFilter && ["active", "draft", "archived"].includes(statusFilter)
        ? eq(products.status, statusFilter)
        : undefined;
      const cursorCond = cursorUpdatedAt && cursorId
        ? sql`(${products.updatedAt}, ${products.id}) < (${cursorUpdatedAt.toISOString()}::timestamptz, ${cursorId})`
        : undefined;
      const candidateConds = [missingImage ? missingImageCond : undefined, searchCond, statusCond, cursorCond];
      const conds: SQLWrapper[] = candidateConds.filter((c): c is SQLWrapper => c !== undefined && c !== null);
      const whereCond = conds.length === 0 ? undefined : conds.length === 1 ? conds[0] : and(...conds);
      // Hent +1 for å avgjøre om det finnes flere sider.
      const fetchLimit = useCursor ? limit + 1 : limit;
      const rawRows = whereCond
        ? await baseQuery.where(whereCond).orderBy(desc(products.updatedAt), desc(products.id)).limit(fetchLimit)
        : await baseQuery.orderBy(desc(products.updatedAt), desc(products.id)).limit(fetchLimit);
      const hasMore = useCursor && rawRows.length > limit;
      const rows = hasMore ? rawRows.slice(0, limit) : rawRows;

      // Task #949 — Beriker hver produktrad med `primaryImageUrl` slik at
      // admin-tabellen kan vise et thumbnail uten å åpne drawer per rad.
      // Vi henter primærbilde først; hvis ingen er markert primær brukes
      // bildet med lavest sortOrder (jf. fallback i drawer/storefront).
      // Task #1702 — i samme batch teller vi `imageCount` og
      // `missingAltCount` (bilder uten alt-tekst, dvs. NULL eller bare
      // whitespace) slik at produktlisten kan vise alt-tekst-gjeld og
      // tilby filter/kvikk-batch uten å åpne hvert produkt.
      let imageMap = new Map<string, string>();
      const imageCountMap = new Map<string, number>();
      const missingAltCountMap = new Map<string, number>();
      if (rows.length > 0) {
        const ids = rows.map((r) => r.id);
        const imageRows = await db.select({
          productId: productImages.productId,
          url: productImages.url,
          alt: productImages.alt,
          isPrimary: productImages.isPrimary,
          sortOrder: productImages.sortOrder,
        }).from(productImages)
          .where(and(inArray(productImages.productId, ids), isNull(productImages.deletedAt)));
        // Velg primær først, ellers laveste sortOrder, ellers første treff.
        const grouped = new Map<string, { url: string; isPrimary: boolean; sortOrder: number }>();
        for (const img of imageRows) {
          imageCountMap.set(img.productId, (imageCountMap.get(img.productId) ?? 0) + 1);
          if (!img.alt || img.alt.trim().length === 0) {
            missingAltCountMap.set(img.productId, (missingAltCountMap.get(img.productId) ?? 0) + 1);
          }
          const cur = grouped.get(img.productId);
          if (!cur) {
            grouped.set(img.productId, { url: img.url, isPrimary: img.isPrimary, sortOrder: img.sortOrder });
            continue;
          }
          if (img.isPrimary && !cur.isPrimary) {
            grouped.set(img.productId, { url: img.url, isPrimary: img.isPrimary, sortOrder: img.sortOrder });
          } else if (img.isPrimary === cur.isPrimary && img.sortOrder < cur.sortOrder) {
            grouped.set(img.productId, { url: img.url, isPrimary: img.isPrimary, sortOrder: img.sortOrder });
          }
        }
        imageMap = new Map(Array.from(grouped.entries()).map(([k, v]) => [k, v.url]));
      }

      const enriched = rows.map((r) => ({
        ...r,
        primaryImageUrl: imageMap.get(r.id) ?? null,
        imageCount: imageCountMap.get(r.id) ?? 0,
        missingAltCount: missingAltCountMap.get(r.id) ?? 0,
        // Task #1882 — Margin = (basePrice - costPrice) / basePrice. Beregnes
        // server-side så hver UI-konsument får samme tall (ingen avrundings-
        // diskrepans mellom katalog-grid, drawer og rapporter).
        marginPct: r.basePriceOre && r.basePriceOre > 0 && r.costPriceOre !== null
          ? Number((((r.basePriceOre - r.costPriceOre) / r.basePriceOre) * 100).toFixed(1))
          : null,
      }));
      if (useCursor) {
        const last = enriched[enriched.length - 1];
        const nextCursor = hasMore && last
          ? Buffer.from(JSON.stringify({ u: new Date(last.updatedAt as Date).toISOString(), i: last.id }), "utf8").toString("base64url")
          : null;
        res.json({ rows: enriched, nextCursor });
      } else {
        res.json(enriched);
      }
    } catch (error) {
      console.error("Get products error:", error);
      res.status(500).json({ error: "Kunne ikke hente produkter" });
    }
  });

  // Task #1885 — Slug-unikhetssjekk for nye/eksisterende produkter.
  // Returnerer `{ available: boolean, conflictsWith?: string }` så
  // skjemaet kan vise inline-feedback før POST/PUT.
  app.get("/api/admin/products/check-slug", requireAdmin, async (req, res) => {
    try {
      const slug = String(req.query.slug ?? "").trim().toLowerCase();
      const excludeId = String(req.query.excludeId ?? "").trim();
      if (!slug) {
        res.status(400).json({ error: "Mangler slug" });
        return;
      }
      const [row] = await db.select({ id: products.id, name: products.name })
        .from(products).where(eq(products.slug, slug)).limit(1);
      if (!row || (excludeId && row.id === excludeId)) {
        res.json({ available: true });
        return;
      }
      res.json({ available: false, conflictsWith: row.name });
    } catch (error) {
      console.error("Check slug error:", error);
      res.status(500).json({ error: "Kunne ikke validere slug" });
    }
  });

  // Task #1885 — Topp-/bunn-selgere siste N dager basert på order_items.
  // Returnerer `{ hot, slow }`-lister med 5 produkter hver, sortert etter
  // antall solgte enheter siste perioden.
  app.get("/api/admin/products/sales-leaderboard", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 30, 1, 365);
      const limit = clampInt(req.query.limit as string | undefined, 5, 1, 50);
      const since = new Date();
      since.setDate(since.getDate() - days);
      const sold = await db.select({
        productId: orderItems.productId,
        productName: orderItems.productName,
        productSlug: orderItems.productSlug,
        unitsSold: sql<number>`sum(${orderItems.quantity})::int`,
        revenueOre: sql<number>`sum(${orderItems.unitPrice} * ${orderItems.quantity})::bigint`,
      })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(and(
          gte(orders.createdAt, since),
          sql`${orders.status} NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')`,
        ))
        .groupBy(orderItems.productId, orderItems.productName, orderItems.productSlug);
      const sortedDesc = [...sold].sort((a, b) => Number(b.unitsSold) - Number(a.unitsSold));
      const sortedAsc = [...sold].sort((a, b) => Number(a.unitsSold) - Number(b.unitsSold));
      // For "slow": ta også med aktive produkter med 0 salg
      const allActive = await db.select({ id: products.id, name: products.name, slug: products.slug })
        .from(products).where(eq(products.status, "active"));
      const sellerIds = new Set(sold.map((r) => r.productId));
      const zeroSellers = allActive
        .filter((p) => !sellerIds.has(p.id))
        .map((p) => ({ productId: p.id, productName: p.name, productSlug: p.slug, unitsSold: 0, revenueOre: 0 }));
      const slow = [...zeroSellers, ...sortedAsc].slice(0, limit);
      res.json({
        days,
        hot: sortedDesc.slice(0, limit).map((r) => ({ ...r, unitsSold: Number(r.unitsSold), revenueOre: Number(r.revenueOre) })),
        slow: slow.map((r) => ({ ...r, unitsSold: Number(r.unitsSold), revenueOre: Number(r.revenueOre) })),
      });
    } catch (error) {
      console.error("Sales leaderboard error:", error);
      res.status(500).json({ error: "Kunne ikke hente salgs-leaderboard" });
    }
  });

  // Task #1885 — Lager-prediksjon: estimat for antall dager med lager
  // basert på snitt-salg siste 30 dager. Returnerer alle produkter med
  // lager < 60 dager fremover, sortert etter mest kritiske først.
  app.get("/api/admin/products/inventory-prediction", requireAdmin, async (req, res) => {
    try {
      const lookbackDays = clampInt(req.query.lookbackDays as string | undefined, 30, 7, 180);
      const horizonDays = clampInt(req.query.horizonDays as string | undefined, 60, 7, 365);
      const since = new Date();
      since.setDate(since.getDate() - lookbackDays);
      const sales = await db.select({
        productId: orderItems.productId,
        productSlug: orderItems.productSlug,
        sku: orderItems.sku,
        units: sql<number>`sum(${orderItems.quantity})::int`,
      })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(and(
          gte(orders.createdAt, since),
          sql`${orders.status} NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')`,
        ))
        .groupBy(orderItems.productId, orderItems.productSlug, orderItems.sku);

      const inventoryRows = await db.select({
        sku: productInventory.sku,
        productId: productInventory.productId,
        productName: productInventory.productName,
        stockQuantity: productInventory.stockQuantity,
        lowStockThreshold: productInventory.lowStockThreshold,
      }).from(productInventory);

      const velocityById = new Map<string, number>();
      const velocityBySku = new Map<string, number>();
      for (const s of sales) {
        const perDay = Number(s.units) / lookbackDays;
        if (s.productId) velocityById.set(s.productId, (velocityById.get(s.productId) ?? 0) + perDay);
        if (s.sku) velocityBySku.set(s.sku, (velocityBySku.get(s.sku) ?? 0) + perDay);
      }

      const predictions = inventoryRows.map((inv) => {
        const v = (inv.productId ? velocityById.get(inv.productId) : 0) ?? velocityBySku.get(inv.sku) ?? 0;
        const daysOfStock = v > 0 ? Math.floor(inv.stockQuantity / v) : null;
        const stockoutAt = daysOfStock !== null
          ? new Date(Date.now() + daysOfStock * 86400000).toISOString()
          : null;
        let severity: "ok" | "warn" | "crit" = "ok";
        if (daysOfStock !== null && daysOfStock <= 7) severity = "crit";
        else if (daysOfStock !== null && daysOfStock <= 21) severity = "warn";
        else if (inv.stockQuantity <= inv.lowStockThreshold) severity = "warn";
        return {
          sku: inv.sku,
          productId: inv.productId,
          productName: inv.productName,
          stockQuantity: inv.stockQuantity,
          velocityPerDay: Number(v.toFixed(2)),
          daysOfStock,
          stockoutAt,
          severity,
        };
      });

      const filtered = predictions
        .filter((p) => p.daysOfStock !== null && p.daysOfStock <= horizonDays)
        .sort((a, b) => (a.daysOfStock ?? Infinity) - (b.daysOfStock ?? Infinity));

      res.json({ lookbackDays, horizonDays, items: filtered });
    } catch (error) {
      console.error("Inventory prediction error:", error);
      res.status(500).json({ error: "Kunne ikke hente lager-prediksjon" });
    }
  });

  // Task #1885 — Missing-data-strip: aggregerer hvor mange produkter
  // som mangler hva (bilde, beskrivelse, pris, alt-tekst) for visning
  // som rød/gul stripe øverst i Produkter-siden.
  app.get("/api/admin/products/missing-data-stats", requireAdmin, async (_req, res) => {
    try {
      const [agg] = await db.select({
        total: count(),
        missingImage: sql<number>`count(*) filter (where not exists (
          select 1 from ${productImages} where ${productImages.productId} = ${products.id}
        ))`,
        missingDescription: sql<number>`count(*) filter (where ${products.description} IS NULL OR length(trim(${products.description})) = 0)`,
        missingPrice: sql<number>`count(*) filter (where ${products.basePriceOre} IS NULL)`,
      }).from(products).where(eq(products.status, "active"));

      const [altAgg] = await db.select({
        productsWithMissingAlt: sql<number>`count(distinct ${productImages.productId}) filter (where ${productImages.alt} IS NULL OR length(trim(${productImages.alt})) = 0)`,
        totalMissingAltImages: sql<number>`count(*) filter (where ${productImages.alt} IS NULL OR length(trim(${productImages.alt})) = 0)`,
      }).from(productImages);

      res.json({
        totalActive: Number(agg?.total || 0),
        missingImage: Number(agg?.missingImage || 0),
        missingDescription: Number(agg?.missingDescription || 0),
        missingPrice: Number(agg?.missingPrice || 0),
        productsWithMissingAlt: Number(altAgg?.productsWithMissingAlt || 0),
        totalMissingAltImages: Number(altAgg?.totalMissingAltImages || 0),
      });
    } catch (error) {
      console.error("Missing data stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente missing-data" });
    }
  });

  // Task #1885 — Bulk-handlinger: sett status og/eller pris på flere
  // produkter samtidig. Returnerer antall oppdaterte rader.
  // Task #1885 — Bulk-handlinger:
  //   - status (active/draft/archived)
  //   - pris: enten absolutt (`basePriceOre`) eller delta i øre
  //     (`priceDeltaOre`, kan være negativt) eller prosent
  //     (`pricePercent`, f.eks. -10 for 10% rabatt). Pris låses til ≥ 0.
  app.post("/api/admin/products/bulk-update", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        ids: z.array(z.string().min(1)).min(1).max(500),
        status: z.enum(["active", "draft", "archived"]).optional(),
        basePriceOre: z.number().int().nonnegative().optional(),
        priceDeltaOre: z.number().int().optional(),
        pricePercent: z.number().min(-100).max(1000).optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const { ids, status, basePriceOre, priceDeltaOre, pricePercent } = parsed.data;
      const priceOps = [basePriceOre, priceDeltaOre, pricePercent].filter((v) => v !== undefined).length;
      if (priceOps > 1) {
        res.status(400).json({ error: "Velg kun én pris-operasjon (absolutt, delta eller prosent)" });
        return;
      }
      if (status === undefined && priceOps === 0) {
        res.status(400).json({ error: "Ingen endringer angitt" });
        return;
      }
      // Hvis vi gjør delta/prosent må vi lese eksisterende priser først.
      // Task #1907 — pakker hele bulk-mutasjonen i
      // withCacheInvalidation("products") så storefront-list-cachen
      // bumpes etter commit. Tidligere lint kjørte per fil og
      // godkjente denne handler-en falskt fordi en annen PATCH-rute
      // i samme fil bruker helperen.
      const updatedIds: string[] = await withCacheInvalidation(
        "products",
        async () => {
          const collected: string[] = [];
          if (priceDeltaOre !== undefined || pricePercent !== undefined) {
            const rows = await db.select({ id: products.id, basePriceOre: products.basePriceOre })
              .from(products).where(inArray(products.id, ids));
            for (const row of rows) {
              const current = row.basePriceOre ?? 0;
              let next = current;
              if (priceDeltaOre !== undefined) next = current + priceDeltaOre;
              else if (pricePercent !== undefined) next = Math.round(current * (1 + pricePercent / 100));
              if (next < 0) next = 0;
              const updates: Record<string, unknown> = { updatedAt: new Date(), basePriceOre: next };
              if (status !== undefined) updates.status = status;
              await db.update(products).set(updates).where(eq(products.id, row.id));
              collected.push(row.id);
            }
          } else {
            const updates: Record<string, unknown> = { updatedAt: new Date() };
            if (status !== undefined) updates.status = status;
            if (basePriceOre !== undefined) updates.basePriceOre = basePriceOre;
            const updated = await db.update(products).set(updates).where(inArray(products.id, ids)).returning({ id: products.id });
            for (const u of updated) collected.push(u.id);
          }
          return collected;
        },
      );
      res.json({ updated: updatedIds.length, ids: updatedIds });
    } catch (error) {
      console.error("Bulk update error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere produkter" });
    }
  });

  // Task #1885 — CSV-eksport av valgte produkter (eller hele katalogen
  // hvis `ids` er tom). Brukes av bulk-baren og av admin som vil dele
  // katalog-utdrag med leverandør / regnskap.
  app.post("/api/admin/products/export-csv", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({ ids: z.array(z.string().min(1)).max(5000).optional() });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const ids = parsed.data.ids;
      const rows = (ids && ids.length > 0)
        ? await db.select().from(products).where(inArray(products.id, ids))
        : await db.select().from(products).limit(5000);
      const escape = (v: unknown): string => {
        if (v === null || v === undefined) return "";
        const s = String(v).replace(/"/g, '""');
        return /[",\n\r;]/.test(s) ? `"${s}"` : s;
      };
      const header = ["id", "slug", "name", "status", "base_price_ore", "currency", "updated_at"].join(",");
      const lines = rows.map((r) => [
        escape(r.id), escape(r.slug), escape(r.name), escape(r.status),
        escape(r.basePriceOre ?? ""), escape(r.currency), escape(r.updatedAt instanceof Date ? r.updatedAt.toISOString() : r.updatedAt),
      ].join(","));
      const csv = [header, ...lines].join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="produkter-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send(csv);
    } catch (error) {
      console.error("Bulk CSV export error:", error);
      res.status(500).json({ error: "Kunne ikke eksportere CSV" });
    }
  });

  // Task #1885 — Produkt-kategorier (DB-basert; erstatter
  // hardkodet vita-pura-mapping på sikt).
  app.get("/api/admin/product-categories", requireAdmin, async (_req, res) => {
    try {
      const { productCategories, productCategoryAssignments } = await import("@shared/schema");
      const cats = await db.select().from(productCategories).orderBy(productCategories.sortOrder, productCategories.name);
      const assignments = await db.select({
        categoryId: productCategoryAssignments.categoryId,
        productId: productCategoryAssignments.productId,
      }).from(productCategoryAssignments);
      const productCount = new Map<string, number>();
      for (const a of assignments) productCount.set(a.categoryId, (productCount.get(a.categoryId) ?? 0) + 1);
      res.json({
        categories: cats.map((c) => ({ ...c, productCount: productCount.get(c.id) ?? 0 })),
      });
    } catch (error) {
      console.error("Get categories error:", error);
      res.status(500).json({ error: "Kunne ikke hente kategorier" });
    }
  });

  app.post("/api/admin/product-categories", requireAdmin, async (req, res) => {
    try {
      const { productCategories } = await import("@shared/schema");
      const schema = z.object({
        slug: z.string().min(1).max(80).regex(/^[a-z0-9-]+$/),
        name: z.string().min(1).max(120),
        description: z.string().max(500).optional().nullable(),
        sortOrder: z.number().int().optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({ error: "Ugyldig request", details: parsed.error.format() });
        return;
      }
      const [row] = await db.insert(productCategories).values({
        slug: parsed.data.slug,
        name: parsed.data.name,
        description: parsed.data.description ?? null,
        sortOrder: parsed.data.sortOrder ?? 0,
      }).returning();
      res.json({ category: row });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes("duplicate") || msg.includes("unique")) {
        res.status(409).json({ error: "Slug allerede i bruk" });
        return;
      }
      console.error("Create category error:", error);
      res.status(500).json({ error: "Kunne ikke opprette kategori" });
    }
  });

  app.get("/api/admin/products/stats", requireAdmin, async (_req, res) => {
    try {
      const [agg] = await db.select({
        total: count(),
        active: sql<number>`count(*) filter (where ${products.status} = 'active')`,
        draft: sql<number>`count(*) filter (where ${products.status} = 'draft')`,
        archived: sql<number>`count(*) filter (where ${products.status} = 'archived')`,
        // Task #1424 — antall produkter uten noe bilde, brukt som teller
        // på "Mangler bilde"-filterchipet i Produkter-katalogen.
        missingImages: sql<number>`count(*) filter (where not exists (
          select 1 from ${productImages} where ${productImages.productId} = ${products.id}
            and ${productImages.deletedAt} is null
        ))`,
      }).from(products);
      res.json({
        total: Number(agg?.total || 0),
        active: Number(agg?.active || 0),
        draft: Number(agg?.draft || 0),
        archived: Number(agg?.archived || 0),
        missingImages: Number(agg?.missingImages || 0),
      });
    } catch (error) {
      console.error("Get product stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente produktstatistikk" });
    }
  });

  // Single product detail — used by ProduktDetalj page in admin shell. The
  // identifier may be a product UUID, slug, or SKU. Returns the product row
  // plus inventory, economics and 30-day sales aggregated from order_items.
  // 404 when no product is found, so the UI shows an explicit "ikke funnet"
  // state rather than silently falling back to mock data.
  app.get("/api/admin/products/:id", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) {
        return res.status(400).json({ error: "Mangler produkt-id" });
      }

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);

      let product = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];

      if (!product && isUuid) {
        product = (await db.select().from(products).where(eq(products.id, idRaw)).limit(1))[0];
      }

      if (!product) {
        // Try matching via inventory SKU or woo_product_id, then resolve the
        // linked product row. Inventory table may not exist in some
        // environments — fall through silently if it errors.
        try {
          const [invByCode] = await db.select().from(productInventory)
            .where(or(eq(productInventory.sku, idRaw), eq(productInventory.wooProductId, idRaw)))
            .limit(1);
          if (invByCode?.productId) {
            product = (await db.select().from(products).where(eq(products.id, invByCode.productId)).limit(1))[0];
          }
        } catch (invLookupErr) {
          // Inventory table missing or query failed — try other fallbacks.
        }
      }

      if (!product) {
        return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
      }

      let inventory: typeof productInventory.$inferSelect | undefined;
      try {
        [inventory] = await db.select().from(productInventory)
          .where(eq(productInventory.productId, product.id))
          .orderBy(desc(productInventory.lastSyncedAt))
          .limit(1);
      } catch (invErr) {
        inventory = undefined;
      }

      let economics: typeof productEconomics.$inferSelect | undefined;
      try {
        [economics] = await db.select().from(productEconomics)
          .where(eq(productEconomics.productSlug, product.slug))
          .limit(1);
      } catch (econErr) {
        economics = undefined;
      }

      const since = new Date();
      since.setDate(since.getDate() - 30);
      const excluded = ["cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent"];

      const matchClauses = [eq(orderItems.productId, product.id), eq(orderItems.productSlug, product.slug)];
      if (inventory?.sku) matchClauses.push(eq(orderItems.sku, inventory.sku));

      let sales: { units: number | string | null; revenue: number | string | null; orderCount: number | string | null } | undefined;
      try {
        [sales] = await db.select({
          units: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`,
          revenue: sql<number>`COALESCE(SUM(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::int`,
          orderCount: sql<number>`COUNT(DISTINCT ${orders.id})::int`,
        })
          .from(orderItems)
          .innerJoin(orders, eq(orders.id, orderItems.orderId))
          .where(and(
            gte(orders.createdAt, since),
            sql`(${orders.status} IS NULL OR ${orders.status} NOT IN (${sql.join(excluded.map(s => sql`${s}`), sql`, `)}))`,
            or(...matchClauses)!,
          ));
      } catch (salesErr) {
        sales = undefined;
      }

      // Task #621 — produktbilder. Best-effort: hvis tabellen mangler
      // eller spørringen feiler, returner tom liste i stedet for å
      // krasje detaljvisningen.
      let images: Array<{ id: string; url: string; alt: string | null; isPrimary: boolean; sortOrder: number; createdAt: string }> = [];
      try {
        const rows = await storage.listProductImages(product.id);
        images = rows.map((row) => ({
          id: row.id,
          url: row.url,
          alt: row.alt,
          isPrimary: row.isPrimary,
          sortOrder: row.sortOrder,
          createdAt: row.createdAt,
        }));
      } catch (imgErr) {
        images = [];
      }

      res.json({
        id: product.id,
        name: product.name,
        slug: product.slug,
        description: product.description,
        status: product.status,
        createdAt: product.createdAt.toISOString(),
        updatedAt: product.updatedAt.toISOString(),
        images,
        inventory: inventory ? {
          sku: inventory.sku,
          stockQuantity: Number(inventory.stockQuantity ?? 0),
          lowStockThreshold: Number(inventory.lowStockThreshold ?? 0),
          stockStatus: inventory.stockStatus,
          manageStock: inventory.manageStock,
          expiresAt: inventory.expiresAt ? inventory.expiresAt.toISOString() : null,
          lastSyncedAt: inventory.lastSyncedAt ? inventory.lastSyncedAt.toISOString() : null,
        } : null,
        // Task #1098 + #1882 — `basePriceOre` (eksplisitt øre i kolonne-
        // navnet) lagres direkte på produktet ved store-import slik at
        // admin ser pris uten å først måtte fylle ut Pris- og Margin-Hub
        // manuelt. `currency` er nå NOT NULL DEFAULT 'NOK'.
        basePriceOre: product.basePriceOre ?? null,
        compareAtPriceOre: product.compareAtPriceOre ?? null,
        costPriceOre: product.costPriceOre ?? null,
        costBasisSource: product.costBasisSource,
        currency: product.currency,
        economics: economics ? {
          introPrice: Number(economics.introPrice ?? 0),
          monthlyPrice: Number(economics.monthlyPrice ?? 0),
          cogsPerUnit: Number(economics.cogsPerUnit ?? 0),
          shippingCostIntro: Number(economics.shippingCostIntro ?? 0),
          shippingCostRecurring: Number(economics.shippingCostRecurring ?? 0),
          platformFeePercent: Number(economics.platformFeePercent ?? 0),
          notes: economics.notes,
        } : null,
        sales30d: {
          units: Number(sales?.units ?? 0),
          revenue: Number(sales?.revenue ?? 0),
          orders: Number(sales?.orderCount ?? 0),
        },
      });
    } catch (error) {
      console.error("Get product detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente produkt" });
    }
  });

  // ------------------------------------------------------------------
  // Task #192 — Utvidet produkt-detaljdata for fanene Varianter, Lager,
  // Anmeldelser og Ytelse i ProduktDetaljDrawer. Returnerer ekte data
  // fra productInventory + stockPerWarehouse (varianter/lager),
  // productReviews (anmeldelser) og order_items aggregert per dag og
  // per `engine`/kanal (ytelse 30/90d). Hvert datasett er best-effort:
  // tabeller som mangler i miljøet faller tilbake til tomme lister i
  // stedet for å krasje hele responsen.
  // ------------------------------------------------------------------
  app.get("/api/admin/products/:id/extended", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler produkt-id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);

      let product = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
      if (!product && isUuid) {
        product = (await db.select().from(products).where(eq(products.id, idRaw)).limit(1))[0];
      }
      if (!product) {
        return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
      }

      // --- Varianter: alle inventory-rader knyttet til produktet ---
      let variants: Array<{
        id: string;
        sku: string;
        productName: string;
        stockQuantity: number;
        lowStockThreshold: number;
        stockStatus: string;
        manageStock: boolean;
        priceOre: number | null;
      }> = [];
      try {
        const rows = await db.select({
          id: productInventory.id,
          sku: productInventory.sku,
          productName: productInventory.productName,
          stockQuantity: productInventory.stockQuantity,
          lowStockThreshold: productInventory.lowStockThreshold,
          stockStatus: productInventory.stockStatus,
          manageStock: productInventory.manageStock,
          priceOre: productInventory.priceOre,
        }).from(productInventory)
          .where(eq(productInventory.productId, product.id))
          .orderBy(productInventory.sku);
        variants = rows.map(r => ({
          id: r.id,
          sku: r.sku,
          productName: r.productName,
          stockQuantity: Number(r.stockQuantity ?? 0),
          lowStockThreshold: Number(r.lowStockThreshold ?? 0),
          stockStatus: r.stockStatus,
          manageStock: !!r.manageStock,
          priceOre: r.priceOre === null || r.priceOre === undefined ? null : Number(r.priceOre),
        }));
      } catch (e) {
        variants = [];
      }

      // --- Lager: stock per warehouse for hver SKU + low-stock-flagg ---
      const skus = variants.map(v => v.sku);
      let inventoryBreakdown: Array<{
        sku: string;
        warehouseCode: string;
        warehouseName: string;
        quantity: number;
        reserved: number;
        updatedAt: string;
        lowStock: boolean;
      }> = [];
      if (skus.length > 0) {
        try {
          const rows = await db.select({
            sku: stockPerWarehouse.sku,
            warehouseCode: warehouses.code,
            warehouseName: warehouses.name,
            quantity: stockPerWarehouse.quantity,
            reserved: stockPerWarehouse.reserved,
            updatedAt: stockPerWarehouse.updatedAt,
          }).from(stockPerWarehouse)
            .innerJoin(warehouses, eq(warehouses.id, stockPerWarehouse.warehouseId))
            .where(inArray(stockPerWarehouse.sku, skus))
            .orderBy(stockPerWarehouse.sku, warehouses.code);
          const thresholdBySku = new Map(variants.map(v => [v.sku, v.lowStockThreshold]));
          inventoryBreakdown = rows.map(r => {
            const t = thresholdBySku.get(r.sku) ?? 0;
            const qty = Number(r.quantity ?? 0);
            return {
              sku: r.sku,
              warehouseCode: r.warehouseCode,
              warehouseName: r.warehouseName,
              quantity: qty,
              reserved: Number(r.reserved ?? 0),
              updatedAt: r.updatedAt ? r.updatedAt.toISOString() : new Date(0).toISOString(),
              lowStock: t > 0 && qty <= t,
            };
          });
        } catch (e) {
          inventoryBreakdown = [];
        }
      }

      // --- Task #1842: Lager-bevegelser + rekonstruert historikk ---
      // Vi bruker `stock_adjustments` som kanonisk movement-tabell —
      // den har allerede (sku, warehouseId, delta, reason, reference,
      // createdAt) som task-spec ber om. PO-mottak, transfers, manuelle
      // justeringer og refunds skriver allerede dit; ordre-flyten har
      // nettopp blitt instrumentert i `inventory-service.ts`.
      let recentMovements: Array<{
        id: string;
        ts: string;
        sku: string;
        delta: number;
        reason: string;
        reference: string | null;
        notes: string | null;
        warehouseCode: string | null;
        warehouseName: string | null;
        performedBy: string | null;
      }> = [];
      let stockHistory: Array<{ day: string; total: number }> = [];
      if (skus.length > 0) {
        try {
          const movementRows = await db.execute<{
            id: string;
            createdAt: Date;
            sku: string;
            delta: number;
            reason: string;
            reference: string | null;
            notes: string | null;
            warehouseCode: string | null;
            warehouseName: string | null;
            performedBy: string | null;
          }>(sql`
            -- Task #1842: spec ber om "siste 30 bevegelser per SKU".
            -- Window-funksjonen ROW_NUMBER() partisjonerer per SKU så
            -- en travel SKU ikke spiser opp budsjettet til en stille
            -- SKU. Med typisk 1–2 SKU-er per produkt blir resultatet
            -- ≤ 60 rader, som er trygt for én admin-spørring.
            SELECT id, "createdAt" AS "createdAt", sku, delta, reason,
                   reference, notes, "performedBy" AS "performedBy",
                   "warehouseCode" AS "warehouseCode",
                   "warehouseName" AS "warehouseName"
            FROM (
              SELECT sa.id AS id,
                     sa.created_at AS "createdAt",
                     sa.sku AS sku,
                     sa.delta AS delta,
                     sa.reason AS reason,
                     sa.reference AS reference,
                     sa.notes AS notes,
                     sa.performed_by AS "performedBy",
                     w.code AS "warehouseCode",
                     w.name AS "warehouseName",
                     ROW_NUMBER() OVER (PARTITION BY sa.sku ORDER BY sa.created_at DESC) AS rn
              FROM stock_adjustments sa
              LEFT JOIN warehouses w ON w.id = sa.warehouse_id
              WHERE sa.sku = ANY(${skus})
            ) ranked
            WHERE rn <= 30
            ORDER BY "createdAt" DESC
          `);
          recentMovements = (movementRows.rows as unknown as Array<{
            id: string; createdAt: Date | string; sku: string; delta: number;
            reason: string; reference: string | null; notes: string | null;
            warehouseCode: string | null; warehouseName: string | null;
            performedBy: string | null;
          }>).map(r => ({
            id: r.id,
            ts: r.createdAt instanceof Date ? r.createdAt.toISOString() : new Date(r.createdAt).toISOString(),
            sku: r.sku,
            delta: Number(r.delta),
            reason: r.reason,
            reference: r.reference,
            notes: r.notes,
            warehouseCode: r.warehouseCode,
            warehouseName: r.warehouseName,
            performedBy: r.performedBy,
          }));
        } catch {
          recentMovements = [];
        }

        // Rekonstruert historikk: dagens totale beholdning per SKU
        // (summert over varianter) er kjent fra product_inventory.
        // For hver dag T i siste 90 dager: total_T = current − Σ(deltas
        // med created_at > T_end_of_day). Daglig serie genereres ved
        // å aggregere deltas per dag og rulle baklengs fra dagens total.
        try {
          const currentTotal = variants.reduce((s, v) => s + (v.stockQuantity ?? 0), 0);
          const since = new Date();
          since.setDate(since.getDate() - 90);
          since.setHours(0, 0, 0, 0);
          const deltaRows = await db.execute<{ day: string; delta: number }>(sql`
            SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS "day",
                   COALESCE(SUM(delta), 0)::int AS "delta"
            FROM stock_adjustments
            WHERE sku = ANY(${skus}) AND created_at >= ${since}
            GROUP BY date_trunc('day', created_at)
            ORDER BY date_trunc('day', created_at)
          `);
          const dailyDelta = new Map(
            (deltaRows.rows as unknown as Array<{ day: string; delta: number }>)
              .map(r => [r.day, Number(r.delta ?? 0)]),
          );
          // Bygg per-dag sluttstand baklengs fra i dag.
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          const days: Array<{ day: string; total: number }> = [];
          let runningTotal = currentTotal;
          for (let i = 0; i < 90; i++) {
            const d = new Date(today);
            d.setDate(today.getDate() - i);
            const key = d.toISOString().slice(0, 10);
            // Sluttstand for dag d = runningTotal etter at vi har trukket
            // bevegelser som skjedde dagen ETTER (de er allerede subtrahert
            // når vi flyttet bakover). For dagens dato (i=0) = currentTotal.
            days.push({ day: key, total: Math.max(0, runningTotal) });
            // Flytt baklengs: total ved slutten av forrige dag = nåværende
            // total minus summen av bevegelser registrert i dag.
            runningTotal -= dailyDelta.get(key) ?? 0;
          }
          stockHistory = days.reverse();
        } catch {
          stockHistory = [];
        }
      }

      // --- Anmeldelser: per produktSlug ---
      let reviews: Array<{
        id: string;
        ts: string;
        customerName: string;
        rating: number;
        title: string;
        content: string;
        status: string;
        verifiedPurchase: boolean;
      }> = [];
      try {
        const rows = await db.select({
          id: productReviews.id,
          ts: productReviews.createdAt,
          customerName: productReviews.customerName,
          rating: productReviews.rating,
          title: productReviews.title,
          content: productReviews.content,
          status: productReviews.status,
          verifiedPurchase: productReviews.verifiedPurchase,
        }).from(productReviews)
          .where(eq(productReviews.productSlug, product.slug))
          .orderBy(desc(productReviews.createdAt))
          .limit(50);
        reviews = rows.map(r => ({
          id: r.id,
          ts: r.ts ? r.ts.toISOString() : new Date(0).toISOString(),
          customerName: r.customerName,
          rating: Number(r.rating ?? 0),
          title: r.title,
          content: r.content,
          status: r.status ?? "pending",
          verifiedPurchase: !!r.verifiedPurchase,
        }));
      } catch (e) {
        reviews = [];
      }

      // --- Ytelse: salg per dag (30 + 90), kanalsplit per `engine` ---
      const excluded = ["cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent"];
      const matchClauses = [eq(orderItems.productId, product.id), eq(orderItems.productSlug, product.slug)];
      if (skus.length > 0) matchClauses.push(inArray(orderItems.sku, skus));
      const matchExpr = or(...matchClauses)!;
      const statusExpr = sql`(${orders.status} IS NULL OR ${orders.status} NOT IN (${sql.join(excluded.map(s => sql`${s}`), sql`, `)}))`;

      async function dailySeries(days: number) {
        const since = new Date();
        since.setDate(since.getDate() - days);
        try {
          const rows = await db.select({
            day: sql<string>`to_char(date_trunc('day', ${orders.createdAt}), 'YYYY-MM-DD')`,
            units: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`,
            revenue: sql<number>`COALESCE(SUM(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::int`,
          })
            .from(orderItems)
            .innerJoin(orders, eq(orders.id, orderItems.orderId))
            .where(and(gte(orders.createdAt, since), statusExpr, matchExpr))
            .groupBy(sql`date_trunc('day', ${orders.createdAt})`)
            .orderBy(sql`date_trunc('day', ${orders.createdAt})`);
          return rows.map(r => ({ day: r.day, units: Number(r.units ?? 0), revenue: Number(r.revenue ?? 0) }));
        } catch {
          return [] as Array<{ day: string; units: number; revenue: number }>;
        }
      }
      const [daily30, daily90] = await Promise.all([dailySeries(30), dailySeries(90)]);

      let channels: Array<{ key: string; label: string; units: number; revenue: number; orders: number }> = [];
      try {
        const since = new Date();
        since.setDate(since.getDate() - 90);
        const rows = await db.select({
          engine: orders.engine,
          units: sql<number>`COALESCE(SUM(${orderItems.quantity}), 0)::int`,
          revenue: sql<number>`COALESCE(SUM(${orderItems.quantity} * ${orderItems.unitPrice}), 0)::int`,
          orderCount: sql<number>`COUNT(DISTINCT ${orders.id})::int`,
        })
          .from(orderItems)
          .innerJoin(orders, eq(orders.id, orderItems.orderId))
          .where(and(gte(orders.createdAt, since), statusExpr, matchExpr))
          .groupBy(orders.engine);
        const engineLabel: Record<string, string> = {
          woo: "WooCommerce",
          internal: "Royal Tan (intern)",
          manual: "Manuell",
        };
        channels = rows.map(r => {
          const key = (r.engine || "ukjent") as string;
          return {
            key,
            label: engineLabel[key] ?? key,
            units: Number(r.units ?? 0),
            revenue: Number(r.revenue ?? 0),
            orders: Number(r.orderCount ?? 0),
          };
        });
      } catch {
        channels = [];
      }

      res.json({
        productId: product.id,
        slug: product.slug,
        variants,
        inventoryBreakdown,
        recentMovements,
        stockHistory,
        reviews,
        performance: {
          daily30,
          daily90,
          channels,
        },
      });
    } catch (error) {
      console.error("Get product extended detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente utvidet produktdata" });
    }
  });

  // ------------------------------------------------------------------
  // Task #621 — Admin: produktbilder (CRUD).
  // ------------------------------------------------------------------
  // Disse endepunktene lar admin laste opp/markere/slette produktbilder.
  // Selve filopplastingen skjer via Object Storage (admin-pane eller
  // `/api/admin/ads/upload-image`); her registrerer vi bare URL-en og
  // metadata. Det første bildet promoteres automatisk til primær, og
  // når man sletter primærbildet velges neste sortOrder som ny primær.

  // GET /api/admin/products/:id/images — lister bilder for et produkt.
  // `:id` kan være enten UUID eller slug.
  app.get("/api/admin/products/:id/images", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler produkt-id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      const rows = isUuid
        ? await storage.listProductImages(idRaw)
        : await storage.listProductImagesBySlug(idRaw);
      res.json({ images: rows });
    } catch (error) {
      console.error("List product images error:", error);
      res.status(500).json({ error: "Kunne ikke hente produktbilder" });
    }
  });

  // Task #1882 — PATCH /api/admin/products/:id/price oppdaterer
  // basis-/sammenlignings-/kost-pris og logger en historikk-rad.
  app.patch("/api/admin/products/:id/price", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler produkt-id" });
      const body = req.body as {
        basePriceOre?: number | null;
        compareAtPriceOre?: number | null;
        costPriceOre?: number | null;
        costBasisSource?: "manual" | "po_weighted_avg" | "import";
        reason?: string;
      };

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let product = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
      if (!product && isUuid) {
        product = (await db.select().from(products).where(eq(products.id, idRaw)).limit(1))[0];
      }
      if (!product) return res.status(404).json({ error: "Produkt ikke funnet" });

      const { updateProductPrice } = await import("../services/product-price-service");
      const adminUser = (req as unknown as { adminUser?: { id?: string; email?: string } }).adminUser;
      const result = await updateProductPrice({
        productId: product.id,
        basePriceOre: body.basePriceOre,
        compareAtPriceOre: body.compareAtPriceOre,
        costPriceOre: body.costPriceOre,
        costBasisSource: body.costBasisSource,
        actorId: adminUser?.id,
        actorEmail: adminUser?.email,
        reason: body.reason ?? "admin-manual-edit",
      });
      res.json(result);
    } catch (error: unknown) {
      console.error("Update product price error:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "Kunne ikke oppdatere pris" });
    }
  });

  // Task #1882 — GET /api/admin/products/:id/price-history — siste 50 endringer.
  app.get("/api/admin/products/:id/price-history", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler produkt-id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let product = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
      if (!product && isUuid) {
        product = (await db.select().from(products).where(eq(products.id, idRaw)).limit(1))[0];
      }
      if (!product) return res.status(404).json({ error: "Produkt ikke funnet" });

      const { productPriceHistory } = await import("@shared/schema/intelligence");
      const rows = await db.select().from(productPriceHistory)
        .where(eq(productPriceHistory.productId, product.id))
        .orderBy(desc(productPriceHistory.createdAt))
        .limit(50);
      res.json(rows);
    } catch (error) {
      console.error("Get price history error:", error);
      res.status(500).json({ error: "Kunne ikke hente pris-historikk" });
    }
  });

  // POST /api/admin/products/:id/images — registrer et nytt bilde.
  // Body: { url: string, alt?: string, isPrimary?: boolean, sortOrder?: number }
  app.post("/api/admin/products/:id/images", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler produkt-id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);

      // Resolv produkt-UUID hvis kalleren bruker slug.
      let productId = idRaw;
      if (!isUuid) {
        const found = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
      }

      // Task #1884 — to inputs: enten en pre-uploaded `/objects/`-URL,
      // eller en ekstern `sourceUrl` som vi henter SSRF-trygt. Når
      // `processVariants` er true (eller `sourceUrl` er gitt), kjøres
      // Sharp-pipelinen som genererer responsive WebP+AVIF-varianter
      // og lagrer dem på `products/{productId}/{imageId}-{size}.{format}`.
      let url = String(req.body?.url ?? "").trim();
      const sourceUrlRaw = String(req.body?.sourceUrl ?? "").trim();
      const wantsProcess =
        req.body?.processVariants === true ||
        req.body?.processVariants === "true" ||
        sourceUrlRaw.length > 0;
      let pipelineVariants: import("@shared/schema").ProductImageVariantSet | null = null;
      let pipelineImageId: string | undefined;
      if (wantsProcess) {
        const { processAndUploadProductImage, fetchExternalImage, InvalidImageError } =
          await import("../services/product-image-pipeline");
        try {
          let buffer: Buffer | null = null;
          if (sourceUrlRaw) {
            const fetched = await fetchExternalImage(sourceUrlRaw);
            buffer = fetched.buffer;
          } else if (url.startsWith("/objects/")) {
            const { ObjectStorageService } = await import(
              "../replit_integrations/object_storage/objectStorage"
            );
            const svc = new ObjectStorageService();
            const file = await svc.getObjectEntityFile(url);
            const [buf] = await file.download();
            buffer = buf;
          } else if (/^https?:\/\//i.test(url)) {
            const fetched = await fetchExternalImage(url);
            buffer = fetched.buffer;
          }
          if (!buffer) {
            return res.status(400).json({
              error: "processVariants krever sourceUrl eller en /objects/-URL",
            });
          }
          const result = await processAndUploadProductImage({ buffer, productId });
          pipelineVariants = result.variants;
          pipelineImageId = result.imageId;
          // Bytt URL-en til medium-WebP-varianten — det er den admin-thumbs
          // og fall-back i klienter uten srcset bruker.
          if (result.primaryUrl) url = result.primaryUrl;
        } catch (e) {
          if (e instanceof InvalidImageError) {
            return res.status(e.statusCode).json({ error: e.message });
          }
          console.error("Image pipeline failed:", e);
          return res.status(500).json({ error: "Bilde-prosessering feilet" });
        }
      }
      if (!url) return res.status(400).json({ error: "Mangler url" });
      const alt = req.body?.alt === undefined || req.body?.alt === null ? null : String(req.body.alt);
      const isPrimary = req.body?.isPrimary === true || req.body?.isPrimary === "true";
      const sortOrderRaw = Number(req.body?.sortOrder);
      const sortOrder = Number.isFinite(sortOrderRaw) ? sortOrderRaw : 0;

      // Task #930 — `kind` styrer rendering-modus i fronten. Tillater
      // tre verdier; alt annet faller tilbake til "image" for å unngå
      // at en typo i admin-skjemaet låser videoen ute. `posterUrl` er
      // valgfri (brukes som thumbnail for video / spin360-default-frame).
      const rawKind = String(req.body?.kind ?? "image").trim().toLowerCase();
      const kind: "image" | "video" | "spin360" =
        rawKind === "video" || rawKind === "spin360" ? rawKind : "image";

      // Validering: video og spin360 må ha en URL som ser ut som en
      // håndterbar mediafil. Vi sjekker filending eller .com-URL,
      // og krever at video har poster (ellers blir thumbnail tomt).
      const lowerUrl = url.toLowerCase();
      if (kind === "video") {
        const hasVideoExt = /\.(mp4|webm|mov|m4v)(\?|#|$)/.test(lowerUrl);
        if (!hasVideoExt) {
          return res.status(400).json({
            error: "Video-URL må peke på en .mp4/.webm/.mov/.m4v-fil",
          });
        }
      } else if (kind === "spin360") {
        // 360°-rigg leveres typisk som en sprite/atlas-PNG eller en
        // sequence-URL. Vi krever bilde-ending så fronten kan laste
        // den som en `<img>`-sprite (drag-rotering klipper viewporten).
        const hasImgExt = /\.(jpg|jpeg|png|webp|avif)(\?|#|$)/.test(lowerUrl);
        if (!hasImgExt) {
          return res.status(400).json({
            error: "360°-URL må peke på en sprite-bildefil (.jpg/.png/.webp)",
          });
        }
      }

      const posterRaw = req.body?.posterUrl;
      const posterUrl = posterRaw === undefined || posterRaw === null || posterRaw === ""
        ? null
        : String(posterRaw).trim();

      // Task #1651 — admin kan oppgi eksplisitt antall frames for spin360.
      // Tom/0/null = "utled fra bildet" (klientens fall-back). Positivt
      // heltall 1..360 lagres som overstyring; matcher kontrakten
      // (`storefront-v1.productGalleryImage`).
      let frameCount: number | null = null;
      if (kind === "spin360") {
        const raw = req.body?.frameCount;
        if (raw !== undefined && raw !== null && raw !== "") {
          const n = Number(raw);
          if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 360) {
            return res.status(400).json({
              error: "frameCount må være et heltall mellom 0 og 360 (0 eller blank = utled fra bildet)",
            });
          }
          // 0 tolkes som "utled fra bildet" — samme som blank/null.
          frameCount = n === 0 ? null : n;
        }
      }

      const created = await storage.addProductImage({
        productId,
        url,
        alt,
        isPrimary,
        sortOrder,
        kind,
        posterUrl,
        frameCount,
        // Task #1884 — variants persisteres når pipelinen kjørte.
        variants: pipelineVariants,
        id: pipelineImageId,
      });
      res.status(201).json(created);
    } catch (error) {
      console.error("Add product image error:", error);
      res.status(500).json({ error: "Kunne ikke legge til bilde" });
    }
  });

  // PUT /api/admin/products/:id/images/reorder — Task #898.
  // Body: { imageIds: string[] } — alle bilder i ny rekkefølge.
  // Storage validerer at lista matcher eksisterende bilder før den
  // oppdaterer sortOrder i én transaksjon.
  app.put("/api/admin/products/:id/images/reorder", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler produkt-id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let productId = idRaw;
      if (!isUuid) {
        const found = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
      }

      const raw = req.body?.imageIds;
      if (!Array.isArray(raw)) {
        return res.status(400).json({ error: "imageIds må være en array" });
      }
      const imageIds: string[] = [];
      for (const v of raw) {
        if (typeof v !== "string" || !v.trim()) {
          return res.status(400).json({ error: "imageIds må kun inneholde strenger" });
        }
        imageIds.push(v.trim());
      }
      // Duplikater er en programmeringsfeil i klienten — avvis tidlig.
      if (new Set(imageIds).size !== imageIds.length) {
        return res.status(400).json({ error: "imageIds inneholder duplikater" });
      }

      const result = await storage.reorderProductImages(productId, imageIds);
      if (!result.ok) {
        if (result.reason === "missing") {
          return res.status(404).json({ error: "Ett eller flere bilder finnes ikke under produktet" });
        }
        return res.status(409).json({ error: "imageIds matcher ikke eksisterende bilder — refetch og prøv igjen" });
      }
      const images = await storage.listProductImages(productId);
      res.json({ ok: true, updated: result.updated, images });
    } catch (error) {
      console.error("Reorder product images error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere rekkefølgen" });
    }
  });

  // PUT /api/admin/products/:id/images/:imageId/primary — sett primær.
  app.put("/api/admin/products/:id/images/:imageId/primary", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      const imageId = String(req.params.imageId || "").trim();
      if (!idRaw || !imageId) return res.status(400).json({ error: "Mangler id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let productId = idRaw;
      if (!isUuid) {
        const found = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
      }
      const ok = await storage.setPrimaryProductImage(productId, imageId);
      if (!ok) return res.status(404).json({ error: "Bilde ikke funnet" });
      res.json({ ok: true });
    } catch (error) {
      console.error("Set primary product image error:", error);
      res.status(500).json({ error: "Kunne ikke sette primærbilde" });
    }
  });

  // Task #1447 — Skann hvor en produktbilde-URL er referert i admin-
  // innholdet (artikler, kampanje-/landings-sider og kampanje-blokker).
  // Brukes både av usage-endpointet under og som forhåndssjekk i DELETE
  // slik at admin må bekrefte eksplisitt hvis bildet er i bruk.
  type ProductImageUsage = {
    entityType: "article" | "campaign_page" | "campaign_landing_block";
    entityId: string;
    entityName: string;
    location: string;
    url?: string | null;
  };

  async function getProductImageUsage(url: string): Promise<ProductImageUsage[]> {
    const usages: ProductImageUsage[] = [];
    const trimmed = url.trim();
    if (!trimmed) return usages;
    const likePattern = `%${trimmed.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

    // 1) Artikler — featured/og/twitter-felt + inline content-referanser.
    const articleRows = await db.select({
      id: articles.id,
      title: articles.title,
      slug: articles.slug,
      featuredImageUrl: articles.featuredImageUrl,
      ogImage: articles.ogImage,
      twitterImage: articles.twitterImage,
      content: articles.content,
    }).from(articles).where(
      or(
        eq(articles.featuredImageUrl, trimmed),
        eq(articles.ogImage, trimmed),
        eq(articles.twitterImage, trimmed),
        sql`${articles.content} LIKE ${likePattern}`,
      ),
    );
    for (const row of articleRows) {
      const locations: string[] = [];
      if (row.featuredImageUrl === trimmed) locations.push("Fremhevet bilde");
      if (row.ogImage === trimmed) locations.push("Open Graph-bilde");
      if (row.twitterImage === trimmed) locations.push("Twitter-bilde");
      if (typeof row.content === "string" && row.content.includes(trimmed)) locations.push("I innhold");
      usages.push({
        entityType: "article",
        entityId: row.id,
        entityName: row.title || row.slug || row.id,
        location: locations.join(" + ") || "Artikkel",
        url: row.slug ? `/admin/innhold/artikler/${row.slug}` : null,
      });
    }

    // 2) Kampanje-sider — `sections` og `seoMeta` lagres som jsonb; bruk
    //    cast til text for å fange både hero-bilder og inline blokker.
    const pageRows = await db.select({
      id: campaignPages.id,
      title: campaignPages.title,
      slug: campaignPages.slug,
    }).from(campaignPages).where(
      or(
        sql`${campaignPages.sections}::text LIKE ${likePattern}`,
        sql`${campaignPages.seoMeta}::text LIKE ${likePattern}`,
      ),
    );
    for (const row of pageRows) {
      usages.push({
        entityType: "campaign_page",
        entityId: row.id,
        entityName: row.title || row.slug || row.id,
        location: "Kampanjeside",
        url: row.slug ? `/lp/${row.slug}` : null,
      });
    }

    // 3) Kampanje-landings-blokker — `props`/`propsBySegment` jsonb.
    const blockRows = await db.select({
      id: campaignLandingBlocks.id,
      campaignId: campaignLandingBlocks.campaignId,
      kind: campaignLandingBlocks.kind,
      campaignName: subscriptionCampaigns.name,
      campaignSlug: subscriptionCampaigns.slug,
    })
      .from(campaignLandingBlocks)
      .leftJoin(subscriptionCampaigns, eq(subscriptionCampaigns.id, campaignLandingBlocks.campaignId))
      .where(
        or(
          sql`${campaignLandingBlocks.props}::text LIKE ${likePattern}`,
          sql`${campaignLandingBlocks.propsBySegment}::text LIKE ${likePattern}`,
        ),
      );
    for (const row of blockRows) {
      usages.push({
        entityType: "campaign_landing_block",
        entityId: row.id,
        entityName: row.campaignName || row.campaignSlug || row.campaignId,
        location: `Landingsblokk (${row.kind})`,
        url: row.campaignSlug ? `/landing/${row.campaignSlug}` : null,
      });
    }

    return usages;
  }

  // POST /api/admin/products/:id/images/usage-summary — Task #1598.
  // Batch-variant av usage-endpointet under: tar inn en liste med
  // imageIds og returnerer antall referanser + komplett usage-liste pr.
  // bilde. Brukes av `ProductImagesPanel` slik at tile-er kan vise et
  // bruks-badge uten å gjøre N HTTP-kall ved montering.
  app.post("/api/admin/products/:id/images/usage-summary", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let productId = idRaw;
      if (!isUuid) {
        const found = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
      }
      const rawIds = (req.body as { imageIds?: unknown })?.imageIds;
      if (!Array.isArray(rawIds)) {
        return res.status(400).json({ error: "imageIds må være en liste" });
      }
      const imageIds = rawIds
        .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
        .map((v) => v.trim())
        .slice(0, 200);
      if (imageIds.length === 0) {
        return res.json({ summaries: {} });
      }
      const rows = await db
        .select({ id: productImages.id, url: productImages.url })
        .from(productImages)
        .where(and(eq(productImages.productId, productId), inArray(productImages.id, imageIds)));
      const summaries: Record<string, { count: number; usages: ProductImageUsage[] }> = {};
      // De-dup på URL slik at to bilder med samme path bare gjør én skann.
      const urlToIds = new Map<string, string[]>();
      for (const row of rows) {
        const list = urlToIds.get(row.url) ?? [];
        list.push(row.id);
        urlToIds.set(row.url, list);
      }
      for (const [url, ids] of Array.from(urlToIds.entries())) {
        const usages = await getProductImageUsage(url);
        for (const id of ids) {
          summaries[id] = { count: usages.length, usages };
        }
      }
      // Bilder som ikke finnes lenger får eksplisitt 0-treff.
      for (const id of imageIds) {
        if (!summaries[id]) summaries[id] = { count: 0, usages: [] };
      }
      res.json({ summaries });
    } catch (error) {
      console.error("Batch product image usage error:", error);
      res.status(500).json({ error: "Kunne ikke hente bruksrapport" });
    }
  });

  // GET /api/admin/products/:id/images/:imageId/usage — Task #1447.
  // Returnerer hvor produktbildet er referert i admin-innholdet, slik
  // at slett-flyten kan vise det før admin bekrefter sletting.
  app.get("/api/admin/products/:id/images/:imageId/usage", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      const imageId = String(req.params.imageId || "").trim();
      if (!idRaw || !imageId) return res.status(400).json({ error: "Mangler id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let productId = idRaw;
      if (!isUuid) {
        const found = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
      }
      const [image] = await db.select({ id: productImages.id, url: productImages.url })
        .from(productImages)
        .where(and(eq(productImages.id, imageId), eq(productImages.productId, productId)))
        .limit(1);
      if (!image) return res.status(404).json({ error: "Bilde ikke funnet" });
      const usages = await getProductImageUsage(image.url);
      res.json({ imageId: image.id, url: image.url, count: usages.length, usages });
    } catch (error) {
      console.error("Get product image usage error:", error);
      res.status(500).json({ error: "Kunne ikke hente bruksrapport" });
    }
  });

  // GET /api/admin/products/images/all — Task #1589.
  // Bulk-oversikt over alt-tekster på tvers av hele katalogen. Lar admin
  // SEO-optimalisere alle produktbilder fra én side i stedet for å åpne
  // hvert produkt for seg. Filter:
  // - `missingAlt=1`: kun bilder uten alt-tekst (NULL eller tom).
  // - `search=...`: ILIKE-match mot produktnavn/slug.
  // Returnerer også `coverage`-aggregat så UI kan vise "X av Y har alt-tekst".
  app.get("/api/admin/products/images/all", requireAdmin, async (req, res) => {
    try {
      const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
      const missingAltOnly = req.query.missingAlt === "1" || req.query.missingAlt === "true";
      // Pagination — UI-en henter pr. side så vi unngår å laste 100k bilder
      // i én request, men bulk-verktøy (CSV, AI) kan be om større batcher.
      const limit = clampInt(req.query.limit as string | undefined, 200, 1, 5000);
      const offset = clampInt(req.query.offset as string | undefined, 0, 0, 1_000_000);
      const [images, coverage] = await Promise.all([
        storage.listAllProductImagesWithProduct({
          missingAltOnly,
          search: search || undefined,
          limit,
          offset,
        }),
        // Coverage er sann SQL-aggregat på hele katalogen (ufiltrert),
        // så "X av Y har alt-tekst" stemmer uansett pagineringsgrense.
        storage.getProductImageAltCoverage(),
      ]);
      res.json({
        images,
        coverage: { total: coverage.total, withAlt: coverage.withAlt, missing: coverage.total - coverage.withAlt },
        page: { limit, offset, returned: images.length },
      });
    } catch (error) {
      console.error("List all product images error:", error);
      res.status(500).json({ error: "Kunne ikke hente produktbilder" });
    }
  });

  // PATCH /api/admin/products/:id/images/:imageId — Task #1448 + #960.
  // Body: { alt?: string | null } — oppdaterer alt-tekst for SEO og
  // tilgjengelighet. Brukes både manuelt og som lagrings-endepunkt for
  // AI-foreslag-flyten (#960). Andre felter (primær, sortOrder, url)
  // har egne dedikerte endepunkter og røres ikke her.
  app.patch("/api/admin/products/:id/images/:imageId", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      const imageId = String(req.params.imageId || "").trim();
      if (!idRaw || !imageId) return res.status(400).json({ error: "Mangler id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let productId = idRaw;
      if (!isUuid) {
        const found = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
      }

      const patch: { alt?: string | null; frameCount?: number | null } = {};
      if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "alt")) {
        const raw = (req.body as { alt?: unknown }).alt;
        if (raw === null || raw === undefined) {
          patch.alt = null;
        } else if (typeof raw === "string") {
          const trimmed = raw.trim();
          // Tom streng tolkes som "fjern alt-tekst" → null. Lengden
          // begrenses til 500 tegn (alt-tekster bør være korte og
          // beskrivende; lange tekster er en code smell).
          if (trimmed.length > 500) {
            return res.status(400).json({ error: "alt-tekst kan være maks 500 tegn" });
          }
          patch.alt = trimmed.length === 0 ? null : trimmed;
        } else {
          return res.status(400).json({ error: "alt må være streng eller null" });
        }
      }

      // Task #1651 — admin kan også overstyre antall frames for spin360
      // via samme PATCH-endepunkt. `null`/0/tom streng nullstiller
      // (klient utleder fra bildet); ellers krever vi heltall 1..360.
      // Storage-laget validerer at raden faktisk er spin360 før den
      // skriver — andre media-typer ignoreres stille.
      if (Object.prototype.hasOwnProperty.call(req.body ?? {}, "frameCount")) {
        const raw = (req.body as { frameCount?: unknown }).frameCount;
        if (raw === null || raw === undefined || raw === "") {
          patch.frameCount = null;
        } else {
          const n = Number(raw);
          if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || n > 360) {
            return res.status(400).json({
              error: "frameCount må være et heltall mellom 0 og 360 (0 eller null = utled fra bildet)",
            });
          }
          // 0 tolkes som "utled fra bildet" — samme som null/blank.
          patch.frameCount = n === 0 ? null : n;
        }
      }

      const updated = await storage.updateProductImage(productId, imageId, patch);
      if (!updated) return res.status(404).json({ error: "Bilde ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Update product image error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere bilde" });
    }
  });

  // POST /api/admin/products/:id/images/:imageId/suggest-alt — Task #960.
  // Bruker GPT-4o vision til å foreslå alt-tekst basert på bildet og
  // produktnavnet. Lagrer ikke noe — admin redigerer og lagrer selv via
  // PATCH-endepunktet over.
  app.post("/api/admin/products/:id/images/:imageId/suggest-alt", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      const imageId = String(req.params.imageId || "").trim();
      if (!idRaw || !imageId) return res.status(400).json({ error: "Mangler id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let productId = idRaw;
      let productName: string | null = null;
      if (isUuid) {
        const found = (await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.id, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productName = found.name;
      } else {
        const found = (await db.select({ id: products.id, name: products.name }).from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
        productName = found.name;
      }
      const images = await storage.listProductImages(productId);
      const image = images.find((i) => i.id === imageId);
      if (!image) return res.status(404).json({ error: "Bilde ikke funnet" });

      // Bygg en absolutt URL hvis bildet ligger på Object Storage-banen
      // `/objects/...` — GPT-4o trenger en URL den kan hente. Hvis
      // klienten sender en proxy-base via env bruker vi den; ellers
      // forsøker vi requesten sin egen origin.
      let imageUrl = image.url;
      if (imageUrl.startsWith("/")) {
        const protocol = (req.headers["x-forwarded-proto"] as string | undefined)?.split(",")[0]?.trim() || req.protocol;
        const host = (req.headers["x-forwarded-host"] as string | undefined)?.split(",")[0]?.trim() || req.get("host");
        if (host) imageUrl = `${protocol}://${host}${imageUrl}`;
      }

      const { suggestProductImageAlt } = await import("../services/product-image-alt-suggester");
      const result = await suggestProductImageAlt({ imageUrl, productName: productName ?? "" });
      if (!result) {
        return res.status(503).json({ error: "AI-tjenesten kunne ikke foreslå alt-tekst akkurat nå. Prøv igjen eller skriv den selv." });
      }
      res.json({ alt: result.alt });
    } catch (error) {
      console.error("Suggest product image alt error:", error);
      res.status(500).json({ error: "Kunne ikke foreslå alt-tekst" });
    }
  });

  // DELETE /api/admin/products/:id/images/:imageId — slett et bilde.
  // Task #1447 — Returnerer 409 med usage-listen hvis bildet er i bruk
  // og kalleren ikke har sendt `?force=true`. Klienten må da vise en
  // bekreftelses-dialog før den prøver igjen med force-flagget.
  // Task #1597 — Hvis kalleren sender `replaceWithImageId` i body, byttes
  // alle aktive referanser (artikler, kampanje-sider, landings-blokker)
  // automatisk til det nye bildet i samme transaksjon før slettingen.
  app.delete("/api/admin/products/:id/images/:imageId", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      const imageId = String(req.params.imageId || "").trim();
      if (!idRaw || !imageId) return res.status(400).json({ error: "Mangler id" });
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);
      let productId = idRaw;
      if (!isUuid) {
        const found = (await db.select().from(products).where(eq(products.slug, idRaw)).limit(1))[0];
        if (!found) return res.status(404).json({ error: "Produkt ikke funnet", id: idRaw });
        productId = found.id;
      }
      const force = req.query.force === "true" || req.query.force === "1";
      const replaceWithImageIdRaw =
        (req.body && typeof (req.body as { replaceWithImageId?: unknown }).replaceWithImageId === "string"
          ? String((req.body as { replaceWithImageId: string }).replaceWithImageId).trim()
          : "") || "";
      const [image] = await db.select({ id: productImages.id, url: productImages.url })
        .from(productImages)
        .where(and(eq(productImages.id, imageId), eq(productImages.productId, productId)))
        .limit(1);
      if (!image) return res.status(404).json({ error: "Bilde ikke funnet" });

      let replacementUrl: string | null = null;
      if (replaceWithImageIdRaw) {
        if (replaceWithImageIdRaw === imageId) {
          return res.status(400).json({ error: "Erstatningsbildet kan ikke være bildet du sletter" });
        }
        const [replacement] = await db.select({ id: productImages.id, url: productImages.url })
          .from(productImages)
          .where(and(eq(productImages.id, replaceWithImageIdRaw), eq(productImages.productId, productId)))
          .limit(1);
        if (!replacement) return res.status(404).json({ error: "Erstatningsbilde ikke funnet" });
        replacementUrl = replacement.url;
      }

      if (!force && !replacementUrl) {
        const usages = await getProductImageUsage(image.url);
        if (usages.length > 0) {
          return res.status(409).json({
            error: "Bildet er i bruk",
            code: "image_in_use",
            count: usages.length,
            usages,
          });
        }
      }

      // Task #1597 — Bytt referanser i artikler/sider/blokker først, i
      // samme transaksjon. JSONB-feltene oppdateres via tekst-substitusjon
      // og cast tilbake til jsonb (URL-er ligger som JSON-strenger og
      // inneholder ikke tegn som trenger escaping). Inline `articles.content`
      // får samme streng-substitusjon.
      let replacedCounts = { articles: 0, campaignPages: 0, campaignLandingBlocks: 0 };
      if (replacementUrl) {
        const oldUrl = image.url;
        const newUrl = replacementUrl;
        replacedCounts = await db.transaction(async (tx) => {
          const articleRes = await tx.execute(sql`
            UPDATE ${articles}
            SET
              featured_image_url = CASE WHEN featured_image_url = ${oldUrl} THEN ${newUrl} ELSE featured_image_url END,
              og_image           = CASE WHEN og_image           = ${oldUrl} THEN ${newUrl} ELSE og_image           END,
              twitter_image      = CASE WHEN twitter_image      = ${oldUrl} THEN ${newUrl} ELSE twitter_image      END,
              content            = CASE WHEN content LIKE ${"%" + oldUrl + "%"} THEN REPLACE(content, ${oldUrl}, ${newUrl}) ELSE content END
            WHERE
              featured_image_url = ${oldUrl}
              OR og_image        = ${oldUrl}
              OR twitter_image   = ${oldUrl}
              OR content LIKE ${"%" + oldUrl + "%"}
          `);
          const pageRes = await tx.execute(sql`
            UPDATE ${campaignPages}
            SET
              sections = CASE WHEN sections::text LIKE ${"%" + oldUrl + "%"}
                              THEN REPLACE(sections::text, ${oldUrl}, ${newUrl})::jsonb
                              ELSE sections END,
              seo_meta = CASE WHEN seo_meta::text LIKE ${"%" + oldUrl + "%"}
                              THEN REPLACE(seo_meta::text, ${oldUrl}, ${newUrl})::jsonb
                              ELSE seo_meta END,
              updated_at = NOW()
            WHERE sections::text LIKE ${"%" + oldUrl + "%"}
               OR seo_meta::text LIKE ${"%" + oldUrl + "%"}
          `);
          const blockRes = await tx.execute(sql`
            UPDATE ${campaignLandingBlocks}
            SET
              props = CASE WHEN props::text LIKE ${"%" + oldUrl + "%"}
                           THEN REPLACE(props::text, ${oldUrl}, ${newUrl})::jsonb
                           ELSE props END,
              props_by_segment = CASE WHEN props_by_segment::text LIKE ${"%" + oldUrl + "%"}
                                      THEN REPLACE(props_by_segment::text, ${oldUrl}, ${newUrl})::jsonb
                                      ELSE props_by_segment END,
              updated_at = NOW()
            WHERE props::text LIKE ${"%" + oldUrl + "%"}
               OR props_by_segment::text LIKE ${"%" + oldUrl + "%"}
          `);
          // drizzle-orm node-postgres returns { rowCount } on execute
          const rc = (r: unknown): number => {
            const n = (r as { rowCount?: number | null } | null | undefined)?.rowCount;
            return typeof n === "number" ? n : 0;
          };
          return {
            articles: rc(articleRes),
            campaignPages: rc(pageRes),
            campaignLandingBlocks: rc(blockRes),
          };
        });
      }

      const ok = await storage.deleteProductImage(productId, imageId);
      if (!ok) return res.status(404).json({ error: "Bilde ikke funnet" });
      res.json({ ok: true, replaced: replacementUrl ? replacedCounts : null });
    } catch (error) {
      console.error("Delete product image error:", error);
      res.status(500).json({ error: "Kunne ikke slette bilde" });
    }
  });

  // GET /api/admin/orders/:id — full ordre-detalj for OrdreDetalj-drawer.
  // Task #804. `:id` kan være orders.id (UUID), orders.woo_order_id eller
  // første 4–8 tegn av orders.id (slik display-id-en bygges i Ordre-listen
  // når woo_order_id mangler). Returnerer linjer fra order_items,
  // betaling/adresse/kontakt fra orders + tidslinje sammensatt fra
  // hendelses-loggene `payment_events` (betalings-livssyklus) og
  // `shipment_tracking_events` (carrier-tracking). Ekte event-tider brukes
  // for hvert steg i stedet for å avlede milestones fra current `status`.
  // 404 når id-en ikke finnes — drawer-en faller da tilbake til mock og
  // merker det tydelig. Andre feil rapporteres som 500 (ingen mock).
  app.get("/api/admin/orders/:id", requireAdmin, async (req, res) => {
    try {
      const idRaw = String(req.params.id || "").trim();
      if (!idRaw) return res.status(400).json({ error: "Mangler ordre-id" });

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idRaw);

      let order: typeof orders.$inferSelect | undefined;
      if (isUuid) {
        [order] = await db.select().from(orders).where(eq(orders.id, idRaw)).limit(1);
      }
      if (!order) {
        [order] = await db.select().from(orders).where(eq(orders.wooOrderId, idRaw)).limit(1);
      }
      if (!order && /^[0-9a-f]{4,8}$/i.test(idRaw)) {
        // Display-id-formatet bruker orders.id.slice(0,6).toUpperCase() når
        // woo_order_id mangler. Bruk prefix-match som siste utvei.
        [order] = await db.select().from(orders)
          .where(sql`UPPER(SUBSTRING(${orders.id}::text FROM 1 FOR ${idRaw.length})) = ${idRaw.toUpperCase()}`)
          .limit(1);
      }
      if (!order) {
        return res.status(404).json({ error: "Ordre ikke funnet", id: idRaw });
      }

      // Hent linjer + alle hendelses-kilder parallelt. Importer schema-
      // moduler én gang lokalt (lazy) for å unngå sirkulære imports og for
      // å holde top-of-file ryddig.
      const billingSchema = await import("@shared/schema/billing");
      const frontsSchema = await import("@shared/schema/fronts");
      const drizzle = await import("drizzle-orm");

      type ShipmentRow = typeof billingSchema.shipments.$inferSelect;
      type TrackingEventRow = typeof billingSchema.shipmentTrackingEvents.$inferSelect;
      type PaymentEventRow = typeof frontsSchema.paymentEvents.$inferSelect;

      const [items, shipmentRows, paymentEventRows] = await Promise.all([
        db.select().from(orderItems).where(eq(orderItems.orderId, order.id)),
        db.select().from(billingSchema.shipments)
          .where(eq(billingSchema.shipments.orderId, order.id))
          .orderBy(desc(billingSchema.shipments.createdAt)),
        db.select().from(frontsSchema.paymentEvents)
          .where(eq(frontsSchema.paymentEvents.orderId, order.id))
          .orderBy(drizzle.asc(frontsSchema.paymentEvents.createdAt)),
      ]);

      const shipmentRow: ShipmentRow | undefined = shipmentRows[0];
      let trackingEvents: TrackingEventRow[] = [];
      if (shipmentRow) {
        trackingEvents = await db.select().from(billingSchema.shipmentTrackingEvents)
          .where(and(
            eq(billingSchema.shipmentTrackingEvents.subjectType, "shipment"),
            eq(billingSchema.shipmentTrackingEvents.subjectId, shipmentRow.id),
          ))
          .orderBy(drizzle.asc(billingSchema.shipmentTrackingEvents.occurredAt));
      }

      const fmtTid = (d: Date | null | undefined): string => {
        if (!d) return "—";
        try {
          return d.toLocaleString("nb-NO", {
            day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
          });
        } catch { return "—"; }
      };
      // Task #183 — `unit_price`/`order_value` lagres som ØRE (Math.round(x*100)
      // ved import — se store-import). Konverter til kroner før visning slik at
      // line-sums ikke vises som "kr 34 900" for et 349 kr-produkt.
      const fmtBelop = (ore: number | null | undefined): string => {
        const v = Number(ore ?? 0);
        return `kr ${(v / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      };

      // Task #1561 — slå opp primær-bilde-URL per produkt slik at admin-
      // drawer-en kan vise thumbnail per linje. Bruker felles helper for
      // å unngå N+1 mot product_images.
      const { getPrimaryImageMapByProductIds } = await import("../services/product-image-lookup");
      const linjeImageMap = await getPrimaryImageMapByProductIds(
        items.map((it) => it.productId).filter((x): x is string => !!x),
      );

      const linjer = items.map((it) => ({
        // Task #1092 — `id` (order_items.id) er nødvendig for at admin
        // kan bygge `lines: [{orderItemId, quantity}]` i POST /api/admin/refunds.
        id: it.id,
        navn: it.productName,
        antall: it.quantity,
        unitPriceOre: it.unitPrice ?? 0,
        sum: fmtBelop(it.quantity * it.unitPrice),
        // Task #1977 — Bundle B-4: ekspander komponent-rader i admin-
        // drawer-en. Drawer-en grupperer linjer med samme
        // (parentBundleId, bundleInstanceId) under en bundle-overskrift,
        // og viser variant-SKU når den avviker fra komponent-snapshot.
        parentBundleId: it.parentBundleId ?? null,
        bundleInstanceId: it.bundleInstanceId ?? null,
        bundleComponentId: it.bundleComponentId ?? null,
        variantSku: it.variantSku ?? null,
        // Task #1561 — primær-bilde-URL for produktet (null hvis ingen).
        bildeUrl: it.productId ? linjeImageMap.get(it.productId) ?? null : null,
        // Task #183 — eksponer snapshot-SKU og pre-formatert enhetspris
        // slik at multi-SKU/variabel-ordrer viser hva som faktisk ble kjøpt
        // (ikke bare et antatt single-SKU-produkt).
        sku: it.sku ?? null,
        unitPrisFormatted: fmtBelop(it.unitPrice ?? 0),
      }));

      // -----------------------------------------------------------------
      // Tidslinje bygget fra ekte hendelses-logger (ingen status-derivasjon).
      // -----------------------------------------------------------------
      // 1) "Mottatt" = orders.created_at — den eneste hendelsen vi alltid
      //    har en forankret tidsstempel for, og som ikke krever et eget
      //    event (ordren ble per definisjon mottatt da raden ble laget).
      // 2) Betalings-events kommer fra `payment_events` (PSP-webhooks
      //    skriver inn der med UNIQUE-dedup på provider_event_id).
      // 3) Shipping-events kommer fra `shipment_tracking_events`
      //    (carrier-tracking, polled inn med dedup).
      // 4) Shipment-tabellen har også manuelle anker-tider
      //    (shipped_at/delivered_at/cancelled_at) — disse legges til når
      //    det ikke allerede finnes et tilsvarende tracking-event, slik
      //    at admin-merking uten carrier-poll fortsatt vises.
      type EventKind = "internal" | "carrier";
      type Tidssteg = {
        tid: string;
        tekst: string;
        ferdig: boolean;
        kind: EventKind;
        kilde?: string;
        sortKey: number;
      };
      const tidslinje: Tidssteg[] = [];
      const pushEvent = (
        when: Date | null | undefined,
        tekst: string,
        kind: EventKind = "internal",
        kilde?: string,
      ) => {
        if (!when) return;
        tidslinje.push({
          tid: fmtTid(when),
          tekst,
          ferdig: true,
          kind,
          ...(kilde ? { kilde } : {}),
          sortKey: when.getTime(),
        });
      };

      const carrierLabelFromShipment = (c: string | null | undefined): string | undefined => {
        if (!c) return undefined;
        const k = c.toLowerCase();
        if (k === "postnord") return "PostNord";
        if (k === "bring") return "Bring";
        if (k === "helthjem") return "Helthjem";
        return c;
      };

      pushEvent(order.createdAt, "Mottatt");

      const PAYMENT_EVENT_LABELS: Record<string, string> = {
        authorized: "Autorisert",
        captured: "Betalt",
        paid: "Betalt",
        succeeded: "Betalt",
        partially_refunded: "Delvis refundert",
        refunded: "Refundert",
        voided: "Annullert",
        cancelled: "Avbrutt",
        canceled: "Avbrutt",
        failed: "Mislyktes",
        chargeback: "Chargeback",
        dispute_opened: "Dispute åpnet",
        dispute_closed: "Dispute lukket",
      };
      for (const pe of paymentEventRows as PaymentEventRow[]) {
        const key = (pe.eventType ?? "").toLowerCase();
        const tekst = PAYMENT_EVENT_LABELS[key] ?? `Betaling: ${pe.eventType ?? "ukjent"}`;
        pushEvent(pe.createdAt, tekst);
      }

      const TRACKING_EVENT_LABELS: Record<string, string> = {
        label_issued: "Fraktlapp opprettet",
        pickup: "Plukket hos avsender",
        in_transit: "På vei",
        out_for_delivery: "Ut for levering",
        delivered: "Levert",
        returned: "Returnert",
        failed: "Leveringsfeil",
      };
      const seenTrackingTypes = new Set<string>();
      const carrierKilde = carrierLabelFromShipment(shipmentRow?.carrier);
      for (const ev of trackingEvents) {
        const key = (ev.type ?? "").toLowerCase();
        seenTrackingTypes.add(key);
        const fallback = ev.description ?? ev.status ?? ev.type;
        const tekst = TRACKING_EVENT_LABELS[key] ?? String(fallback).slice(0, 80);
        pushEvent(ev.occurredAt, tekst, "carrier", carrierKilde);
      }

      // Shipment-anker-tider — bare hvis vi ikke allerede har et
      // tilsvarende tracking-event. Hindrer dobbel "Levert"-rad når både
      // carrier og admin har markert leveringen.
      if (shipmentRow) {
        if (shipmentRow.shippedAt && !seenTrackingTypes.has("pickup") && !seenTrackingTypes.has("in_transit")) {
          pushEvent(shipmentRow.shippedAt, "Sendt");
        }
        if (shipmentRow.deliveredAt && !seenTrackingTypes.has("delivered")) {
          pushEvent(shipmentRow.deliveredAt, "Levert");
        }
        if (shipmentRow.cancelledAt && !seenTrackingTypes.has("returned")) {
          pushEvent(shipmentRow.cancelledAt, shipmentRow.status === "returned" ? "Returnert" : "Sending kansellert");
        }
      }

      tidslinje.sort((a, b) => a.sortKey - b.sortKey);
      const tidslinjeUt = tidslinje.map(({ sortKey: _ignore, ...rest }) => rest);

      // Task #1713 — siste vellykkede sporings-poll: foretrekk nyeste
      // shipment_tracking_events.createdAt (ekte poll-tidspunkt) og fall
      // tilbake til shipments.updatedAt for shipments uten registrerte
      // events. Dekker både automatiske batch-poller og manuell
      // "Oppdater sporing nå"-knapp i drawer-en.
      let lastPolledAt: Date | null = null;
      for (const ev of trackingEvents) {
        const c = ev.createdAt instanceof Date ? ev.createdAt : (ev.createdAt ? new Date(ev.createdAt) : null);
        if (c && (!lastPolledAt || c > lastPolledAt)) lastPolledAt = c;
      }
      if (shipmentRow?.updatedAt) {
        const u = shipmentRow.updatedAt instanceof Date ? shipmentRow.updatedAt : new Date(shipmentRow.updatedAt);
        if (!lastPolledAt || u > lastPolledAt) lastPolledAt = u;
      }

      const carrierLabel = (c: string | null | undefined): string => {
        if (!c) return "";
        const k = c.toLowerCase();
        if (k === "postnord") return "PostNord";
        if (k === "bring") return "Bring";
        if (k === "helthjem") return "Helthjem";
        return c;
      };

      const fraktTekst = shipmentRow?.carrier
        ? `${carrierLabel(shipmentRow.carrier)}${shipmentRow.serviceCode ? ` — ${shipmentRow.serviceCode}` : ""}`
        : (order.deliveryMethod === "in_package" ? "Faktura i pakke"
          : order.deliveryMethod === "email" ? "Faktura på e-post"
          : "Ikke valgt enda");

      const paymentMethodLabel = (() => {
        const pm = order.paymentMethod ?? "";
        if (!pm) return "Ukjent";
        if (pm === "vipps") return "Vipps";
        if (pm === "klarna") return "Klarna";
        if (pm === "card" || pm === "stripe") return "Kort";
        if (pm === "invoice") return "Faktura";
        return pm.charAt(0).toUpperCase() + pm.slice(1);
      })();

      // Betalings-referanse: foretrekk siste PSP-referanse fra
      // payment_events; fall tilbake til wooOrderId, så til kort-id.
      const sistePaymentRef = [...paymentEventRows].reverse()
        .find((pe) => !!pe.reference)?.reference;
      const betaling = {
        metode: paymentMethodLabel,
        ref: sistePaymentRef ?? order.wooOrderId ?? order.id.slice(0, 8).toUpperCase(),
      };

      const adresse = {
        gate: order.address ?? "—",
        postnr: order.zipCode ?? "—",
        by: order.city ?? "—",
        frakt: fraktTekst,
      };

      const kontakt = {
        epost: order.email,
        tlf: order.phone,
      };

      // Task #1438 — Slå opp valutakursen som var aktiv da ordren ble
      // bokført (orderCurrency → displayCurrency på orders.created_at).
      // Hvis displayCurrency mangler eller er lik orderCurrency, har vi
      // ingen konvertering å vise. Hvis ingen kurs finnes for datoen,
      // bruker vi nærmeste tidligere kurs og markerer det som ikke-eksakt.
      let kursPaaOrdreDato: {
        base: string;
        quote: string;
        rate: string;
        effectiveDate: string;
        source: string;
        rateId: string;
        orderDate: string;
        isExactDate: boolean;
        // Task #1595 — beregnet bokført sum i begge valutaer slik at
        // finansteamet kan se "kr 1 890 ≈ €164,32" uten å regne manuelt.
        // `orderAmount` er i base-valuta (orderCurrency), `convertedAmount`
        // i quote-valuta (displayCurrency). Begge er null når orders.orderValue
        // mangler eller kursen ikke er numerisk.
        orderAmount: number | null;
        orderAmountFormatted: string | null;
        convertedAmount: number | null;
        convertedAmountFormatted: string | null;
      } | null = null;
      const orderCurrency = (order.currency ?? "").toUpperCase();
      const displayCurrency = (order.displayCurrency ?? "").toUpperCase();
      if (
        order.createdAt &&
        orderCurrency &&
        displayCurrency &&
        orderCurrency !== displayCurrency
      ) {
        try {
          const i18nStorage = await import("../storage/i18n");
          const orderDate = order.createdAt.toISOString().slice(0, 10);
          const rateRow = await i18nStorage.getRateAtDate(
            orderCurrency,
            displayCurrency,
            orderDate,
          );
          if (rateRow) {
            // Task #1595 — beregn bokført sum × kurs så finansteamet ser
            // begge valutaer side-om-side. orders.orderValue er i hele
            // base-enheter (kroner for NOK); konverteringen blir derfor
            // direkte rateNumber × orderValue.
            const rateNumber = Number(rateRow.rate);
            const orderAmount = typeof order.orderValue === "number" ? order.orderValue : null;
            const convertedAmount = orderAmount !== null && Number.isFinite(rateNumber)
              ? orderAmount * rateNumber
              : null;
            const fmtCurrency = (amount: number, currency: string): string | null => {
              try {
                return new Intl.NumberFormat("nb-NO", {
                  style: "currency",
                  currency,
                  maximumFractionDigits: 2,
                }).format(amount);
              } catch {
                return null;
              }
            };
            kursPaaOrdreDato = {
              base: rateRow.baseCurrency,
              quote: rateRow.quoteCurrency,
              rate: rateRow.rate,
              effectiveDate: rateRow.effectiveDate,
              source: rateRow.source,
              rateId: rateRow.id,
              orderDate,
              isExactDate: rateRow.effectiveDate === orderDate,
              orderAmount,
              orderAmountFormatted: orderAmount !== null
                ? fmtCurrency(orderAmount, rateRow.baseCurrency)
                : null,
              convertedAmount,
              convertedAmountFormatted: convertedAmount !== null
                ? fmtCurrency(convertedAmount, rateRow.quoteCurrency)
                : null,
            };
          }
        } catch (e) {
          console.warn("Kunne ikke slå opp kurs for ordre:", e);
        }
      }

      res.json({
        id: order.id,
        orderNumber: order.wooOrderId ?? null,
        status: order.status ?? "pending",
        linjer,
        tidslinje: tidslinjeUt,
        betaling,
        adresse,
        kontakt,
        kursPaaOrdreDato,
        lastPolledAt: lastPolledAt ? lastPolledAt.toISOString() : null,
        source: "db" as const,
      });
    } catch (error) {
      console.error("Get order detail error:", error);
      res.status(500).json({ error: "Kunne ikke hente ordre-detalj" });
    }
  });

  app.get("/api/admin/customers", requireAdmin, async (req, res) => {
    try {
      const q = req.query;
      const sessionFrontId = currentSessionFrontId(req);
      // Front-scopet admin kan ikke kalle uten frontId — skipper hvis URL
      // ikke har en, og bruker session-front i stedet.
      const requestedFrontId = (q.frontId as string | undefined) || sessionFrontId || undefined;
      const num = (v: any) => (v !== undefined && v !== "" ? parseInt(String(v)) : undefined);
      const date = (v: any) => (v ? new Date(String(v)) : undefined);
      const customers = await storage.getCustomers({
        search: q.search as string | undefined,
        rfmSegment: q.rfmSegment as string | undefined,
        minFraudScore: num(q.minFraudScore),
        countryCode: q.countryCode as string | undefined,
        tag: q.tag as string | undefined,
        subscriptionStatus: q.subscriptionStatus as string | undefined,
        healthMin: num(q.healthMin),
        healthMax: num(q.healthMax),
        createdFrom: date(q.createdFrom),
        createdTo: date(q.createdTo),
        frontId: requestedFrontId,
        limit: num(q.limit) ?? 100,
        offset: num(q.offset) ?? 0,
      });
      res.json(customers);
    } catch (error) {
      console.error("Get customers error:", error);
      res.status(500).json({ error: "Kunne ikke hente kunder" });
    }
  });

  // Task #1985 (K-3) — Bulk-action på kunder. Tag, anonymisering og oppgave-
  // opprettelse for utvalgte kunde-IDer. SendEmail/SendSms returnerer 202
  // og delegerer til de eksisterende per-kunde-rutene (klient looper).
  app.post("/api/admin/customers/bulk-action", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        action: z.enum(["add_tag", "remove_tag", "block", "unblock", "anonymize", "create_task"]),
        ids: z.array(z.string().uuid()).min(1).max(500),
        tag: z.string().min(1).max(40).optional(),
        taskTitle: z.string().min(1).max(200).optional(),
        taskBody: z.string().max(2000).optional(),
        taskDueAt: z.string().optional(),
        taskAssignee: z.string().optional(),
      });
      const body = schema.parse(req.body);

      // Front-scope IDOR-guard: front-skopet admin (sessionFrontId satt og
      // role !== "superadmin") får kun lov å treffe kunder som har minst ett
      // abonnement på sin front. Vi filtrerer input-IDene først; tomt
      // resultat returnerer 0 affected uten å touch'e DB.
      const sessionFrontId = currentSessionFrontId(req);
      const sessionRole = (req.session as any)?.role as string | undefined;
      let allowedIds: string[] = body.ids;
      if (sessionFrontId && sessionRole !== "superadmin") {
        const result = await db.execute(sql`
          SELECT DISTINCT c.id::text AS id FROM customers c
          WHERE c.id = ANY(${allowedIds}::uuid[])
            AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = c.id AND s.front_id = ${sessionFrontId})
        `);
        allowedIds = ((result as any).rows ?? result).map((r: any) => r.id);
        if (allowedIds.length === 0) {
          return res.json({ success: true, action: body.action, affected: 0, scopeFiltered: allowedIds.length });
        }
      }

      let affected = 0;
      switch (body.action) {
        case "add_tag": {
          if (!body.tag) return res.status(400).json({ error: "tag mangler" });
          const r = await db.execute(sql`
            UPDATE customers
              SET tags = ARRAY(SELECT DISTINCT unnest(COALESCE(tags, '{}'::text[]) || ARRAY[${body.tag}]::text[])),
                  updated_at = NOW()
            WHERE id = ANY(${allowedIds}::uuid[])
          `);
          affected = (r as any).rowCount ?? allowedIds.length;
          break;
        }
        case "remove_tag": {
          if (!body.tag) return res.status(400).json({ error: "tag mangler" });
          const r = await db.execute(sql`
            UPDATE customers
              SET tags = ARRAY(SELECT unnest(COALESCE(tags, '{}'::text[])) EXCEPT SELECT ${body.tag}),
                  updated_at = NOW()
            WHERE id = ANY(${allowedIds}::uuid[])
          `);
          affected = (r as any).rowCount ?? allowedIds.length;
          break;
        }
        case "block":
        case "unblock": {
          const r = await db.execute(sql`
            UPDATE customers SET is_blocked = ${body.action === "block"}, updated_at = NOW()
            WHERE id = ANY(${allowedIds}::uuid[])
          `);
          affected = (r as any).rowCount ?? allowedIds.length;
          break;
        }
        case "anonymize": {
          // Best-effort GDPR-anonymisering — overskriver PII med placeholder
          // og fjerner adresser. Faktiske ordre/abonnement bevares for regnskap.
          const r = await db.execute(sql`
            UPDATE customers
              SET email = NULL,
                  first_name = 'Anonymisert',
                  last_name = NULL,
                  tags = COALESCE(tags, '{}'::text[]) || ARRAY['anonymisert']::text[],
                  is_blocked = true,
                  updated_at = NOW()
            WHERE id = ANY(${allowedIds}::uuid[])
          `);
          affected = (r as any).rowCount ?? allowedIds.length;
          break;
        }
        case "create_task": {
          if (!body.taskTitle) return res.status(400).json({ error: "taskTitle mangler" });
          const due = body.taskDueAt ? new Date(body.taskDueAt) : null;
          for (const customerId of allowedIds) {
            await db.execute(sql`
              INSERT INTO customer_tasks (customer_id, title, body, due_at, assignee, status)
              VALUES (${customerId}, ${body.taskTitle}, ${body.taskBody ?? null}, ${due}, ${body.taskAssignee ?? null}, 'open')
            `);
          }
          affected = allowedIds.length;
          break;
        }
      }
      res.json({ success: true, action: body.action, affected });
    } catch (error: any) {
      if (error?.name === "ZodError") return res.status(400).json({ error: error.message });
      console.error("Bulk action error:", error);
      res.status(500).json({ error: "Bulk-action feilet" });
    }
  });

  // Task #1985 (K-3) — CSV-eksport med kolonne-utvalg. Klienten sender liste
  // over ønskede kolonner + samme filter-sett som kunde-listen.
  app.post("/api/admin/customers/export-csv", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        columns: z.array(z.string()).min(1).max(40),
        filters: z.object({}).passthrough().optional(),
        ids: z.array(z.string().uuid()).max(5000).optional(),
      });
      const body = schema.parse(req.body);
      const ALLOWED_COLS: Record<string, string> = {
        id: "id", phone: "phone", email: "email",
        first_name: "first_name", last_name: "last_name",
        country_code: "country_code", city: "city", postal_code: "postal_code",
        rfm_segment: "rfm_segment", health_score: "health_score",
        last_nps_score: "last_nps_score", clv: "clv",
        total_orders: "total_orders", total_revenue: "total_revenue",
        subscription_status: "subscription_status",
        predicted_next_order_at: "predicted_next_order_at",
        last_order_at: "last_order_at", first_order_at: "first_order_at",
        tags: "tags", fraud_score: "fraud_score", is_blocked: "is_blocked",
        created_at: "created_at",
      };
      const cols = body.columns.filter((c) => ALLOWED_COLS[c]);
      if (cols.length === 0) return res.status(400).json({ error: "Ingen gyldige kolonner" });

      // Front-scope IDOR-guard for eksplisitt ids-path. Filter-pathen nedenfor
      // går via storage.getCustomers som allerede aksepterer frontId.
      const sessionFrontId = currentSessionFrontId(req);
      const sessionRole = (req.session as any)?.role as string | undefined;
      let scopedIds: string[] | undefined = body.ids;
      if (scopedIds && scopedIds.length > 0 && sessionFrontId && sessionRole !== "superadmin") {
        const sr = await db.execute(sql`
          SELECT DISTINCT c.id::text AS id FROM customers c
          WHERE c.id = ANY(${scopedIds}::uuid[])
            AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = c.id AND s.front_id = ${sessionFrontId})
        `);
        scopedIds = ((sr as any).rows ?? sr).map((r: any) => r.id);
      }

      const colSql = sql.raw(cols.map((c) => ALLOWED_COLS[c]).join(", "));
      let rows: any[];
      if (scopedIds && scopedIds.length > 0) {
        const result = await db.execute(sql`SELECT ${colSql} FROM customers WHERE id = ANY(${scopedIds}::uuid[]) ORDER BY last_order_at DESC NULLS LAST LIMIT 5000`);
        rows = (result as any).rows ?? result;
      } else if (scopedIds && scopedIds.length === 0) {
        rows = [];
      } else {
        const f: any = body.filters ?? {};
        const customerRows = await storage.getCustomers({
          search: f.search,
          rfmSegment: f.rfmSegment,
          minFraudScore: f.minFraudScore !== undefined ? Number(f.minFraudScore) : undefined,
          countryCode: f.countryCode,
          tag: f.tag,
          subscriptionStatus: f.subscriptionStatus,
          healthMin: f.healthMin !== undefined ? Number(f.healthMin) : undefined,
          healthMax: f.healthMax !== undefined ? Number(f.healthMax) : undefined,
          createdFrom: f.createdFrom ? new Date(f.createdFrom) : undefined,
          createdTo: f.createdTo ? new Date(f.createdTo) : undefined,
          frontId: f.frontId || sessionFrontId || undefined,
          limit: 5000,
        });
        const ids = customerRows.map((c) => c.id);
        if (ids.length === 0) {
          rows = [];
        } else {
          const result = await db.execute(sql`SELECT ${sql.raw(cols.map((c) => ALLOWED_COLS[c]).join(", "))} FROM customers WHERE id = ANY(${ids}::uuid[]) ORDER BY last_order_at DESC NULLS LAST`);
          rows = (result as any).rows ?? result;
        }
      }

      const escape = (v: any): string => {
        if (v === null || v === undefined) return "";
        const s = Array.isArray(v) ? v.join("|") : v instanceof Date ? v.toISOString() : String(v);
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const header = cols.join(",");
      const lines = [header, ...rows.map((r) => cols.map((c) => escape(r[ALLOWED_COLS[c]])).join(","))];
      const csv = "\uFEFF" + lines.join("\n");
      const filename = `kunder_${new Date().toISOString().split("T")[0]}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(csv);
    } catch (error: any) {
      if (error?.name === "ZodError") return res.status(400).json({ error: error.message });
      console.error("Export CSV error:", error);
      res.status(500).json({ error: "CSV-eksport feilet" });
    }
  });

  // Task #1985 (K-3) — Cohort-tabell: nye kunder per kalendermåned + retention
  // (andel som la inn ordre i hver påfølgende måned). 12-måneders default.
  app.get("/api/admin/customers/cohort", requireAdmin, async (req, res) => {
    try {
      const months = Math.max(3, Math.min(24, parseInt(String(req.query.months ?? "12")) || 12));
      const result = await db.execute(sql`
        WITH cohort AS (
          SELECT id, date_trunc('month', COALESCE(first_order_at, created_at))::date AS cohort_month
          FROM customers
          WHERE COALESCE(first_order_at, created_at) >= NOW() - make_interval(months => ${months})
        ),
        orders_by_month AS (
          SELECT o.customer_id, date_trunc('month', o.created_at)::date AS order_month
          FROM orders o
          WHERE o.customer_id IS NOT NULL
            AND o.created_at >= NOW() - make_interval(months => ${months})
            AND o.status IN ('completed','woo_created','manual','processing')
          GROUP BY o.customer_id, date_trunc('month', o.created_at)
        )
        SELECT
          c.cohort_month,
          COUNT(DISTINCT c.id) AS cohort_size,
          json_agg(json_build_object(
            'month_offset', EXTRACT(YEAR FROM age(o.order_month, c.cohort_month))::int * 12 + EXTRACT(MONTH FROM age(o.order_month, c.cohort_month))::int,
            'customers', cnt
          ) ORDER BY EXTRACT(YEAR FROM age(o.order_month, c.cohort_month))::int * 12 + EXTRACT(MONTH FROM age(o.order_month, c.cohort_month))::int) FILTER (WHERE o.order_month IS NOT NULL) AS retention
        FROM cohort c
        LEFT JOIN LATERAL (
          SELECT order_month, COUNT(DISTINCT customer_id)::int AS cnt
          FROM orders_by_month obm
          WHERE obm.customer_id = c.id AND obm.order_month >= c.cohort_month
          GROUP BY order_month
        ) o ON true
        GROUP BY c.cohort_month
        ORDER BY c.cohort_month DESC
      `);
      const rows = ((result as any).rows ?? result) as any[];
      // Aggregér retention per (cohort_month, month_offset).
      const cohorts = rows.map((r: any) => {
        const buckets: Record<number, number> = {};
        for (const item of (r.retention || []) as any[]) {
          if (!item) continue;
          buckets[item.month_offset] = (buckets[item.month_offset] || 0) + Number(item.customers || 0);
        }
        const cohortSize = Number(r.cohort_size || 0);
        const retentionPct: Record<number, number> = {};
        for (const [k, v] of Object.entries(buckets)) {
          retentionPct[Number(k)] = cohortSize > 0 ? Math.round((Number(v) / cohortSize) * 1000) / 10 : 0;
        }
        return {
          cohortMonth: r.cohort_month,
          cohortSize,
          retention: retentionPct,
        };
      });
      res.json({ months, cohorts });
    } catch (error) {
      console.error("Cohort error:", error);
      res.status(500).json({ error: "Kunne ikke hente cohort-data" });
    }
  });

  // Task #1985 (K-3) — Geo-distribusjon. Aggregerer per land + topp-byer.
  app.get("/api/admin/customers/geo-distribution", requireAdmin, async (req, res) => {
    try {
      const sessionFrontId = currentSessionFrontId(req);
      const requestedFrontId = (req.query.frontId as string | undefined) || sessionFrontId || null;

      const countryRes = await db.execute(sql`
        SELECT COALESCE(c.country_code, 'NO') AS country_code, COUNT(*)::int AS customers
        FROM customers c
        ${requestedFrontId
          ? sql`WHERE EXISTS (SELECT 1 FROM subscriptions s WHERE s.customer_id = c.id AND s.front_id = ${requestedFrontId})`
          : sql``}
        GROUP BY COALESCE(c.country_code, 'NO')
        ORDER BY customers DESC
        LIMIT 30
      `);
      const cityRes = await db.execute(sql`
        SELECT TRIM(LOWER(COALESCE(o.city, ''))) AS city_key,
               MAX(o.city) AS city,
               COUNT(DISTINCT o.customer_id)::int AS customers,
               COALESCE(SUM(o.order_value), 0)::bigint AS revenue_ore
        FROM orders o
        WHERE o.city IS NOT NULL AND o.city != ''
          AND o.status IN ('completed','woo_created','manual','processing')
          ${requestedFrontId ? sql`AND o.front_id = ${requestedFrontId}` : sql``}
        GROUP BY TRIM(LOWER(COALESCE(o.city, '')))
        ORDER BY customers DESC
        LIMIT 50
      `);
      res.json({
        countries: ((countryRes as any).rows ?? countryRes) as any[],
        cities: (((cityRes as any).rows ?? cityRes) as any[]).map((r: any) => ({
          city: r.city,
          customers: Number(r.customers || 0),
          revenueOre: Number(r.revenue_ore || 0),
        })),
      });
    } catch (error) {
      console.error("Geo distribution error:", error);
      res.status(500).json({ error: "Kunne ikke hente geo-data" });
    }
  });

  // Task #1985 (K-3) — Segment-overlapp-matrise. For hvert par av materialiserte
  // segmenter teller vi felles medlemmer (Jaccard-style). Begrenset til topp 12
  // segmenter etter member_count for å unngå O(n^2)-eksplosjon.
  app.get("/api/admin/segments/overlap", requireAdmin, async (_req, res) => {
    try {
      const segs = await db.execute(sql`
        SELECT id, name, member_count
        FROM audience_segments
        WHERE is_active = true
          AND computation_mode IN ('cached','materialized','frozen')
          AND member_count > 0
        ORDER BY member_count DESC
        LIMIT 12
      `);
      const segments = (((segs as any).rows ?? segs) as any[]).map((r: any) => ({
        id: r.id, name: r.name, memberCount: Number(r.member_count || 0),
      }));
      if (segments.length === 0) return res.json({ segments: [], matrix: [] });

      const ids = segments.map((s) => s.id);
      const overlapRes = await db.execute(sql`
        SELECT a.segment_id AS a_id, b.segment_id AS b_id, COUNT(*)::int AS shared
        FROM audience_segment_members a
        JOIN audience_segment_members b
          ON a.customer_id = b.customer_id AND a.segment_id < b.segment_id
        WHERE a.segment_id = ANY(${ids}::varchar[]) AND b.segment_id = ANY(${ids}::varchar[])
        GROUP BY a.segment_id, b.segment_id
      `);
      const overlapRows = ((overlapRes as any).rows ?? overlapRes) as any[];
      const map = new Map<string, number>();
      for (const r of overlapRows) {
        map.set(`${r.a_id}|${r.b_id}`, Number(r.shared || 0));
        map.set(`${r.b_id}|${r.a_id}`, Number(r.shared || 0));
      }
      const matrix = segments.map((a) => ({
        segmentId: a.id,
        cells: segments.map((b) => {
          if (a.id === b.id) return { segmentId: b.id, shared: a.memberCount, jaccard: 1 };
          const shared = map.get(`${a.id}|${b.id}`) ?? 0;
          const union = a.memberCount + b.memberCount - shared;
          return { segmentId: b.id, shared, jaccard: union > 0 ? Math.round((shared / union) * 1000) / 1000 : 0 };
        }),
      }));
      res.json({ segments, matrix });
    } catch (error) {
      console.error("Segment overlap error:", error);
      res.status(500).json({ error: "Kunne ikke beregne overlapp" });
    }
  });

  // Task #1985 (K-3) — Distinct tag-liste for filter-dropdown.
  app.get("/api/admin/customers/tags", requireAdmin, async (_req, res) => {
    try {
      const result = await db.execute(sql`
        SELECT tag, COUNT(*)::int AS customers
        FROM (SELECT UNNEST(COALESCE(tags, '{}'::text[])) AS tag FROM customers) t
        WHERE tag IS NOT NULL AND tag != ''
        GROUP BY tag
        ORDER BY customers DESC, tag ASC
        LIMIT 100
      `);
      res.json(((result as any).rows ?? result) as any[]);
    } catch (error) {
      console.error("Get tags error:", error);
      res.status(500).json({ error: "Kunne ikke hente tags" });
    }
  });

  app.get("/api/admin/customers/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getCustomerStats();
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente kundestatistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente kundestatistikk" });
    }
  });

  app.get("/api/admin/customers/:id", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      const addresses = await storage.getCustomerAddresses(customer.id);
      const customerOrders = await storage.getOrdersByCustomerId(customer.id);
      res.json({ customer, addresses, orders: customerOrders });
    } catch (error) {
      console.error("Kunne ikke hente kunde:", error);
      res.status(500).json({ error: "Kunne ikke hente kunde" });
    }
  });

  app.put("/api/admin/customers/:id/block", requireAdmin, async (req, res) => {
    try {
      const { isBlocked } = req.body;
      const updated = await storage.updateCustomer(req.params.id, { isBlocked: !!isBlocked });
      if (!updated) return res.status(404).json({ error: "Kunde ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Kunne ikke oppdatere kunde:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere kunde" });
    }
  });

  app.get("/api/admin/fraud/profiles", requireAdmin, async (req, res) => {
    try {
      const { isActive, limit } = req.query;
      const profiles = await storage.getFraudProfiles({
        isActive: isActive !== undefined ? isActive === 'true' : true,
        limit: limit ? parseInt(limit as string) : 100,
      });
      res.json(profiles);
    } catch (error) {
      console.error("Kunne ikke hente svindelprofiler:", error);
      res.status(500).json({ error: "Kunne ikke hente svindelprofiler" });
    }
  });

  app.get("/api/admin/fraud/high-risk-orders", requireAdmin, async (req, res) => {
    try {
      const minScore = parseInt(req.query.minScore as string) || 31;
      const sinceRaw = req.query.since as string | undefined;
      const since = sinceRaw ? new Date(sinceRaw) : undefined;
      const sinceDate = since && !isNaN(since.getTime()) ? since : undefined;
      const highRisk = await storage.getHighRiskOrders(minScore, sinceDate);
      res.json(highRisk);
    } catch (error) {
      console.error("Kunne ikke hente høyrisiko-ordrer:", error);
      res.status(500).json({ error: "Kunne ikke hente høyrisiko-ordrer" });
    }
  });

  app.post("/api/admin/fraud/review/:orderId", requireAdmin, async (req, res) => {
    try {
      const { action } = req.body;
      const order = await storage.getOrderById(req.params.orderId);
      if (!order) return res.status(404).json({ error: "Ordre ikke funnet" });

      if (action === 'approve') {
        const baseUrl = `https://${req.headers.host}`;
        const result = await handleFraudReviewApprove(order, baseUrl);
        res.json(result);
      } else if (action === 'reject') {
        const result = await handleFraudReviewReject(order);
        res.json(result);
      } else {
        res.status(400).json({ error: "Ugyldig handling" });
      }
    } catch (error: any) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("Fraud review error:", error);
      res.status(500).json({ error: "Kunne ikke behandle svindelgjennomgang" });
    }
  });

  app.post("/api/admin/orders/bulk-action", requireAdmin, async (req, res) => {
    try {
      const { orderIds, action } = req.body;
      if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
        return res.status(400).json({ error: "Ingen ordrer valgt" });
      }
      if (!["approve", "reject", "retry"].includes(action)) {
        return res.status(400).json({ error: "Ugyldig handling" });
      }

      const baseUrl = `https://${req.headers.host}`;
      const { results, summary } = await processBulkOrderAction(orderIds, action, baseUrl);
      res.json({ success: true, results, summary });
    } catch (error) {
      console.error("Bulk order action error:", error);
      res.status(500).json({ error: "Kunne ikke utføre bulk-handling" });
    }
  });

  app.post("/api/admin/fraud/deactivate/:id", requireAdmin, async (req, res) => {
    try {
      await storage.deactivateFraudProfile(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Kunne ikke deaktivere profil:", error);
      res.status(500).json({ error: "Kunne ikke deaktivere profil" });
    }
  });

  app.get("/api/admin/badge-counts", requireAdmin, async (req, res) => {
    try {
      const result = await getBadgeCounts();
      res.json(result);
    } catch (error) {
      // Task #333 — ikke svelg DB-feil. Frontend må kunne vise rødt
      // varsel-indikator i sidebaren istedenfor falske nuller.
      console.error("Badge counts error:", error);
      res.status(500).json({
        error: "Kunne ikke hente badge-tellinger",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.get("/api/admin/action-items", requireAdmin, async (req, res) => {
    try {
      const result = await getActionItems();
      res.json(result);
    } catch (error) {
      // Task #333 — ikke returner tomme lister ved DB-feil. Det skjuler
      // reelle problemer og gir falsk trygghet om at "alt er greit".
      console.error("Action items error:", error);
      res.status(500).json({
        error: "Kunne ikke hente handlingspunkter",
        details: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.get("/api/admin/visitor-profiles", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 200);
      const offset = clampInt(req.query.offset as string | undefined, 0, 0, 100000);
      // Task #361 — admin-trafikk filtreres ut fra totalen som standard
      // for å gi rene besøkstall i intelligence-dashbordet.
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const profiles = await storage.getVisitorProfiles(limit, offset);
      const totalCount = await storage.getVisitorProfileCount({ excludeAdmin: !includeAdmin });
      const totalIncludingAdmin = await storage.getVisitorProfileCount();
      const mapped = profiles.map(mapVisitorProfile);
      res.json({
        visitors: mapped,
        total: totalCount,
        totalIncludingAdmin,
        excludeAdmin: !includeAdmin,
      });
    } catch (error) {
      console.error("Visitor profiles error:", error);
      res.status(500).json({ error: "Could not get visitor profiles" });
    }
  });

  app.get("/api/admin/visitor-profiles/:visitorId", requireAdmin, async (req, res) => {
    try {
      const profile = await storage.getVisitorProfileByVisitorId(req.params.visitorId);
      if (!profile) return res.status(404).json({ error: "Not found" });
      res.json(profile);
    } catch (error) {
      console.error("Visitor profile error:", error);
      res.status(500).json({ error: "Could not get visitor profile" });
    }
  });

  app.get("/api/admin/fb/events", requireAdmin, async (req, res) => {
    try {
      const { eventName, success, limit, days } = req.query;
      const startDate = days ? new Date(Date.now() - parseInt(days as string) * 86400000) : undefined;
      const events = await storage.getFbEventLogs({
        eventName: eventName as string,
        success: success !== undefined ? success === 'true' : undefined,
        limit: limit ? parseInt(limit as string) : 100,
        startDate,
      });
      res.json(events);
    } catch (error) {
      console.error("Kunne ikke hente FB-hendelser:", error);
      res.status(500).json({ error: "Kunne ikke hente FB-hendelser" });
    }
  });

  app.get("/api/admin/fb/emq", requireAdmin, async (req, res) => {
    try {
      const days = clampInt(req.query.days as string | undefined, 7, 1, 365);
      const stats = await storage.getFbEmqStats(days);
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente EMQ-statistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente EMQ-statistikk" });
    }
  });

  app.get("/api/admin/adblocker-stats", requireAdmin, async (req, res) => {
    try {
      // Task #361 — admin-trafikk ekskluderes som standard så
      // adblock-andelen reflekterer faktiske besøkende.
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const stats = await storage.getAdBlockerStats({ excludeAdmin: !includeAdmin });
      res.json(stats);
    } catch (error) {
      console.error("Ad blocker stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente annonseblokkering-statistikk" });
    }
  });

  app.get("/api/admin/vpn-stats", requireAdmin, async (req, res) => {
    try {
      const includeAdmin = parseIncludeAdmin(req.query as any);
      const stats = await storage.getVpnStats({ excludeAdmin: !includeAdmin });
      res.json(stats);
    } catch (error) {
      console.error("Failed to get VPN stats:", error);
      res.status(500).json({ error: "Failed to get VPN stats" });
    }
  });

  app.get("/api/admin/conversions/pending", requireAdmin, async (req, res) => {
    try {
      const status = req.query.status as string;
      const pending = await storage.getPendingConversions(status);
      res.json(pending);
    } catch (error) {
      console.error("Kunne ikke hente ventende konverteringer:", error);
      res.status(500).json({ error: "Kunne ikke hente ventende konverteringer" });
    }
  });

  app.get("/api/admin/conversions/summary", requireAdmin, async (req, res) => {
    try {
      const sinceRaw = req.query.since as string | undefined;
      const since = sinceRaw ? new Date(sinceRaw) : undefined;
      const sinceDate = since && !isNaN(since.getTime()) ? since : undefined;
      const stats = await storage.getPendingConversionStats(sinceDate);
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente konverterings-sammendrag:", error);
      res.status(500).json({ error: "Kunne ikke hente konverterings-sammendrag" });
    }
  });

  app.get("/api/admin/woo/sync-log", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 1000);
      const sinceRaw = req.query.since as string | undefined;
      const since = sinceRaw ? new Date(sinceRaw) : undefined;
      const sinceDate = since && !isNaN(since.getTime()) ? since : undefined;
      const logs = await storage.getWooSyncLogs(limit, sinceDate);
      res.json(logs);
    } catch (error) {
      console.error("Kunne ikke hente synkroniseringslogg:", error);
      res.status(500).json({ error: "Kunne ikke hente synkroniseringslogg" });
    }
  });

  app.post("/api/admin/woo/backfill-order-items", requireAdmin, async (req, res) => {
    try {
      const { backfillWooOrderItems } = await import("../woocommerce");
      const limitRaw = (req.body?.limit ?? req.query?.limit) as string | number | undefined;
      const limit = limitRaw !== undefined ? Number(limitRaw) : undefined;
      const result = await backfillWooOrderItems({ limit: Number.isFinite(limit) ? limit : undefined });
      res.json(result);
    } catch (error) {
      console.error("Kunne ikke kjøre order-items backfill:", error);
      res.status(500).json({ error: "Kunne ikke kjøre backfill" });
    }
  });

  app.get("/api/admin/woo/sync-trend", requireAdmin, async (req, res) => {
    try {
      const sinceRaw = req.query.since as string | undefined;
      const granRaw = (req.query.granularity as string | undefined)?.toLowerCase();
      const granularity: "hour" | "day" = granRaw === "hour" ? "hour" : "day";
      const since = sinceRaw ? new Date(sinceRaw) : new Date(Date.now() - 24 * 60 * 60 * 1000);
      const sinceDate = !isNaN(since.getTime())
        ? since
        : new Date(Date.now() - 24 * 60 * 60 * 1000);
      const trend = await storage.getWooSyncTrend(sinceDate, granularity);
      res.json({ since: sinceDate.toISOString(), granularity, buckets: trend });
    } catch (error) {
      console.error("Kunne ikke hente synktrend:", error);
      res.status(500).json({ error: "Kunne ikke hente synktrend" });
    }
  });

  app.post("/api/admin/rfm/recompute", requireAdmin, async (req, res) => {
    try {
      const { recomputeAllRFM } = await import("../rfm-engine");
      const result = await recomputeAllRFM();
      res.json(result);
    } catch (error) {
      console.error("Kunne ikke beregne RFM:", error);
      res.status(500).json({ error: "Kunne ikke beregne RFM" });
    }
  });

  app.post("/api/admin/ai/customer-insights", requireAdmin, async (req, res) => {
    try {
      const result = await generateCustomerInsights();
      res.json(result);
    } catch (error) {
      console.error("AI customer insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere kundeinnsikt" });
    }
  });

  app.post("/api/admin/ai/fraud-insights", requireAdmin, async (req, res) => {
    try {
      const result = await generateFraudInsights();
      res.json(result);
    } catch (error) {
      console.error("AI fraud insights error:", error);
      res.status(500).json({ error: "Kunne ikke generere svindelinnsikt" });
    }
  });

  app.get("/api/admin/orders/by-phone/:phone", requireAdmin, async (req, res) => {
    try {
      const phone = decodeURIComponent(req.params.phone);
      const phoneOrders = await db.select()
        .from(orders)
        .where(eq(orders.phone, phone))
        .orderBy(desc(orders.createdAt));
      res.json(phoneOrders);
    } catch (error) {
      console.error("Get orders by phone error:", error);
      res.status(500).json({ error: "Kunne ikke hente ordrer for telefonnummer" });
    }
  });

  app.post("/api/admin/ai/fraud-assessment", requireAdmin, async (req, res) => {
    try {
      const { order, customerOrders } = req.body;
      if (!order) return res.status(400).json({ error: "Ordredata påkrevd" });
      const assessment = await generateFraudAssessment(order, customerOrders);
      res.json(assessment);
    } catch (error) {
      console.error("AI fraud assessment error:", error);
      res.status(500).json({ error: "Kunne ikke generere svindelvurdering" });
    }
  });

  app.get("/api/admin/segments", requireAdmin, async (_req, res) => {
    try {
      const segments = await db.select().from(audienceSegments).orderBy(desc(audienceSegments.createdAt));
      res.json(segments);
    } catch (error) {
      console.error("Get segments error:", error);
      res.status(500).json({ error: "Kunne ikke hente segmenter" });
    }
  });

  // Live evaluering uten å lagre — driver "Bygg segment"-modalen.
  app.post("/api/admin/segments/evaluate", requireAdmin, async (req, res) => {
    try {
      const rules = req.body?.rules ?? req.body;
      const limit = Math.max(1, Math.min(20, Number(req.body?.previewLimit) || 5));

      const [count, sample] = await Promise.all([
        estimateSegmentSize(rules),
        querySegmentCustomers(rules, true),
      ]);

      const totalOrders = sample.reduce((s: number, c: any) => s + (Number(c.orderCount) || 0), 0);
      const totalRevenue = sample.reduce((s: number, c: any) => s + (Number(c.totalRevenue) || 0), 0);
      const aov = sample.length > 0 ? totalRevenue / sample.length : 0;
      const avgOrders = sample.length > 0 ? totalOrders / sample.length : 0;

      const preview = sample.slice(0, limit).map((c: any) => ({
        firstName: c.firstName ?? null,
        lastName: c.lastName ?? null,
        city: c.city ?? null,
        emailMasked: c.email ? String(c.email).replace(/(.{2}).+(@.+)/, "$1***$2") : null,
        orderCount: Number(c.orderCount) || 0,
        totalRevenue: Number(c.totalRevenue) || 0,
        clv: Number(c.clv) || 0,
      }));

      res.json({ count, preview, aggregate: { aov, avgOrders, totalRevenue } });
    } catch (error) {
      console.error("Segment evaluate error:", error);
      res.status(500).json({ error: "Kunne ikke evaluere regler" });
    }
  });

  // Task #1997 (S-1) — historikk: hent alle versjoner for et segment.
  app.get("/api/admin/segments/:id/history", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select()
        .from(audienceSegmentHistory)
        .where(eq(audienceSegmentHistory.segmentId, req.params.id))
        .orderBy(desc(audienceSegmentHistory.changedAt))
        .limit(100);
      res.json(rows);
    } catch (error) {
      console.error("Get segment history error:", error);
      res.status(500).json({ error: "Kunne ikke hente segment-historikk" });
    }
  });

  // Task #1997 (S-1) — manuell trigg av recompute (admin "Beregn nå").
  app.post("/api/admin/segments/:id/recompute", requireAdmin, async (req, res) => {
    try {
      const { recomputeSegment } = await import("../services/segment-recompute-service");
      const force = req.body?.force === true;
      const result = await recomputeSegment(req.params.id, { force });
      res.json(result);
    } catch (error) {
      console.error("Recompute segment error:", error);
      res.status(500).json({ error: "Kunne ikke kjøre recompute" });
    }
  });

  // Task #1997 (S-1) — frys/tin opp segment.
  app.post("/api/admin/segments/:id/freeze", requireAdmin, async (req, res) => {
    try {
      const { freezeSegment, unfreezeSegment } = await import("../services/segment-recompute-service");
      const action = req.body?.action === "unfreeze" ? "unfreeze" : "freeze";
      if (action === "freeze") {
        await freezeSegment(req.params.id);
      } else {
        const targetMode = req.body?.targetMode === "live" || req.body?.targetMode === "cached" || req.body?.targetMode === "materialized"
          ? req.body.targetMode
          : "materialized";
        await unfreezeSegment(req.params.id, targetMode);
      }
      // Skriv historikk-rad så frysing/unfrys er sporbar.
      const [seg] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, req.params.id)).limit(1);
      if (seg) {
        await db.insert(audienceSegmentHistory).values({
          segmentId: req.params.id,
          rules: seg.rules as any,
          name: seg.name,
          description: seg.description ?? null,
          computationMode: seg.computationMode ?? null,
          refreshSchedule: seg.refreshSchedule ?? null,
          changeKind: action === "freeze" ? "frozen" : "unfrozen",
          changedBy: (req as any).session?.username ?? "admin",
        });
      }
      res.json({ ok: true, action });
    } catch (error) {
      console.error("Freeze segment error:", error);
      res.status(500).json({ error: "Kunne ikke endre frysestatus" });
    }
  });

  app.post("/api/admin/segments", requireAdmin, async (req, res) => {
    try {
      const parsed = insertAudienceSegmentSchema.parse(req.body);
      const estimated = await estimateSegmentSize(parsed.rules as any);
      const [segment] = await db.insert(audienceSegments).values({
        ...parsed,
        estimatedSize: estimated,
      }).returning();
      // Task #1997 (S-1) — første historikk-rad markerer opprettelse.
      await db.insert(audienceSegmentHistory).values({
        segmentId: segment.id,
        rules: segment.rules as any,
        name: segment.name,
        description: segment.description ?? null,
        computationMode: segment.computationMode ?? null,
        refreshSchedule: segment.refreshSchedule ?? null,
        changeKind: "created",
        changedBy: (req as any).session?.username ?? "admin",
      });
      res.json(segment);
    } catch (error) {
      console.error("Create segment error:", error);
      res.status(500).json({ error: "Kunne ikke opprette segment" });
    }
  });

  app.put("/api/admin/segments/:id", requireAdmin, async (req, res) => {
    try {
      const { name, description, rules, platforms, syncFrequency, isActive, computationMode, refreshSchedule } = req.body;
      const estimated = rules ? await estimateSegmentSize(rules) : undefined;
      const updateData: any = { updatedAt: new Date() };
      if (name !== undefined) updateData.name = name;
      if (description !== undefined) updateData.description = description;
      if (rules !== undefined) updateData.rules = rules;
      if (platforms !== undefined) updateData.platforms = platforms;
      if (syncFrequency !== undefined) updateData.syncFrequency = syncFrequency;
      if (isActive !== undefined) updateData.isActive = isActive;
      if (estimated !== undefined) updateData.estimatedSize = estimated;
      // Task #1997 (S-1) — nye felter for computation-mode og recompute-schedule.
      if (computationMode !== undefined && ["live","cached","materialized","frozen"].includes(computationMode)) {
        updateData.computationMode = computationMode;
        if (computationMode === "frozen") updateData.frozenAt = new Date();
        else updateData.frozenAt = null;
      }
      if (refreshSchedule !== undefined && ["manual","hourly","daily","realtime"].includes(refreshSchedule)) {
        updateData.refreshSchedule = refreshSchedule;
      }

      // Task #1997 (S-1) — audit-hook: snapshot FØR-versjon i historikk.
      const [prev] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, req.params.id)).limit(1);
      if (prev) {
        const rulesChanged = rules !== undefined && JSON.stringify(rules) !== JSON.stringify(prev.rules);
        const modeChanged = computationMode !== undefined && computationMode !== (prev.computationMode ?? "live");
        const metaChanged = (name !== undefined && name !== prev.name)
          || (description !== undefined && description !== prev.description)
          || (refreshSchedule !== undefined && refreshSchedule !== (prev.refreshSchedule ?? "manual"));
        const changeKind = rulesChanged ? "rules_changed" : modeChanged ? "mode_changed" : metaChanged ? "meta_changed" : null;
        if (changeKind) {
          await db.insert(audienceSegmentHistory).values({
            segmentId: req.params.id,
            rules: prev.rules as any,
            name: prev.name,
            description: prev.description ?? null,
            computationMode: prev.computationMode ?? null,
            refreshSchedule: prev.refreshSchedule ?? null,
            changeKind,
            changedBy: (req as any).session?.username ?? "admin",
          });
        }
      }

      const [updated] = await db.update(audienceSegments)
        .set(updateData)
        .where(eq(audienceSegments.id, req.params.id))
        .returning();
      res.json(updated);
    } catch (error) {
      console.error("Update segment error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere segment" });
    }
  });

  app.delete("/api/admin/segments/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(audienceSyncRuns).where(eq(audienceSyncRuns.segmentId, req.params.id));
      await db.delete(audienceSegments).where(eq(audienceSegments.id, req.params.id));
      res.json({ ok: true });
    } catch (error) {
      console.error("Delete segment error:", error);
      res.status(500).json({ error: "Kunne ikke slette segment" });
    }
  });

  app.get("/api/admin/segments/:id/preview", requireAdmin, async (req, res) => {
    try {
      const result = await previewSegment(req.params.id);
      if (!result) return res.status(404).json({ error: "Segment ikke funnet" });
      res.json(result);
    } catch (error) {
      console.error("Segment preview error:", error);
      res.status(500).json({ error: "Kunne ikke forhåndsvise segment" });
    }
  });

  app.post("/api/admin/segments/:id/sync", requireAdmin, async (req, res) => {
    try {
      // Task #2000 (S-4) — støtter både legacy `platform` og ny multi-kanal
      // `platforms: string[]`. Når flere kanaler er angitt kjører vi adapter
      // pr. kanal og returnerer en array av resultater.
      const { platform, platforms } = req.body as { platform?: string; platforms?: string[] };
      const list: string[] = Array.isArray(platforms) && platforms.length > 0
        ? platforms
        : platform
          ? [platform]
          : [];
      if (list.length === 0) return res.status(400).json({ error: "Plattform påkrevd" });
      const results = [] as any[];
      for (const ch of list) {
        const r = await syncSegment(req.params.id, ch);
        if (!r) return res.status(404).json({ error: "Segment ikke funnet" });
        results.push(r);
      }
      res.json({ runs: results, count: results.length });
    } catch (error) {
      console.error("Segment sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere segment" });
    }
  });

  // Task #2000 (S-4) — Kostnadsestimat før manuell sync.
  app.post("/api/admin/segments/:id/sync-cost-estimate", requireAdmin, async (req, res) => {
    try {
      const { platforms } = req.body as { platforms?: string[] };
      if (!Array.isArray(platforms) || platforms.length === 0) {
        return res.status(400).json({ error: "platforms (array) påkrevd" });
      }
      const { getAudienceSyncCpm, estimateSyncCostNok, SUPPORTED_CHANNELS } = await import("../services/audience-sync-cpm");
      const [seg] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, req.params.id)).limit(1);
      if (!seg) return res.status(404).json({ error: "Segment ikke funnet" });
      const memberCount = (seg.memberCount && seg.memberCount > 0)
        ? seg.memberCount
        : (seg.estimatedSize ?? 0);
      const cpm = await getAudienceSyncCpm();
      const breakdown = platforms
        .filter((p) => (SUPPORTED_CHANNELS as readonly string[]).includes(p))
        .map((p) => ({
          channel: p,
          cpmNok: cpm[p as keyof typeof cpm] as number,
          estimatedNok: estimateSyncCostNok(p as any, memberCount, cpm),
        }));
      const totalNok = breakdown.reduce((s, b) => s + b.estimatedNok, 0);
      res.json({ memberCount, breakdown, totalNok });
    } catch (error) {
      console.error("Sync cost estimate error:", error);
      res.status(500).json({ error: "Kunne ikke beregne kostnadsestimat" });
    }
  });

  // Task #2000 (S-4) — Hent / oppdater CPM-konfig.
  app.get("/api/admin/audience-sync-cpm", requireAdmin, async (_req, res) => {
    try {
      const { getAudienceSyncCpm } = await import("../services/audience-sync-cpm");
      res.json(await getAudienceSyncCpm());
    } catch (error) {
      console.error("Get audience-sync-cpm error:", error);
      res.status(500).json({ error: "Kunne ikke hente CPM" });
    }
  });

  app.put("/api/admin/audience-sync-cpm", requireAdmin, async (req, res) => {
    try {
      const { audienceSyncCpmInputSchema, updateAudienceSyncCpm } = await import("../services/audience-sync-cpm");
      const parsed = audienceSyncCpmInputSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const updated = await updateAudienceSyncCpm(parsed.data, (req as any).session?.username ?? null);
      res.json(updated);
    } catch (error) {
      console.error("Update audience-sync-cpm error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere CPM" });
    }
  });

  // Task #2000 (S-4) — Orb foreslår navn + beskrivelse for et utkast.
  app.post("/api/admin/segments/ai-name", requireAdmin, async (req, res) => {
    try {
      const { rules, memberCount } = req.body as { rules: unknown; memberCount?: number };
      if (!rules) return res.status(400).json({ error: "rules påkrevd" });
      const { suggestSegmentName } = await import("../services/segment-recommender");
      const out = await suggestSegmentName(rules, Number(memberCount) || 0);
      if (!out) return res.status(502).json({ error: "AI returnerte ikke et gyldig forslag" });
      res.json(out);
    } catch (error: any) {
      console.error("AI segment-name error:", error);
      res.status(500).json({ error: error?.message ?? "Kunne ikke generere navn" });
    }
  });

  // Task #2000 (S-4) — Orb foreslår nye segment-ideer fra ML-felter.
  app.post("/api/admin/segments/ai-recommend-from-ml", requireAdmin, async (_req, res) => {
    try {
      const { recommendSegmentsFromMl } = await import("../services/segment-recommender");
      const recs = await recommendSegmentsFromMl();
      res.json({ recommendations: recs });
    } catch (error: any) {
      console.error("AI segment-recommend error:", error);
      res.status(500).json({ error: error?.message ?? "Kunne ikke generere anbefalinger" });
    }
  });

  app.get("/api/admin/segments/:id/export-csv", requireAdmin, async (req, res) => {
    try {
      // Task #1999 (S-3) — `format=hashed|plaintext` og obligatorisk
      // `purpose` (fri-tekst eller forhåndsvalgt) lagres til audit-log
      // for GDPR-sporbarhet. Plaintext er gated på marketing-consent.
      const format = req.query.format === "plaintext" ? "plaintext" : "hashed";
      const purpose = String(req.query.purpose ?? "").trim() || `segment_csv_export_${format}`;
      const result = await exportSegmentCsv(req.params.id, { format, purpose });
      if (!result) return res.status(404).json({ error: "Segment ikke funnet" });
      try {
        await db.insert(dataExportAudit).values({
          purpose,
          segmentId: req.params.id,
          exportedBy: (req as any).session?.username ?? "admin",
          rowCount: result.rowCount ?? 0,
          format: `csv_${format}`,
        });
      } catch (auditErr) {
        console.warn("Audit log failed for segment export:", auditErr);
      }
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
      res.send(result.csvContent);
    } catch (error) {
      console.error("Segment CSV export error:", error);
      res.status(500).json({ error: "Kunne ikke eksportere segment som CSV" });
    }
  });

  // Task #1999 (S-3) — sammenligning vs base: AOV/CLV/orders/churn-proxy
  // for medlemmer i segmentet vs alle kunder. Multipler returneres som
  // tall (segment / base) slik at frontend kan vise "+2.4×".
  // Per-segment in-memory cache med 60s TTL — sammenligning er tung
  // (full kunde-aggregering) og endrer seg lite mellom drawer-faner.
  const comparisonCache = new Map<string, { at: number; payload: any }>();
  const COMPARISON_TTL_MS = 60_000;
  app.get("/api/admin/segments/:id/comparison", requireAdmin, async (req, res) => {
    try {
      const segmentId = req.params.id;
      const cached = comparisonCache.get(segmentId);
      if (cached && Date.now() - cached.at < COMPARISON_TTL_MS) {
        return res.json({ ...cached.payload, cached: true });
      }
      const [seg] = await db.select().from(audienceSegments).where(eq(audienceSegments.id, segmentId)).limit(1);
      if (!seg) return res.status(404).json({ error: "Segment ikke funnet" });

      const aggSql = sql`
        AVG(COALESCE(${customers.totalRevenue}, 0) / NULLIF(${customers.totalOrders}, 0))::float AS aov,
        AVG(COALESCE(${customers.clv}, 0))::float AS clv,
        AVG(COALESCE(${customers.totalOrders}, 0))::float AS orders,
        (COUNT(*) FILTER (WHERE ${customers.lastOrderAt} IS NULL OR ${customers.lastOrderAt} < NOW() - interval '90 days'))::float
          / NULLIF(COUNT(*), 0)::float AS churn_rate,
        COUNT(*)::int AS n
      `;

      const baseRows = await db.execute(sql`SELECT ${aggSql} FROM ${customers}`);
      const baseRow = ((baseRows as any).rows ?? [])[0] ?? {};

      const segRows = await db.execute(sql`
        SELECT ${aggSql}
        FROM ${customers}
        INNER JOIN ${audienceSegmentMembers}
          ON ${audienceSegmentMembers.customerId} = ${customers.id}
         AND ${audienceSegmentMembers.segmentId} = ${segmentId}
      `);
      const segRow = ((segRows as any).rows ?? [])[0] ?? {};

      const num = (v: any) => (v === null || v === undefined ? 0 : Number(v));
      const safeRatio = (s: number, b: number) => (b > 0 ? s / b : null);

      const payload = {
        segmentId,
        segmentSize: num(segRow.n),
        baseSize: num(baseRow.n),
        segment: {
          aov: num(segRow.aov),
          clv: num(segRow.clv),
          orders: num(segRow.orders),
          churnRate: num(segRow.churn_rate),
        },
        base: {
          aov: num(baseRow.aov),
          clv: num(baseRow.clv),
          orders: num(baseRow.orders),
          churnRate: num(baseRow.churn_rate),
        },
        multiples: {
          aov: safeRatio(num(segRow.aov), num(baseRow.aov)),
          clv: safeRatio(num(segRow.clv), num(baseRow.clv)),
          orders: safeRatio(num(segRow.orders), num(baseRow.orders)),
          churnRate: safeRatio(num(segRow.churn_rate), num(baseRow.churn_rate)),
        },
      };
      comparisonCache.set(segmentId, { at: Date.now(), payload });
      res.json(payload);
    } catch (error) {
      console.error("Segment comparison error:", error);
      res.status(500).json({ error: "Kunne ikke beregne sammenligning" });
    }
  });

  // Task #1999 (S-3) — daglig tidsserie for medlems-antall.
  app.get("/api/admin/segments/:id/timeseries", requireAdmin, async (req, res) => {
    try {
      const days = Math.max(1, Math.min(365, Number(req.query.days) || 30));
      const rows = await db.execute(sql`
        SELECT day, member_count
        FROM audience_segment_size_snapshots
        WHERE segment_id = ${req.params.id}
          AND day >= to_char(NOW() - (${days} * interval '1 day'), 'YYYY-MM-DD')
        ORDER BY day ASC
      `);
      const points = ((rows as any).rows ?? []).map((r: any) => ({
        day: r.day,
        memberCount: Number(r.member_count) || 0,
      }));
      res.json({ days, points });
    } catch (error) {
      console.error("Segment timeseries error:", error);
      res.status(500).json({ error: "Kunne ikke hente tidsserie" });
    }
  });

  // Task #1999 (S-3) — "Brukt i": søker direkte FK + jsonb-tekst-match
  // i marketing_flows / automation_flows / ad_campaigns / cross_channel_sends.
  app.get("/api/admin/segments/:id/used-in", requireAdmin, async (req, res) => {
    try {
      const segmentId = req.params.id;
      const idLike = `%${segmentId}%`;

      const [crossChannel, marketing, automation, campaigns, triggers] = await Promise.all([
        db.select({ id: crossChannelSends.id, name: crossChannelSends.name, status: crossChannelSends.status })
          .from(crossChannelSends)
          .where(eq(crossChannelSends.audienceSegmentId, segmentId))
          .limit(50),
        db.execute(sql`
          SELECT id, name, status FROM marketing_flows
          WHERE definition::text LIKE ${idLike}
          LIMIT 50
        `),
        db.execute(sql`
          SELECT id, name, is_active AS "isActive"
          FROM automation_flows
          WHERE nodes::text LIKE ${idLike} OR settings::text LIKE ${idLike}
          LIMIT 50
        `),
        db.execute(sql`
          SELECT id, name, status FROM ad_campaigns
          WHERE target_audience::text LIKE ${idLike}
          LIMIT 50
        `),
        db.select().from(audienceSegmentTriggers).where(eq(audienceSegmentTriggers.segmentId, segmentId)),
      ]);

      res.json({
        crossChannelSends: crossChannel,
        marketingFlows: ((marketing as any).rows ?? []),
        automationFlows: ((automation as any).rows ?? []),
        adCampaigns: ((campaigns as any).rows ?? []),
        triggers,
      });
    } catch (error) {
      console.error("Segment used-in error:", error);
      res.status(500).json({ error: "Kunne ikke hente bruk-referanser" });
    }
  });

  // Task #1999 (S-3) — entry/exit-trigger-config: list / create / delete.
  app.get("/api/admin/segments/:id/triggers", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select()
        .from(audienceSegmentTriggers)
        .where(eq(audienceSegmentTriggers.segmentId, req.params.id))
        .orderBy(desc(audienceSegmentTriggers.createdAt));
      res.json(rows);
    } catch (error) {
      console.error("List segment triggers error:", error);
      res.status(500).json({ error: "Kunne ikke hente triggers" });
    }
  });

  const triggerCreateSchema = z.object({
    eventType: z.enum(["entered", "exited"]),
    flowKind: z.enum(["marketing", "automation"]).default("automation"),
    flowId: z.string().min(1),
    isActive: z.boolean().default(true),
  });

  app.post("/api/admin/segments/:id/triggers", requireAdmin, async (req, res) => {
    try {
      const parsed = triggerCreateSchema.parse(req.body);
      const [row] = await db.insert(audienceSegmentTriggers).values({
        segmentId: req.params.id,
        eventType: parsed.eventType,
        flowKind: parsed.flowKind,
        flowId: parsed.flowId,
        isActive: parsed.isActive,
      }).returning();
      res.json(row);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: "Ugyldig input", details: error.flatten() });
      console.error("Create segment trigger error:", error);
      res.status(500).json({ error: "Kunne ikke opprette trigger" });
    }
  });

  app.delete("/api/admin/segments/:id/triggers/:triggerId", requireAdmin, async (req, res) => {
    try {
      await db.delete(audienceSegmentTriggers).where(and(
        eq(audienceSegmentTriggers.id, req.params.triggerId),
        eq(audienceSegmentTriggers.segmentId, req.params.id),
      ));
      res.json({ ok: true });
    } catch (error) {
      console.error("Delete segment trigger error:", error);
      res.status(500).json({ error: "Kunne ikke slette trigger" });
    }
  });

  // Task #1999 (S-3) — CSV-import: opprett frosset segment fra
  // upload av e-post/telefon-liste. Matcher mot customers-tabellen og
  // returnerer rapport over treff vs ukjent.
  const segmentImportUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
  app.post("/api/admin/segments/import-csv", requireAdmin, segmentImportUpload.single("file"), async (req: Request, res: Response) => {
    try {
      const name = String((req.body?.name ?? "").trim() || `CSV-import ${new Date().toISOString().slice(0, 10)}`);
      const description = String(req.body?.description ?? "") || null;
      const csvText = req.file?.buffer
        ? req.file.buffer.toString("utf-8")
        : typeof req.body?.csv === "string"
        ? req.body.csv
        : "";
      if (!csvText.trim()) return res.status(400).json({ error: "Mangler CSV-data" });

      const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length === 0) return res.status(400).json({ error: "CSV er tom" });

      // Detect header (skip row 1 if it contains "email"/"phone"/"telefon")
      const first = lines[0].toLowerCase();
      const hasHeader = /email|phone|telefon|mobil/.test(first);
      const dataLines = hasHeader ? lines.slice(1) : lines;

      const emails = new Set<string>();
      const phones = new Set<string>();
      for (const ln of dataLines) {
        for (const cell of ln.split(/[,;\t]/)) {
          const v = cell.trim().replace(/^"|"$/g, "");
          if (!v) continue;
          if (v.includes("@")) emails.add(v.toLowerCase());
          else if (/^\+?\d[\d\s().-]{5,}$/.test(v)) {
            let p = v.replace(/[\s\-().]/g, "");
            if (p.startsWith("00")) p = "+" + p.slice(2);
            if (!p.startsWith("+") && /^\d{8}$/.test(p)) p = "+47" + p;
            phones.add(p);
          }
        }
      }

      const totalInput = emails.size + phones.size;
      const matched = new Set<string>();
      if (emails.size > 0) {
        const rows = await db.select({ id: customers.id }).from(customers)
          .where(inArray(sql<string>`lower(${customers.email})`, Array.from(emails)));
        for (const r of rows) matched.add(r.id);
      }
      if (phones.size > 0) {
        const rows = await db.select({ id: customers.id }).from(customers)
          .where(inArray(customers.phone, Array.from(phones)));
        for (const r of rows) matched.add(r.id);
      }

      const matchedIds = Array.from(matched);

      // Opprett frosset segment + materialiserte medlemmer.
      const [segment] = await db.insert(audienceSegments).values({
        name,
        description,
        rules: { type: "csv_import", source: "csv", uploadedAt: new Date().toISOString() },
        platforms: [],
        syncFrequency: "manual",
        isActive: true,
        computationMode: "frozen",
        refreshSchedule: "manual",
        memberCount: matchedIds.length,
        estimatedSize: matchedIds.length,
        frozenAt: new Date(),
        lastComputedAt: new Date(),
      }).returning();

      if (matchedIds.length > 0) {
        await db.insert(audienceSegmentMembers)
          .values(matchedIds.map((cid) => ({ segmentId: segment.id, customerId: cid })))
          .onConflictDoNothing();
      }

      await db.insert(audienceSegmentHistory).values({
        segmentId: segment.id,
        rules: segment.rules as any,
        name: segment.name,
        description: segment.description ?? null,
        computationMode: "frozen",
        refreshSchedule: "manual",
        changeKind: "created",
        changedBy: (req as any).session?.username ?? "admin",
      });

      await db.insert(dataExportAudit).values({
        purpose: "segment_csv_import",
        segmentId: segment.id,
        exportedBy: (req as any).session?.username ?? "admin",
        rowCount: totalInput,
        format: "csv",
      });

      res.json({
        segment,
        report: {
          totalInput,
          emailsParsed: emails.size,
          phonesParsed: phones.size,
          matchedCount: matchedIds.length,
          unmatchedCount: totalInput - matchedIds.length,
        },
      });
    } catch (error) {
      console.error("Segment CSV import error:", error);
      res.status(500).json({ error: "Kunne ikke importere CSV" });
    }
  });

  const uploadMiddleware = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

  app.post("/api/admin/fraud/import-csv", requireAdmin, uploadMiddleware.single("file"), async (req: Request, res: Response) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Ingen fil lastet opp" });
      const content = req.file.buffer.toString("utf-8");
      const result = await importFraudCsv(content);
      res.json(result);
    } catch (error: any) {
      if (error.statusCode) {
        return res.status(error.statusCode).json({ error: error.message });
      }
      console.error("Fraud CSV import error:", error);
      res.status(500).json({ error: "Kunne ikke importere CSV-fil" });
    }
  });

  app.post("/api/admin/orders/:id/retry-woo", requireAdmin, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) return res.status(404).json({ error: "Ordre ikke funnet" });

      if (order.status !== "woo_failed" && order.status !== "woo_failed_permanent") {
        return res.status(400).json({ error: "Ordre har ikke feilet WooCommerce-status" });
      }

      const baseUrl = `https://${req.headers.host}`;
      const result = await retryWooCommerceOrder(order, baseUrl);
      res.json(result);
    } catch (error: any) {
      console.error("Retry WooCommerce order error:", error);
      res.status(500).json({ error: error.message || "Kunne ikke prøve på nytt" });
    }
  });

  // Task #1985 (K-3) — Segment-triggers CRUD. Per segment kan admin
  // konfigurere én eller flere triggers (entered/exited × email/sms/task/
  // flow/klaviyo). Konsumeres av `processSegmentTriggers` i scheduler.
  app.get("/api/admin/segments/:id/triggers", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select()
        .from(segmentTriggers)
        .where(eq(segmentTriggers.segmentId, req.params.id))
        .orderBy(segmentTriggers.createdAt);
      res.json(rows);
    } catch (error: any) {
      console.error("Get segment triggers error:", error);
      res.status(500).json({ error: "Kunne ikke hente triggers" });
    }
  });

  const segmentTriggerInputSchema = z.object({
    kind: z.enum(SEGMENT_TRIGGER_KINDS as unknown as [string, ...string[]]),
    action: z.enum(SEGMENT_TRIGGER_ACTIONS as unknown as [string, ...string[]]),
    configJson: z.record(z.any()).optional().default({}),
    isActive: z.boolean().optional().default(true),
  });

  app.post("/api/admin/segments/:id/triggers", requireAdmin, async (req, res) => {
    try {
      const body = segmentTriggerInputSchema.parse(req.body);
      const [seg] = await db.select({ id: audienceSegments.id }).from(audienceSegments).where(eq(audienceSegments.id, req.params.id)).limit(1);
      if (!seg) return res.status(404).json({ error: "Segment finnes ikke" });
      const [row] = await db
        .insert(segmentTriggers)
        .values({
          segmentId: req.params.id,
          kind: body.kind,
          action: body.action,
          configJson: body.configJson ?? {},
          isActive: body.isActive ?? true,
        } as any)
        .returning();
      res.status(201).json(row);
    } catch (error: any) {
      if (error?.name === "ZodError") return res.status(400).json({ error: error.message });
      console.error("Create segment trigger error:", error);
      res.status(500).json({ error: "Kunne ikke opprette trigger" });
    }
  });

  app.patch("/api/admin/segments/:id/triggers/:triggerId", requireAdmin, async (req, res) => {
    try {
      const body = segmentTriggerInputSchema.partial().parse(req.body);
      const updates: Record<string, any> = { updatedAt: new Date() };
      if (body.kind !== undefined) updates.kind = body.kind;
      if (body.action !== undefined) updates.action = body.action;
      if (body.configJson !== undefined) updates.configJson = body.configJson;
      if (body.isActive !== undefined) updates.isActive = body.isActive;
      const [row] = await db
        .update(segmentTriggers)
        .set(updates as any)
        .where(and(eq(segmentTriggers.id, req.params.triggerId), eq(segmentTriggers.segmentId, req.params.id)))
        .returning();
      if (!row) return res.status(404).json({ error: "Trigger finnes ikke" });
      res.json(row);
    } catch (error: any) {
      if (error?.name === "ZodError") return res.status(400).json({ error: error.message });
      console.error("Update segment trigger error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere trigger" });
    }
  });

  app.delete("/api/admin/segments/:id/triggers/:triggerId", requireAdmin, async (req, res) => {
    try {
      const result = await db
        .delete(segmentTriggers)
        .where(and(eq(segmentTriggers.id, req.params.triggerId), eq(segmentTriggers.segmentId, req.params.id)))
        .returning({ id: segmentTriggers.id });
      if (result.length === 0) return res.status(404).json({ error: "Trigger finnes ikke" });
      res.json({ ok: true });
    } catch (error: any) {
      console.error("Delete segment trigger error:", error);
      res.status(500).json({ error: "Kunne ikke slette trigger" });
    }
  });

  app.post("/api/admin/segments/seed-defaults", requireAdmin, async (req, res) => {
    try {
      const result = await seedDefaultSegments();
      res.json(result);
    } catch (error) {
      console.error("Seed default segments error:", error);
      res.status(500).json({ error: "Kunne ikke opprette standard-segmenter" });
    }
  });

  // ==========================================================================
  // Task #1998 (S-2) — Builder-løft: nye API-endepunkter.
  // ==========================================================================

  // Test-mot-kunde: sjekk hvilke regler som passer/feiler for ÉN kunde.
  app.post("/api/admin/segments/test-customer", requireAdmin, async (req, res) => {
    try {
      const { customerId, rules } = req.body ?? {};
      if (!customerId || !rules) return res.status(400).json({ error: "customerId og rules er påkrevd" });
      const { testCustomerAgainstRules } = await import("../services/segment-service");
      const result = await testCustomerAgainstRules(String(customerId), rules);
      res.json(result);
    } catch (error) {
      console.error("Segment test-customer error:", error);
      res.status(500).json({ error: "Kunne ikke teste mot kunde" });
    }
  });

  // Sampling-basert estimat for store baser.
  app.post("/api/admin/segments/estimate", requireAdmin, async (req, res) => {
    try {
      const { rules, mode } = req.body ?? {};
      const { estimateSegmentSizeWithMode } = await import("../services/segment-service");
      const result = await estimateSegmentSizeWithMode(rules, mode === "sample" ? "sample" : "exact");
      res.json(result);
    } catch (error) {
      console.error("Segment estimate error:", error);
      res.status(500).json({ error: "Kunne ikke estimere segmentstørrelse" });
    }
  });

  // Overlap-matrise mellom segmenter.
  app.post("/api/admin/segments/overlap", requireAdmin, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.segmentIds) ? req.body.segmentIds.filter((s: any) => typeof s === "string") : [];
      if (ids.length < 2) return res.status(400).json({ error: "Minst 2 segmenter kreves" });
      if (ids.length > 8) return res.status(400).json({ error: "Maks 8 segmenter per kjøring" });
      const { getSegmentOverlap } = await import("../services/segment-service");
      const result = await getSegmentOverlap(ids);
      res.json(result);
    } catch (error) {
      console.error("Segment overlap error:", error);
      res.status(500).json({ error: "Kunne ikke beregne overlapp" });
    }
  });

  // Drift-flagg på tvers av alle segmenter.
  app.get("/api/admin/segments/drift-flags", requireAdmin, async (_req, res) => {
    try {
      const { getSegmentDriftFlags } = await import("../services/segment-service");
      const result = await getSegmentDriftFlags();
      res.json(result);
    } catch (error) {
      console.error("Segment drift-flags error:", error);
      res.status(500).json({ error: "Kunne ikke hente drift-flagg" });
    }
  });

  // Størrelse-historikk for ÉN segment.
  app.get("/api/admin/segments/:id/size-history", requireAdmin, async (req, res) => {
    try {
      const { listSegmentSizeSnapshots } = await import("../services/segment-service");
      const limit = Math.min(180, Math.max(1, Number(req.query.limit) || 30));
      const rows = await listSegmentSizeSnapshots(req.params.id, limit);
      res.json(rows);
    } catch (error) {
      console.error("Segment size-history error:", error);
      res.status(500).json({ error: "Kunne ikke hente størrelse-historikk" });
    }
  });

  // "Brukt i" — kampanjer + flows som referer til segmentet.
  app.get("/api/admin/segments/:id/usage", requireAdmin, async (req, res) => {
    try {
      const { getSegmentUsage } = await import("../services/segment-service");
      const result = await getSegmentUsage(req.params.id);
      res.json(result);
    } catch (error) {
      console.error("Segment usage error:", error);
      res.status(500).json({ error: "Kunne ikke hente bruk" });
    }
  });

  // Bulk-sync av flere segmenter samtidig.
  app.post("/api/admin/segments/bulk-sync", requireAdmin, async (req, res) => {
    try {
      const ids = Array.isArray(req.body?.segmentIds) ? req.body.segmentIds.filter((s: any) => typeof s === "string") : [];
      const platform = String(req.body?.platform ?? "meta");
      if (ids.length === 0) return res.status(400).json({ error: "Ingen segmenter valgt" });
      if (ids.length > 50) return res.status(400).json({ error: "Maks 50 segmenter per bulk-kjøring" });
      const { bulkSyncSegments } = await import("../services/segment-service");
      const result = await bulkSyncSegments(ids, platform);
      res.json({ results: result });
    } catch (error) {
      console.error("Segment bulk-sync error:", error);
      res.status(500).json({ error: "Kunne ikke kjøre bulk-sync" });
    }
  });

  // Lookalike-knapp: oppgrader et segment til lookalike_seed (utløser
  // Meta Lookalike Audience-opprettelse på neste sync).
  app.post("/api/admin/segments/:id/promote-to-lookalike", requireAdmin, async (req, res) => {
    try {
      const pct = Math.max(1, Math.min(10, Number(req.body?.lookalikePercentage) || 1));
      const [updated] = await db.update(audienceSegments)
        .set({
          segmentType: "lookalike_seed",
          lookalikePercentage: pct,
          updatedAt: new Date(),
        })
        .where(eq(audienceSegments.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ error: "Segment ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Promote to lookalike error:", error);
      res.status(500).json({ error: "Kunne ikke oppgradere til lookalike" });
    }
  });

  // Front-scope-velger: oppdater frontId på et segment.
  app.patch("/api/admin/segments/:id/front", requireAdmin, async (req, res) => {
    try {
      const frontId = req.body?.frontId === null || req.body?.frontId === undefined
        ? null
        : String(req.body.frontId);
      const [updated] = await db.update(audienceSegments)
        .set({ frontId, updatedAt: new Date() })
        .where(eq(audienceSegments.id, req.params.id))
        .returning();
      if (!updated) return res.status(404).json({ error: "Segment ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("Update segment front error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere front" });
    }
  });

  app.get("/api/admin/sync-runs", requireAdmin, async (req, res) => {
    try {
      const runs = await db.select().from(audienceSyncRuns).orderBy(desc(audienceSyncRuns.startedAt)).limit(50);
      res.json(runs);
    } catch (error) {
      console.error("Get sync runs error:", error);
      res.status(500).json({ error: "Kunne ikke hente synkroniseringslogg" });
    }
  });

  app.get("/api/admin/subscriptions/stats", requireAdmin, async (req, res) => {
    try {
      // MRR-normalisering: konverter recurringAmount til månedlig basert på
      // billingPeriod (week/month/year) og billingInterval. Et årsabonnement
      // med 12 000 kr / år bidrar 1 000 kr / mnd til MRR — ikke 12 000 kr.
      // Verdier uten kjent periode behandles som månedlig (defensiv default).
      const mrrPerSubExpr = sql`(
        ${subscriptions.recurringAmount}::numeric /
        NULLIF(${subscriptions.billingInterval}, 0)::numeric *
        CASE ${subscriptions.billingPeriod}
          WHEN 'week'  THEN 4.345
          WHEN 'month' THEN 1.0
          WHEN 'year'  THEN (1.0 / 12.0)
          ELSE 1.0
        END
      )`;

      const [totals] = await db.select({
        active: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'active')`,
        cancelled: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'cancelled')`,
        onHold: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'on-hold')`,
        expired: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'expired')`,
        pendingCancel: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'pending-cancel')`,
        paused: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.status} = 'paused')`,
        total: sql<number>`COUNT(*)`,
        avgDurationDays: sql<number>`COALESCE(AVG(
          EXTRACT(EPOCH FROM (COALESCE(${subscriptions.cancelledDate}, NOW()) - ${subscriptions.startDate})) / 86400
        ) FILTER (WHERE ${subscriptions.startDate} IS NOT NULL), 0)`,
        avgRenewals: sql<number>`COALESCE(AVG(${subscriptions.totalRenewals}), 0)`,
        avgRecurringAmount: sql<number>`COALESCE(AVG(${subscriptions.recurringAmount}) FILTER (WHERE ${subscriptions.status} = 'active'), 0)`,
        mrrOre: sql<number>`COALESCE(SUM(${mrrPerSubExpr}) FILTER (WHERE ${subscriptions.status} = 'active'), 0)::bigint`,
        cancelAtPeriodEnd: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.cancelAtPeriodEnd} = true AND ${subscriptions.status} = 'active')`,
      }).from(subscriptions);

      const now = new Date();
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const next30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

      const [recentChurn] = await db.select({
        churned: sql<number>`COUNT(*) FILTER (WHERE ${subscriptions.cancelledDate} >= ${thirtyDaysAgo})`,
      }).from(subscriptions);

      // Forventet inn neste 30 dager: kun fornying-events som faller inn i
      // [now, now+30d). Overdue rader (nextBillingAt < now) hører hjemme i en
      // separat "overdue"-metrikk og blandes ikke inn i forventnings-tallet.
      const [exp] = await db.select({
        expectedNext30DaysOre: sql<number>`COALESCE(SUM(${subscriptions.recurringAmount}), 0)::int`,
      })
        .from(subscriptions)
        .where(and(
          eq(subscriptions.status, "active"),
          gte(subscriptions.nextBillingAt, now),
          lte(subscriptions.nextBillingAt, next30),
        ));

      const [renewalRow] = await db.select({
        total: sql<number>`COUNT(*)::int`,
        successful: sql<number>`COUNT(*) FILTER (WHERE ${orders.status} NOT IN ('failed','woo_failed','woo_failed_permanent','cancelled','refunded'))::int`,
      })
        .from(orders)
        .where(and(
          eq(orders.sourceKind, "renewal"),
          gte(orders.createdAt, thirtyDaysAgo),
        ));

      const activeCount = Number(totals.active) || 0;
      const churnedCount = Number(recentChurn.churned) || 0;
      const churnRate = activeCount > 0 ? Math.round((churnedCount / (activeCount + churnedCount)) * 10000) / 100 : 0;
      const renewalsTotal = Number(renewalRow?.total ?? 0);
      const renewalsSuccess = Number(renewalRow?.successful ?? 0);
      const renewalSuccessRate = renewalsTotal > 0 ? Math.round((renewalsSuccess / renewalsTotal) * 1000) / 10 : 0;

      const [ltv] = await db.select({
        avgClv: sql<number>`COALESCE(AVG(${customers.clv}) FILTER (WHERE ${customers.subscriptionStatus} IS NOT NULL), 0)`,
      }).from(customers);

      const mrrOre = Number(totals.mrrOre) || 0;

      res.json({
        active: activeCount,
        cancelled: Number(totals.cancelled) || 0,
        onHold: Number(totals.onHold) || 0,
        paused: Number(totals.paused) || 0,
        expired: Number(totals.expired) || 0,
        pendingCancel: Number(totals.pendingCancel) || 0,
        cancelAtPeriodEnd: Number(totals.cancelAtPeriodEnd) || 0,
        total: Number(totals.total) || 0,
        avgDurationDays: Math.round(Number(totals.avgDurationDays) || 0),
        avgRenewals: Math.round((Number(totals.avgRenewals) || 0) * 10) / 10,
        churnRate30d: churnRate,
        churned30d: churnedCount,
        avgClv: Math.round(Number(ltv.avgClv) || 0),
        avgRecurringAmount: Math.round(Number(totals.avgRecurringAmount) || 0),
        mrrOre,
        arrOre: mrrOre * 12,
        expectedNext30DaysOre: Number(exp?.expectedNext30DaysOre) || 0,
        renewalsLast30Days: renewalsTotal,
        renewalSuccessRate,
      });
    } catch (error) {
      console.error("Subscription stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente abonnementsstatistikk" });
    }
  });

  app.get("/api/admin/subscriptions/at-risk", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 10, 1, 100);
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

      const rows = await db.select({
        id: subscriptions.id,
        status: subscriptions.status,
        cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
        cancelledDate: subscriptions.cancelledDate,
        nextBillingAt: subscriptions.nextBillingAt,
        recurringAmount: subscriptions.recurringAmount,
        billingPeriod: subscriptions.billingPeriod,
        totalRenewals: subscriptions.totalRenewals,
        engine: subscriptions.engine,
        planId: subscriptions.planId,
        startDate: subscriptions.startDate,
        customerId: customers.id,
        firstName: customers.firstName,
        lastName: customers.lastName,
        email: customers.email,
        phone: customers.phone,
        rfmSegment: customers.rfmSegment,
        clv: customers.clv,
      })
        .from(subscriptions)
        .leftJoin(customers, eq(customers.id, subscriptions.customerId))
        .where(or(
          inArray(subscriptions.status, ["on-hold", "pending-cancel", "paused"]),
          and(
            eq(subscriptions.status, "active"),
            eq(subscriptions.cancelAtPeriodEnd, true),
          ),
          and(
            eq(subscriptions.status, "cancelled"),
            gte(subscriptions.cancelledDate, thirtyDaysAgo),
          ),
        ))
        .orderBy(
          sql`CASE WHEN ${subscriptions.status} = 'on-hold' THEN 0
                   WHEN ${subscriptions.cancelAtPeriodEnd} = true THEN 1
                   WHEN ${subscriptions.status} = 'paused' THEN 2
                   ELSE 3 END`,
          desc(subscriptions.cancelledDate),
        )
        .limit(limit);

      res.json(rows);
    } catch (error) {
      console.error("At-risk subscriptions error:", error);
      res.status(500).json({ error: "Kunne ikke hente at-risk-abonnementer" });
    }
  });

  app.post("/api/admin/subscriptions/sync", requireAdmin, async (_req, res) => {
    try {
      const { syncSubscriptions } = await import("../woocommerce");
      const result = await syncSubscriptions();
      res.json({ ...result, message: `Synkronisert ${result.synced} abonnementer (${result.errors} feil)` });
    } catch (error) {
      console.error("Subscription sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere abonnementer" });
    }
  });

  app.get("/api/admin/customer-intelligence/stats", requireAdmin, async (_req, res) => {
    try {
      const { getCustomerHistoryStats } = await import("../customer-intelligence");
      const stats = await getCustomerHistoryStats();
      res.json(stats);
    } catch (error) {
      console.error("Customer intelligence stats error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundehistorikk-statistikk" });
    }
  });

  app.get("/api/admin/customer-intelligence/high-risk", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 50, 1, 200);
      const { getHighRiskCustomers } = await import("../customer-intelligence");
      const customers = await getHighRiskCustomers(limit);
      res.json(customers);
    } catch (error) {
      console.error("High risk customers error:", error);
      res.status(500).json({ error: "Kunne ikke hente høyrisikokunder" });
    }
  });

  app.get("/api/admin/customer-intelligence/lookup/:phone", requireAdmin, async (req, res) => {
    try {
      const { getCustomerHistoryByPhone } = await import("../customer-intelligence");
      const history = await getCustomerHistoryByPhone(req.params.phone);
      if (!history) {
        return res.json(null);
      }
      let riskFlags: string[] = [];
      try { riskFlags = history.riskFlags ? JSON.parse(history.riskFlags) : []; } catch { riskFlags = []; }
      res.json({
        ...history,
        riskFlags,
      });
    } catch (error) {
      console.error("Customer lookup error:", error);
      res.status(500).json({ error: "Kunne ikke slå opp kundehistorikk" });
    }
  });

  app.post("/api/admin/customer-intelligence/sync", requireAdmin, async (req, res) => {
    try {
      const incremental = req.body?.incremental === true;
      const { syncCustomerHistory } = await import("../customer-intelligence");
      const result = await syncCustomerHistory(incremental);
      res.json({
        ...result,
        message: `Synkronisert ${result.total} kunder (${result.newCustomers} nye, ${result.updated} oppdatert, ${result.highRisk} høyrisiko, ${result.criticalRisk} kritisk)`,
      });
    } catch (error) {
      console.error("Customer intelligence sync error:", error);
      res.status(500).json({ error: "Kunne ikke synkronisere kundehistorikk" });
    }
  });

  // ========== Kunde-Hub: Tverrøkt-tidslinje ==========
  app.get("/api/admin/customers/:id/timeline", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });

      const customerOrders = await storage.getOrdersByCustomerId(customer.id);
      const visitorIds = Array.from(new Set(
        customerOrders.map(o => o.visitorId).filter((v): v is string => !!v)
      ));

      if (visitorIds.length === 0) {
        return res.json({
          visitorIds: [],
          sessions: [],
          touchpoints: [],
          pageViews: [],
          funnelEvents: [],
          orders: customerOrders,
        });
      }

      const [sessionRows, touchpointRows, pageViewRows, funnelRows] = await Promise.all([
        db.select().from(sessions).where(inArray(sessions.visitorId, visitorIds)).orderBy(desc(sessions.firstSeen)).limit(200),
        db.select().from(touchpoints).where(inArray(touchpoints.visitorId, visitorIds)).orderBy(desc(touchpoints.createdAt)).limit(500),
        db.select().from(pageViews).where(inArray(pageViews.visitorId, visitorIds)).orderBy(desc(pageViews.createdAt)).limit(500),
        db.select().from(funnelEvents).where(inArray(funnelEvents.visitorId, visitorIds)).orderBy(desc(funnelEvents.createdAt)).limit(500),
      ]);

      res.json({
        visitorIds,
        sessions: sessionRows,
        touchpoints: touchpointRows,
        pageViews: pageViewRows,
        funnelEvents: funnelRows,
        orders: customerOrders,
      });
    } catch (error) {
      console.error("Customer timeline error:", error);
      res.status(500).json({ error: "Kunne ikke hente tidslinje" });
    }
  });

  // ========== Kunde-360 reise-fane ==========
  // Returnerer alt Kunde360Drawer-Reise-fanen trenger i én pakke:
  //   - summary (sesjon-/ordre-/identitet-totaler)
  //   - sessions (med behavioral_session_metrics + page_views)
  //   - touchpoints (siste 100, sortert)
  //   - identity (graf-noder/kanter koblet til kunden)
  //   - fraud (behavioral_profiles + siste signal_event_buffer-events)
  // Tom payload returneres for kunder uten visitor-IDer slik at klienten
  // alltid får en stabil shape å rendre.
  app.get("/api/admin/customers/:id/journey", requireAdmin, async (req, res) => {
    try {
      // Tenant-skoping. customers-tabellen har ikke tenant_id direkte, men
      // alle ordre er tenant-merket. Vi krever at kunden har minst én
      // ordre i den forespurte tenanten — ellers 404 (skjuler eksistens).
      const tenantId = typeof req.query.tenantId === "string" && req.query.tenantId.trim().length > 0
        ? req.query.tenantId.trim()
        : "matrixcore";

      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });

      const allCustomerOrders = await storage.getOrdersByCustomerId(customer.id);
      const customerOrders = allCustomerOrders.filter((o) => (o.tenantId ?? "matrixcore") === tenantId);
      if (customerOrders.length === 0) {
        return res.status(404).json({ error: "Kunde ikke funnet" });
      }
      const visitorIds = Array.from(new Set(
        customerOrders.map((o) => o.visitorId).filter((v): v is string => !!v)
      ));

      const summary = {
        customerId: customer.id,
        totalOrders: customer.totalOrders ?? customerOrders.length,
        totalRevenue: customer.totalRevenue ?? 0,
        firstOrderAt: customer.firstOrderAt ? customer.firstOrderAt.toISOString() : null,
        lastOrderAt: customer.lastOrderAt ? customer.lastOrderAt.toISOString() : null,
        visitorIdCount: visitorIds.length,
      };

      if (visitorIds.length === 0) {
        return res.json({
          summary,
          visitorIds: [],
          sessions: [],
          touchpoints: [],
          identity: { nodes: [], edges: [] },
          fraud: { profiles: [], recentSignals: [] },
        });
      }

      // Henter sesjoner + behavioral metrics + page_views parallelt.
      // Page-views slås opp på sessionId (ikke visitorId) slik at de
      // grupperes naturlig per sesjon i klienten.
      const [sessionRows, metricsRows, touchpointRows, profileRows, signalRows] = await Promise.all([
        db.select().from(sessions)
          .where(inArray(sessions.visitorId, visitorIds))
          .orderBy(desc(sessions.firstSeen))
          .limit(200),
        db.select().from(behavioralSessionMetrics)
          .where(inArray(behavioralSessionMetrics.visitorId, visitorIds))
          .orderBy(desc(behavioralSessionMetrics.lastEventAt))
          .limit(200),
        db.select().from(touchpoints)
          .where(inArray(touchpoints.visitorId, visitorIds))
          .orderBy(desc(touchpoints.createdAt))
          .limit(100),
        db.select().from(behavioralProfiles)
          .where(inArray(behavioralProfiles.visitorId, visitorIds))
          .orderBy(desc(behavioralProfiles.lastSeenAt))
          .limit(20),
        db.select({
          id: signalEventBuffer.id,
          visitorId: signalEventBuffer.visitorId,
          sessionId: signalEventBuffer.sessionId,
          eventKind: signalEventBuffer.eventKind,
          occurredAt: signalEventBuffer.occurredAt,
          context: signalEventBuffer.context,
          metrics: signalEventBuffer.metrics,
        }).from(signalEventBuffer)
          .where(inArray(signalEventBuffer.visitorId, visitorIds))
          .orderBy(desc(signalEventBuffer.occurredAt))
          .limit(100),
      ]);

      const sessionIds = sessionRows.map((s) => s.id);
      const pageViewRows = sessionIds.length > 0
        ? await db.select().from(pageViews)
            .where(inArray(pageViews.sessionId, sessionIds))
            .orderBy(desc(pageViews.createdAt))
            .limit(1000)
        : [];

      // Indekser opp kjapt: metrics per sesjon-id, page_views per sesjon-id.
      const metricsBySession = new Map<string, typeof metricsRows[number]>();
      for (const m of metricsRows) {
        if (m.sessionId) metricsBySession.set(m.sessionId, m);
      }
      const pagesBySession = new Map<string, typeof pageViewRows>();
      for (const pv of pageViewRows) {
        if (!pv.sessionId) continue;
        const arr = pagesBySession.get(pv.sessionId) ?? [];
        arr.push(pv);
        pagesBySession.set(pv.sessionId, arr);
      }

      const sessionsOut = sessionRows.map((s) => {
        const pages = pagesBySession.get(s.id) ?? [];
        const m = metricsBySession.get(s.id) ?? null;
        return {
          id: s.id,
          visitorId: s.visitorId,
          firstSeen: s.firstSeen,
          lastSeen: s.lastSeen,
          referrer: s.referrer,
          landingPage: s.landingPage,
          device: s.device,
          browser: s.browser,
          country: s.country,
          trafficType: s.trafficType,
          utmSource: s.utmSource,
          utmMedium: s.utmMedium,
          utmCampaign: s.utmCampaign,
          pageViews: pages.map((p) => ({
            id: p.id,
            url: p.url,
            title: p.title,
            referrer: p.referrer,
            durationMs: p.duration,
            createdAt: p.createdAt,
          })),
          behavioral: m ? {
            totalDurationMs: m.totalDurationMs ?? 0,
            pageViewCount: m.pageViewCount ?? 0,
            timeToCheckoutMs: m.timeToCheckoutMs,
            scrollDepthMaxPct: m.scrollDepthMaxPct,
            pasteEventCount: m.pasteEventCount ?? 0,
            fieldCorrectionCount: m.fieldCorrectionCount ?? 0,
            mouseLinearityScore: m.mouseLinearityScore,
            honeypotFilled: !!m.honeypotFilled,
            webdriverDetected: !!m.webdriverDetected,
            headlessSignals: m.headlessSignals ?? [],
            resultedInOrderId: m.resultedInOrderId,
            firstEventAt: m.firstEventAt,
            lastEventAt: m.lastEventAt,
            eventCount: m.eventCount ?? 0,
          } : null,
        };
      });

      // Identitetsgraf: noder lenket via behavioral_profiles.identity_node_ids
      // + alle kanter mellom disse nodene. Holder spørringen liten ved å
      // bare se på de noder profilen kjenner.
      const identityNodeIds = Array.from(new Set(profileRows.flatMap((p) => p.identityNodeIds ?? [])));
      let identityNodesOut: { id: string; kind: string; normalizedValue: string; isFlagged: boolean | null }[] = [];
      let identityEdgesOut: { id: string; nodeAId: string; nodeBId: string; orderId: string | null; observedAt: Date }[] = [];
      if (identityNodeIds.length > 0) {
        const [nodes, edges] = await Promise.all([
          db.select({
            id: identityNodes.id,
            kind: identityNodes.kind,
            normalizedValue: identityNodes.normalizedValue,
            isFlagged: identityNodes.isFlagged,
          }).from(identityNodes).where(inArray(identityNodes.id, identityNodeIds)),
          db.select({
            id: identityEdges.id,
            nodeAId: identityEdges.nodeAId,
            nodeBId: identityEdges.nodeBId,
            orderId: identityEdges.orderId,
            observedAt: identityEdges.observedAt,
          }).from(identityEdges).where(and(
            inArray(identityEdges.nodeAId, identityNodeIds),
            inArray(identityEdges.nodeBId, identityNodeIds),
          )),
        ]);
        identityNodesOut = nodes;
        identityEdgesOut = edges;
      }

      res.json({
        summary,
        visitorIds,
        sessions: sessionsOut,
        touchpoints: touchpointRows,
        identity: { nodes: identityNodesOut, edges: identityEdgesOut },
        fraud: {
          profiles: profileRows.map((p) => ({
            id: p.id,
            visitorId: p.visitorId,
            firstSeenAt: p.firstSeenAt,
            lastSeenAt: p.lastSeenAt,
            sessionCount: p.sessionCount ?? 0,
            orderCount: p.orderCount ?? 0,
            lastCompositeScore: p.lastCompositeScore,
            lastScoreBreakdown: p.lastScoreBreakdown,
            lastScoreAt: p.lastScoreAt,
            preferredFingerprintIds: p.preferredFingerprintIds ?? [],
            preferredIps: p.preferredIps ?? [],
            manualLabel: p.manualLabel,
            labelSource: p.labelSource,
            labelReason: p.labelReason,
          })),
          recentSignals: signalRows,
        },
      });
    } catch (error) {
      console.error("Customer journey error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundereise" });
    }
  });

  // ========== Kunde-Hub: Kommunikasjonslogg ==========
  app.get("/api/admin/customers/:id/communications", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });

      const recipients = [customer.phone, customer.email].filter((v): v is string => !!v);
      if (recipients.length === 0) return res.json([]);

      // Task #915 — eksponerer `textContent` slik at Kunde-Hub-tidslinjen kan
      // re-poste fritekst-svar (subject/body) mot /reply når et support-svar
      // har feilet. `htmlContent` utelates fortsatt for å holde payloaden
      // kompakt — retry bygger nytt HTML-wrappet markup på serversiden.
      // Task #996 — `hasRetryableContent` er en server-derivert flagg som
      // forteller Kunde-Hub om raden kan re-sendes via /communication-log/:id/retry
      // (krever lagret html_content eller text_content). Vi sender ikke
      // htmlContent selv (kan være stort) — kun flagget.
      const logs = await db.select({
        id: communicationLogs.id,
        channel: communicationLogs.channel,
        type: communicationLogs.type,
        recipientAddress: communicationLogs.recipientAddress,
        recipientName: communicationLogs.recipientName,
        senderAddress: communicationLogs.senderAddress,
        subject: communicationLogs.subject,
        textContent: communicationLogs.textContent,
        status: communicationLogs.status,
        errorMessage: communicationLogs.errorMessage,
        relatedEntityType: communicationLogs.relatedEntityType,
        relatedEntityId: communicationLogs.relatedEntityId,
        metadata: communicationLogs.metadata,
        createdAt: communicationLogs.createdAt,
        hasRetryableContent: sql<boolean>`(${communicationLogs.htmlContent} IS NOT NULL OR ${communicationLogs.textContent} IS NOT NULL)`,
      })
        .from(communicationLogs)
        .where(inArray(communicationLogs.recipientAddress, recipients))
        .orderBy(desc(communicationLogs.createdAt))
        .limit(200);

      res.json(logs);
    } catch (error) {
      console.error("Customer communications error:", error);
      res.status(500).json({ error: "Kunne ikke hente kommunikasjonslogg" });
    }
  });

  // ========== Kunde-Hub: AI-anbefalinger (strukturert) ==========
  app.post("/api/admin/customers/:id/recommendations", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      const customerOrders = await storage.getOrdersByCustomerId(customer.id);

      const { callAI } = await import("../anthropic/client");
      const orderSummary = customerOrders.slice(0, 10).map(o => ({
        date: o.createdAt, value: o.orderValue || 0, status: o.status, utmSource: o.utmSource,
      }));

      const systemPrompt = `Du er kundeansvarlig for Royal Tan (norsk kosttilskudd). Gi 3-5 konkrete, handlingsrettede anbefalinger på norsk.

Returner ALLTID gyldig JSON i dette eksakte formatet (ingen markdown, ingen forklaring rundt):
{
  "summary": "1-2 setninger som oppsummerer kundens situasjon",
  "actions": [
    {
      "title": "Kort handlingstittel (maks 60 tegn)",
      "description": "Hvorfor + hvordan (1-3 setninger)",
      "priority": "high" | "medium" | "low",
      "actionType": "send_email" | "adjust_rfm" | "block_customer" | "manual_followup" | "note",
      "params": {
        "subject": "(kun hvis send_email) forslått e-post-emne",
        "body": "(kun hvis send_email) forslått e-post-innhold som ren tekst med linjeskift",
        "rfmSegment": "(kun hvis adjust_rfm) champion|loyal|at_risk|hibernating|new|lost",
        "note": "(kun hvis manual_followup eller note) kort instruksjon"
      }
    }
  ]
}

Tillatte actionType-verdier:
- send_email: foreslå e-post (krever subject + body i params, body på norsk, signer "Royal Tan-teamet")
- adjust_rfm: foreslå nytt RFM-segment hvis relevant (krever rfmSegment)
- block_customer: kun ved svært høy svindelrisiko
- manual_followup: telefonoppringing eller manuell oppgave (krever note)
- note: ren observasjon uten knapp`;

      const userPrompt = `Kundedata:
- Navn: ${customer.firstName || ""} ${customer.lastName || ""}
- Telefon: ${customer.phone}
- E-post: ${customer.email || "ikke registrert"}
- Antall ordrer: ${customer.totalOrders}
- Total omsetning: ${customer.totalRevenue} kr
- CLV: ${customer.clv} kr
- RFM-segment: ${customer.rfmSegment || "ukjent"}
- Svindelscore: ${customer.fraudScore}
- Abonnementsstatus: ${customer.subscriptionStatus || "ingen"}
- Første ordre: ${customer.firstOrderAt || "—"}
- Siste ordre: ${customer.lastOrderAt || "—"}
- Første kanal: ${customer.firstUtmSource || "ukjent"}
- Kansellerte ordrer: ${customer.cancelledOrders}

Siste ordrer: ${JSON.stringify(orderSummary)}`;

      const aiResult = await callAI({
        model: "claude-sonnet-4-20250514",
        maxTokens: 1200,
        system: systemPrompt,
        messages: [{ role: "user", content: userPrompt }],
      });

      // Robust JSON extraction
      let parsed: { summary: string; actions: Array<any> } | null = null;
      try {
        const text = aiResult.text.trim();
        const match = text.match(/\{[\s\S]*\}/);
        const jsonStr = match ? match[0] : text;
        parsed = JSON.parse(jsonStr);
      } catch (parseErr) {
        return res.json({
          summary: "AI-respons kunne ikke tolkes som strukturert data.",
          actions: [{
            title: "Manuell gjennomgang",
            description: aiResult.text.slice(0, 500),
            priority: "medium",
            actionType: "note",
            params: {},
          }],
          generatedAt: new Date().toISOString(),
        });
      }

      const allowedActionTypes = new Set(["send_email", "adjust_rfm", "block_customer", "manual_followup", "note"]);
      const allowedSegments = new Set(["champion", "loyal", "at_risk", "hibernating", "new", "lost"]);
      const actions = (parsed?.actions || []).slice(0, 6).map((a: any) => ({
        title: String(a.title || "Anbefaling").slice(0, 100),
        description: String(a.description || "").slice(0, 600),
        priority: ["high", "medium", "low"].includes(a.priority) ? a.priority : "medium",
        actionType: allowedActionTypes.has(a.actionType) ? a.actionType : "note",
        params: {
          subject: a.params?.subject ? String(a.params.subject).slice(0, 200) : undefined,
          body: a.params?.body ? String(a.params.body).slice(0, 4000) : undefined,
          rfmSegment: allowedSegments.has(a.params?.rfmSegment) ? a.params.rfmSegment : undefined,
          note: a.params?.note ? String(a.params.note).slice(0, 500) : undefined,
        },
      }));

      res.json({
        summary: String(parsed?.summary || "").slice(0, 400),
        actions,
        generatedAt: new Date().toISOString(),
      });
    } catch (error) {
      console.error("Customer recommendations error:", error);
      res.status(500).json({ error: "Kunne ikke generere anbefalinger" });
    }
  });

  // ========== Kunde-Hub: Send e-post ==========
  app.post("/api/admin/customers/:id/send-email", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });
      if (!customer.email) return res.status(400).json({ error: "Kunden har ikke e-postadresse" });

      const { subject: rawSubject, htmlContent: rawHtml, templateType } = req.body as {
        subject?: string; htmlContent?: string; templateType?: string;
      };

      let subject = rawSubject;
      let htmlContent = rawHtml;

      const { getDefaultTemplate, interpolateTemplate } = await import("../email-templates-defaults");

      // Pull last-order context once so we can interpolate {{firstName}}, {{lastOrderId}},
      // {{lastOrderValue}} etc. on the server regardless of whether the admin chose
      // a template or wrote a custom message. Task #11.
      const lastOrder = (await storage.getOrdersByCustomerId(customer.id))[0];
      const orderIdValue = lastOrder?.wooOrderId || lastOrder?.id || "";
      const orderValueRaw = lastOrder?.orderValue ? String(lastOrder.orderValue) : "";
      const vars: Record<string, string> = {
        firstName: customer.firstName || "kunde",
        lastName: customer.lastName || "",
        email: customer.email || "",
        phone: customer.phone,
        orderId: orderIdValue,
        lastOrderId: orderIdValue,
        orderValue: orderValueRaw,
        lastOrderValue: orderValueRaw,
        orderStatus: lastOrder?.status || "",
      };

      // Optional template-driven email — fill in subject/html from stored template
      // when the client did not provide them.
      if (templateType && templateType !== "__custom__") {
        const def = getDefaultTemplate(templateType);
        if (!def) return res.status(400).json({ error: `Ukjent maltype: ${templateType}` });
        if (!subject || !htmlContent) {
          const dbTemplate = await storage.getEmailTemplateByType(templateType);
          subject = subject || (dbTemplate?.subject ?? def.subject);
          htmlContent = htmlContent || (dbTemplate?.htmlContent ?? def.htmlContent);
        }
      }

      if (!subject || !htmlContent) {
        return res.status(400).json({ error: "Emne og innhold er påkrevd" });
      }

      // Always interpolate so tokens left behind by the client (e.g. {{firstName}})
      // are resolved consistently before the message leaves the server.
      subject = interpolateTemplate(subject, vars);
      htmlContent = interpolateTemplate(htmlContent, vars);

      const { fetchConnectorSettings } = await import("../lib/replit-connector");
      const settings = await fetchConnectorSettings("resend");
      if (!settings) {
        return res.status(500).json({ error: "Resend ikke konfigurert" });
      }
      if (!settings.api_key) {
        return res.status(500).json({ error: "Resend ikke koblet til" });
      }

      const { makeResend } = await import("../lib/outbound-guard");
      const client = makeResend(settings.api_key);
      const fromEmail = settings.from_email || "Royal Tan <noreply@betakaroten.plus>";

      const { data, error: sendError } = await client.emails.send({
        from: fromEmail,
        to: customer.email,
        subject,
        html: htmlContent,
      });

      const status = sendError ? "failed" : "sent";

      await storage.createCommunicationLog({
        channel: "email",
        type: "manual_admin",
        recipientAddress: customer.email,
        recipientName: `${customer.firstName || ""} ${customer.lastName || ""}`.trim() || null,
        senderAddress: fromEmail,
        subject,
        htmlContent,
        textContent: null,
        status,
        errorMessage: sendError?.message ?? null,
        relatedEntityType: "customer",
        relatedEntityId: customer.id,
        metadata: { resendId: data?.id ?? null, sentBy: "admin-hub" },
      });

      if (sendError) {
        return res.status(500).json({ error: sendError.message || "Kunne ikke sende e-post" });
      }

      res.json({ success: true, message: `E-post sendt til ${customer.email}`, id: data?.id });
    } catch (error: any) {
      console.error("Send customer email error:", error);
      res.status(500).json({ error: error?.message || "Kunne ikke sende e-post" });
    }
  });

  // ========== Kunde-Hub: Eksporter CSV ==========
  app.get("/api/admin/customers/:id/export-csv", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });

      const customerOrders = await storage.getOrdersByCustomerId(customer.id);
      const addresses = await storage.getCustomerAddresses(customer.id);

      const escape = (v: unknown) => {
        if (v === null || v === undefined) return "";
        const s = String(v).replace(/"/g, '""');
        return /[",\n;]/.test(s) ? `"${s}"` : s;
      };

      const lines: string[] = [];
      lines.push("# Kundeprofil");
      lines.push("Felt;Verdi");
      lines.push(`Telefon;${escape(customer.phone)}`);
      lines.push(`E-post;${escape(customer.email)}`);
      lines.push(`Navn;${escape(`${customer.firstName || ""} ${customer.lastName || ""}`.trim())}`);
      lines.push(`Antall ordrer;${escape(customer.totalOrders)}`);
      lines.push(`Total omsetning (kr);${escape(customer.totalRevenue)}`);
      lines.push(`CLV (kr);${escape(customer.clv)}`);
      lines.push(`RFM-segment;${escape(customer.rfmSegment)}`);
      lines.push(`Svindelscore;${escape(customer.fraudScore)}`);
      lines.push(`Abonnementsstatus;${escape(customer.subscriptionStatus)}`);
      lines.push(`Første ordre;${escape(customer.firstOrderAt)}`);
      lines.push(`Siste ordre;${escape(customer.lastOrderAt)}`);
      lines.push(`Første kanal;${escape(customer.firstUtmSource)}`);
      lines.push(`Første kampanje;${escape(customer.firstUtmCampaign)}`);
      lines.push("");

      lines.push("# Adresser");
      lines.push("Adresse;Postnummer;By;Brukt antall ganger;Sist brukt");
      for (const a of addresses) {
        lines.push([escape(a.address), escape(a.zipCode), escape(a.city), escape(a.timesUsed), escape(a.lastUsedAt)].join(";"));
      }
      lines.push("");

      lines.push("# Ordrer");
      lines.push("Ordre-ID;Woo-ID;Dato;Status;Verdi (kr);UTM-kilde;UTM-kampanje");
      for (const o of customerOrders) {
        lines.push([
          escape(o.id), escape(o.wooOrderId), escape(o.createdAt), escape(o.status),
          escape(o.orderValue), escape(o.utmSource), escape(o.utmCampaign),
        ].join(";"));
      }

      const filename = `kunde-${(customer.firstName || customer.phone).replace(/[^a-z0-9]/gi, "_")}-${customer.id.slice(0, 8)}.csv`;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send("\uFEFF" + lines.join("\n"));
    } catch (error) {
      console.error("Customer CSV export error:", error);
      res.status(500).json({ error: "Kunne ikke eksportere kundedata" });
    }
  });

  // ========== Kunde-Hub: Slå sammen duplikater ==========
  app.post("/api/admin/customers/merge", requireAdmin, async (req, res) => {
    try {
      const { primaryId, duplicateIds } = req.body as { primaryId?: string; duplicateIds?: string[] };
      if (!primaryId || !Array.isArray(duplicateIds) || duplicateIds.length === 0) {
        return res.status(400).json({ error: "Mangler primaryId eller duplicateIds" });
      }

      const primary = await storage.getCustomerById(primaryId);
      if (!primary) return res.status(404).json({ error: "Primærkunde ikke funnet" });

      const duplicateIdsSet = duplicateIds.filter(id => id !== primaryId);
      if (duplicateIdsSet.length === 0) {
        return res.status(400).json({ error: "Ingen gyldige duplikater" });
      }

      const duplicates = await db.select().from(customers).where(inArray(customers.id, duplicateIdsSet));
      if (duplicates.length === 0) {
        return res.status(404).json({ error: "Ingen duplikater funnet" });
      }

      // Reassign orders to the primary customer
      const moved = await db.update(orders).set({ customerId: primaryId }).where(inArray(orders.customerId, duplicateIdsSet)).returning({ id: orders.id });

      // Aggregate stats
      const addedOrders = duplicates.reduce((sum, d) => sum + (d.totalOrders || 0), 0);
      const addedRevenue = duplicates.reduce((sum, d) => sum + (d.totalRevenue || 0), 0);
      const addedCancelled = duplicates.reduce((sum, d) => sum + (d.cancelledOrders || 0), 0);

      await db.update(customers).set({
        totalOrders: (primary.totalOrders || 0) + addedOrders,
        totalRevenue: (primary.totalRevenue || 0) + addedRevenue,
        cancelledOrders: (primary.cancelledOrders || 0) + addedCancelled,
        email: primary.email || duplicates.find(d => d.email)?.email || null,
        firstName: primary.firstName || duplicates.find(d => d.firstName)?.firstName || null,
        lastName: primary.lastName || duplicates.find(d => d.lastName)?.lastName || null,
        updatedAt: new Date(),
      }).where(eq(customers.id, primaryId));

      // Delete duplicate addresses + duplicate customer rows (will cascade)
      await db.delete(customers).where(inArray(customers.id, duplicateIdsSet));

      res.json({
        success: true,
        primaryId,
        mergedCount: duplicates.length,
        ordersMoved: moved.length,
        message: `Slo sammen ${duplicates.length} kunde(r) — ${moved.length} ordrer flyttet`,
      });
    } catch (error: any) {
      console.error("Merge customers error:", error);
      res.status(500).json({ error: error?.message || "Kunne ikke slå sammen kunder" });
    }
  });

  // ========== Kunde-Hub: Mulige duplikater ==========
  app.get("/api/admin/customers/:id/duplicates", requireAdmin, async (req, res) => {
    try {
      const customer = await storage.getCustomerById(req.params.id);
      if (!customer) return res.status(404).json({ error: "Kunde ikke funnet" });

      const conditions = [];
      const fullName = `${customer.firstName || ""} ${customer.lastName || ""}`.trim();
      if (customer.email) conditions.push(eq(customers.email, customer.email));
      if (fullName.length > 2) {
        conditions.push(and(
          eq(customers.firstName, customer.firstName!),
          eq(customers.lastName, customer.lastName!),
        )!);
      }
      if (conditions.length === 0) return res.json([]);

      const matches = await db.select()
        .from(customers)
        .where(and(or(...conditions), sql`${customers.id} != ${customer.id}`)!)
        .limit(20);

      res.json(matches);
    } catch (error) {
      console.error("Find duplicates error:", error);
      res.status(500).json({ error: "Kunne ikke finne duplikater" });
    }
  });

  // ========== Kunde-Hub: Manuell RFM-justering ==========
  app.put("/api/admin/customers/:id/rfm-adjust", requireAdmin, async (req, res) => {
    try {
      const { rfmSegment, rfmRecency, rfmFrequency, rfmMonetary } = req.body as {
        rfmSegment?: string; rfmRecency?: number; rfmFrequency?: number; rfmMonetary?: number;
      };

      const allowedSegments = ["champion", "loyal", "at_risk", "hibernating", "new", "lost"];
      if (rfmSegment !== undefined && !allowedSegments.includes(rfmSegment)) {
        return res.status(400).json({ error: "Ugyldig RFM-segment" });
      }

      const updates: any = { updatedAt: new Date() };
      if (rfmSegment !== undefined) updates.rfmSegment = rfmSegment;
      if (typeof rfmRecency === "number") updates.rfmRecency = rfmRecency;
      if (typeof rfmFrequency === "number") updates.rfmFrequency = rfmFrequency;
      if (typeof rfmMonetary === "number") updates.rfmMonetary = rfmMonetary;

      if (Object.keys(updates).length === 1) {
        return res.status(400).json({ error: "Ingen RFM-felter å oppdatere" });
      }

      const updated = await storage.updateCustomer(req.params.id, updates);
      if (!updated) return res.status(404).json({ error: "Kunde ikke funnet" });
      res.json(updated);
    } catch (error) {
      console.error("RFM adjust error:", error);
      res.status(500).json({ error: "Kunne ikke oppdatere RFM" });
    }
  });

  // ========== Kunde-Hub: Slå opp kunde fra ordre ==========
  app.get("/api/admin/orders/:id/customer-link", requireAdmin, async (req, res) => {
    try {
      const order = await storage.getOrderById(req.params.id);
      if (!order) return res.status(404).json({ error: "Ordre ikke funnet" });
      if (order.customerId) {
        return res.json({ customerId: order.customerId });
      }
      // Fallback: lookup by phone
      if (order.phone) {
        const [match] = await db.select({ id: customers.id }).from(customers).where(eq(customers.phone, order.phone)).limit(1);
        return res.json({ customerId: match?.id ?? null });
      }
      res.json({ customerId: null });
    } catch (error) {
      console.error("Order customer link error:", error);
      res.status(500).json({ error: "Kunne ikke slå opp kunde" });
    }
  });

  app.get("/api/admin/customer-intelligence/all", requireAdmin, async (req, res) => {
    try {
      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 500);
      const offset = clampInt(req.query.offset as string | undefined, 0, 0, 100000);
      const riskFilter = req.query.risk as string | undefined;

      let query = db.select().from(customerHistory).orderBy(desc(customerHistory.riskScore)).limit(limit).offset(offset);

      if (riskFilter && ["low", "medium", "high", "critical"].includes(riskFilter)) {
        const results = await db.select().from(customerHistory)
          .where(eq(customerHistory.riskLevel, riskFilter))
          .orderBy(desc(customerHistory.riskScore)).limit(limit).offset(offset);
        const countResult = await db.select({ count: count() }).from(customerHistory)
          .where(eq(customerHistory.riskLevel, riskFilter));
        const safeParseFlags = (f: string | null) => { try { return f ? JSON.parse(f) : []; } catch { return []; } };
        return res.json({
          customers: results.map(c => ({ ...c, riskFlags: safeParseFlags(c.riskFlags) })),
          total: countResult[0]?.count || 0,
        });
      }

      const results = await query;
      const countResult = await db.select({ count: count() }).from(customerHistory);
      const safeParseFlags = (f: string | null) => { try { return f ? JSON.parse(f) : []; } catch { return []; } };
      res.json({
        customers: results.map(c => ({ ...c, riskFlags: safeParseFlags(c.riskFlags) })),
        total: countResult[0]?.count || 0,
      });
    } catch (error) {
      console.error("Customer intelligence list error:", error);
      res.status(500).json({ error: "Kunne ikke hente kundeliste" });
    }
  });
}
