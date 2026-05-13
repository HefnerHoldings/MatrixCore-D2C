-- Task #2189 — dual-mode pipelines (AI-først vs Menneske-først).
-- `publish_mode` styrer hvorvidt en pipeline skal publisere automatisk over
-- kvalitets-terskelen (`ai_first`) eller alltid sende til menneske-review
-- (`human_first`, default). Sikres idempotent.

ALTER TABLE "content_pipelines"
  ADD COLUMN IF NOT EXISTS "publish_mode" text NOT NULL DEFAULT 'human_first';

-- Backfill: pipelines med autoPublish=true var i praksis allerede AI-først
-- (publiserte uten manuell review). Synk feltene en gang slik at eksisterende
-- konfig ikke endrer oppførsel.
UPDATE "content_pipelines"
SET "publish_mode" = 'ai_first'
WHERE "auto_publish" = true
  AND "publish_mode" = 'human_first';
