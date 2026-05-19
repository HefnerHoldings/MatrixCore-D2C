// Task #2444 (G.MVP-1) — Typesense-indeks-status pr. tenant.
//
// Viser hver Typesense-collection som finnes for tenants i systemet
// (transport, dokument-antall, sist re-bygget, evt. feil) og lar admin
// kjøre en manuell rebuild. Bruker eksisterende endepunkter:
//   GET  /api/admin/search/indexes
//   POST /api/admin/search/indexes/rebuild
//
// Når Typesense ikke er konfigurert (env mangler) viser kortene
// transport=postgres-fts og en info-melding om hvordan slå på Typesense.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, Card, ACCENTS } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("sok-status");

interface IndexRow {
  tenantId: string | null;
  indexName: string;
  documentType: string;
  transport: string;
  documentCount: number;
  lastRebuiltAt: string | null;
  lastErrorMessage: string | null;
}
interface IndexesResponse {
  indexes: IndexRow[];
}
interface RebuildResponse {
  indexed: number;
  failed: number;
  transport: string;
}

function formatDate(s: string | null): string {
  if (!s) return "—";
  try {
    const d = new Date(s);
    return d.toLocaleString("nb-NO");
  } catch {
    return s;
  }
}

export default function SokIndeksStatus() {
  const qc = useQueryClient();
  const [busyTenant, setBusyTenant] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<RebuildResponse | null>(null);

  const { data, isLoading, error } = useQuery<IndexesResponse>({
    queryKey: ["admin", "search", "indexes"],
    queryFn: () => fetchJson<IndexesResponse>("/api/admin/search/indexes"),
  });

  const rebuild = useMutation({
    mutationFn: async (tenantId: string | null) => {
      setBusyTenant(tenantId ?? "__null__");
      const res = await apiRequest("POST", "/api/admin/search/indexes/rebuild", { tenantId });
      return (await res.json()) as RebuildResponse;
    },
    onSuccess: (r) => {
      setLastResult(r);
      qc.invalidateQueries({ queryKey: ["admin", "search", "indexes"] });
    },
    onSettled: () => setBusyTenant(null),
  });

  const indexes = data?.indexes ?? [];
  const typesenseIndexes = indexes.filter((i) => i.transport === "typesense");
  const fallbackIndexes = indexes.filter((i) => i.transport !== "typesense");
  const tenantIds = Array.from(new Set(indexes.map((i) => i.tenantId)));
  const typesenseConfigured = typesenseIndexes.length > 0;

  return (
    <NerveShell
      brand="MatrixCORE"
      productName="Nettbutikk"
      pageCrumbs={["Nettbutikk", "Søk", "Indeks-status"]}
      pageTitle="Søke-indeks-status"
      pageSubtitle="Typesense-indekser pr. tenant. Bygg om manuelt ved behov."
      nav={nav}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-4">
        <Card title="Aktiv transport">
          <div className="text-2xl font-semibold" data-testid="text-transport">
            {typesenseConfigured ? "Typesense" : "Postgres FTS (fallback)"}
          </div>
          <div className="text-xs text-zinc-500 mt-1">
            {typesenseConfigured
              ? "Typesense svarer som primær søke-motor."
              : "Sett TYPESENSE_HOST og TYPESENSE_API_KEY i miljø-variabler og restart for å aktivere."}
          </div>
        </Card>
        <Card title="Antall tenants">
          <div className="text-2xl font-semibold" data-testid="text-tenant-count">{tenantIds.length}</div>
          <div className="text-xs text-zinc-500 mt-1">Distinkte tenants med registrerte indekser.</div>
        </Card>
        <Card title="Totalt antall dokumenter">
          <div className="text-2xl font-semibold" data-testid="text-doc-count">
            {indexes.reduce((sum, i) => sum + i.documentCount, 0).toLocaleString("nb-NO")}
          </div>
          <div className="text-xs text-zinc-500 mt-1">Sum dokumenter på tvers av alle indekser.</div>
        </Card>
      </div>

      {lastResult && (
        <div
          className="mb-3 px-3 py-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-sm"
          data-testid="text-last-result"
        >
          Sist rebuild: {lastResult.indexed} indeksert, {lastResult.failed} feilet (transport: {lastResult.transport}).
        </div>
      )}

      <Card title="Indekser pr. tenant">
        {isLoading && <div className="text-sm text-zinc-500">Laster …</div>}
        {error && (
          <div className="text-sm text-rose-400" data-testid="text-error">
            Kunne ikke hente indekser: {String((error as Error).message ?? error)}
          </div>
        )}
        {!isLoading && !error && indexes.length === 0 && (
          <div className="text-sm text-zinc-500" data-testid="text-empty">
            Ingen indekser registrert ennå. Trykk "Bygg om alle" for å opprette dem.
          </div>
        )}
        {indexes.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="table-indexes">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-zinc-500 border-b border-zinc-800">
                  <th className="py-2 pr-3">Tenant</th>
                  <th className="py-2 pr-3">Indeks</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Transport</th>
                  <th className="py-2 pr-3 text-right">Dokumenter</th>
                  <th className="py-2 pr-3">Sist rebuilt</th>
                  <th className="py-2 pr-3">Feil</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {indexes.map((row) => {
                  const tenantKey = row.tenantId ?? "__null__";
                  return (
                    <tr
                      key={`${tenantKey}-${row.documentType}`}
                      className="border-b border-zinc-900"
                      data-testid={`row-index-${tenantKey}-${row.documentType}`}
                    >
                      <td className="py-2 pr-3 font-mono text-xs">{row.tenantId ?? "(global)"}</td>
                      <td className="py-2 pr-3 font-mono text-xs">{row.indexName}</td>
                      <td className="py-2 pr-3">{row.documentType}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={
                            row.transport === "typesense"
                              ? "px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-xs"
                              : "px-1.5 py-0.5 rounded bg-zinc-700/40 text-zinc-300 text-xs"
                          }
                        >
                          {row.transport}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-right tabular-nums">{row.documentCount.toLocaleString("nb-NO")}</td>
                      <td className="py-2 pr-3 text-xs">{formatDate(row.lastRebuiltAt)}</td>
                      <td className="py-2 pr-3 text-xs text-rose-400">
                        {row.lastErrorMessage ?? "—"}
                      </td>
                      <td className="py-2">
                        <button
                          className="px-2 py-1 text-xs rounded bg-blue-600/80 hover:bg-blue-600 disabled:opacity-50"
                          disabled={busyTenant === tenantKey}
                          onClick={() => rebuild.mutate(row.tenantId)}
                          data-testid={`button-rebuild-${tenantKey}`}
                        >
                          {busyTenant === tenantKey ? "Bygger …" : "Bygg om"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Bygg om alle" className="mt-4">
        <div className="flex items-center justify-between gap-3">
          <div className="text-sm text-zinc-400">
            Trigger en full re-indeksering for global (null-tenant) collection. Bruk pr-tenant-knappen i tabellen
            for andre tenants.
          </div>
          <button
            className="px-3 py-2 text-sm rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50"
            disabled={busyTenant !== null}
            onClick={() => rebuild.mutate(null)}
            data-testid="button-rebuild-all"
          >
            {busyTenant === "__null__" ? "Bygger …" : "Bygg om global"}
          </button>
        </div>
      </Card>

      {fallbackIndexes.length > 0 && typesenseConfigured && (
        <div
          className="mt-3 px-3 py-2 rounded-md border border-amber-500/30 bg-amber-500/10 text-sm"
          data-testid="text-fallback-warning"
        >
          {fallbackIndexes.length} indeks(er) kjører fortsatt mot Postgres FTS. Bygg dem om for å migrere til Typesense.
        </div>
      )}
    </NerveShell>
  );
}
