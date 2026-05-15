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
  type DeltaResult,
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

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as KlaviyoSettings;
    const c = destination.credentials as KlaviyoCreds;
    if (!c.apiKey) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_api_key" }],
      };
    }
    const errors: Array<{ memberId: string; message: string }> = [];
    let addedSent = 0, addedFailed = 0, removedSent = 0, removedFailed = 0;

    if (added.length > 0) {
      const res = await klaviyoAdapter.sync(destination, added);
      addedSent = res.sent;
      addedFailed = res.failed;
      for (const e of res.errors) errors.push({ memberId: `added:${e.memberId}`, message: e.message });
    }

    if (removed.length > 0) {
      // Bulk-fjerning fra liste: DELETE /lists/{id}/relationships/profiles/
      // krever profil-ID. Vi har bare e-post/telefon, så vi må slå opp
      // profil-ID først via search. For MVP sender vi enkeltkall pr.
      // medlem med email-search → relationship-delete.
      for (const m of removed) {
        if (!m.email) {
          removedFailed++;
          errors.push({ memberId: `removed:${m.profileId}`, message: "no_email_for_lookup" });
          continue;
        }
        try {
          const search = await fetch(
            `https://a.klaviyo.com/api/profiles/?filter=${encodeURIComponent(`equals(email,"${m.email}")`)}`,
            {
              headers: {
                Authorization: `Klaviyo-API-Key ${c.apiKey}`,
                revision: "2024-10-15",
                accept: "application/json",
              },
            },
          );
          if (!search.ok) {
            removedFailed++;
            errors.push({ memberId: `removed:${m.profileId}`, message: `klaviyo_search_${search.status}` });
            continue;
          }
          const j = (await search.json().catch(() => ({}))) as { data?: Array<{ id?: string }> };
          const pid = j.data?.[0]?.id;
          if (!pid) { removedFailed++; errors.push({ memberId: `removed:${m.profileId}`, message: "klaviyo_profile_not_found" }); continue; }
          const del = await fetch(
            `https://a.klaviyo.com/api/lists/${encodeURIComponent(s.listId!)}/relationships/profiles/`,
            {
              method: "DELETE",
              headers: {
                Authorization: `Klaviyo-API-Key ${c.apiKey}`,
                revision: "2024-10-15",
                "Content-Type": "application/json",
                accept: "application/json",
              },
              body: JSON.stringify({ data: [{ type: "profile", id: pid }] }),
            },
          );
          if (!del.ok && del.status !== 204) {
            removedFailed++;
            errors.push({ memberId: `removed:${m.profileId}`, message: `klaviyo_delete_${del.status}` });
          } else {
            removedSent++;
          }
        } catch (err) {
          removedFailed++;
          errors.push({ memberId: `removed:${m.profileId}`, message: err instanceof Error ? err.message : String(err) });
        }
      }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors };
  },
};
