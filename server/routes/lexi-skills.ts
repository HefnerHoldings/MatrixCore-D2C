// /api/core/skills/* — prepare → confirm → cancel-livssyklus + listing.
// Krever requireAdmin (alle skills kan utføre administrative endringer).
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { eq, desc } from "drizzle-orm";
import { lexiSkillInvocations } from "@shared/schema/lexi-orb";
import {
  prepareSkill, confirmSkill, cancelSkill, SkillError,
} from "../services/lexi-orb/skill-executor";
import { listSkillsForPrompt } from "../services/lexi-orb/skill-catalog";

const router = Router();

function getActor(req: Request): { userId: string; userEmail: string | null; userFrontId: string | null; role: string | null } {
  return {
    userId: String(req.session?.userId ?? ""),
    userEmail: null,
    userFrontId: req.session?.frontId ?? null,
    role: req.session?.role ?? null,
  };
}

router.get("/list", requireAdmin, (_req, res) => {
  res.json({ skills: listSkillsForPrompt() });
});

const prepareSchema = z.object({
  skillId: z.string().min(1),
  params: z.unknown().default({}),
});

router.post("/prepare", requireAdmin, async (req: Request, res: Response) => {
  const parsed = prepareSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ ok: false, error: parsed.error.errors[0]?.message });
  try {
    const actor = getActor(req);
    const result = await prepareSkill({ ...actor, skillId: parsed.data.skillId, params: parsed.data.params });
    res.json({
      ok: true,
      token: (result as { confirmationToken?: string; token?: string }).confirmationToken ?? (result as any).token,
      preview: (result as { preview?: string }).preview,
      skillId: parsed.data.skillId,
      dangerLevel: (result as { dangerLevel?: string }).dangerLevel,
    });
  } catch (err: unknown) {
    if (err instanceof SkillError) return res.status(err.httpStatus).json({ ok: false, error: err.message, code: err.code });
    console.error("[lexi-skills/prepare]", err);
    res.status(500).json({ ok: false, error: "Kunne ikke forberede handling" });
  }
});

// `confirmation` MÅ sendes eksplisitt fra klienten — bruker har skrevet
// eller sagt "bekreft". Vi setter ikke default her: skill-executor sjekker
// at strengen starter med "bekreft" (case-insensitive).
const confirmSchema = z.object({
  token: z.string().min(1),
  confirmation: z.string().min(1, "Bekreftelses-frasen mangler"),
});

router.post("/confirm", requireAdmin, async (req: Request, res: Response) => {
  const parsed = confirmSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ ok: false, error: parsed.error.errors[0]?.message });
  try {
    const actor = getActor(req);
    const out = await confirmSkill({ ...actor, token: parsed.data.token, confirmationPhrase: parsed.data.confirmation });
    res.json({ ok: true, result: (out as { result?: unknown }).result ?? out });
  } catch (err: unknown) {
    if (err instanceof SkillError) return res.status(err.httpStatus).json({ ok: false, error: err.message, code: err.code });
    console.error("[lexi-skills/confirm]", err);
    res.status(500).json({ ok: false, error: "Handlingen feilet" });
  }
});

const cancelSchema = z.object({ token: z.string().min(1) });
router.post("/cancel", requireAdmin, async (req: Request, res: Response) => {
  const parsed = cancelSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ ok: false, error: parsed.error.errors[0]?.message });
  const { userId } = getActor(req);
  await cancelSkill({ userId, token: parsed.data.token });
  res.json({ ok: true });
});

router.get("/my-recent", requireAdmin, async (req: Request, res: Response) => {
  const { userId } = getActor(req);
  const rows = await db.select().from(lexiSkillInvocations)
    .where(eq(lexiSkillInvocations.userId, userId))
    .orderBy(desc(lexiSkillInvocations.createdAt))
    .limit(20);
  res.json({ rows });
});

export default router;
