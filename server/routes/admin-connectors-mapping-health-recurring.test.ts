// Task #1002 — Tester for GET /api/admin/connectors/mappings/health-alerts/recurring.
// Verifiserer at endepunktet:
//   1) aggregerer historikk pr. (connectorId, mappingId) og rangerer
//      etter antall alarmer (desc) i et glidende vindu (default 7 dager)
//   2) inkluderer mapping-info (sourcePath, targetEvent, sourceEventType)
//      via join mot `webhook_mappings`, og returnerer null for orphan-rader
//   3) regner gjennomsnittlig varighet (resolvedAt - triggeredAt) i ms
//      og siste friskmeldingstidspunkt korrekt
//   4) ekskluderer rader som er eldre enn vinduet
//   5) returnerer tom items-liste når det ikke finnes historikk i vinduet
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
  connectorMappingAlertHistory,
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

interface RecurringItem {
  mappingId: string;
  connectorId: string;
  sourceEventType: string | null;
  sourcePath: string | null;
  targetEvent: string | null;
  isActive: boolean | null;
  alertCount: number;
  resolvedCount: number;
  ackedCount: number;
  avgDurationMs: number;
  lastResolvedAt: string | null;
  ackedAt: string | null;
  lastEventAt: string;
  status: "friskmeldt" | "kvittert";
}

interface RecurringResponse {
  items: RecurringItem[];
  days: number;
  limit: number;
  since: string;
  connectorId?: string | null;
  includeAcked: boolean;
}

describe("admin-connectors GET /mappings/health-alerts/recurring", { skip: SKIP }, () => {
  let connectorId = "";
  let hotMappingId = "";
  let coldMappingId = "";
  let orphanMappingId = "";

  before(async () => {
    delete process.env.CONNECTOR_MASTER_KEY;
    if (process.env.NODE_ENV === "production") process.env.NODE_ENV = "test";
    _resetCachedKeyForTests();

    clearRegistryForTests();
    registerConnector({
      kind: "data",
      provider: "recurring-test-stub",
      displayName: "Recurring-test-stub",
      description: "Stub",
      requiredConfigFields: [],
      supportsWebhooks: true,
      supportsTest: false,
      async testConnection() { return { ok: true }; },
    });

    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.provider, "recurring-test-stub"));

    const [c] = await db.insert(connectorsInstalled).values({
      kind: "data", provider: "recurring-test-stub",
      displayName: "Recurring-test connector", status: "active", config: {},
      frontId: "front-recurring",
    }).returning();
    connectorId = c.id;

    const [hot] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.hot",
      targetEvent: "x.hot", transform: "identity",
    }).returning();
    hotMappingId = hot.id;

    const [cold] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "order.created", sourcePath: "$.cold",
      targetEvent: "x.cold", transform: "identity",
    }).returning();
    coldMappingId = cold.id;

    const [orphan] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.orphan",
      targetEvent: "x.orphan", transform: "identity",
    }).returning();
    orphanMappingId = orphan.id;
    await db.delete(webhookMappings).where(eq(webhookMappings.id, orphanMappingId));
  });

  after(async () => {
    if (connectorId) {
      await db.delete(connectorMappingAlertHistory).where(
        inArray(connectorMappingAlertHistory.connectorId, [connectorId]),
      );
      await db.delete(webhookMappings).where(eq(webhookMappings.connectorId, connectorId));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, connectorId));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
    }
  });

  beforeEach(async () => {
    await db.delete(connectorMappingAlertHistory).where(
      eq(connectorMappingAlertHistory.connectorId, connectorId),
    );
    // Task #1013 — også rens aktive ack'ede alarmer mellom tester slik
    // at includeAcked-tester ikke lekker tilstand til hverandre.
    await db.delete(connectorMappingAlerts).where(
      eq(connectorMappingAlerts.connectorId, connectorId),
    );
  });

  it("rangerer mappinger etter antall historikk-rader og inkluderer mapping-info", async () => {
    const now = Date.now();
    // hotMapping: 3 alarmer i vinduet, varighet 1m / 2m / 3m → snitt = 2m
    const hotRows = [
      { trigOffsetSec: 60 * 60, durSec: 60 },
      { trigOffsetSec: 30 * 60, durSec: 120 },
      { trigOffsetSec: 10 * 60, durSec: 180 },
    ];
    for (const r of hotRows) {
      const trig = new Date(now - r.trigOffsetSec * 1000);
      const resolved = new Date(trig.getTime() + r.durSec * 1000);
      await db.insert(connectorMappingAlertHistory).values({
        mappingId: hotMappingId,
        connectorId,
        thresholdBp: 5000,
        hitRateAtTriggerBp: 1000,
        hitRateAtRecoveryBp: 6000,
        evaluatedAtTrigger: 20,
        hitsAtTrigger: 2,
        evaluatedAtRecovery: 20,
        hitsAtRecovery: 12,
        triggeredAt: trig,
        resolvedAt: resolved,
      });
    }
    // coldMapping: 1 alarm
    {
      const trig = new Date(now - 2 * 60 * 60 * 1000);
      const resolved = new Date(trig.getTime() + 30 * 1000);
      await db.insert(connectorMappingAlertHistory).values({
        mappingId: coldMappingId,
        connectorId,
        thresholdBp: 5000,
        hitRateAtTriggerBp: 2000,
        hitRateAtRecoveryBp: 7000,
        evaluatedAtTrigger: 10,
        hitsAtTrigger: 2,
        evaluatedAtRecovery: 10,
        hitsAtRecovery: 7,
        triggeredAt: trig,
        resolvedAt: resolved,
      });
    }

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    assert.equal(body.days, 7);
    assert.equal(body.includeAcked, false, "default skal være includeAcked=false");
    const ours = body.items.filter((i) => i.connectorId === connectorId);
    assert.equal(ours.length, 2, "begge våre mappinger skal vises");
    // Hot rangeres først pga. høyere alertCount
    assert.equal(ours[0].mappingId, hotMappingId);
    assert.equal(ours[0].alertCount, 3);
    assert.equal(ours[0].resolvedCount, 3, "alle 3 er friskmeldte");
    assert.equal(ours[0].ackedCount, 0, "ingen acked når includeAcked=false");
    assert.equal(ours[0].status, "friskmeldt");
    assert.equal(ours[0].sourcePath, "$.hot");
    assert.equal(ours[0].targetEvent, "x.hot");
    assert.equal(ours[0].sourceEventType, "*");
    // Snitt-varighet = (60+120+180)/3 = 120s = 120000ms (toleranse for ms-presisjon)
    assert.ok(Math.abs(ours[0].avgDurationMs - 120000) < 100, `forventet snitt ≈ 120000ms, fikk ${ours[0].avgDurationMs}`);
    assert.ok(ours[0].lastResolvedAt, "skal ha lastResolvedAt for friskmeldte rader");
    // Cold på rad 2
    assert.equal(ours[1].mappingId, coldMappingId);
    assert.equal(ours[1].alertCount, 1);
    assert.equal(ours[1].status, "friskmeldt");
    assert.ok(Math.abs(ours[1].avgDurationMs - 30000) < 100);
  });

  it("returnerer null mapping-felter for orphan-rader", async () => {
    const trig = new Date(Date.now() - 60 * 60 * 1000);
    const resolved = new Date(trig.getTime() + 60 * 1000);
    await db.insert(connectorMappingAlertHistory).values({
      mappingId: orphanMappingId,
      connectorId,
      thresholdBp: 5000,
      hitRateAtTriggerBp: 1000,
      hitRateAtRecoveryBp: 6000,
      evaluatedAtTrigger: 20,
      hitsAtTrigger: 2,
      evaluatedAtRecovery: 20,
      hitsAtRecovery: 12,
      triggeredAt: trig,
      resolvedAt: resolved,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    const orphan = body.items.find((i) => i.mappingId === orphanMappingId);
    assert.ok(orphan, "orphan-rad skal være med");
    assert.equal(orphan!.sourcePath, null);
    assert.equal(orphan!.targetEvent, null);
    assert.equal(orphan!.sourceEventType, null);
    assert.equal(orphan!.isActive, null);
    assert.equal(orphan!.alertCount, 1);
  });

  it("ekskluderer rader eldre enn vinduet (days)", async () => {
    // Én rad innenfor 24t, én rad 5 dager gammel.
    const recentTrig = new Date(Date.now() - 60 * 60 * 1000);
    const recentResolved = new Date(recentTrig.getTime() + 60 * 1000);
    const oldTrig = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const oldResolved = new Date(oldTrig.getTime() + 60 * 1000);
    await db.insert(connectorMappingAlertHistory).values([
      {
        mappingId: hotMappingId, connectorId,
        thresholdBp: 5000, hitRateAtTriggerBp: 1000, hitRateAtRecoveryBp: 6000,
        evaluatedAtTrigger: 20, hitsAtTrigger: 2,
        evaluatedAtRecovery: 20, hitsAtRecovery: 12,
        triggeredAt: recentTrig, resolvedAt: recentResolved,
      },
      {
        mappingId: hotMappingId, connectorId,
        thresholdBp: 5000, hitRateAtTriggerBp: 1000, hitRateAtRecoveryBp: 6000,
        evaluatedAtTrigger: 20, hitsAtTrigger: 2,
        evaluatedAtRecovery: 20, hitsAtRecovery: 12,
        triggeredAt: oldTrig, resolvedAt: oldResolved,
      },
    ]);

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring?days=1");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    assert.equal(body.days, 1);
    const hot = body.items.find((i) => i.mappingId === hotMappingId);
    assert.ok(hot, "hot-mapping skal være med (én rad innenfor 24t)");
    assert.equal(hot!.alertCount, 1, "kun raden innenfor 24t skal telles");
  });

  it("returnerer tom items-liste når det ikke er historikk i vinduet", async () => {
    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    const ours = body.items.filter((i) => i.connectorId === connectorId);
    assert.equal(ours.length, 0);
  });

  it("filtrerer aggregeringen til én connector når ?connectorId= er satt (Task #1010)", async () => {
    // Sett opp en ekstra connector med egen mapping og historikk slik at vi
    // kan verifisere at filteret faktisk ekskluderer fremmede connectors.
    const [other] = await db.insert(connectorsInstalled).values({
      kind: "data", provider: "recurring-test-stub",
      displayName: "Recurring-test connector #2", status: "active", config: {},
      frontId: "front-recurring-2",
    }).returning();
    const [otherMapping] = await db.insert(webhookMappings).values({
      connectorId: other.id, sourceEventType: "*", sourcePath: "$.other",
      targetEvent: "x.other", transform: "identity",
    }).returning();
    try {
      const now = Date.now();
      // Vår connector: 2 alarmer på hot
      for (const offset of [3600, 1800]) {
        const trig = new Date(now - offset * 1000);
        await db.insert(connectorMappingAlertHistory).values({
          mappingId: hotMappingId, connectorId,
          thresholdBp: 5000, hitRateAtTriggerBp: 1000, hitRateAtRecoveryBp: 6000,
          evaluatedAtTrigger: 20, hitsAtTrigger: 2,
          evaluatedAtRecovery: 20, hitsAtRecovery: 12,
          triggeredAt: trig, resolvedAt: new Date(trig.getTime() + 60_000),
        });
      }
      // Annen connector: 5 alarmer (ville dominert topp-listen uten filter)
      for (let i = 0; i < 5; i++) {
        const trig = new Date(now - (1000 + i * 60) * 1000);
        await db.insert(connectorMappingAlertHistory).values({
          mappingId: otherMapping.id, connectorId: other.id,
          thresholdBp: 5000, hitRateAtTriggerBp: 1000, hitRateAtRecoveryBp: 6000,
          evaluatedAtTrigger: 20, hitsAtTrigger: 2,
          evaluatedAtRecovery: 20, hitsAtRecovery: 12,
          triggeredAt: trig, resolvedAt: new Date(trig.getTime() + 60_000),
        });
      }

      const app = makeApp();

      // Uten filter: begge connectors skal være med.
      const allRes = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring");
      assert.equal(allRes.status, 200);
      const allBody = allRes.body as RecurringResponse;
      const allConnectorIds = new Set(allBody.items.map((i) => i.connectorId));
      assert.ok(allConnectorIds.has(connectorId), "vår connector skal vises uten filter");
      assert.ok(allConnectorIds.has(other.id), "annen connector skal vises uten filter");
      assert.equal(allBody.connectorId ?? null, null, "uten filter skal connectorId i responsen være null");

      // Med filter: kun vår connector.
      const filteredRes = await getJson(
        app,
        `/api/admin/connectors/mappings/health-alerts/recurring?connectorId=${connectorId}`,
      );
      assert.equal(filteredRes.status, 200);
      const filteredBody = filteredRes.body as RecurringResponse;
      assert.equal(filteredBody.connectorId, connectorId, "responsen ekkoer filter-input");
      assert.ok(filteredBody.items.length > 0, "minst én rad skal matche");
      for (const item of filteredBody.items) {
        assert.equal(item.connectorId, connectorId, "ingen rader fra andre connectors");
      }
      const hot = filteredBody.items.find((i) => i.mappingId === hotMappingId);
      assert.ok(hot, "hot-mapping skal være med under filteret");
      assert.equal(hot!.alertCount, 2);

      // Tom connectorId-streng skal behandles som "alle".
      const emptyFilterRes = await getJson(
        app,
        "/api/admin/connectors/mappings/health-alerts/recurring?connectorId=",
      );
      assert.equal(emptyFilterRes.status, 200);
      const emptyBody = emptyFilterRes.body as RecurringResponse;
      assert.equal(emptyBody.connectorId ?? null, null, "tom streng = ingen filter");
      const emptyConnectorIds = new Set(emptyBody.items.map((i) => i.connectorId));
      assert.ok(emptyConnectorIds.has(other.id), "annen connector skal være med ved tom filter-streng");
    } finally {
      await db.delete(connectorMappingAlertHistory).where(
        eq(connectorMappingAlertHistory.connectorId, other.id),
      );
      await db.delete(webhookMappings).where(eq(webhookMappings.connectorId, other.id));
      await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, other.id));
      await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, other.id));
    }
  });

  it("klemmer days/limit-parametre til lovlig område", async () => {
    const app = makeApp();
    const res1 = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring?days=9999&limit=9999");
    assert.equal(res1.status, 200);
    const body1 = res1.body as RecurringResponse;
    assert.equal(body1.days, 90, "days clampes til 90");
    assert.equal(body1.limit, 50, "limit clampes til 50");

    const res2 = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring?days=foo&limit=bar");
    assert.equal(res2.status, 200);
    const body2 = res2.body as RecurringResponse;
    assert.equal(body2.days, 7, "days faller tilbake til default ved ugyldig input");
    assert.equal(body2.limit, 10, "limit faller tilbake til default ved ugyldig input");
  });

  // -----------------------------------------------------------------
  // Task #1013 — includeAcked-toggle. Aktive ack'ede alarmer fra
  // connector_mapping_alerts (ackedAt IS NOT NULL) skal slås sammen med
  // historikken når toggle er PÅ. Default-spørringen skal forbli ren
  // friskmeldt-historikk for bakoverkompatibilitet.
  // -----------------------------------------------------------------
  it("ekskluderer aktive ack'ede alarmer som default (kun friskmeldt historikk)", async () => {
    // En aktiv ack'et alarm for coldMapping — ingen historikk i vinduet.
    const trig = new Date(Date.now() - 60 * 60 * 1000);
    const ackedAt = new Date(Date.now() - 30 * 60 * 1000);
    await db.insert(connectorMappingAlerts).values({
      mappingId: coldMappingId,
      connectorId,
      hitRate: 1000,
      evaluated: 20,
      hits: 2,
      thresholdBp: 5000,
      triggeredAt: trig,
      ackedAt,
      ackedBy: "drift",
      ackComment: "venter på leverandør",
      snoozeUntil: null,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    assert.equal(body.includeAcked, false);
    const ours = body.items.filter((i) => i.connectorId === connectorId);
    assert.equal(ours.length, 0, "default-spørring skal ikke ta med ack'ede alarmer");
  });

  it("inkluderer aktive ack'ede alarmer når ?includeAcked=1 og merker dem 'kvittert'", async () => {
    // hotMapping: 2 friskmeldte alarmer i vinduet
    const now = Date.now();
    for (const offset of [60 * 60, 30 * 60]) {
      const trig = new Date(now - offset * 1000);
      const resolved = new Date(trig.getTime() + 60 * 1000);
      await db.insert(connectorMappingAlertHistory).values({
        mappingId: hotMappingId, connectorId,
        thresholdBp: 5000, hitRateAtTriggerBp: 1000, hitRateAtRecoveryBp: 6000,
        evaluatedAtTrigger: 20, hitsAtTrigger: 2,
        evaluatedAtRecovery: 20, hitsAtRecovery: 12,
        triggeredAt: trig, resolvedAt: resolved,
      });
    }
    // coldMapping: 0 historikk, 1 aktiv ack'et alarm
    const coldTrig = new Date(now - 60 * 60 * 1000);
    const coldAcked = new Date(now - 20 * 60 * 1000);
    await db.insert(connectorMappingAlerts).values({
      mappingId: coldMappingId,
      connectorId,
      hitRate: 1500,
      evaluated: 20,
      hits: 3,
      thresholdBp: 5000,
      triggeredAt: coldTrig,
      ackedAt: coldAcked,
      ackedBy: "drift",
      ackComment: null,
      snoozeUntil: null,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring?includeAcked=1");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    assert.equal(body.includeAcked, true);
    const ours = body.items.filter((i) => i.connectorId === connectorId);
    assert.equal(ours.length, 2, "begge mappinger skal vises (én friskmeldt, én ack'et)");

    const hot = ours.find((i) => i.mappingId === hotMappingId)!;
    assert.equal(hot.alertCount, 2);
    assert.equal(hot.resolvedCount, 2);
    assert.equal(hot.ackedCount, 0);
    assert.equal(hot.status, "friskmeldt");
    assert.ok(hot.lastResolvedAt, "friskmeldt rad skal ha lastResolvedAt");

    const cold = ours.find((i) => i.mappingId === coldMappingId)!;
    assert.equal(cold.alertCount, 1);
    assert.equal(cold.resolvedCount, 0);
    assert.equal(cold.ackedCount, 1);
    assert.equal(cold.status, "kvittert");
    assert.equal(cold.lastResolvedAt, null, "ack'et rad uten historikk skal ha null lastResolvedAt");
    assert.ok(cold.ackedAt, "ack'et rad skal ha ackedAt");
    assert.ok(cold.lastEventAt, "lastEventAt skal alltid være satt");
  });

  it("slår sammen historikk og aktiv ack for samme mapping (status='kvittert')", async () => {
    // hotMapping: 1 friskmeldt + 1 aktiv ack — alertCount = 2, status = kvittert
    const now = Date.now();
    const trig1 = new Date(now - 60 * 60 * 1000);
    const resolved1 = new Date(trig1.getTime() + 60 * 1000);
    await db.insert(connectorMappingAlertHistory).values({
      mappingId: hotMappingId, connectorId,
      thresholdBp: 5000, hitRateAtTriggerBp: 1000, hitRateAtRecoveryBp: 6000,
      evaluatedAtTrigger: 20, hitsAtTrigger: 2,
      evaluatedAtRecovery: 20, hitsAtRecovery: 12,
      triggeredAt: trig1, resolvedAt: resolved1,
    });
    const trig2 = new Date(now - 30 * 60 * 1000);
    const ackedAt = new Date(now - 15 * 60 * 1000);
    await db.insert(connectorMappingAlerts).values({
      mappingId: hotMappingId,
      connectorId,
      hitRate: 1200,
      evaluated: 20,
      hits: 2,
      thresholdBp: 5000,
      triggeredAt: trig2,
      ackedAt,
      ackedBy: "drift",
      ackComment: null,
      snoozeUntil: null,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring?includeAcked=1");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    const hot = body.items.find((i) => i.mappingId === hotMappingId)!;
    assert.ok(hot, "sammenslått rad skal være med");
    assert.equal(hot.alertCount, 2, "skal telle både friskmeldt og acked");
    assert.equal(hot.resolvedCount, 1);
    assert.equal(hot.ackedCount, 1);
    assert.equal(hot.status, "kvittert", "aktiv ack overstyrer status til 'kvittert'");
    assert.ok(hot.lastResolvedAt, "skal beholde lastResolvedAt fra historikken");
    assert.ok(hot.ackedAt, "skal vise når raden ble kvittert");
  });

  it("ignorerer ack'ede alarmer utløst utenfor vinduet", async () => {
    // En ack'et alarm som ble utløst for 5 dager siden — skal ikke
    // dukke opp i et 24t-vindu selv med includeAcked=1.
    const oldTrig = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
    const oldAcked = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
    await db.insert(connectorMappingAlerts).values({
      mappingId: coldMappingId,
      connectorId,
      hitRate: 1500,
      evaluated: 20,
      hits: 3,
      thresholdBp: 5000,
      triggeredAt: oldTrig,
      ackedAt: oldAcked,
      ackedBy: "drift",
      ackComment: null,
      snoozeUntil: null,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring?days=1&includeAcked=1");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    const ours = body.items.filter((i) => i.connectorId === connectorId);
    assert.equal(ours.length, 0, "gammel ack'et alarm skal være utenfor 24t-vinduet");
  });

  it("ignorerer aktive alarmer som ikke er ack'et (ackedAt = null)", async () => {
    // Aktiv alarm uten ack — skal aldri telle med, selv med includeAcked=1.
    const trig = new Date(Date.now() - 30 * 60 * 1000);
    await db.insert(connectorMappingAlerts).values({
      mappingId: coldMappingId,
      connectorId,
      hitRate: 1000,
      evaluated: 20,
      hits: 2,
      thresholdBp: 5000,
      triggeredAt: trig,
      ackedAt: null,
      ackedBy: null,
      ackComment: null,
      snoozeUntil: null,
    });

    const app = makeApp();
    const res = await getJson(app, "/api/admin/connectors/mappings/health-alerts/recurring?includeAcked=1");
    assert.equal(res.status, 200);
    const body = res.body as RecurringResponse;
    const ours = body.items.filter((i) => i.connectorId === connectorId);
    assert.equal(ours.length, 0, "ikke-ack'ede alarmer skal aldri telle i topp-listen");
  });
});
