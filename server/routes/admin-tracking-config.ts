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

import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  listTrackingIntegrations,
  runTrackingIntegrationTest,
  TRACKING_TEST_RUNNERS,
} from "../services/tracking/tracking-health";

export function registerAdminTrackingConfigRoutes(app: Express): void {
  app.get("/api/admin/tracking-config", requireAdmin, async (_req: Request, res: Response) => {
    try {
      const integrations = await listTrackingIntegrations();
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
      try {
        const result = await runTrackingIntegrationTest(slug);
        if (!result) {
          return res.status(404).json({ ok: false, message: `Ukjent integrasjon «${slug}»` });
        }
        res.json(result);
      } catch (err) {
        logger.error("AdminTrackingConfig", `test ${slug} failed`, {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({
          ok: false,
          message: err instanceof Error ? err.message : String(err),
        });
      }
    },
  );
}
