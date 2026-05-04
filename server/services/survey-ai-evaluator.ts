// Task #843 — Sentiment-evaluator for fritekst-svar i undersøkelser.
//
// Klassifiserer fritekst i bucketer (`veldig_positiv`...`krever_oppfolging`),
// returnerer temaer + red flags. Kjøres automatisk når et fritekst-svar
// lagres (kall via `evaluateSentiment`). Cache-laget bruker SHA-256 av
// (template-key + freeText) → resultat i 30 dager slik at samme tekst
// ikke koster oss flere AI-kall.

import crypto from "crypto";
import { sql, and, eq, gte } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { runTemplate } from "./ai-prompts-store";
import { bucketFromScore, type SentimentBucket } from "@shared/schema";

const TAG = "SurveyAiEvaluator";
const CACHE_TTL_DAYS = 30;

let ensurePromise: Promise<void> | null = null;
function ensureCacheTable(): Promise<void> {
  if (ensurePromise) return ensurePromise;
  ensurePromise = (async () => {
    try {
      await db.execute(sql`
        CREATE TABLE IF NOT EXISTS ai_sentiment_cache (
          fingerprint TEXT PRIMARY KEY,
          template_key TEXT NOT NULL,
          sentiment_score REAL NOT NULL,
          themes JSONB NOT NULL DEFAULT '[]'::jsonb,
          red_flag BOOLEAN NOT NULL DEFAULT FALSE,
          red_flag_reason TEXT,
          summary TEXT NOT NULL DEFAULT '',
          bucket TEXT NOT NULL,
          created_at TIMESTAMP NOT NULL DEFAULT NOW()
        )
      `);
      await db.execute(sql`
        CREATE INDEX IF NOT EXISTS ai_sentiment_cache_created_idx
          ON ai_sentiment_cache(created_at)
      `);
    } catch (err) {
      logger.warn(TAG, "ensureCacheTable feilet", { err: String(err) });
      ensurePromise = null;
      throw err;
    }
  })();
  return ensurePromise;
}

function fingerprint(templateKey: string, freeText: string): string {
  return crypto
    .createHash("sha256")
    .update(`${templateKey}::${freeText.trim().toLowerCase()}`)
    .digest("hex");
}

export interface SentimentResult {
  sentiment: number;       // -1..1
  themes: string[];
  redFlag: boolean;
  redFlagReason: string | null;
  summary: string;
  bucket: SentimentBucket;
  cached: boolean;
}

const VALID_THEME_MAX = 8;

function coerceSentiment(value: unknown): {
  score: number;
  themes: string[];
  redFlag: boolean;
  redFlagReason: string | null;
  summary: string;
} {
  if (!value || typeof value !== "object") {
    return { score: 0, themes: [], redFlag: false, redFlagReason: null, summary: "" };
  }
  const v = value as Record<string, unknown>;
  const score = typeof v.sentimentScore === "number" ? v.sentimentScore : 0;
  const themes = Array.isArray(v.themes)
    ? v.themes
        .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 80))
        .slice(0, VALID_THEME_MAX)
    : [];
  const redFlag = v.redFlag === true;
  const redFlagReason = typeof v.redFlagReason === "string" && v.redFlagReason.trim()
    ? v.redFlagReason.trim().slice(0, 280)
    : null;
  const summary = typeof v.summary === "string" ? v.summary.trim().slice(0, 280) : "";
  return { score, themes, redFlag, redFlagReason, summary };
}

export interface EvaluateSentimentInput {
  freeText: string;
  productContext?: string | null;
  /** "supplement" velger spesial-prompt for kosttilskudd. */
  domain?: "general" | "supplement";
  frontId?: string | null;
}

export async function evaluateSentiment(input: EvaluateSentimentInput): Promise<SentimentResult> {
  const text = (input.freeText ?? "").trim();
  if (!text) {
    return {
      sentiment: 0,
      themes: [],
      redFlag: false,
      redFlagReason: null,
      summary: "",
      bucket: "noytral",
      cached: false,
    };
  }
  const templateKey = input.domain === "supplement"
    ? "survey_evaluate_sentiment_supplement"
    : "survey_evaluate_sentiment";

  await ensureCacheTable();
  const fp = fingerprint(templateKey, text);
  const since = new Date(Date.now() - CACHE_TTL_DAYS * 24 * 60 * 60 * 1000);
  try {
    const cached = await db.execute(sql`
      SELECT sentiment_score, themes, red_flag, red_flag_reason, summary, bucket
        FROM ai_sentiment_cache
       WHERE fingerprint = ${fp}
         AND created_at >= ${since}
       LIMIT 1
    `);
    const row = (cached as unknown as { rows?: Array<Record<string, unknown>> }).rows?.[0];
    if (row) {
      return {
        sentiment: Number(row.sentiment_score ?? 0),
        themes: Array.isArray(row.themes) ? (row.themes as string[]) : [],
        redFlag: row.red_flag === true,
        redFlagReason: typeof row.red_flag_reason === "string" ? row.red_flag_reason : null,
        summary: typeof row.summary === "string" ? row.summary : "",
        bucket: (typeof row.bucket === "string" ? row.bucket : "noytral") as SentimentBucket,
        cached: true,
      };
    }
  } catch (err) {
    logger.warn(TAG, "cache-lookup feilet", { err: String(err) });
  }

  const result = await runTemplate({
    key: templateKey,
    variables: {
      freeText: text.slice(0, 2000),
      productContext: input.productContext ?? "",
    },
    expectJson: true,
    frontId: input.frontId ?? null,
  });
  const parsed = coerceSentiment(result.parsed);
  const bucket = bucketFromScore(parsed.score, parsed.redFlag);

  try {
    await db.execute(sql`
      INSERT INTO ai_sentiment_cache (
        fingerprint, template_key, sentiment_score, themes,
        red_flag, red_flag_reason, summary, bucket
      ) VALUES (
        ${fp}, ${templateKey}, ${parsed.score}, ${JSON.stringify(parsed.themes)}::jsonb,
        ${parsed.redFlag}, ${parsed.redFlagReason}, ${parsed.summary}, ${bucket}
      )
      ON CONFLICT (fingerprint) DO UPDATE
         SET sentiment_score = EXCLUDED.sentiment_score,
             themes = EXCLUDED.themes,
             red_flag = EXCLUDED.red_flag,
             red_flag_reason = EXCLUDED.red_flag_reason,
             summary = EXCLUDED.summary,
             bucket = EXCLUDED.bucket,
             created_at = NOW()
    `);
  } catch (err) {
    logger.warn(TAG, "kunne ikke skrive cache", { err: String(err) });
  }

  return {
    sentiment: parsed.score,
    themes: parsed.themes,
    redFlag: parsed.redFlag,
    redFlagReason: parsed.redFlagReason,
    summary: parsed.summary,
    bucket,
    cached: false,
  };
}

export const _internal = { fingerprint };
