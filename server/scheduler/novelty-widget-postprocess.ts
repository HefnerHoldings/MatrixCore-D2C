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
  const { articleId, title, setStage } = args;
  let currentContent = args.content;
  let autoRegenAttempted = false;
  let widgetSuggestionCount = 0;
  let widgetAutoInjectedCount = 0;

  try {
    if (setStage) await setStage("Sjekker tekstnovelty og widget-forslag...");

    const { computeArticleNovelty, persistArticleNovelty } = await import("../engines/novelty-engine");
    const { recommendWidgets, autoInjectHighConfidence } = await import("../engines/widget-recommender");
    const { reviseArticleSection } = await import("../anthropic");

    let noveltyResult = await computeArticleNovelty(articleId, currentContent, title);

    if (noveltyResult && noveltyResult.report.status === "red") {
      if (setStage) await setStage("Skriver om intro/konklusjon (auto-forbedring)...");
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
            currentContent = currentContent.replace(lastP[0], newConclusion);
          }
        }
        await storage.updateArticle(articleId, { content: currentContent });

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

        await db.insert(aiAuditLogs).values({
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
        await storage.updateArticle(articleId, { content: currentContent });
      }
      await storage.updateArticle(articleId, { widgetSuggestions: finalSuggestions });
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
