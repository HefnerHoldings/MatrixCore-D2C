// Task #487 — Express-middleware som gater storefront-kontrakt-ruter på
// per-front feature-flags. Hvis fronten har skrudd av en feature, svarer
// vi med 404 og JSON `{ error: "feature_disabled", feature, front }` —
// IKKE 500. Det er kontrakt-bevisst: SDK-en kan ta en deterministisk
// avgjørelse om å gjemme UI for funksjonen.
//
// Task #783 — Vi sjekker nå også Funksjons-bryter 2.0-tabellen
// (`feature_toggles` med scope=`front`) for `mode=rollout` og `mode=test`.
// Eksisterende `front_feature_flags`-rader blir fortsatt brukt som "on/off"
// så semantikken er bakoverkompatibel: hvis ingen rad finnes i 2.0-tabellen
// faller vi tilbake på det gamle systemet, og hvis ingen rad finnes der
// heller bruker vi katalog-defaulten.
import type { Request, Response, NextFunction } from "express";
import { isFrontFeatureEnabled } from "../services/front-features";
import { evaluateToggle } from "../services/feature-toggles";
import { type StorefrontFeatureKey } from "@shared/schema";

function isSuperAdminReq(req: Request): boolean {
  const u = req.user as { role?: string; isSuperAdmin?: boolean } | undefined;
  return Boolean(u?.isSuperAdmin) || u?.role === "superadmin";
}

function visitorIdFromReq(req: Request): string | null {
  const headerId = req.headers["x-visitor-id"];
  if (typeof headerId === "string" && headerId.length > 0) return headerId;
  const cookieId = (req as Request & { cookies?: Record<string, string> }).cookies?.visitor_id;
  if (cookieId) return cookieId;
  const userId = (req.user as { id?: string } | undefined)?.id;
  return userId ?? null;
}

/**
 * Utleder besøkende-segmenter slik at `mode=rollout` med `targetSegments`
 * (f.eks. ["mobile", "subscriber"]) kan evalueres riktig på serveren.
 * Vi støtter bevisst kun et lite, deterministisk sett:
 *   - mobile      → User-Agent matcher mobile/tablet
 *   - desktop     → ikke mobile
 *   - returning   → besøkende har x-visitor-id eller visitor_id-cookie fra før
 *   - new         → ingen kjent visitor-id
 *   - authed      → req.user satt
 *   - guest       → ikke authed
 *   - subscriber  → req.customer.hasActiveSubscription === true
 */
function segmentsFromReq(req: Request): string[] {
  const segs: string[] = [];
  const ua = String(req.headers["user-agent"] ?? "").toLowerCase();
  const isMobile = /mobile|android|iphone|ipad|ipod|tablet/.test(ua);
  segs.push(isMobile ? "mobile" : "desktop");
  const headerId = req.headers["x-visitor-id"];
  const cookieId = (req as Request & { cookies?: Record<string, string> }).cookies?.visitor_id;
  segs.push(headerId || cookieId ? "returning" : "new");
  const user = req.user as { id?: string } | undefined;
  segs.push(user?.id ? "authed" : "guest");
  const customer = (req as Request & {
    customer?: { id?: string; hasActiveSubscription?: boolean };
  }).customer;
  if (customer?.hasActiveSubscription) segs.push("subscriber");
  return segs;
}

export function requireFrontFeature(feature: StorefrontFeatureKey) {
  return async function frontFeatureGate(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    const frontCtx = req.front;
    if (!frontCtx?.front?.id) {
      res.status(404).json({
        error: "front_not_resolved",
        message: "Ingen front kunne identifiseres for denne forespørselen.",
      });
      return;
    }
    // Task #783 — sjekk 2.0-tabellen først. Hvis det finnes en override
    // (mode != default-katalogen) bruker vi den nye evalueringen som også
    // dekker rollout/test. Hvis raden mangler/er default, fallback til det
    // gamle systemet.
    const userId = (req.user as { id?: string } | undefined)?.id ?? null;
    const customerId = (req as Request & { customer?: { id?: string } }).customer?.id ?? null;
    const evaluation = await evaluateToggle(
      "front",
      frontCtx.front.id,
      feature,
      {
        userId,
        customerId,
        visitorId: visitorIdFromReq(req),
        isSuperAdmin: isSuperAdminReq(req),
        segments: segmentsFromReq(req),
      },
    );
    let enabled: boolean;
    if (evaluation.source === "override") {
      enabled = evaluation.enabled;
    } else {
      // Bakoverkompatibilitet — det gamle `front_feature_flags`-systemet.
      enabled = await isFrontFeatureEnabled(frontCtx.front.id, feature);
    }
    if (!enabled) {
      res.status(404).json({
        error: "feature_disabled",
        feature,
        front: frontCtx.front.slug,
        mode: evaluation.mode,
        message: `Funksjonen "${feature}" er ikke aktivert for fronten "${frontCtx.front.slug}".`,
      });
      return;
    }
    next();
  };
}
