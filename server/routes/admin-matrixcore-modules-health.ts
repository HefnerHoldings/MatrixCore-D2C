// Task #2937 — GET /api/admin/matrixcore/modules/health
//
// Lett, lese-bare admin-endepunkt som aggregerer per-modul-status
// (lastRunAt, lastError, envOk, perTenantEnabled) for matrixCORE-
// modul-siden. Bruker `withTenantScope` slik at platform-superadmin
// får tverr-tenant-tilgang og vanlige admins får sin egen tenant.
//
// Fail-soft: hver underspørring catches i aggregator-en; hvis noe
// uventet kaster i selve route-en returnerer vi `{ modules: {} }`
// med 200 i stedet for å felle hele admin-UI-en.
import type { Express, Request, Response } from "express";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  computeModulesHealth,
  resolveTenantScopeForRequest,
} from "../services/matrixcore/modules-health";

export function registerAdminMatrixcoreModulesHealthRoutes(app: Express): void {
  app.get(
    "/api/admin/matrixcore/modules/health",
    requireAdmin,
    async (req: Request, res: Response) => {
      try {
        // Resolvér tenant-scope. Hvis brukeren ikke har tenant-kontekst
        // og ikke er platform-superadmin, returnerer vi tomt sett — vi
        // vil ikke 403-e UI-et som bare prøver å fylle status-pills.
        const frontIdFromSession =
          (req.session as { frontId?: string | null } | undefined)?.frontId ?? null;
        const scope = resolveTenantScopeForRequest(
          req.tenantContext ?? null,
          frontIdFromSession,
        );
        if (!scope) {
          return res.json({ modules: {} });
        }
        const payload = await computeModulesHealth({
          tenantId: scope.tenantId,
          frontId: scope.frontId,
        });
        return res.json(payload);
      } catch (err) {
        logger.error("AdminMatrixcoreModulesHealth", "aggregator feilet", {
          error: err instanceof Error ? err.message : String(err),
        });
        return res.json({ modules: {} });
      }
    },
  );
}
