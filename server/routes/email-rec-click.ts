// Task #2518 — Klikk-sporing for produkt-anbefalinger i e-poster.
//
// Lenker bygd av `buildEmailRecommendationsBlock` peker til denne
// ruten. Vi logger en `click`-rad i `recommendation_events` og 302-er
// videre til `to`-parameteren (som allerede har UTM-er). All
// validering er defensiv: ugyldige parametere ⇒ vi fortsatt redirecter
// kunden så de ikke får en blank side, men logger ikke da.

import { Router, type Request, type Response } from "express";
import { logRecommendationEvent } from "../services/recommendations/personalized";

const router = Router();

function isSafeRedirect(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return true;
  } catch {
    return false;
  }
}

function sourceToBlockType(source: string | undefined): "bought_together" | "similar" | "personalized" | "trending" | "bestseller" {
  if (source === "personalized") return "personalized";
  if (source === "similar") return "similar";
  if (source === "bought_together") return "bought_together";
  if (source === "trending") return "trending";
  return "bestseller";
}

router.get("/api/email/rec-click", async (req: Request, res: Response) => {
  const to = typeof req.query.to === "string" ? req.query.to : "";
  const kind = typeof req.query.k === "string" ? req.query.k : "";
  const productId = typeof req.query.p === "string" ? req.query.p : "";
  const customerId = typeof req.query.c === "string" ? req.query.c : null;
  const frontId = typeof req.query.f === "string" ? req.query.f : null;
  const src = typeof req.query.src === "string" ? req.query.src : "trending";
  const posStr = typeof req.query.pos === "string" ? req.query.pos : "";
  const position = posStr ? parseInt(posStr, 10) : null;

  if (productId && kind) {
    try {
      await logRecommendationEvent({
        frontId,
        blockType: sourceToBlockType(src),
        sourceProductId: null,
        productId,
        customerId,
        visitorHash: null,
        eventName: "click",
        position: Number.isFinite(position as number) ? (position as number) : null,
        variantKey: `email:${kind}`,
      });
    } catch {
      // Best-effort — vi vil ikke blokkere redirect på logge-feil.
    }
  }

  const target = to && isSafeRedirect(to) ? to : (process.env.PUBLIC_BASE_URL || "https://betakaroten.plus");
  res.redirect(302, target);
});

export default router;
