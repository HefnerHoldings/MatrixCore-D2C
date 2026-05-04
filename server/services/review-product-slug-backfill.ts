// Task #1050 — En-gangs backfill av `product_reviews.product_slug`.
//
// Bakgrunn: Task #622 la til en stable join-key (`product_slug`) på
// `product_reviews` slik at storefront-aggregatoren kunne beregne
// stjerne-snitt per produkt uten å gå om `order_items`. Nye anmeldelser
// får slugen ved opprettelse, men eksisterende rader (særlig fra før
// task #622) lå med `product_slug = NULL`. Aggregatoren falt derfor
// tilbake på en COALESCE mot `order_items.product_slug` via et LEFT
// JOIN på `order_id`, noe som både kostet en join per request og hadde
// et problem med multi-linje-ordrer (samme review ble attribuert til
// hver linje samtidig).
//
// Denne backfill-en fyller `product_slug` på de gamle radene der vi
// trygt kan utlede den fra ordren — dvs. når den linkede ordren har
// nøyaktig én distinkt produkt-slug i `order_items`. Ordrer med flere
// produkter lar vi være: vi vet ikke hvilket av dem anmeldelsen
// gjelder, og en feil-attribusjon ville forurenset snittet permanent.
// Slike rader blir værende NULL og dukker rett og slett ikke opp i
// aggregatet (som er det riktige svaret når kilden er tvetydig).
//
// Idempotent: WHERE-klausulen filtrerer på `product_slug IS NULL`, så
// gjentatte kjøringer er ren no-op etter første gang. Trygg å kalle
// fra startup uavhengig av om migrasjonen allerede har gått.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";

export interface ReviewProductSlugBackfillResult {
  updated: number;
  remainingNull: number;
}

export async function backfillReviewProductSlugs(): Promise<ReviewProductSlugBackfillResult> {
  let updated = 0;
  try {
    const result = await db.execute(sql`
      UPDATE product_reviews AS pr
      SET product_slug = sub.product_slug
      FROM (
        SELECT oi.order_id, MIN(oi.product_slug) AS product_slug
        FROM order_items oi
        WHERE oi.product_slug IS NOT NULL
        GROUP BY oi.order_id
        HAVING COUNT(DISTINCT oi.product_slug) = 1
      ) AS sub
      WHERE pr.product_slug IS NULL
        AND pr.order_id IS NOT NULL
        AND pr.order_id = sub.order_id
    `);
    updated = (result as unknown as { rowCount?: number }).rowCount ?? 0;
  } catch (err) {
    // Tabellen finnes kanskje ikke ennå (fresh DB før db:push) eller
    // andre transiente DB-feil. Backfill er best-effort og må ikke
    // blokkere oppstart, men vi MÅ logge så det ikke forblir usynlig
    // — aggregatoren har ikke lenger en fallback mot order_items, så
    // en stille feil ville etterlatt eldre anmeldelser permanent ute
    // av per-produkt-snittet.
    logger.error("ReviewProductSlugBackfill", "Backfill UPDATE feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { updated: 0, remainingNull: -1 };
  }

  // Telle hvor mange rader som fortsatt har NULL slug (typisk multi-
  // produkt-ordrer eller anmeldelser uten orderId — disse er bevisst
  // ikke backfilt). Lar startup-loggen og evt. monitoring fange opp
  // hvis tallet er overraskende høyt eller voksende.
  let remainingNull = 0;
  try {
    const rows = await db.execute(sql`
      SELECT COUNT(*)::int AS cnt
      FROM product_reviews
      WHERE product_slug IS NULL
    `);
    const row = (rows as unknown as { rows: Array<{ cnt: number | string }> }).rows?.[0];
    if (row) remainingNull = Number(row.cnt) || 0;
  } catch (err) {
    logger.warn("ReviewProductSlugBackfill", "Klarte ikke telle gjenværende NULL-rader", {
      error: err instanceof Error ? err.message : String(err),
    });
    remainingNull = -1;
  }
  return { updated, remainingNull };
}
