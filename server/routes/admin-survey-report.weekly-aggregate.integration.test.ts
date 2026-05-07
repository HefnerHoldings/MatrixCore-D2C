// Task #873 — End-to-end-test for /api/admin/surveys-weekly-aggregate.
//
// Tester at SQL-aggregatet (COUNT(DISTINCT) FILTER for svar-før vs
// svar-etter påminnelse) returnerer eksakt riktige tall for et seedet
// sett invitasjoner + svar over to ISO-uker, og at både superadmin
// "alle fronter"-kallet og en enkelt-front-filter (via slug) kun ser
// sine egne rader.
//
// Krever DATABASE_URL — hopper over når den ikke er satt.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import { inArray } from "drizzle-orm";

import { db } from "../db";
import {
  fronts,
  surveys,
  surveyVersions,
  surveyInvitations,
  surveyResponses,
} from "@shared/schema";
import { registerAdminSurveyReportRoutes } from "./admin-survey-report";
import { ensureSurveyTables } from "../services/surveys-ensure";

const SHOULD_SKIP = !process.env.DATABASE_URL;

interface SessionShape {
  isAdmin?: boolean;
  role?: string;
  frontId?: string | null;
  userId?: string;
}

function makeApp(session: SessionShape): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    (req as Request & { session?: SessionShape }).session = { ...session };
    next();
  });
  registerAdminSurveyReportRoutes(app);
  return app;
}

interface JsonResponse {
  status: number;
  body: any;
}

function call(app: express.Express, path: string): Promise<JsonResponse> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        { host: "127.0.0.1", port, path, method: "GET" },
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
      req.end();
    });
  });
}

// Vi velger to dato-vinduer som garantert faller i to forskjellige
// ISO-uker (7 dager fra hverandre, samme klokkeslett). Bruker noon UTC
// for å unngå at TZ-skift drar noen rader inn i feil uke når Postgres
// kjører `date_trunc('week', …)` på server-tidssonen.
const WEEK_OLDER = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
WEEK_OLDER.setUTCHours(12, 0, 0, 0);
const WEEK_NEWER = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
WEEK_NEWER.setUTCHours(12, 0, 0, 0);

interface SeededInvitation {
  invitationCreatedAt: Date;
  reminderOffsetMs: number | null;     // null = ingen påminnelse
  responseOffsetMs: number | null;     // null = ingen svar; ellers offset fra invitationCreatedAt
}

// Per uke per front seeder vi 5 invitasjoner som dekker alle kombinasjoner
// av (påminnelse?, svar før/etter påminnelse, svar?):
//   inv1: ingen påminnelse, svar         → svar_for +1
//   inv2: påminnelse, svar FØR påminnelse → svar_for +1, paaminnelser +1
//   inv3: påminnelse, svar ETTER påminnelse → svar_etter +1, paaminnelser +1
//   inv4: påminnelse, ingen svar          → paaminnelser +1
//   inv5: ingen påminnelse, ingen svar    → bare invitasjoner +1
// Forventet per (uke, front): { invitasjoner: 5, paaminnelser: 3, svarFor: 2, svarEtter: 1 }
function buildWeekSeed(weekDate: Date): SeededInvitation[] {
  const HOUR = 60 * 60 * 1000;
  return [
    { invitationCreatedAt: weekDate, reminderOffsetMs: null, responseOffsetMs: 2 * HOUR },
    { invitationCreatedAt: weekDate, reminderOffsetMs: 6 * HOUR, responseOffsetMs: 2 * HOUR },
    { invitationCreatedAt: weekDate, reminderOffsetMs: 6 * HOUR, responseOffsetMs: 10 * HOUR },
    { invitationCreatedAt: weekDate, reminderOffsetMs: 6 * HOUR, responseOffsetMs: null },
    { invitationCreatedAt: weekDate, reminderOffsetMs: null, responseOffsetMs: null },
  ];
}

describe("GET /api/admin/surveys-weekly-aggregate (integrasjon)", { skip: SHOULD_SKIP }, () => {
  const slugA = `t873-a-${Date.now()}`;
  const slugB = `t873-b-${Date.now()}`;
  let frontAId = "";
  let frontBId = "";
  let surveyAId = "";
  let surveyBId = "";
  let versionAId = "";
  let versionBId = "";

  async function seedFront(opts: { frontSlug: string; surveySlug: string }) {
    const [f] = await db
      .insert(fronts)
      .values({ slug: opts.frontSlug, name: `T873 ${opts.frontSlug}` })
      .returning();
    const [s] = await db
      .insert(surveys)
      .values({ frontId: f.id, slug: opts.surveySlug, title: `T873 ${opts.frontSlug}`, status: "active" })
      .returning();
    const [v] = await db
      .insert(surveyVersions)
      .values({
        surveyId: s.id,
        version: 1,
        graphJson: { nodes: [], edges: [] } as unknown as Record<string, unknown>,
        publishedAt: new Date(),
      })
      .returning();
    return { frontId: f.id, surveyId: s.id, versionId: v.id };
  }

  async function seedWeek(args: {
    frontId: string;
    surveyId: string;
    versionId: string;
    week: SeededInvitation[];
  }) {
    for (let i = 0; i < args.week.length; i++) {
      const spec = args.week[i];
      const tokenId = `t873-${args.frontId.slice(0, 6)}-${spec.invitationCreatedAt.toISOString()}-${i}`;
      const reminderSentAt = spec.reminderOffsetMs !== null
        ? new Date(spec.invitationCreatedAt.getTime() + spec.reminderOffsetMs)
        : null;
      const [inv] = await db
        .insert(surveyInvitations)
        .values({
          surveyId: args.surveyId,
          versionId: args.versionId,
          frontId: args.frontId,
          tokenId,
          status: "sent",
          expiresAt: new Date(spec.invitationCreatedAt.getTime() + 30 * 24 * 60 * 60 * 1000),
          createdAt: spec.invitationCreatedAt,
          sentAt: spec.invitationCreatedAt,
          reminderSentAt,
        })
        .returning();
      if (spec.responseOffsetMs !== null) {
        await db.insert(surveyResponses).values({
          surveyId: args.surveyId,
          versionId: args.versionId,
          invitationId: inv.id,
          frontId: args.frontId,
          completedAt: new Date(spec.invitationCreatedAt.getTime() + spec.responseOffsetMs),
        });
      }
    }
  }

  before(async () => {
    if (SHOULD_SKIP) return;
    await ensureSurveyTables();

    const a = await seedFront({ frontSlug: slugA, surveySlug: slugA });
    frontAId = a.frontId; surveyAId = a.surveyId; versionAId = a.versionId;
    const b = await seedFront({ frontSlug: slugB, surveySlug: slugB });
    frontBId = b.frontId; surveyBId = b.surveyId; versionBId = b.versionId;

    for (const w of [WEEK_OLDER, WEEK_NEWER]) {
      await seedWeek({ frontId: frontAId, surveyId: surveyAId, versionId: versionAId, week: buildWeekSeed(w) });
      await seedWeek({ frontId: frontBId, surveyId: surveyBId, versionId: versionBId, week: buildWeekSeed(w) });
    }
  });

  after(async () => {
    if (SHOULD_SKIP) return;
    const surveyIds = [surveyAId, surveyBId].filter(Boolean);
    if (surveyIds.length > 0) {
      await db.delete(surveyResponses).where(inArray(surveyResponses.surveyId, surveyIds));
      await db.delete(surveyInvitations).where(inArray(surveyInvitations.surveyId, surveyIds));
      await db.delete(surveyVersions).where(inArray(surveyVersions.surveyId, surveyIds));
      await db.delete(surveys).where(inArray(surveys.id, surveyIds));
    }
    const frontIds = [frontAId, frontBId].filter(Boolean);
    if (frontIds.length > 0) {
      await db.delete(fronts).where(inArray(fronts.id, frontIds));
    }
  });

  // Hjelper: finn raden for en spesifikk uke i svaret (basert på dato).
  function rowFor(rows: any[], anchor: Date) {
    // weekStart kommer som YYYY-MM-DD = mandag i ISO-uka. Vi finner raden
    // hvis weekStart faller i samme ISO-uka som `anchor` (innen 7 dager før).
    const anchorMs = anchor.getTime();
    return rows.find((r) => {
      const ws = new Date(`${r.weekStart}T00:00:00Z`).getTime();
      const diff = anchorMs - ws;
      return diff >= 0 && diff < 7 * 24 * 60 * 60 * 1000;
    });
  }

  it("superadmin (alle fronter) aggregerer på tvers av frontene", async () => {
    const app = makeApp({ isAdmin: true, role: "superadmin", frontId: null });
    const res = await call(app, "/api/admin/surveys-weekly-aggregate?front=all&weeks=8");
    assert.equal(res.status, 200);
    assert.equal(res.body.front, null);
    const rows = res.body.rows as any[];
    assert.ok(Array.isArray(rows));

    // Vi må filtrere bort eventuelle andre survey-rader som ligger i
    // test-DB-en — men i praksis bygger SQL-kallet aggregat over ALT.
    // Derfor sjekker vi at OUR seedede uker eksisterer og at deres tall
    // er minst lik forventet. Mer presis sjekk gjøres i front-filter-
    // testen under, der vi vet at vi er alene om radene for vår front.
    for (const week of [WEEK_OLDER, WEEK_NEWER]) {
      const r = rowFor(rows, week);
      assert.ok(r, `forventet rad for uke ${week.toISOString()}`);
      // 2 fronter × 5 invitasjoner = minst 10 i denne uken (kan være mer
      // hvis test-DB-en har annet seed, men aldri mindre).
      assert.ok(r.invitasjoner >= 10, `invitasjoner ≥ 10, fikk ${r.invitasjoner}`);
      assert.ok(r.paaminnelser >= 6, `paaminnelser ≥ 6, fikk ${r.paaminnelser}`);
      assert.ok(r.svarFor >= 4, `svarFor ≥ 4, fikk ${r.svarFor}`);
      assert.ok(r.svarEtter >= 2, `svarEtter ≥ 2, fikk ${r.svarEtter}`);
      assert.ok(typeof r.uke === "string" && r.uke.startsWith("U"));
    }
  });

  it("superadmin med front=slug filtrerer til én front og gir eksakte tall", async () => {
    const app = makeApp({ isAdmin: true, role: "superadmin", frontId: null });
    const res = await call(app, `/api/admin/surveys-weekly-aggregate?front=${slugA}&weeks=8`);
    assert.equal(res.status, 200);
    assert.equal(res.body.frontSlug, slugA);
    assert.equal(res.body.front, frontAId);
    const rows = res.body.rows as any[];

    // Front A har INGEN andre invitasjoner enn de vi seedet (ny front).
    // Derfor skal tallene matche eksakt: 5 / 3 / 2 / 1 per uke.
    for (const week of [WEEK_OLDER, WEEK_NEWER]) {
      const r = rowFor(rows, week);
      assert.ok(r, `forventet rad for uke ${week.toISOString()}`);
      assert.equal(r.invitasjoner, 5, `invitasjoner=5 for uke ${week.toISOString()}`);
      assert.equal(r.paaminnelser, 3, `paaminnelser=3 for uke ${week.toISOString()}`);
      assert.equal(r.svarFor, 2, `svarFor=2 for uke ${week.toISOString()}`);
      assert.equal(r.svarEtter, 1, `svarEtter=1 for uke ${week.toISOString()}`);
    }

    // Sanity: ingen andre uker enn de to vi seedet for denne fronten.
    const seededWeekStarts = new Set(
      [WEEK_OLDER, WEEK_NEWER]
        .map((w) => rowFor(rows, w)?.weekStart)
        .filter(Boolean),
    );
    for (const r of rows) {
      assert.ok(
        seededWeekStarts.has(r.weekStart),
        `uventet uke ${r.weekStart} for ny front`,
      );
    }
  });

  it("ikke-superadmin låses til egen frontId uavhengig av query", async () => {
    // Spør om front=slugA, men sesjonen er bundet til front B.
    const app = makeApp({ isAdmin: true, role: "admin", frontId: frontBId });
    const res = await call(app, `/api/admin/surveys-weekly-aggregate?front=${slugA}&weeks=8`);
    assert.equal(res.status, 200);
    assert.equal(res.body.front, frontBId, "skal være bundet til egen front, ikke query-en");
    const rows = res.body.rows as any[];
    for (const week of [WEEK_OLDER, WEEK_NEWER]) {
      const r = rowFor(rows, week);
      assert.ok(r, `forventet rad for uke ${week.toISOString()}`);
      assert.equal(r.invitasjoner, 5);
      assert.equal(r.paaminnelser, 3);
      assert.equal(r.svarFor, 2);
      assert.equal(r.svarEtter, 1);
    }
  });

  it("ikke-superadmin uten frontId får tom rad-liste", async () => {
    const app = makeApp({ isAdmin: true, role: "admin", frontId: null });
    const res = await call(app, "/api/admin/surveys-weekly-aggregate?weeks=8");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.rows, []);
  });
});
