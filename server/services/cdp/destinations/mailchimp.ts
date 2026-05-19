// Task #2305 — Mailchimp lists.
//
// Settings: { listId, dataCenter } (dataCenter = us1, us2, ...)
// Credentials: { apiKey } (kan også inneholde dc som suffiks: "abc-us1")
import type { CdpDestination } from "@shared/schema";
import {
  cdpMailchimpPollingSchema,
  type CdpMailchimpSettings,
} from "@shared/schema/cdp";
import { SYSTEM_SETTING_KEYS, systemSettings } from "@shared/schema/fronts";
import { eq } from "drizzle-orm";
import { createHash } from "crypto";
import zlib from "node:zlib";
// @ts-expect-error — tar-stream har ingen typer i prosjektet.
import tarStream from "tar-stream";
import {
  aggregateAdapterErrors,
  type AdapterChunkError,
  type AudienceMember,
  type DeltaResult,
  type DestinationAdapter,
  type SyncResult,
} from "./types";
import { logger } from "../../../logger";
import { db } from "../../../db";

const TAG = "CDP/Mailchimp";

interface MailchimpCreds { apiKey?: string }
type MailchimpSettings = CdpMailchimpSettings;

function inferDc(creds: MailchimpCreds, settings: MailchimpSettings): string | null {
  if (settings.dataCenter) return settings.dataCenter;
  const k = creds.apiKey ?? "";
  const idx = k.lastIndexOf("-");
  return idx > -1 ? k.slice(idx + 1) : null;
}

// Task #2358 — Mailchimp `/3.0/batches` er asynkron. POST returnerer
// 200 OK så snart bolken er køet, ikke når operasjonene faktisk er
// kjørt. Vi må derfor polle `/3.0/batches/{id}` til den er
// `finished`, og hvis `errored_operations > 0` hente
// `response_body_url` (en gzippet tar med JSON-resultater pr.
// operasjon) og mappe per-op-feil tilbake til addedFailed/
// removedFailed + errors.
interface ResolvedPollConfig {
  initialDelayMs: number;
  maxDelayMs: number;
  timeoutMs: number;
}

const DEFAULT_POLL_CONFIG: ResolvedPollConfig = {
  initialDelayMs: 500,
  maxDelayMs: 5_000,
  timeoutMs: 60_000,
};

// Task #2365 — Test-override og global system-settings-fallback.
// Effektiv konfig pr. kjøring slås opp i denne rekkefølgen:
//   1) destination.settings.polling (admin-UI pr. destinasjon)
//   2) system_settings[cdp_mailchimp_polling] (drift-global fallback)
//   3) DEFAULT_POLL_CONFIG
// Test-overrides ligger på toppen for å tvinge små delays i node:test
// uten å trenge DB.
let testOverride: Partial<ResolvedPollConfig> | null = null;

export function __setMailchimpBatchPollingForTesting(
  cfg: Partial<ResolvedPollConfig> | null,
): void {
  testOverride = cfg ?? null;
}

// Lett 30s-cache for system-settings-oppslag så vi ikke treffer DB pr.
// poll-iterasjon (kan være 100+ pr. batch ved store lister).
let systemCache: { value: Partial<ResolvedPollConfig> | null; ts: number } | null = null;
const SYSTEM_CACHE_TTL_MS = 30_000;

async function readSystemPollConfig(): Promise<Partial<ResolvedPollConfig> | null> {
  const now = Date.now();
  if (systemCache && now - systemCache.ts < SYSTEM_CACHE_TTL_MS) {
    return systemCache.value;
  }
  let value: Partial<ResolvedPollConfig> | null = null;
  try {
    const rows = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, SYSTEM_SETTING_KEYS.CDP_MAILCHIMP_POLLING))
      .limit(1);
    const raw = rows[0]?.value;
    if (raw && typeof raw === "object") {
      const parsed = cdpMailchimpPollingSchema.safeParse(raw);
      if (parsed.success) value = parsed.data;
      else {
        logger.warn(TAG, "ugyldig system_settings.cdp_mailchimp_polling — ignorerer", {
          issues: parsed.error.issues.map((i) => i.message),
        });
      }
    }
  } catch (err) {
    // Best-effort — i tester eller hvis system_settings ikke finnes
    // skal vi ikke krasje synken.
    logger.warn(TAG, "kunne ikke lese system_settings.cdp_mailchimp_polling", {
      error: err instanceof Error ? err.message : String(err),
    });
  }
  systemCache = { value, ts: now };
  return value;
}

/** @internal — testene resetter system_settings-cachen. */
export function __resetMailchimpSystemPollCacheForTesting(): void {
  systemCache = null;
}

async function resolvePollConfig(settings: MailchimpSettings): Promise<ResolvedPollConfig> {
  let fromDest: Partial<ResolvedPollConfig> | null = null;
  if (settings.polling) {
    const parsed = cdpMailchimpPollingSchema.safeParse(settings.polling);
    if (parsed.success) {
      fromDest = parsed.data;
    } else {
      logger.warn(TAG, "ugyldig destination.settings.polling — bruker fallback", {
        issues: parsed.error.issues.map((i) => i.message),
      });
    }
  }
  const fromSystem = fromDest ? null : await readSystemPollConfig();
  return {
    ...DEFAULT_POLL_CONFIG,
    ...(fromSystem ?? {}),
    ...(fromDest ?? {}),
    ...(testOverride ?? {}),
  };
}

interface MailchimpBatchStatus {
  id: string;
  status: string;
  total_operations?: number;
  finished_operations?: number;
  errored_operations?: number;
  response_body_url?: string;
}

interface BatchOpResult {
  status_code: number;
  operation_id?: string;
  response?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function pollBatch(
  dc: string,
  auth: string,
  batchId: string,
  cfg: ResolvedPollConfig,
): Promise<MailchimpBatchStatus> {
  const start = Date.now();
  let delay = cfg.initialDelayMs;
  let lastStatus: MailchimpBatchStatus | null = null;
  while (Date.now() - start < cfg.timeoutMs) {
    await sleep(delay);
    const res = await fetch(
      `https://${dc}.api.mailchimp.com/3.0/batches/${encodeURIComponent(batchId)}`,
      { headers: { Authorization: `Basic ${auth}` } },
    );
    if (res.ok) {
      lastStatus = (await res.json()) as MailchimpBatchStatus;
      if (lastStatus.status === "finished") return lastStatus;
    }
    delay = Math.min(delay * 2, cfg.maxDelayMs);
  }
  throw new Error(
    `batch_poll_timeout (last_status=${lastStatus?.status ?? "unknown"})`,
  );
}

async function fetchBatchResponseDetails(url: string): Promise<BatchOpResult[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`response_body_${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const gunzipped = await new Promise<Buffer>((resolve, reject) =>
    zlib.gunzip(buf, (err, out) => (err ? reject(err) : resolve(out))),
  );
  const extract = tarStream.extract();
  const results: BatchOpResult[] = [];
  await new Promise<void>((resolve, reject) => {
    extract.on(
      "entry",
      (
        header: { type?: string; name: string },
        stream: NodeJS.ReadableStream,
        next: () => void,
      ) => {
        const chunks: Buffer[] = [];
        stream.on("data", (c: Buffer) => chunks.push(c));
        stream.on("end", () => {
          if ((header.type ?? "file") === "file" && header.name.endsWith(".json")) {
            try {
              const parsed = JSON.parse(Buffer.concat(chunks).toString("utf-8"));
              if (Array.isArray(parsed)) {
                for (const r of parsed) results.push(r as BatchOpResult);
              }
            } catch {
              /* ignorer ugyldig JSON i én fil */
            }
          }
          next();
        });
        stream.on("error", reject);
        stream.resume();
      },
    );
    extract.on("finish", () => resolve());
    extract.on("error", reject);
    extract.end(gunzipped);
  });
  return results;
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

    type Op = { operation_id: string; method: string; path: string; body: string };
    type OpEntry = { op: Op; memberId: string };
    const addedEntries: OpEntry[] = [];
    const removedEntries: OpEntry[] = [];
    for (let i = 0; i < added.length; i++) {
      const m = added[i]!;
      if (!m.email) { addedFailed++; continue; }
      addedEntries.push({
        memberId: m.profileId ?? m.customerId ?? m.email,
        op: {
          operation_id: `add:${i}`,
          method: "PUT",
          path: `/lists/${s.listId}/members/${encodeURIComponent(m.email.toLowerCase())}`,
          body: JSON.stringify({
            email_address: m.email, status_if_new: status, status,
            merge_fields: { FNAME: m.firstName ?? "", LNAME: m.lastName ?? "" },
          }),
        },
      });
    }
    for (let i = 0; i < removed.length; i++) {
      const m = removed[i]!;
      if (!m.email) { removedFailed++; continue; }
      // Mailchimp: PATCH til "unsubscribed" — mer trygt enn DELETE som
      // er permanent og skaper revisjons-spor i auditen.
      const hash = createHash("md5").update(m.email.toLowerCase()).digest("hex");
      removedEntries.push({
        memberId: m.profileId ?? m.customerId ?? m.email,
        op: {
          operation_id: `rm:${i}`,
          method: "PATCH",
          path: `/lists/${s.listId}/members/${hash}`,
          body: JSON.stringify({ status: "unsubscribed" }),
        },
      });
    }
    if (addedEntries.length === 0 && removedEntries.length === 0) {
      return { addedSent, addedFailed, removedSent, removedFailed, errors };
    }

    // Task #2365 — én resolve pr. syncDelta-kall; gjenbrukes for alle
    // chunks i denne kjøringen.
    const pollCfg = await resolvePollConfig(s);

    // Mailchimp `/batches` har ingen hard grense, men store batcher
    // (>500 ops) treffer rate-limit og responsen blir ustabil. Vi
    // chunker derfor ops i bolker på 500 og teller suksess/feil pr.
    // bolk i stedet for å nullstille hele batchen ved én feil.
    const BATCH_SIZE = 500;
    type ChunkKind = "added" | "removed";
    const chunks: Array<{ kind: ChunkKind; entries: OpEntry[] }> = [];
    for (let i = 0; i < addedEntries.length; i += BATCH_SIZE) {
      chunks.push({ kind: "added", entries: addedEntries.slice(i, i + BATCH_SIZE) });
    }
    for (let i = 0; i < removedEntries.length; i += BATCH_SIZE) {
      chunks.push({ kind: "removed", entries: removedEntries.slice(i, i + BATCH_SIZE) });
    }

    const failChunk = (kind: ChunkKind, n: number) => {
      if (kind === "added") addedFailed += n;
      else removedFailed += n;
    };
    const sentChunk = (kind: ChunkKind, n: number) => {
      if (kind === "added") addedSent += n;
      else removedSent += n;
    };

    for (const chunk of chunks) {
      const operations = chunk.entries.map((e) => e.op);
      let batchId: string | null = null;
      try {
        const res = await fetch(`https://${dc}.api.mailchimp.com/3.0/batches`, {
          method: "POST",
          headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
          body: JSON.stringify({ operations }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          const msg = `mailchimp_${res.status}: ${text.slice(0, 240)}`;
          failChunk(chunk.kind, chunk.entries.length);
          errors.push({ memberId: chunk.kind, message: msg, affected: chunk.entries.length });
          continue;
        }
        const json = (await res.json().catch(() => ({}))) as { id?: string };
        if (!json.id) {
          failChunk(chunk.kind, chunk.entries.length);
          errors.push({ memberId: chunk.kind, message: "mailchimp_missing_batch_id", affected: chunk.entries.length });
          continue;
        }
        batchId = json.id;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "syncDelta POST failed", { destinationId: destination.id, error: msg });
        failChunk(chunk.kind, chunk.entries.length);
        errors.push({ memberId: chunk.kind, message: msg, affected: chunk.entries.length });
        continue;
      }

      // Poll til batch er ferdig.
      let finished: MailchimpBatchStatus;
      try {
        finished = await pollBatch(dc, auth, batchId, pollCfg);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(TAG, "syncDelta poll failed", { destinationId: destination.id, error: msg });
        failChunk(chunk.kind, chunk.entries.length);
        errors.push({ memberId: chunk.kind, message: msg, affected: chunk.entries.length });
        continue;
      }

      const errored = finished.errored_operations ?? 0;
      if (errored === 0) {
        sentChunk(chunk.kind, chunk.entries.length);
        continue;
      }

      // errored > 0 — hent per-op-resultater.
      let details: BatchOpResult[] = [];
      if (finished.response_body_url) {
        try {
          details = await fetchBatchResponseDetails(finished.response_body_url);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          logger.warn(TAG, "kunne ikke lese response_body_url", {
            destinationId: destination.id, batchId, error: msg,
          });
        }
      }

      if (details.length === 0) {
        // Ingen per-op-data — bruk aggregat fra batch-status.
        const failed = Math.min(chunk.entries.length, errored);
        const sent = chunk.entries.length - failed;
        sentChunk(chunk.kind, sent);
        failChunk(chunk.kind, failed);
        errors.push({
          memberId: chunk.kind,
          message: `mailchimp_batch_${failed}_errored_no_body`,
          affected: failed,
        });
        continue;
      }

      const detailById = new Map<string, BatchOpResult>();
      for (const d of details) {
        if (d.operation_id) detailById.set(d.operation_id, d);
      }

      for (const entry of chunk.entries) {
        const detail = detailById.get(entry.op.operation_id);
        if (!detail) {
          // Mailchimp rapporterte feilede ops, men vi fant ikke denne
          // operasjonen i response-body. Konservativt: tell som feilet.
          failChunk(chunk.kind, 1);
          errors.push({
            memberId: entry.memberId,
            message: "mailchimp_batch_op_missing_in_response",
            affected: 1,
          });
          continue;
        }
        if (detail.status_code >= 200 && detail.status_code < 300) {
          sentChunk(chunk.kind, 1);
        } else {
          failChunk(chunk.kind, 1);
          let suffix = "";
          if (detail.response) {
            try {
              const parsed = JSON.parse(detail.response) as {
                detail?: string; title?: string;
              };
              suffix = `: ${(parsed.detail ?? parsed.title ?? "").slice(0, 240)}`;
            } catch {
              suffix = `: ${detail.response.slice(0, 240)}`;
            }
          }
          errors.push({
            memberId: entry.memberId,
            message: `mailchimp_${detail.status_code}${suffix}`,
            affected: 1,
          });
        }
      }
    }
    return { addedSent, addedFailed, removedSent, removedFailed, errors: aggregateAdapterErrors(errors) };
  },
};
