// Task #2305 — Brevo (tidl. Sendinblue) contacts.
//
// Settings: { listId }
// Credentials: { apiKey } (xkeysib-*)
import type { CdpDestination } from "@shared/schema";
import {
  aggregateAdapterErrors,
  type AdapterChunkError,
  type AudienceMember,
  type DeltaResult,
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

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as BrevoSettings;
    const c = destination.credentials as BrevoCreds;
    if (!c.apiKey) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_api_key" }],
      };
    }
    const listId = typeof s.listId === "string" ? Number(s.listId) : s.listId;
    const errors: AdapterChunkError[] = [];
    let addedSent = 0, addedFailed = 0, removedSent = 0, removedFailed = 0;

    const addedEmails = added.map((m) => m.email).filter((e): e is string => !!e);
    addedFailed = added.length - addedEmails.length;
    if (addedEmails.length > 0) {
      try {
        const res = await fetch("https://api.brevo.com/v3/contacts/import", {
          method: "POST",
          headers: { "api-key": c.apiKey, "Content-Type": "application/json", accept: "application/json" },
          body: JSON.stringify({
            listIds: [listId], updateExistingContacts: true, emptyContactsAttributes: false,
            jsonBody: added.filter((m) => !!m.email).map((m) => ({
              email: m.email,
              attributes: { FIRSTNAME: m.firstName ?? "", LASTNAME: m.lastName ?? "", SMS: m.phone ?? "" },
            })),
          }),
        });
        if (!res.ok && res.status !== 202) {
          const text = await res.text().catch(() => "");
          addedFailed += addedEmails.length;
          errors.push({ memberId: "added", message: `brevo_add_${res.status}: ${text.slice(0, 240)}`, affected: addedEmails.length });
        } else {
          addedSent = addedEmails.length;
        }
      } catch (err) {
        addedFailed += addedEmails.length;
        errors.push({ memberId: "added", message: err instanceof Error ? err.message : String(err), affected: addedEmails.length });
      }
    }

    const removedEmails = removed.map((m) => m.email).filter((e): e is string => !!e);
    removedFailed = removed.length - removedEmails.length;
    if (removedEmails.length > 0) {
      // Brevo `/contacts/lists/{id}/contacts/remove` aksepterer maks
      // 150 e-poster pr. kall. Vi batcher med god margin (100) slik at
      // store remove-kjøringer (>100) ikke ryker på rate-limit eller
      // payload-grense.
      const REMOVE_BATCH = 100;
      for (let i = 0; i < removedEmails.length; i += REMOVE_BATCH) {
        const chunk = removedEmails.slice(i, i + REMOVE_BATCH);
        try {
          const res = await fetch(`https://api.brevo.com/v3/contacts/lists/${listId}/contacts/remove`, {
            method: "POST",
            headers: { "api-key": c.apiKey, "Content-Type": "application/json", accept: "application/json" },
            body: JSON.stringify({ emails: chunk }),
          });
          if (!res.ok && res.status !== 201) {
            const text = await res.text().catch(() => "");
            removedFailed += chunk.length;
            errors.push({ memberId: "removed", message: `brevo_remove_${res.status}: ${text.slice(0, 240)}`, affected: chunk.length });
          } else {
            removedSent += chunk.length;
          }
        } catch (err) {
          removedFailed += chunk.length;
          errors.push({ memberId: "removed", message: err instanceof Error ? err.message : String(err), affected: chunk.length });
        }
      }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors: aggregateAdapterErrors(errors) };
  },
};
