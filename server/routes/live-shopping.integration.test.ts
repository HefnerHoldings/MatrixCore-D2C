// Task #827 — Integrasjonstester for live-shopping admin- og storefront-
// flyt. Spinner opp ekte route-registreringer (`registerAdminLiveShoppingRoutes`,
// `registerStorefrontV1Routes`) mot ekte Postgres (DATABASE_URL) og
// verifiserer admin-CRUD, PSP-gating, storefront-henting og event-
// rapportering. Hopper rent når DATABASE_URL ikke er satt.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, and, inArray, isNull } from "drizzle-orm";

import { db } from "../db";
import {
  paymentProviders,
  liveShows,
  liveShowProducts,
  liveShowEvents,
} from "@shared/schema";
import { products as productsTable } from "@shared/schema/intelligence";
import { frontFeatureFlags } from "@shared/schema";
import {
  frontHasLiveShoppingPsp,
  ensureLiveShoppingTables,
} from "../services/live-shopping-ensure";
import { registerAdminLiveShoppingRoutes } from "./admin-live-shopping";
import { registerStorefrontV1Routes } from "./storefront-v1";
import { invalidateFrontFeatureCache } from "../services/front-features";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const RUN_ID = `t827-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
const FRONT_A = `front-a-${RUN_ID}`;
const FRONT_B = `front-b-${RUN_ID}`;

// ---------------------------------------------------------------------
// HTTP-hjelper: sender request mot et midlertidig listen()-server.
// ---------------------------------------------------------------------
async function call(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body == null ? "" : JSON.stringify(body);
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: data
            ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(data)) }
            : {},
        },
        (res) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: buf });
            }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

// ---------------------------------------------------------------------
// App-fabrikker. Vi mounter EKTE route-registreringer; kun session og
// front-resolver er stub-er, og dem speiler vi presist på prod-formatet.
// ---------------------------------------------------------------------

interface AdminSession {
  isAdmin: boolean;
  role?: string;
  userId?: string;
  frontId?: string | null;
}

function makeAdminApp(session: AdminSession): express.Express {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session: Record<string, unknown> }).session = {
      isAdmin: session.isAdmin,
      role: session.role,
      userId: session.userId,
      frontId: session.frontId ?? null,
    };
    next();
  });
  registerAdminLiveShoppingRoutes(app);
  return app;
}

function makeStorefrontApp(frontId: string, frontSlug: string): express.Express {
  const app = express();
  app.use(express.json());
  app.set("trust proxy", true);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session: Record<string, unknown> }).session = {};
    (req as Request & { front?: unknown }).front = {
      front: { id: frontId, slug: frontSlug, name: frontSlug, isDefault: false, isActive: true },
      source: "test",
    };
    next();
  });
  registerStorefrontV1Routes(app);
  return app;
}

// ---------------------------------------------------------------------
// PSP-helpers
// ---------------------------------------------------------------------
async function deletePspsForFront(frontId: string): Promise<void> {
  await db.delete(paymentProviders).where(eq(paymentProviders.frontId, frontId));
}

async function insertPsp(frontId: string, provider: string, cfg: Record<string, unknown> = {}, isActive = true): Promise<string> {
  const [row] = await db
    .insert(paymentProviders)
    .values({ frontId, provider, mode: "test", config: cfg, isActive })
    .returning();
  return row.id;
}

// Globale (front_id IS NULL) Vipps/Stripe-rader teller også som aktiv PSP
// for `frontHasLiveShoppingPsp`. For å gjøre testene deterministiske
// uavhengig av delt DATABASE_URL, marker dem inaktive før testsuiten og
// gjenopprett `is_active` etterpå.
let suspendedGlobalPspIds: string[] = [];
async function suspendGlobalLiveShoppingPsps(): Promise<void> {
  const rows = await db
    .select({ id: paymentProviders.id })
    .from(paymentProviders)
    .where(and(isNull(paymentProviders.frontId), eq(paymentProviders.isActive, true), inArray(paymentProviders.provider, ["vipps", "stripe"])));
  suspendedGlobalPspIds = rows.map((r) => r.id);
  if (suspendedGlobalPspIds.length) {
    await db.update(paymentProviders).set({ isActive: false }).where(inArray(paymentProviders.id, suspendedGlobalPspIds));
  }
}
async function restoreGlobalLiveShoppingPsps(): Promise<void> {
  if (!suspendedGlobalPspIds.length) return;
  await db.update(paymentProviders).set({ isActive: true }).where(inArray(paymentProviders.id, suspendedGlobalPspIds));
  suspendedGlobalPspIds = [];
}

// ---------------------------------------------------------------------
// Feature-toggle helpers (bruker 1.0 `front_feature_flags`-tabellen).
// ---------------------------------------------------------------------
async function setLiveShoppingFeature(frontId: string, enabled: boolean): Promise<void> {
  await db
    .insert(frontFeatureFlags)
    .values({ frontId, featureKey: "live_shopping", isEnabled: enabled })
    .onConflictDoUpdate({
      target: [frontFeatureFlags.frontId, frontFeatureFlags.featureKey],
      set: { isEnabled: enabled, updatedAt: new Date() },
    });
  invalidateFrontFeatureCache(frontId);
}

async function clearLiveShoppingFeature(frontId: string): Promise<void> {
  await db
    .delete(frontFeatureFlags)
    .where(and(eq(frontFeatureFlags.frontId, frontId), eq(frontFeatureFlags.featureKey, "live_shopping")));
  invalidateFrontFeatureCache(frontId);
}

// ---------------------------------------------------------------------
// Suite 1 — frontHasLiveShoppingPsp mot ekte payment_providers
// ---------------------------------------------------------------------
describe("frontHasLiveShoppingPsp — gating mot payment_providers (Task #827)", { skip: SKIP }, () => {
  before(async () => {
    await suspendGlobalLiveShoppingPsps();
    await deletePspsForFront(FRONT_A);
    await deletePspsForFront(FRONT_B);
  });

  after(async () => {
    await deletePspsForFront(FRONT_A);
    await deletePspsForFront(FRONT_B);
    await restoreGlobalLiveShoppingPsps();
  });

  it("returnerer false når fronten ikke har noen aktiv PSP", async () => {
    await deletePspsForFront(FRONT_A);
    assert.equal(await frontHasLiveShoppingPsp(FRONT_A), false);
  });

  it("returnerer true når fronten har en aktiv vipps-PSP", async () => {
    await deletePspsForFront(FRONT_A);
    await insertPsp(FRONT_A, "vipps", { merchantSerialNumber: "12345" });
    assert.equal(await frontHasLiveShoppingPsp(FRONT_A), true);
  });

  it("returnerer true når fronten har en aktiv stripe-PSP (Apple Pay-klar default)", async () => {
    await deletePspsForFront(FRONT_A);
    await insertPsp(FRONT_A, "stripe", {});
    assert.equal(await frontHasLiveShoppingPsp(FRONT_A), true);
  });

  it("ignorerer inaktive PSPer (is_active = false)", async () => {
    await deletePspsForFront(FRONT_A);
    await insertPsp(FRONT_A, "vipps", {}, false);
    assert.equal(await frontHasLiveShoppingPsp(FRONT_A), false);
  });

  it("ignorerer ikke-støttede providere (klarna alene = false)", async () => {
    await deletePspsForFront(FRONT_A);
    await insertPsp(FRONT_A, "klarna", { region: "eu" });
    assert.equal(await frontHasLiveShoppingPsp(FRONT_A), false);
  });

  it("scopes per front: PSP for front-B teller ikke for front-A", async () => {
    await deletePspsForFront(FRONT_A);
    await deletePspsForFront(FRONT_B);
    await insertPsp(FRONT_B, "vipps", {});
    assert.equal(await frontHasLiveShoppingPsp(FRONT_A), false);
    assert.equal(await frontHasLiveShoppingPsp(FRONT_B), true);
  });
});

// ---------------------------------------------------------------------
// Suite 2 — Admin-CRUD: opprett/slett show + produkt-overlay
// ---------------------------------------------------------------------
describe("admin live-shopping CRUD (Task #827)", { skip: SKIP }, () => {
  const insertedProductIds: string[] = [];
  let productId = "";
  const productSlug = `${RUN_ID}-stol`;

  before(async () => {
    await ensureLiveShoppingTables();
    await suspendGlobalLiveShoppingPsps();
    await deletePspsForFront(FRONT_A);
    // Sett opp et katalog-produkt som /products-handleren kan slå opp.
    const [p] = await db
      .insert(productsTable)
      .values({ name: "Test Stol", slug: productSlug })
      .returning();
    productId = p.id;
    insertedProductIds.push(p.id);
  });

  after(async () => {
    await db.delete(liveShowEvents).where(eq(liveShowEvents.frontId, FRONT_A));
    const showRows = await db.select({ id: liveShows.id }).from(liveShows).where(eq(liveShows.frontId, FRONT_A));
    if (showRows.length) {
      const ids = showRows.map((r) => r.id);
      await db.delete(liveShowProducts).where(inArray(liveShowProducts.showId, ids));
      await db.delete(liveShows).where(inArray(liveShows.id, ids));
    }
    if (insertedProductIds.length) {
      await db.delete(productsTable).where(inArray(productsTable.id, insertedProductIds));
    }
    await deletePspsForFront(FRONT_A);
    await restoreGlobalLiveShoppingPsps();
  });

  beforeEach(async () => {
    // Rydd shows mellom test-cases for forutsigbar tilstand.
    const showRows = await db.select({ id: liveShows.id }).from(liveShows).where(eq(liveShows.frontId, FRONT_A));
    if (showRows.length) {
      const ids = showRows.map((r) => r.id);
      await db.delete(liveShowProducts).where(inArray(liveShowProducts.showId, ids));
      await db.delete(liveShowEvents).where(inArray(liveShowEvents.showId, ids));
      await db.delete(liveShows).where(inArray(liveShows.id, ids));
    }
  });

  function adminApp(): express.Express {
    return makeAdminApp({ isAdmin: true, role: "admin", userId: `u-${RUN_ID}`, frontId: FRONT_A });
  }

  function showPayload(slug: string) {
    const start = new Date(Date.now() - 60_000).toISOString();
    const end = new Date(Date.now() + 3_600_000).toISOString();
    return {
      frontId: FRONT_A,
      slug,
      title: "Kveldens show",
      videoKind: "hls" as const,
      videoUrl: "https://cdn.example.no/show.m3u8",
      startAt: start,
      endAt: end,
      status: "scheduled" as const,
    };
  }

  it("POST /api/admin/live-shopping → 412 psp_missing når fronten mangler PSP", async () => {
    await deletePspsForFront(FRONT_A);
    const res = await call(adminApp(), "POST", "/api/admin/live-shopping", showPayload(`${RUN_ID}-no-psp`));
    assert.equal(res.status, 412);
    assert.equal(res.body.error, "psp_missing");
  });

  it("POST /api/admin/live-shopping → 201 når fronten har Vipps-PSP, og raden er i live_shows", async () => {
    await deletePspsForFront(FRONT_A);
    await insertPsp(FRONT_A, "vipps", {});
    const slug = `${RUN_ID}-create`;
    const res = await call(adminApp(), "POST", "/api/admin/live-shopping", showPayload(slug));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.frontId, FRONT_A);
    assert.equal(res.body.slug, slug);
    const [row] = await db.select().from(liveShows).where(eq(liveShows.id, res.body.id));
    assert.ok(row, "raden skal finnes i live_shows");
    assert.equal(row.frontId, FRONT_A);
  });

  it("POST /products → 201 deriverer navn/pris fra katalog; DELETE fjerner overlay-raden", async () => {
    await deletePspsForFront(FRONT_A);
    await insertPsp(FRONT_A, "vipps", {});
    const slug = `${RUN_ID}-prod-overlay`;
    const created = await call(adminApp(), "POST", "/api/admin/live-shopping", showPayload(slug));
    assert.equal(created.status, 201);
    const showId = created.body.id as string;

    // Manglende katalog-slug → 404 product_not_found.
    const r404 = await call(adminApp(), "POST", `/api/admin/live-shopping/${showId}/products`, {
      productSlug: `${RUN_ID}-finnes-ikke`,
    });
    assert.equal(r404.status, 404);
    assert.equal(r404.body.error, "product_not_found");

    // Suksess med eksplisitt priceMinor (katalogen vår har ingen inventar-rad).
    const rOk = await call(adminApp(), "POST", `/api/admin/live-shopping/${showId}/products`, {
      productSlug,
      priceMinor: 49900,
      cueAtSec: 30,
      durationSec: 90,
    });
    assert.equal(rOk.status, 201, JSON.stringify(rOk.body));
    assert.equal(rOk.body.productId, productId);
    assert.equal(rOk.body.productName, "Test Stol");
    assert.equal(rOk.body.priceMinor, 49900);
    const overlayId = rOk.body.id as string;

    const [overlayRow] = await db.select().from(liveShowProducts).where(eq(liveShowProducts.id, overlayId));
    assert.ok(overlayRow, "overlay-raden skal være skrevet");
    assert.equal(overlayRow.showId, showId);

    // DELETE → 200 + raden borte.
    const rDel = await call(adminApp(), "DELETE", `/api/admin/live-shopping/${showId}/products/${overlayId}`);
    assert.equal(rDel.status, 200);
    const after = await db.select().from(liveShowProducts).where(eq(liveShowProducts.id, overlayId));
    assert.equal(after.length, 0, "overlay-raden skal være slettet");

    // DELETE av ukjent overlay → 404.
    const rDel404 = await call(adminApp(), "DELETE", `/api/admin/live-shopping/${showId}/products/00000000-0000-0000-0000-000000000000`);
    assert.equal(rDel404.status, 404);
  });

  it("DELETE /api/admin/live-shopping/:id kaskaderer products + events", async () => {
    await deletePspsForFront(FRONT_A);
    await insertPsp(FRONT_A, "vipps", {});
    const slug = `${RUN_ID}-cascade`;
    const created = await call(adminApp(), "POST", "/api/admin/live-shopping", showPayload(slug));
    assert.equal(created.status, 201);
    const showId = created.body.id as string;

    // Legg på et produkt-overlay og et event så vi kan bekrefte cascaden.
    const ov = await call(adminApp(), "POST", `/api/admin/live-shopping/${showId}/products`, {
      productSlug, priceMinor: 12500,
    });
    assert.equal(ov.status, 201);
    await db.insert(liveShowEvents).values({ showId, frontId: FRONT_A, kind: "view" });

    // Slett showet.
    const rDel = await call(adminApp(), "DELETE", `/api/admin/live-shopping/${showId}`);
    assert.equal(rDel.status, 200);
    assert.equal(rDel.body.ok, true);

    // Verifiser at alle tre tabellene er tomme for showId.
    const sRows = await db.select().from(liveShows).where(eq(liveShows.id, showId));
    const pRows = await db.select().from(liveShowProducts).where(eq(liveShowProducts.showId, showId));
    const eRows = await db.select().from(liveShowEvents).where(eq(liveShowEvents.showId, showId));
    assert.equal(sRows.length, 0, "live_shows skal være slettet");
    assert.equal(pRows.length, 0, "live_show_products skal være slettet (kaskade)");
    assert.equal(eRows.length, 0, "live_show_events skal være slettet (kaskade)");
  });
});

// ---------------------------------------------------------------------
// Suite 3 — Storefront /live/:slug + /event mot ekte handlere
// ---------------------------------------------------------------------
describe("storefront /live + /event (Task #827)", { skip: SKIP }, () => {
  let showId = "";
  const slug = `${RUN_ID}-storefront`;
  const draftSlug = `${RUN_ID}-draft`;

  before(async () => {
    await ensureLiveShoppingTables();
    await clearLiveShoppingFeature(FRONT_A);
    // Seed et live (synlig) show og et draft (skjult) show.
    const start = new Date(Date.now() - 60_000);
    const end = new Date(Date.now() + 3_600_000);
    const [live] = await db.insert(liveShows).values({
      frontId: FRONT_A, slug, title: "Live show", videoKind: "hls",
      videoUrl: "https://cdn.example.no/show.m3u8", startAt: start, endAt: end, status: "live",
    }).returning();
    showId = live.id;
    await db.insert(liveShows).values({
      frontId: FRONT_A, slug: draftSlug, title: "Draft", videoKind: "hls",
      videoUrl: "https://cdn.example.no/d.m3u8", startAt: start, endAt: end, status: "draft",
    });
  });

  after(async () => {
    await db.delete(liveShowEvents).where(eq(liveShowEvents.frontId, FRONT_A));
    const rows = await db.select({ id: liveShows.id }).from(liveShows).where(eq(liveShows.frontId, FRONT_A));
    if (rows.length) {
      const ids = rows.map((r) => r.id);
      await db.delete(liveShowProducts).where(inArray(liveShowProducts.showId, ids));
      await db.delete(liveShows).where(inArray(liveShows.id, ids));
    }
    await clearLiveShoppingFeature(FRONT_A);
  });

  it("GET /live/:slug → 404 feature_disabled når featuren er av (default)", async () => {
    await clearLiveShoppingFeature(FRONT_A); // default = false for live_shopping
    const app = makeStorefrontApp(FRONT_A, `slug-${RUN_ID}`);
    const res = await call(app, "GET", `/api/storefront/v1/live/${slug}`);
    assert.equal(res.status, 404);
    assert.equal(res.body.error, "feature_disabled");
    assert.equal(res.body.feature, "live_shopping");
  });

  it("POST /live/:slug/event → 404 feature_disabled når featuren er av", async () => {
    await clearLiveShoppingFeature(FRONT_A);
    const app = makeStorefrontApp(FRONT_A, `slug-${RUN_ID}`);
    const res = await call(app, "POST", `/api/storefront/v1/live/${slug}/event`, { kind: "view" });
    assert.equal(res.status, 404);
    assert.equal(res.body.error, "feature_disabled");
  });

  it("GET /live/:slug → 200 med kontrakt-respons når featuren er på", async () => {
    await setLiveShoppingFeature(FRONT_A, true);
    const app = makeStorefrontApp(FRONT_A, `slug-${RUN_ID}`);
    const res = await call(app, "GET", `/api/storefront/v1/live/${slug}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.slug, slug);
    assert.equal(res.body.status, "live");
    assert.equal(Array.isArray(res.body.products), true);
  });

  it("GET /live/:slug → 404 live_show_not_found for draft-show selv når feature er på", async () => {
    await setLiveShoppingFeature(FRONT_A, true);
    const app = makeStorefrontApp(FRONT_A, `slug-${RUN_ID}`);
    const res = await call(app, "GET", `/api/storefront/v1/live/${draftSlug}`);
    assert.equal(res.status, 404);
    assert.equal(res.body.error, "live_show_not_found");
  });

  it("POST /event → 200 skriver event-rad; buy_completed → 400 (anti-spoof)", async () => {
    await setLiveShoppingFeature(FRONT_A, true);
    const app = makeStorefrontApp(FRONT_A, `slug-${RUN_ID}`);

    const before = await db.select().from(liveShowEvents).where(eq(liveShowEvents.showId, showId));
    const r1 = await call(app, "POST", `/api/storefront/v1/live/${slug}/event`, {
      kind: "view", visitorId: `vis-${RUN_ID}`,
    });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.equal(r1.body.ok, true);
    const after = await db.select().from(liveShowEvents).where(eq(liveShowEvents.showId, showId));
    assert.equal(after.length, before.length + 1, "view-eventet skal være skrevet til live_show_events");

    const r2 = await call(app, "POST", `/api/storefront/v1/live/${slug}/event`, {
      kind: "buy_completed", productSlug: "x", amountMinor: 99900,
    });
    assert.equal(r2.status, 400, "buy_completed fra klient skal avvises");
    assert.match(String(r2.body.message ?? ""), /buy_completed/);
  });

  it("POST /event → 404 live_show_not_found for ukjent slug (etter feature-gating)", async () => {
    await setLiveShoppingFeature(FRONT_A, true);
    const app = makeStorefrontApp(FRONT_A, `slug-${RUN_ID}`);
    const res = await call(app, "POST", `/api/storefront/v1/live/${RUN_ID}-finnes-ikke/event`, { kind: "view" });
    assert.equal(res.status, 404);
    assert.equal(res.body.error, "live_show_not_found");
  });
});
