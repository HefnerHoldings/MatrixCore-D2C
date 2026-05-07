// Task #885 — Daglig overvåker for negativ-svar-saker (support_followup)
// som har passert sin 7-dagers SLA-frist.
//
// KPI-kortet "Over SLA" viser tallet, men ingen ble proaktivt varslet
// når en sak gikk over fristen. Denne jobben finner pending
// support_followup-rader i `survey_approval_queue` der `slaDueAt < NOW()`,
// og oppretter én admin_notifications-oppføring per rad. Notifikasjonen
// lenker direkte til Godkjennings-kø → Negativ-svar-fanen med raden valgt
// (`/admin/marked/godkjennings-ko?tab=support&id=<queueId>`).
//
// Idempotens er sikret på SQL-nivå: SELECT-en filtrerer bort rader som
// allerede har en admin_notifications-rad med matching link via
// NOT EXISTS. På den måten varsler vi maks én gang per support_followup-
// rad uavhengig av hvor mange ganger jobben kjører, OG vi unngår at de
// første 200 over-SLA-radene "stjeler" kvoten i hvert pass slik at
// nyere overdue rader aldri blir varslet.

import { and, asc, eq, lt, not, exists, sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { surveyApprovalQueue } from "@shared/schema";
import { adminNotifications } from "@shared/schema";

const TAG = "SupportSlaAlerts";

// Antall rader vi henter pr. spørring. Vi looper til vi får færre enn
// dette tallet (eller har gått tom for ny progresjon), så det er ikke
// et tak på antall varsler — kun en batch-størrelse for å unngå
// minne-sluking ved bratt etterslep.
const BATCH_SIZE = 200;
// Sikkerhetstak: hvis hele batcher feiler i create-steget vil de samme
// ID-ene komme tilbake i neste runde. Vi sporer feilede ID-er og bryter
// hvis vi ikke gjør progresjon, men vi bryter også hardt etter dette
// antallet iterasjoner uansett.
const MAX_ITERATIONS = 50;

export interface SupportSlaAlertResult {
  /** Antall pending support_followup-rader som var over SLA i dette
   *  passet (summen av alle batcher, ekskl. allerede-varslede). */
  candidates: number;
  /** Antall nye admin-notifikasjoner som ble opprettet. */
  notified: number;
  /** Antall rader vi ikke klarte å varsle pga. feil. */
  failed: number;
  /** Task #904 — antall vellykkede e-post-sendinger til support-teamet
   *  i dette passet. Telles per (kø-rad × mottaker) — så med N
   *  mottakere kan denne være opptil `notified * N`. Hopper over (og
   *  telles ikke) når SUPPORT_EMAIL/ADMIN_EMAIL ikke er satt eller når
   *  Resend feiler. */
  emailsSent: number;
}

/** Bygger samme deep-link som scheduler-jobben bruker. Eksportert slik at
 *  tester kan verifisere kontrakten uten å duplisere strengen. */
export function buildSupportSlaLink(queueId: string): string {
  return `/admin/marked/godkjennings-ko?tab=support&id=${encodeURIComponent(queueId)}`;
}

/** Task #904 — bygger en absolutt URL til Godkjennings-køen for bruk i
 *  e-post-knappen. Faller tilbake til relativ path hvis ingen base-URL er
 *  konfigurert (e-post-klienter åpner da fortsatt lenken hvis de er
 *  innlogget i admin), men foretrekker `PUBLIC_BASE_URL`/`BASE_URL` slik
 *  at lenken funker uavhengig av hvor mottakeren leser e-posten. */
export function buildSupportSlaEmailUrl(queueId: string): string {
  const base = (process.env.PUBLIC_BASE_URL || process.env.BASE_URL || "").replace(/\/+$/, "");
  const path = buildSupportSlaLink(queueId);
  return base ? `${base}${path}` : path;
}

function escapeHtmlForEmail(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Task #904 — bygger HTML-kroppen for SLA-brudd-e-posten. Holder samme
 *  tittel/melding som admin-notifikasjonen, og legger på en CTA-knapp som
 *  går rett til Godkjennings-køen → support-fanen → den aktuelle raden. */
export function buildSupportSlaEmailHtml(params: {
  title: string;
  message: string;
  url: string;
}): string {
  const title = escapeHtmlForEmail(params.title);
  const message = escapeHtmlForEmail(params.message);
  const url = escapeHtmlForEmail(params.url);
  return `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0b0b0c;color:#f5f5f5;padding:24px;margin:0">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#161618;border:1px solid #2a2a2d;border-radius:12px">
    <tr><td style="padding:24px">
      <p style="margin:0 0 8px;color:#C9A432;font-size:12px;letter-spacing:1px;text-transform:uppercase">MatrixCORE · Support-SLA</p>
      <h1 style="margin:0 0 12px;font-size:18px;line-height:1.3;color:#fff">${title}</h1>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.5;color:#d6d6d6">${message}</p>
      <p style="margin:0 0 4px"><a href="${url}" style="display:inline-block;padding:10px 16px;background:#C9A432;color:#0b0b0c;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px">Åpne i Godkjennings-køen</a></p>
      <p style="margin:16px 0 0;font-size:12px;color:#888">Eller lim inn lenken i nettleseren: <span style="color:#aaa">${url}</span></p>
    </td></tr>
  </table>
</body></html>`;
}

interface QueueRowSnapshot {
  id: string;
  frontId: string;
  slaDueAt: Date;
  createdAt: Date;
}

function describeOverdue(row: QueueRowSnapshot, now: Date): { title: string; message: string } {
  const dueMs = row.slaDueAt.getTime();
  const overdueDays = Math.max(1, Math.floor((now.getTime() - dueMs) / (24 * 60 * 60 * 1000)));
  const ageDays = Math.max(1, Math.floor((now.getTime() - row.createdAt.getTime()) / (24 * 60 * 60 * 1000)));
  return {
    title: `Negativ-svar-sak over SLA (${overdueDays} d forsinket)`,
    message:
      `En negativ-svar-sak har vært i kø i ${ageDays} dager og passerte 7-dagers-fristen ` +
      `for ${overdueDays} dag(er) siden. Åpne saken i Godkjennings-køen for å svare og lukke loopen.`,
  };
}

/** Task #904 — leser support-mottakerne fra eksisterende env-konfig.
 *  Vi gjenbruker `ADMIN_EMAIL` (samme variabelen som brukes av andre
 *  KPI-/drifts-mailer som novelty-quality-alerts og daily-night-report)
 *  og støtter komma-separert liste slik at hele support-teamet kan stå
 *  i samme variabel uten ny konfig-kanal. SUPPORT_EMAIL respekteres
 *  først hvis den er satt (mer presis avsenderliste enn ADMIN_EMAIL).
 *  Returnerer alltid en de-dupet liste — tom liste betyr "ikke send". */
export function resolveSupportRecipients(): string[] {
  const raw = (process.env.SUPPORT_EMAIL || process.env.ADMIN_EMAIL || "").trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(
      (s, i, arr) =>
        s.length > 0 &&
        arr.findIndex((x) => x.toLowerCase() === s.toLowerCase()) === i,
    );
}

/** Henter neste batch av overdue support_followup-rader som *ikke*
 *  allerede har en admin-notifikasjon med matching link, og som heller
 *  ikke står i `excludeIds` (rader vi allerede har feilet på i dette
 *  passet — de skal ikke loope evig). */
async function fetchOverdueBatch(now: Date, excludeIds: string[]): Promise<QueueRowSnapshot[]> {
  // Bygg link-uttrykket på SQL-siden slik at NOT EXISTS treffer riktig
  // rad uavhengig av hvilken kode-vei som lagde den. Dette må holde
  // synkron med buildSupportSlaLink().
  const linkExpr = sql`'/admin/marked/godkjennings-ko?tab=support&id=' || ${surveyApprovalQueue.id}`;

  const conditions = [
    eq(surveyApprovalQueue.kind, "support_followup"),
    eq(surveyApprovalQueue.status, "pending"),
    lt(surveyApprovalQueue.slaDueAt, now),
    not(
      exists(
        db
          .select({ one: sql`1` })
          .from(adminNotifications)
          .where(
            and(
              eq(adminNotifications.type, "support_sla_breach"),
              eq(adminNotifications.link, linkExpr),
            ),
          ),
      ),
    ),
  ];
  if (excludeIds.length > 0) {
    conditions.push(sql`${surveyApprovalQueue.id} <> ALL(${excludeIds})`);
  }

  return db
    .select({
      id: surveyApprovalQueue.id,
      frontId: surveyApprovalQueue.frontId,
      slaDueAt: surveyApprovalQueue.slaDueAt,
      createdAt: surveyApprovalQueue.createdAt,
    })
    .from(surveyApprovalQueue)
    .where(and(...conditions))
    .orderBy(asc(surveyApprovalQueue.slaDueAt))
    .limit(BATCH_SIZE) as unknown as Promise<QueueRowSnapshot[]>;
}

/** Hovedjobb. Trygg å kalle uten state — feiler aldri ut av call-site. */
export async function processSupportFollowupSlaAlerts(
  now: Date = new Date(),
): Promise<SupportSlaAlertResult> {
  const result: SupportSlaAlertResult = {
    candidates: 0,
    notified: 0,
    failed: 0,
    emailsSent: 0,
  };

  // ID-er som har feilet i create-steget i denne kjøringen. Vi
  // ekskluderer dem fra senere batcher slik at de ikke blokkerer
  // resten av køen og heller ikke får jobben til å loope evig.
  const failedIds: string[] = [];

  try {
    const { createAdminNotification } = await import("../notifications");
    // Task #904 — last support-mottakerne én gang per pass. Hvis env
    // ikke er satt sender vi ingen e-post (admin-notifikasjonen står
    // fortsatt). Vi laster `sendGenericEmail` lazy slik at testing av
    // fetch-/describe-helperne ikke trenger Resend i tre.
    const supportRecipients = resolveSupportRecipients();
    const sendGenericEmail = supportRecipients.length > 0
      ? (await import("../email")).sendGenericEmail
      : null;

    for (let iter = 0; iter < MAX_ITERATIONS; iter += 1) {
      const batch = await fetchOverdueBatch(now, failedIds);
      if (batch.length === 0) break;
      result.candidates += batch.length;

      let notifiedThisBatch = 0;
      for (const row of batch) {
        try {
          const { title, message } = describeOverdue(
            {
              id: row.id,
              frontId: row.frontId,
              slaDueAt: new Date(row.slaDueAt),
              createdAt: new Date(row.createdAt),
            },
            now,
          );
          const created = await createAdminNotification(
            "support_sla_breach",
            title,
            message,
            buildSupportSlaLink(row.id),
          );
          if (!created) {
            // Insert feilet — la raden komme tilbake i neste pass.
            // Ingen e-post sendes så vi ikke spammer support uten at
            // notifikasjonen faktisk eksisterer.
            throw new Error("createAdminNotification returnerte null");
          }
          result.notified += 1;
          notifiedThisBatch += 1;

          // Task #904 — send e-post-varsel til support-teamet parallelt.
          // Idempotens: vi kommer kun hit én gang per kø-rad fordi
          // NOT EXISTS-filteret over admin_notifications fjerner raden
          // fra `fetchOverdueBatch` så snart createAdminNotification
          // har gått igjennom. Mailen er derfor også one-shot per rad.
          if (sendGenericEmail && supportRecipients.length > 0) {
            const url = buildSupportSlaEmailUrl(row.id);
            const html = buildSupportSlaEmailHtml({ title, message, url });
            await Promise.all(
              supportRecipients.map(async (to) => {
                try {
                  const send = await sendGenericEmail({
                    to,
                    subject: `[Support-SLA] ${title}`,
                    html,
                    type: "support_sla_breach",
                    relatedEntityType: "survey_approval_queue",
                    relatedEntityId: row.id,
                    metadata: {
                      queueId: row.id,
                      frontId: row.frontId,
                      notificationId: created.id,
                    },
                  });
                  if (send.ok) {
                    result.emailsSent += 1;
                  } else {
                    logger.warn(TAG, "E-post-utsending feilet", {
                      queueId: row.id,
                      to,
                      error: send.error,
                    });
                  }
                } catch (mailErr) {
                  logger.error(TAG, "E-post-utsending kastet", {
                    queueId: row.id,
                    to,
                    error: String(mailErr),
                  });
                }
              }),
            );
          }
        } catch (err) {
          result.failed += 1;
          failedIds.push(row.id);
          logger.error(TAG, "Klarte ikke å varsle om SLA-brudd", {
            queueId: row.id,
            error: String(err),
          });
        }
      }

      // Sikkerhets-sjekk: hvis ingen i batchen ble varslet er det best
      // å stoppe — ellers vil neste fetch returnere samme rader på ny
      // (siden NOT EXISTS-filteret bare slår ut på vellykkede inserts).
      if (notifiedThisBatch === 0) break;
      // Hvis batchen var mindre enn batch-størrelsen er det ingen flere
      // overdue rader igjen.
      if (batch.length < BATCH_SIZE) break;
    }

    if (result.notified > 0 || result.failed > 0) {
      logger.info(
        TAG,
        `SLA-varsel-pass: candidates=${result.candidates} notified=${result.notified} failed=${result.failed} emailsSent=${result.emailsSent}`,
      );
    }
  } catch (err) {
    logger.error(TAG, "Hovedjobb feilet", { error: String(err) });
  }

  return result;
}

// Eksporteres for tester som ønsker å sjekke fetch-spørringen og
// tekst-bygging uten å gå via `processSupport...`.
export const __testHelpers = {
  fetchOverdueBatch,
  describeOverdue,
};
