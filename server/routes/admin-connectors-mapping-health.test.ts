// Task #495 — Tester for GET /api/admin/connectors/:id/mappings/health.
// Verifiserer at endepunktet:
//   1) returnerer treffrate per regel basert på siste 100 webhooks i inbox
//   2) hopper over inbox-poster der event-type ikke matcher regelens
//      sourceEventType (slik at en regel for "order.created" ikke straffes
//      av "email.delivered"-webhooks)
//   3) leverer et failureExample-snutt for regler som har minst én miss
//   4) flagger ingenting når regelen treffer 100% (failureExample = null)
//
// Krever DATABASE_URL.

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { eq } from "drizzle-orm";
import express from "express";
import type { NextFunction, Request, Response } from "express";

import { db } from "../db";
import {
  connectorsInstalled,
  connectorAuditLog,
  webhookMappings,
  webhookInbox,
} from "@shared/schema/connectors";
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

interface HealthRow {
  mappingId: string;
  evaluated: number;
  hits: number;
  hitRate: number | null;
  failureExample: { inboxId: string; payloadPreview: string; reason: string } | null;
}

describe("admin-connectors GET /:id/mappings/health", { skip: SKIP }, () => {
  let connectorId = "";
  const mappingIds: { wildcard: string; orderOnly: string; perfect: string } = {
    wildcard: "", orderOnly: "", perfect: "",
  };

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    clearRegistryForTests();
    registerConnector({
      kind: "data",
      provider: "health-test-stub",
      displayName: "Health-test-stub",
      description: "Stub",
      requiredConfigFields: [],
      supportsWebhooks: true,
      supportsTest: false,
      async testConnection() { return { ok: true }; },
    });

    const [row] = await db.insert(connectorsInstalled).values({
      kind: "data", provider: "health-test-stub",
      displayName: "Health-test", status: "active", config: {},
    }).returning();
    connectorId = row.id;

    // Tre regler med ulike sourceEventType:
    //  - wildcard: gjelder alle events, henter $.email
    //  - orderOnly: gjelder bare "order.created", henter $.order_id
    //  - perfect: gjelder alle events, henter $.id (alle våre fixtures har id)
    const [w] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.email",
      targetEvent: "customer.email", transform: "identity",
    }).returning();
    const [o] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "order.created", sourcePath: "$.order_id",
      targetEvent: "order.id", transform: "identity",
    }).returning();
    const [p] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.id",
      targetEvent: "event.id", transform: "identity",
    }).returning();
    mappingIds.wildcard = w.id;
    mappingIds.orderOnly = o.id;
    mappingIds.perfect = p.id;

    // Fixtures: 4 webhook-poster — 2 order.created med varierende fellts,
    // 1 email.delivered (har ikke order_id), 1 order.created uten email.
    await db.insert(webhookInbox).values([
      {
        connectorId, kind: "data", provider: "health-test-stub",
        externalEventId: "evt-1", eventType: "order.created", status: "processed",
        rawPayload: { id: "id-1", order_id: "ord-1", email: "a@x.no" } as unknown as object,
      },
      {
        connectorId, kind: "data", provider: "health-test-stub",
        externalEventId: "evt-2", eventType: "order.created", status: "processed",
        rawPayload: { id: "id-2", order_id: "ord-2", email: "b@x.no" } as unknown as object,
      },
      {
        connectorId, kind: "data", provider: "health-test-stub",
        externalEventId: "evt-3", eventType: "email.delivered", status: "processed",
        rawPayload: { id: "id-3", email: "c@x.no" } as unknown as object,
      },
      {
        connectorId, kind: "data", provider: "health-test-stub",
        externalEventId: "evt-4", eventType: "order.created", status: "processed",
        rawPayload: { id: "id-4", order_id: "ord-4" /* mangler email */ } as unknown as object,
      },
    ]);
  });

  after(async () => {
    if (!connectorId) return;
    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    await db.delete(webhookMappings).where(eq(webhookMappings.connectorId, connectorId));
    await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, connectorId));
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
  });

  it("rapporterer treffrate, hopper over event-type-mismatch, og leverer feilet payload", async () => {
    const app = makeApp();
    const res = await getJson(app, `/api/admin/connectors/${connectorId}/mappings/health`);
    assert.equal(res.status, 200);
    const body = res.body as { totalInbox: number; health: HealthRow[] };
    assert.equal(body.totalInbox, 4);

    const wildcard = body.health.find((h) => h.mappingId === mappingIds.wildcard);
    const orderOnly = body.health.find((h) => h.mappingId === mappingIds.orderOnly);
    const perfect = body.health.find((h) => h.mappingId === mappingIds.perfect);

    assert.ok(wildcard, "wildcard-regel skal være i resultat");
    assert.ok(orderOnly, "orderOnly-regel skal være i resultat");
    assert.ok(perfect, "perfect-regel skal være i resultat");

    // wildcard ($.email) — gjelder alle 4, treffer 3 (en order.created mangler email)
    assert.equal(wildcard!.evaluated, 4);
    assert.equal(wildcard!.hits, 3);
    assert.equal(Math.round((wildcard!.hitRate ?? 0) * 100), 75);
    assert.ok(wildcard!.failureExample, "skal ha eksempel på en webhook hvor regelen feilet");
    assert.equal(wildcard!.failureExample!.reason, "undefined");

    // orderOnly — kun de 3 order.created-postene evalueres, alle har order_id => 100%
    assert.equal(orderOnly!.evaluated, 3);
    assert.equal(orderOnly!.hits, 3);
    assert.equal(orderOnly!.hitRate, 1);
    assert.equal(orderOnly!.failureExample, null);

    // perfect ($.id) — alle 4 har id => 100%
    assert.equal(perfect!.evaluated, 4);
    assert.equal(perfect!.hits, 4);
    assert.equal(perfect!.hitRate, 1);
    assert.equal(perfect!.failureExample, null);
  });
});
