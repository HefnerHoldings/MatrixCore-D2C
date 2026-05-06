// Task #1000 — Tester for at /api/admin/connectors/mappings/health-summary
// (og /health-alerts) returnerer `ackedByName` slått opp mot users-tabellen
// i tillegg til den rå `ackedBy`-UUID-en. Dekker både kjent bruker (vi
// finner navnet) og ukjent bruker (vi sender null så UI faller tilbake
// til UUID).
//
// Krever DATABASE_URL.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { eq, inArray } from "drizzle-orm";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import {
  connectorsInstalled,
  connectorAuditLog,
  webhookMappings,
  connectorMappingAlerts,
} from "@shared/schema/connectors";
import { users } from "@shared/schema/core";
import { registerConnector, clearRegistryForTests } from "../services/connectors/registry";
import { _resetCachedKeyForTests } from "../services/connectors/secret-store";
import { registerAdminConnectorRoutes } from "./admin-connectors";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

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
    (req as Request & { user?: { id?: string } }).user = { id: "test-admin" };
    next();
  });
  registerAdminConnectorRoutes(app);
  return app;
}

async function getJson(app: express.Express, path: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const server = app.listen(0, () => {
      const port = (server.address() as { port: number }).port;
      const req = http.request(
        { host: "127.0.0.1", port, path, method: "GET" },
        (res: import("http").IncomingMessage) => {
          let buf = "";
          res.on("data", (c: Buffer) => (buf += c.toString("utf8")));
          res.on("end", () => {
            server.close();
            try { resolve({ status: res.statusCode ?? 0, body: JSON.parse(buf) }); }
            catch { resolve({ status: res.statusCode ?? 0, body: buf }); }
          });
        },
      );
      req.end();
    });
  });
}

interface SummaryAlert {
  alertId: string;
  mappingId: string;
  ackedBy: string | null;
  ackedByName: string | null;
}
interface SummaryRow {
  connectorId: string;
  alertCount: number;
  alerts: SummaryAlert[];
}

describe("admin-connectors health-summary returnerer ackedByName", { skip: SKIP }, () => {
  let connectorId = "";
  let mappingKnownId = "";
  let mappingUnknownId = "";
  let knownUserId = "";
  const unknownUserId = "00000000-0000-0000-0000-0000000000ff";
  const KNOWN_DISPLAY_NAME = "Drift Driftsen";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    clearRegistryForTests();
    registerConnector({
      kind: "data",
      provider: "ackname-test-stub",
      displayName: "Ackname-test-stub",
      description: "Stub",
      requiredConfigFields: [],
      supportsWebhooks: true,
      supportsTest: false,
      async testConnection() { return { ok: true }; },
    });

    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.provider, "ackname-test-stub"));
    await db.delete(users).where(eq(users.username, "ackname-test-driftsen"));

    const [u] = await db.insert(users).values({
      username: "ackname-test-driftsen",
      email: "ackname-test-driftsen@example.com",
      password: "x",
      role: "admin",
      displayName: KNOWN_DISPLAY_NAME,
    }).returning();
    knownUserId = u.id;

    const [c] = await db.insert(connectorsInstalled).values({
      kind: "data", provider: "ackname-test-stub",
      displayName: "Ackname Connector", status: "active", config: {},
      frontId: "front-ackname",
    }).returning();
    connectorId = c.id;

    const [m1] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.email",
      targetEvent: "customer.email", transform: "identity",
    }).returning();
    mappingKnownId = m1.id;

    const [m2] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.foo",
      targetEvent: "customer.foo", transform: "identity",
    }).returning();
    mappingUnknownId = m2.id;
  });

  after(async () => {
    if (connectorId) {
      await db.delete(connectorMappingAlerts).where(eq(connectorMappingAlerts.connectorId, connectorId));
      await db.delete(webhookMappings).where(eq(webhookMappings.connectorId, connectorId));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, connectorId));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
    }
    if (knownUserId) {
      await db.delete(users).where(eq(users.id, knownUserId));
    }
  });

  beforeEach(async () => {
    await db.delete(connectorMappingAlerts).where(
      inArray(connectorMappingAlerts.connectorId, [connectorId]),
    );
  });

  it("returnerer ackedByName for kjent bruker og null for ukjent bruker-ID", async () => {
    const now = new Date();
    const snooze = new Date(now.getTime() + 60 * 60 * 1000);
    await db.insert(connectorMappingAlerts).values([
      {
        mappingId: mappingKnownId, connectorId,
        hitRate: 1500, evaluated: 40, hits: 6, thresholdBp: 5000,
        ackedAt: now, ackedBy: knownUserId, snoozeUntil: snooze,
      },
      {
        mappingId: mappingUnknownId, connectorId,
        hitRate: 2500, evaluated: 20, hits: 5, thresholdBp: 5000,
        ackedAt: now, ackedBy: unknownUserId, snoozeUntil: snooze,
      },
    ]);

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-summary?includeAcked=true");
    assert.equal(res.status, 200);
    const body = res.body as { summaries: SummaryRow[] };
    const summary = body.summaries.find((s) => s.connectorId === connectorId);
    assert.ok(summary, "connector skal være med i summary");

    const known = summary!.alerts.find((a) => a.mappingId === mappingKnownId);
    const unknown = summary!.alerts.find((a) => a.mappingId === mappingUnknownId);
    assert.ok(known);
    assert.ok(unknown);
    assert.equal(known!.ackedBy, knownUserId);
    assert.equal(known!.ackedByName, KNOWN_DISPLAY_NAME);
    assert.equal(unknown!.ackedBy, unknownUserId);
    assert.equal(unknown!.ackedByName, null);
  });
});
