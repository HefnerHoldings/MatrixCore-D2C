// Task #756 — Tester for checkout-provider-bryteren (Task #753).
//
// Vi dekker:
//   1) `resolveCheckoutProvider(frontId)` — at riktig configuredProvider
//      leses fra `fronts.checkoutProvider` (kustom / vipps_checkout / NULL),
//      og at ukjent front-id faller tilbake til vipps_checkout.
//   2) `POST /api/admin/checkout-migration/fronts/:id/provider` — happy path,
//      ugyldig provider-verdi (400), ukjent front-id (404) og requireAdmin-
//      gating (401).
//   3) `GET /api/admin/checkout-migration/health` — at summary-tellerne
//      stemmer mot blandet front-state (vipps + kustom + crit/ok).
//
// Pattern speiler `server/routes/fronts.integration.test.ts`:
//   - `node:test` + `node:assert/strict`
//   - mini Express-app via `app.listen(0)` + `http.request`
//   - en `makeApp()` som setter `req.session.isAdmin = true` så `requireAdmin`
//     slipper oss gjennom
//   - alle DB-rader vi oppretter spores og slettes i `afterEach`

import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { fronts } from "@shared/schema/fronts";
import { paymentProviders } from "@shared/schema/payments";
import { resolveCheckoutProvider } from "../checkout/checkout-provider-resolver";
import { registerCheckoutMigrationRoutes } from "../routes/checkout-migration";
import { clearProviderCache } from "../services/payments/registry";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------------------
// Felles helpers
// ---------------------------------------------------------------------------

interface SessionShape {
  isAdmin?: boolean;
  userId?: string;
  role?: string;
  frontId?: string | null;
}

function makeApp(session: SessionShape | null = {
  isAdmin: true,
  userId: "test-admin",
  role: "superadmin",
  frontId: null,
}): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session: Record<string, unknown> }).session =
      session ? { ...session } : {};
    next();
  });
  registerCheckoutMigrationRoutes(app);
  return app;
}

interface JsonResponse { status: number; body: unknown }

async function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = {};
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            const text = Buffer.concat(chunks).toString("utf8");
            let parsed: unknown = text;
            try { parsed = JSON.parse(text); } catch { /* keep raw */ }
            resolve({ status: res.statusCode ?? 0, body: parsed });
          });
          res.on("error", (err) => { server.close(); reject(err); });
        },
      );
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

// Tracking for opprettede DB-rader så vi kan rydde i `afterEach`.
const createdFrontIds: string[] = [];
const createdProviderIds: string[] = [];

async function insertFront(input: {
  slug: string;
  name: string;
  checkoutProvider: "vipps_checkout" | "kustom" | null;
  isActive?: boolean;
  isDefault?: boolean;
  checkoutLastSuccessAt?: Date | null;
  checkoutLastSuccessProvider?: string | null;
}): Promise<string> {
  const [row] = await db.insert(fronts).values({
    slug: input.slug,
    name: input.name,
    isActive: input.isActive ?? true,
    isDefault: input.isDefault ?? false,
    // text-kolonne; vi mater inn null for å teste default-fallback i resolveren
    checkoutProvider: input.checkoutProvider as string | null,
    checkoutLastSuccessAt: input.checkoutLastSuccessAt ?? null,
    checkoutLastSuccessProvider: input.checkoutLastSuccessProvider ?? null,
  }).returning({ id: fronts.id });
  createdFrontIds.push(row.id);
  return row.id;
}

async function insertProvider(frontId: string | null, provider: "vipps" | "kustom"): Promise<string> {
  const cfg = provider === "vipps"
    ? { subscriptionKey: "sub", merchantSerialNumber: "msn", clientId: "cid" }
    : { merchantId: "mid" };
  const [row] = await db.insert(paymentProviders).values({
    frontId,
    provider,
    mode: "test",
    secretKey: "test-secret",
    webhookSecret: "test-webhook-secret",
    isActive: true,
    config: cfg,
  }).returning({ id: paymentProviders.id });
  createdProviderIds.push(row.id);
  return row.id;
}

// ---------------------------------------------------------------------------
// 1) resolveCheckoutProvider(frontId)
// ---------------------------------------------------------------------------

describe("Task #756 — resolveCheckoutProvider", { skip: SKIP }, () => {
  afterEach(async () => {
    clearProviderCache();
    if (createdProviderIds.length) {
      await db.delete(paymentProviders).where(inArray(paymentProviders.id, createdProviderIds.splice(0)));
    }
    if (createdFrontIds.length) {
      await db.delete(fronts).where(inArray(fronts.id, createdFrontIds.splice(0)));
    }
  });

  it("front med checkoutProvider='kustom' → configuredProvider='kustom'", async () => {
    const id = await insertFront({
      slug: `t756-kustom-${Date.now()}`,
      name: "T756 kustom",
      checkoutProvider: "kustom",
    });
    await insertProvider(id, "kustom");
    const out = await resolveCheckoutProvider(id);
    assert.equal(out.frontId, id);
    assert.equal(out.configuredProvider, "kustom");
    assert.ok(out.provider, "PaymentProvider-instans må returneres");
  });

  it("front med checkoutProvider='vipps_checkout' → configuredProvider='vipps_checkout'", async () => {
    const id = await insertFront({
      slug: `t756-vipps-${Date.now()}`,
      name: "T756 vipps",
      checkoutProvider: "vipps_checkout",
    });
    await insertProvider(id, "vipps");
    const out = await resolveCheckoutProvider(id);
    assert.equal(out.frontId, id);
    assert.equal(out.configuredProvider, "vipps_checkout");
    assert.ok(out.provider);
  });

  it("front med checkoutProvider=NULL → defaulter til 'vipps_checkout'", async () => {
    const id = await insertFront({
      slug: `t756-null-${Date.now()}`,
      name: "T756 null",
      checkoutProvider: null,
    });
    await insertProvider(id, "vipps");
    const out = await resolveCheckoutProvider(id);
    assert.equal(out.configuredProvider, "vipps_checkout");
  });

  it("ukjent front-id → faller tilbake til default 'vipps_checkout'", async () => {
    // Lag en front-spesifikk vipps-rad for det ukjente UUID-et slik at
    // resolveProvider får hentet en konfig (uten å avhenge av at en
    // system-default finnes i test-DB-en).
    const ghostId = "00000000-0000-0000-0000-000000000756";
    await insertProvider(ghostId, "vipps");
    const out = await resolveCheckoutProvider(ghostId);
    assert.equal(out.configuredProvider, "vipps_checkout",
      "uten rad i fronts-tabellen skal resolveren bruke default vipps_checkout");
  });
});

// ---------------------------------------------------------------------------
// 2) POST /api/admin/checkout-migration/fronts/:id/provider
// ---------------------------------------------------------------------------

describe("Task #756 — POST /provider", { skip: SKIP }, () => {
  afterEach(async () => {
    clearProviderCache();
    if (createdProviderIds.length) {
      await db.delete(paymentProviders).where(inArray(paymentProviders.id, createdProviderIds.splice(0)));
    }
    if (createdFrontIds.length) {
      await db.delete(fronts).where(inArray(fronts.id, createdFrontIds.splice(0)));
    }
  });

  it("happy path: setter checkoutProvider=kustom (force=true forbi readiness)", async () => {
    const id = await insertFront({
      slug: `t756-post-happy-${Date.now()}`,
      name: "T756 happy",
      checkoutProvider: "vipps_checkout",
    });
    const app = makeApp();
    // Bruker `force: true` for å hoppe over provider-readiness-sjekken og
    // verifisere selve UPDATE-logikken (samme rute som operatør bruker når
    // de ruller tilbake/fram uten å sette opp provider-config først).
    const res = await request(app, "POST", `/api/admin/checkout-migration/fronts/${id}/provider`, {
      provider: "kustom",
      force: true,
    });
    assert.equal(res.status, 200);
    const body = res.body as { ok: boolean; front: { id: string; checkoutProvider: string } };
    assert.equal(body.ok, true);
    assert.equal(body.front.id, id);
    assert.equal(body.front.checkoutProvider, "kustom");

    // Persistert i DB?
    const [row] = await db.select({ p: fronts.checkoutProvider }).from(fronts).where(eq(fronts.id, id));
    assert.equal(row.p, "kustom");
  });

  it("ugyldig provider-verdi → 400", async () => {
    const id = await insertFront({
      slug: `t756-post-bad-${Date.now()}`,
      name: "T756 bad",
      checkoutProvider: "vipps_checkout",
    });
    const app = makeApp();
    const res = await request(app, "POST", `/api/admin/checkout-migration/fronts/${id}/provider`, {
      provider: "stripe_checkout",
    });
    assert.equal(res.status, 400);
    const body = res.body as { ok: boolean; message: string };
    assert.equal(body.ok, false);
    assert.match(body.message, /ugyldig/i);
  });

  it("ukjent front-id → 404", async () => {
    const app = makeApp();
    const res = await request(
      app,
      "POST",
      "/api/admin/checkout-migration/fronts/00000000-0000-0000-0000-000000000000/provider",
      { provider: "vipps_checkout", force: true },
    );
    assert.equal(res.status, 404);
    const body = res.body as { ok: boolean; message: string };
    assert.equal(body.ok, false);
  });

  it("uten admin-session → 401 (requireAdmin gating)", async () => {
    // `requireAdmin` har en dev-only auto-login som leter opp admin via
    // ADMIN_USERNAME hvis sesjonen mangler. Vi tvinger production-modus i
    // testen så vi faktisk eksponerer 401-grenen.
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const app = makeApp(null);
      const res = await request(
        app,
        "POST",
        "/api/admin/checkout-migration/fronts/00000000-0000-0000-0000-000000000001/provider",
        { provider: "kustom", force: true },
      );
      assert.equal(res.status, 401);
      const body = res.body as { error?: string };
      assert.match(String(body.error ?? ""), /autorisert/i);
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
    }
  });
});

// ---------------------------------------------------------------------------
// 3) GET /api/admin/checkout-migration/health — summary-tellere
// ---------------------------------------------------------------------------

describe("Task #756 — GET /health summary", { skip: SKIP }, () => {
  // For health-testen lager vi 3 fronter med blandet state og verifiserer
  // bare *delta-bidraget* fra våre test-fronter (DB-en kan inneholde andre
  // fronter fra parallelle suiter eller seedet data).
  let baselineSummary: { total: number; onKustom: number; onVipps: number; crit: number; warn: number } | null = null;

  before(async () => {
    if (SKIP) return;
    const app = makeApp();
    const res = await request(app, "GET", "/api/admin/checkout-migration/health");
    assert.equal(res.status, 200);
    const body = res.body as { summary: typeof baselineSummary };
    baselineSummary = body.summary;
  });

  after(async () => {
    clearProviderCache();
    if (createdProviderIds.length) {
      await db.delete(paymentProviders).where(inArray(paymentProviders.id, createdProviderIds.splice(0)));
    }
    if (createdFrontIds.length) {
      await db.delete(fronts).where(inArray(fronts.id, createdFrontIds.splice(0)));
    }
  });

  it("teller fronter på vipps_checkout, kustom og crit-helse korrekt", async () => {
    assert.ok(baselineSummary, "baseline summary må være lest");
    const stamp = Date.now();

    // Front A: kustom + nylig suksess (innen 24t) → ok-helse, men provider
    // er ikke konfigurert (ingen payment_providers-rad) → activeReady=false
    // → health=crit. Bidrag: onKustom+1, crit+1.
    const aId = await insertFront({
      slug: `t756-h-a-${stamp}`,
      name: "T756 health A",
      checkoutProvider: "kustom",
      checkoutLastSuccessAt: new Date(),
      checkoutLastSuccessProvider: "kustom",
    });

    // Front B: vipps_checkout, ingen suksess registrert. Ingen provider-config
    // → activeReady=false → health=crit. Bidrag: onVipps+1, crit+1.
    const bId = await insertFront({
      slug: `t756-h-b-${stamp}`,
      name: "T756 health B",
      checkoutProvider: "vipps_checkout",
    });

    // Front C: vipps_checkout, vipps konfigurert + nylig suksess → ok.
    // Bidrag: onVipps+1.
    const cId = await insertFront({
      slug: `t756-h-c-${stamp}`,
      name: "T756 health C",
      checkoutProvider: "vipps_checkout",
      checkoutLastSuccessAt: new Date(),
      checkoutLastSuccessProvider: "vipps_checkout",
    });
    await insertProvider(cId, "vipps");

    const app = makeApp();
    const res = await request(app, "GET", "/api/admin/checkout-migration/health");
    assert.equal(res.status, 200);
    const body = res.body as {
      ok: boolean;
      summary: { total: number; onKustom: number; onVipps: number; crit: number; warn: number };
      fronts: Array<{
        id: string;
        provider: string;
        health: "ok" | "warn" | "crit" | "unknown";
        providerReady: boolean;
      }>;
      providers: string[];
    };
    assert.equal(body.ok, true);
    assert.deepEqual(body.providers, ["vipps_checkout", "kustom"]);

    // Delta-tellere mot baseline.
    const delta = {
      total: body.summary.total - baselineSummary!.total,
      onKustom: body.summary.onKustom - baselineSummary!.onKustom,
      onVipps: body.summary.onVipps - baselineSummary!.onVipps,
      crit: body.summary.crit - baselineSummary!.crit,
    };
    assert.equal(delta.total, 3, "tre nye fronter må telles i total");
    assert.equal(delta.onKustom, 1, "én ny front på kustom");
    assert.equal(delta.onVipps, 2, "to nye fronter på vipps_checkout");
    assert.equal(delta.crit, 2, "to nye fronter må være crit (A og B mangler provider-config)");

    // Per-front-rader: A og B er crit, C er ok.
    const a = body.fronts.find((f) => f.id === aId);
    const b = body.fronts.find((f) => f.id === bId);
    const c = body.fronts.find((f) => f.id === cId);
    assert.ok(a && b && c, "alle tre test-fronter må være med i listen");
    assert.equal(a!.provider, "kustom");
    assert.equal(a!.health, "crit");
    assert.equal(a!.providerReady, false);
    assert.equal(b!.provider, "vipps_checkout");
    assert.equal(b!.health, "crit");
    assert.equal(c!.provider, "vipps_checkout");
    assert.equal(c!.health, "ok");
    assert.equal(c!.providerReady, true);
  });
});
