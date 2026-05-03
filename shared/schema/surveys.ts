// Undersøkelse-bygger og storefront-renderer.
//
// Visuell node-graf-undersøkelse bygd i marked-huben (React Flow), publisert
// som immutable versjon, sendt ut via signerte engangs-invitasjoner og
// svart på i en token-låst storefront-renderer på alle tre fronter.
//
// Tabeller:
//   - surveys              → metadata + currentVersionId (publisert versjon)
//   - survey_versions      → immutable snapshot av graf-JSON + checklist
//   - survey_invitations   → token-id, mottaker, status, expiresAt
//   - survey_responses     → starScores + freeText + ai-placeholders
//
// Selve HMAC-token-en lagres ikke som klartekst — vi lagrer bare
// `tokenId` (random nonce) og verifiserer signaturen via
// `server/services/survey-token.ts` (samme mønster som referral-token).

import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  integer,
  boolean,
  jsonb,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// Surveys (overordnet enhet)
// =====================================================================
export const surveys = pgTable(
  "surveys",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    frontId: varchar("front_id").notNull(),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status").notNull().default("draft"), // draft|published|archived
    currentVersionId: varchar("current_version_id"),
    createdBy: varchar("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("surveys_front_slug_uq").on(table.frontId, table.slug),
    index("surveys_front_idx").on(table.frontId),
    index("surveys_status_idx").on(table.status),
  ],
);
export const insertSurveySchema = createInsertSchema(surveys).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  currentVersionId: true,
});
export type InsertSurvey = z.infer<typeof insertSurveySchema>;
export type Survey = typeof surveys.$inferSelect;

// =====================================================================
// Survey Versions (immutable snapshot)
// =====================================================================
// graphJson:
//   { nodes: SurveyNode[], edges: SurveyEdge[] }
// node-typer: trigger | filter | question | logic | action
// checklist: pre-publish-sjekkliste (samtykke, premie<=1000kr, 18+, vilkår)

export const surveyVersions = pgTable(
  "survey_versions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    surveyId: varchar("survey_id").notNull(),
    version: integer("version").notNull(),
    graphJson: jsonb("graph_json").notNull(),
    checklistJson: jsonb("checklist_json").notNull().default(sql`'{}'::jsonb`),
    publishedAt: timestamp("published_at"),
    publishedBy: varchar("published_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_versions_survey_version_uq").on(table.surveyId, table.version),
    index("survey_versions_survey_idx").on(table.surveyId),
  ],
);
export const insertSurveyVersionSchema = createInsertSchema(surveyVersions).omit({
  id: true,
  createdAt: true,
});
export type InsertSurveyVersion = z.infer<typeof insertSurveyVersionSchema>;
export type SurveyVersion = typeof surveyVersions.$inferSelect;

// =====================================================================
// Survey Invitations (én rad per mottaker — engangs-bruk)
// =====================================================================
// `tokenId` er en random uuid som inngår i HMAC-en sammen med invitationId.
// `status` har én av: pending | sent | opened | answered | expired | failed.
// `state` lagrer cross-device run-state (svar-progresjon) slik at man kan
// hoppe mellom mobil og desktop på samme lenke.

export const surveyInvitations = pgTable(
  "survey_invitations",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    surveyId: varchar("survey_id").notNull(),
    versionId: varchar("version_id").notNull(),
    frontId: varchar("front_id").notNull(),
    tokenId: varchar("token_id").notNull(),
    customerEmail: text("customer_email"),
    customerPhone: text("customer_phone"),
    customerId: varchar("customer_id"),
    status: text("status").notNull().default("pending"),
    state: jsonb("state").notNull().default(sql`'{}'::jsonb`),
    sentAt: timestamp("sent_at"),
    openedAt: timestamp("opened_at"),
    answeredAt: timestamp("answered_at"),
    expiresAt: timestamp("expires_at").notNull(),
    sendError: text("send_error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_invitations_token_uq").on(table.tokenId),
    index("survey_invitations_survey_idx").on(table.surveyId),
    index("survey_invitations_status_idx").on(table.status),
    index("survey_invitations_dispatch_idx").on(table.status, table.expiresAt),
  ],
);
export const insertSurveyInvitationSchema = createInsertSchema(surveyInvitations).omit({
  id: true,
  createdAt: true,
});
export type InsertSurveyInvitation = z.infer<typeof insertSurveyInvitationSchema>;
export type SurveyInvitation = typeof surveyInvitations.$inferSelect;

// =====================================================================
// Survey Responses
// =====================================================================
// starScores: { [questionId]: 1..5 }
// freeText:   { [questionId]: string }
// aiSentiment / aiBucket er placeholders — populeres av separat downstream
// jobb (utenfor scope for #842).

export const surveyResponses = pgTable(
  "survey_responses",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    surveyId: varchar("survey_id").notNull(),
    versionId: varchar("version_id").notNull(),
    invitationId: varchar("invitation_id"),
    frontId: varchar("front_id").notNull(),
    starScores: jsonb("star_scores").notNull().default(sql`'{}'::jsonb`),
    freeText: jsonb("free_text").notNull().default(sql`'{}'::jsonb`),
    choices: jsonb("choices").notNull().default(sql`'{}'::jsonb`),
    aiSentiment: text("ai_sentiment"),
    aiBucket: text("ai_bucket"),
    completedAt: timestamp("completed_at").defaultNow().notNull(),
  },
  (table) => [
    index("survey_responses_survey_idx").on(table.surveyId),
    index("survey_responses_version_idx").on(table.versionId),
    index("survey_responses_invitation_idx").on(table.invitationId),
  ],
);
export const insertSurveyResponseSchema = createInsertSchema(surveyResponses).omit({
  id: true,
  completedAt: true,
});
export type InsertSurveyResponse = z.infer<typeof insertSurveyResponseSchema>;
export type SurveyResponse = typeof surveyResponses.$inferSelect;

// =====================================================================
// Zod-skjema for graf-JSON (samme form i admin og storefront).
// =====================================================================
export const surveyNodeKind = z.enum(["trigger", "filter", "question", "logic", "action"]);
export type SurveyNodeKind = z.infer<typeof surveyNodeKind>;

export const surveyQuestionType = z.enum(["star", "single_choice", "multi_choice", "free_text"]);
export type SurveyQuestionType = z.infer<typeof surveyQuestionType>;

export const surveyTriggerKind = z.enum([
  "post_purchase",
  "subscription_renewal",
  "manual_segment",
]);
export type SurveyTriggerKind = z.infer<typeof surveyTriggerKind>;

export const surveyActionKind = z.enum(["thank_you", "discount_code", "redirect"]);
export type SurveyActionKind = z.infer<typeof surveyActionKind>;

export const surveyNode = z.object({
  id: z.string().min(1).max(80),
  kind: surveyNodeKind,
  position: z.object({ x: z.number(), y: z.number() }),
  // Felles felter (alle valgfrie — node-typen styrer hva som brukes).
  label: z.string().max(200).optional(),
  // trigger
  triggerKind: surveyTriggerKind.optional(),
  delayHours: z.number().int().min(0).max(720).optional(),
  // filter — enkel "kunde-eier produkt X" / "abonnent" / "18+"
  filterKey: z.string().max(80).optional(),
  filterValue: z.string().max(200).optional(),
  // question
  questionType: surveyQuestionType.optional(),
  questionText: z.string().max(500).optional(),
  questionOptions: z.array(z.string().max(200)).max(20).optional(),
  required: z.boolean().optional(),
  // logic — enkel betingelse på et tidligere spørsmål
  logicQuestionId: z.string().max(80).optional(),
  logicOperator: z.enum(["eq", "neq", "lt", "lte", "gt", "gte", "contains"]).optional(),
  logicValue: z.string().max(200).optional(),
  // action
  actionKind: surveyActionKind.optional(),
  actionPayload: z.record(z.string(), z.unknown()).optional(),
});
export type SurveyNode = z.infer<typeof surveyNode>;

export const surveyEdge = z.object({
  id: z.string().min(1).max(120),
  source: z.string().min(1).max(80),
  target: z.string().min(1).max(80),
  // sourceHandle: "true"/"false" for logic, eller valg-id for single_choice
  sourceHandle: z.string().max(80).nullable().optional(),
});
export type SurveyEdge = z.infer<typeof surveyEdge>;

export const surveyGraph = z.object({
  nodes: z.array(surveyNode).max(200),
  edges: z.array(surveyEdge).max(400),
});
export type SurveyGraph = z.infer<typeof surveyGraph>;

export const surveyChecklist = z.object({
  consentText: z.boolean().default(false),
  rewardUnder1000: z.boolean().default(false),
  ageGate18: z.boolean().default(false),
  termsPage: z.boolean().default(false),
});
export type SurveyChecklist = z.infer<typeof surveyChecklist>;

export const SURVEY_INVITATION_STATUSES = [
  "pending",
  "sent",
  "opened",
  "answered",
  "expired",
  "failed",
] as const;
export type SurveyInvitationStatus = typeof SURVEY_INVITATION_STATUSES[number];
