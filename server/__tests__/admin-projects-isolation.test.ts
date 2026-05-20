// Task #2965 — API-tester for admin-projects-ruten.
//
// Dekker:
//  1. Lifecycle: create → patch (status=done) → delete for personlig oppgave.
//  2. Cross-membership: bruker A oppretter et prosjekt, bruker B (samme
//     tenant, ikke medlem) får IKKE se prosjekt-oppgaven i view=mine,
//     selv om oppgaven har B som assignee.
//  3. Tenant-isolasjon: bruker i tenant Y ser ikke prosjekter fra tenant X.
//
// Hopper hvis DATABASE_URL ikke er satt.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import { sql } from "drizzle-orm";

import { db } from "../db";
import { registerAdminProjectsRoutes } from "../routes/admin-projects";

const HAS_DB = !!process.env.DATABASE_URL;

const TS = Date.now();
const TENANT_X = `t-proj-x-${TS}`;
const TENANT_Y = `t-proj-y-${TS}`;
const USER_A = `u-a-${TS}`;
const USER_B = `u-b-${TS}`;
const USER_Y = `u-y-${TS}`;

interface JsonResponse { status: number; body: any }

function makeApp(tenantId: string, userId: string): express.Express {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).session = { isAdmin: true, userId, role: "admin" };
    (req as any).tenantContext = { tenantId, userId, roles: ["tenant_owner"] };
    next();
  });
  registerAdminProjectsRoutes(app);
  return app;
}

function call(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<JsonResponse> {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          host: "127.0.0.1",
          port,
          path,
          method,
          headers: payload
            ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) }
            : {},
        },
        (res) => {
          let buf = "";
          res.on("data", (c) => (buf += c));
          res.on("end", () => {
            server.close();
            try {
              resolve({ status: res.statusCode ?? 0, body: buf ? JSON.parse(buf) : null });
            } catch (e) { reject(e); }
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  });
}

describe("admin-projects API (Task #2965)", { skip: !HAS_DB }, () => {
  after(async () => {
    // Rydd opp test-data. Tasks/members cascader fra prosjekter.
    await db.execute(sql`DELETE FROM tasks WHERE tenant_id IN (${TENANT_X}, ${TENANT_Y})`);
    await db.execute(sql`DELETE FROM projects WHERE tenant_id IN (${TENANT_X}, ${TENANT_Y})`);
  });

  it("lifecycle: create → done → delete for personlig oppgave", async () => {
    const app = makeApp(TENANT_X, USER_A);
    const created = await call(app, "POST", "/api/admin/tasks", {
      title: "Test-oppgave",
    });
    assert.equal(created.status, 201);
    const taskId = created.body.task.id as string;
    assert.ok(taskId);
    assert.equal(created.body.task.status, "todo");

    const patched = await call(app, "PATCH", `/api/admin/tasks/${taskId}`, { status: "done" });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.task.status, "done");
    assert.ok(patched.body.task.completedAt);

    const deleted = await call(app, "DELETE", `/api/admin/tasks/${taskId}`);
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.ok, true);
  });

  it("cross-membership: ikke-medlem ser ikke prosjekt-oppgave i view=mine selv som assignee", async () => {
    const appA = makeApp(TENANT_X, USER_A);
    const appB = makeApp(TENANT_X, USER_B);

    // A oppretter prosjekt og legger til seg selv som owner. B er ikke medlem.
    const proj = await call(appA, "POST", "/api/admin/projects", { name: "Hemmelig prosjekt" });
    assert.equal(proj.status, 201);
    const projectId = proj.body.project.id as string;

    // A prøver å lage en oppgave med B som assignee — skal avvises siden B ikke er medlem.
    const taskAttempt = await call(appA, "POST", "/api/admin/tasks", {
      title: "Forbudt oppgave",
      projectId,
      assigneeUserId: USER_B,
    });
    assert.equal(taskAttempt.status, 400, "assignee må være prosjektmedlem");
    assert.equal(taskAttempt.body.error, "assignee_not_project_member");

    // A lager oppgave til seg selv i prosjektet.
    const ownTask = await call(appA, "POST", "/api/admin/tasks", {
      title: "Privat prosjektoppgave",
      projectId,
    });
    assert.equal(ownTask.status, 201);

    // B (ikke medlem) sjekker sin egen liste — skal IKKE inneholde
    // prosjekt-oppgaven.
    const bList = await call(appB, "GET", "/api/admin/tasks?view=mine");
    assert.equal(bList.status, 200);
    const ids = (bList.body.tasks as Array<{ id: string }>).map((t) => t.id);
    assert.equal(ids.includes(ownTask.body.task.id), false, "B må ikke se prosjekt-task");

    // B (ikke medlem) prøver å hente prosjektet direkte — skal feile.
    const bGet = await call(appB, "GET", `/api/admin/projects/${projectId}`);
    assert.ok([403, 404].includes(bGet.status), `forventet 403/404, fikk ${bGet.status}`);

    // Selv om B nå blir lagt til som medlem av prosjektet skal view=mine
    // FORTSATT ikke vise A sin egen oppgave — view=mine viser kun
    // brukerens egne (owner/assignee), ikke teammates' oppgaver.
    await db.execute(sql`
      INSERT INTO project_members (project_id, user_id, role)
      VALUES (${projectId}, ${USER_B}, 'editor')
    `);
    const bList2 = await call(appB, "GET", "/api/admin/tasks?view=mine");
    const ids2 = (bList2.body.tasks as Array<{ id: string }>).map((t) => t.id);
    assert.equal(ids2.includes(ownTask.body.task.id), false, "view=mine skal ikke vise teammates' tasks");

    // Men view=project skal vise A sin oppgave til B (B er nå medlem).
    const bProj = await call(appB, "GET", `/api/admin/tasks?view=project&projectId=${projectId}`);
    assert.equal(bProj.status, 200);
    const projIds = (bProj.body.tasks as Array<{ id: string }>).map((t) => t.id);
    assert.ok(projIds.includes(ownTask.body.task.id), "view=project skal vise alle prosjekt-tasks til medlem");
  });

  it("tenant-isolasjon: bruker i annen tenant ser ikke prosjektet", async () => {
    const appA = makeApp(TENANT_X, USER_A);
    const appY = makeApp(TENANT_Y, USER_Y);

    const proj = await call(appA, "POST", "/api/admin/projects", { name: "Tenant X prosjekt" });
    assert.equal(proj.status, 201);
    const projectId = proj.body.project.id as string;

    const yList = await call(appY, "GET", "/api/admin/projects");
    assert.equal(yList.status, 200);
    const yIds = (yList.body.projects as Array<{ id: string }>).map((p) => p.id);
    assert.equal(yIds.includes(projectId), false);

    const yGet = await call(appY, "GET", `/api/admin/projects/${projectId}`);
    assert.equal(yGet.status, 404);
  });
});
