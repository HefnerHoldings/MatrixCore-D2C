// Task #2182 — Persona-laget for OrbWidget.
//
// Eksponerer en ren API som integrasjons-tasken plugger inn i canvas via
// refs: `idleTint` (tid-på-dag-justering oppå base-tint), `welcomeBack`
// (true i 4 sek etter retur fra > 30 min inaktivitet), `userInitials`
// (subtilt sentrert i orben ved hover), og `frontTint` (primærfarge fra
// aktiv front, fallback til hub-tint).
//
// Hooken bruker eksisterende data-kilder:
//   - `useAdminMe()` for initialer, `lastActiveAt` og `frontId` (aktiv front)
//   - `["/api/admin/me/fronts"]`-query for primærfarge per front
//   - `resolveHubKey` + `HUB_PALETTE` for hub-fallback
//
// Pure helpers (`computeIdleTintHexes`, `shouldShowWelcomeBack`,
// `frontHexToIdlePalette`, `lerpPalette`) er eksportert separat for unit-test.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAdminMe } from "./useAdminMe";
import {
  HUB_PALETTE,
  resolveHubKey,
  hexToHsl,
  hslToHex,
  lerpHsl,
} from "@/components/admin/OrbWidget-types";

// -- Pure helpers ----------------------------------------------------------

/**
 * Justerer en idle-palett basert på lokal time-på-døgnet.
 *
 *  - 05–11  morgen: lett varmere (hue ⇒ +8°), litt høyere lightness.
 *  - 11–17  dag:   nøytral.
 *  - 17–21  kveld: lett kjøligere (hue ⇒ -8°).
 *  - 21–05  natt:  dempet (lightness * 0.82, saturation * 0.85).
 *
 * Skiftet er bevisst lite (≤ 8° hue) — dette er en TINT, ikke en re-fargelegging.
 */
export function computeIdleTintHexes(baseHexes: string[], hourLocal: number): string[] {
  const hour = ((Math.floor(hourLocal) % 24) + 24) % 24;
  let hueShiftDeg = 0;
  let lMul = 1;
  let sMul = 1;
  if (hour >= 21 || hour < 5) {
    lMul = 0.82;
    sMul = 0.85;
  } else if (hour >= 5 && hour < 11) {
    hueShiftDeg = 8;
    lMul = 1.04;
  } else if (hour >= 17 && hour < 21) {
    hueShiftDeg = -8;
  }
  if (hueShiftDeg === 0 && lMul === 1 && sMul === 1) return baseHexes.slice();
  const hueShift = hueShiftDeg / 360;
  return baseHexes.map((hex) => {
    const [h, s, l] = hexToHsl(hex);
    const nh = ((h + hueShift) % 1 + 1) % 1;
    const ns = Math.max(0, Math.min(1, s * sMul));
    const nl = Math.max(0, Math.min(1, l * lMul));
    return hslToHex(nh, ns, nl);
  });
}

/**
 * Lerper to paletter (samme lengde) i HSL-rom. Brukes til å myk-overgang
 * tinten over 2 sekunder ved time-overgang slik at brukeren ikke ser et
 * brått skift.
 */
export function lerpPalette(from: string[], to: string[], t: number): string[] {
  const clamped = Math.max(0, Math.min(1, t));
  const len = Math.min(from.length, to.length);
  const out: string[] = [];
  for (let i = 0; i < len; i++) {
    const a = hexToHsl(from[i]);
    const b = hexToHsl(to[i]);
    const [h, s, l] = lerpHsl(a, b, clamped);
    out.push(hslToHex(h, s, l));
  }
  return out;
}

/**
 * Returnerer en idle-palett fra en enkelt primærfarge ved å lage tre
 * varianter (mørkere/lysere) — speiler stilen i `HUB_PALETTE`.
 */
export function frontHexToIdlePalette(hex: string): string[] {
  const [h, s, l] = hexToHsl(hex);
  return [
    hex,
    hslToHex(h, s, Math.max(0, l * 0.65)),
    hslToHex(h, s, Math.min(1, l * 1.25)),
    hslToHex(h, s, Math.min(1, l * 1.45)),
  ];
}

export const WELCOME_BACK_INACTIVITY_MS = 30 * 60 * 1000;
export const WELCOME_BACK_DURATION_MS = 4_000;
export const HOUR_TRANSITION_MS = 2_000;

/**
 * Avgjør om "velkommen tilbake"-tilstand skal trigge ved retur til fanen.
 * Returnerer true hvis `now - lastInteractionAt >= terskel`.
 */
export function shouldShowWelcomeBack(
  nowMs: number,
  lastInteractionAtMs: number,
  thresholdMs: number = WELCOME_BACK_INACTIVITY_MS,
): boolean {
  return nowMs - lastInteractionAtMs >= thresholdMs;
}

// -- React-hook ------------------------------------------------------------

export interface OrbPersona {
  /** Tid-på-dag-justert idle-palett oppå base hub-/front-tint. */
  idleTint: string[];
  /** True i 4 sek etter retur fra > 30 min inaktivitet. */
  welcomeBack: boolean;
  /** Brukerens visnings-initialer (tom streng hvis ukjent). */
  userInitials: string;
  /** Aktiv front-primærfarge omformet til palett (fallback: hub). */
  frontTint: string[];
  /** Glow-farge: aktiv-front-primærfarge eller hub-glow. */
  glowColor: string;
}

interface ApiFront {
  id: string;
  primaryColor: string | null;
}
interface ApiFrontsResponse {
  activeFrontId: string | null;
  fronts: ApiFront[];
}

export interface UseOrbPersonaOptions {
  activeTab?: string;
  /** Override hour-of-day (kun test). */
  hourOverride?: number;
}

export function useOrbPersona(opts: UseOrbPersonaOptions = {}): OrbPersona {
  const { activeTab, hourOverride } = opts;
  const { user } = useAdminMe();

  // Aktiv front + primærfarge fra eksisterende /api/admin/me/fronts-query.
  // Denne query-en deles med shell og blir invalidert ved front-bytte
  // (`queryClient.invalidateQueries()` i `_shell.tsx::switchActiveFront`).
  const { data: frontsData } = useQuery<ApiFrontsResponse>({
    queryKey: ["/api/admin/me/fronts"],
    queryFn: async () => {
      const res = await fetch("/api/admin/me/fronts", { credentials: "include" });
      if (!res.ok) throw new Error(`fronts ${res.status}`);
      return (await res.json()) as ApiFrontsResponse;
    },
    staleTime: 30_000,
  });

  // Kilde-rekkefølge for aktiv front-id:
  //   1) `useAdminMe().user.frontId` (autoritativ session-state — invalideres
  //      av samme `invalidateQueries()`-kall ved front-bytte og oppdateres
  //      uten reload).
  //   2) `frontsData.activeFrontId` (samme som over, men sikkerhetsnett).
  //   3) første front i listen.
  const activeFrontPrimary = useMemo<string | null>(() => {
    if (!frontsData) return null;
    const id =
      user?.frontId ??
      frontsData.activeFrontId ??
      frontsData.fronts[0]?.id ??
      null;
    if (!id) return null;
    const f = frontsData.fronts.find((x) => x.id === id);
    return f?.primaryColor ?? null;
  }, [frontsData, user?.frontId]);

  const hubKey = resolveHubKey(activeTab);
  const hub = HUB_PALETTE[hubKey] ?? HUB_PALETTE.matrixcore;

  // Front-tint: primær fra aktiv front, fallback til hub.
  const frontTint = useMemo(() => {
    if (activeFrontPrimary) return frontHexToIdlePalette(activeFrontPrimary);
    return hub.idle.slice();
  }, [activeFrontPrimary, hub]);

  const glowColor = activeFrontPrimary ?? hub.glow;

  // Tid-på-dag: re-evaluer hvert 1. min for å fange overganger.
  const [hour, setHour] = useState<number>(() => hourOverride ?? new Date().getHours());
  useEffect(() => {
    if (hourOverride !== undefined) {
      setHour(hourOverride);
      return;
    }
    const interval = setInterval(() => {
      const h = new Date().getHours();
      setHour((prev) => (prev === h ? prev : h));
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, [hourOverride]);

  // Mål-palett basert på time-justering oppå front-tint.
  const targetTint = useMemo(
    () => computeIdleTintHexes(frontTint, hour),
    [frontTint, hour],
  );

  // Myk overgang over 2 sekunder ved time-skift. Vi animerer fra forrige
  // synlige palett til ny mål-palett. Mellom skift returneres mål-palettet
  // direkte (ingen RAF-løkke som tar batteri).
  const [renderedTint, setRenderedTint] = useState<string[]>(targetTint);
  const fromTintRef = useRef<string[]>(targetTint);
  const animStartRef = useRef<number | null>(null);

  useEffect(() => {
    // Start ny animasjon fra siste synlige palett til ny mål-palett.
    fromTintRef.current = renderedTint;
    animStartRef.current = (typeof performance !== "undefined" ? performance.now() : Date.now());
    let raf = 0;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const now = (typeof performance !== "undefined" ? performance.now() : Date.now());
      const elapsed = now - (animStartRef.current ?? now);
      const t = Math.min(1, elapsed / HOUR_TRANSITION_MS);
      setRenderedTint(lerpPalette(fromTintRef.current, targetTint, t));
      if (t < 1) {
        raf = (typeof requestAnimationFrame !== "undefined")
          ? requestAnimationFrame(tick)
          : (setTimeout(tick, 16) as unknown as number);
      }
    };
    raf = (typeof requestAnimationFrame !== "undefined")
      ? requestAnimationFrame(tick)
      : (setTimeout(tick, 16) as unknown as number);
    return () => {
      cancelled = true;
      if (typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(raf);
      else clearTimeout(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- vi animerer KUN ved targetTint-endring.
  }, [targetTint.join("|")]);

  // Velkommen-tilbake: spor siste interaksjon + Page Visibility.
  const lastInteractionRef = useRef<number>(
    user?.lastActiveAt ? new Date(user.lastActiveAt).getTime() : Date.now(),
  );
  const seededFromUserRef = useRef<boolean>(!!user?.lastActiveAt);
  const [welcomeBack, setWelcomeBack] = useState(false);

  // Re-seed siste-interaksjon når useAdminMe går fra tom til lastet, men
  // KUN hvis stempelet er eldre enn det vi allerede har (vi vil ikke
  // overskrive en frisk interaksjon med en gammel last-login-verdi).
  useEffect(() => {
    if (seededFromUserRef.current) return;
    if (!user?.lastActiveAt) return;
    const fromUser = new Date(user.lastActiveAt).getTime();
    if (Number.isFinite(fromUser) && fromUser < lastInteractionRef.current) {
      lastInteractionRef.current = fromUser;
    }
    seededFromUserRef.current = true;
  }, [user?.lastActiveAt]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onInteraction = () => {
      lastInteractionRef.current = Date.now();
    };
    let pendingTimer: ReturnType<typeof setTimeout> | null = null;
    const onVisibility = () => {
      if (typeof document === "undefined") return;
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (shouldShowWelcomeBack(now, lastInteractionRef.current)) {
        setWelcomeBack(true);
        if (pendingTimer) clearTimeout(pendingTimer);
        pendingTimer = setTimeout(() => setWelcomeBack(false), WELCOME_BACK_DURATION_MS);
        // Reset interaksjonsstempel slik at neste retur krever ny inaktivitet.
        lastInteractionRef.current = now;
      }
    };
    window.addEventListener("pointerdown", onInteraction, true);
    window.addEventListener("keydown", onInteraction, true);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerdown", onInteraction, true);
      window.removeEventListener("keydown", onInteraction, true);
      document.removeEventListener("visibilitychange", onVisibility);
      if (pendingTimer) clearTimeout(pendingTimer);
    };
  }, []);

  return {
    idleTint: renderedTint,
    welcomeBack,
    userInitials: user?.initials ?? "",
    frontTint,
    glowColor,
  };
}
