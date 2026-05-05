// Task #837 — Integrasjonstest for `evaluateBnplForCheckout`.
//
// `evaluateBnplForCheckout` filtrerer BNPL-metoder for kassen på:
//   - enabled flagg
//   - min/maks-beløp i øre
//   - antall ordrelinjer (`minOrderLines`)
//   - kundesegmenter (`allowedSegments`, tom = alle)
//
// Unit-tester (`bnpl.test.ts`) dekker adapterne, men selve filter-stien
// har til nå kun vært kalt indirekte i e2e-flow. Denne testen setter
// inn 4 ekte `front_bnpl_config`-rader for én front og verifiserer at
// hver kombinasjon av (beløp, linjer, segmenter) gir riktig delsett.
//
// DB-availability-guard kopiert fra `vipps-reconcile.test.ts`: hvis
// DATABASE_URL mangler skipper vi alle hooks + tester slik at
// `scripts/run-tests.sh` forblir grønn på maskiner uten Postgres.

import { test as nodeTest, before as nodeBefore, after as nodeAfter } from "node:test";
import { strict as assert } from "node:assert";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { frontBnplConfig, frontBnplConfigEvents } from "@shared/schema";
import {
  ensureBnplTables,
  evaluateBnplForCheckout,
  type BnplOption,
} from "../bnpl-config";

const SKIP_REASON: string | null = process.env.DATABASE_URL
  ? null
  : "DATABASE_URL er ikke satt — hopper over BNPL-config integrasjonstester (krever Postgres).";

type TestBody = (t: unknown) => unknown | Promise<unknown>;
type HookBody = () => unknown | Promise<unknown>;

function test(name: string, fn: TestBody): void {
  if (SKIP_REASON) {
    nodeTest(name, { skip: SKIP_REASON }, fn as never);
    return;
  }
  nodeTest(name, fn as never);
}
function before(fn: HookBody): void { if (!SKIP_REASON) nodeBefore(fn); }
function after(fn: HookBody): void { if (!SKIP_REASON) nodeAfter(fn); }

const RUN_TAG = `t837-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const FRONT_ID = `fr_${RUN_TAG}`;

before(async () => {
  await ensureBnplTables();
  // 4 metoder konfigurert med ulike filter-profiler:
  //   - klarna_pay_now      : aktiv, ingen filter (bunnplate)
  //   - klarna_pay_later    : aktiv, min 50000 øre, maks 200000 øre
  //   - klarna_pay_over_time: aktiv, min 100000 øre, ≥2 linjer, segment "vip"
  //   - vipps_senere        : DEAKTIVERT (skal aldri returneres)
  await db.insert(frontBnplConfig).values([
    {
      frontId: FRONT_ID, method: "klarna_pay_now", enabled: true,
      minOrderMinor: 0, maxOrderMinor: 0, allowedSegments: [], minOrderLines: 0,
      installmentMonths: 0,
    },
    {
      frontId: FRONT_ID, method: "klarna_pay_later", enabled: true,
      minOrderMinor: 50000, maxOrderMinor: 200000, allowedSegments: [],
      minOrderLines: 0, installmentMonths: 0,
    },
    {
      frontId: FRONT_ID, method: "klarna_pay_over_time", enabled: true,
      minOrderMinor: 100000, maxOrderMinor: 0,
      allowedSegments: ["vip"], minOrderLines: 2, installmentMonths: 6,
    },
    {
      frontId: FRONT_ID, method: "vipps_senere", enabled: false,
      minOrderMinor: 0, maxOrderMinor: 0, allowedSegments: [],
      minOrderLines: 0, installmentMonths: 0,
    },
  ]);
});

after(async () => {
  try { await db.delete(frontBnplConfigEvents).where(eq(frontBnplConfigEvents.frontId, FRONT_ID)); } catch { /* best-effort */ }
  try { await db.delete(frontBnplConfig).where(eq(frontBnplConfig.frontId, FRONT_ID)); } catch { /* best-effort */ }
});

function methodsOf(opts: BnplOption[]): string[] {
  return opts.map((o) => o.method).sort();
}

test("evaluateBnplForCheckout: lavt beløp under min på de andre — kun pay_now", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: FRONT_ID, orderTotalMinor: 10000, orderLines: 1, segments: [],
  });
  assert.deepEqual(methodsOf(out), ["klarna_pay_now"]);
});

test("evaluateBnplForCheckout: middels beløp åpner pay_later, men ikke pay_over_time uten segment/linjer", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: FRONT_ID, orderTotalMinor: 75000, orderLines: 1, segments: [],
  });
  assert.deepEqual(methodsOf(out), ["klarna_pay_later", "klarna_pay_now"]);
});

test("evaluateBnplForCheckout: pay_later kuttes ut når beløp overstiger maks", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: FRONT_ID, orderTotalMinor: 300000, orderLines: 1, segments: [],
  });
  // Over maks for pay_later (200000) men ingen segment/linjer for pay_over_time.
  assert.deepEqual(methodsOf(out), ["klarna_pay_now"]);
});

test("evaluateBnplForCheckout: vip-segment + ≥2 linjer + ≥100000 låser opp pay_over_time", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: FRONT_ID, orderTotalMinor: 150000, orderLines: 3, segments: ["vip"],
  });
  assert.deepEqual(methodsOf(out), ["klarna_pay_later", "klarna_pay_now", "klarna_pay_over_time"]);
  const over = out.find((o) => o.method === "klarna_pay_over_time")!;
  assert.equal(over.installmentMonths, 6);
  // 150000 / 6 = 25000 (Math.ceil)
  assert.equal(over.monthlyEstimateMinor, 25000);
});

test("evaluateBnplForCheckout: feil segment blokkerer pay_over_time selv med høyt beløp og mange linjer", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: FRONT_ID, orderTotalMinor: 150000, orderLines: 5, segments: ["new"],
  });
  assert.deepEqual(methodsOf(out), ["klarna_pay_later", "klarna_pay_now"]);
});

test("evaluateBnplForCheckout: for få ordrelinjer blokkerer pay_over_time", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: FRONT_ID, orderTotalMinor: 150000, orderLines: 1, segments: ["vip"],
  });
  assert.deepEqual(methodsOf(out), ["klarna_pay_later", "klarna_pay_now"]);
});

test("evaluateBnplForCheckout: deaktivert metode (vipps_senere) returneres aldri", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: FRONT_ID, orderTotalMinor: 500000, orderLines: 10, segments: ["vip", "new"],
  });
  assert.ok(!out.some((o) => o.method === "vipps_senere"),
    "vipps_senere er disabled og skal aldri tilbys uansett øvrige filtre");
});

test("evaluateBnplForCheckout: ukjent front gir tom liste", async () => {
  const out = await evaluateBnplForCheckout({
    frontId: `fr_${RUN_TAG}_unknown`, orderTotalMinor: 100000, orderLines: 5, segments: ["vip"],
  });
  assert.deepEqual(out, []);
});
