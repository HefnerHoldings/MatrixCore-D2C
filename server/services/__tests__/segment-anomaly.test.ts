// Task #2036 — Enhetstester for `processAudienceAnomalyDetection`.
//
// Vi stubber `db.select` / `db.insert` (drizzle fluent-byggere) og
// `storage.getSystemSetting` / `storage.createAdminNotification` slik at
// testen kjører rent i minnet uten Postgres. `createAdminNotification`
// fra `../notifications` kaller internt `storage.createAdminNotification`,
// så det er nok å patche storage-metoden for å fange varslene.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import { storage } from "../../storage";
import { processAudienceAnomalyDetection } from "../segment-anomaly";

// ---------- DB-stub --------------------------------------------------------

type AnyFn = (...args: unknown[]) => unknown;

const ORIG_SELECT = db.select.bind(db);
const ORIG_INSERT = db.insert.bind(db);
const ORIG_GET_SETTING = storage.getSystemSetting.bind(storage);
const ORIG_CREATE_NOTIF = storage.createAdminNotification.bind(storage);

interface InsertCall {
  values?: Record<string, unknown>;
  upsertSet?: Record<string, unknown>;
}

let selectQueue: unknown[][] = [];
let insertCalls: InsertCall[] = [];
let notifCalls: Array<Record<string, unknown>> = [];
let settingValue: unknown = null;

function makeFluentSelect(rows: unknown[]): Record<string, AnyFn> & { then: AnyFn } {
  const fluent: Record<string, AnyFn> & { then: AnyFn } = {} as never;
  const passthrough = (): typeof fluent => fluent;
  for (const m of [
    "from", "where", "orderBy", "limit", "offset",
    "leftJoin", "rightJoin", "innerJoin", "fullJoin", "groupBy", "having",
  ]) {
    (fluent as Record<string, AnyFn>)[m] = passthrough;
  }
  fluent.then = ((resolve: AnyFn, reject?: AnyFn) =>
    Promise.resolve(rows).then(resolve as never, reject as never)) as AnyFn;
  return fluent;
}

function installStubs(): void {
  (db as unknown as { select: AnyFn }).select = (() => {
    const rows = selectQueue.length > 0 ? selectQueue.shift()! : [];
    return makeFluentSelect(rows);
  }) as AnyFn;

  (db as unknown as { insert: AnyFn }).insert = ((_table: unknown) => {
    const call: InsertCall = {};
    insertCalls.push(call);
    return {
      values(vals: Record<string, unknown>) {
        call.values = vals;
        const exec = (set: { set?: Record<string, unknown> }): Promise<void> => {
          call.upsertSet = set?.set;
          return Promise.resolve();
        };
        return {
          onConflictDoUpdate: exec,
          onConflictDoNothing: () => Promise.resolve(),
          returning: () => Promise.resolve([]),
          then: (r: AnyFn) => Promise.resolve().then(r as never),
        };
      },
    };
  }) as AnyFn;

  (storage as unknown as { getSystemSetting: AnyFn }).getSystemSetting = (async () =>
    settingValue) as AnyFn;

  (storage as unknown as { createAdminNotification: AnyFn }).createAdminNotification = (async (
    data: Record<string, unknown>,
  ) => {
    notifCalls.push(data);
    return { id: `notif-${notifCalls.length}`, ...data } as never;
  }) as AnyFn;
}

function restoreStubs(): void {
  (db as unknown as { select: AnyFn }).select = ORIG_SELECT as AnyFn;
  (db as unknown as { insert: AnyFn }).insert = ORIG_INSERT as AnyFn;
  (storage as unknown as { getSystemSetting: AnyFn }).getSystemSetting = ORIG_GET_SETTING as AnyFn;
  (storage as unknown as { createAdminNotification: AnyFn }).createAdminNotification =
    ORIG_CREATE_NOTIF as AnyFn;
}

describe("processAudienceAnomalyDetection", () => {
  before(installStubs);
  after(restoreStubs);
  beforeEach(() => {
    selectQueue = [];
    insertCalls = [];
    notifCalls = [];
    settingValue = null;
  });

  it("flagger anomali og oppretter varsel når z-score overstiger terskel", async () => {
    // Stabilt vindu på 100 medlemmer (std → 0). For å unngå std=0
    // (som kortslutter z-beregningen) gir vi historikken litt
    // varians rundt 100, men fortsatt veldig liten — slik at en
    // dagsverdi på 1000 kommer langt over terskelen.
    const segments = [{ id: "seg-1", name: "Lojale kunder", memberCount: 1000, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [
      segments,             // 1: aktive segmenter
      [],                   // 2: dagens snapshot (ingen — ikke flagget enda)
      history,              // 3: rullerende vindu
    ];

    const result = await processAudienceAnomalyDetection();

    assert.equal(result.scanned, 1);
    assert.equal(result.flagged, 1);
    assert.equal(result.notified, 1);

    // Snapshot-upsert ble kjørt med anomalyFlagged=true.
    assert.equal(insertCalls.length, 1);
    assert.equal(insertCalls[0].values?.anomalyFlagged, true);
    assert.equal(insertCalls[0].values?.memberCount, 1000);
    assert.equal(insertCalls[0].values?.segmentId, "seg-1");

    // Varselet ble laget med riktig type og tittel.
    assert.equal(notifCalls.length, 1);
    assert.equal(notifCalls[0].type, "audience_anomaly");
    assert.match(String(notifCalls[0].title), /Lojale kunder/);
    assert.match(String(notifCalls[0].message), /økning/);
  });

  it("flagger ikke når z-score er innenfor terskel", async () => {
    const segments = [{ id: "seg-2", name: "Stabilt segment", memberCount: 105, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [segments, [], history];

    const result = await processAudienceAnomalyDetection();

    assert.equal(result.flagged, 0);
    assert.equal(result.notified, 0);
    assert.equal(notifCalls.length, 0);
    // Snapshot ble fortsatt skrevet — bare uten flagg.
    assert.equal(insertCalls.length, 1);
    assert.equal(insertCalls[0].values?.anomalyFlagged, false);
  });

  it("hopper over notifisering når dagens snapshot allerede er flagget", async () => {
    const segments = [{ id: "seg-3", name: "Allerede flagget", memberCount: 1000, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [
      segments,
      [{ alreadyFlagged: true }], // dagens snapshot er allerede flagget
      history,
    ];

    const result = await processAudienceAnomalyDetection();

    // Anomalien telles fortsatt som flagged (snapshotet beholder flagg),
    // men varselet sendes IKKE på nytt samme dag.
    assert.equal(result.flagged, 1);
    assert.equal(result.notified, 0);
    assert.equal(notifCalls.length, 0);
  });

  it("respekterer enabled=false fra tuning", async () => {
    settingValue = {
      enabled: false,
      windowDays: 14,
      zThreshold: 3,
      minSampleSize: 7,
    };
    // Ingen db.select skal kjøres når feature er av — men stub-en er trygg
    // uansett (returnerer [] hvis køen er tom).
    const result = await processAudienceAnomalyDetection();
    assert.deepEqual(result, { scanned: 0, flagged: 0, notified: 0 });
    assert.equal(insertCalls.length, 0);
    assert.equal(notifCalls.length, 0);
  });

  it("hopper over z-beregning ved for lite historikk", async () => {
    settingValue = null; // → defaults: minSampleSize=7
    const segments = [{ id: "seg-4", name: "Nytt segment", memberCount: 9999, estimatedSize: 0 }];
    const history = [100, 100, 100].map((size) => ({ size, date: "2026-05-01" })); // bare 3

    selectQueue = [segments, [], history];

    const result = await processAudienceAnomalyDetection();
    assert.equal(result.flagged, 0);
    assert.equal(result.notified, 0);
    assert.equal(insertCalls[0].values?.anomalyFlagged, false);
    assert.equal(insertCalls[0].values?.zScore, null);
  });
});
