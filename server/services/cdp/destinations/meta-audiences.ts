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
  type DeltaResult,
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
    const r = await metaUsers(s, c, members, "POST");
    if (!r.ok) {
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: r.error! }] };
    }
    return { sent: r.received ?? members.length, failed: 0, errors: [], remoteAudienceId: s.audienceId ?? null };
  },

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as MetaSettings;
    const c = destination.credentials as MetaCreds;
    if (!c.accessToken) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_access_token" }],
      };
    }
    const errors: Array<{ memberId: string; message: string }> = [];
    let addedSent = 0, addedFailed = 0, removedSent = 0, removedFailed = 0;
    if (added.length > 0) {
      const r = await metaUsers(s, c, added, "POST");
      if (r.ok) addedSent = r.received ?? added.length;
      else { addedFailed = added.length; errors.push({ memberId: "added", message: r.error! }); }
    }
    if (removed.length > 0) {
      const r = await metaUsers(s, c, removed, "DELETE");
      if (r.ok) removedSent = r.received ?? removed.length;
      else { removedFailed = removed.length; errors.push({ memberId: "removed", message: r.error! }); }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors };
  },
};

async function metaUsers(
  s: MetaSettings, c: MetaCreds, members: AudienceMember[], method: "POST" | "DELETE",
): Promise<{ ok: boolean; received?: number; error?: string }> {
  const schema = ["EMAIL", "PHONE", "FN", "LN", "COUNTRY"];
  const data = members.map((m) => [
    hashedEmail(m.email) ?? "",
    hashedPhone(m.phone) ?? "",
    hashedName(m.firstName) ?? "",
    hashedName(m.lastName) ?? "",
    (m.countryCode ?? "").toLowerCase(),
  ]);
  const url = `https://graph.facebook.com/${META_API_VERSION}/${encodeURIComponent(s.audienceId!)}/users`;
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: { schema, data }, access_token: c.accessToken }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `meta_${method.toLowerCase()}_${res.status}: ${text.slice(0, 240)}` };
    }
    const json = (await res.json().catch(() => ({}))) as { num_received?: number };
    return { ok: true, received: json.num_received ?? members.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `${method} failed`, { destinationId: s.audienceId, error: msg });
    return { ok: false, error: msg };
  }
}
