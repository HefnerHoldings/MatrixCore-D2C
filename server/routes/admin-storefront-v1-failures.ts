// Task #590 — Admin-endepunkt for å vise siste N
// `/api/storefront/v1`-skrivefeil (checkout/submit, consent, reviews).
//
// Driftet av `recordStorefrontV1WriteFailure` som handlerne kaller når
// en skriving feiler. On-call bruker dette til å spotte en kolonne-
// rename eller fraud-engine-regresjon uten å re-kjøre integrasjons-
// testen mot ekte Postgres.
import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { listRecentStorefrontV1WriteFailures } from "../services/storefront-v1-failures";

export function registerAdminStorefrontV1FailuresRoutes(app: Express): void {
  app.get(
    "/api/admin/storefront-v1/failures",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        const limitRaw = Number(req.query.limit ?? 100);
        const limit = Number.isFinite(limitRaw) ? limitRaw : 100;
        const failures = await listRecentStorefrontV1WriteFailures({ limit });
        res.json({
          failures,
          fetchedAt: new Date().toISOString(),
        });
      } catch (err) {
        logger.error("AdminStorefrontV1Failures", "GET failures feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: "Kunne ikke hente feil-loggen" });
      }
    },
  );
}
