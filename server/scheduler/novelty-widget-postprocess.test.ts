// Task #637 — regresjons-test som låser fast at både den manuelle/én-
// artikkel-flyten (`processContentPlanItemById`) og auto-pipelinen
// (`processContentPlanAutoGeneration`) kjører novelty + widget post-
// prosessering via samme helper. Dette fanger regresjonen i runde-3-
// koderevisjonen, der auto-flyten manglet kvalitets-laget.
//
// Vi tester ikke selve helperens DB-effekter her (det krever embedding-
// API + test-DB med eksisterende artikler), men vi verifiserer (a) at
// helper-modulen eksisterer og eksporterer riktig API, (b) at begge
// scheduler-flyter importerer og kaller helperen, og (c) at helperen
// returnerer en gyldig resultat-shape selv ved tomt input.

import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..", "..");

test("novelty-widget-postprocess: helper-modulen eksporterer runNoveltyAndWidgetPostprocess", async () => {
  const mod = await import("./novelty-widget-postprocess");
  assert.equal(typeof mod.runNoveltyAndWidgetPostprocess, "function",
    "runNoveltyAndWidgetPostprocess må være eksportert som funksjon");
});

test("novelty-widget-postprocess: processContentPlanItemById bruker helperen", () => {
  const src = readFileSync(
    path.join(ROOT, "server/scheduler/content-generation.ts"),
    "utf8",
  );
  assert.match(src, /runNoveltyAndWidgetPostprocess/,
    "content-generation.ts må kalle runNoveltyAndWidgetPostprocess");
  assert.match(src, /from\s+["']\.\/novelty-widget-postprocess["']|import\(["']\.\/novelty-widget-postprocess["']\)/,
    "content-generation.ts må importere fra ./novelty-widget-postprocess");
});

test("novelty-widget-postprocess: processContentPlanAutoGeneration bruker helperen (auto-flyt)", () => {
  const src = readFileSync(
    path.join(ROOT, "server/scheduler/content-pipeline.ts"),
    "utf8",
  );
  assert.match(src, /runNoveltyAndWidgetPostprocess/,
    "content-pipeline.ts må kalle runNoveltyAndWidgetPostprocess (ellers " +
    "omgår auto-publiserte artikler novelty/widget-laget)");
  assert.match(src, /from\s+["']\.\/novelty-widget-postprocess["']|import\(["']\.\/novelty-widget-postprocess["']\)/,
    "content-pipeline.ts må importere fra ./novelty-widget-postprocess");
});

test("novelty-widget-postprocess: returnerer trygg fallback-shape ved feil i underliggende moduler", async () => {
  // Helperen er trygg-å-kalle: alle feil fanges internt slik at scheduler-
  // løpet aldri ryker av novelty/widget-feil. Vi kjører den med en
  // åpenbart ugyldig articleId for å sikre at vi får en strukturert
  // respons (uten å kreve at DB faktisk har artikkelen).
  const { runNoveltyAndWidgetPostprocess } = await import("./novelty-widget-postprocess");
  const result = await runNoveltyAndWidgetPostprocess({
    articleId: "non_existent_article_id_for_test",
    title: "Test-artikkel",
    content: "<p>En kort tekst.</p>",
  });
  assert.equal(typeof result, "object", "result må være et objekt");
  assert.equal(typeof result.content, "string", "result.content må være streng");
  assert.equal(typeof result.autoRegenAttempted, "boolean", "result.autoRegenAttempted må være bool");
  assert.equal(typeof result.widgetSuggestionCount, "number", "result.widgetSuggestionCount må være tall");
  assert.equal(typeof result.widgetAutoInjectedCount, "number", "result.widgetAutoInjectedCount må være tall");
});
