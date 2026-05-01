// Task #662 — Tester for terskel-evalueringen i den daglige
// kvalitets-overvåkeren. Vi dekker den «knapt åpenbare» logikken:
//
//   - varsler ikke når totalen er for lav (selv om %-en er høy)
//   - varsler når rød-andelen overstiger terskelen i et meningsfullt vindu
//   - varsler ikke om auto-regen når 0 forsøk er gjort
//   - varsler om auto-regen når raten faller under terskelen
//   - returnerer begge varsler samtidig hvis begge terskler passeres
//
// Vi tester også at scheduler-koden faktisk importerer og kaller
// `processNoveltyQualityAlerts` slik at jobben blir registrert i
// `runDailyTasks`.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluateNoveltyAlerts,
  type NoveltyAlertCandidate,
} from "./novelty-quality-alerts";
import type { QualityStatsResponse } from "../routes/article-hub";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

function makeStats(opts: {
  red: number;
  green?: number;
  yellow?: number;
  autoRegenAttempted?: number;
  autoRegenSuccess?: number;
  days?: number;
}): QualityStatsResponse {
  const green = opts.green ?? 0;
  const yellow = opts.yellow ?? 0;
  const total = green + yellow + opts.red;
  const days = opts.days ?? 7;
  return {
    filters: { days, clusterId: null, categoryId: null },
    articlesAnalyzed: total,
    novelty: {
      total,
      counts: { green, yellow, red: opts.red },
      percentages: {
        green: total > 0 ? (green / total) * 100 : 0,
        yellow: total > 0 ? (yellow / total) * 100 : 0,
        red: total > 0 ? (opts.red / total) * 100 : 0,
      },
      avgScore: null,
      autoRegenAttempted: opts.autoRegenAttempted ?? 0,
      autoRegenSuccess: opts.autoRegenSuccess ?? 0,
    },
    widgets: { totalSuggestions: 0, totalInjected: 0, topTypes: [] },
  };
}

const THRESHOLDS = { redAlertPct: 0.30, autoRegenFloor: 0.50 };

test("evaluateNoveltyAlerts: ignorerer små vinduer selv ved høy rød-andel", () => {
  // 2 av 3 røde = 66 %, men totalen er under MIN_NOVELTY_TOTAL_FOR_ALERT (5).
  const stats = makeStats({ red: 2, green: 1 });
  const result = evaluateNoveltyAlerts(stats, THRESHOLDS);
  assert.equal(result.length, 0, "skal ikke varsle på 3-totale rapporter");
});

test("evaluateNoveltyAlerts: utløser novelty_red_high når > terskel og total ≥ 5", () => {
  // 4 røde av 10 = 40 % > 30 %.
  const stats = makeStats({ red: 4, green: 5, yellow: 1 });
  const result = evaluateNoveltyAlerts(stats, THRESHOLDS);
  const red = result.find((c: NoveltyAlertCandidate) => c.kind === "novelty_red_high");
  assert.ok(red, "novelty_red_high skal være med");
  assert.equal(red!.threshold, 0.30);
  assert.ok(Math.abs(red!.observed - 0.40) < 1e-9);
  assert.match(red!.message, /4 av 10/);
});

test("evaluateNoveltyAlerts: utløser ikke når andelen akkurat treffer terskelen", () => {
  // 3 av 10 = 30 %, ikke STRENGT større enn 30 %. Skal ikke varsle.
  const stats = makeStats({ red: 3, green: 7 });
  const result = evaluateNoveltyAlerts(stats, THRESHOLDS);
  assert.equal(
    result.filter((c: NoveltyAlertCandidate) => c.kind === "novelty_red_high").length,
    0,
    "lik terskel skal ikke trigge",
  );
});

test("evaluateNoveltyAlerts: hopper over auto_regen_low når 0 forsøk er gjort", () => {
  const stats = makeStats({
    red: 0,
    green: 10,
    autoRegenAttempted: 0,
    autoRegenSuccess: 0,
  });
  const result = evaluateNoveltyAlerts(stats, THRESHOLDS);
  assert.equal(result.length, 0, "0/0 skal aldri varsle");
});

test("evaluateNoveltyAlerts: hopper over auto_regen_low under min antall forsøk", () => {
  // 0 av 2 forsøk = 0 % suksess, men 2 < MIN_AUTO_REGEN_ATTEMPTS_FOR_ALERT (3).
  const stats = makeStats({
    red: 0,
    green: 10,
    autoRegenAttempted: 2,
    autoRegenSuccess: 0,
  });
  const result = evaluateNoveltyAlerts(stats, THRESHOLDS);
  assert.equal(
    result.filter((c: NoveltyAlertCandidate) => c.kind === "auto_regen_low").length,
    0,
    "for få forsøk skal ikke trigge",
  );
});

test("evaluateNoveltyAlerts: utløser auto_regen_low når raten faller under floor", () => {
  // 1 av 5 = 20 % < 50 %.
  const stats = makeStats({
    red: 0,
    green: 10,
    autoRegenAttempted: 5,
    autoRegenSuccess: 1,
  });
  const result = evaluateNoveltyAlerts(stats, THRESHOLDS);
  const regen = result.find((c: NoveltyAlertCandidate) => c.kind === "auto_regen_low");
  assert.ok(regen, "auto_regen_low skal være med");
  assert.ok(Math.abs(regen!.observed - 0.20) < 1e-9);
  assert.match(regen!.message, /1 av 5/);
});

test("evaluateNoveltyAlerts: rapporterer begge varsler samtidig når begge terskler passeres", () => {
  const stats = makeStats({
    red: 5,
    green: 5,
    autoRegenAttempted: 4,
    autoRegenSuccess: 1,
  });
  const result = evaluateNoveltyAlerts(stats, THRESHOLDS);
  const kinds = result.map((c: NoveltyAlertCandidate) => c.kind).sort();
  assert.deepEqual(kinds, ["auto_regen_low", "novelty_red_high"]);
});

test("scheduler/index.ts importerer og kaller processNoveltyQualityAlerts", () => {
  const src = readFileSync(
    path.join(ROOT, "server/scheduler/index.ts"),
    "utf8",
  );
  assert.match(
    src,
    /processNoveltyQualityAlerts.*await import\("\.\/novelty-quality-alerts"\)/s,
    "scheduler/index.ts må importere prosessoren",
  );
  assert.match(
    src,
    /processNoveltyQualityAlerts\(\)/,
    "scheduler/index.ts må kalle prosessoren",
  );
});

test("scheduler-listen registrerer NoveltyQualityAlerts som daglig oppgave", () => {
  const src = readFileSync(
    path.join(ROOT, "server/scheduler/index.ts"),
    "utf8",
  );
  // Den dynamisk konstruerte tasks-listen i runDailyTasks må inneholde
  // navnet, ellers blir feilet jobb logget med feil etikett.
  assert.match(src, /"NoveltyQualityAlerts"/);
});
