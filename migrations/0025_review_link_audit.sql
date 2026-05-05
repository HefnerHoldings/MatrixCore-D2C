-- Task #1067 — Audit-spor for manuell produkt-tilknytning på reviews.
--
-- Tillegg på `product_reviews`: hvem (admin user id) og når siste
-- manuelle tilknytning skjedde. Vises som "Lenket av X den Y" i
-- admin-Reviews-fanen og brukes til å knytte rader til en moderator
-- ved trust-/rating-disputter.
ALTER TABLE "product_reviews" ADD COLUMN IF NOT EXISTS "product_link_reviewed_by" varchar;
ALTER TABLE "product_reviews" ADD COLUMN IF NOT EXISTS "product_link_reviewed_at" timestamp;

-- Per-handling historikk så hver enkelt link/unlink kan gjenfinnes
-- (forrige slug, ny slug, aktør, tid). Holdes adskilt fra `audit_logs`
-- for billig per-review-oppslag uten JSON-graving.
CREATE TABLE IF NOT EXISTS "product_review_link_audits" (
  "id" varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  "review_id" varchar NOT NULL,
  "actor_id" varchar NOT NULL,
  "previous_slug" text,
  "new_slug" text,
  "created_at" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "product_review_link_audits_review_idx" ON "product_review_link_audits" ("review_id");
CREATE INDEX IF NOT EXISTS "product_review_link_audits_actor_idx" ON "product_review_link_audits" ("actor_id");
CREATE INDEX IF NOT EXISTS "product_review_link_audits_created_at_idx" ON "product_review_link_audits" ("created_at");
