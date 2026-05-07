// Task #504 — Integrasjonstester for hele wizard-flyten under
// `/api/admin/fronts/*`. De rene helperne (isValidHostname,
// expectedRecordsFor, brand-kit-utdrag osv.) er allerede dekket av
// `front-provisioning.test.ts` og `brand-kit-export.test.ts`. Her vil vi
// fange klassen av regresjoner som kun viser seg gjennom rute-rekkefølge,
// request-parsing og storage-merging:
//
//   - Sikre at `GET /api/admin/fronts/dns-records` IKKE shadowes av
//     `GET /api/admin/fronts/:id` (en bug vi allerede har fikset én gang).
//   - Sikre at `patchFrontProvisioning` og `patchFrontWhiteLabel` flettar
//     inn nye felter i jsonb-kolonnene uten å overskrive eksisterende.
//   - Kjøre ende-til-ende-flyt: opprett draft → patch provisioning →
//     verify domain (mocket DNS) → ssl-request → last ned brand-kit ZIP.
//
// `FRONT_TARGET_CNAME`/`FRONT_TARGET_IPS` leses ved modul-import i
// `front-provisioning.ts`. ESM hoister imports før topp-statements, så vi kan
// ikke styre dem via `process.env =` her — istedenfor stoler vi på defaulten
// `fronts.matrixcore.no` og lar dns-mocken returnere den verdien. Det er den
// faktiske produksjons-konfigurasjonen, så det er greit.

import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import dnsPromises from "node:dns/promises";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { fronts } from "@shared/schema";
import { registerFrontsRoutes } from "./fronts";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// ---------------------------------------------------------------------------
// App-fabrikk: minimal Express med `req.session.isAdmin = true` så
// `requireAdmin` slipper oss gjennom.
// ---------------------------------------------------------------------------
function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin",
      role: "superadmin",
      frontId: null,
    };
    next();
  });
  registerFrontsRoutes(app);
  return app;
}

interface RawResponse {
  status: number;
  headers: import("http").IncomingHttpHeaders;
  bodyBuffer: Buffer;
}
interface JsonResponse {
  status: number;
  headers: import("http").IncomingHttpHeaders;
  body: unknown;
}

async function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  const raw = await requestRaw(app, method, path, body);
  const text = raw.bodyBuffer.toString("utf8");
  let parsed: unknown = text;
  try { parsed = JSON.parse(text); } catch { /* keep raw text */ }
  return { status: raw.status, headers: raw.headers, body: parsed };
}

async function requestRaw(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<RawResponse> {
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
        (res: import("http").IncomingMessage) => {
          const chunks: Buffer[] = [];
          res.on("data", (c: Buffer) => chunks.push(c));
          res.on("end", () => {
            server.close();
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              bodyBuffer: Buffer.concat(chunks),
            });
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

// Mini-ZIP-leser (samme teknikk som i brand-kit-export.test.ts) — finner
// fil-navn i en ZIP uten å trekke inn ekstra dependency.
function listZipFiles(buf: Buffer): string[] {
  const names = new Set<string>();
  let i = 0;
  while (i < buf.length - 30) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x03 && buf[i + 3] === 0x04) {
      const nameLen = buf.readUInt16LE(i + 26);
      const extraLen = buf.readUInt16LE(i + 28);
      const name = buf.slice(i + 30, i + 30 + nameLen).toString("utf8");
      names.add(name);
      const compSize = buf.readUInt32LE(i + 18);
      i += 30 + nameLen + extraLen + compSize;
    } else {
      i++;
    }
  }
  return [...names];
}

// ---------------------------------------------------------------------------
// DNS-mock: vi monkey-patcher `dns/promises` i `before`/`after`. Tester setter
// `dnsCnameAnswer` for å styre hva CNAME-oppslaget returnerer; null kaster
// en ENOTFOUND-lik feil (samme oppførsel som dns gir for ukjente domener).
// ---------------------------------------------------------------------------
let dnsCnameAnswer: string[] | null = null;
let dnsA4Answer: string[] | null = null;
const originalResolveCname = dnsPromises.resolveCname;
const originalResolve4 = dnsPromises.resolve4;

describe("Task #504 — fronts wizard ende-til-ende", { skip: SKIP }, () => {
  before(() => {
    (dnsPromises as unknown as { resolveCname: (h: string) => Promise<string[]> }).resolveCname = async () => {
      if (dnsCnameAnswer === null) {
        const err = new Error("ENOTFOUND") as Error & { code?: string };
        err.code = "ENOTFOUND";
        throw err;
      }
      return dnsCnameAnswer;
    };
    (dnsPromises as unknown as { resolve4: (h: string) => Promise<string[]> }).resolve4 = async () => {
      if (dnsA4Answer === null) {
        const err = new Error("ENOTFOUND") as Error & { code?: string };
        err.code = "ENOTFOUND";
        throw err;
      }
      return dnsA4Answer;
    };
  });

  after(() => {
    (dnsPromises as unknown as { resolveCname: typeof originalResolveCname }).resolveCname = originalResolveCname;
    (dnsPromises as unknown as { resolve4: typeof originalResolve4 }).resolve4 = originalResolve4;
  });

  // Felles opprydding: vi noterer alle fronter vi oppretter og sletter dem etter
  // hver test for å holde test-databasen ren.
  const createdFrontIds: string[] = [];
  afterEach(async () => {
    for (const id of createdFrontIds.splice(0)) {
      try { await db.delete(fronts).where(eq(fronts.id, id)); } catch { /* best-effort */ }
    }
    dnsCnameAnswer = null;
    dnsA4Answer = null;
  });

  // -------------------------------------------------------------------------
  // Rute-rekkefølge: `/dns-records` må fanges FØR `/:id`.
  // -------------------------------------------------------------------------
  it("GET /api/admin/fronts/dns-records shadowes ikke av /:id", async () => {
    const app = makeApp();
    const res = await request(app, "GET", "/api/admin/fronts/dns-records?domain=kunde.example.no");
    assert.equal(res.status, 200);
    const body = res.body as { domain: string; expected: Array<{ type: string; host: string; value: string }> };
    assert.equal(body.domain, "kunde.example.no");
    assert.ok(Array.isArray(body.expected) && body.expected.length > 0);
    assert.equal(body.expected[0].type, "CNAME");
    assert.equal(body.expected[0].value, "fronts.matrixcore.no");
    assert.equal(body.expected[0].host, "kunde.example.no");
  });

  it("GET /api/admin/fronts/dns-records: ugyldig domene → 400", async () => {
    const app = makeApp();
    const res = await request(app, "GET", "/api/admin/fronts/dns-records?domain=ugyldig");
    assert.equal(res.status, 400);
  });

  it("GET /api/admin/fronts/dns-records: tilfeldig string der :id ville matchet → fortsatt dns-records-handler", async () => {
    // Hvis `/:id` shadowet `/dns-records` ville vi fått 404 (eller crash) fordi
    // "dns-records" ikke er en gyldig front-id. Vi sjekker at vi ikke får 404,
    // og at meldingen IKKE matcher "Front ikke funnet".
    const app = makeApp();
    const res = await request(app, "GET", "/api/admin/fronts/dns-records");
    // Mangler domain-query → 400 fra dns-records-handleren ("Ugyldig domenenavn").
    assert.equal(res.status, 400);
    const body = res.body as { error?: string };
    assert.notEqual(body.error, "Front ikke funnet", "skal ikke treffe /:id-handleren");
  });

  // -------------------------------------------------------------------------
  // Storage-merging: provisioningProgress og whiteLabelConfig må flette inn
  // nye nøkler uten å rive bort gamle.
  // -------------------------------------------------------------------------
  it("PATCH .../provisioning og .../white-label fletter inn jsonb-kolonner (overskriver ikke)", async () => {
    const app = makeApp();
    const slug = `merge-${Date.now()}`;
    const create = await request(app, "POST", "/api/admin/fronts", {
      slug, name: "Merge-test", isActive: true, isDefault: false,
    });
    assert.equal(create.status, 201);
    const front = create.body as { id: string };
    createdFrontIds.push(front.id);

    // Første provisioning-patch: "company" done.
    const p1 = await request(app, "PATCH", `/api/admin/fronts/${front.id}/provisioning`, {
      steps: { company: { done: true, data: { name: "Akme AS" } } },
    });
    assert.equal(p1.status, 200);
    let prog = (p1.body as { provisioningProgress: Record<string, { done?: boolean; data?: unknown }> }).provisioningProgress;
    assert.equal(prog.company.done, true);
    assert.deepEqual(prog.company.data, { name: "Akme AS" });

    // Andre patch: "domain" done. "company" må fortsatt være der.
    const p2 = await request(app, "PATCH", `/api/admin/fronts/${front.id}/provisioning`, {
      steps: { domain: { done: true } },
    });
    assert.equal(p2.status, 200);
    prog = (p2.body as { provisioningProgress: Record<string, { done?: boolean; data?: unknown }> }).provisioningProgress;
    assert.equal(prog.company.done, true, "tidligere company-steg må overleve patch på et annet steg");
    assert.deepEqual(prog.company.data, { name: "Akme AS" });
    assert.equal(prog.domain.done, true);

    // White-label: første patch setter to felter.
    const w1 = await request(app, "PATCH", `/api/admin/fronts/${front.id}/white-label`, {
      adminPrimaryColor: "#FF0099",
      adminTagline: "Pilot",
    });
    assert.equal(w1.status, 200);
    let wl = (w1.body as { whiteLabelConfig: Record<string, unknown> }).whiteLabelConfig;
    assert.equal(wl.adminPrimaryColor, "#FF0099");
    assert.equal(wl.adminTagline, "Pilot");

    // Andre patch endrer bare tagline → primaryColor må overleve.
    const w2 = await request(app, "PATCH", `/api/admin/fronts/${front.id}/white-label`, {
      adminTagline: "Endret tagline",
    });
    assert.equal(w2.status, 200);
    wl = (w2.body as { whiteLabelConfig: Record<string, unknown> }).whiteLabelConfig;
    assert.equal(wl.adminPrimaryColor, "#FF0099", "tidligere primaryColor må overleve delvis patch");
    assert.equal(wl.adminTagline, "Endret tagline");
  });

  // -------------------------------------------------------------------------
  // Ende-til-ende: opprett → patch → verify (mocket DNS) → ssl-request →
  // last ned brand-kit ZIP. Sjekker at hele kjeden henger sammen.
  // -------------------------------------------------------------------------
  it("ende-til-ende wizard-flyt: create → patch → verify → ssl-request → brand-kit", async () => {
    const app = makeApp();

    // 1) Opprett draft-front.
    const slug = `wiz-${Date.now()}`;
    const create = await request(app, "POST", "/api/admin/fronts", {
      slug, name: "Wizard-test", isActive: true, isDefault: false, primaryColor: "#0099CC",
    });
    assert.equal(create.status, 201);
    const front = create.body as { id: string; slug: string };
    createdFrontIds.push(front.id);

    // 2) Patch et steg via wizarden.
    const patch = await request(app, "PATCH", `/api/admin/fronts/${front.id}/provisioning`, {
      steps: { company: { done: true, data: { name: "Akme AS" } } },
    });
    assert.equal(patch.status, 200);

    // 2b) Provisjonerings-status-endepunktet skal speile patchen.
    const status = await request(app, "GET", `/api/admin/fronts/${front.id}/provisioning`);
    assert.equal(status.status, 200);
    const statusBody = status.body as {
      steps: Array<{ id: string; done: boolean; required: boolean }>;
      completedCount: number; totalCount: number; isComplete: boolean;
    };
    const companyStep = statusBody.steps.find((s) => s.id === "company");
    assert.ok(companyStep, "company-steget må finnes i steps-listen");
    assert.equal(companyStep!.done, true);
    assert.ok(statusBody.completedCount >= 1);
    assert.ok(statusBody.totalCount >= statusBody.completedCount);

    // 3) Verifiser domene — DNS-mocken returnerer riktig CNAME (default-target).
    const domain = `${slug}.example.no`;
    dnsCnameAnswer = ["fronts.matrixcore.no"];
    const verify = await request(app, "POST", `/api/admin/fronts/${front.id}/domain/verify`, {
      domain, kind: "front",
    });
    assert.equal(verify.status, 200);
    const verifyBody = verify.body as { status: string; domain: string; expected: unknown[] };
    assert.equal(verifyBody.status, "verified", `forventet 'verified', fikk: ${JSON.stringify(verifyBody)}`);
    assert.equal(verifyBody.domain, domain);

    // 3b) Domenet skal nå være lagret på fronten.
    const after = await request(app, "GET", `/api/admin/fronts/${front.id}`);
    assert.equal(after.status, 200);
    assert.equal((after.body as { domain: string }).domain, domain);

    // 3c) Hvis CNAME peker mot feil mål, skal vi få "failed" (men vi skal
    // ikke lagre over det forrige verifiserte domenet).
    dnsCnameAnswer = ["et-helt-annet-mål.example.com"];
    const bad = await request(app, "POST", `/api/admin/fronts/${front.id}/domain/verify`, {
      domain: `bad-${slug}.example.no`, kind: "front",
    });
    assert.equal(bad.status, 200);
    assert.equal((bad.body as { status: string }).status, "failed");
    const stillSaved = await request(app, "GET", `/api/admin/fronts/${front.id}`);
    assert.equal((stillSaved.body as { domain: string }).domain, domain, "feilet verify må ikke overskrive lagret domain");

    // 4) SSL-request → status verifying.
    const ssl = await request(app, "POST", `/api/admin/fronts/${front.id}/domain/ssl-request`, {
      domain, kind: "front",
    });
    assert.equal(ssl.status, 200);
    const sslBody = ssl.body as { ok: boolean; sslStatus: string };
    assert.equal(sslBody.ok, true);
    assert.equal(sslBody.sslStatus, "verifying");

    // 4b) Sjekk via GET at sslStatus faktisk ble persistert.
    const sslAfter = await request(app, "GET", `/api/admin/fronts/${front.id}`);
    assert.equal((sslAfter.body as { sslStatus: string }).sslStatus, "verifying");

    // 5) Brand-kit ZIP-eksport.
    const zip = await requestRaw(app, "GET", `/api/admin/fronts/${front.id}/brand-kit`);
    assert.equal(zip.status, 200);
    const ct = String(zip.headers["content-type"] ?? "");
    assert.match(ct, /^application\/zip/);
    assert.ok(zip.bodyBuffer.length > 0, "ZIP må ha innhold");
    // ZIP-magic ("PK\x03\x04").
    assert.equal(zip.bodyBuffer[0], 0x50);
    assert.equal(zip.bodyBuffer[1], 0x4b);
    assert.equal(zip.bodyBuffer[2], 0x03);
    assert.equal(zip.bodyBuffer[3], 0x04);

    const files = listZipFiles(zip.bodyBuffer);
    for (const required of [
      "colors.json",
      "branding.json",
      "README.txt",
      "guidelines.pdf",
    ]) {
      assert.ok(files.includes(required), `forventet "${required}" i ZIP, fant: ${files.join(", ")}`);
    }
  });

  // -------------------------------------------------------------------------
  // Task #709 — POST /api/admin/fronts trigger auto-DNS-provisjonering.
  // I default test-konfig er DNS_PROVIDER ikke satt (= "noop"), så vi sjekker
  // at hooket har kjørt (status="skipped") og at metadata er persistert i
  // provisioningProgress.dns_subdomain — uten å treffe nettverket.
  // -------------------------------------------------------------------------
  it("Task #709 — POST /api/admin/fronts populates dns_subdomain progress (noop)", async () => {
    const app = makeApp();
    const slug = `dns-${Date.now()}`;
    const create = await request(app, "POST", "/api/admin/fronts", {
      slug, name: "DNS-test", isActive: true, isDefault: false,
    });
    assert.equal(create.status, 201);
    const front = create.body as {
      id: string;
      provisioningProgress: Record<string, { done?: boolean; skipped?: boolean; data?: { provider?: string; status?: string; fqdn?: string } }>;
    };
    createdFrontIds.push(front.id);
    const dns = front.provisioningProgress?.dns_subdomain;
    assert.ok(dns, "dns_subdomain-feltet må finnes etter create");
    assert.equal(dns.skipped, true, `forventet skipped=true når DNS_PROVIDER=noop, fikk: ${JSON.stringify(dns)}`);
    assert.equal(dns.data?.provider, "noop");
    assert.equal(dns.data?.status, "skipped");
    assert.equal(dns.data?.fqdn, `${slug}.partner.matrixcore.no`);
  });

  it("Task #709 — GET /api/admin/fronts/dns-provisioner/status rapporterer aktiv konfig", async () => {
    const app = makeApp();
    const res = await request(app, "GET", "/api/admin/fronts/dns-provisioner/status");
    assert.equal(res.status, 200);
    const body = res.body as { provider: string; configured: boolean; sampleFqdn: string };
    assert.ok(["noop", "cloudflare", "vercel"].includes(body.provider));
    assert.equal(typeof body.configured, "boolean");
    assert.match(body.sampleFqdn, /\.partner\.matrixcore\.no$/);
  });

  it("Task #709 — POST /api/admin/fronts/:id/dns-provision idempotent re-run", async () => {
    const app = makeApp();
    const slug = `dns-rerun-${Date.now()}`;
    const create = await request(app, "POST", "/api/admin/fronts", {
      slug, name: "DNS re-run", isActive: true, isDefault: false,
    });
    assert.equal(create.status, 201);
    const front = create.body as { id: string };
    createdFrontIds.push(front.id);

    const rerun = await request(app, "POST", `/api/admin/fronts/${front.id}/dns-provision`, {});
    assert.equal(rerun.status, 200);
    const body = rerun.body as { provider: string; status: string; fqdn: string };
    assert.equal(body.fqdn, `${slug}.partner.matrixcore.no`);
    assert.ok(["created", "exists", "skipped", "failed"].includes(body.status));
  });

  it("Task #709 — POST /api/admin/fronts/:id/dns-provision på ikke-eksisterende → 404", async () => {
    const app = makeApp();
    const res = await request(app, "POST", "/api/admin/fronts/00000000-0000-0000-0000-000000000000/dns-provision", {});
    assert.equal(res.status, 404);
  });

  // -------------------------------------------------------------------------
  // Ekstra robusthet: 404-er skal komme fra /:id-rutene (ikke shadow).
  // -------------------------------------------------------------------------
  it("PATCH .../provisioning på ikke-eksisterende front → 404", async () => {
    const app = makeApp();
    const res = await request(app, "PATCH", "/api/admin/fronts/00000000-0000-0000-0000-000000000000/provisioning", {
      steps: { company: { done: true } },
    });
    assert.equal(res.status, 404);
  });

  // -------------------------------------------------------------------------
  // Task #1035 — DELETE skal trigge DNS-rydding HVIS slettingen lyktes,
  // og IKKE røre DNS-leverandøren hvis fronten ikke kunne slettes
  // (f.eks. default-fronten). Vi mocker dns-provisioner sin fetch så vi
  // ikke treffer ekte API-er, og bekrefter samtidig at noop-providern (som
  // er default i tester) ikke ringer ut uansett.
  // -------------------------------------------------------------------------
  it("Task #1035 — DELETE av en slettbar front trigger DNS-rydding (noop = ingen nettverkskall)", async () => {
    const originalFetch = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push(url);
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;

    try {
      const app = makeApp();
      const slug = `del-${Date.now()}`;
      const create = await request(app, "POST", "/api/admin/fronts", {
        slug, name: "Slett-test", isActive: true, isDefault: false,
      });
      assert.equal(create.status, 201);
      const front = create.body as { id: string };
      // Ikke push på createdFrontIds — vi sletter den her som del av testen.

      const del = await request(app, "DELETE", `/api/admin/fronts/${front.id}`);
      assert.equal(del.status, 200);
      assert.deepEqual(del.body, { ok: true });

      // Fronten skal være borte fra DB.
      const after = await request(app, "GET", `/api/admin/fronts/${front.id}`);
      assert.equal(after.status, 404);

      // Med default-providern (noop) skal vi ALDRI treffe nettverket — verken
      // fra create-hooket eller fra delete-hooket.
      assert.equal(calls.length, 0, `forventet 0 fetch-kall med noop-provider, fikk: ${calls.join(", ")}`);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("Task #1035 — DELETE av default-fronten returnerer 400 og rører IKKE DNS", async () => {
    // Marker en eksisterende front (eller opprett en og promoter til default)
    // og bekreft at DELETE returnerer 400 + ingen DNS-fetch-kall skjer. Vi
    // bruker `setDefaultFront`-endepunktet for atomisk default-bytte slik at
    // testen ikke avhenger av eksisterende DB-state.
    const originalFetch = globalThis.fetch;
    const calls: Array<{ url: string; method: string }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      calls.push({ url, method: init?.method ?? "GET" });
      return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;

    // Husk forrige default for å kunne restaurere etterpå.
    const previousDefault = await db.select().from(fronts).where(eq(fronts.isDefault, true));

    try {
      const app = makeApp();
      const slug = `def-${Date.now()}`;
      const create = await request(app, "POST", "/api/admin/fronts", {
        slug, name: "Default-test", isActive: true, isDefault: false,
      });
      assert.equal(create.status, 201);
      const front = create.body as { id: string };
      createdFrontIds.push(front.id);

      // Promoter til default så DELETE blir nektet.
      const promote = await request(app, "POST", `/api/admin/fronts/${front.id}/set-default`);
      assert.equal(promote.status, 200);

      // Tøm fetch-call-loggen — vi bryr oss bare om hva DELETE gjør.
      calls.length = 0;

      const del = await request(app, "DELETE", `/api/admin/fronts/${front.id}`);
      assert.equal(del.status, 400);
      assert.match(((del.body as { error?: string }).error ?? ""), /default/i);

      // VIKTIG: ingen DNS-fetch-kall skal ha skjedd, ellers ville vi revet
      // ned subdomenet til en aktiv default-front.
      const dnsCalls = calls.filter((c) => /api\.cloudflare\.com|api\.vercel\.com/.test(c.url));
      assert.equal(dnsCalls.length, 0, `forventet 0 DNS-leverandørkall ved nektet DELETE, fikk: ${dnsCalls.map((c) => c.url).join(", ")}`);

      // Fronten må fortsatt eksistere.
      const stillThere = await request(app, "GET", `/api/admin/fronts/${front.id}`);
      assert.equal(stillThere.status, 200);
    } finally {
      globalThis.fetch = originalFetch;
      // Restaurer forrige default så testen ikke etterlater seg state.
      if (previousDefault[0]) {
        await db.update(fronts).set({ isDefault: false });
        await db.update(fronts).set({ isDefault: true }).where(eq(fronts.id, previousDefault[0].id));
      }
    }
  });
});
