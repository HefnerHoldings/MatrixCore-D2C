import { storage } from "../storage";
import { db } from "../db";
import { adCreativeVariants, adLevelPerformance, funnelEvents, orders } from "@shared/schema";
import { eq, and, gte, lte, sql, count, isNotNull, desc } from "drizzle-orm";
import crypto from "crypto";
import type { AdVariantPerformanceData } from "../anthropic";

export function generateUtmContent(variantId: string): string {
  const shortHash = crypto.randomBytes(3).toString("hex");
  return `rt-v${variantId.substring(0, 8)}-${shortHash}`;
}

export function buildUtmUrl(baseUrl: string, platform: string, utmId: string, utmContent: string, campaignName: string): string {
  const url = new URL(baseUrl.startsWith("http") ? baseUrl : `https://${baseUrl}`);
  const slug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
  switch (platform) {
    case "vg":
      url.searchParams.set("utm_source", "vg");
      url.searchParams.set("utm_medium", "native");
      url.searchParams.set("utm_campaign", slug);
      url.searchParams.set("utm_id", utmId);
      url.searchParams.set("utm_content", utmContent);
      break;
    case "facebook":
      url.searchParams.set("utm_source", "facebook");
      url.searchParams.set("utm_medium", "paid_social");
      url.searchParams.set("utm_campaign", slug);
      url.searchParams.set("utm_id", utmId);
      url.searchParams.set("utm_content", utmContent);
      break;
    case "google":
      url.searchParams.set("utm_source", "google");
      url.searchParams.set("utm_medium", "cpc");
      url.searchParams.set("utm_campaign", slug);
      url.searchParams.set("utm_id", utmId);
      url.searchParams.set("utm_content", utmContent);
      break;
    case "tiktok":
      url.searchParams.set("utm_source", "tiktok");
      url.searchParams.set("utm_medium", "paid_social");
      url.searchParams.set("utm_campaign", slug);
      url.searchParams.set("utm_id", utmId);
      url.searchParams.set("utm_content", utmContent);
      break;
    default:
      url.searchParams.set("utm_source", platform || "custom");
      url.searchParams.set("utm_medium", "paid");
      url.searchParams.set("utm_campaign", slug);
      url.searchParams.set("utm_id", utmId);
      url.searchParams.set("utm_content", utmContent);
  }
  return url.toString();
}

export function computeAlerts(
  variants: Array<{ id: string; variantLabel: string; headline: string | null; status: string; spend: number | null; conversions: number | null; roas: string | null; ctr: string | null; impressions: number | null; campaignId: string }>,
  campaigns: Array<{ id: string; name: string; status: string; budget: number | null; totalSpend: number | null }>
) {
  const alerts: Array<{ type: string; severity: "warning" | "danger" | "info"; message: string; variantId?: string; campaignId?: string }> = [];

  const SPEND_THRESHOLD = 500;
  const ROAS_THRESHOLD = 1.0;
  const CTR_THRESHOLD = 0.5;

  for (const v of variants) {
    if (v.status !== "active" && v.status !== "scaling") continue;

    if ((v.spend || 0) > SPEND_THRESHOLD && (v.conversions || 0) === 0) {
      alerts.push({
        type: "spend_no_conversion",
        severity: "danger",
        message: `Variant ${v.variantLabel} («${v.headline || "Uten tittel"}») har brukt ${v.spend} kr uten konverteringer.`,
        variantId: v.id,
        campaignId: v.campaignId,
      });
    }

    const roas = parseFloat(v.roas || "0");
    if ((v.spend || 0) > 200 && roas > 0 && roas < ROAS_THRESHOLD) {
      alerts.push({
        type: "low_roas",
        severity: "warning",
        message: `Variant ${v.variantLabel} har ROAS ${roas.toFixed(1)}x — under terskel (${ROAS_THRESHOLD}x).`,
        variantId: v.id,
        campaignId: v.campaignId,
      });
    }

    const ctr = parseFloat(v.ctr || "0");
    if ((v.impressions || 0) > 1000 && ctr < CTR_THRESHOLD) {
      alerts.push({
        type: "low_ctr",
        severity: "warning",
        message: `Variant ${v.variantLabel} har CTR ${ctr.toFixed(2)}% — under terskel (${CTR_THRESHOLD}%).`,
        variantId: v.id,
        campaignId: v.campaignId,
      });
    }
  }

  for (const c of campaigns) {
    if (c.status !== "active" && c.status !== "running") continue;
    if (c.budget && (c.totalSpend || 0) > c.budget * 0.9) {
      alerts.push({
        type: "budget_near_limit",
        severity: "info",
        message: `Kampanje «${c.name}» har brukt ${c.totalSpend} av ${c.budget} kr budsjett (${Math.round(((c.totalSpend || 0) / c.budget) * 100)}%).`,
        campaignId: c.id,
      });
    }
  }

  return alerts;
}

export async function computeFunnelStats(fromDate: Date | null, toDate: Date | null) {
  const campaigns = await storage.getAdCampaigns();

  const funnelRows = await db.select({
    utmCampaign: funnelEvents.utmCampaign,
    step: funnelEvents.step,
    cnt: count(),
  })
    .from(funnelEvents)
    .where(and(
      isNotNull(funnelEvents.utmCampaign),
      fromDate ? gte(funnelEvents.createdAt, fromDate) : undefined,
      toDate ? lte(funnelEvents.createdAt, toDate) : undefined,
    ))
    .groupBy(funnelEvents.utmCampaign, funnelEvents.step);

  const orderRows = await db.select({
    utmCampaign: orders.utmCampaign,
    total: sql<number>`coalesce(sum(${orders.orderValue}::numeric), 0)`.mapWith(Number),
    cnt: count(),
  })
    .from(orders)
    .where(and(
      isNotNull(orders.utmCampaign),
      fromDate ? gte(orders.createdAt, fromDate) : undefined,
      toDate ? lte(orders.createdAt, toDate) : undefined,
    ))
    .groupBy(orders.utmCampaign);

  return campaigns.map(c => {
    const slug = c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
    const rows = funnelRows.filter(r => r.utmCampaign === slug);
    const ord = orderRows.find(r => r.utmCampaign === slug);
    const gc = (step: string) => Number(rows.find(r => r.step === step)?.cnt || 0);
    return {
      campaignId: c.id,
      slug,
      landing: gc("landing"),
      productView: gc("product_view"),
      checkoutStart: gc("checkout_start"),
      formPhoneEntered: gc("form_phone_entered"),
      formSubmitted: gc("form_submitted"),
      checkoutComplete: gc("checkout_complete"),
      ordersRevenue: ord ? ord.total : 0,
      ordersCount: ord ? Number(ord.cnt) : 0,
    };
  });
}

export async function buildKnowledgeBaseContext(): Promise<string> {
  const knowledgeBase = await storage.getAdKnowledgeBase();
  let knowledgeBaseContext = "";
  if (knowledgeBase.topVariants.length > 0) {
    knowledgeBaseContext = `Totalt ${knowledgeBase.totalVariants} varianter testet. Snitt CPA: ${knowledgeBase.avgCpa} kr. Snitt ROAS: ${knowledgeBase.avgRoas}x.\n`;
    knowledgeBaseContext += "Topp-varianter:\n";
    knowledgeBase.topVariants.slice(0, 5).forEach((v) => {
      knowledgeBaseContext += `- "${v.headline}" (${v.conversions} konverteringer, CPA ${v.cpa || 0} kr)\n`;
    });
    if (knowledgeBase.frameworkPerformance.length > 0) {
      knowledgeBaseContext += "Copy framework ytelse:\n";
      knowledgeBase.frameworkPerformance.forEach((f) => {
        knowledgeBaseContext += `- ${f.framework}: CPA ${f.avgCpa} kr, CTR ${f.avgCtr}% (${f.count} varianter)\n`;
      });
    }
  }
  return knowledgeBaseContext;
}

export async function buildChatKnowledgeBaseContext(): Promise<string> {
  let knowledgeBaseContext = "";
  try {
    const kb = await storage.getAdKnowledgeBase();
    if (kb && kb.topVariants && kb.topVariants.length > 0) {
      knowledgeBaseContext = kb.topVariants.map((v: any) =>
        `Variant "${v.headline}" (${v.copyFramework || "ukjent"}): CPA ${v.cpa ? v.cpa + "kr" : "–"}, ROAS ${v.roas || "–"}x, CTR ${v.ctr || "–"}%`
      ).join("\n");
      if (kb.frameworkPerformance && kb.frameworkPerformance.length > 0) {
        knowledgeBaseContext += "\n\nRammeverk-ytelse:\n" + kb.frameworkPerformance.map((f: any) =>
          `${f.framework}: snitt CPA ${f.avgCpa ? f.avgCpa + "kr" : "–"}, ${f.variantCount} varianter`
        ).join("\n");
      }
    }
  } catch (e) {
  }
  return knowledgeBaseContext;
}

export async function syncPerformanceData() {
  const variants = await storage.getAdVariants();
  let synced = 0;
  let totalConversions = 0;
  let totalRevenue = 0;

  const allOrders = await storage.getOrders({ limit: 10000 });
  const eligibleOrders = allOrders.filter(
    (o) => o.status === "completed" || o.status === "processing" || o.status === "pending"
  );

  for (const variant of variants) {
    if (!variant.utmContent && !variant.utmId) continue;

    const matchedOrderIds = new Set<string>();
    const variantOrders: typeof eligibleOrders = [];

    for (const o of eligibleOrders) {
      if (matchedOrderIds.has(o.id)) continue;
      const matchByContent = variant.utmContent && o.utmContent === variant.utmContent;
      const matchById = variant.utmId && o.utmId === variant.utmId;
      if (matchByContent || matchById) {
        matchedOrderIds.add(o.id);
        variantOrders.push(o);
      }
    }

    const orderConversions = variantOrders.length;
    const orderRevenue = variantOrders.reduce((sum, o) => sum + (o.orderValue || 0), 0);

    const spend = variant.spend || 0;
    const impressions = variant.impressions || 0;
    const clicks = variant.clicks || 0;
    const cpa = orderConversions > 0 ? Math.round(spend / orderConversions) : 0;
    const roas = spend > 0 ? (orderRevenue / spend).toFixed(2) : "0";
    const ctr = impressions > 0 ? ((clicks / impressions) * 100).toFixed(2) : "0";

    await storage.updateAdVariant(variant.id, {
      conversions: orderConversions,
      revenue: orderRevenue,
      cpa,
      roas,
      ctr,
    });

    await storage.createPerformanceSnapshot({
      variantId: variant.id,
      date: new Date(),
      impressions: impressions,
      clicks: clicks,
      spend: spend,
      conversions: orderConversions,
      revenue: orderRevenue,
      cpa,
      roas,
      ctr,
    });

    synced++;
    totalConversions += orderConversions;
    totalRevenue += orderRevenue;
  }

  const updatedVariants = await storage.getAdVariants();
  const campaigns = await storage.getAdCampaigns();
  const alerts = computeAlerts(updatedVariants, campaigns);

  return { synced, totalConversions, totalRevenue, alerts };
}

export async function buildVariantPerformanceData(variantIds: string[]): Promise<AdVariantPerformanceData[]> {
  const variantsData = await Promise.all(
    variantIds.map(async (id) => {
      const variant = await storage.getAdVariant(id);
      if (!variant) return null;
      const creative = await storage.getAdCreative(variant.creativeId);
      return {
        variantId: variant.id,
        variantLabel: variant.variantLabel,
        copyFramework: creative?.copyFramework || undefined,
        primaryText: variant.primaryText || "",
        headline: variant.headline || "",
        description: variant.description || "",
        callToAction: variant.callToAction || "SHOP_NOW",
        impressions: variant.impressions || 0,
        clicks: variant.clicks || 0,
        spend: variant.spend || 0,
        conversions: variant.conversions || 0,
        revenue: variant.revenue || 0,
        cpa: variant.cpa || 0,
        roas: parseFloat(variant.roas || "0"),
        ctr: parseFloat(variant.ctr || "0"),
      };
    })
  );
  return variantsData.filter((v): v is NonNullable<typeof v> => v !== null);
}

export async function saveBuilderCampaign(params: {
  editingCampaignId?: string;
  campaignData: any;
  targeting: any;
  variants: any[];
  copyFramework?: string;
  tone?: string;
  // Task #726 — front-arv. Når satt og vi lager en NY kampanje, skriver
  // vi frontId så natt-rapporten attribuerer riktig til partner-fronten.
  frontId?: string | null;
}) {
  const { editingCampaignId, campaignData, targeting, variants, copyFramework, tone, frontId } = params;

  let campaign;
  if (editingCampaignId) {
    campaign = await storage.updateAdCampaign(editingCampaignId, {
      name: campaignData.name,
      objective: campaignData.objective || "conversions",
      budget: campaignData.budget || null,
      budgetType: campaignData.budgetType || "daily",
      startDate: campaignData.startDate ? new Date(campaignData.startDate) : null,
      endDate: campaignData.endDate ? new Date(campaignData.endDate) : null,
      notes: campaignData.notes || null,
      targetAudience: targeting || null,
    });
    if (!campaign) return null;

    const existingVariants = await storage.getAdVariantsByCampaign(editingCampaignId);
    for (const ev of existingVariants) {
      await storage.deleteAdVariant(ev.id);
    }
  } else {
    campaign = await storage.createAdCampaign({
      name: campaignData.name,
      objective: campaignData.objective || "conversions",
      status: campaignData.status || "draft",
      budget: campaignData.budget || null,
      budgetType: campaignData.budgetType || "daily",
      startDate: campaignData.startDate ? new Date(campaignData.startDate) : null,
      endDate: campaignData.endDate ? new Date(campaignData.endDate) : null,
      notes: campaignData.notes || null,
      targetAudience: targeting || null,
      frontId: frontId ?? null,
    });
  }

  const existingCreatives = await storage.getAdCreativesByCampaign(campaign.id);
  let creative;
  if (existingCreatives.length > 0) {
    creative = await storage.updateAdCreative(existingCreatives[0].id, {
      name: `${campaignData.name} — Annonser`,
      copyFramework: copyFramework || "benefit_focused",
      primaryText: variants[0]?.primaryText || "",
      headline: variants[0]?.headline || "",
      description: variants[0]?.description || "",
      callToAction: variants[0]?.callToAction || "SHOP_NOW",
      generationContext: { tone, targeting, copyFramework },
    });
  } else {
    creative = await storage.createAdCreative({
      campaignId: campaign.id,
      name: `${campaignData.name} — Annonser`,
      copyFramework: copyFramework || "benefit_focused",
      primaryText: variants[0]?.primaryText || "",
      headline: variants[0]?.headline || "",
      description: variants[0]?.description || "",
      callToAction: variants[0]?.callToAction || "SHOP_NOW",
      aiGenerated: true,
      generationContext: { tone, targeting, copyFramework },
    });
  }

  const savedVariants = [];
  const aiPlatform = campaign.platform || "custom";

  for (const v of variants) {
    const utmContent = generateUtmContent(crypto.randomBytes(4).toString("hex"));
    const trackingUrl = buildUtmUrl(
      "https://betakaroten.plus",
      aiPlatform,
      "",
      utmContent,
      campaign.name
    );

    const variant = await storage.createAdVariant({
      creativeId: creative!.id,
      campaignId: campaign.id,
      variantLabel: v.variantLabel || "A",
      primaryText: v.primaryText || "",
      headline: v.headline || "",
      description: v.description || "",
      callToAction: v.callToAction || "SHOP_NOW",
      utmContent,
      trackingUrl,
    });
    savedVariants.push(variant);
  }

  return { campaign, creative, variants: savedVariants };
}

export async function matchExternalAds() {
  const variants = await db.select().from(adCreativeVariants).where(eq(adCreativeVariants.status, "active"));
  if (variants.length === 0) {
    const publishStatus = await runPublishStatusSyncSafe();
    return { matched: 0, variants: [], total: 0, publishStatus };
  }

  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const externalAds = await db.select().from(adLevelPerformance).where(gte(adLevelPerformance.date, thirtyDaysAgo));

  let matched = 0;
  for (const variant of variants) {
    const utmMatch = externalAds.find(ad =>
      ad.headline?.includes(variant.utmContent) ||
      ad.adName?.includes(variant.utmContent) ||
      (variant.headline && ad.headline?.toLowerCase().includes(variant.headline.toLowerCase()))
    );

    if (utmMatch) {
      await db.update(adCreativeVariants)
        .set({
          impressions: (variant.impressions || 0) + (utmMatch.impressions || 0),
          clicks: (variant.clicks || 0) + (utmMatch.clicks || 0),
          spend: (variant.spend || 0) + (utmMatch.spend || 0),
          conversions: (variant.conversions || 0) + (utmMatch.conversions || 0),
          ctr: utmMatch.ctr || variant.ctr,
          roas: utmMatch.roas || variant.roas,
          cpa: utmMatch.cpa || variant.cpa,
          updatedAt: new Date(),
        })
        .where(eq(adCreativeVariants.id, variant.id));
      matched++;
    }
  }

  // Task #2133 — Søsterrutine i samme read-side-sync: pull tilbake
  // `effective_status` (Meta) / `ad_group_ad.status` (Google) per
  // `externalAdId` og overskriv `adCreatives.publishStatus`
  // deterministisk så pause-pillen i Annonser-kortet reflekterer
  // eksterne endringer. `force=true` her fordi denne funksjonen typisk
  // trigges manuelt fra admin (POST /ab-test/match-external) og
  // redaktør forventer fersk status med en gang.
  const publishStatus = await runPublishStatusSyncSafe(true);

  return { matched, total: variants.length, publishStatus };
}

async function runPublishStatusSyncSafe(force: boolean = true): Promise<{ checked: number; updated: number; rejected: number; errors: number }> {
  try {
    const { processAdPublishStatusSync } = await import("../scheduler/ad-publish-status-sync");
    return await processAdPublishStatusSync(force);
  } catch (err) {
    // Logg med kontekst slik at drift ser hvilken feil som forårsaket at
    // status-syncen feilet — viktig for observability.
    try {
      const { logger } = await import("../logger");
      logger.warn("AdsService", "publishStatusSync feilet under matchExternalAds", {
        error: err instanceof Error ? err.message : String(err),
      });
    } catch {
      console.warn("[AdsService] publishStatusSync feilet", err);
    }
    return { checked: 0, updated: 0, rejected: 0, errors: 1 };
  }
}

export async function checkSignificance(creativeId: string) {
  const variants = await db.select().from(adCreativeVariants)
    .where(and(
      eq(adCreativeVariants.creativeId, creativeId),
      eq(adCreativeVariants.status, "active"),
    ));

  if (variants.length < 2) {
    return { significant: false, reason: "Trenger minst 2 varianter" };
  }

  const minImpressions = 1000;
  const allHaveEnoughData = variants.every(v => (v.impressions || 0) >= minImpressions);
  if (!allHaveEnoughData) {
    return { significant: false, reason: `Alle varianter trenger minst ${minImpressions} visninger` };
  }

  const createdAt = new Date(Math.min(...variants.map(v => v.createdAt.getTime())));
  const daysSinceStart = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24);
  if (daysSinceStart < 7) {
    return { significant: false, reason: `Trenger minst 7 dager (nå: ${Math.floor(daysSinceStart)} dager)` };
  }

  const sorted = [...variants].sort((a, b) => {
    const roasA = parseFloat(a.roas || "0");
    const roasB = parseFloat(b.roas || "0");
    return roasB - roasA;
  });

  const winner = sorted[0];
  const winnerRoas = parseFloat(winner.roas || "0");
  const runnerUpRoas = parseFloat(sorted[1].roas || "0");
  const improvement = runnerUpRoas > 0 ? ((winnerRoas - runnerUpRoas) / runnerUpRoas) * 100 : 100;

  return {
    significant: improvement >= 10,
    winner: {
      id: winner.id,
      label: winner.variantLabel,
      headline: winner.headline,
      roas: winnerRoas,
      impressions: winner.impressions,
      conversions: winner.conversions,
    },
    improvement: Math.round(improvement),
    variants: sorted.map(v => ({
      id: v.id,
      label: v.variantLabel,
      roas: parseFloat(v.roas || "0"),
      impressions: v.impressions,
      conversions: v.conversions,
    })),
  };
}

export async function buildAiPerformancePanel() {
  const variants = await storage.getAdVariants();
  const activeVariants = variants.filter(v => v.status === "active" || v.status === "scaling");

  if (activeVariants.length === 0) {
    return {
      summary: "Ingen aktive varianter å analysere.",
      winners: [],
      losers: [],
      recommendations: ["Opprett varianter og start annonsering for å få AI-innsikt."],
      nextSteps: [],
      patternInsights: [],
    };
  }

  const variantsData: AdVariantPerformanceData[] = [];
  for (const v of activeVariants) {
    const snapshots = await storage.getVariantPerformanceHistory(v.id, 7);

    let impressions = 0, clicks = 0, spend = 0, conversions = 0, revenue = 0;
    if (snapshots.length > 0) {
      for (const s of snapshots) {
        impressions += s.impressions || 0;
        clicks += s.clicks || 0;
        spend += s.spend || 0;
        conversions += s.conversions || 0;
        revenue += s.revenue || 0;
      }
    } else {
      impressions = v.impressions || 0;
      clicks = v.clicks || 0;
      spend = v.spend || 0;
      conversions = v.conversions || 0;
      revenue = v.revenue || 0;
    }

    const cpa = conversions > 0 ? Math.round(spend / conversions) : 0;
    const roas = spend > 0 ? revenue / spend : 0;
    const ctr = impressions > 0 ? (clicks / impressions) * 100 : 0;

    const creative = v.creativeId ? await storage.getAdCreative(v.creativeId) : null;

    variantsData.push({
      variantId: v.id,
      variantLabel: v.variantLabel,
      copyFramework: creative?.copyFramework || undefined,
      primaryText: v.primaryText || "",
      headline: v.headline || "",
      description: v.description || "",
      callToAction: v.callToAction || "SHOP_NOW",
      impressions,
      clicks,
      spend,
      conversions,
      revenue,
      cpa,
      roas,
      ctr,
    });
  }

  return variantsData;
}

export async function generateNextIteration(winnerVariantId: string) {
  const winner = await db.select().from(adCreativeVariants).where(eq(adCreativeVariants.id, winnerVariantId));
  if (winner.length === 0) return null;

  const w = winner[0];

  const { generateAdCopy } = await import("../anthropic");
  const newVariants = await generateAdCopy({
    campaignObjective: "conversions",
    productInfo: "Ditt Produkt – Premium selvbruner-kosttilskudd med beta-karoten for naturlig gylden hud fra innsiden.",
    targetAudience: "Kvinner 25-45, opptatt av sunn livsstil og naturlig skjønnhet",
    tone: "Premium, naturlig, vitenskapelig",
    platform: "facebook",
    copyFramework: "AIDA",
    numVariants: 3,
    articleContext: w.headline || "",
  });

  return {
    basedOn: {
      headline: w.headline,
      primaryText: w.primaryText,
      roas: parseFloat(w.roas || "0"),
    },
    suggestions: newVariants.slice(0, 3).map(v => ({
      headline: v.headline,
      primaryText: v.primaryText,
      description: v.description,
    })),
  };
}

export type RapportResponseData = {
  campaign: { id: string; name: string; platform: string; status: string; startDate: Date | null; endDate: Date | null; goalType: string | null; goalValue: number | null };
  summary: { totalImpressions: number; totalClicks: number; totalConversions: number; totalRevenue: number; ctr: string; cpa: number };
  variantBreakdown: Array<{ id: string; label: string | null; utmId: string | null; utmContent: string; headline: string | null; impressions: number; clicks: number; ctr: string; conversions: number; revenue: number; cpa: number; isWinner: boolean }>;
  timeChart: Array<{ date: string; clicks: number }>;
};

export async function buildRapportData(token: string): Promise<RapportResponseData | null> {
  const campaign = await storage.getAdCampaignByShareToken(token);
  if (!campaign) return null;

  const variants = await storage.getAdVariantsByCampaign(campaign.id);
  const utmContents = variants.map(v => v.utmContent).filter(Boolean) as string[];

  const [allSessions, attributedOrders] = await Promise.all([
    storage.getSessionsByUtmCampaign(campaign.name, 30),
    storage.getOrdersByUtmContents(utmContents, 30),
  ]);

  const knownUtmContents = new Set(utmContents);
  const attributedSessions = allSessions.filter(s => s.utmContent && knownUtmContents.has(s.utmContent));

  const totalImpressions = variants.reduce((s, v) => s + (v.impressions || 0), 0);
  const totalClicks = attributedSessions.length > 0 ? attributedSessions.length : variants.reduce((s, v) => s + (v.clicks || 0), 0);
  const totalConversions = attributedOrders.length > 0 ? attributedOrders.length : variants.reduce((s, v) => s + (v.conversions || 0), 0);
  const totalRevenue = attributedOrders.length > 0
    ? attributedOrders.reduce((s, o) => s + (o.orderValue || 0), 0)
    : variants.reduce((s, v) => s + (v.revenue || 0), 0);
  const totalSpend = variants.reduce((s, v) => s + (v.spend || 0), 0);
  const ctr = totalImpressions > 0 ? ((totalClicks / totalImpressions) * 100).toFixed(2) : "0";
  const cpa = totalConversions > 0 ? Math.round(totalSpend / totalConversions) : 0;

  const ordersByContent: Record<string, typeof attributedOrders> = {};
  for (const o of attributedOrders) {
    if (o.utmContent) {
      if (!ordersByContent[o.utmContent]) ordersByContent[o.utmContent] = [];
      ordersByContent[o.utmContent].push(o);
    }
  }
  const sessionsByContent: Record<string, typeof attributedSessions> = {};
  for (const s of attributedSessions) {
    if (s.utmContent) {
      if (!sessionsByContent[s.utmContent]) sessionsByContent[s.utmContent] = [];
      sessionsByContent[s.utmContent].push(s);
    }
  }

  const variantBreakdown = variants.map(v => {
    const vc = v.utmContent;
    const vid = v.utmId;
    const rawSessions = vc ? (sessionsByContent[vc] || []) : [];
    const vSessions = vid ? rawSessions.filter(s => !s.utmId || s.utmId === vid) : rawSessions;
    const rawOrders = vc ? (ordersByContent[vc] || []) : [];
    const vOrders = vid ? rawOrders.filter(o => !o.utmId || o.utmId === vid) : rawOrders;
    const vImpressions = v.impressions || 0;
    const vClicks = vSessions.length > 0 ? vSessions.length : (v.clicks || 0);
    const vConversions = vOrders.length > 0 ? vOrders.length : (v.conversions || 0);
    const vRevenue = vOrders.length > 0 ? vOrders.reduce((s, o) => s + (o.orderValue || 0), 0) : (v.revenue || 0);
    const vSpend = v.spend || 0;
    return {
      id: v.id,
      label: v.variantLabel,
      utmId: v.utmId || null,
      utmContent: v.utmContent,
      headline: v.headline || null,
      impressions: vImpressions,
      clicks: vClicks,
      ctr: vImpressions > 0 ? ((vClicks / vImpressions) * 100).toFixed(2) : "0",
      conversions: vConversions,
      revenue: vRevenue,
      cpa: vConversions > 0 ? Math.round(vSpend / vConversions) : 0,
      isWinner: false,
    };
  });

  const bestByConversions = [...variantBreakdown].sort((a, b) => b.conversions - a.conversions)[0];
  if (bestByConversions && bestByConversions.conversions > 0) {
    const idx = variantBreakdown.findIndex(v => v.id === bestByConversions.id);
    if (idx >= 0) variantBreakdown[idx].isWinner = true;
  }

  const clickDayMap: Record<string, number> = {};
  for (const s of attributedSessions) {
    const day = s.firstSeen.toISOString().split("T")[0];
    clickDayMap[day] = (clickDayMap[day] || 0) + 1;
  }
  if (Object.keys(clickDayMap).length === 0) {
    const impressionsByDay = await storage.getImpressionEventsByCampaign(campaign.id, 30);
    for (const ev of impressionsByDay) {
      const day = ev.createdAt.toISOString().split("T")[0];
      clickDayMap[day] = (clickDayMap[day] || 0) + 1;
    }
  }

  const timeChart = Object.entries(clickDayMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, clicks: count }));

  return {
    campaign: {
      id: campaign.id,
      name: campaign.name,
      platform: campaign.platform || "custom",
      status: campaign.status,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      goalType: campaign.goalType,
      goalValue: campaign.goalValue,
    },
    summary: { totalImpressions, totalClicks, totalConversions, totalRevenue, ctr, cpa },
    variantBreakdown,
    timeChart,
  };
}

export async function quickLaunchCampaign(description: string, platform: string, frontId?: string | null) {
  const { generateQuickLaunchVariants } = await import("../anthropic");
  const aiVariants = await generateQuickLaunchVariants(description, platform);

  const campaignName = `Hurtigtest — ${description.substring(0, 40)}`;
  // Task #726 — arve front-konteksten på hurtig-launch.
  const campaign = await storage.createAdCampaign({
    name: campaignName,
    objective: "conversions",
    status: "draft",
    platform,
    frontId: frontId ?? null,
  });

  const creative = await storage.createAdCreative({
    campaignId: campaign.id,
    name: `${campaignName} — Varianter`,
    headline: aiVariants[0]?.headline || "",
    primaryText: aiVariants[0]?.primaryText || "",
    callToAction: aiVariants[0]?.callToAction || "SHOP_NOW",
    aiGenerated: true,
    generationContext: { quickLaunch: true, description, platform },
    status: "active",
  });

  const campaignSlug = campaignName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
  const labels = "ABCDEFGHIJ";
  const savedVariants = [];

  for (let i = 0; i < aiVariants.length; i++) {
    const v = aiVariants[i];
    const label = labels[i] || String(i + 1);
    const utmContent = `rt-${label.toLowerCase()}-${crypto.randomBytes(4).toString("hex")}`;
    const trackingUrl = buildUtmUrl("https://betakaroten.plus", platform, "", utmContent, campaignSlug);

    const variant = await storage.createAdVariant({
      creativeId: creative.id,
      campaignId: campaign.id,
      variantLabel: label,
      headline: v.headline,
      primaryText: v.primaryText,
      callToAction: v.callToAction,
      utmContent,
      trackingUrl,
      status: "active",
    });
    savedVariants.push({ ...variant, angle: v.angle });
  }

  return { campaign, variants: savedVariants };
}
