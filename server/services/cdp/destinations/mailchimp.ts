// Task #2305 — Mailchimp lists.
//
// Settings: { listId, dataCenter } (dataCenter = us1, us2, ...)
// Credentials: { apiKey } (kan også inneholde dc som suffiks: "abc-us1")
import type { CdpDestination } from "@shared/schema";
import {
  type AudienceMember,
  type DestinationAdapter,
  type SyncResult,
} from "./types";
import { logger } from "../../../logger";

const TAG = "CDP/Mailchimp";

interface MailchimpCreds { apiKey?: string }
interface MailchimpSettings { listId?: string; dataCenter?: string; status?: "subscribed" | "transactional" }

function inferDc(creds: MailchimpCreds, settings: MailchimpSettings): string | null {
  if (settings.dataCenter) return settings.dataCenter;
  const k = creds.apiKey ?? "";
  const idx = k.lastIndexOf("-");
  return idx > -1 ? k.slice(idx + 1) : null;
}

export const mailchimpAdapter: DestinationAdapter = {
  type: "mailchimp",

  validate(destination: CdpDestination): void {
    const s = destination.settings as MailchimpSettings;
    if (!s.listId) throw new Error("mailchimp: settings.listId mangler");
  },

  async sync(destination: CdpDestination, members: AudienceMember[]): Promise<SyncResult> {
    const s = destination.settings as MailchimpSettings;
    const c = destination.credentials as MailchimpCreds;
    if (!c.apiKey) {
      logger.warn(TAG, "Mangler apiKey — kjører i dry-run", { destinationId: destination.id });
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "missing_api_key" }] };
    }
    const dc = inferDc(c, s);
    if (!dc) {
      return { sent: 0, failed: members.length, errors: [{ memberId: "*", message: "missing_data_center" }] };
    }

    const eligible = members.filter((m) => !!m.email);
    const status = s.status ?? "subscribed";
    const operations = eligible.map((m) => ({
      method: "PUT",
      path: `/lists/${s.listId}/members/${encodeURIComponent(m.email!.toLowerCase())}`,
      body: JSON.stringify({
        email_address: m.email,
        status_if_new: status,
        merge_fields: {
          FNAME: m.firstName ?? "",
          LNAME: m.lastName ?? "",
        },
      }),
    }));

    if (operations.length === 0) {
      return { sent: 0, failed: 0, errors: [{ memberId: "*", message: "no_eligible_members" }] };
    }

    try {
      // Bruk batch-endpoint for å håndtere store lister effektivt.
      const auth = Buffer.from(`anystring:${c.apiKey}`).toString("base64");
      const res = await fetch(`https://${dc}.api.mailchimp.com/3.0/batches`, {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
        body: JSON.stringify({ operations }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        return {
          sent: 0,
          failed: members.length,
          errors: [{ memberId: "*", message: `mailchimp_${res.status}: ${text.slice(0, 240)}` }],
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
