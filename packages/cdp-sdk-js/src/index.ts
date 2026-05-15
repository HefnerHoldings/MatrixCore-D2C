// Task #2440 — CDP MVP-1 JS-SDK.
//
// Eksponerer:
//   - createCdpClient({ baseUrl, sourceKey?, frontSlug? }) — fabrikator.
//   - client.track / identify / page — single-event-helper (bruker
//     `/api/v1/cdp/*`-endepunktene som er bakoverkompatible med Task
//     #2300-storefront-SDK-en).
//   - client.batch(events, { idempotencyKey? }) — batch-ingest mot
//     `/api/public/v1/cdp/events` med Idempotency-Key-header.
//   - getOrCreateAnonymousId() — lagrer en stabil anonym-id i
//     localStorage (browser) eller genererer en flyktig (server).
//
// Auth-modeller:
//   1. Storefront i browser: ingen `sourceKey`. Vi sender X-Front-Slug
//      og lar admin-resolverens front-stempel velge tenant.
//   2. Server-til-server: oppgi `sourceKey: "sk_cdp_…"`. Vi sender
//      `Authorization: Bearer <key>`. Tenant utledes server-side fra
//      cdp_source_keys-raden.

const ANON_KEY = "matrixcore_cdp_anon_id";

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return (crypto as { randomUUID: () => string }).randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getOrCreateAnonymousId(): string {
  if (typeof window === "undefined") return uuid();
  try {
    const existing = window.localStorage.getItem(ANON_KEY);
    if (existing) return existing;
    const fresh = uuid();
    window.localStorage.setItem(ANON_KEY, fresh);
    return fresh;
  } catch {
    return uuid();
  }
}

export interface CdpEventPayload {
  type?: "track" | "identify" | "page" | "screen" | "group";
  eventName: string;
  anonymousId?: string | null;
  email?: string | null;
  phone?: string | null;
  customerId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  traits?: Record<string, unknown>;
  properties?: Record<string, unknown>;
  context?: Record<string, unknown>;
  occurredAt?: string;
  /** Per-event idempotency-key. Overstyrer header-versjonen i batch. */
  messageId?: string;
}

export interface CdpClientOptions {
  baseUrl: string;
  /** Server-til-server: send `Authorization: Bearer <sourceKey>`. */
  sourceKey?: string;
  /** Storefront i browser: send `X-Front-Slug` så admin-resolveren stemper tenant. */
  frontSlug?: string;
  fetchImpl?: typeof fetch;
}

export interface CdpBatchOptions {
  /** Single Idempotency-Key for hele batchen (gjelder kun når batchen
   *  inneholder ÉN event uten egen `messageId`). */
  idempotencyKey?: string;
}

export interface CdpBatchResult {
  ok: boolean;
  accepted: number;
  duplicates: number;
  failed: number;
  results: Array<{
    index: number;
    status: "accepted" | "duplicate" | "failed";
    eventId?: string;
    profileId?: string | null;
    error?: string;
  }>;
}

export interface CdpClient {
  track(input: CdpEventPayload): Promise<{ ok: boolean; eventId?: string; profileId?: string | null }>;
  identify(input: Omit<CdpEventPayload, "eventName" | "type">): Promise<{ ok: boolean; profileId?: string; created?: boolean; merged?: boolean }>;
  page(input: Partial<CdpEventPayload> & { eventName?: string }): Promise<{ ok: boolean; eventId?: string; profileId?: string | null }>;
  batch(events: CdpEventPayload[], opts?: CdpBatchOptions): Promise<CdpBatchResult>;
  /** Stabil anonym-id som klienten har generert (null på server uten persistens). */
  anonymousId(): string;
}

export function createCdpClient(options: CdpClientOptions): CdpClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const anonymousId = getOrCreateAnonymousId();

  function buildHeaders(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json", ...(extra ?? {}) };
    if (options.sourceKey) h["Authorization"] = `Bearer ${options.sourceKey}`;
    if (options.frontSlug) h["X-Front-Slug"] = options.frontSlug;
    return h;
  }

  async function postJson<T>(path: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    const res = await fetchImpl(`${options.baseUrl}${path}`, {
      method: "POST",
      headers: buildHeaders(headers),
      body: JSON.stringify(body),
      credentials: "include",
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`cdp_request_failed: ${res.status} ${text || res.statusText}`);
    }
    return (await res.json()) as T;
  }

  function withAnon(input: CdpEventPayload): CdpEventPayload {
    return { ...input, anonymousId: input.anonymousId ?? anonymousId };
  }

  return {
    anonymousId() { return anonymousId; },

    async track(input) {
      return postJson("/api/v1/cdp/track", withAnon({ type: "track", ...input }));
    },

    async identify(input) {
      return postJson("/api/v1/cdp/identify", { anonymousId, ...input });
    },

    async page(input) {
      return postJson("/api/v1/cdp/page", withAnon({
        type: "page",
        eventName: input.eventName ?? "page_viewed",
        ...input,
      }));
    },

    async batch(events, opts) {
      if (events.length === 0) {
        return { ok: true, accepted: 0, duplicates: 0, failed: 0, results: [] };
      }
      const headers: Record<string, string> = {};
      if (opts?.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
      const payload = { events: events.map((e) => withAnon({ type: "track", ...e })) };
      return postJson<CdpBatchResult>("/api/public/v1/cdp/events", payload, headers);
    },
  };
}

export default createCdpClient;
