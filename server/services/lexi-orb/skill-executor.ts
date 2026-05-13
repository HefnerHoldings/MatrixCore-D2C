// Skill-executor — orkestrerer prepare → confirm → audit-livssyklusen.
// Sentral kontroll for:
//   - kill-switch (site_settings: lexi.skills_enabled = "false" stopper alt)
//   - per-bruker, per-skill, per-time rate-limit
//   - bekreftelses-token (bruker MÅ si "bekreft" og sende token)
//   - før/etter-snapshots i lexi_skill_invocations
import crypto from "crypto";
import { z } from "zod";
import { db } from "../../db";
import { sql, eq, and } from "drizzle-orm";
import { lexiSkillInvocations } from "@shared/schema/lexi-orb";
import { SKILLS, type SkillContext } from "./skill-catalog";
import { getSiteSettings } from "../../storage/system";

const CONFIRM_TTL_MS = 5 * 60 * 1000; // 5 minutter

export class SkillError extends Error {
  constructor(public code: string, message: string, public httpStatus = 400) {
    super(message);
  }
}

function hourBucket(d = new Date()): string {
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}${String(d.getUTCHours()).padStart(2, "0")}`;
}

async function checkKillSwitch(skillId: string): Promise<void> {
  const settings = (await getSiteSettings().catch(() => ({}))) as Record<string, string | null>;
  if (settings["lexi.skills_enabled"] === "false") {
    throw new SkillError("kill_switch", "Lexi-skills er midlertidig deaktivert av admin.", 503);
  }
  const perSkill = settings[`lexi.skill.${skillId}.enabled`];
  if (perSkill === "false") {
    throw new SkillError("kill_switch", `Skill «${skillId}» er deaktivert av admin.`, 503);
  }
}

async function consumeRateLimit(userId: string, skillId: string, limit: number): Promise<void> {
  if (limit <= 0) return;
  const bucket = hourBucket();
  const result = await db.execute(sql`
    INSERT INTO lexi_skill_rate_limits (user_id, skill_id, hour_bucket, count, updated_at)
    VALUES (${userId}, ${skillId}, ${bucket}, 1, NOW())
    ON CONFLICT (user_id, skill_id, hour_bucket) DO UPDATE
      SET count = lexi_skill_rate_limits.count + 1, updated_at = NOW()
    RETURNING count
  `) as { rows?: Array<{ count: number }> } | Array<{ count: number }>;
  const rows = (Array.isArray(result) ? result : result.rows) ?? [];
  const count = Number(rows[0]?.count ?? 0);
  if (count > limit) {
    throw new SkillError("rate_limited", `Du har nådd grensen på ${limit} kall per time for «${skillId}».`, 429);
  }
}

export async function ensureSkillIndexes(): Promise<void> {
  try {
    await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS lexi_skill_rl_pk ON lexi_skill_rate_limits (user_id, skill_id, hour_bucket)`);
  } catch { /* ignore */ }
}

export interface PrepareResult {
  invocationId: string;
  confirmationToken: string;
  expiresAt: string;
  preview: string;
  skillId: string;
  dangerLevel: string;
  beforeState: unknown;
}

export async function prepareSkill(args: {
  userId: string;
  userEmail?: string | null;
  userFrontId?: string | null;
  role?: string | null;
  skillId: string;
  params: unknown;
}): Promise<PrepareResult> {
  const skill = SKILLS[args.skillId];
  if (!skill) throw new SkillError("unknown_skill", `Ukjent skill: ${args.skillId}`, 404);

  await checkKillSwitch(args.skillId);

  let parsed: unknown;
  try {
    parsed = (skill.paramsSchema as z.ZodType).parse(args.params);
  } catch (err: unknown) {
    const zerr = err as { errors?: Array<{ message?: string }> };
    throw new SkillError("invalid_params", zerr.errors?.[0]?.message ?? "Ugyldige parametre", 400);
  }

  // Front-authz FØR vi leser ressursdata eller bygger preview, slik at
  // existence/preview ikke lekker til admins utenfor ressursens front.
  if (skill.authorize) {
    const ctxPre: SkillContext = {
      userId: args.userId,
      userEmail: args.userEmail ?? null,
      userFrontId: args.userFrontId ?? null,
      role: args.role ?? null,
    };
    await skill.authorize(parsed, ctxPre);
  }

  const beforeState = await skill.readBeforeState(parsed).catch(() => null);
  const preview = await Promise.resolve(skill.buildPreview(parsed));

  const token = crypto.randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + CONFIRM_TTL_MS);

  const [row] = await db.insert(lexiSkillInvocations).values({
    userId: args.userId,
    skillId: args.skillId,
    status: "pending",
    dangerLevel: skill.dangerLevel,
    params: parsed as Record<string, unknown>,
    beforeState: beforeState ?? null,
    confirmationToken: token,
    expiresAt,
  }).returning({ id: lexiSkillInvocations.id });

  return {
    invocationId: row.id,
    confirmationToken: token,
    expiresAt: expiresAt.toISOString(),
    preview,
    skillId: args.skillId,
    dangerLevel: skill.dangerLevel,
    beforeState,
  };
}

export interface ConfirmResult {
  invocationId: string;
  skillId: string;
  message: string;
  navigatePath?: string;
  result: Record<string, unknown>;
}

export async function confirmSkill(args: {
  userId: string;
  userEmail?: string | null;
  userFrontId?: string | null;
  role?: string | null;
  token: string;
  confirmationPhrase: string;
}): Promise<ConfirmResult> {
  if (!/^bekreft/i.test(args.confirmationPhrase.trim())) {
    throw new SkillError("missing_confirmation", "Du må skrive eller si \"bekreft\" for å gjennomføre handlingen.", 400);
  }
  const [inv] = await db.select().from(lexiSkillInvocations)
    .where(and(eq(lexiSkillInvocations.confirmationToken, args.token), eq(lexiSkillInvocations.userId, args.userId)))
    .limit(1);
  if (!inv) throw new SkillError("not_found", "Bekreftelses-token ble ikke funnet eller er allerede brukt.", 404);
  if (inv.status !== "pending") throw new SkillError("already_used", `Denne handlingen er allerede i status «${inv.status}».`, 409);
  if (inv.expiresAt && inv.expiresAt < new Date()) {
    await db.update(lexiSkillInvocations).set({ status: "expired" }).where(eq(lexiSkillInvocations.id, inv.id));
    throw new SkillError("expired", "Bekreftelsen er utløpt. Be Lexi om handlingen på nytt.", 410);
  }

  const skill = SKILLS[inv.skillId];
  if (!skill) throw new SkillError("unknown_skill", `Ukjent skill: ${inv.skillId}`, 404);

  await checkKillSwitch(inv.skillId);
  await consumeRateLimit(args.userId, inv.skillId, skill.rateLimitPerHour);

  const ctx: SkillContext = {
    userId: args.userId,
    userEmail: args.userEmail ?? null,
    userFrontId: args.userFrontId ?? null,
    role: args.role ?? null,
    actor: { userId: args.userId, label: args.userEmail ?? `lexi:${args.userId}` },
  };

  if (skill.authorize) {
    await skill.authorize(inv.params, ctx);
  }

  try {
    const exec = await skill.execute(inv.params, ctx);
    await db.update(lexiSkillInvocations).set({
      status: "confirmed",
      afterState: (exec.afterState ?? null) as Record<string, unknown> | null,
      result: exec.result,
      executedAt: new Date(),
      confirmationToken: null,
    }).where(eq(lexiSkillInvocations.id, inv.id));
    return {
      invocationId: inv.id,
      skillId: inv.skillId,
      message: String(exec.result.message ?? "Handlingen er utført."),
      navigatePath: exec.result.navigatePath,
      result: exec.result,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    await db.update(lexiSkillInvocations).set({
      status: "failed",
      errorMessage: msg.slice(0, 1000),
      executedAt: new Date(),
      confirmationToken: null,
    }).where(eq(lexiSkillInvocations.id, inv.id));
    throw new SkillError("execution_failed", msg, 500);
  }
}

export async function cancelSkill(args: { userId: string; token: string }): Promise<void> {
  await db.update(lexiSkillInvocations)
    .set({ status: "rejected", confirmationToken: null, executedAt: new Date() })
    .where(and(eq(lexiSkillInvocations.confirmationToken, args.token), eq(lexiSkillInvocations.userId, args.userId)));
}
