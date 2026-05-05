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

test("novelty-widget-postprocess: rød novelty trigger auto-omskriving av intro/konklusjon (Task #647)", async () => {
  // Locker fast at når novelty-motoren markerer en artikkel som rød,
  // så kjøres auto-omskriving av første og siste <p>, storage.updateArticle
  // kalles med ny content, og en rad logges i ai_audit_logs med riktig
  // før/etter-status. Hvis noen endrer regexen for første/siste <p>,
  // eller bytter prompt-formatering slik at intro/konklusjon ikke byttes,
  // ryker denne testen.
  const { runNoveltyAndWidgetPostprocess } = await import("./novelty-widget-postprocess");

  const ARTICLE_ID = "art-647-test";
  const TITLE = "Test-artikkel om betakaroten";
  const ORIGINAL_HTML =
    "<p>Original intro som ligner for mye på tidligere artikler og må byttes.</p>" +
    "<p>Midt-avsnitt som ikke skal endres av auto-regen.</p>" +
    "<p>Original konklusjon som også ligner for mye og bør skrives om.</p>";
  const NEW_INTRO = "<p>Helt ny intro med en uventet vinkel og en overraskende statistikk fra 2026.</p>";
  const NEW_CONCLUSION = "<p>Ny avslutning med konkret handling for leseren og en unik refleksjon å ta med seg.</p>";

  let computeCalls = 0;
  const computeArticleNovelty = async (_id: string, _content: string, _title: string) => {
    computeCalls += 1;
    // Første kall: rød (trigger auto-regen). Andre kall: yellow (etter-status).
    const status = computeCalls === 1 ? "red" : "yellow";
    const score = computeCalls === 1 ? 0.91 : 0.74;
    return {
      report: {
        score,
        status,
        thresholds: { yellow: 0.7, red: 0.85 },
        scope: "article" as const,
        nearestNeighbors: [],
        suggestion: null,
        segments: {
          intro: { score, status },
          conclusion: { score, status },
        },
        computedAt: new Date().toISOString(),
      },
      embeddings: { full: null, intro: null, conclusion: null },
    };
  };

  const reviseCalls: Array<{ section: string; feedback: string }> = [];
  const reviseArticleSection = async (
    _content: string,
    sectionHtml: string,
    feedback: string,
    _title: string,
  ) => {
    reviseCalls.push({ section: sectionHtml, feedback });
    if (feedback.startsWith("Intro")) return NEW_INTRO;
    return NEW_CONCLUSION;
  };

  const updateCalls: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const updateArticle = async (id: string, patch: Record<string, unknown>) => {
    updateCalls.push({ id, patch });
    return undefined;
  };

  const auditRows: Array<Record<string, unknown>> = [];
  const insertAuditLog = async (row: Record<string, unknown>) => {
    auditRows.push(row);
    return undefined;
  };

  const persistCalls: Array<{ id: string; content: string }> = [];
  const persistArticleNovelty = async (id: string, _r: unknown, content: string, _t: string) => {
    persistCalls.push({ id, content });
    return undefined as unknown as void;
  };

  // Widget-anbefaler: returner tom liste slik at vi isolerer auto-regen-flyten.
  const recommendWidgets = () => [];
  const autoInjectHighConfidence = (html: string) => ({ html, suggestions: [] });

  const result = await runNoveltyAndWidgetPostprocess({
    articleId: ARTICLE_ID,
    title: TITLE,
    content: ORIGINAL_HTML,
    deps: {
      computeArticleNovelty: computeArticleNovelty as any,
      persistArticleNovelty: persistArticleNovelty as any,
      reviseArticleSection: reviseArticleSection as any,
      recommendWidgets: recommendWidgets as any,
      autoInjectHighConfidence: autoInjectHighConfidence as any,
      updateArticle,
      insertAuditLog,
    },
  });

  // 1. Første og siste <p> ble byttet ut, midten er urørt.
  assert.ok(
    result.content.includes(NEW_INTRO),
    "ny intro må være lagt inn i HTML-en",
  );
  assert.ok(
    result.content.includes(NEW_CONCLUSION),
    "ny konklusjon må være lagt inn i HTML-en",
  );
  assert.ok(
    result.content.includes("Midt-avsnitt som ikke skal endres"),
    "midt-avsnittet skal være urørt",
  );
  assert.ok(
    !result.content.includes("Original intro som ligner"),
    "originale intro skal være fjernet",
  );
  assert.ok(
    !result.content.includes("Original konklusjon som også ligner"),
    "originale konklusjon skal være fjernet",
  );

  // 2. reviseArticleSection ble kalt to ganger — én for intro, én for konklusjon.
  assert.equal(reviseCalls.length, 2, "reviseArticleSection skal kalles to ganger");
  assert.ok(
    reviseCalls[0].section.includes("Original intro"),
    "første revise-kall må ha originale intro som seksjon",
  );
  assert.ok(
    reviseCalls[1].section.includes("Original konklusjon"),
    "andre revise-kall må ha originale konklusjon som seksjon",
  );

  // 3. storage.updateArticle ble kalt med oppdatert content (inneholder begge nye seksjoner).
  const contentUpdate = updateCalls.find(
    u => typeof u.patch.content === "string"
      && (u.patch.content as string).includes(NEW_INTRO)
      && (u.patch.content as string).includes(NEW_CONCLUSION),
  );
  assert.ok(
    contentUpdate,
    "updateArticle må kalles med ny content som inneholder både ny intro og ny konklusjon",
  );
  assert.equal(contentUpdate!.id, ARTICLE_ID, "updateArticle må kalles med riktig articleId");

  // 4. autoRegenAttempted-flagget settes til true i resultatet.
  assert.equal(result.autoRegenAttempted, true, "autoRegenAttempted må være true");

  // 5. Det ble logget en rad i ai_audit_logs med riktig før/etter-status.
  assert.equal(auditRows.length, 1, "én rad skal være skrevet til ai_audit_logs");
  const row = auditRows[0];
  assert.equal(row.articleId, ARTICLE_ID);
  assert.equal(row.action, "novelty_auto_regen");
  assert.equal(row.suggestionType, "novelty");
  assert.equal(row.wasApplied, true);
  assert.match(
    String(row.aiResponse),
    /før:\s*red/,
    "aiResponse må vise før-status = red",
  );
  assert.match(
    String(row.aiResponse),
    /etter:\s*yellow/,
    "aiResponse må vise etter-status = yellow",
  );
  const meta = JSON.parse(String(row.metadata));
  assert.equal(meta.before.status, "red", "metadata.before.status må være red");
  assert.equal(meta.after.status, "yellow", "metadata.after.status må være yellow");
  assert.equal(meta.before.score, 0.91, "metadata.before.score må matche første compute-kall");
  assert.equal(meta.after.score, 0.74, "metadata.after.score må matche re-compute-kall");

  // 6. Sanity: novelty ble re-beregnet (compute kalt 2 ganger), og persist ble kalt
  //    med den oppdaterte HTML-en.
  assert.equal(computeCalls, 2, "computeArticleNovelty må kalles to ganger (før + etter regen)");
  assert.equal(persistCalls.length, 1, "persistArticleNovelty må kalles én gang");
  assert.ok(
    persistCalls[0].content.includes(NEW_INTRO) && persistCalls[0].content.includes(NEW_CONCLUSION),
    "persistArticleNovelty må kalles med den oppdaterte HTML-en",
  );
});

test("novelty-widget-postprocess: grønn novelty trigger IKKE auto-omskriving", async () => {
  // Speilbilde av red-testen: hvis novelty-rapporten er grønn, skal vi
  // ikke kalle Anthropic, ikke skrive til ai_audit_logs, og ikke endre
  // HTML-en. Dette låser fast at red-grenen er den eneste utløseren.
  const { runNoveltyAndWidgetPostprocess } = await import("./novelty-widget-postprocess");

  const ORIGINAL = "<p>Intro</p><p>Konklusjon</p>";
  let reviseCalled = 0;
  let auditCalled = 0;

  const result = await runNoveltyAndWidgetPostprocess({
    articleId: "art-647-green",
    title: "Grønn artikkel",
    content: ORIGINAL,
    deps: {
      computeArticleNovelty: (async () => ({
        report: {
          score: 0.42,
          status: "green" as const,
          thresholds: { yellow: 0.7, red: 0.85 },
          scope: "article" as const,
          nearestNeighbors: [],
          suggestion: null,
          segments: {
            intro: { score: 0.42, status: "green" as const },
            conclusion: { score: 0.42, status: "green" as const },
          },
          computedAt: new Date().toISOString(),
        },
        embeddings: { full: null, intro: null, conclusion: null },
      })) as any,
      persistArticleNovelty: (async () => undefined) as any,
      reviseArticleSection: (async () => {
        reviseCalled += 1;
        return "<p>SKAL IKKE BRUKES</p>";
      }) as any,
      recommendWidgets: (() => []) as any,
      autoInjectHighConfidence: ((html: string) => ({ html, suggestions: [] })) as any,
      updateArticle: async () => undefined,
      insertAuditLog: async () => {
        auditCalled += 1;
        return undefined;
      },
    },
  });

  assert.equal(reviseCalled, 0, "reviseArticleSection skal ikke kalles for grønn rapport");
  assert.equal(auditCalled, 0, "ingen audit-log-rad skal skrives for grønn rapport");
  assert.equal(result.autoRegenAttempted, false, "autoRegenAttempted må være false");
  assert.equal(result.content, ORIGINAL, "HTML-en skal være urørt");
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
