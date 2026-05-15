// Task #2382 — Article Hub utvidelser
//
// Persistens for kvalitetsanalyser (overlever sideoppdatering) og
// edit-locks for samtidig redigering i Hub og Studio.
import { sql } from "drizzle-orm";
import { pgTable, varchar, timestamp, integer, jsonb, text, index, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { articles, users } from "./core";

// Lagrer siste kvalitetsrapport (CriticResult) per artikkel + historikk.
// `report` er full CriticResult-JSON så frontend kan vise samme UI som
// før uten å re-kalle AI ved sideoppdatering.
export const articleQualityReports = pgTable("article_quality_reports", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").notNull().references(() => articles.id, { onDelete: "cascade" }),
  overallScore: integer("overall_score").notNull(),
  hookStrength: integer("hook_strength").notNull(),
  genericityScore: integer("genericity_score").notNull(),
  clarityScore: integer("clarity_score").notNull(),
  funnelFitScore: integer("funnel_fit_score").notNull(),
  verdict: text("verdict").notNull(),
  report: jsonb("report").notNull(),
  generatedBy: varchar("generated_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  index("article_quality_reports_article_idx").on(table.articleId, table.createdAt),
]);

export const insertArticleQualityReportSchema = createInsertSchema(articleQualityReports).omit({
  id: true,
  createdAt: true,
});
export type InsertArticleQualityReport = z.infer<typeof insertArticleQualityReportSchema>;
export type ArticleQualityReport = typeof articleQualityReports.$inferSelect;

// Edit-lock: én rad per (articleId, surface). Surface = "hub" eller "studio"
// så vi kan vise hvor en samtidig redaktør sitter. Stale-locks (>5 min uten
// heartbeat) regnes som tapt og kan overstyres.
export const articleEditLocks = pgTable("article_edit_locks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  articleId: varchar("article_id").notNull().references(() => articles.id, { onDelete: "cascade" }),
  surface: text("surface").notNull(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  userName: text("user_name"),
  acquiredAt: timestamp("acquired_at").defaultNow().notNull(),
  heartbeatAt: timestamp("heartbeat_at").defaultNow().notNull(),
  baseVersion: integer("base_version"),
}, (table) => [
  uniqueIndex("article_edit_locks_article_surface_uq").on(table.articleId, table.surface),
  index("article_edit_locks_article_idx").on(table.articleId),
]);

export type ArticleEditLock = typeof articleEditLocks.$inferSelect;

// Planlagte kjøringer: retry-state for feilede schedule_runs.
// Hovedraden ligger i `schedule_runs`; denne tabellen sporer kun
// retry-tellere så vi ikke forurenser den eksisterende tabellen.
export const scheduleRunRetries = pgTable("schedule_run_retries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  scheduleRunId: varchar("schedule_run_id").notNull(),
  attempt: integer("attempt").notNull().default(1),
  lastError: text("last_error"),
  nextAttemptAt: timestamp("next_attempt_at"),
  exhausted: integer("exhausted").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("schedule_run_retries_run_uq").on(table.scheduleRunId),
  index("schedule_run_retries_next_idx").on(table.nextAttemptAt),
]);

export type ScheduleRunRetry = typeof scheduleRunRetries.$inferSelect;
