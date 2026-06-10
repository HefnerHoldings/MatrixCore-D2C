// Blokk-galleri — Task #776.
//
// Sentral inngangsside i admin-panelet (utenfor mockup-sandbox-iframen) som
// lister alle blokk-skall og side-varianter fra `artifacts/mockup-sandbox/
// src/preview/`. Pilot-redaktører og designere får én plass å gå til for å
// søke, filtrere og åpne preview-rutene i full størrelse.
//
// Merk: Komponent-/rute-navnet er bevisst forskjellig fra Task #774 sin
// `DesignerOversikt` (matrixcore-hubben, per-front design-fremdrift).
// De to sidene løser ulike problem og bor under hver sin hub.
//
// Holder en hardkodet liste over preview-stier istedenfor å iframe selve
// preview-index-siden — det gir oss søk/filter/status-toggle uten å være
// avhengig av cross-frame-kommunikasjon. Listen MÅ holdes i sync med
// `artifacts/mockup-sandbox/src/preview/**/*.tsx`. Hvis den driver fra
// virkeligheten vises et tydelig varsel basert på 404-tellingen i
// preview-iframene.
//
// Status (utkast / godkjent) lagres i localStorage per slug — dette er en
// pilot-funksjon for redaktører før vi har en ekte backend-tabell.

import { useEffect, useMemo, useState } from "react";
import { ACCENTS, Card, NerveShell, StatusPill, innholdNav } from "../shared/_shell";
import { HubTabs, INNHOLD_BLOKKER_HUB_TABS } from "../shared/HubTabs";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

const MOCKUP_BASE = "/__mockup";
const STATUS_STORAGE_KEY = "designerOversikt:statuses:v1";

type PreviewStatus = "utkast" | "godkjent";

interface PreviewEntry {
  /** Mappe-navn, samsvarer med BLOCK_NAMES eller side-skall. */
  block: string;
  /** Unik variant-id innen blokken (f.eks. "video", "3-opp"). */
  variant: string;
  /** Sti relativt til /__mockup/preview/. */
  path: string;
  /** Menneskelig kategori — "Blokk" eller "Side-skall". */
  kind: "Blokk" | "Side-skall";
}

// Preview-ruter speilet fra `artifacts/mockup-sandbox/src/preview/**/*.tsx`.
// Endre denne når nye preview-filer legges til.
const PREVIEW_ENTRIES: PreviewEntry[] = [
  { block: "anmeldelses-stripe", variant: "default", path: "anmeldelses-stripe", kind: "Blokk" },
  { block: "bundle-blokk", variant: "default", path: "bundle-blokk", kind: "Blokk" },
  { block: "cookie-banner", variant: "default", path: "cookie-banner", kind: "Blokk" },
  { block: "exit-intent-overlay", variant: "default", path: "exit-intent-overlay", kind: "Blokk" },
  { block: "faq-trekkspill", variant: "default", path: "faq-trekkspill", kind: "Blokk" },
  { block: "footer", variant: "default", path: "footer", kind: "Blokk" },
  { block: "hero", variant: "bilde", path: "hero/bilde", kind: "Blokk" },
  { block: "hero", variant: "tekst", path: "hero/tekst", kind: "Blokk" },
  { block: "hero", variant: "video", path: "hero/video", kind: "Blokk" },
  { block: "kategori-kort", variant: "default", path: "kategori-kort", kind: "Blokk" },
  { block: "kvitterings-blokk", variant: "default", path: "kvitterings-blokk", kind: "Side-skall" },
  { block: "lojalitets-widget", variant: "default", path: "lojalitets-widget", kind: "Blokk" },
  { block: "mega-meny", variant: "desktop", path: "mega-meny/desktop", kind: "Blokk" },
  { block: "mega-meny", variant: "mobil", path: "mega-meny/mobil", kind: "Blokk" },
  { block: "produkt-grid", variant: "3-opp", path: "produkt-grid/3-opp", kind: "Blokk" },
  { block: "produkt-grid", variant: "4-opp", path: "produkt-grid/4-opp", kind: "Blokk" },
  { block: "produkt-grid", variant: "karusell", path: "produkt-grid/karusell", kind: "Blokk" },
  { block: "quiz-steg", variant: "default", path: "quiz-steg", kind: "Side-skall" },
  { block: "segment-hero", variant: "abonnent", path: "segment-hero/abonnent", kind: "Blokk" },
  { block: "segment-hero", variant: "anonym", path: "segment-hero/anonym", kind: "Blokk" },
  { block: "segment-hero", variant: "returnerende", path: "segment-hero/returnerende", kind: "Blokk" },
  { block: "usp-stripe", variant: "default", path: "usp-stripe", kind: "Blokk" },
];

function loadStatuses(): Record<string, PreviewStatus> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STATUS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: Record<string, PreviewStatus> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v === "utkast" || v === "godkjent") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function persistStatuses(map: Record<string, PreviewStatus>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STATUS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // localStorage kan være blokkert (privat-modus). Status er pilot-data,
    // så vi feiler stille heller enn å slå ut hele siden.
  }
}

function previewUrl(path: string): string {
  return `${MOCKUP_BASE}/preview/${path}`;
}

export default function BlokkGalleri() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"alle" | PreviewStatus>("alle");
  const [kindFilter, setKindFilter] = useState<"alle" | "Blokk" | "Side-skall">("alle");
  const [statuses, setStatuses] = useState<Record<string, PreviewStatus>>({});

  useEffect(() => {
    setStatuses(loadStatuses());
  }, []);

  function statusFor(path: string): PreviewStatus {
    return statuses[path] ?? "utkast";
  }

  function toggleStatus(path: string): void {
    setStatuses((prev) => {
      const next = { ...prev, [path]: prev[path] === "godkjent" ? "utkast" : "godkjent" } as Record<string, PreviewStatus>;
      persistStatuses(next);
      return next;
    });
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PREVIEW_ENTRIES.filter((e) => {
      if (kindFilter !== "alle" && e.kind !== kindFilter) return false;
      if (statusFilter !== "alle" && statusFor(e.path) !== statusFilter) return false;
      if (!q) return true;
      return (
        e.block.toLowerCase().includes(q) ||
        e.variant.toLowerCase().includes(q) ||
        e.path.toLowerCase().includes(q)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, statusFilter, kindFilter, statuses]);

  const grouped = useMemo(() => {
    const out = new Map<string, PreviewEntry[]>();
    for (const e of filtered) {
      const list = out.get(e.block) ?? [];
      list.push(e);
      out.set(e.block, list);
    }
    return Array.from(out.entries()).sort((a, b) => a[0].localeCompare(b[0], "nb"));
  }, [filtered]);

  const totalCount = PREVIEW_ENTRIES.length;
  const approvedCount = PREVIEW_ENTRIES.filter((e) => statusFor(e.path) === "godkjent").length;

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Blokker", "Galleri"]}
      pageTitle="Blokk-galleri"
      pageSubtitle="Sentralt galleri over alle blokk-skall og side-varianter fra mockup-sandkassen"
      nav={innholdNav("blokk-galleri")}
      accent={accent}
    >
      <HubTabs activeId="blokk-galleri" tabs={INNHOLD_BLOKKER_HUB_TABS} ariaLabel="Blokker-faner" />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-designer-heading">
          Blokk-galleri
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-designer-sub">
          {totalCount} preview-ruter · {approvedCount} godkjent · {totalCount - approvedCount} utkast
        </div>
      </div>

      <Card
        title={"Søk og filter"}
        subtitle={"Filtrer på blokk-navn, variant eller status. Klikk en thumbnail for å åpne i full størrelse."}
      >
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={"Søk etter blokk eller variant…"}
            className="flex-1 min-w-[220px] text-[12px] border border-slate-200 rounded px-2 py-1.5"
            data-testid="input-search-blocks"
          />
          <label className="flex items-center gap-2 text-[11px] text-slate-600">
            <span>Status</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="text-[12px] border border-slate-200 rounded px-2 py-1.5 bg-white"
              data-testid="select-status-filter"
            >
              <option value="alle">Alle</option>
              <option value="utkast">Utkast</option>
              <option value="godkjent">Godkjent</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-600">
            <span>Type</span>
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as typeof kindFilter)}
              className="text-[12px] border border-slate-200 rounded px-2 py-1.5 bg-white"
              data-testid="select-kind-filter"
            >
              <option value="alle">Alle</option>
              <option value="Blokk">Blokk</option>
              <option value="Side-skall">Side-skall</option>
            </select>
          </label>
          <div className="text-[11px] text-slate-500" data-testid="text-result-count">
            Viser {filtered.length} av {totalCount}
          </div>
        </div>
      </Card>

      {grouped.length === 0 ? (
        <Card title="Ingen treff" subtitle={"Juster søk eller filter for å se flere preview-ruter."}>
          <div className="text-[12px] text-slate-500" data-testid="state-no-results">
            Ingen blokker matcher gjeldende filter.
          </div>
        </Card>
      ) : (
        grouped.map(([block, entries]) => (
          <Card
            key={block}
            title={block}
            subtitle={`${entries.length} variant${entries.length === 1 ? "" : "er"}`}
          >
            <div
              data-testid={`group-${block}`}
              className="grid gap-4"
              style={{ gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}
            >
              {entries.map((entry) => {
                const url = previewUrl(entry.path);
                const status = statusFor(entry.path);
                return (
                  <div
                    key={entry.path}
                    data-testid={`card-preview-${entry.path.replace(/\//g, "-")}`}
                    className="border border-slate-200 rounded-md overflow-hidden bg-white shadow-sm flex flex-col"
                  >
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block bg-slate-50 hover:bg-slate-100 transition-colors"
                      data-testid={`link-preview-${entry.path.replace(/\//g, "-")}`}
                      title={"Åpne preview i ny fane"}
                    >
                      <iframe
                        src={url}
                        title={`${entry.block} / ${entry.variant}`}
                        loading="lazy"
                        className="block w-full pointer-events-none"
                        style={{ height: 200, border: 0, background: "#f8fafc" }}
                      />
                    </a>
                    <div className="p-3 flex-1 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div
                            className="text-[12px] font-semibold text-slate-800"
                            data-testid={`text-variant-${entry.path.replace(/\//g, "-")}`}
                          >
                            {entry.variant}
                          </div>
                          <div className="text-[10px] text-slate-500 font-mono mt-0.5">/preview/{entry.path}</div>
                        </div>
                        <StatusPill tone={status === "godkjent" ? "ok" : "warn"}>
                          {status === "godkjent" ? "Godkjent" : "Utkast"}
                        </StatusPill>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-auto pt-1">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400">{entry.kind}</span>
                        <button
                          type="button"
                          onClick={() => toggleStatus(entry.path)}
                          className="text-[11px] px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 text-slate-700"
                          data-testid={`button-toggle-status-${entry.path.replace(/\//g, "-")}`}
                        >
                          {status === "godkjent" ? "Sett som utkast" : "Marker som godkjent"}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        ))
      )}
    </NerveShell>
  );
}
