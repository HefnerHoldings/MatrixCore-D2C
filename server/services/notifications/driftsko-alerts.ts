// Task #437 — Aktiv varsling for driftskø-jobber.
//
// Bakgrunns-jobben kjøres fra `runQuickTasks` i scheduleren hvert 5. min, men
// selv-throttler til hvert ~minutt. For hver tikk:
//   1. Skanner `schedule_runs` for nye `failed`-rader (completedAt innenfor
//      lookback-vinduet).
//   2. Skanner `source_health_checks` for kilder med siste status = `crit`.
//   3. Skanner `woo_sync_log` for `pending`/`running`-rader som har stått fast
//      lenger enn terskel-min.
//
// For hvert funn dispatcher vi e-post (Resend) og/eller SMS (Twilio) til
// mottakere konfigurert i `system_settings.driftsko_alerts`. Dedup-logikk via
// en lett `driftsko_alert_dispatches`-tabell sikrer at samme feil ikke varsler
// gjentatte ganger innen et konfigurerbart vindu (default 30 min).

import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../../db";
import { logger } from "../../logger";
import { storage } from "../../storage";
import { SYSTEM_SETTING_KEYS } from "@shared/schema/fronts";

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export const driftskoAlertChannelSchema = z.object({
  email: z.boolean().default(true),
  sms: z.boolean().default(false),
  // Task #2384 — Slack-webhook som varsel-kanal. URL ligger i recipients.slack.
  slack: z.boolean().default(false),
});

export const driftskoAlertRecipientsSchema = z.object({
  email: z.array(z.string().email()).default([]),
  sms: z.array(z.string().min(4)).default([]),
  // Task #2384 — Slack incoming webhook URL-er. Vi støtter standard
  // `https://hooks.slack.com/services/...` (eller andre incoming-webhook-
  // tjenester) — ingen OAuth, kun POST {text, blocks} til URL-en.
  slack: z.array(z.string().url()).default([]),
});

export const driftskoAlertThresholdsSchema = z.object({
  // Hvor langt tilbake vi ser etter feilede schedule_runs (minutter).
  scheduleRunLookbackMinutes: z.number().int().min(1).max(1440).default(60),
  // Slå på/av varsling for source_health ok→crit-overganger.
  sourceHealthCriticalEnabled: z.boolean().default(true),
  // Antall minutter en woo-sync må stå i pending/running før den regnes som
  // "fastlåst" og varsles. Skal være > forventet sync-varighet.
  wooSyncStuckMinutes: z.number().int().min(1).max(720).default(30),
  // Task #447: hvor mange timer etter expectedArrivalDate vi venter før vi
  // varsler om en savnet PSP-utbetaling (default 24t = neste virkedag).
  payoutMissingHours: z.number().int().min(1).max(168).default(24),
  // Task #447: hvor mange timer før evidenceDueBy vi varsler om en
  // dispute-frist som nærmer seg (default 72t = 3 dager).
  disputeDeadlineLeadHours: z.number().int().min(1).max(336).default(72),
  // Task #1073: hvor gammel `fronts.checkout_last_success_at` får være før
  // vi anser fronten som "stille" og varsler. Default 2t = fanger silent
  // regresjoner (rotert webhook-secret etc.) før de står hele dagen.
  frontCheckoutStaleHours: z.number().int().min(1).max(168).default(2),
  // Task #1073: en aktiv front med null trafikk skal ikke spamme
  // operatøren. Vi krever minst én betalt ordre i dette vinduet for at
  // stale-varselet skal fyre. Default 24t.
  frontCheckoutTrafficLookbackHours: z.number().int().min(1).max(168).default(24),
  // Task #2384 — Sync-feilrate-monitor. Sjekker channel_sync_jobs og
  // woo_sync_log over rullerende vindu og varsler om andelen feilede
  // overstiger terskel. `minSamples` hindrer falske varsler ved lav
  // trafikk (1 av 1 = 100% feil er ikke meningsfullt).
  syncFailureRateEnabled: z.boolean().default(true),
  syncFailureRatePercent: z.number().min(1).max(100).default(20),
  syncFailureRateWindowMinutes: z.number().int().min(5).max(1440).default(60),
  syncFailureRateMinSamples: z.number().int().min(2).max(500).default(10),
  // Task #2396 — Lønnsomhets-vakt. Aggregerer `orders_actual_economics`
  // pr. product × channel × fulfillment over et rullerende vindu og
  // varsler når 7d contribution_margin_pct faller under terskel (eller
  // blir negativ). `minOrders` hindrer at én enkelt avvik-ordre fyrer
  // alarm.
  productMarginEnabled: z.boolean().default(true),
  productMarginPercent: z.number().min(-100).max(100).default(0),
  productMarginWindowDays: z.number().int().min(1).max(90).default(7),
  productMarginMinOrders: z.number().int().min(1).max(100).default(3),
  // Task #3001 — Vendor-split backlog. Aggregerer pending/failed-rader i
  // `automation_runs` (kind='fulfillment_split_retry') pr. vendor over et
  // rullerende vindu. Varsel når én vendor har ≥ pendingThreshold pending
  // ELLER ≥ failedThreshold failed innenfor vinduet. Drift ser allerede
  // dette i admin-fanen (Task #2997), men trenger en proaktiv pinge når
  // en deaktivert vendor begynner å samle ordrer.
  fulfillmentSplitBacklogEnabled: z.boolean().default(true),
  fulfillmentSplitBacklogPendingThreshold: z.number().int().min(1).max(1000).default(10),
  fulfillmentSplitBacklogFailedThreshold: z.number().int().min(1).max(1000).default(3),
  fulfillmentSplitBacklogWindowMinutes: z.number().int().min(5).max(1440 * 7).default(60),
  // Task #3009 — varsel også når den eldste pending-raden har stått fast i
  // mer enn N minutter (default 24t). Dette fanger vendors med få, men
  // svært gamle blokkerte ordrer — som ellers ikke ville trigget
  // pending/failed-tellerne. Sett 0 for å skru av age-grenen.
  fulfillmentSplitBacklogOldestPendingMinutes: z.number().int().min(0).max(1440 * 30).default(24 * 60),
  // Task #3009 — per-tenant overrides for tersklene over. Nøkkel = tenantId.
  // Felter som ikke er satt arver default-verdiene over. Lar drift skrue opp
  // toleransen for én SaaS-kunde uten å tweake globalt.
  fulfillmentSplitBacklogPerTenant: z.record(
    z.string(),
    z.object({
      pendingThreshold: z.number().int().min(1).max(1000).optional(),
      failedThreshold: z.number().int().min(1).max(1000).optional(),
      windowMinutes: z.number().int().min(5).max(1440 * 7).optional(),
      oldestPendingMinutes: z.number().int().min(0).max(1440 * 30).optional(),
    }),
  ).default({}),
});

export const driftskoAlertSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  channels: driftskoAlertChannelSchema.default({ email: true, sms: false }),
  recipients: driftskoAlertRecipientsSchema.default({ email: [], sms: [] }),
  thresholds: driftskoAlertThresholdsSchema.default({
    scheduleRunLookbackMinutes: 60,
    sourceHealthCriticalEnabled: true,
    wooSyncStuckMinutes: 30,
    payoutMissingHours: 24,
    disputeDeadlineLeadHours: 72,
  }),
  // Antall minutter en alarm av samme type+entityKey blokkeres etter siste
  // dispatch. Beskytter mot varsels-spam ved gjentatte feil.
  dedupWindowMinutes: z.number().int().min(1).max(1440).default(30),
});

export type DriftskoAlertSettings = z.infer<typeof driftskoAlertSettingsSchema>;

const DEFAULT_SETTINGS: DriftskoAlertSettings = {
  enabled: true,
  channels: { email: true, sms: false, slack: false },
  recipients: { email: [], sms: [], slack: [] },
  thresholds: {
    scheduleRunLookbackMinutes: 60,
    sourceHealthCriticalEnabled: true,
    wooSyncStuckMinutes: 30,
    payoutMissingHours: 24,
    disputeDeadlineLeadHours: 72,
    frontCheckoutStaleHours: 2,
    frontCheckoutTrafficLookbackHours: 24,
    syncFailureRateEnabled: true,
    syncFailureRatePercent: 20,
    syncFailureRateWindowMinutes: 60,
    syncFailureRateMinSamples: 10,
    productMarginEnabled: true,
    productMarginPercent: 0,
    productMarginWindowDays: 7,
    productMarginMinOrders: 3,
    fulfillmentSplitBacklogEnabled: true,
    fulfillmentSplitBacklogPendingThreshold: 10,
    fulfillmentSplitBacklogFailedThreshold: 3,
    fulfillmentSplitBacklogWindowMinutes: 60,
    fulfillmentSplitBacklogOldestPendingMinutes: 24 * 60,
    fulfillmentSplitBacklogPerTenant: {},
  },
  dedupWindowMinutes: 30,
};

export async function getDriftskoAlertSettings(): Promise<DriftskoAlertSettings> {
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.DRIFTSKO_ALERTS);
    const parsed = driftskoAlertSettingsSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      logger.warn("DriftskoAlerts", "Lagrede innstillinger er ugyldige — bruker default", {
        issues: parsed.error.flatten(),
      });
      return DEFAULT_SETTINGS;
    }
    return parsed.data;
  } catch (err) {
    logger.error("DriftskoAlerts", "Kunne ikke hente innstillinger", { error: String(err) });
    return DEFAULT_SETTINGS;
  }
}

export async function updateDriftskoAlertSettings(
  patch: Partial<DriftskoAlertSettings>,
): Promise<DriftskoAlertSettings> {
  const current = await getDriftskoAlertSettings();
  const next = driftskoAlertSettingsSchema.parse({
    ...current,
    ...patch,
    channels: { ...current.channels, ...(patch.channels ?? {}) },
    recipients: { ...current.recipients, ...(patch.recipients ?? {}) },
    thresholds: { ...current.thresholds, ...(patch.thresholds ?? {}) },
  });
  await storage.setSystemSetting(SYSTEM_SETTING_KEYS.DRIFTSKO_ALERTS, next);
  return next;
}

// ---------------------------------------------------------------------------
// Dedup-tabell
// ---------------------------------------------------------------------------

let ensureTablePromise: Promise<void> | null = null;

export async function ensureDriftskoAlertTable(): Promise<void> {
  if (ensureTablePromise) return ensureTablePromise;
  // Cache promise — men nullstill ved feil så neste kall får ny sjanse
  // (transient DB-feil ved første init skal ikke låse skanneren for godt).
  const promise = (async () => {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS driftsko_alert_dispatches (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        kind TEXT NOT NULL,
        entity_key TEXT NOT NULL,
        channels TEXT[] NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'sent',
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        error_message TEXT,
        dispatched_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS driftsko_alert_dispatches_lookup_idx
        ON driftsko_alert_dispatches(kind, entity_key, dispatched_at DESC)
    `);
    // Task #2384 — Bekreftelses-kolonner. Idempotent ALTER så eldre miljø
    // får dem uten manuell migrering.
    await db.execute(sql`
      ALTER TABLE driftsko_alert_dispatches
        ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMP,
        ADD COLUMN IF NOT EXISTS acknowledged_by TEXT,
        ADD COLUMN IF NOT EXISTS acknowledgment_note TEXT
    `);
  })();
  ensureTablePromise = promise.catch((err) => {
    logger.error("DriftskoAlerts", "ensureDriftskoAlertTable feilet", { error: String(err) });
    ensureTablePromise = null; // tillat retry på neste kall
    throw err;
  });
  // Returner en variant som ikke kaster videre — kallere bør ikke krasje hvis
  // tabell-init feiler én gang; recordDispatch/isAlreadyDispatched håndterer
  // egne feil separat.
  return ensureTablePromise.catch(() => undefined);
}

interface DispatchLogRow {
  count: number;
}

async function isAlreadyDispatched(
  kind: string,
  entityKey: string,
  windowMinutes: number,
): Promise<boolean> {
  try {
    // Kun ekte leveranser ('sent' eller 'partial') skal blokkere nye forsøk.
    // Tidligere 'failed'-rader (f.eks. midlertidig Resend-utfall) skal IKKE
    // hindre at vi prøver igjen — ellers utsetter vi recovery-varsling med
    // hele dedup-vinduet.
    const rows = (await db.execute(sql`
      SELECT COUNT(*)::int AS count
      FROM driftsko_alert_dispatches
      WHERE kind = ${kind}
        AND entity_key = ${entityKey}
        AND status IN ('sent', 'partial')
        AND dispatched_at > NOW() - (${windowMinutes} || ' minutes')::interval
    `)).rows as unknown as DispatchLogRow[];
    return Number(rows[0]?.count ?? 0) > 0;
  } catch (err) {
    logger.warn("DriftskoAlerts", "Dedup-sjekk feilet — antar ikke-dispatchet", {
      error: String(err),
    });
    return false;
  }
}

async function recordDispatch(params: {
  kind: AlertKind;
  entityKey: string;
  channels: string[];
  status: "sent" | "partial" | "failed";
  title: string;
  message: string;
  errorMessage?: string | null;
}): Promise<void> {
  try {
    // Bygg ARRAY[...]::text[] eksplisitt — drizzles sql-template parameteriser
    // ikke string[] direkte til Postgres-arrays uten å trigge syntax-feil.
    const channelsArr = params.channels.length === 0
      ? sql`ARRAY[]::text[]`
      : sql`ARRAY[${sql.join(params.channels.map((c) => sql`${c}`), sql`, `)}]::text[]`;
    await db.execute(sql`
      INSERT INTO driftsko_alert_dispatches (kind, entity_key, channels, status, title, message, error_message)
      VALUES (
        ${params.kind},
        ${params.entityKey},
        ${channelsArr},
        ${params.status},
        ${params.title},
        ${params.message},
        ${params.errorMessage ?? null}
      )
    `);
  } catch (err) {
    logger.error("DriftskoAlerts", "Klarte ikke logge dispatch", { error: String(err) });
  }
}

// ---------------------------------------------------------------------------
// Snooze-tabell — Task #2259
//
// Drift kan midlertidig undertrykke et alert per (kind, entityKey) når en
// front bevisst sender uten egen avsender (f.eks. white-label-pilot). Uten
// snooze ville `processFrontBrandFallbackWatch` repetere varselet hver 24t
// så lenge fronten lever.
//
// Tabellen er bevisst delt på tvers av alle AlertKind selv om den i dag
// kun forbrukes av front-brand-fallback-watch'en — samme mønster (admin
// kvitterer ut et kjent vedvarende varsel for N dager) er åpenbart nyttig
// for andre kinds (dispute_deadline, payout_missing osv.) i fremtiden, og
// PK-en (kind, entity_key) gir naturlig isolasjon.
// ---------------------------------------------------------------------------

let ensureSnoozeTablePromise: Promise<void> | null = null;

export async function ensureDriftskoSnoozeTable(): Promise<void> {
  if (ensureSnoozeTablePromise) return ensureSnoozeTablePromise;
  const promise = (async () => {
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS driftsko_alert_snoozes (
        kind TEXT NOT NULL,
        entity_key TEXT NOT NULL,
        expires_at TIMESTAMP NOT NULL,
        reason TEXT,
        snoozed_by TEXT,
        snoozed_at TIMESTAMP NOT NULL DEFAULT NOW(),
        PRIMARY KEY (kind, entity_key)
      )
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS driftsko_alert_snoozes_expires_idx
        ON driftsko_alert_snoozes(kind, expires_at)
    `);
    // Task #2260 — append-only logg for snooze-handlinger. Hver snooze
    // (og hver eksplisitt unsnooze) skriver én rad slik at drift kan se
    // hvem som snoozet hva, og når en snooze utløp / ble tatt av.
    // PK på (kind, entity_key) i `driftsko_alert_snoozes` gjør at
    // re-snoozing overskriver aktiv-raden, så historikk MÅ ligge separat.
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS driftsko_alert_snooze_history (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
        kind TEXT NOT NULL,
        entity_key TEXT NOT NULL,
        action TEXT NOT NULL,
        expires_at TIMESTAMP,
        reason TEXT,
        actor TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS driftsko_alert_snooze_history_lookup_idx
        ON driftsko_alert_snooze_history(kind, entity_key, created_at DESC)
    `);
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS driftsko_alert_snooze_history_created_idx
        ON driftsko_alert_snooze_history(created_at)
    `);
  })();
  ensureSnoozeTablePromise = promise.catch((err) => {
    logger.error("DriftskoAlerts", "ensureDriftskoSnoozeTable feilet", { error: String(err) });
    ensureSnoozeTablePromise = null;
    throw err;
  });
  return ensureSnoozeTablePromise.catch(() => undefined);
}

async function recordSnoozeHistory(params: {
  kind: string;
  entityKey: string;
  action: "snoozed" | "unsnoozed";
  expiresAt: Date | null;
  reason: string | null;
  actor: string | null;
}): Promise<void> {
  try {
    await db.execute(sql`
      INSERT INTO driftsko_alert_snooze_history
        (kind, entity_key, action, expires_at, reason, actor)
      VALUES (
        ${params.kind},
        ${params.entityKey},
        ${params.action},
        ${params.expiresAt},
        ${params.reason},
        ${params.actor}
      )
    `);
  } catch (err) {
    logger.warn("DriftskoAlerts", "Klarte ikke logge snooze-historikk", {
      error: String(err),
      kind: params.kind,
      action: params.action,
    });
  }
}

export interface DriftskoAlertSnoozeRow {
  kind: string;
  entityKey: string;
  expiresAt: string;
  reason: string | null;
  snoozedBy: string | null;
  snoozedAt: string;
}

export async function isAlertSnoozed(
  kind: string,
  entityKey: string,
  now: Date = new Date(),
): Promise<boolean> {
  await ensureDriftskoSnoozeTable();
  try {
    const rows = (await db.execute(sql`
      SELECT 1
      FROM driftsko_alert_snoozes
      WHERE kind = ${kind}
        AND entity_key = ${entityKey}
        AND expires_at > ${now}
      LIMIT 1
    `)).rows as Array<unknown>;
    return rows.length > 0;
  } catch (err) {
    logger.warn("DriftskoAlerts", "isAlertSnoozed feilet — antar ikke-snoozet", {
      error: String(err),
    });
    return false;
  }
}

export async function snoozeAlert(params: {
  kind: AlertKind;
  entityKey: string;
  expiresAt: Date;
  reason?: string | null;
  snoozedBy?: string | null;
}): Promise<DriftskoAlertSnoozeRow> {
  await ensureDriftskoSnoozeTable();
  await db.execute(sql`
    INSERT INTO driftsko_alert_snoozes (kind, entity_key, expires_at, reason, snoozed_by, snoozed_at)
    VALUES (${params.kind}, ${params.entityKey}, ${params.expiresAt}, ${params.reason ?? null}, ${params.snoozedBy ?? null}, NOW())
    ON CONFLICT (kind, entity_key) DO UPDATE SET
      expires_at = EXCLUDED.expires_at,
      reason = EXCLUDED.reason,
      snoozed_by = EXCLUDED.snoozed_by,
      snoozed_at = NOW()
  `);
  // Task #2260 — log every snooze action so drift can audit who/when/why.
  await recordSnoozeHistory({
    kind: params.kind,
    entityKey: params.entityKey,
    action: "snoozed",
    expiresAt: params.expiresAt,
    reason: params.reason ?? null,
    actor: params.snoozedBy ?? null,
  });
  return {
    kind: params.kind,
    entityKey: params.entityKey,
    expiresAt: params.expiresAt.toISOString(),
    reason: params.reason ?? null,
    snoozedBy: params.snoozedBy ?? null,
    snoozedAt: new Date().toISOString(),
  };
}

export async function unsnoozeAlert(
  kind: string,
  entityKey: string,
  actor: string | null = null,
): Promise<void> {
  await ensureDriftskoSnoozeTable();
  // Snapshot eksisterende snooze (om noen) før vi sletter den, så historikken
  // beholder reason/expiresAt selv om operatøren tar varselet av tidlig.
  let existing: { expires_at: string | Date; reason: string | null } | null = null;
  try {
    const rows = (await db.execute(sql`
      SELECT expires_at, reason
      FROM driftsko_alert_snoozes
      WHERE kind = ${kind} AND entity_key = ${entityKey}
      LIMIT 1
    `)).rows as Array<{ expires_at: string | Date; reason: string | null }>;
    existing = rows[0] ?? null;
  } catch (err) {
    logger.warn("DriftskoAlerts", "unsnoozeAlert: kunne ikke lese eksisterende rad", {
      error: String(err),
    });
  }
  await db.execute(sql`
    DELETE FROM driftsko_alert_snoozes
    WHERE kind = ${kind} AND entity_key = ${entityKey}
  `);
  if (existing) {
    await recordSnoozeHistory({
      kind,
      entityKey,
      action: "unsnoozed",
      expiresAt: existing.expires_at instanceof Date
        ? existing.expires_at
        : new Date(existing.expires_at),
      reason: existing.reason,
      actor,
    });
  }
}

export async function listAlertSnoozes(
  kind?: string,
  options: { includeExpired?: boolean } = {},
): Promise<DriftskoAlertSnoozeRow[]> {
  await ensureDriftskoSnoozeTable();
  if (options.includeExpired) {
    // Task #2260 — historikk-modus: returnerer alle snooze-events fra
    // append-only-loggen (både aktive og utløpte/avbrutte). Brukes av
    // drifts-konsollens "Snooze-logg"-tab.
    const history = await listSnoozeHistory({ kind, limit: 200 });
    return history.map((h) => ({
      kind: h.kind,
      entityKey: h.entityKey,
      expiresAt: h.expiresAt ?? h.snoozedAt,
      reason: h.reason,
      snoozedBy: h.actor,
      snoozedAt: h.snoozedAt,
    }));
  }
  try {
    const rows = (kind
      ? await db.execute(sql`
          SELECT kind, entity_key, expires_at, reason, snoozed_by, snoozed_at
          FROM driftsko_alert_snoozes
          WHERE kind = ${kind} AND expires_at > NOW()
          ORDER BY expires_at ASC
        `)
      : await db.execute(sql`
          SELECT kind, entity_key, expires_at, reason, snoozed_by, snoozed_at
          FROM driftsko_alert_snoozes
          WHERE expires_at > NOW()
          ORDER BY expires_at ASC
        `)
    ).rows as Array<{
      kind: string;
      entity_key: string;
      expires_at: string | Date;
      reason: string | null;
      snoozed_by: string | null;
      snoozed_at: string | Date;
    }>;
    return rows.map((r) => ({
      kind: r.kind,
      entityKey: r.entity_key,
      expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : new Date(r.expires_at).toISOString(),
      reason: r.reason,
      snoozedBy: r.snoozed_by,
      snoozedAt: r.snoozed_at instanceof Date ? r.snoozed_at.toISOString() : new Date(r.snoozed_at).toISOString(),
    }));
  } catch (err) {
    logger.error("DriftskoAlerts", "listAlertSnoozes feilet", { error: String(err) });
    return [];
  }
}

// Task #2260 — Snooze-historikk for drifts-konsollen.
export interface DriftskoAlertSnoozeHistoryRow {
  id: string;
  kind: string;
  entityKey: string;
  action: "snoozed" | "unsnoozed";
  // Computed status:
  //   - "active": rad med action='snoozed' og (expiresAt > NOW())
  //   - "expired": rad med action='snoozed' og (expiresAt <= NOW())
  //   - "cancelled": rad med action='unsnoozed' (drift tok varselet av tidlig)
  status: "active" | "expired" | "cancelled";
  expiresAt: string | null;
  reason: string | null;
  actor: string | null;
  snoozedAt: string;
}

export async function listSnoozeHistory(
  options: { kind?: string; entityKey?: string; limit?: number } = {},
): Promise<DriftskoAlertSnoozeHistoryRow[]> {
  await ensureDriftskoSnoozeTable();
  const limit = Math.max(1, Math.min(options.limit ?? 100, 500));
  try {
    const rows = (await db.execute(sql`
      SELECT id, kind, entity_key, action, expires_at, reason, actor, created_at
      FROM driftsko_alert_snooze_history
      WHERE 1=1
        ${options.kind ? sql`AND kind = ${options.kind}` : sql``}
        ${options.entityKey ? sql`AND entity_key = ${options.entityKey}` : sql``}
      ORDER BY created_at DESC
      LIMIT ${limit}
    `)).rows as Array<{
      id: string;
      kind: string;
      entity_key: string;
      action: string;
      expires_at: string | Date | null;
      reason: string | null;
      actor: string | null;
      created_at: string | Date;
    }>;
    const now = Date.now();
    return rows.map((r) => {
      const action = r.action === "unsnoozed" ? "unsnoozed" : "snoozed";
      const expiresIso = r.expires_at == null
        ? null
        : (r.expires_at instanceof Date
          ? r.expires_at.toISOString()
          : new Date(r.expires_at).toISOString());
      let status: DriftskoAlertSnoozeHistoryRow["status"];
      if (action === "unsnoozed") status = "cancelled";
      else if (expiresIso && new Date(expiresIso).getTime() > now) status = "active";
      else status = "expired";
      return {
        id: r.id,
        kind: r.kind,
        entityKey: r.entity_key,
        action,
        status,
        expiresAt: expiresIso,
        reason: r.reason,
        actor: r.actor,
        snoozedAt: r.created_at instanceof Date
          ? r.created_at.toISOString()
          : new Date(r.created_at).toISOString(),
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "listSnoozeHistory feilet", { error: String(err) });
    return [];
  }
}

// Task #2260 — Prune-jobb for `driftsko_alert_snooze_history`. Default 90d
// retention, konsistent med andre drifts-telemetri-tabeller.
export interface DriftskoSnoozeHistoryPruneResult {
  status: "completed" | "failed";
  retentionDays: number;
  cutoffAt: string;
  deleted: number;
  reason?: string;
}

export const DRIFTSKO_SNOOZE_HISTORY_RETENTION_DEFAULT_DAYS = 90;
export const DRIFTSKO_SNOOZE_HISTORY_RETENTION_MIN_DAYS = 7;
export const DRIFTSKO_SNOOZE_HISTORY_RETENTION_MAX_DAYS = 365;

function envSnoozeHistoryRetentionOverride(): number | null {
  const raw = process.env.DRIFTSKO_SNOOZE_HISTORY_RETENTION_DAYS;
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return null;
  if (parsed < DRIFTSKO_SNOOZE_HISTORY_RETENTION_MIN_DAYS) return DRIFTSKO_SNOOZE_HISTORY_RETENTION_MIN_DAYS;
  if (parsed > DRIFTSKO_SNOOZE_HISTORY_RETENTION_MAX_DAYS) return DRIFTSKO_SNOOZE_HISTORY_RETENTION_MAX_DAYS;
  return parsed;
}

async function getSnoozeHistoryRetentionDays(): Promise<number> {
  try {
    const raw = await storage.getSystemSetting<unknown>(
      SYSTEM_SETTING_KEYS.DRIFTSKO_SNOOZE_HISTORY_RETENTION,
    );
    if (raw && typeof (raw as { retentionDays?: unknown }).retentionDays === "number") {
      const v = Math.floor((raw as { retentionDays: number }).retentionDays);
      if (v >= DRIFTSKO_SNOOZE_HISTORY_RETENTION_MIN_DAYS && v <= DRIFTSKO_SNOOZE_HISTORY_RETENTION_MAX_DAYS) {
        return v;
      }
    }
  } catch (err) {
    logger.warn("DriftskoAlerts", "Kunne ikke hente snooze-history-retention", { error: String(err) });
  }
  return envSnoozeHistoryRetentionOverride() ?? DRIFTSKO_SNOOZE_HISTORY_RETENTION_DEFAULT_DAYS;
}

export async function processDriftskoSnoozeHistoryPrune(
  opts: { now?: Date } = {},
): Promise<DriftskoSnoozeHistoryPruneResult> {
  const now = opts.now ?? new Date();
  const retentionDays = await getSnoozeHistoryRetentionDays();
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  const cutoffAt = cutoff.toISOString();
  try {
    await ensureDriftskoSnoozeTable();
    const result = (await db.execute(sql`
      DELETE FROM driftsko_alert_snooze_history
      WHERE created_at < ${cutoff}
    `)) as unknown as { rowCount?: number | null };
    const deleted = Number(result.rowCount ?? 0);
    if (deleted > 0) {
      logger.info("DriftskoAlerts", `Snooze-historikk prune: slettet ${deleted} rader eldre enn ${cutoffAt}`);
    }
    return { status: "completed", retentionDays, cutoffAt, deleted };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error("DriftskoAlerts", "processDriftskoSnoozeHistoryPrune feilet", { error: msg });
    return { status: "failed", retentionDays, cutoffAt, deleted: 0, reason: msg };
  }
}

// ---------------------------------------------------------------------------
// Alert-dispatcher
// ---------------------------------------------------------------------------

export type AlertKind =
  | "schedule_run_failed"
  | "source_health_critical"
  | "woo_sync_stuck"
  // Task #447 — finans-overvåking
  | "payout_missing"
  | "dispute_deadline_near"
  // Task #830 — inntekts-prognose treffsikkerhet
  | "forecast_band_breach"
  // admin-godkjennings-kø for survey-tilbud
  | "survey_approval_backlog"
  // Task #593 — vakt mot to gjeldende consent-rader for samme identitet
  | "consent_log_duplicate_current"
  // Task #1100 — butikk-import-jobb gikk fra running → failed
  | "store_import_failed"
  // Task #1073 — front med trafikk men ingen vellykket checkout siste X timer
  | "front_checkout_stale"
  // Task #1274 — auto-DNS-provisjonering feilet eller mismatch ved
  // front-opprettelse / re-trigger. Drift må gripe inn (rette CNAME,
  // sjekke API-token e.l.) før wizarden kan fullføres.
  | "dns_provision_failed"
  | "dns_provision_mismatch"
  // Task #2254 — aktiv front uten egen email-sender-profil. `resolveFrontBrand`
  // faller stille tilbake til Ditt Produkt-avsender, så fronten begynner å sende
  // som "Ditt Produkt". Drift må koble en sender før utgående e-post går ut med
  // feil avsender.
  | "front_brand_fallback"
  // Task #2384 — andelen feilede synker (channel_sync_jobs + woo_sync_log)
  // over rullerende vindu har oversteget terskel. Trenger min antall
  // samples for å unngå false positives ved lav trafikk.
  | "sync_failure_rate_high"
  // Task #2396 — Et produkt × kanal × fulfillment har gjennomsnittlig
  // contribution_margin_pct under terskel (eller absolutt-negativ margin)
  // over rullerende 7-dagers-vindu i `orders_actual_economics`.
  | "product_margin_negative"
  // Task #3001 — pending/failed-rader for `fulfillment_split_retry` hoper
  // seg opp pr. vendor. Drift må aktivere vendoren / sjekke KYC før
  // kunden klager. Én alarm pr. vendor (dedup på vendor-id).
  | "fulfillment_split_backlog"
  // Task #3024 — Kost-per-ticket fra AI-helpdesk-agenten har overgått
  // tenant-budsjettet over rullerende vindu (default 7d). Skanneren leser
  // `helpdesk_agent_budgets` og emitter én alarm pr. tenant pr. døgn.
  | "helpdesk_agent_cost_per_ticket_high"
  // Task #3099 — Postgres avviste en query på en RLS-beskyttet tabell
  // (orders/customers/communication_logs/audit_logs/dsar_requests). Tyder
  // på at en rute glemte å pakke queryen i `withTenantScope`, eller at
  // INSERT/UPDATE satte feil tenant_id (WITH CHECK). Én alarm pr. rute-
  // tenant-kombinasjon i dedup-vinduet (default 30 min).
  | "rls_policy_violation"
  // Task #3111 — Nattlig dry-run mot shadow-DB (kjører hele test-suiten
  // under `RLS_ENFORCED=true`) feilet. Indikerer at en ny rute som ble
  // mergt i løpet av siste døgn glemmer `withTenantScope`, eller at en
  // INSERT/UPDATE setter feil tenant_id. Dedup pr. døgn for å unngå at
  // samme regresjon fyrer hver natt før den er fikset.
  | "rls_dry_run_failed"
  // Task #3116 — Den daglige pg_dump-jobben som lager shadow-DB-snapshot-en
  // for RLS-dry-run-en (#3111) har feilet to dager på rad. Indikerer at
  // dry-run-en jobber mot stadig mer utdatert state, så nye-tabell-
  // regresjoner blir usynlige. Dedup pr. døgn så samme feil ikke spammer.
  | "prod_snapshot_failed"
  // Task #3011 — En aktiv vendor-snooze (fulfillment_split_backlog) utløper
  // innen 2 timer og backlogen er ikke tom. Drift får sjansen til å forlenge
  // eller fikse rotårsaken før alarmen firer på nytt.
  | "vendor_snooze_expiring";

// Task #2261 — Brukes av snooze-route-validatoren for å akseptere alle
// kinds. Hold synkronisert med AlertKind-unionen over.
export const ALERT_KINDS = [
  "schedule_run_failed",
  "source_health_critical",
  "woo_sync_stuck",
  "payout_missing",
  "dispute_deadline_near",
  "forecast_band_breach",
  "survey_approval_backlog",
  "consent_log_duplicate_current",
  "store_import_failed",
  "front_checkout_stale",
  "dns_provision_failed",
  "dns_provision_mismatch",
  "front_brand_fallback",
  "sync_failure_rate_high",
  "product_margin_negative",
  "fulfillment_split_backlog",
  "helpdesk_agent_cost_per_ticket_high",
  "rls_policy_violation",
  "rls_dry_run_failed",
  "prod_snapshot_failed",
  "vendor_snooze_expiring",
] as const satisfies readonly AlertKind[];

export const ALERT_KIND_LABELS: Record<AlertKind, string> = {
  schedule_run_failed: "Schedule-kjøring feilet",
  source_health_critical: "Kilde nede (kritisk)",
  woo_sync_stuck: "Woo-sync står fast",
  payout_missing: "PSP-utbetaling savnet",
  dispute_deadline_near: "Tviste-frist nærmer seg",
  forecast_band_breach: "Inntekts-prognose bommer",
  survey_approval_backlog: "Survey-godkjennings-kø lar vente",
  consent_log_duplicate_current: "Dobbelt gjeldende samtykke",
  store_import_failed: "Butikk-import feilet",
  front_checkout_stale: "Front uten vellykket checkout",
  dns_provision_failed: "Auto-DNS feilet",
  dns_provision_mismatch: "Auto-DNS peker feil",
  front_brand_fallback: "Front uten egen avsender (faller til Ditt Produkt)",
  sync_failure_rate_high: "Sync-feilrate over terskel",
  product_margin_negative: "Produkt taper penger",
  fulfillment_split_backlog: "Vendor-split hoper seg opp",
  helpdesk_agent_cost_per_ticket_high: "Helpdesk-agent over budsjett",
  rls_policy_violation: "RLS-policy avviste query",
  rls_dry_run_failed: "Nattlig RLS-dry-run feilet",
  prod_snapshot_failed: "Prod-snapshot feilet to dager på rad",
  vendor_snooze_expiring: "Vendor-snooze utløper snart",
};

// Task #3066 — Mapping fra AlertKind til drift-innboks-kategori. Brukes
// av dispatchAlert() når den ruter varselet videre til den sentrale
// `dispatch()`-helperen så filtrene "kategori = drift / sikkerhet /
// betaling / kundeservice" i drift-innboksen får riktig farge på
// hvert varsel.
import type { NotificationCategory } from "@shared/schema/system";

export function categoryForAlertKind(kind: AlertKind): NotificationCategory {
  switch (kind) {
    case "payout_missing":
    case "dispute_deadline_near":
    case "product_margin_negative":
    case "fulfillment_split_backlog":
      return "betaling";
    case "consent_log_duplicate_current":
    case "rls_policy_violation":
    case "rls_dry_run_failed":
    case "prod_snapshot_failed":
      return "sikkerhet";
    case "helpdesk_agent_cost_per_ticket_high":
      return "kundeservice";
    case "vendor_snooze_expiring":
      return "drift";
    default:
      return "drift";
  }
}

// Task #3066 — Default severity pr. kind for drift-innboks-raden. SMS
// og e-post-kanalene har sin egen kopi-tekst og rører ikke severity.
function severityForAlertKind(kind: AlertKind): "info" | "warning" | "critical" {
  switch (kind) {
    case "payout_missing":
    case "dispute_deadline_near":
    case "consent_log_duplicate_current":
    case "front_checkout_stale":
    case "dns_provision_failed":
      return "critical";
    case "survey_approval_backlog":
    case "vendor_snooze_expiring":
      return "info";
    default:
      return "warning";
  }
}

interface AlertCandidate {
  kind: AlertKind;
  entityKey: string;
  title: string;
  message: string;
  link?: string | null;
  // Task #3066 — Hvis scan-funksjonen vet hvilken tenant alarmen
  // gjelder, propager dette helt til drift-innboksen så filteret
  // "tenant = …" får treff. Globale/system-scope alarmer (schedule_runs,
  // source_health, sync_failure_rate) lar feltet stå null.
  tenantId?: string | null;
  // Valgfri metadata som ikke vises i e-post/SMS, men som scan-funksjoner
  // kan stappe inn for at processDriftskoAlerts skal logge mer presist
  // (f.eks. totalGroups + totalExtraRows for consent-duplikat-vakten).
  logMeta?: Record<string, unknown>;
  // Task #3009 — overstyr `settings.dedupWindowMinutes` for denne ene
  // kandidaten. Brukes av fulfillment-split-backlog-vakten som krever
  // maks 1 varsel pr. vendor pr. døgn (vs. 30 min globalt).
  dedupWindowMinutesOverride?: number;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildEmailHtml(alert: AlertCandidate): string {
  const link = alert.link
    ? `<p style="margin-top:16px"><a href="${escapeHtml(alert.link)}" style="color:#D4AF37;font-weight:600;text-decoration:none">Åpne i Driftskø →</a></p>`
    : "";
  return `<!doctype html>
<html><body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;background:#0c0a09;color:#fafaf9;margin:0;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#1c1917;border:1px solid #292524;padding:24px">
    <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#D4AF37;margin-bottom:8px">Driftskø-varsel · ${escapeHtml(ALERT_KIND_LABELS[alert.kind as AlertKind] ?? alert.kind)}</div>
    <h1 style="margin:0 0 12px 0;font-size:18px;color:#fafaf9">${escapeHtml(alert.title)}</h1>
    <p style="margin:0;color:#d6d3d1;line-height:1.5;white-space:pre-wrap">${escapeHtml(alert.message)}</p>
    ${link}
    <hr style="border:none;border-top:1px solid #292524;margin:20px 0" />
    <div style="font-size:10px;color:#78716c">MatrixCORE · automatisk varsel fra driftskø-overvåker. Endre mottakere/kanaler under Innstillinger → Driftskø-varsler.</div>
  </div>
</body></html>`;
}

function buildSmsBody(alert: AlertCandidate): string {
  const head = `[MatrixCORE] ${ALERT_KIND_LABELS[alert.kind] ?? alert.kind}`;
  const body = `${alert.title}\n${alert.message}`;
  const full = `${head}\n${body}`;
  return full.length > 600 ? `${full.slice(0, 597)}...` : full;
}

// Task #2384 — Slack incoming-webhook poster. Sender en tekst+blocks-payload
// til en hvilken som helst Slack-kompatibel webhook. Vi bruker block kit så
// alarmen rendres pent (header + section), og inkluderer en knapp som
// peker til Driftskø-konsollen om alarmen har en `link`.
async function postToSlackWebhook(
  webhookUrl: string,
  alert: AlertCandidate,
): Promise<boolean> {
  const label = ALERT_KIND_LABELS[alert.kind] ?? alert.kind;
  const blocks: Array<Record<string, unknown>> = [
    {
      type: "header",
      text: { type: "plain_text", text: `Driftskø-varsel · ${label}`.slice(0, 150) },
    },
    {
      type: "section",
      text: { type: "mrkdwn", text: `*${alert.title}*\n${alert.message}`.slice(0, 2900) },
    },
  ];
  if (alert.link) {
    blocks.push({
      type: "actions",
      elements: [
        {
          type: "button",
          text: { type: "plain_text", text: "Åpne i Driftskø" },
          url: alert.link.startsWith("http") ? alert.link : `https://matrixcore.local${alert.link}`,
        },
      ],
    });
  }
  const text = `[Driftskø] ${label}: ${alert.title}`;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, blocks }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!res.ok) {
      logger.warn("DriftskoAlerts", "Slack webhook svarte ikke 2xx", {
        status: res.status,
        kind: alert.kind,
      });
      return false;
    }
    return true;
  } catch (err) {
    logger.error("DriftskoAlerts", "Slack webhook feilet", {
      error: err instanceof Error ? err.message : String(err),
      kind: alert.kind,
    });
    return false;
  }
}

interface DispatchResult {
  channels: string[];
  status: "sent" | "partial" | "failed";
  errors: string[];
}

async function dispatchAlert(
  alert: AlertCandidate,
  settings: DriftskoAlertSettings,
): Promise<DispatchResult> {
  const channels: string[] = [];
  const errors: string[] = [];

  // Task #3066 — Skriv alltid en rad i drift-innboksen via sentral
  // dispatch(). Innboks-skrivingen er uavhengig av tenant-konfigurerte
  // email/SMS/Slack-mottakere under, så drift-konsollen får alle
  // driftskø-alarmer (med korrekt kategori, tenantId og dedupKey) selv
  // når en tenant har skrudd av alle eksterne push-kanaler.
  try {
    const { dispatch } = await import("./dispatch");
    const category = categoryForAlertKind(alert.kind);
    const severity = severityForAlertKind(alert.kind);
    // Cooldown speiler driftsko-dispatch-tabellens dedup-vindu (default
    // 30 min, eller `dedupWindowMinutesOverride` for fulfillment-split
    // / helpdesk-agent) men i timer. Min 1t for å gi mening i innboksen.
    const dedupMinutes = alert.dedupWindowMinutesOverride ?? settings.dedupWindowMinutes;
    const cooldownHours = Math.max(1, Math.round(dedupMinutes / 60));
    const r = await dispatch({
      tenantId: alert.tenantId ?? null,
      category,
      kind: `driftsko_${alert.kind}`,
      severity,
      title: alert.title,
      body: alert.message,
      dedupKey: `driftsko:${alert.kind}:${alert.entityKey}`,
      cooldownHours,
      sourceUrl: alert.link ?? "/admin/_shell/driftsko",
      metadata: {
        alertKind: alert.kind,
        entityKey: alert.entityKey,
        ...(alert.logMeta ?? {}),
      },
    });
    if (r.inboxWritten) channels.push("inbox");
    if (r.errors.length > 0) errors.push(...r.errors.map((e) => `inbox: ${e}`));
  } catch (err) {
    errors.push(`inbox: ${err instanceof Error ? err.message : String(err)}`);
  }

  // Task #3073 — Tenant-admin-definerte mottakere for budsjett-alarmer.
  // Disse er kun relevante for `helpdesk_agent_cost_per_ticket_high` og
  // brukes i tillegg til de globale Driftskø-mottakerne under.
  if (alert.kind === "helpdesk_agent_cost_per_ticket_high" && alert.tenantId) {
    try {
      const { getActiveAlertRecipients } = await import(
        "../../services/helpdesk/agent-alert-recipients"
      );
      const tenantRecipients = await getActiveAlertRecipients(alert.tenantId);
      if (tenantRecipients.length > 0) {
        const { sendDriftskoAlertEmail } = await import("../../email");
        const { sendDriftskoAlertSms } = await import("../../sms");
        const subject = `[AI-helpdesk] ${alert.title}`;
        const html = buildEmailHtml(alert);
        const smsBody = buildSmsBody(alert);
        let tenantEmailOk = true;
        let tenantSmsOk = true;
        let hadEmail = false;
        let hadSms = false;
        for (const r of tenantRecipients) {
          if (r.channel === "email") {
            hadEmail = true;
            const ok = await sendDriftskoAlertEmail({
              to: r.address,
              subject,
              html,
              metadata: { kind: alert.kind, entityKey: alert.entityKey },
            });
            if (!ok) tenantEmailOk = false;
          } else if (r.channel === "sms") {
            hadSms = true;
            const ok = await sendDriftskoAlertSms(r.address, smsBody, alert.kind);
            if (!ok) tenantSmsOk = false;
          }
        }
        if (hadEmail && tenantEmailOk) channels.push("tenant_email");
        else if (hadEmail && !tenantEmailOk) errors.push("tenant e-post: minst én mottaker feilet");
        if (hadSms && tenantSmsOk) channels.push("tenant_sms");
        else if (hadSms && !tenantSmsOk) errors.push("tenant sms: minst én mottaker feilet");
      }
    } catch (err) {
      errors.push(`tenant-mottakere: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (settings.channels.email && settings.recipients.email.length > 0) {
    try {
      const { sendDriftskoAlertEmail } = await import("../../email");
      const subject = `[Driftskø] ${alert.title}`;
      const html = buildEmailHtml(alert);
      let allOk = true;
      for (const to of settings.recipients.email) {
        const ok = await sendDriftskoAlertEmail({
          to,
          subject,
          html,
          metadata: { kind: alert.kind, entityKey: alert.entityKey },
        });
        if (!ok) allOk = false;
      }
      if (allOk) channels.push("email");
      else errors.push("e-post: minst én mottaker feilet");
    } catch (err) {
      errors.push(`e-post: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (settings.channels.sms && settings.recipients.sms.length > 0) {
    try {
      const { sendDriftskoAlertSms } = await import("../../sms");
      const body = buildSmsBody(alert);
      let allOk = true;
      for (const to of settings.recipients.sms) {
        const ok = await sendDriftskoAlertSms(to, body, alert.kind);
        if (!ok) allOk = false;
      }
      if (allOk) channels.push("sms");
      else errors.push("sms: minst én mottaker feilet");
    } catch (err) {
      errors.push(`sms: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Task #2384 — Slack incoming-webhook. Vi POST-er JSON direkte til hver
  // konfigurerte webhook-URL. Slack svarer med "ok" og 200 ved suksess.
  if (settings.channels.slack && settings.recipients.slack.length > 0) {
    let allOk = true;
    for (const url of settings.recipients.slack) {
      try {
        const ok = await postToSlackWebhook(url, alert);
        if (!ok) allOk = false;
      } catch (err) {
        allOk = false;
        errors.push(`slack: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (allOk) channels.push("slack");
    else if (!errors.some((e) => e.startsWith("slack:"))) {
      errors.push("slack: minst én webhook feilet");
    }
  }

  let status: DispatchResult["status"];
  if (channels.length === 0) status = "failed";
  else if (errors.length > 0) status = "partial";
  else status = "sent";

  return { channels, status, errors };
}

// ---------------------------------------------------------------------------
// Skann-funksjoner
// ---------------------------------------------------------------------------

interface ScheduleRunFailedRow {
  id: string;
  mode: string | null;
  keyword: string | null;
  error_message: string | null;
  completed_at: Date | string | null;
}

async function findFailedScheduleRuns(lookbackMinutes: number): Promise<AlertCandidate[]> {
  try {
    const rows = (await db.execute(sql`
      SELECT id, mode, keyword, error_message, completed_at
      FROM schedule_runs
      WHERE status = 'failed'
        AND COALESCE(completed_at, started_at) > NOW() - (${lookbackMinutes} || ' minutes')::interval
      ORDER BY COALESCE(completed_at, started_at) DESC
      LIMIT 20
    `)).rows as unknown as ScheduleRunFailedRow[];

    return rows.map((r) => {
      const titleParts = [r.mode ? `${r.mode}-kjøring` : "Kjøring", r.keyword ? `"${r.keyword}"` : null]
        .filter(Boolean)
        .join(" ");
      const title = `${titleParts} feilet`;
      const message = r.error_message
        ? `Feilmelding: ${r.error_message.slice(0, 500)}`
        : "Ingen feilmelding registrert. Sjekk logs i Driftskø → Innholds-kjøringer.";
      return {
        kind: "schedule_run_failed" as const,
        entityKey: r.id,
        title,
        message,
        link: "/admin/_shell/driftsko",
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "findFailedScheduleRuns feilet", { error: String(err) });
    return [];
  }
}

interface SourceHealthCriticalRow {
  source_id: string;
  label: string | null;
  note: string | null;
  last_run_at: Date | string | null;
}

async function findSourceHealthCritical(): Promise<AlertCandidate[]> {
  try {
    // Siste rad per source_id med status = crit. Bruker DISTINCT ON likt som
    // getSourceHealthSummary, så vi kun varsler for kilder hvor *gjeldende*
    // status er crit (ikke historiske crit-rader som senere ble friske).
    const rows = (await db.execute(sql`
      SELECT source_id, label, note, last_run_at
      FROM (
        SELECT DISTINCT ON (source_id)
          source_id, label, status, note, last_run_at
        FROM source_health_checks
        ORDER BY source_id, last_run_at DESC
      ) t
      WHERE status = 'crit'
    `)).rows as unknown as SourceHealthCriticalRow[];

    return rows.map((r) => ({
      kind: "source_health_critical" as const,
      entityKey: r.source_id,
      title: `Kilde nede: ${r.label ?? r.source_id}`,
      message: r.note
        ? `Helse-sjekk rapporterer kritisk status: ${r.note}`
        : "Helse-sjekk rapporterer kritisk status. Åpne Koblinger-hub for detaljer.",
      link: "/admin/_shell/driftsko",
    }));
  } catch (err) {
    logger.error("DriftskoAlerts", "findSourceHealthCritical feilet", { error: String(err) });
    return [];
  }
}

interface WooStuckRow {
  id: string;
  sync_type: string;
  status: string;
  started_at: Date | string;
  age_minutes: number;
}

async function findStuckWooSyncs(stuckMinutes: number): Promise<AlertCandidate[]> {
  try {
    const rows = (await db.execute(sql`
      SELECT
        id,
        sync_type,
        status,
        started_at,
        EXTRACT(EPOCH FROM (NOW() - started_at)) / 60.0 AS age_minutes
      FROM woo_sync_log
      WHERE status IN ('pending', 'running')
        AND completed_at IS NULL
        AND started_at < NOW() - (${stuckMinutes} || ' minutes')::interval
      ORDER BY started_at ASC
      LIMIT 20
    `)).rows as unknown as WooStuckRow[];

    return rows.map((r) => {
      const ageMin = Math.round(Number(r.age_minutes) || 0);
      return {
        kind: "woo_sync_stuck" as const,
        entityKey: r.id,
        title: `Woo-sync (${r.sync_type}) står fast`,
        message: `Sync har vært i status "${r.status}" i ${ageMin} min — over terskel på ${stuckMinutes} min. Sjekk WooCommerce-kobling og kø-status.`,
        link: "/admin/_shell/driftsko",
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "findStuckWooSyncs feilet", { error: String(err) });
    return [];
  }
}

// Task #447 — savnede PSP-utbetalinger
interface MissingPayoutRow {
  id: string;
  provider: string;
  external_id: string;
  expected_arrival_date: string;
  net_amount: string | number;
  currency: string;
  hours_overdue: number;
}

async function findMissingPayouts(thresholdHours: number): Promise<AlertCandidate[]> {
  try {
    const rows = (await db.execute(sql`
      SELECT
        id,
        provider,
        external_id,
        expected_arrival_date::text AS expected_arrival_date,
        net_amount,
        currency,
        EXTRACT(EPOCH FROM (NOW() - expected_arrival_date::timestamp)) / 3600.0 AS hours_overdue
      FROM provider_payouts
      WHERE expected_arrival_date IS NOT NULL
        AND expected_arrival_date < (NOW() - (${thresholdHours} || ' hours')::interval)::date
        AND status IN ('pending', 'in_transit')
        AND bank_matched = FALSE
      ORDER BY expected_arrival_date ASC
      LIMIT 20
    `)).rows as unknown as MissingPayoutRow[];

    return rows.map((r) => {
      const hours = Math.round(Number(r.hours_overdue) || 0);
      const amountKr = (Number(r.net_amount) / 100).toLocaleString("nb-NO");
      return {
        kind: "payout_missing" as const,
        entityKey: r.id,
        title: `${r.provider.toUpperCase()}-utbetaling ${amountKr} ${r.currency} savnet`,
        message: `Forventet ${r.expected_arrival_date} (${hours} t over terskel ${thresholdHours}t). Status er fortsatt "pending/in_transit" og ikke koblet til bank-rad. Sjekk ${r.provider}-portal og bank-import.`,
        link: "/admin/nettbutikk/avstemming",
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "findMissingPayouts feilet", { error: String(err) });
    return [];
  }
}

// Task #447 — disputes med nær frist
interface DisputeNearDeadlineRow {
  id: string;
  provider: string;
  external_id: string;
  amount: string | number;
  currency: string;
  evidence_due_by: string;
  hours_to_deadline: number;
}

async function findDisputesNearDeadline(leadHours: number): Promise<AlertCandidate[]> {
  try {
    const rows = (await db.execute(sql`
      SELECT
        id,
        provider,
        external_id,
        amount,
        currency,
        evidence_due_by::text AS evidence_due_by,
        EXTRACT(EPOCH FROM (evidence_due_by - NOW())) / 3600.0 AS hours_to_deadline
      FROM provider_disputes
      WHERE evidence_due_by IS NOT NULL
        AND status IN ('needs_response', 'under_review')
        AND submitted_at IS NULL
        AND evidence_due_by > NOW()
        AND evidence_due_by <= NOW() + (${leadHours} || ' hours')::interval
      ORDER BY evidence_due_by ASC
      LIMIT 20
    `)).rows as unknown as DisputeNearDeadlineRow[];

    return rows.map((r) => {
      const hours = Math.max(0, Math.round(Number(r.hours_to_deadline) || 0));
      const amountKr = (Number(r.amount) / 100).toLocaleString("nb-NO");
      return {
        kind: "dispute_deadline_near" as const,
        entityKey: r.id,
        title: `${r.provider.toUpperCase()}-tvist ${amountKr} ${r.currency} — frist om ${hours}t`,
        message: `Bevis-frist ${r.evidence_due_by} (under terskel på ${leadHours}t). Disputen er ikke sendt enda. Åpne Tvister-innboksen og last opp bevis før fristen.`,
        link: "/admin/nettbutikk/tvister",
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "findDisputesNearDeadline feilet", { error: String(err) });
    return [];
  }
}

// Task #593 — Vakt mot at en kunde noensinne ender opp med to gjeldende
// consent-rader. `recordConsent` (Task #565) garanterer dette i koden, og
// de partielle unique-indeksene (`consent_log_current_customer_unique` /
// `consent_log_current_visitor_unique`) er sikkerhetsnettet. Hvis indeksen
// noen gang skulle være avslått eller skrivelogikken endres, vil admin-
// rapporter stille deduplisere problemet vekk. Denne sjekken fanger
// regresjonen før tallene når ledelsen.
//
// Vi mirrorer indeks-betingelsene presist for å unngå falske positiver:
//   * Customer-grenen: `customer_id IS NOT NULL`, gruppert på
//     (customer_id, COALESCE(front_id, '')).
//   * Visitor-grenen: `customer_id IS NULL AND visitor_hash IS NOT NULL`,
//     gruppert på (visitor_hash, COALESCE(front_id, '')).
// Visitor-grenen ekskluderer eksplisitt rader hvor customer_id er satt —
// ellers ville en kunde med roterende session-fingeravtrykk se ut som et
// duplikat på tvers av grenene.

interface ConsentDuplicateRow {
  identity_kind: "customer" | "visitor";
  identity_value: string;
  front_id: string | null;
  dup_count: number;
  example_ids: string[];
  last_created_at: Date | string;
}

interface ConsentDuplicateTotalsRow {
  total_groups: number;
  total_extra_rows: number;
}

async function findConsentLogDuplicateCurrent(): Promise<AlertCandidate[]> {
  try {
    // To separate spørringer slik at varsel-meldingen rapporterer den
    // EKTE alvorligheten (alle grupper / alle ekstra-rader), ikke bare en
    // sample. Eksempel-spørringen er begrenset til 20 grupper for å holde
    // body-størrelsen håndterbar; aggregat-spørringen teller alt.
    // Vi grupperer på COALESCE(front_id, '') for å speile semantikken i
    // de partielle unique-indeksene (consent_log_current_customer_unique /
    // consent_log_current_visitor_unique i migrations/0010). PostgreSQL
    // behandler NULL som distinkt i indekser med mindre vi normaliserer,
    // så uten COALESCE her ville vakten oversett rader der front_id er
    // NULL i én rad og '' i en annen — nettopp den kanten indeksene
    // beskytter mot.
    const totalsRows = (await db.execute(sql`
      WITH customer_dups AS (
        SELECT COUNT(*)::int AS dup_count
        FROM consent_log
        WHERE is_current = true AND customer_id IS NOT NULL
        GROUP BY customer_id, COALESCE(front_id, '')
        HAVING COUNT(*) > 1
      ),
      visitor_dups AS (
        SELECT COUNT(*)::int AS dup_count
        FROM consent_log
        WHERE is_current = true
          AND customer_id IS NULL
          AND visitor_hash IS NOT NULL
        GROUP BY visitor_hash, COALESCE(front_id, '')
        HAVING COUNT(*) > 1
      ),
      all_dups AS (
        SELECT dup_count FROM customer_dups
        UNION ALL
        SELECT dup_count FROM visitor_dups
      )
      SELECT
        COUNT(*)::int AS total_groups,
        COALESCE(SUM(dup_count - 1), 0)::int AS total_extra_rows
      FROM all_dups
    `)).rows as unknown as ConsentDuplicateTotalsRow[];

    const totalGroups = Number(totalsRows[0]?.total_groups ?? 0);
    const totalExtraRows = Number(totalsRows[0]?.total_extra_rows ?? 0);
    if (totalGroups === 0) return [];

    // Samme COALESCE-normalisering her — viser display-frontId via
    // MIN(front_id) slik at meldingen får en konkret verdi (eller NULL
    // hvis alle radene i gruppen mangler den) uten å påvirke grupperingen.
    const rows = (await db.execute(sql`
      WITH customer_dups AS (
        SELECT
          'customer'::text AS identity_kind,
          customer_id AS identity_value,
          MIN(front_id) AS front_id,
          COUNT(*)::int AS dup_count,
          ARRAY_AGG(id ORDER BY created_at DESC) AS example_ids,
          MAX(created_at) AS last_created_at
        FROM consent_log
        WHERE is_current = true AND customer_id IS NOT NULL
        GROUP BY customer_id, COALESCE(front_id, '')
        HAVING COUNT(*) > 1
      ),
      visitor_dups AS (
        SELECT
          'visitor'::text AS identity_kind,
          visitor_hash AS identity_value,
          MIN(front_id) AS front_id,
          COUNT(*)::int AS dup_count,
          ARRAY_AGG(id ORDER BY created_at DESC) AS example_ids,
          MAX(created_at) AS last_created_at
        FROM consent_log
        WHERE is_current = true
          AND customer_id IS NULL
          AND visitor_hash IS NOT NULL
        GROUP BY visitor_hash, COALESCE(front_id, '')
        HAVING COUNT(*) > 1
      )
      SELECT * FROM customer_dups
      UNION ALL
      SELECT * FROM visitor_dups
      ORDER BY dup_count DESC, last_created_at DESC
      LIMIT 20
    `)).rows as unknown as ConsentDuplicateRow[];

    // Vi sender ETT oppsummerende varsel per skann med eksempel-rader i
    // body, ikke ett varsel per gruppe. En regresjon vil typisk ramme mange
    // identiteter samtidig (et indeks-drop / en bug i recordConsent), og
    // operatøren trenger først og fremst en signal-rad pluss nok eksempler
    // til å reproducere problemet.
    const examples = rows.slice(0, 5).map((r) => {
      const idLabel = r.identity_kind === "customer"
        ? `customer=${r.identity_value}`
        : `visitor=${String(r.identity_value).slice(0, 12)}…`;
      const frontLabel = r.front_id ? `front=${r.front_id}` : "front=(global)";
      const sampleIds = (r.example_ids ?? []).slice(0, 3).join(", ");
      return `  • ${idLabel} ${frontLabel} — ${r.dup_count} current-rader (id: ${sampleIds})`;
    }).join("\n");

    const moreInSample = rows.length > 5 ? `\n  … og ${rows.length - 5} flere grupper i eksempel-utvalget.` : "";
    const moreBeyondSample = totalGroups > rows.length
      ? `\n  … pluss ${totalGroups - rows.length} grupper utover de første ${rows.length} (sortert på antall).`
      : "";
    const more = `${moreInSample}${moreBeyondSample}`;

    const title = `${totalGroups} (kunde|besøkende, front)-gruppe${totalGroups === 1 ? "" : "r"} har >1 gjeldende consent-rad`;
    const message =
      `consent_log inneholder ${totalExtraRows} ekstra is_current=true-rad(er) som bryter ` +
      `garantien fra recordConsent (Task #565) og de partielle unique-indeksene ` +
      `(consent_log_current_customer_unique / consent_log_current_visitor_unique).\n\n` +
      `Eksempel-grupper (sortert på antall):\n${examples}${more}\n\n` +
      `Sjekk at indeksene fortsatt eksisterer (\\d consent_log) og at ingen ny ` +
      `skrive-vei omgår recordConsent. Etter at årsaken er fikset kan eldre ` +
      `duplikater demotes manuelt med samme partition-by-logikk som backfillen ` +
      `i migrations/0010_consent_log_is_current.sql.`;

    // EntityKey er stabil per skann-type — dedup-vinduet (default 30 min)
    // sørger for at vi ikke spammer mens problemet vedvarer, men sjekken i
    // seg selv kjører hver time så operatøren får oppfrisket varsel hvis
    // tellingen vokser eller blir liggende.
    return [{
      kind: "consent_log_duplicate_current",
      entityKey: "consent_log_duplicate_current_summary",
      title,
      message,
      link: "/admin/_shell/driftsko",
      logMeta: { totalGroups, totalExtraRows, sampledGroups: rows.length },
    }];
  } catch (err) {
    logger.error("DriftskoAlerts", "findConsentLogDuplicateCurrent feilet", { error: String(err) });
    return [];
  }
}

// Task #1073 — Aktive fronter som ikke har stemplet
// `fronts.checkout_last_success_at` på en stund, men som har trafikk
// (=ferske paid/captured/authorized-ordre). Fanger silent regresjoner
// f.eks. når Kustom-webhook-secret er rotert feil etter migrasjon og
// Vipps Checkout er slått av.
//
// Vi krever både stale checkout-stempel OG fersk ordre-trafikk for å
// unngå å spamme operatøren for fronter som er aktive i flagget men
// uten reell trafikk (parkerte staging-fronter etc.).

interface StaleFrontRow {
  id: string;
  name: string;
  slug: string;
  checkout_provider: string | null;
  checkout_last_success_at: Date | string | null;
  checkout_last_success_provider: string | null;
  recent_orders: number;
  last_order_at: Date | string | null;
  hours_since_success: number | null;
}

async function findStaleCheckoutFronts(
  staleHours: number,
  trafficLookbackHours: number,
): Promise<AlertCandidate[]> {
  try {
    const rows = (await db.execute(sql`
      WITH recent_traffic AS (
        SELECT
          front_id,
          COUNT(*)::int AS recent_orders,
          MAX(created_at) AS last_order_at
        FROM orders
        WHERE created_at > NOW() - (${trafficLookbackHours} || ' hours')::interval
          AND payment_status IN ('paid', 'captured', 'authorized')
          AND front_id IS NOT NULL
        GROUP BY front_id
      )
      SELECT
        f.id,
        f.name,
        f.slug,
        f.checkout_provider,
        f.checkout_last_success_at,
        f.checkout_last_success_provider,
        rt.recent_orders,
        rt.last_order_at,
        CASE
          WHEN f.checkout_last_success_at IS NULL THEN NULL
          ELSE EXTRACT(EPOCH FROM (NOW() - f.checkout_last_success_at)) / 3600.0
        END AS hours_since_success
      FROM fronts f
      JOIN recent_traffic rt ON rt.front_id = f.id
      WHERE f.is_active = TRUE
        AND (
          f.checkout_last_success_at IS NULL
          OR f.checkout_last_success_at < NOW() - (${staleHours} || ' hours')::interval
        )
      ORDER BY f.checkout_last_success_at NULLS FIRST, f.name
      LIMIT 20
    `)).rows as unknown as StaleFrontRow[];

    return rows.map((r) => {
      const ageHours = r.hours_since_success != null
        ? Math.round(Number(r.hours_since_success))
        : null;
      const lastOrder = r.last_order_at
        ? new Date(r.last_order_at).toISOString()
        : "ukjent";
      const provider = r.checkout_provider ?? "vipps_checkout";
      const lastProvider = r.checkout_last_success_provider ?? "—";
      const ageLabel = ageHours == null
        ? "aldri (siden Task #754 ble rullet ut)"
        : `${ageHours} t (terskel ${staleHours} t)`;
      const title = `Front "${r.name}" har ingen vellykket checkout på ${ageLabel}`;
      const message =
        `Aktiv provider: ${provider}. Siste vellykkede provider: ${lastProvider}.\n` +
        `Trafikk siste ${trafficLookbackHours} t: ${r.recent_orders} betalt(e) ordre, ` +
        `nyeste ${lastOrder}.\n\n` +
        `Sannsynlig årsak: webhook-secret rotert feil, provider-config endret, ` +
        `eller checkout-feil hos provider. Sjekk admin → Checkout-migrasjon for ` +
        `denne fronten og verifisér at ${provider}-webhooks treffer ` +
        `\`fronts.checkout_last_success_at\`-stemplet.`;
      return {
        kind: "front_checkout_stale" as const,
        entityKey: r.id,
        title,
        message,
        link: "/admin/_shell/checkout-migrasjon",
        logMeta: {
          frontId: r.id,
          frontSlug: r.slug,
          provider,
          ageHours,
          recentOrders: r.recent_orders,
        },
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "findStaleCheckoutFronts feilet", { error: String(err) });
    return [];
  }
}

// ---------------------------------------------------------------------------
// Task #3011 — Snooze-utløp-vakt for vendor-backlog-snoozes
//
// Spørringen henter alle aktive snoozes (kind='fulfillment_split_backlog')
// som utløper innen 2 timer. For hver slik snooze sjekker vi om
// `automation_runs`-backlogen for vendoren faktisk er tom — er den det,
// er det ingenting å varsle om, og vi hopper over.
// ---------------------------------------------------------------------------

// Dedup-vindu for snooze-utløp-varsler: 2t = hele "snoozene utløper om <2t"-
// vinduet. Hindrer at en ny tikk 30 min senere sender et duplikat for samme
// vendor. Eksportert for bruk i tester.
export const VENDOR_SNOOZE_EXPIRY_DEDUP_MINUTES = 2 * 60;

interface ExpiringSnoozeRow {
  kind: string;
  entity_key: string;
  expires_at: Date | string;
  reason: string | null;
}

async function findExpiringVendorSnoozes(): Promise<AlertCandidate[]> {
  try {
    await ensureDriftskoSnoozeTable();

    // Hent snoozes for fulfillment_split_backlog som utløper innen 2 timer.
    const rows = (await db.execute(sql`
      SELECT kind, entity_key, expires_at, reason
      FROM driftsko_alert_snoozes
      WHERE kind = 'fulfillment_split_backlog'
        AND expires_at > NOW()
        AND expires_at <= NOW() + INTERVAL '2 hours'
      ORDER BY expires_at ASC
      LIMIT 100
    `)).rows as unknown as ExpiringSnoozeRow[];

    if (rows.length === 0) return [];

    const candidates: AlertCandidate[] = [];

    for (const row of rows) {
      // Trekk ut vendor-id og eventuelt tenant-id fra entity_key.
      // Format: rå vendor-id (default-tenant) eller "tenantId:vendorId".
      const entityKey = row.entity_key;
      let vendorId: string;
      let tenantId: string | null = null;
      const colonIdx = entityKey.indexOf(":");
      if (colonIdx !== -1) {
        tenantId = entityKey.slice(0, colonIdx);
        vendorId = entityKey.slice(colonIdx + 1);
      } else {
        vendorId = entityKey;
      }

      // Sjekk om backlogen er tom. Ingen pending-rader = ingenting å varsle om.
      let pendingCount = 0;
      try {
        const countRows = (await db.execute(sql`
          SELECT COUNT(*)::int AS cnt
          FROM automation_runs
          WHERE kind = 'fulfillment_split_retry'
            AND status = 'pending'
            AND (details->>'vendorId') = ${vendorId}
        `)).rows as Array<{ cnt: number }>;
        pendingCount = Number(countRows[0]?.cnt ?? 0);
      } catch (err) {
        logger.warn("DriftskoAlerts", "findExpiringVendorSnoozes: backlog-sjekk feilet", {
          error: String(err),
          vendorId,
        });
        // Feiler vi sjekken er det tryggere å varsle enn å tie.
        pendingCount = 1;
      }

      if (pendingCount === 0) continue;

      // Slå opp vendor-navn best-effort.
      let vendorName = vendorId;
      try {
        const nameRows = (await db.execute(sql`
          SELECT name FROM vendors WHERE id = ${vendorId} LIMIT 1
        `)).rows as Array<{ name: string | null }>;
        vendorName = nameRows[0]?.name ?? vendorId;
      } catch { /* best-effort */ }

      const expiresAt = row.expires_at instanceof Date
        ? row.expires_at
        : new Date(row.expires_at);
      const minutesLeft = Math.max(0, Math.round((expiresAt.getTime() - Date.now()) / 60_000));
      const reasonNote = row.reason ? ` Opprinnelig begrunnelse: "${row.reason}".` : "";

      candidates.push({
        kind: "vendor_snooze_expiring" as const,
        entityKey,
        tenantId,
        title: `Snooze for vendor "${vendorName}" utløper om ${minutesLeft} min`,
        message:
          `Snoozen utløper kl. ${expiresAt.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" })} ` +
          `og vendoren har fortsatt ${pendingCount} pending splitter i backlogen.${reasonNote} ` +
          `Forleng snoozen eller fikse rotårsaken fra Marketplace-fanen.`,
        link: buildFulfillmentSplitBacklogLink(vendorId),
        logMeta: { vendorId, tenantId, pendingCount, minutesLeft },
        // Dedup 2t — ett varsel per vendor per snooze-utløp-vindu.
        dedupWindowMinutesOverride: VENDOR_SNOOZE_EXPIRY_DEDUP_MINUTES,
      });
    }

    return candidates;
  } catch (err) {
    logger.error("DriftskoAlerts", "findExpiringVendorSnoozes feilet", { error: String(err) });
    return [];
  }
}

// ---------------------------------------------------------------------------
// Hovedjobb
// ---------------------------------------------------------------------------

let lastRun = 0;
const MIN_INTERVAL_MS = 60 * 1000;

// Task #593 — Consent-duplikat-skannen er en regresjons-vakt og trenger
// ikke kjøre hvert minutt sammen med de andre kandidatene; én gang i timen
// holder. Vi tracker siste skann separat slik at den ikke blir
// piggy-backet på den per-minutt throttlen.
let lastConsentDuplicateScanAt = 0;

// Task #3011 — Snooze-utløp-vakt kjøres maks én gang i timen (en kjøring
// per time er mer enn nok når vi varsler om snoozes som utløper om < 2t).
let lastSnoozeExpiryScanAt = 0;
const SNOOZE_EXPIRY_INTERVAL_MS = 60 * 60 * 1000;
const CONSENT_DUPLICATE_INTERVAL_MS = 60 * 60 * 1000;
export const CONSENT_DUPLICATE_INTERVAL_MS_EXPORT = CONSENT_DUPLICATE_INTERVAL_MS;

// Task #2396 — Lønnsomhets-skannen er tung (full aggregat over rullerende
// vindu) og verdien er én gang i døgnet — vi vil ikke krasje med Quick-
// tasks-throttlen hvert minutt. Egen markør med ~23-timers-intervall så
// vi treffer "neste natt" uavhengig av når daily-jobben kjørte.
let lastProductMarginScanAt = 0;
const PRODUCT_MARGIN_INTERVAL_MS = 23 * 60 * 60 * 1000;

// Task #3024 — Kost-per-ticket-skann pr. tenant. Trenger ikke kjøre hvert
// minutt — én gang i timen er nok til å fange budsjett-brudd raskt nok
// uten å hamre på agent-runs-tabellen.
let lastAgentBudgetScanAt = 0;
const AGENT_BUDGET_INTERVAL_MS = 60 * 60 * 1000;
// 24t dedup pr. tenant så ikke samme tenant spammer hver time når brudd
// vedvarer over flere dager.
export const HELPDESK_AGENT_BUDGET_DEDUP_MINUTES = 24 * 60;

// Task #890 — Persistert status om vakten, slik at Driftsko-konsollen kan
// vise "sist kjørt"-tidspunkt og current-count uten å grave i loggene.
// Modul-globalen `lastConsentDuplicateScanAt` resettes ved restart, så vi
// speiler den i system_settings for å gi operatøren en sann tilstand.
export interface ConsentDuplicateGuardStatus {
  lastRunAt: string | null;
  totalGroups: number;
  totalExtraRows: number;
  sampledGroups: number;
  triggered: boolean;
  forced: boolean;
  intervalMs: number;
  nextDueAt: string | null;
}

const consentGuardStatusSchema = z.object({
  lastRunAt: z.string().nullable().default(null),
  totalGroups: z.number().int().nonnegative().default(0),
  totalExtraRows: z.number().int().nonnegative().default(0),
  sampledGroups: z.number().int().nonnegative().default(0),
  triggered: z.boolean().default(false),
  forced: z.boolean().default(false),
});

async function persistConsentGuardStatus(snapshot: {
  lastRunAt: Date;
  totalGroups: number;
  totalExtraRows: number;
  sampledGroups: number;
  triggered: boolean;
  forced: boolean;
}): Promise<void> {
  try {
    await storage.setSystemSetting(SYSTEM_SETTING_KEYS.CONSENT_DUPLICATE_GUARD_STATUS, {
      lastRunAt: snapshot.lastRunAt.toISOString(),
      totalGroups: snapshot.totalGroups,
      totalExtraRows: snapshot.totalExtraRows,
      sampledGroups: snapshot.sampledGroups,
      triggered: snapshot.triggered,
      forced: snapshot.forced,
    });
  } catch (err) {
    logger.warn("DriftskoAlerts", "Klarte ikke persistere consent-vakt-status", {
      error: String(err),
    });
  }
}

export async function getConsentDuplicateGuardStatus(): Promise<ConsentDuplicateGuardStatus> {
  let lastRunAt: string | null = null;
  let totalGroups = 0;
  let totalExtraRows = 0;
  let sampledGroups = 0;
  let triggered = false;
  let forced = false;
  try {
    const raw = await storage.getSystemSetting<unknown>(SYSTEM_SETTING_KEYS.CONSENT_DUPLICATE_GUARD_STATUS);
    if (raw != null) {
      const parsed = consentGuardStatusSchema.safeParse(raw);
      if (parsed.success) {
        lastRunAt = parsed.data.lastRunAt;
        totalGroups = parsed.data.totalGroups;
        totalExtraRows = parsed.data.totalExtraRows;
        sampledGroups = parsed.data.sampledGroups;
        triggered = parsed.data.triggered;
        forced = parsed.data.forced;
      }
    }
  } catch (err) {
    logger.warn("DriftskoAlerts", "Klarte ikke lese consent-vakt-status", { error: String(err) });
  }

  // Foretrekk modul-globalens timestamp hvis den er nyere — den oppdateres
  // synkront når skannen kjører, mens system_setting-skrivingen kan ligge
  // bak hvis den feilet midlertidig.
  if (lastConsentDuplicateScanAt > 0) {
    const inMemoryIso = new Date(lastConsentDuplicateScanAt).toISOString();
    if (!lastRunAt || new Date(inMemoryIso).getTime() > new Date(lastRunAt).getTime()) {
      lastRunAt = inMemoryIso;
    }
  }

  const nextDueAt = lastRunAt
    ? new Date(new Date(lastRunAt).getTime() + CONSENT_DUPLICATE_INTERVAL_MS).toISOString()
    : null;

  return {
    lastRunAt,
    totalGroups,
    totalExtraRows,
    sampledGroups,
    triggered,
    forced,
    intervalMs: CONSENT_DUPLICATE_INTERVAL_MS,
    nextDueAt,
  };
}

export async function processDriftskoAlerts(options: { force?: boolean } = {}): Promise<{
  scanned: number;
  dispatched: number;
  skipped: number;
  failed: number;
}> {
  const now = Date.now();
  if (!options.force && now - lastRun < MIN_INTERVAL_MS) {
    return { scanned: 0, dispatched: 0, skipped: 0, failed: 0 };
  }
  lastRun = now;

  await ensureDriftskoAlertTable();
  const settings = await getDriftskoAlertSettings();
  if (!settings.enabled) {
    return { scanned: 0, dispatched: 0, skipped: 0, failed: 0 };
  }

  const hasRecipients =
    (settings.channels.email && settings.recipients.email.length > 0) ||
    (settings.channels.sms && settings.recipients.sms.length > 0) ||
    // Task #2384 — Slack-webhook teller som mottaker.
    (settings.channels.slack && settings.recipients.slack.length > 0);
  if (!hasRecipients) {
    return { scanned: 0, dispatched: 0, skipped: 0, failed: 0 };
  }

  const candidates: AlertCandidate[] = [];
  candidates.push(...(await findFailedScheduleRuns(settings.thresholds.scheduleRunLookbackMinutes)));
  if (settings.thresholds.sourceHealthCriticalEnabled) {
    candidates.push(...(await findSourceHealthCritical()));
  }
  candidates.push(...(await findStuckWooSyncs(settings.thresholds.wooSyncStuckMinutes)));
  // Task #447 — finans-overvåking
  candidates.push(...(await findMissingPayouts(settings.thresholds.payoutMissingHours)));
  candidates.push(...(await findDisputesNearDeadline(settings.thresholds.disputeDeadlineLeadHours)));
  // Task #1073 — silent regresjon på checkout per front
  candidates.push(...(await findStaleCheckoutFronts(
    settings.thresholds.frontCheckoutStaleHours,
    settings.thresholds.frontCheckoutTrafficLookbackHours,
  )));
  // Task #2384 — sync-feilrate over rullerende vindu (channel_sync_jobs +
  // woo_sync_log).
  if (settings.thresholds.syncFailureRateEnabled) {
    candidates.push(...(await findHighSyncFailureRate(
      settings.thresholds.syncFailureRatePercent,
      settings.thresholds.syncFailureRateWindowMinutes,
      settings.thresholds.syncFailureRateMinSamples,
    )));
  }

  // Task #3001 / Task #3009 — Vendor-split backlog. Lett aggregat-spørring;
  // kjøres hver tikk men dedupes pr. (tenant, vendor) i et 24t-vindu via
  // `dedupWindowMinutesOverride` slik at samme vendor maks varsler 1x/døgn.
  if (settings.thresholds.fulfillmentSplitBacklogEnabled) {
    candidates.push(...(await findFulfillmentSplitBacklog(settings.thresholds)));
  }

  // Task #3011 — Snooze-utløp-vakt. Kjøres maks én gang i timen; dedupes
  // pr. vendor i 2t-vinduet. Hopper over vendors med tom backlog.
  if (options.force || now - lastSnoozeExpiryScanAt >= SNOOZE_EXPIRY_INTERVAL_MS) {
    lastSnoozeExpiryScanAt = now;
    const snoozeExpiryCandidates = await findExpiringVendorSnoozes();
    if (snoozeExpiryCandidates.length > 0) {
      logger.info(
        "DriftskoAlerts",
        `Snooze-utløp-skann — ${snoozeExpiryCandidates.length} vendor(er) med utløpende snooze og ikke-tom backlog`,
        { force: Boolean(options.force) },
      );
    }
    candidates.push(...snoozeExpiryCandidates);
  }

  // Task #2396 — Lønnsomhets-vakt. Tung aggregat-spørring; throttles til
  // én gang per døgn (eller force=true fra admin "Kjør skann nå").
  if (
    settings.thresholds.productMarginEnabled &&
    (options.force || now - lastProductMarginScanAt >= PRODUCT_MARGIN_INTERVAL_MS)
  ) {
    lastProductMarginScanAt = now;
    const marginCandidates = await findUnprofitableProducts(
      settings.thresholds.productMarginPercent,
      settings.thresholds.productMarginWindowDays,
      settings.thresholds.productMarginMinOrders,
    );
    logger.info(
      "DriftskoAlerts",
      `Lønnsomhets-skann kjørt — ${marginCandidates.length === 0 ? "ingen produkter under terskel" : `${marginCandidates.length} produkt(er) under terskel`}`,
      { triggered: marginCandidates.length > 0, force: Boolean(options.force) },
    );
    candidates.push(...marginCandidates);
  }

  // Task #3024 — Helpdesk-agent budsjett-vakt. Per-tenant terskel for
  // kost-per-ticket. Hourly throttle + 24t dedup pr. tenant.
  if (options.force || now - lastAgentBudgetScanAt >= AGENT_BUDGET_INTERVAL_MS) {
    lastAgentBudgetScanAt = now;
    const agentBudgetCandidates = await findHelpdeskAgentBudgetBreaches();
    if (agentBudgetCandidates.length > 0) {
      logger.info(
        "DriftskoAlerts",
        `Helpdesk-agent budsjett-skann — ${agentBudgetCandidates.length} tenant(er) over terskel`,
        { force: Boolean(options.force) },
      );
    }
    candidates.push(...agentBudgetCandidates);
  }

  // Task #593 — Consent-duplikat-vakt. Kjører maks én gang i timen, eller
  // umiddelbart hvis force er satt (admin trykker "Kjør skann nå"). Vi
  // logger hver kjøring på info-nivå slik at operatøren ser når sjekken
  // begynte og at den fortsatt går — uavhengig av om den fant duplikater.
  if (options.force || now - lastConsentDuplicateScanAt >= CONSENT_DUPLICATE_INTERVAL_MS) {
    lastConsentDuplicateScanAt = now;
    const consentCandidates = await findConsentLogDuplicateCurrent();
    const consentMeta = consentCandidates[0]?.logMeta ?? {};
    logger.info(
      "DriftskoAlerts",
      `Consent-duplikat-skann kjørt — ${consentCandidates.length === 0 ? "ingen brudd" : `${consentCandidates.length} varsel-kandidat(er)`}`,
      {
        triggered: consentCandidates.length > 0,
        force: Boolean(options.force),
        ...consentMeta,
      },
    );
    // Task #890 — persistér status så Driftsko-konsollen kan vise siste
    // kjøring + current-count uten å lese loggene. Vi lagrer alltid (også
    // ved 0 funn) slik at "sist grønn"-tidspunktet er ferskt.
    await persistConsentGuardStatus({
      lastRunAt: new Date(now),
      totalGroups: Number(consentMeta.totalGroups ?? 0),
      totalExtraRows: Number(consentMeta.totalExtraRows ?? 0),
      sampledGroups: Number(consentMeta.sampledGroups ?? 0),
      triggered: consentCandidates.length > 0,
      forced: Boolean(options.force),
    });
    candidates.push(...consentCandidates);
  }

  let dispatched = 0;
  let skipped = 0;
  let failed = 0;

  for (const candidate of candidates) {
    // Task #2261 — drift kan kvittere ut et kjent vedvarende varsel for
    // N dager via snooze-tabellen. Dette respekteres nå for alle scan-
    // funksjoner (tidligere kun `front_brand_fallback` via watch'en) slik
    // at woo-sync-stuck, dispute-deadline-near osv. også kan dempes uten
    // å skru av varsel-typen helt.
    const snoozed = await isAlertSnoozed(candidate.kind, candidate.entityKey);
    if (snoozed) {
      skipped += 1;
      continue;
    }
    const already = await isAlreadyDispatched(
      candidate.kind,
      candidate.entityKey,
      // Task #3009 — fulfillment-split-backlog krever 24t dedup, ikke 30 min.
      candidate.dedupWindowMinutesOverride ?? settings.dedupWindowMinutes,
    );
    if (already) {
      skipped += 1;
      continue;
    }
    const result = await dispatchAlert(candidate, settings);
    await recordDispatch({
      kind: candidate.kind,
      entityKey: candidate.entityKey,
      channels: result.channels,
      status: result.status,
      title: candidate.title,
      message: candidate.message,
      errorMessage: result.errors.length > 0 ? result.errors.join("; ") : null,
    });
    if (result.status === "failed") failed += 1;
    else dispatched += 1;
  }

  if (candidates.length > 0) {
    logger.info(
      "DriftskoAlerts",
      `Skannet ${candidates.length} kandidat(er) — dispatched:${dispatched} skipped:${skipped} failed:${failed}`,
    );
  }

  return { scanned: candidates.length, dispatched, skipped, failed };
}

// ---------------------------------------------------------------------------
// Ad-hoc dispatch — brukes av andre tjenester (f.eks. inntekts-prognose
// Task #830) for å sende et engangs-varsel uten å ligge i en skann-tabell.
// Respekterer settings.enabled, kanaler og dedup-vinduet.
// ---------------------------------------------------------------------------

export async function dispatchAdHocAlert(params: {
  kind: AlertKind;
  entityKey: string;
  title: string;
  message: string;
  link?: string | null;
}): Promise<{ status: "sent" | "partial" | "failed" | "skipped" | "disabled"; channels: string[]; errors: string[] }> {
  await ensureDriftskoAlertTable();
  const settings = await getDriftskoAlertSettings();
  if (!settings.enabled) return { status: "disabled", channels: [], errors: [] };
  const hasRecipients =
    (settings.channels.email && settings.recipients.email.length > 0) ||
    (settings.channels.sms && settings.recipients.sms.length > 0) ||
    (settings.channels.slack && settings.recipients.slack.length > 0);
  if (!hasRecipients) return { status: "disabled", channels: [], errors: [] };

  const candidate: AlertCandidate = {
    kind: params.kind,
    entityKey: params.entityKey,
    title: params.title,
    message: params.message,
    link: params.link ?? null,
  };

  const already = await isAlreadyDispatched(candidate.kind, candidate.entityKey, settings.dedupWindowMinutes);
  if (already) return { status: "skipped", channels: [], errors: [] };

  const result = await dispatchAlert(candidate, settings);
  await recordDispatch({
    kind: candidate.kind,
    entityKey: candidate.entityKey,
    channels: result.channels,
    status: result.status,
    title: candidate.title,
    message: candidate.message,
    errorMessage: result.errors.length > 0 ? result.errors.join("; ") : null,
  });
  return result;
}

// ---------------------------------------------------------------------------
// Test-utsendelse fra admin-UI
// ---------------------------------------------------------------------------

export async function sendTestDriftskoAlert(): Promise<{
  channels: string[];
  status: "sent" | "partial" | "failed";
  errors: string[];
}> {
  const settings = await getDriftskoAlertSettings();
  const candidate: AlertCandidate = {
    kind: "schedule_run_failed",
    entityKey: `test-${Date.now()}`,
    title: "Test-varsel fra Driftskø-overvåker",
    message: "Dette er en test for å bekrefte at e-post / SMS-mottakere er korrekt konfigurert. Hvis du ikke skulle fått dette, fjern deg selv fra mottakerlisten i Innstillinger → Driftskø-varsler.",
    link: "/admin/_shell/driftsko",
  };
  const result = await dispatchAlert(candidate, settings);
  // Logg test-utsendelser også, så de vises i historikken (men uten dedup —
  // samme entityKey hver test ville ellers blokkere senere tester).
  await ensureDriftskoAlertTable();
  await recordDispatch({
    kind: candidate.kind,
    entityKey: candidate.entityKey,
    channels: result.channels,
    status: result.status,
    title: candidate.title,
    message: candidate.message,
    errorMessage: result.errors.length > 0 ? result.errors.join("; ") : null,
  });
  return result;
}

// ---------------------------------------------------------------------------
// Historikk-lesere for admin-UI
// ---------------------------------------------------------------------------

export interface DriftskoAlertDispatchRow {
  id: string;
  kind: string;
  entityKey: string;
  channels: string[];
  status: string;
  title: string;
  message: string;
  errorMessage: string | null;
  dispatchedAt: string;
  // Task #2384 — bekreftelses-felter, null hvis ikke kvittert.
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  acknowledgmentNote: string | null;
}

export async function listRecentDispatches(limit = 50): Promise<DriftskoAlertDispatchRow[]> {
  await ensureDriftskoAlertTable();
  try {
    const rows = (await db.execute(sql`
      SELECT id, kind, entity_key, channels, status, title, message, error_message, dispatched_at,
             acknowledged_at, acknowledged_by, acknowledgment_note
      FROM driftsko_alert_dispatches
      ORDER BY dispatched_at DESC
      LIMIT ${Math.max(1, Math.min(limit, 200))}
    `)).rows as Array<{
      id: string;
      kind: string;
      entity_key: string;
      channels: string[] | null;
      status: string;
      title: string;
      message: string;
      error_message: string | null;
      dispatched_at: string | Date;
      acknowledged_at: string | Date | null;
      acknowledged_by: string | null;
      acknowledgment_note: string | null;
    }>;
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      entityKey: r.entity_key,
      channels: Array.isArray(r.channels) ? r.channels : [],
      status: r.status,
      title: r.title,
      message: r.message,
      errorMessage: r.error_message,
      dispatchedAt:
        r.dispatched_at instanceof Date
          ? r.dispatched_at.toISOString()
          : new Date(r.dispatched_at).toISOString(),
      acknowledgedAt: r.acknowledged_at
        ? (r.acknowledged_at instanceof Date
            ? r.acknowledged_at.toISOString()
            : new Date(r.acknowledged_at).toISOString())
        : null,
      acknowledgedBy: r.acknowledged_by,
      acknowledgmentNote: r.acknowledgment_note,
    }));
  } catch (err) {
    logger.error("DriftskoAlerts", "listRecentDispatches feilet", { error: String(err) });
    return [];
  }
}

// Task #2384 — Bekreft ut en alarm. Markerer raden som håndtert; UI viser
// hvem og når. Idempotent — gjenbruker første ack om kalt flere ganger.
export async function acknowledgeAlertDispatch(params: {
  id: string;
  actor: string;
  note?: string | null;
}): Promise<{ ok: boolean; alreadyAcked: boolean }> {
  await ensureDriftskoAlertTable();
  try {
    const result = await db.execute(sql`
      UPDATE driftsko_alert_dispatches
      SET acknowledged_at = NOW(),
          acknowledged_by = ${params.actor},
          acknowledgment_note = ${params.note ?? null}
      WHERE id = ${params.id}
        AND acknowledged_at IS NULL
      RETURNING id
    `);
    if (result.rowCount && result.rowCount > 0) {
      return { ok: true, alreadyAcked: false };
    }
    // Sjekk om raden eksisterer og allerede er ack-et
    const existing = await db.execute(sql`
      SELECT acknowledged_at FROM driftsko_alert_dispatches WHERE id = ${params.id}
    `);
    if (existing.rowCount && existing.rowCount > 0) {
      return { ok: true, alreadyAcked: true };
    }
    return { ok: false, alreadyAcked: false };
  } catch (err) {
    logger.error("DriftskoAlerts", "acknowledgeAlertDispatch feilet", { error: String(err) });
    return { ok: false, alreadyAcked: false };
  }
}

// Task #2384 — Drilldown-rad for sync-feilrate-grafen. Forenes på tvers av
// channel_sync_jobs (multi-channel adapter) og woo_sync_log (legacy Woo).
export interface FailedSyncRow {
  source: "channel" | "woo";
  id: string;
  type: string;
  channelId: string | null;
  status: string;
  message: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export async function listFailedSyncsInWindow(params: {
  fromIso: string;
  toIso: string;
  limit?: number;
}): Promise<FailedSyncRow[]> {
  const limit = Math.max(1, Math.min(params.limit ?? 200, 500));
  try {
    const channelRows = (await db.execute(sql`
      SELECT id, channel_id, type, status, message, started_at, finished_at
      FROM channel_sync_jobs
      WHERE status = 'failed'
        AND started_at >= ${params.fromIso}::timestamptz
        AND started_at <= ${params.toIso}::timestamptz
      ORDER BY started_at DESC
      LIMIT ${limit}
    `)).rows as Array<{
      id: string;
      channel_id: string;
      type: string;
      status: string;
      message: string | null;
      started_at: string | Date;
      finished_at: string | Date | null;
    }>;
    const wooRows = (await db.execute(sql`
      SELECT id, sync_type, status, errors, started_at, completed_at
      FROM woo_sync_log
      WHERE status = 'failed'
        AND started_at >= ${params.fromIso}::timestamptz
        AND started_at <= ${params.toIso}::timestamptz
      ORDER BY started_at DESC
      LIMIT ${limit}
    `)).rows as Array<{
      id: string;
      sync_type: string;
      status: string;
      errors: string | null;
      started_at: string | Date;
      completed_at: string | Date | null;
    }>;
    const toIso = (v: string | Date) => v instanceof Date ? v.toISOString() : new Date(v).toISOString();
    const merged: FailedSyncRow[] = [
      ...channelRows.map((r) => ({
        source: "channel" as const,
        id: r.id,
        type: r.type,
        channelId: r.channel_id,
        status: r.status,
        message: r.message,
        startedAt: toIso(r.started_at),
        finishedAt: r.finished_at ? toIso(r.finished_at) : null,
      })),
      ...wooRows.map((r) => ({
        source: "woo" as const,
        id: r.id,
        type: r.sync_type,
        channelId: null,
        status: r.status,
        message: r.errors,
        startedAt: toIso(r.started_at),
        finishedAt: r.completed_at ? toIso(r.completed_at) : null,
      })),
    ];
    merged.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return merged.slice(0, limit);
  } catch (err) {
    logger.error("DriftskoAlerts", "listFailedSyncsInWindow feilet", { error: String(err) });
    return [];
  }
}

// Task #2384 — Bucket-aggregat for sync-feilrate-trend (UI-graf). Returnerer
// total + failed pr. tidsbøtte over et vindu, slik at admin kan se trend
// uten å hente hver enkelt sync-rad.
export interface SyncFailureTrendBucket {
  bucketStart: string;
  total: number;
  failed: number;
  failureRatePercent: number;
}

export async function getSyncFailureTrend(params: {
  windowMinutes: number;
  bucketMinutes: number;
}): Promise<SyncFailureTrendBucket[]> {
  const windowMinutes = Math.max(5, Math.min(params.windowMinutes, 1440 * 7));
  const bucketMinutes = Math.max(1, Math.min(params.bucketMinutes, windowMinutes));
  try {
    const rows = (await db.execute(sql`
      WITH bucket_size AS (SELECT (${bucketMinutes} || ' minutes')::interval AS span),
      attempts AS (
        SELECT started_at, status FROM channel_sync_jobs
          WHERE started_at > NOW() - (${windowMinutes} || ' minutes')::interval
            AND status IN ('failed','completed')
        UNION ALL
        SELECT started_at, status FROM woo_sync_log
          WHERE started_at > NOW() - (${windowMinutes} || ' minutes')::interval
            AND status IN ('failed','completed','success')
      )
      SELECT
        to_timestamp(floor(extract(epoch FROM started_at) / EXTRACT(EPOCH FROM (SELECT span FROM bucket_size))) * EXTRACT(EPOCH FROM (SELECT span FROM bucket_size))) AS bucket_start,
        COUNT(*)::int AS total,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END)::int AS failed
      FROM attempts
      GROUP BY 1
      ORDER BY 1 ASC
    `)).rows as Array<{
      bucket_start: string | Date;
      total: number;
      failed: number;
    }>;
    return rows.map((r) => {
      const total = Number(r.total) || 0;
      const failed = Number(r.failed) || 0;
      return {
        bucketStart: r.bucket_start instanceof Date
          ? r.bucket_start.toISOString()
          : new Date(r.bucket_start).toISOString(),
        total,
        failed,
        failureRatePercent: total > 0 ? Math.round((failed / total) * 1000) / 10 : 0,
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "getSyncFailureTrend feilet", { error: String(err) });
    return [];
  }
}

// Task #2384 — Sync-feilrate-skann. Aggregerer failed/total i vinduet og
// emitterer alarm når raten overstiger terskel og vi har minst N samples.
async function findHighSyncFailureRate(
  thresholdPercent: number,
  windowMinutes: number,
  minSamples: number,
): Promise<AlertCandidate[]> {
  try {
    const rows = (await db.execute(sql`
      WITH attempts AS (
        SELECT status FROM channel_sync_jobs
          WHERE started_at > NOW() - (${windowMinutes} || ' minutes')::interval
            AND status IN ('failed','completed')
        UNION ALL
        SELECT status FROM woo_sync_log
          WHERE started_at > NOW() - (${windowMinutes} || ' minutes')::interval
            AND status IN ('failed','completed','success')
      )
      SELECT
        COUNT(*)::int AS total,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END)::int AS failed
      FROM attempts
    `)).rows as Array<{ total: number; failed: number }>;
    const total = Number(rows[0]?.total ?? 0);
    const failed = Number(rows[0]?.failed ?? 0);
    if (total < minSamples) return [];
    const ratePct = total > 0 ? (failed / total) * 100 : 0;
    if (ratePct < thresholdPercent) return [];
    const ratePctRounded = Math.round(ratePct * 10) / 10;
    // Bucket entityKey pr. time + terskel slik at dedup-vinduet treffer:
    // samme bøtte i samme time = samme alert; ny time = nytt alert.
    const hourBucket = new Date(Math.floor(Date.now() / (60 * 60_000)) * 60 * 60_000)
      .toISOString();
    return [{
      kind: "sync_failure_rate_high" as const,
      entityKey: `pct${thresholdPercent}|win${windowMinutes}|${hourBucket}`,
      title: `Sync-feilrate ${ratePctRounded}% over siste ${windowMinutes} min`,
      message:
        `${failed} av ${total} sync-jobber har feilet siste ${windowMinutes} minutter ` +
        `(terskel ${thresholdPercent}%). Åpne Driftskø → Sync-trend for å se hvilke kanaler/typer som feiler.`,
      link: "/admin/_shell/driftsko",
    }];
  } catch (err) {
    logger.error("DriftskoAlerts", "findHighSyncFailureRate feilet", { error: String(err) });
    return [];
  }
}

// ---------------------------------------------------------------------------
// Task #2396 — Lønnsomhets-vakt: aggregert margin pr. produkt × kanal ×
// fulfillment over rullerende vindu fra `orders_actual_economics`. Emitter
// en alarm pr. (product, channel, fulfillment)-kombinasjon som havner på
// negativ margin eller under konfigurerbar prosent-terskel. `minOrders`
// hindrer at én enkelt avvik-ordre fyrer alarm.
// ---------------------------------------------------------------------------
async function findUnprofitableProducts(
  thresholdPercent: number,
  windowDays: number,
  minOrders: number,
): Promise<AlertCandidate[]> {
  try {
    const rows = (await db.execute(sql`
      WITH agg AS (
        SELECT
          oae.product_id,
          oae.channel,
          oae.fulfillment_method,
          oae.tenant_id,
          oae.front_id,
          COUNT(DISTINCT oae.order_id)::int AS orders,
          SUM(oae.gross_revenue_ore)::bigint AS gross_ore,
          SUM(oae.net_revenue_ore)::bigint AS net_ore,
          SUM(oae.total_cost_ore)::bigint AS cost_ore,
          SUM(oae.contribution_margin_ore)::bigint AS margin_ore
        FROM orders_actual_economics oae
        WHERE oae.computed_at >= NOW() - (${windowDays} || ' days')::interval
        GROUP BY oae.product_id, oae.channel, oae.fulfillment_method, oae.tenant_id, oae.front_id
      )
      SELECT
        agg.product_id,
        agg.channel,
        agg.fulfillment_method,
        agg.tenant_id,
        agg.front_id,
        agg.orders,
        agg.gross_ore,
        agg.net_ore,
        agg.cost_ore,
        agg.margin_ore,
        p.name AS product_name,
        CASE
          WHEN agg.net_ore > 0 THEN (agg.margin_ore::numeric / agg.net_ore::numeric) * 100
          ELSE 0
        END AS margin_pct
      FROM agg
      LEFT JOIN products p ON p.id = agg.product_id
      WHERE agg.orders >= ${minOrders}
        AND (
          agg.margin_ore < 0
          OR (agg.net_ore > 0 AND (agg.margin_ore::numeric / agg.net_ore::numeric) * 100 < ${thresholdPercent})
        )
      ORDER BY agg.margin_ore ASC
      LIMIT 50
    `)).rows as Array<{
      product_id: string;
      channel: string | null;
      fulfillment_method: string | null;
      tenant_id: string | null;
      front_id: string | null;
      orders: number | string;
      gross_ore: number | string;
      net_ore: number | string;
      cost_ore: number | string;
      margin_ore: number | string;
      product_name: string | null;
      margin_pct: number | string;
    }>;

    return rows.map((r) => {
      const productName = r.product_name?.trim() || r.product_id;
      const channel = r.channel ?? "ukjent";
      const fulfillment = r.fulfillment_method ?? "ukjent";
      const orders = Number(r.orders);
      const marginOre = Number(r.margin_ore);
      const netOre = Number(r.net_ore);
      const costOre = Number(r.cost_ore);
      const marginPct = Number(r.margin_pct);
      const marginKr = (marginOre / 100).toFixed(2);
      const netKr = (netOre / 100).toFixed(2);
      const costKr = (costOre / 100).toFixed(2);
      // entityKey bucketer pr. (produkt, kanal, fulfillment) — dedup-vinduet
      // hindrer at samme kombinasjon re-varsler innen `dedupWindowMinutes`.
      const entityKey = `${r.product_id}::${channel}::${fulfillment}`;
      const isLoss = marginOre < 0;
      const title = isLoss
        ? `"${productName}" taper penger på ${channel}/${fulfillment}`
        : `"${productName}" har lav margin (${marginPct.toFixed(1)}%) på ${channel}/${fulfillment}`;
      const message =
        `Rullende ${windowDays} dager: ${orders} ordrelinje(r). ` +
        `Netto-inntekt ${netKr} kr, totale kost ${costKr} kr, ` +
        `contribution margin ${marginKr} kr (${marginPct.toFixed(2)}%).\n` +
        `Terskel: ${thresholdPercent}% (eller negativ margin).\n\n` +
        `Åpne Lønnsomhets-rapporten for å se kost-stacken og vurdere ` +
        `pris-justering, frakt-avtale eller kost-reforhandling.`;
      return {
        kind: "product_margin_negative" as const,
        entityKey,
        title,
        message,
        link: "/admin/nettbutikk/lonnsomhet-rapport",
        // Task #3066 — Tenanten kommer fra orders_actual_economics-raden;
        // propager til drift-innboksen så superadmin kan filtrere.
        tenantId: r.tenant_id ?? null,
        logMeta: {
          productId: r.product_id,
          productName,
          channel,
          fulfillmentMethod: fulfillment,
          tenantId: r.tenant_id,
          frontId: r.front_id,
          orders,
          marginOre,
          netOre,
          marginPct,
        },
      };
    });
  } catch (err) {
    logger.error("DriftskoAlerts", "findUnprofitableProducts feilet", { error: String(err) });
    return [];
  }
}

// Task #3001 — Vendor-split backlog. Aggregerer `automation_runs` med
// kind='fulfillment_split_retry' og status pending/failed pr. vendor
// innenfor et rullerende vindu. Emitter én alarm pr. vendor som er over
// pending- eller failed-terskel. EntityKey = vendor-id slik at dedup-
// vinduet (30 min default) hindrer at samme vendor varsler hvert tikk.
// Vendor-navn slås opp best-effort så meldingen blir leselig; mangler
// vendor-rad faller vi tilbake til id.
interface FulfillmentSplitBacklogRow {
  vendor_id: string;
  tenant_id: string | null;
  pending_count: number;
  failed_count: number;
  oldest_pending_at: Date | string | null;
}

// Task #3009 — dedup-vindu for vendor-split-backlog: maks 1 varsel pr.
// vendor pr. døgn (vs. 30 min globalt for andre alert-kinds). Eksportert
// så testene kan verifisere kravet uten å bygge full settings.
export const FULFILLMENT_SPLIT_BACKLOG_DEDUP_MINUTES = 24 * 60;

// Task #3009 — bygger deep-link til Marketplace → Utsatte splitter-fanen
// med vendor-id pre-fylt i søkefeltet. Eksportert for test.
export function buildFulfillmentSplitBacklogLink(vendorId: string): string {
  return `/admin/nettbutikk/marketplace?tab=splitter&vendor=${encodeURIComponent(vendorId)}`;
}

async function findFulfillmentSplitBacklog(
  thresholds: DriftskoAlertSettings["thresholds"],
): Promise<AlertCandidate[]> {
  const defaultPending = thresholds.fulfillmentSplitBacklogPendingThreshold;
  const defaultFailed = thresholds.fulfillmentSplitBacklogFailedThreshold;
  const defaultWindow = thresholds.fulfillmentSplitBacklogWindowMinutes;
  const defaultAge = thresholds.fulfillmentSplitBacklogOldestPendingMinutes;
  const perTenant = thresholds.fulfillmentSplitBacklogPerTenant ?? {};

  // Vi må kunne bruke per-tenant-vinduer for failed-tellingen, så vi
  // henter rådata pr. (tenant, vendor) i ett sveip og aggregerer i JS i
  // stedet for å pre-filtrere i SQL. Dette er trygt fordi pending+failed
  // er småtall (max-tak ~ MAX_ATTEMPTS-rader pr. ordre × N ordrer i
  // backlog) og filtrert til relevant kind. For å beskytte mot
  // patologiske datasett ber vi DB-en om en romslig max-grense.
  try {
    const rows = (await db.execute(sql`
      SELECT
        COALESCE(details->>'tenantId', '') AS tenant_id,
        (details->>'vendorId') AS vendor_id,
        status,
        started_at,
        finished_at
      FROM automation_runs
      WHERE kind = 'fulfillment_split_retry'
        AND (details->>'vendorId') IS NOT NULL
        AND (
          status = 'pending'
          OR (status = 'failed'
              AND COALESCE(finished_at, started_at) > NOW() - INTERVAL '7 days')
        )
      LIMIT 5000
    `)).rows as Array<{
      tenant_id: string;
      vendor_id: string;
      status: string;
      started_at: Date | string | null;
      finished_at: Date | string | null;
    }>;

    if (rows.length === 0) return [];

    interface Bucket {
      tenantId: string;
      vendorId: string;
      pending: number;
      failed: number;
      oldestPendingAt: number | null;
    }
    const buckets = new Map<string, Bucket>();
    const now = Date.now();

    for (const r of rows) {
      const tenantId = r.tenant_id || "default";
      const cfg = perTenant[tenantId] ?? {};
      const windowMinutes = cfg.windowMinutes ?? defaultWindow;
      const cutoffMs = now - windowMinutes * 60_000;
      const ts = r.finished_at ?? r.started_at;
      const tsMs = ts ? new Date(ts).getTime() : 0;

      if (r.status === "failed" && tsMs < cutoffMs) continue;

      const key = `${tenantId}::${r.vendor_id}`;
      let b = buckets.get(key);
      if (!b) {
        b = { tenantId, vendorId: r.vendor_id, pending: 0, failed: 0, oldestPendingAt: null };
        buckets.set(key, b);
      }
      if (r.status === "pending") {
        b.pending += 1;
        const startedMs = r.started_at ? new Date(r.started_at).getTime() : null;
        if (startedMs && (b.oldestPendingAt === null || startedMs < b.oldestPendingAt)) {
          b.oldestPendingAt = startedMs;
        }
      } else if (r.status === "failed") {
        b.failed += 1;
      }
    }

    // Slå opp vendor-navn én gang for hele batchen — billig og gir
    // leselig melding. Best-effort; mangler navn faller vi til id.
    const vendorIds = Array.from(new Set(Array.from(buckets.values()).map((b) => b.vendorId)));
    const nameById = new Map<string, string>();
    if (vendorIds.length > 0) {
      try {
        const vendorRows = (await db.execute(sql`
          SELECT id, name FROM vendors WHERE id IN (${sql.join(vendorIds.map((id) => sql`${id}`), sql`, `)})
        `)).rows as Array<{ id: string; name: string | null }>;
        for (const v of vendorRows) {
          if (v.name) nameById.set(v.id, v.name);
        }
      } catch { /* best-effort */ }
    }

    const candidates: AlertCandidate[] = [];
    for (const b of buckets.values()) {
      const cfg = perTenant[b.tenantId] ?? {};
      const pendingThreshold = cfg.pendingThreshold ?? defaultPending;
      const failedThreshold = cfg.failedThreshold ?? defaultFailed;
      const windowMinutes = cfg.windowMinutes ?? defaultWindow;
      const ageThresholdMin = cfg.oldestPendingMinutes ?? defaultAge;

      const oldestAgeMin = b.oldestPendingAt
        ? Math.round((now - b.oldestPendingAt) / 60_000)
        : 0;

      const triggers: string[] = [];
      if (b.pending >= pendingThreshold) {
        triggers.push(`${b.pending} pending (terskel ${pendingThreshold})`);
      }
      if (b.failed >= failedThreshold) {
        triggers.push(`${b.failed} failed siste ${windowMinutes} min (terskel ${failedThreshold})`);
      }
      // Task #3009 — age-grenen: én lang-fastlåst ordre er nok til varsel.
      if (ageThresholdMin > 0 && oldestAgeMin >= ageThresholdMin) {
        const hours = Math.round(oldestAgeMin / 60);
        const thresholdHours = Math.round(ageThresholdMin / 60);
        triggers.push(`eldste pending er ${hours}t gammel (terskel ${thresholdHours}t)`);
      }
      if (triggers.length === 0) continue;

      const name = nameById.get(b.vendorId) ?? b.vendorId;
      const ageNote = oldestAgeMin > 0
        ? ` Eldste pending-rad er ${oldestAgeMin} min gammel.`
        : "";
      // entityKey inkluderer tenant så samme vendor-id i to tenants ikke
      // krasjer i dedup-tabellen. For default-tenant beholder vi rå
      // vendor-id-form for bakoverkompat med eksisterende snoozes/UI.
      const entityKey = b.tenantId === "default"
        ? b.vendorId
        : `${b.tenantId}:${b.vendorId}`;

      candidates.push({
        kind: "fulfillment_split_backlog" as const,
        entityKey,
        // Task #3066 — "default" er en placeholder for rader uten tenant
        // i details.tenantId; ikke skriv den til drift-innboksen.
        tenantId: b.tenantId && b.tenantId !== "default" ? b.tenantId : null,
        title: `Vendor "${name}" har utsatte splittinger`,
        message:
          `${triggers.join(" · ")} for fulfillment_split_retry.${ageNote} ` +
          `Sjekk vendor-status (aktiv? KYC? Stripe payouts?) og prøv på nytt fra "Utsatte splitter"-fanen.`,
        // Task #3009 — deep-link med vendor-filter pre-utfylt så drift
        // lander rett på den aktuelle vendoren.
        link: buildFulfillmentSplitBacklogLink(b.vendorId),
        logMeta: {
          tenantId: b.tenantId,
          vendorId: b.vendorId,
          pending: b.pending,
          failed: b.failed,
          oldestPendingAgeMin: oldestAgeMin,
          windowMinutes,
        },
        // Task #3009 — maks 1 varsel pr. vendor pr. døgn.
        dedupWindowMinutesOverride: FULFILLMENT_SPLIT_BACKLOG_DEDUP_MINUTES,
      });
    }

    // Stabil sortering: eldste fastlåste først, så høyest pending-tall.
    candidates.sort((a, b) => {
      const ageA = Number(a.logMeta?.oldestPendingAgeMin ?? 0);
      const ageB = Number(b.logMeta?.oldestPendingAgeMin ?? 0);
      if (ageB !== ageA) return ageB - ageA;
      return Number(b.logMeta?.pending ?? 0) - Number(a.logMeta?.pending ?? 0);
    });

    return candidates.slice(0, 50);
  } catch (err) {
    logger.error("DriftskoAlerts", "findFulfillmentSplitBacklog feilet", { error: String(err) });
    return [];
  }
}

// ---------------------------------------------------------------------------
// Task #3024 — Helpdesk-agent budsjett-vakt.
//
// For hver tenant med `helpdesk_agent_budgets.enabled=true` summerer vi
// `helpdesk_agent_runs.cost_ore` pr. ticket over tenants konfigurerte
// `window_days`, snitter over tickets, og emitter en alarm hvis snittet
// overstiger `cost_per_ticket_threshold_ore` OG vi har minst
// `min_tickets_for_alert` tickets i vinduet (false-positive-vern).
// ---------------------------------------------------------------------------
async function findHelpdeskAgentBudgetBreaches(): Promise<AlertCandidate[]> {
  try {
    // Hent alle aktive budsjett-rader. Mange-tenant-installasjoner har
    // typisk 1–20 tenants, så et fullt sveip er trygt.
    const budgetRows = (await db.execute(sql`
      SELECT tenant_id, cost_per_ticket_threshold_ore, window_days, min_tickets_for_alert
      FROM helpdesk_agent_budgets
      WHERE enabled = TRUE
      LIMIT 1000
    `)).rows as Array<{
      tenant_id: string;
      cost_per_ticket_threshold_ore: number | string;
      window_days: number | string;
      min_tickets_for_alert: number | string;
    }>;

    if (budgetRows.length === 0) return [];

    const candidates: AlertCandidate[] = [];

    for (const b of budgetRows) {
      const threshold = Number(b.cost_per_ticket_threshold_ore);
      const days = Number(b.window_days);
      const minTickets = Number(b.min_tickets_for_alert);

      const aggRes = (await db.execute(sql`
        WITH per_ticket AS (
          SELECT ticket_id, SUM(cost_ore)::bigint AS ticket_cost
          FROM helpdesk_agent_runs
          WHERE tenant_id = ${b.tenant_id}
            AND created_at >= NOW() - (${days} || ' days')::interval
            AND decision <> 'skipped'
          GROUP BY ticket_id
        )
        SELECT
          COUNT(*)::int AS tickets,
          COALESCE(AVG(ticket_cost), 0)::numeric AS avg_cost,
          COALESCE(SUM(ticket_cost), 0)::bigint AS total_cost
        FROM per_ticket
      `)).rows as Array<{ tickets: number; avg_cost: string | number; total_cost: string | number }>;

      const stats = aggRes[0] ?? { tickets: 0, avg_cost: 0, total_cost: 0 };
      const tickets = Number(stats.tickets);
      const avgCost = Math.round(Number(stats.avg_cost));
      const totalCost = Number(stats.total_cost);

      if (tickets < minTickets) continue;
      if (avgCost <= threshold) continue;

      const avgKr = (avgCost / 100).toFixed(2);
      const thresholdKr = (threshold / 100).toFixed(2);
      const totalKr = (totalCost / 100).toFixed(2);
      const overspendOre = avgCost - threshold;
      const overspendKr = (overspendOre / 100).toFixed(2);

      candidates.push({
        kind: "helpdesk_agent_cost_per_ticket_high" as const,
        // entityKey pr. tenant — dedup-vinduet (24t) hindrer spam når
        // bruddet vedvarer.
        entityKey: b.tenant_id,
        // Task #3066 — Budsjett-vakten er per definisjon tenant-scoped.
        tenantId: b.tenant_id,
        title: `Helpdesk-agent over budsjett (${avgKr} kr / sak)`,
        message:
          `Siste ${days} dager: ${tickets} sak(er) håndtert av AI-agenten med ` +
          `snitt-kost ${avgKr} kr / sak (terskel ${thresholdKr} kr). ` +
          `Total LLM-kost i vinduet: ${totalKr} kr. ` +
          `Overspend: ${overspendKr} kr / sak.\n\n` +
          `Sjekk KB-dekning, modell-valg og verktøy-bruk i AI-helpdesk-agent-` +
          `dashboardet. Du kan justere terskelen samme sted.`,
        link: "/admin/_shell/nettbutikk/helpdesk-agent",
        logMeta: {
          tenantId: b.tenant_id,
          tickets,
          avgCostOre: avgCost,
          thresholdOre: threshold,
          overspendOre,
          windowDays: days,
        },
        dedupWindowMinutesOverride: HELPDESK_AGENT_BUDGET_DEDUP_MINUTES,
      });
    }

    return candidates;
  } catch (err) {
    logger.error("DriftskoAlerts", "findHelpdeskAgentBudgetBreaches feilet", { error: String(err) });
    return [];
  }
}

// Task #3092 — Test-only eksport av den interne dispatchAlert-funksjonen
// slik at integration-testen kan pumpe en syntetisk AlertCandidate gjennom
// dispatch()-pipen og verifisere at orb_notifications-raden har riktig
// (category, tenant_id, dedup_key).
export const __testing = { dispatchAlert };
export type { AlertCandidate };
