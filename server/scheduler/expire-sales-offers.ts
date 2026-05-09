// Task #1940 — Hourly cron som markerer salgs-tilbud (sales_offers) som
// utløpt når `expires_at < NOW()` og status fortsatt er `sent` eller
// `viewed`. Idempotent — gjentatte kjøringer på samme klokkeslett gjør
// ingen ekstra UPDATE etter første pass (status er allerede 'expired'
// så WHERE-clausen filtrerer raden bort).
//
// Vi treffer KUN `sent`/`viewed` fordi:
//   * `draft` er ikke sendt til kunden ennå — admin kan fortsatt
//     redigere og sende den. Utløpsdato er kun en frist for kundens
//     aksept etter at tilbudet er sendt.
//   * `accepted` / `cancelled` / `expired` er terminale.
//
// Hvis caller-en trenger telleren (tester), returnerer funksjonen antall
// rader som faktisk ble oppdatert.

import { sql } from "drizzle-orm";
import { db } from "../db";
import { logger } from "../logger";

const TAG = "ExpireSalesOffers";

export interface ExpireSalesOffersResult {
  expired: number;
}

export async function processExpireSalesOffers(): Promise<ExpireSalesOffersResult> {
  try {
    const result = await db.execute(sql`
      UPDATE sales_offers
         SET status = 'expired',
             updated_at = NOW()
       WHERE status IN ('sent', 'viewed')
         AND expires_at IS NOT NULL
         AND expires_at < NOW()
      RETURNING id
    `);
    const expired = (result.rows as Array<{ id: string }>).length;
    if (expired > 0) {
      logger.info(TAG, `Markerte ${expired} salgs-tilbud som utløpt`);
    }
    return { expired };
  } catch (err) {
    logger.error(TAG, "Feilet under utløps-pass", { error: err instanceof Error ? err.message : String(err) });
    return { expired: 0 };
  }
}
