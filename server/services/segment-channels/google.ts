// Task #2000 (S-4) — Google-adapter. Wrapper eksisterende
// `server/google-ads.ts` (Customer Match-listene) så hash-flyten beholdes.

import type { SegmentChannelAdapter } from "./types";

const GOOGLE_TOKEN_ENV = "GOOGLE_ADS_DEVELOPER_TOKEN";

export const googleAdapter: SegmentChannelAdapter = {
  channel: "google",
  displayName: "Google Ads",
  remoteIdField: "remoteGoogleAudienceId",
  isConfigured() {
    return Boolean(process.env[GOOGLE_TOKEN_ENV]);
  },
  async createAudience({ name }) {
    const { createCustomerMatchAudience } = await import("../../google-ads");
    const audience = await createCustomerMatchAudience(name);
    return { remoteAudienceId: audience.userListResourceName };
  },
  async uploadMembers({ remoteAudienceId, members, includeValue }) {
    const { uploadCustomerMatchList, hashUserDataForCustomerMatch } = await import("../../google-ads");
    const hashedUsers = members.map((u) =>
      hashUserDataForCustomerMatch({
        email: u.email,
        phone: u.phone,
        firstName: u.firstName,
        lastName: u.lastName,
        zipCode: u.zipCode,
        countryCode: u.country,
      }),
    );
    const clvValues = includeValue ? members.map((u) => u.value || 0) : undefined;
    const result = await uploadCustomerMatchList(remoteAudienceId, hashedUsers, clvValues);
    return { exported: members.length, remoteJobResourceName: result.jobResourceName };
  },
  async getStatus({ remoteJobResourceName }) {
    if (!remoteJobResourceName) return { status: "completed" };
    return { status: "running", message: `google-job:${remoteJobResourceName}` };
  },
};
