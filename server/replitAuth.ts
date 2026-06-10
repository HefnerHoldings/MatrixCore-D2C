// Shim — bundle-kode importerer { isAuthenticated } fra "../replitAuth".
// Ditt Produkt har egen session-basert admin-auth (server/auth.ts). Denne
// middleware setter req.user.claims.sub til den innloggede admin-bruker-id-en
// slik at lexi-orb-servicen kan slå opp tenantId via storage.getUser.
import type { Request, Response, NextFunction } from "express";

export function isAuthenticated(req: Request & { user?: any }, res: Response, next: NextFunction) {
  const userId = req.session?.userId;
  if (!userId || !req.session?.isAdmin) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  req.user = {
    claims: { sub: userId },
    id: userId,
  };
  next();
}
