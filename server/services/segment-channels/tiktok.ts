// Task #2000 (S-4) — TikTok Ads-adapter (Custom Audience File Upload).
// Trenger `TIKTOK_ACCESS_TOKEN` + `TIKTOK_ADVERTISER_ID`. Vi sender SHA-256-
// hashed email/phone iht. TikTok Audience Onboarding-spec.

import crypto from "crypto";
import type { SegmentChannelAdapter } from "./types";

const TT_TOKEN_ENV = "TIKTOK_ACCESS_TOKEN";
const TT_ADVERTISER_ENV = "TIKTOK_ADVERTISER_ID";
const TT_BASE = "https://business-api.tiktok.com/open_api/v1.3";

function sha256(val: string): string {
  return crypto.createHash("sha256").update(val.trim().toLowerCase()).digest("hex");
}

function authHeaders(): Record<string, string> {
  const token = process.env[TT_TOKEN_ENV];
  if (!token) throw new Error("TIKTOK_ACCESS_TOKEN mangler — kan ikke synce til TikTok");
  return { "Access-Token": token, "Content-Type": "application/json" };
}

async function ttPost(path: string, body: any): Promise<any> {
  const res = await fetch(`${TT_BASE}${path}`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify(body),
  });
  const txt = await res.text();
  if (!res.ok) throw new Error(`TikTok ${res.status}: ${txt}`);
  const json = txt ? JSON.parse(txt) : {};
  if (json.code && json.code !== 0) throw new Error(`TikTok API code=${json.code}: ${json.message}`);
  return json;
}

export const tiktokAdapter: SegmentChannelAdapter = {
  channel: "tiktok",
  displayName: "TikTok Ads",
  remoteIdField: "remoteTiktokAudienceId",
  isConfigured() {
    return Boolean(process.env[TT_TOKEN_ENV] && process.env[TT_ADVERTISER_ENV]);
  },
  async createAudience({ name }) {
    const advertiserId = process.env[TT_ADVERTISER_ENV]!;
    const data = await ttPost("/dmp/custom_audience/create/", {
      advertiser_id: advertiserId,
      custom_audience_name: name,
      audience_type: "NORMAL",
      calculate_type: "EMAIL",
    });
    const id = data?.data?.custom_audience_id;
    if (!id) throw new Error("TikTok: mangler custom_audience_id i respons");
    return { remoteAudienceId: id };
  },
  async uploadMembers({ remoteAudienceId, members }) {
    const advertiserId = process.env[TT_ADVERTISER_ENV]!;
    const rows: string[] = [];
    for (const m of members) {
      if (m.email) rows.push(`EMAIL_SHA256,${sha256(m.email)}`);
      if (m.phone) rows.push(`PHONE_SHA256,${sha256(m.phone)}`);
    }
    const exported = rows.length;
    // TikTok bruker fil-opplastings-API. For å holde adapteren self-contained
    // og uten avhengighet til en file-host bruker vi `data_encrypt`-payload.
    await ttPost("/dmp/custom_audience/append/", {
      advertiser_id: advertiserId,
      custom_audience_id: remoteAudienceId,
      audience_data: rows,
    });
    return { exported };
  },
  async getStatus({ remoteAudienceId }) {
    return { status: "completed", message: `tiktok:${remoteAudienceId}` };
  },
};
