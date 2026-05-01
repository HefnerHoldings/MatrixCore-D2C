// Task #487 — Express-middleware som gater storefront-kontrakt-ruter på
// per-front feature-flags. Hvis fronten har skrudd av en feature, svarer
// vi med 404 og JSON `{ error: "feature_disabled", feature, front }` —
// IKKE 500. Det er kontrakt-bevisst: SDK-en kan ta en deterministisk
// avgjørelse om å gjemme UI for funksjonen.
import type { Request, Response, NextFunction } from "express";
import { isFrontFeatureEnabled } from "../services/front-features";
import { type StorefrontFeatureKey } from "@shared/schema";

export function requireFrontFeature(feature: StorefrontFeatureKey) {
  return async function frontFeatureGate(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const frontCtx = req.front;
    if (!frontCtx?.front?.id) {
      // Ingen front kunne resolveres — 404, ikke 500.
      res.status(404).json({
        error: "front_not_resolved",
        message: "Ingen front kunne identifiseres for denne forespørselen.",
      });
      return;
    }
    const enabled = await isFrontFeatureEnabled(frontCtx.front.id, feature);
    if (!enabled) {
      res.status(404).json({
        error: "feature_disabled",
        feature,
        front: frontCtx.front.slug,
        message: `Funksjonen "${feature}" er ikke aktivert for fronten "${frontCtx.front.slug}".`,
      });
      return;
    }
    next();
  };
}
