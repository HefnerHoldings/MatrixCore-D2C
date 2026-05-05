// Task #876 — AI-sentiment og auto-bucketing av fritekst-kommentarer.
//
// Populerer `survey_responses.aiSentiment` (tema-bucket) og
// `survey_responses.aiBucket` (sentiment-bucket) for nye responser med
// fritekst som ikke er klassifisert ennå. Kjøres som del av
// `runQuickTasks`-passet (hvert 5. min).
//
// Vi beholder eksisterende semantikk for `aiBucket` (sentiment-bucket
// `veldig_positiv` … `krever_oppfolging` — brukt i admin-survey-report
// til vekting/sortering) og legger tema-bucketen i `aiSentiment`. Dette
// gjør at eksisterende rapport-aggregeringer ikke må endres samtidig.
//
// Tema-bucketen avledes fra `themes[]` returnert av AI-evaluatoren ved
// hjelp av en deterministisk nøkkelord-mapping (norsk). Dersom intet
// tema treffer, faller vi tilbake til `annet`.

import { and, eq, isNull, sql, desc } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { surveyResponses } from "@shared/schema";
import { evaluateSentiment } from "../services/survey-ai-evaluator";

const TAG = "SurveySentimentBucketing";
const BATCH = 25;

// Tema-bucketer for fritekst-kommentarer. Deterministisk regelbasert
// avledning fra AI-evaluatorens `themes[]` (eller rå tekst som fallback).
export const SURVEY_THEME_BUCKETS = [
  "leveranse",
  "pris",
  "smak",
  "kundeservice",
  "produkt",
  "annet",
] as const;
export type SurveyThemeBucket = typeof SURVEY_THEME_BUCKETS[number];

const THEME_KEYWORDS: Array<{ bucket: SurveyThemeBucket; words: RegExp }> = [
  { bucket: "leveranse",    words: /\b(lever|frakt|posten|bring|pakke|forsink|sendin|porto|esken?|emballasj)/i },
  { bucket: "pris",         words: /\b(pris|kost|dyr|billig|verdi|rabatt|abonnement.*pris|prisen)/i },
  { bucket: "smak",         words: /\b(smak|lukt|duft|kvalm|svelg|bitter|søt|parfym)/i },
  { bucket: "kundeservice", words: /\b(kundeservice|support|svar(?:te|er)|kontakt|chat|telefon|e[- ]?post|hjelp)/i },
  { bucket: "produkt",      words: /\b(produkt|effekt|virk|tablett|kapsel|krem|farge|hud|resultat|dose|dosering|brukt|brukte)/i },
];

function bucketForThemes(themes: string[], freeText: string): SurveyThemeBucket {
  const haystack = [...themes, freeText].join(" ").toLowerCase();
  for (const { bucket, words } of THEME_KEYWORDS) {
    if (words.test(haystack)) return bucket;
  }
  return "annet";
}

const SENTIMENT_LABELS: Record<string, string> = {
  veldig_positiv: "Veldig positiv",
  positiv: "Positiv",
  noytral: "Nøytral",
  negativ: "Negativ",
  krever_oppfolging: "Krever oppfølging",
};

function extractFreeText(value: unknown): string {
  if (!value || typeof value !== "object") return "";
  const parts: string[] = [];
  for (const v of Object.values(value as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim()) parts.push(v.trim());
  }
  return parts.join("\n").trim();
}

export interface ProcessSentimentBucketingResult {
  scanned: number;
  classified: number;
  skipped: number;
  failed: number;
}

export async function processSurveySentimentBucketing(
  opts: { batch?: number } = {},
): Promise<ProcessSentimentBucketingResult> {
  const limit = Math.max(1, Math.min(200, opts.batch ?? BATCH));
  const out: ProcessSentimentBucketingResult = { scanned: 0, classified: 0, skipped: 0, failed: 0 };

  let rows: Array<typeof surveyResponses.$inferSelect>;
  try {
    rows = await db
      .select()
      .from(surveyResponses)
      .where(
        and(
          isNull(surveyResponses.aiBucket),
          // Bare rader med faktisk fritekst-innhold (jsonb '{}' = ingen svar).
          sql`${surveyResponses.freeText} IS NOT NULL AND ${surveyResponses.freeText}::text <> '{}'`,
        ),
      )
      .orderBy(desc(surveyResponses.completedAt))
      .limit(limit);
  } catch (err) {
    logger.warn(TAG, "spørring etter ubuckeded responser feilet", { err: String(err) });
    return out;
  }

  out.scanned = rows.length;
  if (rows.length === 0) return out;

  for (const row of rows) {
    const text = extractFreeText(row.freeText);
    if (!text) {
      // Tom fritekst — markér som noytral/annet så vi ikke prøver igjen.
      try {
        await db
          .update(surveyResponses)
          .set({ aiBucket: "noytral", aiSentiment: "annet" })
          .where(eq(surveyResponses.id, row.id));
        out.skipped += 1;
      } catch (err) {
        out.failed += 1;
        logger.warn(TAG, "kunne ikke markere tom fritekst", { id: row.id, err: String(err) });
      }
      continue;
    }
    try {
      const result = await evaluateSentiment({
        freeText: text,
        domain: "supplement",
        frontId: row.frontId ?? null,
      });
      const themeBucket = bucketForThemes(result.themes, text);
      await db
        .update(surveyResponses)
        .set({
          aiBucket: result.bucket,         // sentiment-bucket (eksisterende semantikk)
          aiSentiment: themeBucket,        // tema-bucket
        })
        .where(eq(surveyResponses.id, row.id));
      out.classified += 1;
    } catch (err) {
      out.failed += 1;
      logger.warn(TAG, "klassifisering feilet", { id: row.id, err: String(err) });
    }
  }

  if (out.classified > 0 || out.failed > 0) {
    logger.info(
      TAG,
      `Bucketing: ${out.classified} klassifisert, ${out.skipped} hoppet over, ${out.failed} feilet (av ${out.scanned} skannet)`,
    );
  }
  return out;
}

export const __test__ = { bucketForThemes, extractFreeText, SENTIMENT_LABELS };
