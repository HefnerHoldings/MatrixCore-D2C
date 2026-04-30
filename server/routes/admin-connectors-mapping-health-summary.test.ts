// Task #532 — Tester for GET /api/admin/connectors/mappings/health-summary.
// Verifiserer at endepunktet:
//   1) returnerer en summary-rad pr. connector som har minst én aktiv
//      alarm-rad i `connector_mapping_alerts`, med korrekt alertCount
//   2) inkluderer mapping-info (sourcePath, targetEvent, sourceEventType)
//      via join mot `webhook_mappings` slik at UI-en kan vise hvilke
//      regler som er ute av synk
//   3) håndterer "orphan"-alarmer (mappingen er slettet) ved å returnere
//      null for mapping-feltene istedenfor å droppe raden
//   4) returnerer tom liste når alle alarmer er ryddet (slik at UI-en
//      slår om til grønt automatisk)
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
  mappingId: string;
  sourceEventType: string | null;
  sourcePath: string | null;
  targetEvent: string | null;
  hitRate: number;
  threshold: number;
  evaluated: number;
  hits: number;
  triggeredAt: string;
}
interface SummaryRow {
  connectorId: string;
  alertCount: number;
  alerts: SummaryAlert[];
}

describe("admin-connectors GET /mappings/health-summary", { skip: SKIP }, () => {
  let connectorAId = "";
  let connectorBId = "";
  let mappingA1Id = "";
  let mappingA2Id = "";
  let mappingB1Id = "";
  let orphanMappingId = "";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    clearRegistryForTests();
    registerConnector({
      kind: "data",
      provider: "summary-test-stub",
      displayName: "Summary-test-stub",
      description: "Stub",
      requiredConfigFields: [],
      supportsWebhooks: true,
      supportsTest: false,
      async testConnection() { return { ok: true }; },
    });

    // Rydd evt. rester fra en tidligere kjøring slik at unique-indeksen
    // (front, kind, provider) ikke slår inn på reruns.
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.provider, "summary-test-stub"));

    const [a] = await db.insert(connectorsInstalled).values({
      kind: "data", provider: "summary-test-stub",
      displayName: "Connector A", status: "active", config: {},
      frontId: "front-summary-a",
    }).returning();
    connectorAId = a.id;

    const [b] = await db.insert(connectorsInstalled).values({
      kind: "data", provider: "summary-test-stub",
      displayName: "Connector B", status: "active", config: {},
      // Annen front så unique-indeksen (front, kind, provider) ikke slår inn.
      frontId: "front-summary-b",
    }).returning();
    connectorBId = b.id;

    // Connector A: to mapping-regler, begge med aktiv alarm.
    const [m1] = await db.insert(webhookMappings).values({
      connectorId: connectorAId, sourceEventType: "*", sourcePath: "$.email",
      targetEvent: "customer.email", transform: "identity",
    }).returning();
    const [m2] = await db.insert(webhookMappings).values({
      connectorId: connectorAId, sourceEventType: "order.created",
      sourcePath: "$.order_id", targetEvent: "order.id", transform: "identity",
    }).returning();
    mappingA1Id = m1.id;
    mappingA2Id = m2.id;

    // Connector B: én mapping-regel + én "orphan"-alarm der mapping-raden
    // er slettet. Vi setter inn mappingen først for å få en gyldig id, og
    // sletter den deretter — alarm-raden blir liggende.
    const [m3] = await db.insert(webhookMappings).values({
      connectorId: connectorBId, sourceEventType: "*", sourcePath: "$.foo",
      targetEvent: "x.foo", transform: "identity",
    }).returning();
    mappingB1Id = m3.id;

    const [m4] = await db.insert(webhookMappings).values({
      connectorId: connectorBId, sourceEventType: "*", sourcePath: "$.bar",
      targetEvent: "x.bar", transform: "identity",
    }).returning();
    orphanMappingId = m4.id;
    await db.delete(webhookMappings).where(eq(webhookMappings.id, orphanMappingId));
  });

  after(async () => {
    if (connectorAId) {
      await db.delete(connectorMappingAlerts).where(eq(connectorMappingAlerts.connectorId, connectorAId));
      await db.delete(webhookMappings).where(eq(webhookMappings.connectorId, connectorAId));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, connectorAId));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorAId));
    }
    if (connectorBId) {
      await db.delete(connectorMappingAlerts).where(eq(connectorMappingAlerts.connectorId, connectorBId));
      await db.delete(webhookMappings).where(eq(webhookMappings.connectorId, connectorBId));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, connectorBId));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorBId));
    }
  });

  beforeEach(async () => {
    // Hver test starter med en ren alarm-tabell for våre to connectors
    // slik at vi måler det denne testen produserer.
    await db.delete(connectorMappingAlerts).where(
      inArray(connectorMappingAlerts.connectorId, [connectorAId, connectorBId]),
    );
  });

  it("grupperer aktive alarmer pr. connector og inkluderer mapping-info", async () => {
    // Connector A: 2 aktive alarmer
    await db.insert(connectorMappingAlerts).values([
      {
        mappingId: mappingA1Id, connectorId: connectorAId,
        hitRate: 1500, evaluated: 40, hits: 6, thresholdBp: 5000,
      },
      {
        mappingId: mappingA2Id, connectorId: connectorAId,
        hitRate: 2500, evaluated: 20, hits: 5, thresholdBp: 5000,
      },
    ]);
    // Connector B: 1 aktiv alarm (gyldig regel)
    await db.insert(connectorMappingAlerts).values({
      mappingId: mappingB1Id, connectorId: connectorBId,
      hitRate: 4000, evaluated: 25, hits: 10, thresholdBp: 5000,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-summary");
    assert.equal(res.status, 200);
    const body = res.body as { config: { threshold: number }; summaries: SummaryRow[] };
    assert.ok(body.config, "config skal være med så UI kan vise terskel");

    const summaryA = body.summaries.find((s) => s.connectorId === connectorAId);
    const summaryB = body.summaries.find((s) => s.connectorId === connectorBId);
    assert.ok(summaryA, "Connector A skal ha en summary-rad");
    assert.ok(summaryB, "Connector B skal ha en summary-rad");
    assert.equal(summaryA!.alertCount, 2);
    assert.equal(summaryB!.alertCount, 1);
    assert.equal(summaryA!.alerts.length, 2);
    assert.equal(summaryB!.alerts.length, 1);

    const a1 = summaryA!.alerts.find((a) => a.mappingId === mappingA1Id);
    assert.ok(a1);
    assert.equal(a1!.sourcePath, "$.email");
    assert.equal(a1!.targetEvent, "customer.email");
    assert.equal(a1!.sourceEventType, "*");
    // Float-konvertering fra basispunkter — 1500 bp = 0.15
    assert.ok(Math.abs(a1!.hitRate - 0.15) < 1e-6);
    assert.ok(Math.abs(a1!.threshold - 0.5) < 1e-6);
    assert.equal(a1!.evaluated, 40);
    assert.equal(a1!.hits, 6);
  });

  it("returnerer null mapping-felter for orphan-alarmer (mapping-rad slettet)", async () => {
    await db.insert(connectorMappingAlerts).values({
      mappingId: orphanMappingId, connectorId: connectorBId,
      hitRate: 1000, evaluated: 30, hits: 3, thresholdBp: 5000,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-summary");
    assert.equal(res.status, 200);
    const body = res.body as { summaries: SummaryRow[] };
    const summaryB = body.summaries.find((s) => s.connectorId === connectorBId);
    assert.ok(summaryB);
    assert.equal(summaryB!.alertCount, 1);
    const orphan = summaryB!.alerts[0];
    assert.equal(orphan.mappingId, orphanMappingId);
    assert.equal(orphan.sourcePath, null);
    assert.equal(orphan.targetEvent, null);
    assert.equal(orphan.sourceEventType, null);
    // Snapshot-felter fra alarm-raden er fortsatt riktige
    assert.equal(orphan.evaluated, 30);
    assert.equal(orphan.hits, 3);
  });

  it("returnerer tom summaries-liste når alle alarmer er ryddet", async () => {
    // Ingen rader satt inn etter beforeEach — alarmtabellen for våre
    // connectors er tom.
    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-summary");
    assert.equal(res.status, 200);
    const body = res.body as { summaries: SummaryRow[] };
    const summaryA = body.summaries.find((s) => s.connectorId === connectorAId);
    const summaryB = body.summaries.find((s) => s.connectorId === connectorBId);
    assert.equal(summaryA, undefined, "Connector A skal ikke være med når den er frisk");
    assert.equal(summaryB, undefined, "Connector B skal ikke være med når den er frisk");
  });
});
