// Task #640 — enhetstester for novelty-motor.
//
// Vi mocker `getEmbedding` og DB-spørringene via override-registry-en
// (`__setNoveltyTestOverrides`) slik at hele compute-stien kjører uten
// å kreve OpenAI-nøkkel eller Postgres. Embedding-vektorene er små,
// håndlagde 4D-vektorer hvor cosine-similariteten er kontrollert til
// å falle i hver av de tre tersklene (rød ≥ 0.85, gul ∈ [0.78, 0.85),
// grønn < 0.78) som novelty-motoren bruker som default.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  computePromptNovelty,
  computeArticleNovelty,
  persistArticleNovelty,
  getArticleNoveltyReport,
  getBlueprintNoveltyReport,
  buildBlueprintPromptText,
  extractIntro,
  extractConclusion,
  __setNoveltyTestOverrides,
  __resetNoveltyTestOverrides,
} from "./novelty-engine";
import type { ArticleBlueprint, NoveltyReport } from "@shared/schema";

// Typesikret fabrikk: returnerer en gyldig ArticleBlueprint-instans for
// tester. Mange kolonner er ikke relevante for `buildBlueprintPromptText`,
// men vi unngår `as any`-cast ved å fylle inn defaults for alle felter
// som ikke er null-able i schemaet (`id`, `contentPlanItemId`, `topic`,
// `primaryKeyword`, `status`, `createdAt`, `updatedAt`).
function makeBlueprint(overrides: Partial<ArticleBlueprint> = {}): ArticleBlueprint {
  const now = new Date();
  return {
    id: "bp_test",
    contentPlanItemId: "cpi_test",
    articleId: null,
    parentBlueprintId: null,
    variantLabel: null,
    topic: "Generisk emne",
    primaryKeyword: "generisk",
    angleTitle: null,
    angleHook: null,
    angleAlternatives: null,
    audienceSegment: null,
    funnelStage: "MOFU",
    intentType: "informational",
    topicClusterId: null,
    clusterRole: "standalone",
    toneOverride: null,
    articleLengthOverride: null,
    suggestedWidgets: null,
    externalSources: null,
    internalLinks: null,
    imageConcept: null,
    imageConceptAlternatives: null,
    outline: null,
    estimatedCostNok: null,
    estimatedTimeMinutes: null,
    variantsCount: 1,
    variantInstructions: null,
    notes: null,
    status: "draft",
    approvedAt: null,
    usedAt: null,
    noveltyReport: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Hjelpere: bygg vektorer med kjent cosine-similaritet mot referansen [1,0]
// (i 2D). Vi parameteriserer på vinkelen (radianer) — cosine-likheten
// blir da `cos(theta)`. Slik kan vi treffe nøyaktige bånd:
//   - red:    cos(theta) >= 0.85   → theta = acos(0.90) ≈ 0.4510 rad
//   - yellow: cos(theta) ∈ [0.78, 0.85) → theta = acos(0.83) ≈ 0.5917 rad
//   - green:  cos(theta) <  0.78    → theta = acos(0.50) = π/3 ≈ 1.047 rad
// ---------------------------------------------------------------------------

const REF: number[] = [1, 0];
function vecAt(theta: number): number[] {
  return [Math.cos(theta), Math.sin(theta)];
}
const RED_VEC = vecAt(Math.acos(0.90));    // similarity ≈ 0.90
const YELLOW_VEC = vecAt(Math.acos(0.83)); // similarity ≈ 0.83
const GREEN_VEC = vecAt(Math.acos(0.50));  // similarity = 0.50

// Felles override-bunn for prompt-tester. Returnerer *referansevektoren*
// for nytt input, og DB-rader populeres pr test for ønsket score-bånd.
function basePromptOverrides(neighborEmbedding: number[]) {
  return {
    getEmbedding: async (_text: string) => REF,
    loadRecentPromptEmbeddings: async (_excludeId: string) => [
      { id: "pe_1", blueprintId: "bp_neighbor", embedding: neighborEmbedding },
    ],
    loadBlueprintTitleMap: async (_ids: string[]) =>
      new Map([["bp_neighbor", { title: "Naboen", slug: "naboen" }]]),
    loadThresholds: async () => ({ prompt: 0.85, article: 0.82 }),
    persistPromptEmbedding: async () => {/* no-op */},
  };
}

// ---------------------------------------------------------------------------
// computePromptNovelty — green/yellow/red ut fra terskel 0.85
// ---------------------------------------------------------------------------

test("computePromptNovelty returns red status when nearest neighbor >= 0.85", async (t) => {
  __setNoveltyTestOverrides(basePromptOverrides(RED_VEC));
  t.after(__resetNoveltyTestOverrides);

  const report = await computePromptNovelty("bp_self", "et tilstrekkelig langt prompt");
  assert.ok(report, "skal returnere en rapport");
  assert.equal(report!.status, "red");
  assert.equal(report!.scope, "prompt");
  assert.ok(report!.score >= 0.85, `score ${report!.score} skal være >= 0.85`);
  assert.equal(report!.thresholds.red, 0.85);
  assert.ok(Math.abs(report!.thresholds.yellow - 0.78) < 1e-9);
  assert.ok(report!.suggestion, "rød rapport skal ha forslag");
  assert.equal(report!.nearestNeighbors[0]?.title, "Naboen");
});

test("computePromptNovelty returns yellow status when nearest neighbor in [0.78, 0.85)", async (t) => {
  __setNoveltyTestOverrides(basePromptOverrides(YELLOW_VEC));
  t.after(__resetNoveltyTestOverrides);

  const report = await computePromptNovelty("bp_self", "et tilstrekkelig langt prompt");
  assert.ok(report);
  assert.equal(report!.status, "yellow");
  assert.ok(report!.score >= 0.78 && report!.score < 0.85,
    `score ${report!.score} skal ligge i gult bånd`);
  assert.ok(report!.suggestion, "gul rapport skal også ha forslag");
});

test("computePromptNovelty returns green status when nearest neighbor < 0.78", async (t) => {
  __setNoveltyTestOverrides(basePromptOverrides(GREEN_VEC));
  t.after(__resetNoveltyTestOverrides);

  const report = await computePromptNovelty("bp_self", "et tilstrekkelig langt prompt");
  assert.ok(report);
  assert.equal(report!.status, "green");
  assert.ok(report!.score < 0.78, `score ${report!.score} skal være under 0.78`);
  assert.equal(report!.suggestion, null, "grønn rapport skal ikke ha forslag");
});

test("computePromptNovelty returns null for too-short prompt", async (t) => {
  __setNoveltyTestOverrides(basePromptOverrides(RED_VEC));
  t.after(__resetNoveltyTestOverrides);

  const report = await computePromptNovelty("bp_self", "kort");
  assert.equal(report, null);
});

test("computePromptNovelty returns null when embedding is unavailable", async (t) => {
  __setNoveltyTestOverrides({
    getEmbedding: async () => null,
  });
  t.after(__resetNoveltyTestOverrides);

  const report = await computePromptNovelty("bp_self", "et tilstrekkelig langt prompt");
  assert.equal(report, null);
});

test("computePromptNovelty: green when corpus is empty", async (t) => {
  __setNoveltyTestOverrides({
    getEmbedding: async () => REF,
    loadRecentPromptEmbeddings: async () => [],
    loadBlueprintTitleMap: async () => new Map(),
    loadThresholds: async () => ({ prompt: 0.85, article: 0.82 }),
    persistPromptEmbedding: async () => {/* no-op */},
  });
  t.after(__resetNoveltyTestOverrides);

  const report = await computePromptNovelty("bp_self", "et tilstrekkelig langt prompt");
  assert.ok(report);
  assert.equal(report!.status, "green");
  assert.equal(report!.score, 0);
  assert.equal(report!.nearestNeighbors.length, 0);
});

// ---------------------------------------------------------------------------
// computeArticleNovelty — green/yellow/red ut fra terskel 0.82
// ---------------------------------------------------------------------------

const ARTICLE_HTML =
  "<h2>Innledning</h2><p>" + "lorem ipsum ".repeat(40) +
  "</p><h2>Hovedpoeng</h2><p>" + "annet innhold ".repeat(40) +
  "</p><h2>Konklusjon</h2><p>" + "siste avsnitt ".repeat(40) + "</p>";

function baseArticleOverrides(neighborFullEmbedding: number[]) {
  return {
    getEmbedding: async (_text: string) => REF,
    loadRecentArticleEmbeddings: async (_excludeId: string) => [
      { id: "ae_1", articleId: "art_neighbor", kind: "full",
        embedding: neighborFullEmbedding },
      { id: "ae_2", articleId: "art_neighbor", kind: "intro",
        embedding: GREEN_VEC },
      { id: "ae_3", articleId: "art_neighbor", kind: "conclusion",
        embedding: GREEN_VEC },
    ],
    loadArticleTitleMap: async (_ids: string[]) =>
      new Map([["art_neighbor", { title: "Tidligere artikkel", slug: "naboen" }]]),
    loadThresholds: async () => ({ prompt: 0.85, article: 0.82 }),
  };
}

test("computeArticleNovelty: red when full-text neighbor >= 0.82", async (t) => {
  __setNoveltyTestOverrides(baseArticleOverrides(RED_VEC));
  t.after(__resetNoveltyTestOverrides);

  const result = await computeArticleNovelty("art_self", ARTICLE_HTML, "Min artikkel");
  assert.ok(result, "skal returnere ArticleNoveltyResult");
  assert.equal(result!.report.status, "red");
  assert.equal(result!.report.scope, "article");
  assert.ok(result!.report.score >= 0.82);
  assert.equal(result!.report.thresholds.red, 0.82);
  // Yellow-grensen er red - 0.07 = 0.75
  assert.ok(Math.abs(result!.report.thresholds.yellow - 0.75) < 1e-9);
  assert.ok(result!.report.suggestion);
  assert.ok(result!.report.segments, "skal ha segments-rapport");
});

test("computeArticleNovelty: yellow when full-text neighbor in [0.75, 0.82)", async (t) => {
  // Vi trenger en vektor med similarity ≈ 0.78 — innenfor det gule båndet
  // for artikkel-terskelen (rød=0.82 → gul=0.75).
  const ART_YELLOW_VEC = vecAt(Math.acos(0.78));
  __setNoveltyTestOverrides(baseArticleOverrides(ART_YELLOW_VEC));
  t.after(__resetNoveltyTestOverrides);

  const result = await computeArticleNovelty("art_self", ARTICLE_HTML, "Min artikkel");
  assert.ok(result);
  assert.equal(result!.report.status, "yellow");
  assert.ok(result!.report.score >= 0.75 && result!.report.score < 0.82);
});

test("computeArticleNovelty: green when full-text neighbor < 0.75", async (t) => {
  __setNoveltyTestOverrides(baseArticleOverrides(GREEN_VEC));
  t.after(__resetNoveltyTestOverrides);

  const result = await computeArticleNovelty("art_self", ARTICLE_HTML, "Min artikkel");
  assert.ok(result);
  assert.equal(result!.report.status, "green");
  assert.ok(result!.report.score < 0.75);
  assert.equal(result!.report.suggestion, null);
});

test("computeArticleNovelty returns null for very short content", async (t) => {
  __setNoveltyTestOverrides(baseArticleOverrides(RED_VEC));
  t.after(__resetNoveltyTestOverrides);

  const result = await computeArticleNovelty("art_self", "<p>kort</p>", "T");
  assert.equal(result, null);
});

test("computeArticleNovelty returns null when embedding unavailable", async (t) => {
  __setNoveltyTestOverrides({ getEmbedding: async () => null });
  t.after(__resetNoveltyTestOverrides);

  const result = await computeArticleNovelty("art_self", ARTICLE_HTML, "Min artikkel");
  assert.equal(result, null);
});

test("computeArticleNovelty exposes intro/conclusion segment scores", async (t) => {
  __setNoveltyTestOverrides({
    // Returner forskjellige embeddings basert på rolle slik at vi kan
    // skille intro fra konklusjon. Bruker tekst-prefikset som hint.
    getEmbedding: async (text: string) => {
      // Intro = første 800 tegn, conclusion = siste 800. Vi kan ikke se
      // hvilken kall som er hvilken her, så vi gir alle samme REF — men
      // sammenlikner mot "intro"-naboen og "conclusion"-naboen separat.
      return REF;
    },
    loadRecentArticleEmbeddings: async () => [
      { id: "ae_full", articleId: "art_neighbor", kind: "full",   embedding: GREEN_VEC },
      { id: "ae_int",  articleId: "art_neighbor", kind: "intro",  embedding: RED_VEC },
      { id: "ae_con",  articleId: "art_neighbor", kind: "conclusion", embedding: YELLOW_VEC },
    ],
    loadArticleTitleMap: async () =>
      new Map([["art_neighbor", { title: "Naboen", slug: "naboen" }]]),
    loadThresholds: async () => ({ prompt: 0.85, article: 0.82 }),
  });
  t.after(__resetNoveltyTestOverrides);

  const result = await computeArticleNovelty("art_self", ARTICLE_HTML, "Min artikkel");
  assert.ok(result);
  const seg = result!.report.segments!;
  // Intro-naboen er RED_VEC (≈0.90) → over rød-terskelen 0.82
  assert.equal(seg.intro.status, "red");
  assert.ok(seg.intro.score >= 0.82);
  // Konklusjons-naboen er YELLOW_VEC (≈0.83) → også over rød-terskelen
  // 0.82 (yellow-båndet for konklusjon ligger lavere enn det vi traff).
  assert.equal(seg.conclusion.status, "red");
});

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

test("buildBlueprintPromptText concatenates the meaningful blueprint fields", () => {
  const text = buildBlueprintPromptText(makeBlueprint({
    topic: "Solkrem",
    angleTitle: "Hvilken faktor passer for nordisk hud?",
    angleHook: "Reduser strålingsskader på 4 uker",
    primaryKeyword: "solkrem faktor",
    audienceSegment: "30-åringer",
    outline: [
      { heading: "SPF forklart", level: "H2" },
      { heading: "Test av merker", level: "H2" },
    ],
  }));
  assert.match(text, /Solkrem/);
  assert.match(text, /Hvilken faktor passer for nordisk hud\?/);
  assert.match(text, /Reduser strålingsskader på 4 uker/);
  assert.match(text, /Hovedord: solkrem faktor/);
  assert.match(text, /Målgruppe: 30-åringer/);
  assert.match(text, /Disposisjon: SPF forklart • Test av merker/);
});

test("buildBlueprintPromptText skips null/empty fields cleanly", () => {
  // Med kun obligatoriske felter satt: vi skal kun få topic + primaryKeyword.
  const text = buildBlueprintPromptText(makeBlueprint({
    topic: "Bare topic",
    primaryKeyword: "bare ord",
  }));
  assert.match(text, /Bare topic/);
  assert.match(text, /Hovedord: bare ord/);
  assert.ok(!/Målgruppe/.test(text), "skal ikke nevne målgruppe når null");
  assert.ok(!/Disposisjon/.test(text), "skal ikke nevne disposisjon når outline er null");
});

// ---------------------------------------------------------------------------
// persistArticleNovelty — Task #648
//
// Vi mocker insert/update via override-sømmen og verifiserer at:
//   - alle 3 embeddings (full + intro + conclusion) skrives når de finnes
//   - kun de som faktisk ble generert blir innskrevet (null-felter hoppes over)
//   - rapporten lagres i sin helhet på `articles.noveltyReport`
// ---------------------------------------------------------------------------

function makeReport(): NoveltyReport {
  return {
    score: 0.42,
    status: "green",
    thresholds: { red: 0.82, yellow: 0.75 },
    scope: "article",
    nearestNeighbors: [],
    suggestion: null,
    segments: {
      intro: { score: 0.1, status: "green" },
      conclusion: { score: 0.2, status: "green" },
    },
    computedAt: "2026-05-05T00:00:00.000Z",
  };
}

test("persistArticleNovelty writes 3 embeddings (full + intro + conclusion) when all present", async (t) => {
  const inserts: Array<{ articleId: string; kind: string; sourceText: string; embedding: number[] }> = [];
  let updated: { articleId: string; report: NoveltyReport } | null = null;
  __setNoveltyTestOverrides({
    persistArticleEmbedding: async (args) => { inserts.push(args); },
    persistArticleNoveltyReport: async (args) => { updated = args; },
  });
  t.after(__resetNoveltyTestOverrides);

  const report = makeReport();
  await persistArticleNovelty(
    "art_self",
    {
      report,
      embeddings: { full: [0.1, 0.2], intro: [0.3, 0.4], conclusion: [0.5, 0.6] },
    },
    ARTICLE_HTML,
    "Min artikkel",
  );

  assert.equal(inserts.length, 3, "skal kalle insert tre ganger");
  const kinds = inserts.map((i) => i.kind).sort();
  assert.deepEqual(kinds, ["conclusion", "full", "intro"]);
  for (const ins of inserts) {
    assert.equal(ins.articleId, "art_self");
    assert.ok(ins.sourceText.length > 0, `kind=${ins.kind} skal ha sourceText`);
    assert.ok(Array.isArray(ins.embedding) && ins.embedding.length > 0);
  }
  // Full bruker title + plain content (max 8000), intro/conclusion bruker
  // henholdsvis første og siste 800 tegn av plain-tekst.
  const full = inserts.find((i) => i.kind === "full")!;
  assert.ok(full.sourceText.startsWith("Min artikkel."));
  assert.ok(updated, "skal oppdatere noveltyReport");
  assert.equal(updated!.articleId, "art_self");
  assert.deepEqual(updated!.report, report, "rapport skal lagres uendret");
});

test("persistArticleNovelty only inserts embeddings that were generated", async (t) => {
  const inserts: Array<{ kind: string }> = [];
  let updated = false;
  __setNoveltyTestOverrides({
    persistArticleEmbedding: async (args) => { inserts.push({ kind: args.kind }); },
    persistArticleNoveltyReport: async () => { updated = true; },
  });
  t.after(__resetNoveltyTestOverrides);

  await persistArticleNovelty(
    "art_self",
    {
      report: makeReport(),
      embeddings: { full: [0.1, 0.2], intro: null, conclusion: null },
    },
    ARTICLE_HTML,
    "Min artikkel",
  );

  assert.equal(inserts.length, 1, "kun full-embedding skal insertes");
  assert.equal(inserts[0]!.kind, "full");
  assert.ok(updated, "rapport skal fortsatt lagres");
});

test("persistArticleNovelty stores the full report object on articles.noveltyReport", async (t) => {
  let captured: NoveltyReport | null = null;
  __setNoveltyTestOverrides({
    persistArticleEmbedding: async () => {/* no-op */},
    persistArticleNoveltyReport: async ({ report }) => { captured = report; },
  });
  t.after(__resetNoveltyTestOverrides);

  const report = makeReport();
  await persistArticleNovelty(
    "art_self",
    { report, embeddings: { full: [0.1], intro: null, conclusion: null } },
    ARTICLE_HTML,
    "Min artikkel",
  );

  assert.deepEqual(captured, report);
});

// ---------------------------------------------------------------------------
// getArticleNoveltyReport / getBlueprintNoveltyReport — Task #648
// ---------------------------------------------------------------------------

test("getArticleNoveltyReport returns null when row is missing", async (t) => {
  __setNoveltyTestOverrides({
    loadArticleNoveltyReport: async (_id) => null,
  });
  t.after(__resetNoveltyTestOverrides);

  const r = await getArticleNoveltyReport("missing");
  assert.equal(r, null);
});

test("getArticleNoveltyReport returns the stored report unchanged", async (t) => {
  const report = makeReport();
  __setNoveltyTestOverrides({
    loadArticleNoveltyReport: async (id) => {
      assert.equal(id, "art_self");
      return report;
    },
  });
  t.after(__resetNoveltyTestOverrides);

  const r = await getArticleNoveltyReport("art_self");
  assert.deepEqual(r, report);
});

test("getBlueprintNoveltyReport returns null when row is missing", async (t) => {
  __setNoveltyTestOverrides({
    loadBlueprintNoveltyReport: async () => null,
  });
  t.after(__resetNoveltyTestOverrides);

  const r = await getBlueprintNoveltyReport("missing");
  assert.equal(r, null);
});

test("getBlueprintNoveltyReport returns the stored report unchanged", async (t) => {
  const report = makeReport();
  __setNoveltyTestOverrides({
    loadBlueprintNoveltyReport: async (id) => {
      assert.equal(id, "bp_self");
      return report;
    },
  });
  t.after(__resetNoveltyTestOverrides);

  const r = await getBlueprintNoveltyReport("bp_self");
  assert.deepEqual(r, report);
});

test("extractIntro/extractConclusion strip tags and bound to ~800 chars", () => {
  const longBody = "ord ".repeat(500); // ~2000 tegn
  const html = `<p>${longBody}</p>`;
  const intro = extractIntro(html);
  const concl = extractConclusion(html);
  assert.ok(intro.length <= 800);
  assert.ok(concl.length <= 800);
  // Intro starter på begynnelsen, konklusjon ender på slutten.
  assert.ok(intro.startsWith("ord "));
  assert.ok(concl.endsWith("ord"));
  // Ingen <p>-tags igjen
  assert.ok(!/[<>]/.test(intro));
});
