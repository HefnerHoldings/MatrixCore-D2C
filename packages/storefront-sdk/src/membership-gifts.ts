// Task #2774 — Storefront-helpers for medlemskaps-gaver og -overføringer.
//
// Endepunktene (`POST /gift`, `GET /me/gifts`, `POST /gift/:id/cancel`,
// `POST /gift/claim/:token`, `POST /me/transfer`,
// `POST /me/transfer/:id/cancel`, `POST /transfer/claim/:token`) ligger
// på `/api/storefront/v1/membership/*` og krever en kunde-sesjon
// (cookie) — de er ikke en del av `createStorefrontClient`-laget som
// kun setter `X-Front-Slug`. Derfor eksponerer vi tynne helpers som tar
// inn en fetcher (typisk storefrontens `portalFetch`/`portalFetchRaw`)
// slik at SDK-en holder seg transport-agnostisk.

export type MembershipGiftStatus = "pending" | "claimed" | "cancelled" | "expired";
export type MembershipTransferStatus = "pending" | "claimed" | "cancelled" | "expired";

export interface MembershipGiftView {
  id: string;
  tierId: string;
  recipientEmail: string;
  recipientName: string | null;
  periodsGranted: number;
  amountOre: number;
  currency: string;
  message: string | null;
  claimToken: string;
  status: MembershipGiftStatus;
  expiresAt: string | null;
  claimedAt: string | null;
  createdAt: string;
}

export interface MembershipTransferView {
  id: string;
  membershipId: string;
  toEmail: string;
  claimToken: string;
  status: MembershipTransferStatus;
  reason: string | null;
  expiresAt: string | null;
  claimedAt: string | null;
  createdAt: string;
}

export interface CreateGiftInput {
  recipientEmail: string;
  recipientName?: string;
  tierId: string;
  periodsGranted?: number;
  message?: string;
}

export interface CreateTransferInput {
  toEmail: string;
  reason?: string;
}

/**
 * Tynn portal-fetch-signatur. Returnerer `null` ved 401 (ikke logget
 * inn) og kaster ved andre feil. Storefront-en sender inn sin egen
 * implementasjon — typisk `portalFetch` fra royal-tan-lib-en — slik at
 * cookie-håndtering, `X-Front-Slug` og base-URL beholdes ett sted.
 */
export type PortalFetcher = <T>(path: string, init?: RequestInit) => Promise<T | null>;

const BASE = "/api/storefront/v1/membership";

export function createMembershipGiftsClient(portalFetch: PortalFetcher) {
  return {
    /** Opprett en gave. Returnerer raden inkl. `claimToken`. */
    create: (input: CreateGiftInput) =>
      portalFetch<{ gift: MembershipGiftView }>(`${BASE}/gift`, {
        method: "POST",
        body: JSON.stringify(input),
      }),

    /** Liste over gaver innlogget kunde har sendt. */
    listMine: () =>
      portalFetch<{ gifts: MembershipGiftView[] }>(`${BASE}/me/gifts`),

    /** Kansellér egen ventende gave. */
    cancel: (giftId: string) =>
      portalFetch<{ gift: MembershipGiftView }>(`${BASE}/gift/${encodeURIComponent(giftId)}/cancel`, {
        method: "POST",
        body: JSON.stringify({}),
      }),

    /** Mottaker løser inn gave via token (krever login + e-post-match). */
    claim: (token: string) =>
      portalFetch<{ gift: { id: string; status: MembershipGiftStatus }; membership: unknown }>(
        `${BASE}/gift/claim/${encodeURIComponent(token)}`,
        { method: "POST", body: JSON.stringify({}) },
      ),
  };
}

export function createMembershipTransfersClient(portalFetch: PortalFetcher) {
  return {
    /** Eier starter overføring til e-post. */
    create: (input: CreateTransferInput) =>
      portalFetch<{ transfer: MembershipTransferView }>(`${BASE}/me/transfer`, {
        method: "POST",
        body: JSON.stringify(input),
      }),

    /** Kansellér egen ventende overføring. */
    cancel: (transferId: string) =>
      portalFetch<{ transfer: MembershipTransferView }>(
        `${BASE}/me/transfer/${encodeURIComponent(transferId)}/cancel`,
        { method: "POST", body: JSON.stringify({}) },
      ),

    /** Mottaker tar over medlemskapet via token. */
    claim: (token: string) =>
      portalFetch<{ transfer: { id: string; status: MembershipTransferStatus }; membership: unknown }>(
        `${BASE}/transfer/claim/${encodeURIComponent(token)}`,
        { method: "POST", body: JSON.stringify({}) },
      ),
  };
}

/**
 * Convenience-paraply som gir både `gifts.*` og `transfers.*` på samme
 * struktur som task #2774-beskrivelsen ber om.
 */
export function createMembershipPortalClient(portalFetch: PortalFetcher) {
  return {
    gifts: createMembershipGiftsClient(portalFetch),
    transfers: createMembershipTransfersClient(portalFetch),
  };
}
