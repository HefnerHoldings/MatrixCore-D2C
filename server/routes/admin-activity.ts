// Task #2280 — Samlet aktivitetslogg ("Innsikt → Aktivitet").
//
// Aggregerer hendelser fra flere audit-tabeller til én kronologisk strøm
// med felles event-shape. Kildene er:
//   - audit_logs            (admin-handlinger, generisk)
//   - admin_audit_log       (tilgangs-logg / sikkerhets-hendelser)
//   - connector_audit_log   (connector-livssyklus)
//   - bundle_audit_log      (bundle-mutasjoner)
//   - ai_audit_logs         (AI-forslag/handlinger)
//   - order_events          (ordre-tidslinje)
//
// Eksponerer:
//   GET  /api/admin/activity            (filtrert feed + paginering)
//   GET  /api/admin/activity?format=csv (CSV-eksport av filtrert feed)
//   GET  /api/admin/activity/sources    (liste over tilgjengelige kilder)
//   GET  /api/admin/activity/retention  (gjeldende retention-konfig)
//   PUT  /api/admin/activity/retention  (oppdater retention-konfig)
//
// Per-entitet historikk: bruk `?entityType=X&entityId=Y` for å hente alle
// hendelser knyttet til én entitet på tvers av kildene.

import type { Express, Request } from "express";
import { z } from "zod";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { requireAdmin, requireAuditAccess, type AuditAccessRequest } from "../auth";
import {
  getActivityLogRetentionSettings,
  updateActivityLogRetentionSettings,
  ACTIVITY_LOG_RETENTION_MIN_DAYS,
  ACTIVITY_LOG_RETENTION_MAX_DAYS,
} from "../scheduler/activity-log-prune";

type ActivitySource =
  | "audit_logs"
  | "admin_audit_log"
  | "connector_audit_log"
  | "bundle_audit_log"
  | "ai_audit_logs"
  | "order_events";

interface ActivityEvent {
  id: string;
  source: ActivitySource;
  occurredAt: string;
  actorType: "admin" | "system" | "ai" | "customer" | "connector" | "unknown";
  actorId: string | null;
  actorLabel: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  entityLabel: string | null;
  frontId: string | null;
  ipAddress: string | null;
  summary: string;
  details: Record<string, unknown> | null;
}

const SOURCES: ActivitySource[] = [
  "audit_logs",
  "admin_audit_log",
  "connector_audit_log",
  "bundle_audit_log",
  "ai_audit_logs",
  "order_events",
];

const filterSchema = z.object({
  sources: z.array(z.enum(SOURCES as [ActivitySource, ...ActivitySource[]])).optional(),
  actorType: z.string().optional(),
  actorId: z.string().optional(),
  action: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  frontId: z.string().optional(),
  search: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});

function parseSources(raw: unknown): ActivitySource[] | undefined {
  if (!raw) return undefined;
  const list = String(raw).split(",").map((s) => s.trim()).filter(Boolean) as ActivitySource[];
  const valid = list.filter((s) => SOURCES.includes(s));
  return valid.length > 0 ? valid : undefined;
}

// Bygger SELECT-uttrykk per kilde-tabell, normalisert til samme kolonne-
// rekkefølge: source, id, occurred_at, actor_type, actor_id, actor_label,
// action, entity_type, entity_id, entity_label, front_id, ip_address,
// summary, details. Strenge typer cast-es til text for stabil UNION.
function selectsForSources(sources: ActivitySource[]): string[] {
  const parts: string[] = [];
  for (const src of sources) {
    if (src === "audit_logs") {
      parts.push(`SELECT
        'audit_logs'::text AS source,
        a.id::text AS id,
        a.created_at AS occurred_at,
        CASE WHEN u.id IS NULL THEN 'system' ELSE 'admin' END AS actor_type,
        a.admin_user::text AS actor_id,
        COALESCE(u.display_name, u.username, NULLIF(a.admin_user, '')) AS actor_label,
        a.action::text AS action,
        a.entity_type::text AS entity_type,
        a.entity_id::text AS entity_id,
        NULL::text AS entity_label,
        NULL::text AS front_id,
        a.ip_address::text AS ip_address,
        (a.action || ' · ' || a.entity_type || COALESCE(' #' || LEFT(a.entity_id, 8), ''))::text AS summary,
        a.details AS details
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.admin_user`);
    } else if (src === "admin_audit_log") {
      parts.push(`SELECT
        'admin_audit_log'::text AS source,
        a.id::text AS id,
        a.created_at AS occurred_at,
        CASE WHEN u.id IS NULL THEN 'system' ELSE 'admin' END AS actor_type,
        a.user_id::text AS actor_id,
        COALESCE(u.display_name, u.username, NULLIF(a.user_id, '')) AS actor_label,
        (COALESCE(a.method, '') || ' ' || a.endpoint)::text AS action,
        a.resource_type::text AS entity_type,
        a.resource_id::text AS entity_id,
        NULL::text AS entity_label,
        a.front_id::text AS front_id,
        a.ip_address::text AS ip_address,
        (a.outcome || ' · ' || a.reason)::text AS summary,
        a.details AS details
      FROM admin_audit_log a
      LEFT JOIN users u ON u.id = a.user_id`);
    } else if (src === "connector_audit_log") {
      parts.push(`SELECT
        'connector_audit_log'::text AS source,
        c.id::text AS id,
        c.created_at AS occurred_at,
        CASE WHEN u.id IS NULL THEN 'connector' ELSE 'admin' END AS actor_type,
        c.actor_user_id::text AS actor_id,
        COALESCE(u.display_name, u.username, 'Connector') AS actor_label,
        c.action::text AS action,
        'connector'::text AS entity_type,
        c.connector_id::text AS entity_id,
        NULL::text AS entity_label,
        NULL::text AS front_id,
        NULL::text AS ip_address,
        ('Connector · ' || c.action)::text AS summary,
        c.details AS details
      FROM connector_audit_log c
      LEFT JOIN users u ON u.id = c.actor_user_id`);
    } else if (src === "bundle_audit_log") {
      parts.push(`SELECT
        'bundle_audit_log'::text AS source,
        b.id::text AS id,
        b.created_at AS occurred_at,
        CASE WHEN u.id IS NULL THEN 'system' ELSE 'admin' END AS actor_type,
        b.actor::text AS actor_id,
        COALESCE(u.display_name, u.username, NULLIF(b.actor, '')) AS actor_label,
        b.action::text AS action,
        'bundle'::text AS entity_type,
        b.bundle_id::text AS entity_id,
        b.bundle_sku::text AS entity_label,
        NULL::text AS front_id,
        NULL::text AS ip_address,
        ('Bundle · ' || b.action || COALESCE(' (' || b.bundle_sku || ')', ''))::text AS summary,
        b.diff AS details
      FROM bundle_audit_log b
      LEFT JOIN users u ON u.id = b.actor`);
    } else if (src === "ai_audit_logs") {
      parts.push(`SELECT
        'ai_audit_logs'::text AS source,
        ai.id::text AS id,
        ai.created_at AS occurred_at,
        'ai'::text AS actor_type,
        NULL::text AS actor_id,
        'AI'::text AS actor_label,
        ai.action::text AS action,
        'article'::text AS entity_type,
        ai.article_id::text AS entity_id,
        ai.suggestion_type::text AS entity_label,
        NULL::text AS front_id,
        NULL::text AS ip_address,
        ('AI · ' || ai.action || COALESCE(' (' || ai.suggestion_type || ')', ''))::text AS summary,
        jsonb_build_object(
          'wasApplied', ai.was_applied,
          'suggestionPreview', LEFT(COALESCE(ai.suggestion_preview, ''), 280)
        ) AS details
      FROM ai_audit_logs ai`);
    } else if (src === "order_events") {
      parts.push(`SELECT
        'order_events'::text AS source,
        oe.id::text AS id,
        oe.created_at AS occurred_at,
        CASE WHEN u.id IS NULL THEN 'system' ELSE 'admin' END AS actor_type,
        oe.actor_id::text AS actor_id,
        COALESCE(u.display_name, u.username, oe.actor_email, 'System') AS actor_label,
        oe.kind::text AS action,
        'order'::text AS entity_type,
        oe.order_id::text AS entity_id,
        NULL::text AS entity_label,
        NULL::text AS front_id,
        NULL::text AS ip_address,
        ('Ordre · ' || oe.kind)::text AS summary,
        oe.payload AS details
      FROM order_events oe
      LEFT JOIN users u ON u.id = oe.actor_id`);
    }
  }
  return parts;
}

function buildWhereSql(filters: z.infer<typeof filterSchema>) {
  const fragments: ReturnType<typeof sql>[] = [];
  if (filters.actorType) fragments.push(sql`actor_type = ${filters.actorType}`);
  if (filters.actorId) fragments.push(sql`actor_id = ${filters.actorId}`);
  if (filters.action) fragments.push(sql`action ILIKE ${`%${filters.action}%`}`);
  if (filters.entityType) fragments.push(sql`entity_type = ${filters.entityType}`);
  if (filters.entityId) fragments.push(sql`entity_id = ${filters.entityId}`);
  if (filters.frontId) fragments.push(sql`front_id = ${filters.frontId}`);
  if (filters.startDate) fragments.push(sql`occurred_at >= ${new Date(filters.startDate)}`);
  if (filters.endDate) fragments.push(sql`occurred_at <= ${new Date(filters.endDate)}`);
  if (filters.search) {
    const q = `%${filters.search}%`;
    fragments.push(sql`(action ILIKE ${q} OR COALESCE(actor_label,'') ILIKE ${q} OR COALESCE(entity_id,'') ILIKE ${q} OR COALESCE(entity_label,'') ILIKE ${q} OR summary ILIKE ${q})`);
  }
  if (fragments.length === 0) return sql``;
  return sql` WHERE ${sql.join(fragments, sql` AND `)}`;
}

async function queryActivity(filters: z.infer<typeof filterSchema>, unmasked: boolean): Promise<{ events: ActivityEvent[]; total: number }> {
  const sources = filters.sources && filters.sources.length > 0 ? filters.sources : SOURCES;
  const selects = selectsForSources(sources);
  if (selects.length === 0) return { events: [], total: 0 };

  const unionSql = sql.join(selects.map((s) => sql.raw(s)), sql` UNION ALL `);
  const where = buildWhereSql(filters);
  const limit = filters.limit;
  const offset = filters.offset;

  const dataQuery = sql`WITH activity AS (${unionSql}) SELECT * FROM activity${where} ORDER BY occurred_at DESC NULLS LAST LIMIT ${limit} OFFSET ${offset}`;
  const countQuery = sql`WITH activity AS (${unionSql}) SELECT COUNT(*)::bigint AS total FROM activity${where}`;

  const [dataRes, countRes] = await Promise.all([
    db.execute(dataQuery),
    db.execute(countQuery),
  ]);

  const rawRows = (dataRes as unknown as { rows?: Record<string, unknown>[] }).rows ?? (dataRes as unknown as Record<string, unknown>[]);
  const rawCount = (countRes as unknown as { rows?: Record<string, unknown>[] }).rows ?? (countRes as unknown as Record<string, unknown>[]);
  const totalRow = Array.isArray(rawCount) ? rawCount[0] : undefined;
  const total = totalRow ? Number((totalRow as Record<string, unknown>).total ?? 0) : 0;

  const events: ActivityEvent[] = (rawRows as Record<string, unknown>[]).map((r) => {
    const rawIp = r.ip_address == null ? null : String(r.ip_address);
    const rawActorLabel = r.actor_label == null ? null : String(r.actor_label);
    const rawEntityLabel = r.entity_label == null ? null : String(r.entity_label);
    const rawEntityId = r.entity_id == null ? null : String(r.entity_id);
    const rawEntityType = r.entity_type == null ? null : String(r.entity_type);
    const rawDetails = (r.details as Record<string, unknown> | null) ?? null;
    const rawSummary = String(r.summary ?? "");

    return {
      id: String(r.id),
      source: r.source as ActivitySource,
      occurredAt: r.occurred_at instanceof Date ? r.occurred_at.toISOString() : String(r.occurred_at ?? ""),
      actorType: (r.actor_type as ActivityEvent["actorType"]) ?? "unknown",
      actorId: r.actor_id == null ? null : String(r.actor_id),
      actorLabel: unmasked ? rawActorLabel : maskEmailIfPresent(rawActorLabel),
      action: String(r.action ?? ""),
      entityType: rawEntityType,
      entityId: unmasked ? rawEntityId : maskEntityIdForType(rawEntityType, rawEntityId),
      entityLabel: unmasked ? rawEntityLabel : maskEmailIfPresent(rawEntityLabel),
      frontId: r.front_id == null ? null : String(r.front_id),
      ipAddress: rawIp == null ? null : (unmasked ? maskIp(rawIp) : maskIpStrict(rawIp)),
      summary: unmasked ? rawSummary : maskTextPii(rawSummary),
      details: unmasked ? rawDetails : scrubDetailsPii(rawDetails),
    };
  });

  return { events, total };
}

// Standard-maskering (vises også til `audit:read`-brukere): skjul siste oktett
// av IPv4 og host-delen av IPv6. Kunde-IDer og e-post er bevart.
function maskIp(ip: string): string {
  if (!ip) return ip;
  const v4 = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/;
  const m = ip.match(v4);
  if (m) return `${m[1]}.x`;
  if (ip.includes(":")) {
    const parts = ip.split(":");
    if (parts.length > 2) return `${parts.slice(0, 2).join(":")}:…`;
  }
  return ip;
}

// Task #2286 — Strengere PII-maskering for vanlige admins uten `audit:read`.
// Vi skjuler hele IPen, hash-ish'er e-post, kunde-IDer og scrubber JSONB-
// payloaden så vi ikke lekker felter som `email`, `phone`, `address` osv.
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/g;
const PII_KEY_RE = /(email|e_?post|phone|telefon|mobil|address|adresse|street|gate|postnr|postal|zip|city|by|country|land|ssn|fnr|dnr|personnr|tax_?id|orgnr|firstname|fornavn|lastname|etternavn|fullname|birth|fødsel|ip|ip_?address|customer_?id|customerid)/i;

function maskEmail(value: string): string {
  const at = value.indexOf("@");
  if (at < 1) return "***";
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const head = local.slice(0, 1);
  const dot = domain.lastIndexOf(".");
  const tld = dot >= 0 ? domain.slice(dot) : "";
  return `${head}***@***${tld}`;
}

function maskEmailIfPresent(value: string | null): string | null {
  if (value == null) return null;
  return value.replace(EMAIL_RE, (m) => maskEmail(m));
}

function maskTextPii(value: string): string {
  return value
    .replace(EMAIL_RE, (m) => maskEmail(m))
    .replace(PHONE_RE, "***");
}

function maskIpStrict(_ip: string): string {
  return "***";
}

function maskEntityIdForType(entityType: string | null, entityId: string | null): string | null {
  if (entityId == null) return null;
  if (!entityType) return entityId;
  const t = entityType.toLowerCase();
  // Kunde-ID, brukere, abonnement og kontakter er PII-koblede; vis bare en kort
  // prefiks så loggen fortsatt er navigerbar uten å avsløre hele IDen.
  if (["customer", "customers", "user", "users", "subscriber", "subscription", "contact", "lead"].includes(t)) {
    return entityId.length > 8 ? `${entityId.slice(0, 4)}…` : "***";
  }
  return entityId;
}

function scrubDetailsPii(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  const scrubbed = scrubValue(value, 0);
  if (scrubbed && typeof scrubbed === "object" && !Array.isArray(scrubbed)) {
    return scrubbed as Record<string, unknown>;
  }
  return { value: scrubbed } as Record<string, unknown>;
}

function scrubValue(value: unknown, depth: number): unknown {
  if (depth > 6) return "[…]";
  if (value == null) return value;
  if (typeof value === "string") return maskTextPii(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (PII_KEY_RE.test(k)) {
        out[k] = "***";
      } else {
        out[k] = scrubValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function csvEscape(v: unknown): string {
  if (v == null) return "";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function eventsToCsv(events: ActivityEvent[]): string {
  const header = [
    "occurredAt", "source", "actorType", "actorLabel", "action",
    "entityType", "entityId", "entityLabel", "frontId", "ipAddress", "summary",
  ];
  const lines = [header.join(",")];
  for (const e of events) {
    lines.push([
      e.occurredAt, e.source, e.actorType, e.actorLabel ?? "", e.action,
      e.entityType ?? "", e.entityId ?? "", e.entityLabel ?? "",
      e.frontId ?? "", e.ipAddress ?? "", e.summary,
    ].map(csvEscape).join(","));
  }
  return lines.join("\n");
}

export function registerAdminActivityRoutes(app: Express): void {
  app.get("/api/admin/activity/sources", requireAuditAccess, async (_req, res) => {
    res.json({ sources: SOURCES });
  });

  app.get("/api/admin/activity/retention", requireAdmin, async (_req, res) => {
    try {
      const settings = await getActivityLogRetentionSettings();
      res.json({
        ...settings,
        bounds: {
          minDays: ACTIVITY_LOG_RETENTION_MIN_DAYS,
          maxDays: ACTIVITY_LOG_RETENTION_MAX_DAYS,
        },
      });
    } catch (err) {
      logger.error("ActivityLog", "Kunne ikke hente retention", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente retention" });
    }
  });

  app.put("/api/admin/activity/retention", requireAdmin, async (req: Request, res) => {
    try {
      const input = z.object({
        retentionDays: z.number().int().min(ACTIVITY_LOG_RETENTION_MIN_DAYS).max(ACTIVITY_LOG_RETENTION_MAX_DAYS),
      }).parse(req.body);
      const u = (req as Request & { user?: { id?: string } }).user;
      const next = await updateActivityLogRetentionSettings(input, u?.id ?? null);
      res.json(next);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig input", details: err.flatten() });
      }
      logger.error("ActivityLog", "Kunne ikke oppdatere retention", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke oppdatere retention" });
    }
  });

  app.get("/api/admin/activity", requireAuditAccess, async (req, res) => {
    try {
      const sources = parseSources(req.query.sources);
      const parsed = filterSchema.parse({
        ...req.query,
        sources,
      });
      const wantsCsv = (req.query.format as string | undefined) === "csv";
      const effective = wantsCsv ? { ...parsed, limit: 5000, offset: 0 } : parsed;
      const unmasked = (req as AuditAccessRequest).hasAuditRead === true;
      const { events, total } = await queryActivity(effective, unmasked);
      if (wantsCsv) {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", `attachment; filename="aktivitet-${new Date().toISOString().slice(0, 10)}.csv"`);
        return res.send(eventsToCsv(events));
      }
      res.json({ events, total, limit: parsed.limit, offset: parsed.offset, masked: !unmasked });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ error: "Ugyldig filter", details: err.flatten() });
      }
      logger.error("ActivityLog", "Kunne ikke hente aktivitets-feed", { error: String(err) });
      res.status(500).json({ error: "Kunne ikke hente aktivitets-feed" });
    }
  });
}
