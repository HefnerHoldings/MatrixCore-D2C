import type { Express, Request, Response, NextFunction } from "express";
import { storage } from "../storage";
import { requireAdmin, userCanAccessFront, currentSessionFrontId } from "../auth";
import {
  orderLookupLimiter,
  publicLimiter,
  orderDataSchema,
  abandonedCartSchema,
  clampInt,
  adminOrdersListLimiter,
  adminOrdersDetailLimiter,
  adminOrdersExportLimiter,
} from "./shared";
import { lookupCustomerByPhone } from "../woocommerce";
import { runFraudCheck, computeAddressHash } from "../fraud-engine";
import { processOrderInBackground } from "../order-background-processor";
import { db } from "../db";
import { orders, orderItems, customers, conversions, pendingConversions, products, emailOutbox } from "@shared/schema";
import { sql, eq, gt, and, desc, inArray } from "drizzle-orm";
import { logger } from "../logger";
import { invalidateOrderCaches } from "../cache";
import { denyFrontMismatch } from "../admin-audit";
import { logOrderEvent } from "../services/order-events";
import { enqueueShippingLabelNotification } from "../services/order-notification-queue";
import {
  issueLookupToken,
  verifyLookupToken,
  consumeLookupToken,
  emailBindingHash,
} from "../security/lookup-token";

const recentOrders = new Map<string, number>();
const fraudBlocked = new Map<string, string>();
// Task #1568 — manuell tracking-refresh rate-limit per shipment.id.
// Holder admin fra å DOS-e PostNord/Bring fra OrdreDetalj-drawer-en.
const recentTrackingRefresh = new Map<string, number>();
const TRACKING_REFRESH_COOLDOWN_MS = 60_000;
setInterval(() => {
  const cutoff = Date.now() - 120 * 1000;
  for (const [ip, time] of recentOrders) {
    if (time < cutoff) recentOrders.delete(ip);
  }
  const trackingCutoff = Date.now() - TRACKING_REFRESH_COOLDOWN_MS * 4;
  for (const [shipmentId, ts] of recentTrackingRefresh) {
    if (ts < trackingCutoff) recentTrackingRefresh.delete(shipmentId);
  }
}, 60 * 1000);

function addFraudBlock(orderId: string, ip: string, phone: string, email: string, address: string) {
  fraudBlocked.set(`ip:${ip}`, orderId);
  fraudBlocked.set(`phone:${phone}`, orderId);
  if (email) fraudBlocked.set(`email:${email.toLowerCase()}`, orderId);
  if (address) fraudBlocked.set(`addr:${address.toLowerCase().trim()}`, orderId);
}

function checkFraudBlock(ip: string, phone: string, email: string, address: string): boolean {
  if (fraudBlocked.has(`ip:${ip}`)) return true;
  if (fraudBlocked.has(`phone:${phone}`)) return true;
  if (email && fraudBlocked.has(`email:${email.toLowerCase()}`)) return true;
  if (address && fraudBlocked.has(`addr:${address.toLowerCase().trim()}`)) return true;
  return false;
}

export function unblockFraudOrder(orderId: string) {
  for (const [key, oid] of fraudBlocked) {
    if (oid === orderId) {
      fraudBlocked.delete(key);
    }
  }
}

// Task #1861 — CSV-cell-formatering for streamet eksport. Wrapper alt
// som inneholder komma, anførselstegn, linjeskift eller carriage return
// i doble anførselstegn og dobler interne anførselstegn (RFC 4180).
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s: string;
  if (value instanceof Date) {
    s = value.toISOString();
  } else if (typeof value === "object") {
    try { s = JSON.stringify(value); } catch { s = String(value); }
  } else {
    s = String(value);
  }
  if (/[",\r\n]/.test(s)) {
    s = `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

// Task #1861 — sentral feilkode-sender. Backend returnerer alltid
// `{ error_code, message? }`; klient-wrapperen i `client/src/lib/queryClient.ts`
// plukker opp `error_code` og slår opp tekst i `errors.ORDER.<code>`.
// `message` er en defensiv norsk fallback for konsumenter som ennå ikke har
// migrert til kode-baserte feilmeldinger.
function sendErrorCode(
  res: Response,
  status: number,
  errorCode: string,
  message?: string,
  details?: Record<string, unknown>,
): void {
  const body: Record<string, unknown> = { error_code: errorCode };
  if (message) body.message = message;
  if (details) body.details = details;
  res.status(status).json(body);
}

// Task #1861 — Tenant-skoping: slå opp ordre, sjekk front-tilgang, og
// avvis 403 (med admin_audit_log-rad) hvis admin tilhører en annen front.
// Returnerer ordren til handler-en. Returnerer null når svar allerede er
// sendt (handler skal `return` umiddelbart).
async function loadOrderForAdmin(
  req: Request,
  res: Response,
  orderId: string,
): Promise<{ id: string; frontId: string | null; tenantId: string | null } | null> {
  const [row] = await db
    .select({ id: orders.id, frontId: orders.frontId, tenantId: orders.tenantId })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!row) {
    sendErrorCode(res, 404, "ORDER.NOT_FOUND", "Ordren finnes ikke");
    return null;
  }
  if (!userCanAccessFront(req, row.frontId ?? null)) {
    await denyFrontMismatch(req, res, {
      resourceType: "order",
      resourceId: orderId,
      resourceFrontId: row.frontId ?? null,
      okPayload: { error_code: "ORDER.FRONT_MISMATCH" },
    });
    return null;
  }
  return row;
}

export function registerOrderRoutes(app: Express) {
  // Task #332: utstedelse av engangs-token for telefonoppslag. Frontend
  // (checkout/bestill-side) kaller dette ved sideinnlasting og bruker
  // tokenet på neste lookup-kall. Tokenet er signert (HMAC), har 5 min
  // utløp og kan kun brukes én gang.
  app.post("/api/order/lookup-token", orderLookupLimiter, (_req, res) => {
    const { token, expiresAt } = issueLookupToken({ purpose: "order-lookup" });
    res.json({ token, expiresAt });
  });

  app.post("/api/order/lookup", orderLookupLimiter, async (req, res) => {
    try {
      const { phone } = req.body;
      if (!phone || typeof phone !== "string") {
        return sendErrorCode(res, 400, "ORDER.PHONE_REQUIRED", "Telefonnummer er påkrevd");
      }
      // Task #332: blokker uautentisert PII-eksponering. Tilgang krever
      // enten innlogget admin/kunde-sesjon eller signert engangs-token
      // utstedt fra checkout-flyten via /api/order/lookup-token.
      const isAdmin = req.session.isAdmin === true;
      const isCustomer = !!req.session.customerId;
      if (!isAdmin && !isCustomer) {
        const headerToken = (req.headers["x-lookup-token"] as string | undefined)?.trim();
        const bodyToken = typeof req.body?.lookupToken === "string" ? req.body.lookupToken.trim() : "";
        const token = headerToken || bodyToken;
        if (!token) {
          // Task #797 — logg manglende lookup-token slik at gjentatte
          // forsøk uten token blir synlige.
          void import("../admin-audit").then(({ logAdminAccess }) =>
            logAdminAccess(req, {
              outcome: "denied",
              reason: "lookup_token_missing",
              endpoint: "/api/order/lookup",
              resourceType: "order_lookup",
            }),
          );
          return sendErrorCode(res, 401, "ORDER.LOOKUP_TOKEN_MISSING", "Token mangler");
        }
        const verified = verifyLookupToken(token, { purpose: "order-lookup" });
        if (!verified.ok) {
          logger.warn("OrderLookup", "Token-validering feilet", {
            reason: verified.reason,
            ip: (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip,
          });
          void import("../admin-audit").then(({ logAdminAccess }) =>
            logAdminAccess(req, {
              outcome: "denied",
              reason: "lookup_token_invalid",
              endpoint: "/api/order/lookup",
              resourceType: "order_lookup",
              details: { tokenReason: verified.reason },
            }),
          );
          return sendErrorCode(res, 401, "ORDER.LOOKUP_TOKEN_INVALID", "Token er ugyldig eller utløpt");
        }
        consumeLookupToken(token);
      }
      const result = await lookupCustomerByPhone(phone);
      res.json(result);
    } catch (error) {
      console.error("Phone lookup error:", error);
      sendErrorCode(res, 500, "ORDER.LOOKUP_FAILED", "Kunne ikke slå opp telefonnummer");
    }
  });

  // Task #570 — Legacy POST /api/order/create er fjernet. Ditt Produkt-fronten
  // (eneste public-konsument) er migrert til SDK + /api/storefront/v1/checkout/submit,
  // og v1-handler-en kaller `handleStorefrontOrderCreate` direkte (ingen
  // callLegacy-proxy lenger). Den gamle URL-en mountes som hard 410 Gone i
  // server/routes.ts via `legacyGone`-middleware.

  // Hjelper: parser et listparam som både ?status=a&status=b og ?status=a,b.
  // Returnerer alltid en flat liste av rensa, ikke-tomme strenger.
  function parseListParam(raw: unknown): string[] | undefined {
    if (raw === undefined || raw === null) return undefined;
    const arr = Array.isArray(raw) ? raw : [raw];
    const flat = arr.flatMap((v) => String(v).split(",")).map((s) => s.trim()).filter((s) => s.length > 0);
    return flat.length > 0 ? flat : undefined;
  }

  function parseDateParam(raw: unknown): Date | undefined {
    if (raw === undefined || raw === null || raw === "") return undefined;
    const d = new Date(String(raw));
    return Number.isNaN(d.getTime()) ? undefined : d;
  }

  // Hjelper: bygger AdminOrders-options ut fra Express query. Brukes både av
  // /api/orders (når kallet bruker nye params) og /api/admin/orders.
  type AdminOptionsResult = Parameters<typeof storage.listOrdersForAdmin>[0];
  function buildAdminOrdersOptions(req: Request): AdminOptionsResult {
    const q = req.query as Record<string, unknown>;
    const sortByRaw = typeof q.sortBy === "string" ? q.sortBy : "createdAt";
    const allowedSort = new Set(["createdAt", "orderValue", "status", "customer", "fraudScore", "displayCurrency"]);
    const sortBy = (allowedSort.has(sortByRaw) ? sortByRaw : "createdAt") as AdminOptionsResult extends infer T ? T extends { sortBy?: infer S } ? S : never : never;
    const sortDir = q.sortDir === "asc" ? "asc" : "desc";
    const customerType = q.customerType === "new" || q.customerType === "returning" || q.customerType === "subscriber"
      ? (q.customerType as "new" | "returning" | "subscriber")
      : undefined;

    // Tenant-skoping. Følger samme mønster som admin-fraud-behavior.ts:
    // tenantId leses fra query og defaulter til "matrixcore" som matcher
    // schema-default. En framtidig multi-tenant variant bør bytte denne
    // ut med en session-basert kilde.
    const tenantId = typeof q.tenantId === "string" && q.tenantId.trim().length > 0
      ? q.tenantId.trim()
      : "matrixcore";

    const opts: AdminOptionsResult = {
      limit: clampInt(q.limit as string | undefined, 50, 1, 500),
      offset: clampInt(q.offset as string | undefined, 0, 0, 1_000_000),
      search: typeof q.search === "string" && q.search.trim().length > 0 ? q.search.trim() : undefined,
      sortBy,
      sortDir,
      status: parseListParam(q.status),
      source: parseListParam(q.source),
      kind: parseListParam(q.kind),
      // Task #1987 — filter på rutet lager (orders.warehouse_id). "__none__" matcher urutede.
      warehouseId: parseListParam(q.warehouseId),
      campaign: typeof q.campaign === "string" && q.campaign.trim().length > 0 ? q.campaign.trim() : undefined,
      dateFrom: parseDateParam(q.dateFrom),
      dateTo: parseDateParam(q.dateTo),
      sku: typeof q.sku === "string" && q.sku.trim().length > 0 ? q.sku.trim() : undefined,
      customerType,
      isRenewal: q.isRenewal === "true" ? true : q.isRenewal === "false" ? false : undefined,
      hasSubscription: q.hasSubscription === "true" ? true : q.hasSubscription === "false" ? false : undefined,
      tenantId,
      // Task #1861 — auto-skoper liste-spørringen til admin sin egen front.
      // Superadmin uten frontId i sesjonen får null og ser alle fronter.
      frontId: currentSessionFrontId(req),
    };
    return opts;
  }

  // Orders - Get all (admin only)
  // Bevarer eldre kontrakt (limit+days → flat array) for OrdersTab.tsx og
  // andre kall som var i bruk før Task #1 paginering. Når et nytt
  // adminparam (offset/search/status/...) er sendt, returneres den
  // paginerte responsen `{ rows, total, limit, offset }` slik den nye
  // Ordre-siden forventer.
  app.get("/api/orders", requireAdmin, adminOrdersListLimiter, async (req, res) => {
    try {
      const q = req.query as Record<string, unknown>;
      const usesAdminParams = (
        q.offset !== undefined ||
        q.search !== undefined ||
        q.status !== undefined ||
        q.source !== undefined ||
        q.campaign !== undefined ||
        q.dateFrom !== undefined ||
        q.dateTo !== undefined ||
        q.sku !== undefined ||
        q.customerType !== undefined ||
        q.isRenewal !== undefined ||
        q.hasSubscription !== undefined ||
        q.sortBy !== undefined ||
        q.sortDir !== undefined
      );

      if (usesAdminParams) {
        const result = await storage.listOrdersForAdmin(buildAdminOrdersOptions(req));
        return res.json(result);
      }

      const limit = clampInt(req.query.limit as string | undefined, 100, 1, 1000);
      const days = clampInt(req.query.days as string | undefined, 90, 1, 365);
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - days);

      const orderList = await storage.getOrders({ limit, startDate });
      res.json(orderList);
    } catch (error) {
      console.error("Orders fetch error:", error);
      sendErrorCode(res, 500, "ORDER.FETCH_FAILED", "Kunne ikke hente ordre");
    }
  });

  // Dedikert paginert admin-endepunkt for nye Ordre-siden. Returnerer
  // alltid `{ rows, total, limit, offset }` uavhengig av om filter er sendt.
  app.get("/api/admin/orders", requireAdmin, adminOrdersListLimiter, async (req, res) => {
    try {
      const result = await storage.listOrdersForAdmin(buildAdminOrdersOptions(req));
      res.json(result);
    } catch (error) {
      console.error("Admin orders fetch error:", error);
      sendErrorCode(res, 500, "ORDER.FETCH_FAILED", "Kunne ikke hente ordre");
    }
  });

  // Task #932 — antall ordrer per visningsvaluta. Speiler øvrige filtre
  // (status, source, dato, ...) men dropper `displayCurrency` slik at
  // Valuta-chipsene kan vise hvor mange ordrer hver valuta har, også når
  // bare én valuta er valgt. Returnerer `{ rows: [{ currency, count }] }`.
  app.get("/api/admin/orders/currency-breakdown", requireAdmin, adminOrdersListLimiter, async (req, res) => {
    try {
      const opts = buildAdminOrdersOptions(req);
      // Ignorer paginering — vi vil ha aggregat over hele datasettet.
      delete (opts as Record<string, unknown>).limit;
      delete (opts as Record<string, unknown>).offset;
      const rows = await storage.getOrderCurrencyBreakdown(opts);
      res.json({ rows });
    } catch (error) {
      console.error("Admin orders currency breakdown error:", error);
      sendErrorCode(res, 500, "ORDER.CURRENCY_BREAKDOWN_FAILED", "Kunne ikke hente valuta-fordeling");
    }
  });

  // GET /api/admin/orders/:id/shipment — Task #611. Henter eksisterende
  // fraktlapp + sporing for ordren slik at admin-dialogen kan vise status
  // før knappen trykkes. Returnerer null hvis ingen lapp er bestilt ennå.
  app.get("/api/admin/orders/:id/shipment", requireAdmin, adminOrdersDetailLimiter, async (req, res) => {
    try {
      const guard = await loadOrderForAdmin(req, res, req.params.id);
      if (!guard) return;
      const { shipments, shipmentTrackingEvents } = await import("@shared/schema/billing");
      const { shippingService } = await import("../services/shipping");
      const { auditLogs } = await import("@shared/schema");
      const { users } = await import("@shared/schema/core");
      const { asc } = await import("drizzle-orm");
      const rows = await db.select().from(shipments)
        .where(eq(shipments.orderId, req.params.id))
        .orderBy(sql`${shipments.createdAt} DESC`)
        .limit(1);
      const ship = rows[0] ?? null;
      // Task #615 — last normaliserte tracking-events for visuell timeline.
      const events = ship
        ? await db.select().from(shipmentTrackingEvents)
            .where(and(
              eq(shipmentTrackingEvents.subjectType, "shipment"),
              eq(shipmentTrackingEvents.subjectId, ship.id),
            ))
            .orderBy(asc(shipmentTrackingEvents.occurredAt))
        : [];
      // Task #1044 — siste re-sendinger fra audit-loggen så Frakt-panelet
      // kan vise «Sendt på nytt N ganger — sist av X kl. tidspunkt» og
      // hindre at flere admin-er trykker på knappen i parallell.
      const resendRows = await db.select({
        id: auditLogs.id,
        createdAt: auditLogs.createdAt,
        adminUser: auditLogs.adminUser,
        details: auditLogs.details,
        userDisplayName: users.displayName,
        userUsername: users.username,
      })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.adminUser))
        .where(and(
          eq(auditLogs.action, "shipping_label.resend"),
          eq(auditLogs.entityType, "order"),
          eq(auditLogs.entityId, req.params.id),
        ))
        .orderBy(desc(auditLogs.createdAt))
        .limit(5);
      // Task #630 — hent siste e-postvarsling fra email_outbox for kind
      // shipping_label_ready slik at admin-detaljen kan vise en pille
      // ("E-post sendt", "Levert 12:45", "Bounce — sjekk adresse") uten
      // å måtte gå via Kommunikasjons-loggen. Unique index på
      // (related_order_id, kind) sikrer maks én rad — vi bruker desc +
      // limit 1 som en defensiv sortering hvis idempotens-låsen skulle
      // blitt overstyrt (forceResend lager fortsatt ingen ny rad).
      const [notif] = await db
        .select({
          id: emailOutbox.id,
          status: emailOutbox.status,
          toEmail: emailOutbox.toEmail,
          sentAt: emailOutbox.sentAt,
          deliveredAt: emailOutbox.deliveredAt,
          bouncedAt: emailOutbox.bouncedAt,
          complainedAt: emailOutbox.complainedAt,
          lastError: emailOutbox.lastError,
          updatedAt: emailOutbox.updatedAt,
        })
        .from(emailOutbox)
        .where(and(
          eq(emailOutbox.relatedOrderId, req.params.id),
          eq(emailOutbox.kind, "shipping_label_ready"),
        ))
        .orderBy(desc(emailOutbox.updatedAt))
        .limit(1);
      // Task #1713 — siste vellykkede sporings-poll: nyeste
      // shipment_tracking_events.createdAt, fall tilbake til
      // shipments.updatedAt for shipments uten registrerte events.
      let lastPolledAt: Date | null = null;
      for (const ev of events) {
        const c = ev.createdAt instanceof Date ? ev.createdAt : (ev.createdAt ? new Date(ev.createdAt as unknown as string) : null);
        if (c && (!lastPolledAt || c > lastPolledAt)) lastPolledAt = c;
      }
      if (ship?.updatedAt) {
        const u = ship.updatedAt instanceof Date ? ship.updatedAt : new Date(ship.updatedAt as unknown as string);
        if (!lastPolledAt || u > lastPolledAt) lastPolledAt = u;
      }
      res.json({
        shipment: ship,
        lastPolledAt: lastPolledAt ? lastPolledAt.toISOString() : null,
        trackingUrl: ship?.carrier && ship.trackingNumber
          ? shippingService.buildTrackingUrl(ship.carrier as "postnord" | "bring", ship.trackingNumber)
          : null,
        carriers: shippingService.carrierStatus(),
        events: events.map((ev) => ({
          type: ev.type,
          status: ev.status,
          occurredAt: ev.occurredAt,
          location: ev.location,
          description: ev.description,
        })),
        resendHistory: resendRows.map((r) => ({
          id: r.id,
          at: r.createdAt,
          adminLabel: r.userDisplayName || r.userUsername || r.adminUser,
          recipient: (r.details as Record<string, unknown> | null)?.recipient ?? null,
          dispatchStatus: (r.details as Record<string, unknown> | null)?.dispatchStatus ?? null,
        })),
        notification: notif ?? null,
      });
    } catch (err: unknown) {
      logger.error("Orders", "shipment GET failed", { error: String(err) });
      sendErrorCode(res, 500, "ORDER.SHIPMENT_FETCH_FAILED", "Kunne ikke hente forsendelses-status");
    }
  });

  // POST /api/admin/orders/:id/mark-shipped — Task #1864. Setter status
  // til "shipped" uten å generere fraktlapp (typisk når 3PL allerede har
  // sendt pakken eller for manuelle kanaler). Idempotent: hvis status
  // allerede er "shipped" returneres rad uendret.
  app.post("/api/admin/orders/:id/mark-shipped", requireAdmin, async (req, res) => {
    try {
      const orderId = req.params.id;
      const updated = await storage.updateOrderStatus(orderId, "shipped");
      if (!updated) {
        res.status(404).json({ error: "Ordre ikke funnet" });
        return;
      }
      invalidateOrderCaches();
      res.json({ success: true, order: updated });
    } catch (err) {
      logger.error("Orders", "mark-shipped feilet", { err });
      res.status(500).json({ error: "Kunne ikke markere ordre som sendt" });
    }
  });

  // GET /api/admin/orders/:id/warehouse-routing — Task #1971. Returnerer
  // gjeldende ruting + alle kandidater (priority/serves-country/has-stock)
  // slik at OrdreDetaljDrawer kan vise hvilket lager pakkes fra og lar
  // admin overstyre før plukk.
  app.get("/api/admin/orders/:id/warehouse-routing", requireAdmin, async (req, res) => {
    try {
      const orderId = req.params.id;
      const guard = await loadOrderForAdmin(req, res, orderId);
      if (!guard) return;
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) { sendErrorCode(res, 404, "ORDER.NOT_FOUND", "Ordre finnes ikke"); return; }
      const items = await db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
      const { pickWarehouseForOrder } = await import("../services/warehouse-router");
      // Beregn forslag uten å bruke evt. eksisterende warehouse_id —
      // gir admin et "hva ville engine valgt"-svar selv etter manuell override.
      const suggestion = await pickWarehouseForOrder({
        id: order.id,
        countryCode: order.countryCode ?? null,
        postalCode: order.zipCode ?? null,
        items: items.map((i) => ({ sku: i.sku, quantity: i.quantity })),
      });
      const { warehouses: whTbl } = await import("@shared/schema/inventory-ext");
      const [current] = order.warehouseId
        ? await db.select().from(whTbl).where(eq(whTbl.id, order.warehouseId)).limit(1)
        : [null];
      const allWh = await db.select().from(whTbl).where(eq(whTbl.isActive, true));
      res.json({
        currentWarehouseId: order.warehouseId ?? null,
        currentWarehouse: current ?? null,
        suggestion: {
          warehouseId: suggestion.warehouseId,
          reason: suggestion.reason,
          candidates: suggestion.candidates,
        },
        warehouses: allWh.map((w) => ({
          id: w.id, code: w.code, name: w.name,
          isDefault: w.isDefault, isThreepl: w.isThreepl,
          servesCountries: w.servesCountries, priority: w.priority,
        })),
      });
    } catch (err) {
      logger.error("Orders", "warehouse-routing GET failed", { err: String(err) });
      sendErrorCode(res, 500, "ORDER.ROUTING_FAILED", "Kunne ikke hente ruting");
    }
  });

  // PATCH /api/admin/orders/:id/warehouse — Task #1971. Manuell override
  // av routet warehouse. Blokkeres når en shipment alt er sendt
  // (status='shipped'/'delivered') så vi ikke gjør UI-en misvisende.
  app.patch("/api/admin/orders/:id/warehouse", requireAdmin, adminOrdersDetailLimiter, async (req, res) => {
    try {
      const orderId = req.params.id;
      const guard = await loadOrderForAdmin(req, res, orderId);
      if (!guard) return;
      const warehouseId = (req.body?.warehouseId as string | null | undefined) ?? null;

      const { shipments: shipmentsTbl } = await import("@shared/schema/billing");
      const sent = await db.select().from(shipmentsTbl)
        .where(and(eq(shipmentsTbl.orderId, orderId), inArray(shipmentsTbl.status, ["shipped", "delivered"])))
        .limit(1);
      if (sent[0]) {
        sendErrorCode(res, 409, "ORDER.ALREADY_SHIPPED", "Ordren er allerede sendt — kan ikke endre lager");
        return;
      }
      if (warehouseId) {
        const { warehouses: whTbl } = await import("@shared/schema/inventory-ext");
        const [wh] = await db.select().from(whTbl).where(eq(whTbl.id, warehouseId)).limit(1);
        if (!wh) { sendErrorCode(res, 404, "WAREHOUSE.NOT_FOUND", "Lager finnes ikke"); return; }
        if (wh.isActive === false) { sendErrorCode(res, 409, "WAREHOUSE.INACTIVE", "Lager er inaktivt"); return; }
      }
      await db.update(orders).set({ warehouseId, updatedAt: new Date() })
        .where(eq(orders.id, orderId));
      await logOrderEvent(req, {
        orderId, kind: "warehouse_overridden", payload: { warehouseId },
      });
      invalidateOrderCaches();
      res.json({ success: true, warehouseId });
    } catch (err) {
      logger.error("Orders", "warehouse PATCH failed", { err: String(err) });
      sendErrorCode(res, 500, "ORDER.ROUTING_UPDATE_FAILED", "Kunne ikke oppdatere lager");
    }
  });

  // POST /api/admin/orders/:id/shipping-label — Task #611. Genererer
  // utgående fraktlapp via PostNord/Bring og lagrer en shipments-rad.
  // Idempotent: returnerer eksisterende shipments-rad hvis vi allerede
  // har et tracking-nummer på ordren. Krever et lager-/avsenderoppsett
  // (env: SHIPPING_FROM_*) — uten konfig brukes adapterens stub-modus
  // så admin-flyten fortsatt kan testes lokalt.
  app.post("/api/admin/orders/:id/shipping-label", requireAdmin, adminOrdersDetailLimiter, async (req, res) => {
    try {
      const orderId = req.params.id;
      const guard = await loadOrderForAdmin(req, res, orderId);
      if (!guard) return;
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) { sendErrorCode(res, 404, "ORDER.NOT_FOUND", "Ordre finnes ikke"); return; }

      const { shipments } = await import("@shared/schema/billing");
      const { shippingService, getDefaultCarrier, orderAddressToShippingAddress } = await import("../services/shipping");
      const { buildParcelForOrder } = await import("../services/shipping/parcel");
      const { ShippingError } = await import("../services/shipping/types");
      // Task #1971 — bruk routing-engine for ship-from + persistert
      // warehouseId. Kjører kun routing hvis ordren ikke alt er rutet.
      const { pickWarehouseForOrder, getShipFromAddressForWarehouse } = await import("../services/warehouse-router");

      const existing = await db.select().from(shipments)
        .where(and(eq(shipments.orderId, orderId), sql`${shipments.trackingNumber} IS NOT NULL`))
        .limit(1);
      if (existing[0]) {
        const ex = existing[0];
        res.json({
          shipment: ex,
          trackingUrl: ex.trackingUrl ?? (ex.carrier && ex.trackingNumber
            ? shippingService.buildTrackingUrl(ex.carrier as "postnord" | "bring", ex.trackingNumber)
            : null),
          labelUrl: ex.labelUrl ?? null,
          created: false,
        });
        return;
      }

      const toAddress = orderAddressToShippingAddress({
        firstName: order.firstName,
        lastName: order.lastName,
        email: order.email,
        phone: order.phone,
        address: order.address,
        zipCode: order.zipCode,
        city: order.city,
      });
      if (!toAddress) {
        sendErrorCode(res, 409, "ORDER.MISSING_ADDRESS", "Ordren mangler leveringsadresse");
        return;
      }

      const requestedCarrier = (req.body?.carrier as string | undefined)?.toLowerCase();
      const carrier: "postnord" | "bring" = requestedCarrier === "bring"
        ? "bring"
        : requestedCarrier === "postnord"
          ? "postnord"
          : getDefaultCarrier();

      const aggregated = await buildParcelForOrder(order.id);

      // Task #1971 — finn (eller velg) lager for ordren før vi henter
      // ship-from-adressen. Persisteres på `orders.warehouse_id` slik at
      // 3PL-pull og audit ser samme valg.
      let routedWarehouseId: string | null = order.warehouseId ?? null;
      if (!routedWarehouseId) {
        const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
        const decision = await pickWarehouseForOrder({
          id: order.id,
          countryCode: order.countryCode ?? null,
          postalCode: order.zipCode ?? null,
          items: items.map((i) => ({ sku: i.sku, quantity: i.quantity })),
        });
        if (decision.warehouseId) {
          routedWarehouseId = decision.warehouseId;
          await db.update(orders).set({ warehouseId: routedWarehouseId, updatedAt: new Date() })
            .where(eq(orders.id, order.id));
        }
      }
      const fromAddress = await getShipFromAddressForWarehouse(routedWarehouseId);

      try {
        const label = await shippingService.createLabel({
          carrier,
          fromAddress,
          toAddress,
          parcel: { ...aggregated.parcel, description: aggregated.parcel.description ?? `Ordre ${order.wooOrderId ?? order.id}` },
          reference: `ord-${order.id}`,
          serviceCode: aggregated.serviceCode ?? undefined,
        });
        const [created] = await db.insert(shipments).values({
          orderId: order.id,
          frontId: order.frontId ?? null,
          warehouseId: routedWarehouseId,
          providerRef: label.labelId,
          trackingNumber: label.trackingNumber,
          trackingUrl: label.trackingUrl,
          labelUrl: label.labelUrl,
          labelId: label.labelId,
          serviceCode: label.serviceCode,
          weightGrams: aggregated.parcel.weightGrams,
          carrier: label.carrier,
          status: "shipped",
          shippedAt: new Date(),
        }).returning();
        if (aggregated.itemsMissingWeight > 0) {
          logger.warn("Orders", "shipping-label brukte fallback-vekt for noen produkter", {
            orderId, itemsMissingWeight: aggregated.itemsMissingWeight, weightGrams: aggregated.parcel.weightGrams,
          });
        }

        // Task #1861 — Audit-spor for sensitive ordre-mutasjoner. Skrives
        // i tillegg til `audit_logs` (egen kompakt ordre-tidslinje for
        // OrdreDetalj-drawer i en seinere klient-sak).
        await logOrderEvent(req, {
          orderId: order.id,
          kind: "label_generated",
          payload: {
            shipmentId: created.id,
            carrier: label.carrier,
            trackingNumber: label.trackingNumber,
            labelId: label.labelId,
            isStub: label.isStub,
            weightGrams: aggregated.parcel.weightGrams,
          },
        });

        // Task #1861 — Async etikett-notifikasjon. Tidligere blokkerte
        // PDF-fetch + e-post + SMS responsen i flere sekunder; nå
        // returnerer handler-en så snart `shipments`-raden er på plass og
        // notifikasjons-jobben kjører via in-process bus
        // (`server/services/order-notification-queue.ts`). Dispatcher-en
        // bak bus-en (`sendOrderEmail`/`sendOrderSms`) er idempotent og
        // persisterer til `email_outbox`/`sms_outbox` slik at scheduler
        // plukker det opp ved restart.
        enqueueShippingLabelNotification({
          orderId: order.id,
          carrier: label.carrier,
          trackingNumber: label.trackingNumber ?? null,
          trackingUrl: label.trackingUrl ?? null,
          labelUrl: label.labelUrl ?? null,
          labelId: label.labelId ?? null,
          isStub: !!label.isStub,
        });

        res.json({
          shipment: created,
          trackingUrl: label.trackingUrl,
          labelUrl: label.labelUrl,
          isStub: label.isStub,
          created: true,
          parcel: {
            weightGrams: aggregated.parcel.weightGrams,
            itemsAggregated: aggregated.itemsAggregated,
            itemsMissingWeight: aggregated.itemsMissingWeight,
          },
          notification: { queued: true },
        });
      } catch (err: unknown) {
        const isShipping = err instanceof ShippingError;
        const code = isShipping ? err.code : "unknown";
        const httpStatus = isShipping ? err.httpStatus : undefined;
        logger.error("Orders", "shipping-label failed", { orderId, code, httpStatus, error: String(err) });
        sendErrorCode(res, 502, "ORDER.LABEL_CREATE_FAILED", "Kunne ikke bestille fraktlapp", { code });
      }
    } catch (err: unknown) {
      logger.error("Orders", "shipping-label handler error", { error: String(err) });
      sendErrorCode(res, 500, "ORDER.INTERNAL_ERROR", String(err));
    }
  });

  // POST /api/admin/orders/:id/shipping-label/resend — Task #628.
  // «Send på nytt» når kunden har mistet e-posten med fraktlapp.
  // Overstyrer dispatcher-en sin idempotens-lås på (orderId, kind=
  // shipping_label_ready) og kjører sendOrderEmail på nytt med PDF-
  // vedlegget hentet fra eksisterende shipments-rad. Audit-loggføres.
  app.post("/api/admin/orders/:id/shipping-label/resend", requireAdmin, adminOrdersDetailLimiter, async (req, res) => {
    try {
      const orderId = req.params.id;
      const guard = await loadOrderForAdmin(req, res, orderId);
      if (!guard) return;
      const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      if (!order) { sendErrorCode(res, 404, "ORDER.NOT_FOUND", "Ordre finnes ikke"); return; }
      const recipientOverrideRaw = typeof req.body?.recipientOverride === "string" && req.body.recipientOverride.trim()
        ? req.body.recipientOverride.trim()
        : undefined;
      if (!order.email && !recipientOverrideRaw) {
        sendErrorCode(res, 409, "ORDER.MISSING_EMAIL", "Ordren mangler e-post — angi recipientOverride");
        return;
      }

      const { shipments } = await import("@shared/schema/billing");
      const [shipment] = await db.select().from(shipments)
        .where(and(eq(shipments.orderId, orderId), sql`${shipments.trackingNumber} IS NOT NULL`))
        .limit(1);
      if (!shipment) {
        sendErrorCode(res, 409, "ORDER.LABEL_NOT_FOUND", "Ingen fraktlapp er bestilt for denne ordren ennå");
        return;
      }

      const { sendOrderEmail } = await import("../services/email/dispatcher");
      const { fetchLabelPdfBytes, carrierDisplayName, shippingLabelFilename } =
        await import("../services/email/shipping-label-attachment");
      const { shippingService } = await import("../services/shipping");

      const pdfBytes = await fetchLabelPdfBytes(shipment.labelUrl);
      const trackingUrl = shipment.trackingUrl
        ?? (shipment.carrier && shipment.trackingNumber
          ? shippingService.buildTrackingUrl(shipment.carrier as "postnord" | "bring", shipment.trackingNumber)
          : null);

      const result = await sendOrderEmail({
        kind: "shipping_label_ready",
        orderId: order.id,
        forceResend: true,
        recipientOverride: recipientOverrideRaw,
        variables: {
          trackingNumber: shipment.trackingNumber ?? "",
          trackingUrl: trackingUrl ?? "",
          carrierName: carrierDisplayName(shipment.carrier),
        },
        attachments: pdfBytes
          ? [{
              kind: "shipping_label",
              pdf: pdfBytes,
              filename: shippingLabelFilename({ trackingNumber: shipment.trackingNumber, prefix: "fraktlapp" }),
              metadata: {
                carrier: shipment.carrier,
                trackingNumber: shipment.trackingNumber,
                labelId: shipment.labelId,
                resend: true,
              },
            }]
          : undefined,
      });

      try {
        const { logAudit } = await import("../audit");
        await logAudit(req, "shipping_label.resend", "order", order.id, {
          kind: "shipping_label_ready",
          shipmentId: shipment.id,
          trackingNumber: shipment.trackingNumber,
          carrier: shipment.carrier,
          recipient: recipientOverrideRaw ?? order.email,
          dispatchStatus: result.status,
          messageId: result.messageId,
          hadAttachment: !!pdfBytes,
        });
      } catch (auditErr) {
        logger.warn("Orders", "shipping-label resend audit log failed", { orderId, error: String(auditErr) });
      }

      if (result.status === "failed") {
        sendErrorCode(res, 502, "ORDER.LABEL_RESEND_FAILED", "Kunne ikke sende e-post på nytt", {
          reason: result.reason ?? "send_failed",
          dispatch: result,
        });
        return;
      }

      // Task #1861 — Audit-spor.
      await logOrderEvent(req, {
        orderId: order.id,
        kind: "label_resent",
        payload: {
          shipmentId: shipment.id,
          carrier: shipment.carrier,
          trackingNumber: shipment.trackingNumber,
          recipient: recipientOverrideRaw ?? order.email,
          dispatchStatus: result.status,
        },
      });

      res.json({
        ok: true,
        dispatch: result,
        recipient: recipientOverrideRaw ?? order.email,
        trackingNumber: shipment.trackingNumber,
        trackingUrl,
        attachmentIncluded: !!pdfBytes,
      });
    } catch (err: unknown) {
      logger.error("Orders", "shipping-label resend handler error", { error: String(err) });
      sendErrorCode(res, 500, "ORDER.INTERNAL_ERROR", String(err));
    }
  });

  // POST /api/admin/orders/:id/refresh-tracking — Task #1568. Manuell
  // synkron poll mot PostNord/Bring fra OrdreDetalj-drawer-en når admin
  // sitter med kunden på telefonen og ikke vil vente på neste batch-
  // poll. Bruker eksisterende appendTrackingEvents-flyt slik at
  // dedup, status-oppdatering og kunde-varsler er identisk med den
  // periodiske polleren. Rate-limit: maks 1 manuell poll per shipment
  // per 60 sek for ikke å DOS-e carrier-API-ene.
  app.post("/api/admin/orders/:id/refresh-tracking", requireAdmin, adminOrdersDetailLimiter, async (req, res) => {
    try {
      const orderId = req.params.id;
      const guard = await loadOrderForAdmin(req, res, orderId);
      if (!guard) return;
      const { shipments, shipmentTrackingEvents } = await import("@shared/schema/billing");
      const { asc } = await import("drizzle-orm");

      const [shipment] = await db.select().from(shipments)
        .where(and(
          eq(shipments.orderId, orderId),
          sql`${shipments.trackingNumber} IS NOT NULL`,
          sql`${shipments.carrier} IS NOT NULL`,
        ))
        .orderBy(desc(shipments.createdAt))
        .limit(1);

      if (!shipment) {
        sendErrorCode(res, 409, "ORDER.TRACKING_NO_SHIPMENT", "Ingen aktiv forsendelse med tracking-nummer å refreshe");
        return;
      }

      const carrier = (shipment.carrier ?? "").toLowerCase();
      if (carrier !== "postnord" && carrier !== "bring") {
        sendErrorCode(res, 409, "ORDER.TRACKING_CARRIER_UNSUPPORTED", `Carrier '${shipment.carrier}' støtter ikke poll`, { carrier: shipment.carrier });
        return;
      }

      const now = Date.now();
      // Task #1862 — Cooldown leses fra system_settings.tracking_auto_poll
      // (manualCooldownMs, default 60s) slik at drift kan tune uten
      // restart. Vi deler in-prosess sist-pollet-state med scheduler-
      // jobben (markShipmentPolled) så manuell refresh og auto-poll
      // ikke konkurrerer om samme shipment.
      const { getTrackingAutoPollSettings, getLastPolledAt, markShipmentPolled } =
        await import("../scheduler/tracking-auto-poll");
      const autoPollSettings = await getTrackingAutoPollSettings();
      const manualCooldownMs = autoPollSettings.manualCooldownMs;
      const sharedLast = getLastPolledAt(shipment.id);
      const localLast = recentTrackingRefresh.get(shipment.id) ?? 0;
      // DB-backed cooldown (Task #1862) — `last_tracking_poll_at`
      // overlever restart og deles cross-instans. Vi tar maks av DB +
      // in-prosess maps slik at både scheduler-poll og manuell refresh
      // på en annen node respekteres.
      const dbLast = shipment.lastTrackingPollAt
        ? shipment.lastTrackingPollAt.getTime() : 0;
      const last = Math.max(sharedLast ?? 0, localLast, dbLast);
      if (last && now - last < manualCooldownMs) {
        const retryAfterSec = Math.ceil((manualCooldownMs - (now - last)) / 1000);
        res.setHeader("Retry-After", String(retryAfterSec));
        sendErrorCode(res, 429, "ORDER.TRACKING_COOLDOWN", "Sporing ble nettopp oppdatert — vent litt før neste poll", { retryAfterSec });
        return;
      }
      recentTrackingRefresh.set(shipment.id, now);
      markShipmentPolled(shipment.id, now);
      // Persister cooldown i DB UMIDDELBART (før carrier-call) slik at
      // en parallell scheduler/manuell refresh på en annen node ser
      // samme cooldown selv om carrier-pollet henger eller feiler.
      try {
        await db.update(shipments)
          .set({ lastTrackingPollAt: new Date(now) })
          .where(eq(shipments.id, shipment.id));
      } catch (persistErr) {
        logger.warn("Orders", "kunne ikke persistere lastTrackingPollAt", {
          shipmentId: shipment.id, error: String(persistErr),
        });
      }

      const { shippingService } = await import("../services/shipping");
      const { appendTrackingEvents } = await import("../services/threepl/shipment-service");

      let pollOk = true;
      let pollError: string | null = null;
      let newEventsCount = 0;
      try {
        const resp = await shippingService.getTracking(carrier, shipment.trackingNumber!);
        const beforeEventCount = Array.isArray(shipment.events) ? shipment.events.length : 0;
        if (resp.events && resp.events.length > 0) {
          const result = await appendTrackingEvents({
            shipmentId: shipment.id,
            carrier,
            events: resp.events.map((ev) => ({
              type: ev.type,
              occurredAt: ev.occurredAt,
              location: ev.location,
              description: ev.description,
              rawId: ev.rawId,
              status: resp.status,
              raw: ev,
            })),
          });
          const afterEventCount = Array.isArray(result.events) ? result.events.length : 0;
          newEventsCount = Math.max(0, afterEventCount - beforeEventCount);
          const statusChanged = result.status !== shipment.status;
          // Task #1862 — push realtime-event også for manuell refresh
          // slik at andre påloggede admins (og andre faner) refetcher
          // umiddelbart, ikke bare den som trykte knappen.
          if (newEventsCount > 0 || statusChanged) {
            try {
              const { broadcastCrossInstance } = await import("../websocket");
              broadcastCrossInstance("order:tracking_updated", {
                orderId,
                shipmentId: shipment.id,
                carrier,
                status: result.status,
                newEvents: newEventsCount,
                statusChanged,
                source: "manual",
              });
            } catch (bcErr) {
              logger.warn("Orders", "manuell tracking broadcast feilet", {
                orderId, shipmentId: shipment.id, error: String(bcErr),
              });
            }
          }
        }
      } catch (err: unknown) {
        pollOk = false;
        pollError = String(err);
        logger.warn("Orders", "manuell tracking refresh feilet", {
          orderId, shipmentId: shipment.id, carrier, error: pollError,
        });
      }

      const events = await db.select().from(shipmentTrackingEvents)
        .where(and(
          eq(shipmentTrackingEvents.subjectType, "shipment"),
          eq(shipmentTrackingEvents.subjectId, shipment.id),
        ))
        .orderBy(asc(shipmentTrackingEvents.occurredAt));

      res.json({
        ok: pollOk,
        shipmentId: shipment.id,
        carrier,
        trackingNumber: shipment.trackingNumber,
        newEvents: newEventsCount,
        eventCount: events.length,
        polledAt: new Date(now).toISOString(),
        error: pollError,
      });

      // Task #1861 — audit-spor: hver manuell refresh av sporings-eventer
      // logges som `tracking_refreshed` i `order_events` slik at
      // OrdreDetalj-tidslinjen viser når og av hvem.
      await logOrderEvent(req, {
        orderId,
        kind: "tracking_refreshed",
        payload: {
          shipmentId: shipment.id,
          carrier,
          trackingNumber: shipment.trackingNumber,
          newEvents: newEventsCount,
          ok: pollOk,
          error: pollError,
        },
      }).catch(() => undefined);
    } catch (err: unknown) {
      logger.error("Orders", "refresh-tracking handler error", { error: String(err) });
      sendErrorCode(res, 500, "ORDER.INTERNAL_ERROR", String(err));
    }
  });

  // Orders - Get single order (admin only)
  app.get("/api/orders/:id", requireAdmin, adminOrdersDetailLimiter, async (req, res) => {
    try {
      const guard = await loadOrderForAdmin(req, res, req.params.id);
      if (!guard) return;
      const order = await storage.getOrderById(req.params.id);
      if (!order) {
        return sendErrorCode(res, 404, "ORDER.NOT_FOUND", "Order not found");
      }
      res.json(order);
    } catch (error) {
      console.error("Order fetch error:", error);
      sendErrorCode(res, 500, "ORDER.FETCH_FAILED", "Could not fetch order");
    }
  });

  // Task #1861 — Streamet CSV-eksport. Erstatter den gamle klient-siden
  // 500-rads polling-løkken som lastet hele datasettet inn i en blob før
  // nedlasting. Denne ruten tar samme filter-query som /api/admin/orders,
  // returnerer text/csv direkte, og skriver radene i 500-rads batches via
  // `res.write` slik at nettleseren kan starte nedlasting umiddelbart.
  // Beskyttes av `adminOrdersExportLimiter` (1 eksport per 30 sek per admin)
  // og en in-process "1 samtidig per admin"-guard.
  const exportInFlight = new Set<string>();
  app.get(
    "/api/admin/orders/export",
    requireAdmin,
    adminOrdersExportLimiter,
    async (req: Request, res: Response) => {
      const adminKey = req.session?.userId ?? `ip:${req.ip ?? "unknown"}`;
      if (exportInFlight.has(adminKey)) {
        return sendErrorCode(res, 429, "ORDER.EXPORT_COOLDOWN", "En eksport pågår allerede");
      }
      exportInFlight.add(adminKey);

      try {
        const opts = buildAdminOrdersOptions(req);
        const maxRows = clampInt((req.query.maxRows as string | undefined), 100_000, 1, 250_000);
        const pageSize = 500;

        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        const filename = `orders-export-${new Date().toISOString().slice(0, 10)}.csv`;
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
        res.setHeader("Cache-Control", "no-store");

        // CSV-header — utvalget speiler hva admin Ordre-tabellen viser.
        const header = [
          "id", "wooOrderId", "createdAt", "status", "orderValue", "currency",
          "displayCurrency", "phone", "email", "firstName", "lastName",
          "utmSource", "utmMedium", "utmCampaign", "kind", "countryCode",
          "isRenewal", "subscriptionId", "fraudScore", "compositeFraudScore",
          "itemCount", "primaryProductName", "primarySku",
        ];
        res.write(header.join(",") + "\n");

        let written = 0;
        let offset = 0;
        for (;;) {
          const remaining = maxRows - written;
          if (remaining <= 0) break;
          const limit = Math.min(pageSize, remaining);
          const page = await storage.listOrdersForAdmin({ ...opts, limit, offset });
          if (!page.rows || page.rows.length === 0) break;

          for (const row of page.rows as Array<Record<string, unknown>>) {
            const line = header.map((k) => csvCell(row[k])).join(",");
            res.write(line + "\n");
          }
          written += page.rows.length;
          if (page.rows.length < limit) break;
          offset += page.rows.length;
        }

        await logOrderEvent(req, {
          // null = ikke knyttet til én konkret ordre (FK tillater null
          // etter Task #1861 — se `shared/schema/orders.ts`).
          orderId: null,
          kind: "export_run",
          payload: {
            rows: written,
            filters: opts as unknown as Record<string, unknown>,
            filename,
          },
        }).catch(() => undefined);

        res.end();
      } catch (err: unknown) {
        logger.error("Orders", "CSV export failed", { error: String(err) });
        if (!res.headersSent) {
          sendErrorCode(res, 500, "ORDER.EXPORT_FAILED", String(err));
        } else {
          // Headere er allerede sendt — vi kan bare avslutte forbindelsen.
          res.end();
        }
      } finally {
        exportInFlight.delete(adminKey);
      }
    },
  );

  // Abandoned Cart: save partial form data
  app.post("/api/abandoned-cart", publicLimiter, async (req, res) => {
    try {
      const parsed = abandonedCartSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Ugyldig data" });
      }
      const { firstName, lastName, email, phone, address, zipCode, city, visitorId, sessionId } = parsed.data;

      if (email) {
        const existing = await storage.getAbandonedCartsByEmail(email);
        const active = existing.find(c => !c.recovered && c.expiresAt > new Date());
        if (active) {
          return res.json({ success: true, id: active.id, existing: true });
        }
      }

      const crypto = await import('crypto');
      const recoveryToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 48 * 60 * 60 * 1000);

      const cart = await storage.createAbandonedCart({
        visitorId: visitorId || null,
        sessionId: sessionId || null,
        firstName: firstName || null,
        lastName: lastName || null,
        email: email || null,
        phone: phone || null,
        address: address || null,
        zipCode: zipCode || null,
        city: city || null,
        recoveryToken,
        expiresAt,
      });

      res.json({ success: true, id: cart.id });
    } catch (error) {
      console.error('[AbandonedCart] Error:', error);
      res.status(500).json({ error: "Kunne ikke lagre handlekurv" });
    }
  });

  // Abandoned Cart: recover by token
  // Task #332: i tillegg til at tokenet har utløpsdato, krever vi nå en
  // e-post-hash binding (`?eh=<hash>`). Hashen genereres serverside fra
  // cart.email og legges i recovery-URL som sendes via e-post/SMS. En
  // angriper som bare gjetter tokens får dermed ikke ut PII uten også å
  // kjenne hashen — som krever tilgang til den utgående beskjeden.
  app.get("/api/abandoned-cart/recover/:token", publicLimiter, async (req, res) => {
    try {
      const token = req.params.token;
      if (!/^[a-f0-9]{64}$/.test(token)) {
        return res.status(400).json({ error: "Ugyldig token" });
      }
      const cart = await storage.getAbandonedCartByToken(token);
      if (!cart || cart.recovered || cart.expiresAt < new Date()) {
        return res.status(404).json({ error: "Ugyldig eller utløpt lenke" });
      }
      if (cart.email) {
        const expectedHash = emailBindingHash(cart.email);
        const providedHash = (req.query.eh as string | undefined)?.trim();
        if (!providedHash || providedHash !== expectedHash) {
          logger.warn("AbandonedCart", "Recovery uten gyldig e-post-binding", {
            ip: (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.ip,
          });
          // Task #797 — logg ugyldig abandoned-cart-binding for å oppdage
          // gjettings-/scraping-forsøk på recovery-tokens.
          void import("../admin-audit").then(({ logAdminAccess }) =>
            logAdminAccess(req, {
              outcome: "denied",
              reason: "abandoned_cart_binding_invalid",
              endpoint: "/api/abandoned-cart/recover",
              resourceType: "abandoned_cart",
              resourceId: cart.id,
              details: { hasProvidedHash: !!providedHash },
            }),
          );
          return res.status(401).json({ error: "Mangler eller ugyldig binding" });
        }
      }
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.json({
        firstName: cart.firstName,
        lastName: cart.lastName,
        email: cart.email,
        phone: cart.phone,
        address: cart.address,
        zipCode: cart.zipCode,
        city: cart.city,
      });
    } catch (error) {
      console.error("Kunne ikke hente handlekurv:", error);
      res.status(500).json({ error: "Kunne ikke hente handlekurv" });
    }
  });

  // Admin: abandoned cart stats
  app.get("/api/admin/abandoned-carts/stats", requireAdmin, async (req, res) => {
    try {
      const stats = await storage.getAbandonedCartStats();
      res.json(stats);
    } catch (error) {
      console.error("Kunne ikke hente statistikk:", error);
      res.status(500).json({ error: "Kunne ikke hente statistikk" });
    }
  });

  app.get("/api/admin/fix-ore-to-kroner/preview", requireAdmin, async (_req, res) => {
    try {
      const badOrders = await db.select({
        id: orders.id,
        firstName: orders.firstName,
        lastName: orders.lastName,
        orderValue: orders.orderValue,
        correctedValue: sql<number>`${orders.orderValue} / 100`,
        status: orders.status,
        createdAt: orders.createdAt,
      }).from(orders).where(gt(orders.orderValue, 1000));

      const badConversions = await db.select({
        id: conversions.id,
        value: conversions.value,
      }).from(conversions).where(gt(conversions.value, 1000));

      const allCustomers = await db.select({
        id: customers.id,
        firstName: customers.firstName,
        lastName: customers.lastName,
        totalRevenue: customers.totalRevenue,
        totalOrders: customers.totalOrders,
      }).from(customers);

      res.json({
        ordersToFix: badOrders.length,
        conversionsToFix: badConversions.length,
        customersToRecalc: allCustomers.length,
        orders: badOrders,
        conversions: badConversions,
        customers: allCustomers,
      });
    } catch (error) {
      logger.error("FixOreTilKroner", "Preview error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke hente forhåndsvisning" });
    }
  });

  app.post("/api/admin/fix-ore-to-kroner", requireAdmin, async (_req, res) => {
    try {
      const fixedOrders = await db.execute(sql`
        UPDATE orders SET order_value = order_value / 100
        WHERE order_value > 1000
        RETURNING id, first_name, last_name, order_value
      `);

      const fixedConversions = await db.execute(sql`
        UPDATE conversions SET value = value / 100
        WHERE value IS NOT NULL AND value > 1000
        RETURNING id, value
      `);

      const fixedPending = await db.execute(sql`
        UPDATE pending_conversions SET order_value = order_value / 100
        WHERE order_value > 1000
        RETURNING id, order_value
      `);

      const recalcCustomers = await db.execute(sql`
        UPDATE customers SET
          total_revenue = COALESCE(
            (SELECT SUM(o.order_value) FROM orders o
             WHERE o.phone = customers.phone
             AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
            0
          ),
          total_orders = COALESCE(
            (SELECT COUNT(*) FROM orders o
             WHERE o.phone = customers.phone
             AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
            0
          ),
          clv = COALESCE(
            (SELECT SUM(o.order_value) FROM orders o
             WHERE o.phone = customers.phone
             AND o.status NOT IN ('cancelled', 'refunded', 'fraud_held', 'failed', 'woo_failed', 'woo_failed_permanent')),
            0
          )
        RETURNING id, first_name, last_name, total_revenue, total_orders
      `);

      logger.info("FixOreTilKroner", "Migration completed", {
        ordersFixed: fixedOrders.rows.length,
        conversionsFixed: fixedConversions.rows.length,
        pendingFixed: fixedPending.rows.length,
        customersRecalculated: recalcCustomers.rows.length,
      });

      res.json({
        success: true,
        ordersFixed: fixedOrders.rows.length,
        conversionsFixed: fixedConversions.rows.length,
        pendingConversionsFixed: fixedPending.rows.length,
        customersRecalculated: recalcCustomers.rows.length,
        fixedOrders: fixedOrders.rows,
        recalcCustomers: recalcCustomers.rows,
      });
    } catch (error) {
      logger.error("FixOreTilKroner", "Fix error", { error: String(error) });
      res.status(500).json({ error: "Kunne ikke fikse verdier" });
    }
  });
}
// Task #570 / #986 — Eksportert ordre-opprettelses-handler. Eneste prod-
// kaller er nå `/api/storefront/v1/checkout/submit` som påkaller den
// direkte via `callExtractedHandler` (ingen URL-roundtrip). Den tidligere
// legacy-URL-en `/api/order/create` returnerer 410 Gone (mountet i
// `server/routes.ts`). Body-shape-en handler-en leser er bevart 1:1 fra
// legacy-tiden, så v1-laget bygger en `legacyBody` med samme felt-navn;
// dette er bevisst — gjenbruker hele fraud/poeng/gavekort/abo-pipelinen
// uten duplikering. Felt som ikke lenger fylles ut av v1 (visitorId,
// fbc/fbp, screenWidth, scrollDepth, sessionPages*) leses fortsatt med
// `?? null` slik at en framtidig kontrakt-utvidelse kan re-aktivere dem
// uten å måtte berøre denne handler-en.
export async function handleStorefrontOrderCreate(req: Request, res: Response): Promise<void> {
    try {
      const parsed = orderDataSchema.safeParse(req.body);
      
      if (!parsed.success) {
        const firstError = parsed.error.errors[0];
        return res.status(400).json({ error: firstError?.message || "Ugyldig data" });
      }

      const clientIpForLimit = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'unknown';
      if (checkFraudBlock(
        clientIpForLimit,
        parsed.data.phone,
        parsed.data.email,
        parsed.data.address
      )) {
        return res.status(429).json({ error: "Bestilling er ikke tilgjengelig. Kontakt kundeservice." });
      }
      const now = Date.now();
      const windowMs = 120 * 1000;
      const entry = recentOrders.get(clientIpForLimit);
      if (entry && (now - entry) < windowMs) {
        return res.status(429).json({ error: "For mange forespørsler. Prøv igjen om 2 minutter." });
      }

      const { utmCampaign, utmTerm, utmContent, utmId, referrer, landingPage, sessionId, visitorId, gclid, fbclid, fbc, fbp, paymentMethod, screenWidth, scrollDepth, sessionPages, sessionEntry, sessionDuration, verificationToken } = req.body;

      // 2-stegs faktura-verifisering: når fronten har skrudd på
      // `invoice_verification`-featuren krever vi en gyldig SMS-token
      // (mintet av POST /api/checkout/sms/confirm) på faktura-kjøp.
      // Ditt Produkt sender ikke `paymentMethod` — vi behandler missing/
      // empty som "invoice" som er default for faktura-fronten. Bypass
      // siste 90 dager (`hasValidBypass`) hopper over kravet for
      // returnerende kunder.
      const effectivePaymentMethod = (typeof paymentMethod === "string" && paymentMethod.length > 0)
        ? paymentMethod.toLowerCase()
        : "invoice";
      const checkoutFrontId = (req as Request & { front?: { front?: { id?: string } } }).front?.front?.id ?? null;
      if (effectivePaymentMethod === "invoice" && checkoutFrontId) {
        try {
          const { isFrontFeatureEnabled } = await import("../services/front-features");
          const verifGateOn = await isFrontFeatureEnabled(checkoutFrontId, "invoice_verification");
          if (verifGateOn) {
            const { consumeConfirmationToken, hasValidBypass } = await import("../services/sms-verification");
            const bypassed = await hasValidBypass(parsed.data.phone);
            if (!bypassed) {
              const tok = typeof verificationToken === "string" ? verificationToken : "";
              // Task #3100 — send med marketCode så lokale SE/DK/FI-numre
              // matcher samme E.164 som ble lagret ved sms/request.
              const orderMarketCode =
                typeof (parsed.data as { marketCode?: unknown }).marketCode === "string"
                  ? (parsed.data as { marketCode: string }).marketCode
                  : null;
              const consumed = tok
                ? await consumeConfirmationToken(tok, parsed.data.phone, orderMarketCode)
                : { ok: false };
              if (!consumed.ok) {
                logger.warn("Order", "Invoice-checkout avvist: SMS-verifisering mangler/ugyldig", {
                  frontId: checkoutFrontId,
                  phone: parsed.data.phone,
                });
                return res.status(403).json({
                  error: "verification_required",
                  message: "Fakturakjøpet må SMS-verifiseres. Gå tilbake og bekreft koden.",
                });
              }
            }
          }
        } catch (err) {
          logger.error("Order", "invoice_verification-gate feilet — slipper igjennom for å ikke blokkere salg", {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
      // Task #836 — kundens valgte BNPL-metode (Klarna pay_now/pay_later/
      // pay_over_time eller Vipps Senere) blir audit-logget her, og
      // returneres i respons-bodyen slik at klienten kan videresende
      // verdien til `/api/checkout/psp-session` (som persistéres i
      // `payments.metadata.bnplMethod` av Klarna/Vipps-adapterne og
      // driver `kpi-bnpl-puls`-aggregatet i admin-dashboardet).
      const bnplMethodChoice = parsed.data.bnplMethod ?? null;
      if (bnplMethodChoice) {
        logger.info("Order", "BNPL valg registrert ved ordre-opprettelse", {
          phone: parsed.data.phone,
          bnplMethod: bnplMethodChoice,
        });
      }
      let utmSource: string | null = req.body.utmSource || null;
      let utmMedium: string | null = req.body.utmMedium || null;
      if (fbclid && !utmSource) { utmSource = 'facebook'; utmMedium = utmMedium || 'paid'; }
      if (gclid && !utmSource) { utmSource = 'google'; utmMedium = utmMedium || 'cpc'; }
      const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '';
      const clientUa = req.headers['user-agent'] || '';

      const visitorProfile = visitorId ? await storage.getVisitorProfileByVisitorId(visitorId) : null;

      let ORDER_TOTAL_KR = 228;
      if (process.env.ORDER_TOTAL_KR) {
        const parsed = parseInt(process.env.ORDER_TOTAL_KR, 10);
        if (Number.isFinite(parsed) && parsed > 0) ORDER_TOTAL_KR = parsed;
      } else if (process.env.ORDER_TOTAL_ORE) {
        const parsed = parseInt(process.env.ORDER_TOTAL_ORE, 10);
        if (Number.isFinite(parsed) && parsed > 0) ORDER_TOTAL_KR = Math.floor(parsed / 100);
      }

      // Task #194 — when the checkout payload references a subscription
      // campaign (or explicit plan slug) we resolve the offer up-front so
      // the order amount, the order_items snapshot, and the eventual
      // subscription all see the same price. Resolving here (before any
      // DB writes) lets us short-circuit on a bad slug AND lets the order
      // total be derived from the campaign's start phase.
      type ResolvedOfferT = Awaited<ReturnType<typeof import("../services/subscription-campaign-resolver").resolveOfferForRequest>>;
      type PlanT = NonNullable<Awaited<ReturnType<typeof import("../storage/subscriptions").getSubscriptionPlanBySlug>>>;
      let resolvedOffer: ResolvedOfferT = null;
      let fallbackPlan: PlanT | null = null;
      const wantsSubscription = !!(parsed.data.subscriptionCampaignSlug || parsed.data.subscriptionCampaignLandingPage || parsed.data.planSlug);
      if (wantsSubscription) {
        try {
          const { resolveOfferForRequest } = await import("../services/subscription-campaign-resolver");
          resolvedOffer = await resolveOfferForRequest({
            slug: parsed.data.subscriptionCampaignSlug ?? null,
            landingPage: parsed.data.subscriptionCampaignLandingPage ?? landingPage ?? null,
            utmCampaign: utmCampaign ?? null,
          });
          if (!resolvedOffer && parsed.data.planSlug) {
            const subStorage = await import("../storage/subscriptions");
            const plan = await subStorage.getSubscriptionPlanBySlug(parsed.data.planSlug);
            if (plan && plan.status === "active") fallbackPlan = plan;
          }
        } catch (err) {
          logger.error("Order", "Failed to resolve subscription offer up-front", {
            error: err instanceof Error ? err.message : String(err),
          });
        }

        // Derive the first-cycle charge from the campaign's start phase so
        // the displayed price and the booked order_value stay consistent.
        if (resolvedOffer) {
          try {
            const subStorage = await import("../storage/subscriptions");
            const { computeRenewalPrice } = await import("../services/subscription-pricing");
            const allPhases = await subStorage.listPlanPhases(resolvedOffer.plan.id);
            const pricingPhases = allPhases.map(p => ({
              sequence: p.sequence,
              kind: p.kind,
              cycles: p.cycles,
              priceMode: p.priceMode,
              value: p.value,
              label: p.label,
              id: p.id,
            }));
            const computed = computeRenewalPrice({
              basePriceOre: resolvedOffer.plan.basePriceOre,
              phases: pricingPhases,
              loyaltyTiers: [],
              subscription: {
                startDate: new Date(),
                currentCycleNumber: 0,
                totalRenewals: 0,
                startPhaseId: resolvedOffer.startPhase?.id ?? null,
              },
              cycleNumber: 1,
            });
            if (Number.isFinite(computed.unitPrice) && computed.unitPrice >= 0) {
              ORDER_TOTAL_KR = computed.unitPrice;
            }
          } catch (err) {
            logger.error("Order", "Failed to compute first-cycle price for campaign offer; falling back to default", {
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }

      const fraudResult = await runFraudCheck({
        phone: parsed.data.phone,
        email: parsed.data.email,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        ipAddress: clientIp,
        paymentMethod: paymentMethod || 'card',
        orderValue: ORDER_TOTAL_KR,
        visitorId: visitorId || undefined,
        vpnSuspected: visitorProfile?.vpnSuspected || false,
      });

      const customer = await storage.upsertCustomerByPhone({
        phone: parsed.data.phone,
        email: parsed.data.email,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        totalRevenue: 0,
        firstUtmSource: utmSource || null,
        firstUtmMedium: utmMedium || null,
        firstUtmCampaign: utmCampaign || null,
        firstLandingPage: landingPage || null,
        firstReferrer: referrer || null,
        lastUtmSource: utmSource || null,
        lastUtmMedium: utmMedium || null,
        lastUtmCampaign: utmCampaign || null,
      });

      const addressHash = computeAddressHash(parsed.data.address, parsed.data.zipCode, parsed.data.city);
      await storage.upsertCustomerAddress({
        customerId: customer.id,
        phone: parsed.data.phone,
        addressHash,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        names: JSON.stringify([`${parsed.data.firstName} ${parsed.data.lastName}`]),
      });

      let orderStatus = 'processing';
      if (fraudResult.shouldHold) {
        orderStatus = 'fraud_held';
      }

      // Resolve which product this order is for. Ditt Produkt is currently a
      // single-SKU subscription site; we look up by the well-known slug first,
      // then fall back to "the only active product" if that's how the catalog
      // is seeded. Snapshot name/slug into the order_items row so analytics
      // stay correct even if the product is later renamed or removed.
      let lineProduct: { id: string; name: string; slug: string } | null = null;
      try {
        const [bySlug] = await db.select({ id: products.id, name: products.name, slug: products.slug })
          .from(products).where(eq(products.slug, "royal-tan")).limit(1);
        if (bySlug) {
          lineProduct = bySlug;
        } else {
          const activeRows = await db.select({ id: products.id, name: products.name, slug: products.slug })
            .from(products).where(eq(products.status, "active")).limit(2);
          if (activeRows.length === 1) lineProduct = activeRows[0];
        }
      } catch (err) {
        logger.warn("Order", `Could not resolve product for order line item: ${err instanceof Error ? err.message : String(err)}`);
      }

      // Task #194 — when a campaign offer (or planSlug fallback) was
      // resolved we create the order, the order_items snapshot, AND the
      // subscription inside a single DB transaction so the three rows
      // either all commit or all roll back. Non-subscription orders take
      // the simpler `createOrder` + `createOrderItems` path below.
      // Task #829 — `displayCurrency` er valutaen kunden så i kassen.
      // Klienten sender den eksplisitt; vi normaliserer til upper-case
      // og dropper feltet hvis det ikke er en av de støttede 3-bokstavs-
      // kodene (samme katalog som SUPPORTED_CURRENCIES). Bokført
      // `orders.currency` forblir NOK (default på kolonnen).
      const SUPPORTED_DISPLAY_CCY = new Set(["NOK", "SEK", "DKK", "EUR", "USD"]);
      const rawDisplayCcy = typeof parsed.data.displayCurrency === "string"
        ? parsed.data.displayCurrency.trim().toUpperCase()
        : null;
      const displayCurrencyForOrder = rawDisplayCcy && SUPPORTED_DISPLAY_CCY.has(rawDisplayCcy)
        ? rawDisplayCcy
        : null;
      // Task #881 — display_locale lagres sammen med display_currency så
      // kvitteringer kan formattere visnings-prisen etter samme språk
      // som kunden valgte i storefronten. Vi godtar enhver locale-streng
      // klienten sender, men capper lengden via Zod og lar formatPrice
      // fall tilbake til base-locale hvis Intl ikke gjenkjenner den.
      const SUPPORTED_DISPLAY_LOCALES = new Set(["nb-NO", "nn-NO", "sv-SE", "da-DK", "en-GB"]);
      const rawDisplayLocale = typeof parsed.data.displayLocale === "string"
        ? parsed.data.displayLocale.trim()
        : null;
      const displayLocaleForOrder = rawDisplayLocale && SUPPORTED_DISPLAY_LOCALES.has(rawDisplayLocale)
        ? rawDisplayLocale
        : null;

      const orderInsertValues = {
        wooOrderId: null,
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        email: parsed.data.email,
        phone: parsed.data.phone,
        address: parsed.data.address,
        zipCode: parsed.data.zipCode,
        city: parsed.data.city,
        orderValue: ORDER_TOTAL_KR,
        displayCurrency: displayCurrencyForOrder,
        displayLocale: displayLocaleForOrder,
        status: orderStatus,
        utmSource: utmSource || null,
        utmMedium: utmMedium || null,
        utmCampaign: utmCampaign || null,
        utmTerm: utmTerm || null,
        utmContent: utmContent || null,
        utmId: utmId || null,
        referrer: referrer || null,
        landingPage: landingPage || null,
        sessionId: sessionId || null,
        visitorId: visitorId || null,
        gclid: gclid || null,
        fbclid: fbclid || null,
        ipAddress: clientIp || null,
        userAgent: clientUa || null,
        customerId: customer.id,
        fraudScore: fraudResult.score,
        fraudFlags: fraudResult.flags.length > 0 ? JSON.stringify(fraudResult.flags) : null,
        screenWidth: screenWidth || null,
        scrollDepthOnCheckout: scrollDepth || null,
        sessionPages: sessionPages || null,
        sessionEntry: sessionEntry || null,
        sessionDuration: sessionDuration || null,
      };

      // Task #1977 — Bundle B-4: når storefront-v1 /checkout/submit har
      // forwarded `lines`, persisterer vi de faktiske cart-rader (én rad
      // pr. bundle-komponent + bundle-koblings-feltene) i stedet for
      // legacy single-line. Tom liste ⇒ vi beholder hardkodet default
      // for ikke-bundle ordre. `unitPriceMinor` (ØRE) → `unitPrice` (KR).
      const submittedLines = parsed.data.lines ?? [];
      const orderItemValues = submittedLines.length > 0
        ? submittedLines.map((l) => ({
            productId: l.productId,
            productName: lineProduct?.name ?? "Ditt Produkt Betakaroten+",
            productSlug: lineProduct?.slug ?? "royal-tan",
            sku: l.variantSku ?? l.sku ?? null,
            quantity: l.qty,
            unitPrice: Math.max(0, Math.round((l.unitPriceMinor ?? 0) / 100)),
            parentBundleId: l.bundleId ?? null,
            bundleInstanceId: l.bundleInstanceId ?? null,
            bundleComponentId: l.bundleComponentId ?? null,
            variantSku: l.variantSku ?? null,
          }))
        : [{
            productId: lineProduct?.id ?? null,
            productName: lineProduct?.name ?? "Ditt Produkt Betakaroten+",
            productSlug: lineProduct?.slug ?? "royal-tan",
            quantity: 1,
            unitPrice: ORDER_TOTAL_KR,
          }];

      let loyaltyRedeem: { pointsToRedeem: number; discountKr: number; ledgerId: string | null } = {
        pointsToRedeem: 0,
        discountKr: 0,
        ledgerId: null,
      };
      const requestedRedeemPoints = parsed.data.redeemPoints ?? 0;
      if (requestedRedeemPoints > 0) {
        if (wantsSubscription || resolvedOffer || fallbackPlan) {
          return res.status(400).json({ error: "Poeng kan kun brukes på engangskjøp" });
        }
        const sessionCustomerId = (req as any).session?.customerId as string | undefined;
        if (!sessionCustomerId || sessionCustomerId !== customer.id) {
          return res.status(401).json({ error: "Du må logge inn for å bruke poeng" });
        }
        const { previewRedemption, reserveRedemption } = await import("../services/loyalty-service");
        const preview = await previewRedemption({
          customerId: customer.id,
          orderTotalOre: ORDER_TOTAL_KR * 100,
          requestedPoints: requestedRedeemPoints,
        });
        if (!preview || preview.acceptedPoints <= 0) {
          return res.status(400).json({
            error: "Ikke nok poeng til å bruke",
            available: preview?.balance ?? 0,
            requested: requestedRedeemPoints,
          });
        }
        const discountKr = Math.floor(preview.discountOre / 100);
        if (discountKr <= 0 || discountKr >= ORDER_TOTAL_KR) {
          return res.status(400).json({ error: "Rabatten må være mindre enn ordresum og minst 1 kr" });
        }
        try {
          const reservation = await reserveRedemption({
            customerId: customer.id,
            points: preview.acceptedPoints,
            orderTotalOre: ORDER_TOTAL_KR * 100,
          });
          loyaltyRedeem = {
            pointsToRedeem: preview.acceptedPoints,
            discountKr,
            ledgerId: reservation.ledgerId,
          };
        } catch (err) {
          return res.status(400).json({ error: err instanceof Error ? err.message : "Kunne ikke reservere poeng" });
        }
        ORDER_TOTAL_KR = ORDER_TOTAL_KR - discountKr;
        orderInsertValues.orderValue = ORDER_TOTAL_KR;
        orderItemValues[0].unitPrice = ORDER_TOTAL_KR;
      }

      let pendingGiftCardRedeem: {
        code: string;
        amountOre: number;
        frontId: string | null;
      } | null = null;
      const rawGiftCardCode = parsed.data.giftCardCode?.trim();

      // Discount-kode: re-valider server-side (orderTotal er i øre i
      // discount_codes-tabellen, mens orderValue her er i kroner). Faktisk
      // innløsning (atomisk usesCount-inkrement) skjer inne i ordre-tx.
      let discountSnapshot: { id: string; code: string; amountKr: number; freeShipping: boolean } | null = null;
      const rawDiscountCode = parsed.data.discountCode?.trim();
      if (rawDiscountCode && rawDiscountCode.length > 0) {
        if (wantsSubscription || resolvedOffer || fallbackPlan) {
          if (loyaltyRedeem.ledgerId) {
            const { refundReservation } = await import("../services/loyalty-service");
            await refundReservation({
              ledgerId: loyaltyRedeem.ledgerId,
              customerId: customer.id,
              points: loyaltyRedeem.pointsToRedeem,
              reason: "Rabattkode ikke støttet på abonnement",
            }).catch(() => { /* ignore */ });
          }
          return res.status(400).json({ error: "Rabattkoder støttes kun på engangskjøp" });
        }
        const codeN = rawDiscountCode.toUpperCase();
        // Task #1963 — Front-scopet oppslag: eksakt front-match først,
        // global fallback. Den legacy-flyten har ikke alltid en aktiv
        // front, men respekter den hvis satt.
        const dc = await storage.getDiscountCodeByCode(codeN, req.front?.front?.id ?? null);
        const orderTotalOre = ORDER_TOTAL_KR * 100;
        const now = Date.now();
        const reject = (msg: string, errorCode?: string) => {
          if (loyaltyRedeem.ledgerId) {
            void import("../services/loyalty-service").then(({ refundReservation }) =>
              refundReservation({
                ledgerId: loyaltyRedeem.ledgerId!,
                customerId: customer.id,
                points: loyaltyRedeem.pointsToRedeem,
                reason: "Rabattkode avvist",
              }).catch(() => { /* ignore */ }),
            );
          }
          // Task #1963 — `errorCode` (f.eks. `BRUKT_MAKS_PER_KUNDE`) lar
          // klienten skille mellom årsaker uten å parse strenger.
          return res.status(400).json(errorCode ? { error: msg, errorCode } : { error: msg });
        };
        if (!dc) return reject("Ukjent rabatt-kode");
        if (!dc.isActive) return reject("Koden er pauset");
        if (dc.startsAt && dc.startsAt.getTime() > now) return reject("Koden er ikke aktiv enda");
        if (dc.expiresAt && dc.expiresAt.getTime() < now) return reject("Koden er utløpt");
        if (dc.minOrderValue && orderTotalOre < dc.minOrderValue) {
          return reject(`Krever minst kr ${Math.floor(dc.minOrderValue / 100)} i ordre`);
        }
        const scopeIds = (dc.scopeIds ?? []) as string[];
        if (dc.scope === "products" && scopeIds.length > 0) {
          if (!lineProduct?.id || !scopeIds.includes(lineProduct.id)) {
            return reject("Koden gjelder ingen av produktene i kurven");
          }
        }
        // Task #1963 — Kategori-scope verifiseres nå mot
        // `product_category_assignments` (Task #1885). Tidligere
        // fail-closed-regelen avviste alltid; nå slipper koden gjennom
        // hvis line-produktet er mappet til en av scope-kategoriene.
        if (dc.scope === "categories" && scopeIds.length > 0) {
          let matched = false;
          if (lineProduct?.id) {
            const hits = await db.execute<{ c: number }>(sql`
              SELECT COUNT(*)::int AS c FROM product_category_assignments
              WHERE product_id = ${lineProduct.id}
                AND category_id = ANY(${scopeIds}::text[])
            `);
            const r = (hits as { rows?: Array<{ c: number }> }).rows?.[0]
              ?? (Array.isArray(hits) ? (hits as Array<{ c: number }>)[0] : null);
            matched = Number(r?.c ?? 0) > 0;
          }
          if (!matched) return reject("Koden gjelder ingen av produktene i kurven");
        }
        // Task #1963 — Pre-check (gir bedre feilmelding før vi går inn
        // i tx-en); selve håndhevelsen er atomisk i
        // `incrementDiscountCodeUsesAtomic` like under.
        if (dc.maxUsesPerCustomer != null && dc.maxUsesPerCustomer > 0) {
          const used = await storage.countActiveDiscountCodeUsesForCustomer(dc.id, {
            customerId: customer.id,
            emailNorm: (customer.email ?? "").trim().toLowerCase() || null,
            phoneNorm: (customer.phone ?? "").replace(/\D/g, "") || null,
          });
          if (used >= dc.maxUsesPerCustomer) {
            return reject("Du har allerede brukt denne rabatt-koden", "BRUKT_MAKS_PER_KUNDE");
          }
        }
        let discountOre = 0;
        if (dc.discountType === "percentage") {
          discountOre = Math.round((orderTotalOre * dc.discountValue) / 100);
        } else if (dc.discountType === "fixed_amount") {
          discountOre = Math.min(dc.discountValue, orderTotalOre);
        }
        const isFreeShipping = dc.discountType === "free_shipping";
        const discountKr = Math.floor(discountOre / 100);
        if (discountKr > 0) {
          ORDER_TOTAL_KR = Math.max(0, ORDER_TOTAL_KR - discountKr);
          orderInsertValues.orderValue = ORDER_TOTAL_KR;
          orderItemValues[0].unitPrice = ORDER_TOTAL_KR;
        }
        discountSnapshot = { id: dc.id, code: dc.code, amountKr: discountKr, freeShipping: isFreeShipping };
        (orderInsertValues as Record<string, unknown>).discountCode = dc.code;
        (orderInsertValues as Record<string, unknown>).discountAmount = discountKr;
        (orderInsertValues as Record<string, unknown>).freeShipping = isFreeShipping;
      }

      // Gavekort: prosesseres SIST slik at saldo-trekket gjelder mot
      // den endelige betalbare summen (etter poeng + rabattkode).
      // Selve debet-en kjøres INNI ordre-tx-en via redeemGiftCardInTx
      // — kortet kan derfor aldri bli debitert uten at ordren også
      // committes. Saldo-trekket er eksakt øre; orderValue (heltall kr)
      // beregnes som floor((orderTotalOre − amountToRedeem) / 100), så
      // kunden betaler nærmeste hele krone og handelen absorberer en
      // eventuell rest < 1 kr som tilleggsrabatt.
      if (rawGiftCardCode && rawGiftCardCode.length > 0) {
        if (wantsSubscription || resolvedOffer || fallbackPlan) {
          if (loyaltyRedeem.ledgerId) {
            const { refundReservation } = await import("../services/loyalty-service");
            await refundReservation({
              ledgerId: loyaltyRedeem.ledgerId,
              customerId: customer.id,
              points: loyaltyRedeem.pointsToRedeem,
              reason: "Gavekort ikke støttet på abonnement",
            }).catch(() => { /* ignore */ });
          }
          return res.status(400).json({ error: "Gavekort støttes kun på engangskjøp" });
        }
        const frontIdForRedeem = req.front?.front?.id ?? null;
        // Speiler /api/storefront/v1/gift-card/apply: feature må være
        // aktiv på fronten ellers kan en klient hoppe over preview og
        // submitte direkte hit.
        if (frontIdForRedeem) {
          const { isFrontFeatureEnabled } = await import("../services/front-features");
          const enabled = await isFrontFeatureEnabled(frontIdForRedeem, "gift_card_balance_system");
          if (!enabled) {
            return res.status(400).json({ error: "Gavekort er ikke aktivert på denne fronten" });
          }
        }
        const { lookupCardForFront } = await import("../services/gift-card-balance-service");
        const lookup = await lookupCardForFront(rawGiftCardCode, frontIdForRedeem);
        if (!lookup || !lookup.redeemable) {
          if (loyaltyRedeem.ledgerId) {
            const { refundReservation } = await import("../services/loyalty-service");
            await refundReservation({
              ledgerId: loyaltyRedeem.ledgerId,
              customerId: customer.id,
              points: loyaltyRedeem.pointsToRedeem,
              reason: "Gavekort ikke gyldig",
            }).catch(() => { /* ignore */ });
          }
          return res.status(400).json({ error: "Gavekortet er ugyldig, sperret eller utløpt" });
        }
        const orderTotalOre = ORDER_TOTAL_KR * 100;
        const requested = parsed.data.appliedAmountOre ?? lookup.balanceOre;
        const amountToRedeem = Math.min(requested, lookup.balanceOre, orderTotalOre);
        if (amountToRedeem <= 0) {
          return res.status(400).json({ error: "Gavekort-trekk må være > 0 øre" });
        }
        pendingGiftCardRedeem = {
          code: lookup.card.code,
          amountOre: amountToRedeem,
          frontId: frontIdForRedeem,
        };
        const remainingOre = orderTotalOre - amountToRedeem;
        const newOrderValueKr = Math.floor(remainingOre / 100);
        ORDER_TOTAL_KR = Math.max(0, newOrderValueKr);
        orderInsertValues.orderValue = ORDER_TOTAL_KR;
        orderItemValues[0].unitPrice = ORDER_TOTAL_KR;
      }

      let localOrder: Awaited<ReturnType<typeof storage.createOrder>>;
      let openedSubscriptionId: string | null = null;
      let openedSubscriptionCampaign: { id: string; slug: string; name: string } | null = null;
      // Captured for the confirmation email so the "what happens next"
      // block reflects the actual campaign offer (next billing date,
      // recurring price, terms, manage link) instead of legacy hardcoded
      // copy. Populated only for subscription orders.
      let confirmationSubscription: {
        subscriptionId: string;
        planName: string;
        nextBillingAt: Date | null;
        nextBillingPriceText: string;
        cycleText: string;
        termsText: string;
      } | null = null;

      if (resolvedOffer || fallbackPlan) {
        try {
          const subStorage = await import("../storage/subscriptions");
          const subParams = resolvedOffer
            ? {
                plan: resolvedOffer.plan,
                customerId: customer.id,
                subscriptionCampaignId: resolvedOffer.campaign.id,
                startPhaseId: resolvedOffer.startPhase?.id ?? null,
              }
            : {
                plan: fallbackPlan!,
                customerId: customer.id,
              };
          const txResult = await subStorage.createOrderWithSubscription({
            order: orderInsertValues,
            items: orderItemValues,
            subscription: subParams,
            // pendingGiftCardRedeem er null på abo-paths (avvist tidligere),
            // men sendes for fullstendighet i fremtiden.
            giftCardRedemption: pendingGiftCardRedeem
              ? { ...pendingGiftCardRedeem, customerId: customer.id, note: "Innløst i kassen" }
              : null,
          });
          localOrder = txResult.order;
          openedSubscriptionId = txResult.subscription?.id ?? null;
          if (resolvedOffer) {
            openedSubscriptionCampaign = {
              id: resolvedOffer.campaign.id,
              slug: resolvedOffer.campaign.slug,
              name: resolvedOffer.campaign.name,
            };
            logger.info("Order", `Opened internal subscription via campaign=${resolvedOffer.campaign.slug} (plan=${resolvedOffer.plan.slug}, startPhase=${resolvedOffer.startPhase?.id ?? "default"}) on order ${localOrder.id}`);
          } else {
            logger.info("Order", `Opened internal subscription for plan=${fallbackPlan!.slug} on order ${localOrder.id}`);
          }
          if (txResult.subscription) {
            const planForEmail = resolvedOffer?.plan ?? fallbackPlan!;
            confirmationSubscription = {
              subscriptionId: txResult.subscription.id,
              planName: planForEmail.name,
              nextBillingAt: txResult.subscription.nextBillingAt ?? null,
              nextBillingPriceText: resolvedOffer?.displayPriceText ?? `${(planForEmail.basePriceOre / 100).toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} kr`,
              cycleText: resolvedOffer?.displayCycleText ?? "ved hver levering",
              termsText: resolvedOffer?.termsText ?? "",
            };
          }
        } catch (err) {
          logger.error("Order", `Atomic order+subscription transaction failed; nothing was persisted`, {
            error: err instanceof Error ? err.message : String(err),
          });
          if (loyaltyRedeem.ledgerId) {
            const { refundReservation } = await import("../services/loyalty-service");
            await refundReservation({
              ledgerId: loyaltyRedeem.ledgerId,
              customerId: customer.id,
              points: loyaltyRedeem.pointsToRedeem,
              reason: "Abo-ordre-opprettelse feilet",
            }).catch((refundErr) => {
              logger.error("Order", `Refusjon av poeng feilet etter mislykket abo-ordre`, {
                error: refundErr instanceof Error ? refundErr.message : String(refundErr),
              });
            });
          }
          return res.status(500).json({
            error: "Kunne ikke opprette abonnementet. Bestillingen er ikke registrert. Prøv igjen.",
          });
        }
      } else {
        try {
          // én db.transaction omslutter ordre + items +
          // (valgfritt) discount-uses-increment + gavekort-debet, så
          // ingen av delene kan etterlate inkonsistent state.
          localOrder = await db.transaction(async (tx) => {
            const created = await storage.createOrder(orderInsertValues, tx);
            if (discountSnapshot) {
              // Task #1963 — Atomisk innløsning: SELECT ... FOR UPDATE i
              // samme tx håndhever både `maxUses` OG `maxUsesPerCustomer`
              // uten race. Audit-raden skrives med ekte orderId siden vi
              // i denne flyten lager ordren først.
              try {
                const incremented = await storage.incrementDiscountCodeUsesAtomic(
                  discountSnapshot.id,
                  tx,
                  {
                    orderId: created.id,
                    customerId: customer.id,
                    customerEmailNorm: (customer.email ?? "").trim().toLowerCase() || null,
                    customerPhoneNorm: (customer.phone ?? "").replace(/\D/g, "") || null,
                    frontId: req.front?.front?.id ?? null,
                    amountOre: discountSnapshot.amountKr * 100,
                    enforceMaxUsesPerCustomer: true,
                  },
                );
                if (!incremented) {
                  throw Object.assign(new Error("discount_exhausted"), { __discountReason: "Koden er ikke lenger tilgjengelig", __discountErrorCode: "EXHAUSTED" });
                }
              } catch (e) {
                const { DiscountPerCustomerLimitError } = await import("../storage/system");
                if (e instanceof DiscountPerCustomerLimitError) {
                  throw Object.assign(new Error("discount_per_customer"), {
                    __discountReason: e.message,
                    __discountErrorCode: e.code,
                  });
                }
                throw e;
              }
            }
            await storage.createOrderItems(
              orderItemValues.map(i => ({ ...i, orderId: created.id })),
              tx,
            );
            if (pendingGiftCardRedeem) {
              const { redeemGiftCardInTx } = await import("../services/gift-card-balance-service");
              await redeemGiftCardInTx(tx, {
                code: pendingGiftCardRedeem.code,
                amountOre: pendingGiftCardRedeem.amountOre,
                frontId: pendingGiftCardRedeem.frontId,
                customerId: customer.id,
                orderId: created.id,
                note: "Innløst i kassen",
              });
            }
            return created;
          });
        } catch (err) {
          if (loyaltyRedeem.ledgerId) {
            const { refundReservation } = await import("../services/loyalty-service");
            await refundReservation({
              ledgerId: loyaltyRedeem.ledgerId,
              customerId: customer.id,
              points: loyaltyRedeem.pointsToRedeem,
              reason: "Ordre-opprettelse feilet",
            }).catch((refundErr) => {
              logger.error("Order", `Refusjon av poeng feilet etter mislykket ordre-opprettelse`, {
                error: refundErr instanceof Error ? refundErr.message : String(refundErr),
              });
            });
          }
          // Gavekort-debet er nå inne i tx-en og rulles automatisk
          // tilbake ved feil — ingen separat refund nødvendig.
          const reason = (err as { __discountReason?: string } | null)?.__discountReason;
          if (typeof reason === "string") {
            // Task #1963 — Propagér additiv `errorCode` (BRUKT_MAKS_PER_KUNDE
            // / EXHAUSTED) når innløsningen kastet typed-feil; klienten
            // kan dermed differensiere uten å parse meldings-strenger.
            const errorCode = (err as { __discountErrorCode?: string } | null)?.__discountErrorCode;
            return res.status(400).json(errorCode ? { error: reason, errorCode } : { error: reason });
          }
          const { GiftCardError } = await import("../services/gift-card-balance-service");
          if (err instanceof GiftCardError) {
            return res.status(400).json({ error: err.message, reason: err.reason });
          }
          throw err;
        }
      }

      if (parsed.data.planSlug && !resolvedOffer && !fallbackPlan) {
        // Slug was sent but didn't resolve to an active plan; treat as one-shot.
        logger.warn("Order", `planSlug=${parsed.data.planSlug} did not match an active plan; treating as one-shot order`);
      } else if (parsed.data.subscriptionCampaignSlug || parsed.data.subscriptionCampaignLandingPage) {
        // Campaign hint sent but didn't resolve to an active campaign. We
        // intentionally do NOT block the order here because the visitor saw
        // the regular hardcoded copy as fallback.
        logger.warn("Order", `Subscription hint did not resolve (slug=${parsed.data.subscriptionCampaignSlug}, landing=${parsed.data.subscriptionCampaignLandingPage}); treating as one-shot order`);
      }

      if (loyaltyRedeem.ledgerId) {
        const { linkRedemptionToOrder } = await import("../services/loyalty-service");
        await linkRedemptionToOrder(loyaltyRedeem.ledgerId, localOrder.id).catch((err) => {
          logger.error("Order", `Kunne ikke lenke poeng-reservasjon ${loyaltyRedeem.ledgerId} til ordre ${localOrder.id}: ${err instanceof Error ? err.message : String(err)}`);
        });
      }

      // Gavekort-debet skjer nå atomisk i samme tx som
      // ordre-innsettingen via redeemGiftCardInTx. Ingen post-tx
      // finalize/refund-håndtering trengs.

      // Task #824 — Hvis koden som ble innløst opprinnelig kom fra Quiz-
      // konverterings-trakten, marker tilhørende offer-rad som innløst så
      // konverterings-rapporten reflekterer det. Idempotent + non-fatal.
      if (discountSnapshot) {
        try {
          const { markQuizOfferRedeemed } = await import("../services/quiz-funnel");
          await markQuizOfferRedeemed(discountSnapshot.code, localOrder.id);
        } catch (err) {
          logger.warn("Order", `markQuizOfferRedeemed feilet for ${discountSnapshot.code}`, {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      invalidateOrderCaches();

      if (fraudResult.shouldHold) {
        addFraudBlock(localOrder.id, clientIpForLimit, parsed.data.phone, parsed.data.email, parsed.data.address);
        console.log(`[Order] Fraud hold: order ${localOrder.id}, score=${fraudResult.score}, flags=${fraudResult.flags.join(', ')}`);
      } else {
        recentOrders.set(clientIpForLimit, Date.now());
      }

      const baseUrl = req.headers.origin || `https://${req.headers.host}`;
      processOrderInBackground({
        localOrderId: localOrder.id,
        orderData: {
          ...parsed.data,
          utmSource, utmMedium, utmCampaign, utmTerm, utmContent,
          referrer, landingPage, gclid, fbclid,
        },
        fraudResult,
        orderValue: ORDER_TOTAL_KR,
        clientIp,
        clientUa,
        visitorId,
        fbc,
        fbp,
        baseUrl,
        subscription: confirmationSubscription,
      });

      res.json({
        success: true,
        localOrderId: localOrder.id,
        fraudHeld: fraudResult.shouldHold,
        status: orderStatus,
        message: "Ordre mottatt! Vi behandler bestillingen din og sender bekreftelse på e-post.",
        // Task #194: confirmation flow needs to know whether an internal
        // subscription was opened so /takk can render the right block.
        subscriptionId: openedSubscriptionId,
        subscriptionCampaign: openedSubscriptionCampaign,
        // Task #758 — surfacer faktisk innløst lojalitets-rabatt slik at
        // checkout/submit-handleren i storefront-v1 kan formidle videre
        // til klienten uten et ekstra DB-oppslag.
        loyaltyPointsRedeemed: loyaltyRedeem.pointsToRedeem,
        loyaltyDiscountKr: loyaltyRedeem.discountKr,
      });
    } catch (error) {
      console.error("Order creation error:", error);
      res.status(500).json({ error: "Kunne ikke opprette ordre. Prøv igjen senere." });
    }
}

