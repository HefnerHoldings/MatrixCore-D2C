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

    const operations = members.flatMap((m) => {
      const identifiers: Array<Record<string, string>> = [];
      const e = hashedEmail(m.email);
      const p = hashedPhone(m.phone);
      if (e) identifiers.push({ hashedEmail: e });
      if (p) identifiers.push({ hashedPhoneNumber: p });
      if (identifiers.length === 0) return [];
      return [{ create: { userIdentifiers: identifiers } }];
    });

    const url = `https://googleads.googleapis.com/${ADS_API_VERSION}/customers/${encodeURIComponent(s.customerId!)}/offlineUserDataJobs:addOperations`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${c.accessToken}`,
          "developer-token": c.developerToken,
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
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `google_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      return { sent: operations.length, failed: members.length - operations.length, errors: [] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "sync failed", { destinationId: destination.id, error: msg });
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: msg }] };
    }
  },
};
