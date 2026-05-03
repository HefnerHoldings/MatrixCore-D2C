// Task #783 — Integrasjonstester for /api/admin/feature-toggles/*.
//
// Dekker (per code-review-tilbakemelding):
//   - PUT bulk skriver rader og oppretter audit-logg
//   - Apply-preset er atomisk og oppretter ett audit-event per toggle
//   - 409 requires_setup blokkerer aktivering når katalog krever oppsett
//   - Per-front isolasjon: rad satt for front A er ikke synlig for front B
//   - GET /effective reflekterer skjuling av off-toggles
//
// Krever DATABASE_URL (test-DB). Hopper over hvis ikke tilgjengelig.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import { sql } from "drizzle-orm";
import { registerFeatureTogglesAdminRoutes } from "./feature-toggles-admin";
import {
  ensureFeatureTogglesTables,
  invalidateFeatureToggleCache,
} from "../services/feature-toggles";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

const FRONT_A = "11111111-aaaa-4aaa-aaaa-783aaaaaaaaa";
const FRONT_B = "22222222-bbbb-4bbb-bbbb-783bbbbbbbbb";

function makeApp(): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    // Mock requireAdmin: alle requester er innloggede admins.
    (req as Request & { session?: Record<string, unknown> }).session = {
      isAdmin: true,
      userId: "test-admin-783",
      role: "admin",
      frontId: null,
    };
    (req as Request & { user?: unknown }).user = { id: "test-admin-783" };
    next();
  });
  registerFeatureTogglesAdminRoutes(app);
  return app;
}

type RawRows<T> = { rows?: T[] } & ReadonlyArray<T>;

function rowsOf<T>(result: unknown): T[] {
  const r = result as RawRows<T>;
  return Array.isArray(r) ? (r as T[]) : (r.rows ?? []);
}

interface JsonResponse {
  status: number;
  body: Record<string, unknown> & { rows?: unknown[]; events?: unknown[] };
}

async function call(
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

describe("Funksjons-bryter 2.0 API (integrasjon)", { skip: SKIP }, () => {
  let app: express.Express;

  // vedlikeholds_modus-presetet skriver disse admin_module-radene; vi
  // må rense dem i både before og after så vi ikke lekker inn til
  // andre tester (f.eks. server/services/feature-toggles.test.ts som
  // forventer "source: default").
  async function purgeTestRows() {
    await db.execute(sql`
      DELETE FROM feature_toggle_events
      WHERE key LIKE 'test_783_%'
         OR (scope = 'admin_module' AND key IN ('hub:lojalitet','hub:partner','hub:innhold','hub:marked'))
         OR target_id IN (${FRONT_A}, ${FRONT_B})
         OR preset_id = 'vedlikeholds_modus'
    `);
    await db.execute(sql`
      DELETE FROM feature_toggles
      WHERE key LIKE 'test_783_%'
         OR (scope = 'admin_module' AND key IN ('hub:lojalitet','hub:partner','hub:innhold','hub:marked'))
         OR target_id IN (${FRONT_A}, ${FRONT_B})
    `);
    invalidateFeatureToggleCache("admin_module", null);
    invalidateFeatureToggleCache("admin_page", null);
    invalidateFeatureToggleCache("front", FRONT_A);
    invalidateFeatureToggleCache("front", FRONT_B);
  }

  before(async () => {
    await ensureFeatureTogglesTables();
    await purgeTestRows();
    app = makeApp();
  });

  after(async () => {
    await purgeTestRows();
  });

  it("PUT /api/admin/feature-toggles skriver bulk og oppretter audit-rader", async () => {
    const res = await call(app, "PUT", "/api/admin/feature-toggles", {
      updates: [
        { scope: "front", targetId: FRONT_A, key: "test_783_alpha", mode: "on" },
        { scope: "front", targetId: FRONT_A, key: "test_783_beta", mode: "rollout", rolloutPercent: 50 },
      ],
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.applied, 2);

    // Verifiser at radene faktisk ble lagret
    const rowsR = await db.execute(sql`
      SELECT key, mode, rollout_percent FROM feature_toggles
      WHERE scope = 'front' AND target_id = ${FRONT_A} AND key LIKE 'test_783_%'
      ORDER BY key
    `);
    const rows = rowsOf<{ key: string; mode: string; rollout_percent: number }>(rowsR);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].mode, "on");
    assert.equal(rows[1].mode, "rollout");
    assert.equal(Number(rows[1].rollout_percent), 50);

    // Audit-rader skal eksistere
    const auditR = await db.execute(sql`
      SELECT key FROM feature_toggle_events
      WHERE scope = 'front' AND target_id = ${FRONT_A} AND key LIKE 'test_783_%'
    `);
    const audit = rowsOf<{ key: string; preset_id?: string }>(auditR);
    assert.ok(audit.length >= 2, `forventet >=2 audit-rader, fant ${audit.length}`);
  });

  it("Per-front isolasjon: front B ser ikke front A sine overrides", async () => {
    const res = await call(
      app,
      "GET",
      `/api/admin/feature-toggles?scope=front&targetId=${FRONT_B}`,
    );
    assert.equal(res.status, 200);
    const alpha = (res.body.rows as Array<{ key: string; source: string }> | undefined)?.find(
      (r) => r.key === "test_783_alpha",
    );
    // Hvis nøkkelen finnes i katalogen vil den vises som default — ellers ikke
    // i listen i det hele tatt. Det viktige er at den ikke har source=override.
    if (alpha) assert.notEqual(alpha.source, "override");
  });

  it("GET /api/admin/feature-toggles/effective reflekterer skjuling av av-toggles", async () => {
    // Skru av hub:lojalitet på admin_module-scope (uten setup-keys → blokkeres
    // av krav). Først testen at vi kan slå AV uten setup (off er alltid lov).
    const off = await call(app, "PUT", "/api/admin/feature-toggles", {
      updates: [{ scope: "admin_module", targetId: null, key: "hub:lojalitet", mode: "off" }],
    });
    assert.equal(off.status, 200);

    invalidateFeatureToggleCache("admin_module", null);
    const eff = await call(app, "GET", "/api/admin/feature-toggles/effective");
    assert.equal(eff.status, 200);
    assert.equal(eff.body.modules["hub:lojalitet"], false);
  });

  it("409 requires_setup blokkerer aktivering når katalog krever oppsett", async () => {
    // hub:lojalitet har requiresSetupKeys=["loyalty.program_configured"] i
    // katalogen. Hvis ingen loyalty_programs-rad finnes så er kravet ikke
    // oppfylt og PUT skal returnere 409.
    const cleanup = await db.execute(sql`SELECT 1 FROM loyalty_programs LIMIT 1`);
    const hasProgram = rowsOf(cleanup).length > 0;

    const res = await call(app, "PUT", "/api/admin/feature-toggles", {
      updates: [{ scope: "admin_module", targetId: null, key: "hub:lojalitet", mode: "on" }],
    });

    if (hasProgram) {
      // Setup-check er oppfylt → forventer 200
      assert.equal(res.status, 200);
    } else {
      assert.equal(res.status, 409);
      assert.equal(res.body.error, "requires_setup");
      assert.equal(res.body.key, "hub:lojalitet");
      assert.ok(
        Array.isArray(res.body.missing) && res.body.missing.includes("loyalty.program_configured"),
        `forventet missing inneholder 'loyalty.program_configured', fikk ${JSON.stringify(res.body.missing)}`,
      );
    }
  });

  it("POST /apply-preset skriver alle toggles atomisk og oppretter audit per toggle", async () => {
    // Bruk vedlikeholds_modus mot en spesifikk front; alle toggles er off-modes
    // så vi skal ikke trigges av setup-blokkering.
    const res = await call(app, "POST", "/api/admin/feature-toggles/apply-preset", {
      presetId: "vedlikeholds_modus",
      targetId: FRONT_A,
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.presetId, "vedlikeholds_modus");
    assert.ok(res.body.applied >= 8, `forventet >=8 applied, fikk ${res.body.applied}`);

    // Audit: minst én rad med preset_id satt
    const auditR = await db.execute(sql`
      SELECT preset_id, key FROM feature_toggle_events
      WHERE preset_id = 'vedlikeholds_modus'
    `);
    const audit = rowsOf<{ key: string; preset_id?: string }>(auditR);
    assert.ok(audit.length >= 8, `forventet >=8 preset-audit-rader, fant ${audit.length}`);

    // Verifiser at minst én av togglene fra vedlikeholds_modus er off i front A
    const togR = await db.execute(sql`
      SELECT key, mode FROM feature_toggles
      WHERE scope = 'front' AND target_id = ${FRONT_A} AND key = 'subscriptions'
    `);
    const tog = rowsOf<{ key: string; mode: string }>(togR);
    assert.equal(tog.length, 1);
    assert.equal(tog[0].mode, "off");
  });

  it("Sikkerhet: klient-spoofet satfiedSetupKeys kan IKKE omgå requires_setup", async () => {
    // Tidligere kunne en klient sende `satisfiedSetupKeys: [...]` for å lyve
    // serveren full og slå på en bryter med uoppfylte krav. Vi skal nå
    // ignorere klient-input fullstendig og bare basere oss på server-side
    // setupChecks. Dette testet hub:lojalitet (krever
    // `loyalty.program_configured`) — hvis loyalty_programs er tom skal
    // selv en spoofet payload bli avvist med 409.
    const cleanup = await db.execute(sql`SELECT 1 FROM loyalty_programs LIMIT 1`);
    const hasProgram = rowsOf(cleanup).length > 0;
    if (hasProgram) {
      // Vi har et program konfigurert i test-DB-en — denne testen kan
      // ikke kjøres meningsfullt. Hopp over uten feil.
      return;
    }
    const res = await call(app, "PUT", "/api/admin/feature-toggles", {
      updates: [{ scope: "admin_module", targetId: null, key: "hub:lojalitet", mode: "on" }],
      // Forsøk å lyve serveren full:
      satisfiedSetupKeys: ["loyalty.program_configured"],
    });
    assert.equal(res.status, 409, `spoofet payload skal avvises med 409, fikk ${res.status}`);
    assert.equal(res.body.error, "requires_setup");
  });

  it("GET /api/admin/feature-toggles/audit/:key returnerer historikk", async () => {
    const res = await call(
      app,
      "GET",
      "/api/admin/feature-toggles/audit/test_783_alpha?scope=front&targetId=" + FRONT_A,
    );
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.events));
    assert.ok(res.body.events.length >= 1);
    const e = res.body.events[0];
    assert.equal(e.key, "test_783_alpha");
    assert.equal(e.toMode, "on");
  });
});
