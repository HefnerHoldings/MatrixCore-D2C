// Task #737 — Test-dekning for at lager-til-front-koblingen ikke kan brytes.
//
// Backend-endringene i Task #727 (POST/PATCH `/api/admin/warehouses` med
// `frontId`-validering, og wizard-stiens warehouse-create FØR finalize) har
// ingen automatiske tester. Denne suiten verifiserer kjernekontrakten:
//
//   1) POST /api/admin/warehouses
//        - ugyldig frontId         → 400 (IKKE 500)
//        - tom streng frontId      → lagres som null
//        - frontId utelatt / null  → lagres som null
//        - gyldig frontId          → 201 og persisteres
//   2) PATCH /api/admin/warehouses/:id
//        - ugyldig frontId         → 400 (IKKE 500)
//        - tom streng frontId      → null (frigjør koblingen)
//        - gyldig frontId          → bytte til en eksisterende front
//   3) Sletting av en front nullstiller koblede lager via ON DELETE SET NULL
//      (definert i shared/schema/inventory-ext.ts).
//   4) Wizard-finalize avbryter når warehouse-create-en feiler (typisk UNIQUE
//      conflict på `code`). Vi verifiserer kontrakten wizarden lener seg på:
//      POST /api/admin/warehouses med duplikat code → ikke-2xx response, slik
//      at klientens `if (!r.ok) return` faktisk fanger feilen og hopper over
//      finalize-kallet.
//
// Krever DATABASE_URL (samme mønster som de andre integration-testene).

import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { eq, inArray } from "drizzle-orm";

import { db } from "../db";
import { fronts } from "@shared/schema/fronts";
import { warehouses } from "@shared/schema/inventory-ext";
import { ensureInventoryExtTables } from "../services/inventory-ext-ensure";
import { registerInventoryV2Routes } from "./inventory-v2";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

// Super-admin app (frontId=null i sesjonen) — partner-admin-scope er allerede
// dekket av inventory-v2-frontscope-authz.test.ts. Her vil vi kun verifisere
// frontId-valideringen, ikke scope-håndhevelsen.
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
  registerInventoryV2Routes(app);
  return app;
}

async function call(
  app: express.Express,
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body !== undefined ? JSON.stringify(body) : "";
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (data) headers["Content-Length"] = String(Buffer.byteLength(data));
      const req = http.request(
        { host: "127.0.0.1", port, path, method, headers },
        (res: import("http").IncomingMessage) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try { resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null }); }
            catch { resolve({ status: res.statusCode ?? 0, body: buf }); }
          });
        },
      );
      if (data) req.write(data);
      req.end();
    });
  });
}

describe("Task #737 — warehouse ↔ front-kobling kontrakt", { skip: SKIP }, () => {
  const app = makeApp();
  const tag = `t737-${Date.now()}`;

  let frontA = "";
  let frontB = "";
  // Vi rydder opp warehouses opprettet i hver test for å holde DB-en ren og
  // unngå kollisjoner mellom test-runs på `code` (som er UNIQUE).
  const createdWarehouseIds: string[] = [];

  before(async () => {
    await ensureInventoryExtTables();
    const [a] = await db.insert(fronts).values({
      slug: `${tag}-a`, name: `Front A ${tag}`,
    }).returning();
    const [b] = await db.insert(fronts).values({
      slug: `${tag}-b`, name: `Front B ${tag}`,
    }).returning();
    frontA = a.id;
    frontB = b.id;
  });

  afterEach(async () => {
    if (createdWarehouseIds.length) {
      await db.delete(warehouses).where(inArray(warehouses.id, createdWarehouseIds.splice(0)));
    }
  });

  after(async () => {
    // Alle warehouses i denne suiten har enten frontA, frontB eller null. Vi
    // sletter alle warehouses med vår tag-prefiks i `code` for sikkerhets
    // skyld (i tilfelle en test feilet midt i og hoppet over afterEach).
    try {
      await db.delete(warehouses).where(eq(warehouses.code, `${tag}-WH`)); // best-effort
    } catch { /* best-effort */ }
    try {
      if (frontA) await db.delete(fronts).where(eq(fronts.id, frontA));
      if (frontB) await db.delete(fronts).where(eq(fronts.id, frontB));
    } catch { /* best-effort */ }
  });

  // -------------------------------------------------------------------------
  // POST /api/admin/warehouses — frontId-validering
  // -------------------------------------------------------------------------

  it("POST: ugyldig frontId (UUID som ikke finnes) → 400, ikke 500", async () => {
    const r = await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-INV`, name: "Invalid front",
      frontId: "00000000-0000-0000-0000-000000000000",
    });
    assert.equal(r.status, 400, `forventet 400 for ukjent frontId, fikk ${r.status}`);
    const body = r.body as { error?: string; details?: Array<{ path?: unknown[]; message?: string }> };
    assert.equal(body.error, "Ugyldig input");
    assert.ok(Array.isArray(body.details));
    const issue = body.details!.find((d) => Array.isArray(d.path) && d.path[0] === "frontId");
    assert.ok(issue, "feilmeldingen skal nevne frontId-feltet");
  });

  it("POST: tom streng frontId behandles som null", async () => {
    const r = await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-EMPTY`, name: "Empty front",
      frontId: "",
    });
    assert.equal(r.status, 201, `forventet 201, fikk ${r.status} body=${JSON.stringify(r.body)}`);
    const created = r.body as { id: string; frontId: string | null };
    createdWarehouseIds.push(created.id);
    assert.equal(created.frontId, null, "tom streng skal lagres som null");
  });

  it("POST: utelatt frontId → null", async () => {
    const r = await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-OMIT`, name: "Omit front",
    });
    assert.equal(r.status, 201);
    const created = r.body as { id: string; frontId: string | null };
    createdWarehouseIds.push(created.id);
    assert.equal(created.frontId, null);
  });

  it("POST: eksplisitt null frontId → null", async () => {
    const r = await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-NULL`, name: "Null front", frontId: null,
    });
    assert.equal(r.status, 201);
    const created = r.body as { id: string; frontId: string | null };
    createdWarehouseIds.push(created.id);
    assert.equal(created.frontId, null);
  });

  it("POST: gyldig frontId persisteres", async () => {
    const r = await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-OK`, name: "Valid front", frontId: frontA,
    });
    assert.equal(r.status, 201);
    const created = r.body as { id: string; frontId: string | null };
    createdWarehouseIds.push(created.id);
    assert.equal(created.frontId, frontA);
    // Verifiser i DB også, ikke bare i response.
    const [row] = await db.select().from(warehouses).where(eq(warehouses.id, created.id));
    assert.equal(row.frontId, frontA);
  });

  // -------------------------------------------------------------------------
  // PATCH /api/admin/warehouses/:id — frontId-validering
  // -------------------------------------------------------------------------

  it("PATCH: ugyldig frontId → 400 (ikke 500) og DB ikke endret", async () => {
    const created = (await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-PATCH-INV`, name: "Patch invalid", frontId: frontA,
    })).body as { id: string };
    createdWarehouseIds.push(created.id);

    const r = await call(app, "PATCH", `/api/admin/warehouses/${created.id}`, {
      frontId: "00000000-0000-0000-0000-000000000000",
    });
    assert.equal(r.status, 400);
    const [row] = await db.select().from(warehouses).where(eq(warehouses.id, created.id));
    assert.equal(row.frontId, frontA, "frontId skal være uendret etter feilet PATCH");
  });

  it("PATCH: tom streng frontId frigjør koblingen (settes til null)", async () => {
    const created = (await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-PATCH-EMPTY`, name: "Patch empty", frontId: frontA,
    })).body as { id: string };
    createdWarehouseIds.push(created.id);

    const r = await call(app, "PATCH", `/api/admin/warehouses/${created.id}`, { frontId: "" });
    assert.equal(r.status, 200);
    assert.equal((r.body as { frontId: string | null }).frontId, null);
    const [row] = await db.select().from(warehouses).where(eq(warehouses.id, created.id));
    assert.equal(row.frontId, null);
  });

  it("PATCH: eksplisitt null frontId frigjør koblingen", async () => {
    const created = (await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-PATCH-NULL`, name: "Patch null", frontId: frontA,
    })).body as { id: string };
    createdWarehouseIds.push(created.id);

    const r = await call(app, "PATCH", `/api/admin/warehouses/${created.id}`, { frontId: null });
    assert.equal(r.status, 200);
    assert.equal((r.body as { frontId: string | null }).frontId, null);
    const [row] = await db.select().from(warehouses).where(eq(warehouses.id, created.id));
    assert.equal(row.frontId, null);
  });

  it("PATCH: bytte til en annen gyldig front", async () => {
    const created = (await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-PATCH-OK`, name: "Patch ok", frontId: frontA,
    })).body as { id: string };
    createdWarehouseIds.push(created.id);

    const r = await call(app, "PATCH", `/api/admin/warehouses/${created.id}`, { frontId: frontB });
    assert.equal(r.status, 200);
    assert.equal((r.body as { frontId: string | null }).frontId, frontB);
  });

  // -------------------------------------------------------------------------
  // ON DELETE SET NULL — sletting av front nullstiller koblede lager
  // -------------------------------------------------------------------------

  it("DELETE front nullstiller `front_id` på koblede lager (ON DELETE SET NULL)", async () => {
    // Lag en helt egen ephemeral front + warehouse for denne testen så vi
    // ikke river bort frontA/frontB som andre tester deler.
    const [ephemeral] = await db.insert(fronts).values({
      slug: `${tag}-eph`, name: `Ephemeral ${tag}`,
    }).returning();
    const created = (await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-EPH`, name: "Ephemeral lager", frontId: ephemeral.id,
    })).body as { id: string; frontId: string | null };
    createdWarehouseIds.push(created.id);
    assert.equal(created.frontId, ephemeral.id);

    await db.delete(fronts).where(eq(fronts.id, ephemeral.id));

    const [row] = await db.select().from(warehouses).where(eq(warehouses.id, created.id));
    assert.ok(row, "warehouse skal IKKE være kaskaderslettet — bare front_id nullstilles");
    assert.equal(row.frontId, null, "front_id skal være null etter front-sletting");
  });

  // -------------------------------------------------------------------------
  // Wizard-finalize-kontrakt: warehouse-create-feil avbryter videre flyt.
  //
  // Wizarden i FrontProvisioningWizard.tsx (AccountingStep.onFinish) gjør:
  //
  //   const r = await fetch("/api/admin/warehouses", { ... });
  //   if (!r.ok) {
  //     setError(...);
  //     return;          // ← finalize-kallet hoppes over
  //   }
  //   await patchMut.mutateAsync(...);
  //   finalizeMut.mutate();
  //
  // Vi simulerer den UNIQUE-conflict-feilen som typisk inntreffer (samme
  // `code` brukt to ganger) og verifiserer at:
  //   a) første POST lykkes (201)
  //   b) andre POST med samme `code` returnerer ikke-2xx (slik at wizardens
  //      `if (!r.ok)` faktisk fanger feilen)
  //   c) databasen har bare ÉN warehouse med den koden — duplikatet ble
  //      ikke skrevet, og en hypotetisk finalize ville derfor blitt avbrutt.
  // -------------------------------------------------------------------------

  it("wizard-finalize: duplikat warehouse-code → ikke-2xx, ingen duplikat skrevet", async () => {
    const code = `${tag}-WH-DUP`;
    const first = await call(app, "POST", "/api/admin/warehouses", {
      code, name: "Wizard standardlager", frontId: frontA,
    });
    assert.equal(first.status, 201);
    createdWarehouseIds.push((first.body as { id: string }).id);

    const second = await call(app, "POST", "/api/admin/warehouses", {
      code, name: "Wizard standardlager (duplikat)", frontId: frontA,
    });
    // Wizardens kontrakt er bare `if (!r.ok) return` — den krever ikke en
    // spesifikk statuskode, men responsen MÅ være ikke-2xx, ellers kjører
    // den finalize på en front som ikke fikk lager.
    assert.ok(second.status >= 400 && second.status < 600,
      `forventet ikke-2xx på UNIQUE conflict, fikk ${second.status}`);

    // Sjekk i DB at det fortsatt bare finnes én rad med denne koden.
    const rows = await db.select().from(warehouses).where(eq(warehouses.code, code));
    assert.equal(rows.length, 1, "duplikat-POST skal ikke ha skrevet en ny rad");
  });

  // -------------------------------------------------------------------------
  // Task #979 — GET /api/admin/warehouses returnerer `frontName` joinet fra
  // fronts. Lar super-admin se på et øyekast hvilken partner-front et lager
  // hører til, uten å måtte korreliere frontId mot fronts-listen i UI.
  // -------------------------------------------------------------------------

  it("GET /api/admin/warehouses inkluderer `frontName` (joinet) — null når frontId=null", async () => {
    const linked = (await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-NAMED`, name: "Named lager", frontId: frontA,
    })).body as { id: string };
    createdWarehouseIds.push(linked.id);
    const orphan = (await call(app, "POST", "/api/admin/warehouses", {
      code: `${tag}-WH-ORPHAN`, name: "Orphan lager",
    })).body as { id: string };
    createdWarehouseIds.push(orphan.id);

    const r = await call(app, "GET", "/api/admin/warehouses");
    assert.equal(r.status, 200);
    const body = r.body as { warehouses: Array<{ id: string; frontId: string | null; frontName: string | null }> };
    const got = new Map(body.warehouses.map((w) => [w.id, w]));
    const ln = got.get(linked.id);
    const op = got.get(orphan.id);
    assert.ok(ln, "linked warehouse skal være med i listen");
    assert.equal(ln!.frontId, frontA);
    assert.equal(ln!.frontName, `Front A ${tag}`, "frontName skal være joinet inn");
    assert.ok(op, "orphan warehouse skal være med i listen");
    assert.equal(op!.frontId, null);
    assert.equal(op!.frontName, null, "frontName skal være null når frontId er null");
  });

  it("wizard-finalize: ugyldig frontId → 400, ingen warehouse skrevet", async () => {
    // Hvis admin på en eller annen måte sender en frontId som ikke finnes
    // (f.eks. en stale frontId i state), skal endepunktet returnere 400 og
    // wizarden skal aldri kalle finalize. Vi verifiserer at ingen rad er
    // opprettet med vår test-code.
    const code = `${tag}-WH-BADFRONT`;
    const r = await call(app, "POST", "/api/admin/warehouses", {
      code, name: "Bad front", frontId: "00000000-0000-0000-0000-000000000000",
    });
    assert.equal(r.status, 400);
    const rows = await db.select().from(warehouses).where(eq(warehouses.code, code));
    assert.equal(rows.length, 0, "ugyldig frontId skal ikke ha skrevet en rad");
  });
});
