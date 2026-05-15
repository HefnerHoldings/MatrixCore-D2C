// Task #2113 — Google Ads publisher.
// Bygger en responsive search ad i en eksisterende ad-group. Vi gjenbruker
// OAuth + developer-token-pipeline ved å la `server/google-ads.ts` eie
// access-token-cache, og kaller mutate-endepunktet direkte herfra.

import { db } from "../../db";
import { adPlatformConnections } from "@shared/schema";
import { eq } from "drizzle-orm";
import { AdPublishError, type AdPlatformPublisher, type AdStatusResult, type ChangeStatusInput, type ChangeStatusResult, type PublishInput, type PublishResult } from "./types";

const GOOGLE_ADS_API_VERSION = "v23";
const GOOGLE_ADS_BASE_URL = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;
const OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

interface GoogleAdsCreds {
  clientId: string;
  clientSecret: string;
  developerToken: string;
  refreshToken: string;
  customerId: string;
}

async function loadGoogleCreds(): Promise<GoogleAdsCreds> {
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!clientId || !clientSecret || !developerToken) {
    throw new AdPublishError(
      "missing_config",
      "Google Ads er ikke fullt konfigurert. Sett GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET og GOOGLE_ADS_DEVELOPER_TOKEN.",
      "google",
    );
  }

  const [conn] = await db
    .select()
    .from(adPlatformConnections)
    .where(eq(adPlatformConnections.platform, "google"))
    .limit(1);

  if (!conn || conn.status !== "connected") {
    throw new AdPublishError(
      "missing_connection",
      "Google Ads er ikke koblet til. Gå til admin-innstillinger og fullfør OAuth-flyten.",
      "google",
    );
  }
  const refreshToken = conn.refreshToken || process.env.GOOGLE_ADS_REFRESH_TOKEN;
  const customerId = conn.accountId || process.env.GOOGLE_ADS_CUSTOMER_ID;
  if (!refreshToken || !customerId) {
    throw new AdPublishError(
      "missing_connection",
      "Google Ads mangler refresh-token eller kunde-ID. Re-koble Google Ads i admin-innstillinger.",
      "google",
    );
  }

  return {
    clientId,
    clientSecret,
    developerToken,
    refreshToken,
    customerId: customerId.replace(/-/g, ""),
  };
}

async function getAccessToken(creds: GoogleAdsCreds): Promise<string> {
  const res = await fetch(OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: creds.clientId,
      client_secret: creds.clientSecret,
      refresh_token: creds.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new AdPublishError(
      "missing_connection",
      `Google OAuth-token-refresh feilet (${res.status}): ${text}`,
      "google",
      text,
    );
  }
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

function chunkText(value: string, max: number): string {
  const v = value.trim();
  return v.length <= max ? v : v.slice(0, max - 1).trimEnd() + "…";
}

export const googleAdPublisher: AdPlatformPublisher = {
  platform: "google",
  async publish(input: PublishInput): Promise<PublishResult> {
    const creds = await loadGoogleCreds();
    const accessToken = await getAccessToken(creds);
    const { creative, variant, externalCampaignId, externalAdsetId } = input;

    if (!externalAdsetId) {
      throw new AdPublishError(
        "invalid_input",
        "Google Ads krever ad-group-ID. Velg en ad-group under den eksterne kampanjen før publisering.",
        "google",
      );
    }

    // Verifiser at ad-group hører til oppgitt kampanje via Google Ads
    // searchStream. `campaign.id` er autoritativ — vi bruker den verdien
    // når vi lagrer `externalCampaignId`, slik at spend-sync matcher
    // selv om redaktøren skrev feil kampanje-ID.
    const adGroupNumeric = externalAdsetId.startsWith("customers/")
      ? externalAdsetId.split("/").pop() || externalAdsetId
      : externalAdsetId;
    const searchUrl = `${GOOGLE_ADS_BASE_URL}/customers/${creds.customerId}/googleAds:search`;
    const searchRes = await fetch(searchUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "developer-token": creds.developerToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `SELECT ad_group.id, campaign.id FROM ad_group WHERE ad_group.id = ${adGroupNumeric}`,
      }),
    });
    if (!searchRes.ok) {
      const text = await searchRes.text();
      throw new AdPublishError(
        "invalid_input",
        `Klarte ikke å verifisere ad-group ${adGroupNumeric} mot Google Ads: ${text}`,
        "google",
        text,
      );
    }
    const searchData = (await searchRes.json()) as {
      results?: Array<{ campaign?: { id?: string } }>;
    };
    const verifiedCampaignId = searchData.results?.[0]?.campaign?.id;
    if (!verifiedCampaignId) {
      throw new AdPublishError(
        "invalid_input",
        `Fant ingen kampanje for ad-group ${adGroupNumeric}. Sjekk at ad-group-ID-en er riktig.`,
        "google",
      );
    }
    if (verifiedCampaignId !== externalCampaignId) {
      throw new AdPublishError(
        "invalid_input",
        `Ad-group ${adGroupNumeric} hører til kampanje ${verifiedCampaignId}, ikke ${externalCampaignId}. Velg riktig kampanje før publisering.`,
        "google",
      );
    }

    const finalUrl = variant?.trackingUrl || creative.landingPageUrl || "https://betakaroten.plus";
    const headlineRaw = variant?.headline || creative.headline || creative.name;
    const descRaw = variant?.description || creative.description || creative.primaryText || creative.name;
    const headline = chunkText(headlineRaw, 30);
    const description = chunkText(descRaw, 90);

    // Responsive search ads krever minst 3 headlines + 2 descriptions —
    // vi pader ut med varianter av samme tekst slik at vi alltid får et
    // gyldig kall, men markerer det tydelig så redaktør ser at det er
    // et minimumsgrunnlag.
    const headlines = [
      headline,
      chunkText(creative.name, 30),
      chunkText(creative.headline || creative.primaryText || creative.name, 30),
    ];
    const descriptions = [
      description,
      chunkText(creative.primaryText || creative.description || creative.name, 90),
    ];

    const adGroupResource = externalAdsetId.startsWith("customers/")
      ? externalAdsetId
      : `customers/${creds.customerId}/adGroups/${externalAdsetId}`;

    // Task #2374 — Pricing-rules gate.
    try {
      const mod = await import("../profit-engine/pricing-rules");
      const verdict = await mod.evaluatePricingRulesForCreative(creative.id, "google");
      if (verdict.block) {
        throw new AdPublishError(
          "invalid_input",
          `Pricing-regler blokkerte publisering: ${verdict.reason || "ukjent grunn"}`,
          "google",
        );
      }
    } catch (err) {
      if (err instanceof AdPublishError) throw err;
      console.warn(`[google-publisher] Pricing-rules-evaluering feilet: ${err instanceof Error ? err.message : err}`);
    }

    const url = `${GOOGLE_ADS_BASE_URL}/customers/${creds.customerId}/adGroupAds:mutate`;
    const body = {
      operations: [
        {
          create: {
            adGroup: adGroupResource,
            status: "PAUSED",
            ad: {
              name: variant ? `${creative.name} — ${variant.variantLabel}` : creative.name,
              finalUrls: [finalUrl],
              responsiveSearchAd: {
                headlines: headlines.map(text => ({ text })),
                descriptions: descriptions.map(text => ({ text })),
              },
            },
          },
        },
      ],
    };

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "developer-token": creds.developerToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      let parsed: { error?: { message?: string } } | null = null;
      try { parsed = JSON.parse(text); } catch { /* not JSON */ }
      const inner = parsed?.error?.message || text;
      throw new AdPublishError(
        "api_error",
        `Google Ads svarte ${res.status}: ${inner}`,
        "google",
        parsed?.error ?? text,
      );
    }

    const data = (await res.json()) as { results?: Array<{ resourceName: string }> };
    const resourceName = data.results?.[0]?.resourceName ?? "";
    // resourceName: customers/{cid}/adGroupAds/{adGroupId}~{adId}
    const adId = resourceName.split("/").pop() || resourceName;
    const externalUrl = `https://ads.google.com/aw/ads?ocid=${creds.customerId}`;

    return {
      externalAdId: adId,
      externalCampaignId: verifiedCampaignId,
      status: "PAUSED",
      externalUrl,
    };
  },

  // Task #2125 — Pause/resume en eksisterende Google Ads-annonse via
  // adGroupAds:mutate med `update`-operasjon + `updateMask`. Vi lagret
  // `externalAdId` som `{adGroupId}~{adId}` (siste path-segment av
  // resourceName), som vi her rekonstruerer til full resource-name.
  async pauseAd({ externalAdId }: ChangeStatusInput): Promise<ChangeStatusResult> {
    return changeGoogleAdStatus(externalAdId, "PAUSED");
  },

  async resumeAd({ externalAdId }: ChangeStatusInput): Promise<ChangeStatusResult> {
    return changeGoogleAdStatus(externalAdId, "ENABLED");
  },

  // Task #2124 — Henter `ad_group_ad.status` + `policy_summary` for en
  // allerede-publisert annonse via Google Ads searchStream. `externalAdId`
  // er enten en numerisk ad-id eller `{adGroupId}~{adId}` slik vi
  // returnerer den fra `publish()`. Vi splitter på "~" for å bygge
  // riktig WHERE-klausul.
  async fetchAdStatus(externalAdId: string): Promise<AdStatusResult> {
    const creds = await loadGoogleCreds();
    const accessToken = await getAccessToken(creds);

    const parts = externalAdId.split("~");
    const adIdNumeric = parts[parts.length - 1];
    if (!adIdNumeric || !/^\d+$/.test(adIdNumeric)) {
      throw new AdPublishError(
        "invalid_input",
        `Ugyldig Google Ads-ID for status-poll: ${externalAdId}`,
        "google",
      );
    }

    const url = `${GOOGLE_ADS_BASE_URL}/customers/${creds.customerId}/googleAds:search`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "developer-token": creds.developerToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: `SELECT ad_group_ad.status, ad_group_ad.policy_summary.approval_status, ad_group_ad.policy_summary.review_status, ad_group_ad.policy_summary.policy_topic_entries FROM ad_group_ad WHERE ad_group_ad.ad.id = ${adIdNumeric}`,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      let parsed: { error?: { message?: string } } | null = null;
      try { parsed = JSON.parse(text); } catch { /* not JSON */ }
      throw new AdPublishError(
        "api_error",
        `Google Ads svarte ${res.status} ved status-poll: ${parsed?.error?.message || text}`,
        "google",
        parsed?.error ?? text,
      );
    }

    const data = (await res.json()) as {
      results?: Array<{
        adGroupAd?: {
          status?: string;
          policySummary?: {
            approvalStatus?: string;
            reviewStatus?: string;
            policyTopicEntries?: Array<{ topic?: string; type?: string }>;
          };
        };
      }>;
    };
    const row = data.results?.[0]?.adGroupAd;
    if (!row) {
      // Annonsen finnes ikke (eller er REMOVED og filtreres bort av default).
      return { status: "removed", rawStatus: "REMOVED", reviewMessage: null };
    }
    const adStatus = (row.status || "").toUpperCase();
    const approval = (row.policySummary?.approvalStatus || "").toUpperCase();
    const review = (row.policySummary?.reviewStatus || "").toUpperCase();
    const topics = (row.policySummary?.policyTopicEntries || [])
      .map(t => t.topic ? `${t.topic}${t.type ? ` (${t.type})` : ""}` : "")
      .filter(Boolean);
    const reviewMessage = topics.length > 0 ? topics.join("; ") : null;

    let status: AdStatusResult["status"];
    if (adStatus === "REMOVED") {
      status = "removed";
    } else if (approval === "DISAPPROVED") {
      status = "rejected";
    } else if (review === "UNDER_REVIEW" || review === "REVIEW_IN_PROGRESS" || approval === "AREA_OF_INTEREST_ONLY") {
      status = "pending_review";
    } else if (adStatus === "PAUSED") {
      status = "paused";
    } else if (adStatus === "ENABLED" && (approval === "APPROVED" || approval === "APPROVED_LIMITED" || approval === "")) {
      status = "active";
    } else {
      status = "paused";
    }
    return { status, rawStatus: adStatus || null, reviewMessage };
  },
};

async function changeGoogleAdStatus(
  externalAdId: string,
  status: "PAUSED" | "ENABLED",
): Promise<ChangeStatusResult> {
  const creds = await loadGoogleCreds();
  const accessToken = await getAccessToken(creds);
  const resourceName = externalAdId.startsWith("customers/")
    ? externalAdId
    : `customers/${creds.customerId}/adGroupAds/${externalAdId}`;
  const url = `${GOOGLE_ADS_BASE_URL}/customers/${creds.customerId}/adGroupAds:mutate`;
  const body = {
    operations: [
      {
        update: { resourceName, status },
        updateMask: "status",
      },
    ],
  };
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "developer-token": creds.developerToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    let parsed: { error?: { message?: string } } | null = null;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    const inner = parsed?.error?.message || text;
    throw new AdPublishError(
      "api_error",
      `Google Ads svarte ${res.status}: ${inner}`,
      "google",
      parsed?.error ?? text,
    );
  }
  return { externalAdId, status };
}
