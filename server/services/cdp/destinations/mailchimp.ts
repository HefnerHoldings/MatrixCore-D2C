// Task #2305 — Mailchimp lists.
//
// Settings: { listId, dataCenter } (dataCenter = us1, us2, ...)
// Credentials: { apiKey } (kan også inneholde dc som suffiks: "abc-us1")
import type { CdpDestination } from "@shared/schema";
import { createHash } from "crypto";
import {
  aggregateAdapterErrors,
  type AdapterChunkError,
  type AudienceMember,
  type DeltaResult,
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

  async syncDelta(destination, { added, removed }): Promise<DeltaResult> {
    const s = destination.settings as MailchimpSettings;
    const c = destination.credentials as MailchimpCreds;
    if (!c.apiKey) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_api_key" }],
      };
    }
    const dc = inferDc(c, s);
    if (!dc) {
      return {
        addedSent: 0, addedFailed: added.length, removedSent: 0, removedFailed: removed.length,
        errors: [{ memberId: "*", message: "missing_data_center" }],
      };
    }
    const errors: AdapterChunkError[] = [];
    let addedSent = 0, addedFailed = 0, removedSent = 0, removedFailed = 0;
    const status = s.status ?? "subscribed";
    const auth = Buffer.from(`anystring:${c.apiKey}`).toString("base64");

    type Op = { method: string; path: string; body: string };
    const addedOps: Op[] = [];
    const removedOps: Op[] = [];
    for (const m of added) {
      if (!m.email) { addedFailed++; continue; }
      addedOps.push({
        method: "PUT",
        path: `/lists/${s.listId}/members/${encodeURIComponent(m.email.toLowerCase())}`,
        body: JSON.stringify({
          email_address: m.email, status_if_new: status, status,
          merge_fields: { FNAME: m.firstName ?? "", LNAME: m.lastName ?? "" },
        }),
      });
    }
    for (const m of removed) {
      if (!m.email) { removedFailed++; continue; }
      // Mailchimp: PATCH til "unsubscribed" — mer trygt enn DELETE som
      // er permanent og skaper revisjons-spor i auditen.
      const hash = createHash("md5").update(m.email.toLowerCase()).digest("hex");
      removedOps.push({
        method: "PATCH",
        path: `/lists/${s.listId}/members/${hash}`,
        body: JSON.stringify({ status: "unsubscribed" }),
      });
    }
    if (addedOps.length === 0 && removedOps.length === 0) {
      return { addedSent, addedFailed, removedSent, removedFailed, errors };
    }

    // Mailchimp `/batches` har ingen hard grense, men store batcher
    // (>500 ops) treffer rate-limit og responsen blir ustabil. Vi
    // chunker derfor ops i bolker på 500 og teller suksess/feil pr.
    // bolk i stedet for å nullstille hele batchen ved én feil.
    const BATCH_SIZE = 500;
    type ChunkKind = "added" | "removed";
    const chunks: Array<{ kind: ChunkKind; ops: Op[] }> = [];
    for (let i = 0; i < addedOps.length; i += BATCH_SIZE) {
      chunks.push({ kind: "added", ops: addedOps.slice(i, i + BATCH_SIZE) });
    }
    for (let i = 0; i < removedOps.length; i += BATCH_SIZE) {
      chunks.push({ kind: "removed", ops: removedOps.slice(i, i + BATCH_SIZE) });
    }

    for (const chunk of chunks) {
      try {
        const res = await fetch(`https://${dc}.api.mailchimp.com/3.0/batches`, {
          method: "POST",
          headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
          body: JSON.stringify({ operations: chunk.ops }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          const msg = `mailchimp_${res.status}: ${text.slice(0, 240)}`;
          if (chunk.kind === "added") addedFailed += chunk.ops.length;
          else removedFailed += chunk.ops.length;
          errors.push({ memberId: chunk.kind, message: msg, affected: chunk.ops.length });
        } else {
          if (chunk.kind === "added") addedSent += chunk.ops.length;
          else removedSent += chunk.ops.length;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "syncDelta failed", { destinationId: destination.id, error: msg });
        if (chunk.kind === "added") addedFailed += chunk.ops.length;
        else removedFailed += chunk.ops.length;
        errors.push({ memberId: chunk.kind, message: msg, affected: chunk.ops.length });
      }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors: aggregateAdapterErrors(errors) };
  },
};
