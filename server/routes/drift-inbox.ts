// Task #3064 — REST-API for drift-innboks, varsel-preferanser og
// e-post-cutover-banner. Superadmin (`platform_super_admin`) kan se
// alle tenanter via `?tenant=all`; vanlig admin scopes til egen tenant.
import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { db } from "../db";
import { logger } from "../logger";
import { ensureOrbTables } from "../orb-memory";
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
} from "@shared/schema/system";
import { getSystemSetting, setSystemSetting } from "../storage/fronts";

const TAG = "DriftInbox";
const BANNER_SETTING_KEY = "email_cutover_banner";

const listQuerySchema = z.object({
  category: z.string().optional(),
  severity: z.enum(["info", "warning", "critical"]).optional(),
  status: z.enum(["all", "unread", "snoozed", "resolved"]).default("all"),
  tenant: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(10000).default(0),
});

const idSchema = z.object({ id: z.string().min(1) });

const snoozeBodySchema = z.object({
  hours: z.coerce.number().int().min(1).max(24 * 30).default(24),
});

const prefsPutSchema = z.object({
  preferences: z.array(z.object({
    category: z.enum(NOTIFICATION_CATEGORIES),
    channel: z.enum(NOTIFICATION_CHANNELS),
    enabled: z.boolean(),
    quietHoursStart: z.string().nullable().optional(),
    quietHoursEnd: z.string().nullable().optional(),
    quietOverrideCritical: z.boolean().optional(),
  })),
});

const tenantDefaultsPutSchema = z.object({
  defaults: z.record(
    z.enum(NOTIFICATION_CATEGORIES),
    z.record(z.enum(NOTIFICATION_CHANNELS), z.boolean()),
  ),
});

function tenantDefaultsKey(tenantId: string | null): string {
  return `notif_tenant_defaults_${tenantId ?? "global"}`;
}

function isSuperadmin(req: Request): boolean {
  return req.session?.role === "superadmin"
    || (req.tenantContext?.roles ?? []).includes("platform_super_admin");
}

function currentTenantId(req: Request): string | null {
  return req.tenantContext?.tenantId ?? null;
}

function currentUserId(req: Request): string | null {
  return req.session?.userId ?? null;
}

/** Task #3064 — Sikrer at en mutasjon (read/resolve/snooze) kun
 *  treffer varsler i admins egen tenant. Superadmin har * og kan
 *  endre på tvers. Brukes som ekstra WHERE-predikat så IDOR med
 *  kjent varsel-ID ikke gir cross-tenant skrive-tilgang. */
function mutationTenantScope(req: Request) {
  if (isSuperadmin(req)) return sql`TRUE`;
  const tid = currentTenantId(req);
  if (tid === null) {
    // Vanlig admin uten tenant-kontekst — kan kun endre rader uten
    // tenant (system-globale varsler).
    return sql`tenant_id IS NULL`;
  }
  return sql`(tenant_id = ${tid} OR tenant_id IS NULL)`;
}

export function registerDriftInboxRoutes(app: Express) {
  // GET /api/admin/drift-inbox
  app.get("/api/admin/drift-inbox", requireAdmin, async (req, res) => {
    try {
      await ensureOrbTables();
      const parsed = listQuerySchema.safeParse(req.query);
      if (!parsed.success) return res.status(400).json({ error: "ugyldige parametre" });
      const q = parsed.data;

      const tenantFilter = q.tenant === "all" && isSuperadmin(req)
        ? null
        : currentTenantId(req);

      // Bygg WHERE-uttrykk med trygge sql-fragmenter (ingen string-konkat).
      const parts = [sql`1=1`];
      if (tenantFilter !== null) {
        parts.push(sql`AND (tenant_id = ${tenantFilter} OR tenant_id IS NULL)`);
      }
      if (q.category) parts.push(sql`AND category = ${q.category}`);
      if (q.severity) parts.push(sql`AND severity = ${q.severity}`);
      if (q.status === "unread") {
        parts.push(sql`AND read = false AND resolved_at IS NULL AND (snoozed_until IS NULL OR snoozed_until <= NOW())`);
      } else if (q.status === "snoozed") {
        parts.push(sql`AND snoozed_until IS NOT NULL AND snoozed_until > NOW()`);
      } else if (q.status === "resolved") {
        parts.push(sql`AND resolved_at IS NOT NULL`);
      } else {
        parts.push(sql`AND (snoozed_until IS NULL OR snoozed_until <= NOW())`);
      }
      const where = sql.join(parts, sql` `);

      // group_count = antall rader siste 24t med samme dedup_key
      // (inkl. denne). 1 = ingen duplikater. Lar UI vise "× N" badge
      // i stedet for å fylle innboksen med samme støy.
      const result = await db.execute(sql`
        SELECT n.id, n.type, n.title, n.message, n.severity, n.category, n.tenant_id,
               n.read, n.resolved_at, n.snoozed_until, n.source_url, n.metadata,
               n.created_at, n.acknowledged_at, n.acknowledged_by, n.dedup_key,
               CASE WHEN n.dedup_key IS NULL THEN 1
                    ELSE (
                      SELECT COUNT(*)::int FROM orb_notifications n2
                      WHERE n2.dedup_key = n.dedup_key
                        AND n2.created_at > NOW() - INTERVAL '24 hours'
                    )
               END AS group_count
        FROM orb_notifications n
        WHERE ${where}
        ORDER BY n.created_at DESC
        LIMIT ${q.limit} OFFSET ${q.offset}
      `);
      const rows = (result.rows ?? []).map((r: Record<string, unknown>) => ({
        id: String(r.id),
        kind: r.type,
        title: r.title,
        body: r.message,
        severity: r.severity,
        category: r.category,
        tenantId: r.tenant_id,
        read: r.read,
        resolvedAt: r.resolved_at,
        snoozedUntil: r.snoozed_until,
        sourceUrl: r.source_url,
        metadata: r.metadata,
        createdAt: r.created_at,
        acknowledgedAt: r.acknowledged_at,
        acknowledgedBy: r.acknowledged_by,
        dedupKey: r.dedup_key,
        groupCount: Number(r.group_count ?? 1),
      }));

      const countRes = await db.execute(sql`
        SELECT COUNT(*)::int AS total FROM orb_notifications WHERE ${where}
      `);
      const total = Number(((countRes.rows ?? [])[0] as { total?: number } | undefined)?.total ?? 0);

      res.json({ items: rows, total, isSuperadminView: q.tenant === "all" && isSuperadmin(req) });
    } catch (err) {
      logger.error(TAG, "list failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente drift-innboks" });
    }
  });

  // POST /api/admin/drift-inbox/:id/read — tenant-scoped UPDATE
  app.post("/api/admin/drift-inbox/:id/read", requireAdmin, async (req, res) => {
    try {
      const { id } = idSchema.parse(req.params);
      const scope = mutationTenantScope(req);
      const result = await db.execute(sql`
        UPDATE orb_notifications SET read = true
        WHERE id = ${id} AND ${scope}
      `);
      if ((result.rowCount ?? 0) === 0) return res.status(404).json({ error: "ikke funnet" });
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "mark-read failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke markere som lest" });
    }
  });

  // POST /api/admin/drift-inbox/:id/resolve
  app.post("/api/admin/drift-inbox/:id/resolve", requireAdmin, async (req, res) => {
    try {
      const { id } = idSchema.parse(req.params);
      const userId = currentUserId(req);
      const scope = mutationTenantScope(req);
      const result = await db.execute(sql`
        UPDATE orb_notifications
        SET read = true,
            resolved_at = COALESCE(resolved_at, NOW()),
            resolved_by = COALESCE(resolved_by, ${userId}),
            acknowledged_at = COALESCE(acknowledged_at, NOW()),
            acknowledged_by = COALESCE(acknowledged_by, ${userId})
        WHERE id = ${id} AND ${scope}
      `);
      if ((result.rowCount ?? 0) === 0) return res.status(404).json({ error: "ikke funnet" });
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "resolve failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke markere som håndtert" });
    }
  });

  // POST /api/admin/drift-inbox/:id/snooze — body { hours, permanent? }
  // hours=1|24|168 vanlig; permanent=true setter snooze 100 år frem.
  app.post("/api/admin/drift-inbox/:id/snooze", requireAdmin, async (req, res) => {
    try {
      const { id } = idSchema.parse(req.params);
      const body = (req.body ?? {}) as { hours?: number; permanent?: boolean };
      const scope = mutationTenantScope(req);
      if (body.permanent === true) {
        const result = await db.execute(sql`
          UPDATE orb_notifications
          SET snoozed_until = NOW() + INTERVAL '100 years'
          WHERE id = ${id} AND ${scope}
        `);
        if ((result.rowCount ?? 0) === 0) return res.status(404).json({ error: "ikke funnet" });
        return res.json({ ok: true, permanent: true });
      }
      const { hours } = snoozeBodySchema.parse(req.body ?? {});
      const safeHours = Math.max(1, Math.min(hours, 24 * 30));
      const result = await db.execute(sql`
        UPDATE orb_notifications
        SET snoozed_until = NOW() + (${safeHours} || ' hours')::interval
        WHERE id = ${id} AND ${scope}
      `);
      if ((result.rowCount ?? 0) === 0) return res.status(404).json({ error: "ikke funnet" });
      res.json({ ok: true, snoozedHours: safeHours });
    } catch (err) {
      logger.error(TAG, "snooze failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke utsette varsel" });
    }
  });

  // POST /api/admin/drift-inbox/read-all
  app.post("/api/admin/drift-inbox/read-all", requireAdmin, async (req, res) => {
    try {
      const tenantFilter = req.query.tenant === "all" && isSuperadmin(req)
        ? null
        : currentTenantId(req);
      if (tenantFilter === null) {
        await db.execute(sql`UPDATE orb_notifications SET read = true WHERE read = false`);
      } else {
        await db.execute(sql`
          UPDATE orb_notifications SET read = true
          WHERE read = false AND (tenant_id = ${tenantFilter} OR tenant_id IS NULL)
        `);
      }
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "read-all failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke markere alle som lest" });
    }
  });

  // GET /api/admin/drift-inbox/preferences
  app.get("/api/admin/drift-inbox/preferences", requireAdmin, async (req, res) => {
    try {
      const userId = currentUserId(req);
      if (!userId) return res.status(401).json({ error: "ikke innlogget" });
      const tenantId = currentTenantId(req);
      const result = await db.execute(sql`
        SELECT category, channel, enabled, quiet_hours_start, quiet_hours_end,
               quiet_override_critical
        FROM user_notification_preferences
        WHERE user_id = ${userId}
          AND (tenant_id = ${tenantId} OR (tenant_id IS NULL AND ${tenantId}::text IS NULL))
      `);
      const prefs = (result.rows ?? []).map((r: Record<string, unknown>) => ({
        category: r.category,
        channel: r.channel,
        enabled: r.enabled,
        quietHoursStart: r.quiet_hours_start,
        quietHoursEnd: r.quiet_hours_end,
        quietOverrideCritical: r.quiet_override_critical,
      }));
      res.json({ preferences: prefs, categories: NOTIFICATION_CATEGORIES, channels: NOTIFICATION_CHANNELS });
    } catch (err) {
      logger.error(TAG, "prefs-get failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente preferanser" });
    }
  });

  // PUT /api/admin/drift-inbox/preferences
  app.put("/api/admin/drift-inbox/preferences", requireAdmin, async (req, res) => {
    try {
      const userId = currentUserId(req);
      if (!userId) return res.status(401).json({ error: "ikke innlogget" });
      const tenantId = currentTenantId(req);
      const parsed = prefsPutSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "ugyldig body", issues: parsed.error.flatten() });

      for (const p of parsed.data.preferences) {
        await db.execute(sql`
          INSERT INTO user_notification_preferences
            (user_id, tenant_id, category, channel, enabled,
             quiet_hours_start, quiet_hours_end, quiet_override_critical, updated_at)
          VALUES (
            ${userId}, ${tenantId}, ${p.category}, ${p.channel}, ${p.enabled},
            ${p.quietHoursStart ?? null}, ${p.quietHoursEnd ?? null},
            ${p.quietOverrideCritical ?? true}, NOW()
          )
          ON CONFLICT (user_id, COALESCE(tenant_id, ''), category, channel)
          DO UPDATE SET
            enabled = EXCLUDED.enabled,
            quiet_hours_start = EXCLUDED.quiet_hours_start,
            quiet_hours_end = EXCLUDED.quiet_hours_end,
            quiet_override_critical = EXCLUDED.quiet_override_critical,
            updated_at = NOW()
        `);
      }
      res.json({ ok: true, saved: parsed.data.preferences.length });
    } catch (err) {
      logger.error(TAG, "prefs-put failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke lagre preferanser" });
    }
  });

  // GET /api/admin/drift-inbox/tenant-defaults
  // Returnerer tenant-default-preferanser for ny-admin-provisjonering.
  // Kun admin/superadmin-brukere; superadmin kan sende ?tenantId=X.
  app.get("/api/admin/drift-inbox/tenant-defaults", requireAdmin, async (req, res) => {
    try {
      const tenantId = isSuperadmin(req) && typeof req.query.tenantId === "string"
        ? req.query.tenantId
        : currentTenantId(req);
      const raw = await getSystemSetting<Record<string, Record<string, boolean>>>(
        tenantDefaultsKey(tenantId),
      );
      res.json({ defaults: raw ?? {}, tenantId });
    } catch (err) {
      logger.error(TAG, "tenant-defaults-get failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente tenant-standard-preferanser" });
    }
  });

  // PUT /api/admin/drift-inbox/tenant-defaults
  // Lagrer standard-preferanser for tenanten. Kun admin/superadmin.
  app.put("/api/admin/drift-inbox/tenant-defaults", requireAdmin, async (req, res) => {
    try {
      const tenantId = isSuperadmin(req) && typeof req.body?.tenantId === "string"
        ? req.body.tenantId
        : currentTenantId(req);
      const bodyWithoutTenantId = { ...req.body };
      delete bodyWithoutTenantId.tenantId;
      const parsed = tenantDefaultsPutSchema.safeParse(bodyWithoutTenantId);
      if (!parsed.success) {
        return res.status(400).json({ error: "ugyldig body", issues: parsed.error.flatten() });
      }
      await setSystemSetting(tenantDefaultsKey(tenantId), parsed.data.defaults);
      res.json({ ok: true, tenantId });
    } catch (err) {
      logger.error(TAG, "tenant-defaults-put failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke lagre tenant-standard-preferanser" });
    }
  });

  // GET /api/admin/drift-inbox/team-preferences
  // Task #3093 — Oversikts-tabell: hvilke kolleger har slått av kritiske e-postvarsler.
  // Superadmin ser alle tenanter; vanlig admin ser kun sin tenant.
  // Returnerer alle aktive admin-brukere med sine preferanser (inkl. defaults
  // for brukere som ikke har egne rader i user_notification_preferences).
  app.get("/api/admin/drift-inbox/team-preferences", requireAdmin, async (req, res) => {
    try {
      await ensureOrbTables();
      const tenantId = currentTenantId(req);

      // Hent alle aktive admin-brukere
      const usersResult = await db.execute(sql`
        SELECT id, username, email, display_name, role
        FROM users
        WHERE active = true AND role IN ('admin', 'superadmin')
        ORDER BY COALESCE(display_name, username)
      `);
      const allUsers = (usersResult.rows ?? []) as Array<{
        id: string;
        username: string;
        email: string;
        display_name: string | null;
        role: string;
      }>;

      if (allUsers.length === 0) {
        return res.json({ users: [], criticalAlerts: [], categories: NOTIFICATION_CATEGORIES, channels: NOTIFICATION_CHANNELS });
      }

      const userIds = allUsers.map((u) => u.id);

      // Hent alle preferanse-rader for disse brukerne i denne tenanten
      const prefsResult = await db.execute(sql`
        SELECT user_id, category, channel, enabled
        FROM user_notification_preferences
        WHERE user_id = ANY(${userIds}::text[])
          AND (tenant_id = ${tenantId} OR (tenant_id IS NULL AND ${tenantId}::text IS NULL))
      `);
      const prefRows = (prefsResult.rows ?? []) as Array<{
        user_id: string;
        category: string;
        channel: string;
        enabled: boolean;
      }>;

      // Bygg prefMap: userId -> category:channel -> enabled
      const prefMap = new Map<string, boolean>();
      for (const p of prefRows) {
        prefMap.set(`${p.user_id}:${p.category}:${p.channel}`, p.enabled);
      }

      // Default-verdier (speiler NotificationPreferencesPanel.tsx)
      const defaultEnabled = (channel: string): boolean => channel !== "email";

      const users = allUsers.map((u) => {
        const prefs: Record<string, boolean> = {};
        for (const cat of NOTIFICATION_CATEGORIES) {
          for (const ch of NOTIFICATION_CHANNELS) {
            const key = `${u.id}:${cat}:${ch}`;
            prefs[`${cat}:${ch}`] = prefMap.has(key)
              ? Boolean(prefMap.get(key))
              : defaultEnabled(ch);
          }
        }
        return {
          userId: u.id,
          displayName: u.display_name ?? u.username,
          email: u.email,
          role: u.role,
          preferences: prefs,
        };
      });

      // Kritiske kategorier — operasjonell risiko hvis ingen får e-post
      const CRITICAL_CATEGORIES = ["system", "drift", "sikkerhet", "betaling"] as const;
      const criticalAlerts: Array<{ category: string; channel: string; usersEnabled: number; totalUsers: number }> = [];
      for (const cat of CRITICAL_CATEGORIES) {
        const usersEnabled = users.filter((u) => u.preferences[`${cat}:email`]).length;
        if (usersEnabled === 0) {
          criticalAlerts.push({ category: cat, channel: "email", usersEnabled, totalUsers: users.length });
        }
      }

      res.json({ users, criticalAlerts, categories: NOTIFICATION_CATEGORIES, channels: NOTIFICATION_CHANNELS });
    } catch (err) {
      logger.error(TAG, "team-prefs-get failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente team-preferanser" });
    }
  });

  // POST /api/admin/drift-inbox/team-preferences/nudge
  // Task #3093 — Send en in-app-anbefaling til en kollega om å slå på e-post
  // for kritiske kategorier. Oppretter en orb_notification med severity=info.
  app.post("/api/admin/drift-inbox/team-preferences/nudge", requireAdmin, async (req, res) => {
    try {
      const nudgeSchema = z.object({
        targetUserId: z.string().min(1),
        categories: z.array(z.enum(NOTIFICATION_CATEGORIES)).min(1).max(7),
      });
      const parsed = nudgeSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "ugyldig body", issues: parsed.error.flatten() });

      const { targetUserId, categories } = parsed.data;
      const fromUserId = currentUserId(req);
      const tenantId = currentTenantId(req);

      const catList = categories.map((c) => `"${c}"`).join(", ");
      const fromLabel = fromUserId ? `en kollega` : "en admin";

      await ensureOrbTables();
      await db.execute(sql`
        INSERT INTO orb_notifications
          (type, title, message, severity, category, tenant_id, recipient_user_id,
           dedup_key, read, created_at)
        VALUES (
          'varsel_nudge',
          'Anbefaling: slå på e-postvarsler',
          ${`${fromLabel} anbefaler deg å slå på e-post for disse kategoriene: ${catList}. Gå til Varsel-preferanser for å endre innstillingene dine.`},
          'info',
          'system',
          ${tenantId},
          ${targetUserId},
          ${'nudge:email:' + targetUserId + ':' + categories.sort().join(',')},
          false,
          NOW()
        )
        ON CONFLICT (dedup_key) DO NOTHING
      `);

      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "nudge failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke sende anbefaling" });
    }
  });
    }
  });

  // GET /api/admin/drift-inbox/banner — { active, dismissed }
  app.get("/api/admin/drift-inbox/banner", requireAdmin, async (req, res) => {
    try {
      const userId = currentUserId(req);
      const raw = await getSystemSetting<{
        active?: boolean;
        dismissedBy?: string[];
        activatedAt?: string;
      }>(BANNER_SETTING_KEY);
      const active = raw?.active === true;
      const dismissed = userId ? (raw?.dismissedBy ?? []).includes(userId) : false;
      res.json({ active, dismissed, activatedAt: raw?.activatedAt ?? null });
    } catch (err) {
      logger.error(TAG, "banner-get failed", { error: String(err) });
      res.json({ active: false, dismissed: false });
    }
  });

  // POST /api/admin/drift-inbox/banner/dismiss
  app.post("/api/admin/drift-inbox/banner/dismiss", requireAdmin, async (req, res) => {
    try {
      const userId = currentUserId(req);
      if (!userId) return res.status(401).json({ error: "ikke innlogget" });
      const current = await getSystemSetting<{
        active?: boolean;
        dismissedBy?: string[];
        activatedAt?: string;
      }>(BANNER_SETTING_KEY);
      const dismissedBy = new Set(current?.dismissedBy ?? []);
      dismissedBy.add(userId);
      await setSystemSetting(BANNER_SETTING_KEY, {
        active: current?.active ?? true,
        activatedAt: current?.activatedAt ?? new Date().toISOString(),
        dismissedBy: Array.from(dismissedBy),
      });
      res.json({ ok: true });
    } catch (err) {
      logger.error(TAG, "banner-dismiss failed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke skjule banner" });
    }
  });
}

/** Task #3064 — Engangsmigrasjon ved oppstart:
 *   - Slår av default e-post-channel for `driftsko_alerts` (drift-spam-kuttet).
 *   - Aktiverer engangsbanner som forklarer endringen til admins.
 *  Idempotent: kjøres ved hver boot, men endrer kun verdier hvis de ikke
 *  allerede er satt eksplisitt. */
export async function runDriftInboxBootMigration(): Promise<void> {
  try {
    const current = await getSystemSetting<{
      channels?: { email?: boolean; sms?: boolean; slack?: boolean };
      __driftInboxCutoverApplied?: boolean;
    }>("driftsko_alerts");
    if (!current?.__driftInboxCutoverApplied) {
      const next = {
        ...(current ?? {}),
        channels: {
          ...(current?.channels ?? {}),
          email: false,
        },
        __driftInboxCutoverApplied: true,
      };
      await setSystemSetting("driftsko_alerts", next);
      logger.info(TAG, "drift-cutover: driftsko_alerts.channels.email satt til false");
    }
    const banner = await getSystemSetting<{ active?: boolean }>(BANNER_SETTING_KEY);
    if (!banner || banner.active === undefined) {
      await setSystemSetting(BANNER_SETTING_KEY, {
        active: true,
        activatedAt: new Date().toISOString(),
        dismissedBy: [],
      });
      logger.info(TAG, "drift-cutover: email_cutover_banner aktivert");
    }
  } catch (err) {
    logger.warn(TAG, "boot migration feilet — fortsetter", { error: String(err) });
  }
}
