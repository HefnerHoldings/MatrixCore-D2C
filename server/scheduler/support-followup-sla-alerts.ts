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
}

/** Bygger samme deep-link som scheduler-jobben bruker. Eksportert slik at
 *  tester kan verifisere kontrakten uten å duplisere strengen. */
export function buildSupportSlaLink(queueId: string): string {
  return `/admin/marked/godkjennings-ko?tab=support&id=${encodeURIComponent(queueId)}`;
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
  };

  // ID-er som har feilet i create-steget i denne kjøringen. Vi
  // ekskluderer dem fra senere batcher slik at de ikke blokkerer
  // resten av køen og heller ikke får jobben til å loope evig.
  const failedIds: string[] = [];

  try {
    const { createAdminNotification } = await import("../notifications");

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
          await createAdminNotification(
            "support_sla_breach",
            title,
            message,
            buildSupportSlaLink(row.id),
          );
          result.notified += 1;
          notifiedThisBatch += 1;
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
        `SLA-varsel-pass: candidates=${result.candidates} notified=${result.notified} failed=${result.failed}`,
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
