-- Task #2471 — Påminnelse for ubesvarte CSAT-spørreundersøkelser i helpdesk.
ALTER TABLE "helpdesk_ticket_csat" ADD COLUMN IF NOT EXISTS "reminded_at" timestamp;
