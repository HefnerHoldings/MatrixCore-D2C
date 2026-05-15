// Task #2113 — Felles kontrakt for utgående publisering av annonser til
// eksterne plattformer (Meta Marketing API, Google Ads API, …).
// Hver konkret implementasjon (`MetaAdPublisher`, `GoogleAdsPublisher`)
// implementerer dette grensesnittet med samme metode-signatur slik at
// publish-endepunktet kan dispatch'e på `platform`-strengen uten å vite
// noe om plattform-spesifikk REST/SOAP/GraphQL-detalj.

import type { AdCreative, AdCreativeVariant, AdCampaign } from "@shared/schema";

export interface PublishInput {
  creative: AdCreative;
  campaign: AdCampaign;
  // Den primære varianten hvis tilstede — gir oss tracking-URL med UTM
  // slik at read-side-sync (`matchExternalAds`) kan matche spend tilbake
  // til intern variant via `utmContent`.
  variant?: AdCreativeVariant | null;
  // Eksternt kampanje-ID på plattformen (Meta: campaign_id, Google:
  // resourceName eller numerisk id). Påkrevd — vi bygger ikke nye
  // kampanjer ennå, kun nye annonser inn i eksisterende kampanjer.
  externalCampaignId: string;
  // Valgfritt ad-set / ad-group hvis plattformen krever det. Meta krever
  // adset_id; Google krever ad_group resourceName. Når null kalles
  // adapteren med en best-effort default.
  externalAdsetId?: string | null;
}

export interface PublishResult {
  externalAdId: string;
  externalCampaignId: string;
  status: string;
  // Direkte-lenke til annonsen i ekstern Ads-Manager (når kjent).
  externalUrl?: string | null;
}

// Task #2125 — Endre status på en allerede publisert annonse uten å gå
// via Ads Manager. `externalAdId` er plattform-spesifikt (Meta: numerisk
// ad-id; Google: `{adGroupId}~{adId}` slik vi lagret i `publish`).
export interface ChangeStatusInput {
  externalAdId: string;
}

export interface ChangeStatusResult {
  externalAdId: string;
  status: string;
}

// Task #2124 — Normalisert review/leverings-status for en publisert
// annonse på ekstern plattform. Vi mapper plattform-spesifikke statuser
// (Meta `effective_status` + Google `ad_group_ad.status` /
// `policy_summary.approval_status`) til disse fem verdiene før vi lagrer
// dem i `adCreatives.publishStatus`. Slik unngår admin-UI å kjenne til
// plattform-spesifikke enums.
//   - "active"          — annonsen leverer (ENABLED/ACTIVE + APPROVED)
//   - "paused"          — annonsen er pauset (eller ad-set/kampanje pauset)
//   - "pending_review"  — venter på review hos plattformen
//   - "rejected"        — avvist av review (DISAPPROVED)
//   - "removed"         — slettet/fjernet på plattformen
export type AdPlatformReviewStatus =
  | "active"
  | "paused"
  | "pending_review"
  | "rejected"
  | "removed";

export interface AdStatusResult {
  status: AdPlatformReviewStatus;
  // Rå plattform-status (effective_status / ad_group_ad.status), nyttig
  // for debugging når review-status er "rejected".
  rawStatus?: string | null;
  // Plattformens forklaring (review_feedback / policy_summary). Lagres
  // i `publishError` når status er "rejected" så redaktør kan handle.
  reviewMessage?: string | null;
}

export interface AdPlatformPublisher {
  readonly platform: "meta" | "google" | "tiktok";
  publish(input: PublishInput): Promise<PublishResult>;
  pauseAd(input: ChangeStatusInput): Promise<ChangeStatusResult>;
  resumeAd(input: ChangeStatusInput): Promise<ChangeStatusResult>;
  // Task #2124 — periodisk status-poll. Returnerer normalisert status
  // for en allerede-publisert annonse (`externalAdId`). Skal kaste
  // `AdPublishError` ved konfigurasjons-/auth-feil; kaster IKKE for at
  // annonsen ikke finnes — i så fall returnerer status="removed".
  fetchAdStatus(externalAdId: string): Promise<AdStatusResult>;
}

// Strukturert feil-type så route-laget kan oversette til norsk UI-melding
// uten å string-matche på `error.message`. `code` er en stabil nøkkel som
// klienten kan slå opp i i18n hvis vi senere ønsker det; `userMessage`
// er allerede oversatt.
export class AdPublishError extends Error {
  constructor(
    public readonly code:
      | "missing_connection"
      | "missing_config"
      | "invalid_input"
      | "api_error"
      | "duplicate"
      | "platform_unsupported",
    public readonly userMessage: string,
    public readonly platform?: string,
    public readonly platformError?: unknown,
  ) {
    super(userMessage);
    this.name = "AdPublishError";
  }
}
