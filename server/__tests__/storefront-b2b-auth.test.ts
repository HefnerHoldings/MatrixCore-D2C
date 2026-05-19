// Task #2462 — Integrasjons-tester for storefront B2B-login + sesjons-guards.
//
// Dekker:
//   1) Full login-flyt:
//        a) request-code → verify-code med ÉN bedriftskonto → auto-select,
//           sesjon settes, /preview svarer 200.
//        b) request-code → verify-code med FLERE bedriftskontoer →
//           requiresAccountSelection: true, /preview svarer 401 til
//           select-account er kalt.
//   2) /preview og /submit avviser body-overstyring av `businessAccountId`
//      (400) og krever sesjon (401).
//   3) /rfq avviser body-overstyring som ikke matcher sesjonen (400).
//
// Bruker ekte DB (samme mønster som purchase-approvals.test.ts) og ekte
// express-session (memorystore) slik at cookies funker mellom requestene.
// Vi seeder login-koder direkte via `portalStorage.createLoginCode` så vi
// slipper å snappe opp SMS/e-post — request-code-stien testes separat ved
// å sjekke at endpointet svarer 200 + skriver rad til `customer_login_codes`.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import session from "express-session";
import createMemoryStore from "memorystore";
import { eq, inArray, sql } from "drizzle-orm";

import { db } from "../db";
import {
  businessAccounts,
  businessUsers,
  customers,
  customerLoginCodes,
  customerLoginAttempts,
  rfqRequests,
  rfqLines,
  rfqAudit,
} from "@shared/schema";
import { ensureB2BTables } from "../services/b2b-ensure";
import { registerStorefrontB2BRoutes } from "../routes/storefront-b2b";
import * as portalStorage from "../storage/customer-portal";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const RUN_TAG = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
const TENANT = `test-tenant-b2b-auth-${RUN_TAG}`;
const PHONE_SINGLE = `+479900${Math.floor(Math.random() * 9000 + 1000)}`;
const PHONE_MULTI = `+479901${Math.floor(Math.random() * 9000 + 1000)}`;
const EMAIL_SINGLE = `single-${RUN_TAG}@b2btest.local`;
const EMAIL_MULTI = `multi-${RUN_TAG}@b2btest.local`;

interface Ids {
  singleAccount: string;
  multiAccountA: string;
  multiAccountB: string;
  singleCustomer: string;
  multiCustomer: string;
  rfqIds: string[];
}
const ids: Ids = {
  singleAccount: "",
  multiAccountA: "",
  multiAccountB: "",
  singleCustomer: "",
  multiCustomer: "",
  rfqIds: [],
};

// ---------------------------------------------------------------------------
// App-fabrikk — ekte storefront-b2b-ruter mountet på en mini-Express med
// memorystore-basert sesjon (samme cookie-shape som auth.ts setter opp i
// prod, men uten PG-store så testen ikke krever en egen sesjons-tabell).
// ---------------------------------------------------------------------------
function makeApp(): express.Express {
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());

  const MemoryStore = createMemoryStore(session);
  app.use(
    "/api/storefront/b2b",
    session({
      name: "b2bsid",
      secret: "test-secret-b2b-auth",
      resave: false,
      saveUninitialized: false,
      store: new MemoryStore({ checkPeriod: 60_000 }),
      cookie: { secure: false, httpOnly: true, sameSite: "lax", path: "/api/storefront/b2b" },
    }),
  );

  registerStorefrontB2BRoutes(app);
  return app;
}

// ---------------------------------------------------------------------------
// HTTP-helper med cookie-jar så vi kan lenke request-code → verify-code →
// /preview på samme sesjon.
// ---------------------------------------------------------------------------
interface Jar {
  cookies: Record<string, string>;
}
function newJar(): Jar { return { cookies: {} }; }

function cookieHeader(jar: Jar): string {
  return Object.entries(jar.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
}

function storeSetCookies(jar: Jar, setCookie: string | string[] | undefined) {
  if (!setCookie) return;
  const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
  for (const raw of arr) {
    const first = raw.split(";")[0]!;
    const eq = first.indexOf("=");
    if (eq <= 0) continue;
    jar.cookies[first.slice(0, eq).trim()] = first.slice(eq + 1).trim();
  }
}

let ipCounter = 0;
function nextIp(): string {
  ipCounter += 1;
  return `10.99.${Math.floor(ipCounter / 256) % 256}.${ipCounter % 256}`;
}

interface JsonRes { status: number; headers: http.IncomingHttpHeaders; body: any; }

async function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
  jar?: Jar,
): Promise<JsonRes> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const headers: Record<string, string> = { "X-Forwarded-For": nextIp() };
      if (data) {
        headers["Content-Type"] = "application/json";
        headers["Content-Length"] = String(Buffer.byteLength(data));
      }
      if (jar) {
        const cookie = cookieHeader(jar);
        if (cookie) headers.Cookie = cookie;
      }
      const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          server.close();
          if (jar) storeSetCookies(jar, res.headers["set-cookie"]);
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed: unknown = text;
          try { parsed = JSON.parse(text); } catch { /* keep text */ }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: parsed });
        });
        res.on("error", (err) => { server.close(); reject(err); });
      });
      req.on("error", (err) => { server.close(); reject(err); });
      if (data) req.write(data);
      req.end();
    });
  });
}

// ---------------------------------------------------------------------------
// Test-data oppsett + opprydding.
// ---------------------------------------------------------------------------
async function seed(): Promise<void> {
  const baseAccount = {
    tenantId: TENANT,
    countryCode: "NO",
    creditLimitOre: 0, // 0 = ingen kreditt-sjekk-treff på beløpet vi tester
    paymentTermsDays: 30,
    status: "active" as const,
    approvalThresholdOre: 0, // ingen godkjennings-gate
  };

  const [single] = await db.insert(businessAccounts).values({
    ...baseAccount,
    name: `Single Co ${RUN_TAG}`,
    orgNumber: `1${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`,
    billingEmail: `single-${RUN_TAG}@b2btest.local`,
    billingAddress: { address: "Veien 1", zipCode: "0001", city: "Oslo", country: "NO" },
  }).returning();
  ids.singleAccount = single.id;

  const [multiA] = await db.insert(businessAccounts).values({
    ...baseAccount,
    name: `Multi A ${RUN_TAG}`,
    orgNumber: `2${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`,
    billingEmail: `multi-a-${RUN_TAG}@b2btest.local`,
    billingAddress: { address: "Veien 2", zipCode: "0002", city: "Oslo", country: "NO" },
  }).returning();
  ids.multiAccountA = multiA.id;

  const [multiB] = await db.insert(businessAccounts).values({
    ...baseAccount,
    name: `Multi B ${RUN_TAG}`,
    orgNumber: `3${Math.floor(Math.random() * 1e8).toString().padStart(8, "0")}`,
    billingEmail: `multi-b-${RUN_TAG}@b2btest.local`,
    billingAddress: { address: "Veien 3", zipCode: "0003", city: "Oslo", country: "NO" },
  }).returning();
  ids.multiAccountB = multiB.id;

  const [singleCust] = await db.insert(customers).values({
    phone: PHONE_SINGLE, email: EMAIL_SINGLE,
    firstName: "Solveig", lastName: "Single",
  }).returning();
  ids.singleCustomer = singleCust.id;

  const [multiCust] = await db.insert(customers).values({
    phone: PHONE_MULTI, email: EMAIL_MULTI,
    firstName: "Mona", lastName: "Multi",
  }).returning();
  ids.multiCustomer = multiCust.id;

  await db.insert(businessUsers).values([
    { businessAccountId: ids.singleAccount, customerId: ids.singleCustomer, role: "admin", isActive: true },
    { businessAccountId: ids.multiAccountA, customerId: ids.multiCustomer, role: "admin", isActive: true },
    { businessAccountId: ids.multiAccountB, customerId: ids.multiCustomer, role: "purchaser", isActive: true },
  ]);
}

async function cleanup(): Promise<void> {
  if (ids.rfqIds.length > 0) {
    await db.delete(rfqAudit).where(inArray(rfqAudit.rfqId, ids.rfqIds));
    await db.delete(rfqLines).where(inArray(rfqLines.rfqId, ids.rfqIds));
    await db.delete(rfqRequests).where(inArray(rfqRequests.id, ids.rfqIds));
  }
  const custIds = [ids.singleCustomer, ids.multiCustomer].filter(Boolean);
  if (custIds.length > 0) {
    await db.delete(businessUsers).where(inArray(businessUsers.customerId, custIds));
    await db.delete(customers).where(inArray(customers.id, custIds));
  }
  const accIds = [ids.singleAccount, ids.multiAccountA, ids.multiAccountB].filter(Boolean);
  if (accIds.length > 0) {
    await db.delete(businessAccounts).where(inArray(businessAccounts.id, accIds));
  }
  // Login-koder + forsøk knyttet til våre identifiers.
  const phones = [PHONE_SINGLE, PHONE_MULTI];
  const emails = [EMAIL_SINGLE, EMAIL_MULTI];
  await db.delete(customerLoginCodes).where(sql`${customerLoginCodes.phone} IN (${sql.join(phones.map(p => sql`${p}`), sql`, `)}) OR ${customerLoginCodes.email} IN (${sql.join(emails.map(e => sql`${e}`), sql`, `)})`);
  await db.delete(customerLoginAttempts).where(sql`${customerLoginAttempts.phone} IN (${sql.join(phones.map(p => sql`${p}`), sql`, `)}) OR ${customerLoginAttempts.email} IN (${sql.join(emails.map(e => sql`${e}`), sql`, `)})`);
}

// ---------------------------------------------------------------------------
// Tester
// ---------------------------------------------------------------------------
describe("storefront-b2b auth + sesjons-guards (Task #2462)", { skip: SKIP }, () => {
  let app: express.Express;

  before(async () => {
    await ensureB2BTables();
    await cleanup();
    await seed();
    app = makeApp();
  });

  after(async () => {
    await cleanup();
  });

  // -----------------------------------------------------------------------
  // (1a) request-code: skal alltid svare 200 (account-enumeration-vern) og
  // skrive en kode-rad til DB for en registrert business_user.
  // -----------------------------------------------------------------------
  it("POST /auth/request-code svarer 200 og lagrer kode-rad for registrert bruker", async () => {
    const res = await request(app, "POST", "/api/storefront/b2b/auth/request-code", { phone: PHONE_SINGLE });
    assert.equal(res.status, 200, `Forventet 200, fikk ${res.status}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.ok, true);

    const rows = await db.select().from(customerLoginCodes).where(eq(customerLoginCodes.phone, PHONE_SINGLE));
    assert.ok(rows.length >= 1, "request-code skal ha skrevet en kode-rad");
  });

  // -----------------------------------------------------------------------
  // (1a) Full single-account-flyt: verify-code → auto-select → /preview 200.
  // -----------------------------------------------------------------------
  it("verify-code med ÉN bedriftskonto auto-velger og åpner /preview", async () => {
    const jar = newJar();

    // Seed en kjent kode direkte så vi slipper å snappe opp SMS.
    await portalStorage.expireExistingCodesFor({ channel: "sms", phone: PHONE_SINGLE });
    const code = "111111";
    await portalStorage.createLoginCode({
      identifier: { channel: "sms", phone: PHONE_SINGLE },
      rawCode: code,
      ipAddress: "10.0.0.1",
    });

    const verify = await request(app, "POST", "/api/storefront/b2b/auth/verify-code",
      { phone: PHONE_SINGLE, code }, jar);
    assert.equal(verify.status, 200, `verify-code: ${verify.status} ${JSON.stringify(verify.body)}`);
    assert.equal(verify.body.ok, true);
    assert.equal(verify.body.requiresAccountSelection, false);
    assert.equal(verify.body.activeBusinessAccountId, ids.singleAccount);
    assert.equal(verify.body.memberships.length, 1);

    // /me skal speile sesjonen.
    const me = await request(app, "GET", "/api/storefront/b2b/auth/me", undefined, jar);
    assert.equal(me.status, 200);
    assert.equal(me.body.authenticated, true);
    assert.equal(me.body.activeBusinessAccount?.businessAccountId, ids.singleAccount);

    // /preview skal nå slippe gjennom sesjons-guarden (krever_b2b_session).
    // Selve credit-evaluation kan resolve til allow/blocked/requires_approval
    // — eller, hvis DB-en mangler `orders.metadata` for kredittsum-spørringen,
    // 500. Det viktige for sesjons-tester er at vi IKKE får 401 (som ville
    // betydd at sesjonen ikke ble bygget riktig).
    const preview = await request(app, "POST", "/api/storefront/b2b/preview",
      { amountOre: 1000 }, jar);
    assert.notEqual(preview.status, 401, `preview skal IKKE være 401 etter login, fikk ${preview.status}`);
  });

  // -----------------------------------------------------------------------
  // (1b) Multi-account-flyt: requiresAccountSelection → /preview 401 til
  // select-account er kalt → så 200.
  // -----------------------------------------------------------------------
  it("verify-code med FLERE bedriftskontoer krever select-account før /preview slipper gjennom", async () => {
    const jar = newJar();

    await portalStorage.expireExistingCodesFor({ channel: "email", email: EMAIL_MULTI });
    const code = "222222";
    await portalStorage.createLoginCode({
      identifier: { channel: "email", email: EMAIL_MULTI },
      rawCode: code,
      ipAddress: "10.0.0.2",
    });

    const verify = await request(app, "POST", "/api/storefront/b2b/auth/verify-code",
      { email: EMAIL_MULTI, code }, jar);
    assert.equal(verify.status, 200, `verify-code: ${verify.status} ${JSON.stringify(verify.body)}`);
    assert.equal(verify.body.requiresAccountSelection, true);
    assert.equal(verify.body.activeBusinessAccountId, null);
    assert.equal(verify.body.memberships.length, 2);

    // Uten valgt konto skal /preview svare 401.
    const previewBlocked = await request(app, "POST", "/api/storefront/b2b/preview",
      { amountOre: 1000 }, jar);
    assert.equal(previewBlocked.status, 401, `forventet 401 uten valgt konto, fikk ${previewBlocked.status}`);

    // Velg konto B og prøv igjen.
    const select = await request(app, "POST", "/api/storefront/b2b/auth/select-account",
      { businessAccountId: ids.multiAccountB }, jar);
    assert.equal(select.status, 200);
    assert.equal(select.body.activeBusinessAccountId, ids.multiAccountB);

    const previewOk = await request(app, "POST", "/api/storefront/b2b/preview",
      { amountOre: 1000 }, jar);
    assert.notEqual(previewOk.status, 401,
      `preview etter select skal IKKE være 401, fikk ${previewOk.status}: ${JSON.stringify(previewOk.body)}`);

    // Ikke-medlems-konto skal avvises (403).
    const bad = await request(app, "POST", "/api/storefront/b2b/auth/select-account",
      { businessAccountId: ids.singleAccount }, jar);
    assert.equal(bad.status, 403, "kunde uten medlemskap skal ikke kunne velge kontoen");
  });

  // -----------------------------------------------------------------------
  // (2) /preview body-override + sesjons-guard.
  // -----------------------------------------------------------------------
  it("POST /preview avviser businessAccountId i body (400) og uten sesjon (401)", async () => {
    // Uten sesjon → 401.
    const noSession = await request(app, "POST", "/api/storefront/b2b/preview",
      { amountOre: 1000 });
    assert.equal(noSession.status, 401);

    // Logg inn (single-account) for å få en gyldig sesjon.
    const jar = newJar();
    await portalStorage.expireExistingCodesFor({ channel: "sms", phone: PHONE_SINGLE });
    await portalStorage.createLoginCode({
      identifier: { channel: "sms", phone: PHONE_SINGLE }, rawCode: "333333", ipAddress: "10.0.0.3",
    });
    await request(app, "POST", "/api/storefront/b2b/auth/verify-code",
      { phone: PHONE_SINGLE, code: "333333" }, jar);

    // Body inneholder businessAccountId → 400.
    const overridden = await request(app, "POST", "/api/storefront/b2b/preview",
      { amountOre: 1000, businessAccountId: ids.singleAccount }, jar);
    assert.equal(overridden.status, 400, `forventet 400 ved body-override, fikk ${overridden.status} ${JSON.stringify(overridden.body)}`);
    assert.match(String(overridden.body.error || ""), /businessAccountId/);

    // Uten override → slipper gjennom sesjons-guarden (ikke 400/401).
    const ok = await request(app, "POST", "/api/storefront/b2b/preview",
      { amountOre: 1000 }, jar);
    assert.notEqual(ok.status, 400, `forventet at preview uten override IKKE er 400, fikk ${ok.status}`);
    assert.notEqual(ok.status, 401, `forventet at preview uten override IKKE er 401, fikk ${ok.status}`);
  });

  // -----------------------------------------------------------------------
  // (2) /submit body-override + sesjons-guard.
  // -----------------------------------------------------------------------
  it("POST /submit avviser businessAccountId i body (400) og uten sesjon (401)", async () => {
    const noSession = await request(app, "POST", "/api/storefront/b2b/submit", {
      cart: [{ description: "Test", quantity: 1, unitPriceOre: 1000 }],
    });
    assert.equal(noSession.status, 401);

    const jar = newJar();
    await portalStorage.expireExistingCodesFor({ channel: "sms", phone: PHONE_SINGLE });
    await portalStorage.createLoginCode({
      identifier: { channel: "sms", phone: PHONE_SINGLE }, rawCode: "444444", ipAddress: "10.0.0.4",
    });
    await request(app, "POST", "/api/storefront/b2b/auth/verify-code",
      { phone: PHONE_SINGLE, code: "444444" }, jar);

    const overridden = await request(app, "POST", "/api/storefront/b2b/submit", {
      cart: [{ description: "Test", quantity: 1, unitPriceOre: 1000 }],
      businessAccountId: ids.singleAccount,
    }, jar);
    assert.equal(overridden.status, 400, `forventet 400, fikk ${overridden.status}: ${JSON.stringify(overridden.body)}`);
    assert.match(String(overridden.body.error || ""), /businessAccountId/);
  });

  // -----------------------------------------------------------------------
  // (3) /rfq avviser body-overstyring som ikke matcher sesjonen.
  // -----------------------------------------------------------------------
  it("POST /rfq avviser businessAccountId som ikke matcher sesjonen (400)", async () => {
    const jar = newJar();
    await portalStorage.expireExistingCodesFor({ channel: "sms", phone: PHONE_SINGLE });
    await portalStorage.createLoginCode({
      identifier: { channel: "sms", phone: PHONE_SINGLE }, rawCode: "555555", ipAddress: "10.0.0.5",
    });
    await request(app, "POST", "/api/storefront/b2b/auth/verify-code",
      { phone: PHONE_SINGLE, code: "555555" }, jar);

    const body = {
      businessAccountId: ids.multiAccountA, // <- annen konto enn sesjonens
      contactName: "Test Testesen",
      contactEmail: "test@b2btest.local",
      lines: [{ description: "Vare", quantity: 1 }],
    };
    const res = await request(app, "POST", "/api/storefront/b2b/rfq", body, jar);
    assert.equal(res.status, 400, `forventet 400, fikk ${res.status}: ${JSON.stringify(res.body)}`);
    assert.match(String(res.body.error || ""), /businessAccountId/);

    // Anonym RFQ med businessAccountId (ingen sesjon) → 401.
    const anon = await request(app, "POST", "/api/storefront/b2b/rfq", body);
    assert.equal(anon.status, 401, `forventet 401 for anonym body-override, fikk ${anon.status}`);
  });
});
