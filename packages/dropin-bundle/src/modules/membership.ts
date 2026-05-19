// Membership-modul. Sjekker innloggings/medlemsstatus mot
// `/api/storefront/v1/membership/me` og kan gate DOM-elementer basert på
// nivå. Cacher resultatet i 60 sekunder per side for å unngå dobbeltkall.

import type { ModuleContext } from "../core/module-loader";

export interface MembershipStatus {
  authenticated: boolean;
  level: string | null;
  customerId?: string;
  expiresAt?: string | null;
}

export interface MembershipApi {
  check(): Promise<MembershipStatus>;
  hasLevel(level: string): Promise<boolean>;
  gate(level: string, el: HTMLElement): Promise<void>;
}

const TTL_MS = 60_000;
const LEVELS = ["free", "basic", "premium", "elite"];

function levelRank(level: string | null): number {
  if (!level) return -1;
  const idx = LEVELS.indexOf(level.toLowerCase());
  return idx === -1 ? 0 : idx;
}

export function install(ctx: ModuleContext): MembershipApi {
  let cache: { at: number; value: MembershipStatus } | null = null;
  let inflight: Promise<MembershipStatus> | null = null;

  async function check(): Promise<MembershipStatus> {
    if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const res = await ctx.transport.get<MembershipStatus>("/api/storefront/v1/membership/me");
        const value: MembershipStatus = {
          authenticated: Boolean(res?.authenticated),
          level: res?.level ?? null,
          customerId: res?.customerId,
          expiresAt: res?.expiresAt ?? null,
        };
        cache = { at: Date.now(), value };
        ctx.bus.emit("membership:resolved", value);
        return value;
      } catch {
        const value: MembershipStatus = { authenticated: false, level: null };
        cache = { at: Date.now(), value };
        return value;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  async function hasLevel(required: string): Promise<boolean> {
    const status = await check();
    return status.authenticated && levelRank(status.level) >= levelRank(required);
  }

  async function gate(required: string, el: HTMLElement): Promise<void> {
    const ok = await hasLevel(required);
    if (ok) {
      el.removeAttribute("hidden");
      el.style.removeProperty("display");
      ctx.bus.emit("membership:gate-open", { level: required });
      return;
    }
    el.setAttribute("hidden", "true");
    const fallbackSelector = el.getAttribute("data-matrixcore-gate-fallback");
    if (fallbackSelector) {
      const fb = document.querySelector(fallbackSelector);
      if (fb instanceof HTMLElement) {
        fb.removeAttribute("hidden");
        fb.style.removeProperty("display");
      }
    }
    ctx.bus.emit("membership:gate-block", { level: required });
  }

  return { check, hasLevel, gate };
}
