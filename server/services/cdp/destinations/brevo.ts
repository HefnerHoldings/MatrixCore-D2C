// Task #2305 — Brevo (tidl. Sendinblue) contacts.
//
// Settings: { listId }
// Credentials: { apiKey } (xkeysib-*)
import type { CdpDestination } from "@shared/schema";
import {
  type AudienceMember,
  type DestinationAdapter,
  type SyncResult,
} from "./types";
import { logger } from "../../../logger";

const TAG = "CDP/Brevo";

interface BrevoCreds { apiKey?: string }
interface BrevoSettings { listId?: number | string }

export const brevoAdapter: DestinationAdapter = {
  type: "brevo",

  validate(destination: CdpDestination): void {
    const s = destination.settings as BrevoSettings;
    if (s.listId === undefined || s.listId === null || s.listId === "") {
      throw new Error("brevo: settings.listId mangler");
    }
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as BrevoSettings;
    const c = destination.credentials as BrevoCreds;
    if (!c.apiKey) {
      logger.warn(TAG, "Mangler apiKey — kjører i dry-run", { destinationId: destination.id });
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "missing_api_key" }] };
    }

    const eligible = members.filter((m) => m.email);
    if (eligible.length === 0) {
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "no_eligible_members" }] };
    }

    const listId = typeof s.listId === "string" ? Number(s.listId) : s.listId;
    try {
      const res = await fetch("https://api.brevo.com/v3/contacts/import", {
        method: "POST",
        headers: { "api-key": c.apiKey, "Content-Type": "application/json", accept: "application/json" },
        body: JSON.stringify({
          listIds: [listId],
          updateExistingContacts: true,
          emptyContactsAttributes: false,
          jsonBody: eligible.map((m) => ({
            email: m.email,
            attributes: {
              FIRSTNAME: m.firstName ?? "",
              LASTNAME: m.lastName ?? "",
              SMS: m.phone ?? "",
            },
          })),
        }),
      });
      if (!res.ok && res.status !== 202) {
        const text = await res.text().catch(() => "");
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `brevo_${res.status}: ${text.slice(0, 240)}` }],
        };
      }
      return { sent: eligible.length, failed: members.length - eligible.length, errors: [] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(TAG, "sync failed", { destinationId: destination.id, error: msg });
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: msg }] };
    }
  },
};
