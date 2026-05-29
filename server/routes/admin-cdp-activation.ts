// Task #3014 — Admin-API for CDP-aktiveringslag.
//
//  GET  /api/admin/cdp/traits/:customerId      → Computed Traits
//  POST /api/admin/cdp/traits/:customerId/refresh → tving re-build
//  GET  /api/admin/cdp/activation/telemetry    → per-destinasjon-metrics
//  POST /api/admin/cdp/activation/relay-test   → send testevent (uten å treffe destinasjoner)
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { logAudit } from "../audit";
import { requireTenantContext, tenantScopeMiddleware, type TenantContext } from "../middleware/tenant-scope";
import { getComputedTraits, refreshTraitsFor } from "../services/cdp/computed-traits";
import { getActivationTelemetry, getCustomerActivationLog, getDestinationDeliveryHealth } from "../services/cdp/activation-telemetry";
import { sql, and, eq, desc } from "drizzle-orm";
import { db } from "../db";
import { auditLogs, users } from "@shared/schema";
import { gateEvent, type ConsentPurpose } from "../services/cdp/consent-gate";
import { getEventDestinationAdapter } from "../services/cdp/destinations/events-registry";
import { requiredConsentForEvent } from "@shared/contracts/cdp-activation";
import { resendEventToDestination } from "../services/cdp/activation-relay";
import { getSystemSetting, setSystemSetting } from "../storage/fronts";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";
import { assertSafeUrl, UnsafeUrlError } from "../services/safe-url-fetch";
import {
  SNOOZE_SETTING_KEY,
  cdpDestinationAlertRecipientsSchema,
  cdpDestinationAlertTenantSchema,
  sendTestCdpDestinationAlert,
  type CdpDestinationAlertRecipients,
} from "../scheduler/cdp-destination-drift-alert";

type SnoozeMap = Record<string, string>;

async function loadSnoozeMap(): Promise<SnoozeMap> {
  const raw = await getSystemSetting<SnoozeMap>(SNOOZE_SETTING_KEY);
  if (!raw || typeof raw !== "object") return {};
  const out: SnoozeMap = {};
  const now = Date.now();
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k !== "string" || typeof v !== "string") continue;
    const ts = Date.parse(v);
    if (!Number.isFinite(ts) || ts <= now) continue;
    out[k] = v;
  }
  return out;
}

interface ScopedAdmin { ctx: TenantContext; isSuperAdmin: boolean }
function scopedAdmin(req: Request, res: Response): ScopedAdmin | null {
  const ctx = requireTenantContext(req);
  if (!ctx) { res.status(403).json({ error: "tenant_context_required" }); return null; }
  if (!ctx.tenantId && !ctx.roles.includes("platform_super_admin")) {
    res.status(403).json({ error: "tenant_required" }); return null;
  }
  return { ctx, isSuperAdmin: ctx.roles.includes("platform_super_admin") };
}

export function registerAdminCdpActivationRoutes(app: Express): void {
  // Mount tenant-scope middleware eksplisitt slik at requireTenantContext()
  // alltid kan løse en kontekst — uavhengig av registreringsrekkefølge
  // mellom denne og andre /api/admin/cdp-routes (idempotent app.use).
  app.use("/api/admin/cdp", tenantScopeMiddleware);

  app.get("/api/admin/cdp/traits/:customerId", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const traits = await getComputedTraits(req.params.customerId);
      if (!traits) return res.status(404).json({ error: "not_found" });
      if (!scope.isSuperAdmin && traits.tenantId && traits.tenantId !== scope.ctx.tenantId) {
        return res.status(404).json({ error: "not_found" });
      }
      res.json({ traits });
    } catch (err) {
      logger.error("AdminCdpActivation", "get traits failed", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  app.post("/api/admin/cdp/traits/:customerId/refresh", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      // Tenant ownership-sjekk FØR refresh — uten dette kunne admin i
      // tenant A trigge re-build (og se traits) for en kunde i tenant B.
      const existing = await getComputedTraits(req.params.customerId);
      if (!existing) return res.status(404).json({ error: "not_found" });
      if (!scope.isSuperAdmin && existing.tenantId && existing.tenantId !== scope.ctx.tenantId) {
        return res.status(404).json({ error: "not_found" });
      }
      const traits = await refreshTraitsFor(req.params.customerId);
      if (!traits) return res.status(404).json({ error: "not_found" });
      res.json({ traits });
    } catch (err) {
      logger.error("AdminCdpActivation", "refresh traits failed", { error: String(err) });
      res.status(500).json({ error: "refresh_failed" });
    }
  });

  // Task #3036 — Per-destinasjon health for Tracking-konsollen.
  // Returnerer siste vellykkede levering, delivery_rate og om
  // destinasjonen er silent/kritisk (matcher watchdog-tersklene).
  app.get("/api/admin/cdp/activation/delivery-health", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const windowMinutes = Math.min(Math.max(Number(req.query.windowMinutes) || 24 * 60, 60), 7 * 24 * 60);
    try {
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId ?? null;
      const rows = await getDestinationDeliveryHealth(tenantId, windowMinutes);
      const {
        SILENT_HOURS_THRESHOLD,
        DELIVERY_RATE_CRITICAL_THRESHOLD,
        DEFAULT_MIN_TOTAL_EVENTS,
      } = await import("../scheduler/cdp-destination-drift-alert");
      const decorated = rows.map((r) => {
        const hasTraffic = r.eventsTotal >= DEFAULT_MIN_TOTAL_EVENTS;
        const silent = hasTraffic && (r.hoursSinceLastSuccess === null || r.hoursSinceLastSuccess > SILENT_HOURS_THRESHOLD);
        const criticalDelivery = hasTraffic && r.deliveryRate < DELIVERY_RATE_CRITICAL_THRESHOLD;
        const status: "healthy" | "warning" | "silent" | "critical" =
          silent ? "silent"
            : criticalDelivery ? "critical"
              : (hasTraffic && r.deliveryRate < 0.80) ? "warning"
                : "healthy";
        return { ...r, silent, criticalDelivery, status };
      });
      const snoozes = await loadSnoozeMap();
      const decoratedWithSnooze = decorated.map((r) => ({
        ...r,
        snoozedUntil: snoozes[r.destinationId] ?? null,
      }));
      res.json({
        windowMinutes,
        thresholds: {
          silentHours: SILENT_HOURS_THRESHOLD,
          deliveryRateCritical: DELIVERY_RATE_CRITICAL_THRESHOLD,
          minTotalEvents: DEFAULT_MIN_TOTAL_EVENTS,
        },
        destinations: decoratedWithSnooze,
      });
    } catch (err) {
      logger.error("AdminCdpActivation", "delivery-health failed", { error: String(err) });
      res.status(500).json({ error: "delivery_health_failed" });
    }
  });

  app.get("/api/admin/cdp/activation/telemetry", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const windowMinutes = Math.min(Math.max(Number(req.query.windowMinutes) || 60, 5), 1440);
    try {
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId ?? null;
      const summary = await getActivationTelemetry(tenantId, windowMinutes);
      res.json({ windowMinutes, destinations: summary });
    } catch (err) {
      logger.error("AdminCdpActivation", "telemetry failed", { error: String(err) });
      res.status(500).json({ error: "telemetry_failed" });
    }
  });

  // Task #3017 — per-kunde aktiverings-historikk for kundeprofilen.
  // Returnerer siste N events pr. destinasjon med status og grunn.
  app.get("/api/admin/cdp/activation/customer/:customerId", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const customerId = req.params.customerId;
    const destinationId = typeof req.query.destinationId === "string" && req.query.destinationId.length > 0
      ? req.query.destinationId : null;
    const limit = Math.min(Math.max(Number(req.query.limitPerDestination) || 50, 1), 200);
    const parseDate = (v: unknown): Date | null => {
      if (typeof v !== "string" || !v) return null;
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? null : d;
    };
    const since = parseDate(req.query.since);
    const until = parseDate(req.query.until);
    try {
      // Tenant-scope: superadmin uten valgt tenant ser alt; ellers
      // filtreres på tenanten i scope.
      const tenantId = scope.isSuperAdmin ? null : scope.ctx.tenantId ?? null;
      const entries = await getCustomerActivationLog(customerId, tenantId, {
        destinationId, since, until, limitPerDestination: limit,
      });
      // Distincte destinasjoner (for filter-dropdown).
      const destMap = new Map<string, { destinationId: string; name: string; type: string }>();
      for (const e of entries) {
        if (!destMap.has(e.destinationId)) {
          destMap.set(e.destinationId, {
            destinationId: e.destinationId, name: e.destinationName, type: e.destinationType,
          });
        }
      }
      res.json({
        customerId,
        entries,
        destinations: Array.from(destMap.values()),
      });
    } catch (err) {
      logger.error("AdminCdpActivation", "customer activation log failed", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  const relayTestBody = z.object({
    customerId: z.string().min(1),
    eventName: z.string().min(1).max(120),
    payload: z.record(z.unknown()).optional(),
  });
  // Dry-run: konstruerer eventet, kjører consent-gate og lister
  // destinasjoner som VILLE mottatt det, uten å skrive til outboxen
  // eller kalle eksterne adaptere. Trygt å bruke i prod for å feilsøke
  // hvorfor en gitt kunde ikke mottar events.
  app.post("/api/admin/cdp/activation/relay-test", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = relayTestBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    try {
      // Tenant-scope: superadmin uten valgt tenant kan kun teste
      // tenant-agnostiske destinasjoner. Ellers bruk valgt tenant.
      const tenantId = scope.ctx.tenantId ?? null;
      const dryEvent = {
        tenantId,
        customerId: parsed.data.customerId,
        eventName: parsed.data.eventName,
        eventId: `dryrun:${parsed.data.customerId}:${Date.now()}`,
        occurredAt: new Date().toISOString(),
        payload: parsed.data.payload ?? {},
      } as never;
      const required = requiredConsentForEvent(parsed.data.eventName);
      const gate = await gateEvent(dryEvent, required as ConsentPurpose[]);
      const destRows = (await db.execute<{ id: string; tenant_id: string | null; type: string; name: string }>(sql`
        SELECT id, tenant_id, type, name
          FROM cdp_destinations
         WHERE status = 'active'
           AND (${tenantId}::text IS NULL OR tenant_id = ${tenantId} OR tenant_id IS NULL)
      `)).rows ?? [];
      const destinations = destRows
        .filter((r) => !!getEventDestinationAdapter(r.type))
        .map((r) => ({
          destinationId: r.id, tenantId: r.tenant_id, type: r.type, name: r.name,
          wouldDeliver: gate.allowed,
        }));
      res.json({
        ok: true, dryRun: true,
        eventId: dryEvent.eventId,
        consent: { allowed: gate.allowed, state: gate.state, reason: gate.reason ?? null, required },
        destinations,
      });
    } catch (err) {
      logger.error("AdminCdpActivation", "relay-test failed", { error: String(err) });
      res.status(500).json({ error: "dry_run_failed" });
    }
  });

  // Task #3031 — Manuell re-sending av ett konkret event til én destinasjon.
  // Genererer nytt eventId slik at dedupe-mekanismen ikke blokkerer,
  // men beholder kobling til opprinnelig event i audit_logs.
  // Krever ekstra bekreftelse fra klienten (confirmed: true) for å
  // hindre at knappen utløses ved uhell.
  const resendBody = z.object({
    originalEventId: z.string().min(1).max(200),
    destinationId: z.string().min(1).max(200),
    customerId: z.string().min(1).max(200),
    eventName: z.string().min(1).max(120),
    payload: z.record(z.unknown()).optional(),
    confirmed: z.boolean(),
  });
  app.post("/api/admin/cdp/activation/resend", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = resendBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    if (!parsed.data.confirmed) {
      return res.status(400).json({ error: "confirmation_required", message: "confirmed må være true" });
    }
    const { originalEventId, destinationId, customerId, eventName, payload } = parsed.data;
    try {
      // Eier-sjekk: hent kundens tenantId fra customers-tabellen og
      // kontroller at adminen har lov til å sende på vegne av denne tenanten.
      const custRows = (await db.execute<{ tenant_id: string | null }>(sql`
        SELECT tenant_id FROM customers WHERE id = ${customerId} LIMIT 1
      `)).rows ?? [];
      if (custRows.length === 0) return res.status(404).json({ error: "customer_not_found" });
      const custTenant = custRows[0].tenant_id;
      if (!scope.isSuperAdmin && custTenant && custTenant !== scope.ctx.tenantId) {
        return res.status(404).json({ error: "customer_not_found" });
      }

      // Bygg et nytt CustomerEvent med frisk UUID. Prefikset "resend:" gjør
      // det lett å skille re-sendte events fra originale i dedupe-loggen.
      const { randomUUID } = await import("node:crypto");
      const newEventId = `resend:${randomUUID()}`;
      const resendEvent = {
        tenantId: custTenant ?? scope.ctx.tenantId ?? null,
        customerId,
        eventName,
        eventId: newEventId,
        occurredAt: new Date().toISOString(),
        payload: payload ?? {},
      } as never;

      const result = await resendEventToDestination(resendEvent, destinationId);

      await logAudit(req, "cdp.event.resent", "cdp_customer_activation_log", destinationId, {
        originalEventId,
        newEventId,
        destinationId,
        customerId,
        eventName,
        delivered: result.delivered,
        status: result.status,
        reason: result.reason ?? null,
        tenantId: custTenant,
      });

      if (result.status === "not_found") {
        return res.status(404).json({ error: result.reason ?? "not_found" });
      }
      res.json({
        ok: result.delivered,
        originalEventId,
        newEventId,
        status: result.status,
        reason: result.reason ?? null,
      });
    } catch (err) {
      logger.error("AdminCdpActivation", "resend failed", { error: String(err) });
      res.status(500).json({ error: "resend_failed" });
    }
  });

  // Task #3038 — Snooze drift-/silent-varslene for én destinasjon
  // i en valgt periode (1/4/24 t). Skriver til
  // system_settings.cdp_activation_alert_snoozes som watchdog-en
  // allerede leser i loadSnoozes(). durationHours=0 fjerner snoozen.
  const snoozeBody = z.object({
    destinationId: z.string().min(1).max(200),
    durationHours: z.number().int().min(0).max(24),
  });
  // Task #3048 — Send et syntetisk drift-varsel via samme dispatch-
  // pipeline som ekte brudd bruker (Resend + Slack-webhook). Returnerer
  // pr.-kanal-status så tenant-admin kan bekrefte at oppsettet virker
  // før neste reelle hendelse. Krever ikke at noen destinasjon er
  // bruddet — dette er ren mottaker-verifikasjon.
  const alertTestBody = z.object({
    tenantId: z.string().min(1).max(200).nullable().optional(),
  });
  // Task #3053 — Per-admin rate-limit (maks 3 tester pr. minutt) for
  // alert-recipients/test. Inline token-bucket holdes adskilt fra
  // `adminRateLimit` så vi kan kjøre en mye strammere terskel uten å
  // påvirke andre admin-endepunkter. Buckets ryddes lazily ved hver tick.
  const ALERT_TEST_RL_WINDOW_MS = 60_000;
  const ALERT_TEST_RL_MAX = 3;
  const alertTestBuckets = new Map<string, number[]>();
  function tickAlertTestBucket(userId: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const hits = alertTestBuckets.get(userId) ?? [];
    while (hits.length > 0 && hits[0] <= now - ALERT_TEST_RL_WINDOW_MS) hits.shift();
    if (hits.length >= ALERT_TEST_RL_MAX) {
      const oldest = hits[0] ?? now;
      const retryAfterMs = ALERT_TEST_RL_WINDOW_MS - (now - oldest);
      alertTestBuckets.set(userId, hits);
      return { allowed: false, retryAfterSec: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
    }
    hits.push(now);
    alertTestBuckets.set(userId, hits);
    return { allowed: true, retryAfterSec: 0 };
  }

  app.post("/api/admin/cdp/activation/alert-recipients/test", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = alertTestBody.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    }
    const requestedTenant = parsed.data.tenantId ?? null;
    const tenantId = scope.isSuperAdmin
      ? (requestedTenant ?? scope.ctx.tenantId ?? null)
      : (scope.ctx.tenantId ?? null);

    // Task #3053 — Rate-limit pr. admin-bruker så en uoppmerksom
    // dobbel-klikk eller skript ikke kan spamme mottakerne med
    // testvarsler. Audit-loggen under fanger likevel forsøket.
    const adminUserId = req.session?.userId ?? "unknown";
    const rl = tickAlertTestBucket(adminUserId);
    if (!rl.allowed) {
      res.setHeader("Retry-After", String(rl.retryAfterSec));
      await logAudit(req, "cdp.alert_recipients.test_rate_limited", "cdp_alert_recipients", tenantId, {
        scope: scope.isSuperAdmin && !scope.ctx.tenantId ? "global" : "tenant",
        tenantId,
        retryAfterSec: rl.retryAfterSec,
      });
      return res.status(429).json({
        error: "rate_limited",
        message: `Maks ${ALERT_TEST_RL_MAX} testvarsler pr. minutt pr. admin. Prøv igjen om ${rl.retryAfterSec}s.`,
        retryAfterSec: rl.retryAfterSec,
      });
    }

    try {
      const result = await sendTestCdpDestinationAlert(tenantId);
      const overallOk =
        (result.email.configured ? result.email.ok : true) &&
        (result.slack.configured ? result.slack.ok : true) &&
        (result.email.configured || result.slack.configured);
      // Task #3053 — Audit-spor for hvem som sendte testvarsel og når.
      // Lagrer scope + antall mottakere + kanal-status så vi i ettertid
      // kan se om en mottaker-klage stammer fra en test eller ekte alert.
      await logAudit(req, "cdp.alert_recipients.test", "cdp_alert_recipients", tenantId, {
        scope: scope.isSuperAdmin && !scope.ctx.tenantId ? "global" : "tenant",
        tenantId,
        ok: overallOk,
        emailConfigured: result.email.configured,
        emailRecipientCount: result.email.recipients.length,
        emailOk: result.email.ok,
        slackConfigured: result.slack.configured,
        slackOk: result.slack.ok,
      });
      res.json({
        ok: overallOk,
        tenantId,
        result,
      });
    } catch (err) {
      logger.error("AdminCdpActivation", "alert test failed", { error: String(err) });
      await logAudit(req, "cdp.alert_recipients.test_failed", "cdp_alert_recipients", tenantId, {
        scope: scope.isSuperAdmin && !scope.ctx.tenantId ? "global" : "tenant",
        tenantId,
        error: String(err),
      });
      res.status(500).json({ error: "test_failed" });
    }
  });

  app.patch("/api/admin/cdp/activation/snooze", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = snoozeBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    const { destinationId, durationHours } = parsed.data;
    try {
      // Tenant-eierskaps-sjekk: vanlig admin kan kun snooze sine egne
      // destinasjoner (tenant_id match eller tenant_id IS NULL — som
      // er platform-delte). Superadmin kan snooze alle.
      const ownership = (await db.execute<{ tenant_id: string | null }>(sql`
        SELECT tenant_id FROM cdp_destinations WHERE id = ${destinationId} LIMIT 1
      `)).rows ?? [];
      if (ownership.length === 0) return res.status(404).json({ error: "not_found" });
      const ownerTenant = ownership[0].tenant_id;
      if (!scope.isSuperAdmin && ownerTenant && ownerTenant !== scope.ctx.tenantId) {
        return res.status(404).json({ error: "not_found" });
      }

      const current = (await getSystemSetting<SnoozeMap>(SNOOZE_SETTING_KEY)) ?? {};
      const next: SnoozeMap = {};
      const now = Date.now();
      // Behold kun framtidige snoozes — rydder utløpte oppføringer.
      for (const [k, v] of Object.entries(current)) {
        if (typeof k !== "string" || typeof v !== "string") continue;
        const ts = Date.parse(v);
        if (Number.isFinite(ts) && ts > now) next[k] = v;
      }
      let snoozedUntil: string | null = null;
      if (durationHours === 0) {
        delete next[destinationId];
      } else {
        snoozedUntil = new Date(now + durationHours * 60 * 60 * 1000).toISOString();
        next[destinationId] = snoozedUntil;
      }
      await setSystemSetting(SNOOZE_SETTING_KEY, next);
      res.json({ ok: true, destinationId, snoozedUntil });
    } catch (err) {
      logger.error("AdminCdpActivation", "snooze failed", { error: String(err) });
      res.status(500).json({ error: "snooze_failed" });
    }
  });

  // Task #3047 — Admin-UI for watchdog-push-mottakere. Lar tenant-admin
  // styre e-post-liste og Slack-webhook for sin egen tenant uten å
  // redigere system_settings-JSON i DB-en. Superadmin uten valgt tenant
  // styrer global-fallback. Lagring valideres med samme schema som
  // watchdog-en bruker i loadAlertRecipients().
  async function loadRecipientsConfig(): Promise<CdpDestinationAlertRecipients> {
    const raw = await getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.CDP_DESTINATION_ALERT_RECIPIENTS,
    );
    if (!raw) return { global: { email: [], slackWebhook: null }, perTenant: {} };
    const parsed = cdpDestinationAlertRecipientsSchema.safeParse(raw);
    if (!parsed.success) {
      return { global: { email: [], slackWebhook: null }, perTenant: {} };
    }
    return parsed.data;
  }

  function scopeKeyFor(scope: ScopedAdmin): { isGlobal: boolean; tenantId: string | null } {
    const tenantId = scope.ctx.tenantId ?? null;
    if (scope.isSuperAdmin && !tenantId) return { isGlobal: true, tenantId: null };
    return { isGlobal: false, tenantId };
  }

  app.get("/api/admin/cdp/activation/alert-recipients", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    try {
      const cfg = await loadRecipientsConfig();
      const { isGlobal, tenantId } = scopeKeyFor(scope);
      const recipients = isGlobal
        ? cfg.global
        : (tenantId && cfg.perTenant[tenantId]) || { email: [], slackWebhook: null };

      // Task #3053 — Slå opp siste sendte testvarsel for dette scope-et
      // (entity_id matcher tenantId, eller NULL for global). Bruker
      // composite-indeks (entity_type, entity_id, created_at desc).
      const entityIdCond = tenantId
        ? eq(auditLogs.entityId, tenantId)
        : sql`${auditLogs.entityId} IS NULL`;
      const lastTestRows = await db
        .select({
          adminUser: auditLogs.adminUser,
          createdAt: auditLogs.createdAt,
          details: auditLogs.details,
        })
        .from(auditLogs)
        .where(and(
          eq(auditLogs.action, "cdp.alert_recipients.test"),
          eq(auditLogs.entityType, "cdp_alert_recipients"),
          entityIdCond,
        ))
        .orderBy(desc(auditLogs.createdAt))
        .limit(1);

      let lastTest: {
        adminUser: string;
        adminDisplay: string | null;
        at: string;
        ok: boolean | null;
        emailRecipientCount: number | null;
        slackConfigured: boolean | null;
      } | null = null;
      if (lastTestRows.length > 0) {
        const row = lastTestRows[0];
        let adminDisplay: string | null = null;
        try {
          const [u] = await db
            .select({ displayName: users.displayName, username: users.username, email: users.email })
            .from(users)
            .where(eq(users.id, row.adminUser))
            .limit(1);
          if (u) adminDisplay = u.displayName || u.username || u.email || null;
        } catch (err) {
          logger.warn("AdminCdpActivation", "load test admin display failed", { error: String(err) });
        }
        const d = (row.details ?? {}) as Record<string, unknown>;
        lastTest = {
          adminUser: row.adminUser,
          adminDisplay,
          at: row.createdAt.toISOString(),
          ok: typeof d.ok === "boolean" ? d.ok : null,
          emailRecipientCount: typeof d.emailRecipientCount === "number" ? d.emailRecipientCount : null,
          slackConfigured: typeof d.slackConfigured === "boolean" ? d.slackConfigured : null,
        };
      }

      res.json({
        scope: isGlobal ? "global" : "tenant",
        tenantId,
        recipients,
        globalFallback: isGlobal ? null : cfg.global,
        lastTest,
      });
    } catch (err) {
      logger.error("AdminCdpActivation", "load recipients failed", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  app.put("/api/admin/cdp/activation/alert-recipients", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    const parsed = cdpDestinationAlertTenantSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "invalid", issues: parsed.error.issues });
    }
    // SSRF-vern: Slack incoming-webhook-URL må peke til et eksternt,
    // offentlig nettsted — ikke localhost, private IP-ranges eller
    // interne domener. Zod .url() validerer kun syntaks; assertSafeUrl
    // gjør den faktiske SSRF-sjekken i tråd med codebase-konvensjonen.
    if (parsed.data.slackWebhook) {
      try {
        assertSafeUrl(parsed.data.slackWebhook);
      } catch (err) {
        const msg = err instanceof UnsafeUrlError ? err.message : "Ugyldig Slack-webhook-URL";
        return res.status(400).json({ error: "invalid_slack_webhook", message: msg });
      }
    }
    try {
      const cfg = await loadRecipientsConfig();
      // Task #3050 — Superadmin kan override en spesifikk tenant uten
      // å bytte tenant-kontekst ved å sende `?tenantId=<id>`. Vanlig
      // admin styres alltid av sin egen scope; query-paramet ignoreres.
      const overrideTenantId = typeof req.query.tenantId === "string" && req.query.tenantId.length > 0
        ? req.query.tenantId
        : null;
      let isGlobal: boolean;
      let tenantId: string | null;
      if (scope.isSuperAdmin && overrideTenantId) {
        isGlobal = false;
        tenantId = overrideTenantId;
      } else {
        ({ isGlobal, tenantId } = scopeKeyFor(scope));
      }
      const isEmpty = parsed.data.email.length === 0 && !parsed.data.slackWebhook;
      let next: CdpDestinationAlertRecipients;
      if (isGlobal) {
        next = { ...cfg, global: parsed.data };
      } else {
        if (!tenantId) return res.status(403).json({ error: "tenant_required" });
        const perTenant = { ...cfg.perTenant };
        if (isEmpty) {
          delete perTenant[tenantId];
        } else {
          perTenant[tenantId] = parsed.data;
        }
        next = { ...cfg, perTenant };
      }
      // Re-valider hele payload før vi skriver til system_settings.
      const validated = cdpDestinationAlertRecipientsSchema.parse(next);
      await setSystemSetting(
        SYSTEM_SETTING_KEYS.CDP_DESTINATION_ALERT_RECIPIENTS,
        validated,
      );
      res.json({
        ok: true,
        scope: isGlobal ? "global" : "tenant",
        tenantId,
        recipients: parsed.data,
      });
    } catch (err) {
      logger.error("AdminCdpActivation", "save recipients failed", { error: String(err) });
      res.status(500).json({ error: "save_failed" });
    }
  });

  // Task #3050 — Superadmin-overview: returnerer hele recipients-
  // konfig pluss tenant-metadata (navn/slug) for hver per-tenant-
  // oppføring slik at plattform-admin kan styre alle override-er fra
  // ett sted uten å bytte tenant-kontekst. Vanlige admin-er får 403.
  app.get("/api/admin/cdp/activation/alert-recipients/all", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    if (!scope.isSuperAdmin) return res.status(403).json({ error: "superadmin_required" });
    try {
      const cfg = await loadRecipientsConfig();
      const overrideIds = Object.keys(cfg.perTenant);
      // Task #3054 — Hent ALLE tenanter (ikke bare de med override) slik
      // at plattform-admin også ser hvilke som faller på global fallback
      // og kan vurdere å opprette egne mottakere for dem.
      const allRows = (await db.execute<{ id: string; name: string; slug: string; status: string }>(sql`
        SELECT id, name, slug, status FROM tenants
      `)).rows ?? [];
      const tenantMeta = new Map<string, { name: string; slug: string; status: string }>();
      for (const r of allRows) {
        tenantMeta.set(r.id, { name: r.name, slug: r.slug, status: r.status });
      }

      // Task #3057 — Siste watchdog-varsel pr. tenant. Henter fra
      // orb_notifications der type=`cdp_destination_drift`. Nyere varsler
      // (etter denne tasken) har tenantId direkte i metadata; eldre må
      // løses ved å joine på cdp_destinations.id = metadata->>'destinationId'.
      // Task #3060 — Henter samtidig antall varsler de siste 7 dagene
      // slik at superadmin kan skille engangshendelser fra kronisk dårlig
      // leveranse uten ekstra query-rundtur.
      const lastAlertRows = (await db.execute<{ tenant_id: string; last_alert_at: Date; count_7d: string | number }>(sql`
        SELECT
          COALESCE(orb.metadata->>'tenantId', dest.tenant_id) AS tenant_id,
          MAX(orb.created_at) AS last_alert_at,
          COUNT(*) FILTER (WHERE orb.created_at > NOW() - INTERVAL '7 days') AS count_7d
        FROM orb_notifications orb
        LEFT JOIN cdp_destinations dest
          ON dest.id = orb.metadata->>'destinationId'
        WHERE orb.type = 'cdp_destination_drift'
          AND COALESCE(orb.metadata->>'tenantId', dest.tenant_id) IS NOT NULL
        GROUP BY COALESCE(orb.metadata->>'tenantId', dest.tenant_id)
      `)).rows ?? [];
      const lastAlertByTenant = new Map<string, string>();
      const alertCount7dByTenant = new Map<string, number>();
      for (const r of lastAlertRows) {
        if (r.tenant_id && r.last_alert_at) {
          lastAlertByTenant.set(r.tenant_id, new Date(r.last_alert_at).toISOString());
        }
        if (r.tenant_id) {
          const n = typeof r.count_7d === "string" ? parseInt(r.count_7d, 10) : Number(r.count_7d);
          if (Number.isFinite(n) && n > 0) alertCount7dByTenant.set(r.tenant_id, n);
        }
      }

      const perTenant = overrideIds
        .map((tid) => ({
          tenantId: tid,
          tenantName: tenantMeta.get(tid)?.name ?? null,
          tenantSlug: tenantMeta.get(tid)?.slug ?? null,
          tenantStatus: tenantMeta.get(tid)?.status ?? null,
          recipients: cfg.perTenant[tid],
          lastAlertAt: lastAlertByTenant.get(tid) ?? null,
          alertCount7d: alertCount7dByTenant.get(tid) ?? 0,
        }))
        .sort((a, b) => (a.tenantName ?? a.tenantId).localeCompare(b.tenantName ?? b.tenantId));
      const overrideSet = new Set(overrideIds);
      const withoutOverride = allRows
        .filter((r) => !overrideSet.has(r.id))
        .map((r) => ({
          tenantId: r.id,
          tenantName: r.name,
          tenantSlug: r.slug,
          tenantStatus: r.status,
          lastAlertAt: lastAlertByTenant.get(r.id) ?? null,
          alertCount7d: alertCount7dByTenant.get(r.id) ?? 0,
        }))
        .sort((a, b) => a.tenantName.localeCompare(b.tenantName));
      res.json({ global: cfg.global, perTenant, withoutOverride });
    } catch (err) {
      logger.error("AdminCdpActivation", "load all recipients failed", { error: String(err) });
      res.status(500).json({ error: "load_failed" });
    }
  });

  // Task #3059 — Returnerer de N siste cdp_destination_drift-varslene
  // for en gitt tenant, slik at superadmin-oversikten kan vise hva siste
  // varsel(er) faktisk handlet om — destinasjonsnavn, brudd-typer og
  // tidspunkt — uten å bytte tenant-kontekst og lete i Orb-historikken.
  app.get(
    "/api/admin/cdp/activation/alert-recipients/:tenantId/recent-alerts",
    requireAdmin,
    async (req, res) => {
      const scope = scopedAdmin(req, res);
      if (!scope) return;
      if (!scope.isSuperAdmin) return res.status(403).json({ error: "superadmin_required" });
      const tenantId = req.params.tenantId;
      if (!tenantId) return res.status(400).json({ error: "tenantId_required" });
      const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 20);
      try {
        const rows = (await db.execute<{
          id: string;
          title: string;
          message: string;
          severity: string;
          metadata: Record<string, unknown> | null;
          created_at: Date;
          dest_name: string | null;
          dest_type: string | null;
          dest_tenant_id: string | null;
        }>(sql`
          SELECT
            orb.id,
            orb.title,
            orb.message,
            orb.severity,
            orb.metadata,
            orb.created_at,
            dest.name AS dest_name,
            dest.type AS dest_type,
            dest.tenant_id AS dest_tenant_id
          FROM orb_notifications orb
          LEFT JOIN cdp_destinations dest
            ON dest.id = orb.metadata->>'destinationId'
          WHERE orb.type = 'cdp_destination_drift'
            AND COALESCE(orb.metadata->>'tenantId', dest.tenant_id) = ${tenantId}
          ORDER BY orb.created_at DESC
          LIMIT ${limit}
        `)).rows ?? [];

        const alerts = rows.map((r) => {
          const meta = (r.metadata ?? {}) as Record<string, unknown>;
          const destinationId = typeof meta.destinationId === "string" ? meta.destinationId : null;
          const destinationName =
            (typeof meta.destinationName === "string" && meta.destinationName) ||
            r.dest_name ||
            null;
          const destinationType =
            (typeof meta.destinationType === "string" && meta.destinationType) ||
            r.dest_type ||
            null;
          const kinds = Array.isArray(meta.kinds)
            ? meta.kinds.filter((k): k is string => typeof k === "string")
            : [];
          return {
            id: r.id,
            createdAt: new Date(r.created_at).toISOString(),
            severity: r.severity,
            title: r.title,
            message: r.message,
            destinationId,
            destinationName,
            destinationType,
            kinds,
            dropRate: typeof meta.dropRate === "number" ? meta.dropRate : null,
            successRate: typeof meta.successRate === "number" ? meta.successRate : null,
            deliveryRate: typeof meta.deliveryRate === "number" ? meta.deliveryRate : null,
            hoursSinceLastSuccess:
              typeof meta.hoursSinceLastSuccess === "number" ? meta.hoursSinceLastSuccess : null,
            totalEvents: typeof meta.totalEvents === "number" ? meta.totalEvents : null,
          };
        });
        res.json({ tenantId, alerts });
      } catch (err) {
        logger.error("AdminCdpActivation", "recent alerts failed", { error: String(err) });
        res.status(500).json({ error: "load_failed" });
      }
    },
  );

  app.delete("/api/admin/cdp/activation/alert-recipients", requireAdmin, async (req, res) => {
    const scope = scopedAdmin(req, res);
    if (!scope) return;
    if (!scope.isSuperAdmin) return res.status(403).json({ error: "superadmin_required" });
    const tenantId = typeof req.query.tenantId === "string" ? req.query.tenantId : "";
    if (!tenantId) return res.status(400).json({ error: "tenantId_required" });
    try {
      const cfg = await loadRecipientsConfig();
      if (!(tenantId in cfg.perTenant)) {
        return res.status(404).json({ error: "not_found" });
      }
      const perTenant = { ...cfg.perTenant };
      delete perTenant[tenantId];
      const validated = cdpDestinationAlertRecipientsSchema.parse({ ...cfg, perTenant });
      await setSystemSetting(
        SYSTEM_SETTING_KEYS.CDP_DESTINATION_ALERT_RECIPIENTS,
        validated,
      );
      res.json({ ok: true, tenantId });
    } catch (err) {
      logger.error("AdminCdpActivation", "delete recipients failed", { error: String(err) });
      res.status(500).json({ error: "delete_failed" });
    }
  });
}
