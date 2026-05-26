// Task #3064 — Sentral dispatch for drift-/system-varsler.
//
// All ny varsel-kode skal gå hit. dispatch() skriver alltid en rad i
// `orb_notifications` (drift-innboksen i admin) og pinger admin-bjella
// (`admin_notifications`) for backwards-kompat. E-post går KUN til
// brukere som eksplisitt har skrudd på e-post for kategorien — og som
// default kun ved severity=critical (jf. user_notification_preferences).
// Push respekterer quiet hours.
//
// dispatch() krasjer ikke kallesiden ved feil; den logger og returnerer
// et resultat-objekt.
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { createOrbNotification, ensureOrbTables } from "../../orb-memory";
import { createAdminNotification } from "../../notifications";
import { getSystemSetting } from "../../storage/fronts";
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
  type NotificationChannel,
} from "@shared/schema/system";

const TAG = "NotifDispatch";

// Task #3088 — Varsel-storm-gruppering.
// Vinduet (minutter) innenfor hvilket varsler med samme dedup_key slås
// sammen til én rad ved å inkrementere group_count, i stedet for å sende
// én push per varsel. Push sendes kun når telleren treffer visse terskler.
const BUNDLE_WINDOW_MINUTES = 5;

// Terskel-verdier som trigger bundle-push. Alle andre antall dempes.
// Mønsteret (2, 5, 10, 25, 50, 100 …) begrenser push-støy ved store stormer
// men sikrer at admin alltid blir varslet om eskalering.
const BUNDLE_PUSH_THRESHOLDS = new Set([2, 5, 10, 25, 50, 100, 250, 500, 1000]);

export type DispatchSeverity = "info" | "warning" | "critical";

export interface DispatchInput {
  tenantId?: string | null;
  category: NotificationCategory;
  /** "kind:entity" — brukes for cooldown og som orb_notifications.type. */
  kind: string;
  severity: DispatchSeverity;
  title: string;
  body: string;
  /** Idempotent-nøkkel; hvis satt og samme nøkkel finnes innenfor
   *  `cooldownHours`, hoppes ny rad over. */
  dedupKey?: string | null;
  /** Cooldown-vindu i timer for dedupKey. Default 6t. */
  cooldownHours?: number;
  /** CTA-URL admin trykker for å gå til kilden. */
  sourceUrl?: string | null;
  metadata?: Record<string, unknown>;
  /** Hvis satt: kun denne brukeren ser varselet. NULL = alle admins. */
  recipientUserId?: string | null;
}

export interface DispatchResult {
  inboxWritten: boolean;
  adminBellWritten: boolean;
  emailedUserIds: string[];
  pushedUserIds: string[];
  skippedDedup: boolean;
  errors: string[];
}

function isInQuietHours(now: Date, start: string | null, end: string | null): boolean {
  if (!start || !end) return false;
  const m = (s: string): number | null => {
    const match = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
    if (!match) return null;
    const h = Number(match[1]);
    const mi = Number(match[2]);
    if (h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return h * 60 + mi;
  };
  const startM = m(start);
  const endM = m(end);
  if (startM == null || endM == null) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  if (startM === endM) return false;
  if (startM < endM) return cur >= startM && cur < endM;
  // krysser midnatt
  return cur >= startM || cur < endM;
}

interface BundleRow {
  id: string;
  groupCount: number;
  title: string;
  kind: string;
  category: string | null;
}

/** Finn en eksisterende (uløst) rad med samme dedupKey innenfor bundle-vinduet.
 *  Returnerer null hvis ingen slik rad finnes. */
async function findBundleRow(
  dedupKey: string,
  windowMinutes: number,
): Promise<BundleRow | null> {
  try {
    const safeMin = Math.max(1, Math.min(windowMinutes, 60));
    const res = await db.execute(sql`
      SELECT id,
             COALESCE(group_count, 1) AS group_count,
             title,
             type AS kind,
             category
      FROM orb_notifications
      WHERE dedup_key = ${dedupKey}
        AND resolved_at IS NULL
        AND created_at > NOW() - (${safeMin} || ' minutes')::interval
      ORDER BY created_at DESC
      LIMIT 1
    `);
    const row = (res.rows?.[0] ?? null) as {
      id: string;
      group_count: number;
      title: string;
      kind: string;
      category: string | null;
    } | null;
    if (!row) return null;
    return {
      id: row.id,
      groupCount: Number(row.group_count ?? 1),
      title: row.title,
      kind: row.kind,
      category: row.category,
    };
  } catch (err) {
    logger.warn(TAG, "findBundleRow feilet — behandler som ingen bundle-rad", { error: String(err) });
    return null;
  }
}

/** Inkrementer group_count og returner den nye verdien. */
async function incrementGroupCount(notifId: string): Promise<number> {
  try {
    const res = await db.execute(sql`
      UPDATE orb_notifications
      SET group_count = COALESCE(group_count, 1) + 1
      WHERE id = ${notifId}
      RETURNING group_count
    `);
    return Number((res.rows?.[0] as { group_count?: number } | undefined)?.group_count ?? 2);
  } catch (err) {
    logger.warn(TAG, "incrementGroupCount feilet", { error: String(err) });
    return 2;
  }
}

async function isInDedupCooldown(
  dedupKey: string,
  cooldownHours: number,
): Promise<boolean> {
  const safeHours = Math.max(1, Math.min(cooldownHours, 24 * 30));
  try {
    const res = await db.execute(sql`
      SELECT COUNT(*)::int AS count
      FROM orb_notifications
      WHERE dedup_key = ${dedupKey}
        AND resolved_at IS NULL
        AND created_at > NOW() - (${safeHours} || ' hours')::interval
      LIMIT 1
    `);
    const row = (res.rows?.[0] ?? null) as { count?: number } | null;
    return Number(row?.count ?? 0) > 0;
  } catch (err) {
    logger.warn(TAG, "dedup-check feilet — antar ingen cooldown", { error: String(err) });
    return false;
  }
}

interface UserPrefRow {
  user_id: string;
  email: string | null;
  enabled: boolean | null;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  quiet_override_critical: boolean | null;
}

/** Laster tenant-standard-preferanser fra system_settings.
 *  Returnerer `null` hvis ingen defaults er satt for tenanten. */
async function loadTenantDefaults(
  tenantId: string | null,
): Promise<Record<string, Record<string, boolean>> | null> {
  try {
    const key = `notif_tenant_defaults_${tenantId ?? "global"}`;
    return await getSystemSetting<Record<string, Record<string, boolean>>>(key);
  } catch {
    return null;
  }
}

/** Henter alle (user × channel)-prefs for en gitt (tenantId, category, channel).
 *  Faller tilbake til tenant-default FØR hardkodet default:
 *    1. Eksplisitt bruker-pref-rad → bruk den.
 *    2. Ingen bruker-pref-rad → sjekk tenant-defaults.
 *    3. Ingen tenant-defaults → hardkodet: inbox=ON, push=ON, email=OFF.
 *  Returnerer user-IDer som faktisk skal motta varselet på `channel`. */
export async function resolveRecipients(
  tenantId: string | null,
  category: NotificationCategory,
  channel: NotificationChannel,
  severity: DispatchSeverity,
  now: Date,
): Promise<string[]> {
  try {
    // Steg 1 — base-sett: ALLE aktive admins i tenanten (eller globalt
    // hvis tenantId er null). Vi bygger eksplisitt rekkefølge:
    // baseline + opt-in fra prefs, og lar opt-out (enabled=false) fjerne
    // brukere fra base. Uten dette ville en helt fersk admin uten en
    // pref-rad aldri fått kritisk e-post — det er presist det
    // kode-review-en plukket opp.
    //
    // users har ingen `tenant_id`-kolonne; vi scoper via
    // front_id → fronts.organization_id → organizations.tenant_id.
    // NULL front_id = global tilgang (typisk superadmin) og
    // inkluderes uansett. NULL tenantId (system-globalt varsel)
    // matcher alle admins.
    const baseRes = await db.execute(sql`
      SELECT u.id AS user_id, u.email
      FROM users u
      LEFT JOIN fronts f ON f.id = u.front_id
      LEFT JOIN organizations o ON o.id = f.organization_id
      WHERE u.active = true
        AND u.role IN ('admin','superadmin')
        AND (
          u.front_id IS NULL
          OR ${tenantId}::text IS NULL
          OR o.tenant_id = ${tenantId}
        )
    `);
    const baseRows = (baseRes.rows ?? []) as Array<{ user_id: string; email: string | null }>;
    const baseUsers = new Map<string, { email: string | null }>();
    for (const r of baseRows) baseUsers.set(r.user_id, { email: r.email });

    // Steg 2 — per-bruker prefs for (tenant, category, channel).
    const prefRes = await db.execute(sql`
      SELECT p.user_id,
             u.email,
             p.enabled,
             p.quiet_hours_start,
             p.quiet_hours_end,
             p.quiet_override_critical
      FROM user_notification_preferences p
      LEFT JOIN users u ON u.id = p.user_id
      WHERE p.category = ${category}
        AND p.channel = ${channel}
        AND (p.tenant_id = ${tenantId} OR (p.tenant_id IS NULL AND ${tenantId}::text IS NULL))
    `);
    const prefRows = (prefRes.rows ?? []) as unknown as UserPrefRow[];
    const prefByUser = new Map<string, UserPrefRow>();
    for (const r of prefRows) prefByUser.set(r.user_id, r);

    // Steg 3 — tenant-defaults (task #3094). Brukes som fallback for
    // brukere som ikke har eksplisitte pref-rader.
    const tenantDefaults = await loadTenantDefaults(tenantId);
    const tenantDefaultEnabled: boolean | null =
      tenantDefaults?.[category]?.[channel] ?? null;

    // Slå sammen kandidat-settet: base ∪ pref-eiere.
    const candidates = new Set<string>([
      ...baseUsers.keys(),
      ...prefByUser.keys(),
    ]);

    const out: string[] = [];
    for (const userId of candidates) {
      const pref = prefByUser.get(userId) ?? null;
      // Eksplisitt opt-out vinner alltid.
      if (pref && pref.enabled === false) continue;

      if (channel === "push") {
        const inQuiet = pref
          ? isInQuietHours(now, pref.quiet_hours_start, pref.quiet_hours_end)
          : false;
        if (inQuiet) {
          const override = pref?.quiet_override_critical ?? true;
          if (!(severity === "critical" && override)) continue;
        }
        // Push-default: ON (hardkodet) eller tenant-override.
        if (!pref) {
          const defaultOn = tenantDefaultEnabled !== null ? tenantDefaultEnabled : true;
          if (!defaultOn) continue;
        }
        out.push(userId);
        continue;
      }

      if (channel === "email") {
        if (severity === "critical") {
          // Critical går ut til hele baselinet med mindre eksplisitt
          // opt-out (håndtert over).
          out.push(userId);
          continue;
        }
        // Non-critical e-post: eksplisitt opt-in vinner.
        if (pref && pref.enabled === true) {
          out.push(userId);
          continue;
        }
        // Ingen pref-rad: bruk tenant-default (null = hardkodet OFF).
        if (!pref && tenantDefaultEnabled === true) {
          out.push(userId);
        }
        continue;
      }

      // inbox / annet: alle som ikke har opt-outet.
      // Ingen pref-rad: bruk tenant-default (null = hardkodet ON).
      if (!pref) {
        const defaultOn = tenantDefaultEnabled !== null ? tenantDefaultEnabled : true;
        if (!defaultOn) continue;
      }
      out.push(userId);
    }
    return out;
  } catch (err) {
    logger.warn(TAG, "resolveRecipients feilet", { error: String(err), category, channel });
    return [];
  }
}

export async function dispatch(input: DispatchInput): Promise<DispatchResult> {
  const result: DispatchResult = {
    inboxWritten: false,
    adminBellWritten: false,
    emailedUserIds: [],
    pushedUserIds: [],
    skippedDedup: false,
    errors: [],
  };

  if (!NOTIFICATION_CATEGORIES.includes(input.category)) {
    result.errors.push(`ukjent kategori: ${input.category}`);
    return result;
  }

  await ensureOrbTables();

  const cooldownHours = input.cooldownHours ?? 6;

  // Task #3088 — Bundle-sjekk: hvis en uløst rad med samme dedup_key
  // ble opprettet innenfor bundle-vinduet (5 min), inkrementer group_count
  // i stedet for å opprette en ny rad. Push sendes kun ved terskelverdier
  // for å unngå push-storm mot admin-enhetene. Stille perioder respekteres
  // via resolveRecipients() neden for.
  if (input.dedupKey) {
    const bundleRow = await findBundleRow(input.dedupKey, BUNDLE_WINDOW_MINUTES);
    if (bundleRow) {
      const newCount = await incrementGroupCount(bundleRow.id);
      logger.debug(TAG, "bundle-gruppering: inkrement group_count", {
        id: bundleRow.id,
        dedupKey: input.dedupKey,
        newCount,
      });

      if (BUNDLE_PUSH_THRESHOLDS.has(newCount) && input.tenantId) {
        // Send en samlet push som viser hvor mange varsler som er gruppert.
        try {
          const { sendPush } = await import("../push");
          const now = new Date();
          const pushUserIds = await resolveRecipients(
            input.tenantId,
            input.category,
            "push",
            input.severity,
            now,
          );
          const cat = labelForCategory(input.category);
          const bundlePayload = {
            title: `[${cat}] ${newCount} varsler om ${bundleRow.title}`,
            body: `${newCount} varsler med samme årsak er gruppert. Trykk for å se innboksen.`,
            data: {
              kind: bundleRow.kind,
              category: input.category,
              severity: input.severity,
              driftInboxId: bundleRow.id,
              id: bundleRow.id,
              groupCount: newCount,
              ...(input.sourceUrl ? { link: input.sourceUrl } : {}),
            },
          };
          const tenantId = input.tenantId;
          const settled = await Promise.allSettled(
            pushUserIds.map(async (userId) => {
              const r = await sendPush(tenantId, { kind: "user", userId }, bundlePayload);
              return { userId, sent: r.sent };
            }),
          );
          for (const s of settled) {
            if (s.status === "fulfilled" && s.value.sent > 0) {
              result.pushedUserIds.push(s.value.userId);
            } else if (s.status === "rejected") {
              result.errors.push(`bundle-push: ${String(s.reason).slice(0, 120)}`);
            }
          }
        } catch (err) {
          result.errors.push(`bundle-push: ${String(err instanceof Error ? err.message : err)}`);
        }
      }

      result.skippedDedup = true;
      return result;
    }
  }

  if (input.dedupKey && (await isInDedupCooldown(input.dedupKey, cooldownHours))) {
    result.skippedDedup = true;
    return result;
  }

  const metadata: Record<string, unknown> = {
    ...(input.metadata ?? {}),
    category: input.category,
    tenantId: input.tenantId ?? null,
    sourceUrl: input.sourceUrl ?? null,
  };

  // 1) Drift-innboks (orb_notifications). Vi henter ut id-en så push-
  //    deep-link i mobil-appen kan åpne riktig detalj-skjerm.
  let inboxId: string | null = null;
  try {
    const ins = await db.execute(sql`
      INSERT INTO orb_notifications
        (type, title, message, severity, metadata, recipient_user_id,
         category, tenant_id, dedup_key, source_url)
      VALUES (
        ${input.kind},
        ${input.title},
        ${input.body},
        ${input.severity},
        ${JSON.stringify(metadata)}::jsonb,
        ${input.recipientUserId ?? null},
        ${input.category},
        ${input.tenantId ?? null},
        ${input.dedupKey ?? null},
        ${input.sourceUrl ?? null}
      )
      RETURNING id
    `);
    const r0 = (ins.rows ?? [])[0] as { id?: string } | undefined;
    if (r0?.id) inboxId = String(r0.id);
    result.inboxWritten = true;
  } catch (err) {
    // Fallback: bruk den gamle helperen — sjelden trigget, men holder
    // varselet tilgjengelig om de nye kolonnene mangler i et legacy-miljø.
    try {
      await createOrbNotification(input.kind, input.title, input.body, input.severity, metadata, input.recipientUserId ?? null);
      result.inboxWritten = true;
    } catch (err2) {
      result.errors.push(`inbox: ${String(err2 instanceof Error ? err2.message : err2)}`);
    }
    logger.warn(TAG, "orb_notifications insert med extra-felter feilet, brukte fallback", { error: String(err) });
  }

  // 2) Admin-bjella (admin_notifications) — backwards-kompat for
  //    eksisterende NotifPanel. createAdminNotification svelger feil selv.
  try {
    await createAdminNotification(
      input.kind as Parameters<typeof createAdminNotification>[0],
      input.title,
      input.body,
      input.sourceUrl ?? null,
    );
    result.adminBellWritten = true;
  } catch (err) {
    result.errors.push(`admin-bjella: ${String(err instanceof Error ? err.message : err)}`);
  }

  // 3) Per-bruker e-post — KUN opt-in eller severity=critical.
  const now = new Date();
  const emailUserIds = await resolveRecipients(
    input.tenantId ?? null,
    input.category,
    "email",
    input.severity,
    now,
  );
  if (emailUserIds.length > 0) {
    try {
      const emails = await loadUserEmails(emailUserIds);
      const { sendDriftskoAlertEmail } = await import("../../email");
      for (const [userId, email] of emails) {
        if (!email) continue;
        const ok = await sendDriftskoAlertEmail({
          to: email,
          subject: `[${labelForCategory(input.category)}] ${input.title}`,
          html: buildEmailHtml(input),
          metadata: {
            category: input.category,
            tenantId: input.tenantId ?? null,
            kind: input.kind,
          },
        });
        if (ok) result.emailedUserIds.push(userId);
      }
    } catch (err) {
      result.errors.push(`email: ${String(err instanceof Error ? err.message : err)}`);
    }
  }

  // 4) Push — quiet-hours-respekt. Task #3065 koblet faktisk
  //    FCM/APNS/web-push på dispatch: vi henter mottakere som har
  //    push aktivert for kategorien (med stilletids-honorering for
  //    ikke-kritiske varsler), og sender til alle registrerte
  //    enheter pr. (tenantId, userId). resolveRecipients dropper
  //    brukere i stilletid og returnerer kun de som skal pinges.
  const pushUserIds = await resolveRecipients(
    input.tenantId ?? null,
    input.category,
    "push",
    input.severity,
    now,
  );
  if (pushUserIds.length > 0 && input.tenantId) {
    try {
      const { sendPush } = await import("../push");
      const payload = {
        title: `[${labelForCategory(input.category)}] ${input.title}`,
        body: input.body.slice(0, 240),
        link: input.sourceUrl ?? undefined,
        data: {
          kind: input.kind,
          category: input.category,
          severity: input.severity,
          // Mobil-app trenger ID-en for å åpne riktig detalj-skjerm
          // ved tap på pushen. Faller tilbake til null hvis insert
          // gikk via legacy-helperen (uten RETURNING).
          ...(inboxId ? { driftInboxId: inboxId, id: inboxId } : {}),
          ...(input.sourceUrl ? { link: input.sourceUrl } : {}),
        },
      };
      // Send i parallell — sendPush er idempotent pr. device og
      // svelger feil pr. enhet selv. Vi tracker bare user-IDer som
      // fikk minst én vellykket levering.
      const tenantId = input.tenantId;
      const settled = await Promise.allSettled(
        pushUserIds.map(async (userId) => {
          const r = await sendPush(tenantId, { kind: "user", userId }, payload);
          return { userId, sent: r.sent };
        }),
      );
      for (const s of settled) {
        if (s.status === "fulfilled" && s.value.sent > 0) {
          result.pushedUserIds.push(s.value.userId);
        } else if (s.status === "rejected") {
          result.errors.push(`push: ${String(s.reason).slice(0, 120)}`);
        }
      }
    } catch (err) {
      result.errors.push(`push: ${String(err instanceof Error ? err.message : err)}`);
    }
  } else {
    // Uten tenant-id kan vi ikke resolve devices (mobile_devices er
    // tenant-scoped). resolveRecipients-lista beholdes for synlighet.
    result.pushedUserIds = pushUserIds;
  }

  return result;
}

async function loadUserEmails(userIds: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  if (userIds.length === 0) return out;
  try {
    const res = await db.execute(sql`
      SELECT id, email FROM users WHERE id = ANY(${sql`ARRAY[${sql.join(userIds.map((u) => sql`${u}`), sql`, `)}]::varchar[]`})
    `);
    for (const row of (res.rows ?? []) as Array<{ id: string; email: string | null }>) {
      out.set(row.id, row.email ?? null);
    }
  } catch (err) {
    logger.warn(TAG, "loadUserEmails feilet", { error: String(err) });
  }
  return out;
}

function labelForCategory(cat: NotificationCategory): string {
  switch (cat) {
    case "drift": return "Drift";
    case "sikkerhet": return "Sikkerhet";
    case "betaling": return "Betaling";
    case "kundeservice": return "Kundeservice";
    case "innhold": return "Innhold";
    case "marked": return "Marked";
    default: return "System";
  }
}

function buildEmailHtml(input: DispatchInput): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const color = input.severity === "critical" ? "#b00020"
    : input.severity === "warning" ? "#b86e00"
    : "#1c5fb6";
  const cta = input.sourceUrl
    ? `<p style="margin:16px 0 0;"><a href="${esc(input.sourceUrl)}" style="color:${color};">Åpne i admin</a></p>`
    : "";
  return `
    <div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:560px;">
      <h2 style="margin:0 0 12px;color:${color};">${esc(input.title)}</h2>
      <p style="margin:0 0 12px;white-space:pre-wrap;">${esc(input.body)}</p>
      <p style="margin:0;color:#555;font-size:12px;">
        Kategori: ${esc(labelForCategory(input.category))} ·
        Alvorsgrad: ${esc(input.severity)} ·
        Endre varsel-preferanser i admin → MatrixCore → Drift-innboks.
      </p>
      ${cta}
    </div>
  `.trim();
}
