// Task #2305 — Google Ads Customer Match.
//
// Settings: { customerId, userListId, loginCustomerId? }
// Credentials: { accessToken, developerToken, refreshToken? }
//
// Bygger en `OfflineUserDataJob` med `userIdentifiers` (hashed email +
// phone). Implementerer kun "create + add" i MVP — full job-orkestrering
// (run/stop, polling) er V2.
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

const TAG = "CDP/GoogleAds";
const ADS_API_VERSION = "v17";

interface GoogleCreds { accessToken?: string; developerToken?: string; loginCustomerId?: string }
interface GoogleSettings { customerId?: string; userListId?: string }

export const googleCustomerMatchAdapter: DestinationAdapter = {
  type: "google_customer_match",

  validate(destination: CdpDestination): void {
    const s = destination.settings as GoogleSettings;
    if (!s.customerId) throw new Error("google_customer_match: settings.customerId mangler");
    if (!s.userListId) throw new Error("google_customer_match: settings.userListId mangler");
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as GoogleSettings;
    const c = destination.credentials as GoogleCreds;
    if (!c.accessToken || !c.developerToken) {
      logger.warn(TAG, "Mangler credentials — kjører i dry-run", { destinationId: destination.id });
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "missing_credentials" }] };
    }

    const r = await googleAddOps(s, c, members, "create");
    if (!r.ok) {
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: r.error! }] };
    }
    return { sent: r.opsCount, failed: members.length - r.opsCount, errors: [] };
  },

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as GoogleSettings;
    const c = destination.credentials as GoogleCreds;
    if (!c.accessToken || !c.developerToken) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_credentials" }],
      };
    }
    const errors: Array<{ memberId: string; message: string }> = [];
    let addedSent = 0, addedFailed = 0, removedSent = 0, removedFailed = 0;
    if (added.length > 0) {
      const r = await googleAddOps(s, c, added, "create");
      if (r.ok) { addedSent = r.opsCount; addedFailed = added.length - r.opsCount; }
      else { addedFailed = added.length; errors.push({ memberId: "added", message: r.error! }); }
    }
    if (removed.length > 0) {
      const r = await googleAddOps(s, c, removed, "remove");
      if (r.ok) { removedSent = r.opsCount; removedFailed = removed.length - r.opsCount; }
      else { removedFailed = removed.length; errors.push({ memberId: "removed", message: r.error! }); }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors };
  },
};

async function googleAddOps(
  s: GoogleSettings, c: GoogleCreds, members: AudienceMember[], opKind: "create" | "remove",
): Promise<{ ok: boolean; opsCount: number; error?: string }> {
  const operations = members.flatMap((m) => {
    const identifiers: Array<Record<string, string>> = [];
    const e = hashedEmail(m.email);
    const p = hashedPhone(m.phone);
    if (e) identifiers.push({ hashedEmail: e });
    if (p) identifiers.push({ hashedPhoneNumber: p });
    if (identifiers.length === 0) return [];
    return [{ [opKind]: { userIdentifiers: identifiers } }];
  });
  const url = `https://googleads.googleapis.com/${ADS_API_VERSION}/customers/${encodeURIComponent(s.customerId!)}/offlineUserDataJobs:addOperations`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${c.accessToken}`,
        "developer-token": c.developerToken!,
        "Content-Type": "application/json",
        ...(c.loginCustomerId ? { "login-customer-id": c.loginCustomerId } : {}),
      },
      body: JSON.stringify({
        resourceName: `customers/${s.customerId}/userLists/${s.userListId}`,
        operations,
        enablePartialFailure: true,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, opsCount: 0, error: `google_${opKind}_${res.status}: ${text.slice(0, 240)}` };
    }
    return { ok: true, opsCount: operations.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error(TAG, `${opKind} failed`, { error: msg });
    return { ok: false, opsCount: 0, error: msg };
  }
}
