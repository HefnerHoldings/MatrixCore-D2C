-- Task #662 — Daglige kvalitets-varsler for novelty/auto-regen.
--
-- Tre nye konfig-felter på `pipeline_settings` slik at redaksjonen kan
-- justere terskler + cooldown uten kode-deploy. Idempotent: ADD COLUMN
-- IF NOT EXISTS slik at det er trygt å kjøre på databaser som allerede
-- har fått feltene via `npm run db:push`.

ALTER TABLE "pipeline_settings" ADD COLUMN IF NOT EXISTS "novelty_red_alert_pct" real DEFAULT 0.30;
--> statement-breakpoint
ALTER TABLE "pipeline_settings" ADD COLUMN IF NOT EXISTS "auto_regen_success_floor" real DEFAULT 0.50;
--> statement-breakpoint
ALTER TABLE "pipeline_settings" ADD COLUMN IF NOT EXISTS "novelty_alert_cooldown_hours" integer DEFAULT 24;
