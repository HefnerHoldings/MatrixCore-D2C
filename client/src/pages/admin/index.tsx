import { Suspense, lazy, useEffect, useMemo, useState, type ComponentType } from "react";
import { useLocation } from "wouter";
import {
  NerveHubSelectProvider,
  NerveNavSelectProvider,
  NervePaletteSelectProvider,
} from "@admin-nerve/_shell";
import { AdminAuthGate } from "./AdminAuthGate";
import AdminSegmentOverlayHost from "./AdminSegmentOverlayHost";
import {
  useAdminHubStripSelect,
  useAdminNavSelect,
  useAdminPaletteSelect,
  type HubKey,
} from "./navBridge";

const STORAGE_KEY = "admin.activeHub.v1";

type HubDef = {
  key: HubKey;
  label: string;
  short: string;
  loader: () => Promise<{ default: ComponentType<unknown> }>;
};

const HUBS: HubDef[] = [
  {
    key: "v1",
    label: "Butikk-puls",
    short: "V1",
    loader: () => import("@admin-nerve/EcomKommandoSentral"),
  },
  {
    key: "v2",
    label: "Kundeverkstedet",
    short: "V2",
    loader: () => import("@admin-nerve/KundeVerkstedet"),
  },
  {
    key: "v3",
    label: "Abo-motor",
    short: "V3",
    loader: () => import("@admin-nerve/AbonnementsMotoren"),
  },
  {
    key: "v4",
    label: "Markedsplassen",
    short: "V4",
    loader: () => import("@admin-nerve/MarkedsPlassen"),
  },
  {
    key: "v5",
    label: "Innholds-studio",
    short: "V5",
    loader: () => import("@admin-nerve/InnholdsStudio"),
  },
];

const HUB_COMPONENTS: Record<HubKey, ComponentType<unknown>> = {
  v1: lazy(() => HUBS[0].loader()),
  v2: lazy(() => HUBS[1].loader()),
  v3: lazy(() => HUBS[2].loader()),
  v4: lazy(() => HUBS[3].loader()),
  v5: lazy(() => HUBS[4].loader()),
};

function isHubKey(value: string | null | undefined): value is HubKey {
  return value === "v1" || value === "v2" || value === "v3" || value === "v4" || value === "v5";
}

function readInitialHub(): HubKey {
  if (typeof window === "undefined") return "v1";
  const fromUrl = new URLSearchParams(window.location.search).get("v");
  if (isHubKey(fromUrl)) return fromUrl;
  const fromStorage = window.localStorage.getItem(STORAGE_KEY);
  if (isHubKey(fromStorage)) return fromStorage;
  return "v1";
}

type AdminDashboardProps = {
  initialTab?: string;
  initialReviewArticleId?: string;
  initialCampaignHubId?: string;
  initialDriftView?: boolean;
  initialCustomerHubId?: string;
};

export default function AdminDashboard(props: AdminDashboardProps = {}) {
  return (
    <AdminAuthGate>
      <AdminShell {...props} />
    </AdminAuthGate>
  );
}

function AdminShell(_props: AdminDashboardProps) {
  const [, setLocation] = useLocation();
  const [activeHub, setActiveHub] = useState<HubKey>(() => readInitialHub());

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(STORAGE_KEY, activeHub);
    const url = new URL(window.location.href);
    if (url.searchParams.get("v") !== activeHub) {
      url.searchParams.set("v", activeHub);
      window.history.replaceState({}, "", url.pathname + url.search + url.hash);
    }
  }, [activeHub]);

  useEffect(() => {
    function onPop() {
      const next = new URLSearchParams(window.location.search).get("v");
      if (isHubKey(next)) {
        setActiveHub(next);
      }
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const ActiveHub = useMemo(() => HUB_COMPONENTS[activeHub], [activeHub]);

  function selectHub(next: HubKey) {
    if (next === activeHub) return;
    setActiveHub(next);
    setLocation(`/admin?v=${next}`);
  }

  const handleNavSelect = useAdminNavSelect({
    currentHub: activeHub,
    onTabSwitch: setActiveHub,
  });
  const handleHubSelect = useAdminHubStripSelect({
    currentHub: activeHub,
    onTabSwitch: setActiveHub,
  });
  const handlePaletteSelect = useAdminPaletteSelect({
    currentHub: activeHub,
    onTabSwitch: setActiveHub,
  });

  return (
    <div
      className="admin-nerve-scope flex h-screen w-screen flex-col bg-[#0B1220] text-slate-100"
      data-testid="admin-shell-root"
    >
      <nav
        className="flex shrink-0 items-stretch border-b border-slate-800 bg-[#0E1626]"
        aria-label="Hub-faner"
        data-testid="admin-shell-tabs"
      >
        <div className="flex items-center gap-3 border-r border-slate-800 px-4 text-[11px] uppercase tracking-[0.18em] text-slate-400">
          <span className="text-slate-300">◧ matrixCORE</span>
          <span className="text-slate-600">/</span>
          <span className="text-slate-500">admin</span>
        </div>
        <ul className="flex flex-1 items-stretch">
          {HUBS.map((hub) => {
            const isActive = hub.key === activeHub;
            return (
              <li key={hub.key} className="flex">
                <button
                  type="button"
                  onClick={() => selectHub(hub.key)}
                  aria-current={isActive ? "page" : undefined}
                  data-testid={`tab-hub-${hub.key}`}
                  className={`relative flex items-center gap-2 px-5 text-[13px] tracking-wide transition-colors ${
                    isActive
                      ? "bg-[#0B1220] text-slate-100"
                      : "text-slate-400 hover:bg-[#101a2c] hover:text-slate-200"
                  }`}
                >
                  <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-slate-500">
                    {hub.short}
                  </span>
                  <span>{hub.label}</span>
                  {isActive ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-3 -bottom-px h-px bg-slate-100"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="hidden items-center gap-2 px-4 text-[11px] text-slate-500 sm:flex">
          <span>↻ live</span>
        </div>
      </nav>

      <div className="min-h-0 flex-1 overflow-auto" data-testid={`hub-content-${activeHub}`}>
        <Suspense
          fallback={
            <div
              className="flex h-full items-center justify-center text-sm text-slate-400"
              data-testid="admin-shell-loading"
            >
              <span className="animate-pulse">◐ laster hub …</span>
            </div>
          }
        >
          <NerveNavSelectProvider value={handleNavSelect}>
            <NerveHubSelectProvider value={handleHubSelect}>
              <NervePaletteSelectProvider value={handlePaletteSelect}>
                <ActiveHub />
                <AdminSegmentOverlayHost />
              </NervePaletteSelectProvider>
            </NerveHubSelectProvider>
          </NerveNavSelectProvider>
        </Suspense>
      </div>
    </div>
  );
}
