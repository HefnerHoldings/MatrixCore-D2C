// Task #2305 — TikTok Custom Audiences (Marketing API).
//
// Settings: { advertiserId, audienceId }
// Credentials: { accessToken }
import type { CdpDestination } from "@shared/schema";
import {
  type AudienceMember,
  type DeltaResult,
  type DestinationAdapter,
  type SyncResult,
  hashedEmail,
  hashedPhone,
} from "./types";
import { logger } from "../../../logger";

const TAG = "CDP/TikTok";
const TIKTOK_API = "https://business-api.tiktok.com/open_api/v1.3";

interface TikTokCreds { accessToken?: string }
interface TikTokSettings { advertiserId?: string; audienceId?: string }

export const tiktokAudiencesAdapter: DestinationAdapter = {
  type: "tiktok_audiences",

  validate(destination: CdpDestination): void {
    const s = destination.settings as TikTokSettings;
    if (!s.advertiserId) throw new Error("tiktok_audiences: settings.advertiserId mangler");
    if (!s.audienceId) throw new Error("tiktok_audiences: settings.audienceId mangler");
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as TikTokSettings;
    const c = destination.credentials as TikTokCreds;
    if (!c.accessToken) {
      logger.warn(TAG, "Mangler accessToken — kjører i dry-run", { destinationId: destination.id });
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "missing_access_token" }] };
    }

    const r = await tiktokUpload(s, c, members, "APPEND");
    if (!r.ok) return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: r.error! }] };
    return { sent: r.dataCount, failed: members.length - r.dataCount, errors: [] };
  },

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as TikTokSettings;
    const c = destination.credentials as TikTokCreds;
    if (!c.accessToken) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_access_token" }],
      };
    }
    const errors: Array<{ memberId: string; message: string }> = [];
    let addedSent = 0, addedFailed = 0, removedSent = 0, removedFailed = 0;
    if (added.length > 0) {
      const r = await tiktokUpload(s, c, added, "APPEND");
      if (r.ok) { addedSent = r.dataCount; addedFailed = added.length - r.dataCount; }
      else { addedFailed = added.length; errors.push({ memberId: "added", message: r.error! }); }
    }
    if (removed.length > 0) {
      const r = await tiktokUpload(s, c, removed, "DELETE");
      if (r.ok) { removedSent = r.dataCount; removedFailed = removed.length - r.dataCount; }
      else { removedFailed = removed.length; errors.push({ memberId: "removed", message: r.error! }); }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors };
  },
};

async function tiktokUpload(
  s: TikTokSettings, c: TikTokCreds, members: AudienceMember[], calculateType: "APPEND" | "DELETE",
): Promise<{ ok: boolean; dataCount: number; error?: string }> {
  const data = members.map((m) => {
    const row: Record<string, string> = {};
    const e = hashedEmail(m.email);
    const p = hashedPhone(m.phone);
    if (e) row.email = e;
    if (p) row.phone = p;
    return row;
  }).filter((r) => Object.keys(r).length > 0);
  try {
    const res = await fetch(`${TIKTOK_API}/dmp/custom_audience/file/upload/`, {
      method: "POST",
      headers: { "Access-Token": c.accessToken!, "Content-Type": "application/json" },
      body: JSON.stringify({
        advertiser_id: s.advertiserId,
        custom_audience_id: s.audienceId,
        calculate_type: calculateType,
        data,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, dataCount: 0, error: `tiktok_${calculateType.toLowerCase()}_${res.status}: ${text.slice(0, 240)}` };
    }
    return { ok: true, dataCount: data.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `${calculateType} failed`, { error: msg });
    return { ok: false, dataCount: 0, error: msg };
  }
}
