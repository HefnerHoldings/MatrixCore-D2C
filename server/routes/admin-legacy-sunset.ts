// Task #987 — Admin-API for å lese telemetri om hvilke legacy-endepunkter
// som fortsatt blir truffet etter at de ble hard 410 Gone via
// `legacyGone`-middleware (`/api/order/create`, `/api/reviews`,
// `/api/consent`).
//
// In-memory teller (rullerende 24t-vindu) inkrementeres inne i selve
// `legacyGone`/`deprecationWarning`-middleware-ene, og vi eksponerer
// snapshotet her så drift kan se "treffer noen fortsatt det gamle
// API-et de siste 24 timene?" uten å måtte grave i log-aggregatorer.

import type { Express } from "express";
import { requireAdmin } from "../auth";
import { asyncHandler } from "./shared";
import { snapshotLegacySunsetHits } from "../services/legacy-sunset-telemetry";

export function registerAdminLegacySunsetRoutes(app: Express): void {
  app.get(
    "/api/admin/storefront-legacy-sunset",
    requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(snapshotLegacySunsetHits());
    }),
  );
}
