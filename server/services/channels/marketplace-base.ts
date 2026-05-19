// Task #2327 — Felles fundament for marketplace-adapterne (Meta, Amazon,
// eBay, Etsy, TikTok Shop, Pinterest).
//
// Hver markedsplass har sin egen API-dialekt og auth-modell, men de deler
// følgende mønstre:
//   - Credentials lagres kryptert i `connector_secrets` med
//     `connectorId = "channel:" + channel.id`. Ikke-hemmelig konfig
//     (shop_id, region, marketplace_id, …) lagres i `channels.settings`.
//   - HTTP-kall går via `marketplaceFetch()` som gir konsistent
//     timeout, JSON-håndtering og oversetter platform-feil til
//     `ChannelAdapterError`.
//   - Inkommende ordre persisteres via `persistChannelOrder()` med
//     `(channelId, channelOrderId)` som dedupe-nøkkel.
//   - OAuth-refresh (Amazon LWA, eBay, Etsy, TikTok Shop) cacher access-
//     token i minne pr. prosess til ~5 min før utløp og fornyer fra
//     `refresh_token` ved miss.

import { eq, and } from "drizzle-orm";
import { db } from "../../db";
import { channels, channelOrders, productChannelAssignments, type Channel } from "@shared/schema";
import { products } from "@shared/schema/intelligence";
import { getSecret, getSecrets, setSecret } from "../connectors/secret-store";
import { ChannelAdapterError } from "./types";
import { logger } from "../../logger";

const TAG = "MarketplaceBase";

export const channelConnectorId = (channelId: string) => `channel:${channelId}`;

/** Last og krev en konkret secret. Kaster `missing_credentials` hvis tom. */
export async function requireSecret(channel: Channel, key: string): Promise<string> {
  const value = await getSecret(channelConnectorId(channel.id), key);
  if (!value) {
    throw new ChannelAdapterError(
      "missing_credentials",
      `Mangler hemmelighet "${key}" for ${channel.name}. Lagre den under "Kobling/Secrets" i kanal-detaljene.`,
      channel.type,
    );
  }
  return value;
}

export async function loadSecrets(channel: Channel, keys: string[]): Promise<Record<string, string>> {
  return getSecrets(channelConnectorId(channel.id), keys);
}

/** Krev at en ikke-hemmelig settings-key finnes. */
export function requireSetting(channel: Channel, key: string): string {
  const settings = (channel.settings ?? {}) as Record<string, unknown>;
  const value = settings[key];
  if (value === undefined || value === null || value === "") {
    throw new ChannelAdapterError(
      "missing_config",
      `Mangler "${key}" i kanal-konfigurasjonen for ${channel.name}.`,
      channel.type,
    );
  }
  return String(value);
}

export function settingOrNull(channel: Channel, key: string): string | null {
  const settings = (channel.settings ?? {}) as Record<string, unknown>;
  const v = settings[key];
  return v === undefined || v === null || v === "" ? null : String(v);
}

export interface MarketplaceFetchOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  headers?: Record<string, string>;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  timeoutMs?: number;
  /** Kanaltype for å bygge feilmeldinger. */
  channelType: string;
  /** Menneskelig navn på operasjonen for logg/feilmelding. */
  operation: string;
  /** Hvis `true` parses ikke responsen som JSON (returneres som tekst). */
  asText?: boolean;
}

export interface MarketplaceFetchResult<T> {
  ok: boolean;
  status: number;
  data: T;
  rateLimitRemaining?: number;
}

const DEFAULT_TIMEOUT = 25_000;

export async function marketplaceFetch<T = unknown>(url: string, opts: MarketplaceFetchOptions): Promise<MarketplaceFetchResult<T>> {
  const fullUrl = opts.query ? appendQuery(url, opts.query) : url;
  const init: RequestInit = {
    method: opts.method ?? "GET",
    headers: { "Accept": "application/json", ...opts.headers },
  };
  if (opts.body !== undefined) {
    if (typeof opts.body === "string" || opts.body instanceof URLSearchParams) {
      init.body = opts.body as BodyInit;
    } else {
      init.body = JSON.stringify(opts.body);
      (init.headers as Record<string, string>)["Content-Type"] ??= "application/json";
    }
  }
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), opts.timeoutMs ?? DEFAULT_TIMEOUT);
  try {
    const res = await fetch(fullUrl, { ...init, signal: ac.signal });
    const text = await res.text();
    let parsed: unknown = text;
    if (!opts.asText && text.length > 0) {
      try { parsed = JSON.parse(text); } catch { /* keep text */ }
    }
    const rateRemainHeader = res.headers.get("x-ratelimit-remaining") ?? res.headers.get("x-rate-limit-remaining");
    const rateLimitRemaining = rateRemainHeader ? Number(rateRemainHeader) : undefined;
    if (!res.ok) {
      const code = res.status === 429 ? "rate_limited" : res.status === 401 || res.status === 403 ? "missing_credentials" : "api_error";
      const snippet = typeof parsed === "string" ? parsed.slice(0, 400) : JSON.stringify(parsed).slice(0, 400);
      throw new ChannelAdapterError(
        code,
        `${opts.operation} feilet (${res.status}): ${snippet}`,
        opts.channelType,
        parsed,
      );
    }
    return { ok: true, status: res.status, data: parsed as T, rateLimitRemaining };
  } catch (err) {
    if (err instanceof ChannelAdapterError) throw err;
    if ((err as { name?: string }).name === "AbortError") {
      throw new ChannelAdapterError("api_error", `${opts.operation} timet ut etter ${(opts.timeoutMs ?? DEFAULT_TIMEOUT)}ms`, opts.channelType);
    }
    throw new ChannelAdapterError("api_error", `${opts.operation} feilet: ${String(err instanceof Error ? err.message : err)}`, opts.channelType, err);
  } finally {
    clearTimeout(timer);
  }
}

function appendQuery(url: string, params: Record<string, string | number | undefined>): string {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    u.searchParams.set(k, String(v));
  }
  return u.toString();
}

// =====================================================================
// OAuth-token-cache. Brukes av Amazon LWA, eBay, Etsy og TikTok Shop.
// Cacher pr. (channelId, key) i prosess-minne.
// =====================================================================

interface CachedToken { token: string; expiresAt: number; }
const tokenCache = new Map<string, CachedToken>();

export async function getCachedToken(
  cacheKey: string,
  refresh: () => Promise<{ token: string; expiresInSeconds: number }>,
): Promise<string> {
  const now = Date.now();
  const cached = tokenCache.get(cacheKey);
  if (cached && cached.expiresAt > now + 60_000) return cached.token;
  const fresh = await refresh();
  // Refresh ~5 min før platform-utløp for å unngå klokke-skew.
  const ttlMs = Math.max(60_000, (fresh.expiresInSeconds - 300) * 1000);
  tokenCache.set(cacheKey, { token: fresh.token, expiresAt: now + ttlMs });
  return fresh.token;
}

/** Lagre nytt access-token (etter f.eks. webhook-trigger). */
export async function persistRefreshedSecret(channel: Channel, key: string, value: string): Promise<void> {
  await setSecret(channelConnectorId(channel.id), key, value);
}

// =====================================================================
// Persist innkommende ordre — felles for pull og webhook.
// =====================================================================

export interface ChannelOrderPayload {
  channelOrderId: string;
  amountOre?: number | null;
  currency?: string | null;
  customerEmail?: string | null;
  raw: unknown;
}

export async function persistChannelOrder(channel: Channel, order: ChannelOrderPayload): Promise<{ inserted: boolean; id?: string }> {
  try {
    const [row] = await db.insert(channelOrders).values({
      channelId: channel.id,
      channelOrderId: order.channelOrderId,
      amountOre: order.amountOre ?? null,
      currency: order.currency ?? null,
      customerEmail: order.customerEmail ?? null,
      rawPayload: (order.raw ?? {}) as Record<string, unknown>,
    }).onConflictDoNothing({ target: [channelOrders.channelId, channelOrders.channelOrderId] }).returning({ id: channelOrders.id });
    if (!row) return { inserted: false };
    return { inserted: true, id: row.id };
  } catch (err) {
    logger.error(TAG, "persistChannelOrder feilet", { channelId: channel.id, error: String(err) });
    return { inserted: false };
  }
}

// =====================================================================
// Markér kanal som aktiv etter vellykket testkall, eller pending_setup
// hvis credentials forsvinner.
// =====================================================================

export async function markActive(channel: Channel): Promise<void> {
  if (channel.status !== "active") {
    await db.update(channels).set({ status: "active", lastSyncError: null, updatedAt: new Date() })
      .where(eq(channels.id, channel.id));
  }
}

// =====================================================================
// Hent alle aktive product-assignments for en kanal pluss tilhørende
// produkt-master. Brukes av syncProducts/syncInventory/syncPrices.
// =====================================================================

export interface ChannelProductRow {
  assignmentId: string;
  productId: string;
  channelSku: string | null;
  channelListingId: string | null;
  priceOverrideOre: number | null;
  categoryMapping: string | null;
  product: typeof products.$inferSelect;
}

export async function loadChannelProducts(channelId: string): Promise<ChannelProductRow[]> {
  const assignments = await db.select().from(productChannelAssignments)
    .where(and(
      eq(productChannelAssignments.channelId, channelId),
      eq(productChannelAssignments.channelStatus, "active"),
    ));
  if (!assignments.length) return [];
  const rows: ChannelProductRow[] = [];
  for (const a of assignments) {
    const [p] = await db.select().from(products).where(eq(products.id, a.productId)).limit(1);
    if (!p) continue;
    rows.push({
      assignmentId: a.id,
      productId: a.productId,
      channelSku: a.channelSku,
      channelListingId: a.channelListingId,
      priceOverrideOre: a.priceOverrideOre,
      categoryMapping: a.categoryMapping,
      product: p,
    });
  }
  return rows;
}

/** Oppdater listing-id (f.eks. ASIN) på en assignment.
 *
 * Task #2455 — clearRejection=true brukes når en tidligere avvist
 * oppføring nå er publisert OK, så `rejectionReason`/`rejectionNotifiedAt`
 * nullstilles og status flippes tilbake til `active`. Dette gjør at neste
 * gang plattformen avviser samme oppføring trigger vi varsel på nytt.
 */
export async function updateAssignmentListing(
  assignmentId: string,
  patch: { channelListingId?: string; lastError?: string | null; clearRejection?: boolean },
): Promise<void> {
  const update: Record<string, unknown> = {
    channelListingId: patch.channelListingId,
    lastError: patch.lastError ?? null,
    lastSyncedAt: new Date(),
    updatedAt: new Date(),
  };
  if (patch.clearRejection) {
    update.rejectionReason = null;
    update.rejectionNotifiedAt = null;
    update.rejectedFirstSeenAt = null;
    update.channelStatus = "active";
  }
  await db.update(productChannelAssignments).set(update)
    .where(eq(productChannelAssignments.id, assignmentId));
}

/** Task #2455 — Markér en assignment som avvist av plattformen.
 *
 * Setter `channelStatus='rejected'` og lagrer en menneskelig årsak. Hvis
 * statusen tidligere var noe annet enn `rejected`, eller årsaken er ny,
 * nullstilles `rejectionNotifiedAt` så scheduler-varslingen sender en
 * fersk e-post. Returnerer `true` hvis raden gikk fra ikke-avvist til
 * avvist (eller fikk ny årsak), så kalleren kan logge.
 */
export async function markAssignmentRejected(
  assignmentId: string,
  reason: string,
): Promise<boolean> {
  const trimmed = reason.slice(0, 500);
  const [existing] = await db.select({
    status: productChannelAssignments.channelStatus,
    reason: productChannelAssignments.rejectionReason,
  }).from(productChannelAssignments)
    .where(eq(productChannelAssignments.id, assignmentId)).limit(1);
  if (!existing) return false;
  const isNew = existing.status !== "rejected" || existing.reason !== trimmed;
  // Task #2724 — Sett `rejectedFirstSeenAt` første gang oppføringen går
  // fra ikke-rejected til rejected. Behold tidsstemplet ved gjentatte
  // markeringer (samme årsak eller endret tekst) så lenge raden er rejected
  // — det daglige sammendraget bruker dette til å skille "ny siste 24t"
  // fra "fortsatt avvist fra før".
  const becameRejected = existing.status !== "rejected";
  await db.update(productChannelAssignments).set({
    channelStatus: "rejected",
    rejectionReason: trimmed,
    lastError: trimmed,
    lastSyncedAt: new Date(),
    updatedAt: new Date(),
    ...(isNew ? { rejectionNotifiedAt: null } : {}),
    ...(becameRejected ? { rejectedFirstSeenAt: new Date() } : {}),
  }).where(eq(productChannelAssignments.id, assignmentId));
  return isNew;
}
