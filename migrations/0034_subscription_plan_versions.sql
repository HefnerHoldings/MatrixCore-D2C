-- Task #1866 — Plan-versjonering + base_price → base_price_ore.
--
-- Idempotent: kan trygt re-kjøres mot en DB hvor noe allerede er på plass.
-- Speil-implementasjonen i server/seed-subscription-plan-versions.ts kjører
-- den samme logikken i prosessen ved oppstart slik at dev-DBer som ikke
-- kjører migrations får samme tilstand.

-- 1. Rename av subscription_plans.base_price → base_price_ore.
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

-- 2. subscription_plan_versions.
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
);
CREATE INDEX IF NOT EXISTS subscription_plan_versions_plan_idx ON subscription_plan_versions(plan_id);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_plan_versions_plan_version_uq
  ON subscription_plan_versions(plan_id, version_number);

-- 3. subscriptions.plan_version_id + FK + index.
ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS plan_version_id varchar;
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
CREATE INDEX IF NOT EXISTS subscriptions_plan_version_idx
  ON subscriptions(plan_version_id);

-- 4. Backfill: alle planer uten en eksisterende v1 får det.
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
);

-- 5. Backfill subscriptions.plan_version_id = v1 der den ikke er satt.
UPDATE subscriptions s
SET plan_version_id = v.id
FROM subscription_plan_versions v
WHERE s.plan_version_id IS NULL
  AND s.plan_id IS NOT NULL
  AND v.plan_id = s.plan_id
  AND v.version_number = 1;
