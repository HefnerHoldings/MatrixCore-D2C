// Task #783 — Admin-feature gating.
//
// Bruk: `app.get("/admin/foo", requireAdminFeature("page:foo"), handler)`.
// Hvis featuren er av (og bruker ikke er superadmin), returnerer vi 404.
// Vi velger 404 over 403 så ekstern oppdagelse av features blir vanskelig.
import type { Request, Response, NextFunction } from "express";
import { evaluateToggle } from "../services/feature-toggles";

function isSuperAdminReq(req: Request): boolean {
  const u = req.user as { role?: string; isSuperAdmin?: boolean } | undefined;
  return Boolean(u?.isSuperAdmin) || u?.role === "superadmin";
}

export function requireAdminFeature(featureKey: string) {
  return async function adminFeatureGate(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const scope = featureKey.startsWith("hub:") ? "admin_module" : "admin_page";
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    const evaluation = await evaluateToggle(scope, null, featureKey, {
      userId,
      visitorId: userId,
      isSuperAdmin: isSuperAdminReq(req),
    });
    if (!evaluation.enabled) {
      res.status(404).json({
        error: "feature_disabled",
        feature: featureKey,
        scope,
        message: `Funksjonen "${featureKey}" er ikke aktivert.`,
      });
      return;
    }
    next();
  };
}
