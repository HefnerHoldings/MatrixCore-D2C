// Task #640 — enhetstester for smart widget-anbefaler.
//
// Recommender-modulen er rent heuristisk og uten DB/eksterne kall, så vi
// kan kjøre alt direkte uten test-sømmer. Vi dekker:
//   - `recommendWidgets` returnerer riktig type for kanoniske HTML-mønstre
//     (TOC, FAQ-akkordion, pros/cons, callout, checklist, CTA, embed,
//     testimonial, related-content, stats)
//   - `findExistingWidgetTypes` plukker opp både `data-type=...` og
//     `data-widget=...`-attributter fra editor-noder
//   - `autoInjectHighConfidence` setter inn høy-konfidens forslag og
//     hopper over allerede-tilstedeværende widgets (dvs. når
//     `recommendWidgets` har filtrert dem ut, dukker de ikke opp på nytt
//     som duplikater i sluttet HTML).

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  recommendWidgets,
  findExistingWidgetTypes,
  autoInjectHighConfidence,
  injectWidget,
  WIDGET_DOM_REGISTRY,
} from "./widget-recommender";
import type { WidgetSuggestion, WidgetType } from "@shared/schema";

function typesIn(suggestions: WidgetSuggestion[]): WidgetType[] {
  return suggestions.map(s => s.widgetType);
}

// ---------------------------------------------------------------------------
// recommendWidgets — type-deteksjon per heuristikk
// ---------------------------------------------------------------------------

test("recommendWidgets: 4+ H2 triggers TOC widget with high confidence", () => {
  const html = `
    <h2>Intro</h2><p>tekst</p>
    <h2>Steg 1</h2><p>tekst</p>
    <h2>Steg 2</h2><p>tekst</p>
    <h2>Steg 3</h2><p>tekst</p>
    <h2>Avslutning</h2><p>tekst</p>
  `;
  const suggestions = recommendWidgets(html);
  const toc = suggestions.find(s => s.widgetType === "toc-widget");
  assert.ok(toc, "skal foreslå TOC");
  assert.equal(toc!.position, "before-first-h2");
  assert.ok(toc!.confidence >= 0.9);
  assert.equal(toc!.injected, true, "TOC over 0.8 skal markeres som auto-injected");
});

test("recommendWidgets: exactly 3 H2 triggers TOC at lower confidence (no auto-inject)", () => {
  const html = "<h2>A</h2><p>x</p><h2>B</h2><p>x</p><h2>C</h2><p>x</p>";
  const suggestions = recommendWidgets(html);
  const toc = suggestions.find(s => s.widgetType === "toc-widget");
  assert.ok(toc);
  assert.equal(toc!.confidence, 0.55);
  assert.equal(toc!.injected, false, "0.55 < 0.8 — skal ikke auto-injiseres");
});

test("recommendWidgets: under 3 H2 does NOT trigger TOC", () => {
  const html = "<h2>A</h2><p>x</p><h2>B</h2><p>x</p>";
  const suggestions = recommendWidgets(html);
  assert.ok(!suggestions.some(s => s.widgetType === "toc-widget"));
});

test("recommendWidgets: H2 with 3+ numeric insights triggers stats-widget", () => {
  const html = `
    <h2>Tall fra 2024</h2>
    <p>Veksten er 25 % og prisen er 1500 kr og brukerbasen er 12000 personer.</p>
    <h2>Annet</h2><p>vanlig tekst uten tall</p>
  `;
  const suggestions = recommendWidgets(html);
  const stats = suggestions.find(s => s.widgetType === "stats-widget");
  assert.ok(stats, "skal foreslå stats-widget");
  assert.equal(stats!.position, "after-h2-index");
  assert.equal(stats!.h2Index, 0);
});

test("recommendWidgets: FAQ heading + 2 question H3 triggers accordion-widget", () => {
  const html = `
    <h2>Ofte stilte spørsmål</h2>
    <h3>Hvorfor velge dette?</h3><p>Svar 1</p>
    <h3>Hvor mye koster det?</h3><p>Svar 2</p>
    <h3>Hvor lang er garantien?</h3><p>Svar 3</p>
  `;
  const suggestions = recommendWidgets(html);
  const acc = suggestions.find(s => s.widgetType === "accordion-widget");
  assert.ok(acc, "skal foreslå accordion-widget");
  assert.ok(acc!.confidence >= 0.85);
  assert.equal(acc!.injected, true);
});

test("recommendWidgets: FAQ heading without question-marked H3 does NOT trigger accordion", () => {
  const html = `
    <h2>Ofte stilte spørsmål</h2>
    <h3>Pris og levering</h3><p>Info</p>
    <h3>Garanti og retur</h3><p>Info</p>
  `;
  const suggestions = recommendWidgets(html);
  assert.ok(!suggestions.some(s => s.widgetType === "accordion-widget"));
});

test("recommendWidgets: 'fordeler og ulemper' heading triggers pros-cons-widget", () => {
  const html = `
    <h2>Fordeler og ulemper med ABC</h2>
    <ul><li>Pluss</li><li>Minus</li></ul>
  `;
  const suggestions = recommendWidgets(html);
  const pc = suggestions.find(s => s.widgetType === "pros-cons-widget");
  assert.ok(pc);
  assert.equal(pc!.confidence, 0.85);
});

test("recommendWidgets: comparison heading triggers pros-cons-widget at lower confidence", () => {
  const html = "<h2>Sammenlikning av X vs Y</h2><p>tekst</p>";
  const suggestions = recommendWidgets(html);
  const pc = suggestions.find(s => s.widgetType === "pros-cons-widget");
  assert.ok(pc);
  assert.equal(pc!.confidence, 0.6);
});

test("recommendWidgets: 2+ source citations trigger callout widget", () => {
  const html = `
    <h2>Forskning</h2>
    <p>Ifølge en studie fra 2023 er resultatet positivt.</p>
    <p>Forskning viser at dette har sterk effekt.</p>
  `;
  const suggestions = recommendWidgets(html);
  const callout = suggestions.find(s => s.widgetType === "callout");
  assert.ok(callout, "skal foreslå callout");
  assert.equal(callout!.attrs?.["data-variant"], "info");
});

test("recommendWidgets: checklist heading + numbered list triggers checklist-widget", () => {
  const html = `
    <h2>Slik gjør du det riktig</h2>
    <ol><li>Steg én</li><li>Steg to</li></ol>
  `;
  const suggestions = recommendWidgets(html);
  const cl = suggestions.find(s => s.widgetType === "checklist-widget");
  assert.ok(cl);
  assert.equal(cl!.position, "after-h2-index");
});

test("recommendWidgets: CTA-trigger phrases in last third triggers cta-widget", () => {
  const intro = "Litt innhold ".repeat(80);
  const html = `<p>${intro}</p><h2>Konklusjon</h2><p>Klar for å prøve gratis i dag? Bestill nå og kom i gang.</p>`;
  const suggestions = recommendWidgets(html);
  const cta = suggestions.find(s => s.widgetType === "cta-widget");
  assert.ok(cta);
  assert.equal(cta!.position, "end-of-article");
});

test("recommendWidgets: testimonial signal triggers testimonial-widget", () => {
  const html = "<h2>Kunder</h2><p>Erfaring med produktet vårt: «Det fungerte for meg».</p>";
  const suggestions = recommendWidgets(html);
  assert.ok(suggestions.some(s => s.widgetType === "testimonial-widget"));
});

test("recommendWidgets: youtube/vimeo URL triggers embed-widget", () => {
  const html = `<h2>Video</h2><p>Se demo: <a href="https://youtube.com/watch?v=abc">Demo</a></p>`;
  const suggestions = recommendWidgets(html);
  assert.ok(suggestions.some(s => s.widgetType === "embed-widget"));
});

test("recommendWidgets: 'les også' heading triggers related-content-widget", () => {
  const html = `<h2>Intro</h2><p>x</p><h2>Les også</h2><ul><li>Annen artikkel</li></ul>`;
  const suggestions = recommendWidgets(html);
  const rel = suggestions.find(s => s.widgetType === "related-content-widget");
  assert.ok(rel);
});

test("recommendWidgets: empty HTML produces no suggestions", () => {
  const suggestions = recommendWidgets("");
  assert.equal(suggestions.length, 0);
});

test("recommendWidgets: suggestions are sorted by confidence descending", () => {
  // Bruk et innhold som trigger flere widgets med ulik confidence.
  const html = `
    <h2>Intro</h2><p>x</p>
    <h2>Tall i sentrum</h2><p>Vekst på 50 %, kostnad 1500 kr og 10000 brukere.</p>
    <h2>Steg 3</h2><p>x</p>
    <h2>Steg 4</h2><p>x</p>
    <h2>Sammenlikning av A vs B</h2><p>x</p>
  `;
  const suggestions = recommendWidgets(html);
  assert.ok(suggestions.length >= 2, "skal trigge minst to widgets");
  for (let i = 1; i < suggestions.length; i++) {
    assert.ok(
      suggestions[i - 1].confidence >= suggestions[i].confidence,
      `forslag ${i} skal ha lavere/lik confidence enn forrige`,
    );
  }
});

// ---------------------------------------------------------------------------
// recommendWidgets — eksisterende widgets blokkerer duplikat-forslag
// ---------------------------------------------------------------------------

test("recommendWidgets: skips TOC suggestion when toc-widget already exists", () => {
  const html = `
    <div data-type="toc-widget"></div>
    <h2>A</h2><h2>B</h2><h2>C</h2><h2>D</h2>
  `;
  const suggestions = recommendWidgets(html);
  assert.ok(!suggestions.some(s => s.widgetType === "toc-widget"),
    "skal ikke foreslå TOC når en allerede er på plass");
});

test("recommendWidgets: skips embed-widget when one is already present (data-widget)", () => {
  const html = `
    <h2>Video</h2>
    <div data-widget="embed"></div>
    <p>Lenke: <a href="https://youtube.com/watch?v=abc">demo</a></p>
  `;
  const suggestions = recommendWidgets(html);
  assert.ok(!suggestions.some(s => s.widgetType === "embed-widget"));
});

test("recommendWidgets: respects explicit existingWidgetTypes option", () => {
  const html = `<h2>A</h2><h2>B</h2><h2>C</h2><h2>D</h2>`;
  const suggestions = recommendWidgets(html, {
    existingWidgetTypes: new Set<WidgetType>(["toc-widget"]),
  });
  assert.ok(!suggestions.some(s => s.widgetType === "toc-widget"));
});

test("recommendWidgets: autoInjectThreshold controls injected flag", () => {
  const html = `<h2>A</h2><p>x</p><h2>B</h2><p>x</p><h2>C</h2><p>x</p>`;
  // Default-terskel 0.8 — TOC for 3 H2 (0.55) skal IKKE markeres injected.
  const a = recommendWidgets(html);
  const tocA = a.find(s => s.widgetType === "toc-widget")!;
  assert.equal(tocA.injected, false);
  // Senker terskelen til 0.5 → samme TOC-forslag skal nå markeres injected.
  const b = recommendWidgets(html, { autoInjectThreshold: 0.5 });
  const tocB = b.find(s => s.widgetType === "toc-widget")!;
  assert.equal(tocB.injected, true);
});

// ---------------------------------------------------------------------------
// findExistingWidgetTypes
// ---------------------------------------------------------------------------

test("findExistingWidgetTypes: finds both data-type and data-widget nodes", () => {
  const html = `
    <div data-type="toc-widget"></div>
    <div data-type="callout"></div>
    <div data-widget="embed"></div>
    <div data-widget="image-gallery"></div>
    <div data-widget="columns"></div>
  `;
  const found = findExistingWidgetTypes(html);
  assert.ok(found.has("toc-widget"));
  assert.ok(found.has("callout"));
  assert.ok(found.has("embed-widget"));
  assert.ok(found.has("image-gallery-widget"));
  assert.ok(found.has("column-layout"));
});

test("findExistingWidgetTypes: ignores unknown attribute values", () => {
  const html = `<div data-type="something-else"></div><div data-widget="unknown"></div>`;
  const found = findExistingWidgetTypes(html);
  assert.equal(found.size, 0);
});

test("WIDGET_DOM_REGISTRY covers all 12 widget types", () => {
  const keys = Object.keys(WIDGET_DOM_REGISTRY);
  assert.equal(keys.length, 12, "registry skal ha 12 widget-typer");
});

// ---------------------------------------------------------------------------
// autoInjectHighConfidence — hopper over allerede-tilstedeværende widgets
// ---------------------------------------------------------------------------

test("autoInjectHighConfidence: injects suggestions at or above threshold", () => {
  const html = `<h2>A</h2><h2>B</h2><h2>C</h2><h2>D</h2>`;
  const suggestions = recommendWidgets(html);
  const tocBefore = (html.match(/data-type="toc-widget"/g) || []).length;
  assert.equal(tocBefore, 0);

  const { html: out, suggestions: final } = autoInjectHighConfidence(html, suggestions, 0.8);
  const tocAfter = (out.match(/data-type="toc-widget"/g) || []).length;
  assert.equal(tocAfter, 1, "TOC skal injiseres én gang");

  const tocSuggestion = final.find(s => s.widgetType === "toc-widget")!;
  assert.equal(tocSuggestion.injected, true);
  assert.ok(tocSuggestion.injectedAt, "injectedAt skal settes ved injeksjon");
});

test("autoInjectHighConfidence: leaves low-confidence suggestions un-injected", () => {
  // 3 H2 → TOC ved confidence 0.55 < 0.8 → skal ikke injiseres
  const html = `<h2>A</h2><p>x</p><h2>B</h2><p>x</p><h2>C</h2><p>x</p>`;
  const suggestions = recommendWidgets(html);
  const { html: out, suggestions: final } = autoInjectHighConfidence(html, suggestions, 0.8);
  assert.equal(out, html, "ingen injeksjon når alle forslag er under terskelen");
  const toc = final.find(s => s.widgetType === "toc-widget")!;
  assert.equal(toc.injected, false);
  assert.equal(toc.injectedAt, undefined);
});

test("autoInjectHighConfidence: does NOT add a duplicate when widget is already present", () => {
  // Auto-pipelinen kaller alltid recommendWidgets først, som filtrerer
  // bort widgets som allerede finnes i HTML. Konsekvens: når vi mater
  // resultatet inn i autoInjectHighConfidence, skal sluttet HTML
  // fortsatt inneholde nøyaktig én forekomst av hver widget-type.
  const html = `
    <div data-type="toc-widget"></div>
    <h2>A</h2><h2>B</h2><h2>C</h2><h2>D</h2>
  `;
  const suggestions = recommendWidgets(html);
  // recommendWidgets skal ha utelatt TOC-forslaget pga. allerede-tilstede
  assert.ok(!suggestions.some(s => s.widgetType === "toc-widget"));

  const { html: out } = autoInjectHighConfidence(html, suggestions, 0.8);
  const tocCount = (out.match(/data-type="toc-widget"/g) || []).length;
  assert.equal(tocCount, 1, "TOC-widget skal fortsatt være én — ingen duplikat");
});

test("autoInjectHighConfidence: directly skips a high-confidence suggestion when the widget type is already present in HTML", () => {
  // Direkte test på funksjonsgrensa: vi konstruerer et høy-konfidens
  // forslag for `toc-widget` selv om HTML-en allerede har en TOC. Funksjonen
  // skal hoppe over og IKKE produsere et duplikat — uavhengig av om
  // recommendWidgets har kjørt på forhånd. Dette låser fast forsvar-i-
  // dybden inni autoInjectHighConfidence (ikke bare den ovennevnte
  // pipeline-effekten).
  const html = `<div data-type="toc-widget"></div><h2>A</h2><h2>B</h2>`;
  const dupTocSuggestion: WidgetSuggestion = {
    widgetType: "toc-widget",
    position: "before-first-h2",
    confidence: 0.95,
    reason: "test — påtvunget duplikat-forslag",
    injected: false,
  };
  const { html: out, suggestions: final } = autoInjectHighConfidence(
    html,
    [dupTocSuggestion],
    0.8,
  );
  const tocCount = (out.match(/data-type="toc-widget"/g) || []).length;
  assert.equal(tocCount, 1, "skal forbli én TOC-widget — ingen duplikat-injeksjon");
  assert.equal(out, html, "HTML-en skal være uendret");
  assert.equal(final[0].widgetType, "toc-widget");
  assert.equal(final[0].injected, false, "duplikat-forslag skal markeres som ikke-injisert");
  assert.equal(final[0].injectedAt, undefined);
});

test("autoInjectHighConfidence: skip-check virker også for data-widget-attributter (embed)", () => {
  // Samme test, men med embed-widget som bruker data-widget="embed" istedenfor
  // data-type="..." — verifiserer at findExistingWidgetTypes-baserte sjekken
  // fanger begge attributt-typene.
  const html = `<div data-widget="embed"></div><h2>Video</h2>`;
  const dupEmbed: WidgetSuggestion = {
    widgetType: "embed-widget",
    position: "after-first-h2",
    confidence: 0.99,
    reason: "test — påtvunget duplikat-forslag",
    injected: false,
  };
  const { html: out, suggestions: final } = autoInjectHighConfidence(html, [dupEmbed], 0.8);
  const count = (out.match(/data-widget="embed"/g) || []).length;
  assert.equal(count, 1);
  assert.equal(final[0].injected, false);
});

test("autoInjectHighConfidence: end-to-end skip — eksisterende embed unngår duplikat", () => {
  const html = `
    <h2>Video</h2>
    <div data-widget="embed"></div>
    <p>Demo: <a href="https://youtube.com/watch?v=abc">video</a></p>
  `;
  const suggestions = recommendWidgets(html);
  const { html: out, suggestions: final } = autoInjectHighConfidence(html, suggestions, 0.8);
  const embedCount = (out.match(/data-widget="embed"/g) || []).length;
  assert.equal(embedCount, 1, "skal ikke duplisere eksisterende embed-widget");
  assert.ok(!final.some(s => s.widgetType === "embed-widget" && s.injected),
    "skal ikke markere embed som nylig injisert");
});

test("autoInjectHighConfidence: orders multi-widget injections so positions stay valid", () => {
  // To widgets: stats etter H2-index 0, og TOC før første H2. Begge skal
  // injiseres uten å forskyve hverandres posisjons-anker.
  const html = `
    <h2>Intro med tall</h2>
    <p>Vekst på 25 %, pris 1500 kr og 12000 brukere.</p>
    <h2>Steg 2</h2><p>x</p>
    <h2>Steg 3</h2><p>x</p>
    <h2>Steg 4</h2><p>x</p>
  `;
  const suggestions = recommendWidgets(html);
  const { html: out, suggestions: final } = autoInjectHighConfidence(html, suggestions, 0.7);
  // Begge widgetene skal være til stede én gang
  const tocCount = (out.match(/data-type="toc-widget"/g) || []).length;
  const statsCount = (out.match(/data-type="stats-widget"/g) || []).length;
  assert.equal(tocCount, 1);
  assert.equal(statsCount, 1);
  // TOC skal komme FØR det første H2 ("Intro med tall"), stats etter det
  const tocPos = out.indexOf('data-type="toc-widget"');
  const firstH2Pos = out.indexOf("<h2>");
  const statsPos = out.indexOf('data-type="stats-widget"');
  assert.ok(tocPos < firstH2Pos, "TOC skal injiseres før første H2");
  assert.ok(statsPos > firstH2Pos, "stats skal være etter første H2");
  // Begge er markert som injected
  assert.ok(final.find(s => s.widgetType === "toc-widget")?.injected);
  assert.ok(final.find(s => s.widgetType === "stats-widget")?.injected);
});

// ---------------------------------------------------------------------------
// injectWidget — defensive default-stier
// ---------------------------------------------------------------------------

test("injectWidget: end-of-article appends to bottom even without H2", () => {
  const html = "<p>kort</p>";
  const out = injectWidget(html, {
    widgetType: "cta-widget",
    position: "end-of-article",
    confidence: 1,
    reason: "test",
    injected: true,
  });
  assert.ok(out.endsWith('<div data-type="cta-widget"></div>'));
});

test("injectWidget: before-first-h2 prepends widget when no H2 exists", () => {
  const html = "<p>bare en paragraph</p>";
  const out = injectWidget(html, {
    widgetType: "toc-widget",
    position: "before-first-h2",
    confidence: 1,
    reason: "test",
    injected: true,
  });
  assert.ok(out.startsWith('<div data-type="toc-widget"'));
});

test("injectWidget: respects WIDGET_DOM_REGISTRY (data-widget for embed)", () => {
  const out = injectWidget("<h2>X</h2><p>y</p>", {
    widgetType: "embed-widget",
    position: "after-first-h2",
    confidence: 1,
    reason: "test",
    injected: true,
  });
  assert.match(out, /<div data-widget="embed">/,
    "embed-widget skal bruke data-widget=\"embed\", ikke data-type");
});
