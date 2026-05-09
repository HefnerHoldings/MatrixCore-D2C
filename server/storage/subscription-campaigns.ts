// Storage layer for subscription campaigns (task #194). A campaign binds a
// landing page (or UTM campaign / explicit slug) to a subscription plan +
// optional starting phase, plus the display copy used on the landing page
// and in the order confirmation. The resolver in
// `server/services/subscription-campaign-resolver.ts` is the only consumer
// of `bestMatchForRequest`; everything else here is admin CRUD.

import { db } from "../db";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  subscriptionCampaigns,
  subscriptionCampaignPages,
  campaignLandingBlocks,
  subscriptions,
  orders,
  type SubscriptionCampaign,
  type InsertSubscriptionCampaign,
  type UpdateSubscriptionCampaign,
  type SubscriptionCampaignPage,
  type CampaignLandingBlock,
  CAMPAIGN_LANDING_BLOCK_KINDS,
  type CampaignLandingBlockKind,
} from "@shared/schema";
import { ensureCampaignLandingBlocksTable } from "../services/landing-blocks-ensure";

// ----- Path helpers -----

/** Normalize a request path so we can compare apples to apples. */
export function normalizePagePath(input: string | null | undefined): string | null {
  if (!input) return null;
  let p = String(input).trim();
  if (!p) return null;
  // Strip protocol/host if a full URL was passed.
  try {
    if (p.includes("://")) {
      const u = new URL(p);
      p = u.pathname;
    }
  } catch {
    // ignore — we'll treat the raw value as a path below
  }
  // Strip query/hash.
  const q = p.indexOf("?");
  if (q >= 0) p = p.slice(0, q);
  const h = p.indexOf("#");
  if (h >= 0) p = p.slice(0, h);
  if (!p.startsWith("/")) p = "/" + p;
  // Collapse trailing slash (but keep "/").
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  return p.toLowerCase();
}

// ----- Campaigns CRUD -----

export async function listSubscriptionCampaigns(): Promise<SubscriptionCampaign[]> {
  return db.select().from(subscriptionCampaigns).orderBy(desc(subscriptionCampaigns.createdAt));
}

export async function getSubscriptionCampaign(id: string): Promise<SubscriptionCampaign | undefined> {
  const [row] = await db.select().from(subscriptionCampaigns).where(eq(subscriptionCampaigns.id, id));
  return row;
}

export async function getSubscriptionCampaignBySlug(slug: string): Promise<SubscriptionCampaign | undefined> {
  const [row] = await db.select().from(subscriptionCampaigns).where(eq(subscriptionCampaigns.slug, slug));
  return row;
}

export async function createSubscriptionCampaign(data: InsertSubscriptionCampaign): Promise<SubscriptionCampaign> {
  const [created] = await db.insert(subscriptionCampaigns).values(data).returning();
  return created;
}

export async function updateSubscriptionCampaignRow(id: string, data: UpdateSubscriptionCampaign): Promise<SubscriptionCampaign | undefined> {
  const [updated] = await db.update(subscriptionCampaigns)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(subscriptionCampaigns.id, id))
    .returning();
  return updated;
}

export async function deleteSubscriptionCampaign(id: string): Promise<boolean> {
  const result = await db.delete(subscriptionCampaigns).where(eq(subscriptionCampaigns.id, id)).returning({ id: subscriptionCampaigns.id });
  return result.length > 0;
}

// ----- Page bindings -----

export async function listCampaignPages(campaignId: string): Promise<SubscriptionCampaignPage[]> {
  return db.select().from(subscriptionCampaignPages)
    .where(eq(subscriptionCampaignPages.campaignId, campaignId))
    .orderBy(asc(subscriptionCampaignPages.createdAt));
}

/**
 * Replace the page-bindings for a campaign.
 *
 * The DB no longer enforces a unique-per-path constraint (so an inactive
 * campaign and a scheduled replacement can both reference the same path),
 * but only ONE *active* campaign may own a given path at any time. We
 * enforce that invariant here by checking other active campaigns inside
 * the transaction; any conflict raises and rolls everything back.
 */
export async function replaceCampaignPages(campaignId: string, paths: string[]): Promise<SubscriptionCampaignPage[]> {
  const normalized = Array.from(new Set(
    paths.map(normalizePagePath).filter((p): p is string => Boolean(p))
  ));
  return db.transaction(async (tx) => {
    if (normalized.length > 0) {
      // Look up the requesting campaign's status — only "active" campaigns
      // need to claim exclusive ownership of a path.
      const [self] = await tx.select({ status: subscriptionCampaigns.status })
        .from(subscriptionCampaigns)
        .where(eq(subscriptionCampaigns.id, campaignId))
        .limit(1);
      if (self?.status === "active") {
        const conflicts = await tx
          .select({
            path: subscriptionCampaignPages.pagePath,
            otherCampaignId: subscriptionCampaigns.id,
            otherCampaignName: subscriptionCampaigns.name,
          })
          .from(subscriptionCampaignPages)
          .innerJoin(subscriptionCampaigns, eq(subscriptionCampaigns.id, subscriptionCampaignPages.campaignId))
          .where(and(
            sql`${subscriptionCampaignPages.pagePath} = ANY(${normalized})`,
            eq(subscriptionCampaigns.status, "active"),
            sql`${subscriptionCampaigns.id} <> ${campaignId}`,
          ));
        if (conflicts.length > 0) {
          const first = conflicts[0];
          throw new Error(
            `Landingsside ${first.path} er allerede knyttet til en aktiv kampanje (${first.otherCampaignName}). Sett den andre kampanjen til inaktiv eller scheduled før du legger den til her.`
          );
        }
      }
    }
    await tx.delete(subscriptionCampaignPages).where(eq(subscriptionCampaignPages.campaignId, campaignId));
    if (normalized.length === 0) return [];
    return tx.insert(subscriptionCampaignPages).values(
      normalized.map((p, i) => ({ campaignId, pagePath: p, isDefault: i === 0 }))
    ).returning();
  });
}

// ----- Landing-side-blokker (task #623) -----

/**
 * Hent alle blokker for en kampanje, sortert på `position` (lavest først)
 * og deretter `createdAt` for stabil rekkefølge når posisjoner kolliderer.
 */
export async function listCampaignLandingBlocks(campaignId: string): Promise<CampaignLandingBlock[]> {
  await ensureCampaignLandingBlocksTable();
  return db.select().from(campaignLandingBlocks)
    .where(eq(campaignLandingBlocks.campaignId, campaignId))
    .orderBy(asc(campaignLandingBlocks.position), asc(campaignLandingBlocks.createdAt));
}

export interface ReplaceLandingBlockInput {
  kind: string;
  position?: number;
  props?: Record<string, unknown> | null;
  styling?: Record<string, unknown> | null;
  // Task #1119 — Per-segment overstyring (returning/subscriber).
  propsBySegment?: {
    returning?: Record<string, unknown> | null;
    subscriber?: Record<string, unknown> | null;
  } | null;
}

function isAllowedKind(kind: string): kind is CampaignLandingBlockKind {
  return (CAMPAIGN_LANDING_BLOCK_KINDS as readonly string[]).includes(kind);
}

/**
 * Erstatter alle blokker for en kampanje atomisk. Kjører validering
 * på `kind` slik at en lekk admin-payload ikke kan smugle inn en
 * blokk-type storefront ikke kjenner. Posisjon settes implisitt etter
 * input-rekkefølgen hvis ikke eksplisitt angitt.
 */
export async function replaceCampaignLandingBlocks(
  campaignId: string,
  blocks: ReplaceLandingBlockInput[],
): Promise<CampaignLandingBlock[]> {
  await ensureCampaignLandingBlocksTable();
  for (const b of blocks) {
    if (!isAllowedKind(b.kind)) {
      throw new Error(`Ukjent blokk-type: "${b.kind}". Tillatte typer: ${CAMPAIGN_LANDING_BLOCK_KINDS.join(", ")}`);
    }
  }
  return db.transaction(async (tx) => {
    await tx.delete(campaignLandingBlocks).where(eq(campaignLandingBlocks.campaignId, campaignId));
    if (blocks.length === 0) return [];
    const rows = blocks.map((b, i) => ({
      campaignId,
      kind: b.kind,
      position: typeof b.position === "number" ? b.position : i,
      props: (b.props ?? {}) as Record<string, unknown>,
      styling: (b.styling ?? null) as Record<string, unknown> | null,
      propsBySegment: b.propsBySegment ?? null,
    }));
    return tx.insert(campaignLandingBlocks).values(rows).returning();
  });
}

// ----- Resolver lookups -----

/** Look up the campaign attached to an explicit landing path. */
export async function findCampaignByPath(path: string): Promise<SubscriptionCampaign | undefined> {
  const normalized = normalizePagePath(path);
  if (!normalized) return undefined;
  const [row] = await db
    .select({ campaign: subscriptionCampaigns })
    .from(subscriptionCampaignPages)
    .innerJoin(subscriptionCampaigns, eq(subscriptionCampaigns.id, subscriptionCampaignPages.campaignId))
    .where(and(
      eq(subscriptionCampaignPages.pagePath, normalized),
      eq(subscriptionCampaigns.status, "active"),
    ))
    .orderBy(desc(subscriptionCampaigns.priority))
    .limit(1);
  return row?.campaign;
}

/** Look up an active campaign by an explicit utm_campaign value. */
export async function findCampaignByUtm(utmCampaign: string): Promise<SubscriptionCampaign | undefined> {
  const trimmed = utmCampaign.trim();
  if (!trimmed) return undefined;
  const [row] = await db.select().from(subscriptionCampaigns)
    .where(and(
      eq(subscriptionCampaigns.utmCampaign, trimmed),
      eq(subscriptionCampaigns.status, "active"),
    ))
    .orderBy(desc(subscriptionCampaigns.priority))
    .limit(1);
  return row;
}

/**
 * Task #1869 — A/B-split. Returnerer ALLE aktive kampanjer for en path
 * sortert etter `priority` DESC. Resolveren plukker høyest priority,
 * og dersom flere deler topp-priority gjør den vektet random på
 * `weight` med deterministisk hash på visitor-id.
 */
export async function findActiveCampaignsByPath(path: string): Promise<SubscriptionCampaign[]> {
  const normalized = normalizePagePath(path);
  if (!normalized) return [];
  const rows = await db
    .select({ campaign: subscriptionCampaigns })
    .from(subscriptionCampaignPages)
    .innerJoin(subscriptionCampaigns, eq(subscriptionCampaigns.id, subscriptionCampaignPages.campaignId))
    .where(and(
      eq(subscriptionCampaignPages.pagePath, normalized),
      eq(subscriptionCampaigns.status, "active"),
    ))
    .orderBy(desc(subscriptionCampaigns.priority));
  return rows.map((r) => r.campaign);
}

export async function findActiveCampaignsByUtm(utmCampaign: string): Promise<SubscriptionCampaign[]> {
  const trimmed = utmCampaign.trim();
  if (!trimmed) return [];
  return db.select().from(subscriptionCampaigns)
    .where(and(
      eq(subscriptionCampaigns.utmCampaign, trimmed),
      eq(subscriptionCampaigns.status, "active"),
    ))
    .orderBy(desc(subscriptionCampaigns.priority));
}

// ----- Stats -----

export interface SubscriptionCampaignStats {
  campaignId: string;
  totalSubscriptions: number;
  activeSubscriptions: number;
  cancelledSubscriptions: number;
  pausedSubscriptions: number;
  firstOrderRevenue: number;
  renewalRevenue: number;
  firstOrderCount: number;
  renewalOrderCount: number;
  mrr: number;
}

export async function getCampaignStats(campaignId: string): Promise<SubscriptionCampaignStats> {
  const [subRow] = await db.select({
    total: sql<number>`count(*)::int`,
    active: sql<number>`count(*) filter (where ${subscriptions.status} = 'active')::int`,
    cancelled: sql<number>`count(*) filter (where ${subscriptions.status} = 'cancelled')::int`,
    paused: sql<number>`count(*) filter (where ${subscriptions.status} = 'paused')::int`,
    mrr: sql<number>`coalesce(sum(${subscriptions.recurringAmount}) filter (where ${subscriptions.status} = 'active'), 0)::int`,
  }).from(subscriptions).where(eq(subscriptions.subscriptionCampaignId, campaignId));

  const [orderRow] = await db.select({
    firstOrderRevenue: sql<number>`coalesce(sum(${orders.orderValue}) filter (where ${orders.sourceKind} = 'new'), 0)::int`,
    renewalRevenue: sql<number>`coalesce(sum(${orders.orderValue}) filter (where ${orders.sourceKind} = 'renewal'), 0)::int`,
    firstOrderCount: sql<number>`count(*) filter (where ${orders.sourceKind} = 'new')::int`,
    renewalOrderCount: sql<number>`count(*) filter (where ${orders.sourceKind} = 'renewal')::int`,
  }).from(orders).where(eq(orders.subscriptionCampaignId, campaignId));

  return {
    campaignId,
    totalSubscriptions: Number(subRow?.total ?? 0),
    activeSubscriptions: Number(subRow?.active ?? 0),
    cancelledSubscriptions: Number(subRow?.cancelled ?? 0),
    pausedSubscriptions: Number(subRow?.paused ?? 0),
    mrr: Number(subRow?.mrr ?? 0),
    firstOrderRevenue: Number(orderRow?.firstOrderRevenue ?? 0),
    renewalRevenue: Number(orderRow?.renewalRevenue ?? 0),
    firstOrderCount: Number(orderRow?.firstOrderCount ?? 0),
    renewalOrderCount: Number(orderRow?.renewalOrderCount ?? 0),
  };
}

/** Bulk variant used by the admin list and Kampanje-Hub aggregator. */
export async function getStatsForCampaigns(campaignIds: string[]): Promise<Record<string, SubscriptionCampaignStats>> {
  const out: Record<string, SubscriptionCampaignStats> = {};
  if (campaignIds.length === 0) return out;
  // Run sequentially-but-quickly; this list is admin-only and small (<<100).
  await Promise.all(campaignIds.map(async (id) => {
    out[id] = await getCampaignStats(id);
  }));
  return out;
}
