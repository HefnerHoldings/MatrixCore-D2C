// Task #846 — Tester for tilfredshets-rapport-aggregat.
//
// Vi tester de tre rene helper-funksjonene som ikke trenger DB:
//   1. `aggregateReportTotals` — KPI/NPS/sentiment-fordeling/belønninger.
//   2. `buildSubjectVariantBreakdown` — A/B-emnefelt-test med
//      to-proporsjons-z-test (signifikans@p<0.05).
//   3. `csvEscape` / `rowsToCsv` — riktig CSV-quoting + ingen XLSX-injeksjon
//      av kommaer/anførselstegn.
//
// twoProportionZ verifiseres mot kjente verdier: like proporsjoner gir
// z=0 (ikke signifikant), og store forskjeller gir p < 0.05.

import { describe, it } from "node:test";
import { strict as assert } from "node:assert";

import {
  aggregateReportTotals,
  buildSubjectVariantBreakdown,
  buildSurveyComparison,
  buildWeeklyAggregateCsv,
  buildWeeklyAggregateFilename,
  csvEscape,
  decorateWeeklyAggregateRows,
  formatWeeklyAggregateLabel,
  rowsToCsv,
  twoProportionZ,
  type ComparisonInputEntry,
} from "./admin-survey-report";

describe("twoProportionZ", () => {
  it("returnerer null når en gruppe har null observasjoner", () => {
    assert.equal(twoProportionZ(0, 0, 5, 100), null);
    assert.equal(twoProportionZ(5, 100, 0, 0), null);
  });

  it("z=0 når proporsjonene er identiske", () => {
    const r = twoProportionZ(50, 100, 25, 50);
    assert.ok(r);
    assert.equal(Math.abs(r!.z) < 1e-9, true);
    assert.ok(Math.abs(r!.p - 1) < 1e-6, `forventet p≈1 for identiske proporsjoner, fikk p=${r!.p}`);
  });

  it("flagger signifikant forskjell mellom 10/100 og 30/100 (p<0.05)", () => {
    const r = twoProportionZ(30, 100, 10, 100);
    assert.ok(r);
    assert.ok(r!.z > 0);
    assert.ok(r!.p < 0.05, `forventet p<0.05 for tydelig forskjell, fikk p=${r!.p}`);
  });

  it("ikke signifikant ved liten forskjell (12/100 vs 10/100)", () => {
    const r = twoProportionZ(12, 100, 10, 100);
    assert.ok(r);
    assert.ok(r!.p > 0.5, `forventet p>0.5, fikk p=${r!.p}`);
  });
});

describe("aggregateReportTotals", () => {
  it("regner ut åpne-rate og svar-rate fra invitation-status og openedAt", () => {
    const totals = aggregateReportTotals({
      invitations: [
        { status: "sent", openedAt: null, answeredAt: null },
        { status: "opened", openedAt: new Date(), answeredAt: null },
        { status: "answered", openedAt: new Date(), answeredAt: new Date() },
        { status: "pending", openedAt: null, answeredAt: null },  // pending teller ikke
      ],
      responses: [],
      offers: [],
      approvedGiftCardsOreById: new Map(),
    });
    assert.equal(totals.invitationsSent, 3);
    assert.equal(totals.invitationsOpened, 2);
    assert.equal(totals.invitationsAnswered, 1);
    assert.equal(totals.openRate.toFixed(2), (2 / 3).toFixed(2));
    assert.equal(totals.completionRate.toFixed(2), (1 / 3).toFixed(2));
  });

  it("teller sentiment-bucket-fordeling", () => {
    const totals = aggregateReportTotals({
      invitations: [],
      responses: [
        { starScores: {}, aiBucket: "veldig_positiv" },
        { starScores: {}, aiBucket: "veldig_positiv" },
        { starScores: {}, aiBucket: "negativ" },
        { starScores: {}, aiBucket: null },
      ],
      offers: [],
      approvedGiftCardsOreById: new Map(),
    });
    assert.equal(totals.sentimentDistribution.veldig_positiv, 2);
    assert.equal(totals.sentimentDistribution.negativ, 1);
    assert.equal(totals.sentimentDistribution.noytral, 0);
  });

  it("regner NPS-score 1–5-stjerner skala lineært til 0–10 (alle 5★ = promoter)", () => {
    const totals = aggregateReportTotals({
      invitations: [],
      responses: [
        { starScores: { quality: 5 }, aiBucket: null },
        { starScores: { quality: 5 }, aiBucket: null },
        { starScores: { quality: 1 }, aiBucket: null },
      ],
      offers: [],
      approvedGiftCardsOreById: new Map(),
    });
    // 2 promoters (5★ → 10), 1 detractor (1★ → 0). NPS = (2-1)/3 * 100 = 33.3
    assert.equal(totals.npsPromoters, 2);
    assert.equal(totals.npsDetractors, 1);
    assert.ok(totals.npsScore !== null && Math.abs(totals.npsScore - 33.3) < 0.5);
  });

  it("aggregerer belønninger per type + total i kr", () => {
    const totals = aggregateReportTotals({
      invitations: [],
      responses: [],
      offers: [
        { offerType: "image", rewardOre: 5000, status: "submitted" },
        { offerType: "image", rewardOre: 5000, status: "approved" },
        { offerType: "video", rewardOre: 15000, status: "submitted" },
        { offerType: "image", rewardOre: 5000, status: "open" }, // open = ikke realisert
      ],
      approvedGiftCardsOreById: new Map([["gc1", 7500]]),
    });
    assert.equal(totals.rewardsByType.image.count, 2);
    assert.equal(totals.rewardsByType.image.valueOreTotal, 10000);
    assert.equal(totals.rewardsByType.video.count, 1);
    // image 10000 + video 15000 + gift 7500 = 32500 øre = 325 kr
    assert.equal(totals.rewardsTotalKr, 325);
  });
});

describe("buildSubjectVariantBreakdown", () => {
  it("setter mest brukte variant som baseline og z=null for baselinen selv", () => {
    const rows = buildSubjectVariantBreakdown([
      ...Array.from({ length: 100 }, () => ({ subjectVariantKey: "A", openedAt: new Date(), status: "opened" })),
      ...Array.from({ length: 50 }, () => ({ subjectVariantKey: "B", openedAt: null, status: "sent" })),
    ]);
    assert.equal(rows[0].variantKey, "A");
    assert.equal(rows[0].isBaseline, true);
    assert.equal(rows[0].zScore, null);
    assert.equal(rows[1].variantKey, "B");
    assert.equal(rows[1].isBaseline, false);
    assert.ok(rows[1].zScore !== null);
    // A åpne-rate 100% vs B 0% — tydelig signifikant.
    assert.equal(rows[1].significant, true);
  });

  it("teller invitasjoner uten variantKey som «default»", () => {
    const rows = buildSubjectVariantBreakdown([
      { subjectVariantKey: null, openedAt: null, status: "sent" },
      { subjectVariantKey: null, openedAt: new Date(), status: "opened" },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].variantKey, "default");
    assert.equal(rows[0].invitations, 2);
    assert.equal(rows[0].opens, 1);
    assert.equal(rows[0].openRate, 0.5);
  });

  // Task #865 — dekk de fire forgreningene i isWinner-logikken.
  // Hjelper for å lage N invitasjoner med gitt variantKey og åpne-andel.
  function makeInvites(
    key: string,
    total: number,
    opens: number,
  ): Array<{ subjectVariantKey: string | null; openedAt: Date | null; status: string }> {
    const out: Array<{ subjectVariantKey: string | null; openedAt: Date | null; status: string }> = [];
    for (let i = 0; i < total; i += 1) {
      const isOpen = i < opens;
      out.push({
        subjectVariantKey: key,
        openedAt: isOpen ? new Date() : null,
        status: isOpen ? "opened" : "sent",
      });
    }
    return out;
  }

  it("markerer ikke-baseline-variant som vinner når den slår baseline signifikant (p<0.05)", () => {
    // A er baseline (flest invitasjoner) med åpne-rate 10%.
    // B har åpne-rate 30% — tydelig signifikant forskjell.
    const rows = buildSubjectVariantBreakdown([
      ...makeInvites("A", 200, 20),
      ...makeInvites("B", 100, 30),
    ]);
    const a = rows.find((r) => r.variantKey === "A")!;
    const b = rows.find((r) => r.variantKey === "B")!;
    assert.equal(a.isBaseline, true);
    assert.equal(a.isWinner, false);
    assert.equal(b.isBaseline, false);
    assert.equal(b.significant, true);
    assert.equal(b.isWinner, true);
    assert.equal(rows.filter((r) => r.isWinner).length, 1);
  });

  it("markerer baseline som vinner når den har høyest åpne-rate OG en annen variant er signifikant svakere", () => {
    // A er baseline med åpne-rate 30%. B er signifikant svakere (10%).
    const rows = buildSubjectVariantBreakdown([
      ...makeInvites("A", 200, 60),
      ...makeInvites("B", 100, 10),
    ]);
    const a = rows.find((r) => r.variantKey === "A")!;
    const b = rows.find((r) => r.variantKey === "B")!;
    assert.equal(a.isBaseline, true);
    assert.equal(b.significant, true);
    assert.ok(b.openRate < a.openRate);
    assert.equal(a.isWinner, true);
    assert.equal(b.isWinner, false);
    assert.equal(rows.filter((r) => r.isWinner).length, 1);
  });

  it("ingen vinner når åpne-ratene er like (p>=0.05)", () => {
    const rows = buildSubjectVariantBreakdown([
      ...makeInvites("A", 100, 20),
      ...makeInvites("B", 100, 20),
    ]);
    assert.equal(rows.length, 2);
    for (const r of rows) {
      if (!r.isBaseline) {
        assert.equal(r.significant, false);
      }
      assert.equal(r.isWinner, false);
    }
  });

  it("ingen vinner når beste ikke-baseline-variant er høyere men forskjellen ikke er signifikant", () => {
    // A baseline 30% (60/200), B 35% (35/100) — ikke signifikant.
    const rows = buildSubjectVariantBreakdown([
      ...makeInvites("A", 200, 60),
      ...makeInvites("B", 100, 35),
    ]);
    const a = rows.find((r) => r.variantKey === "A")!;
    const b = rows.find((r) => r.variantKey === "B")!;
    assert.equal(a.isBaseline, true);
    assert.ok(b.openRate > a.openRate);
    assert.equal(b.significant, false);
    assert.equal(a.isWinner, false);
    assert.equal(b.isWinner, false);
  });
});

describe("formatWeeklyAggregateLabel / decorateWeeklyAggregateRows (Task #860)", () => {
  it("formaterer ISO-uke + dato til norsk «Uxx · D. mnd»-label", () => {
    assert.equal(formatWeeklyAggregateLabel("2026-04-27", "2026-W18"), "U18 · 27. apr");
    assert.equal(formatWeeklyAggregateLabel("2026-01-05", "2026-W02"), "U02 · 5. jan");
    assert.equal(formatWeeklyAggregateLabel("2026-12-28", "2026-W53"), "U53 · 28. des");
  });

  it("padder enkelt-sifrede uker til to siffer", () => {
    assert.equal(formatWeeklyAggregateLabel("2026-03-02", "2026-W10"), "U10 · 2. mar");
    assert.equal(formatWeeklyAggregateLabel("2026-02-23", "2026-W9"), "U09 · 23. feb");
  });

  it("faller tilbake til rå weekStart hvis dato-strengen er korrupt", () => {
    assert.equal(formatWeeklyAggregateLabel("ikke-en-dato", "2026-W18"), "U18 · ikke-en-dato");
    assert.equal(formatWeeklyAggregateLabel("2026-04-27", "rar"), "U?? · 27. apr");
  });

  it("decorateWeeklyAggregateRows beholder rå-tall og legger på «uke»-label", () => {
    const decorated = decorateWeeklyAggregateRows([
      { weekStart: "2026-04-27", isoWeek: "2026-W18", invitasjoner: 142, paaminnelser: 47, svarFor: 31, svarEtter: 11 },
      { weekStart: "2026-04-20", isoWeek: "2026-W17", invitasjoner: 138, paaminnelser: 0,  svarFor: 28, svarEtter: 0  },
    ]);
    assert.equal(decorated.length, 2);
    assert.equal(decorated[0].uke, "U18 · 27. apr");
    assert.equal(decorated[0].invitasjoner, 142);
    assert.equal(decorated[0].svarEtter, 11);
    assert.equal(decorated[1].uke, "U17 · 20. apr");
    assert.equal(decorated[1].paaminnelser, 0);
  });

  it("håndterer tom rad-liste uten å feile", () => {
    assert.deepEqual(decorateWeeklyAggregateRows([]), []);
  });
});

describe("csvEscape / rowsToCsv", () => {
  it("escaper komma og anførselstegn", () => {
    assert.equal(csvEscape("hei,du"), `"hei,du"`);
    assert.equal(csvEscape(`hun sa "hei"`), `"hun sa ""hei"""`);
    assert.equal(csvEscape("vanlig"), "vanlig");
    assert.equal(csvEscape(null), "");
  });

  it("bygger header + rader med riktig escaping", () => {
    const csv = rowsToCsv(
      ["a", "b"],
      [
        ["1", "to,tre"],
        [`"sitat"`, "ok"],
      ],
    );
    assert.equal(csv, `a,b\n1,"to,tre"\n"""sitat""",ok`);
  });
});

describe("buildWeeklyAggregateCsv / buildWeeklyAggregateFilename", () => {
  it("inkluderer header med samme kolonner som tabellen og regner ut svar-totalt + svar-%", () => {
    const csv = buildWeeklyAggregateCsv([
      { uke: "U18 · 27. apr", weekStart: "2026-04-27", isoWeek: "2026-W18", invitasjoner: 100, paaminnelser: 40, svarFor: 18, svarEtter: 7 },
      { uke: "U17 · 20. apr", weekStart: "2026-04-20", isoWeek: "2026-W17", invitasjoner: 0,   paaminnelser: 0,  svarFor: 0,  svarEtter: 0 },
    ]);
    const lines = csv.split("\n");
    assert.equal(lines[0], "Uke,ISO-uke,Uke-start,Invitasjoner,Påminnelser,Svar før,Svar etter,Svar totalt,Svar-%");
    assert.equal(lines[1], `U18 · 27. apr,2026-W18,2026-04-27,100,40,18,7,25,"25,0%"`);
    // Ingen invitasjoner → tom svar-% (unngår 0% som ser misvisende ut).
    assert.equal(lines[2], "U17 · 20. apr,2026-W17,2026-04-20,0,0,0,0,0,");
  });

  it("returnerer bare header når det ikke er noen rader", () => {
    const csv = buildWeeklyAggregateCsv([]);
    assert.equal(csv, "Uke,ISO-uke,Uke-start,Invitasjoner,Påminnelser,Svar før,Svar etter,Svar totalt,Svar-%");
  });

  it("genererer filename med slug + uker, faller tilbake til 'alle' når frontSlug mangler", () => {
    assert.equal(buildWeeklyAggregateFilename("vita-pura", 8), "satisfaction-weekly-vita-pura-8uker.csv");
    assert.equal(buildWeeklyAggregateFilename(null, 26), "satisfaction-weekly-alle-26uker.csv");
    assert.equal(buildWeeklyAggregateFilename("", 4), "satisfaction-weekly-alle-4uker.csv");
    // Sanitize: ingen path-traversal eller andre tegn enn a-z/0-9/-.
    assert.equal(buildWeeklyAggregateFilename("Ditt Produkt / NO", 12), "satisfaction-weekly-royal-tan-no-12uker.csv");
  });
});

describe("buildSurveyComparison (Task #859)", () => {
  function entry(over: Partial<ComparisonInputEntry>): ComparisonInputEntry {
    return {
      surveyId: "s", title: "S", slug: "s", status: "published",
      invitationsSent: 0, invitationsOpened: 0, invitationsAnswered: 0,
      npsScore: null, responses: 0, positives: 0, negatives: 0,
      ...over,
    };
  }

  it("returnerer tom liste for tom input", () => {
    assert.deepEqual(buildSurveyComparison([]), []);
  });

  it("første undersøkelse er baseline og får significance=baseline på alle KPI-er", () => {
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", invitationsSent: 100, invitationsOpened: 30, invitationsAnswered: 10 }),
      entry({ surveyId: "b", invitationsSent: 100, invitationsOpened: 32, invitationsAnswered: 11 }),
    ]);
    assert.equal(rows[0].isBaseline, true);
    assert.equal(rows[0].openRate.significance, "baseline");
    assert.equal(rows[0].completionRate.significance, "baseline");
    assert.equal(rows[0].npsScore.significance, "baseline");
    assert.equal(rows[1].isBaseline, false);
  });

  it("flagger signifikant bedre åpne-rate vs baseline (60/100 vs 30/100)", () => {
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", invitationsSent: 100, invitationsOpened: 30 }),
      entry({ surveyId: "b", invitationsSent: 100, invitationsOpened: 60 }),
    ]);
    assert.equal(rows[1].openRate.significance, "better");
    assert.ok((rows[1].openRate.pValue ?? 1) < 0.05);
    assert.ok((rows[1].openRate.delta ?? 0) > 0);
  });

  it("flagger signifikant dårligere svar-rate vs baseline (5/100 vs 25/100)", () => {
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", invitationsSent: 100, invitationsAnswered: 25 }),
      entry({ surveyId: "b", invitationsSent: 100, invitationsAnswered: 5 }),
    ]);
    assert.equal(rows[1].completionRate.significance, "worse");
  });

  it("ns når forskjellen er liten (12% vs 10%)", () => {
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", invitationsSent: 100, invitationsOpened: 10 }),
      entry({ surveyId: "b", invitationsSent: 100, invitationsOpened: 12 }),
    ]);
    assert.equal(rows[1].openRate.significance, "ns");
  });

  it("for negativ andel — lavere er bedre, så sig flippes", () => {
    // baseline: 50% negative; b: 10% negative → b er bedre (sig=better)
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", responses: 100, negatives: 50 }),
      entry({ surveyId: "b", responses: 100, negatives: 10 }),
    ]);
    assert.equal(rows[1].negativeShare.significance, "better");
  });

  it("NPS uten z-test: directional_up når delta ≥ 5", () => {
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", npsScore: 30 }),
      entry({ surveyId: "b", npsScore: 36 }),
      entry({ surveyId: "c", npsScore: 32 }),
      entry({ surveyId: "d", npsScore: 20 }),
    ]);
    assert.equal(rows[1].npsScore.significance, "directional_up");
    assert.equal(rows[2].npsScore.significance, "ns");
    assert.equal(rows[3].npsScore.significance, "directional_down");
  });

  it("håndterer null NPS uten å feile (significance=na)", () => {
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", npsScore: null }),
      entry({ surveyId: "b", npsScore: 40 }),
    ]);
    assert.equal(rows[1].npsScore.significance, "na");
  });

  it("na for proporsjon når en gruppe har null nevner", () => {
    const rows = buildSurveyComparison([
      entry({ surveyId: "a", invitationsSent: 0 }),
      entry({ surveyId: "b", invitationsSent: 50, invitationsOpened: 25 }),
    ]);
    assert.equal(rows[1].openRate.significance, "na");
  });
});
