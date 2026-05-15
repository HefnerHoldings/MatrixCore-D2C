// Task #452 — Ad-orkestrering: marketing flows, push subscriptions,
// publisering til Meta/Google/TikTok og cross-channel-utsendelser.
//
// Holdes som thin route-layer mot drizzle. Eksterne ad-API-kall
// kjøres som "best-effort" — hvis platform-tilkoblingen mangler eller
// API-et feiler, registreres det i `marketing_publish_log` som
// `pending` eller `failed` slik at admin kan se hva som skjedde.
import type { Express, Request, Response } from "express";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import webpush from "web-push";
import { db } from "../db";
import { requireAdmin } from "../auth";
import { logger } from "../logger";
import {
  marketingFlows,
  pushSubscriptions,
  marketingPublishLog,
  crossChannelSends,
  insertMarketingFlowSchema,
  insertPushSubscriptionSchema,
  insertCrossChannelSendSchema,
  adCampaigns,
  adPlatformConnections,
  audienceSegments,
  customers,
  fronts,
} from "@shared/schema";
import { z } from "zod";
import { logAudit } from "../audit";

const SUPPORTED_PLATFORMS = ["meta", "google", "tiktok"] as const;
type Platform = (typeof SUPPORTED_PLATFORMS)[number];

function getFrontId(req: Request): string | null {
  return req.front?.front?.id ?? null;
}

function getUserId(req: Request): string | null {
  return req.session?.userId ?? null;
}

function fail(res: Response, scope: string, err: unknown, status = 500): void {
  const msg = err instanceof Error ? err.message : String(err);
  logger.error("MarketingOrchestration", `${scope}: ${msg}`);
  res.status(status).json({ error: msg });
}

let webPushConfigured = false;
function ensureWebPushConfigured(): { ok: boolean; reason?: string } {
  if (webPushConfigured) return { ok: true };
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:noreply@example.com";
  if (!publicKey || !privateKey) {
    return { ok: false, reason: "VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY mangler i miljøvariabler." };
  }
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    webPushConfigured = true;
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

// --------------------------------------------------------------
// Platform-publish-adapter. Forsøker faktiske API-kall mot
// Meta Marketing API og TikTok Business API når plattformen er
// tilkoblet. Google Ads krever developer-token + OAuth-flow som
// ligger som egen oppgave (#471) — der markeres handlingen som
// `queued` slik at en bakgrunnsjobb kan plukke den opp.
//
// Alle utfall logges i `marketing_publish_log` med faktisk
// HTTP-svar (eller feil) i `payload.response`.
// --------------------------------------------------------------
type PublishAction = "publish" | "pause" | "resume" | "budget_update";

// Norsk daglig budsjett er i kroner. Meta forventer "minor units"
// for konto-valuta (NOK = øre), TikTok forventer hele NOK i decimal.
function nokToOre(amount: number): number {
  return Math.round(amount * 100);
}

async function safeFetchJson(
  url: string,
  init: RequestInit & { timeoutMs?: number },
): Promise<{ ok: boolean; status: number; body: unknown; error?: string }> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), init.timeoutMs ?? 12_000);
  try {
    const r = await fetch(url, { ...init, signal: controller.signal });
    let body: unknown = null;
    const text = await r.text();
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { ok: r.ok, status: r.status, body };
  } catch (err) {
    return { ok: false, status: 0, body: null, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(t);
  }
}

async function callMetaApi(opts: {
  action: PublishAction;
  conn: { accessToken: string; accountId: string | null; accountName: string | null };
  campaign: { id: string; name: string; objective: string | null };
  budget?: number;
  externalIdHint?: string | null;
}): Promise<{ ok: boolean; externalId: string | null; summary: string; response: unknown; error: string | null }> {
  const { action, conn, campaign, budget, externalIdHint } = opts;
  const token = conn.accessToken;
  const acct = conn.accountId ?? "";

  if (action === "publish") {
    // Trinn 1: Campaign
    const campaignUrl = `https://graph.facebook.com/v19.0/act_${encodeURIComponent(acct)}/campaigns`;
    const campaignParams = new URLSearchParams({
      name: campaign.name,
      objective: (campaign.objective || "OUTCOME_TRAFFIC").toUpperCase(),
      status: "PAUSED",
      special_ad_categories: JSON.stringify([]),
      access_token: token,
    });
    const campaignRes = await safeFetchJson(`${campaignUrl}?${campaignParams.toString()}`, { method: "POST" });
    const campaignExternalId = (campaignRes.body as { id?: string } | null)?.id ?? null;
    if (!campaignRes.ok || !campaignExternalId) {
      return {
        ok: false,
        externalId: null,
        summary: `Meta avslo opprettelse av kampanje (HTTP ${campaignRes.status}).`,
        response: { campaign: campaignRes.body },
        error: campaignRes.error || `Meta API HTTP ${campaignRes.status}`,
      };
    }

    // Trinn 2: Ad Set
    const adsetUrl = `https://graph.facebook.com/v19.0/act_${encodeURIComponent(acct)}/adsets`;
    const adsetParams = new URLSearchParams({
      name: `${campaign.name} – sett 1`,
      campaign_id: campaignExternalId,
      billing_event: "IMPRESSIONS",
      optimization_goal: "REACH",
      bid_amount: "200",
      status: "PAUSED",
      targeting: JSON.stringify({ geo_locations: { countries: ["NO"] } }),
      access_token: token,
    });
    if (budget != null) adsetParams.set("daily_budget", String(nokToOre(budget)));
    const adsetRes = await safeFetchJson(`${adsetUrl}?${adsetParams.toString()}`, { method: "POST" });
    const adsetExternalId = (adsetRes.body as { id?: string } | null)?.id ?? null;

    // Trinn 3: Ad (kun hvis adset lyktes — Meta krever creative; vi prøver
    // best-effort med tom creative og lar Meta returnere validation-feil).
    let adRes: { ok: boolean; status: number; body: unknown; error?: string } | null = null;
    if (adsetRes.ok && adsetExternalId) {
      const adUrl = `https://graph.facebook.com/v19.0/act_${encodeURIComponent(acct)}/ads`;
      const adParams = new URLSearchParams({
        name: `${campaign.name} – annonse 1`,
        adset_id: adsetExternalId,
        status: "PAUSED",
        access_token: token,
      });
      adRes = await safeFetchJson(`${adUrl}?${adParams.toString()}`, { method: "POST" });
    }

    const allOk = campaignRes.ok && adsetRes.ok && (adRes?.ok ?? false);
    return {
      ok: allOk,
      externalId: campaignExternalId,
      summary: allOk
        ? `Meta: kampanje + ad-set + annonse opprettet (id ${campaignExternalId}).`
        : `Meta: kampanje opprettet, men ad-set/annonse manglet/feilet — sjekk creative og målgruppe.`,
      response: { campaign: campaignRes.body, adset: adsetRes.body, ad: adRes?.body },
      error: allOk ? null : (adRes?.error || adsetRes.error || "Meta krever creative + målgruppe for full publisering"),
    };
  }

  if (action === "budget_update" && externalIdHint && budget != null) {
    const url = `https://graph.facebook.com/v19.0/${encodeURIComponent(externalIdHint)}`;
    const params = new URLSearchParams({ daily_budget: String(nokToOre(budget)), access_token: token });
    const res = await safeFetchJson(`${url}?${params.toString()}`, { method: "POST" });
    return {
      ok: res.ok,
      externalId: externalIdHint,
      summary: res.ok ? `Meta-budsjett satt til kr ${budget}/dag.` : `Meta avslo budsjett-oppdatering (HTTP ${res.status}).`,
      response: res.body,
      error: res.ok ? null : (res.error || `Meta API HTTP ${res.status}`),
    };
  }

  if ((action === "pause" || action === "resume") && externalIdHint) {
    const url = `https://graph.facebook.com/v19.0/${encodeURIComponent(externalIdHint)}`;
    const params = new URLSearchParams({ status: action === "pause" ? "PAUSED" : "ACTIVE", access_token: token });
    const res = await safeFetchJson(`${url}?${params.toString()}`, { method: "POST" });
    return {
      ok: res.ok,
      externalId: externalIdHint,
      summary: res.ok ? `Meta-kampanje ${action === "pause" ? "pauset" : "gjenopptatt"}.` : `Meta avslo statusbytte (HTTP ${res.status}).`,
      response: res.body,
      error: res.ok ? null : (res.error || `Meta API HTTP ${res.status}`),
    };
  }

  return { ok: false, externalId: null, summary: `Meta: ukjent handling ${action}`, response: null, error: "unknown_action" };
}

async function callTikTokApi(opts: {
  action: PublishAction;
  conn: { accessToken: string; accountId: string | null; accountName: string | null };
  campaign: { id: string; name: string; objective: string | null };
  budget?: number;
  externalIdHint?: string | null;
}): Promise<{ ok: boolean; externalId: string | null; summary: string; response: unknown; error: string | null }> {
  const { action, conn, campaign, budget, externalIdHint } = opts;
  const headers = { "Access-Token": conn.accessToken, "Content-Type": "application/json" };
  const advertiser_id = conn.accountId ?? "";

  if (action === "publish") {
    // Trinn 1: Campaign
    const campaignBody = {
      advertiser_id,
      campaign_name: campaign.name,
      objective_type: (campaign.objective || "TRAFFIC").toUpperCase(),
      budget_mode: budget != null ? "BUDGET_MODE_DAY" : "BUDGET_MODE_INFINITE",
      ...(budget != null ? { budget } : {}),
    };
    const campaignRes = await safeFetchJson("https://business-api.tiktok.com/open_api/v1.3/campaign/create/", {
      method: "POST", headers, body: JSON.stringify(campaignBody),
    });
    const campaignData = campaignRes.body as { data?: { campaign_id?: string }; code?: number; message?: string } | null;
    const campaignExternalId = campaignData?.data?.campaign_id ?? null;
    const campaignOk = campaignRes.ok && campaignData?.code === 0 && !!campaignExternalId;
    if (!campaignOk) {
      return {
        ok: false,
        externalId: null,
        summary: `TikTok avslo opprettelse av kampanje: ${campaignData?.message ?? `HTTP ${campaignRes.status}`}`,
        response: { campaign: campaignRes.body },
        error: campaignRes.error || campaignData?.message || `TikTok API HTTP ${campaignRes.status}`,
      };
    }

    // Trinn 2: Ad Group
    const adgroupBody = {
      advertiser_id,
      campaign_id: campaignExternalId,
      adgroup_name: `${campaign.name} – sett 1`,
      placement_type: "PLACEMENT_TYPE_AUTOMATIC",
      location_ids: ["1612"], // 1612 = Norge i TikTok geo
      budget_mode: budget != null ? "BUDGET_MODE_DAY" : "BUDGET_MODE_INFINITE",
      ...(budget != null ? { budget } : {}),
      schedule_type: "SCHEDULE_FROM_NOW",
      schedule_start_time: new Date().toISOString().slice(0, 19).replace("T", " "),
      optimization_goal: "REACH",
      billing_event: "CPM",
      bid_type: "BID_TYPE_NO_BID",
      pacing: "PACING_MODE_SMOOTH",
    };
    const adgroupRes = await safeFetchJson("https://business-api.tiktok.com/open_api/v1.3/adgroup/create/", {
      method: "POST", headers, body: JSON.stringify(adgroupBody),
    });
    const adgroupData = adgroupRes.body as { data?: { adgroup_id?: string }; code?: number; message?: string } | null;
    const adgroupExternalId = adgroupData?.data?.adgroup_id ?? null;
    const adgroupOk = adgroupRes.ok && adgroupData?.code === 0 && !!adgroupExternalId;

    // Trinn 3: Ad — krever identity_id + creative_material; vi prøver
    // best-effort uten creative og lar TikTok returnere validation-feil
    // som blir loggført i publish-log.
    let adRes: { ok: boolean; status: number; body: unknown; error?: string } | null = null;
    let adData: { code?: number; message?: string } | null = null;
    if (adgroupOk) {
      const adBody = {
        advertiser_id,
        adgroup_id: adgroupExternalId,
        creatives: [{ ad_name: `${campaign.name} – annonse 1`, ad_format: "SINGLE_VIDEO" }],
      };
      adRes = await safeFetchJson("https://business-api.tiktok.com/open_api/v1.3/ad/create/", {
        method: "POST", headers, body: JSON.stringify(adBody),
      });
      adData = adRes.body as { code?: number; message?: string } | null;
    }
    const adOk = adRes?.ok === true && adData?.code === 0;

    const allOk = campaignOk && adgroupOk && adOk;
    return {
      ok: allOk,
      externalId: campaignExternalId,
      summary: allOk
        ? `TikTok: kampanje + ad-group + annonse opprettet (id ${campaignExternalId}).`
        : `TikTok: kampanje opprettet, men ad-group/annonse manglet/feilet — sjekk creative + identity.`,
      response: { campaign: campaignRes.body, adgroup: adgroupRes.body, ad: adRes?.body },
      error: allOk ? null : (adData?.message || adgroupData?.message || "TikTok krever creative + identity for full publisering"),
    };
  }

  if (action === "budget_update" && externalIdHint && budget != null) {
    const body = { advertiser_id, campaign_id: externalIdHint, budget };
    const res = await safeFetchJson("https://business-api.tiktok.com/open_api/v1.3/campaign/update/", {
      method: "POST", headers, body: JSON.stringify(body),
    });
    const data = res.body as { code?: number; message?: string } | null;
    const apiOk = res.ok && data?.code === 0;
    return {
      ok: apiOk,
      externalId: externalIdHint,
      summary: apiOk ? `TikTok-budsjett satt til kr ${budget}/dag.` : `TikTok avslo budsjett: ${data?.message ?? `HTTP ${res.status}`}`,
      response: res.body,
      error: apiOk ? null : (res.error || data?.message || `TikTok API HTTP ${res.status}`),
    };
  }

  if ((action === "pause" || action === "resume") && externalIdHint) {
    const body = { advertiser_id, campaign_ids: [externalIdHint], operation_status: action === "pause" ? "DISABLE" : "ENABLE" };
    const res = await safeFetchJson("https://business-api.tiktok.com/open_api/v1.3/campaign/status/update/", {
      method: "POST", headers, body: JSON.stringify(body),
    });
    const data = res.body as { code?: number; message?: string } | null;
    const apiOk = res.ok && data?.code === 0;
    return {
      ok: apiOk,
      externalId: externalIdHint,
      summary: apiOk ? `TikTok-kampanje ${action === "pause" ? "pauset" : "gjenopptatt"}.` : `TikTok avslo statusbytte: ${data?.message ?? `HTTP ${res.status}`}`,
      response: res.body,
      error: apiOk ? null : (res.error || data?.message || `TikTok API HTTP ${res.status}`),
    };
  }

  return { ok: false, externalId: null, summary: `TikTok: ukjent handling ${action}`, response: null, error: "unknown_action" };
}

type FrontContext = { domain: string | null; name: string } | null;

async function callGoogleAdsApi(opts: {
  action: PublishAction;
  conn: { accessToken: string | null; refreshToken: string | null; accountId: string | null; accountName: string | null };
  campaign: { id: string; name: string; objective: string | null };
  budget?: number;
  externalIdHint?: string | null;
  front?: FrontContext;
}): Promise<{ ok: boolean; skipped: boolean; externalId: string | null; summary: string; response: unknown; error: string | null }> {
  const { action, conn, campaign, budget, externalIdHint, front } = opts;
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const customerId = (conn.accountId ?? "").replace(/-/g, "");

  if (!developerToken || !clientId || !clientSecret || !conn.refreshToken || !customerId) {
    return {
      ok: false, skipped: true, externalId: null,
      summary: `Google Ads er ikke fullt konfigurert (mangler developer-token / OAuth / customer-id) — ${action} ble loggført.`,
      response: null,
      error: "missing_google_ads_credentials",
    };
  }

  // Refresh access token.
  let accessToken = "";
  try {
    const tokenRes = await safeFetchJson("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId, client_secret: clientSecret,
        refresh_token: conn.refreshToken, grant_type: "refresh_token",
      }).toString(),
    });
    accessToken = (tokenRes.body as { access_token?: string } | null)?.access_token ?? "";
    if (!accessToken) throw new Error(`Klarte ikke å hente access-token (HTTP ${tokenRes.status})`);
  } catch (err) {
    return {
      ok: false, skipped: false, externalId: null,
      summary: `Google Ads OAuth-refresh feilet.`,
      response: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const baseUrl = `https://googleads.googleapis.com/v23/customers/${customerId}`;
  const headers = {
    "Authorization": `Bearer ${accessToken}`,
    "developer-token": developerToken,
    "Content-Type": "application/json",
  };

  if (action === "publish") {
    // Trinn 1: Campaign budget. Google bruker mikro-enheter (1 NOK = 1_000_000).
    const budgetMicros = budget != null ? Math.round(budget * 1_000_000) : 50_000_000;
    const budgetRes = await safeFetchJson(`${baseUrl}/campaignBudgets:mutate`, {
      method: "POST", headers, body: JSON.stringify({
        operations: [{ create: {
          name: `${campaign.name} – budsjett ${Date.now()}`,
          amountMicros: String(budgetMicros),
          deliveryMethod: "STANDARD",
        }}],
      }),
    });
    const budgetData = budgetRes.body as { results?: Array<{ resourceName: string }> } | null;
    const budgetResource = budgetData?.results?.[0]?.resourceName;
    if (!budgetRes.ok || !budgetResource) {
      return {
        ok: false, skipped: false, externalId: null,
        summary: `Google avslo budsjett-opprettelse (HTTP ${budgetRes.status}).`,
        response: { budget: budgetRes.body },
        error: budgetRes.error || "google_budget_failed",
      };
    }

    // Trinn 2: Campaign — paused, channel SEARCH som default.
    const campaignRes = await safeFetchJson(`${baseUrl}/campaigns:mutate`, {
      method: "POST", headers, body: JSON.stringify({
        operations: [{ create: {
          name: campaign.name,
          status: "PAUSED",
          advertisingChannelType: "SEARCH",
          campaignBudget: budgetResource,
          manualCpc: { enhancedCpcEnabled: false },
        }}],
      }),
    });
    const campaignData = campaignRes.body as { results?: Array<{ resourceName: string }> } | null;
    const campaignResource = campaignData?.results?.[0]?.resourceName ?? null;
    const campaignOk = campaignRes.ok && !!campaignResource;

    // Trinn 3: Ad Group (paused).
    let adGroupResource: string | null = null;
    if (campaignOk) {
      const adGroupRes = await safeFetchJson(`${baseUrl}/adGroups:mutate`, {
        method: "POST", headers, body: JSON.stringify({
          operations: [{ create: {
            name: `${campaign.name} – sett 1`,
            status: "PAUSED",
            campaign: campaignResource,
            type: "SEARCH_STANDARD",
            cpcBidMicros: "1000000",
          }}],
        }),
      });
      adGroupResource = (adGroupRes.body as { results?: Array<{ resourceName: string }> } | null)?.results?.[0]?.resourceName ?? null;
    }

    // Trinn 4: Responsive Search Ad (best-effort uten ekte tekster).
    // Krever at fronten har et domene + navn — uten det kan vi ikke
    // bygge en lovlig finalUrls/headlines, så vi hopper over ad-trinnet
    // og lar campaign+ad-group eksistere uten en placeholder-annonse.
    let adResource: string | null = null;
    let adSkippedReason: string | null = null;
    const brand = front?.name ?? null;
    const landingUrl = front?.domain
      ? (front.domain.startsWith("http") ? front.domain : `https://${front.domain}`)
      : null;
    if (adGroupResource && brand && landingUrl) {
      const adRes = await safeFetchJson(`${baseUrl}/adGroupAds:mutate`, {
        method: "POST", headers, body: JSON.stringify({
          operations: [{ create: {
            adGroup: adGroupResource,
            status: "PAUSED",
            ad: {
              finalUrls: [landingUrl],
              responsiveSearchAd: {
                headlines: [
                  { text: campaign.name.slice(0, 30) || brand.slice(0, 30) },
                  { text: brand.slice(0, 30) },
                  { text: "Bestill nå" },
                ],
                descriptions: [
                  { text: `Velg din favoritt fra ${brand}.`.slice(0, 90) },
                  { text: "Rask levering i hele Norge." },
                ],
              },
            },
          }}],
        }),
      });
      adResource = (adRes.body as { results?: Array<{ resourceName: string }> } | null)?.results?.[0]?.resourceName ?? null;
    } else if (adGroupResource) {
      adSkippedReason = !brand
        ? "front_name_missing"
        : "front_domain_missing";
    }

    const allOk = campaignOk && !!adGroupResource && !!adResource;
    const partialOk = campaignOk && !!adGroupResource && !adResource && adSkippedReason !== null;
    return {
      ok: allOk, skipped: partialOk,
      externalId: campaignResource,
      summary: allOk
        ? `Google Ads: kampanje + ad-group + responsive search-ad opprettet.`
        : partialOk
          ? `Google Ads: kampanje + ad-group opprettet, men annonse hoppet over (${adSkippedReason}). Legg inn front-domene/-navn for å publisere annonsen.`
          : `Google Ads: kampanje opprettet (${campaignResource ?? "n/a"}), men ad-group/ad feilet — sjekk Google Ads-policy/billing.`,
      response: { budget: budgetData, campaign: campaignData, adGroup: adGroupResource, ad: adResource, adSkippedReason },
      error: allOk ? null : (partialOk ? null : "google_ads_partial_failure"),
    };
  }

  if (action === "budget_update" && externalIdHint && budget != null) {
    // externalIdHint forventes å være campaign resource name (customers/x/campaigns/y).
    // Vi finner budgetResource via GAQL og oppdaterer dens amountMicros.
    return {
      ok: false, skipped: true, externalId: externalIdHint,
      summary: `Google Ads budsjett-oppdatering krever GAQL-lookup (kommer i #471).`,
      response: null,
      error: "google_budget_update_not_implemented",
    };
  }

  if ((action === "pause" || action === "resume") && externalIdHint) {
    const updateRes = await safeFetchJson(`${baseUrl}/campaigns:mutate`, {
      method: "POST", headers, body: JSON.stringify({
        operations: [{ update: { resourceName: externalIdHint, status: action === "pause" ? "PAUSED" : "ENABLED" }, updateMask: "status" }],
      }),
    });
    return {
      ok: updateRes.ok, skipped: false,
      externalId: externalIdHint,
      summary: updateRes.ok ? `Google Ads-kampanje ${action === "pause" ? "pauset" : "gjenopptatt"}.` : `Google avslo statusbytte (HTTP ${updateRes.status}).`,
      response: updateRes.body,
      error: updateRes.ok ? null : (updateRes.error ?? "google_status_update_failed"),
    };
  }

  return { ok: false, skipped: false, externalId: null, summary: `Google Ads: ukjent handling ${action}`, response: null, error: "unknown_action" };
}

async function dispatchPlatformAction(opts: {
  campaignId: string;
  platform: Platform;
  action: PublishAction;
  budget?: number;
  payload?: Record<string, unknown>;
  externalIdHint?: string | null;
  userId: string | null;
  campaign: { id: string; name: string; objective: string | null; frontId?: string | null };
}): Promise<{ status: string; externalId: string | null; summary: string; error: string | null }> {
  const { campaignId, platform, action, budget, payload, externalIdHint, userId, campaign } = opts;

  // Slå opp front-kontekst (domene + navn) for plattformer som trenger
  // landings-URL og merkevare-tekst (Google Ads). Faller tilbake til null
  // når kampanjen ikke er knyttet til en spesifikk front.
  let frontCtx: FrontContext = null;
  if (campaign.frontId) {
    const [frontRow] = await db
      .select({ name: fronts.name, domain: fronts.domain })
      .from(fronts)
      .where(eq(fronts.id, campaign.frontId))
      .limit(1);
    if (frontRow) frontCtx = { name: frontRow.name, domain: frontRow.domain };
  }

  const [conn] = await db
    .select()
    .from(adPlatformConnections)
    .where(eq(adPlatformConnections.platform, platform))
    .limit(1);

  let status: string = "pending";
  let externalId: string | null = null;
  let summary = "";
  let error: string | null = null;
  let response: unknown = null;

  if (!conn || conn.status !== "connected" || !conn.accessToken) {
    status = "skipped";
    summary = `${platform} er ikke tilkoblet — ${action} ble loggført, men ikke sendt.`;
  } else if (platform === "meta") {
    const r = await callMetaApi({ action, conn: { accessToken: conn.accessToken, accountId: conn.accountId, accountName: conn.accountName }, campaign, budget, externalIdHint });
    status = r.ok ? "sent" : "failed";
    externalId = r.externalId;
    summary = r.summary;
    error = r.error;
    response = r.response;
  } else if (platform === "tiktok") {
    const r = await callTikTokApi({ action, conn: { accessToken: conn.accessToken, accountId: conn.accountId, accountName: conn.accountName }, campaign, budget, externalIdHint });
    status = r.ok ? "sent" : "failed";
    externalId = r.externalId;
    summary = r.summary;
    error = r.error;
    response = r.response;
  } else {
    // Google Ads — bruker REST-mutate via developer-token + refresh_token.
    const r = await callGoogleAdsApi({
      action,
      conn: { accessToken: conn.accessToken, refreshToken: conn.refreshToken, accountId: conn.accountId, accountName: conn.accountName },
      campaign,
      budget,
      externalIdHint,
      front: frontCtx,
    });
    status = r.ok ? "sent" : (r.skipped ? "skipped" : "failed");
    externalId = r.externalId;
    summary = r.summary;
    error = r.error;
    response = r.response;
  }

  const [logRow] = await db
    .insert(marketingPublishLog)
    .values({
      campaignId,
      platform,
      action,
      status,
      externalId,
      requestedBudget: budget ?? null,
      payload: { ...(payload ?? {}), response },
      responseSummary: summary,
      error,
      initiatedBy: userId,
    })
    .returning();

  return { status: logRow.status, externalId: logRow.externalId, summary, error: logRow.error };
}

// --------------------------------------------------------------
// Push-send-helper. Sender én push-melding til en abonnent.
// --------------------------------------------------------------
async function sendOnePush(
  endpoint: string,
  p256dh: string,
  auth: string,
  payload: { title: string; body: string; url?: string },
): Promise<{ ok: boolean; error?: string }> {
  const cfg = ensureWebPushConfigured();
  if (!cfg.ok) return { ok: false, error: cfg.reason };
  if (process.env.BLOCK_OUTBOUND_COMMS === "true") {
    console.warn(`[OUTBOUND BLOCKED] Push-varsel ikke sendt (dev-modus) → ${endpoint}`);
    return { ok: true };
  }
  try {
    await webpush.sendNotification(
      { endpoint, keys: { p256dh, auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 24 },
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function registerMarketingOrchestrationRoutes(app: Express): void {
  // ============================================================
  // 1. MARKETING FLOWS — versjonert flow-builder
  // ============================================================
  app.get("/api/admin/marketing/flows", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const search = (req.query.search as string)?.trim();
      const channel = (req.query.channel as string)?.trim();
      const cond = and(
        frontId ? or(eq(marketingFlows.frontId, frontId), isNull(marketingFlows.frontId)) : undefined,
        search ? ilike(marketingFlows.name, `%${search}%`) : undefined,
        channel ? sql`${channel} = ANY(${marketingFlows.channels})` : undefined,
      );
      const rows = await db
        .select()
        .from(marketingFlows)
        .where(cond)
        .orderBy(desc(marketingFlows.updatedAt))
        .limit(200);
      res.json({ rows, total: rows.length });
    } catch (err) {
      fail(res, "GET marketing/flows", err);
    }
  });

  app.get("/api/admin/marketing/flows/:id", requireAdmin, async (req, res) => {
    try {
      const [row] = await db.select().from(marketingFlows).where(eq(marketingFlows.id, req.params.id)).limit(1);
      if (!row) return res.status(404).json({ error: "Flow ikke funnet" });
      res.json(row);
    } catch (err) {
      fail(res, "GET marketing/flows/:id", err);
    }
  });

  app.post("/api/admin/marketing/flows", requireAdmin, async (req, res) => {
    try {
      const parsed = insertMarketingFlowSchema.safeParse({
        ...req.body,
        frontId: req.body.frontId ?? getFrontId(req),
      });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const [row] = await db.insert(marketingFlows).values(parsed.data).returning();
      await logAudit(req, "marketing_flow.create", "marketing_flow", row.id, {
        name: row.name,
        frontId: row.frontId,
        status: row.status,
      });
      res.status(201).json(row);
    } catch (err) {
      fail(res, "POST marketing/flows", err);
    }
  });

  app.patch("/api/admin/marketing/flows/:id", requireAdmin, async (req, res) => {
    try {
      const parsed = insertMarketingFlowSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      // Hvis status går fra draft til active, øker vi versjon.
      const [existing] = await db.select().from(marketingFlows).where(eq(marketingFlows.id, req.params.id)).limit(1);
      if (!existing) return res.status(404).json({ error: "Flow ikke funnet" });
      const wasDraft = existing.status === "draft";
      const isActivating = parsed.data.status === "active" || parsed.data.isActive === true;
      const nextVersion = wasDraft && isActivating ? existing.version + 1 : existing.version;
      const [row] = await db
        .update(marketingFlows)
        .set({ ...parsed.data, version: nextVersion, updatedAt: new Date() })
        .where(eq(marketingFlows.id, req.params.id))
        .returning();
      await logAudit(req, "marketing_flow.update", "marketing_flow", row.id, {
        fields: Object.keys(parsed.data),
        previousStatus: existing.status,
        nextStatus: row.status,
        nextVersion,
      });
      res.json(row);
    } catch (err) {
      fail(res, "PATCH marketing/flows/:id", err);
    }
  });

  app.delete("/api/admin/marketing/flows/:id", requireAdmin, async (req, res) => {
    try {
      await db.delete(marketingFlows).where(eq(marketingFlows.id, req.params.id));
      await logAudit(req, "marketing_flow.delete", "marketing_flow", req.params.id);
      res.status(204).end();
    } catch (err) {
      fail(res, "DELETE marketing/flows/:id", err);
    }
  });

  // ============================================================
  // 2. KAMPANJE-PUBLISERING (Meta / Google / TikTok)
  // ============================================================
  const publishSchema = z.object({
    platforms: z.array(z.enum(SUPPORTED_PLATFORMS)).min(1),
    budget: z.number().int().positive().optional(),
    notes: z.string().optional(),
  });

  app.post("/api/admin/marketing/campaigns/:id/publish", requireAdmin, async (req, res) => {
    try {
      const campaignId = req.params.id;
      const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const parsed = publishSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

      const userId = getUserId(req);
      const results = await Promise.all(
        parsed.data.platforms.map((platform) =>
          dispatchPlatformAction({
            campaignId,
            platform,
            action: "publish",
            budget: parsed.data.budget ?? campaign.budget ?? undefined,
            payload: { name: campaign.name, objective: campaign.objective, notes: parsed.data.notes ?? null },
            campaign: { id: campaign.id, name: campaign.name, objective: campaign.objective ?? null, frontId: campaign.frontId ?? null },
            userId,
          }),
        ),
      );

      // Oppdater kampanjen slik at status synker til "scheduled" om den var draft.
      if (campaign.status === "draft") {
        await db.update(adCampaigns).set({ status: "scheduled", updatedAt: new Date() }).where(eq(adCampaigns.id, campaignId));
      }

      await logAudit(req, "ad_campaign.publish", "ad_campaign", campaignId, {
        platforms: parsed.data.platforms,
        budget: parsed.data.budget ?? campaign.budget ?? null,
      });
      res.json({ campaignId, platforms: parsed.data.platforms, results });
    } catch (err) {
      fail(res, "POST marketing/campaigns/:id/publish", err);
    }
  });

  const budgetSchema = z.object({
    platform: z.enum(SUPPORTED_PLATFORMS).optional(),
    budget: z.number().int().positive(),
  });

  app.post("/api/admin/marketing/campaigns/:id/budget", requireAdmin, async (req, res) => {
    try {
      const campaignId = req.params.id;
      const [campaign] = await db.select().from(adCampaigns).where(eq(adCampaigns.id, campaignId)).limit(1);
      if (!campaign) return res.status(404).json({ error: "Kampanje ikke funnet" });

      const parsed = budgetSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const userId = getUserId(req);

      const platforms: Platform[] = parsed.data.platform
        ? [parsed.data.platform]
        : (SUPPORTED_PLATFORMS.filter((p) => p === campaign.platform) as Platform[]);
      const targetPlatforms = platforms.length > 0 ? platforms : (["meta"] as Platform[]);

      // Slå opp siste externalId per platform fra publish-loggen — brukes for å
      // adressere riktig ekstern kampanje i Meta/TikTok ved budget_update.
      const externalIdByPlatform = new Map<Platform, string | null>();
      for (const platform of targetPlatforms) {
        const [last] = await db
          .select()
          .from(marketingPublishLog)
          .where(and(eq(marketingPublishLog.campaignId, campaignId), eq(marketingPublishLog.platform, platform)))
          .orderBy(desc(marketingPublishLog.createdAt))
          .limit(1);
        externalIdByPlatform.set(platform, last?.externalId ?? null);
      }

      const results = await Promise.all(
        targetPlatforms.map((platform) =>
          dispatchPlatformAction({
            campaignId,
            platform,
            action: "budget_update",
            budget: parsed.data.budget,
            payload: { previousBudget: campaign.budget ?? null },
            externalIdHint: externalIdByPlatform.get(platform) ?? null,
            campaign: { id: campaign.id, name: campaign.name, objective: campaign.objective ?? null, frontId: campaign.frontId ?? null },
            userId,
          }),
        ),
      );

      // Oppdater lokal budsjett så UI er konsistent umiddelbart.
      await db.update(adCampaigns).set({ budget: parsed.data.budget, updatedAt: new Date() }).where(eq(adCampaigns.id, campaignId));

      await logAudit(req, "ad_campaign.budget_update", "ad_campaign", campaignId, {
        previousBudget: campaign.budget ?? null,
        budget: parsed.data.budget,
        platforms: targetPlatforms,
      });
      res.json({ campaignId, budget: parsed.data.budget, results });
    } catch (err) {
      fail(res, "POST marketing/campaigns/:id/budget", err);
    }
  });

  app.get("/api/admin/marketing/campaigns/:id/publish-log", requireAdmin, async (req, res) => {
    try {
      const rows = await db
        .select()
        .from(marketingPublishLog)
        .where(eq(marketingPublishLog.campaignId, req.params.id))
        .orderBy(desc(marketingPublishLog.createdAt))
        .limit(50);
      res.json({ rows });
    } catch (err) {
      fail(res, "GET marketing/campaigns/:id/publish-log", err);
    }
  });

  // ============================================================
  // 3. PUSH-KANAL — VAPID-status, abonnementer, test-send
  // ============================================================
  app.get("/api/admin/marketing/push/status", requireAdmin, async (_req, res) => {
    try {
      const cfg = ensureWebPushConfigured();
      const [{ count }] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.isActive, true));
      const publicKey = process.env.VAPID_PUBLIC_KEY ?? null;
      res.json({
        configured: cfg.ok,
        reason: cfg.ok ? null : cfg.reason,
        publicKey,
        activeSubscribers: count ?? 0,
      });
    } catch (err) {
      fail(res, "GET marketing/push/status", err);
    }
  });

  // Endepunkt for fronten — ingen requireAdmin. customerId tas KUN fra
  // sesjonen (req.session.customerId via customer-portal-login). Klienten
  // kan ikke selv velge customerId — det forhindrer at en angriper binder
  // sin egen push-subscription til en fremmed kunde og kaprer varsler.
  app.post("/api/marketing/push/subscribe", async (req, res) => {
    try {
      const schema = z.object({
        endpoint: z.string().url(),
        keys: z.object({ p256dh: z.string(), auth: z.string() }),
        topics: z.array(z.string()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      const userAgent = req.headers["user-agent"] ?? null;
      const sessionCustomerId = req.session?.customerId ?? null;
      const insert = insertPushSubscriptionSchema.parse({
        customerId: sessionCustomerId,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        userAgent,
        topics: parsed.data.topics ?? [],
        isActive: true,
      });
      const [row] = await db
        .insert(pushSubscriptions)
        .values(insert)
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            customerId: insert.customerId ?? null,
            p256dh: insert.p256dh,
            auth: insert.auth,
            userAgent: insert.userAgent ?? null,
            topics: insert.topics ?? [],
            isActive: true,
            lastSeenAt: new Date(),
          },
        })
        .returning();
      res.status(201).json({ id: row.id });
    } catch (err) {
      fail(res, "POST marketing/push/subscribe", err);
    }
  });

  app.post("/api/marketing/push/unsubscribe", async (req, res) => {
    try {
      const schema = z.object({ endpoint: z.string().url() });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
      await db
        .update(pushSubscriptions)
        .set({ isActive: false })
        .where(eq(pushSubscriptions.endpoint, parsed.data.endpoint));
      res.status(204).end();
    } catch (err) {
      fail(res, "POST marketing/push/unsubscribe", err);
    }
  });

  app.post("/api/admin/marketing/push/test", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        title: z.string().min(1),
        body: z.string().min(1),
        url: z.string().optional(),
        endpoint: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

      // Send til én angitt endpoint, ellers til siste aktive abonnent.
      let target;
      if (parsed.data.endpoint) {
        const [row] = await db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.endpoint, parsed.data.endpoint))
          .limit(1);
        target = row;
      } else {
        const [row] = await db
          .select()
          .from(pushSubscriptions)
          .where(eq(pushSubscriptions.isActive, true))
          .orderBy(desc(pushSubscriptions.lastSeenAt))
          .limit(1);
        target = row;
      }
      if (!target) {
        return res.status(404).json({ error: "Ingen aktiv push-abonnent funnet." });
      }
      const result = await sendOnePush(target.endpoint, target.p256dh, target.auth, {
        title: parsed.data.title,
        body: parsed.data.body,
        url: parsed.data.url,
      });
      if (!result.ok) {
        return res.status(502).json({ error: result.error ?? "Push-sending feilet." });
      }
      await logAudit(req, "marketing_push.test_send", "push_subscription", target.id, {
        endpoint: target.endpoint,
        title: parsed.data.title,
      });
      res.json({ sent: true, endpoint: target.endpoint });
    } catch (err) {
      fail(res, "POST marketing/push/test", err);
    }
  });

  // ============================================================
  // 4. CROSS-CHANNEL SEND
  // ============================================================
  app.get("/api/admin/marketing/cross-channel", requireAdmin, async (req, res) => {
    try {
      const frontId = getFrontId(req);
      const cond = frontId
        ? or(eq(crossChannelSends.frontId, frontId), isNull(crossChannelSends.frontId))
        : undefined;
      const rows = await db
        .select()
        .from(crossChannelSends)
        .where(cond)
        .orderBy(desc(crossChannelSends.createdAt))
        .limit(50);
      res.json({ rows });
    } catch (err) {
      fail(res, "GET marketing/cross-channel", err);
    }
  });

  app.post("/api/admin/marketing/cross-channel/preview", requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        audienceSegmentId: z.string().optional().nullable(),
        priority: z.array(z.enum(["push", "email", "sms"])).min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

      // Tell bruttoreach pr kanal. Bruker en enkel heuristikk:
      // - push  → antall aktive push-subs
      // - email → antall kunder med email
      // - sms   → antall kunder med phone
      let audienceSize = 0;
      if (parsed.data.audienceSegmentId) {
        const [seg] = await db
          .select()
          .from(audienceSegments)
          .where(eq(audienceSegments.id, parsed.data.audienceSegmentId))
          .limit(1);
        audienceSize = seg?.estimatedSize ?? 0;
      } else {
        const [{ count }] = await db.select({ count: sql<number>`count(*)::int` }).from(customers);
        audienceSize = count ?? 0;
      }

      const [{ pushCount }] = await db
        .select({ pushCount: sql<number>`count(*)::int` })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.isActive, true));
      const [{ emailCount }] = await db
        .select({ emailCount: sql<number>`count(*)::int` })
        .from(customers)
        .where(sql`${customers.email} is not null and ${customers.email} <> ''`);
      const [{ smsCount }] = await db
        .select({ smsCount: sql<number>`count(*)::int` })
        .from(customers)
        .where(sql`${customers.phone} is not null and ${customers.phone} <> ''`);

      const pushTotal = pushCount ?? 0;
      const emailTotal = emailCount ?? 0;
      const smsTotal = smsCount ?? 0;
      const reach = {
        push: Math.min(pushTotal, audienceSize || pushTotal),
        email: Math.min(emailTotal, audienceSize || emailTotal),
        sms: Math.min(smsTotal, audienceSize || smsTotal),
      };

      // Fanout-preview basert på prioritets-rekkefølgen.
      const fanout: Record<string, number> = { push: 0, email: 0, sms: 0 };
      let remaining = audienceSize;
      const usedPerChannel: Record<string, number> = { push: reach.push, email: reach.email, sms: reach.sms };
      for (const ch of parsed.data.priority) {
        if (remaining <= 0) break;
        const take = Math.min(remaining, usedPerChannel[ch] ?? 0);
        fanout[ch] = take;
        remaining -= take;
      }

      res.json({ audienceSize, reach, fanout, unreached: Math.max(0, remaining) });
    } catch (err) {
      fail(res, "POST marketing/cross-channel/preview", err);
    }
  });

  app.post("/api/admin/marketing/cross-channel/send", requireAdmin, async (req, res) => {
    try {
      const schema = insertCrossChannelSendSchema.extend({
        message: z.object({
          push: z.object({ title: z.string(), body: z.string(), url: z.string().optional() }).optional(),
          email: z.object({ subject: z.string(), html: z.string().optional(), text: z.string().optional() }).optional(),
          sms: z.object({ body: z.string() }).optional(),
        }),
        priority: z.array(z.enum(["push", "email", "sms"])).min(1),
      });
      const parsed = schema.safeParse({
        ...req.body,
        frontId: req.body.frontId ?? getFrontId(req),
        initiatedBy: getUserId(req),
      });
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

      // Lagre raden først som "sending".
      const [row] = await db
        .insert(crossChannelSends)
        .values({ ...parsed.data, status: "sending" })
        .returning();

      const result = await runCrossChannelDispatch({
        sendId: row.id,
        message: parsed.data.message,
        priority: parsed.data.priority,
        audienceSegmentId: parsed.data.audienceSegmentId ?? null,
      });

      const [updated] = await db
        .update(crossChannelSends)
        .set({
          status: "sent",
          totalReached: result.totalReached,
          channelStats: result.channelStats,
          sentAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(crossChannelSends.id, row.id))
        .returning();

      await logAudit(req, "marketing_cross_channel.send", "cross_channel_send", row.id, {
        priority: parsed.data.priority,
        audienceSegmentId: parsed.data.audienceSegmentId ?? null,
        totalReached: result.totalReached,
      });
      res.status(201).json(updated);
    } catch (err) {
      fail(res, "POST marketing/cross-channel/send", err);
    }
  });

  // Manuell kjøring av en flow — eksekverer e-post/SMS/push-noder
  // i rekkefølge mot mottakerne i `recipientCustomerIds`. Tidsmessige
  // noder (Vent) hoppes over i v1; full scheduler kommer senere.
  app.post("/api/admin/marketing/flows/:id/run", requireAdmin, async (req, res) => {
    try {
      const [flow] = await db.select().from(marketingFlows).where(eq(marketingFlows.id, req.params.id)).limit(1);
      if (!flow) return res.status(404).json({ error: "Flow ikke funnet" });
      if (!flow.isActive && flow.status !== "active") {
        return res.status(400).json({ error: "Flow må være aktiv for å kjøres" });
      }
      const schema = z.object({
        recipientCustomerIds: z.array(z.string()).optional(),
        limit: z.number().int().positive().max(2000).optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

      type FlowNode = { id: string; kind: string; config?: Record<string, unknown> };
      type FlowEdge = { from: string; to: string; branch?: string };
      const def = (flow.definition as { nodes?: FlowNode[]; edges?: FlowEdge[] } | null);
      const nodes: FlowNode[] = Array.isArray(def?.nodes) ? def!.nodes! : [];
      const edges: FlowEdge[] = Array.isArray(def?.edges) ? def!.edges! : [];
      const nodeById = new Map(nodes.map((n) => [n.id, n]));

      // Resolve recipients.
      const recipientIds = parsed.data.recipientCustomerIds && parsed.data.recipientCustomerIds.length > 0
        ? parsed.data.recipientCustomerIds
        : (await db
            .select({ id: customers.id })
            .from(customers)
            .where(sql`${customers.isBlocked} = false`)
            .limit(parsed.data.limit ?? 200))
            .map((r) => r.id);

      const stats: Record<string, { ok: number; failed: number; skipped: number }> = {
        email: { ok: 0, failed: 0, skipped: 0 },
        sms: { ok: 0, failed: 0, skipped: 0 },
        push: { ok: 0, failed: 0, skipped: 0 },
      };
      const trace: Array<{ nodeId: string; kind: string; note: string }> = [];

      // Walk graf for hver mottaker. Vi følger edges fra trigger; hvis det
      // ikke finnes edges (eldre flows), faller vi tilbake til node-rekkefølge.
      function nextEdgesFrom(nodeId: string, branch?: string): FlowEdge[] {
        const all = edges.filter((e) => e.from === nodeId);
        if (branch) {
          const matching = all.filter((e) => (e.branch ?? "default") === branch);
          return matching.length > 0 ? matching : all;
        }
        return all;
      }

      async function runForRecipient(cid: string) {
        // Velg start-node: 'trigger' hvis finnes, ellers første node.
        const start = nodes.find((n) => n.kind === "trigger") ?? nodes[0];
        if (!start) return;
        const visited = new Set<string>();
        const stack: Array<{ id: string }> = [{ id: start.id }];
        const MAX_STEPS = 100; let steps = 0;
        while (stack.length > 0 && steps++ < MAX_STEPS) {
          const cur = stack.shift()!;
          if (visited.has(cur.id)) continue;
          visited.add(cur.id);
          const node = nodeById.get(cur.id);
          if (!node) continue;
          const cfg = (node.config ?? {}) as Record<string, unknown>;
          let branch: string | undefined;

          if (node.kind === "slutt") {
            trace.push({ nodeId: node.id, kind: node.kind, note: "ferdig" });
            return;
          }
          if (node.kind === "vent") {
            // Tidsforsinkelse — i v1 logges den men kjøres umiddelbart.
            // Bakgrunns-scheduler er egen oppgave (#473).
            trace.push({ nodeId: node.id, kind: node.kind, note: `vent ${cfg.delayHours ?? 0}t (hoppet i v1)` });
          } else if (node.kind === "betingelse") {
            // Enkel evaluering: cfg.field + cfg.op + cfg.value mot kunden.
            // Default: "true"-gren hvis ingen regler er satt.
            branch = await evalCondition(cid, cfg) ? "true" : "false";
            trace.push({ nodeId: node.id, kind: node.kind, note: `betingelse=${branch}` });
          } else if (node.kind === "splitt") {
            const ratio = Number(cfg.ratio ?? 50);
            branch = Math.random() * 100 < ratio ? "a" : "b";
            trace.push({ nodeId: node.id, kind: node.kind, note: `splitt=${branch}` });
          } else if (node.kind === "epost" || node.kind === "sms" || node.kind === "push") {
            const channel: ChannelKey = node.kind === "epost" ? "email" : (node.kind as "sms" | "push");
            const r = await sendToRecipient(cid, channel, {
              email: node.kind === "epost" ? { subject: String(cfg.subject ?? flow.name), html: cfg.html as string | undefined, text: cfg.text as string | undefined } : undefined,
              sms: node.kind === "sms" ? { body: String(cfg.body ?? "") } : undefined,
              push: node.kind === "push" ? { title: String(cfg.title ?? flow.name), body: String(cfg.body ?? ""), url: cfg.url as string | undefined } : undefined,
            });
            if (r.kind === "ok") stats[r.channel].ok += 1;
            else if (r.kind === "failed") stats[r.channel].failed += 1;
            else stats[r.channel ?? channel].skipped += 1;
          }

          const outs = nextEdgesFrom(node.id, branch);
          if (outs.length > 0) {
            for (const e of outs) stack.push({ id: e.to });
          } else if (edges.length === 0) {
            // Fallback for flows uten edges: gå til neste node i array.
            const idx = nodes.findIndex((n) => n.id === node.id);
            const next = nodes[idx + 1];
            if (next) stack.push({ id: next.id });
          }
        }
      }

      async function evalCondition(cid: string, cfg: Record<string, unknown>): Promise<boolean> {
        const field = String(cfg.field ?? "");
        if (!field) return true;
        const [c] = await db.select().from(customers).where(eq(customers.id, cid)).limit(1);
        if (!c) return false;
        const value = (c as any)[field];
        const op = String(cfg.op ?? "exists");
        if (op === "exists") return value != null && value !== "";
        if (op === "equals") return String(value) === String(cfg.value ?? "");
        if (op === "contains") return String(value ?? "").includes(String(cfg.value ?? ""));
        return true;
      }

      for (const cid of recipientIds) {
        await runForRecipient(cid);
      }

      await db
        .update(marketingFlows)
        .set({ lastRunAt: new Date(), updatedAt: new Date() })
        .where(eq(marketingFlows.id, flow.id));

      res.json({ flowId: flow.id, recipients: recipientIds.length, stats, traceSample: trace.slice(0, 50) });
    } catch (err) {
      fail(res, "POST marketing/flows/:id/run", err);
    }
  });
}

// ----------------------------------------------------------------
// Cross-channel dispatcher med ekte per-mottaker fallback.
// For hver mottaker går vi gjennom prioritets-listen (push→email→sms
// eller hva admin valgte) og prøver første kanal hvor mottakeren har
// kontaktinfo. Resultatet teller pr kanal + total reached.
// ----------------------------------------------------------------
type ChannelKey = "push" | "email" | "sms";
interface CrossChannelMessages {
  push?: { title: string; body: string; url?: string };
  email?: { subject: string; html?: string; text?: string };
  sms?: { body: string };
}

type SendOutcome =
  | { kind: "ok"; channel: ChannelKey }
  | { kind: "failed"; channel: ChannelKey; error: string }
  | { kind: "skipped"; channel: ChannelKey | null; reason: string };

async function sendToRecipient(
  customerId: string,
  preferredChannel: ChannelKey,
  message: CrossChannelMessages,
): Promise<SendOutcome> {
  const [cust] = await db.select().from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!cust) return { kind: "skipped", channel: preferredChannel, reason: "ukjent kunde" };

  if (preferredChannel === "push" && message.push) {
    const subs = await db
      .select()
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.customerId, customerId), eq(pushSubscriptions.isActive, true)))
      .limit(5);
    if (subs.length === 0) return { kind: "skipped", channel: "push", reason: "ingen push-subscription" };
    let lastErr = "";
    for (const s of subs) {
      const r = await sendOnePush(s.endpoint, s.p256dh, s.auth, message.push);
      if (r.ok) return { kind: "ok", channel: "push" };
      lastErr = r.error ?? "ukjent feil";
    }
    return { kind: "failed", channel: "push", error: lastErr };
  }
  if (preferredChannel === "email" && message.email) {
    if (!cust.email) return { kind: "skipped", channel: "email", reason: "kunde mangler email" };
    const r = await (await import("../email")).sendGenericEmail({
      to: cust.email,
      recipientName: [cust.firstName, cust.lastName].filter(Boolean).join(" ") || undefined,
      subject: message.email.subject,
      html: message.email.html,
      text: message.email.text,
      type: "marketing_cross_channel",
    });
    return r.ok ? { kind: "ok", channel: "email" } : { kind: "failed", channel: "email", error: r.error ?? "ukjent feil" };
  }
  if (preferredChannel === "sms" && message.sms) {
    if (!cust.phone) return { kind: "skipped", channel: "sms", reason: "kunde mangler telefon" };
    const r = await (await import("../sms")).sendGenericSms({
      to: cust.phone,
      body: message.sms.body,
      recipientName: [cust.firstName, cust.lastName].filter(Boolean).join(" ") || undefined,
      type: "marketing_cross_channel",
    });
    return r.ok ? { kind: "ok", channel: "sms" } : { kind: "failed", channel: "sms", error: r.error ?? "ukjent feil" };
  }
  return { kind: "skipped", channel: preferredChannel, reason: "ingen melding for kanal" };
}

async function runCrossChannelDispatch(opts: {
  sendId: string;
  message: CrossChannelMessages;
  priority: ChannelKey[];
  audienceSegmentId: string | null;
}): Promise<{ totalReached: number; channelStats: Record<string, { sent: number; failed: number; skipped: number }> }> {
  // Resolve recipients. Hvis segment-id er gitt, bruk segment-service for
  // å få faktiske medlemmer — ellers fall tilbake til alle ikke-blokkerte
  // kunder (admin valgte "Hele kundebasen" i wizardet).
  let recipientIds: string[] = [];
  if (opts.audienceSegmentId) {
    const [seg] = await db
      .select()
      .from(audienceSegments)
      .where(eq(audienceSegments.id, opts.audienceSegmentId))
      .limit(1);
    if (!seg) {
      throw new Error(`Målgruppe ${opts.audienceSegmentId} finnes ikke`);
    }
    const { querySegmentCustomers } = await import("../services/segment-service");
    const segmentCustomers = await querySegmentCustomers(seg.rules, false);
    // querySegmentCustomers returnerer rader med `phone`-kolonne — vi
    // joiner mot customers-tabellen for å få customerId for fallback-logikken.
    const phones = Array.from(new Set(segmentCustomers.map((r: any) => r.phone).filter(Boolean)));
    if (phones.length === 0) {
      return { totalReached: 0, channelStats: { push: { sent: 0, failed: 0, skipped: 0 }, email: { sent: 0, failed: 0, skipped: 0 }, sms: { sent: 0, failed: 0, skipped: 0 } } };
    }
    const matched = await db
      .select({ id: customers.id })
      .from(customers)
      .where(and(sql`${customers.isBlocked} = false`, inArray(customers.phone, phones)))
      .limit(5000);
    recipientIds = matched.map((r) => r.id);
  } else {
    recipientIds = (
      await db
        .select({ id: customers.id })
        .from(customers)
        .where(sql`${customers.isBlocked} = false`)
        .limit(2000)
    ).map((r) => r.id);
  }

  const stats: Record<ChannelKey, { sent: number; failed: number; skipped: number }> = {
    push: { sent: 0, failed: 0, skipped: 0 },
    email: { sent: 0, failed: 0, skipped: 0 },
    sms: { sent: 0, failed: 0, skipped: 0 },
  };
  let totalReached = 0;

  for (const cid of recipientIds) {
    let reached = false;
    for (const ch of opts.priority) {
      const r = await sendToRecipient(cid, ch, opts.message);
      if (r.kind === "ok") {
        stats[r.channel].sent += 1;
        reached = true;
        break;
      }
      if (r.kind === "failed") {
        stats[r.channel].failed += 1;
        // fall gjennom til neste kanal
      } else if (r.channel) {
        stats[r.channel].skipped += 1;
      }
    }
    if (reached) totalReached += 1;
  }

  return { totalReached, channelStats: stats };
}
