// Task #651 — Tester for novelty- og widget-aggregeringen i kvalitets-
// dashbordet (`/api/admin/article-hub/quality-stats`). Dekker den
// "knapt åpenbare" logikken i handleren:
//   - tomt resultat når ingen artikler er innenfor vinduet
//   - prosentregning + avgScore med blandet grønn/gul/rød
//   - autoRegenSuccess teller bare når status ≠ rød
//   - klyngemedlemskap (pillar + spokes via pillarArticleId)
//   - klyngefilteret ekskluderer fremmede artikler
//   - top-5 widget-typer sortert etter injiserte først, deretter foreslåtte
//
// Vi bruker de eksporterte pure helperne (`aggregateQualityStats`,
// `buildClusterArticleIds`) slik at testene kjører uten DB.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  aggregateQualityStats,
  aggregateOutlineStats,
  buildClusterArticleIds,
  buildNoveltyWindow,
  buildPipelineChangeMarkers,
  computeOutlineMatch,
  extractActualHeadings,
  type OutlineArticleMatch,
  type QualityStatsRow,
  type QualityStatsFilters,
} from "./article-hub";
import type { NoveltyReport, NoveltyStatus, WidgetSuggestion } from "@shared/schema";

const BASE_FILTERS: QualityStatsFilters = { days: 7, clusterId: null, categoryId: null };

function makeNovelty(
  status: NoveltyStatus,
  opts: Partial<Pick<NoveltyReport, "score" | "autoRegenAttempted">> = {},
): NoveltyReport {
  return {
    score: opts.score ?? 0.4,
    status,
    thresholds: { yellow: 0.7, red: 0.85 },
    scope: "article",
    nearestNeighbors: [],
    suggestion: null,
    autoRegenAttempted: opts.autoRegenAttempted,
    computedAt: "2026-05-01T00:00:00.000Z",
  };
}

function makeWidget(
  widgetType: WidgetSuggestion["widgetType"],
  opts: Partial<Pick<WidgetSuggestion, "injected" | "position" | "confidence" | "reason">> = {},
): WidgetSuggestion {
  return {
    widgetType,
    position: opts.position ?? "after-first-h2",
    confidence: opts.confidence ?? 0.9,
    reason: opts.reason ?? "fordi",
    injected: opts.injected ?? false,
  };
}

function row(
  id: string,
  noveltyReport: NoveltyReport | null,
  widgetSuggestions: WidgetSuggestion[] | unknown = null,
): QualityStatsRow {
  return { id, noveltyReport, widgetSuggestions };
}

// ---------------------------------------------------------------------------
// 1) Tomt vindu → stabil tom shape
// ---------------------------------------------------------------------------

test("aggregateQualityStats: tomt rad-sett → null avgScore + 0 i alle teller", () => {
  const result = aggregateQualityStats([], BASE_FILTERS);
  assert.deepEqual(result.filters, BASE_FILTERS, "filters skal speiles tilbake");
  assert.equal(result.articlesAnalyzed, 0);
  assert.deepEqual(result.novelty.counts, { green: 0, yellow: 0, red: 0 });
  assert.deepEqual(result.novelty.percentages, { green: 0, yellow: 0, red: 0 });
  assert.equal(result.novelty.total, 0);
  assert.equal(result.novelty.avgScore, null, "avgScore må være null, ikke 0/NaN");
  assert.equal(result.novelty.introAvgScore, null, "introAvgScore må være null når ingen segment-data finnes");
  assert.equal(result.novelty.conclusionAvgScore, null, "conclusionAvgScore må være null når ingen segment-data finnes");
  assert.equal(result.novelty.autoRegenAttempted, 0);
  assert.equal(result.novelty.autoRegenSuccess, 0);
  assert.equal(result.widgets.totalSuggestions, 0);
  assert.equal(result.widgets.totalInjected, 0);
  assert.deepEqual(result.widgets.topTypes, []);
  assert.deepEqual(result.pipelineChanges, [], "tom shape skal også ha tom pipelineChanges");
});

// ---------------------------------------------------------------------------
// 2) Prosentregning + avgScore med blandet grønn/gul/rød
// ---------------------------------------------------------------------------

test("aggregateQualityStats: blandet grønn/gul/rød → riktige tellere, prosent (én desimal) og avgScore (tre desimaler)", () => {
  const rows: QualityStatsRow[] = [
    row("a1", makeNovelty("green",  { score: 0.10 })),
    row("a2", makeNovelty("green",  { score: 0.20 })),
    row("a3", makeNovelty("green",  { score: 0.30 })),
    row("a4", makeNovelty("yellow", { score: 0.50 })),
    row("a5", makeNovelty("yellow", { score: 0.60 })),
    row("a6", makeNovelty("red",    { score: 0.95 })),
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS);

  assert.equal(result.articlesAnalyzed, 6);
  assert.equal(result.novelty.total, 6);
  assert.deepEqual(result.novelty.counts, { green: 3, yellow: 2, red: 1 });

  // 3/6 = 50.0, 2/6 = 33.3 (Math.round((2/6)*1000)/10 = 33.3),
  // 1/6 = 16.7 (Math.round((1/6)*1000)/10 = 16.7).
  assert.deepEqual(result.novelty.percentages, { green: 50, yellow: 33.3, red: 16.7 });

  // (0.1+0.2+0.3+0.5+0.6+0.95)/6 = 0.4416... → 0.442 (3 desimaler)
  assert.equal(result.novelty.avgScore, 0.442);
});

test("aggregateQualityStats: ignorerer rapporter uten gyldig status (regression mot tilfeldig jsonb)", () => {
  const broken = { status: "blue", score: 0.3 } as unknown as NoveltyReport;
  const rows: QualityStatsRow[] = [
    row("a1", makeNovelty("green", { score: 0.2 })),
    row("a2", broken),
    row("a3", null),
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS);
  assert.equal(result.novelty.total, 1, "kun gyldig status skal telles");
  assert.deepEqual(result.novelty.counts, { green: 1, yellow: 0, red: 0 });
  assert.equal(result.novelty.avgScore, 0.2);
  assert.equal(result.articlesAnalyzed, 3, "articlesAnalyzed teller alle radene som ble inspisert");
});

test("aggregateQualityStats: ignorerer ikke-numerisk score når avgScore beregnes", () => {
  const garbledScore = makeNovelty("yellow");
  (garbledScore as unknown as { score: number }).score = Number.NaN;
  const rows: QualityStatsRow[] = [
    row("a1", makeNovelty("green", { score: 0.10 })),
    row("a2", garbledScore),
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS);
  assert.equal(result.novelty.total, 2);
  // avg av kun 0.10 (NaN-en hoppes over)
  assert.equal(result.novelty.avgScore, 0.1);
});

// ---------------------------------------------------------------------------
// Task #1028 — segment-snitt for intro/konklusjon
// ---------------------------------------------------------------------------

test("aggregateQualityStats: introAvgScore/conclusionAvgScore bruker kun rapporter med segment-data", () => {
  const withSegments = (
    intro: number,
    conclusion: number,
  ): NoveltyReport => ({
    ...makeNovelty("green", { score: 0.3 }),
    segments: {
      intro: { score: intro, status: "green" },
      conclusion: { score: conclusion, status: "green" },
    },
  });

  const rows: QualityStatsRow[] = [
    row("a1", withSegments(0.10, 0.40)),
    row("a2", withSegments(0.30, 0.60)),
    // Eldre rapport uten segments — skal ikke påvirke segment-snittene.
    row("a3", makeNovelty("green", { score: 0.50 })),
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS);

  // (0.10 + 0.30) / 2 = 0.2
  assert.equal(result.novelty.introAvgScore, 0.2);
  // (0.40 + 0.60) / 2 = 0.5
  assert.equal(result.novelty.conclusionAvgScore, 0.5);
});

test("aggregateQualityStats: ikke-numeriske segment-scores hoppes over", () => {
  const broken: NoveltyReport = {
    ...makeNovelty("green"),
    segments: {
      intro: { score: Number.NaN as unknown as number, status: "green" },
      conclusion: { score: 0.4, status: "green" },
    },
  };
  const ok: NoveltyReport = {
    ...makeNovelty("green"),
    segments: {
      intro: { score: 0.2, status: "green" },
      conclusion: { score: 0.6, status: "green" },
    },
  };
  const result = aggregateQualityStats([row("a1", broken), row("a2", ok)], BASE_FILTERS);
  // Kun 0.2 teller for intro (NaN-en hoppes over)
  assert.equal(result.novelty.introAvgScore, 0.2);
  // (0.4 + 0.6) / 2 = 0.5
  assert.equal(result.novelty.conclusionAvgScore, 0.5);
});

test("aggregateQualityStats: ingen artikler har segments → null på begge segment-snitt", () => {
  const result = aggregateQualityStats(
    [row("a1", makeNovelty("green")), row("a2", makeNovelty("yellow"))],
    BASE_FILTERS,
  );
  assert.equal(result.novelty.introAvgScore, null);
  assert.equal(result.novelty.conclusionAvgScore, null);
});

// ---------------------------------------------------------------------------
// 3) autoRegenSuccess teller bare når status ≠ rød
// ---------------------------------------------------------------------------

test("aggregateQualityStats: autoRegenSuccess teller bare når status er grønn/gul (ikke rød)", () => {
  const rows: QualityStatsRow[] = [
    row("a1", makeNovelty("green",  { autoRegenAttempted: true })),
    row("a2", makeNovelty("yellow", { autoRegenAttempted: true })),
    row("a3", makeNovelty("red",    { autoRegenAttempted: true })),
    row("a4", makeNovelty("red",    { autoRegenAttempted: true })),
    row("a5", makeNovelty("green",  { autoRegenAttempted: false })),
    row("a6", makeNovelty("green")), // autoRegenAttempted = undefined
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS);
  assert.equal(result.novelty.autoRegenAttempted, 4, "4 forsøkte regenereringer");
  assert.equal(result.novelty.autoRegenSuccess, 2, "kun de 2 som endte ≠ rød skal telles som suksess");
});

// ---------------------------------------------------------------------------
// 4) Klyngemedlemskap: pillar + spokes via pillarArticleId, ekskluder fremmede
// ---------------------------------------------------------------------------

test("buildClusterArticleIds: pillar + spokes returneres som unik liste", () => {
  const ids = buildClusterArticleIds(
    { pillarArticleId: "pillar-1" },
    [{ id: "spoke-a" }, { id: "spoke-b" }, { id: "spoke-c" }],
  );
  assert.deepEqual(ids, ["pillar-1", "spoke-a", "spoke-b", "spoke-c"]);
});

test("buildClusterArticleIds: dedupliserer pillar hvis spokes ved et uhell inneholder den", () => {
  const ids = buildClusterArticleIds(
    { pillarArticleId: "pillar-1" },
    [{ id: "pillar-1" }, { id: "spoke-a" }],
  );
  assert.deepEqual(ids, ["pillar-1", "spoke-a"]);
});

test("buildClusterArticleIds: klynge mangler pillar → tom liste (handleren tolker som tomt resultat)", () => {
  assert.deepEqual(buildClusterArticleIds(null, []), []);
  assert.deepEqual(buildClusterArticleIds({ pillarArticleId: null }, [{ id: "x" }]), []);
  assert.deepEqual(buildClusterArticleIds(undefined, [{ id: "x" }]), []);
});

test("klyngefilter inkluderer pillar + spokes, men ekskluderer fremmede artikler i aggregatet", () => {
  // Simulerer hva handleren gjør: bygger cluster-id-listen, og aggregerer
  // kun radene som faktisk hører til klyngen (DB-laget gjør `inArray`-
  // filtreringen i prod — her speiler vi det med en JS-filter).
  const clusterIds = buildClusterArticleIds(
    { pillarArticleId: "pillar-1" },
    [{ id: "spoke-a" }, { id: "spoke-b" }],
  );
  const allRows: QualityStatsRow[] = [
    row("pillar-1",       makeNovelty("green",  { score: 0.1 })),
    row("spoke-a",        makeNovelty("yellow", { score: 0.5 })),
    row("spoke-b",        makeNovelty("red",    { score: 0.9 })),
    row("foreign-1",      makeNovelty("green",  { score: 0.2 })),
    row("foreign-2",      makeNovelty("red",    { score: 0.95 })),
  ];
  const filtered = allRows.filter(r => clusterIds.includes(r.id));
  const result = aggregateQualityStats(filtered, { days: 7, clusterId: "cluster-1", categoryId: null });

  assert.equal(result.articlesAnalyzed, 3, "kun pillar + 2 spokes — fremmede artikler ekskludert");
  assert.deepEqual(result.novelty.counts, { green: 1, yellow: 1, red: 1 });
  // (0.1+0.5+0.9)/3 = 0.5 nøyaktig
  assert.equal(result.novelty.avgScore, 0.5);
  // Sjekk at klynge-filter-feltet bevares i responsen
  assert.equal(result.filters.clusterId, "cluster-1");
});

// ---------------------------------------------------------------------------
// Task #1027 — `excludeArticleId` ekskluderer den åpne artikkelen fra snittet
// Handleren legger på `ne(articles.id, excludeArticleId)` i SQL-laget; her
// speiler vi den filtreringen i JS og verifiserer at aggregatet endrer seg
// som forventet (snittet og bøtte-prosentene reflekterer "klyngen uten meg
// selv"), og at filteret returneres uendret tilbake til frontend.
// ---------------------------------------------------------------------------

test("excludeArticleId: aggregat utelater den åpne artikkelen fra snitt og prosenter", () => {
  const allRows: QualityStatsRow[] = [
    row("self",    makeNovelty("red",   { score: 0.95 })), // den åpne artikkelen
    row("peer-a",  makeNovelty("green", { score: 0.10 })),
    row("peer-b",  makeNovelty("green", { score: 0.20 })),
    row("peer-c",  makeNovelty("yellow",{ score: 0.50 })),
  ];
  const filters: QualityStatsFilters = {
    days: 7,
    clusterId: "cluster-1",
    categoryId: null,
    excludeArticleId: "self",
  };

  // Speiler DB-filteret (`ne(articles.id, excludeArticleId)`).
  const filtered = allRows.filter(r => r.id !== filters.excludeArticleId);
  const result = aggregateQualityStats(filtered, filters);

  assert.equal(result.articlesAnalyzed, 3, "den åpne artikkelen er ekskludert");
  assert.deepEqual(result.novelty.counts, { green: 2, yellow: 1, red: 0 });
  // Uten exclude ville snittet vært (0.95+0.1+0.2+0.5)/4 = 0.4375. Med
  // exclude blir det (0.1+0.2+0.5)/3 ≈ 0.2667 → 0.267, som er en reelt
  // mer rettferdig baseline for "Denne vs. klyngen"-pilen.
  assert.equal(result.novelty.avgScore, 0.267);
  // 2/3 = 66.7 %, 1/3 = 33.3 %
  assert.deepEqual(result.novelty.percentages, { green: 66.7, yellow: 33.3, red: 0 });
  assert.equal(result.filters.excludeArticleId, "self", "filtret speiles tilbake");
});

test("excludeArticleId: utelatt → samme resultat som om feltet ikke fantes", () => {
  const rows: QualityStatsRow[] = [
    row("a1", makeNovelty("green", { score: 0.2 })),
    row("a2", makeNovelty("red",   { score: 0.9 })),
  ];
  const baseline = aggregateQualityStats(rows, BASE_FILTERS);
  const withNullExclude = aggregateQualityStats(rows, {
    ...BASE_FILTERS,
    excludeArticleId: null,
  });
  assert.deepEqual(withNullExclude.novelty, baseline.novelty);
  assert.equal(withNullExclude.articlesAnalyzed, baseline.articlesAnalyzed);
});

// ---------------------------------------------------------------------------
// 5) Top-5 widget-typer: sortert etter injiserte først, deretter foreslåtte
// ---------------------------------------------------------------------------

test("aggregateQualityStats: topTypes sorteres etter injected desc, så suggested desc; max 5", () => {
  // 7 typer for å verifisere slice(0, 5) i tillegg til sorten.
  const rows: QualityStatsRow[] = [
    // toc-widget: 3 suggested, 2 injected
    row("a1", makeNovelty("green"), [
      makeWidget("toc-widget", { injected: true }),
      makeWidget("toc-widget", { injected: true }),
      makeWidget("toc-widget", { injected: false }),
    ]),
    // stats-widget: 2 suggested, 2 injected
    row("a2", makeNovelty("green"), [
      makeWidget("stats-widget", { injected: true }),
      makeWidget("stats-widget", { injected: true }),
    ]),
    // accordion-widget: 5 suggested, 1 injected
    row("a3", makeNovelty("green"), [
      makeWidget("accordion-widget", { injected: true }),
      makeWidget("accordion-widget", { injected: false }),
      makeWidget("accordion-widget", { injected: false }),
      makeWidget("accordion-widget", { injected: false }),
      makeWidget("accordion-widget", { injected: false }),
    ]),
    // pros-cons-widget: 3 suggested, 0 injected
    row("a4", makeNovelty("green"), [
      makeWidget("pros-cons-widget"),
      makeWidget("pros-cons-widget"),
      makeWidget("pros-cons-widget"),
    ]),
    // checklist-widget: 1 suggested, 0 injected
    row("a5", makeNovelty("green"), [
      makeWidget("checklist-widget"),
    ]),
    // cta-widget: 4 suggested, 0 injected
    row("a6", makeNovelty("green"), [
      makeWidget("cta-widget"),
      makeWidget("cta-widget"),
      makeWidget("cta-widget"),
      makeWidget("cta-widget"),
    ]),
    // related-content-widget: 2 suggested, 0 injected
    row("a7", makeNovelty("green"), [
      makeWidget("related-content-widget"),
      makeWidget("related-content-widget"),
    ]),
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS);

  assert.equal(result.widgets.totalSuggestions, 3 + 2 + 5 + 3 + 1 + 4 + 2);
  assert.equal(result.widgets.totalInjected, 2 + 2 + 1);

  // Forventet rekkefølge:
  //   toc-widget       (inj 2, sug 3)   ← inj 2 vinner over stats inj 2 fordi sug 3 > 2
  //   stats-widget     (inj 2, sug 2)
  //   accordion-widget (inj 1, sug 5)
  //   cta-widget       (inj 0, sug 4)   ← injiserte vinner alltid over bare-foreslåtte
  //   pros-cons-widget (inj 0, sug 3)
  //   (related-content sug 2 og checklist sug 1 faller utenfor topp-5)
  assert.deepEqual(result.widgets.topTypes, [
    { widgetType: "toc-widget",       injected: 2, suggested: 3 },
    { widgetType: "stats-widget",     injected: 2, suggested: 2 },
    { widgetType: "accordion-widget", injected: 1, suggested: 5 },
    { widgetType: "cta-widget",       injected: 0, suggested: 4 },
    { widgetType: "pros-cons-widget", injected: 0, suggested: 3 },
  ]);
  assert.equal(result.widgets.topTypes.length, 5, "max 5 typer i topp-listen");
});

test("aggregateQualityStats: ugyldige widget-poster i jsonb hoppes over uten å krasje", () => {
  const rows: QualityStatsRow[] = [
    row("a1", makeNovelty("green"), [
      makeWidget("toc-widget", { injected: true }),
      // Ugyldige poster — feil position, manglende felt, helt feil shape
      { widgetType: "toc-widget", position: "midt-i-blanke", confidence: 1, reason: "x" } as unknown as WidgetSuggestion,
      { foo: "bar" } as unknown as WidgetSuggestion,
      null as unknown as WidgetSuggestion,
    ]),
    // widgetSuggestions er ikke array — typisk når jsonb-en er en string eller {}
    row("a2", makeNovelty("green"), "ikke en liste"),
    row("a3", makeNovelty("green"), { not: "an array" }),
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS);
  assert.equal(result.widgets.totalSuggestions, 1, "kun den gyldige widget-posten skal telles");
  assert.equal(result.widgets.totalInjected, 1);
  assert.deepEqual(result.widgets.topTypes, [
    { widgetType: "toc-widget", injected: 1, suggested: 1 },
  ]);
});

// ---------------------------------------------------------------------------
// Task #649 — buildNoveltyWindow + buckets-aggregering
// Vi bruker en fast `now` (UTC midnatt) slik at vinduet er deterministisk
// og ikke avhenger av når testene kjører.
// ---------------------------------------------------------------------------

test("buildNoveltyWindow: returnerer nøyaktig N dagsnøkler, sortert stigende, siste = `now` UTC", () => {
  const now = new Date("2026-05-01T12:34:56.000Z");
  const w = buildNoveltyWindow(7, now);
  assert.equal(w.dayKeys.length, 7, "skal alltid være presis N bøtter");
  assert.deepEqual(w.dayKeys, [
    "2026-04-25",
    "2026-04-26",
    "2026-04-27",
    "2026-04-28",
    "2026-04-29",
    "2026-04-30",
    "2026-05-01",
  ]);
  assert.equal(w.endUtcMs, Date.UTC(2026, 4, 1));
  assert.equal(w.startUtcMs, Date.UTC(2026, 3, 25));
});

test("buildNoveltyWindow: ugyldig/negativ days faller tilbake til 7, og bound oppad til 365", () => {
  const now = new Date("2026-05-01T00:00:00.000Z");
  assert.equal(buildNoveltyWindow(0, now).dayKeys.length, 7);
  assert.equal(buildNoveltyWindow(-3, now).dayKeys.length, 7);
  assert.equal(buildNoveltyWindow(Number.NaN, now).dayKeys.length, 7);
  assert.equal(buildNoveltyWindow(10_000, now).dayKeys.length, 365);
});

test("buildNoveltyWindow: krysser DST-overgang uten å miste/duplisere dager", () => {
  // Europe/Oslo går fra sommer- til vintertid 26. okt 2025. Vi sjekker at
  // bøttene fortsatt er nøyaktig 7 unike UTC-dager rundt overgangen.
  const now = new Date("2025-10-28T00:00:00.000Z");
  const w = buildNoveltyWindow(7, now);
  assert.equal(w.dayKeys.length, 7);
  assert.equal(new Set(w.dayKeys).size, 7, "alle dagsnøkler må være unike");
  assert.equal(w.dayKeys[w.dayKeys.length - 1], "2025-10-28");
});

test("aggregateQualityStats: produserer nøyaktig `days` bøtter, sortert stigende på dato", () => {
  const now = new Date("2026-05-01T00:00:00.000Z");
  const result = aggregateQualityStats([], BASE_FILTERS, now);
  assert.equal(result.buckets.length, 7);
  for (let i = 1; i < result.buckets.length; i++) {
    assert.ok(
      result.buckets[i - 1].date < result.buckets[i].date,
      "bøttene må være sortert stigende på dato",
    );
  }
  assert.equal(result.buckets[result.buckets.length - 1].date, "2026-05-01");
  for (const b of result.buckets) {
    assert.deepEqual(
      { green: b.green, yellow: b.yellow, red: b.red },
      { green: 0, yellow: 0, red: 0 },
      "tomme rader → alle bøtter er 0/0/0",
    );
  }
});

test("aggregateQualityStats: bøtter teller pr UTC-dag basert på computedAt, med fallback til row.updatedAt", () => {
  const now = new Date("2026-05-01T00:00:00.000Z");
  const greenWithComputed: NoveltyReport = {
    ...makeNovelty("green"),
    computedAt: "2026-04-29T10:00:00.000Z",
  };
  const yellowWithComputed: NoveltyReport = {
    ...makeNovelty("yellow"),
    computedAt: "2026-05-01T01:00:00.000Z",
  };
  const redNoComputed: NoveltyReport = {
    ...makeNovelty("red"),
    computedAt: undefined as unknown as string,
  };
  const rows: QualityStatsRow[] = [
    { id: "a1", noveltyReport: greenWithComputed, widgetSuggestions: null },
    { id: "a2", noveltyReport: yellowWithComputed, widgetSuggestions: null },
    {
      id: "a3",
      noveltyReport: redNoComputed,
      widgetSuggestions: null,
      updatedAt: new Date("2026-04-30T23:30:00.000Z"),
    },
  ];
  const result = aggregateQualityStats(rows, BASE_FILTERS, now);
  const byDate = Object.fromEntries(result.buckets.map((b) => [b.date, b]));
  assert.equal(byDate["2026-04-29"].green, 1);
  assert.equal(byDate["2026-04-30"].red, 1, "fallback til updatedAt-dagen");
  assert.equal(byDate["2026-05-01"].yellow, 1);
});

// ---------------------------------------------------------------------------
// Task #664 — pipeline-versjon-bytter som markørlinjer i tidsserien
// ---------------------------------------------------------------------------

test("buildPipelineChangeMarkers: filtrerer bort endringer utenfor vinduet", () => {
  const dayKeys = ["2026-04-29", "2026-04-30", "2026-05-01"];
  const markers = buildPipelineChangeMarkers(
    [
      { changedAt: new Date("2026-04-20T12:00:00.000Z"), summary: "for tidlig" },
      { changedAt: new Date("2026-04-30T08:30:00.000Z"), summary: "promptNoveltyThreshold: 0.85 → 0.9" },
      { changedAt: new Date("2026-05-02T12:00:00.000Z"), summary: "for sent" },
    ],
    dayKeys,
  );
  assert.equal(markers.length, 1);
  assert.equal(markers[0].date, "2026-04-30");
  assert.equal(markers[0].summary, "promptNoveltyThreshold: 0.85 → 0.9");
});

test("buildPipelineChangeMarkers: slår sammen flere endringer på samme UTC-dag", () => {
  const dayKeys = ["2026-04-30", "2026-05-01"];
  const markers = buildPipelineChangeMarkers(
    [
      { changedAt: new Date("2026-04-30T08:00:00.000Z"), summary: "A" },
      { changedAt: new Date("2026-04-30T20:00:00.000Z"), summary: "B" },
    ],
    dayKeys,
  );
  assert.equal(markers.length, 1);
  assert.equal(markers[0].date, "2026-04-30");
  assert.ok(markers[0].summary.includes("A"));
  assert.ok(markers[0].summary.includes("B"));
});

test("buildPipelineChangeMarkers: ignorerer rader uten summary eller med ugyldig dato", () => {
  const dayKeys = ["2026-04-30", "2026-05-01"];
  const markers = buildPipelineChangeMarkers(
    [
      { changedAt: new Date("2026-04-30T08:00:00.000Z"), summary: null },
      { changedAt: null, summary: "ingen dato" },
      { changedAt: new Date("invalid"), summary: "også ugyldig" },
    ],
    dayKeys,
  );
  assert.deepEqual(markers, []);
});

test("aggregateQualityStats: pipelineChanges inkluderes i responsen og er sortert stigende", () => {
  const now = new Date("2026-05-01T00:00:00.000Z");
  const result = aggregateQualityStats([], BASE_FILTERS, now, [
    { changedAt: new Date("2026-05-01T01:00:00.000Z"), summary: "to" },
    { changedAt: new Date("2026-04-28T01:00:00.000Z"), summary: "en" },
  ]);
  assert.equal(result.pipelineChanges.length, 2);
  assert.equal(result.pipelineChanges[0].date, "2026-04-28");
  assert.equal(result.pipelineChanges[1].date, "2026-05-01");
});

// ---------------------------------------------------------------------------
// Task #1784 — outline-treffprosent på tvers av artikler
// ---------------------------------------------------------------------------

test("extractActualHeadings: plukker ut H2/H3 i rekkefølge og hopper over tom tekst", () => {
  const html =
    "<p>intro</p><h2>Første</h2><p>tekst</p><h3>  Andre  </h3><h2></h2><h3>Tredje</h3>";
  assert.deepEqual(extractActualHeadings(html), [
    { heading: "Første", level: "H2" },
    { heading: "Andre", level: "H3" },
    { heading: "Tredje", level: "H3" },
  ]);
});

test("computeOutlineMatch: case/whitespace-insensitivt og bruker hvert faktisk match maks én gang", () => {
  const planned = [
    { heading: "Hva er betakaroten?", level: "H2" as const },
    { heading: "Dosering", level: "H2" as const },
    { heading: "Bivirkninger", level: "H2" as const },
  ];
  const actual = [
    { heading: "  hva er BETAKAROTEN?  ", level: "H2" as const },
    { heading: "Dosering", level: "H2" as const },
    { heading: "Dosering", level: "H3" as const }, // duplikat skal ikke matche andre planlagte
  ];
  const r = computeOutlineMatch(planned, actual);
  assert.equal(r.plannedCount, 3);
  assert.equal(r.matchedCount, 2, "kun to planlagte matcher selv om Dosering finnes to ganger");
  assert.equal(r.missingCount, 1);
});

test("computeOutlineMatch: tom planned → 0/0/0", () => {
  const r = computeOutlineMatch([], [{ heading: "X", level: "H2" }]);
  assert.deepEqual(r, { plannedCount: 0, matchedCount: 0, missingCount: 0 });
});

test("aggregateOutlineStats: tomt sett → null avgMatchRate, 0 i alle teller", () => {
  const r = aggregateOutlineStats([]);
  assert.equal(r.articlesWithBlueprint, 0);
  assert.equal(r.avgMatchRate, null);
  assert.equal(r.totalPlanned, 0);
  assert.equal(r.totalMatched, 0);
  assert.equal(r.totalMissing, 0);
  assert.deepEqual(r.topMissing, []);
});

test("aggregateOutlineStats: snitt-match-rate, totaler og topp-10 sortering", () => {
  const items: OutlineArticleMatch[] = [
    // 11 artikler — 10 med avvik + 1 perfekt — for å verifisere slice(0,10).
    { articleId: "a1",  title: "A1",  slug: "a1",  plannedCount: 10, matchedCount: 2, missingCount: 8, matchRate: 0.2 },
    { articleId: "a2",  title: "A2",  slug: "a2",  plannedCount: 10, matchedCount: 3, missingCount: 7, matchRate: 0.3 },
    { articleId: "a3",  title: "A3",  slug: "a3",  plannedCount: 10, matchedCount: 4, missingCount: 6, matchRate: 0.4 },
    { articleId: "a4",  title: "A4",  slug: "a4",  plannedCount: 10, matchedCount: 5, missingCount: 5, matchRate: 0.5 },
    { articleId: "a5",  title: "A5",  slug: "a5",  plannedCount: 10, matchedCount: 6, missingCount: 4, matchRate: 0.6 },
    { articleId: "a6",  title: "A6",  slug: "a6",  plannedCount: 10, matchedCount: 7, missingCount: 3, matchRate: 0.7 },
    { articleId: "a7",  title: "A7",  slug: "a7",  plannedCount: 10, matchedCount: 8, missingCount: 2, matchRate: 0.8 },
    { articleId: "a8",  title: "A8",  slug: "a8",  plannedCount: 10, matchedCount: 9, missingCount: 1, matchRate: 0.9 },
    // To med likt missingCount=2 — den med lavere matchRate skal komme først.
    { articleId: "a9",  title: "A9",  slug: "a9",  plannedCount:  4, matchedCount: 2, missingCount: 2, matchRate: 0.5 },
    { articleId: "a10", title: "A10", slug: "a10", plannedCount: 20, matchedCount:18, missingCount: 2, matchRate: 0.9 },
    // Perfekt — skal ikke vises i topMissing.
    { articleId: "a11", title: "A11", slug: "a11", plannedCount:  5, matchedCount: 5, missingCount: 0, matchRate: 1.0 },
  ];
  const r = aggregateOutlineStats(items);

  assert.equal(r.articlesWithBlueprint, 11);
  assert.equal(r.totalPlanned, 10*8 + 4 + 20 + 5);
  assert.equal(r.totalMatched, 2+3+4+5+6+7+8+9 + 2 + 18 + 5);
  assert.equal(r.totalMissing, 8+7+6+5+4+3+2+1 + 2 + 2 + 0);

  // Snitt = (0.2+0.3+0.4+0.5+0.6+0.7+0.8+0.9+0.5+0.9+1.0)/11 = 6.8/11 ≈ 0.618
  assert.equal(r.avgMatchRate, 0.618);

  assert.equal(r.topMissing.length, 10, "topp-10 — perfekt artikkel ekskludert");
  assert.equal(r.topMissing[0].articleId, "a1", "flest mangler først");
  assert.equal(r.topMissing[1].articleId, "a2");
  // Likt missingCount=2 → lavere matchRate (0.5) før høyere (0.9)
  const a9Index = r.topMissing.findIndex((x) => x.articleId === "a9");
  const a10Index = r.topMissing.findIndex((x) => x.articleId === "a10");
  assert.ok(a9Index !== -1 && a10Index !== -1);
  assert.ok(a9Index < a10Index, "a9 (matchRate 0.5) skal komme før a10 (matchRate 0.9) ved likt missingCount");
  assert.ok(!r.topMissing.some((x) => x.articleId === "a11"), "perfekt artikkel skal ikke være med");
});

test("aggregateQualityStats: outline-felt er tom shape når ingen outlineItems sendes inn", () => {
  const result = aggregateQualityStats([], BASE_FILTERS);
  assert.deepEqual(result.outline, {
    articlesWithBlueprint: 0,
    avgMatchRate: null,
    totalPlanned: 0,
    totalMatched: 0,
    totalMissing: 0,
    topMissing: [],
  });
});

test("aggregateQualityStats: outline-felt fylles fra outlineItems-parameter", () => {
  const outlineItems: OutlineArticleMatch[] = [
    { articleId: "a1", title: "A1", slug: "a1", plannedCount: 4, matchedCount: 2, missingCount: 2, matchRate: 0.5 },
    { articleId: "a2", title: "A2", slug: "a2", plannedCount: 4, matchedCount: 4, missingCount: 0, matchRate: 1.0 },
  ];
  const result = aggregateQualityStats([], BASE_FILTERS, new Date(), [], outlineItems);
  assert.equal(result.outline.articlesWithBlueprint, 2);
  assert.equal(result.outline.avgMatchRate, 0.75);
  assert.equal(result.outline.totalPlanned, 8);
  assert.equal(result.outline.totalMatched, 6);
  assert.equal(result.outline.totalMissing, 2);
  assert.equal(result.outline.topMissing.length, 1, "kun a1 har manglende seksjoner");
  assert.equal(result.outline.topMissing[0].articleId, "a1");
});
