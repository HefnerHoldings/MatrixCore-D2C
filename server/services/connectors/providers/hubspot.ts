// Task #485 — HubSpot-connector. Mest brukte CRM. Synker kunder begge
// veier (vår kunde → HubSpot kontakt; ny lead i HubSpot → kunde-utkast
// hos oss). OAuth-flyt mot HubSpot Developer-app, webhooks via deres
// signature-v3 (HMAC-SHA256 over `${method}${uri}${body}${timestamp}`).

import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  BaseConnector,
  ConnectorContext,
  ConnectorTestResult,
  ParsedWebhookEvent,
  VerifyContext,
} from "../base-connector";
import type { ActionHandler, ConnectorAction } from "../action-catalog";

export const HUBSPOT_PROVIDER_ID = "hubspot";

const HUBSPOT_API_BASE = "https://api.hubapi.com";
const SIG_MAX_AGE_MS = 5 * 60 * 1000;

export const hubspotConnector: BaseConnector = {
  kind: "crm",
  provider: HUBSPOT_PROVIDER_ID,
  displayName: "HubSpot",
  description:
    "Toveis kunde-sync. Mapper basis-felt (e-post, navn, telefon, firma). OAuth + webhook for kontakt-endringer.",
  category: "CRM",
  supportsWebhooks: true,
  supportsTest: true,
  requiredConfigFields: [
    {
      key: "portal_id",
      label: "Portal ID (Hub ID)",
      type: "text",
      required: true,
      placeholder: "12345678",
      helpText: "Synlig i HubSpot URL etter /contacts/.",
    },
    {
      key: "access_token",
      label: "OAuth access token",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "pat-na1-… eller hentes via OAuth-flyt mot HubSpot Developer-app.",
    },
    {
      key: "client_secret",
      label: "Client secret",
      type: "secret",
      required: true,
      isSecret: true,
      helpText: "Brukes for å verifisere webhook-signaturer (v3).",
    },
  ],
  async testConnection(ctx: ConnectorContext): Promise<ConnectorTestResult> {
    const token = ctx.secrets.access_token;
    if (!token) return { ok: false, message: "Mangler access_token." };
    try {
      const res = await fetch(`${HUBSPOT_API_BASE}/account-info/v3/details`, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      });
      if (res.status === 401) return { ok: false, message: "Ugyldig access_token (401)." };
      if (!res.ok) return { ok: false, message: `HubSpot svarte ${res.status}` };
      const body = await res.json() as { portalId?: number; uiDomain?: string };
      return {
        ok: true,
        message: `Tilkoblet portal ${body.portalId ?? "?"}`,
        details: { portalId: body.portalId, uiDomain: body.uiDomain },
      };
    } catch (err: unknown) {
      return { ok: false, message: `Nettverksfeil: ${err instanceof Error ? err.message : String(err)}` };
    }
  },
  verifyWebhookSignature(ctx: VerifyContext): boolean {
    const sig = String(ctx.headers["x-hubspot-signature-v3"] ?? "");
    const ts = String(ctx.headers["x-hubspot-request-timestamp"] ?? "");
    const secret = ctx.secrets.client_secret;
    if (!sig || !ts || !secret) return false;
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum)) return false;
    if (Math.abs(Date.now() - tsNum) > SIG_MAX_AGE_MS) return false;
    // HubSpot v3: HMAC-SHA256 of `${method}${uri}${body}${timestamp}`.
    // Vi krever at vi vet forventet method+uri — for /api/webhooks/connector/:kind/:id
    // bygges streng-en av callsiten (vi har ikke req her), så vi bruker
    // headerne som HubSpot sjekker mot. Fallback: bare body+timestamp
    // hvis headere ikke er satt.
    const method = String(ctx.headers["x-hubspot-request-method"] ?? "POST").toUpperCase();
    const uri = String(ctx.headers["x-hubspot-request-uri"] ?? "");
    const body = ctx.rawBody.toString("utf8");
    const message = `${method}${uri}${body}${ts}`;
    const expected = createHmac("sha256", secret).update(message).digest("base64");
    try {
      const a = Buffer.from(sig, "base64");
      const b = Buffer.from(expected, "base64");
      return a.length === b.length && timingSafeEqual(a, b);
    } catch { return false; }
  },
  parseWebhookEvent(rawBody: Buffer): ParsedWebhookEvent {
    let payload: unknown;
    try { payload = JSON.parse(rawBody.toString("utf8")); } catch { payload = null; }
    // HubSpot sender alltid en array av events, men vi tar første som
    // primært event for inbox-raden — resten er tilgjengelig i `data`.
    const arr = Array.isArray(payload) ? payload : [];
    const first = arr[0] as { eventId?: string | number; subscriptionType?: string; occurredAt?: number } | undefined;
    return {
      eventId: first?.eventId ? String(first.eventId) : `hubspot:${rawBody.byteLength}`,
      eventType: `hubspot.${first?.subscriptionType ?? "batch"}`,
      occurredAt: first?.occurredAt ? new Date(first.occurredAt) : new Date(),
      data: payload,
    };
  },
};

// ---------- Sync-funksjoner ----------

export interface HubSpotContact {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  company: string | null;
  updatedAt: string;
}

export async function pushContact(
  ctx: ConnectorContext,
  args: {
    customer: { email: string; firstName?: string | null; lastName?: string | null; phone?: string | null; company?: string | null };
    externalId?: string | null;
    fetchImpl?: typeof fetch;
  },
): Promise<{ ok: boolean; externalId: string | null; action: "created" | "updated" | "failed"; errorMessage?: string }> {
  const token = ctx.secrets.access_token;
  if (!token) return { ok: false, externalId: null, action: "failed", errorMessage: "Mangler access_token." };
  const fetchFn = args.fetchImpl ?? fetch;
  const properties = {
    email: args.customer.email,
    firstname: args.customer.firstName ?? "",
    lastname: args.customer.lastName ?? "",
    phone: args.customer.phone ?? "",
    company: args.customer.company ?? "",
  };
  try {
    if (args.externalId) {
      const res = await fetchFn(`${HUBSPOT_API_BASE}/crm/v3/objects/contacts/${encodeURIComponent(args.externalId)}`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ properties }),
      });
      if (!res.ok) return { ok: false, externalId: args.externalId, action: "failed", errorMessage: `HTTP ${res.status}` };
      return { ok: true, externalId: args.externalId, action: "updated" };
    }
    const res = await fetchFn(`${HUBSPOT_API_BASE}/crm/v3/objects/contacts`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ properties }),
    });
    if (!res.ok) return { ok: false, externalId: null, action: "failed", errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { id?: string };
    return { ok: true, externalId: body.id ?? null, action: "created" };
  } catch (err: unknown) {
    return { ok: false, externalId: args.externalId ?? null, action: "failed", errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

export async function fetchContact(
  ctx: ConnectorContext,
  args: { externalId: string; fetchImpl?: typeof fetch },
): Promise<{ ok: boolean; contact: HubSpotContact | null; errorMessage?: string }> {
  const token = ctx.secrets.access_token;
  if (!token) return { ok: false, contact: null, errorMessage: "Mangler access_token." };
  const fetchFn = args.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(
      `${HUBSPOT_API_BASE}/crm/v3/objects/contacts/${encodeURIComponent(args.externalId)}?properties=email,firstname,lastname,phone,company`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) return { ok: false, contact: null, errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { id?: string; properties?: Record<string, string | null>; updatedAt?: string };
    const p = body.properties ?? {};
    return {
      ok: true,
      contact: {
        id: String(body.id ?? args.externalId),
        email: p.email ?? null,
        firstName: p.firstname ?? null,
        lastName: p.lastname ?? null,
        phone: p.phone ?? null,
        company: p.company ?? null,
        updatedAt: body.updatedAt ?? new Date().toISOString(),
      },
    };
  } catch (err: unknown) {
    return { ok: false, contact: null, errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

/** Hent nylig opprettede/oppdaterte HubSpot-kontakter som "inbound leads"
 *  vi kan bruke til å lage kunde-utkast i admin-databasen. */
export async function pullRecentContacts(
  ctx: ConnectorContext,
  args: { since?: string; limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; contacts: HubSpotContact[]; errorMessage?: string }> {
  const token = ctx.secrets.access_token;
  if (!token) return { ok: false, contacts: [], errorMessage: "Mangler access_token." };
  const fetchFn = args.fetchImpl ?? fetch;
  const limit = Math.max(1, Math.min(args.limit ?? 50, 100));
  const sinceMs = args.since ? Date.parse(args.since) : 0;
  const filterGroups = sinceMs > 0
    ? [{ filters: [{ propertyName: "lastmodifieddate", operator: "GTE", value: String(sinceMs) }] }]
    : [];
  try {
    const res = await fetchFn(`${HUBSPOT_API_BASE}/crm/v3/objects/contacts/search`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        filterGroups,
        sorts: [{ propertyName: "lastmodifieddate", direction: "DESCENDING" }],
        properties: ["email", "firstname", "lastname", "phone", "company"],
        limit,
      }),
    });
    if (!res.ok) return { ok: false, contacts: [], errorMessage: `HTTP ${res.status}` };
    const body = await res.json() as { results?: Array<{ id: string; properties?: Record<string, string | null>; updatedAt?: string }> };
    const contacts: HubSpotContact[] = (body.results ?? []).map((c) => {
      const p = c.properties ?? {};
      return {
        id: c.id,
        email: p.email ?? null,
        firstName: p.firstname ?? null,
        lastName: p.lastname ?? null,
        phone: p.phone ?? null,
        company: p.company ?? null,
        updatedAt: c.updatedAt ?? new Date().toISOString(),
      };
    });
    return { ok: true, contacts };
  } catch (err: unknown) {
    return { ok: false, contacts: [], errorMessage: err instanceof Error ? err.message : String(err) };
  }
}

// ---------- Action-katalog ----------

export const hubspotActions: ConnectorAction[] = [
  {
    id: "hubspot.push_contact",
    connectorKind: "crm",
    connectorProvider: HUBSPOT_PROVIDER_ID,
    displayName: "Synk kunde til HubSpot",
    description: "Opprett eller oppdater en HubSpot-kontakt. Returnerer ekstern kontakt-ID.",
    category: "CRM",
    kind: "step",
    inputs: [
      { key: "email", label: "E-post", type: "text", required: true },
      { key: "firstName", label: "Fornavn", type: "text", required: false },
      { key: "lastName", label: "Etternavn", type: "text", required: false },
      { key: "phone", label: "Telefon", type: "text", required: false },
      { key: "company", label: "Firma", type: "text", required: false },
      { key: "externalId", label: "Eksisterende HubSpot-ID (oppdater)", type: "text", required: false },
    ],
    outputs: [
      { key: "externalId", type: "string", description: "HubSpot kontakt-ID." },
      { key: "action", type: "string", description: "'created' eller 'updated'." },
    ],
  },
  {
    id: "hubspot.fetch_contact",
    connectorKind: "crm",
    connectorProvider: HUBSPOT_PROVIDER_ID,
    displayName: "Hent HubSpot-kontakt",
    description: "Henter en kontakt fra HubSpot etter ID. Brukes for å berikke kunde-utkast.",
    category: "CRM",
    kind: "step",
    inputs: [
      { key: "externalId", label: "HubSpot kontakt-ID", type: "text", required: true },
    ],
    outputs: [
      { key: "contact", type: "json", description: "Kontaktens basis-felt (e-post, navn, tlf, firma)." },
    ],
  },
  {
    id: "hubspot.pull_recent_contacts",
    connectorKind: "crm",
    connectorProvider: HUBSPOT_PROVIDER_ID,
    displayName: "Hent nye HubSpot-leads",
    description:
      "Trekker nylig endrede HubSpot-kontakter (filtrert på lastmodifieddate). Brukes for å lage kunde-utkast i admin.",
    category: "CRM",
    kind: "step",
    inputs: [
      { key: "since", label: "Endret etter (ISO-dato)", type: "datetime", required: false },
      { key: "limit", label: "Maks antall", type: "number", required: false, placeholder: "50" },
    ],
    outputs: [
      { key: "contacts", type: "json", description: "Array av HubSpot-kontakter." },
      { key: "count", type: "number", description: "Antall kontakter returnert." },
    ],
  },
];

export const hubspotHandlers: Record<string, ActionHandler> = {
  "hubspot.push_contact": async (ctx, inputs) => {
    const r = await pushContact(ctx, {
      customer: {
        email: String(inputs.email),
        firstName: (inputs.firstName as string | undefined) ?? null,
        lastName: (inputs.lastName as string | undefined) ?? null,
        phone: (inputs.phone as string | undefined) ?? null,
        company: (inputs.company as string | undefined) ?? null,
      },
      externalId: (inputs.externalId as string | undefined) ?? null,
    });
    return r.ok
      ? { ok: true, output: { externalId: r.externalId, action: r.action } }
      : { ok: false, errorMessage: r.errorMessage };
  },
  "hubspot.fetch_contact": async (ctx, inputs) => {
    const r = await fetchContact(ctx, { externalId: String(inputs.externalId) });
    return r.ok ? { ok: true, output: { contact: r.contact } } : { ok: false, errorMessage: r.errorMessage };
  },
  "hubspot.pull_recent_contacts": async (ctx, inputs) => {
    const r = await pullRecentContacts(ctx, {
      since: inputs.since as string | undefined,
      limit: inputs.limit as number | undefined,
    });
    return r.ok
      ? { ok: true, output: { contacts: r.contacts, count: r.contacts.length } }
      : { ok: false, errorMessage: r.errorMessage };
  },
};
