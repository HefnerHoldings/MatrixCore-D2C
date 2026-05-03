// Task #806 — Admin-rapport for verve-kort.
//
// Slår sammen tre kilder så markedsføring kan se hvordan verve-kortet
// faktisk presterer per front og kanal:
//   - delinger     : `referral_tracking_events` (event_name="referral_share_clicked")
//   - klikk        : `referral_tracking_events` (event_name="referral_link_visited")
//   - konverteringer: `referrals` (status="converted")
//
// Utdata er en summary (totals per front + kanal) i tillegg til en
// per-front splitt så admin kan filtrere visning. Vi forsøker også å
// joine front_id → fronts.slug/name slik at UI ikke trenger å gjøre en
// ekstra round-trip.

import type { Express, Request, Response } from "express";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { ensureReferralTrackingEventsTable } from "../services/referral-tracking-events-ensure";
import { REFERRAL_TRACKING_CHANNELS } from "@shared/schema";

interface ChannelStat {
  channel: string;
  shares: number;
  visits: number;
}

interface FrontReportRow {
  frontId: string | null;
  frontSlug: string | null;
  frontName: string | null;
  shares: number;
  visits: number;
  conversions: number;
  channels: ChannelStat[];
}

interface ReferralReportResponse {
  rangeFrom: string;
  rangeTo: string;
  totals: {
    shares: number;
    visits: number;
    conversions: number;
    conversionRate: number;
  };
  byChannel: ChannelStat[];
  byFront: FrontReportRow[];
}

function parseDate(value: unknown, fallback: Date): Date {
  if (typeof value === "string" && value.length > 0) {
    const parsed = new Date(value);
    if (!isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
}

export function registerAdminReferralReportRoutes(app: Express): void {
  app.get("/api/admin/reports/referral", requireAdmin, async (req: Request, res: Response) => {
    try {
      await ensureReferralTrackingEventsTable();

      // Default-vindu = siste 30 dager. Klient kan overstyre med ?from / ?to
      // (ISO-8601). Beskytter mot ugyldige verdier ved å falle tilbake.
      const now = new Date();
      const defaultFrom = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const from = parseDate(req.query.from, defaultFrom);
      const to = parseDate(req.query.to, now);
      const frontFilter = typeof req.query.frontId === "string" && req.query.frontId.length > 0
        ? req.query.frontId
        : null;

      // Aggregerte tellere per (front_id, channel, event_name).
      const eventsResult = await db.execute(sql`
        SELECT front_id,
               channel,
               event_name,
               COUNT(*)::int AS c
          FROM referral_tracking_events
         WHERE created_at >= ${from} AND created_at < ${to}
           ${frontFilter ? sql`AND front_id = ${frontFilter}` : sql``}
         GROUP BY front_id, channel, event_name
      `);
      const eventRows = (eventsResult as { rows?: Array<Record<string, unknown>> }).rows
        ?? (eventsResult as Array<Record<string, unknown>>);

      // Konverteringer: en konvertert referral teller for fronten der den
      // siste tracking-event-en er logget. Vi joiner ikke direkte på
      // `referrals.front_id` fordi tabellen ikke har den kolonnen — i
      // stedet slår vi opp via siste event for koden. Dette holder for
      // pilot-rapport; en framtidig "ren" versjon vil legge front_id på
      // referrals-tabellen.
      const conversionsResult = await db.execute(sql`
        SELECT COALESCE(rte.front_id, NULL) AS front_id,
               COUNT(*)::int AS c
          FROM referrals r
          LEFT JOIN LATERAL (
            SELECT front_id FROM referral_tracking_events
             WHERE code = r.code
             ORDER BY created_at DESC
             LIMIT 1
          ) rte ON TRUE
         WHERE r.status = 'converted'
           AND r.converted_at >= ${from}
           AND r.converted_at < ${to}
           ${frontFilter ? sql`AND rte.front_id = ${frontFilter}` : sql``}
         GROUP BY rte.front_id
      `);
      const conversionRows = (conversionsResult as { rows?: Array<Record<string, unknown>> }).rows
        ?? (conversionsResult as Array<Record<string, unknown>>);

      // Front-metadata for å vise navn/slug i UI.
      const frontIdsInPlay = new Set<string>();
      for (const row of eventRows) {
        const fid = row.front_id ?? row.frontId;
        if (fid) frontIdsInPlay.add(String(fid));
      }
      for (const row of conversionRows) {
        const fid = row.front_id ?? row.frontId;
        if (fid) frontIdsInPlay.add(String(fid));
      }
      const frontMeta = new Map<string, { slug: string; name: string }>();
      if (frontIdsInPlay.size > 0) {
        try {
          const ids = Array.from(frontIdsInPlay);
          const frontsResult = await db.execute(sql`
            SELECT id, slug, name FROM fronts WHERE id = ANY(${ids})
          `);
          const frontsRows = (frontsResult as { rows?: Array<Record<string, unknown>> }).rows
            ?? (frontsResult as Array<Record<string, unknown>>);
          for (const f of frontsRows) {
            frontMeta.set(String(f.id), {
              slug: String(f.slug ?? ""),
              name: String(f.name ?? ""),
            });
          }
        } catch (err) {
          logger.warn("AdminReferralReport", "front-metadata oppslag feilet", { error: String(err) });
        }
      }

      // Bygg per-front aggregat.
      const byFrontMap = new Map<string, FrontReportRow>();
      function getFrontRow(frontId: string | null): FrontReportRow {
        const key = frontId ?? "__none__";
        let row = byFrontMap.get(key);
        if (!row) {
          const meta = frontId ? frontMeta.get(frontId) : undefined;
          row = {
            frontId,
            frontSlug: meta?.slug ?? null,
            frontName: meta?.name ?? null,
            shares: 0,
            visits: 0,
            conversions: 0,
            channels: REFERRAL_TRACKING_CHANNELS.map((ch) => ({ channel: ch, shares: 0, visits: 0 })),
          };
          byFrontMap.set(key, row);
        }
        return row;
      }

      const channelTotals = new Map<string, ChannelStat>();
      for (const ch of REFERRAL_TRACKING_CHANNELS) {
        channelTotals.set(ch, { channel: ch, shares: 0, visits: 0 });
      }
      let totalShares = 0;
      let totalVisits = 0;

      for (const row of eventRows) {
        const frontId = (row.front_id ?? row.frontId) as string | null;
        const channel = String(row.channel ?? "unknown");
        const eventName = String(row.event_name ?? row.eventName ?? "");
        const count = Number(row.c ?? 0);
        const frontRow = getFrontRow(frontId ?? null);
        const chSlot = frontRow.channels.find((c) => c.channel === channel);
        const totalSlot = channelTotals.get(channel) ?? { channel, shares: 0, visits: 0 };
        if (eventName === "referral_share_clicked") {
          frontRow.shares += count;
          totalShares += count;
          if (chSlot) chSlot.shares += count;
          totalSlot.shares += count;
        } else if (eventName === "referral_link_visited") {
          frontRow.visits += count;
          totalVisits += count;
          if (chSlot) chSlot.visits += count;
          totalSlot.visits += count;
        }
        if (!channelTotals.has(channel)) channelTotals.set(channel, totalSlot);
      }

      let totalConversions = 0;
      for (const row of conversionRows) {
        const frontId = (row.front_id ?? row.frontId) as string | null;
        const count = Number(row.c ?? 0);
        const frontRow = getFrontRow(frontId ?? null);
        frontRow.conversions += count;
        totalConversions += count;
      }

      const conversionRate = totalVisits > 0 ? totalConversions / totalVisits : 0;

      const response: ReferralReportResponse = {
        rangeFrom: from.toISOString(),
        rangeTo: to.toISOString(),
        totals: {
          shares: totalShares,
          visits: totalVisits,
          conversions: totalConversions,
          conversionRate: Number(conversionRate.toFixed(4)),
        },
        byChannel: Array.from(channelTotals.values()),
        byFront: Array.from(byFrontMap.values()).sort((a, b) => b.shares - a.shares),
      };
      res.json(response);
    } catch (err) {
      logger.error("AdminReferralReport", "GET /api/admin/reports/referral feilet", {
        error: err instanceof Error ? err.message : String(err),
      });
      res.status(500).json({ error: "internal_error" });
    }
  });
}
