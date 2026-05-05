// Task #712 — Persistert historikk for «Test nå» i tracking-veiviseren.
//
// Tracking-veiviseren (Task #704) lar admin sende et live test-kall mot
// hver integrasjon (Meta CAPI, GA4, VAPID, PostNord, Bring) og viste
// resultatet bare i øyeblikket. Etter en refresh (hvert 15s) eller
// sidebytte var det borte. Denne tabellen lagrer de N siste resultatene
// per slug så admin kan se "✓ 2 min siden av andre@…" / "✕ 1t siden —
// Meta returnerte 400" uten å måtte teste på nytt.
//
// Auto-opprydding skjer i storage-laget: etter hver insert beholdes
// kun de siste `MAX_TRACKING_TEST_RESULTS_PER_SLUG` radene per slug.
// Dette unngår at tabellen vokser ubegrenset uten å trenge en cron-jobb.

import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, integer, boolean, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const MAX_TRACKING_TEST_RESULTS_PER_SLUG = 20;

export const trackingTestResults = pgTable(
  "tracking_test_results",
  {
    id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
    // Integrasjons-slug: 'meta_capi' | 'ga4' | 'vapid' | 'postnord' | 'bring'.
    // Holdes som fri text så nye integrasjoner kan persistere uten migrasjon.
    slug: text("slug").notNull(),
    ok: boolean("ok").notNull(),
    // Menneske-vennlig svar fra leverandøren — vises direkte i UI-en.
    statusMessage: text("status_message").notNull(),
    // Hvor lang tid leverandøren brukte på å svare (ms). Null hvis kallet
    // krasjet før vi rakk å måle (f.eks. nettverksfeil tidlig i fetch).
    latencyMs: integer("latency_ms"),
    // Hvem trykket «Test nå». Snapshottet ved insert (vi joiner ikke ved
    // lesning siden bruker kan slettes / endre navn over tid).
    userId: varchar("user_id"),
    userLabel: text("user_label"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [
    // Driver hovedoppslag: «hent siste N for denne slug-en».
    index("tracking_test_results_slug_created_idx").on(t.slug, t.createdAt),
  ],
);

export const insertTrackingTestResultSchema = createInsertSchema(trackingTestResults).omit({
  id: true,
  createdAt: true,
});

export type InsertTrackingTestResult = z.infer<typeof insertTrackingTestResultSchema>;
export type TrackingTestResult = typeof trackingTestResults.$inferSelect;
