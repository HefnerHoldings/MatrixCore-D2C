// Task #2000 (S-4) — Snap Ads-adapter (Custom Audience). Trenger
// `SNAPCHAT_ACCESS_TOKEN` + `SNAPCHAT_AD_ACCOUNT_ID`. Sender SHA-256-hashed
// email/phone iht. Snap Marketing API.

import crypto from "crypto";
import type { SegmentChannelAdapter } from "./types";

const SC_TOKEN_ENV = "SNAPCHAT_ACCESS_TOKEN";
const SC_AD_ACCOUNT_ENV = "SNAPCHAT_AD_ACCOUNT_ID";
const SC_BASE = "https://adsapi.snapchat.com/v1";

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");
}

function authHeaders(): Record<string, string> {
  const token = process.env[SC_TOKEN_ENV];
  if (!token) throw new Error("SNAPCHAT_ACCESS_TOKEN mangler — kan ikke synce til Snapchat");
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

async function scFetch(path: string, init: Omit<RequestInit, "body"> & { body?: any } = {}): Promise<any> {
  const { body: rawBody, headers: rawHeaders, ...rest } = init;
  const body = rawBody && typeof rawBody !== "string" ? JSON.stringify(rawBody) : (rawBody as BodyInit | null | undefined);
  const res = await fetch(`${SC_BASE}${path}`, {
    ...rest,
    headers: { ...authHeaders(), ...(rawHeaders as Record<string, string> | undefined) },
    body,
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Snapchat ${res.status}: ${txt}`);
  return txt ? JSON.parse(txt) : {};
}

export const snapchatAdapter: SegmentChannelAdapter = {
  channel: "snapchat",
  displayName: "Snapchat Ads",
  remoteIdField: "remoteSnapchatSegmentId",
  isConfigured() {
    return Boolean(process.env[SC_TOKEN_ENV] && process.env[SC_AD_ACCOUNT_ENV]);
  },
  async createAudience({ name, description }) {
    const adAccount = process.env[SC_AD_ACCOUNT_ENV]!;
    const data = await scFetch(`/adaccounts/${adAccount}/segments`, {
      method: "POST",
      body: {
        segments: [
          {
            name,
            description: description || name,
            source_type: "FIRST_PARTY",
            retention_in_days: 180,
          },
        ],
      },
    });
    const id = data?.segments?.[0]?.segment?.id;
    if (!id) throw new Error("Snapchat: mangler segment.id i respons");
    return { remoteAudienceId: id };
  },
  async uploadMembers({ remoteAudienceId, members }) {
    const emails = members.filter((m) => m.email).map((m) => sha256(m.email));
    const phones = members.filter((m) => m.phone).map((m) => sha256(m.phone));
    let exported = 0;
    if (emails.length) {
      await scFetch(`/segments/${remoteAudienceId}/users`, {
        method: "POST",
        body: { users: [{ schema: ["EMAIL_SHA256"], data: emails.map((e) => [e]) }] },
      });
      exported += emails.length;
    }
    if (phones.length) {
      await scFetch(`/segments/${remoteAudienceId}/users`, {
        method: "POST",
        body: { users: [{ schema: ["PHONE_SHA256"], data: phones.map((p) => [p]) }] },
      });
      exported += phones.length;
    }
    return { exported };
  },
  async getStatus({ remoteAudienceId }) {
    return { status: "completed", message: `snapchat:${remoteAudienceId}` };
  },
};
