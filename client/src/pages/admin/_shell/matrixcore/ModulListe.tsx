// Task #2951 — Tabell/liste-visning for Moduler-siden. Filtrerte moduler
// rendres som rader med sorterbare kolonner. Komponenten er fil-isolert
// fra `Moduler.tsx` for å minimere merge-konflikt med parallell-redesign.

import { useMemo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ExternalLink, Star, ArrowUp, ArrowDown } from "lucide-react";
import type { ModulRad, Kategori } from "./Moduler";
import { deriveHealth, formatLastRun, type ModuleHealthMap } from "@/hooks/useModuleHealth";

export type ListeSortKolonne = "navn" | "kategori" | "type" | "status" | "sistKjort";
export type ListeSortRetning = "asc" | "desc";
export interface ListeSort {
  kolonne: ListeSortKolonne;
  retning: ListeSortRetning;
}

interface ModulListeProps {
  moduler: ModulRad[];
  kategoriById: Map<string, Kategori>;
  healthById: ModuleHealthMap;
  healthAvailable: boolean;
  sort: ListeSort;
  setSort: (s: ListeSort) => void;
  isFavorite: (path: string) => boolean;
  onToggleFavorite: (path: string) => void;
  onOpen: (m: ModulRad) => void;
}

const STATUS_RANK: Record<string, number> = {
  advarsel: 0,
  ok: 1,
  ukjent: 2,
};

function statusLabel(rank: string): { label: string; dot: string; text: string } {
  if (rank === "advarsel") return { label: "Advarsel", dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-400" };
  if (rank === "ok") return { label: "Aktiv", dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" };
  return { label: "Ukjent", dot: "bg-zinc-300", text: "text-zinc-500" };
}

function typeKortLabel(t: ModulRad["type"]): string {
  return t === "Innebygd + integrasjon" ? "Hybrid" : t;
}

export function ModulListe(props: ModulListeProps) {
  const { moduler, kategoriById, healthById, healthAvailable, sort, setSort, isFavorite, onToggleFavorite, onOpen } = props;

  const rader = useMemo(() => {
    const enriched = moduler.map((m) => {
      const entry = healthById.get(m.id);
      const health = deriveHealth(entry);
      const kat = kategoriById.get(m.kategori);
      return {
        m,
        kategori: kat,
        kategoriNavn: kat?.navn ?? m.kategori,
        statusRank: healthAvailable ? health : "ukjent",
        sistKjortIso: entry?.lastRunAt ?? null,
        sistKjortLabel: formatLastRun(entry?.lastRunAt ?? null) ?? "—",
      };
    });
    const dir = sort.retning === "asc" ? 1 : -1;
    enriched.sort((a, b) => {
      let av: string | number = "";
      let bv: string | number = "";
      switch (sort.kolonne) {
        case "navn":
          av = a.m.navn.toLowerCase();
          bv = b.m.navn.toLowerCase();
          break;
        case "kategori":
          av = a.kategoriNavn.toLowerCase();
          bv = b.kategoriNavn.toLowerCase();
          break;
        case "type":
          av = a.m.type;
          bv = b.m.type;
          break;
        case "status":
          av = STATUS_RANK[a.statusRank] ?? 9;
          bv = STATUS_RANK[b.statusRank] ?? 9;
          break;
        case "sistKjort":
          av = a.sistKjortIso ? Date.parse(a.sistKjortIso) : 0;
          bv = b.sistKjortIso ? Date.parse(b.sistKjortIso) : 0;
          break;
      }
      if (av < bv) return -1 * dir;
      if (av > bv) return 1 * dir;
      return a.m.navn.localeCompare(b.m.navn);
    });
    return enriched;
  }, [moduler, healthById, healthAvailable, kategoriById, sort]);

  const handleSort = (k: ListeSortKolonne) => {
    if (sort.kolonne === k) {
      setSort({ kolonne: k, retning: sort.retning === "asc" ? "desc" : "asc" });
    } else {
      setSort({ kolonne: k, retning: "asc" });
    }
  };

  const headerBtn = (k: ListeSortKolonne, label: string, align: "left" | "right" = "left"): ReactNode => {
    const active = sort.kolonne === k;
    const Icon = sort.retning === "asc" ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        data-testid={`tabell-sort-${k}`}
        onClick={() => handleSort(k)}
        className={`inline-flex items-center gap-1 text-[10px] uppercase tracking-wider font-mono ${
          active ? "text-zinc-900 dark:text-zinc-100" : "text-zinc-500 hover:text-zinc-700"
        } ${align === "right" ? "justify-end" : ""}`}
      >
        <span>{label}</span>
        {active && <Icon className="w-3 h-3" />}
      </button>
    );
  };

  return (
    <div
      data-testid="tabell-moduler"
      className="rounded-md border border-zinc-200/70 dark:border-zinc-800/60 overflow-hidden bg-white/70 dark:bg-zinc-900/40"
    >
      <div
        role="row"
        className="hidden md:grid grid-cols-[24px_minmax(0,3fr)_minmax(0,2fr)_120px_140px_140px_140px] gap-3 items-center px-3 py-2 border-b border-zinc-200/70 dark:border-zinc-800/60 bg-zinc-50/60 dark:bg-zinc-900/60"
      >
        <span className="sr-only">Favoritt</span>
        <span>{headerBtn("navn", "Navn")}</span>
        <span>{headerBtn("kategori", "Kategori")}</span>
        <span>{headerBtn("type", "Type")}</span>
        <span>{headerBtn("status", "Status")}</span>
        <span>{headerBtn("sistKjort", "Sist kjørt")}</span>
        <span className="text-right text-[10px] uppercase tracking-wider font-mono text-zinc-500">Åpne</span>
      </div>

      <div
        role="row"
        data-testid="tabell-sort-mobil"
        className="md:hidden flex items-center gap-3 overflow-x-auto px-3 py-2 border-b border-zinc-200/70 dark:border-zinc-800/60 bg-zinc-50/60 dark:bg-zinc-900/60 whitespace-nowrap"
      >
        <span className="text-[10px] uppercase tracking-wider font-mono text-zinc-400 shrink-0">Sortér:</span>
        {headerBtn("navn", "Navn")}
        {headerBtn("kategori", "Kategori")}
        {headerBtn("type", "Type")}
        {headerBtn("status", "Status")}
        {headerBtn("sistKjort", "Sist kjørt")}
      </div>

      {rader.length === 0 && (
        <div className="px-3 py-6 text-center text-xs text-zinc-500">Ingen moduler matcher.</div>
      )}

      {rader.map(({ m, kategori, kategoriNavn, statusRank, sistKjortLabel }) => {
        const accentHex = kategori?.accent.hex ?? "#9CA3AF";
        const s = statusLabel(statusRank);
        const favPath = m.rute ? `/admin/${m.rute}` : null;
        const fav = favPath ? isFavorite(favPath) : false;
        const handleOpen = () => onOpen(m);
        const handleKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.key === "Enter") {
            e.preventDefault();
            handleOpen();
          }
        };
        return (
          <div
            key={m.id}
            data-testid={`tabell-rad-${m.id}`}
            role="row"
            tabIndex={0}
            onKeyDown={handleKey}
            className="grid grid-cols-[24px_minmax(0,1fr)_auto] md:grid-cols-[24px_minmax(0,3fr)_minmax(0,2fr)_120px_140px_140px_140px] gap-3 items-center px-3 py-2 border-b border-zinc-100 dark:border-zinc-800/40 last:border-b-0 hover:bg-zinc-50/60 dark:hover:bg-zinc-900/40 focus:outline-none focus:ring-2 focus:ring-violet-400/50 text-[12px] border-l-4"
            style={{ borderLeftColor: accentHex }}
          >
            <button
              type="button"
              data-testid={`btn-pin-${m.id}`}
              onClick={(e) => {
                e.stopPropagation();
                if (favPath) onToggleFavorite(favPath);
              }}
              disabled={!favPath}
              title={fav ? "Fjern fra pinnede" : "Pin øverst"}
              className={`inline-flex items-center justify-center w-5 h-5 rounded ${
                fav ? "text-amber-500" : "text-zinc-300 hover:text-zinc-500"
              } ${!favPath ? "opacity-30 cursor-not-allowed" : ""}`}
            >
              <Star className={`w-3.5 h-3.5 ${fav ? "fill-amber-400" : ""}`} />
            </button>

            <div className="min-w-0 flex flex-col">
              <span className="font-medium tracking-tight truncate flex items-center gap-1.5">
                <span
                  className={`md:hidden w-1.5 h-1.5 rounded-full shrink-0 ${s.dot}`}
                  title={s.label}
                  aria-label={`Status: ${s.label}`}
                />
                <span className="truncate">{m.navn}</span>
              </span>
              <div
                className="md:hidden mt-0.5 flex items-center gap-x-2 gap-y-1 flex-wrap text-[11px] text-zinc-500"
                data-testid={`tabell-mobil-meta-${m.id}`}
              >
                <span className="inline-flex items-center gap-1 min-w-0 max-w-[55%]">
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: accentHex }} />
                  <span className="truncate text-zinc-700 dark:text-zinc-300">{kategoriNavn}</span>
                </span>
                <Badge variant="secondary" className="text-[9px] uppercase tracking-wider px-1 py-0">
                  {typeKortLabel(m.type)}
                </Badge>
                <span className={`inline-flex items-center gap-1 ${s.text}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
                  <span>{s.label}</span>
                </span>
                <span className="font-mono text-zinc-500" data-testid={`tabell-mobil-sistkjort-${m.id}`}>
                  {sistKjortLabel}
                </span>
              </div>
            </div>

            <div className="hidden md:flex items-center gap-1.5 min-w-0">
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: accentHex }} />
              <span className="truncate text-zinc-700 dark:text-zinc-300">{kategoriNavn}</span>
            </div>

            <div className="hidden md:block">
              <Badge variant="secondary" className="text-[9px] uppercase tracking-wider">
                {typeKortLabel(m.type)}
              </Badge>
            </div>

            <div className={`hidden md:flex items-center gap-1.5 text-[11px] ${s.text}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
              <span>{s.label}</span>
            </div>

            <div className="hidden md:block text-[11px] font-mono text-zinc-500" data-testid={`tabell-sistkjort-${m.id}`}>
              {sistKjortLabel}
            </div>

            <div className="flex justify-end">
              {m.rute ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  data-testid={`tabell-aapne-${m.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpen();
                  }}
                >
                  Åpne
                </Button>
              ) : m.ekstern ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-[11px]"
                  data-testid={`tabell-ekstern-${m.id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    window.open(m.ekstern, "_blank", "noopener,noreferrer");
                  }}
                >
                  <ExternalLink className="w-3 h-3 mr-1" /> Leverandør
                </Button>
              ) : (
                <span className="text-[10px] text-zinc-400">—</span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
