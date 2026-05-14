// Reminder + utløp + drift-alert-jobb for åpne survey-tilbud.
//
// Plukker åpne tilbud og:
//   - sender påminnelse på dag 7 / 14 / 21 (idempotent via reminders_sent jsonb)
//   - markerer status=expired på dag 30
//   - sender drift-alert ("survey_approval_backlog") hvis 5+ kø-rader er
//     pending >3 dager
//
// Kjøres som del av runQuickTasks-passet (~hvert 5. min). Vi har en intern
// guard som unngår å gjenta arbeid mer enn 1 gang i timen.

import { and, eq, lte } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { surveyOpenOffers, surveys } from "@shared/schema";
import { ensureSurveyOfferTables } from "../services/survey-offers-ensure";
import { reconstructResumeToken } from "../services/survey-resume-token";
import { countOverdueApprovals } from "../services/survey-offers-service";
import { dispatchAdHocAlert } from "../services/notifications/driftsko-alerts";

const TAG = "SurveyOfferReminders";
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const REMINDER_DAYS = [7, 14, 21] as const;
const BATCH = 200;
const RUN_INTERVAL_MS = 60 * 60 * 1000; // 1 time
let lastRun = 0;

function buildResumeUrl(tokenId: string): string {
  const base = process.env.STOREFRONT_PUBLIC_URL || "";
  const path = `/undersokelse/opplasting/${encodeURIComponent(reconstructResumeToken(tokenId))}`;
  if (base) return `${base.replace(/\/$/, "")}${path}`;
  return path;
}

async function sendReminderEmail(args: {
  email: string;
  link: string;
  surveyTitle: string;
  offerType: string;
  rewardOre: number;
  daysLeft: number;
  frontId: string | null;
}): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return false;
  try {
    const { makeResend } = await import("../lib/outbound-guard");
    const { resolveFrontBrand } = await import("../services/front-brand");
    const brand = await resolveFrontBrand(args.frontId);
    const resend = makeResend(apiKey);
    const from = process.env.RESEND_FROM || brand.brandFromEmail;
    const offerLabel =
      args.offerType === "image" ? "et bilde" : args.offerType === "video" ? "en video" : "intervju";
    const reward = args.rewardOre > 0 ? ` (gavekort ${Math.round(args.rewardOre / 100)} kr)` : "";
    const subject = `Påminnelse: ditt åpne tilbud (${args.surveyTitle})`;
    const html = `<p>Hei,</p>
      <p>Du har fortsatt et åpent tilbud knyttet til <strong>${args.surveyTitle}</strong>:
      send oss ${offerLabel}${reward}.</p>
      <p>Lenken er gyldig i ${args.daysLeft} dager til.</p>
      <p><a href="${args.link}">${args.link}</a></p>`;
    await resend.emails.send({ from, to: args.email, subject, html });
    return true;
  } catch (e) {
    logger.warn(TAG, "reminder email failed", { e: String(e) });
    return false;
  }
}

export async function processSurveyOfferReminders(options: { force?: boolean } = {}): Promise<void> {
  if (!options.force && Date.now() - lastRun < RUN_INTERVAL_MS) return;
  lastRun = Date.now();
  try {
    await ensureSurveyOfferTables();
  } catch {
    return;
  }

  const now = new Date();

  // 1) Markér utløpte tilbud (>30 dager).
  try {
    await db
      .update(surveyOpenOffers)
      .set({ status: "expired" })
      .where(and(eq(surveyOpenOffers.status, "open"), lte(surveyOpenOffers.expiresAt, now)));
  } catch (e) {
    logger.warn(TAG, "expire-update feilet", { e: String(e) });
  }

  // 2) Send påminnelser for åpne tilbud.
  try {
    const open = await db
      .select()
      .from(surveyOpenOffers)
      .where(eq(surveyOpenOffers.status, "open"))
      .limit(BATCH);

    let sent = 0;
    for (const offer of open) {
      if (!offer.customerEmail) continue;
      const ageDays = Math.floor((now.getTime() - new Date(offer.createdAt).getTime()) / MS_PER_DAY);
      const reminders = (offer.remindersSent ?? {}) as Record<string, string>;
      // Finn høyeste reminder-dag som er nådd og ikke allerede sendt.
      const dueDay = REMINDER_DAYS.filter((d) => ageDays >= d).find((d) => !reminders[String(d)]);
      if (!dueDay) continue;
      const [survey] = await db.select().from(surveys).where(eq(surveys.id, offer.surveyId)).limit(1);
      const link = buildResumeUrl(offer.tokenId);
      const daysLeft = Math.max(0, 30 - ageDays);
      const offerFrontId = offer.frontId ?? null;
      const { resolveFrontBrand } = await import("../services/front-brand");
      const brand = await resolveFrontBrand(offerFrontId);
      const ok = await sendReminderEmail({
        email: offer.customerEmail,
        link,
        surveyTitle: survey?.title ?? `${brand.brandName}-undersøkelse`,
        offerType: offer.offerType,
        rewardOre: offer.rewardOre,
        daysLeft,
        frontId: offerFrontId,
      });
      reminders[String(dueDay)] = now.toISOString();
      await db
        .update(surveyOpenOffers)
        .set({ remindersSent: reminders })
        .where(eq(surveyOpenOffers.id, offer.id));
      if (ok) sent += 1;
    }
    if (sent > 0) logger.info(TAG, `Sendte ${sent} påminnelser`);
  } catch (e) {
    logger.warn(TAG, "reminder-loop feilet", { e: String(e) });
  }

  // 3) Drift-alert hvis 5+ pending >3 dager.
  try {
    const overdue = await countOverdueApprovals(3);
    if (overdue >= 5) {
      const today = now.toISOString().slice(0, 10);
      await dispatchAdHocAlert({
        kind: "survey_approval_backlog",
        entityKey: `survey-approval-backlog-${today}`,
        title: `${overdue} survey-godkjenninger har ventet >3 dager`,
        message:
          `Det ligger ${overdue} elementer i godkjennings-køen for survey-UGC og intervjuer ` +
          `som er over 3 dager gamle. Åpne admin-køen for å rydde opp før SLA-en (7 dager) brytes.`,
        link: "/admin/marked/godkjennings-ko",
      });
    }
  } catch (e) {
    logger.warn(TAG, "backlog-alert feilet", { e: String(e) });
  }
}
