// Task #2378 — TikTok Marketing API publisher.
// Følger samme mønster som `meta-publisher.ts` og `google-publisher.ts`:
//   1. Last connection (advertiser_id + access_token) fra `ad_platform_connections`.
//   2. Verifiser at oppgitt ad-group hører til oppgitt kampanje.
//   3. Last opp creative (video først, image som fallback).
//   4. Opprett `ad` via `/ad/create/`.
//   5. Pause/resume + status-poll mappet til vår normaliserte enum.
//
// Stub-modus: når `TIKTOK_ACCESS_TOKEN` mangler OG ingen `ad_platform_connections`-
// rad finnes for "tiktok", returnerer adapteren et deterministisk stub-resultat
// så UI-en kan testes uten ekte tilkobling. Dette speiler hvordan andre
// utviklings-fallbacks behandles i kodebasen (eksplisitt opt-in via env).

import { db } from "../../db";
import { adPlatformConnections } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  AdPublishError,
  type AdPlatformPublisher,
  type AdStatusResult,
  type ChangeStatusInput,
  type ChangeStatusResult,
  type PublishInput,
  type PublishResult,
} from "./types";

const TIKTOK_API_VERSION = "v1.3";
const TIKTOK_BASE_URL = `https://business-api.tiktok.com/open_api/${TIKTOK_API_VERSION}`;

interface TiktokConnection {
  advertiserId: string;
  accessToken: string;
}

// Stub-modus: når `TIKTOK_ACCESS_TOKEN` mangler OG ingen
// `ad_platform_connections`-rad finnes for "tiktok". I dev/test
// (NODE_ENV !== "production") returnerer adapteren deterministiske
// svar så UI-en kan testes uten ekte tilkobling. I prod kaster vi
// fortsatt `missing_connection` så ekte trafikk ikke kan publisere uten
// å være authentisert.
export function isTiktokStubMode(conn: { status?: string | null; accessToken?: string | null } | null | undefined): boolean {
  const hasConn = !!(conn && conn.status === "connected" && conn.accessToken);
  const hasEnv = !!process.env.TIKTOK_ACCESS_TOKEN;
  if (hasConn || hasEnv) return false;
  return process.env.NODE_ENV !== "production";
}

async function loadTiktokConnectionRow() {
  const [conn] = await db
    .select()
    .from(adPlatformConnections)
    .where(eq(adPlatformConnections.platform, "tiktok"))
    .limit(1);
  return conn ?? null;
}

async function loadTiktokConnection(): Promise<TiktokConnection | { stub: true }> {
  const conn = await loadTiktokConnectionRow();

  if ((!conn || conn.status !== "connected") && !process.env.TIKTOK_ACCESS_TOKEN) {
    if (process.env.NODE_ENV !== "production") {
      return { stub: true };
    }
    // Prod: fail-closed.
    throw new AdPublishError(
      "missing_connection",
      "TikTok Ads er ikke koblet til. Gå til admin-innstillinger og koble til TikTok Business-kontoen.",
      "tiktok",
    );
  }

  const accessToken = conn?.accessToken || process.env.TIKTOK_ACCESS_TOKEN;
  const advertiserId = conn?.accountId || process.env.TIKTOK_ADVERTISER_ID;
  if (!accessToken) {
    throw new AdPublishError(
      "missing_connection",
      "TikTok-tilgangstokenet mangler. Re-koble TikTok Ads i admin-innstillinger.",
      "tiktok",
    );
  }
  if (!advertiserId) {
    throw new AdPublishError(
      "missing_config",
      "TikTok advertiser-ID mangler. Sett TIKTOK_ADVERTISER_ID eller re-koble TikTok Ads med riktig konto.",
      "tiktok",
    );
  }
  return { accessToken, advertiserId };
}

interface TiktokEnvelope<T> {
  code: number;
  message: string;
  data: T;
  request_id?: string;
}

async function tiktokRequest<T>(
  path: string,
  accessToken: string,
  init: { method: "GET" | "POST"; body?: Record<string, unknown>; query?: Record<string, string> },
): Promise<T> {
  let url = `${TIKTOK_BASE_URL}${path}`;
  if (init.query) {
    const qs = new URLSearchParams(init.query).toString();
    url += (url.includes("?") ? "&" : "?") + qs;
  }
  const res = await fetch(url, {
    method: init.method,
    headers: {
      "Access-Token": accessToken,
      "Content-Type": "application/json",
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let parsed: TiktokEnvelope<T> | null = null;
  try { parsed = JSON.parse(text) as TiktokEnvelope<T>; } catch { /* not JSON */ }
  // TikTok bruker HTTP 200 selv ved feil — feilen ligger i `code != 0`.
  if (!res.ok || !parsed || parsed.code !== 0) {
    const inner = parsed?.message || text;
    throw new AdPublishError(
      "api_error",
      `TikTok API svarte ${parsed?.code ?? res.status}: ${inner}`,
      "tiktok",
      parsed ?? text,
    );
  }
  return parsed.data;
}

// Verifiserer at oppgitt ad-group hører til oppgitt kampanje. Vi bruker
// `campaign_id` fra TikTok som autoritativ verdi når vi lagrer
// `externalCampaignId`, slik at performance-snapshot-syncen alltid matcher.
async function fetchAdGroupCampaignId(
  advertiserId: string,
  adGroupId: string,
  accessToken: string,
): Promise<string> {
  type Resp = {
    list?: Array<{ adgroup_id?: string; campaign_id?: string }>;
  };
  const data = await tiktokRequest<Resp>("/adgroup/get/", accessToken, {
    method: "GET",
    query: {
      advertiser_id: advertiserId,
      filtering: JSON.stringify({ adgroup_ids: [adGroupId] }),
      fields: JSON.stringify(["adgroup_id", "campaign_id"]),
    },
  });
  const row = data.list?.[0];
  if (!row?.campaign_id) {
    throw new AdPublishError(
      "invalid_input",
      `Fant ingen kampanje for ad-group ${adGroupId}. Sjekk at ad-group-ID-en er riktig.`,
      "tiktok",
    );
  }
  return row.campaign_id;
}

interface UploadedCreative {
  kind: "video" | "image";
  // For video: video_id + image_id (cover). For image: image_id.
  videoId?: string;
  imageId?: string;
}

// Last opp creative-asset til TikTok. Vi prøver video først (foretrukket
// format), så bilde. Begge endepunktene tar URL og returnerer et stabilt
// asset-id som ad-creative refererer til.
async function uploadCreativeAsset(
  advertiserId: string,
  accessToken: string,
  asset: { videoUrl?: string | null; imageUrl?: string | null },
): Promise<UploadedCreative> {
  if (asset.videoUrl) {
    type VideoResp = { videos?: Array<{ video_id?: string; video_cover_url?: string }> };
    const videoData = await tiktokRequest<VideoResp>("/file/video/ad/upload/", accessToken, {
      method: "POST",
      body: {
        advertiser_id: advertiserId,
        upload_type: "UPLOAD_BY_URL",
        video_url: asset.videoUrl,
      },
    });
    const videoId = videoData.videos?.[0]?.video_id;
    if (!videoId) {
      throw new AdPublishError("api_error", "TikTok returnerte ingen video_id ved upload.", "tiktok", videoData);
    }
    // TikTok krever et cover-bilde på video-ads. Hvis kreativen har et eget
    // imageUrl bruker vi det; ellers ber vi TikTok bruke første frame.
    let imageId: string | undefined;
    if (asset.imageUrl) {
      imageId = (await uploadImage(advertiserId, accessToken, asset.imageUrl)).imageId;
    }
    return { kind: "video", videoId, imageId };
  }
  if (asset.imageUrl) {
    return uploadImage(advertiserId, accessToken, asset.imageUrl);
  }
  throw new AdPublishError(
    "invalid_input",
    "Kreativen mangler både video og bilde. Last opp en video eller et bilde før publisering til TikTok.",
    "tiktok",
  );
}

async function uploadImage(
  advertiserId: string,
  accessToken: string,
  imageUrl: string,
): Promise<UploadedCreative> {
  type ImgResp = { image_id?: string };
  const data = await tiktokRequest<ImgResp>("/file/image/ad/upload/", accessToken, {
    method: "POST",
    body: {
      advertiser_id: advertiserId,
      upload_type: "UPLOAD_BY_URL",
      image_url: imageUrl,
    },
  });
  if (!data.image_id) {
    throw new AdPublishError("api_error", "TikTok returnerte ingen image_id ved upload.", "tiktok", data);
  }
  return { kind: "image", imageId: data.image_id };
}

function buildExternalUrl(adId: string, advertiserId: string): string {
  return `https://ads.tiktok.com/i18n/ads_manager/campaign?aadvid=${advertiserId}&search=${adId}`;
}

export const tiktokAdPublisher: AdPlatformPublisher = {
  platform: "tiktok",

  async publish(input: PublishInput): Promise<PublishResult> {
    const connOrStub = await loadTiktokConnection();
    const { creative, variant, externalCampaignId, externalAdsetId } = input;

    if (!externalAdsetId) {
      throw new AdPublishError(
        "invalid_input",
        "TikTok krever ad-group-ID. Velg en ad-group under den eksterne kampanjen før publisering.",
        "tiktok",
      );
    }

    // Pricing-rules-gate kjøres ALLTID — også i stub-mode — så blokkerings-
    // logikken er testbar og samme i dev og prod.
    await runPricingRulesGate(creative.id, "tiktok");

    if ("stub" in connOrStub) {
      // Stub-mode: deterministisk svar uten ekte API-kall. Brukes når
      // `TIKTOK_ACCESS_TOKEN` mangler i dev/test, så UI-flyter virker
      // ende-til-ende uten ekte tilkobling.
      const stubAdId = `stub-tt-${creative.id.slice(0, 8)}-${variant?.variantLabel ?? "primary"}`;
      return {
        externalAdId: stubAdId,
        externalCampaignId,
        status: "PAUSED",
        externalUrl: null,
      };
    }
    const conn = connOrStub;

    const verifiedCampaignId = await fetchAdGroupCampaignId(
      conn.advertiserId,
      externalAdsetId,
      conn.accessToken,
    );
    if (verifiedCampaignId !== externalCampaignId) {
      throw new AdPublishError(
        "invalid_input",
        `Ad-group ${externalAdsetId} hører til kampanje ${verifiedCampaignId}, ikke ${externalCampaignId}. Velg riktig kampanje før publisering.`,
        "tiktok",
      );
    }

    const linkUrl = variant?.trackingUrl || creative.landingPageUrl || "https://betakaroten.plus";
    const adName = variant ? `${creative.name} — ${variant.variantLabel}` : creative.name;
    const adText = (variant?.primaryText || creative.primaryText || creative.headline || creative.name).slice(0, 100);
    const callToAction = mapCtaToTiktok(creative.callToAction);

    // TikTok creative-input bruker enten video_id (in-feed video) eller
    // image_ids (carousel/single-image). AdCreative i MatrixCORE har
    // foreløpig kun `imageUrl` — vi behandler `imageUrl` som fallback,
    // og leser et eventuelt `(creative as any).videoUrl` så fremtidige
    // video-felter virker uten schema-endring.
    const videoUrl = (creative as unknown as { videoUrl?: string | null }).videoUrl ?? null;
    const imageUrl = variant?.imageUrl || creative.imageUrl;
    const uploaded = await uploadCreativeAsset(conn.advertiserId, conn.accessToken, {
      videoUrl,
      imageUrl: imageUrl ?? null,
    });

    const creativeBlock: Record<string, unknown> = {
      ad_name: adName,
      ad_text: adText,
      call_to_action: callToAction,
      landing_page_url: linkUrl,
      ad_format: uploaded.kind === "video" ? "SINGLE_VIDEO" : "SINGLE_IMAGE",
    };
    if (uploaded.kind === "video") {
      creativeBlock.video_id = uploaded.videoId;
      if (uploaded.imageId) creativeBlock.image_ids = [uploaded.imageId];
    } else {
      creativeBlock.image_ids = [uploaded.imageId];
    }

    type AdResp = { ad_ids?: string[]; creatives?: Array<{ ad_id?: string }> };
    const adData = await tiktokRequest<AdResp>("/ad/create/", conn.accessToken, {
      method: "POST",
      body: {
        advertiser_id: conn.advertiserId,
        adgroup_id: externalAdsetId,
        creatives: [creativeBlock],
      },
    });
    const externalAdId = adData.ad_ids?.[0] || adData.creatives?.[0]?.ad_id;
    if (!externalAdId) {
      throw new AdPublishError("api_error", "TikTok returnerte ingen ad_id ved publisering.", "tiktok", adData);
    }

    // TikTok-annonser opprettes som ENABLE som default. Vi pauser
    // umiddelbart så redaktør må aktivere manuelt (samme policy som
    // Meta/Google).
    await tiktokRequest("/ad/status/update/", conn.accessToken, {
      method: "POST",
      body: {
        advertiser_id: conn.advertiserId,
        ad_ids: [externalAdId],
        operation_status: "DISABLE",
      },
    });

    return {
      externalAdId,
      externalCampaignId: verifiedCampaignId,
      status: "PAUSED",
      externalUrl: buildExternalUrl(externalAdId, conn.advertiserId),
    };
  },

  async pauseAd({ externalAdId }: ChangeStatusInput): Promise<ChangeStatusResult> {
    return changeTiktokAdStatus(externalAdId, "DISABLE");
  },

  async resumeAd({ externalAdId }: ChangeStatusInput): Promise<ChangeStatusResult> {
    return changeTiktokAdStatus(externalAdId, "ENABLE");
  },

  // Henter `secondary_status`/`operation_status` for en publisert annonse
  // og mapper til vår normaliserte AdPlatformReviewStatus. Vi henter også
  // `reject_info` for å gi redaktør en konkret avvis-årsak.
  async fetchAdStatus(externalAdId: string): Promise<AdStatusResult> {
    const connOrStub = await loadTiktokConnection();
    if ("stub" in connOrStub) {
      // Stub-mode: anta annonsen er pauset (samme som publish returnerer).
      return { status: "paused", rawStatus: "STUB", reviewMessage: null };
    }
    const conn = connOrStub;
    type Resp = {
      list?: Array<{
        ad_id?: string;
        operation_status?: string;
        secondary_status?: string;
        reject_info?: Array<{ reject_reason?: string }> | string;
      }>;
    };
    let data: Resp;
    try {
      data = await tiktokRequest<Resp>("/ad/get/", conn.accessToken, {
        method: "GET",
        query: {
          advertiser_id: conn.advertiserId,
          filtering: JSON.stringify({ ad_ids: [externalAdId] }),
          fields: JSON.stringify(["ad_id", "operation_status", "secondary_status", "reject_info"]),
        },
      });
    } catch (err) {
      // TikTok-feilkoder for "not found" (40002 / 40105) ⇒ removed.
      if (err instanceof AdPublishError) {
        const platformErr = err.platformError as { code?: number } | undefined;
        if (platformErr?.code === 40002 || platformErr?.code === 40105) {
          return { status: "removed", rawStatus: "DELETED", reviewMessage: null };
        }
      }
      throw err;
    }
    const row = data.list?.[0];
    if (!row) {
      return { status: "removed", rawStatus: "DELETED", reviewMessage: null };
    }
    const op = (row.operation_status || "").toUpperCase();
    const secondary = (row.secondary_status || "").toUpperCase();
    const rejectMessages: string[] = [];
    if (Array.isArray(row.reject_info)) {
      for (const r of row.reject_info) {
        if (r.reject_reason) rejectMessages.push(r.reject_reason);
      }
    } else if (typeof row.reject_info === "string" && row.reject_info.length > 0) {
      rejectMessages.push(row.reject_info);
    }
    const reviewMessage = rejectMessages.length > 0 ? rejectMessages.join("; ") : null;

    let status: AdStatusResult["status"];
    if (op === "DELETE" || secondary === "AD_STATUS_DELETE" || secondary === "DELETED") {
      status = "removed";
    } else if (
      secondary === "AD_STATUS_DISABLE" ||
      secondary === "AD_STATUS_AUDIT_DENY" ||
      secondary === "AUDIT_DENY"
    ) {
      status = secondary.includes("DENY") ? "rejected" : "paused";
    } else if (
      secondary === "AD_STATUS_AUDIT" ||
      secondary === "AD_STATUS_REAUDIT" ||
      secondary === "AUDIT" ||
      secondary === "REAUDIT"
    ) {
      status = "pending_review";
    } else if (op === "DISABLE") {
      status = "paused";
    } else if (op === "ENABLE" && (secondary === "AD_STATUS_DELIVERY_OK" || secondary === "DELIVERY_OK" || secondary === "")) {
      status = "active";
    } else {
      status = "paused";
    }
    return { status, rawStatus: secondary || op || null, reviewMessage };
  },
};

async function changeTiktokAdStatus(
  externalAdId: string,
  operation: "DISABLE" | "ENABLE",
): Promise<ChangeStatusResult> {
  const connOrStub = await loadTiktokConnection();
  if ("stub" in connOrStub) {
    return { externalAdId, status: operation === "DISABLE" ? "PAUSED" : "ACTIVE" };
  }
  const conn = connOrStub;
  await tiktokRequest("/ad/status/update/", conn.accessToken, {
    method: "POST",
    body: {
      advertiser_id: conn.advertiserId,
      ad_ids: [externalAdId],
      operation_status: operation,
    },
  });
  return { externalAdId, status: operation === "ENABLE" ? "ACTIVE" : "PAUSED" };
}

// Mapping fra MatrixCORE CTA-koder til TikTok sitt sett. TikTok krever en
// av deres egne enums — ukjente verdier mappes til SHOP_NOW.
function mapCtaToTiktok(cta: string | null | undefined): string {
  const map: Record<string, string> = {
    SHOP_NOW: "SHOP_NOW",
    LEARN_MORE: "LEARN_MORE",
    SIGN_UP: "SIGN_UP",
    DOWNLOAD: "DOWNLOAD",
    APPLY_NOW: "APPLY_NOW",
    BOOK_NOW: "BOOK_NOW",
    CONTACT_US: "CONTACT_US",
    GET_QUOTE: "GET_QUOTE",
    SUBSCRIBE: "SUBSCRIBE",
    ORDER_NOW: "ORDER_NOW",
  };
  return map[(cta || "").toUpperCase()] || "SHOP_NOW";
}

// Pricing-rules-validering. Vi importerer dynamisk så denne adapteren
// kan kjøre i tester uten at hele profit-engine-modulen lastes inn.
//
// Fail-policy:
//   - Modul ikke installert (dev/branch uten profit-engine) ⇒ skip stille.
//     Dette er det eneste tilfellet vi tillater å passere uten verdict.
//   - Modul finnes, men `evaluatePricingRulesForCreative` kaster ⇒ FAIL-CLOSED
//     i prod (NODE_ENV === "production"): vi nekter publisering med
//     `api_error`. I dev/test logger vi og lar gå, så lokal utvikling ikke
//     blokkeres av en halv-konfigurert engine.
//   - Verdict `{ block: true }` ⇒ alltid `invalid_input`, uansett env.
async function runPricingRulesGate(creativeId: string, platform: string): Promise<void> {
  let mod: {
    evaluatePricingRulesForCreative?: (id: string, p: string) => Promise<{ block?: boolean; reason?: string }>;
  };
  try {
    mod = await import("../profit-engine/pricing-rules");
  } catch {
    return; // modulen finnes ikke i denne branchen
  }
  const evalFn = mod.evaluatePricingRulesForCreative;
  if (typeof evalFn !== "function") return;

  let verdict: { block?: boolean; reason?: string } | undefined;
  try {
    verdict = await evalFn(creativeId, platform);
  } catch (err) {
    if (process.env.NODE_ENV === "production") {
      throw new AdPublishError(
        "api_error",
        `Pricing-regler kunne ikke evalueres: ${err instanceof Error ? err.message : "ukjent feil"}. Publisering blokkert.`,
        "tiktok",
        err,
      );
    }
    // Dev/test: ikke blokker, men logg.
    console.warn(`[tiktok-publisher] Pricing-rules-evaluering feilet (${err instanceof Error ? err.message : err}) — tillater publisering i dev/test.`);
    return;
  }

  if (verdict?.block) {
    throw new AdPublishError(
      "invalid_input",
      `Pricing-regler blokkerte publisering: ${verdict.reason || "ukjent grunn"}`,
      "tiktok",
    );
  }
}
