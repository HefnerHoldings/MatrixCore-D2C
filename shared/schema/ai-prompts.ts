// Task #843 — AI-prompt-templates og invokasjons-logg.
//
// `ai_prompt_templates` lagrer redigérbare system+user-prompts for survey-
// AI-assistenten (suggest questions/flow/improve, sentiment-eval). Hver
// rad er en spesifikk versjon — ny versjon = ny rad med samme `key` og
// høyere `version` så vi får immutable historikk + rollback. Bare én rad
// per key kan ha `is_active=true` om gangen (håndheves i service-laget).
//
// `ai_prompt_invocations` logger hver kjøring for kost/latens-statistikk.

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  boolean,
  real,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const AI_PROMPT_MODELS = ["gpt-4o", "gpt-4o-mini"] as const;
export type AiPromptModel = typeof AI_PROMPT_MODELS[number];

export const aiPromptTemplates = pgTable(
  "ai_prompt_templates",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    key: text("key").notNull(),
    version: integer("version").notNull().default(1),
    name: text("name").notNull(),
    description: text("description"),
    model: text("model").notNull().default("gpt-4o-mini"),
    systemPrompt: text("system_prompt").notNull(),
    userPromptTemplate: text("user_prompt_template").notNull(),
    temperature: real("temperature").notNull().default(0.4),
    isActive: boolean("is_active").notNull().default(false),
    createdBy: varchar("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("ai_prompt_templates_key_version_uq").on(table.key, table.version),
    index("ai_prompt_templates_key_idx").on(table.key),
    index("ai_prompt_templates_active_idx").on(table.key, table.isActive),
  ],
);
export const insertAiPromptTemplateSchema = createInsertSchema(aiPromptTemplates).omit({
  id: true,
  createdAt: true,
});
export type InsertAiPromptTemplate = z.infer<typeof insertAiPromptTemplateSchema>;
export type AiPromptTemplate = typeof aiPromptTemplates.$inferSelect;

export const aiPromptInvocations = pgTable(
  "ai_prompt_invocations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    templateId: varchar("template_id").notNull(),
    templateKey: text("template_key").notNull(),
    templateVersion: integer("template_version").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    // Estimert kost i øre (1 NOK = 100 øre). Lagres som heltall for rask
    // aggregering i stats-endepunktet.
    costOre: integer("cost_ore").notNull().default(0),
    latencyMs: integer("latency_ms").notNull().default(0),
    success: boolean("success").notNull().default(true),
    errorMessage: text("error_message"),
    frontId: varchar("front_id"),
    occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  },
  (table) => [
    index("ai_prompt_invocations_template_idx").on(table.templateId),
    index("ai_prompt_invocations_key_time_idx").on(table.templateKey, table.occurredAt),
    index("ai_prompt_invocations_time_idx").on(table.occurredAt),
  ],
);
export const insertAiPromptInvocationSchema = createInsertSchema(aiPromptInvocations).omit({
  id: true,
  occurredAt: true,
});
export type InsertAiPromptInvocation = z.infer<typeof insertAiPromptInvocationSchema>;
export type AiPromptInvocation = typeof aiPromptInvocations.$inferSelect;

// Task #2203 — Per-call latency-samples for AI-forslag-endepunktet
// (`POST /api/admin/articles/:id/suggestions`). Vi lagrer både `ttftMs`
// (time-to-first-token, kun for streaming) og `totalMs` så vi kan
// regne ut p50/p95 og varsle på SLO-brudd (p50 < 1 s, p95 < 2 s).
export const aiSuggestionLatencySamples = pgTable(
  "ai_suggestion_latency_samples",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    field: text("field").notNull(),
    ttftMs: integer("ttft_ms"),
    totalMs: integer("total_ms").notNull(),
    cached: boolean("cached").notNull().default(false),
    success: boolean("success").notNull().default(true),
    occurredAt: timestamp("occurred_at").defaultNow().notNull(),
  },
  (table) => [
    index("ai_suggestion_latency_time_idx").on(table.occurredAt),
    index("ai_suggestion_latency_field_time_idx").on(table.field, table.occurredAt),
  ],
);
export type AiSuggestionLatencySample = typeof aiSuggestionLatencySamples.$inferSelect;

// Sentiment-bucketer (deterministiske — bruker AI for klassifisering, men
// bucket-grenser er definert her slik at testene kan asserte regelen
// uten å mocke AI).
export const SENTIMENT_BUCKETS = [
  "veldig_positiv",
  "positiv",
  "noytral",
  "negativ",
  "krever_oppfolging",
] as const;
export type SentimentBucket = typeof SENTIMENT_BUCKETS[number];

/**
 * Avled bucket fra sentiment-score (-1..1) + boolean `redFlag`. Hvis
 * redFlag er satt overstyrer den alltid til `krever_oppfolging` så
 * medisinske påstander, klage på forfalskning osv. fanges opp.
 */
export function bucketFromScore(score: number, redFlag: boolean): SentimentBucket {
  if (redFlag) return "krever_oppfolging";
  const s = Math.max(-1, Math.min(1, score));
  if (s >= 0.6) return "veldig_positiv";
  if (s >= 0.2) return "positiv";
  if (s > -0.2) return "noytral";
  return "negativ";
}

export const SEEDED_PROMPT_KEYS = [
  "survey_suggest_questions",
  "survey_suggest_flow",
  "survey_improve_flow",
  "survey_evaluate_sentiment",
  "survey_evaluate_sentiment_supplement",
  // Task #846 — AI-oppsummering av siste 100 fritekst-svar i admin-rapport.
  "survey_freetext_summarize",
  // Task #960 — GPT-4o vision foreslår alt-tekst for produktbilder.
  "product_image_alt_suggest",
  // Task #2000 (S-4) — Orb foreslår navn + kort beskrivelse til et segment
  // utfra reglene som er definert.
  "segment_suggest_name",
  // Task #2000 (S-4) — Orb foreslår nye segment-ideer fra ML-felter
  // (visitor_cluster + conversion_probability) på kunde-graphen.
  "segment_recommend_from_ml",
  // Task #2013 (SS-3) — Foreslår synonym-grupper fra no-results-clustre.
  "search_synonym_suggest",
  // Task #2007 (RR-5) — AI-utkast til kundesvar på retur-saker.
  "return_reply_draft",
  // Task #2380 — Autopilot: ekte LLM-generert tekst-variant (hook + headline + cta).
  // Mal-templater er flyttet til "style hints" i prompt-input.
  "autopilot_text_variant",
  // Task #2380 — Autopilot: LLM-kritikk av tekst-variant. Returnerer JSON
  // med score (0-100) + delkategorier, erstatter regex+random-scoring.
  "autopilot_text_critique",
  // Task #2445 — Helpdesk Orb førstelinje-svar.
  "helpdesk_orb_reply",
  // Task #2445 — Helpdesk frustrasjons-scoring (LLM-versjon).
  "helpdesk_frustration_score",
  // Task #3016 — Helpdesk AI-agent: tool-loop-beslutning.
  "helpdesk_agent_decide",
] as const;
export type SeededPromptKey = typeof SEEDED_PROMPT_KEYS[number];
