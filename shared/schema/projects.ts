// Task #2965 — Prosjekter & Oppgaver fundament.
//
// Hierarki: personlig oppgave (eier-bruker) ELLER prosjekt-oppgave
// (knyttet til et prosjekt med medlemmer). Alt scopes per tenant.
//
// Schema er ferdig nok til at påfølgende tasks (team-prosjekter, PM-
// agent, kanban/matrix/gantt-renderere) ikke trenger å endre kjerne-
// tabeller. Status/priority/kind/source_kind er tekst-kolonner med
// eksporterte const-arrays for validering — vi unngår pg enums slik at
// vi kan utvide uten migrasjon.
//
// `tasks` har INGEN `updated_at` (mirror orders #2381) — bruk
// `status_changed_at` der det trengs. Snapshot-tilstand bor i egne
// tabeller (task_agent_runs, task_comments, task_attachments).
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  timestamp,
  boolean,
  integer,
  index,
  jsonb,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// =====================================================================
// Enum-lignende const-arrays (lagres som TEXT for billig fremtidig
// utvidelse uten DB-migrasjon — validering skjer i Zod/route-laget).
// =====================================================================
export const PROJECT_STATUSES = ["active", "on_hold", "done", "archived"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

// `editor` beholdes som synonym for `contributor` for bakover-kompat
// med rader skrevet av fundament-tasken (#2965). Begge gir samme rett.
export const PROJECT_MEMBER_ROLES = ["owner", "contributor", "editor", "viewer"] as const;
export type ProjectMemberRole = (typeof PROJECT_MEMBER_ROLES)[number];

export const PROJECT_MEMBER_WRITE_ROLES: ReadonlyArray<ProjectMemberRole> = [
  "owner",
  "contributor",
  "editor",
];

export const TASK_STATUSES = ["todo", "in_progress", "blocked", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// Oppgave-kind: personlig (privat To-Do), team (i et prosjekt), eller
// agent_run (autogenerert av PM-agenten). Task #2967 utvider med
// kategori-kinds som speiler tverr-funksjonelle teamer.
export const TASK_KINDS = [
  "personal",
  "team",
  "agent_run",
  "agent",
  "support",
  "ops",
  "marketing",
  "fraud",
] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

// Hvor kom oppgaven fra? `manual` er default. Resten brukes av
// auto-ingestion-pipelinen (#2967). Spesifikke under-kinds
// (sla_breach, action_required, trending) lagres i source_meta.
export const TASK_SOURCE_KINDS = [
  "manual",
  "helpdesk",
  "helpdesk_sla_breach",
  "email",
  "email_action_required",
  "low_stock",
  "connector_health",
  "fraud",
  "fraud_alert",
  "autopilot",
  "autopilot_review",
  "trending_product",
  "agent",
  "pm_agent_error",
  "meeting_notes",
  "calendar",
  "review",
] as const;
export type TaskSourceKind = (typeof TASK_SOURCE_KINDS)[number];

export const TASK_DEPENDENCY_TYPES = ["blocks", "relates_to", "duplicates"] as const;
export type TaskDependencyType = (typeof TASK_DEPENDENCY_TYPES)[number];

export const TASK_AGENT_RUN_STATUSES = [
  "pending",
  "running",
  "succeeded",
  "failed",
  "cancelled",
] as const;
export type TaskAgentRunStatus = (typeof TASK_AGENT_RUN_STATUSES)[number];

// =====================================================================
// projects — én prosjekt-konteiner under en tenant.
// =====================================================================
export const projects = pgTable(
  "projects",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    organizationId: varchar("organization_id"),
    brandId: varchar("brand_id"),
    frontId: varchar("front_id"),
    slug: text("slug"),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("active"),
    color: text("color"),
    icon: text("icon"),
    ownerUserId: varchar("owner_user_id").notNull(),
    // Når prosjektet er ferdig/arkivert.
    archivedAt: timestamp("archived_at"),
    settings: jsonb("settings").default(sql`'{}'::jsonb`),
    // Task #2967 — Budsjett pr prosjekt. Når runneren oppdager at brukt
    // kost/minutter krysser 80 % av budsjettet sendes advarsel; ved 100 %
    // blokkeres nye agent-kjøringer. NULL = ubegrenset (default).
    budgetOre: integer("budget_ore"),
    budgetMinutes: integer("budget_minutes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [
    index("projects_tenant_idx").on(t.tenantId),
    index("projects_tenant_status_idx").on(t.tenantId, t.status),
    index("projects_owner_idx").on(t.ownerUserId),
  ],
);

export const insertProjectSchema = createInsertSchema(projects).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  archivedAt: true,
});
export type InsertProject = z.infer<typeof insertProjectSchema>;
export type Project = typeof projects.$inferSelect;

// =====================================================================
// project_members — brukere som har tilgang til et prosjekt.
// =====================================================================
export const projectMembers = pgTable(
  "project_members",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    projectId: varchar("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    userId: varchar("user_id").notNull(),
    role: text("role").notNull().default("editor"),
    addedAt: timestamp("added_at").defaultNow().notNull(),
    addedByUserId: varchar("added_by_user_id"),
  },
  (t) => [
    uniqueIndex("project_members_project_user_uq").on(t.projectId, t.userId),
    index("project_members_user_idx").on(t.userId),
  ],
);

export const insertProjectMemberSchema = createInsertSchema(projectMembers).omit({
  id: true,
  addedAt: true,
});
export type InsertProjectMember = z.infer<typeof insertProjectMemberSchema>;
export type ProjectMember = typeof projectMembers.$inferSelect;

// =====================================================================
// project_buckets — kanban-kolonner / faser i et prosjekt (datalag for
// kommende kanban-renderer). Bruk: tom liste = ingen kanban enda.
// =====================================================================
export const projectBuckets = pgTable(
  "project_buckets",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    projectId: varchar("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color"),
    position: integer("position").notNull().default(0),
    isDoneBucket: boolean("is_done_bucket").notNull().default(false),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("project_buckets_project_idx").on(t.projectId),
    index("project_buckets_project_pos_idx").on(t.projectId, t.position),
  ],
);

export const insertProjectBucketSchema = createInsertSchema(projectBuckets).omit({
  id: true,
  createdAt: true,
});
export type InsertProjectBucket = z.infer<typeof insertProjectBucketSchema>;
export type ProjectBucket = typeof projectBuckets.$inferSelect;

// =====================================================================
// tasks — oppgave. Personlig (project_id NULL) eller prosjekt-oppgave.
// INGEN updated_at — bruk status_changed_at.
// =====================================================================
export const tasks = pgTable(
  "tasks",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    organizationId: varchar("organization_id"),
    brandId: varchar("brand_id"),
    frontId: varchar("front_id"),
    projectId: varchar("project_id").references(() => projects.id, { onDelete: "cascade" }),
    bucketId: varchar("bucket_id").references(() => projectBuckets.id, { onDelete: "set null" }),
    parentTaskId: varchar("parent_task_id"),
    title: text("title").notNull(),
    description: text("description"),
    kind: text("kind").notNull().default("personal"),
    status: text("status").notNull().default("todo"),
    sourceKind: text("source_kind").notNull().default("manual"),
    // Eisenhower-akser: urgent × important.
    priorityUrgent: boolean("priority_urgent").notNull().default(false),
    priorityImportant: boolean("priority_important").notNull().default(false),
    // Ordering / sorter-vekt innen samme bucket eller "Mine oppgaver"-
    // seksjon. Lavere = høyere opp.
    sortOrder: integer("sort_order").notNull().default(0),
    ownerUserId: varchar("owner_user_id").notNull(),
    assigneeUserId: varchar("assignee_user_id"),
    dueAt: timestamp("due_at"),
    startAt: timestamp("start_at"),
    completedAt: timestamp("completed_at"),
    // Kost-estimat / faktisk kost for agent-runs (ØRE per konvensjon).
    estimatedCostOre: integer("estimated_cost_ore"),
    actualCostOre: integer("actual_cost_ore"),
    // Task #2966 — manuelt tids-estimat (minutter) brukt av Gantt/
    // tidslinjen for å beregne critical path og milepæl-progresjon.
    estimatedMinutes: integer("estimated_minutes"),
    actualMinutes: integer("actual_minutes"),
    // Markering som "milepæl" — vises som diamant i Gantt, ignoreres i
    // critical-path-vekt (varighet 0).
    isMilestone: boolean("is_milestone").notNull().default(false),
    // Recurring-regel (RRULE-light). JSON-form:
    //   { freq: 'daily'|'weekly'|'monthly', interval?: number,
    //     byWeekday?: number[] (0-6, mandag-søndag),
    //     until?: ISO-string, lastMaterializedAt?: ISO-string }
    // Tom = ikke-recurring. Scheduler-jobben `processProjectTaskRecurring`
    // materialiserer neste instans og bumper `lastMaterializedAt`.
    recurringRule: jsonb("recurring_rule"),
    // Fritekst-felt for ingestion-metadata (helpdesk-ticket-id, lager-
    // SKU, autopilot-trigger-id osv).
    sourceRef: text("source_ref"),
    sourceMeta: jsonb("source_meta").default(sql`'{}'::jsonb`),
    labels: text("labels").array().notNull().default(sql`ARRAY[]::text[]`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    // Mirror orders (#2381): ingen `updated_at`. Bruk denne ved status-bytte.
    statusChangedAt: timestamp("status_changed_at").defaultNow().notNull(),
    createdByUserId: varchar("created_by_user_id"),
  },
  (t) => [
    index("tasks_tenant_idx").on(t.tenantId),
    index("tasks_tenant_owner_status_idx").on(t.tenantId, t.ownerUserId, t.status),
    index("tasks_tenant_assignee_status_idx").on(t.tenantId, t.assigneeUserId, t.status),
    index("tasks_project_idx").on(t.projectId),
    index("tasks_project_status_idx").on(t.projectId, t.status),
    index("tasks_due_idx").on(t.dueAt),
    index("tasks_tenant_kind_status_idx").on(t.tenantId, t.kind, t.status),
  ],
);

export const RECURRING_FREQS = ["daily", "weekly", "monthly"] as const;
export type RecurringFreq = (typeof RECURRING_FREQS)[number];

export const recurringRuleSchema = z.object({
  freq: z.enum(RECURRING_FREQS),
  interval: z.number().int().min(1).max(365).optional(),
  byWeekday: z.array(z.number().int().min(0).max(6)).optional(),
  until: z.string().datetime().optional(),
  lastMaterializedAt: z.string().datetime().optional(),
});
export type RecurringRule = z.infer<typeof recurringRuleSchema>;

export const insertTaskSchema = createInsertSchema(tasks).omit({
  id: true,
  createdAt: true,
  statusChangedAt: true,
  completedAt: true,
});
export type InsertTask = z.infer<typeof insertTaskSchema>;
export type Task = typeof tasks.$inferSelect;

// =====================================================================
// task_dependencies — relasjoner mellom oppgaver.
// =====================================================================
export const taskDependencies = pgTable(
  "task_dependencies",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    fromTaskId: varchar("from_task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    toTaskId: varchar("to_task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    type: text("type").notNull().default("blocks"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    createdByUserId: varchar("created_by_user_id"),
  },
  (t) => [
    uniqueIndex("task_dependencies_pair_uq").on(t.fromTaskId, t.toTaskId, t.type),
    index("task_dependencies_to_idx").on(t.toTaskId),
  ],
);

export const insertTaskDependencySchema = createInsertSchema(taskDependencies).omit({
  id: true,
  createdAt: true,
});
export type InsertTaskDependency = z.infer<typeof insertTaskDependencySchema>;
export type TaskDependency = typeof taskDependencies.$inferSelect;

// =====================================================================
// task_comments — kommentar-tråd på en oppgave.
// =====================================================================
export const taskComments = pgTable(
  "task_comments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    taskId: varchar("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    authorUserId: varchar("author_user_id").notNull(),
    body: text("body").notNull(),
    bodyHtml: text("body_html"),
    mentions: text("mentions").array().notNull().default(sql`ARRAY[]::text[]`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    editedAt: timestamp("edited_at"),
  },
  (t) => [
    index("task_comments_task_idx").on(t.taskId),
    index("task_comments_task_created_idx").on(t.taskId, t.createdAt),
  ],
);

export const insertTaskCommentSchema = createInsertSchema(taskComments).omit({
  id: true,
  createdAt: true,
  editedAt: true,
});
export type InsertTaskComment = z.infer<typeof insertTaskCommentSchema>;
export type TaskComment = typeof taskComments.$inferSelect;

// =====================================================================
// task_attachments — vedlegg (filer/URL-er) på oppgaver.
// =====================================================================
export const taskAttachments = pgTable(
  "task_attachments",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    taskId: varchar("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    uploadedByUserId: varchar("uploaded_by_user_id").notNull(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("task_attachments_task_idx").on(t.taskId)],
);

export const insertTaskAttachmentSchema = createInsertSchema(taskAttachments).omit({
  id: true,
  createdAt: true,
});
export type InsertTaskAttachment = z.infer<typeof insertTaskAttachmentSchema>;
export type TaskAttachment = typeof taskAttachments.$inferSelect;

// =====================================================================
// task_checklist_items — sjekkliste-elementer på en oppgave.
// =====================================================================
export const taskChecklistItems = pgTable(
  "task_checklist_items",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    taskId: varchar("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    done: boolean("done").notNull().default(false),
    position: integer("position").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
  },
  (t) => [
    index("task_checklist_items_task_idx").on(t.taskId),
    index("task_checklist_items_task_pos_idx").on(t.taskId, t.position),
  ],
);

export const insertTaskChecklistItemSchema = createInsertSchema(taskChecklistItems).omit({
  id: true,
  createdAt: true,
  completedAt: true,
});
export type InsertTaskChecklistItem = z.infer<typeof insertTaskChecklistItemSchema>;
export type TaskChecklistItem = typeof taskChecklistItems.$inferSelect;

// =====================================================================
// agent_capabilities — registry over hva PM-agenten kan gjøre. Lese-
// fundament for kommende auto-ingestion-task.
// =====================================================================
export const agentCapabilities = pgTable(
  "agent_capabilities",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id"),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    // F.eks. "helpdesk", "inventory", "fraud", "autopilot".
    category: text("category").notNull().default("general"),
    inputSchema: jsonb("input_schema").default(sql`'{}'::jsonb`),
    outputSchema: jsonb("output_schema").default(sql`'{}'::jsonb`),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("agent_capabilities_tenant_slug_uq").on(t.tenantId, t.slug),
    index("agent_capabilities_category_idx").on(t.category),
  ],
);

export const insertAgentCapabilitySchema = createInsertSchema(agentCapabilities).omit({
  id: true,
  createdAt: true,
});
export type InsertAgentCapability = z.infer<typeof insertAgentCapabilitySchema>;
export type AgentCapability = typeof agentCapabilities.$inferSelect;

// =====================================================================
// task_agent_runs — én kjøring av PM-agenten knyttet til en oppgave.
// =====================================================================
export const taskAgentRuns = pgTable(
  "task_agent_runs",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    taskId: varchar("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    capabilityId: varchar("capability_id").references(() => agentCapabilities.id, { onDelete: "set null" }),
    capabilitySlug: text("capability_slug"),
    status: text("status").notNull().default("pending"),
    triggeredByUserId: varchar("triggered_by_user_id"),
    input: jsonb("input").default(sql`'{}'::jsonb`),
    output: jsonb("output").default(sql`'{}'::jsonb`),
    errorMessage: text("error_message"),
    costOre: integer("cost_ore"),
    tokensInput: integer("tokens_input"),
    tokensOutput: integer("tokens_output"),
    // Task #2967 — Idempotens-nøkkel for runner. Samme (task_id +
    // capability_slug + idempotency_key) skal aldri kjøre to ganger;
    // ny call returnerer eksisterende rad i stedet for å lage en ny.
    idempotencyKey: text("idempotency_key"),
    durationMs: integer("duration_ms"),
    startedAt: timestamp("started_at"),
    finishedAt: timestamp("finished_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("task_agent_runs_task_idx").on(t.taskId),
    index("task_agent_runs_status_idx").on(t.status),
    uniqueIndex("task_agent_runs_idem_uq").on(t.taskId, t.capabilitySlug, t.idempotencyKey),
  ],
);

export const insertTaskAgentRunSchema = createInsertSchema(taskAgentRuns).omit({
  id: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
});
export type InsertTaskAgentRun = z.infer<typeof insertTaskAgentRunSchema>;
export type TaskAgentRun = typeof taskAgentRuns.$inferSelect;

// =====================================================================
// Task #2972 — project_saved_views
//
// Lagrer en navngitt filter-kombinasjon per (tenant, user, project) for
// prosjekt-oppgavevisningene (Liste / Kanban / Matrix / Tidslinje).
// Filtre er fritt JSON-objekt for å unngå migrasjoner når vi utvider
// med nye filter-typer; Zod-skjemaet under definerer den kjente formen.
// =====================================================================
export const PROJECT_SAVED_VIEW_SCOPES = ["user", "project"] as const;
export type ProjectSavedViewScope = (typeof PROJECT_SAVED_VIEW_SCOPES)[number];

export const projectSavedViews = pgTable(
  "project_saved_views",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    tenantId: varchar("tenant_id").notNull(),
    projectId: varchar("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: varchar("user_id").notNull(),
    // 'user' = kun synlig for denne brukeren.
    // 'project' = delt med hele teamet; bare project-owner kan endre/slette.
    scope: text("scope").notNull().default("user"),
    name: text("name").notNull(),
    viewMode: text("view_mode"),
    filters: jsonb("filters").notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    index("project_saved_views_project_user_idx").on(t.projectId, t.userId),
    index("project_saved_views_project_scope_idx").on(t.projectId, t.scope),
    uniqueIndex("project_saved_views_project_user_name_uq").on(
      t.projectId,
      t.userId,
      t.name,
    ),
  ],
);

export const savedViewFiltersSchema = z.object({
  statuses: z.array(z.enum(TASK_STATUSES)).optional(),
  assigneeUserIds: z.array(z.string().min(1)).optional(),
  priority: z.enum(["urgent", "important", "urgent_and_important", "none"]).optional(),
  dueRange: z.enum(["overdue", "today", "this_week", "next_week", "no_due"]).optional(),
});
export type SavedViewFilters = z.infer<typeof savedViewFiltersSchema>;

export const insertProjectSavedViewSchema = createInsertSchema(projectSavedViews).omit({
  id: true,
  createdAt: true,
});
export type InsertProjectSavedView = z.infer<typeof insertProjectSavedViewSchema>;
export type ProjectSavedView = typeof projectSavedViews.$inferSelect;
