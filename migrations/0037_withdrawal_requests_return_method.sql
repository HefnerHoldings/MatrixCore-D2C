-- Task #2006 (RR-4) — Regel-basert retur-metode pr. godkjent sak.
-- Settes av `pickReturnMethod()` ved auto- eller manuell approve. Brukes
-- av status-side, scheduler og admin-listevisning. Idempotent ALTER så
-- både `db:push` og direkte migrasjon kan kjøres trygt.
ALTER TABLE "withdrawal_requests"
  ADD COLUMN IF NOT EXISTS "return_method" text;
