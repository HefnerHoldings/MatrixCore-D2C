// Task #637 — regresjons-tester for smart widget-anbefaler.
//
// Reviewer (runde 6) fanget at injeksjonen tidligere alltid emitterte
// `<div data-type="<widgetType>">`, men flere editor-utvidelser parser
// faktisk `data-widget="..."` med korte verdier:
//   - EmbedWidget          → div[data-widget="embed"]
//   - ImageGalleryWidget   → div[data-widget="image-gallery"]
//   - ColumnsWidget        → div[data-widget="columns"]
//
// Resultat: høy-konfidens auto-injeksjon for embed-widget produserte
// noder editor-parserne ikke kjente igjen, og dupliseringssjekken
// (findExistingWidgetTypes) så ikke `data-widget`-noder.
//
// Disse testene låser fast at:
//   (a) WIDGET_DOM_REGISTRY har riktig attr/value for alle 12 widgets,
//   (b) injectWidget produserer markup som matcher editor-parserens
//       CSS-selektor for embed/image-gallery/columns,
//   (c) findExistingWidgetTypes detekterer både data-type- og
//       data-widget-noder og forhindrer duplikat-forslag,
//   (d) recommendWidgets selv emitterer `embed-widget` med
//       `data-widget="embed"` (ikke "embed-widget").

import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  WIDGET_DOM_REGISTRY,
  findExistingWidgetTypes,
  injectWidget,
  recommendWidgets,
  autoInjectHighConfidence,
} from "./widget-recommender";
import type { WidgetSuggestion, WidgetType } from "@shared/schema";

test("WIDGET_DOM_REGISTRY: alle 12 widgets har riktig DOM-signatur", () => {
  // De ni "moderne" widgets bruker data-type="<widgetType>"
  const dataTypeWidgets: WidgetType[] = [
    "toc-widget", "stats-widget", "accordion-widget", "pros-cons-widget",
    "callout", "checklist-widget", "cta-widget", "related-content-widget",
    "testimonial-widget",
  ];
  for (const wt of dataTypeWidgets) {
    assert.equal(WIDGET_DOM_REGISTRY[wt].attr, "data-type",
      `${wt} må bruke data-type-attributten`);
    assert.equal(WIDGET_DOM_REGISTRY[wt].value, wt,
      `${wt} må ha verdi == widgetType`);
  }
  // De tre "klassiske" widgets bruker data-widget="<kort verdi>"
  assert.deepEqual(WIDGET_DOM_REGISTRY["embed-widget"],
    { attr: "data-widget", value: "embed" },
    "embed-widget må mappe til data-widget=\"embed\"");
  assert.deepEqual(WIDGET_DOM_REGISTRY["image-gallery-widget"],
    { attr: "data-widget", value: "image-gallery" },
    "image-gallery-widget må mappe til data-widget=\"image-gallery\"");
  assert.deepEqual(WIDGET_DOM_REGISTRY["column-layout"],
    { attr: "data-widget", value: "columns" },
    "column-layout må mappe til data-widget=\"columns\"");
});

test("injectWidget: embed-widget produserer markup som matcher EmbedWidget.parseHTML", () => {
  const s: WidgetSuggestion = {
    widgetType: "embed-widget",
    position: "after-first-h2",
    confidence: 0.9,
    reason: "test",
    injected: false,
  };
  const out = injectWidget("<h2>Intro</h2><p>brød</p>", s);
  // EmbedWidget parser `div[data-widget="embed"]` (se
  // client/src/components/editor-widgets/EmbedWidget.tsx).
  assert.match(out, /<div data-widget="embed"[^>]*><\/div>/,
    "embed-widget injeksjon må ha data-widget=\"embed\" — uten dette ignorerer editor-parseren noden");
  // Negativ-sjekk: gammelt feil-format må ikke lenger forekomme
  assert.doesNotMatch(out, /data-type="embed-widget"/,
    "embed-widget skal IKKE bruke data-type=\"embed-widget\"");
});

test("injectWidget: image-gallery-widget produserer markup som matcher ImageGalleryWidget.parseHTML", () => {
  const s: WidgetSuggestion = {
    widgetType: "image-gallery-widget",
    position: "end-of-article",
    confidence: 0.9,
    reason: "test",
    injected: false,
  };
  const out = injectWidget("<p>brød</p>", s);
  assert.match(out, /<div data-widget="image-gallery"[^>]*><\/div>/,
    "image-gallery-widget injeksjon må ha data-widget=\"image-gallery\"");
});

test("injectWidget: column-layout produserer markup som matcher ColumnsWidget.parseHTML", () => {
  const s: WidgetSuggestion = {
    widgetType: "column-layout",
    position: "end-of-article",
    confidence: 0.9,
    reason: "test",
    injected: false,
  };
  const out = injectWidget("<p>brød</p>", s);
  assert.match(out, /<div data-widget="columns"[^>]*><\/div>/,
    "column-layout injeksjon må ha data-widget=\"columns\"");
});

test("injectWidget: toc-widget bevarer eksisterende data-type-format med extra attrs", () => {
  const s: WidgetSuggestion = {
    widgetType: "toc-widget",
    position: "before-first-h2",
    confidence: 0.95,
    reason: "test",
    attrs: { "data-title": "Innholdsfortegnelse" },
    injected: false,
  };
  const out = injectWidget("<h2>Intro</h2><p>brød</p>", s);
  assert.match(out, /<div data-type="toc-widget" data-title="Innholdsfortegnelse"><\/div>/,
    "toc-widget må fortsatt emittere data-type=\"toc-widget\"");
});

test("findExistingWidgetTypes: detekterer data-widget-noder (embed, image-gallery, columns)", () => {
  const html = `
    <h2>Video</h2>
    <div data-widget="embed" class="embed-wrapper"></div>
    <h2>Bilder</h2>
    <div data-widget="image-gallery"></div>
    <h2>Layout</h2>
    <div data-widget="columns" data-columns="2"></div>
  `;
  const found = findExistingWidgetTypes(html);
  assert.ok(found.has("embed-widget"),
    "må gjenkjenne data-widget=\"embed\" som embed-widget");
  assert.ok(found.has("image-gallery-widget"),
    "må gjenkjenne data-widget=\"image-gallery\" som image-gallery-widget");
  assert.ok(found.has("column-layout"),
    "må gjenkjenne data-widget=\"columns\" som column-layout");
});

test("findExistingWidgetTypes: detekterer data-type-noder (toc, callout, cta)", () => {
  const html = `
    <div data-type="toc-widget"></div>
    <div data-type="callout" data-variant="info"></div>
    <div data-type="cta-widget"></div>
  `;
  const found = findExistingWidgetTypes(html);
  assert.ok(found.has("toc-widget"));
  assert.ok(found.has("callout"));
  assert.ok(found.has("cta-widget"));
});

test("recommendWidgets: ikke foreslå embed-widget når data-widget=\"embed\" allerede finnes", () => {
  // Artikkel-HTML med både trigger (youtube-lenke) og en eksisterende
  // embed-widget. Recommender skal IKKE foreslå embed-widget på nytt.
  const html = `
    <h2>Intro</h2>
    <p>Se https://www.youtube.com/watch?v=abc her.</p>
    <div data-widget="embed"></div>
    <h2>Videre</h2>
    <p>brød</p>
  `;
  const out = recommendWidgets(html);
  assert.equal(out.find(s => s.widgetType === "embed-widget"), undefined,
    "duplikat-deteksjon må gjelde data-widget-noder også, ikke bare data-type-noder");
});

test("recommendWidgets + autoInjectHighConfidence: roundtrip embed-widget produserer parser-vennlig markup", () => {
  const html = `
    <h2>Slik fungerer det</h2>
    <p>I denne videoen ser du: https://www.youtube.com/watch?v=demo</p>
    <h2>Konklusjon</h2>
    <p>Det funker.</p>
  `;
  const suggestions = recommendWidgets(html, { autoInjectThreshold: 0.8 });
  const embed = suggestions.find(s => s.widgetType === "embed-widget");
  assert.ok(embed, "skal foreslå embed-widget når YouTube-lenke finnes");
  assert.ok(embed!.confidence >= 0.8, "embed-widget skal ha høy konfidens (auto-inject)");

  const { html: updatedHtml, suggestions: updated } = autoInjectHighConfidence(html, suggestions, 0.8);
  // Den oppdaterte HTML-en må inneholde det parser-vennlige formatet
  assert.match(updatedHtml, /<div data-widget="embed"[^>]*><\/div>/,
    "auto-injisert embed-widget må gi parser-vennlig markup");
  // Og findExistingWidgetTypes skal nå se den
  assert.ok(findExistingWidgetTypes(updatedHtml).has("embed-widget"),
    "etter auto-inject skal findExistingWidgetTypes detektere embed-widget");
  // Og forslaget skal være markert injected
  const updatedEmbed = updated.find(s => s.widgetType === "embed-widget");
  assert.equal(updatedEmbed?.injected, true,
    "auto-injisert embed-widget skal ha injected=true");
});
