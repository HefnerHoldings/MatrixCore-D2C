// Admin audit-feed for Lexi: liste over alle skill-kall + kost-meter + kill-switch.
// Krever requireAdmin (eksisterende middleware).
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db";
import { sql, desc, and, gte, eq } from "drizzle-orm";
import { lexiSkillInvocations, lexiAiCosts } from "@shared/schema/lexi-orb";
import { requireAdmin } from "../auth";
import { getSiteSettings, upsertSiteSetting } from "../storage/system";
import { SKILLS } from "../services/lexi-orb/skill-catalog";

export function registerAdminLexiAuditRoutes(app: Express) {
  // Audit-feed: filtrerbar på skill, status, dager.
  app.get("/api/admin/lexi/audit", requireAdmin, async (req: Request, res: Response) => {
    const querySchema = z.object({
      skillId: z.string().optional(),
      status: z.enum(["pending", "confirmed", "rejected", "failed", "expired"]).optional(),
      days: z.coerce.number().int().min(1).max(90).default(7),
      limit: z.coerce.number().int().min(1).max(500).default(100),
    });
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message });
    const since = new Date(Date.now() - parsed.data.days * 24 * 60 * 60 * 1000);
    const conditions = [gte(lexiSkillInvocations.createdAt, since)];
    if (parsed.data.skillId) conditions.push(eq(lexiSkillInvocations.skillId, parsed.data.skillId));
    if (parsed.data.status) conditions.push(eq(lexiSkillInvocations.status, parsed.data.status));
    const rows = await db.select().from(lexiSkillInvocations)
      .where(and(...conditions))
      .orderBy(desc(lexiSkillInvocations.createdAt))
      .limit(parsed.data.limit);
    res.json({ rows, count: rows.length });
  });

  // Aggregert kost-meter — siste N dager, per bruker.
  app.get("/api/admin/lexi/costs", requireAdmin, async (req: Request, res: Response) => {
    const days = Math.min(90, Math.max(1, Number(req.query.days ?? 7)));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const rows: { rows?: Array<Record<string, unknown>> } | Array<Record<string, unknown>> = await db.execute(sql`
      SELECT user_id, day::text AS day, model,
             SUM(input_tokens)::int AS input_tokens,
             SUM(output_tokens)::int AS output_tokens,
             SUM(audio_seconds)::int AS audio_seconds,
             SUM(cost_ore)::int AS cost_ore,
             SUM(call_count)::int AS call_count
      FROM lexi_ai_costs
      WHERE day >= ${since}
      GROUP BY user_id, day, model
      ORDER BY day DESC, cost_ore DESC
      LIMIT 200
    `);
    const data = (rows?.rows ?? rows) as Array<Record<string, unknown>>;
    const mapped = data.map((r) => ({
      userId: String(r.user_id ?? ""),
      day: String(r.day ?? ""),
      model: String(r.model ?? ""),
      inputTokens: Number(r.input_tokens ?? 0),
      outputTokens: Number(r.output_tokens ?? 0),
      audioSeconds: Number(r.audio_seconds ?? 0),
      callCount: Number(r.call_count ?? 0),
      totalCostOre: Number(r.cost_ore ?? 0),
    }));
    const totalOre = mapped.reduce((s, r) => s + r.totalCostOre, 0);
    res.json({ days, rows: mapped, totalCostOre: totalOre, totalCostKr: (totalOre / 100).toFixed(2) });
  });

  // Kill-switch: les + sett globalt og per-skill.
  app.get("/api/admin/lexi/kill-switch", requireAdmin, async (_req, res) => {
    const settings = await getSiteSettings();
    const perSkill: Record<string, boolean> = {};
    for (const id of Object.keys(SKILLS)) {
      perSkill[id] = settings[`lexi.skill.${id}.enabled`] !== "false";
    }
    res.json({
      globalEnabled: settings["lexi.skills_enabled"] !== "false",
      perSkill,
      availableSkills: Object.values(SKILLS).map((s) => ({ id: s.id, label: s.label, dangerLevel: s.dangerLevel })),
    });
  });

  app.patch("/api/admin/lexi/kill-switch", requireAdmin, async (req: Request, res: Response) => {
    const schema = z.object({
      globalEnabled: z.boolean().optional(),
      perSkill: z.record(z.boolean()).optional(),
      skillId: z.string().optional(),
      enabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ ok: false, error: parsed.error.errors[0]?.message });
    if (typeof parsed.data.globalEnabled === "boolean") {
      await upsertSiteSetting("lexi.skills_enabled", parsed.data.globalEnabled ? "true" : "false");
    }
    if (parsed.data.perSkill) {
      for (const [id, enabled] of Object.entries(parsed.data.perSkill)) {
        if (!SKILLS[id]) continue;
        await upsertSiteSetting(`lexi.skill.${id}.enabled`, enabled ? "true" : "false");
      }
    }
    if (parsed.data.skillId && typeof parsed.data.enabled === "boolean") {
      if (!SKILLS[parsed.data.skillId]) {
        return res.status(400).json({ ok: false, error: "Ukjent skillId" });
      }
      await upsertSiteSetting(
        `lexi.skill.${parsed.data.skillId}.enabled`,
        parsed.data.enabled ? "true" : "false",
      );
    }
    res.json({ ok: true });
  });
}
