-- Task #2389 — Per-bruker tidsrom for lønnsomhets-rapport / dashboard (dager).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "dashboard_period_days" integer;
