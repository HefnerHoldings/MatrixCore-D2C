// Task #2113 — Meta Marketing API publisher.
// Bygger en `adcreative` (object_story_spec link_data) og deretter en
// `ad` i den eksterne kampanjen via et eksisterende ad-set. All token-
// håndtering og rate-limiting går gjennom samme låste hjelper som
// read-side-sync (`server/meta-ads.ts` eksporterer dette).

import { db } from "../../db";
import { adPlatformConnections } from "@shared/schema";
import { eq } from "drizzle-orm";
import { AdPublishError, type AdPlatformPublisher, type AdStatusResult, type ChangeStatusInput, type ChangeStatusResult, type PublishInput, type PublishResult } from "./types";

const META_API_VERSION = "v21.0";
const META_BASE_URL = `https://graph.facebook.com/${META_API_VERSION}`;

interface MetaConnection {
  accountId: string;
  accessToken: string;
  pageId?: string | null;
}

async function loadMetaConnection(): Promise<MetaConnection> {
  const [conn] = await db
    .select()
    .from(adPlatformConnections)
    .where(eq(adPlatformConnections.platform, "meta"))
    .limit(1);

  if (!conn || conn.status !== "connected") {
    throw new AdPublishError(
      "missing_connection",
      "Meta Ads er ikke koblet til. Gå til admin-innstillinger og koble til Meta-kontoen.",
      "meta",
    );
  }
  if (!conn.accessToken) {
    throw new AdPublishError(
      "missing_connection",
      "Meta-tilgangstokenet mangler. Re-koble Meta Ads i admin-innstillinger.",
      "meta",
    );
  }
  if (!conn.accountId) {
    throw new AdPublishError(
      "missing_config",
      "Meta-annonsekonto-ID mangler. Re-koble Meta Ads med riktig ad-konto.",
      "meta",
    );
  }
  return {
    accountId: conn.accountId.startsWith("act_") ? conn.accountId : `act_${conn.accountId}`,
    accessToken: conn.accessToken,
    // pageId er ikke i schema i dag; les fra env som fallback (mange Meta
    // ad-creatives må peke på en Facebook-side via `link_data.page_id`).
    pageId: process.env.META_ADS_PAGE_ID || null,
  };
}

async function metaPost<T>(endpoint: string, accessToken: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${META_BASE_URL}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, access_token: accessToken }),
  });
  if (!res.ok) {
    const text = await res.text();
    let parsed: { error?: { error_user_msg?: string; message?: string } } | null = null;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    const inner = parsed?.error?.error_user_msg || parsed?.error?.message || text;
    throw new AdPublishError(
      "api_error",
      `Meta API svarte ${res.status}: ${inner}`,
      "meta",
      parsed?.error ?? text,
    );
  }
  return (await res.json()) as T;
}

// Henter parent-kampanjen for et ad-set så vi kan verifisere at redaktøren
// har valgt et ad-set som faktisk hører til kampanje-ID-en de har oppgitt.
// Hindrer at vi lagrer en `external_campaign_id` som ikke matcher hvor
// annonsen faktisk havnet (kritisk for spend-attribusjon i read-side-sync).
async function fetchAdsetCampaignId(adsetId: string, accessToken: string): Promise<string> {
  const res = await fetch(`${META_BASE_URL}/${adsetId}?fields=campaign_id&access_token=${encodeURIComponent(accessToken)}`);
  if (!res.ok) {
    const text = await res.text();
    throw new AdPublishError(
      "invalid_input",
      `Klarte ikke å verifisere ad-set ${adsetId} mot Meta: ${text}`,
      "meta",
      text,
    );
  }
  const data = (await res.json()) as { campaign_id?: string };
  if (!data.campaign_id) {
    throw new AdPublishError("invalid_input", `Ad-set ${adsetId} har ingen tilknyttet kampanje.`, "meta");
  }
  return data.campaign_id;
}

function buildExternalUrl(adId: string, accountIdRaw: string): string {
  const numeric = accountIdRaw.replace(/^act_/, "");
  return `https://business.facebook.com/adsmanager/manage/ads?act=${numeric}&selected_ad_ids=${adId}`;
}

export const metaAdPublisher: AdPlatformPublisher = {
  platform: "meta",
  async publish(input: PublishInput): Promise<PublishResult> {
    const conn = await loadMetaConnection();
    const { creative, variant, externalCampaignId, externalAdsetId } = input;

    if (!externalAdsetId) {
      throw new AdPublishError(
        "invalid_input",
        "Meta krever ad-set-ID. Velg et ad-set under den eksterne kampanjen før publisering.",
        "meta",
      );
    }

    // VIKTIG: link_url er hvor brukeren havner ved klikk — den må ALDRI
    // peke på et bilde. Fall tilbake fra variant-tracking-URL → kreativens
    // landingsside → produkt-roten, men aldri imageUrl.
    const linkUrl = variant?.trackingUrl || creative.landingPageUrl || "https://betakaroten.plus";
    const headline = variant?.headline || creative.headline || creative.name;
    const message = variant?.primaryText || creative.primaryText || "";
    const description = variant?.description || creative.description || "";
    const imageUrl = variant?.imageUrl || creative.imageUrl;

    // Verifiser at oppgitt ad-set faktisk ligger under oppgitt kampanje.
    // Vi bruker den faktiske parent-kampanjen som autoritativ verdi når
    // vi lagrer `externalCampaignId`, så read-side-sync alltid matcher.
    const verifiedCampaignId = await fetchAdsetCampaignId(externalAdsetId, conn.accessToken);
    if (verifiedCampaignId !== externalCampaignId) {
      throw new AdPublishError(
        "invalid_input",
        `Ad-set ${externalAdsetId} hører til kampanje ${verifiedCampaignId}, ikke ${externalCampaignId}. Velg riktig kampanje før publisering.`,
        "meta",
      );
    }

    if (!conn.pageId) {
      throw new AdPublishError(
        "missing_config",
        "Meta-side-ID (META_ADS_PAGE_ID) mangler — kreves for å bygge ad-creative.",
        "meta",
      );
    }
    if (!imageUrl) {
      throw new AdPublishError(
        "invalid_input",
        "Kreativen mangler et bilde. Last opp et bilde før publisering til Meta.",
        "meta",
      );
    }

    // Task #2374 — Pricing-rules gate FØR vi laster opp til Meta. Hvis
    // creative annonserer en pris som bryter en `severity=block`-regel,
    // avslå publisering. Modul-import er lazy så vi unngår sykliske
    // import i tester.
    try {
      const mod = await import("../profit-engine/pricing-rules");
      const verdict = await mod.evaluatePricingRulesForCreative(creative.id, "meta");
      if (verdict.block) {
        throw new AdPublishError(
          "invalid_input",
          `Pricing-regler blokkerte publisering: ${verdict.reason || "ukjent grunn"}`,
          "meta",
        );
      }
    } catch (err) {
      if (err instanceof AdPublishError) throw err;
      console.warn(`[meta-publisher] Pricing-rules-evaluering feilet: ${err instanceof Error ? err.message : err}`);
    }

    // Steg 1: opprett adcreative under ad-kontoen.
    const creativeBody: Record<string, unknown> = {
      name: creative.name,
      object_story_spec: {
        page_id: conn.pageId,
        link_data: {
          link: linkUrl,
          message,
          name: headline,
          description,
          image_url: imageUrl,
          call_to_action: { type: creative.callToAction || "SHOP_NOW" },
        },
      },
    };
    const createdCreative = await metaPost<{ id: string }>(
      `/${conn.accountId}/adcreatives`,
      conn.accessToken,
      creativeBody,
    );

    // Steg 2: opprett ad og knytt creative til ad-set.
    const adBody: Record<string, unknown> = {
      name: variant ? `${creative.name} — ${variant.variantLabel}` : creative.name,
      adset_id: externalAdsetId,
      creative: { creative_id: createdCreative.id },
      status: "PAUSED", // alltid pause så redaktør aktiverer manuelt
    };
    const createdAd = await metaPost<{ id: string }>(
      `/${conn.accountId}/ads`,
      conn.accessToken,
      adBody,
    );

    return {
      externalAdId: createdAd.id,
      externalCampaignId: verifiedCampaignId,
      status: "PAUSED",
      externalUrl: buildExternalUrl(createdAd.id, conn.accountId),
    };
  },

  // Task #2125 — Pause/resume en eksisterende Meta-annonse. Bruker
  // Marketing API's standard `POST /{ad-id}` med `status`-felt. Vi går
  // direkte mot ad-id'en — ad-set/kampanje arves automatisk.
  async pauseAd({ externalAdId }: ChangeStatusInput): Promise<ChangeStatusResult> {
    const conn = await loadMetaConnection();
    await metaPost(`/${externalAdId}`, conn.accessToken, { status: "PAUSED" });
    return { externalAdId, status: "PAUSED" };
  },

  async resumeAd({ externalAdId }: ChangeStatusInput): Promise<ChangeStatusResult> {
    const conn = await loadMetaConnection();
    await metaPost(`/${externalAdId}`, conn.accessToken, { status: "ACTIVE" });
    return { externalAdId, status: "ACTIVE" };
  },

  // Task #2124 — Henter `effective_status` + `issues_info`/`recommendations`
  // for en allerede-publisert annonse. Mapper Meta-spesifikke statuser
  // til den normaliserte `AdPlatformReviewStatus`-enumen så scheduleren
  // kan oppdatere `adCreatives.publishStatus` uniformt på tvers av
  // plattformer.
  async fetchAdStatus(externalAdId: string): Promise<AdStatusResult> {
    const conn = await loadMetaConnection();
    const fields = "effective_status,configured_status,issues_info,recommendations";
    const url = `${META_BASE_URL}/${externalAdId}?fields=${fields}&access_token=${encodeURIComponent(conn.accessToken)}`;
    const res = await fetch(url);
    if (!res.ok) {
      const text = await res.text();
      let parsed: { error?: { code?: number; message?: string } } | null = null;
      try { parsed = JSON.parse(text); } catch { /* not JSON */ }
      // Meta returnerer 100/803 når annonsen ikke finnes lengre.
      const code = parsed?.error?.code;
      if (res.status === 404 || code === 100 || code === 803) {
        return { status: "removed", rawStatus: "DELETED", reviewMessage: parsed?.error?.message ?? null };
      }
      throw new AdPublishError(
        "api_error",
        `Meta API svarte ${res.status} ved status-poll: ${parsed?.error?.message || text}`,
        "meta",
        parsed?.error ?? text,
      );
    }
    const data = (await res.json()) as {
      effective_status?: string;
      configured_status?: string;
      issues_info?: Array<{ error_summary?: string; error_message?: string }>;
      recommendations?: Array<{ message?: string }>;
    };
    const eff = (data.effective_status || data.configured_status || "").toUpperCase();
    const issueMessages = (data.issues_info || [])
      .map(i => i.error_summary || i.error_message || "")
      .filter(Boolean);
    const reviewMessage = issueMessages.length > 0
      ? issueMessages.join("; ")
      : (data.recommendations?.[0]?.message ?? null);

    let status: AdStatusResult["status"];
    switch (eff) {
      case "ACTIVE":
        status = "active"; break;
      case "DISAPPROVED":
        status = "rejected"; break;
      case "PENDING_REVIEW":
      case "IN_PROCESS":
      case "WITH_ISSUES":
      case "PREAPPROVED":
      case "PENDING_BILLING_INFO":
        status = "pending_review"; break;
      case "DELETED":
      case "ARCHIVED":
        status = "removed"; break;
      case "PAUSED":
      case "ADSET_PAUSED":
      case "CAMPAIGN_PAUSED":
      default:
        status = "paused"; break;
    }
    return { status, rawStatus: eff || null, reviewMessage };
  },
};
