// Task #2202 — Persistent cache for AI-forslag i artikkel-editoren.
//
// Cache-nøkkel = (articleId, field, sha256(prompt)). Verdier overlever
// server-restart og deles på tvers av Node-prosesser (begge redaktører
// får cache-treff selv om en annen instans var den som genererte
// forslaget). TTL settes via `expires_at`-kolonnen — vi rydder utløpte
// rader opportunistisk i lookup-pathen.
import { sql } from "drizzle-orm";
import { pgTable, text, timestamp, primaryKey, index, serial, integer } from "drizzle-orm/pg-core";

export const aiSuggestionCache = pgTable(
  "ai_suggestion_cache",
  {
    articleId: text("article_id").notNull(),
    field: text("field").notNull(),
    promptHash: text("prompt_hash").notNull(),
    suggestionText: text("suggestion_text").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    expiresAt: timestamp("expires_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.articleId, t.field, t.promptHash] }),
    index("ai_suggestion_cache_expires_idx").on(t.expiresAt),
  ],
);

export type AiSuggestionCacheRow = typeof aiSuggestionCache.$inferSelect;
export type InsertAiSuggestionCache = typeof aiSuggestionCache.$inferInsert;

// Task #2213 — Hourly snapshots av cache-tellerne så vi kan vise
// historisk treff-rate som sparkline. `hits_l1`, `hits_l2`, `misses`
// lagres som kumulative tall siden siste reset; `reset_at` følger med
// så vi kan oppdage tellerne ble nullstilt mellom to snapshots og
// håndtere det ved diff-beregning.
export const aiSuggestionCacheSnapshots = pgTable(
  "ai_suggestion_cache_snapshots",
  {
    id: serial("id").primaryKey(),
    snapshotAt: timestamp("snapshot_at").defaultNow().notNull(),
    hitsL1: integer("hits_l1").notNull(),
    hitsL2: integer("hits_l2").notNull(),
    misses: integer("misses").notNull(),
    resetAt: timestamp("reset_at").notNull(),
  },
  (t) => [index("ai_suggestion_cache_snapshots_at_idx").on(t.snapshotAt)],
);

export type AiSuggestionCacheSnapshotRow =
  typeof aiSuggestionCacheSnapshots.$inferSelect;

export const AI_SUGGESTION_CACHE_SNAPSHOTS_DDL = sql`
  CREATE TABLE IF NOT EXISTS ai_suggestion_cache_snapshots (
    id serial PRIMARY KEY,
    snapshot_at timestamp NOT NULL DEFAULT NOW(),
    hits_l1 integer NOT NULL,
    hits_l2 integer NOT NULL,
    misses integer NOT NULL,
    reset_at timestamp NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ai_suggestion_cache_snapshots_at_idx
    ON ai_suggestion_cache_snapshots (snapshot_at);
`;

// Brukes av `ensureTable()` i ruten — opprettes idempotent ved første
// request slik at vi ikke krever en separat migrasjon for å aktivere
// cachen.
export const AI_SUGGESTION_CACHE_DDL = sql`
  CREATE TABLE IF NOT EXISTS ai_suggestion_cache (
    article_id text NOT NULL,
    field text NOT NULL,
    prompt_hash text NOT NULL,
    suggestion_text text NOT NULL,
    created_at timestamp NOT NULL DEFAULT NOW(),
    expires_at timestamp NOT NULL,
    PRIMARY KEY (article_id, field, prompt_hash)
  );
  CREATE INDEX IF NOT EXISTS ai_suggestion_cache_expires_idx
    ON ai_suggestion_cache (expires_at);
`;
