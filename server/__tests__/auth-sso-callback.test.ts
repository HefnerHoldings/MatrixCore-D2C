// Task #2696 — Ende-til-ende-tester for SAML ACS-callbacken.
//
// Vi reiser opp en isolert Express-app som registrerer kun
// `/api/auth/sso/callback`-ruten, og POSTer signerte SAMLResponse-er mot
// ACS-endepunktet med en HMAC-signert RelayState. SSO-konfigen og brukerne
// vi tester mot legges inn i DB-en og slettes igjen i `afterEach`.
//
// Pattern speiler `checkout-migration.test.ts`:
//   - `node:test` + `node:assert/strict`
//   - app.listen(0) + http.request
//   - hopper over hele suiten hvis `DATABASE_URL` ikke er satt
//
// Krypto:
//   - Vi genererer en RSA-1024-test-nøkkel + selvsignert sertifikat per
//     suite via node-forge, og signerer SAMLResponse-en med xml-crypto.
//   - RelayState bygges med samme HMAC-format som `signRelayState()` i
//     auth-sso.ts (base64url(payload).base64url(hmac)).

import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHmac, randomBytes } from "node:crypto";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { DOMParser } from "@xmldom/xmldom";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { users } from "@shared/schema";
import { ssoIdpConfigs } from "@shared/schema";
import { registerAuthSsoRoutes } from "../routes/auth-sso";
import { loginLimiter } from "../routes/shared";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// Stabilt SESSION_SECRET så RelayState-HMAC-en stemmer mellom test og rute.
process.env.SESSION_SECRET = process.env.SESSION_SECRET || "test-sso-secret";

// ---------------------------------------------------------------------------
// Krypto-helpers — RSA-nøkkel + selvsignert cert, signering av SAMLResponse
// ---------------------------------------------------------------------------

interface KeyPair {
  privateKeyPem: string;
  certificatePem: string;
}

function generateTestKeyPair(): KeyPair {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const attrs = [{ name: "commonName", value: "task-2696-test" }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  return {
    privateKeyPem: forge.pki.privateKeyToPem(keys.privateKey),
    certificatePem: forge.pki.certificateToPem(cert),
  };
}

interface SamlAssertionInput {
  email: string;
  displayName?: string;
  notBefore?: string;
  notOnOrAfter?: string;
  audience?: string;
}

function buildSamlResponseXml(input: SamlAssertionInput): string {
  const notBefore = input.notBefore ?? new Date(Date.now() - 60_000).toISOString();
  const notOnOrAfter = input.notOnOrAfter ?? new Date(Date.now() + 5 * 60_000).toISOString();
  const respId = "_r" + randomBytes(8).toString("hex");
  const assId = "_a" + randomBytes(8).toString("hex");
  const audienceXml = input.audience
    ? `<saml:AudienceRestriction><saml:Audience>${input.audience}</saml:Audience></saml:AudienceRestriction>`
    : "";
  const nameAttr = input.displayName
    ? `<saml:Attribute Name="name"><saml:AttributeValue>${input.displayName}</saml:AttributeValue></saml:Attribute>`
    : "";
  return (
    `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ` +
    `xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${respId}" ` +
    `Version="2.0" IssueInstant="${new Date().toISOString()}">` +
    `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>` +
    `<saml:Assertion ID="${assId}" Version="2.0" IssueInstant="${new Date().toISOString()}">` +
    `<saml:Issuer>http://idp.task2696.test</saml:Issuer>` +
    `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${input.email}</saml:NameID></saml:Subject>` +
    `<saml:Conditions NotBefore="${notBefore}" NotOnOrAfter="${notOnOrAfter}">${audienceXml}</saml:Conditions>` +
    `<saml:AttributeStatement>` +
    `<saml:Attribute Name="email"><saml:AttributeValue>${input.email}</saml:AttributeValue></saml:Attribute>` +
    nameAttr +
    `</saml:AttributeStatement>` +
    `</saml:Assertion>` +
    `</samlp:Response>`
  );
}

function signSamlResponse(xml: string, kp: KeyPair): string {
  const sig = new SignedXml({
    privateKey: kp.privateKeyPem,
    publicCert: kp.certificatePem,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
  });
  sig.addReference({
    xpath: "//*[local-name(.)='Assertion']",
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/2001/10/xml-exc-c14n#",
    ],
  });
  sig.computeSignature(xml, {
    location: {
      reference: "//*[local-name(.)='Assertion']/*[local-name(.)='Issuer']",
      action: "after",
    },
  });
  return sig.getSignedXml();
}

function base64Encode(xml: string): string {
  return Buffer.from(xml, "utf8").toString("base64");
}

// ---------------------------------------------------------------------------
// RelayState — matcher signRelayState() i auth-sso.ts
// ---------------------------------------------------------------------------

function signRelayState(args: {
  configId: string;
  returnPath: string;
  ip: string | null;
  exp?: number;
}): string {
  const payload = {
    configId: args.configId,
    returnPath: args.returnPath,
    ip: args.ip,
    nonce: randomBytes(12).toString("hex"),
    exp: args.exp ?? Date.now() + 10 * 60_000,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", process.env.SESSION_SECRET!).update(body).digest("base64url");
  return `${body}.${mac}`;
}

// ---------------------------------------------------------------------------
// Test-app m/ stubbet session (regenerate/cookie API)
// ---------------------------------------------------------------------------

interface SessionStub {
  cookie: { maxAge?: number };
  regenerate: (cb: (err: Error | null) => void) => void;
  [key: string]: unknown;
}

interface CapturedSession {
  userId?: string;
  isAdmin?: boolean;
  role?: string;
  cookieMaxAge?: number;
}

function makeApp(): { app: express.Express; captured: CapturedSession } {
  const app = express();
  // Bevisst INGEN `trust proxy` — det trigger ERR_ERL_PERMISSIVE_TRUST_PROXY
  // i loginLimiter. Rutene leser uansett klient-IP via `x-forwarded-for`
  // direkte (clientIp() i auth-sso.ts), så IP-allowlist-testen fungerer.
  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  const captured: CapturedSession = {};
  // loginLimiter er en singleton som teller per IP — under tester går alle
  // requests fra 127.0.0.1 og vi treffer 5/15min-grensen. Vi gir hvert
  // request en unik `req.ip` så rate-limit-key blir distinct og aldri
  // overstiger taket innenfor en testkjøring.
  app.use((req: Request, _res: Response, next: NextFunction) => {
    Object.defineProperty(req, "ip", {
      configurable: true,
      get() {
        return `10.42.${Math.floor(Math.random() * 256)}.${Math.floor(Math.random() * 256)}`;
      },
    });
    next();
  });
  app.use((req: Request, _res: Response, next: NextFunction) => {
    const session: SessionStub = {
      cookie: {},
      regenerate(cb) {
        for (const k of Object.keys(session)) {
          if (k !== "cookie" && k !== "regenerate") delete session[k];
        }
        session.cookie = {};
        // Etter regenerate fanger vi nye verdier ved å sette properties.
        process.nextTick(() => cb(null));
      },
    };
    // Lurer Express til å la oss inspisere session etter at responsen er
    // sendt — vi snapshotter ved hjelp av Proxy.
    const proxied = new Proxy(session, {
      set(t, prop, val) {
        (t as Record<string, unknown>)[prop as string] = val;
        if (prop === "userId") captured.userId = val as string;
        if (prop === "isAdmin") captured.isAdmin = val as boolean;
        if (prop === "role") captured.role = val as string;
        return true;
      },
    });
    (req as Request & { session: SessionStub }).session = proxied;
    next();
  });
  registerAuthSsoRoutes(app);
  return { app, captured };
}

interface RawResponse {
  status: number;
  location: string | null;
  body: string;
}

async function postForm(
  app: express.Express,
  path: string,
  form: Record<string, string>,
  extraHeaders: Record<string, string> = {},
): Promise<RawResponse> {
  const body = new URLSearchParams(form).toString();
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "Content-Length": String(Buffer.byteLength(body)),
            ...extraHeaders,
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              location: (res.headers.location as string) ?? null,
              body: Buffer.concat(chunks).toString("utf8"),
            });
          });
          res.on("error", (err) => {
            server.close();
            reject(err);
          });
        },
      );
      req.on("error", (err) => {
        server.close();
        reject(err);
      });
      req.write(body);
      req.end();
    });
  });
}

function ssoErrorOf(location: string | null): string | null {
  if (!location) return null;
  const idx = location.indexOf("sso_error=");
  if (idx < 0) return null;
  const tail = location.slice(idx + "sso_error=".length);
  const end = tail.indexOf("&");
  return decodeURIComponent(end < 0 ? tail : tail.slice(0, end));
}

// ---------------------------------------------------------------------------
// Felles fixture-state
// ---------------------------------------------------------------------------

const createdConfigIds: string[] = [];
const createdUserEmails: string[] = [];
let kp: KeyPair;

interface ConfigInput {
  domain: string;
  securitySettings?: Record<string, unknown>;
  attributeMapping?: Record<string, string>;
}

async function insertConfig(input: ConfigInput): Promise<string> {
  const [row] = await db
    .insert(ssoIdpConfigs)
    .values({
      tenantId: "tenant-2696-test",
      provider: "saml-generic",
      displayName: "Task #2696 test",
      domain: input.domain,
      ssoUrl: "https://idp.task2696.test/sso",
      certificatePem: kp.certificatePem,
      attributeMapping: input.attributeMapping ?? { email: "email", name: "name" },
      securitySettings: input.securitySettings ?? {},
      isActive: true,
    })
    .returning({ id: ssoIdpConfigs.id });
  createdConfigIds.push(row.id);
  return row.id;
}

async function insertUser(email: string): Promise<string> {
  const [row] = await db
    .insert(users)
    .values({
      username: email,
      email,
      password: "$2a$04$disabled.disabled.disabled.disabled.disabled.disabled.dis",
      role: "admin",
      active: true,
    })
    .returning({ id: users.id });
  createdUserEmails.push(email);
  return row.id;
}

async function cleanup(): Promise<void> {
  if (createdUserEmails.length) {
    await db.delete(users).where(inArray(users.email, createdUserEmails.splice(0)));
  }
  if (createdConfigIds.length) {
    await db
      .delete(ssoIdpConfigs)
      .where(inArray(ssoIdpConfigs.id, createdConfigIds.splice(0)));
  }
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe("Task #2696 — SAML ACS-callback ende-til-ende", { skip: SKIP }, () => {
  before(() => {
    kp = generateTestKeyPair();
  });

  afterEach(async () => {
    await cleanup();
    // loginLimiter er en singleton i shared.ts og deler store på tvers av
    // testene (alle kommer fra 127.0.0.1). Vi nullstiller per kjente nøkkel
    // så vi ikke treffer 429 etter ~5 forsøk i samme suite.
    try {
      await (loginLimiter as unknown as { resetKey: (k: string) => void | Promise<void> })
        .resetKey("");
    } catch {
      /* ignore */
    }
    // Nullstill alle kjente nøkler — under node:test går alle requests via
    // localhost, men IP-en kan komme som 127.0.0.1, ::1, ::ffff:127.0.0.1,
    // eller (når tests setter x-forwarded-for) den header-verdien hvis et
    // framtidig ipKeyGenerator-bytte begynner å hedre den.
    const keys = [
      "127.0.0.1",
      "::ffff:127.0.0.1",
      "::1",
      "203.0.113.42",
    ];
    for (const k of keys) {
      try {
        await (loginLimiter as unknown as { resetKey: (k: string) => void | Promise<void> })
          .resetKey(k);
      } catch {
        /* ignore */
      }
    }
  });

  it("gyldig signert SAMLResponse → setter session og redirecter til returnPath", async () => {
    const cfgId = await insertConfig({ domain: "task2696.test" });
    const email = "happy-user@task2696.test";
    const userId = await insertUser(email);
    const xml = signSamlResponse(buildSamlResponseXml({ email, displayName: "Happy User" }), kp);
    const relay = signRelayState({ configId: cfgId, returnPath: "/admin/dashbord", ip: null });
    const { app, captured } = makeApp();
    const res = await postForm(app, "/api/auth/sso/callback", {
      SAMLResponse: base64Encode(xml),
      RelayState: relay,
    });
    assert.equal(res.status, 302, "skal redirecte etter vellykket SSO");
    assert.equal(res.location, "/admin/dashbord");
    assert.equal(captured.userId, userId, "session.userId må peke på SSO-brukeren");
    assert.equal(captured.isAdmin, true);
  });

  it("ugyldig signatur (tukling med XML) → sso_error=signature_invalid", async () => {
    const cfgId = await insertConfig({ domain: "task2696.test" });
    await insertUser("tamper@task2696.test");
    const xml = signSamlResponse(buildSamlResponseXml({ email: "tamper@task2696.test" }), kp);
    // Endre Issuer-teksten ETTER signering → digest matcher ikke.
    const tampered = xml.replace("http://idp.task2696.test", "http://attacker.example");
    const relay = signRelayState({ configId: cfgId, returnPath: "/admin", ip: null });
    const { app, captured } = makeApp();
    const res = await postForm(app, "/api/auth/sso/callback", {
      SAMLResponse: base64Encode(tampered),
      RelayState: relay,
    });
    assert.equal(res.status, 302);
    assert.equal(ssoErrorOf(res.location), "signature_invalid");
    assert.equal(captured.userId, undefined, "ingen session skal settes");
  });

  it("utløpt assertion (NotOnOrAfter i fortiden) → sso_error=expired", async () => {
    const cfgId = await insertConfig({ domain: "task2696.test" });
    await insertUser("expired@task2696.test");
    const xml = signSamlResponse(
      buildSamlResponseXml({
        email: "expired@task2696.test",
        // Utløpt mer enn skew (5 min) tilbake i tid.
        notBefore: new Date(Date.now() - 60 * 60_000).toISOString(),
        notOnOrAfter: new Date(Date.now() - 30 * 60_000).toISOString(),
      }),
      kp,
    );
    const relay = signRelayState({ configId: cfgId, returnPath: "/admin", ip: null });
    const { app, captured } = makeApp();
    const res = await postForm(app, "/api/auth/sso/callback", {
      SAMLResponse: base64Encode(xml),
      RelayState: relay,
    });
    assert.equal(res.status, 302);
    assert.equal(ssoErrorOf(res.location), "expired");
    assert.equal(captured.userId, undefined);
  });

  it("e-postdomene matcher ikke cfg.domain → sso_error=domain_mismatch", async () => {
    // Configen er for task2696.test, men IdP returnerer en bruker fra et
    // helt annet domene — vi MÅ avvise selv om signaturen er gyldig.
    const cfgId = await insertConfig({ domain: "task2696.test" });
    const xml = signSamlResponse(
      buildSamlResponseXml({ email: "evil@other-tenant.test" }),
      kp,
    );
    const relay = signRelayState({ configId: cfgId, returnPath: "/admin", ip: null });
    const { app, captured } = makeApp();
    const res = await postForm(app, "/api/auth/sso/callback", {
      SAMLResponse: base64Encode(xml),
      RelayState: relay,
    });
    assert.equal(res.status, 302);
    assert.equal(ssoErrorOf(res.location), "domain_mismatch");
    assert.equal(captured.userId, undefined);
  });

  it("klient-IP utenfor allowlist → sso_error=ip_not_allowed", async () => {
    const cfgId = await insertConfig({
      domain: "task2696.test",
      securitySettings: { ipAllowlist: ["10.99.99.99"] },
    });
    await insertUser("iptest@task2696.test");
    const xml = signSamlResponse(
      buildSamlResponseXml({ email: "iptest@task2696.test" }),
      kp,
    );
    const relay = signRelayState({ configId: cfgId, returnPath: "/admin", ip: null });
    const { app, captured } = makeApp();
    const res = await postForm(
      app,
      "/api/auth/sso/callback",
      { SAMLResponse: base64Encode(xml), RelayState: relay },
      { "x-forwarded-for": "203.0.113.42" },
    );
    assert.equal(res.status, 302);
    assert.equal(ssoErrorOf(res.location), "ip_not_allowed");
    assert.equal(captured.userId, undefined);
  });

  it("autoProvision=false + ukjent bruker → sso_error=unknown_user", async () => {
    const cfgId = await insertConfig({
      domain: "task2696.test",
      securitySettings: { autoProvision: false },
    });
    // Vi oppretter med vilje INGEN bruker — JIT skal være av.
    const xml = signSamlResponse(
      buildSamlResponseXml({ email: "ghost-user@task2696.test" }),
      kp,
    );
    const relay = signRelayState({ configId: cfgId, returnPath: "/admin", ip: null });
    const { app, captured } = makeApp();
    const res = await postForm(app, "/api/auth/sso/callback", {
      SAMLResponse: base64Encode(xml),
      RelayState: relay,
    });
    assert.equal(res.status, 302);
    assert.equal(ssoErrorOf(res.location), "unknown_user");
    assert.equal(captured.userId, undefined);
    // Forsikre oss om at brukeren faktisk ikke ble auto-provisjonert.
    const found = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, "ghost-user@task2696.test"));
    assert.equal(found.length, 0, "ingen bruker skal være opprettet når autoProvision=false");
  });

  it("RelayState tukling (én bit endret i MAC) → sso_error=invalid_relay", async () => {
    const cfgId = await insertConfig({ domain: "task2696.test" });
    await insertUser("relay@task2696.test");
    const xml = signSamlResponse(
      buildSamlResponseXml({ email: "relay@task2696.test" }),
      kp,
    );
    const relay = signRelayState({ configId: cfgId, returnPath: "/admin", ip: null });
    // Endre siste tegn i MAC-delen.
    const lastChar = relay[relay.length - 1];
    const flipped = lastChar === "A" ? "B" : "A";
    const tampered = relay.slice(0, -1) + flipped;
    const { app, captured } = makeApp();
    const res = await postForm(app, "/api/auth/sso/callback", {
      SAMLResponse: base64Encode(xml),
      RelayState: tampered,
    });
    assert.equal(res.status, 302);
    assert.equal(ssoErrorOf(res.location), "invalid_relay");
    assert.equal(captured.userId, undefined, "callback må aldri sette session uten gyldig RelayState");
  });
});
