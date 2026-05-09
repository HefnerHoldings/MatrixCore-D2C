// Task #1866 — Idempotent boot-tids speil av migrations/0034_subscription_plan_versions.sql.
//
// `npm run db:push` håndterer ikke kolonnerename automatisk og kjører ikke
// SQL-filer i `migrations/`. For dev-DBer som starter på den gamle skjemaen
// kjører vi derfor de samme idempotente DDL-stegene ved oppstart slik at
// koden alltid finner `base_price_ore`, `subscription_plan_versions` og
// `subscriptions.plan_version_id`. Stegene er identiske med 0034 og er
// trygge å re-kjøre mot en DB som allerede er ferdig migrert.

import { sql } from "drizzle-orm";
import { db } from "./db";
import { logger } from "./logger";

export async function ensureSubscriptionPlanVersionSchema(): Promise<void> {
  try {
    // 1. Rename base_price → base_price_ore (kun hvis gammel kolonne finnes).
    await db.execute(sql`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'subscription_plans' AND column_name = 'base_price'
        ) AND NOT EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'subscription_plans' AND column_name = 'base_price_ore'
        ) THEN
          ALTER TABLE subscription_plans RENAME COLUMN base_price TO base_price_ore;
        END IF;
      END$$;
    `);

    // 2. subscription_plan_versions.
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS subscription_plan_versions (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        plan_id varchar NOT NULL REFERENCES subscription_plans(id) ON DELETE CASCADE,
        version_number integer NOT NULL,
        base_price_ore integer NOT NULL,
        phases_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
        loyalty_tiers_snapshot jsonb NOT NULL DEFAULT '[]'::jsonb,
        notes text,
        created_by text,
        created_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await db.execute(sql`CREATE INDEX IF NOT EXISTS subscription_plan_versions_plan_idx ON subscription_plan_versions(plan_id)`);
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS subscription_plan_versions_plan_version_uq
        ON subscription_plan_versions(plan_id, version_number)
    `);

    // 3. subscriptions.plan_version_id + FK + index. FK legges til separat
    // (NOT VALID + idempotent existence-check) for å unngå feilet boot på en
    // delvis migrert DB.
    await db.execute(sql`ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_version_id varchar`);
    await db.execute(sql`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'subscriptions_plan_version_id_fkey'
            AND table_name = 'subscriptions'
        ) THEN
          ALTER TABLE subscriptions
            ADD CONSTRAINT subscriptions_plan_version_id_fkey
            FOREIGN KEY (plan_version_id)
            REFERENCES subscription_plan_versions(id)
            ON DELETE SET NULL;
        END IF;
      END$$;
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS subscriptions_plan_version_idx
      ON subscriptions(plan_version_id)
    `);

    // 4. Backfill v1 for hver plan som mangler en versjon.
    await db.execute(sql`
      INSERT INTO subscription_plan_versions (plan_id, version_number, base_price_ore, phases_snapshot, loyalty_tiers_snapshot, notes)
      SELECT
        p.id,
        1,
        p.base_price_ore,
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'sequence', ph.sequence,
            'kind', ph.kind,
            'cycles', ph.cycles,
            'priceMode', ph.price_mode,
            'value', ph.value,
            'label', ph.label
          ) ORDER BY ph.sequence)
          FROM subscription_plan_phases ph WHERE ph.plan_id = p.id
        ), '[]'::jsonb),
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'sequence', lt.sequence,
            'name', lt.name,
            'thresholdKind', lt.threshold_kind,
            'threshold', lt.threshold,
            'discountMode', lt.discount_mode,
            'value', lt.value
          ) ORDER BY lt.sequence)
          FROM loyalty_tiers lt WHERE lt.plan_id = p.id
        ), '[]'::jsonb),
        'Backfill v1 (Task #1866)'
      FROM subscription_plans p
      WHERE NOT EXISTS (
        SELECT 1 FROM subscription_plan_versions v WHERE v.plan_id = p.id AND v.version_number = 1
      )
    `);

    // 5. Backfill plan_version_id på eksisterende abonnement.
    await db.execute(sql`
      UPDATE subscriptions s
      SET plan_version_id = v.id
      FROM subscription_plan_versions v
      WHERE s.plan_version_id IS NULL
        AND s.plan_id IS NOT NULL
        AND v.plan_id = s.plan_id
        AND v.version_number = 1
    `);
  } catch (err) {
    logger.error("SubscriptionPlanVersions", "Boot-time schema ensure failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
