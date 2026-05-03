// useSegment-hook for storefront-template.
//
// Klassifiserer besøkende i tre buckets så landings-side og hero-blokker
// kan vise riktig variant uten å vente på et server-render-pass:
//   - "anonymous"  : førstegangs / uinnlogget besøkende
//   - "returning"  : returnerende kunde (har kjøpt før)
//   - "subscriber" : aktiv abonnent
//
// Logikk (pure-client, deterministisk):
//   1. Query-param `?segment=` vinner alltid (admin-preview, demo).
//   2. Cookie `mc_segment` (settes av customer-portal når kunden logger
//      inn) — verdien tas direkte hvis den er gyldig.
//   3. Fallback til "anonymous".
//
// Hooken er ikke-reaktiv: segmentet endres ikke i løpet av en SPA-navi-
// gasjon (kunden logger ut → reload). useState-init med lazy reader
// sikrer riktig verdi på første render uten effekt-tur.

import { useState } from "react";

export type Segment = "anonymous" | "returning" | "subscriber";

const VALID: readonly Segment[] = ["anonymous", "returning", "subscriber"];

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) return decodeURIComponent(trimmed.slice(prefix.length));
  }
  return null;
}

function readQuery(name: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return new URL(window.location.href).searchParams.get(name);
  } catch {
    return null;
  }
}

function coerce(raw: string | null): Segment | null {
  if (!raw) return null;
  return (VALID as readonly string[]).includes(raw) ? (raw as Segment) : null;
}

export function detectSegment(): Segment {
  return coerce(readQuery("segment")) ?? coerce(readCookie("mc_segment")) ?? "anonymous";
}

export function useSegment(): Segment {
  const [seg] = useState<Segment>(() => detectSegment());
  return seg;
}
