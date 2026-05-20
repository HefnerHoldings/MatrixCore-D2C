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
  primaryKey,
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
    // Task #857 — eier-styrt admin-konfig som lever utenfor den
    // immutable graf-versjonen. I dag inneholder den `subjectVariants`
    // (A/B-emnefelt-test) — flere felter kan komme uten ny migrasjon.
    config: jsonb("config").notNull().default(sql`'{}'::jsonb`),
    createdBy: varchar("created_by"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("surveys_front_slug_uq").on(table.frontId, table.slug),
    index("surveys_front_idx").on(table.frontId),
    index("surveys_status_idx").on(table.status),
    // Task #2978 (DB T-C) — GIN på config for filter-spørringer på
    // subjectVariants-nøkler og andre eier-styrte felter.
    index("surveys_config_gin_idx").using("gin", table.config),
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

// Task #857 — Zod-skjema for A/B-emnefelt-varianter som eier kan
// vedlikeholde direkte fra admin (uten utvikler). `key` er stabil over
// tid (rapport-grupperingen er bygd på den), `subject` er teksten som
// rendres i invitasjons-eposten, `weight` styrer hvor ofte varianten
// velges, og `enabled=false` deaktiverer en variant uten å slette
// historiske rapport-rader.
export const surveySubjectVariant = z.object({
  key: z.string().min(1).max(40).regex(/^[a-z0-9_-]+$/i, "kun a-z, 0-9, _ og -"),
  subject: z.string().min(1).max(200),
  weight: z.number().int().min(0).max(1000).default(50),
  enabled: z.boolean().default(true),
});
export type SurveySubjectVariant = z.infer<typeof surveySubjectVariant>;

export const surveyConfigSchema = z.object({
  subjectVariants: z.array(surveySubjectVariant).max(20).optional(),
}).partial();
export type SurveyConfig = z.infer<typeof surveyConfigSchema>;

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
    // Task #871 — knytter invitasjonen til produktet ordren gjaldt slik at
    // ukentlig aggregat kan filtreres per produkt/SKU i admin-dashbordet.
    productId: varchar("product_id"),
    status: text("status").notNull().default("pending"),
    state: jsonb("state").notNull().default(sql`'{}'::jsonb`),
    sentAt: timestamp("sent_at"),
    openedAt: timestamp("opened_at"),
    answeredAt: timestamp("answered_at"),
    expiresAt: timestamp("expires_at").notNull(),
    sendError: text("send_error"),
    reminderSentAt: timestamp("reminder_sent_at"),
    // Task #846 — A/B-test av invitasjons-emnefelt. Settes ved utsending når
    // trigger-noden definerer minst to subjectVariants. NULL for invitasjoner
    // utsendt før A/B-feltet ble lagt til (telles som "default" i rapporten).
    subjectVariantKey: text("subject_variant_key"),
    messageId: text("message_id"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_invitations_token_uq").on(table.tokenId),
    index("survey_invitations_survey_idx").on(table.surveyId),
    index("survey_invitations_status_idx").on(table.status),
    index("survey_invitations_dispatch_idx").on(table.status, table.expiresAt),
    index("survey_invitations_reminder_idx").on(table.status, table.sentAt, table.reminderSentAt),
    // Task #871 — raske aggregat-spørringer per produkt/SKU.
    index("survey_invitations_product_idx").on(table.productId),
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

export const surveyQuestionType = z.enum(["star", "nps", "single_choice", "multi_choice", "free_text"]);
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
  // Valgfri kampanje-metadata. Brukes av submit-handleren til å velge
  // kampanje-spesifikke e-post-templates uten å koble selve graf-strukturen.
  meta: z.object({
    campaign: z.string().max(80).optional(),
  }).partial().optional(),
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

// =====================================================================
// Tilbake-komme-flyt: åpne tilbud + UGC + intervju + admin-kø
// =====================================================================
//
// Når en kunde svarer på en undersøkelse og treffer en action-node med
// `actionPayload.openOffer = "image" | "video" | "interview"`, lager vi
// en åpen tilbuds-rad ("survey_open_offers") + en HMAC-signert
// resume-token som lar kunden komme tilbake senere og enten:
//   - laste opp UGC (bilde 300 kr / video 500 kr → "survey_ugc_submissions")
//   - melde interesse for intervju                ("survey_interview_intents")
// Hvert UGC- / intervju-objekt går inn i `survey_approval_queue` og må
// godkjennes av admin (3-checkbox-checklist) før gavekortet utstedes.

export const SURVEY_OPEN_OFFER_TYPES = ["image", "video", "interview"] as const;
export type SurveyOpenOfferType = typeof SURVEY_OPEN_OFFER_TYPES[number];

export const SURVEY_OPEN_OFFER_STATUSES = [
  "open",       // ikke benyttet enda
  "submitted",  // kunden har levert UGC / intervju-intent
  "expired",    // 30 dager passert uten innsending
  "cancelled",  // admin / kunde avslo manuelt
] as const;
export type SurveyOpenOfferStatus = typeof SURVEY_OPEN_OFFER_STATUSES[number];

export const surveyOpenOffers = pgTable(
  "survey_open_offers",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    responseId: varchar("response_id").notNull(),
    surveyId: varchar("survey_id").notNull(),
    versionId: varchar("version_id").notNull(),
    frontId: varchar("front_id").notNull(),
    invitationId: varchar("invitation_id"),
    customerId: varchar("customer_id"),
    customerEmail: text("customer_email"),
    customerPhone: text("customer_phone"),
    offerType: text("offer_type").notNull(),  // image | video | interview
    rewardOre: integer("reward_ore").notNull().default(0),
    status: text("status").notNull().default("open"),
    tokenId: varchar("token_id").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    submittedAt: timestamp("submitted_at"),
    cancelledAt: timestamp("cancelled_at"),
    remindersSent: jsonb("reminders_sent").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_open_offers_token_uq").on(table.tokenId),
    index("survey_open_offers_status_idx").on(table.status, table.expiresAt),
    index("survey_open_offers_customer_idx").on(table.customerId),
    index("survey_open_offers_email_idx").on(table.customerEmail),
    index("survey_open_offers_response_idx").on(table.responseId),
  ],
);
export const insertSurveyOpenOfferSchema = createInsertSchema(surveyOpenOffers).omit({
  id: true,
  createdAt: true,
});
export type InsertSurveyOpenOffer = z.infer<typeof insertSurveyOpenOfferSchema>;
export type SurveyOpenOffer = typeof surveyOpenOffers.$inferSelect;

// ---------------------------------------------------------------------
// UGC-innsendinger (bilde / video). Én rad per opplastet fil.
// ---------------------------------------------------------------------
export const surveyUgcSubmissions = pgTable(
  "survey_ugc_submissions",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    offerId: varchar("offer_id").notNull(),
    kind: text("kind").notNull(),             // image | video
    objectPath: text("object_path").notNull(), // /objects/.private/...
    mimeType: text("mime_type"),
    fileSizeBytes: integer("file_size_bytes"),
    consentText: boolean("consent_text").notNull().default(false),
    aiPrescreenScore: integer("ai_prescreen_score"),
    aiPrescreenLabel: text("ai_prescreen_label"),
    aiPrescreenNotes: jsonb("ai_prescreen_notes"),
    moderationStatus: text("moderation_status").notNull().default("pending"), // pending|approved|rejected
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("survey_ugc_submissions_offer_idx").on(table.offerId),
    index("survey_ugc_submissions_moderation_idx").on(table.moderationStatus),
  ],
);

export const SURVEY_REJECTION_REASONS = [
  "kvalitet_for_lav",
  "ikke_representerbart",
  "ikke_relevant",
  "samtykke_uklart",
  "duplikat",
  "annet",
] as const;
export type SurveyRejectionReason = typeof SURVEY_REJECTION_REASONS[number];

export const REJECTION_REASON_LABELS: Record<SurveyRejectionReason, string> = {
  kvalitet_for_lav: "Kvalitet for lav (lys/skarphet/lyd)",
  ikke_representerbart: "Ikke representerbart for offentlig bruk",
  ikke_relevant: "Ikke relevant for tema",
  samtykke_uklart: "Samtykke uklart eller manglende",
  duplikat: "Duplikat eller tidligere mottatt",
  annet: "Annet (se kommentar)",
};

// Task #858 — lukkings-årsaker for support_followup-køen. Brukes når
// kundeservice har fulgt opp et negativt svar og markerer raden som løst.
// Status settes til "approved" (= loop lukket) og denne årsaken lagres i
// `rejectionReason`-feltet (som er fritt tekst-felt) sammen med valgfri
// kommentar.
export const SUPPORT_FOLLOWUP_RESOLUTION_REASONS = [
  "issue_resolved",
  "customer_responded",
  "no_response_needed",
  "escalated_externally",
  "duplicate",
  "other",
] as const;
export type SupportFollowupResolutionReason =
  typeof SUPPORT_FOLLOWUP_RESOLUTION_REASONS[number];

export const SUPPORT_FOLLOWUP_RESOLUTION_LABELS: Record<
  SupportFollowupResolutionReason,
  string
> = {
  issue_resolved: "Saken løst — kunden er ivaretatt",
  customer_responded: "Kunden har svart / avklart selv",
  no_response_needed: "Ingen oppfølging nødvendig",
  escalated_externally: "Eskalert til 3.-part (logistikk, leverandør o.l.)",
  duplicate: "Duplikat — håndtert i annen kanal",
  other: "Annet (se kommentar)",
};
export const insertSurveyUgcSubmissionSchema = createInsertSchema(surveyUgcSubmissions).omit({
  id: true,
  createdAt: true,
  aiPrescreenScore: true,
  aiPrescreenLabel: true,
  aiPrescreenNotes: true,
  moderationStatus: true,
});

// Server-side begrensninger for UGC-opplastinger. Disse må håndheves i
// submit-endepunktet — vi kan ikke stole på frontend-rapportert mime/size.
export const UGC_LIMITS = {
  image: {
    maxBytes: 15 * 1024 * 1024,
    allowedMimes: ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const,
  },
  video: {
    maxBytes: 200 * 1024 * 1024,
    allowedMimes: ["video/mp4", "video/quicktime", "video/webm"] as const,
  },
} as const;
export type InsertSurveyUgcSubmission = z.infer<typeof insertSurveyUgcSubmissionSchema>;
export type SurveyUgcSubmission = typeof surveyUgcSubmissions.$inferSelect;

// ---------------------------------------------------------------------
// Intervju-intents (kunden har sagt ja til intervju via tilbuds-flyten).
// ---------------------------------------------------------------------
export const SURVEY_INTERVIEW_STATUSES = [
  "new",
  "contacted",
  "scheduled",
  "completed",
  "declined",
] as const;
export type SurveyInterviewStatus = typeof SURVEY_INTERVIEW_STATUSES[number];

export const surveyInterviewIntents = pgTable(
  "survey_interview_intents",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    offerId: varchar("offer_id").notNull(),
    preferredChannel: text("preferred_channel"), // phone | video | inperson
    availability: text("availability"),
    notes: text("notes"),
    status: text("status").notNull().default("new"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("survey_interview_intents_offer_idx").on(table.offerId),
    index("survey_interview_intents_status_idx").on(table.status),
  ],
);
export const insertSurveyInterviewIntentSchema = createInsertSchema(surveyInterviewIntents).omit({
  id: true,
  createdAt: true,
});
export type InsertSurveyInterviewIntent = z.infer<typeof insertSurveyInterviewIntentSchema>;
export type SurveyInterviewIntent = typeof surveyInterviewIntents.$inferSelect;

// ---------------------------------------------------------------------
// Admin-godkjennings-kø.
// `kind` peker på hva som skal godkjennes (ugc-innsending eller
// intervju-intent), og `subjectId` er id-en til den raden.
// `checks` lagrer de tre admin-haker som må alle være true før
// approve-knappen kan trykkes.
// ---------------------------------------------------------------------
export const SURVEY_APPROVAL_KINDS = ["ugc", "interview", "support_followup"] as const;
export type SurveyApprovalKind = typeof SURVEY_APPROVAL_KINDS[number];

export const SURVEY_APPROVAL_STATUSES = [
  "pending",   // venter på admin
  "approved",  // godkjent → gavekort utstedt (for ugc) eller status oppdatert
  "rejected",
] as const;
export type SurveyApprovalStatus = typeof SURVEY_APPROVAL_STATUSES[number];

export const surveyApprovalQueue = pgTable(
  "survey_approval_queue",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    offerId: varchar("offer_id"),         // null for support_followup (no UGC offer)
    frontId: varchar("front_id").notNull(),
    kind: text("kind").notNull(),         // ugc | interview | support_followup
    subjectId: varchar("subject_id").notNull(),
    status: text("status").notNull().default("pending"),
    checkQuality: boolean("check_quality").notNull().default(false),
    checkRepresentable: boolean("check_representable").notNull().default(false),
    checkRelevant: boolean("check_relevant").notNull().default(false),
    rejectionReason: text("rejection_reason"),
    issuedGiftCardId: varchar("issued_gift_card_id"),
    slaDueAt: timestamp("sla_due_at").notNull(),
    decidedAt: timestamp("decided_at"),
    decidedBy: varchar("decided_by"),
    acknowledgedAt: timestamp("acknowledged_at"),
    acknowledgedBy: varchar("acknowledged_by"),
    acknowledgedByName: text("acknowledged_by_name"),
    // Task #1388 — SLA-mail-engagement-spor. Når support-teamet får
    // SLA-brudd-mailen (kind=support_followup) speiler Resend-webhooken
    // (open/click) tilbake hit slik at admin-køen viser hvem som åpnet
    // og hvem som faktisk trykket på CTA-en. `assignee` settes ved
    // første klikk (deep-linken bringer mottakeren til Godkjennings-køen
    // og betyr i praksis at vedkommende har tatt saken).
    firstOpenedAt: timestamp("first_opened_at"),
    firstOpenedBy: text("first_opened_by"),
    firstClickedAt: timestamp("first_clicked_at"),
    firstClickedBy: text("first_clicked_by"),
    assignee: text("assignee"),
    // Settes av eskalerings-jobben når ingen klikket innen X timer og
    // re-send + SMS-fallback ble fyrt. NULL = ikke eskalert ennå.
    escalatedAt: timestamp("escalated_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_approval_queue_subject_uq").on(table.kind, table.subjectId),
    index("survey_approval_queue_status_idx").on(table.status, table.slaDueAt),
    index("survey_approval_queue_front_idx").on(table.frontId),
  ],
);
export const insertSurveyApprovalQueueSchema = createInsertSchema(surveyApprovalQueue).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  decidedAt: true,
  issuedGiftCardId: true,
});
export type InsertSurveyApprovalQueueRow = z.infer<typeof insertSurveyApprovalQueueSchema>;
export type SurveyApprovalQueueRow = typeof surveyApprovalQueue.$inferSelect;

// ---------------------------------------------------------------------
// Aktivitets-logg for godkjennings-kø-en (hvem gjorde hva, når).
// ---------------------------------------------------------------------
export const surveyApprovalAudit = pgTable(
  "survey_approval_audit",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    queueId: varchar("queue_id").notNull(),
    actorId: varchar("actor_id"),
    actorName: text("actor_name"),
    action: text("action").notNull(),  // check | uncheck | approve | reject | reopen
    details: jsonb("details").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("survey_approval_audit_queue_idx").on(table.queueId, table.createdAt),
  ],
);
export const insertSurveyApprovalAuditSchema = createInsertSchema(surveyApprovalAudit).omit({
  id: true,
  createdAt: true,
});
export type InsertSurveyApprovalAudit = z.infer<typeof insertSurveyApprovalAuditSchema>;
export type SurveyApprovalAudit = typeof surveyApprovalAudit.$inferSelect;

// =====================================================================
// Task #845 — Spørsmåls-bibliotek per produkt-kategori.
//
// Bygger et delt bibliotek av spørsmål som AI-assistenten og admin kan
// hente forslag fra når de bygger en undersøkelse for en gitt
// produkt-kategori (f.eks. «royal_tan», «alpha_man», «royal_burner»,
// «vita_woman», «virena», «jerngryter»).
// `category` er en fri tekst-nøkkel (slug-format) — innholdet styres av
// seed-skriptet som kjører ved oppstart for fronter som har aktivert
// `survey_builder`.
//
// `questionType` følger samme enum som node-grafen.
// `weight` (0-100) styrer rekkefølgen — høyest først.
// =====================================================================
export const surveyQuestionLibrary = pgTable(
  "survey_question_library",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    frontId: varchar("front_id"), // null = global, ellers per front
    category: text("category").notNull(),
    questionType: text("question_type").notNull(), // star|single_choice|multi_choice|free_text
    questionText: text("question_text").notNull(),
    questionOptions: jsonb("question_options").notNull().default(sql`'[]'::jsonb`),
    tags: text("tags").array().default(sql`'{}'::text[]`),
    weight: integer("weight").notNull().default(50),
    locale: text("locale").notNull().default("nb-NO"),
    sourceKey: text("source_key"), // idempotens-nøkkel for seed
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_question_library_source_uq").on(table.sourceKey),
    index("survey_question_library_category_idx").on(table.category),
    index("survey_question_library_front_idx").on(table.frontId),
  ],
);
export const insertSurveyQuestionLibrarySchema = createInsertSchema(surveyQuestionLibrary).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSurveyQuestionLibrary = z.infer<typeof insertSurveyQuestionLibrarySchema>;
export type SurveyQuestionLibraryRow = typeof surveyQuestionLibrary.$inferSelect;

// =====================================================================
// Task #875 — Lest- og oppfølgings-status på fritekst-kommentarer.
//
// Status på en fritekst-kommentar (ett av "lest" / "oppfolging") deles
// på tvers av redaktører og overlever oppdatering. `responseId` er
// en stabil kommentar-ID brukt av Undersøkelser-mockupen (f.eks.
// "c-2026-w18-vp-1"), eller en ekte survey_responses.id når UI-en
// flyttes over på faktiske data. `frontId` brukes for tilgangs-
// kontroll: ikke-superadmins kan kun lese/skrive flagg for sin egen
// front.
// =====================================================================
export const SURVEY_RESPONSE_FLAG_STATUSES = ["lest", "oppfolging"] as const;
export type SurveyResponseFlagStatus = typeof SURVEY_RESPONSE_FLAG_STATUSES[number];

export const surveyResponseFlags = pgTable(
  "survey_response_flags",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    responseId: varchar("response_id").notNull(),
    frontId: varchar("front_id").notNull(),
    status: text("status").notNull(), // lest | oppfolging
    actorId: varchar("actor_id"),
    actorName: text("actor_name"),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("survey_response_flags_response_uq").on(table.responseId),
    index("survey_response_flags_front_idx").on(table.frontId),
    index("survey_response_flags_status_idx").on(table.status),
  ],
);
export const insertSurveyResponseFlagSchema = createInsertSchema(surveyResponseFlags).omit({
  id: true,
  updatedAt: true,
});
export type InsertSurveyResponseFlag = z.infer<typeof insertSurveyResponseFlagSchema>;
export type SurveyResponseFlag = typeof surveyResponseFlags.$inferSelect;

// Audit-logg — samme mønster som survey_approval_audit. Action er
// "set" (status satt/endret) eller "clear" (toggle-av).
export const surveyResponseFlagAudit = pgTable(
  "survey_response_flag_audit",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    responseId: varchar("response_id").notNull(),
    frontId: varchar("front_id").notNull(),
    actorId: varchar("actor_id"),
    actorName: text("actor_name"),
    action: text("action").notNull(), // set | clear
    status: text("status"),           // hvilken status som ble satt (null ved clear)
    previousStatus: text("previous_status"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("survey_response_flag_audit_response_idx").on(table.responseId, table.createdAt),
  ],
);
export type SurveyResponseFlagAudit = typeof surveyResponseFlagAudit.$inferSelect;

// =====================================================================
// Task #867 — Audit-trail for endringer i `surveys.config.subjectVariants`.
//
// Hver gang en eier lagrer nye varianter (vekter, emnefelt, enabled/key)
// via PUT /api/admin/surveys/:id/subject-variants skriver vi en rad her
// med før-/etter-snapshot og en kompakt diff slik at admin kan forklare
// endringer i åpne-rate over tid og koble dem til sentiment-trend-grafen.
// =====================================================================
export const surveySubjectVariantAudit = pgTable(
  "survey_subject_variant_audit",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    surveyId: varchar("survey_id").notNull(),
    frontId: varchar("front_id").notNull(),
    actorId: varchar("actor_id"),
    actorName: text("actor_name"),
    beforeJson: jsonb("before_json").notNull().default(sql`'[]'::jsonb`),
    afterJson: jsonb("after_json").notNull().default(sql`'[]'::jsonb`),
    diffJson: jsonb("diff_json").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("survey_subject_variant_audit_survey_idx").on(table.surveyId, table.createdAt),
  ],
);
export type SurveySubjectVariantAudit = typeof surveySubjectVariantAudit.$inferSelect;

// ---------------------------------------------------------------------
// Task #997 / #2381 — Atomic idempotency-claim for /reply.
// (queue_id, idempotency_key) er PRIMARY KEY slik at to konkurrente
// INSERTs aldri kan begge lykkes — vinneren får RETURNING-raden, taperen
// blir deduplisert. Tabellen opprettes idempotent av `ensureSurveyOfferTables`,
// men er definert her i Drizzle-skjemaet slik at `drizzle-kit push` ikke
// dropper den.
// ---------------------------------------------------------------------
export const surveyReplyIdempotency = pgTable(
  "survey_reply_idempotency",
  {
    queueId: varchar("queue_id").notNull(),
    idempotencyKey: varchar("idempotency_key").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.queueId, table.idempotencyKey], name: "survey_reply_idempotency_pkey" }),
    index("survey_reply_idempotency_queue_time_idx").on(table.queueId, table.createdAt),
  ],
);
export type SurveyReplyIdempotency = typeof surveyReplyIdempotency.$inferSelect;
