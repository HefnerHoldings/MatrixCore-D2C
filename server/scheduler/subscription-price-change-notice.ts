// Task #1866 — Varsler abonnenter 30 dager før prisen på neste fornying går opp.
//
// To kilder genererer kandidater:
//   A. Migrerte abos: en `subscription_events`-rad med
//      kind=`plan_version_migrated` der payload.newBasePriceOre >
//      payload.oldBasePriceOre. Sub har dermed fått en ny pris og må varsles
//      før neste fornying treffer.
//   B. Grandfatherede abos der live-planen er bumpet OG planen er konfigurert
//      til å migrere ved fornying (sjeldent — beholdes for fail-safe). Vi
//      detekterer dette ved at `plan.base_price_ore > version.base_price_ore`
//      og varsler én gang så kunden ikke blir overrasket hvis admin senere
//      velger å migrere.
//
// Idempotens: én rad i `subscription_events` med kind=`price_change_notified`
// per (subscription_id, versionId-snapshot). Kjøres fra `runHourlyTasks`.

import { db } from "../db";
import { sql } from "drizzle-orm";
import { logger } from "../logger";
import * as subStorage from "../storage/subscriptions";
import { getResendClient } from "../email";

const NOTICE_KIND = "price_change_notified";
const WINDOW_DAYS = 30;

interface CandidateRow {
  subscription_id: string;
  customer_id: string | null;
  next_billing_at: Date;
  plan_id: string;
  plan_name: string;
  plan_version_id: string;
  old_base_price_ore: number;
  new_base_price_ore: number;
  email: string | null;
  first_name: string | null;
  front_id: string | null;
}

export async function processSubscriptionPriceChangeNotice(): Promise<{ scanned: number; notified: number }> {
  try {
    // Kandidat A: migrerte abos med faktisk prisøkning, ikke ennå varslet for
    // mål-versjonen. `migrated_event` er den nyeste migrasjons-eventen per sub.
    // Kandidat B: grandfatherede abos der live-planpris > snapshot-pris (ikke
    // migrert, men priser har divergert og admin kan migrere senere).
    const result = await db.execute(sql`
      WITH migration_events AS (
        SELECT DISTINCT ON (e.subscription_id)
          e.subscription_id,
          (e.payload->>'toVersionId')::text AS to_version_id,
          NULLIF(e.payload->>'oldBasePriceOre','')::int AS old_price,
          NULLIF(e.payload->>'newBasePriceOre','')::int AS new_price
        FROM subscription_events e
        WHERE e.kind = 'plan_version_migrated'
        ORDER BY e.subscription_id, e.created_at DESC
      ),
      candidates AS (
        SELECT
          s.id AS subscription_id,
          s.customer_id,
          s.next_billing_at,
          s.plan_id,
          s.front_id,
          p.name AS plan_name,
          me.to_version_id AS notify_version_id,
          me.old_price AS old_base_price_ore,
          me.new_price AS new_base_price_ore
        FROM subscriptions s
        INNER JOIN subscription_plans p ON p.id = s.plan_id
        INNER JOIN migration_events me ON me.subscription_id = s.id
        WHERE s.status IN ('active','past_due','paused')
          AND me.new_price IS NOT NULL
          AND me.old_price IS NOT NULL
          AND me.new_price > me.old_price
          AND s.next_billing_at IS NOT NULL
          AND s.next_billing_at >= NOW()
          AND s.next_billing_at <= NOW() + (${WINDOW_DAYS} || ' days')::interval

        UNION

        SELECT
          s.id AS subscription_id,
          s.customer_id,
          s.next_billing_at,
          s.plan_id,
          s.front_id,
          p.name AS plan_name,
          s.plan_version_id AS notify_version_id,
          v.base_price_ore AS old_base_price_ore,
          p.base_price_ore AS new_base_price_ore
        FROM subscriptions s
        INNER JOIN subscription_plans p ON p.id = s.plan_id
        INNER JOIN subscription_plan_versions v ON v.id = s.plan_version_id
        WHERE s.status IN ('active','past_due','paused')
          AND s.plan_version_id IS NOT NULL
          AND p.base_price_ore > v.base_price_ore
          AND s.next_billing_at IS NOT NULL
          AND s.next_billing_at >= NOW()
          AND s.next_billing_at <= NOW() + (${WINDOW_DAYS} || ' days')::interval
      )
      SELECT
        c.subscription_id,
        c.customer_id,
        c.next_billing_at,
        c.plan_id,
        c.front_id,
        c.plan_name,
        c.notify_version_id AS plan_version_id,
        c.old_base_price_ore,
        c.new_base_price_ore,
        cu.email,
        cu.first_name
      FROM candidates c
      LEFT JOIN customers cu ON cu.id = c.customer_id
      WHERE NOT EXISTS (
        SELECT 1 FROM subscription_events e
        WHERE e.subscription_id = c.subscription_id
          AND e.kind = ${NOTICE_KIND}
          AND e.payload->>'versionId' = c.notify_version_id
      )
    `);
    const rows = result.rows as unknown as CandidateRow[];
    let notified = 0;
    for (const row of rows) {
      try {
        const oldKr = (row.old_base_price_ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
        const newKr = (row.new_base_price_ore / 100).toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
        const dateStr = row.next_billing_at.toLocaleDateString("nb-NO", { day: "2-digit", month: "long", year: "numeric" });

        // Send mail når kunden har e-post; ellers logg bare hendelsen så
        // andre kanaler (SMS / in-app) kan plukke opp senere.
        if (row.email) {
          try {
            const { client, fromEmail } = await getResendClient();
            const { resolveFrontBrand } = await import("../services/front-brand");
            const brand = await resolveFrontBrand(row.front_id ?? null);
            await client.emails.send({
              from: fromEmail || brand.brandFromEmail,
              to: row.email,
              subject: `Prisendring på abonnementet ditt fra ${dateStr}`,
              html: `
                <p>Hei ${row.first_name ?? "der"},</p>
                <p>Prisen på <strong>${row.plan_name}</strong> oppdateres ved din neste fornying ${dateStr}.</p>
                <p>Gammel pris: <strong>${oldKr} kr</strong><br/>Ny pris: <strong>${newKr} kr</strong></p>
                <p>Du kan pause, bytte plan eller si opp når som helst i Min side. Endringen trer i kraft automatisk ved neste fornying.</p>
                <p>Vennlig hilsen,<br/>${brand.brandName}</p>
              `,
            });
          } catch (err) {
            logger.warn("SubPriceChangeNotice", `Email feilet for ${row.subscription_id}`, {
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }

        await subStorage.recordSubscriptionEvent({
          subscriptionId: row.subscription_id,
          kind: NOTICE_KIND,
          payload: {
            versionId: row.plan_version_id,
            oldBasePriceOre: row.old_base_price_ore,
            newBasePriceOre: row.new_base_price_ore,
            nextBillingAt: row.next_billing_at.toISOString(),
            sentEmail: !!row.email,
          },
          actor: "scheduler",
        });
        notified += 1;
      } catch (err) {
        logger.warn("SubPriceChangeNotice", `Per-rad feil for ${row.subscription_id}`, {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (notified > 0) {
      logger.info("SubPriceChangeNotice", `Sendte ${notified} prisendrings-varsler (av ${rows.length} kandidater)`);
    }
    return { scanned: rows.length, notified };
  } catch (err) {
    logger.error("SubPriceChangeNotice", "Kjøring feilet", {
      error: err instanceof Error ? err.message : String(err),
    });
    return { scanned: 0, notified: 0 };
  }
}
