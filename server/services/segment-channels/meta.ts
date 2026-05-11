// Task #2000 (S-4) — Meta-adapter. Wrapper eksisterende `server/meta-ads.ts`
// så vi beholder det testede SHA-256 + retry-laget uendret.

import type { SegmentChannelAdapter } from "./types";

const META_TOKEN_ENV = "META_ACCESS_TOKEN";
const META_AD_ACCOUNT_ENV = "META_AD_ACCOUNT_ID";

export const metaAdapter: SegmentChannelAdapter = {
  channel: "meta",
  displayName: "Meta",
  remoteIdField: "remoteMetaAudienceId",
  isConfigured() {
    return Boolean(process.env[META_TOKEN_ENV] && process.env[META_AD_ACCOUNT_ENV]);
  },
  async createAudience({ name, description, isLookalike, lookalikeRatio }) {
    const { createCustomAudience, createLookalikeAudience } = await import("../../meta-ads");
    const audience = await createCustomAudience(name, description);
    const result: { remoteAudienceId: string; remoteLookalikeAudienceId?: string } = {
      remoteAudienceId: audience.id,
    };
    if (isLookalike) {
      const ratio = Math.max(0.01, Math.min(1, lookalikeRatio ?? 0.01));
      const lookalike = await createLookalikeAudience(audience.id, `${name} - Lookalike`, ratio, "NO");
      result.remoteLookalikeAudienceId = lookalike.id;
    }
    return result;
  },
  async uploadMembers({ remoteAudienceId, members, includeValue }) {
    const { uploadCustomAudienceUsers } = await import("../../meta-ads");
    const result = await uploadCustomAudienceUsers(remoteAudienceId, members, includeValue);
    return { exported: result.numReceived ?? 0 };
  },
  async getStatus({ remoteAudienceId }) {
    return { status: "completed", matchedSize: null, message: `meta:${remoteAudienceId}` };
  },
};
