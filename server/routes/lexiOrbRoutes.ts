import { Router } from "express";
import { z } from "zod";
import { fromZodError } from "zod-validation-error";
import { isAuthenticated } from "../replitAuth";
import { storage } from "../storage";
import { inferLexiState } from "../services/lexi-orb/lexiOrbService";
import { LEXI_ORB_SEED } from "../services/lexi-orb/seed";

const router = Router();

const inferSchema = z.object({
  input: z.string().max(2000),
  context: z
    .object({
      speaker: z.enum(["kunde", "ansatt", "system", "leder", "ukjent"]).optional(),
      activeProgram: z.string().max(120).optional(),
      recentEvents: z.array(z.string().max(200)).max(10).optional(),
    })
    .optional(),
});

router.get("/examples", isAuthenticated, async (_req, res) => {
  res.json(LEXI_ORB_SEED.map(s => ({ id: s.id, input: s.input, state: s.state })));
});

router.post("/infer", isAuthenticated, async (req: any, res) => {
  const parsed = inferSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: fromZodError(parsed.error).message });
  }
  try {
    const userId: string | undefined = req.user?.claims?.sub;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    const user = await storage.getUser(userId);
    if (!user?.tenantId) {
      return res.status(403).json({ error: "Mangler tenant-tilknytning for brukeren" });
    }

    const result = await inferLexiState({
      ...parsed.data,
      tenantId: user.tenantId,
      userId,
    });
    res.json(result);
  } catch (error) {
    console.error("[lexiOrbRoutes] /infer error:", error);
    res.status(500).json({ error: "Kunne ikke beregne orb-tilstand" });
  }
});

export default router;
