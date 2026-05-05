// Smart inbox-AI REST endepunkter. Alle krever admin-sesjon. "Utfør"
// delegerer til ai-copilot.executeSuggestion slik at audit + revert
// arves uten duplisering.

import type { Express, Request } from "express";
import { z } from "zod";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { db } from "../db";
import { auditLogs, inboxSignals, users, type InboxSignal } from "@shared/schema";
import {
  CopilotError,
  REVERT_WINDOW_MS,
  executeSuggestion,
} from "../ai-copilot";
import { generateInboxSignals } from "../services/inbox-signal-generator";
import type { UserRole } from "@shared/permissions";

function ipFor(req: Request): string | null {
  return (
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.socket?.remoteAddress ||
    null
  );
}

function roleFor(req: Request): UserRole | null {
  const r = req.session?.role;
  return (r as UserRole | undefined) ?? null;
}

// Front-scope-vakt: ikke-superadmin kan kun se/handle på signaler som
// matcher deres aktive front (eller globale signaler med frontId=null).
// Superadmin kan handle på tvers. Returnerer null hvis OK, eller en
// (status, body)-tuple som handler skal svare med.
function frontScopeViolation(
  req: Request,
  signalFrontId: string | null,
): { status: number; body: { error: string; code: string } } | null {
  const role = roleFor(req);
  if (role === "superadmin") return null;
  if (signalFrontId === null) return null;
  const sessionFrontId = (req.session?.frontId as string | undefined) ?? null;
  const ctxFrontId = req.front?.front?.id ?? null;
  if (signalFrontId === sessionFrontId || signalFrontId === ctxFrontId) return null;
  return {
    status: 404,
    body: { error: "Signal finnes ikke", code: "not_found" },
  };
}

function effectiveFrontIdFilter(req: Request, requested?: string): string | null | undefined {
  // Superadmin: respekter eksplisitt filter, ellers ingen filter (alle fronter).
  // Andre admins: tving frontId til session/req.front for å hindre IDOR via query-param.
  const role = roleFor(req);
  if (role === "superadmin") return requested ?? undefined;
  const sessionFrontId = (req.session?.frontId as string | undefined) ?? null;
  const ctxFrontId = req.front?.front?.id ?? null;
  return ctxFrontId ?? sessionFrontId ?? null;
}

const idSchema = z.string().min(8).max(64);
const listQuerySchema = z.object({
  frontId: z.string().min(1).max(64).optional(),
  severity: z.enum(["info", "warn", "action_needed", "crit"]).optional(),
  type: z.string().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  includeDismissed: z
    .union([z.literal("1"), z.literal("true"), z.literal("0"), z.literal("false")])
    .optional(),
  generate: z.union([z.literal("1"), z.literal("true")]).optional(),
});
const snoozeBodySchema = z.object({ hours: z.number().int().min(1).max(168) });
const bulkDismissBodySchema = z.object({
  ids: z.array(idSchema).min(1).max(200),
});
const bulkSnoozeBodySchema = z.object({
  ids: z.array(idSchema).min(1).max(200),
  hours: z.number().int().min(1).max(168),
});

function statusFromCopilotError(e: CopilotError): number {
  switch (e.code) {
    case "not_found": return 404;
    case "forbidden_role": return 403;
    case "wrong_status":
    case "bad_token":
    case "window_expired":
    case "not_whitelisted":
      return 409;
    default: return 500;
  }
}

export async function listSignals(opts: {
  frontId?: string | null;
  severity?: string;
  type?: string;
  limit?: number;
  includeDismissed?: boolean;
}): Promise<InboxSignal[]> {
  const where = [
    // Globale signaler (frontId=null) skal være synlige for alle fronter,
    // siden generatorene skanner cross-front data (subscriptions, lager,
    // ads, anmeldelser). Når frontId er gitt: vis null + matchende.
    opts.frontId
      ? or(isNull(inboxSignals.frontId), eq(inboxSignals.frontId, opts.frontId))
      : undefined,
    opts.severity ? eq(inboxSignals.severity, opts.severity) : undefined,
    opts.type ? eq(inboxSignals.type, opts.type) : undefined,
    opts.includeDismissed
      ? undefined
      : isNull(inboxSignals.dismissedAt),
    opts.includeDismissed
      ? undefined
      : or(
          isNull(inboxSignals.snoozedUntil),
          sql`${inboxSignals.snoozedUntil} < NOW()`,
        ),
    opts.includeDismissed
      ? undefined
      : or(
          isNull(inboxSignals.expiresAt),
          sql`${inboxSignals.expiresAt} > NOW()`,
        ),
  ].filter((c) => c !== undefined);

  const severityRank = sql<number>`CASE ${inboxSignals.severity}
    WHEN 'crit' THEN 0
    WHEN 'action_needed' THEN 1
    WHEN 'warn' THEN 2
    ELSE 3 END`;

  return db
    .select()
    .from(inboxSignals)
    .where(where.length > 0 ? and(...where) : undefined)
    .orderBy(severityRank, desc(inboxSignals.createdAt))
    .limit(opts.limit ?? 50);
}

export async function dismissSignal(opts: {
  id: string;
  adminUserId: string;
  ipAddress?: string | null;
}): Promise<InboxSignal> {
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(inboxSignals)
      .set({ dismissedAt: new Date(), dismissedBy: opts.adminUserId })
      .where(and(eq(inboxSignals.id, opts.id), isNull(inboxSignals.dismissedAt)))
      .returning();
    if (!updated) {
      const [exists] = await tx
        .select({ id: inboxSignals.id })
        .from(inboxSignals)
        .where(eq(inboxSignals.id, opts.id))
        .limit(1);
      if (!exists) {
        const err = new Error("Signal finnes ikke") as Error & { code: string };
        err.code = "not_found";
        throw err;
      }
      const err = new Error("Signal er allerede skjult") as Error & { code: string };
      err.code = "wrong_status";
      throw err;
    }
    await tx.insert(auditLogs).values({
      adminUser: opts.adminUserId,
      action: "inbox_signal.dismiss",
      entityType: "inbox_signal",
      entityId: updated.id,
      ipAddress: opts.ipAddress ?? null,
      details: { signalType: updated.type, title: updated.title },
    });
    return updated;
  });
}

export async function snoozeSignal(opts: {
  id: string;
  hours: number;
  adminUserId: string;
}): Promise<InboxSignal> {
  const until = new Date(Date.now() + opts.hours * 60 * 60 * 1000);
  const [updated] = await db
    .update(inboxSignals)
    .set({ snoozedUntil: until })
    .where(and(eq(inboxSignals.id, opts.id), isNull(inboxSignals.dismissedAt)))
    .returning();
  if (!updated) {
    const err = new Error("Signal finnes ikke eller er skjult") as Error & { code: string };
    err.code = "not_found";
    throw err;
  }
  return updated;
}

export function registerInboxAdminRoutes(app: Express): void {
  // GET /api/admin/inbox/signals
  app.get("/api/admin/inbox/signals", requireAdmin, async (req, res) => {
    const parse = listQuerySchema.safeParse(req.query);
    if (!parse.success) return res.status(400).json({ error: "Ugyldige filter-parametere" });
    try {
      let generated = 0;
      if (parse.data.generate === "1" || parse.data.generate === "true") {
        const r = await generateInboxSignals();
        generated = r.inserted;
      }
      // IDOR-vakt: ikke-superadmin kan ikke filtrere på en annen front
      // enn sin egen via query-param.
      const frontIdFilter = effectiveFrontIdFilter(req, parse.data.frontId);
      const signals = await listSignals({
        frontId: frontIdFilter ?? null,
        severity: parse.data.severity,
        type: parse.data.type,
        limit: parse.data.limit ?? 50,
        includeDismissed:
          parse.data.includeDismissed === "1" || parse.data.includeDismissed === "true",
      });
      // Berik dismissedBy med visningsnavn slik at UI kan vise "Skjult av X"
      // uten å gjøre N kall. Bruker en enkelt IN-spørring.
      const dismissedByIds = Array.from(
        new Set(signals.map((s) => s.dismissedBy).filter((v): v is string => !!v)),
      );
      const adminMap = new Map<string, { displayName: string | null; username: string | null }>();
      if (dismissedByIds.length > 0) {
        const adminRows = await db
          .select({ id: users.id, displayName: users.displayName, username: users.username })
          .from(users)
          .where(inArray(users.id, dismissedByIds));
        for (const a of adminRows) {
          adminMap.set(a.id, { displayName: a.displayName, username: a.username });
        }
      }
      const enriched = signals.map((s) => ({
        ...s,
        dismissedByName: s.dismissedBy
          ? adminMap.get(s.dismissedBy)?.displayName
              ?? adminMap.get(s.dismissedBy)?.username
              ?? null
          : null,
      }));
      res.json({ signals: enriched, generated, revertWindowMs: REVERT_WINDOW_MS });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("inbox-admin", `list failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente inbox-signaler" });
    }
  });

  // GET /api/admin/inbox/signals/:id/audit
  // Returnerer audit-logger for et signal (alle handlinger med
  // entityType=inbox_signal og entityId=:id) beriket med admin-navn.
  app.get("/api/admin/inbox/signals/:id/audit", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    try {
      const [signal] = await db
        .select({ id: inboxSignals.id, frontId: inboxSignals.frontId })
        .from(inboxSignals)
        .where(eq(inboxSignals.id, idParse.data))
        .limit(1);
      if (!signal) return res.status(404).json({ error: "Signal finnes ikke" });
      const v = frontScopeViolation(req, signal.frontId);
      if (v) return res.status(v.status).json(v.body);
      const rows = await db
        .select({
          id: auditLogs.id,
          adminUser: auditLogs.adminUser,
          adminUsername: users.username,
          adminDisplayName: users.displayName,
          action: auditLogs.action,
          details: auditLogs.details,
          ipAddress: auditLogs.ipAddress,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.adminUser, users.id))
        .where(and(eq(auditLogs.entityType, "inbox_signal"), eq(auditLogs.entityId, idParse.data)))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50);
      res.json({ entries: rows });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("inbox-admin", `audit fetch failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke hente audit-logg" });
    }
  });

  // POST /api/admin/inbox/signals/:id/dismiss
  app.post("/api/admin/inbox/signals/:id/dismiss", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    try {
      const [pre] = await db
        .select({ frontId: inboxSignals.frontId })
        .from(inboxSignals)
        .where(eq(inboxSignals.id, idParse.data))
        .limit(1);
      if (!pre) return res.status(404).json({ error: "Signal finnes ikke" });
      const v = frontScopeViolation(req, pre.frontId);
      if (v) return res.status(v.status).json(v.body);
      const adminUserId = req.session?.userId ?? "unknown";
      const signal = await dismissSignal({
        id: idParse.data,
        adminUserId,
        ipAddress: ipFor(req),
      });
      res.json({ signal });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "not_found") return res.status(404).json({ error: (e as Error).message });
      if (code === "wrong_status") return res.status(409).json({ error: (e as Error).message });
      logger.error("inbox-admin", `dismiss failed: ${(e as Error).message}`);
      res.status(500).json({ error: "Kunne ikke skjule signal" });
    }
  });

  // POST /api/admin/inbox/signals/:id/snooze
  app.post("/api/admin/inbox/signals/:id/snooze", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    const bodyParse = snoozeBodySchema.safeParse(req.body ?? {});
    if (!bodyParse.success) return res.status(400).json({ error: "Ugyldig body (hours: 1-168)" });
    try {
      const [pre] = await db
        .select({ frontId: inboxSignals.frontId })
        .from(inboxSignals)
        .where(eq(inboxSignals.id, idParse.data))
        .limit(1);
      if (!pre) return res.status(404).json({ error: "Signal finnes ikke" });
      const v = frontScopeViolation(req, pre.frontId);
      if (v) return res.status(v.status).json(v.body);
      const signal = await snoozeSignal({
        id: idParse.data,
        hours: bodyParse.data.hours,
        adminUserId: req.session?.userId ?? "unknown",
      });
      res.json({ signal });
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "not_found") return res.status(404).json({ error: (e as Error).message });
      logger.error("inbox-admin", `snooze failed: ${(e as Error).message}`);
      res.status(500).json({ error: "Kunne ikke snooze signal" });
    }
  });

  // POST /api/admin/inbox/signals/bulk-dismiss
  // Massehandling: skjul flere signaler i én transaksjon. Ikke-superadmin
  // kan kun skjule signaler i egen front (eller globale frontId=null).
  // Audit-log skrives én rad per signal — samme format som single-dismiss.
  app.post("/api/admin/inbox/signals/bulk-dismiss", requireAdmin, async (req, res) => {
    const parse = bulkDismissBodySchema.safeParse(req.body ?? {});
    if (!parse.success) {
      return res.status(400).json({ error: "Ugyldig body (ids: 1-200)" });
    }
    const adminUserId = req.session?.userId ?? "unknown";
    const ip = ipFor(req);
    try {
      const result = await db.transaction(async (tx) => {
        const rows = await tx
          .select({ id: inboxSignals.id, frontId: inboxSignals.frontId, dismissedAt: inboxSignals.dismissedAt, type: inboxSignals.type, title: inboxSignals.title })
          .from(inboxSignals)
          .where(inArray(inboxSignals.id, parse.data.ids));
        const eligibleIds: string[] = [];
        const skipped: { id: string; reason: string }[] = [];
        const auditPayloads: { id: string; type: string; title: string }[] = [];
        for (const id of parse.data.ids) {
          const row = rows.find((r) => r.id === id);
          if (!row) { skipped.push({ id, reason: "not_found" }); continue; }
          if (row.dismissedAt) { skipped.push({ id, reason: "already_dismissed" }); continue; }
          if (frontScopeViolation(req, row.frontId)) { skipped.push({ id, reason: "forbidden" }); continue; }
          eligibleIds.push(id);
          auditPayloads.push({ id, type: row.type, title: row.title });
        }
        if (eligibleIds.length === 0) {
          return { dismissed: 0, skipped };
        }
        // Bruk RETURNING for å vite eksakt hvilke rader som faktisk
        // ble oppdatert (race-safe mot samtidige dismiss-er).
        const updated = await tx
          .update(inboxSignals)
          .set({ dismissedAt: new Date(), dismissedBy: adminUserId })
          .where(and(inArray(inboxSignals.id, eligibleIds), isNull(inboxSignals.dismissedAt)))
          .returning({ id: inboxSignals.id });
        const updatedIds = new Set(updated.map((u) => u.id));
        for (const id of eligibleIds) {
          if (!updatedIds.has(id)) skipped.push({ id, reason: "race_already_dismissed" });
        }
        const auditRows = auditPayloads.filter((p) => updatedIds.has(p.id));
        if (auditRows.length > 0) {
          await tx.insert(auditLogs).values(
            auditRows.map((p) => ({
              adminUser: adminUserId,
              action: "inbox_signal.dismiss",
              entityType: "inbox_signal",
              entityId: p.id,
              ipAddress: ip,
              details: { signalType: p.type, title: p.title, bulk: true },
            })),
          );
        }
        return { dismissed: updated.length, skipped };
      });
      res.json(result);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("inbox-admin", `bulk-dismiss failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke skjule signaler" });
    }
  });

  // POST /api/admin/inbox/signals/bulk-snooze
  app.post("/api/admin/inbox/signals/bulk-snooze", requireAdmin, async (req, res) => {
    const parse = bulkSnoozeBodySchema.safeParse(req.body ?? {});
    if (!parse.success) {
      return res.status(400).json({ error: "Ugyldig body (ids: 1-200, hours: 1-168)" });
    }
    const until = new Date(Date.now() + parse.data.hours * 60 * 60 * 1000);
    try {
      const result = await db.transaction(async (tx) => {
        const rows = await tx
          .select({ id: inboxSignals.id, frontId: inboxSignals.frontId, dismissedAt: inboxSignals.dismissedAt })
          .from(inboxSignals)
          .where(inArray(inboxSignals.id, parse.data.ids));
        const eligibleIds: string[] = [];
        const skipped: { id: string; reason: string }[] = [];
        for (const id of parse.data.ids) {
          const row = rows.find((r) => r.id === id);
          if (!row) { skipped.push({ id, reason: "not_found" }); continue; }
          if (row.dismissedAt) { skipped.push({ id, reason: "already_dismissed" }); continue; }
          if (frontScopeViolation(req, row.frontId)) { skipped.push({ id, reason: "forbidden" }); continue; }
          eligibleIds.push(id);
        }
        if (eligibleIds.length === 0) {
          return { snoozed: 0, skipped };
        }
        const updated = await tx
          .update(inboxSignals)
          .set({ snoozedUntil: until })
          .where(and(inArray(inboxSignals.id, eligibleIds), isNull(inboxSignals.dismissedAt)))
          .returning({ id: inboxSignals.id });
        const updatedIds = new Set(updated.map((u) => u.id));
        for (const id of eligibleIds) {
          if (!updatedIds.has(id)) skipped.push({ id, reason: "race_already_dismissed" });
        }
        return { snoozed: updated.length, skipped, snoozedUntil: until.toISOString() };
      });
      res.json(result);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("inbox-admin", `bulk-snooze failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke snooze signaler" });
    }
  });

  // POST /api/admin/inbox/signals/:id/execute — delegerer til ai-copilot.
  app.post("/api/admin/inbox/signals/:id/execute", requireAdmin, async (req, res) => {
    const idParse = idSchema.safeParse(req.params.id);
    if (!idParse.success) return res.status(400).json({ error: "Ugyldig id" });
    try {
      const [signal] = await db
        .select()
        .from(inboxSignals)
        .where(eq(inboxSignals.id, idParse.data))
        .limit(1);
      if (!signal) return res.status(404).json({ error: "Signal finnes ikke" });
      const v = frontScopeViolation(req, signal.frontId);
      if (v) return res.status(v.status).json(v.body);
      // Ekstra strikt for execute: globale (frontId=null) actionable
      // signaler kan kun utføres av superadmin, siden vi ikke kan
      // verifisere at den underliggende entiteten tilhører admins front.
      if (signal.frontId === null && roleFor(req) !== "superadmin") {
        return res.status(403).json({
          error: "Globale signaler krever superadmin for utførelse",
          code: "forbidden_role",
        });
      }
      if (signal.dismissedAt) return res.status(409).json({ error: "Signal er skjult" });
      if (!signal.suggestionId) {
        return res.status(409).json({
          error: "Signalet har ingen tilknyttet handling — bruk dismiss/snooze i stedet",
          code: "no_action",
        });
      }
      const adminUserId = req.session?.userId ?? "unknown";
      const out = await executeSuggestion({
        id: signal.suggestionId,
        adminUserId,
        adminRole: roleFor(req),
        ipAddress: ipFor(req),
        overrides: (req.body as { overrides?: Record<string, unknown> } | undefined)?.overrides,
      });
      // Auto-skjul signalet siden handlingen er utført.
      const [updatedSignal] = await db
        .update(inboxSignals)
        .set({ dismissedAt: new Date(), dismissedBy: adminUserId })
        .where(eq(inboxSignals.id, signal.id))
        .returning();
      res.json({
        signal: updatedSignal,
        suggestion: out.suggestion,
        reversalToken: out.reversalToken,
        message: out.message,
        revertableUntil: out.suggestion.executedAt
          ? new Date(out.suggestion.executedAt.getTime() + REVERT_WINDOW_MS).toISOString()
          : null,
      });
    } catch (e) {
      if (e instanceof CopilotError) {
        return res.status(statusFromCopilotError(e)).json({ error: e.message, code: e.code });
      }
      const msg = e instanceof Error ? e.message : String(e);
      logger.error("inbox-admin", `execute failed: ${msg}`);
      res.status(500).json({ error: "Kunne ikke utføre handlingen" });
    }
  });
}
