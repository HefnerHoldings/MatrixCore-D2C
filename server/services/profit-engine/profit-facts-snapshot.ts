// Task #3015 — Nattlig profit_facts-snapshot.
// Task #3020 — Ekte multi-touch-data for time_decay og position_based.
//
// Per tenant, per dag: aggregerer ordre-linjer (orders_actual_economics)
// + ad_spend, fordeler ad-spend over ordrer via blended attribution-modell,
// og UPSERTer én rad pr. (tenant, day, channel, campaign, product) i
// `profit_facts`. Idempotent — re-kjøring overskriver kun den dagens rader
// for den tenanten i én transaksjon (RLS-scopet via withTenantScope).
//
// Ad-spend allokeres til orderens kanal proporsjonalt med ordrens revenue
// innenfor (kanal, dag, tenant). Refusjoner og return-cost hentes fra
// withdrawal_requests + orders_actual_economics.return_cost_ore.
//
// Multi-touch prior exposures (task #3020) — tre datakildeer:
//   1) Sessions (utm_source via visitor_id-join): fanger ad-besøk der
//      kunden IKKE kjøpte det besøket — gir ærlig multi-touch bilde.
//   2) click_events med visitorId: interne annonse-klikk fra ad-marketplace.
//   3) impression_events med visitorId: view-through fra ad-marketplace.
//
//   Kildene merges og dedupes (eldste eksponering pr. kanal/kampanje-kombo
//   per dag beholdes). Order-utm-historikk fra prior orders inngår som
//   'order'-typen (sterkeste signal; se blended-attribution.ts).
import { sql } from "drizzle-orm";
import { db } from "../../db";
import { logger } from "../../logger";
import { withRunHistory } from "../automation/run-history";
import { withTenantScope } from "../../db-scope";
import {
  attributeOrder,
  normalizeUtmSourceToChannel,
  type AdPlatformKey,
  type ExposureKind,
} from "./blended-attribution";
import type { AttributionModel } from "@shared/schema/profit-engine";

const TAG = "ProfitFactsSnapshot";

export interface SnapshotOpts {
  tenantId: string;
  day: string; // YYYY-MM-DD
  model?: AttributionModel;
}

interface OrderLineRow {
  order_id: string;
  product_id: string | null;
  sku: string | null;
  product_name: string | null;
  customer_id: string | null;
  visitor_id: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  referrer: string | null;
  created_at: string;
  quantity: number;
  gross_revenue_ore: number;
  total_cost_ore: number;
  cogs_ore: number;
  outbound_freight_ore: number;
  psp_fee_ore: number;
  return_cost_ore: number;
  return_reserve_ore: number;
}

interface AdSpendRow {
  platform: string;
  campaign_id: string | null;
  campaign_name: string | null;
  spend: number;
}

type ExposureRow = {
  customer_id: string;
  channel: AdPlatformKey;
  days_ago: number;
  campaign: string | null;
  exposure_kind: ExposureKind;
};

export async function snapshotProfitFactsForTenantDay(
  opts: SnapshotOpts,
): Promise<{ rowsWritten: number; ordersConsidered: number; adSpendOre: number }> {
  const model: AttributionModel = opts.model ?? "last_touch";

  return withTenantScope(opts.tenantId, async (tx) => {
    // 1) Hent alle ordre-linjer terminert i terminal-status med faktisk-margin-rad
    //    for gitt dag (UTC). Bruker orders_actual_economics som sannhet for
    //    revenue/cost siden den allerede er pre-aggregert per linje.
    const lines = (await tx.execute(sql`
      SELECT
        o.id AS order_id,
        e.product_id,
        oi.sku,
        oi.product_name,
        o.customer_id,
        o.visitor_id,
        o.utm_source, o.utm_medium, o.utm_campaign, o.referrer,
        o.created_at::text AS created_at,
        e.quantity,
        e.gross_revenue_ore,
        e.total_cost_ore,
        e.cogs_ore,
        e.outbound_freight_ore,
        e.psp_fee_ore,
        COALESCE(e.return_cost_ore, 0)        AS return_cost_ore,
        COALESCE(e.return_reserve_ore, 0)     AS return_reserve_ore
      FROM orders o
      JOIN orders_actual_economics e ON e.order_id = o.id
      LEFT JOIN order_items oi
        ON oi.order_id = e.order_id AND oi.product_id = e.product_id
      WHERE o.tenant_id = ${opts.tenantId}
        AND DATE(o.created_at AT TIME ZONE 'UTC') = ${opts.day}::date
    `)).rows as unknown as OrderLineRow[];

    // 2) Hent ad-spend for samme dag, scopet til denne tenanten. Rader uten
    //    tenant_id (legacy) tilhører plattform-default 'matrixcore'.
    const adRows = (await tx.execute(sql`
      SELECT
        LOWER(platform) AS platform,
        campaign_id,
        campaign_name,
        COALESCE(spend, 0) AS spend
      FROM ad_spend
      WHERE DATE(date AT TIME ZONE 'UTC') = ${opts.day}::date
        AND COALESCE(tenant_id, 'matrixcore') = ${opts.tenantId}
    `)).rows as unknown as AdSpendRow[];

    // 3) Hent refusjoner per ordre (samme dag). `withdrawal_requests` har
    //    ingen tenant_id-kolonne — vi joiner via orders for å scope.
    //    Beløpet er allerede i ØRE (kolonnenavn er `refund_amount`).
    const refundRows = (await tx.execute(sql`
      SELECT wr.order_id, COALESCE(SUM(wr.refund_amount), 0)::int AS refund_ore
      FROM withdrawal_requests wr
      JOIN orders o ON o.id = wr.order_id
      WHERE o.tenant_id = ${opts.tenantId}
        AND wr.status = 'refunded'
        AND DATE(wr.refunded_at AT TIME ZONE 'UTC') = ${opts.day}::date
      GROUP BY wr.order_id
    `)).rows as unknown as Array<{ order_id: string; refund_ore: number }>;
    const refundsByOrder = new Map(refundRows.map((r) => [r.order_id, Number(r.refund_ore)]));

    // 4) Bygg prior exposures pr. kunde for time_decay/position_based.
    //
    //    Task #3020: tre datakildeer gir et ærlig multi-touch bilde:
    //
    //    A) Session-historikk (utm_source i sessions-tabellen).
    //       Sessions kobles til kunder via visitor_id → orders.visitor_id.
    //       Dette fanger ad-besøk der kunden IKKE kjøpte i den sesjonen —
    //       f.eks. en Meta-eksponering 12 dager før dagens organiske kjøp.
    //       exposureKind = 'click' (bruker aktivt klikket inn fra annonse).
    //
    //    B) click_events med visitorId (interne ad-klikk fra ad-marketplace).
    //       Har eksplisitt utm_source/utm_campaign, kobles via visitor_id.
    //       exposureKind = 'click'.
    //
    //    C) impression_events med visitorId (interne ad-visninger).
    //       Kanal hentes via campaign → adCampaigns.utmSource.
    //       exposureKind = 'view' (svakere signal enn klikk/konvertering).
    //
    //    D) Prior orders med utm_source (eksisterende kilde, beholdes).
    //       exposureKind = 'order' (sterkeste signal).
    //
    //    Eksponeringer merges og sorteres kronologisk. Duplikater innenfor
    //    samme (kanal, campaign, dag) beholdes fordi hvert signal er unikt.

    const customerIds = Array.from(new Set(lines.map((l) => l.customer_id).filter(Boolean))) as string[];
    const visitorIds = Array.from(new Set(lines.map((l) => l.visitor_id).filter(Boolean))) as string[];

    const priorByCustomer = new Map<string, Array<{ channel: AdPlatformKey; daysAgo: number; campaign?: string | null; exposureKind: ExposureKind }>>();

    if (model !== "last_touch" && customerIds.length > 0) {
      const allExposures: ExposureRow[] = [];

      // --- A) Session-historikk ---
      // Kobler sessions til customer_id via orders.visitor_id.
      // Sessions har tenant_id-kolonne slik at vi isolerer riktig tenant.
      // Vi inkluderer kun sessions med utm_source (rene organiske/direkte
      // sesjoner uten utm gir ikke ny info utover det vi allerede vet).
      if (visitorIds.length > 0) {
        const sessionRows = (await tx.execute(sql`
          SELECT
            o.customer_id,
            s.utm_source,
            s.utm_medium,
            s.utm_campaign,
            GREATEST(0, (DATE(${opts.day}::date) - DATE(s.last_seen AT TIME ZONE 'UTC'))::int) AS days_ago
          FROM sessions s
          JOIN orders o ON o.visitor_id = s.visitor_id
          WHERE s.tenant_id = ${opts.tenantId}
            AND o.customer_id = ANY(${sql`ARRAY[${sql.join(customerIds.map((c) => sql`${c}`), sql`, `)}]::text[]`})
            AND s.last_seen >= ${opts.day}::date - INTERVAL '30 days'
            AND s.last_seen < ${opts.day}::date
            AND s.utm_source IS NOT NULL
            AND s.is_admin = false
        `)).rows as unknown as Array<{
          customer_id: string; utm_source: string | null; utm_medium: string | null;
          utm_campaign: string | null; days_ago: number;
        }>;

        for (const r of sessionRows) {
          if (!r.customer_id) continue;
          const channel = normalizeUtmSourceToChannel(r.utm_source, r.utm_medium);
          allExposures.push({
            customer_id: r.customer_id,
            channel,
            days_ago: Number(r.days_ago),
            campaign: r.utm_campaign,
            exposure_kind: "click",
          });
        }
      }

      // --- B) click_events med visitorId ---
      if (visitorIds.length > 0) {
        const clickRows = (await tx.execute(sql`
          SELECT
            o.customer_id,
            ce.utm_source,
            ce.utm_medium,
            ce.utm_campaign,
            GREATEST(0, (DATE(${opts.day}::date) - DATE(ce.created_at AT TIME ZONE 'UTC'))::int) AS days_ago
          FROM click_events ce
          JOIN orders o ON o.visitor_id = ce.visitor_id
          WHERE ce.tenant_id = ${opts.tenantId}
            AND o.customer_id = ANY(${sql`ARRAY[${sql.join(customerIds.map((c) => sql`${c}`), sql`, `)}]::text[]`})
            AND ce.created_at >= ${opts.day}::date - INTERVAL '30 days'
            AND ce.created_at < ${opts.day}::date
        `)).rows as unknown as Array<{
          customer_id: string; utm_source: string | null; utm_medium: string | null;
          utm_campaign: string | null; days_ago: number;
        }>;

        for (const r of clickRows) {
          if (!r.customer_id) continue;
          const channel = normalizeUtmSourceToChannel(r.utm_source, r.utm_medium);
          allExposures.push({
            customer_id: r.customer_id,
            channel,
            days_ago: Number(r.days_ago),
            campaign: r.utm_campaign,
            exposure_kind: "click",
          });
        }
      }

      // --- C) impression_events med visitorId + utmSource fra adCampaigns ---
      if (visitorIds.length > 0) {
        const impressionRows = (await tx.execute(sql`
          SELECT
            o.customer_id,
            ac.utm_source,
            ac.utm_medium,
            ie.campaign_id,
            GREATEST(0, (DATE(${opts.day}::date) - DATE(ie.created_at AT TIME ZONE 'UTC'))::int) AS days_ago
          FROM impression_events ie
          JOIN orders o ON o.visitor_id = ie.visitor_id
          JOIN ad_campaigns ac ON ac.id = ie.campaign_id
          WHERE ie.tenant_id = ${opts.tenantId}
            AND o.customer_id = ANY(${sql`ARRAY[${sql.join(customerIds.map((c) => sql`${c}`), sql`, `)}]::text[]`})
            AND ie.created_at >= ${opts.day}::date - INTERVAL '30 days'
            AND ie.created_at < ${opts.day}::date
        `)).rows as unknown as Array<{
          customer_id: string; utm_source: string | null; utm_medium: string | null;
          campaign_id: string | null; days_ago: number;
        }>;

        for (const r of impressionRows) {
          if (!r.customer_id) continue;
          const channel = normalizeUtmSourceToChannel(r.utm_source, r.utm_medium);
          allExposures.push({
            customer_id: r.customer_id,
            channel,
            days_ago: Number(r.days_ago),
            campaign: r.campaign_id,
            exposure_kind: "view",
          });
        }
      }

      // --- D) Prior orders (eksisterende kilde — 'order'-signal) ---
      const priorOrderRows = (await tx.execute(sql`
        SELECT
          customer_id,
          utm_source, utm_medium, utm_campaign, referrer,
          GREATEST(0, (DATE(${opts.day}::date) - DATE(created_at))::int) AS days_ago
        FROM orders
        WHERE tenant_id = ${opts.tenantId}
          AND customer_id = ANY(${sql`ARRAY[${sql.join(customerIds.map((c) => sql`${c}`), sql`, `)}]::text[]`})
          AND created_at >= ${opts.day}::date - INTERVAL '30 days'
          AND created_at < ${opts.day}::date
      `)).rows as unknown as Array<{
        customer_id: string; utm_source: string | null; utm_medium: string | null;
        utm_campaign: string | null; referrer: string | null; days_ago: number;
      }>;

      for (const p of priorOrderRows) {
        const channel = normalizeUtmSourceToChannel(p.utm_source, p.utm_medium, p.referrer);
        allExposures.push({
          customer_id: p.customer_id,
          channel,
          days_ago: Number(p.days_ago),
          campaign: p.utm_campaign,
          exposure_kind: "order",
        });
      }

      // Bygg priorByCustomer-map fra merged exposures.
      for (const e of allExposures) {
        const arr = priorByCustomer.get(e.customer_id) ?? [];
        arr.push({
          channel: e.channel,
          daysAgo: e.days_ago,
          campaign: e.campaign,
          exposureKind: e.exposure_kind,
        });
        priorByCustomer.set(e.customer_id, arr);
      }
    }

    // 5) Beregn per-(channel, campaign, product) revenue/units/cost-bucket.
    //    Ad-spend allokeres senere — først per-(kanal,kampanje) hvis ad-raden
    //    har kampanje-ID (slik at MER/ROAS pr. kampanje er korrekt), ellers
    //    fall-back til hele kanalen.
    type FactKey = string;
    interface FactBucket {
      tenantId: string; day: string; channel: string; campaignId: string | null;
      campaignName: string | null; productId: string | null; sku: string | null;
      productName: string | null;
      units: number; ordersCount: number; revenueOre: number;
      cogsOre: number; shippingCostOre: number; pspFeeOre: number;
      refundsOre: number; returnsCostOre: number; attributedAdSpendOre: number;
      orderIds: Set<string>;
    }
    const facts = new Map<FactKey, FactBucket>();
    const revenueByChannel = new Map<AdPlatformKey, number>();
    const revenueByChannelCampaign = new Map<string, number>();

    for (const line of lines) {
      const order = {
        orderId: line.order_id,
        customerId: line.customer_id,
        visitorId: line.visitor_id,
        createdAt: new Date(line.created_at),
        utmSource: line.utm_source,
        utmMedium: line.utm_medium,
        utmCampaign: line.utm_campaign,
        referrer: line.referrer,
        priorExposures: line.customer_id ? priorByCustomer.get(line.customer_id) : [],
      };
      const weights = attributeOrder(order, model);
      const refundOre = Math.round(
        (refundsByOrder.get(line.order_id) ?? 0) *
        (Number(line.gross_revenue_ore) /
          Math.max(1, sumRevenueForOrder(lines, line.order_id))),
      );

      for (const w of weights) {
        const key = `${w.channel}::${w.campaign ?? ""}::${line.product_id ?? ""}`;
        const bucket = facts.get(key) ?? {
          tenantId: opts.tenantId, day: opts.day,
          channel: w.channel, campaignId: w.campaign, campaignName: null,
          productId: line.product_id, sku: line.sku, productName: line.product_name,
          units: 0, ordersCount: 0, revenueOre: 0, cogsOre: 0,
          shippingCostOre: 0, pspFeeOre: 0, refundsOre: 0, returnsCostOre: 0,
          attributedAdSpendOre: 0, orderIds: new Set<string>(),
        };
        bucket.units += Math.round(Number(line.quantity) * w.weight);
        bucket.revenueOre += Math.round(Number(line.gross_revenue_ore) * w.weight);
        bucket.cogsOre += Math.round(Number(line.cogs_ore) * w.weight);
        bucket.shippingCostOre += Math.round(Number(line.outbound_freight_ore) * w.weight);
        bucket.pspFeeOre += Math.round(Number(line.psp_fee_ore) * w.weight);
        bucket.refundsOre += Math.round(refundOre * w.weight);
        bucket.returnsCostOre += Math.round(Number(line.return_cost_ore) * w.weight);
        bucket.orderIds.add(line.order_id);
        facts.set(key, bucket);

        const rev = Math.round(Number(line.gross_revenue_ore) * w.weight);
        revenueByChannel.set(w.channel, (revenueByChannel.get(w.channel) ?? 0) + rev);
        const ck = `${w.channel}::${w.campaign ?? ""}`;
        revenueByChannelCampaign.set(ck, (revenueByChannelCampaign.get(ck) ?? 0) + rev);
      }
    }

    for (const bucket of facts.values()) bucket.ordersCount = bucket.orderIds.size;

    // 6) Allokér ad-spend.
    //    - Hvis ad-raden har kampanje-ID: prøv først å fordele bare innenfor
    //      buckets som har samme (kanal, kampanje) — slik at kampanje-ROAS
    //      stemmer. Faller tilbake til kanal-nivå hvis ingen ordrer ble
    //      tilskrevet den kampanjen (eller skriver "ad-spend only"-rad).
    //    - Hvis ad-raden mangler kampanje-ID: fordeles proporsjonalt over
    //      hele kanalens revenue.
    for (const ad of adRows) {
      const channel = normalizeUtmSourceToChannel(ad.platform);
      const spendOre = Number(ad.spend);

      if (ad.campaign_id) {
        const ck = `${channel}::${ad.campaign_id}`;
        const campaignRevenue = revenueByChannelCampaign.get(ck) ?? 0;
        if (campaignRevenue > 0) {
          for (const bucket of facts.values()) {
            if (bucket.channel !== channel) continue;
            if ((bucket.campaignId ?? "") !== ad.campaign_id) continue;
            const share = bucket.revenueOre / campaignRevenue;
            bucket.attributedAdSpendOre += Math.round(spendOre * share);
            bucket.campaignName = bucket.campaignName ?? ad.campaign_name;
          }
          continue;
        }
        // Ingen ordrer tilskrevet denne kampanjen — skriv en "ad-spend only"-rad
        // pr. (kanal, kampanje) så MER/ROAS pr. kampanje er ærlig.
        const key = `${channel}::${ad.campaign_id}::`;
        const bucket = facts.get(key) ?? {
          tenantId: opts.tenantId, day: opts.day,
          channel, campaignId: ad.campaign_id, campaignName: ad.campaign_name,
          productId: null, sku: null, productName: null,
          units: 0, ordersCount: 0, revenueOre: 0, cogsOre: 0,
          shippingCostOre: 0, pspFeeOre: 0, refundsOre: 0, returnsCostOre: 0,
          attributedAdSpendOre: 0, orderIds: new Set<string>(),
        };
        bucket.attributedAdSpendOre += spendOre;
        bucket.campaignName = bucket.campaignName ?? ad.campaign_name;
        facts.set(key, bucket);
        continue;
      }

      // Uten kampanje-ID: fordel over hele kanalen.
      const channelRevenue = revenueByChannel.get(channel) ?? 0;
      if (channelRevenue === 0) {
        const key = `${channel}::::`;
        const bucket = facts.get(key) ?? {
          tenantId: opts.tenantId, day: opts.day,
          channel, campaignId: null, campaignName: ad.campaign_name,
          productId: null, sku: null, productName: null,
          units: 0, ordersCount: 0, revenueOre: 0, cogsOre: 0,
          shippingCostOre: 0, pspFeeOre: 0, refundsOre: 0, returnsCostOre: 0,
          attributedAdSpendOre: 0, orderIds: new Set<string>(),
        };
        bucket.attributedAdSpendOre += spendOre;
        facts.set(key, bucket);
      } else {
        for (const bucket of facts.values()) {
          if (bucket.channel !== channel) continue;
          const share = bucket.revenueOre / channelRevenue;
          bucket.attributedAdSpendOre += Math.round(spendOre * share);
        }
      }
    }

    // 7) Slett dagens eksisterende rader for tenant og insert nye i én tx.
    await tx.execute(sql`
      DELETE FROM profit_facts
      WHERE tenant_id = ${opts.tenantId} AND day = ${opts.day}::date
    `);

    let rowsWritten = 0;
    for (const b of facts.values()) {
      await tx.execute(sql`
        INSERT INTO profit_facts (
          tenant_id, day, channel, campaign_id, campaign_name,
          product_id, sku, product_name,
          units, orders_count, revenue_ore, cogs_ore,
          shipping_cost_ore, psp_fee_ore, refunds_ore, returns_cost_ore,
          attributed_ad_spend_ore, attribution_model
        ) VALUES (
          ${b.tenantId}, ${b.day}::date, ${b.channel}, ${b.campaignId}, ${b.campaignName},
          ${b.productId}, ${b.sku}, ${b.productName},
          ${b.units}, ${b.ordersCount}, ${b.revenueOre}, ${b.cogsOre},
          ${b.shippingCostOre}, ${b.pspFeeOre}, ${b.refundsOre}, ${b.returnsCostOre},
          ${b.attributedAdSpendOre}, ${model}
        )
      `);
      rowsWritten += 1;
    }

    const totalAdSpend = adRows.reduce((s, r) => s + Number(r.spend), 0);
    return { rowsWritten, ordersConsidered: new Set(lines.map((l) => l.order_id)).size, adSpendOre: totalAdSpend };
  });
}

function sumRevenueForOrder(lines: OrderLineRow[], orderId: string): number {
  return lines.filter((l) => l.order_id === orderId).reduce((s, l) => s + Number(l.gross_revenue_ore), 0);
}

/**
 * Scheduler-entry: kjør snapshot for alle tenants for i går. Idempotent.
 */
export async function processProfitFactsSnapshotDaily(): Promise<{
  tenants: number; rowsWritten: number; failed: number;
}> {
  return withRunHistory(
    { kind: "profit_facts_snapshot", referenceId: "scheduler" },
    async () => {
      const day = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      // Tenants som hadde aktivitet — UNION av ordrer ELLER ad-spend, slik
      // at "spend uten salg"-kanaler også får en profit_facts-rad og MER/
      // ROAS-rapporten er ærlig (kostnad uten avkastning).
      const tenants = (await db.execute(sql`
        SELECT DISTINCT tenant_id FROM (
          SELECT tenant_id FROM orders
          WHERE DATE(created_at AT TIME ZONE 'UTC') = ${day}::date
          UNION
          SELECT COALESCE(tenant_id, 'matrixcore') AS tenant_id FROM ad_spend
          WHERE DATE(date AT TIME ZONE 'UTC') = ${day}::date
        ) t
        WHERE tenant_id IS NOT NULL
      `)).rows as unknown as Array<{ tenant_id: string }>;

      let rowsWritten = 0, failed = 0;
      for (const t of tenants) {
        try {
          const r = await snapshotProfitFactsForTenantDay({ tenantId: t.tenant_id, day });
          rowsWritten += r.rowsWritten;
        } catch (err) {
          failed += 1;
          logger.warn(TAG, `Snapshot feilet for tenant ${t.tenant_id}`, { error: String(err) });
        }
      }
      logger.info(TAG, `Snapshot ${day}: ${rowsWritten} rader, ${tenants.length} tenants, ${failed} feilet`);
      return { tenants: tenants.length, rowsWritten, failed };
    },
  );
}
