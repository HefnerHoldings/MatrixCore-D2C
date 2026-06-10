// Task #850 — Påminnelses-jobb for ubesvarte Ditt Selskap tilfredshets-
// undersøkelser. Plukker invitasjoner med status='sent' der `sentAt` er
// 7+ dager tilbake i tid og vi ennå ikke har sendt påminnelse
// (`reminderSentAt IS NULL`). Sender e-post med samme token-lenke som
// første invitasjon, og markerer `reminderSentAt` slik at vi aldri
// sender mer enn én påminnelse per invitasjon.
//
// Filtreres strengt på Ditt Selskap tilfredshets-undersøkelsen (samme slug
// som trigger-jobben bruker) slik at vi ikke ved et uhell sender
// "satisfaction"-malen for andre survey-typer på samme front.
//
// Gated på samme feature-flag som trigger-jobben:
// `vita_pura_satisfaction_survey_2026`.

import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { surveys, surveyInvitations } from "@shared/schema";
import { ensureSurveyTables } from "../services/surveys-ensure";
import { reconstructSurveyToken } from "../services/survey-token-helpers";
import { isFrontFeatureEnabled } from "../services/front-features";

const TAG = "VitaPuraSurveyReminder";
const VITA_PURA_SURVEY_SLUG = "tilfredshets-undersokelse-2026";
const REMINDER_DAYS = 7;
const BATCH = 200;

// Task #854 — Test-seam for å unngå Resend-konnektoren i integrasjonstester.
// Stubbes via `processVitaPuraSurveyReminders(now, { sender: ... })` slik at
// vi kan verifisere idempotens, answeredAt-filtrering og feature-flagg uten
// å treffe ekte e-post-leverandør.
export interface VitaPuraReminderSender {
  (params: {
    to: string;
    surveyTitle: string;
    surveyUrl: string;
    invitationId: string;
  }): Promise<boolean>;
}

const defaultSender: VitaPuraReminderSender = async (params) => {
  try {
    const { sendCustomerPortalEmail } = await import("../email");
    return await sendCustomerPortalEmail({
      to: params.to,
      templateType: "survey_reminder_satisfaction",
      variables: {
        firstName: "",
        surveyTitle: params.surveyTitle,
        surveyUrl: params.surveyUrl,
        rewardDescription:
          "100 kr gavekort utstedes automatisk når du fullfører undersøkelsen.",
      },
    });
  } catch (mailErr) {
    logger.warn(TAG, "påminnelses-epost feilet", {
      err: String(mailErr),
      invitationId: params.invitationId,
    });
    return false;
  }
};

export async function processVitaPuraSurveyReminders(
  now: Date = new Date(),
  opts: { sender?: VitaPuraReminderSender } = {},
): Promise<{ scanned: number; sent: number; skipped: number; failed: number }> {
  const sender = opts.sender ?? defaultSender;
  try {
    await ensureSurveyTables();
  } catch (err) {
    logger.warn(TAG, "ensureSurveyTables feilet", { err: String(err) });
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const cutoff = new Date(now.getTime() - REMINDER_DAYS * 86400_000);

  // Finn alle Ditt Selskap tilfredshets-undersøkelser (én per front, men
  // listen kan inneholde flere når flere fronter har aktivert flagget).
  let surveyRows: Array<typeof surveys.$inferSelect> = [];
  try {
    surveyRows = await db
      .select()
      .from(surveys)
      .where(eq(surveys.slug, VITA_PURA_SURVEY_SLUG));
  } catch (err) {
    logger.warn(TAG, "survey-spørring feilet", { err: String(err) });
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }
  if (surveyRows.length === 0) {
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }
  const surveyIds = surveyRows.map((s) => s.id);
  const surveyById = new Map(surveyRows.map((s) => [s.id, s]));

  let candidates: Array<typeof surveyInvitations.$inferSelect>;
  try {
    candidates = await db
      .select()
      .from(surveyInvitations)
      .where(
        and(
          inArray(surveyInvitations.surveyId, surveyIds),
          eq(surveyInvitations.status, "sent"),
          isNull(surveyInvitations.reminderSentAt),
          isNull(surveyInvitations.answeredAt),
          lte(surveyInvitations.sentAt, cutoff),
        ),
      )
      .limit(BATCH);
  } catch (err) {
    logger.warn(TAG, "spørring feilet", { err: String(err) });
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }

  if (candidates.length === 0) {
    return { scanned: 0, sent: 0, skipped: 0, failed: 0 };
  }

  const featureByFront = new Map<string, boolean>();
  async function featureOn(frontId: string): Promise<boolean> {
    if (featureByFront.has(frontId)) return featureByFront.get(frontId)!;
    let enabled = false;
    try {
      enabled = await isFrontFeatureEnabled(
        frontId,
        "vita_pura_satisfaction_survey_2026",
      );
    } catch {
      enabled = false;
    }
    featureByFront.set(frontId, enabled);
    return enabled;
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  for (const inv of candidates) {
    if (!(await featureOn(inv.frontId))) {
      skipped++;
      continue;
    }
    if (new Date(inv.expiresAt).getTime() <= now.getTime()) {
      // Allerede utløpt — ingen vits å påminne. Marker likevel
      // `reminderSentAt` for idempotens slik at vi ikke plukker den
      // opp igjen ved neste pass.
      try {
        await db
          .update(surveyInvitations)
          .set({ reminderSentAt: now })
          .where(eq(surveyInvitations.id, inv.id));
      } catch {
        // ignore
      }
      skipped++;
      continue;
    }

    const email = inv.customerEmail ?? null;
    if (!email) {
      // Ingen e-post = ingenting å sende. Marker for idempotens.
      try {
        await db
          .update(surveyInvitations)
          .set({ reminderSentAt: now })
          .where(eq(surveyInvitations.id, inv.id));
      } catch {
        // ignore
      }
      skipped++;
      continue;
    }

    const survey = surveyById.get(inv.surveyId);
    const surveyTitle =
      survey?.title ?? "Ditt Selskap tilfredshets-undersøkelse 2026";

    let token: string;
    try {
      token = reconstructSurveyToken(inv.tokenId);
    } catch (err) {
      logger.warn(TAG, "token-rekonstruksjon feilet", {
        err: String(err),
        invitationId: inv.id,
      });
      failed++;
      continue;
    }

    const base = (process.env.STOREFRONT_PUBLIC_URL || "").replace(/\/$/, "");
    const surveyUrl = base ? `${base}/survey/${token}` : `/survey/${token}`;

    let ok = false;
    try {
      ok = await sender({
        to: email,
        surveyTitle,
        surveyUrl,
        invitationId: inv.id,
      });
    } catch (mailErr) {
      logger.warn(TAG, "påminnelses-epost feilet", {
        err: String(mailErr),
        invitationId: inv.id,
      });
      ok = false;
    }

    // sendCustomerPortalEmail svelger feil og returnerer false ved
    // template-/leverandør-problemer. Vi setter `reminderSentAt` KUN
    // ved bekreftet vellykket sending; ellers lar vi raden ligge slik
    // at neste pass kan prøve igjen.
    if (ok) {
      try {
        await db
          .update(surveyInvitations)
          .set({ reminderSentAt: now })
          .where(eq(surveyInvitations.id, inv.id));
        sent++;
      } catch (err) {
        logger.warn(TAG, "reminder_sent_at-oppdatering feilet", {
          err: String(err),
          invitationId: inv.id,
        });
        failed++;
      }
    } else {
      failed++;
    }
  }

  if (sent + skipped + failed > 0) {
    logger.info(
      TAG,
      `Reminder: scanned=${candidates.length} sent=${sent} skipped=${skipped} failed=${failed}`,
    );
  }
  return { scanned: candidates.length, sent, skipped, failed };
}
