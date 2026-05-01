-- Task #706 — Daglig natt-rapport per front (06:00 Oslo).
-- Legger til abonnent-flagg på portal_users så partnere kan opt-in fra
-- admin-portal-bruker-UI. Idempotent: kjøres trygt på miljøer hvor
-- drizzle-kit push allerede har lagt til kolonnen.

ALTER TABLE portal_users
  ADD COLUMN IF NOT EXISTS night_report_subscribed boolean NOT NULL DEFAULT false;
