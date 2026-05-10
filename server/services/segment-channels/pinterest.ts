// Task #2000 (S-4) — Pinterest Ads-adapter (Customer List Audiences).
// Trenger `PINTEREST_ACCESS_TOKEN` + `PINTEREST_AD_ACCOUNT_ID`.

import crypto from "crypto";
import type { SegmentChannelAdapter } from "./types";

const PI_TOKEN_ENV = "PINTEREST_ACCESS_TOKEN";
const PI_AD_ACCOUNT_ENV = "PINTEREST_AD_ACCOUNT_ID";
const PI_BASE = "https://api.pinterest.com/v5";

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");
}

function authHeaders(): Record<string, string> {
  const token = process.env[PI_TOKEN_ENV];
  if (!token) throw new Error("PINTEREST_ACCESS_TOKEN mangler — kan ikke synce til Pinterest");
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

async function piFetch(path: string, init: Omit<RequestInit, "body"> & { body?: any } = {}): Promise<any> {
  const { body: rawBody, headers: rawHeaders, ...rest } = init;
  const body = rawBody && typeof rawBody !== "string" ? JSON.stringify(rawBody) : (rawBody as BodyInit | null | undefined);
  const res = await fetch(`${PI_BASE}${path}`, {
    ...rest,
    headers: { ...authHeaders(), ...(rawHeaders as Record<string, string> | undefined) },
    body,
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`Pinterest ${res.status}: ${txt}`);
  return txt ? JSON.parse(txt) : {};
}

export const pinterestAdapter: SegmentChannelAdapter = {
  channel: "pinterest",
  displayName: "Pinterest Ads",
  remoteIdField: "remotePinterestAudienceId",
  isConfigured() {
    return Boolean(process.env[PI_TOKEN_ENV] && process.env[PI_AD_ACCOUNT_ENV]);
  },
  async createAudience({ name, description }) {
    const adAccount = process.env[PI_AD_ACCOUNT_ENV]!;
    const data = await piFetch(`/ad_accounts/${adAccount}/audiences`, {
      method: "POST",
      body: {
        name,
        description: description || name,
        rule: { country: ["NO"] },
        audience_type: "CUSTOMER_LIST",
      },
    });
    const id = data?.id;
    if (!id) throw new Error("Pinterest: mangler audience id i respons");
    return { remoteAudienceId: id };
  },
  async uploadMembers({ remoteAudienceId, members }) {
    const adAccount = process.env[PI_AD_ACCOUNT_ENV]!;
    const records: { hashed_email?: string; hashed_phone_number?: string }[] = [];
    for (const m of members) {
      const r: { hashed_email?: string; hashed_phone_number?: string } = {};
      if (m.email) r.hashed_email = sha256(m.email);
      if (m.phone) r.hashed_phone_number = sha256(m.phone);
      if (r.hashed_email || r.hashed_phone_number) records.push(r);
    }
    let exported = 0;
    for (let i = 0; i < records.length; i += 1000) {
      const chunk = records.slice(i, i + 1000);
      await piFetch(`/ad_accounts/${adAccount}/audiences/${remoteAudienceId}/customer_lists`, {
        method: "POST",
        body: { records: chunk, operation: "ADD" },
      });
      exported += chunk.length;
    }
    return { exported };
  },
  async getStatus({ remoteAudienceId }) {
    return { status: "completed", message: `pinterest:${remoteAudienceId}` };
  },
};
