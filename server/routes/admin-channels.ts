// Task #2302 — Admin-API for multi-channel salg.
// Liste/opprett/oppdater/slett kanaler, manuell sync-trigger, listing av
// sync-jobber og kanal-ordre, samt produktlisting til/fra kanal.

import type { Express, Request, Response } from "express";
import crypto from "crypto";
import { z } from "zod";
import { eq, and, desc, sql } from "drizzle-orm";
import { db } from "../db";
import {
  channels,
  channelOrders,
  channelSyncJobs,
  productChannelAssignments,
  tenants,
  CHANNEL_TYPES,
  CHANNEL_SYNC_TYPES,
} from "@shared/schema";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import { getChannelAdapter, SUPPORTED_CHANNEL_TYPES, buildGoogleShoppingFeed } from "../services/channels";
import { runChannelSync, listRecentSyncJobs } from "../scheduler/channel-sync";
import { channelConnectorId } from "../services/channels/marketplace-base";
import { setSecret, deleteSecret, deleteAllSecretsFor, listSecretsForConnector } from "../services/connectors/secret-store";
import { loadDigestSettingsViewForTenant, parseDigestSettings } from "../scheduler/channel-rejections-daily-summary";

const TAG = "AdminChannels";

function tenantOrFail(req: Request, res: Response): string | null {
  const ctx = req.tenantContext;
  if (!ctx) { res.status(403).json({ error: "Mangler tenant-kontekst" }); return null; }
  return ctx.tenantId;
}

async function listChannels(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.select().from(channels)
    .where(eq(channels.tenantId, tenantId))
    .orderBy(desc(channels.updatedAt));
  // Skjul signing-secret i listingen.
  const items = rows.map((r) => ({ ...r, feedSigningSecret: r.feedSigningSecret ? "***" : null }));
  res.json({ channels: items, supportedTypes: SUPPORTED_CHANNEL_TYPES });
}

async function createChannel(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  try {
    const schema = z.object({
      type: z.enum(CHANNEL_TYPES as unknown as [string, ...string[]]),
      name: z.string().min(1).max(120),
      frontId: z.string().nullable().optional(),
      settings: z.record(z.unknown()).optional(),
      feedSlug: z.string().regex(/^[a-z0-9-]+$/).optional(),
    });
    const parsed = schema.parse(req.body);
    const needsFeed = parsed.type === "google_shopping" || parsed.type === "meta_commerce";
    const [row] = await db.insert(channels).values({
      tenantId,
      frontId: parsed.frontId ?? null,
      type: parsed.type,
      name: parsed.name,
      settings: (parsed.settings ?? {}) as Record<string, unknown>,
      feedSlug: needsFeed ? (parsed.feedSlug ?? `${parsed.type}-${Date.now().toString(36)}`) : null,
      feedSigningSecret: needsFeed ? crypto.randomBytes(24).toString("hex") : null,
    }).returning();
    res.json({ channel: { ...row, feedSigningSecret: row.feedSigningSecret ? "***" : null } });
  } catch (err) {
    if (String(err).includes("unique")) return res.status(409).json({ error: "Navn eller feed-slug finnes allerede" });
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function updateChannel(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  try {
    const schema = z.object({
      name: z.string().min(1).optional(),
      settings: z.record(z.unknown()).optional(),
      status: z.enum(["inactive", "active", "pending_setup"]).optional(),
    });
    const parsed = schema.parse(req.body);
    const result = await db.update(channels).set({ ...parsed, updatedAt: new Date() })
      .where(and(eq(channels.id, req.params.id), eq(channels.tenantId, tenantId)))
      .returning({ id: channels.id });
    if (!result.length) return res.status(404).json({ error: "Kanal ikke funnet" });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function deleteChannel(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const result = await db.delete(channels)
    .where(and(eq(channels.id, req.params.id), eq(channels.tenantId, tenantId)))
    .returning({ id: channels.id });
  if (result.length) {
    await deleteAllSecretsFor(channelConnectorId(req.params.id));
  }
  res.json({ ok: true });
}

// Task #2327 — secrets-administrasjon pr. kanal. Verdier krypteres i
// `connector_secrets` med `connectorId = "channel:<id>"`. Klartekst
// returneres aldri etter lagring.
async function listChannelSecrets(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  const items = await listSecretsForConnector(channelConnectorId(channel.id));
  res.json({ secrets: items });
}

async function setChannelSecret(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  try {
    const schema = z.object({ key: z.string().min(1).max(64).regex(/^[a-z0-9_]+$/), value: z.string().min(1).max(8192) });
    const { key, value } = schema.parse(req.body);
    await setSecret(channelConnectorId(channel.id), key, value);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function deleteChannelSecret(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  await deleteSecret(channelConnectorId(channel.id), req.params.key);
  res.json({ ok: true });
}

async function loadChannel(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return null;
  const [row] = await db.select().from(channels)
    .where(and(eq(channels.id, req.params.id), eq(channels.tenantId, tenantId)))
    .limit(1);
  if (!row) { res.status(404).json({ error: "Kanal ikke funnet" }); return null; }
  return row;
}

async function triggerSync(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  const type = req.body?.type as string | undefined;
  if (!type || !CHANNEL_SYNC_TYPES.includes(type as typeof CHANNEL_SYNC_TYPES[number])) {
    return res.status(400).json({ error: `Ugyldig sync-type. Må være en av: ${CHANNEL_SYNC_TYPES.join(", ")}` });
  }
  const result = await runChannelSync(channel, type as typeof CHANNEL_SYNC_TYPES[number]);
  res.json(result);
}

async function testConnection(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  try {
    const adapter = getChannelAdapter(channel.type);
    const result = await adapter.testConnection(channel);
    res.json(result);
  } catch (err) {
    res.status(400).json({ ok: false, message: String(err instanceof Error ? err.message : err) });
  }
}

async function listSyncJobs(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  const jobs = await listRecentSyncJobs(channel.id, 30);
  res.json({ jobs });
}

async function listChannelOrdersForChannel(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  const rows = await db.select().from(channelOrders)
    .where(eq(channelOrders.channelId, channel.id))
    .orderBy(desc(channelOrders.receivedAt))
    .limit(100);
  res.json({ orders: rows });
}

async function listAssignments(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  const { products } = await import("@shared/schema/intelligence");
  const rows = await db.select({
    id: productChannelAssignments.id,
    productId: productChannelAssignments.productId,
    productName: products.name,
    channelSku: productChannelAssignments.channelSku,
    channelListingId: productChannelAssignments.channelListingId,
    channelStatus: productChannelAssignments.channelStatus,
    priceOverrideOre: productChannelAssignments.priceOverrideOre,
    categoryMapping: productChannelAssignments.categoryMapping,
    lastSyncedAt: productChannelAssignments.lastSyncedAt,
    lastError: productChannelAssignments.lastError,
    rejectionReason: productChannelAssignments.rejectionReason,
    rejectionNotifiedAt: productChannelAssignments.rejectionNotifiedAt,
    rejectedFirstSeenAt: productChannelAssignments.rejectedFirstSeenAt,
    updatedAt: productChannelAssignments.updatedAt,
  })
    .from(productChannelAssignments)
    .leftJoin(products, eq(products.id, productChannelAssignments.productId))
    .where(eq(productChannelAssignments.channelId, channel.id))
    .limit(500);
  res.json({ assignments: rows });
}

async function upsertAssignment(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  try {
    const schema = z.object({
      productId: z.string().min(1),
      channelSku: z.string().optional(),
      categoryMapping: z.string().optional(),
      priceOverrideOre: z.number().int().nonnegative().optional(),
      channelStatus: z.enum(["pending", "active", "paused", "rejected", "removed"]).optional(),
    });
    const parsed = schema.parse(req.body);
    const [existing] = await db.select().from(productChannelAssignments)
      .where(and(eq(productChannelAssignments.channelId, channel.id), eq(productChannelAssignments.productId, parsed.productId)))
      .limit(1);
    if (existing) {
      await db.update(productChannelAssignments).set({
        channelSku: parsed.channelSku ?? existing.channelSku,
        categoryMapping: parsed.categoryMapping ?? existing.categoryMapping,
        priceOverrideOre: parsed.priceOverrideOre ?? existing.priceOverrideOre,
        channelStatus: parsed.channelStatus ?? existing.channelStatus,
        updatedAt: new Date(),
      }).where(eq(productChannelAssignments.id, existing.id));
      return res.json({ ok: true, id: existing.id });
    }
    const [row] = await db.insert(productChannelAssignments).values({
      channelId: channel.id,
      productId: parsed.productId,
      channelSku: parsed.channelSku,
      categoryMapping: parsed.categoryMapping,
      priceOverrideOre: parsed.priceOverrideOre,
      channelStatus: parsed.channelStatus ?? "pending",
    }).returning();
    res.json({ ok: true, id: row.id });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function removeAssignment(req: Request, res: Response) {
  const channel = await loadChannel(req, res); if (!channel) return;
  await db.delete(productChannelAssignments)
    .where(and(eq(productChannelAssignments.channelId, channel.id), eq(productChannelAssignments.productId, req.params.productId)));
  res.json({ ok: true });
}

// Task #2723 — Per-tenant innstillinger for daglig sammendrag av avviste
// produkter. Lagres i `tenants.settings.dailyRejectedSummary` så vi slipper
// migrasjon. Skjema: { enabled: bool, recipients: string[], hourOslo: 0-23 }.
async function getDigestSettings(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const settings = await loadDigestSettingsViewForTenant(tenantId);
  res.json({ settings });
}

async function updateDigestSettings(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  try {
    const schema = z.object({
      enabled: z.boolean(),
      recipients: z.array(z.string().email()).max(20),
      hourOslo: z.number().int().min(0).max(23),
    });
    const parsed = schema.parse(req.body);
    const normalized = parseDigestSettings(parsed);
    const [row] = await db.select({ settings: tenants.settings })
      .from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    const current = (row?.settings ?? {}) as Record<string, unknown>;
    const next = {
      ...current,
      dailyRejectedSummary: {
        enabled: normalized.enabled ?? parsed.enabled,
        recipients: normalized.recipients ?? [],
        hourOslo: normalized.hourOslo ?? parsed.hourOslo,
      },
    };
    await db.update(tenants).set({ settings: next, updatedAt: new Date() })
      .where(eq(tenants.id, tenantId));
    const settings = await loadDigestSettingsViewForTenant(tenantId);
    res.json({ settings });
  } catch (err) {
    res.status(400).json({ error: String(err instanceof Error ? err.message : err) });
  }
}

async function summary(req: Request, res: Response) {
  const tenantId = tenantOrFail(req, res); if (!tenantId) return;
  const rows = await db.select({
    type: channels.type,
    status: channels.status,
    count: sql<number>`count(*)::int`,
  }).from(channels)
    .where(eq(channels.tenantId, tenantId))
    .groupBy(channels.type, channels.status);
  // Task #2468 — antall avviste oppføringer pr. kanal slik at
  // SalgskanalerHub kan vise et lite rødt merke pr. rad uten å åpne
  // hver kanal-detalj.
  // Task #2735 — Returnerer også `rejectedNewByChannel` med antall avviste
  // oppføringer der `rejected_first_seen_at` er innen siste 24t. Da kan
  // SalgskanalerHub vise et lite "+N" på rad-merket og admin ser samme
  // skille som i den daglige e-posten fra task #2724.
  const rejectedRows = await db.select({
    channelId: productChannelAssignments.channelId,
    count: sql<number>`count(*)::int`,
    newCount: sql<number>`count(*) filter (where ${productChannelAssignments.rejectedFirstSeenAt} >= now() - interval '24 hours')::int`,
  })
    .from(productChannelAssignments)
    .innerJoin(channels, eq(channels.id, productChannelAssignments.channelId))
    .where(and(
      eq(channels.tenantId, tenantId),
      eq(productChannelAssignments.channelStatus, "rejected"),
    ))
    .groupBy(productChannelAssignments.channelId);
  const rejectedByChannel: Record<string, number> = {};
  const rejectedNewByChannel: Record<string, number> = {};
  for (const r of rejectedRows) {
    if (r.channelId) {
      rejectedByChannel[r.channelId] = r.count;
      if (r.newCount > 0) rejectedNewByChannel[r.channelId] = r.newCount;
    }
  }
  res.json({ summary: rows, rejectedByChannel, rejectedNewByChannel });
}

// Public signed feed: /feeds/channels/:slug.xml?d=YYYY-MM-DD&sig=...
function signFeedRequest(secret: string, slug: string, dateIso: string): string {
  return crypto.createHmac("sha256", secret).update(`${slug}|${dateIso}`).digest("hex").slice(0, 32);
}

async function publicFeedXml(req: Request, res: Response) {
  try {
    const { slug } = req.params;
    const date = String(req.query.d ?? "");
    const sig = String(req.query.sig ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !sig) {
      return res.status(400).type("text/plain").send("Ugyldig forespørsel");
    }
    const [channel] = await db.select().from(channels).where(eq(channels.feedSlug, slug)).limit(1);
    if (!channel || !channel.feedSigningSecret) {
      return res.status(404).type("text/plain").send("Feed ikke funnet");
    }
    const expected = signFeedRequest(channel.feedSigningSecret, slug, date);
    if (sig !== expected) {
      return res.status(403).type("text/plain").send("Ugyldig signatur");
    }
    if (channel.type !== "google_shopping") {
      return res.status(400).type("text/plain").send("Feed-type ikke støttet for denne kanalen");
    }
    const { xml } = await buildGoogleShoppingFeed(channel);
    res.type("application/xml").send(xml);
  } catch (err) {
    logger.error(TAG, "publicFeed failed", { err: String(err) });
    res.status(500).type("text/plain").send("Intern feil");
  }
}

async function publicGoogleShoppingFeedByTenant(req: Request, res: Response) {
  try {
    const { tenantSlug } = req.params;
    const [tenant] = await db.select({ id: tenants.id })
      .from(tenants).where(eq(tenants.slug, tenantSlug)).limit(1);
    if (!tenant) {
      return res.status(404).type("text/plain").send("Tenant ikke funnet");
    }
    const [channel] = await db.select().from(channels)
      .where(and(
        eq(channels.tenantId, tenant.id),
        eq(channels.type, "google_shopping"),
      ))
      .orderBy(desc(channels.updatedAt))
      .limit(1);
    if (!channel) {
      return res.status(404).type("text/plain").send("Ingen Google Shopping-kanal konfigurert for tenant");
    }
    const { xml } = await buildGoogleShoppingFeed(channel);
    res.set("Cache-Control", "public, max-age=600");
    res.type("application/xml").send(xml);
  } catch (err) {
    logger.error(TAG, "publicGoogleShoppingFeedByTenant failed", { err: String(err) });
    res.status(500).type("text/plain").send("Intern feil");
  }
}

export function registerAdminChannelRoutes(app: Express) {
  app.get("/api/admin/channels", requireAdmin, listChannels);
  app.get("/api/admin/channels/summary", requireAdmin, summary);
  app.get("/api/admin/channels/digest-settings", requireAdmin, getDigestSettings);
  app.put("/api/admin/channels/digest-settings", requireAdmin, updateDigestSettings);
  app.post("/api/admin/channels", requireAdmin, createChannel);
  app.patch("/api/admin/channels/:id", requireAdmin, updateChannel);
  app.delete("/api/admin/channels/:id", requireAdmin, deleteChannel);
  app.post("/api/admin/channels/:id/sync", requireAdmin, triggerSync);
  app.post("/api/admin/channels/:id/test", requireAdmin, testConnection);
  app.get("/api/admin/channels/:id/jobs", requireAdmin, listSyncJobs);
  app.get("/api/admin/channels/:id/orders", requireAdmin, listChannelOrdersForChannel);
  app.get("/api/admin/channels/:id/assignments", requireAdmin, listAssignments);
  app.post("/api/admin/channels/:id/assignments", requireAdmin, upsertAssignment);
  app.delete("/api/admin/channels/:id/assignments/:productId", requireAdmin, removeAssignment);

  // Task #2327 — secrets pr. kanal (kryptert via SecretStore).
  app.get("/api/admin/channels/:id/secrets", requireAdmin, listChannelSecrets);
  app.post("/api/admin/channels/:id/secrets", requireAdmin, setChannelSecret);
  app.delete("/api/admin/channels/:id/secrets/:key", requireAdmin, deleteChannelSecret);

  // Public signed feed endpoint (Google Merchant Center).
  app.get("/feeds/channels/:slug.xml", publicFeedXml);

  // Task #2443 — alias-rute som matcher acceptance-spec
  // (`/feeds/google-shopping/<tenant_slug>.xml`). Slår opp tenant via
  // slug, finner første aktive `google_shopping`-kanal for tenanten og
  // bygger feed-en direkte uten signering. Caches 10 min via
  // Cache-Control så Google Merchant ikke hammer endepunktet.
  app.get("/feeds/google-shopping/:tenantSlug.xml", publicGoogleShoppingFeedByTenant);

  logger.info(TAG, "Channel routes registered");
}

export { signFeedRequest };
