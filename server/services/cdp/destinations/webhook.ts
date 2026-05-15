// Task #2305 — Generisk webhook-destinasjon. POST'er audience som JSON.
//
// Settings: { url, hashPii? }
// Credentials: { secret? } — sendes som `Authorization: Bearer <secret>`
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

const TAG = "CDP/Webhook";

interface WebhookCreds { secret?: string }
interface WebhookSettings { url?: string; hashPii?: boolean }

export const webhookAdapter: DestinationAdapter = {
  type: "webhook",

  validate(destination: CdpDestination): void {
    const s = destination.settings as WebhookSettings;
    if (!s.url || !/^https?:\/\//i.test(s.url)) {
      throw new Error("webhook: settings.url må være en gyldig http(s)-URL");
    }
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as WebhookSettings;
    const c = destination.credentials as WebhookCreds;
    const payload = members.map((m) => ({
      profileId: m.profileId,
      customerId: m.customerId,
      email: s.hashPii ? hashedEmail(m.email) : m.email,
      phone: s.hashPii ? hashedPhone(m.phone) : m.phone,
      firstName: m.firstName,
      lastName: m.lastName,
      countryCode: m.countryCode,
    }));

    try {
      const res = await fetch(s.url!, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(c.secret ? { Authorization: `Bearer ${c.secret}` } : {}),
        },
        body: JSON.stringify({ destinationId: destination.id, members: payload }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `webhook_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      return { sent: payload.length, failed: 0, errors: [] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "sync failed", { destinationId: destination.id, error: msg });
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: msg }] };
    }
  },

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as WebhookSettings;
    const c = destination.credentials as WebhookCreds;
    const mapMember = (m: AudienceMember) => ({
      profileId: m.profileId,
      customerId: m.customerId,
      email: s.hashPii ? hashedEmail(m.email) : m.email,
      phone: s.hashPii ? hashedPhone(m.phone) : m.phone,
      firstName: m.firstName,
      lastName: m.lastName,
      countryCode: m.countryCode,
    });
    try {
      const res = await fetch(s.url!, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(c.secret ? { Authorization: `Bearer ${c.secret}` } : {}),
        },
        body: JSON.stringify({
          destinationId: destination.id,
          action: "delta",
          added: added.map(mapMember),
          removed: removed.map(mapMember),
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return {
          addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
          errors: [{ memberId: "*", message: `webhook_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      return {
        addedSent: added.length, addedFailed: 0,
        removedSent: removed.length, removedFailed: 0,
        errors: [],
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "syncDelta failed", { destinationId: destination.id, error: msg });
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: msg }],
      };
    }
  },
};
