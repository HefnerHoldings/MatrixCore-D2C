// Task #637 — felles post-prosessering for novelty-sjekk + smart widget-
// anbefaler. Brukes både fra `processContentPlanItemById`
// (manuell/én-artikkel-flyt) og `processContentPlanAutoGeneration`
// (scheduler/auto-flyt) slik at auto-publiserte artikler ikke omgår
// kvalitets-laget.

import { db } from "../db";
import { aiAuditLogs } from "@shared/schema";
import { storage } from "../storage";
import { logger } from "../logger";

export interface NoveltyWidgetPostprocessArgs {
  articleId: string;
  title: string;
  content: string;
  /** Valgfri stage-callback; brukes av wizard for live-status */
  setStage?: (msg: string) => Promise<void> | void;
  /** Test-only dependency overrides. Lar enhetstester bytte ut de
   *  dynamiske importene av novelty-engine, widget-recommender og
   *  Anthropic-klienten, samt DB- og storage-effekter. Brukes ikke i
   *  produksjonskall — defaultene importerer modulene som vanlig. */
  deps?: NoveltyWidgetPostprocessDeps;
}

export interface NoveltyWidgetPostprocessDeps {
  computeArticleNovelty?: (typeof import("../engines/novelty-engine"))["computeArticleNovelty"];
  persistArticleNovelty?: (typeof import("../engines/novelty-engine"))["persistArticleNovelty"];
  recommendWidgets?: (typeof import("../engines/widget-recommender"))["recommendWidgets"];
  autoInjectHighConfidence?: (typeof import("../engines/widget-recommender"))["autoInjectHighConfidence"];
  reviseArticleSection?: (typeof import("../anthropic"))["reviseArticleSection"];
  updateArticle?: (id: string, patch: Record<string, unknown>) => Promise<unknown>;
  insertAuditLog?: (row: Record<string, unknown>) => Promise<unknown>;
}

export interface NoveltyWidgetPostprocessResult {
  /** Endelig HTML (kan være endret av auto-regen og widget-injeksjon) */
  content: string;
  /** True hvis auto-regen av intro/konklusjon ble forsøkt */
  autoRegenAttempted: boolean;
  /** Antall widget-forslag generert (0 hvis steg ikke kjørte) */
  widgetSuggestionCount: number;
  /** Antall widgets auto-injisert (>= 0.8 confidence) */
  widgetAutoInjectedCount: number;
}

/**
 * Kjør novelty-engine + widget-anbefaler mot en nylig generert artikkel.
 * Skriver `articles.noveltyReport` og `articles.widgetSuggestions`, samt
 * audit-rad i `ai_audit_logs` ved auto-regen.
 *
 * Trygg å kalle: alle feil fanges og logges som warn, slik at scheduler-
 * løpet ikke ryker hvis novelty-/widget-steget feiler.
 */
export async function runNoveltyAndWidgetPostprocess(
  args: NoveltyWidgetPostprocessArgs,
): Promise<NoveltyWidgetPostprocessResult> {
  const { articleId, title, setStage, deps } = args;
  let currentContent = args.content;
  let autoRegenAttempted = false;
  let widgetSuggestionCount = 0;
  let widgetAutoInjectedCount = 0;

  try {
    if (setStage) await setStage("Sjekker tekstnovelty og widget-forslag...");

    const noveltyMod = await import("../engines/novelty-engine");
    const widgetMod = await import("../engines/widget-recommender");
    const anthropicMod = await import("../anthropic");
    const computeArticleNovelty = deps?.computeArticleNovelty ?? noveltyMod.computeArticleNovelty;
    const persistArticleNovelty = deps?.persistArticleNovelty ?? noveltyMod.persistArticleNovelty;
    const recommendWidgets = deps?.recommendWidgets ?? widgetMod.recommendWidgets;
    const autoInjectHighConfidence = deps?.autoInjectHighConfidence ?? widgetMod.autoInjectHighConfidence;
    const reviseArticleSection = deps?.reviseArticleSection ?? anthropicMod.reviseArticleSection;
    const updateArticle = deps?.updateArticle ?? ((id: string, patch: Record<string, unknown>) =>
      storage.updateArticle(id, patch as Parameters<typeof storage.updateArticle>[1]));
    const insertAuditLog = deps?.insertAuditLog ?? ((row: Record<string, unknown>) =>
      db.insert(aiAuditLogs).values(row as any));

    let noveltyResult = await computeArticleNovelty(articleId, currentContent, title);

    if (noveltyResult && noveltyResult.report.status === "red") {
      if (setStage) await setStage("Skriver om intro/konklusjon (auto-forbedring)...");
      // Task #1291 — bevarer original- og ny-versjon av intro/konklusjon i
      // audit-metadata, slik at Article Hub kan vise et "AI auto-omskrev
      // intro/konklusjon"-banner med diff og en rollback-knapp.
      let originalIntro: string | null = null;
      let newIntroApplied: string | null = null;
      let originalConclusion: string | null = null;
      let newConclusionApplied: string | null = null;
      try {
        // Forbedre intro — første <p>
        const introMatch = currentContent.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        if (introMatch && noveltyResult.report.segments?.intro.status !== "green") {
          const newIntro = await reviseArticleSection(
            currentContent,
            introMatch[0],
            "Intro ligner for mye på tidligere artikler. Skriv en helt ny åpning med en uventet vinkel, et nytt eksempel eller en overraskende statistikk. Behold tonen, men endre ordvalg og struktur fullstendig.",
            title,
          );
          if (newIntro && newIntro.length > 50) {
            originalIntro = introMatch[0];
            newIntroApplied = newIntro;
            currentContent = currentContent.replace(introMatch[0], newIntro);
          }
        }
        // Forbedre konklusjon — siste <p>
        const allPars = [...currentContent.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)];
        const lastP = allPars[allPars.length - 1];
        if (lastP && noveltyResult.report.segments?.conclusion.status !== "green") {
          const newConclusion = await reviseArticleSection(
            currentContent,
            lastP[0],
            "Konklusjonen ligner for mye på tidligere artikler. Lag en ny avslutning med konkret handling for leseren og en unik avsluttende refleksjon.",
            title,
          );
          if (newConclusion && newConclusion.length > 50) {
            originalConclusion = lastP[0];
            newConclusionApplied = newConclusion;
            currentContent = currentContent.replace(lastP[0], newConclusion);
          }
        }
        await updateArticle(articleId, { content: currentContent });

        // Snapshot FØR-verdiene før vi overskriver `noveltyResult`,
        // ellers logger vi (feilaktig) etter==før i audit-loggen.
        const beforeScore = noveltyResult?.report.score;
        const beforeStatus = noveltyResult?.report.status;
        const recomputed = await computeArticleNovelty(articleId, currentContent, title);
        if (recomputed) {
          recomputed.report.autoRegenAttempted = true;
          noveltyResult = recomputed;
        }
        autoRegenAttempted = true;

        await insertAuditLog({
          articleId,
          action: "novelty_auto_regen",
          userMessage: null,
          aiResponse: `Auto-omskriving av intro/konklusjon (status før: ${beforeStatus ?? "ukjent"}, etter: ${recomputed?.report.status ?? "ukjent"})`,
          suggestionType: "novelty",
          suggestionPreview: `Score før: ${beforeScore?.toFixed(3) ?? "?"} → etter: ${recomputed?.report.score.toFixed(3) ?? "?"}`,
          wasApplied: true,
          metadata: JSON.stringify({
            before: { score: beforeScore, status: beforeStatus },
            after: { score: recomputed?.report.score, status: recomputed?.report.status },
            // Task #1291 — original- og ny-versjon (HTML for første/siste <p>),
            // brukt til å vise diff i banneret og til rollback-endepunktet.
            originalIntro,
            newIntro: newIntroApplied,
            originalConclusion,
            newConclusion: newConclusionApplied,
          }),
        });
      } catch (regenErr) {
        logger.warn("Scheduler", "Auto-regen of intro/conclusion failed", { error: String(regenErr) });
        if (noveltyResult) noveltyResult.report.autoRegenAttempted = true;
        autoRegenAttempted = true;
      }
    }

    // Widget-anbefaler — auto-injiser høy-konfidens forslag (>=0.8)
    const suggestions = recommendWidgets(currentContent);
    widgetSuggestionCount = suggestions.length;
    if (suggestions.length > 0) {
      const { html: injectedHtml, suggestions: finalSuggestions } =
        autoInjectHighConfidence(currentContent, suggestions, 0.8);
      if (injectedHtml !== currentContent) {
        currentContent = injectedHtml;
        await updateArticle(articleId, { content: currentContent });
      }
      await updateArticle(articleId, { widgetSuggestions: finalSuggestions });
      widgetAutoInjectedCount = finalSuggestions.filter(s => s.injected).length;
      logger.info("Scheduler", "Widget recommender", {
        articleId,
        total: finalSuggestions.length,
        autoInjected: widgetAutoInjectedCount,
      });
    }

    if (noveltyResult) {
      await persistArticleNovelty(articleId, noveltyResult, currentContent, title);
      logger.info("Scheduler", "Novelty computed", {
        articleId,
        score: noveltyResult.report.score,
        status: noveltyResult.report.status,
        autoRegen: !!noveltyResult.report.autoRegenAttempted,
      });
    }
  } catch (noveltyErr) {
    logger.warn("Scheduler", "Novelty/widget step failed", { error: String(noveltyErr) });
  }

  return {
    content: currentContent,
    autoRegenAttempted,
    widgetSuggestionCount,
    widgetAutoInjectedCount,
  };
}
