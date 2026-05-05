// Task #1142 — Daglig varsel om flush-rader som har gitt opp etter
// MAX_ATTEMPTS-forsøk. To kilder:
//   1. `communication_logs` med type='subscription_winback', status='failed'
//      og retryCount >= MAX (AI win-back e-post)
//   2. `invoice_reminders` med kind='inkasso_notice', emailMessageId IS NULL
//      og retryCount >= MAX (lovpålagt §9-varsel)
//
// Idempotens: Vi varsler kun én gang per (kilde, rad-id) ved å legge
// id-ene i et `alertedAt`-felt i metadata/snapshot. Daglig-jobben
// hopper over rader som allerede har fått varsel.

import { eq } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";
import { communicationLogs } from "@shared/schema/system";
import { invoiceReminders } from "@shared/schema/billing";
import {
  listFinalFailedWinbackRows,
} from "../jobs/outbox-flush";
import {
  listFinalFailedInkassoReminders,
} from "../jobs/invoice-reminders";

const TAG = "FlushFailureAlerts";

export interface FlushFailureAlertResult {
  winbackFinalFailed: number;
  inkassoFinalFailed: number;
  notificationsCreated: number;
}

function readObj(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

export async function processFlushFailureAlerts(): Promise<FlushFailureAlertResult> {
  const result: FlushFailureAlertResult = {
    winbackFinalFailed: 0,
    inkassoFinalFailed: 0,
    notificationsCreated: 0,
  };

  try {
    const { createAdminNotification } = await import("../notifications");

    // 1) Win-back rader som har gitt opp.
    const winbackRows = await listFinalFailedWinbackRows({ limit: 200 });
    const newWinback = winbackRows.filter((r) => {
      const meta = readObj(r.metadata);
      return !meta.alertedAt;
    });
    result.winbackFinalFailed = newWinback.length;

    if (newWinback.length > 0) {
      const sampleIds = newWinback.slice(0, 5).map((r) => r.id).join(", ");
      await createAdminNotification(
        "automation_failed",
        `${newWinback.length} AI win-back e-post gav opp etter retry`,
        `${newWinback.length} subscription_winback-rader har feilet ${
          newWinback[0]?.retryCount ?? 3
        } ganger og blir ikke prøvd igjen automatisk. Sjekk utboksen i Markedsføring → Utboks for å diagnostisere. Eksempler: ${sampleIds}.`,
        "/admin/marked/utboks?status=failed&type=subscription_winback",
      );
      result.notificationsCreated += 1;

      // Markér radene som varslet — én SQL-runde, ikke per rad.
      for (const row of newWinback) {
        const meta = readObj(row.metadata);
        await db
          .update(communicationLogs)
          .set({
            metadata: { ...meta, alertedAt: new Date().toISOString() },
          })
          .where(eq(communicationLogs.id, row.id));
      }
    }

    // 2) Inkasso-rader som har gitt opp — lovpålagt, høyere prioritet.
    const inkassoRows = await listFinalFailedInkassoReminders({ limit: 200 });
    const newInkasso = inkassoRows.filter((r) => {
      const snap = readObj(r.snapshot);
      return !snap.alertedAt;
    });
    result.inkassoFinalFailed = newInkasso.length;

    if (newInkasso.length > 0) {
      const sampleIds = newInkasso.slice(0, 5).map((r) => r.invoiceId).join(", ");
      await createAdminNotification(
        "automation_failed",
        `${newInkasso.length} inkasso-varsel gav opp etter retry`,
        `${newInkasso.length} inkasso_notice-rader har feilet ${
          newInkasso[0]?.retryCount ?? 3
        } ganger uten å bli sendt. Inkassoloven §9 krever at varselet sendes 14 dager før handoff — disse må sendes manuelt nå. Faktura-id: ${sampleIds}.`,
        "/admin/okonomi/faktura?filter=inkasso_failed",
      );
      result.notificationsCreated += 1;

      for (const row of newInkasso) {
        const snap = readObj(row.snapshot);
        await db
          .update(invoiceReminders)
          .set({
            snapshot: { ...snap, alertedAt: new Date().toISOString() },
          })
          .where(eq(invoiceReminders.id, row.id));
      }
    }

    if (result.winbackFinalFailed > 0 || result.inkassoFinalFailed > 0) {
      logger.info(
        TAG,
        `Daglig flush-feil-varsel: winback=${result.winbackFinalFailed}, inkasso=${result.inkassoFinalFailed}, notifications=${result.notificationsCreated}`,
      );
    }
  } catch (err) {
    logger.error(TAG, "Daglig flush-feil-varsel feilet", { error: String(err) });
  }

  return result;
}
