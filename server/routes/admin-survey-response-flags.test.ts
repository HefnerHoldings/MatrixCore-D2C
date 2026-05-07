// Task #875 — Integrasjonstester for survey-response-flags-endepunktene.
//
// Fokus: tilgangskontroll på POST. En admin på front A skal ikke kunne
// endre eller fjerne et flagg som tilhører front B, selv ikke om
// vedkommende sender sin egen frontId i request-body. Også verifiserer
// at idempotente kall ikke skriver duplikat-audit-rader.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { eq } from "drizzle-orm";

import { db } from "../db";
import { surveyResponseFlags, surveyResponseFlagAudit } from "@shared/schema";
import { ensureSurveyResponseFlagTables } from "../services/survey-response-flags-ensure";
import { registerAdminSurveyResponseFlagRoutes } from "./admin-survey-response-flags";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

interface SessionShape {
  isAdmin?: boolean;
  role?: string;
  frontId?: string | null;
  userId?: string;
  username?: string;
}

function makeApp(session: SessionShape): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session: SessionShape }).session = session;
    next();
  });
  registerAdminSurveyResponseFlagRoutes(app);
  return app;
}

interface CallResult { status: number; body: unknown }
function call(
  app: express.Express,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
): Promise<CallResult> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const data = body ? JSON.stringify(body) : "";
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: body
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
            } catch (e) {
              reject(e);
            }
          });
        },
      );
      req.on("error", reject);
      if (data) req.write(data);
      req.end();
    });
  });
}

const RESPONSE_PREFIX = "test-flag-875-";
async function clearTestRows(): Promise<void> {
  // Slett alle test-rader (response_id starter med test-flag-875-).
  const rows = await db.select({ rid: surveyResponseFlags.responseId }).from(surveyResponseFlags);
  for (const r of rows) {
    if (r.rid.startsWith(RESPONSE_PREFIX)) {
      await db.delete(surveyResponseFlags).where(eq(surveyResponseFlags.responseId, r.rid));
    }
  }
  const audits = await db.select({ rid: surveyResponseFlagAudit.responseId }).from(surveyResponseFlagAudit);
  for (const a of audits) {
    if (a.rid.startsWith(RESPONSE_PREFIX)) {
      await db.delete(surveyResponseFlagAudit).where(eq(surveyResponseFlagAudit.responseId, a.rid));
    }
  }
}

describe("admin survey-response-flags — tilgangskontroll og idempotens", { skip: SKIP }, () => {
  before(async () => {
    await ensureSurveyResponseFlagTables();
    await clearTestRows();
  });
  after(async () => {
    await clearTestRows();
  });

  it("front A kan IKKE endre et flagg som tilhører front B (selv med forged frontId)", async () => {
    const responseId = `${RESPONSE_PREFIX}cross-front`;
    // Seed: front B har satt et "oppfolging"-flagg.
    await db.insert(surveyResponseFlags).values({
      responseId,
      frontId: "front-b",
      status: "oppfolging",
      actorId: "user-b",
    });

    // Admin på front A prøver å overskrive til "lest", oppgir sin egen
    // frontId for å bestå den naive auth-sjekken.
    const appA = makeApp({ isAdmin: true, role: "admin", frontId: "front-a", userId: "user-a" });
    const res = await call(appA, "POST", "/api/admin/survey-response-flags", {
      responseId,
      frontId: "front-a",
      status: "lest",
    });
    assert.equal(res.status, 403, `forventet 403, fikk ${res.status}: ${JSON.stringify(res.body)}`);

    // Raden i DB skal være urørt.
    const [row] = await db.select().from(surveyResponseFlags).where(eq(surveyResponseFlags.responseId, responseId));
    assert.equal(row.status, "oppfolging");
    assert.equal(row.frontId, "front-b");
    assert.equal(row.actorId, "user-b");
  });

  it("front A kan IKKE slette et flagg som tilhører front B", async () => {
    const responseId = `${RESPONSE_PREFIX}cross-delete`;
    await db.insert(surveyResponseFlags).values({
      responseId, frontId: "front-b", status: "lest", actorId: "user-b",
    });
    const appA = makeApp({ isAdmin: true, role: "admin", frontId: "front-a", userId: "user-a" });
    const res = await call(appA, "POST", "/api/admin/survey-response-flags", {
      responseId, frontId: "front-a", status: null,
    });
    assert.equal(res.status, 403);
    const [row] = await db.select().from(surveyResponseFlags).where(eq(surveyResponseFlags.responseId, responseId));
    assert.ok(row, "raden skal fortsatt finnes");
    assert.equal(row.status, "lest");
  });

  it("samme front: kan opprette + toggle + slette eget flagg", async () => {
    const responseId = `${RESPONSE_PREFIX}happy-path`;
    const app = makeApp({ isAdmin: true, role: "admin", frontId: "front-a", userId: "user-a" });

    // Opprett.
    let res = await call(app, "POST", "/api/admin/survey-response-flags", {
      responseId, frontId: "front-a", status: "lest",
    });
    assert.equal(res.status, 200);

    // Idempotens: samme body to ganger gir kun én audit-rad.
    res = await call(app, "POST", "/api/admin/survey-response-flags", {
      responseId, frontId: "front-a", status: "lest",
    });
    assert.equal(res.status, 200);
    const audits1 = await db.select().from(surveyResponseFlagAudit).where(eq(surveyResponseFlagAudit.responseId, responseId));
    assert.equal(audits1.length, 1, "duplikat-set skal ikke legge til ny audit-rad");

    // Endre status.
    res = await call(app, "POST", "/api/admin/survey-response-flags", {
      responseId, frontId: "front-a", status: "oppfolging",
    });
    assert.equal(res.status, 200);

    // Slett.
    res = await call(app, "POST", "/api/admin/survey-response-flags", {
      responseId, frontId: "front-a", status: null,
    });
    assert.equal(res.status, 200);
    const [gone] = await db.select().from(surveyResponseFlags).where(eq(surveyResponseFlags.responseId, responseId));
    assert.equal(gone, undefined);
  });

  it("superadmin har tilgang på tvers av fronter", async () => {
    const responseId = `${RESPONSE_PREFIX}superadmin`;
    await db.insert(surveyResponseFlags).values({
      responseId, frontId: "front-b", status: "lest", actorId: "user-b",
    });
    const sa = makeApp({ isAdmin: true, role: "superadmin", frontId: null, userId: "sa-1" });
    // Superadmin må fortsatt sende riktig frontId for raden (vi tillater
    // ikke front-reassignering på eksisterende rader).
    const res = await call(sa, "POST", "/api/admin/survey-response-flags", {
      responseId, frontId: "front-b", status: "oppfolging",
    });
    assert.equal(res.status, 200);
    const [row] = await db.select().from(surveyResponseFlags).where(eq(surveyResponseFlags.responseId, responseId));
    assert.equal(row.status, "oppfolging");
    assert.equal(row.frontId, "front-b");
  });

  it("front-reassignering på eksisterende rad gir 409", async () => {
    const responseId = `${RESPONSE_PREFIX}reassign`;
    await db.insert(surveyResponseFlags).values({
      responseId, frontId: "front-b", status: "lest", actorId: "user-b",
    });
    // Superadmin (som har tilgang til alt) prøver å endre frontId — skal nektes.
    const sa = makeApp({ isAdmin: true, role: "superadmin", frontId: null, userId: "sa-1" });
    const res = await call(sa, "POST", "/api/admin/survey-response-flags", {
      responseId, frontId: "front-a", status: "lest",
    });
    assert.equal(res.status, 409);
    const [row] = await db.select().from(surveyResponseFlags).where(eq(surveyResponseFlags.responseId, responseId));
    assert.equal(row.frontId, "front-b");
  });

  it("GET filtrerer ut andre fronter for ikke-superadmin", async () => {
    const respA = `${RESPONSE_PREFIX}list-a`;
    const respB = `${RESPONSE_PREFIX}list-b`;
    await db.insert(surveyResponseFlags).values([
      { responseId: respA, frontId: "front-a", status: "lest", actorId: "user-a" },
      { responseId: respB, frontId: "front-b", status: "oppfolging", actorId: "user-b" },
    ]);
    const appA = makeApp({ isAdmin: true, role: "admin", frontId: "front-a", userId: "user-a" });
    const res = await call(appA, "GET", "/api/admin/survey-response-flags");
    assert.equal(res.status, 200);
    const flags = (res.body as { flags: Record<string, unknown> }).flags;
    assert.ok(flags[respA], "egen front skal være med");
    assert.equal(flags[respB], undefined, "annen front skal IKKE være med");
  });
});
