// Task #2672 — Daglig sammendrag av avviste produkter på tvers av kanaler.
//
// SalgskanalerHub viser et lite rødt merke pr. kanal (Task #2468) og kanal-
// detalj sender ett varsel første gang en oppføring avvises (Task #2455),
// men det manglet en samle-rapport på tvers av alle kanaler. Denne jobben
// summerer rejected-assignments pr. tenant og kanal, og sender én daglig
// e-post med tabell pr. kanal + topp-3 årsaker. Sender ikke hvis det er
// null avviste totalt — vi spammer aldri admin med "alt er bra".
//
// Idempotens: én rad i `automation_runs` pr. (tenant, Oslo-dato). Gates til
// Oslo-time === 7 (én time etter natt-rapporten) så vi treffer vinduet
// uavhengig av når runHourlyTasks (UTC-basert) fyrer.

import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import {
  channels,
  productChannelAssignments,
  tenants,
  automationRuns,
} from "@shared/schema";
import { logger } from "../logger";

const TAG = "ChannelRejectionsDailySummary";
const ADMIN_FALLBACK_EMAIL = "andre@hefnerholdings.com";

let lastDailySummaryRunDate: string | null = null;

interface ChannelBucket {
  channelId: string;
  channelName: string;
  channelType: string;
  count: number;
  topReasons: Array<{ reason: string; count: number }>;
}

interface TenantSummary {
  tenantId: string;
  tenantName: string;
  total: number;
  byChannel: ChannelBucket[];
}

function osloDateAndHour(): { osloDate: string; osloHour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Oslo",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    osloDate: `${get("year")}-${get("month")}-${get("day")}`,
    osloHour: parseInt(get("hour"), 10),
  };
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function platformLabel(channelType: string): string {
  if (channelType === "amazon") return "Amazon";
  if (channelType === "google_shopping") return "Google Merchant Center";
  if (channelType === "meta_commerce") return "Meta Commerce";
  return channelType;
}

export async function aggregateRejectionsForTenant(tenantId: string): Promise<TenantSummary | null> {
  const rows = await db.select({
    channelId: productChannelAssignments.channelId,
    channelName: channels.name,
    channelType: channels.type,
    reason: productChannelAssignments.rejectionReason,
  })
    .from(productChannelAssignments)
    .innerJoin(channels, eq(channels.id, productChannelAssignments.channelId))
    .where(and(
      eq(channels.tenantId, tenantId),
      eq(productChannelAssignments.channelStatus, "rejected"),
    ));

  if (rows.length === 0) return null;

  const [tenantRow] = await db.select({ id: tenants.id, name: tenants.name })
    .from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenantRow) return null;

  const byChannel = new Map<string, {
    channelId: string;
    channelName: string;
    channelType: string;
    reasons: Map<string, number>;
    count: number;
  }>();

  for (const r of rows) {
    const key = r.channelId;
    let bucket = byChannel.get(key);
    if (!bucket) {
      bucket = {
        channelId: r.channelId,
        channelName: r.channelName,
        channelType: r.channelType,
        reasons: new Map(),
        count: 0,
      };
      byChannel.set(key, bucket);
    }
    bucket.count++;
    const reason = (r.reason ?? "Ukjent årsak").trim() || "Ukjent årsak";
    bucket.reasons.set(reason, (bucket.reasons.get(reason) ?? 0) + 1);
  }

  const channels_: ChannelBucket[] = Array.from(byChannel.values())
    .map((b) => ({
      channelId: b.channelId,
      channelName: b.channelName,
      channelType: b.channelType,
      count: b.count,
      topReasons: Array.from(b.reasons.entries())
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
        .slice(0, 3),
    }))
    .sort((a, b) => b.count - a.count || a.channelName.localeCompare(b.channelName));

  return {
    tenantId: tenantRow.id,
    tenantName: tenantRow.name,
    total: rows.length,
    byChannel: channels_,
  };
}

export function renderRejectionsSummaryEmail(summary: TenantSummary, baseUrl: string): { subject: string; html: string } {
  const subject = `[MatrixCORE] ${summary.total} avviste produkt-oppføringer på tvers av kanaler`;
  const channelRowsHtml = summary.byChannel.map((c) => {
    const reasonsHtml = c.topReasons.length === 0
      ? `<span style="color:#9ca3af">(ingen årsak registrert)</span>`
      : c.topReasons.map((r) => `
          <div style="font-size:12px;color:#555">
            <span style="color:#b91c1c">●</span>
            ${escapeHtml(r.reason)}
            <span style="color:#9ca3af">× ${r.count}</span>
          </div>
        `).join("");
    const link = `${baseUrl}/admin/nettbutikk/kanal/${encodeURIComponent(c.channelId)}#card-channel-rejections`;
    return `
      <tr>
        <td style="padding:10px 8px;border-bottom:1px solid #eee;vertical-align:top">
          <a href="${escapeHtml(link)}" style="color:#b91c1c;text-decoration:none;font-weight:600">
            ${escapeHtml(c.channelName)}
          </a>
          <div style="color:#6b7280;font-size:11px;margin-top:2px">${escapeHtml(platformLabel(c.channelType))}</div>
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #eee;vertical-align:top;text-align:right;font-weight:600;color:#b91c1c">
          ${c.count}
        </td>
        <td style="padding:10px 8px;border-bottom:1px solid #eee;vertical-align:top">
          ${reasonsHtml}
        </td>
      </tr>`;
  }).join("");

  const html = `
    <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:720px;margin:0 auto;color:#111">
      <h2 style="color:#b91c1c;margin-bottom:4px">Daglig sammendrag — avviste produkter</h2>
      <p style="color:#555;margin-top:0">Tenant: <strong>${escapeHtml(summary.tenantName)}</strong></p>
      <p style="color:#333">${summary.total} oppføring${summary.total === 1 ? "" : "er"} står som avvist på tvers av ${summary.byChannel.length} kanal${summary.byChannel.length === 1 ? "" : "er"}. Klikk på kanal-navnet for å gå rett til "Avviste oppføringer"-kortet.</p>
      <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:14px">
        <thead>
          <tr style="background:#f9fafb;text-align:left">
            <th style="padding:8px;border-bottom:1px solid #ddd">Kanal</th>
            <th style="padding:8px;border-bottom:1px solid #ddd;text-align:right">Avviste</th>
            <th style="padding:8px;border-bottom:1px solid #ddd">Topp-3 årsaker</th>
          </tr>
        </thead>
        <tbody>${channelRowsHtml}</tbody>
      </table>
      <p style="margin-top:24px;color:#666;font-size:12px">MatrixCORE · Salgskanaler · daglig sammendrag</p>
    </div>`;

  return { subject, html };
}

async function loadAdminEmailForTenant(tenantId: string): Promise<string> {
  // Forsøk å finne tenant-eier (users.email via tenants.owner_user_id).
  // Tabellen heter `users` i Drizzle-skjemaet (admin-brukere). Faller
  // tilbake til ADMIN_EMAIL og til slutt ADMIN_FALLBACK_EMAIL slik at
  // jobben aldri stilltiende drop'er en rapport.
  try {
    const rows = await db.execute(sql`
      SELECT u.email AS email
      FROM tenants t
      LEFT JOIN users u ON u.id = t.owner_user_id
      WHERE t.id = ${tenantId}
      LIMIT 1
    `);
    const email = (rows.rows[0] as { email: string | null } | undefined)?.email;
    if (email) return email;
  } catch (err) {
    logger.warn(TAG, "Kunne ikke slå opp tenant-eiers e-post", { tenantId, error: String(err) });
  }
  return process.env.ADMIN_EMAIL || ADMIN_FALLBACK_EMAIL;
}

export interface DailySummaryResult {
  tenants: number;
  summariesBuilt: number;
  emailsSent: number;
  emailsFailed: number;
  skipped: number;
}

export async function processChannelRejectionsDailySummary(): Promise<DailySummaryResult> {
  const result: DailySummaryResult = {
    tenants: 0, summariesBuilt: 0, emailsSent: 0, emailsFailed: 0, skipped: 0,
  };

  const { osloDate, osloHour } = osloDateAndHour();
  if (osloHour !== 7) return result;
  if (lastDailySummaryRunDate === osloDate) return result;

  try {
    const tenantRows = await db.select({ id: tenants.id, name: tenants.name })
      .from(tenants).where(eq(tenants.status, "active"));
    result.tenants = tenantRows.length;

    const baseUrl = (process.env.STOREFRONT_ADMIN_BASE_URL || process.env.PUBLIC_BASE_URL || "https://betakaroten.plus").replace(/\/+$/, "");

    for (const t of tenantRows) {
      // Idempotens: hopp over hvis vi allerede har en rad de siste 23t.
      const since = new Date(Date.now() - 23 * 60 * 60 * 1000);
      const existing = await db.select({ id: automationRuns.id })
        .from(automationRuns)
        .where(and(
          eq(automationRuns.kind, "daily_rejected_summary"),
          eq(automationRuns.referenceId, t.id),
          sql`${automationRuns.startedAt} >= ${since}`,
        ))
        .limit(1);
      if (existing.length > 0) {
        result.skipped++;
        continue;
      }

      const summary = await aggregateRejectionsForTenant(t.id);
      if (!summary || summary.total === 0) {
        // Ingen avviste — ikke send mail og ikke logg en rad. Vi vil
        // sjekke på nytt i morgen.
        continue;
      }
      result.summariesBuilt++;

      const adminEmail = await loadAdminEmailForTenant(t.id);
      const { subject, html } = renderRejectionsSummaryEmail(summary, baseUrl);

      if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
        logger.warn(TAG, "Outbound blocked, ville sendt sammendrag", {
          tenantId: t.id, to: adminEmail, total: summary.total, channels: summary.byChannel.length,
        });
        result.emailsSent++;
      } else {
        try {
          const { sendGenericEmail } = await import("../email");
          const sendResult = await sendGenericEmail({
            to: adminEmail,
            subject,
            html,
            type: "daily_rejected_summary",
            relatedEntityType: "tenant",
            relatedEntityId: t.id,
            metadata: {
              osloDate,
              total: summary.total,
              channels: summary.byChannel.length,
            },
          });
          if (sendResult.ok) {
            result.emailsSent++;
          } else {
            result.emailsFailed++;
            logger.warn(TAG, "E-post feilet", { tenantId: t.id, to: adminEmail, error: sendResult.error });
          }
        } catch (err) {
          result.emailsFailed++;
          logger.warn(TAG, "E-post kastet", { tenantId: t.id, to: adminEmail, error: String(err) });
        }
      }

      try {
        await db.insert(automationRuns).values({
          kind: "daily_rejected_summary",
          referenceId: t.id,
          status: result.emailsFailed > 0 && result.emailsSent === 0 ? "failed" : "completed",
          details: {
            osloDate,
            tenantName: t.name,
            total: summary.total,
            channels: summary.byChannel.length,
            byChannel: summary.byChannel.map((c) => ({
              channelId: c.channelId,
              channelName: c.channelName,
              count: c.count,
              topReasons: c.topReasons,
            })),
          },
        });
        await db.execute(sql`
          UPDATE automation_runs
          SET finished_at = NOW()
          WHERE kind = 'daily_rejected_summary'
            AND reference_id = ${t.id}
            AND finished_at IS NULL
        `);
      } catch (err) {
        logger.error(TAG, "Kunne ikke lagre automation_runs-rad", { tenantId: t.id, error: String(err) });
      }
    }

    lastDailySummaryRunDate = osloDate;
    logger.info(TAG, `Ferdig: ${result.summariesBuilt}/${result.tenants} tenants, ${result.emailsSent} e-post sendt, ${result.emailsFailed} feilet, ${result.skipped} hoppet over`);
  } catch (err) {
    logger.error(TAG, "Hoved-jobb feilet", { error: String(err) });
  }

  return result;
}
