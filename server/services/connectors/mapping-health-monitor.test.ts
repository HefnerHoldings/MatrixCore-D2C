// Task #513 — Tester for mapping-health-monitor.
//
// Verifiserer at:
//   1) Monitoren oppdager regler som faller under terskel og oppretter
//      både admin-notification og en alarm-rad i `connector_mapping_alerts`.
//   2) Andre kjøring sender IKKE ny notification så lenge alarm-raden
//      finnes (de-dup-kravet).
//   3) Når regelen friskner over recovery-buffer sendes en
//      "friskmeldt"-notification og alarm-raden slettes.
//   4) Regler under minimum-sample-tersklen hopper over varsling.
//
// Krever DATABASE_URL og at connector-tabellene + admin_notifications
// finnes (samme forutsetning som de andre admin-connectors-testene).

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { eq, and } from "drizzle-orm";

import { db } from "../../db";
import {
  connectorsInstalled,
  connectorAuditLog,
  connectorMappingAlerts,
  connectorMappingAlertHistory,
  webhookMappings,
  webhookInbox,
} from "@shared/schema/connectors";
import { adminNotifications } from "@shared/schema/system";
import {
  runMappingHealthMonitor,
  cleanupMappingAlertHistory,
  _resetHistoryCleanupRateLimitForTests,
} from "./mapping-health-monitor";

const HAS_DB = !!process.env.DATABASE_URL;
const SKIP = HAS_DB ? false : "DATABASE_URL ikke satt — hopper over";

describe("mapping-health-monitor", { skip: SKIP }, () => {
  let connectorId = "";
  let unhealthyMappingId = "";
  let healthyMappingId = "";
  let smallSampleMappingId = "";

  before(async () => {
    process.env.CONNECTOR_MAPPING_HEALTH_THRESHOLD = "0.5";
    process.env.CONNECTOR_MAPPING_HEALTH_MIN_SAMPLES = "20";
    process.env.CONNECTOR_MAPPING_HEALTH_RECOVERY_BUFFER = "0.05";

    const [row] = await db.insert(connectorsInstalled).values({
      kind: "data",
      provider: "monitor-test-stub",
      displayName: "Monitor-test",
      status: "active",
      config: {},
    }).returning();
    connectorId = row.id;

    // Tre regler:
    //  - unhealthy: $.missing — alle inbox-poster mangler dette feltet
    //  - healthy:   $.id — alle inbox-poster har det
    //  - smallSample: $.something_specific scoped til "specific" event-type,
    //    så den vil bli evaluert mot få (eller ingen) inbox-poster
    const [u] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.missing",
      targetEvent: "customer.email", transform: "identity",
    }).returning();
    const [h] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "*", sourcePath: "$.id",
      targetEvent: "event.id", transform: "identity",
    }).returning();
    const [s] = await db.insert(webhookMappings).values({
      connectorId, sourceEventType: "very.specific.never.matches",
      sourcePath: "$.x", targetEvent: "x", transform: "identity",
    }).returning();
    unhealthyMappingId = u.id;
    healthyMappingId = h.id;
    smallSampleMappingId = s.id;

    // 25 webhook-poster — alle har $.id, ingen har $.missing.
    const items = Array.from({ length: 25 }, (_, i) => ({
      connectorId, kind: "data", provider: "monitor-test-stub",
      externalEventId: `monitor-evt-${i}`,
      eventType: "order.created", status: "processed",
      rawPayload: { id: `id-${i}`, foo: i } as unknown as object,
    }));
    await db.insert(webhookInbox).values(items);
  });

  after(async () => {
    if (!connectorId) return;
    await db.delete(connectorMappingAlerts).where(eq(connectorMappingAlerts.connectorId, connectorId));
    await db.delete(connectorMappingAlertHistory).where(eq(connectorMappingAlertHistory.connectorId, connectorId));
    await db.delete(webhookInbox).where(eq(webhookInbox.connectorId, connectorId));
    await db.delete(webhookMappings).where(eq(webhookMappings.connectorId, connectorId));
    await db.delete(connectorAuditLog).where(eq(connectorAuditLog.connectorId, connectorId));
    await db.delete(connectorsInstalled).where(eq(connectorsInstalled.id, connectorId));
    await db.delete(adminNotifications).where(eq(adminNotifications.type, "connector_mapping_health"));
  });

  beforeEach(async () => {
    // Hver test starter fra ren tilstand for varsler/alarmer slik at vi
    // kan måle hva monitoren gjør i en gitt kjøring.
    await db.delete(connectorMappingAlerts).where(eq(connectorMappingAlerts.connectorId, connectorId));
    await db.delete(connectorMappingAlertHistory).where(eq(connectorMappingAlertHistory.connectorId, connectorId));
    await db.delete(adminNotifications).where(eq(adminNotifications.type, "connector_mapping_health"));
  });

  it("oppretter alarm + admin-notification første gang en regel faller under terskel", async () => {
    const summary = await runMappingHealthMonitor();
    assert.ok(summary.scannedConnectors >= 1);
    assert.ok(summary.scannedMappings >= 2, "skal scanne aktive mappinger");
    assert.equal(summary.newAlerts, 1, "kun unhealthy-mappingen skal utløse alarm");
    assert.equal(summary.recoveries, 0);

    const alerts = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(alerts.length, 1, "alarm-rad skal være persistert");
    assert.equal(alerts[0].evaluated, 25);
    assert.equal(alerts[0].hits, 0);
    assert.equal(alerts[0].hitRate, 0);
    assert.equal(alerts[0].thresholdBp, 5000);

    const notifs = await db.select().from(adminNotifications)
      .where(eq(adminNotifications.type, "connector_mapping_health"));
    assert.equal(notifs.length, 1, "admin-notification skal være sendt");
    assert.match(notifs[0].title, /ute av synk/i);
    assert.match(notifs[0].title, /Monitor-test/);
    assert.match(notifs[0].message, /\$\.missing/);

    // Healthy-mappingen skal aldri ha alarm
    const healthyAlerts = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, healthyMappingId));
    assert.equal(healthyAlerts.length, 0);

    // Small-sample-mappingen blir evaluert mot 0 webhooks (eventType
    // matcher ingen inbox-poster) og skal derfor heller ikke utløse alarm.
    const smallAlerts = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, smallSampleMappingId));
    assert.equal(smallAlerts.length, 0);
  });

  it("dedupes: andre kjøring sender ikke ny notification mens alarm-raden finnes", async () => {
    // Første kjøring: utløser alarm
    const first = await runMappingHealthMonitor();
    assert.equal(first.newAlerts, 1);

    const notifAfterFirst = await db.select().from(adminNotifications)
      .where(eq(adminNotifications.type, "connector_mapping_health"));
    assert.equal(notifAfterFirst.length, 1);

    // Andre kjøring uten endringer: ingen ny notification, men "stillAlerting"
    const second = await runMappingHealthMonitor();
    assert.equal(second.newAlerts, 0);
    assert.equal(second.stillAlerting, 1);

    const notifAfterSecond = await db.select().from(adminNotifications)
      .where(eq(adminNotifications.type, "connector_mapping_health"));
    assert.equal(notifAfterSecond.length, 1, "ingen ekstra notification skal være laget");

    const stillAlert = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(stillAlert.length, 1, "alarm-raden skal fortsatt finnes");
  });

  it("sender 'friskmeldt'-varsel og rydder alarm-raden når mappingen friskner", async () => {
    // Utløs alarm
    await runMappingHealthMonitor();
    const alertsBefore = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(alertsBefore.length, 1);

    // Friskmeld regelen ved å oppdatere sourcePath til noe som treffer alle
    // payloads (alle inbox-poster har $.id).
    await db.update(webhookMappings)
      .set({ sourcePath: "$.id" })
      .where(eq(webhookMappings.id, unhealthyMappingId));

    const recovery = await runMappingHealthMonitor();
    assert.equal(recovery.recoveries, 1, "skal registrere friskmelding");
    assert.equal(recovery.newAlerts, 0);

    const alertsAfter = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(alertsAfter.length, 0, "alarm-raden skal være slettet");

    const notifs = await db.select().from(adminNotifications)
      .where(eq(adminNotifications.type, "connector_mapping_health"));
    // Forventer 2 totalt: én alarm fra første kjøring + én friskmeldt
    assert.equal(notifs.length, 2);
    const recoveryNotif = notifs.find((n) => /friskmeldt/i.test(n.title));
    assert.ok(recoveryNotif, "friskmeldt-notification skal være sendt");

    // Task #989 — historikk-rad skal være skrevet før den aktive alarm-raden
    // ble slettet, slik at drift kan se mønstre i Mapping-helse-fanen.
    const history = await db.select().from(connectorMappingAlertHistory)
      .where(eq(connectorMappingAlertHistory.mappingId, unhealthyMappingId));
    assert.equal(history.length, 1, "historikk-rad skal være persistert");
    assert.equal(history[0].connectorId, connectorId);
    assert.equal(history[0].thresholdBp, 5000);
    // Trigger-snapshot speilet fra alarm-raden (0/25 hits)
    assert.equal(history[0].hitRateAtTriggerBp, 0);
    assert.equal(history[0].evaluatedAtTrigger, 25);
    assert.equal(history[0].hitsAtTrigger, 0);
    // Recovery-snapshot fra denne kjøringen (alle 25 treffer på $.id)
    assert.equal(history[0].hitRateAtRecoveryBp, 10_000);
    assert.equal(history[0].evaluatedAtRecovery, 25);
    assert.equal(history[0].hitsAtRecovery, 25);
    assert.ok(history[0].triggeredAt instanceof Date);
    assert.ok(history[0].resolvedAt instanceof Date);
    assert.ok(
      history[0].resolvedAt.getTime() >= history[0].triggeredAt.getTime(),
      "resolvedAt skal være etter triggeredAt",
    );

    // Reset for neste test: gjør regelen unhealthy igjen
    await db.update(webhookMappings)
      .set({ sourcePath: "$.missing" })
      .where(eq(webhookMappings.id, unhealthyMappingId));
  });

  it("hopper over regler som ikke har nok evaluerte webhooks (under min-sample)", async () => {
    // Sett min-sample over antall poster (vi har 25). Ingen alarmer skal trigges.
    process.env.CONNECTOR_MAPPING_HEALTH_MIN_SAMPLES = "100";
    try {
      const summary = await runMappingHealthMonitor();
      assert.equal(summary.newAlerts, 0, "ingen alarm når sample er for liten");
      const alerts = await db.select().from(connectorMappingAlerts)
        .where(eq(connectorMappingAlerts.connectorId, connectorId));
      assert.equal(alerts.length, 0);
    } finally {
      process.env.CONNECTOR_MAPPING_HEALTH_MIN_SAMPLES = "20";
    }
  });

  it("rydder gamle mapping-alarm-historikk-rader (Task #1003)", async () => {
    // Sett retention til 30 dager for testen.
    process.env.CONNECTOR_MAPPING_HEALTH_HISTORY_DAYS = "30";
    _resetHistoryCleanupRateLimitForTests();
    try {
      const now = Date.now();
      // Sett inn tre historikk-rader: én gammel (90 dager), én akkurat på
      // grensen (29 dager — innenfor retention) og én fersk.
      const oldRow = new Date(now - 90 * 24 * 60 * 60 * 1000);
      const recentRow = new Date(now - 29 * 24 * 60 * 60 * 1000);
      const freshRow = new Date(now - 1 * 60 * 60 * 1000);
      await db.insert(connectorMappingAlertHistory).values([
        {
          mappingId: unhealthyMappingId,
          connectorId,
          thresholdBp: 5000,
          hitRateAtTriggerBp: 0,
          hitRateAtRecoveryBp: 10_000,
          evaluatedAtTrigger: 25,
          hitsAtTrigger: 0,
          evaluatedAtRecovery: 25,
          hitsAtRecovery: 25,
          triggeredAt: new Date(oldRow.getTime() - 60_000),
          resolvedAt: oldRow,
        },
        {
          mappingId: unhealthyMappingId,
          connectorId,
          thresholdBp: 5000,
          hitRateAtTriggerBp: 0,
          hitRateAtRecoveryBp: 10_000,
          evaluatedAtTrigger: 25,
          hitsAtTrigger: 0,
          evaluatedAtRecovery: 25,
          hitsAtRecovery: 25,
          triggeredAt: new Date(recentRow.getTime() - 60_000),
          resolvedAt: recentRow,
        },
        {
          mappingId: unhealthyMappingId,
          connectorId,
          thresholdBp: 5000,
          hitRateAtTriggerBp: 0,
          hitRateAtRecoveryBp: 10_000,
          evaluatedAtTrigger: 25,
          hitsAtTrigger: 0,
          evaluatedAtRecovery: 25,
          hitsAtRecovery: 25,
          triggeredAt: new Date(freshRow.getTime() - 60_000),
          resolvedAt: freshRow,
        },
      ]);

      const beforeAll = await db.select().from(connectorMappingAlertHistory)
        .where(eq(connectorMappingAlertHistory.connectorId, connectorId));
      assert.equal(beforeAll.length, 3, "tre historikk-rader skal være satt inn");

      const deleted = await cleanupMappingAlertHistory({ force: true });
      assert.equal(deleted, 1, "kun den 90 dager gamle raden skal slettes");

      const remaining = await db.select().from(connectorMappingAlertHistory)
        .where(eq(connectorMappingAlertHistory.connectorId, connectorId));
      assert.equal(remaining.length, 2, "to rader innenfor retention skal være igjen");
      // Resterende rader skal være de to nyeste (resolvedAt innenfor 30 dager).
      const resolvedAts = remaining.map((r) => r.resolvedAt.getTime()).sort();
      assert.equal(resolvedAts[0], recentRow.getTime());
      assert.equal(resolvedAts[1], freshRow.getTime());
    } finally {
      delete process.env.CONNECTOR_MAPPING_HEALTH_HISTORY_DAYS;
      _resetHistoryCleanupRateLimitForTests();
    }
  });

  it("rate-limiter cleanup-jobben slik at den ikke kjører på hvert monitor-kall", async () => {
    process.env.CONNECTOR_MAPPING_HEALTH_HISTORY_DAYS = "30";
    _resetHistoryCleanupRateLimitForTests();
    try {
      // Sett inn én gammel rad
      const oldRow = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
      await db.insert(connectorMappingAlertHistory).values({
        mappingId: unhealthyMappingId,
        connectorId,
        thresholdBp: 5000,
        hitRateAtTriggerBp: 0,
        hitRateAtRecoveryBp: 10_000,
        evaluatedAtTrigger: 25,
        hitsAtTrigger: 0,
        evaluatedAtRecovery: 25,
        hitsAtRecovery: 25,
        triggeredAt: new Date(oldRow.getTime() - 60_000),
        resolvedAt: oldRow,
      });

      // Første kjøring — skal slette raden
      const first = await cleanupMappingAlertHistory();
      assert.equal(first, 1, "første kjøring skal slette gammel rad");

      // Sett inn en ny gammel rad
      const oldRow2 = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
      await db.insert(connectorMappingAlertHistory).values({
        mappingId: unhealthyMappingId,
        connectorId,
        thresholdBp: 5000,
        hitRateAtTriggerBp: 0,
        hitRateAtRecoveryBp: 10_000,
        evaluatedAtTrigger: 25,
        hitsAtTrigger: 0,
        evaluatedAtRecovery: 25,
        hitsAtRecovery: 25,
        triggeredAt: new Date(oldRow2.getTime() - 60_000),
        resolvedAt: oldRow2,
      });

      // Andre kjøring uten force — skal hoppes over pga. rate-limit
      const second = await cleanupMappingAlertHistory();
      assert.equal(second, 0, "andre kjøring skal hoppe over pga. rate-limit");

      const stillThere = await db.select().from(connectorMappingAlertHistory)
        .where(eq(connectorMappingAlertHistory.connectorId, connectorId));
      assert.equal(stillThere.length, 1, "raden skal fortsatt være der etter rate-limited kjøring");

      // Med force=true skal den kjøre uansett
      const forced = await cleanupMappingAlertHistory({ force: true });
      assert.equal(forced, 1, "force-kjøring skal slette uansett rate-limit");
    } finally {
      delete process.env.CONNECTOR_MAPPING_HEALTH_HISTORY_DAYS;
      _resetHistoryCleanupRateLimitForTests();
    }
  });

  it("sender påminnelse + nullstiller ack når snooze er utløpt og regelen fortsatt er under terskel (Task #999)", async () => {
    // Utløs alarm
    await runMappingHealthMonitor();
    const before = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(before.length, 1, "alarm-rad skal eksistere");

    // Drift kvitterer ut alarmen med en snooze som allerede er utløpt
    // (simulerer at de snoozet for 24t for 25t siden).
    const ackedAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
    const snoozeUntil = new Date(Date.now() - 60 * 60 * 1000);
    await db
      .update(connectorMappingAlerts)
      .set({
        ackedAt,
        ackedBy: "drift-user",
        ackComment: "varslet leverandør",
        snoozeUntil,
      })
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));

    // Tøm tidligere notifications for å måle bare det monitor-kjøringen gjør.
    await db.delete(adminNotifications).where(eq(adminNotifications.type, "connector_mapping_health"));

    const summary = await runMappingHealthMonitor();
    assert.equal(summary.snoozeExpiredReminders, 1, "skal telle påminnelse for utløpt snooze");
    assert.equal(summary.newAlerts, 0, "ikke en ny alarm — samme mapping");
    assert.equal(summary.recoveries, 0, "ikke friskmeldt — fortsatt under terskel");

    const after = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(after.length, 1, "alarm-raden skal fortsatt finnes");
    assert.equal(after[0].ackedAt, null, "ackedAt skal være nullstilt");
    assert.equal(after[0].ackedBy, null, "ackedBy skal være nullstilt");
    assert.equal(after[0].ackComment, null, "ackComment skal være nullstilt");
    assert.equal(after[0].snoozeUntil, null, "snoozeUntil skal være nullstilt");
    assert.ok(
      after[0].triggeredAt.getTime() > before[0].triggeredAt.getTime(),
      "triggeredAt skal være oppdatert til ny verdi",
    );

    const notifs = await db.select().from(adminNotifications)
      .where(eq(adminNotifications.type, "connector_mapping_health"));
    assert.equal(notifs.length, 1, "én påminnelses-notification skal være sendt");
    assert.match(notifs[0].title, /snooze utløpt/i);
    assert.match(notifs[0].title, /Monitor-test/);
    assert.match(notifs[0].message, /\$\.missing/);

    // En ny monitor-kjøring uten ny ack skal ikke sende ny påminnelse —
    // alarmen er nå "fersk" og skal de-dupes som vanlig stillAlerting.
    await db.delete(adminNotifications).where(eq(adminNotifications.type, "connector_mapping_health"));
    const followUp = await runMappingHealthMonitor();
    assert.equal(followUp.snoozeExpiredReminders, 0, "ingen ny påminnelse uten ny snooze");
    assert.equal(followUp.stillAlerting, 1);
    const followUpNotifs = await db.select().from(adminNotifications)
      .where(eq(adminNotifications.type, "connector_mapping_health"));
    assert.equal(followUpNotifs.length, 0, "ingen ekstra notification");
  });

  it("rydder bort alarm-rad og ack-status ved friskmelding etter snooze (Task #999)", async () => {
    // Utløs alarm + kvitter med snooze som er utløpt
    await runMappingHealthMonitor();
    await db
      .update(connectorMappingAlerts)
      .set({
        ackedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
        ackedBy: "drift-user",
        ackComment: "ser på det",
        snoozeUntil: new Date(Date.now() - 60 * 60 * 1000),
      })
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));

    // Friskmeld regelen før neste monitor-kjøring — recovery-stien skal
    // vinne over snooze-expiry-stien (ikke isUnhealthy lenger).
    await db.update(webhookMappings)
      .set({ sourcePath: "$.id" })
      .where(eq(webhookMappings.id, unhealthyMappingId));

    await db.delete(adminNotifications).where(eq(adminNotifications.type, "connector_mapping_health"));

    const summary = await runMappingHealthMonitor();
    assert.equal(summary.recoveries, 1, "skal friskmeldes selv om snoozen var utløpt");
    assert.equal(summary.snoozeExpiredReminders, 0, "ingen påminnelse — regelen er frisk");

    const after = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(after.length, 0, "alarm-raden (med ack-feltene) skal være ryddet bort");

    const notifs = await db.select().from(adminNotifications)
      .where(eq(adminNotifications.type, "connector_mapping_health"));
    assert.equal(notifs.length, 1, "kun friskmeldt-varsel skal være sendt");
    assert.match(notifs[0].title, /friskmeldt/i);

    // Reset for andre tester
    await db.update(webhookMappings)
      .set({ sourcePath: "$.missing" })
      .where(eq(webhookMappings.id, unhealthyMappingId));
  });

  it("rydder bort alarm-rader for mappinger som er deaktivert", async () => {
    // Sørg for at det er en alarm-rad
    await runMappingHealthMonitor();
    const before = await db.select().from(connectorMappingAlerts)
      .where(eq(connectorMappingAlerts.mappingId, unhealthyMappingId));
    assert.equal(before.length, 1);

    // Deaktiver regelen
    await db.update(webhookMappings)
      .set({ isActive: false })
      .where(eq(webhookMappings.id, unhealthyMappingId));

    await runMappingHealthMonitor();
    const after = await db.select().from(connectorMappingAlerts)
      .where(and(
        eq(connectorMappingAlerts.connectorId, connectorId),
        eq(connectorMappingAlerts.mappingId, unhealthyMappingId),
      ));
    assert.equal(after.length, 0, "alarm-rad for deaktivert regel skal ryddes bort");

    // Reaktiver for andre tester
    await db.update(webhookMappings)
      .set({ isActive: true })
      .where(eq(webhookMappings.id, unhealthyMappingId));
  });
});
