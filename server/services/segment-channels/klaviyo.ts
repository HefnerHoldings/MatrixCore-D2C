// Task #2000 (S-4) — Klaviyo-adapter. Bruker Klaviyo Lists API (v2024-10-15).
// Trenger `KLAVIYO_API_KEY` (Private API Key, starter med `pk_`).
// Klaviyo aksepterer rå email/phone (ikke hash) og gjør egen identitets-
// matching. Vi sender derfor ikke-hashed data, men kun de feltene som er
// strengt nødvendige.

import type { SegmentChannelAdapter } from "./types";

const KLAVIYO_API_KEY_ENV = "KLAVIYO_API_KEY";
const KLAVIYO_REVISION = "2024-10-15";
const BASE_URL = "https://a.klaviyo.com/api";

function authHeaders(): Record<string, string> {
  const key = process.env[KLAVIYO_API_KEY_ENV];
  if (!key) throw new Error("KLAVIYO_API_KEY mangler — kan ikke synce til Klaviyo");
  return {
    Authorization: `Klaviyo-API-Key ${key}`,
    accept: "application/json",
    "content-type": "application/json",
    revision: KLAVIYO_REVISION,
  };
}

async function klaviyoFetch(path: string, init: Omit<RequestInit, "body"> & { body?: any } = {}): Promise<any> {
  const { body: rawBody, headers: rawHeaders, ...rest } = init;
  const body = rawBody && typeof rawBody !== "string" ? JSON.stringify(rawBody) : (rawBody as BodyInit | null | undefined);
  const res = await fetch(`${BASE_URL}${path}`, {
    ...rest,
    headers: { ...authHeaders(), ...(rawHeaders as Record<string, string> | undefined) },
    body,
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Klaviyo ${res.status}: ${txt}`);
  return txt ? JSON.parse(txt) : {};
}

export const klaviyoAdapter: SegmentChannelAdapter = {
  channel: "klaviyo",
  displayName: "Klaviyo",
  remoteIdField: "remoteKlaviyoListId",
  isConfigured() {
    return Boolean(process.env[KLAVIYO_API_KEY_ENV]);
  },
  async createAudience({ name }) {
    const data = await klaviyoFetch("/lists/", {
      method: "POST",
      body: { data: { type: "list", attributes: { name } } },
    });
    const id = data?.data?.id;
    if (!id) throw new Error("Klaviyo: opprettet liste mangler id");
    return { remoteAudienceId: id };
  },
  async uploadMembers({ remoteAudienceId, members }) {
    // Klaviyo bulk subscribe-jobs — opp til 1000 profiler pr. job.
    const profiles = members
      .filter((m) => m.email || m.phone)
      .map((m) => ({
        type: "profile",
        attributes: {
          ...(m.email ? { email: m.email } : {}),
          ...(m.phone ? { phone_number: m.phone } : {}),
          ...(m.firstName ? { first_name: m.firstName } : {}),
          ...(m.lastName ? { last_name: m.lastName } : {}),
          ...(m.city || m.zipCode || m.country
            ? { location: { city: m.city || undefined, zip: m.zipCode || undefined, country: m.country || undefined } }
            : {}),
        },
      }));
    let exported = 0;
    for (let i = 0; i < profiles.length; i += 1000) {
      const chunk = profiles.slice(i, i + 1000);
      await klaviyoFetch("/profile-subscription-bulk-create-jobs/", {
        method: "POST",
        body: {
          data: {
            type: "profile-subscription-bulk-create-job",
            attributes: { profiles: { data: chunk } },
            relationships: { list: { data: { type: "list", id: remoteAudienceId } } },
          },
        },
      });
      exported += chunk.length;
    }
    return { exported };
  },
  async getStatus({ remoteAudienceId }) {
    return { status: "completed", message: `klaviyo:${remoteAudienceId}` };
  },
};
