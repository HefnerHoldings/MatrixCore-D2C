// Task #2305 — Klaviyo lists. API: 2024-10.
//
// Settings: { listId }
// Credentials: { apiKey } (private API key, "pk_*")
//
// Klaviyo subscribe-profiles-jobben er asynkron — vi POST'er payloaden
// og lar Klaviyo bekrefte. Vi returnerer "sent" = antall medlemmer i
// payloaden hvis 202.
import type { CdpDestination } from "@shared/schema";
import {
  type AudienceMember,
  type DestinationAdapter,
  type SyncResult,
} from "./types";
import { logger } from "../../../logger";

const TAG = "CDP/Klaviyo";

interface KlaviyoCreds { apiKey?: string }
interface KlaviyoSettings { listId?: string }

export const klaviyoAdapter: DestinationAdapter = {
  type: "klaviyo",

  validate(destination: CdpDestination): void {
    const s = destination.settings as KlaviyoSettings;
    if (!s.listId) throw new Error("klaviyo: settings.listId mangler");
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as KlaviyoSettings;
    const c = destination.credentials as KlaviyoCreds;
    if (!c.apiKey) {
      logger.warn(TAG, "Mangler apiKey — kjører i dry-run", { destinationId: destination.id });
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "missing_api_key" }] };
    }

    const profiles = members.flatMap((m) => {
      if (!m.email && !m.phone) return [];
      return [{
        type: "profile",
        attributes: {
          email: m.email ?? undefined,
          phone_number: m.phone ?? undefined,
          first_name: m.firstName ?? undefined,
          last_name: m.lastName ?? undefined,
        },
      }];
    });

    if (profiles.length === 0) {
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "no_eligible_members" }] };
    }

    try {
      const res = await fetch("https://a.klaviyo.com/api/profile-subscription-bulk-create-jobs/", {
        method: "POST",
        headers: {
          Authorization: `Klaviyo-API-Key ${c.apiKey}`,
          revision: "2024-10-15",
          "Content-Type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({
          data: {
            type: "profile-subscription-bulk-create-job",
            attributes: { profiles: { data: profiles } },
            relationships: { list: { data: { type: "list", id: s.listId } } },
          },
        }),
      });
      if (!res.ok && res.status !== 202) {
        const text = await res.text().catch(() => "");
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `klaviyo_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      return { sent: profiles.length, failed: members.length - profiles.length, errors: [] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "sync failed", { destinationId: destination.id, error: msg });
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: msg }] };
    }
  },
};
