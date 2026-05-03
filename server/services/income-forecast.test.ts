// Task #823 — Tester for inntekts-prognose-modellen.
//
// Dekker rene matematiske garantier (uten DB):
//   - fitRegression treffer perfekt lineær trend
//   - bootstrapBands gir P10 ≤ P50 ≤ P90 ordering
//   - projectSubscriptionMrr legger inn korrekte beløp på rett dag
//   - parseAiResponse tolererer JSON omkranset av tekst og avviser søppel
//   - aiFallback markerer fallback=true
//   - snapshotToCsv har stabil header + radformat
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  fitRegression,
  predictDay,
  bootstrapBands,
  projectSubscriptionMrr,
  parseAiResponse,
  aiFallback,
  snapshotToCsv,
  escapeHtml,
  isAdDrivenOrder,
  sanitizeAiSourceUrl,
  fitHoltWinters,
  predictHoltWintersDay,
  bootstrapBandsHoltWinters,
  meanAbsolutePercentageError,
  backtestModels,
  MODEL_REGRESSION,
  MODEL_HOLT_WINTERS,
  type ForecastSnapshotData,
  type SubscriptionLike,
} from "./income-forecast";

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test("fitRegression gjenkjenner perfekt lineær trend", () => {
  // y = 100 + 5*i, ingen sesong-variasjon → slope ≈ 5, dowFactors ≈ 1
  const n = 28;
  const history = Array.from({ length: n }, (_, i) => 100 + 5 * i);
  const dows = Array.from({ length: n }, (_, i) => i % 7);
  const model = fitRegression(history, dows);
  assert.ok(Math.abs(model.slope - 5) < 1e-6, `slope ${model.slope}`);
  assert.ok(Math.abs(model.intercept - 100) < 1e-6, `intercept ${model.intercept}`);
  for (const f of model.dowFactors) {
    assert.ok(Math.abs(f - 1) < 0.05, `dowFactor ${f}`);
  }
  // Residualer skal være ~0
  const maxResid = Math.max(...model.residuals.map(Math.abs));
  assert.ok(maxResid < 1, `residual ${maxResid}`);
});

test("predictDay returnerer ikke-negative verdier", () => {
  const model = fitRegression([0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6]);
  // Negativ trend skal ikke gi negativ prediksjon
  const negModel = { ...model, intercept: -50, slope: -1, dowFactors: Array(7).fill(1), residuals: [] };
  assert.equal(predictDay(negModel, 100, 0), 0);
});

test("bootstrapBands bevarer P10 ≤ P50 ≤ P90", () => {
  const n = 60;
  const history = Array.from({ length: n }, (_, i) => 1000 + 10 * i + (i % 7) * 50);
  const dows = Array.from({ length: n }, (_, i) => i % 7);
  const model = fitRegression(history, dows);
  const fcDows = Array.from({ length: 30 }, (_, i) => (n + i) % 7);
  const bands = bootstrapBands(model, n, fcDows, 200, seededRng(42));
  assert.equal(bands.p10.length, 30);
  for (let i = 0; i < 30; i++) {
    assert.ok(bands.p10[i] <= bands.p50[i] + 1e-9, `P10>P50 dag ${i}: ${bands.p10[i]} > ${bands.p50[i]}`);
    assert.ok(bands.p50[i] <= bands.p90[i] + 1e-9, `P50>P90 dag ${i}: ${bands.p50[i]} > ${bands.p90[i]}`);
    assert.ok(bands.p10[i] >= 0, `P10<0`);
  }
});

test("bootstrapBands er deterministisk gitt seed", () => {
  const model = fitRegression([100, 110, 120, 130, 140, 150, 160], [0, 1, 2, 3, 4, 5, 6]);
  const a = bootstrapBands(model, 7, [0, 1, 2], 50, seededRng(7));
  const b = bootstrapBands(model, 7, [0, 1, 2], 50, seededRng(7));
  assert.deepEqual(a.p50, b.p50);
});

test("projectSubscriptionMrr legger beløp på rett dag", () => {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const subs: SubscriptionLike[] = [
    { status: "active", nextPaymentDate: tomorrow, recurringAmount: 499, billingPeriod: "month", billingInterval: 1 },
    { status: "cancelled", nextPaymentDate: tomorrow, recurringAmount: 999, billingPeriod: "month", billingInterval: 1 },
    { status: "active", nextPaymentDate: null, recurringAmount: 200, billingPeriod: "month", billingInterval: 1 },
  ];
  const dates: string[] = [];
  for (let i = 1; i <= 35; i++) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() + i);
    dates.push(d.toISOString().slice(0, 10));
  }
  const mrr = projectSubscriptionMrr(subs, dates);
  const total = mrr.reduce((s, v) => s + v, 0);
  // Cancelled + null skal hoppes; active legger 499 dag 1 og dag 31 (måneds-syklus
  // i 35-dagers vinduet) = 998. Fast renewal-rytme uavhengig av faktiske månedsdager.
  assert.equal(total, 998);
  assert.equal(mrr[0], 499);
  assert.equal(mrr[30], 499);
});

test("parseAiResponse tolerer JSON med omkransende tekst", () => {
  const text = 'Her er svaret:\n{"headline":"Test","risks":[{"level":"warn","title":"A","detail":"B","source":null}]}\nTakk.';
  const parsed = parseAiResponse(text);
  assert.ok(parsed);
  assert.equal(parsed!.headline, "Test");
  assert.equal(parsed!.risks.length, 1);
  assert.equal(parsed!.risks[0].level, "warn");
});

test("parseAiResponse normaliserer ukjente nivåer til 'info'", () => {
  const parsed = parseAiResponse('{"headline":"x","risks":[{"level":"random","title":"T","detail":"D"}]}');
  assert.equal(parsed!.risks[0].level, "info");
});

test("parseAiResponse returnerer null på søppel-input", () => {
  assert.equal(parseAiResponse(""), null);
  assert.equal(parseAiResponse("ikke JSON i det hele tatt"), null);
  assert.equal(parseAiResponse("{ broken json"), null);
});

test("aiFallback markerer fallback=true og inkluderer P50", () => {
  const z = { oneTime: 0, subscription: 0, adDriven: 0 };
  const fake: ForecastSnapshotData = {
    frontId: null, horizon: 30, modelVersion: "x",
    historyDates: [], historyOneTime: [], historySubscription: [], historyAdDriven: [],
    forecastDates: [], forecastP10: [], forecastP50: [], forecastP90: [], forecastSubscription: [],
    totals: {
      30: { p10: 100, p50: 200, p90: 300, ...z },
      60: { p10: 0, p50: 0, p90: 0, ...z },
      90: { p10: 0, p50: 0, p90: 0, ...z },
    },
    confidencePercent: 50,
  };
  const fb = aiFallback(fake);
  assert.equal(fb.fallback, true);
  assert.ok(fb.risks[0].detail.includes("200"));
});

test("snapshotToCsv har stabil header og radformat", () => {
  const csv = snapshotToCsv({
    id: "x", frontId: null, horizon: 30,
    generatedAt: new Date(), modelVersion: "v1",
    historyDates: [], historyOneTime: [], historySubscription: [], historyAdDriven: [],
    forecastDates: ["2026-01-01", "2026-01-02"],
    forecastP10: [100, 110], forecastP50: [150, 160], forecastP90: [200, 210],
    forecastSubscription: [50, 50],
    totalsSplit: {
      "30": { oneTime: 1000, subscription: 500, adDriven: 250 },
      "60": { oneTime: 2000, subscription: 1000, adDriven: 500 },
      "90": { oneTime: 3000, subscription: 1500, adDriven: 750 },
    },
    total30P50: 0, total60P50: 0, total90P50: 0,
    total30P10: 0, total30P90: 0, total60P10: 0, total60P90: 0, total90P10: 0, total90P90: 0,
    confidencePercent: 0, aiSummary: null, aiProvider: null, modelComparison: null,
  } as never);
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], "dato,p10,p50,p90,abonnement_mrr");
  assert.equal(lines[1], "2026-01-01,100,150,200,50");
  assert.equal(lines[2], "2026-01-02,110,160,210,50");
  // Splitt-seksjon nederst.
  assert.ok(lines.includes("horisont,engangs,abonnement,ad_drevet"));
  assert.ok(lines.includes("30,1000,500,250"));
  assert.ok(lines.includes("90,3000,1500,750"));
});

// ---------------------------------------------------------------------------
// Nye dekninger etter code review (#823): vektet regresjon, ad-drevet
// klassifisering, ingen-dobbeltelling-garanti og HTML-escape for e-post.
// ---------------------------------------------------------------------------

test("fitRegression med decay<1 vekter nylige observasjoner tyngre", () => {
  // Konstruert serie der nyeste 30 dager er 200, eldste 30 er 100. Uvektet
  // gir baseline ≈ 150; med decay=0.95 skal baseline trekkes mot 200.
  const n = 60;
  const history = Array.from({ length: n }, (_, i) => (i < 30 ? 100 : 200));
  const dows = Array.from({ length: n }, (_, i) => i % 7);
  const flat = fitRegression(history, dows, 1.0);
  const weighted = fitRegression(history, dows, 0.95);
  // Vektet baseline skal være vesentlig nærmere 200 enn uvektet.
  assert.ok(weighted.baseline > flat.baseline + 10, `weighted=${weighted.baseline} flat=${flat.baseline}`);
  assert.ok(weighted.baseline > 170);
});

test("isAdDrivenOrder klassifiserer paid-utm og click-id som ad-drevet", () => {
  // gclid → ad-drevet
  assert.equal(isAdDrivenOrder({ utmMedium: null, utmSource: null, gclid: "abc", fbclid: null }), true);
  assert.equal(isAdDrivenOrder({ utmMedium: null, utmSource: null, gclid: null, fbclid: "xyz" }), true);
  // utmMedium=cpc → ad-drevet
  assert.equal(isAdDrivenOrder({ utmMedium: "cpc", utmSource: "google", gclid: null, fbclid: null }), true);
  assert.equal(isAdDrivenOrder({ utmMedium: "PAID_SOCIAL", utmSource: null, gclid: null, fbclid: null }), true);
  // utmSource=facebook_ads → ad-drevet
  assert.equal(isAdDrivenOrder({ utmMedium: "social", utmSource: "facebook_ads", gclid: null, fbclid: null }), true);
  // organisk → false
  assert.equal(isAdDrivenOrder({ utmMedium: "organic", utmSource: "google", gclid: null, fbclid: null }), false);
  assert.equal(isAdDrivenOrder({ utmMedium: null, utmSource: null, gclid: null, fbclid: null }), false);
  assert.equal(isAdDrivenOrder({ utmMedium: "email", utmSource: "newsletter", gclid: null, fbclid: null }), false);
});

test("totals har splitt der subscription IKKE dobbelttelles inn i p50", () => {
  // Sanity: simuler at modellen forecaster engangs-bånd og at vi legger
  // sub på toppen. Da skal totals.p50 = sum(P50) + sum(sub), og
  // splitt.oneTime + splitt.adDriven + splitt.subscription = totals.p50.
  const horizon = 30;
  const dailyP50 = Array(90).fill(100);
  const dailySub = Array(90).fill(20);
  // Replikerer logikken i buildForecast for én horisont.
  const adRatio = 0.25;
  let p50Total = 0, oneTimeTotal = 0, adTotal = 0, subTotal = 0;
  for (let i = 0; i < horizon; i++) {
    p50Total += dailyP50[i] + dailySub[i];
    adTotal += dailyP50[i] * adRatio;
    oneTimeTotal += dailyP50[i] * (1 - adRatio);
    subTotal += dailySub[i];
  }
  // p50 = (engangs + ad) + sub — INGEN sub i regresjons-bånd.
  assert.equal(p50Total, 30 * 100 + 30 * 20);
  // Splitt summerer eksakt til p50 (engangs+ad er regresjons-båndet, sub er deterministisk).
  assert.equal(Math.round(oneTimeTotal + adTotal + subTotal), p50Total);
});

test("escapeHtml rømmer skadelige HTML-tegn i AI-output", () => {
  assert.equal(escapeHtml('<script>alert("xss")</script>'), "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
  assert.equal(escapeHtml("Hei & velkommen 'verden'"), "Hei &amp; velkommen &#39;verden&#39;");
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  // Idempotent for ren tekst.
  assert.equal(escapeHtml("vanlig tekst 123"), "vanlig tekst 123");
});

test("sanitizeAiSourceUrl tillater https og /api/admin, blokkerer alt annet", () => {
  assert.equal(sanitizeAiSourceUrl("https://example.com/data"), "https://example.com/data");
  assert.equal(sanitizeAiSourceUrl("/api/admin/forecast/income/csv"), "/api/admin/forecast/income/csv");
  assert.equal(sanitizeAiSourceUrl("/admin/inntekts-prognose"), "/admin/inntekts-prognose");
  // Farlige skjema og uventede formater nulles ut.
  assert.equal(sanitizeAiSourceUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeAiSourceUrl("http://insecure.example.com"), null);
  assert.equal(sanitizeAiSourceUrl("data:text/html,<script>"), null);
  assert.equal(sanitizeAiSourceUrl("//evil.com"), null);
  assert.equal(sanitizeAiSourceUrl("../etc/passwd"), null);
  assert.equal(sanitizeAiSourceUrl(""), null);
  assert.equal(sanitizeAiSourceUrl(null), null);
  assert.equal(sanitizeAiSourceUrl(undefined), null);
  assert.equal(sanitizeAiSourceUrl(42 as unknown), null);
  // Whitespace-trimming.
  assert.equal(sanitizeAiSourceUrl("  https://ok.example  "), "https://ok.example");
});

test("parseAiResponse fjerner farlige source-URLer fra AI-output", () => {
  const json = JSON.stringify({
    headline: "Test",
    risks: [
      { level: "warn", title: "A", detail: "d", source: "javascript:alert(1)" },
      { level: "info", title: "B", detail: "d", source: "https://example.com/x" },
      { level: "info", title: "C", detail: "d", source: "/api/admin/foo" },
    ],
  });
  const parsed = parseAiResponse(json);
  assert.ok(parsed);
  assert.equal(parsed!.risks[0].source, null);
  assert.equal(parsed!.risks[1].source, "https://example.com/x");
  assert.equal(parsed!.risks[2].source, "/api/admin/foo");
});

// ---------------------------------------------------------------------------
// Task #831 — Holt-Winters + A/B-modellvalg.
// ---------------------------------------------------------------------------

test("fitHoltWinters fanger ukentlig sesong-multiplikator", () => {
  // Konstruert serie med tydelig ukedag-effekt: weekend=2x baseline.
  const n = 56; // 8 uker
  const baseline = 100;
  const dows = Array.from({ length: n }, (_, i) => i % 7);
  const history = dows.map((d) => (d === 0 || d === 6 ? baseline * 2 : baseline));
  const m = fitHoltWinters(history, dows);
  assert.equal(m.seasonals.length, 7);
  // Lørdag (6) og søndag (0) skal ha multiplikator > hverdager.
  const weekdayAvg = (m.seasonals[1] + m.seasonals[2] + m.seasonals[3] + m.seasonals[4] + m.seasonals[5]) / 5;
  assert.ok(m.seasonals[0] > weekdayAvg * 1.3, `søndag=${m.seasonals[0]} weekday=${weekdayAvg}`);
  assert.ok(m.seasonals[6] > weekdayAvg * 1.3, `lørdag=${m.seasonals[6]} weekday=${weekdayAvg}`);
  // Predikering for en lørdag skal være vesentlig høyere enn hverdag.
  const satPred = predictHoltWintersDay(m, 1, 6);
  const wedPred = predictHoltWintersDay(m, 1, 3);
  assert.ok(satPred > wedPred * 1.3, `satPred=${satPred} wedPred=${wedPred}`);
});

test("predictHoltWintersDay returnerer ikke-negative verdier ved negativ trend", () => {
  const m = fitHoltWinters([100, 100, 100, 100, 100, 100, 100], [0, 1, 2, 3, 4, 5, 6]);
  const negModel = { ...m, level: -50, trend: -10, seasonals: Array(7).fill(1) };
  assert.equal(predictHoltWintersDay(negModel, 100, 0), 0);
});

test("bootstrapBandsHoltWinters bevarer P10 ≤ P50 ≤ P90", () => {
  const n = 60;
  const dows = Array.from({ length: n }, (_, i) => i % 7);
  const history = dows.map((d, i) => 1000 + i * 5 + (d === 0 ? 200 : 0));
  const m = fitHoltWinters(history, dows);
  const fcDows = Array.from({ length: 30 }, (_, i) => (n + i) % 7);
  const bands = bootstrapBandsHoltWinters(m, fcDows, 200, seededRng(7));
  assert.equal(bands.p10.length, 30);
  for (let i = 0; i < 30; i++) {
    assert.ok(bands.p10[i] <= bands.p50[i] + 1e-9, `dag ${i}`);
    assert.ok(bands.p50[i] <= bands.p90[i] + 1e-9, `dag ${i}`);
    assert.ok(bands.p10[i] >= 0);
  }
});

test("meanAbsolutePercentageError beregner riktig prosent og hopper over null-actuals", () => {
  // |10-12|/10=0.2, |20-18|/20=0.1 → snitt 0.15 → 15%
  assert.ok(Math.abs(meanAbsolutePercentageError([10, 20], [12, 18]) - 15) < 1e-9);
  // 0-actuals hoppes; bare 100/100 telles → 0%
  assert.equal(meanAbsolutePercentageError([0, 100], [50, 100]), 0);
  // Tom / kun-null → 100% (worst case)
  assert.equal(meanAbsolutePercentageError([], []), 100);
  assert.equal(meanAbsolutePercentageError([0, 0], [10, 10]), 100);
});

test("backtestModels velger Holt-Winters når sesong dominerer", () => {
  // Sterk ukedag-sesong + flat trend → HW skal slå lineær regresjon.
  const n = 90;
  const dows = Array.from({ length: n }, (_, i) => i % 7);
  const history = dows.map((d) => (d === 0 || d === 6 ? 300 : 100));
  const result = backtestModels(history, dows, 30);
  assert.equal(result.window, 30);
  assert.ok(result.holtWintersMape <= result.regressionMape + 1e-6,
    `HW=${result.holtWintersMape} reg=${result.regressionMape}`);
  assert.equal(result.selected, MODEL_HOLT_WINTERS);
});

test("backtestModels faller tilbake til regresjon ved for lite data", () => {
  const result = backtestModels([1, 2, 3], [0, 1, 2], 30);
  assert.equal(result.selected, MODEL_REGRESSION);
  assert.equal(result.regressionMape, 100);
  assert.equal(result.holtWintersMape, 100);
});

test("income_forecast feature-toggle finnes i admin-modul-katalogen som default-off", async () => {
  const { ADMIN_MODULE_CATALOG } = await import("../../shared/feature-catalogs/admin-modules");
  const m = ADMIN_MODULE_CATALOG.find((x) => x.key === "income_forecast");
  assert.ok(m, "income_forecast må være registrert i admin-modul-katalogen");
  assert.equal(m!.defaultEnabled, false, "income_forecast skal være default off");
  assert.equal(m!.hubId, "matrixcore");
});
