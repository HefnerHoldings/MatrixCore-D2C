// Daglig dispatcher for survey-invitasjoner.
//
// Plukker inntil 200 invitasjoner i status `pending`, sender e-post
// (Resend) og/eller SMS (Twilio) hvis kontakt-info er satt, og oppdaterer
// status til `sent` eller `failed`. Kjøres som del av `runQuickTasks`-
// passet (samme rytme som quiz-funnel-påminnelser). Hopper over fronter
// der `survey_builder`-feature er av.

import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { surveyInvitations, surveys } from "@shared/schema";
import { isFrontFeatureEnabled } from "../services/front-features";
import { reconstructSurveyToken } from "../services/survey-token-helpers";

const TAG = "SurveyDispatcher";
const BATCH = 200;

function buildLink(frontSlug: string | null, token: string): string {
  const base = process.env.STOREFRONT_PUBLIC_URL || "";
  const path = `/undersokelse/${encodeURIComponent(token)}`;
  if (base) return `${base.replace(/\/$/, "")}${path}`;
  return frontSlug ? `https://${frontSlug}${path}` : path;
}

async function sendOne(args: {
  email: string | null;
  phone: string | null;
  link: string;
  surveyTitle: string;
}): Promise<{ ok: boolean; error?: string }> {
  const { email, phone, link, surveyTitle } = args;
  let lastErr: string | null = null;

  if (email) {
    try {
      const apiKey = process.env.RESEND_API_KEY;
      if (!apiKey) {
        lastErr = "resend_unconfigured";
      } else {
        const { makeResend } = await import("../lib/outbound-guard");
        const resend = makeResend(apiKey);
        const from = process.env.RESEND_FROM || "no-reply@matrixcore.no";
        const subject = `Vi vil gjerne høre din mening: ${surveyTitle}`;
        const html = `<p>Hei,</p><p>Vi setter pris på om du tar deg tid til å svare på denne korte undersøkelsen:</p><p><a href="${link}">${link}</a></p><p>Lenken er personlig og kan kun brukes én gang.</p>`;
        await resend.emails.send({ from, to: email, subject, html });
        return { ok: true };
      }
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }

  if (phone) {
    try {
      const sid = process.env.TWILIO_ACCOUNT_SID;
      const tok = process.env.TWILIO_AUTH_TOKEN;
      const from = process.env.TWILIO_PHONE_NUMBER;
      if (!sid || !tok || !from) {
        lastErr = lastErr ?? "twilio_unconfigured";
      } else {
        const { blockTwilioSend } = await import("../lib/outbound-guard");
        if (!blockTwilioSend(phone)) {
          const twilioMod = await import("twilio");
          const client = twilioMod.default(sid, tok);
          await client.messages.create({
            from,
            to: phone,
            body: `${surveyTitle}: ${link}`,
          });
        }
        return { ok: true };
      }
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }

  return { ok: false, error: lastErr ?? "no_recipient" };
}

export async function processSurveyInvitationDispatch(): Promise<void> {
  try {
    const { ensureSurveyTables } = await import("../services/surveys-ensure");
    await ensureSurveyTables();
  } catch {
    return;
  }
  try {
    const now = new Date();
    const pending = await db.select().from(surveyInvitations)
      .where(and(eq(surveyInvitations.status, "pending")))
      .limit(BATCH);
    if (pending.length === 0) return;

    let sent = 0; let failed = 0; let skipped = 0;
    for (const inv of pending) {
      if (new Date(inv.expiresAt).getTime() < now.getTime()) {
        await db.update(surveyInvitations).set({ status: "expired" })
          .where(eq(surveyInvitations.id, inv.id));
        continue;
      }
      // Hopp over fronter der feature-flagget er av eller ukjent.
      let enabled = false;
      try {
        enabled = await isFrontFeatureEnabled(inv.frontId, "survey_builder");
      } catch {
        enabled = false;
      }
      if (!enabled) { skipped++; continue; }

      const [survey] = await db.select().from(surveys).where(eq(surveys.id, inv.surveyId));
      const title = survey?.title ?? "Undersøkelse";
      const token = reconstructSurveyToken(inv.tokenId);
      const link = buildLink(null, token);
      const result = await sendOne({
        email: inv.customerEmail ?? null,
        phone: inv.customerPhone ?? null,
        link,
        surveyTitle: title,
      });
      if (result.ok) {
        sent++;
        await db.update(surveyInvitations).set({
          status: "sent",
          sentAt: new Date(),
          sendError: null,
        }).where(eq(surveyInvitations.id, inv.id));
      } else {
        failed++;
        await db.update(surveyInvitations).set({
          status: "failed",
          sendError: result.error ?? "unknown",
        }).where(eq(surveyInvitations.id, inv.id));
      }
    }
    if (sent + failed + skipped > 0) {
      logger.info(TAG, `Dispatch: sent=${sent} failed=${failed} skipped=${skipped}`);
    }
  } catch (e) {
    logger.error(TAG, "dispatcher failed", { e: String(e) });
  }
}
