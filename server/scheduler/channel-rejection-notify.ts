// Task #2455 — Send admin-varsel når Amazon eller Google avviser et
// produkt på en kanal.
//
// Adapterne (amazon/google-shopping) markerer avviste oppføringer ved å
// sette `productChannelAssignments.channelStatus='rejected'` og lagre en
// menneskelig årsak i `rejectionReason`. Denne jobben plukker opp rader
// hvor `rejectionNotifiedAt IS NULL`, sender én oppsummerende e-post pr.
// kanal til ADMIN_EMAIL via Resend, og setter `rejectionNotifiedAt`
// slik at vi ikke spammer admin med samme rejection. Når en oppføring
// rettes (Google: feed-validering passerer; Amazon: PUT går igjennom)
// nullstiller `updateAssignmentListing({ clearRejection: true })` både
// status og notified-stempelet, så et nytt avvik trigger ny e-post.

import { eq, and, isNull, desc, sql } from "drizzle-orm";
import { db } from "../db";
import {
  channels,
  productChannelAssignments,
  type Channel,
} from "@shared/schema";
import { products } from "@shared/schema/intelligence";
import { logger } from "../logger";

const TAG = "ChannelRejectionNotify";

interface PendingRejection {
  assignmentId: string;
  productName: string;
  channelSku: string | null;
  reason: string;
}

const ADMIN_FALLBACK_EMAIL = "andre@hefnerholdings.com";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function platformLabel(channelType: string): string {
  if (channelType === "amazon") return "Amazon";
  if (channelType === "google_shopping") return "Google Merchant Center";
  return channelType;
}

async function loadPendingRejectionsForChannel(channelId: string): Promise<PendingRejection[]> {
  const rows = await db.select({
    id: productChannelAssignments.id,
    reason: productChannelAssignments.rejectionReason,
    channelSku: productChannelAssignments.channelSku,
    productName: products.name,
  })
    .from(productChannelAssignments)
    .leftJoin(products, eq(products.id, productChannelAssignments.productId))
    .where(and(
      eq(productChannelAssignments.channelId, channelId),
      eq(productChannelAssignments.channelStatus, "rejected"),
      isNull(productChannelAssignments.rejectionNotifiedAt),
    ))
    .orderBy(desc(productChannelAssignments.updatedAt))
    .limit(50);
  return rows.map((r) => ({
    assignmentId: r.id,
    productName: r.productName ?? "(ukjent produkt)",
    channelSku: r.channelSku,
    reason: r.reason ?? "Ukjent årsak",
  }));
}

async function sendRejectionEmail(channel: Channel, items: PendingRejection[], adminEmail: string): Promise<boolean> {
  try {
    const { getResendClient } = await import("../email");
    const { client, fromEmail } = await getResendClient();
    const platform = platformLabel(channel.type);
    const from = fromEmail || `MatrixCORE <noreply@hefnerholdings.com>`;
    const subject = items.length === 1
      ? `[${platform}] Oppføring avvist på kanalen ${channel.name}`
      : `[${platform}] ${items.length} oppføringer avvist på kanalen ${channel.name}`;
    const rowsHtml = items.map((it) => `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #eee;font-weight:600">${escapeHtml(it.productName)}</td>
          <td style="padding:8px;border-bottom:1px solid #eee;color:#555;font-family:monospace;font-size:12px">${escapeHtml(it.channelSku ?? "—")}</td>
          <td style="padding:8px;border-bottom:1px solid #eee;color:#b91c1c">${escapeHtml(it.reason)}</td>
        </tr>`).join("");
    const html = `
      <div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:680px;margin:0 auto;color:#111">
        <h2 style="color:#b91c1c;margin-bottom:4px">${escapeHtml(platform)} avviste ${items.length} oppføring${items.length === 1 ? "" : "er"}</h2>
        <p style="color:#555;margin-top:0">Kanal: <strong>${escapeHtml(channel.name)}</strong></p>
        <p style="color:#333">Plattformen returnerte feil for produktene under ved siste sync. Rett opp i admin og kjør "Synk produkter" på nytt — varselet sendes på nytt hvis problemet ikke er løst.</p>
        <table style="width:100%;border-collapse:collapse;margin-top:12px;font-size:14px">
          <thead>
            <tr style="background:#f9fafb;text-align:left">
              <th style="padding:8px;border-bottom:1px solid #ddd">Produkt</th>
              <th style="padding:8px;border-bottom:1px solid #ddd">SKU</th>
              <th style="padding:8px;border-bottom:1px solid #ddd">Årsak</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <p style="margin-top:24px;color:#666;font-size:12px">MatrixCORE · Salgskanaler · ${escapeHtml(channel.id)}</p>
      </div>`;

    if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
      logger.warn(TAG, `Outbound blocked, ville sendt rejection-mail`, { channelId: channel.id, to: adminEmail, items: items.length });
      return true;
    }
    await client.emails.send({ from, to: adminEmail, subject, html });
    logger.info(TAG, "Rejection-mail sendt", { channelId: channel.id, channel: channel.name, items: items.length });
    return true;
  } catch (err) {
    logger.error(TAG, "Klarte ikke sende rejection-mail", { channelId: channel.id, error: String(err) });
    return false;
  }
}

export async function notifyChannelRejectionsForChannel(channel: Channel): Promise<{ notified: number; skipped: number }> {
  // Vi varsler kun for plattformer som faktisk har en avvisnings-flyt.
  if (channel.type !== "amazon" && channel.type !== "google_shopping") {
    return { notified: 0, skipped: 0 };
  }
  const pending = await loadPendingRejectionsForChannel(channel.id);
  if (pending.length === 0) return { notified: 0, skipped: 0 };

  const adminEmail = process.env.ADMIN_EMAIL || ADMIN_FALLBACK_EMAIL;
  const sent = await sendRejectionEmail(channel, pending, adminEmail);
  if (!sent) return { notified: 0, skipped: pending.length };

  const ids = pending.map((p) => p.assignmentId);
  await db.update(productChannelAssignments)
    .set({ rejectionNotifiedAt: new Date() })
    .where(and(
      eq(productChannelAssignments.channelId, channel.id),
      sql`${productChannelAssignments.id} = ANY(${ids})`,
    ));
  return { notified: pending.length, skipped: 0 };
}

export async function notifyAllPendingChannelRejections(): Promise<{ channelsChecked: number; notified: number }> {
  const rows = await db.select().from(channels)
    .where(sql`${channels.type} in ('amazon','google_shopping')`);
  let notified = 0;
  for (const ch of rows) {
    const r = await notifyChannelRejectionsForChannel(ch);
    notified += r.notified;
  }
  return { channelsChecked: rows.length, notified };
}
