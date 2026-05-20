// Task #2936 — Frontend-hook som henter live helse-data for modul-katalog.
// Bruker /api/admin/matrixcore/modules/health (egen oppgave leverer endepunktet).
// Degraderer pent til en tom Map hvis endepunktet ikke finnes ennå, slik at
// Moduler-siden ikke krasjer i mellomtiden.

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

export interface ModuleHealthEntry {
  lastRunAt?: string | null;
  lastError?: string | null;
  envOk?: boolean;
}

export type ModuleHealthMap = Map<string, ModuleHealthEntry>;

export function useModuleHealth(): {
  byId: ModuleHealthMap;
  available: boolean;
  isLoading: boolean;
} {
  const q = useQuery({
    queryKey: ["/api/admin/matrixcore/modules/health"],
    queryFn: async () => {
      try {
        const res = await fetch("/api/admin/matrixcore/modules/health", {
          credentials: "include",
          headers: { Accept: "application/json" },
        });
        if (!res.ok) return { available: false, data: {} as Record<string, ModuleHealthEntry> };
        const json = (await res.json()) as Record<string, ModuleHealthEntry>;
        return { available: true, data: json ?? {} };
      } catch {
        return { available: false, data: {} as Record<string, ModuleHealthEntry> };
      }
    },
    staleTime: 60_000,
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
