// Task #2936/#2939 — Frontend-hook som henter live helse-data for
// matrixCORE-modul-katalogen fra GET /api/admin/matrixcore/modules/health.
//
// Endepunktet (#2937) returnerer formen `{ modules: Record<id, entry> }`
// med `lastRunAt`, `lastError`, `envOk` og `perTenantEnabled` pr. modul.
// Hooken pakker ut `modules`-feltet og degraderer pent til en tom Map hvis
// endepunktet er nede eller svarer med uventet form — Moduler-siden faller
// da tilbake til den hardkodede status-visningen fra
// `backendModulesCatalog.ts`.

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

export interface ModuleHealthEntry {
  lastRunAt?: string | null;
  lastError?: string | null;
  envOk?: boolean;
  perTenantEnabled?: boolean | null;
}

export type ModuleHealthMap = Map<string, ModuleHealthEntry>;

interface HealthResponse {
  available: boolean;
  data: Record<string, ModuleHealthEntry>;
}

export function useModuleHealth(): {
  byId: ModuleHealthMap;
  available: boolean;
  isLoading: boolean;
} {
  const q = useQuery<HealthResponse>({
    queryKey: ["/api/admin/matrixcore/modules/health"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/admin/matrixcore/modules/health", {
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (!res.ok) return { available: false, data: {} };
        const json = (await res.json()) as { modules?: Record<string, ModuleHealthEntry> } | null;
        const modules = json && typeof json === "object" ? json.modules ?? {} : {};
        // Fail-soft: tom map fra serveren betyr "ingen tenant-kontekst" /
        // aggregator nede — vis hardkodet status i UI-et.
        if (!modules || Object.keys(modules).length === 0) {
          return { available: false, data: {} };
        }
        return { available: true, data: modules };
      } catch {
        return { available: false, data: {} };
      }
    },
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const byId = useMemo(() => {
    const m: ModuleHealthMap = new Map();
    const data = q.data?.data ?? {};
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === "object") m.set(k, v);
    }
    return m;
  }, [q.data]);

  return {
    byId,
    available: q.data?.available ?? false,
    isLoading: q.isLoading,
  };
}

export type DerivedHealth = "ok" | "advarsel" | "ukjent";

export function deriveHealth(entry: ModuleHealthEntry | undefined): DerivedHealth {
  if (!entry) return "ukjent";
  if (entry.lastError) return "advarsel";
  if (entry.envOk === false) return "advarsel";
  if (entry.lastRunAt) return "ok";
  return "ukjent";
}

// Formaterer ISO-tidsstempel som relativ "nettopp / 5 min siden / 2 t siden /
// 3 d siden / DD.MM.YYYY". Brukes i status-pill på modul-kortene.
export function formatLastRun(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const diffMs = Date.now() - t;
  const sec = Math.max(0, Math.round(diffMs / 1000));
  if (sec < 45) return "nettopp";
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min siden`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} t siden`;
  const day = Math.round(hr / 24);
  if (day < 30) return `${day} d siden`;
  const d = new Date(t);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}
