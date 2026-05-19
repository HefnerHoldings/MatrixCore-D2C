// Task #2469 — Hourly poll av Google Merchant Center sin `productstatuses.list`
// pr. aktive Google Shopping-kanal.
//
// Adapterens lokale feed-validering fanger kun de mest opplagte feilene
// (manglende tittel/pris/beskrivelse). Etter at Merchant Center poller
// XML-feeden kan oppføringen likevel bli avvist senere — typisk pga.
// brutt landingsside, policy-brudd eller prismismatch mellom feed og
// landingsside. Denne jobben kaller Content API direkte og speiler
// avvisninger inn i `productChannelAssignments.rejectionReason` slik at
// `channel-rejection-notify` plukker dem opp og varsler admin.
//
// Idempotent: `markAssignmentRejected` setter `rejectionNotifiedAt=NULL`
// kun når status eller årsak endres, så å kjøre denne hver time uten
// nye avvik gir ingen ekstra mailer.

import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { channels } from "@shared/schema";
import { pullProductStatuses } from "../services/channels/google-shopping-adapter";
import { notifyChannelRejectionsForChannel } from "./channel-rejection-notify";
import { ChannelAdapterError } from "../services/channels";
import { logger } from "../logger";

const TAG = "GoogleMerchantStatusPoll";

export interface GoogleMerchantStatusResult {
  channelsChecked: number;
  channelsSkipped: number;
  rejected: number;
  pulled: number;
  unmatched: number;
  notified: number;
  errors: number;
}

export async function processGoogleMerchantStatusPoll(): Promise<GoogleMerchantStatusResult> {
  const result: GoogleMerchantStatusResult = {
    channelsChecked: 0,
    channelsSkipped: 0,
    rejected: 0,
    pulled: 0,
    unmatched: 0,
    notified: 0,
    errors: 0,
  };

  let googleChannels: Awaited<ReturnType<typeof db.select>> = [];
  try {
    googleChannels = await db.select().from(channels)
      .where(sql`${channels.type} = 'google_shopping' and ${channels.status} != 'disabled'`);
  } catch (err) {
    logger.error(TAG, "Klarte ikke laste Google Shopping-kanaler", { error: String(err) });
    return result;
  }

  for (const ch of googleChannels as Array<typeof channels.$inferSelect>) {
    try {
      const r = await pullProductStatuses(ch);
      if (r.skipped) {
        result.channelsSkipped++;
        logger.info(TAG, "Hoppet over kanal", { channelId: ch.id, name: ch.name, reason: r.skipped });
        continue;
      }
      result.channelsChecked++;
      result.pulled += r.pulled;
      result.rejected += r.rejected;
      result.unmatched += r.unmatched;
      if (r.rejected > 0) {
        try {
          const notify = await notifyChannelRejectionsForChannel(ch);
          result.notified += notify.notified;
        } catch (notifyErr) {
          logger.warn(TAG, "Rejection-notify feilet", { channelId: ch.id, error: String(notifyErr) });
        }
      }
      // Oppdater siste-sync-tidsstempel slik at admin ser at pull-en
      // faktisk kjørte. Vi rører ikke `lastSyncError`/`status` her — dem
      // eies av selve product-syncen.
      await db.update(channels)
        .set({ lastSyncAt: new Date(), updatedAt: new Date() })
        .where(eq(channels.id, ch.id));
    } catch (err) {
      result.errors++;
      const msg = err instanceof ChannelAdapterError ? err.userMessage : String(err instanceof Error ? err.message : err);
      logger.error(TAG, "Pull feilet for kanal", { channelId: ch.id, name: ch.name, error: msg });
      try {
        await db.update(channels)
          .set({ lastSyncError: msg.slice(0, 500), updatedAt: new Date() })
          .where(eq(channels.id, ch.id));
      } catch {
        // ignorér — vi vil ikke krasje hele hourly-runden på dette.
      }
    }
  }

  if (result.channelsChecked > 0 || result.errors > 0) {
    logger.info(TAG, "Hourly productstatuses-poll ferdig", result);
  }
  return result;
}
