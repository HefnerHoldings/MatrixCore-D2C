// Task #2855 — E-post-varsel til admin når en DM-kanal får sin første
// permanent-feil (manualFollowupRequired) siste døgnet.
//
// Bakgrunn: Task #2850 la til et banner i Helpdesk-innboks, men agenten
// måtte fortsatt være pålogget for å se det. Denne jobben sender én
// e-post per provider per døgn så token kan roteres selv utenfor
// arbeidstid.
//
// Strategi:
//   - Aggregér permanent-feilede DM-er siste 24 t per provider
//     (instagram_dm / facebook_dm / tiktok_dm) — samme spørringsform
//     som `/api/admin/helpdesk/dm-permanent-failures` (#2850), men
//     på tvers av tenants slik at superadmin får ett samlet varsel.
//   - Dedupe pr provider via `site_settings` med nøkkel
//     `helpdeskDmTokenAlertSentAt` (JSON `{[provider]: ISO-tid}`).
//     Vi sender på nytt først når 24 t har gått siden forrige varsel
//     ELLER det er kommet helt nye feil etter sist varsel.
//   - Mottakere: aktive `users` med rolle `superadmin`/`admin` som
//     har en e-post. Faller tilbake til env `ADMIN_EMAIL` /
//     `SUPPORT_EMAIL` hvis ingen brukere finnes (sikkerhetsnett ved
//     bootstrap / test).

import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { users } from "@shared/schema";

const TAG = "HelpdeskDmTokenFailureAlerts";

const DM_CHANNELS = ["instagram_dm", "facebook_dm", "tiktok_dm"] as const;
type DmChannel = (typeof DM_CHANNELS)[number];

const DEDUPE_KEY = "helpdeskDmTokenAlertSentAt";
const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

const PROVIDER_LABEL: Record<DmChannel, string> = {
  instagram_dm: "Instagram DM",
  facebook_dm: "Facebook Messenger",
  tiktok_dm: "TikTok DM",
};

export interface PermanentDmFailureAggregate {
  provider: DmChannel;
  count: number;
  sampleAccountId: string | null;
  sampleError: string | null;
  lastAt: Date;
  firstAt: Date;
}

export interface HelpdeskDmTokenFailureAlertResult {
  providersWithFailures: number;
  alertsSent: number;
  alertsSkipped: number;
  recipientsTargeted: number;
}

/** Eksportert for test: aggregerer permanent-feilede DM-er siste 24 t
 *  på tvers av tenants, gruppert pr provider. */
export async function fetchPermanentDmFailures(
  now: Date,
): Promise<PermanentDmFailureAggregate[]> {
  const result = await db.execute(sql`
    SELECT
      t.channel AS provider,
      COUNT(*)::int AS count,
      MAX((t.metadata->>'externalAccountId')) AS sample_account_id,
      MAX((m.dispatch_meta->>'error')) AS sample_error,
      MAX(COALESCE((m.dispatch_meta->>'lastRetryAt')::timestamptz, m.sent_at)) AS last_at,
      MIN(COALESCE((m.dispatch_meta->>'lastRetryAt')::timestamptz, m.sent_at)) AS first_at
    FROM helpdesk_ticket_messages m
    JOIN helpdesk_tickets t ON t.id = m.ticket_id
    WHERE t.channel IN ('instagram_dm', 'facebook_dm', 'tiktok_dm')
      AND COALESCE((m.dispatch_meta->>'manualFollowupRequired')::boolean, false) = true
      AND COALESCE((m.dispatch_meta->>'lastRetryAt')::timestamptz, m.sent_at)
          >= ${new Date(now.getTime() - DEDUPE_WINDOW_MS)}
    GROUP BY t.channel
  `);
  const rows = (result as unknown as {
    rows: Array<{
      provider: string;
      count: number;
      sample_account_id: string | null;
      sample_error: string | null;
      last_at: string | Date | null;
      first_at: string | Date | null;
    }>;
  }).rows ?? [];
  const out: PermanentDmFailureAggregate[] = [];
  for (const r of rows) {
    if (!DM_CHANNELS.includes(r.provider as DmChannel)) continue;
    if (!r.last_at || !r.first_at) continue;
    out.push({
      provider: r.provider as DmChannel,
      count: Number(r.count),
      sampleAccountId: r.sample_account_id,
      sampleError: r.sample_error,
      lastAt: r.last_at instanceof Date ? r.last_at : new Date(r.last_at),
      firstAt: r.first_at instanceof Date ? r.first_at : new Date(r.first_at),
    });
  }
  return out;
}

/** Eksportert for test: returnerer aktive admin/superadmin-e-poster.
 *  Faller tilbake til env-variabler hvis db-listen er tom. */
export async function resolveAdminRecipients(): Promise<string[]> {
  let fromDb: string[] = [];
  try {
    const rows = await db
      .select({ email: users.email })
      .from(users)
      .where(
        and(
          eq(users.active, true),
          inArray(users.role, ["superadmin", "admin"]),
        ),
      );
    fromDb = rows
      .map((r) => (typeof r.email === "string" ? r.email.trim() : ""))
      .filter((s) => s.length > 0);
  } catch (err) {
    logger.warn(TAG, "Klarte ikke å hente admin-brukere fra DB", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  const fallback = (process.env.ADMIN_EMAIL || process.env.SUPPORT_EMAIL || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const candidates = fromDb.length > 0 ? fromDb : fallback;
  return candidates.filter(
    (s, i, arr) => arr.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i,
  );
}

interface DedupeState {
  [provider: string]: string; // ISO-tid for siste varsel
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Eksportert for test: avgjør om en provider skal varsles på nytt.
 *
 *  - Hvis ingen tidligere varsel for provider ⇒ varsle.
 *  - Hvis sist varsel er eldre enn 24 t ⇒ varsle på nytt.
 *  - Hvis det er kommet nye feil (firstAt > lastAlertAt) ⇒ varsle.
 *  - Ellers ⇒ hopp over (samme døde token, samme døgn). */
export function shouldAlertProvider(
  agg: PermanentDmFailureAggregate,
  lastAlertIso: string | undefined,
  now: Date,
): boolean {
  if (!lastAlertIso) return true;
  const lastAlert = new Date(lastAlertIso);
  if (Number.isNaN(lastAlert.getTime())) return true;
  if (now.getTime() - lastAlert.getTime() >= DEDUPE_WINDOW_MS) return true;
  if (agg.firstAt.getTime() > lastAlert.getTime()) return true;
  return false;
}

function buildAlertSubject(agg: PermanentDmFailureAggregate): string {
  const label = PROVIDER_LABEL[agg.provider];
  return `[MatrixCORE · Helpdesk] ${label}-token feiler — manuell rotering kreves`;
}

function buildAlertHtml(agg: PermanentDmFailureAggregate): string {
  const label = escapeHtml(PROVIDER_LABEL[agg.provider]);
  const error = escapeHtml(agg.sampleError ?? "ukjent");
  const acc = escapeHtml(agg.sampleAccountId ?? "(ingen konto-ID registrert)");
  const lastAt = escapeHtml(agg.lastAt.toISOString());
  const base = (process.env.PUBLIC_BASE_URL || process.env.BASE_URL || "").replace(/\/+$/, "");
  const url = base ? `${base}/admin/helpdesk/innboks` : "/admin/helpdesk/innboks";
  return `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0b0b0c;color:#f5f5f5;padding:24px;margin:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#161618;border:1px solid #2a2a2d;border-radius:12px">
    <tr><td style="padding:24px">
      <p style="margin:0 0 8px;color:#C9A432;font-size:12px;letter-spacing:1px;text-transform:uppercase">MatrixCORE · Helpdesk</p>
      <h1 style="margin:0 0 12px;font-size:18px;line-height:1.3;color:#fff">${label}-token feiler permanent</h1>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#d6d6d6">
        ${agg.count} agent-svar mot ${label} har feilet med permanent feil siste 24 timer
        og er flagget for manuell oppfølging. Token er sannsynligvis utløpt eller mangler
        nødvendige tilganger — koble til kontoen på nytt for å gjenoppta utsending.
      </p>
      <table cellpadding="0" cellspacing="0" style="font-size:13px;color:#bbb;margin:0 0 20px">
        <tr><td style="padding:2px 12px 2px 0;color:#888">Provider</td><td>${label}</td></tr>
        <tr><td style="padding:2px 12px 2px 0;color:#888">Konto-ID</td><td>${acc}</td></tr>
        <tr><td style="padding:2px 12px 2px 0;color:#888">Siste feil</td><td>${error}</td></tr>
        <tr><td style="padding:2px 12px 2px 0;color:#888">Siste forsøk</td><td>${lastAt}</td></tr>
      </table>
      <p style="margin:0 0 4px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 16px;background:#C9A432;color:#0b0b0c;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px">Åpne Helpdesk-innboks</a></p>
      <p style="margin:16px 0 0;font-size:12px;color:#888">Du får dette varselet fordi du er admin på MatrixCORE. Maks ett varsel per provider per døgn.</p>
    </td></tr>
  </table>
</body></html>`;
}

/** Hovedjobb. Trygg å kalle uten state — feiler aldri ut av call-site. */
export async function processHelpdeskDmTokenFailureAlerts(
  now: Date = new Date(),
): Promise<HelpdeskDmTokenFailureAlertResult> {
  const result: HelpdeskDmTokenFailureAlertResult = {
    providersWithFailures: 0,
    alertsSent: 0,
    alertsSkipped: 0,
    recipientsTargeted: 0,
  };

  let aggregates: PermanentDmFailureAggregate[];
  try {
    aggregates = await fetchPermanentDmFailures(now);
  } catch (err) {
    logger.warn(TAG, "aggregat-spørring feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return result;
  }
  result.providersWithFailures = aggregates.length;
  if (aggregates.length === 0) return result;

  // Last dedupe-state.
  let state: DedupeState = {};
  try {
    const { storage } = await import("../storage");
    const raw = await storage.getSiteSetting(DEDUPE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        state = parsed as DedupeState;
      }
    }
  } catch (err) {
    logger.warn(TAG, "Klarte ikke å lese dedupe-state — fortsetter uten", {
      error: err instanceof Error ? err.message : String(err),
    });
  }

  const toAlert = aggregates.filter((a) =>
    shouldAlertProvider(a, state[a.provider], now),
  );
  result.alertsSkipped = aggregates.length - toAlert.length;

  if (toAlert.length === 0) return result;

  const recipients = await resolveAdminRecipients();
  if (recipients.length === 0) {
    logger.warn(TAG, "Ingen admin-mottakere — hopper over varsler", {
      providers: toAlert.map((a) => a.provider),
    });
    return result;
  }
  result.recipientsTargeted = recipients.length;

  // Lazy import — tester av helperne skal slippe Resend i tre.
  const { sendGenericEmail } = await import("../email");

  const newState: DedupeState = { ...state };
  for (const agg of toAlert) {
    const subject = buildAlertSubject(agg);
    const html = buildAlertHtml(agg);
    let anySent = false;
    await Promise.all(
      recipients.map(async (to) => {
        try {
          const send = await sendGenericEmail({
            to,
            subject,
            html,
            type: "helpdesk_dm_token_failure",
            relatedEntityType: "helpdesk_channel",
            relatedEntityId: agg.provider,
            metadata: {
              provider: agg.provider,
              count: agg.count,
              sampleAccountId: agg.sampleAccountId,
              sampleError: agg.sampleError,
              lastAt: agg.lastAt.toISOString(),
            },
          });
          if (send.ok) {
            anySent = true;
          } else {
            logger.warn(TAG, "Resend feilet for admin-varsel", {
              provider: agg.provider,
              to,
              error: send.error,
            });
          }
        } catch (mailErr) {
          logger.error(TAG, "Admin-varsel kastet", {
            provider: agg.provider,
            to,
            error: String(mailErr),
          });
        }
      }),
    );

    if (anySent) {
      result.alertsSent += 1;
      newState[agg.provider] = now.toISOString();
    }
  }

  if (result.alertsSent > 0) {
    try {
      const { storage } = await import("../storage");
      await storage.upsertSiteSetting(DEDUPE_KEY, JSON.stringify(newState));
    } catch (err) {
      logger.warn(TAG, "Klarte ikke å lagre dedupe-state", {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    logger.info(
      TAG,
      `DM-token-varsel: providers=${result.providersWithFailures} sent=${result.alertsSent} skipped=${result.alertsSkipped} recipients=${result.recipientsTargeted}`,
    );
  }

  return result;
}
