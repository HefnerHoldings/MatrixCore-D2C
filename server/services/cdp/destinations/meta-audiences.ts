// Task #2305 — Meta Custom Audiences (Marketing API).
//
// Settings: { audienceId, accountId }
// Credentials: { accessToken }
//
// Bygger MULTI_KEY-payload med hashed e-post + telefon + fornavn +
// etternavn. Hvis credentials mangler, kjører vi i "dry-run" og
// returnerer 0 sent — sync-row får status="skipped" med error-melding.
import type { CdpDestination } from "@shared/schema";
import {
  type AudienceMember,
  type DestinationAdapter,
  type SyncResult,
  hashedEmail,
  hashedPhone,
  hashedName,
} from "./types";
import { logger } from "../../../logger";

const TAG = "CDP/Meta";
const META_API_VERSION = "v19.0";

interface MetaCreds { accessToken?: string }
interface MetaSettings { audienceId?: string; accountId?: string }

export const metaAudiencesAdapter: DestinationAdapter = {
  type: "meta_audiences",

  validate(destination: CdpDestination): void {
    const s = destination.settings as MetaSettings;
    if (!s.audienceId) throw new Error("meta_audiences: settings.audienceId mangler");
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as MetaSettings;
    const c = destination.credentials as MetaCreds;
    if (!c.accessToken) {
      logger.warn(TAG, "Mangler accessToken — kjører i dry-run", { destinationId: destination.id });
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "missing_access_token" }] };
    }

    // Meta MULTI_KEY: schema som array, data som array av arrays.
    const schema = ["EMAIL", "PHONE", "FN", "LN", "COUNTRY"];
    const data = members.map((m) => [
      hashedEmail(m.email) ?? "",
      hashedPhone(m.phone) ?? "",
      hashedName(m.firstName) ?? "",
      hashedName(m.lastName) ?? "",
      (m.countryCode ?? "").toLowerCase(),
    ]);

    const url = `https://graph.facebook.com/${META_API_VERSION}/${encodeURIComponent(s.audienceId!)}/users`;
    const body = {
      payload: { schema, data },
      access_token: c.accessToken,
    };

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `meta_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      const json = (await res.json().catch(() => ({}))) as { num_received?: number; audience_id?: string };
      return {
        sent: json.num_received ?? members.length,
        failed: 0,
        errors: [],
        remoteAudienceId: json.audience_id ?? s.audienceId ?? null,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "sync failed", { destinationId: destination.id, error: msg });
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: msg }] };
    }
  },
};
