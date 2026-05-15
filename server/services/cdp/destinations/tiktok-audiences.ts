// Task #2305 — TikTok Custom Audiences (Marketing API).
//
// Settings: { advertiserId, audienceId }
// Credentials: { accessToken }
import type { CdpDestination } from "@shared/schema";
import {
  type AudienceMember,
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
        headers: {
          "Access-Token": c.accessToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          advertiser_id: s.advertiserId,
          custom_audience_id: s.audienceId,
          calculate_type: "APPEND",
          data,
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `tiktok_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      return { sent: data.length, failed: members.length - data.length, errors: [] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "sync failed", { destinationId: destination.id, error: msg });
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: msg }] };
    }
  },
};
