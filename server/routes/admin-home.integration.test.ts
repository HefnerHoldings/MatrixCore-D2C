// Task #833 — Integrasjonstester for hjemskjerm- og global-search-API.
//
// Dekker (per task-spec):
//   - Layout-CRUD per rolle: lagre, lese, tilbakestille (rolle-isolert).
//   - User-prefs: recent + favoritter avgrenses per bruker (lekker ikke
//     på tvers av to ulike userIds).
//   - Globalt søk: front-scoping (front A ser ikke front B sine treff)
//     og dekning av alle seks resultattyper (orders, customers, articles,
//     products, subscriptions, signals).
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke tilgjengelig.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import { sql } from "drizzle-orm";
import { registerAdminHomeRoutes } from "./admin-home";
import { adminUserPrefs } from "@shared/schema";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const FRONT_A = "11111111-aaaa-4aaa-aaaa-833aaaaaaaaa";
const FRONT_B = "22222222-bbbb-4bbb-bbbb-833bbbbbbbbb";
const USER_ALPHA = "user-833-alpha";
const USER_BETA = "user-833-beta";

const PHONE_A = "+47900000833";
const PHONE_B = "+47900000834";

const ORDER_A_ID = "ord-833-front-a-zebra";
const ORDER_B_ID = "ord-833-front-b-zebra";
const ARTICLE_A_SLUG = "task-833-zebra-artikkel-front-a";
const ARTICLE_B_SLUG = "task-833-zebra-artikkel-front-b";
const SUB_A_WOO = "woo-833-zebra-front-a";
const SUB_B_WOO = "woo-833-zebra-front-b";
const SIGNAL_A_TITLE = "Zebra-833 signal front A";
const SIGNAL_B_TITLE = "Zebra-833 signal front B";

interface SessionShape {
  isAdmin?: boolean;
  userId?: string;
  role?: string;
  frontId?: string | null;
}

interface FrontShape {
  front?: { id: string } | null;
}

interface MutableRequest extends Request {
  session: SessionShape;
  front: FrontShape | null;
}

let activeSession: SessionShape = {
  isAdmin: true,
  userId: USER_ALPHA,
  role: "admin",
  frontId: FRONT_A,
};
let activeFrontId: string | null = FRONT_A;

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const r = req as MutableRequest;
    r.session = { ...activeSession };
    r.front = activeFrontId ? { front: { id: activeFrontId } } : null;
    next();
  });
  registerAdminHomeRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
  body: Record<string, unknown> & { widgets?: string[]; hidden?: string[] };
}

function call(
  app: express.Express,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          let buf = "";
          res.on("data", (c) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : {} });
            } catch {
              resolve({ status: res.statusCode ?? 0, body: { raw: buf } as never });
            }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

async function purge() {
  // Layouts og user-prefs vi eier i denne testen
  await db.execute(sql`
    DELETE FROM admin_home_layouts
    WHERE front_id IN (${FRONT_A}, ${FRONT_B}) OR front_id IS NULL AND role IN ('superadmin','admin','editor','marketer','viewer')
      AND updated_by IN (${USER_ALPHA}, ${USER_BETA})
  `);
  await db.execute(sql`
    DELETE FROM admin_home_layouts
    WHERE front_id IN (${FRONT_A}, ${FRONT_B})
  `);
  await db.execute(sql`
    DELETE FROM admin_user_prefs WHERE user_id IN (${USER_ALPHA}, ${USER_BETA})
  `);
  // Global-search-fixtures
  await db.execute(sql`DELETE FROM orders WHERE id IN (${ORDER_A_ID}, ${ORDER_B_ID})`);
  await db.execute(sql`DELETE FROM customers WHERE phone IN (${PHONE_A}, ${PHONE_B})`);
  await db.execute(sql`DELETE FROM articles WHERE slug IN (${ARTICLE_A_SLUG}, ${ARTICLE_B_SLUG})`);
  await db.execute(sql`DELETE FROM subscriptions WHERE woo_subscription_id IN (${SUB_A_WOO}, ${SUB_B_WOO})`);
  await db.execute(sql`DELETE FROM inbox_signals WHERE title IN (${SIGNAL_A_TITLE}, ${SIGNAL_B_TITLE})`);
}

async function seedSearchFixtures() {
  // Customers — én per front (kobles via orders.phone på A-fronten;
  // B-kunden er bevisst utenfor A sin scope).
  await db.execute(sql`
    INSERT INTO customers (phone, email, first_name, last_name)
    VALUES
      (${PHONE_A}, 'zebra-833-a@example.com', 'Zebra833', 'AlphaTest'),
      (${PHONE_B}, 'zebra-833-b@example.com', 'Zebra833', 'BetaTest')
  `);

  // Orders — én per front
  await db.execute(sql`
    INSERT INTO orders (id, front_id, first_name, last_name, email, phone, order_value, status)
    VALUES
      (${ORDER_A_ID}, ${FRONT_A}, 'Zebra833', 'AlphaTest', 'zebra-833-a@example.com', ${PHONE_A}, 499, 'pending'),
      (${ORDER_B_ID}, ${FRONT_B}, 'Zebra833', 'BetaTest',  'zebra-833-b@example.com', ${PHONE_B}, 599, 'pending')
  `);

  // Articles — én per front
  await db.execute(sql`
    INSERT INTO articles (title, slug, content, status, front_id)
    VALUES
      ('Zebra-833 artikkel front A', ${ARTICLE_A_SLUG}, 'innhold', 'draft', ${FRONT_A}),
      ('Zebra-833 artikkel front B', ${ARTICLE_B_SLUG}, 'innhold', 'draft', ${FRONT_B})
  `);

  // Subscriptions — én per front (woo_subscription_id matcher pattern 'zebra')
  await db.execute(sql`
    INSERT INTO subscriptions (woo_subscription_id, phone, status, front_id)
    VALUES
      (${SUB_A_WOO}, ${PHONE_A}, 'active', ${FRONT_A}),
      (${SUB_B_WOO}, ${PHONE_B}, 'active', ${FRONT_B})
  `);

  // Inbox-signaler — én per front
  await db.execute(sql`
    INSERT INTO inbox_signals (front_id, type, severity, title, body)
    VALUES
      (${FRONT_A}, 'test', 'info', ${SIGNAL_A_TITLE}, 'zebra body A'),
      (${FRONT_B}, 'test', 'info', ${SIGNAL_B_TITLE}, 'zebra body B')
  `);
}

describe("admin-home routes (integrasjon)", { skip: SKIP }, () => {
  let app: express.Express;

  before(async () => {
    // Tving routene til å bootstrappe tabellene før vi prøver å rense.
    app = makeApp();
    await call(app, "GET", "/api/admin/home/widget-catalog");
    await purge();
    await seedSearchFixtures();
  });

  after(async () => {
    await purge();
  });

  // ---------------- Layout per rolle ----------------

  it("PUT layout lagrer per rolle og GET leser samme verdier tilbake", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;

    const editorBody = { widgets: ["innholds-status", "ai-insights"], hidden: [] };
    const marketerBody = { widgets: ["marketing-puls", "kanalsplit"], hidden: ["favoritter"] };

    const putEditor = await call(app, "PUT", "/api/admin/home/layout/editor", editorBody);
    assert.equal(putEditor.status, 200);
    const putMarketer = await call(app, "PUT", "/api/admin/home/layout/marketer", marketerBody);
    assert.equal(putMarketer.status, 200);

    const getEditor = await call(app, "GET", "/api/admin/home/layout/editor");
    assert.equal(getEditor.status, 200);
    assert.deepEqual(getEditor.body.widgets, editorBody.widgets);
    assert.equal(getEditor.body.isDefault, false);

    const getMarketer = await call(app, "GET", "/api/admin/home/layout/marketer");
    assert.equal(getMarketer.status, 200);
    assert.deepEqual(getMarketer.body.widgets, marketerBody.widgets);
    assert.deepEqual(getMarketer.body.hidden, marketerBody.hidden);

    // Rolle-isolasjon: det vi lagret for editor skal ikke lekke til marketer.
    assert.notDeepEqual(getEditor.body.widgets, getMarketer.body.widgets);
  });

  it("PUT layout filtrerer bort widgets som ikke er tillatt for rollen", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    // 'lager-varsler' og 'issues-inbox' er admin-only — viewer skal ikke få dem.
    const res = await call(app, "PUT", "/api/admin/home/layout/viewer", {
      widgets: ["kpi-omsetning", "lager-varsler", "issues-inbox", "ukjent"],
      hidden: [],
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.widgets, ["kpi-omsetning"]);
  });

  it("PUT layout krever admin-rolle (editor blokkeres med 403)", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "editor", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    const res = await call(app, "PUT", "/api/admin/home/layout/editor", {
      widgets: ["ai-insights"], hidden: [], scope: "role",
    });
    assert.equal(res.status, 403);
  });

  it("POST .../reset sletter lagret layout og GET faller tilbake til default", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    // Først: bekreft at editor-layouten finnes (ikke default)
    const before = await call(app, "GET", "/api/admin/home/layout/editor");
    assert.equal(before.body.isDefault, false);

    const reset = await call(app, "POST", "/api/admin/home/layout/editor/reset");
    assert.equal(reset.status, 200);

    const after = await call(app, "GET", "/api/admin/home/layout/editor");
    assert.equal(after.status, 200);
    assert.equal(after.body.isDefault, true);
    // Default for editor inneholder 'innholds-status'
    assert.ok((after.body.widgets ?? []).includes("innholds-status"));
  });

  it("Layout per front: front A og front B holder egne rader", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    await call(app, "PUT", "/api/admin/home/layout/admin", {
      widgets: ["kpi-omsetning", "kpi-ordre"], hidden: [],
    });

    activeFrontId = FRONT_B;
    await call(app, "PUT", "/api/admin/home/layout/admin", {
      widgets: ["kpi-konvertering", "smart-inbox"], hidden: [],
    });

    activeFrontId = FRONT_A;
    const a = await call(app, "GET", "/api/admin/home/layout/admin");
    activeFrontId = FRONT_B;
    const b = await call(app, "GET", "/api/admin/home/layout/admin");

    assert.deepEqual(a.body.widgets, ["kpi-omsetning", "kpi-ordre"]);
    assert.deepEqual(b.body.widgets, ["kpi-konvertering", "smart-inbox"]);
  });

  it("Ugyldig rolle gir 400", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    const res = await call(app, "GET", "/api/admin/home/layout/ikke-en-rolle");
    assert.equal(res.status, 400);
  });

  // ---------------- User-prefs (recent + favoritter) ----------------

  it("Recent og favoritter er per bruker — bruker B ser ikke A sine", async () => {
    activeFrontId = FRONT_A;

    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    await call(app, "POST", "/api/admin/user-prefs/recent", { route: "/admin/orders" });
    await call(app, "POST", "/api/admin/user-prefs/recent", { route: "/admin/articles" });
    await call(app, "POST", "/api/admin/user-prefs/favorite", { route: "/admin/customers", action: "add" });

    activeSession = { isAdmin: true, userId: USER_BETA, role: "admin", frontId: FRONT_A };
    await call(app, "POST", "/api/admin/user-prefs/recent", { route: "/admin/marketing" });
    await call(app, "POST", "/api/admin/user-prefs/favorite", { route: "/admin/network", action: "add" });

    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    const aPrefs = await call(app, "GET", "/api/admin/user-prefs");
    assert.deepEqual(aPrefs.body.recentRoutes, ["/admin/articles", "/admin/orders"]);
    assert.deepEqual(aPrefs.body.favorites, ["/admin/customers"]);

    activeSession = { isAdmin: true, userId: USER_BETA, role: "admin", frontId: FRONT_A };
    const bPrefs = await call(app, "GET", "/api/admin/user-prefs");
    assert.deepEqual(bPrefs.body.recentRoutes, ["/admin/marketing"]);
    assert.deepEqual(bPrefs.body.favorites, ["/admin/network"]);
  });

  it("Recent dedupliserer og setter siste rute først (LRU)", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    await call(app, "POST", "/api/admin/user-prefs/recent", { route: "/admin/orders" });
    const prefs = await call(app, "GET", "/api/admin/user-prefs");
    // /admin/orders skal nå ligge først (flyttet opp), uten duplikater.
    assert.equal((prefs.body.recentRoutes as string[])[0], "/admin/orders");
    const occurrences = (prefs.body.recentRoutes as string[]).filter((r) => r === "/admin/orders").length;
    assert.equal(occurrences, 1);
  });

  it("Favoritt-toggle: 'remove' fjerner ruta", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    const res = await call(app, "POST", "/api/admin/user-prefs/favorite", {
      route: "/admin/customers", action: "remove",
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.favorites, []);
  });

  it("Recent avviser ruter utenfor /admin med 400", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    const res = await call(app, "POST", "/api/admin/user-prefs/recent", { route: "/public/something" });
    assert.equal(res.status, 400);
  });

  // ---------- Task #1509 — POST /favorite-order (drag-and-drop persistens) ----
  //
  // Låser tre invarianter for sortering av favoritter:
  //   1. Kun ruter som faktisk er favoritter aksepteres — ukjente ruter
  //      og duplikater filtreres bort.
  //   2. Favoritter som klienten ikke nevner i payloaden henger med på
  //      slutten i opprinnelig rekkefølge, så en partial reorder ikke
  //      taper data.
  //   3. FAVORITES_LIMIT (24) håndheves selv om summen av reordered +
  //      "missing"-favoritter overstiger taket.

  it("favorite-order godtar kun ruter som er favoritter og bevarer manglende på slutten", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    // Frisk start: rens prefs for USER_ALPHA og bygg en kjent favoritt-liste.
    await db.execute(sql`DELETE FROM admin_user_prefs WHERE user_id = ${USER_ALPHA}`);
    for (const route of ["/admin/a", "/admin/b", "/admin/c", "/admin/d"]) {
      const r = await call(app, "POST", "/api/admin/user-prefs/favorite", { route, action: "add" });
      assert.equal(r.status, 200);
    }
    const seed = await call(app, "GET", "/api/admin/user-prefs");
    assert.deepEqual(seed.body.favorites, ["/admin/a", "/admin/b", "/admin/c", "/admin/d"]);

    // Klient sender en partial reorder: kun /admin/c og /admin/a, pluss en
    // ukjent rute som ikke er favoritt og en duplikat av /admin/c.
    const res = await call(app, "POST", "/api/admin/user-prefs/favorite-order", {
      order: ["/admin/c", "/admin/ikke-favoritt", "/admin/a", "/admin/c"],
    });
    assert.equal(res.status, 200);
    // Forventet: /admin/c, /admin/a (klient-rekkefølge); deretter /admin/b
    // og /admin/d (ikke nevnt → bak, i opprinnelig rekkefølge). Ukjent
    // rute og duplikat skal være fjernet.
    assert.deepEqual(res.body.favorites, ["/admin/c", "/admin/a", "/admin/b", "/admin/d"]);

    const persisted = await call(app, "GET", "/api/admin/user-prefs");
    assert.deepEqual(persisted.body.favorites, ["/admin/c", "/admin/a", "/admin/b", "/admin/d"]);
  });

  it("favorite-order avviser payload som ikke er en array med 400", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    const res = await call(app, "POST", "/api/admin/user-prefs/favorite-order", { order: "ikke-array" });
    assert.equal(res.status, 400);
  });

  it("favorite-order ignorerer ruter utenfor /admin", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    // Bygg en kjent favoritt-liste på nytt.
    await db.execute(sql`DELETE FROM admin_user_prefs WHERE user_id = ${USER_ALPHA}`);
    for (const route of ["/admin/a", "/admin/b"]) {
      await call(app, "POST", "/api/admin/user-prefs/favorite", { route, action: "add" });
    }
    const res = await call(app, "POST", "/api/admin/user-prefs/favorite-order", {
      // /public/x og bare-streng er ugyldige; kun /admin-prefiks tillates.
      order: ["/public/x", "bare-streng", "/admin/b", "/admin/a"],
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.favorites, ["/admin/b", "/admin/a"]);
  });

  it("favorite-order håndhever FAVORITES_LIMIT (24) selv ved overflod", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    // Skriv 30 favoritter direkte i DB-en, som om de skulle ha vokst forbi
    // grensa fra eldre data, så vi kan verifisere at reorder-endepunktet
    // klipper resultatet ned til FAVORITES_LIMIT.
    const all = Array.from({ length: 30 }, (_, i) => `/admin/x${i.toString().padStart(2, "0")}`);
    await db.execute(sql`DELETE FROM admin_user_prefs WHERE user_id = ${USER_ALPHA}`);
    await db.insert(adminUserPrefs).values({
      userId: USER_ALPHA,
      recentRoutes: [],
      favorites: all,
    });
    // Be om motsatt rekkefølge — alle ruter er favoritter, ingen "missing".
    const reversed = [...all].reverse();
    const res = await call(app, "POST", "/api/admin/user-prefs/favorite-order", { order: reversed });
    assert.equal(res.status, 200);
    const got = res.body.favorites as string[];
    assert.equal(got.length, 24, `forventet 24 favoritter etter clip, fikk ${got.length}`);
    assert.deepEqual(got, reversed.slice(0, 24));
  });

  it("favorite-order er per-bruker — bruker B sin reorder påvirker ikke bruker A", async () => {
    activeFrontId = FRONT_A;
    // Frisk start for begge brukere.
    await db.execute(sql`DELETE FROM admin_user_prefs WHERE user_id IN (${USER_ALPHA}, ${USER_BETA})`);

    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    for (const route of ["/admin/alpha-1", "/admin/alpha-2"]) {
      await call(app, "POST", "/api/admin/user-prefs/favorite", { route, action: "add" });
    }

    activeSession = { isAdmin: true, userId: USER_BETA, role: "admin", frontId: FRONT_A };
    for (const route of ["/admin/beta-1", "/admin/beta-2"]) {
      await call(app, "POST", "/api/admin/user-prefs/favorite", { route, action: "add" });
    }
    // Bruker B reordrer sine egne; A sin liste skal være urørt.
    await call(app, "POST", "/api/admin/user-prefs/favorite-order", {
      order: ["/admin/beta-2", "/admin/beta-1"],
    });
    const bPrefs = await call(app, "GET", "/api/admin/user-prefs");
    assert.deepEqual(bPrefs.body.favorites, ["/admin/beta-2", "/admin/beta-1"]);

    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    const aPrefs = await call(app, "GET", "/api/admin/user-prefs");
    assert.deepEqual(aPrefs.body.favorites, ["/admin/alpha-1", "/admin/alpha-2"]);
  });

  // ---------------- Globalt søk ----------------

  it("Globalt søk uten aktiv front returnerer tomme lister (ingen cross-front-lekkasje)", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "superadmin", frontId: null };
    activeFrontId = null;
    const res = await call(app, "GET", "/api/admin/global-search?q=zebra");
    assert.equal(res.status, 200);
    for (const k of ["orders", "customers", "articles", "products", "subscriptions", "signals"] as const) {
      assert.deepEqual(res.body[k], [], `forventet tom ${k}-liste uten aktiv front`);
    }
  });

  it("Globalt søk dekker alle seks resultattyper og scoper på aktiv front", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    const res = await call(app, "GET", "/api/admin/global-search?q=zebra");
    assert.equal(res.status, 200);

    const body = res.body as Record<string, Array<Record<string, unknown>>>;

    // 1) orders — kun front A sin ordre
    const orderIds = body.orders.map((r) => r.id);
    assert.ok(orderIds.includes(ORDER_A_ID), "front A sin ordre skal finnes");
    assert.equal(orderIds.includes(ORDER_B_ID), false, "front B sin ordre skal IKKE finnes");

    // 2) customers — scoper via orders.phone, så kun A-kunden
    const customerPhones = body.customers.map((r) => r.phone);
    assert.ok(customerPhones.includes(PHONE_A), "front A sin kunde skal finnes");
    assert.equal(customerPhones.includes(PHONE_B), false, "front B sin kunde skal IKKE finnes");

    // 3) articles — kun front A sin artikkel
    const slugs = body.articles.map((r) => r.slug);
    assert.ok(slugs.includes(ARTICLE_A_SLUG));
    assert.equal(slugs.includes(ARTICLE_B_SLUG), false);

    // 4) products — alltid tom liste i denne route-implementasjonen
    assert.ok(Array.isArray(body.products));
    assert.equal(body.products.length, 0);

    // 5) subscriptions — kun front A sitt abonnement
    const subs = body.subscriptions.map((r) => r.wooSubscriptionId);
    assert.ok(subs.includes(SUB_A_WOO));
    assert.equal(subs.includes(SUB_B_WOO), false);

    // 6) signals — kun front A sitt inbox-signal
    const titles = body.signals.map((r) => r.title);
    assert.ok(titles.includes(SIGNAL_A_TITLE));
    assert.equal(titles.includes(SIGNAL_B_TITLE), false);
  });

  it("Globalt søk: front B ser kun B-treff", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_B };
    activeFrontId = FRONT_B;
    const res = await call(app, "GET", "/api/admin/global-search?q=zebra");
    assert.equal(res.status, 200);
    const body = res.body as Record<string, Array<Record<string, unknown>>>;
    assert.equal(body.orders.find((r) => r.id === ORDER_A_ID), undefined);
    assert.ok(body.orders.find((r) => r.id === ORDER_B_ID));
    assert.equal(body.articles.find((r) => r.slug === ARTICLE_A_SLUG), undefined);
    assert.ok(body.articles.find((r) => r.slug === ARTICLE_B_SLUG));
    assert.ok(body.signals.find((r) => r.title === SIGNAL_B_TITLE));
  });

  it("Globalt søk med kort query (<2 tegn) returnerer tomme lister", async () => {
    activeSession = { isAdmin: true, userId: USER_ALPHA, role: "admin", frontId: FRONT_A };
    activeFrontId = FRONT_A;
    const res = await call(app, "GET", "/api/admin/global-search?q=z");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.orders, []);
    assert.deepEqual(res.body.signals, []);
  });
});
