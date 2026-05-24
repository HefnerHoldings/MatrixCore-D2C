// Task #1867 — Dunning state machine for subscription payments.
//
// `subscription_dunning_state` holds én rad pr. abonnement som er i en
// aktiv dunning-flyt (mislykket betaling). Flyten har faste stages:
//   attempt_1 → attempt_2 → attempt_3 → hard_cancel
// `subscription_dunning_notifications` er en idempotens-tabell som hindrer
// at samme varsel sendes to ganger for samme (sub, stage, attempt).
//
// Begge tabellene opprettes idempotent via `SUBSCRIPTION_DUNNING_DDL`
// (samme mønster som `admin_i18n_translations`) — vi bruker IKKE
// db:push for runtime-trygge tabeller.
import { sql } from "drizzle-orm";
import {
  pgTable,
  text,
  varchar,
  integer,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const subscriptionDunningState = pgTable(
  "subscription_dunning_state",
  {
    subscriptionId: varchar("subscription_id").primaryKey(),
    currentStage: text("current_stage").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at"),
    lastAttemptAt: timestamp("last_attempt_at"),
    lastFailureReason: text("last_failure_reason"),
    chargeMethod: text("charge_method"),
    declineCode: text("decline_code"),
    declineType: text("decline_type"),
    enteredAt: timestamp("entered_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("subscription_dunning_state_stage_idx").on(t.currentStage),
    index("subscription_dunning_state_next_attempt_idx").on(t.nextAttemptAt),
  ],
);

export type SubscriptionDunningState = typeof subscriptionDunningState.$inferSelect;
export type InsertSubscriptionDunningState = typeof subscriptionDunningState.$inferInsert;

export const subscriptionDunningNotifications = pgTable(
  "subscription_dunning_notifications",
  {
    subscriptionId: varchar("subscription_id").notNull(),
    stage: text("stage").notNull(),
    attempt: integer("attempt").notNull(),
    sentAt: timestamp("sent_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("subscription_dunning_notif_uq").on(
      t.subscriptionId,
      t.stage,
      t.attempt,
    ),
  ],
);

export type SubscriptionDunningNotification = typeof subscriptionDunningNotifications.$inferSelect;

export const SUBSCRIPTION_DUNNING_DDL = sql`
  CREATE TABLE IF NOT EXISTS subscription_dunning_state (
    subscription_id varchar PRIMARY KEY,
    current_stage text NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamp,
    last_attempt_at timestamp,
    last_failure_reason text,
    charge_method text,
    decline_code text,
    decline_type text,
    entered_at timestamp NOT NULL DEFAULT NOW(),
    updated_at timestamp NOT NULL DEFAULT NOW()
  );
  ALTER TABLE subscription_dunning_state ADD COLUMN IF NOT EXISTS decline_code text;
  ALTER TABLE subscription_dunning_state ADD COLUMN IF NOT EXISTS decline_type text;
  CREATE INDEX IF NOT EXISTS subscription_dunning_state_stage_idx ON subscription_dunning_state(current_stage);
  CREATE INDEX IF NOT EXISTS subscription_dunning_state_next_attempt_idx ON subscription_dunning_state(next_attempt_at);
  CREATE TABLE IF NOT EXISTS subscription_dunning_notifications (
    subscription_id varchar NOT NULL,
    stage text NOT NULL,
    attempt integer NOT NULL,
    sent_at timestamp NOT NULL DEFAULT NOW()
  );
  CREATE UNIQUE INDEX IF NOT EXISTS subscription_dunning_notif_uq
    ON subscription_dunning_notifications(subscription_id, stage, attempt);
`;
