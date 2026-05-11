// Task #2036 + Task #2054 — Enhetstester for `processAudienceAnomalyDetection`.
//
// Vi stubber `db.select` / `db.insert` / `db.update` / `db.transaction`
// (drizzle fluent-byggere) og `storage.getSystemSetting` /
// `storage.createAdminNotification` slik at testen kjører rent i minnet
// uten Postgres. `createAdminNotification` fra `../notifications` kaller
// internt `storage.createAdminNotification`, så det er nok å patche
// storage-metoden for å fange varslene.
//
// Etter Task #2054 bruker prod-koden `db.transaction(...)` med en
// "INSERT ... ON CONFLICT DO NOTHING RETURNING" + (ved konflikt)
// "SELECT ... FOR UPDATE" + "UPDATE" for å gjøre transition-deteksjonen
// atomisk. Stubene under emulerer dette mønsteret.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import { storage } from "../../storage";
import { processAudienceAnomalyDetection } from "../segment-anomaly";

// ---------- DB-stub --------------------------------------------------------

type AnyFn = (...args: unknown[]) => unknown;

const ORIG_SELECT = db.select.bind(db);
const ORIG_INSERT = db.insert.bind(db);
const ORIG_UPDATE = (db as unknown as { update: AnyFn }).update.bind(db);
const ORIG_TRANSACTION = (db as unknown as { transaction: AnyFn }).transaction.bind(db);
const ORIG_GET_SETTING = storage.getSystemSetting.bind(storage);
const ORIG_CREATE_NOTIF = storage.createAdminNotification.bind(storage);

interface InsertCall {
  values?: Record<string, unknown>;
  conflictDoNothing?: boolean;
  returningRows?: unknown[];
}

interface UpdateCall {
  set?: Record<string, unknown>;
}

let selectQueue: unknown[][] = [];
// Køen som styrer hva neste `INSERT ... ON CONFLICT DO NOTHING RETURNING`
// returnerer. `null` betyr "rad ble laget" (returner én id), tomt array
// betyr "rad fantes allerede" (konflikt — tom RETURNING).
let insertReturningQueue: Array<unknown[] | null> = [];
let insertCalls: InsertCall[] = [];
let updateCalls: UpdateCall[] = [];
let notifCalls: Array<Record<string, unknown>> = [];
let settingValue: unknown = null;

function makeFluentSelect(rows: unknown[]): Record<string, AnyFn> & { then: AnyFn } {
  const fluent: Record<string, AnyFn> & { then: AnyFn } = {} as never;
  const passthrough = (): typeof fluent => fluent;
  for (const m of [
    "from", "where", "orderBy", "limit", "offset", "for",
    "leftJoin", "rightJoin", "innerJoin", "fullJoin", "groupBy", "having",
  ]) {
    (fluent as Record<string, AnyFn>)[m] = passthrough;
  }
  fluent.then = ((resolve: AnyFn, reject?: AnyFn) =>
    Promise.resolve(rows).then(resolve as never, reject as never)) as AnyFn;
  return fluent;
}

function makeStubbedDb(): Record<string, AnyFn> {
  return {
    select: (() => {
      const rows = selectQueue.length > 0 ? selectQueue.shift()! : [];
      return makeFluentSelect(rows);
    }) as AnyFn,

    insert: ((_table: unknown) => {
      const call: InsertCall = {};
      insertCalls.push(call);
      return {
        values(vals: Record<string, unknown>) {
          call.values = vals;
          return {
            onConflictDoUpdate: (set: { set?: Record<string, unknown> }) => {
              // Beholdt for bakoverkompatibilitet (ikke brukt etter #2054).
              call.returningRows = [];
              void set;
              return Promise.resolve();
            },
            onConflictDoNothing: () => {
              call.conflictDoNothing = true;
              return {
                returning: () => {
                  const next = insertReturningQueue.length > 0
                    ? insertReturningQueue.shift()!
                    : [{ id: "stub-id" }];
                  // null → "rad ble laget" (en id), [] → "konflikt"
                  const rows = next === null ? [{ id: "stub-id" }] : next;
                  call.returningRows = rows;
                  return Promise.resolve(rows);
                },
              };
            },
            returning: () => Promise.resolve([]),
            then: (r: AnyFn) => Promise.resolve().then(r as never),
          };
        },
      };
    }) as AnyFn,

    update: ((_table: unknown) => {
      const call: UpdateCall = {};
      updateCalls.push(call);
      return {
        set(vals: Record<string, unknown>) {
          call.set = vals;
          return {
            where: () => Promise.resolve(),
          };
        },
      };
    }) as AnyFn,

    transaction: ((fn: AnyFn) => {
      // Vi gir tx === stub-db, så fluent-stubene over fanger alt inni.
      return Promise.resolve().then(() => fn(stubbedDb));
    }) as AnyFn,
  };
}

let stubbedDb: Record<string, AnyFn>;

function installStubs(): void {
  stubbedDb = makeStubbedDb();
  Object.assign(db as unknown as Record<string, AnyFn>, stubbedDb);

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
  (db as unknown as { update: AnyFn }).update = ORIG_UPDATE as AnyFn;
  (db as unknown as { transaction: AnyFn }).transaction = ORIG_TRANSACTION as AnyFn;
  (storage as unknown as { getSystemSetting: AnyFn }).getSystemSetting = ORIG_GET_SETTING as AnyFn;
  (storage as unknown as { createAdminNotification: AnyFn }).createAdminNotification =
    ORIG_CREATE_NOTIF as AnyFn;
}

describe("processAudienceAnomalyDetection", () => {
  before(installStubs);
  after(restoreStubs);
  beforeEach(() => {
    selectQueue = [];
    insertReturningQueue = [];
    insertCalls = [];
    updateCalls = [];
    notifCalls = [];
    settingValue = null;
  });

  it("flagger anomali og oppretter varsel når z-score overstiger terskel", async () => {
    const segments = [{ id: "seg-1", name: "Lojale kunder", memberCount: 1000, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [
      segments, // 1: aktive segmenter
      history,  // 2: rullerende vindu
    ];
    // Insert claimer dagens rad (fersk dag).
    insertReturningQueue = [[{ id: "snap-1" }]];

    const result = await processAudienceAnomalyDetection();

    assert.equal(result.scanned, 1);
    assert.equal(result.flagged, 1);
    assert.equal(result.notified, 1);

    // Snapshot-insert med anomalyFlagged=true.
    assert.equal(insertCalls.length, 1);
    assert.equal(insertCalls[0].conflictDoNothing, true);
    assert.equal(insertCalls[0].values?.anomalyFlagged, true);
    assert.equal(insertCalls[0].values?.memberCount, 1000);
    assert.equal(insertCalls[0].values?.segmentId, "seg-1");

    // Ingen UPDATE — fersk insert.
    assert.equal(updateCalls.length, 0);

    // Varselet ble laget med riktig type og tittel.
    assert.equal(notifCalls.length, 1);
    assert.equal(notifCalls[0].type, "audience_anomaly");
    assert.match(String(notifCalls[0].title), /Lojale kunder/);
    assert.match(String(notifCalls[0].message), /økning/);
  });

  it("flagger ikke når z-score er innenfor terskel", async () => {
    const segments = [{ id: "seg-2", name: "Stabilt segment", memberCount: 105, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [segments, history];
    insertReturningQueue = [[{ id: "snap-2" }]];

    const result = await processAudienceAnomalyDetection();

    assert.equal(result.flagged, 0);
    assert.equal(result.notified, 0);
    assert.equal(notifCalls.length, 0);
    assert.equal(insertCalls.length, 1);
    assert.equal(insertCalls[0].values?.anomalyFlagged, false);
    assert.equal(updateCalls.length, 0);
  });

  it("hopper over notifisering når dagens snapshot allerede er flagget", async () => {
    const segments = [{ id: "seg-3", name: "Allerede flagget", memberCount: 1000, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [
      segments,
      history,
      [{ flag: true }], // SELECT ... FOR UPDATE inni transaksjonen — alt flagget
    ];
    // INSERT konflikt → tom RETURNING → fall-through til SELECT FOR UPDATE.
    insertReturningQueue = [[]];

    const result = await processAudienceAnomalyDetection();

    // Anomalien telles fortsatt som flagged (snapshotet beholder flagg),
    // men varselet sendes IKKE på nytt samme dag.
    assert.equal(result.flagged, 1);
    assert.equal(result.notified, 0);
    assert.equal(notifCalls.length, 0);
    // UPDATE ble kjørt for å oppdatere member_count/z_score idempotent.
    assert.equal(updateCalls.length, 1);
    assert.equal(updateCalls[0].set?.anomalyFlagged, true);
  });

  it("respekterer enabled=false fra tuning", async () => {
    settingValue = {
      enabled: false,
      windowDays: 14,
      zThreshold: 3,
      minSampleSize: 7,
    };
    const result = await processAudienceAnomalyDetection();
    assert.deepEqual(result, { scanned: 0, flagged: 0, notified: 0 });
    assert.equal(insertCalls.length, 0);
    assert.equal(notifCalls.length, 0);
  });

  it("hopper over z-beregning ved for lite historikk", async () => {
    settingValue = null;
    const segments = [{ id: "seg-4", name: "Nytt segment", memberCount: 9999, estimatedSize: 0 }];
    const history = [100, 100, 100].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [segments, history];
    insertReturningQueue = [[{ id: "snap-4" }]];

    const result = await processAudienceAnomalyDetection();
    assert.equal(result.flagged, 0);
    assert.equal(result.notified, 0);
    assert.equal(insertCalls[0].values?.anomalyFlagged, false);
    assert.equal(insertCalls[0].values?.zScore, null);
    assert.equal(updateCalls.length, 0);
  });

  // Task #2054 — race / repeat-call: andre kjøring samme dag (eller en
  // konkurrerende worker som taper INSERT-racet) skal IKKE varsle på nytt
  // selv om `isAnomaly` fortsatt er true. Vi simulerer dette ved at
  // INSERT ... ON CONFLICT DO NOTHING returnerer tom RETURNING (rad
  // fantes), og SELECT ... FOR UPDATE leser anomaly_flagged=true.
  it("varsler ikke på nytt når annen worker allerede har laget snapshot med flagg", async () => {
    const segments = [{ id: "seg-race", name: "Konkurrerende worker", memberCount: 1000, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [
      segments,
      history,
      [{ flag: true }], // SELECT FOR UPDATE — første worker satte allerede flagg
    ];
    insertReturningQueue = [[]]; // INSERT taper racet — tom RETURNING

    const result = await processAudienceAnomalyDetection();

    assert.equal(result.flagged, 1);
    assert.equal(result.notified, 0, "andre worker skal ikke varsle igjen");
    assert.equal(notifCalls.length, 0);

    // UPDATE må fortsatt kjøre — anomalyFlagged forblir true (OR-bevaring).
    assert.equal(updateCalls.length, 1);
    assert.equal(updateCalls[0].set?.anomalyFlagged, true);
    assert.equal(updateCalls[0].set?.memberCount, 1000);
  });

  // Task #2054 — race-vinner: hvis SELECT FOR UPDATE viser at den
  // eksisterende raden IKKE er flagget enda (f.eks. en tidligere kjøring
  // samme dag uten anomali, så scoringen flippet til true ved retry),
  // skal vi varsle nøyaktig én gang og oppdatere flagget.
  it("varsler én gang når flagg flipper fra false til true ved repeat-kall", async () => {
    const segments = [{ id: "seg-flip", name: "Flippet i løpet av dagen", memberCount: 1000, estimatedSize: 0 }];
    const history = [98, 102, 99, 101, 100, 103, 97].map((size) => ({ size, date: "2026-05-01" }));

    selectQueue = [
      segments,
      history,
      [{ flag: false }], // SELECT FOR UPDATE — eksisterende rad var IKKE flagget
    ];
    insertReturningQueue = [[]]; // INSERT taper racet — tom RETURNING

    const result = await processAudienceAnomalyDetection();

    assert.equal(result.flagged, 1);
    assert.equal(result.notified, 1, "flipp false→true skal varsle nøyaktig én gang");
    assert.equal(notifCalls.length, 1);

    assert.equal(updateCalls.length, 1);
    assert.equal(updateCalls[0].set?.anomalyFlagged, true);
  });
});
