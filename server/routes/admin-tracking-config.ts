// Task #704 — Tracking-konfig-veiviser.
//
// Tre store moduler er ferdig kodet, men gir tomme tall fordi nøkler
// mangler: Meta CAPI (server-side annonse-tracking), GA4 (ekte
// attribusjon), VAPID (web push) og PostNord/Bring (frakt-poller).
// Denne route-en gir admin én flate som:
//   GET  /api/admin/tracking-config        — status pr. integrasjon med
//                                              hvilke env-vars som mangler,
//                                              hva integrasjonen skrur på
//                                              og hvor man kan konfigurere.
//   POST /api/admin/tracking-config/:slug/test
//                                            — sender en ekte hendelse mot
//                                              leverandøren og rapporterer
//                                              konkret svar (godkjent /
//                                              feilmelding).
//
// Selve integrasjons-beskrivelsen og test-runner-ne ligger i
// `server/services/tracking/tracking-health.ts` (Task #713-refaktor) slik
// at scheduler-jobben (`tracking-health-watch`) kan dele logikken.
//
// Task #712 utvider GET-svaret med `recentTests` (siste 5 test-kjøringer
// per integrasjon) og persisterer hver POST /test til
// `tracking_test_results` slik at admin kan se historikk på tvers av
// refresh og sidebytte.

import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  listTrackingIntegrations,
  runTrackingIntegrationTest,
  TRACKING_TEST_RUNNERS,
  type TrackingIntegration,
  type TestOutcome,
} from "../services/tracking/tracking-health";
import { storage } from "../storage";
import { db } from "../db";
import { users } from "@shared/schema";
import { eq } from "drizzle-orm";

interface TrackingTestHistoryItem {
  id: string;
  ok: boolean;
  message: string;
  latencyMs: number | null;
  userLabel: string | null;
  createdAt: string;
}

type TrackingIntegrationWithHistory = TrackingIntegration & {
  recentTests: TrackingTestHistoryItem[];
};

async function listIntegrationsWithHistory(): Promise<TrackingIntegrationWithHistory[]> {
  const base = await listTrackingIntegrations();
  const slugs = base.map((i) => i.slug);
  let history: Awaited<ReturnType<typeof storage.getRecentTrackingTestResultsForSlugs>> = {};
  try {
    history = await storage.getRecentTrackingTestResultsForSlugs(slugs, 5);
  } catch (err) {
    // Historikk er en bonus — feil her skal ikke ta ned status-siden.
    logger.warn("AdminTrackingConfig", "history fetch failed", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  return base.map((i) => ({
    ...i,
    recentTests: (history[i.slug] ?? []).map((r) => ({
      id: r.id,
      ok: r.ok,
      message: r.statusMessage,
      latencyMs: r.latencyMs,
      userLabel: r.userLabel,
      createdAt: r.createdAt.toISOString(),
    })),
  }));
}

export function registerAdminTrackingConfigRoutes(app: Express): void {
  app.get("/api/admin/tracking-config", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const integrations = await listIntegrationsWithHistory();
      const summary = {
        total: integrations.length,
        on: integrations.filter((i) => i.status === "on").length,
        off: integrations.filter((i) => i.status === "off").length,
        error: integrations.filter((i) => i.status === "error").length,
      };
      res.json({ integrations, summary });
    } catch (err) {
      logger.error("AdminTrackingConfig", "list failed", {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: "Kunne ikke hente tracking-status." });
    }
  });

  app.post(
    "/api/admin/tracking-config/:slug/test",
    requireAdmin,
    async (req: Request, res: Response) => {
      const slug = String(req.params.slug || "");
      if (!TRACKING_TEST_RUNNERS[slug]) {
        return res.status(404).json({ ok: false, message: `Ukjent integrasjon «${slug}»` });
      }
      const startedAt = Date.now();
      let result: TestOutcome;
      try {
        const r = await runTrackingIntegrationTest(slug);
        if (!r) {
          return res.status(404).json({ ok: false, message: `Ukjent integrasjon «${slug}»` });
        }
        result = r;
      } catch (err) {
        logger.error("AdminTrackingConfig", `test ${slug} failed`, {
          error: err instanceof Error ? err.message : String(err),
        });
        result = {
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        };
      }
      const latencyMs = Date.now() - startedAt;

      // Persistér resultatet — Task #712. Fanger feil isolert så
      // selve test-svaret alltid leveres til admin selv om DB-skrivet
      // feiler (f.eks. tabell mangler i et nytt miljø før db:push).
      try {
        const userId = req.session.userId ?? null;
        let userLabel: string | null = null;
        if (userId) {
          try {
            const [u] = await db
              .select({ email: users.email, displayName: users.displayName })
              .from(users)
              .where(eq(users.id, userId))
              .limit(1);
            userLabel = u?.displayName || u?.email || null;
          } catch {
            // bruker-oppslag ikke kritisk — gå videre uten label
          }
        }
        await storage.recordTrackingTestResult({
          slug,
          ok: result.ok,
          statusMessage: result.message,
          latencyMs,
          userId,
          userLabel,
        });
      } catch (err) {
        logger.warn("AdminTrackingConfig", `persist test ${slug} failed`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }

      res.json(result);
    },
  );
}
