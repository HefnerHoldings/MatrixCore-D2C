-- Task #2944 — Forhåndsutfyll stilling og team på invitasjoner.
-- Begge nullable; tomme verdier bevarer dagens accept-flyt.
ALTER TABLE "user_invites" ADD COLUMN IF NOT EXISTS "title" text;
ALTER TABLE "user_invites" ADD COLUMN IF NOT EXISTS "team" text;
