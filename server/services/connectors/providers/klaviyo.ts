// Task #485 — Klaviyo-connector. Mest brukte e-post-marketing utenfor
// Resend. Synker e-post-kontakter, eksporterer våre segmenter som
// Klaviyo-lister, sender ordre som events og henter engasjements-data
// tilbake. API-nøkkel-auth + webhook-mottak (HMAC-SHA256, base64).

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  BaseConnector,
  ConnectorContext,
  ConnectorTestResult,
  ParsedWebhookEvent,
  VerifyContext,
} from "../base-connector";
import type { ActionHandler, ConnectorAction } from "../action-catalog";

export const KLAVIYO_PROVIDER_ID = "klaviyo";

const KLAVIYO_API_BASE = "https://a.klaviyo.com/api";
const KLAVIYO_REVISION = "2024-10-15";

export const klaviyoConnector: BaseConnector = {
  kind: "email_marketing",
  provider: KLAVIYO_PROVIDER_ID,
  displayName: "Klaviyo",
  description:
    "Profil-synk, segment-eksport (våre segmenter blir Klaviyo-lister) og event-tracking (våre ordre blir Placed Order-events).",
  category: "E-post-marketing",
  supportsWebhooks: true,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "default_list_id",
      label: "Default liste-ID",
      type: "text",
      required: false,
      placeholder: "abcDEF",
      helpText: "Brukes som fallback når en handling ikke selv velger en liste.",
    },
    {
      key: "private_api_key",
      label: "Private API key",
      type: "secret",
      required: true,
      isSecret: true,
      placeholder: "pk_…",
      helpText: "Hentes fra Klaviyo Account → Settings → API Keys.",
    },
    {
      key: "webhook_secret",
      label: "Webhook secret",
      type: "secret",
      required: false,
      isSecret: true,
      helpText: "Påkrevd kun hvis du aktiverer Klaviyo-webhooks.",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const key = ctx.secrets.private_api_key;
    if (!key) return { ok: false, message: "Mangler private_api_key." };
    try {
      const res = await fetch(`${KLAVIYO_API_BASE}/accounts`, {
        headers: {
          Authorization: `Klaviyo-API-Key ${key}`,
          Accept: "application/json",
          revision: KLAVIYO_REVISION,
        },
      });
      if (res.status === 401 || res.status === 403) {
        return { ok: false, message: "Ugyldig private_api_key." };
      }
      if (!res.ok) return { ok: false, message: `Klaviyo svarte ${res.status}` };
      const body = await res.json() as { data?: Array<{ id?: string; attributes?: { contact_information?: { organization_name?: string } } }> };
      const acct = body.data?.[0];
      return {
        ok: true,
        message: `Tilkoblet ${acct?.attributes?.contact_information?.organization_name ?? acct?.id ?? "konto"}`,
        details: { accountId: acct?.id },
      };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
  verifyWebhookSignature(ctx: VerifyContext): boolean {
    const sig = String(ctx.headers["klaviyo-signature"] ?? ctx.headers["x-klaviyo-signature"] ?? "");
    const secret = ctx.secrets.webhook_secret;
    if (!sig || !secret) return false;
    const expected = createHmac("sha256", secret).update(ctx.rawBody).digest("base64");
    try {
      const a = Buffer.from(sig, "base64");
      const b = Buffer.from(expected, "base64");
      return a.length === b.length && timingSafeEqual(a, b);
    } catch { return false; }
  },
  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent {
    let payload: unknown;
    try { payload = JSON.parse(rawBody.toString("utf8")); } catch { payload = null; }
    const obj = (payload ?? {}) as { data?: { id?: string; attributes?: { metric_id?: string; event_name?: string; datetime?: string } } };
    const eventName = obj.data?.attributes?.event_name ?? obj.data?.attributes?.metric_id ?? "engagement";
    return {
      eventId: obj.data?.id ?? `klaviyo:${rawBody.byteLength}`,
      eventType: `klaviyo.${eventName}`,
      occurredAt: obj.data?.attributes?.datetime ? new Date(obj.data.attributes.datetime) : new Date(),
      data: payload,
    };
  },
};

// ---------- Sync-funksjoner ----------

export async function upsertProfile(
  ctx: ConnectorContext,
  args: {
    email: string;
    firstName?: string | null;
    lastName?: string | null;
    phone?: string | null;
    listId?: string | null;
    fetchImpl?: typeof fetch;
  },
): Promise<{ ok: boolean; profileId: string | null; errorMessage?: string }> {
  const key = ctx.secrets.private_api_key;
  if (!key) return { ok: false, profileId: null, errorMessage: "Mangler private_api_key." };
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(`${KLAVIYO_API_BASE}/profile-import`, {
      method: "POST",
      headers: {
        Authorization: `Klaviyo-API-Key ${key}`,
        "Content-Type": "application/json",
        revision: KLAVIYO_REVISION,
      },
      body: JSON.stringify({
        data: {
          type: "profile",
          attributes: {
            email: args.email,
            first_name: args.firstName ?? undefined,
            last_name: args.lastName ?? undefined,
            phone_number: args.phone ?? undefined,
          },
        },
      }),
    });
    if (!res.ok) return { ok: false, profileId: null, errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { data?: { id?: string } };
    const profileId = body.data?.id ?? null;
    const targetList = args.listId ?? (typeof ctx.config.default_list_id === "string" ? ctx.config.default_list_id : null);
    if (profileId && targetList) {
      await fetchFn(`${KLAVIYO_API_BASE}/lists/${encodeURIComponent(targetList)}/relationships/profiles`, {
        method: "POST",
        headers: {
          Authorization: `Klaviyo-API-Key ${key}`,
          "Content-Type": "application/json",
          revision: KLAVIYO_REVISION,
        },
        body: JSON.stringify({ data: [{ type: "profile", id: profileId }] }),
      });
    }
    return { ok: true, profileId };
  } catch (err: unknown) {
    return { ok: false, profileId: null, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function trackOrderEvent(
  ctx: ConnectorContext,
  args: {
    email: string;
    orderId: string;
    totalOre: number;
    currency: string;
    eventName?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<{ ok: boolean; errorMessage?: string }> {
  const key = ctx.secrets.private_api_key;
  if (!key) return { ok: false, errorMessage: "Mangler private_api_key." };
  const fetchFn = args.fetchImpl ?? fetch;
  const eventName = args.eventName ?? "Placed Order";
  try {
    const res = await fetchFn(`${KLAVIYO_API_BASE}/events`, {
      method: "POST",
      headers: {
        Authorization: `Klaviyo-API-Key ${key}`,
        "Content-Type": "application/json",
        revision: KLAVIYO_REVISION,
      },
      body: JSON.stringify({
        data: {
          type: "event",
          attributes: {
            properties: { order_id: args.orderId, $value: args.totalOre / 100, currency: args.currency },
            metric: { data: { type: "metric", attributes: { name: eventName } } },
            profile: { data: { type: "profile", attributes: { email: args.email } } },
          },
        },
      }),
    });
    if (!res.ok) return { ok: false, errorMessage: `HTTP ${res.status}` };
    return { ok: true };
  } catch (err: unknown) {
    return { ok: false, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

/** Eksporter et internt segment som Klaviyo-liste. Oppretter listen om
 *  den ikke finnes (hvis listId er null) og bulk-importerer profiler. */
export async function exportSegmentToList(
  ctx: ConnectorContext,
  args: {
    listName: string;
    listId?: string | null;
    profiles: Array<{ email: string; firstName?: string | null; lastName?: string | null; phone?: string | null }>;
    fetchImpl?: typeof fetch;
  },
): Promise<{ ok: boolean; listId: string | null; imported: number; errorMessage?: string }> {
  const key = ctx.secrets.private_api_key;
  if (!key) return { ok: false, listId: null, imported: 0, errorMessage: "Mangler private_api_key." };
  const fetchFn = args.fetchImpl ?? fetch;
  let listId = args.listId ?? null;
  try {
    if (!listId) {
      const createRes = await fetchFn(`${KLAVIYO_API_BASE}/lists`, {
        method: "POST",
        headers: {
          Authorization: `Klaviyo-API-Key ${key}`,
          "Content-Type": "application/json",
          revision: KLAVIYO_REVISION,
        },
        body: JSON.stringify({ data: { type: "list", attributes: { name: args.listName } } }),
      });
      if (!createRes.ok) return { ok: false, listId: null, imported: 0, errorMessage: `HTTP ${createRes.status} ved opprettelse av liste` };
      const createBody = await createRes.json() as { data?: { id?: string } };
      listId = createBody.data?.id ?? null;
      if (!listId) return { ok: false, listId: null, imported: 0, errorMessage: "Klarte ikke lese listId fra opprettelses-svar." };
    }
    let imported = 0;
    for (const p of args.profiles) {
      const r = await upsertProfile(ctx, {
        email: p.email, firstName: p.firstName, lastName: p.lastName, phone: p.phone,
        listId, fetchImpl: fetchFn,
      });
      if (r.ok) imported++;
    }
    return { ok: true, listId, imported };
  } catch (err: unknown) {
    return { ok: false, listId, imported: 0, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export interface KlaviyoEngagement {
  id: string;
  metricName: string;
  email: string | null;
  occurredAt: string;
  value: number | null;
}

/** Hent engasjements-events (åpning, klikk, kjøp) for en profil — gir
 *  oss tilbake-strøm av Klaviyo-data inn i admin-historikken. */
export async function fetchProfileEvents(
  ctx: ConnectorContext,
  args: { profileId: string; limit?: number; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; events: KlaviyoEngagement[]; errorMessage?: string }> {
  const key = ctx.secrets.private_api_key;
  if (!key) return { ok: false, events: [], errorMessage: "Mangler private_api_key." };
  const fetchFn = args.fetchImpl ?? fetch;
  const limit = Math.max(1, Math.min(args.limit ?? 50, 200));
  try {
    const res = await fetchFn(
      `${KLAVIYO_API_BASE}/events?filter=equals(profile_id,"${encodeURIComponent(args.profileId)}")&include=metric&page[size]=${limit}`,
      { headers: { Authorization: `Klaviyo-API-Key ${key}`, revision: KLAVIYO_REVISION } },
    );
    if (!res.ok) return { ok: false, events: [], errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as {
      data?: Array<{ id: string; attributes?: { datetime?: string; event_properties?: Record<string, unknown>; metric_id?: string }; relationships?: { profile?: { data?: { id?: string } } } }>;
      included?: Array<{ type?: string; id?: string; attributes?: { name?: string } }>;
    };
    const metricNames = new Map<string, string>();
    for (const inc of body.included ?? []) {
      if (inc.type === "metric" && inc.id && inc.attributes?.name) metricNames.set(inc.id, inc.attributes.name);
    }
    const events: KlaviyoEngagement[] = (body.data ?? []).map((e) => {
      const metricId = e.attributes?.metric_id ?? "";
      const props = e.attributes?.event_properties ?? {};
      const value = typeof props.$value === "number" ? props.$value : null;
      const email = typeof props.$email === "string" ? props.$email : null;
      return {
        id: e.id,
        metricName: metricNames.get(metricId) ?? metricId ?? "unknown",
        email,
        occurredAt: e.attributes?.datetime ?? new Date().toISOString(),
        value,
      };
    });
    return { ok: true, events };
  } catch (err: unknown) {
    return { ok: false, events: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Action-katalog ----------

export const klaviyoActions: ConnectorAction[] = [
  {
    id: "klaviyo.upsert_profile",
    connectorKind: "email_marketing",
    connectorProvider: KLAVIYO_PROVIDER_ID,
    displayName: "Synk profil til Klaviyo",
    description: "Opprett/oppdater Klaviyo-profil, og legg eventuelt til en liste.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "email", label: "E-post", type: "text", required: true },
      { key: "firstName", label: "Fornavn", type: "text", required: false },
      { key: "lastName", label: "Etternavn", type: "text", required: false },
      { key: "phone", label: "Telefon", type: "text", required: false },
      { key: "listId", label: "Liste-ID (overstyrer default)", type: "text", required: false },
    ],
    outputs: [{ key: "profileId", type: "string", description: "Klaviyo profil-ID." }],
  },
  {
    id: "klaviyo.track_event",
    connectorKind: "email_marketing",
    connectorProvider: KLAVIYO_PROVIDER_ID,
    displayName: "Send Klaviyo-event",
    description: "Send et event (default 'Placed Order') med ordre-ID og verdi knyttet til en e-post.",
    category: "Send",
    kind: "step",
    inputs: [
      { key: "email", label: "Profil-e-post", type: "text", required: true },
      { key: "orderId", label: "Ordre-ID", type: "text", required: true },
      { key: "totalOre", label: "Beløp (øre)", type: "number", required: true },
      { key: "currency", label: "Valuta", type: "text", required: true, placeholder: "NOK" },
      { key: "eventName", label: "Event-navn", type: "text", required: false, placeholder: "Placed Order" },
    ],
  },
  {
    id: "klaviyo.export_segment",
    connectorKind: "email_marketing",
    connectorProvider: KLAVIYO_PROVIDER_ID,
    displayName: "Eksporter segment til Klaviyo-liste",
    description:
      "Lager (eller bruker eksisterende) Klaviyo-liste og bulk-importerer profilene fra et internt segment.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "listName", label: "Liste-navn (hvis ny)", type: "text", required: true },
      { key: "listId", label: "Eksisterende liste-ID (overstyrer opprettelse)", type: "text", required: false },
      { key: "profiles", label: "Profiler (JSON-array)", type: "json", required: true, helpText: "[{ email, firstName?, lastName?, phone? }, ...]" },
    ],
    outputs: [
      { key: "listId", type: "string", description: "Klaviyo liste-ID (ny eller eksisterende)." },
      { key: "imported", type: "number", description: "Antall profiler importert." },
    ],
  },
  {
    id: "klaviyo.fetch_profile_events",
    connectorKind: "email_marketing",
    connectorProvider: KLAVIYO_PROVIDER_ID,
    displayName: "Hent engasjement for Klaviyo-profil",
    description:
      "Trekker engasjements-events (åpning, klikk, kjøp) for en profil — gir oss Klaviyo-data tilbake til admin.",
    category: "Sync",
    kind: "step",
    inputs: [
      { key: "profileId", label: "Klaviyo profil-ID", type: "text", required: true },
      { key: "limit", label: "Maks antall events", type: "number", required: false, placeholder: "50" },
    ],
    outputs: [
      { key: "events", type: "json", description: "Array av { metricName, email, occurredAt, value }." },
      { key: "count", type: "number", description: "Antall events returnert." },
    ],
  },
];

export const klaviyoHandlers: Record<string, ActionHandler> = {
  "klaviyo.upsert_profile": async (ctx, inputs) => {
    const r = await upsertProfile(ctx, {
      email: String(inputs.email),
      firstName: (inputs.firstName as string | undefined) ?? null,
      lastName: (inputs.lastName as string | undefined) ?? null,
      phone: (inputs.phone as string | undefined) ?? null,
      listId: (inputs.listId as string | undefined) ?? null,
    });
    return r.ok ? { ok: true, output: { profileId: r.profileId } } : { ok: false, errorMessage: r.errorMessage };
  },
  "klaviyo.track_event": async (ctx, inputs) => {
    const r = await trackOrderEvent(ctx, {
      email: String(inputs.email),
      orderId: String(inputs.orderId),
      totalOre: Number(inputs.totalOre),
      currency: String(inputs.currency),
      eventName: inputs.eventName as string | undefined,
    });
    return r.ok ? { ok: true, output: {} } : { ok: false, errorMessage: r.errorMessage };
  },
  "klaviyo.export_segment": async (ctx, inputs) => {
    const profiles = inputs.profiles as Array<{ email: string; firstName?: string | null; lastName?: string | null; phone?: string | null }>;
    if (!Array.isArray(profiles)) return { ok: false, errorMessage: "profiles må være en JSON-array." };
    const r = await exportSegmentToList(ctx, {
      listName: String(inputs.listName),
      listId: (inputs.listId as string | undefined) ?? null,
      profiles,
    });
    return r.ok
      ? { ok: true, output: { listId: r.listId, imported: r.imported } }
      : { ok: false, errorMessage: r.errorMessage };
  },
  "klaviyo.fetch_profile_events": async (ctx, inputs) => {
    const r = await fetchProfileEvents(ctx, {
      profileId: String(inputs.profileId),
      limit: inputs.limit as number | undefined,
    });
    return r.ok
      ? { ok: true, output: { events: r.events, count: r.events.length } }
      : { ok: false, errorMessage: r.errorMessage };
  },
};
