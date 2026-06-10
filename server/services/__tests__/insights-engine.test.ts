// Task #620 — Enhetstester for AI-pulsens scoring og signal-evaluering.
//
// Vi tester tre lag i `insights-engine`:
//   1. `osloDateKey` — dagsnøkkelen som styrer dedup av daglig insight.
//      Spesielt rundt midnatt UTC vs midnatt Oslo (tidssone-skift).
//   2. `pickTopCandidate` — ren scoring-helper: terskel-filter, cooldown
//      på nylige signaler, sortering på score + severity.
//   3. Hver signal-evaluator i SIGNAL_CATALOG — vi stubber `db.execute`
//      med kontrollert input og verifiserer at riktig score/severity/
//      tittel/handling returneres for kjente terskler (≥25 % ROAS-fall,
//      ≥20 % konvertering-fall, lager-ratio, sporings-suksessrate, osv).
//
// Vi unngår avhengighet til ekte Postgres ved å patche `db.execute` på
// runtime — det treffer samme drizzle-instans som modulen importerte.

import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

import { db } from "../../db";
import {
  SIGNAL_CATALOG,
  pickTopCandidate,
  osloDateKey,
  type SignalCandidate,
} from "../insights-engine";
import {
  DEFAULT_INSIGHT_THRESHOLDS,
  type InsightThresholds,
} from "../insights-thresholds";
import type { AiPulseSignalType } from "@shared/schema";

// Task #1280 — Tester sender ALLTID inn eksplisitt thresholds for å
// dokumentere hvilken terskel som testes (i stedet for å lene seg på
// hardkodede defaults som kan endres). Bruker DEFAULT_INSIGHT_THRESHOLDS
// som basis for "current production behaviour"-testene.
const T = DEFAULT_INSIGHT_THRESHOLDS;
function withThresholds(over: Partial<InsightThresholds> = {}): InsightThresholds {
  return { ...T, ...over };
}
function ctxOf(thresholds: InsightThresholds = T) {
  return { now: new Date(), frontId: null as string | null, thresholds };
}

// ---------- DB-stub --------------------------------------------------------

type ExecuteResult = { rows: unknown[] };
type ExecuteFn = (...args: unknown[]) => Promise<ExecuteResult>;

const ORIGINAL_EXECUTE = db.execute.bind(db);
let nextRows: unknown[] | ((sqlText: string) => unknown[]) = [];
let lastSqlText = "";

function stubExecute(): void {
  (db as unknown as { execute: ExecuteFn }).execute = async (q: unknown) => {
    // Drizzle SQL-objekter eksponerer queryChunks; stringify er godt nok
    // for at evaluator-tester kan sjekke hvilken kilde som ble truffet.
    try {
      lastSqlText = JSON.stringify(q);
    } catch {
      lastSqlText = String(q);
    }
    const rows = typeof nextRows === "function" ? nextRows(lastSqlText) : nextRows;
    return { rows } as ExecuteResult;
  };
}

function restoreExecute(): void {
  (db as unknown as { execute: ExecuteFn }).execute = ORIGINAL_EXECUTE as ExecuteFn;
}

function evaluator(type: AiPulseSignalType) {
  const sig = SIGNAL_CATALOG.find((s) => s.type === type);
  if (!sig) throw new Error(`Signal ${type} ikke funnet i SIGNAL_CATALOG`);
  return sig;
}

// ---------- osloDateKey ----------------------------------------------------

describe("osloDateKey", () => {
  it("returnerer YYYY-MM-DD", () => {
    const key = osloDateKey(new Date("2026-05-05T12:00:00Z"));
    assert.match(key, /^\d{4}-\d{2}-\d{2}$/);
  });

  it("midnatt UTC mens Oslo allerede er 02:00 → samme norske dag", () => {
    // 2026-07-15T00:00:00Z = 2026-07-15 02:00 i Oslo (CEST, +02).
    // Cron som kjører ved midnatt UTC skal dermed produsere
    // dagsnøkkelen for 15. juli, ikke 14. juli.
    assert.equal(osloDateKey(new Date("2026-07-15T00:00:00Z")), "2026-07-15");
  });

  it("23:30 UTC like før Oslo-midnatt → fortsatt Oslo-dag for neste døgn", () => {
    // 2026-07-14T23:30:00Z = 2026-07-15 01:30 i Oslo. Hvis dette skulle
    // bruke ren UTC-dag ville vi få "2026-07-14" og dermed dobbelt
    // insight når den faktiske midnatt-cron'en kjører 30 minutter senere.
    assert.equal(osloDateKey(new Date("2026-07-14T23:30:00Z")), "2026-07-15");
  });

  it("vinter (UTC+01): 23:30 UTC → 00:30 Oslo dagen etter", () => {
    // 2026-01-10T23:30:00Z = 2026-01-11 00:30 i Oslo (CET, +01).
    assert.equal(osloDateKey(new Date("2026-01-10T23:30:00Z")), "2026-01-11");
  });

  it("midnatt Oslo (vinter) ↔ 23:00 UTC → ny dag i Oslo", () => {
    // 2026-01-10T23:00:00Z = 2026-01-11 00:00 i Oslo.
    assert.equal(osloDateKey(new Date("2026-01-10T23:00:00Z")), "2026-01-11");
  });
});

// ---------- pickTopCandidate ----------------------------------------------

function candidate(
  type: AiPulseSignalType,
  score: number,
  severity: "alert" | "warn" | "info" = "warn",
): SignalCandidate {
  return {
    type,
    score,
    severity,
    title: `t-${type}`,
    message: `m-${type}`,
    actionLabel: null,
    actionTab: null,
    actionHub: null,
    signalData: {},
  };
}

describe("pickTopCandidate", () => {
  it("returnerer null når listen er tom", () => {
    assert.equal(pickTopCandidate([]), null);
  });

  it("filtrerer bort kandidater under MIN_ACTIONABLE_SCORE (30)", () => {
    // 20 og 29 er under terskel, 30 er akkurat på.
    const top = pickTopCandidate([
      candidate("stock_low", 20),
      candidate("content_gap", 29),
    ]);
    assert.equal(top, null);
  });

  it("returnerer høyest score først", () => {
    const top = pickTopCandidate([
      candidate("stock_low", 50, "warn"),
      candidate("roas_drop", 80, "warn"),
      candidate("content_gap", 35, "info"),
    ]);
    assert.equal(top?.type, "roas_drop");
  });

  it("ved score-likhet sorteres på severity (alert > warn > info)", () => {
    const top = pickTopCandidate([
      candidate("content_gap", 60, "info"),
      candidate("conversion_drop", 60, "warn"),
      candidate("stock_out", 60, "alert"),
    ]);
    assert.equal(top?.type, "stock_out");
  });

  it("nylig 'shown' med samme severity halverer effektiv score", () => {
    // 60 → 30 etter 50 % cooldown; 50 (uten cooldown) skal vinne.
    const top = pickTopCandidate(
      [
        candidate("roas_drop", 60, "warn"),
        candidate("stock_low", 50, "warn"),
      ],
      [{ signalType: "roas_drop", severity: "warn", status: "shown" }],
    );
    assert.equal(top?.type, "stock_low");
  });

  it("nylig 'acted' nuller ut signalet uavhengig av score", () => {
    // 95 * 0 = 0 → faller under terskel; 40 vinner.
    const top = pickTopCandidate(
      [
        candidate("stock_out", 95, "alert"),
        candidate("content_gap", 40, "info"),
      ],
      [{ signalType: "stock_out", severity: "alert", status: "acted" }],
    );
    assert.equal(top?.type, "content_gap");
  });

  it("eskalert severity (warn → alert) opphever cooldown-straffen", () => {
    // Ny alert beholder full score selv om typen var vist (warn) nylig.
    const top = pickTopCandidate(
      [
        candidate("roas_drop", 60, "alert"),
        candidate("stock_low", 50, "warn"),
      ],
      [{ signalType: "roas_drop", severity: "warn", status: "shown" }],
    );
    assert.equal(top?.type, "roas_drop");
  });

  it("eskalering opphever også 'acted'-straffen (en ny, verre alert er verdt å rapportere)", () => {
    // Kontrakt: hvis severity har eskalert siden sist, beholdes full
    // score uansett tidligere status. Et signal som har gått fra warn
    // (acted) → alert er en reell forverring og fortjener å vises.
    const top = pickTopCandidate(
      [
        candidate("roas_drop", 90, "alert"),
        candidate("stock_low", 50, "warn"),
      ],
      [{ signalType: "roas_drop", severity: "warn", status: "acted" }],
    );
    assert.equal(top?.type, "roas_drop");
  });
});

// ---------- Signal-evaluators ---------------------------------------------

describe("SIGNAL_CATALOG evaluators (db-stub)", () => {
  before(() => stubExecute());
  after(() => restoreExecute());
  beforeEach(() => {
    nextRows = [];
    lastSqlText = "";
  });

  // ----- stock_out --------------------------------------------------------

  describe("stock_out", () => {
    it("returnerer null når ingen produkter er utsolgt", async () => {
      nextRows = [];
      const c = await evaluator("stock_out").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("scorer 95 / alert ved minst ett utsolgt produkt", async () => {
      nextRows = [
        { product_name: "Ditt Produkt", sku: "RT-1", low_stock_threshold: 10 },
        { product_name: "Royal Glow", sku: "RG-1", low_stock_threshold: 5 },
      ];
      const c = await evaluator("stock_out").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.score, 95);
      assert.equal(c.severity, "alert");
      assert.equal(c.actionHub, "nettbutikk");
      assert.equal((c.signalData as { outOfStockCount: number }).outOfStockCount, 2);
      assert.match(c.title, /Ditt Produkt/);
    });
  });

  // ----- stock_low --------------------------------------------------------

  describe("stock_low", () => {
    it("returnerer null når ingen er under terskel", async () => {
      nextRows = [];
      const c = await evaluator("stock_low").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("score = 80 når lager er på 0 % av terskel (ratio→0)", async () => {
      // SQL filtrerer stock_quantity > 0, men hvis vi sender quantity=0
      // så blir ratio=0 og score = round(80 - 0*30) = 80. Tester ren
      // formel uten å avhenge av SQL-filteret.
      nextRows = [{ product_name: "Ditt Produkt", sku: "RT-1", stock_quantity: 0, low_stock_threshold: 10 }];
      const c = await evaluator("stock_low").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.score, 80);
      assert.equal(c.severity, "warn");
    });

    it("score = 50 når lager er på/over terskel (ratio≥1)", async () => {
      nextRows = [{ product_name: "X", sku: "X-1", stock_quantity: 10, low_stock_threshold: 10 }];
      const c = await evaluator("stock_low").evaluate(ctxOf());
      assert.equal(c?.score, 50);
    });
  });

  // ----- roas_drop --------------------------------------------------------

  describe("roas_drop (terskel ≥ 25 % fall)", () => {
    it("returnerer null når fallet er under 25 %", async () => {
      // prevRoas=2.0, currRoas=1.6 → drop=20 % → ikke trigger
      nextRows = [{
        campaign_id: "c1", campaign_name: "Vår", platform: "facebook",
        curr_spend: "100", curr_revenue: "160",
        prev_spend: "100", prev_revenue: "200",
      }];
      const c = await evaluator("roas_drop").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("triggrer warn ved 25–49 % fall", async () => {
      // prevRoas=2.0, currRoas=1.4 → drop=30 %
      nextRows = [{
        campaign_id: "c1", campaign_name: "Vår", platform: "facebook",
        curr_spend: "100", curr_revenue: "140",
        prev_spend: "100", prev_revenue: "200",
      }];
      const c = await evaluator("roas_drop").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.severity, "warn");
      // score = round(50 + 0.30 * 80) = 74
      assert.equal(c.score, 74);
      assert.equal((c.signalData as { dropPct: number }).dropPct, 30);
    });

    it("triggrer alert ved ≥ 50 % fall og kapper score til 90", async () => {
      // prevRoas=2.0, currRoas=0.5 → drop=75 % → score capped til 90
      nextRows = [{
        campaign_id: "c2", campaign_name: "Sommer", platform: "google",
        curr_spend: "100", curr_revenue: "50",
        prev_spend: "100", prev_revenue: "200",
      }];
      const c = await evaluator("roas_drop").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.severity, "alert");
      assert.equal(c.score, 90);
      assert.match(c.title, /Google/);
    });

    it("velger den verste kampanjen når flere har fall", async () => {
      nextRows = [
        // 30 % fall
        { campaign_id: "c1", campaign_name: "A", platform: "facebook",
          curr_spend: "100", curr_revenue: "140", prev_spend: "100", prev_revenue: "200" },
        // 60 % fall ← skal velges
        { campaign_id: "c2", campaign_name: "B", platform: "facebook",
          curr_spend: "100", curr_revenue: "80", prev_spend: "100", prev_revenue: "200" },
      ];
      const c = await evaluator("roas_drop").evaluate(ctxOf());
      assert.equal((c?.signalData as { campaignId: string }).campaignId, "c2");
    });

    it("task #1280: per-front terskel kan senke trigger til 10 % fall", async () => {
      // 15 % fall (under 25 %-default) skal trigge når terskel senkes
      // til 10 % via per-front-konfig.
      nextRows = [{
        campaign_id: "c1", campaign_name: "Pilot", platform: "facebook",
        curr_spend: "100", curr_revenue: "170", prev_spend: "100", prev_revenue: "200",
      }];
      const c = await evaluator("roas_drop").evaluate(
        ctxOf(withThresholds({ roasDropMinRatio: 0.1 })),
      );
      assert.ok(c, "skulle ha trigget med justert terskel");
      assert.equal((c.signalData as { dropPct: number }).dropPct, 15);
    });
  });

  // ----- conversion_drop --------------------------------------------------

  describe("conversion_drop (terskel ≥ 20 % fall + ≥100 besøk)", () => {
    it("returnerer null når trafikken er for lav (<100 besøk)", async () => {
      nextRows = [{ curr_visitors: 50, curr_orders: 1, prev_visitors: 50, prev_orders: 5 }];
      const c = await evaluator("conversion_drop").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("returnerer null når fallet er under 20 %", async () => {
      // prev=10/200=5 %, curr=9/200=4.5 % → drop=10 %
      nextRows = [{ curr_visitors: 200, curr_orders: 9, prev_visitors: 200, prev_orders: 10 }];
      const c = await evaluator("conversion_drop").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("triggrer warn ved 20–39 % fall", async () => {
      // prev=10/200=5 %, curr=7/200=3.5 % → drop=30 %
      nextRows = [{ curr_visitors: 200, curr_orders: 7, prev_visitors: 200, prev_orders: 10 }];
      const c = await evaluator("conversion_drop").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.severity, "warn");
      // score = round(45 + 0.30*80) = 69
      assert.equal(c.score, 69);
      assert.equal((c.signalData as { dropPct: number }).dropPct, 30);
    });

    it("triggrer alert ved ≥ 40 % fall og kapper score til 85", async () => {
      // prev=10/200=5 %, curr=2/200=1 % → drop=80 % → cap 85
      nextRows = [{ curr_visitors: 200, curr_orders: 2, prev_visitors: 200, prev_orders: 10 }];
      const c = await evaluator("conversion_drop").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.severity, "alert");
      assert.equal(c.score, 85);
    });

    it("task #1280: pilot-front med lav trafikk kan senke besøks-grensen til 30", async () => {
      // 50 besøk per uke, 30 % fall — default krever 100 og dropper.
      // Med pilot-konfig (besøk≥30) skal signalet trigge.
      nextRows = [{ curr_visitors: 50, curr_orders: 1, prev_visitors: 50, prev_orders: 2 }];
      const c = await evaluator("conversion_drop").evaluate(
        ctxOf(withThresholds({ conversionMinVisitorsPerWeek: 30 })),
      );
      assert.ok(c, "skulle trigge med lavere besøks-terskel");
      assert.equal((c.signalData as { dropPct: number }).dropPct, 50);
    });
  });

  // ----- tracking_failure -------------------------------------------------

  describe("tracking_failure", () => {
    it("ignoreres når totalt antall events er for lite (<20)", async () => {
      nextRows = [{ total: 10, succeeded: 0 }];
      const c = await evaluator("tracking_failure").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("ignoreres når suksessrate er ≥ 90 %", async () => {
      nextRows = [{ total: 100, succeeded: 95 }];
      const c = await evaluator("tracking_failure").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("warn når suksessrate er 70–89 %", async () => {
      // 80 % suksess → score = round(40 + 0.20*60) = 52
      nextRows = [{ total: 100, succeeded: 80 }];
      const c = await evaluator("tracking_failure").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.severity, "warn");
      assert.equal(c.score, 52);
    });

    it("alert når suksessrate er under 70 %", async () => {
      // 50 % suksess → score = round(40 + 0.5*60) = 70
      nextRows = [{ total: 100, succeeded: 50 }];
      const c = await evaluator("tracking_failure").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.severity, "alert");
      assert.equal(c.score, 70);
    });
  });

  // ----- sync_failure -----------------------------------------------------

  describe("sync_failure", () => {
    it("returnerer null når siste synk var success", async () => {
      nextRows = [{ status: "success", sync_type: "products", errors: null,
        started_at: "2026-05-01T00:00:00Z", completed_at: "2026-05-01T00:01:00Z" }];
      const c = await evaluator("sync_failure").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("returnerer null når status = completed", async () => {
      nextRows = [{ status: "completed", sync_type: "orders", errors: null,
        started_at: "x", completed_at: "y" }];
      const c = await evaluator("sync_failure").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("triggrer warn med score 70 når siste synk feilet", async () => {
      nextRows = [{ status: "failed", sync_type: "products",
        errors: "timeout connecting to woo", started_at: "x", completed_at: null }];
      const c = await evaluator("sync_failure").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.score, 70);
      assert.equal(c.severity, "warn");
      assert.equal((c.signalData as { syncType: string }).syncType, "products");
    });
  });

  // ----- content_gap ------------------------------------------------------

  describe("content_gap", () => {
    it("ingen publiserte artikler → info-signal med score 55", async () => {
      nextRows = [{ last_published: null }];
      const c = await evaluator("content_gap").evaluate(ctxOf());
      assert.ok(c);
      assert.equal(c.score, 55);
      assert.equal(c.severity, "info");
    });

    it("returnerer null når siste publisering er <14 dager siden", async () => {
      const recent = new Date(Date.now() - 5 * 86400000).toISOString();
      nextRows = [{ last_published: recent }];
      const c = await evaluator("content_gap").evaluate(ctxOf());
      assert.equal(c, null);
    });

    it("info-severity for 14–30 dager, warn for >30 dager", async () => {
      const d20 = new Date(Date.now() - 20 * 86400000).toISOString();
      nextRows = [{ last_published: d20 }];
      let c = await evaluator("content_gap").evaluate(ctxOf());
      assert.equal(c?.severity, "info");

      const d40 = new Date(Date.now() - 40 * 86400000).toISOString();
      nextRows = [{ last_published: d40 }];
      c = await evaluator("content_gap").evaluate(ctxOf());
      assert.equal(c?.severity, "warn");
      // score = min(70, 30 + 40) = 70
      assert.equal(c?.score, 70);
    });

    it("task #1280: streng front kan kreve publisering hver 7. dag", async () => {
      // 10 dager siden er under 14d-default, men over en justert 7d-terskel.
      const d10 = new Date(Date.now() - 10 * 86400000).toISOString();
      nextRows = [{ last_published: d10 }];
      const c = await evaluator("content_gap").evaluate(
        ctxOf(withThresholds({ contentGapDaysSinceLastPublish: 7 })),
      );
      assert.ok(c, "skulle trigge med strengere terskel");
    });
  });
});

// ---------- pickTopCandidate med justert minActionableScore --------------

describe("pickTopCandidate (task #1280: justerbar minActionableScore)", () => {
  it("default-terskel (30) filtrerer 25", () => {
    const top = pickTopCandidate([candidate("stock_low", 25)]);
    assert.equal(top, null);
  });

  it("senket terskel (20) slipper 25 gjennom", () => {
    const top = pickTopCandidate([candidate("stock_low", 25)], [], 20);
    assert.ok(top);
    assert.equal(top.type, "stock_low");
  });

  it("hevet terskel (60) filtrerer ut alt under 60 selv ved alert", () => {
    const top = pickTopCandidate(
      [candidate("stock_out", 55, "alert")],
      [],
      60,
    );
    assert.equal(top, null);
  });
});
