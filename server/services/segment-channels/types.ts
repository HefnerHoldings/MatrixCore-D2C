// Task #2000 (S-4) — Felles adapter-grensesnitt for målgruppe-sync til
// eksterne kanaler (Meta, Google, Klaviyo, TikTok, Snapchat, Pinterest).
// `syncSegment` i `server/services/segment-service.ts` dispatcher via
// `getChannelAdapter(channel)` så vi slipper en svulmende if/else-kjede
// med plattform-spesifikk logikk in-line.

import type { AudienceChannel } from "../audience-sync-cpm";

export type AudienceMember = {
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
  zipCode: string;
  city: string;
  country: string;
  /** CLV i øre — kun sendt hvis `includeValue=true` på segmentet. */
  value?: number;
};

export type CreateAudienceInput = {
  name: string;
  description: string;
  isLookalike?: boolean;
  /** Lookalike-andel 0..1 (kun relevant for Meta-lookalikes). */
  lookalikeRatio?: number;
};

export type CreateAudienceResult = {
  remoteAudienceId: string;
  /** Eventuell sekundær lookalike-ID (kun Meta). */
  remoteLookalikeAudienceId?: string;
};

export type UploadMembersInput = {
  remoteAudienceId: string;
  members: AudienceMember[];
  includeValue: boolean;
};

export type UploadMembersResult = {
  exported: number;
  /** For Google m.fl. — videre status hentes via `getStatus`. */
  remoteJobResourceName?: string | null;
};

export type GetStatusInput = {
  remoteAudienceId: string;
  remoteJobResourceName?: string | null;
};

export type GetStatusResult = {
  /** "running" | "completed" | "failed" — felles på tvers av kanaler. */
  status: "running" | "completed" | "failed";
  message?: string | null;
  matchedSize?: number | null;
};

export interface SegmentChannelAdapter {
  channel: AudienceChannel;
  /** Menneskelig navn for logger / UI-feilmeldinger. */
  displayName: string;
  /** Returner true hvis env-credentials er konfigurert. */
  isConfigured(): boolean;
  /** Felt-navn på `audienceSegments` der vi cacher remote-id-en. */
  remoteIdField:
    | "remoteMetaAudienceId"
    | "remoteGoogleAudienceId"
    | "remoteKlaviyoListId"
    | "remoteTiktokAudienceId"
    | "remoteSnapchatSegmentId"
    | "remotePinterestAudienceId";
  createAudience(input: CreateAudienceInput): Promise<CreateAudienceResult>;
  uploadMembers(input: UploadMembersInput): Promise<UploadMembersResult>;
  getStatus(input: GetStatusInput): Promise<GetStatusResult>;
}
