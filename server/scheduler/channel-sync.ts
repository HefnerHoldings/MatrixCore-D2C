// Task #2302 — Periodisk multi-channel-sync.
//
// Kjøres fra `runQuickTasks` (5-min cadence) for inventar/ordre, og fra
// `runHourlyTasks` for produkter/priser/feed-rebuild. Idempotent: en
// allerede-pågående jobb (status="running" startet < 4 min siden) hoppes
// over for samme kanal/type.

import { eq, and, desc, gt, sql } from "drizzle-orm";
import { db } from "../db";
import { channels, channelSyncJobs, type Channel, type ChannelSyncType } from "@shared/schema";
import { getChannelAdapter, ChannelAdapterError } from "../services/channels";
import { notifyChannelRejectionsForChannel, notifyAllPendingChannelRejections } from "./channel-rejection-notify";
import { logger } from "../logger";

const TAG = "ChannelSync";

export interface ChannelSyncResult {
  attempted: number;
  succeeded: number;
  failed: number;
  skipped: number;
}

async function isAlreadyRunning(channelId: string, type: ChannelSyncType): Promise<boolean> {
  const recent = new Date(Date.now() - 4 * 60 * 1000);
  const [row] = await db.select({ id: channelSyncJobs.id })
    .from(channelSyncJobs)
    .where(and(
      eq(channelSyncJobs.channelId, channelId),
      eq(channelSyncJobs.type, type),
      eq(channelSyncJobs.status, "running"),
      gt(channelSyncJobs.startedAt, recent),
    ))
    .limit(1);
  return Boolean(row);
}

export async function runChannelSync(channel: Channel, type: ChannelSyncType): Promise<{ ok: boolean; jobId: string; message?: string }> {
  if (await isAlreadyRunning(channel.id, type)) {
    return { ok: false, jobId: "", message: "Allerede en kjørende jobb for denne kanalen/typen." };
  }
  const [job] = await db.insert(channelSyncJobs).values({
    channelId: channel.id,
    type,
    status: "running",
  }).returning();

  try {
    const adapter = getChannelAdapter(channel.type);
    let processed = 0;
    let failed = 0;
    let message = "";
    if (type === "products") {
      const r = await adapter.syncProducts(channel);
      processed = r.itemsProcessed; failed = r.itemsFailed; message = r.message ?? "";
    } else if (type === "inventory") {
      const r = await adapter.syncInventory(channel);
      processed = r.itemsProcessed; failed = r.itemsFailed; message = r.message ?? "";
    } else if (type === "prices") {
      const r = await adapter.syncPrices(channel);
      processed = r.itemsProcessed; failed = r.itemsFailed; message = r.message ?? "";
    } else if (type === "orders") {
      const r = await adapter.pullOrders(channel);
      processed = r.ordersReceived; failed = r.ordersFailed; message = r.message ?? "";
    } else if (type === "feed_rebuild") {
      const r = await adapter.syncProducts(channel);
      processed = r.itemsProcessed; failed = r.itemsFailed; message = r.message ?? "";
    }

    await db.update(channelSyncJobs).set({
      status: failed > 0 && processed === 0 ? "failed" : "completed",
      itemsProcessed: processed,
      itemsFailed: failed,
      message,
      finishedAt: new Date(),
    }).where(eq(channelSyncJobs.id, job.id));

    await db.update(channels).set({
      lastSyncAt: new Date(),
      lastSyncError: null,
      status: channel.status === "pending_setup" ? "pending_setup" : "active",
      updatedAt: new Date(),
    }).where(eq(channels.id, channel.id));

    // Task #2455 — Etter en sync som potensielt har endret rejection-
    // status, sjekk om det er nye avviste oppføringer som mangler varsel.
    if (type === "products" || type === "feed_rebuild") {
      try {
        await notifyChannelRejectionsForChannel(channel);
      } catch (err) {
        logger.warn(TAG, "Klarte ikke sende rejection-notify etter sync", { channelId: channel.id, error: String(err) });
      }
    }

    return { ok: true, jobId: job.id, message };
  } catch (err) {
    const errMsg = err instanceof ChannelAdapterError ? err.userMessage : (err instanceof Error ? err.message : String(err));
    await db.update(channelSyncJobs).set({
      status: "failed",
      message: errMsg.slice(0, 1000),
      errors: { error: errMsg } as unknown as Record<string, unknown>,
      finishedAt: new Date(),
    }).where(eq(channelSyncJobs.id, job.id));
    await db.update(channels).set({
      lastSyncError: errMsg.slice(0, 500),
      status: err instanceof ChannelAdapterError && err.code === "missing_config" ? "pending_setup" : "error",
      updatedAt: new Date(),
    }).where(eq(channels.id, channel.id));
    return { ok: false, jobId: job.id, message: errMsg };
  }
}

async function processSyncForType(type: ChannelSyncType): Promise<ChannelSyncResult> {
  const allChannels = await db.select().from(channels)
    .where(sql`${channels.status} != 'disabled'`);
  let succeeded = 0; let failed = 0; let skipped = 0;
  for (const ch of allChannels) {
    if (ch.status === "pending_setup") { skipped++; continue; }
    const r = await runChannelSync(ch, type);
    if (r.ok) succeeded++; else failed++;
  }
  return { attempted: allChannels.length, succeeded, failed, skipped };
}

/** Kjøres fra runQuickTasks (5-min cadence). Lager + ordre-pull. */
export async function processChannelQuickSync(): Promise<{ inventory: ChannelSyncResult; orders: ChannelSyncResult }> {
  try {
    const inventory = await processSyncForType("inventory");
    const orders = await processSyncForType("orders");
    logger.info(TAG, "Quick sync done", { inventory, orders });
    return { inventory, orders };
  } catch (err) {
    logger.error(TAG, "Quick sync failed", { error: String(err) });
    return { inventory: { attempted: 0, succeeded: 0, failed: 0, skipped: 0 }, orders: { attempted: 0, succeeded: 0, failed: 0, skipped: 0 } };
  }
}

/** Kjøres fra runHourlyTasks. Produkter/priser/feed. */
export async function processChannelHourlySync(): Promise<{ products: ChannelSyncResult; prices: ChannelSyncResult }> {
  try {
    const products = await processSyncForType("products");
    const prices = await processSyncForType("prices");
    // Task #2455 — Catch-all i tilfelle en rejection ble lagret uten at
    // syncen som kjørte trigget per-kanal-notify (f.eks. en historisk
    // rad lagt til via API uten ny sync).
    try {
      const r = await notifyAllPendingChannelRejections();
      if (r.notified > 0) logger.info(TAG, "Sendte rejection-varsler", r);
    } catch (err) {
      logger.warn(TAG, "notifyAllPendingChannelRejections feilet", { error: String(err) });
    }
    logger.info(TAG, "Hourly sync done", { products, prices });
    return { products, prices };
  } catch (err) {
    logger.error(TAG, "Hourly sync failed", { error: String(err) });
    return { products: { attempted: 0, succeeded: 0, failed: 0, skipped: 0 }, prices: { attempted: 0, succeeded: 0, failed: 0, skipped: 0 } };
  }
}

export async function listRecentSyncJobs(channelId: string, limit = 20) {
  return db.select().from(channelSyncJobs)
    .where(eq(channelSyncJobs.channelId, channelId))
    .orderBy(desc(channelSyncJobs.startedAt))
    .limit(limit);
}
