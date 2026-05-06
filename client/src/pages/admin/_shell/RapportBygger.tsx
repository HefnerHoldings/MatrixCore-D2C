import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { NerveShell, AiInsightRow, Card, LineChart, StatusPill, ACCENTS, runStatusPill } from "./_shell";
import { useHubFromQuery, navForHub, type HubName } from "./useHubContext";
import { AdminEmptyState } from "./_states";
import {
  useChannelSplit, useMonthlyRevenue, useOrderStats, formatNok,
  useReportDefinitions, useAutomationRuns, adminModulesApi,
  useReportColumnsManifest,
  type ReportDefinitionRow, type AutomationRunRow, type ReportPreviewResult,
  type ReportColumnsManifestRow, type ReportFilterFieldManifest,
  useGa4ByChannel,
} from "@/hooks/useAdminApi";

const HUB_ACCENT: Record<HubName, keyof typeof ACCENTS> = {
  matrixcore: "cyan", nettbutikk: "blue", innhold: "violet", marked: "pink", koblinger: "emerald",
};
const HUB_CRUMB: Record<HubName, string> = {
  matrixcore: "MatrixCore", nettbutikk: "Nettbutikk", innhold: "Innhold & SEO", marked: "Marked & vekst", koblinger: "Koblinger",
};

// Task #677 — Kart fra dataSource → label brukt i Felt-bibliotek-card-en og
// for å speile valgene i drawer-en. Holdes synkronisert med
// `<select data-testid="select-report-datasource">` i drawer-en.
const DATA_SOURCE_LABELS: Record<string, string> = {
  orders: "Ordre",
  products: "Produkter",
  customers: "Kunder",
  campaigns: "Kampanjer",
  articles: "Artikler",
  seo: "SEO",
  ai_pulse: "AI-pulse",
};

// Task #1021 — MIME-type for HTML5 drag-and-drop payload. Bruker en custom
// type slik at vi kan ignorere drops fra utsiden (f.eks. tekst dratt fra
// nettleseren). Payload er JSON-stringified `{ dataSource, column }`.
const FIELD_DRAG_MIME = "application/x-rapport-felt";
type PendingFieldDrop = { dataSource: string; column: string };

function parseFieldDrop(e: React.DragEvent): PendingFieldDrop | null {
  const raw = e.dataTransfer.getData(FIELD_DRAG_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PendingFieldDrop>;
    if (typeof parsed.dataSource === "string" && typeof parsed.column === "string") {
      return { dataSource: parsed.dataSource, column: parsed.column };
    }
  } catch {
    // ignorer
  }
  return null;
}

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

const FORMAT_TONE: Record<string, "info" | "ok" | "neutral" | "warn"> = { pdf: "info", html: "ok", csv: "neutral" };

// Task #653 — leser eksisterende `filters.columns` (kan være null/missing
// på gamle rader) og returnerer kun strenger. Brukes for å forhåndsutfylle
// drawer-en når admin redigerer en rapport.
function readColumnsFromFilters(filters: unknown): string[] {
  if (!filters || typeof filters !== "object") return [];
  const c = (filters as Record<string, unknown>).columns;
  if (!Array.isArray(c)) return [];
  return c.filter((v): v is string => typeof v === "string");
}

// Task #682 — leser eksisterende filter-verdier (alle nøkler unntatt
// `columns`) fra et lagret `filters`-jsonb. Brukes til å forhåndsutfylle
// rad-editoren når admin redigerer en eksisterende rapport. Verdier
// beholdes som typede primitives — string for string/date, number for
// number, string[] for enum-multi-select. Andre former (objekter, null
// osv.) hoppes over.
type FilterRowValue = string | number | string[];
function readFilterValuesFromFilters(filters: unknown): Record<string, FilterRowValue> {
  if (!filters || typeof filters !== "object") return {};
  const out: Record<string, FilterRowValue> = {};
  for (const [k, v] of Object.entries(filters as Record<string, unknown>)) {
    if (k === "columns") continue;
    if (typeof v === "string" || typeof v === "number") out[k] = v;
    else if (Array.isArray(v)) {
      const arr = v.filter((s): s is string => typeof s === "string");
      if (arr.length > 0) out[k] = arr;
    }
  }
  return out;
}

// Task #672 — leser eksisterende numerisk-terskel-filter fra
// `filters[key]` (forventet form `{ min?, max? }`) og returnerer
// streng-input-verdier som passer i <input type="number">-felter.
// Tom streng = "ikke satt", slik at vi ikke pusher placeholder-tall
// videre når admin lar feltet stå tomt.
function readNumericFilterFromFilters(filters: unknown, key: string): { min: string; max: string } {
  const empty = { min: "", max: "" };
  if (!filters || typeof filters !== "object") return empty;
  const v = (filters as Record<string, unknown>)[key];
  if (!v || typeof v !== "object" || Array.isArray(v)) return empty;
  const obj = v as Record<string, unknown>;
  const fmt = (x: unknown): string => {
    if (typeof x === "number" && Number.isFinite(x)) return String(x);
    if (typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x))) return x;
    return "";
  };
  return { min: fmt(obj.min), max: fmt(obj.max) };
}

export function ReportDefinitionDrawer({ open, onClose, onSaved, editing, accentBg, seed, pendingDrop, onConsumePendingDrop }: {
  open: boolean; onClose: () => void; onSaved: () => void; editing: ReportDefinitionRow | null; accentBg: string;
  // Task #677 — Når admin klikker et felt i Felt-bibliotek-card-en åpner vi
  // drawer-en med en seed: hvilken dataSource som var aktiv i biblioteket og
  // hvilke kolonner som allerede skal være avkrysset.
  seed?: { dataSource: string; columns: string[] } | null;
  // Task #1021 — drop fra felt-biblioteket inn i kanvas/drawer.
  pendingDrop: PendingFieldDrop | null;
  onConsumePendingDrop: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [dataSource, setDataSource] = useState(editing?.dataSource ?? seed?.dataSource ?? "orders");
  const [visualization, setVisualization] = useState(editing?.visualization ?? "line");
  const [schedule, setSchedule] = useState(editing?.schedule ?? "weekly");
  const [recipients, setRecipients] = useState((editing?.recipients ?? []).join(", "));
  const [format, setFormat] = useState(editing?.format ?? "pdf");
  // Task #653 — kolonne-valg pr. dataSource. Map dataSource → kolonneliste,
  // slik at valg ikke tapes når admin bytter datakilde og bytter tilbake.
  const [columnsByDs, setColumnsByDs] = useState<Record<string, string[]>>(() => {
    if (editing) return { [editing.dataSource]: readColumnsFromFilters(editing.filters) };
    if (seed) return { [seed.dataSource]: [...seed.columns] };
    return {};
  });
  // Task #682 — strukturert filter-editor pr. dataSource. Hver datakilde
  // har sin egen ordnet liste av aktive rader (rekkefølgen styrer hvor
  // raden vises i drawer-en) og en map med rad-verdier. Holdes per
  // dataSource slik at bytte av datakilde ikke skraper valg.
  const [filterRowKeysByDs, setFilterRowKeysByDs] = useState<Record<string, string[]>>(() => {
    if (!editing) return {};
    const vals = readFilterValuesFromFilters(editing.filters);
    const keys = Object.keys(vals);
    return keys.length > 0 ? { [editing.dataSource]: keys } : {};
  });
  const [filterValuesByDs, setFilterValuesByDs] = useState<Record<string, Record<string, FilterRowValue>>>(() => {
    if (!editing) return {};
    const vals = readFilterValuesFromFilters(editing.filters);
    return Object.keys(vals).length > 0 ? { [editing.dataSource]: vals } : {};
  });
  // Task #672 — numerisk-terskel-valg pr. dataSource pr. nøkkel
  // ({ seo: { seoScore: { min: "70", max: "" } } }). Holdes som
  // strenger i state slik at <input type="number"> kan tømmes uten å
  // tvinge inn en placeholder-verdi. Forhåndslaster de SEO-nøklene som
  // pr. Task #672 har terskel-filter; nye nøkler dukker opp naturlig
  // når manifestet utvides og brukeren skriver inn en verdi.
  const [numericFiltersByDs, setNumericFiltersByDs] = useState<Record<string, Record<string, { min: string; max: string }>>>(() => {
    if (!editing) return {};
    const inner: Record<string, { min: string; max: string }> = {};
    for (const k of ["seoScore", "readabilityScore", "llmScore"]) {
      const v = readNumericFilterFromFilters(editing.filters, k);
      if (v.min !== "" || v.max !== "") inner[k] = v;
    }
    return Object.keys(inner).length > 0 ? { [editing.dataSource]: inner } : {};
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Task #655 — Forhåndsvis output før admin lagrer eller venter på
  // utsending. Vi kaller POST /api/admin/report-definitions/preview
  // og viser resultatet inline.
  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<ReportPreviewResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const manifestQ = useReportColumnsManifest();
  const manifestRow: ReportColumnsManifestRow | undefined = useMemo(
    () => manifestQ.data?.rows.find((r) => r.dataSource === dataSource),
    [manifestQ.data, dataSource],
  );
  const selectedColumns = columnsByDs[dataSource] ?? [];
  const toggleColumn = (col: string) => {
    setColumnsByDs((prev) => {
      const cur = prev[dataSource] ?? [];
      const next = cur.includes(col) ? cur.filter((c) => c !== col) : [...cur, col];
      return { ...prev, [dataSource]: next };
    });
  };
  const clearColumns = () => setColumnsByDs((prev) => ({ ...prev, [dataSource]: [] }));
  const selectAllColumns = () => {
    if (!manifestRow) return;
    setColumnsByDs((prev) => ({ ...prev, [dataSource]: [...manifestRow.columns] }));
  };
  // Task #675 — flytt valgt kolonne opp/ned i `selectedColumns`-lista.
  // Rekkefølgen i denne lista er rekkefølgen runneren bruker i CSV-header
  // og HTML/PDF-tabellene (se `resolveColumns` som filtrerer requested
  // og bevarer rekkefølgen). Brukes av Rekkefølge-listen i drawer-en.
  const moveColumn = (col: string, dir: -1 | 1) => {
    setColumnsByDs((prev) => {
      const cur = prev[dataSource] ?? [];
      const idx = cur.indexOf(col);
      if (idx < 0) return prev;
      const target = idx + dir;
      if (target < 0 || target >= cur.length) return prev;
      const next = cur.slice();
      [next[idx], next[target]] = [next[target], next[idx]];
      return { ...prev, [dataSource]: next };
    });
  };

  // Task #682 — Helpers for den strukturerte filter-editoren. Hver rad
  // har en `key` (valgt felt) og en typed `value`. Validering skjer per
  // type (number må være endelig tall, date må parse, enum må ha minst
  // én valgt verdi, string må ikke være tom).
  const filterFieldList: ReportFilterFieldManifest[] = manifestRow?.filterFields ?? [];
  const filterFieldsByKey = useMemo(() => {
    const map: Record<string, ReportFilterFieldManifest> = {};
    for (const ff of filterFieldList) map[ff.key] = ff;
    return map;
  }, [filterFieldList]);
  const activeRowKeys = filterRowKeysByDs[dataSource] ?? [];
  const valuesForDs = filterValuesByDs[dataSource] ?? {};

  const initialValueForType = (t: ReportFilterFieldManifest["type"]): FilterRowValue =>
    t === "enum" ? [] : "";

  const addFilterRow = () => {
    // Plukk første felt som ikke allerede er en aktiv rad.
    const candidate = filterFieldList.find((ff) => !activeRowKeys.includes(ff.key));
    if (!candidate) return;
    setFilterRowKeysByDs((prev) => ({
      ...prev,
      [dataSource]: [...(prev[dataSource] ?? []), candidate.key],
    }));
    setFilterValuesByDs((prev) => {
      const dsBucket = { ...(prev[dataSource] ?? {}) };
      if (!(candidate.key in dsBucket)) dsBucket[candidate.key] = initialValueForType(candidate.type);
      return { ...prev, [dataSource]: dsBucket };
    });
  };

  const removeFilterRow = (key: string) => {
    setFilterRowKeysByDs((prev) => ({
      ...prev,
      [dataSource]: (prev[dataSource] ?? []).filter((k) => k !== key),
    }));
    setFilterValuesByDs((prev) => {
      const dsBucket = { ...(prev[dataSource] ?? {}) };
      delete dsBucket[key];
      return { ...prev, [dataSource]: dsBucket };
    });
  };

  // Task #672 — numerisk-terskel-helpers. Verdiene holdes som strenger
  // (slik <input type="number"> bruker dem). Tom streng = "ikke satt".
  const numericValue = (key: string): { min: string; max: string } =>
    numericFiltersByDs[dataSource]?.[key] ?? { min: "", max: "" };
  const setNumericBound = (key: string, side: "min" | "max", value: string) => {
    setNumericFiltersByDs((prev) => {
      const dsBucket = { ...(prev[dataSource] ?? {}) };
      const cur = dsBucket[key] ?? { min: "", max: "" };
      const next = { ...cur, [side]: value };
      if (next.min === "" && next.max === "") delete dsBucket[key];
      else dsBucket[key] = next;
      return { ...prev, [dataSource]: dsBucket };
    });
  };
  const clearNumericFilter = (key: string) => {
    setNumericFiltersByDs((prev) => {
      const dsBucket = { ...(prev[dataSource] ?? {}) };
      delete dsBucket[key];
      return { ...prev, [dataSource]: dsBucket };
    });
  };

  const changeFilterRowKey = (oldKey: string, newKey: string) => {
    if (oldKey === newKey) return;
    const newDef = filterFieldsByKey[newKey];
    if (!newDef) return;
    setFilterRowKeysByDs((prev) => ({
      ...prev,
      [dataSource]: (prev[dataSource] ?? []).map((k) => (k === oldKey ? newKey : k)),
    }));
    setFilterValuesByDs((prev) => {
      const dsBucket = { ...(prev[dataSource] ?? {}) };
      delete dsBucket[oldKey];
      dsBucket[newKey] = initialValueForType(newDef.type);
      return { ...prev, [dataSource]: dsBucket };
    });
  };

  // Task #682 — Bygg den endelige `filters`-jsonb fra drawer-state.
  // Bevarer ukjente nøkler i `editing.filters` (forward-compat) og
  // overstyrer kun nøkler manifestet kjenner til. Numerisk-terskel-
  // filtre (Task #672) skrives som `{ min, max }`-objekter etterpå.
  const setFilterRowValue = (key: string, value: FilterRowValue) => {
    setFilterValuesByDs((prev) => {
      const dsBucket = { ...(prev[dataSource] ?? {}) };
      dsBucket[key] = value;
      return { ...prev, [dataSource]: dsBucket };
    });
  };

  const toggleEnumRowValue = (key: string, value: string) => {
    const cur = valuesForDs[key];
    const arr = Array.isArray(cur) ? cur : [];
    const next = arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
    setFilterRowValue(key, next);
  };

  // Task #682 — Validerer hver aktive rad og returnerer evt. feil-tekst
  // som UI-en viser inline. Tomme verdier behandles som "fjern raden"
  // og blir ikke en feil — de ekskluderes bare fra det lagrede
  // `filters`-objektet.
  const filterRowError = (key: string): string | null => {
    const def = filterFieldsByKey[key];
    if (!def) return null; // ukjent key (datakilde byttet) — vi viser advarsel separat
    const v = valuesForDs[key];
    if (v === undefined || v === null) return null;
    if (def.type === "enum") return null; // tom = ikke filter
    if (def.type === "number") {
      if (typeof v !== "string" && typeof v !== "number") return "Ugyldig tall";
      const s = String(v).trim();
      if (s.length === 0) return null;
      if (!Number.isFinite(Number(s))) return "Må være et tall";
      return null;
    }
    if (def.type === "date") {
      if (typeof v !== "string") return "Ugyldig dato";
      if (v.trim().length === 0) return null;
      if (Number.isNaN(Date.parse(v))) return "Må være en gyldig dato";
      return null;
    }
    // string: alltid gyldig (tom = ikke filter)
    return null;
  };
  const hasAnyFilterError = (): boolean =>
    activeRowKeys.some((k) => filterRowError(k) !== null);
  const duplicateRowKey = (() => {
    const seen = new Set<string>();
    for (const k of activeRowKeys) { if (seen.has(k)) return k; seen.add(k); }
    return null;
  })();

  // Task #673/#682 — Bygg den endelige `filters`-jsonb fra drawer-state.
  // Brukes både på lagre-stien og på preview-stien slik at admin ser
  // nøyaktig de radene rapporten vil sende. Bevarer ukjente nøkler i
  // `editing.filters` (forward-compat) og overstyrer kun nøkler
  // manifestet kjenner til. Numerisk-terskel-filtre (Task #672) skrives
  // som `{ min, max }`-objekter etterpå.
  const buildFiltersForSubmit = (): Record<string, unknown> => {
    const base = (editing?.filters && typeof editing.filters === "object")
      ? { ...(editing.filters as Record<string, unknown>) }
      : {};
    if (selectedColumns.length > 0) base.columns = selectedColumns;
    else delete base.columns;
    // Fjern alle filter-felter fra base (de overskrives basert på
    // den aktive rad-listen — tomme/ugyldige verdier dropper helt).
    for (const ff of filterFieldList) delete base[ff.key];
    for (const key of activeRowKeys) {
      const def = filterFieldsByKey[key];
      if (!def) continue;
      const v = valuesForDs[key];
      if (def.type === "enum") {
        if (Array.isArray(v) && v.length > 0) base[key] = v;
        continue;
      }
      if (def.type === "number") {
        const s = String(v ?? "").trim();
        if (s.length === 0) continue;
        const n = Number(s);
        if (!Number.isFinite(n)) continue;
        base[key] = n;
        continue;
      }
      if (def.type === "date") {
        const s = String(v ?? "").trim();
        if (s.length === 0) continue;
        if (Number.isNaN(Date.parse(s))) continue;
        base[key] = s;
        continue;
      }
      // string
      const s = String(v ?? "").trim();
      if (s.length > 0) base[key] = s;
    }
    // Task #672 — numerisk-terskel-filtre: skriv `{ min, max }`-objekt
    // pr. nøkkel når minst én side er satt. Tom streng på en side
    // utelates fra objektet (runneren tolker manglende side som "ingen
    // grense"), og tomme nøkler fjernes helt slik at runneren ikke
    // legger inn unødvendige WHERE-betingelser.
    if (manifestRow?.numericFilters) {
      const dsBucket = numericFiltersByDs[dataSource] ?? {};
      for (const nf of manifestRow.numericFilters) {
        const cur = dsBucket[nf.key];
        const out: Record<string, number> = {};
        if (cur?.min !== undefined && cur.min !== "" && Number.isFinite(Number(cur.min))) {
          out.min = Number(cur.min);
        }
        if (cur?.max !== undefined && cur.max !== "" && Number.isFinite(Number(cur.max))) {
          out.max = Number(cur.max);
        }
        if (Object.keys(out).length > 0) base[nf.key] = out;
        else delete base[nf.key];
      }
    }
    return base;
  };

  // Task #1021 — applyFieldDrop: legg en sluppen kolonne inn i `columnsByDs`
  // for valgt dataSource. Hvis admin slipper et felt fra en annen datakilde
  // bytter vi automatisk dataSource (og sletter fra den gamle bucket-en
  // pleier vi IKKE — bytter ikke betyr nullstille tidligere valg).
  const applyFieldDrop = (drop: PendingFieldDrop) => {
    if (drop.dataSource !== dataSource) setDataSource(drop.dataSource);
    setColumnsByDs((prev) => {
      const cur = prev[drop.dataSource] ?? [];
      if (cur.includes(drop.column)) return prev;
      return { ...prev, [drop.dataSource]: [...cur, drop.column] };
    });
  };

  // Task #1021 — konsumer pendingDrop fra parent. Brukes når admin slipper
  // feltet på kanvas-en (utenfor drawer-en); parent åpner drawer + setter
  // pendingDrop, og denne effekten flytter dropen inn i drawer-state.
  const lastConsumedRef = useRef<PendingFieldDrop | null>(null);
  useEffect(() => {
    if (!open || !pendingDrop) return;
    if (lastConsumedRef.current === pendingDrop) return;
    lastConsumedRef.current = pendingDrop;
    applyFieldDrop(pendingDrop);
    onConsumePendingDrop();
    // applyFieldDrop er stabil pr. render og bruker setState-funksjoner —
    // vi vil bare reagere på pendingDrop/open-endringer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingDrop, open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" data-testid="overlay-report-drawer">
      <div className="flex-1 bg-black/40" onClick={onClose} />
      <div className="w-[460px] bg-white shadow-2xl p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">{editing ? "Rediger rapport" : "Ny planlagt rapport"}</h2>
          <button onClick={onClose} className="text-slate-500" data-testid="btn-close-report-drawer">✕</button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Navn</label>
            <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-report-name" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Datakilde</label>
              <select value={dataSource} onChange={(e) => setDataSource(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-report-datasource">
                <option value="orders">Ordre</option><option value="products">Produkter</option>
                <option value="customers">Kunder</option><option value="campaigns">Kampanjer</option><option value="articles">Artikler</option>
                <option value="seo">SEO</option><option value="ai_pulse">AI-pulse</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Visualisering</label>
              <select value={visualization} onChange={(e) => setVisualization(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-report-viz">
                <option value="line">Linje</option><option value="bars">Stolper</option><option value="table">Tabell</option><option value="donut">Donut</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Tidsplan</label>
              <select value={schedule} onChange={(e) => setSchedule(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-report-schedule">
                <option value="daily">Daglig</option><option value="weekly">Ukentlig</option>
                <option value="monthly">Månedlig</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Format</label>
              <select value={format} onChange={(e) => setFormat(e.target.value)} className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2 bg-white" data-testid="select-report-format">
                <option value="pdf">PDF</option><option value="html">HTML</option><option value="csv">CSV</option>
              </select>
            </div>
          </div>
          <div>
            <label className="text-[11px] tracking-wider uppercase text-slate-500">Mottakere (komma-separert)</label>
            <input value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="navn@firma.no, ekstra@firma.no" className="mt-1 w-full text-sm border border-slate-200 rounded-md px-3 py-2" data-testid="input-report-recipients" />
          </div>

          {/* Task #653 — kolonne-velger pr. dataSource. Tomt valg = bruk
              datasettets default-kolonner (slik runneren håndterer det). */}
          <div>
            <div className="flex items-center justify-between">
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Kolonner i rapporten</label>
              {manifestRow && (
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={selectAllColumns}
                    className="text-slate-600 hover:underline"
                    data-testid="btn-columns-select-all"
                  >Velg alle</button>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={clearColumns}
                    className="text-slate-600 hover:underline"
                    data-testid="btn-columns-clear"
                  >Bruk default</button>
                </div>
              )}
            </div>
            {manifestQ.isLoading && (
              <div className="mt-1 text-[12px] text-slate-500" data-testid="state-columns-loading">Henter kolonner…</div>
            )}
            {manifestQ.isError && (
              <div className="mt-1 text-[12px] text-rose-600" data-testid="state-columns-error">
                Kunne ikke hente kolonneliste: {(manifestQ.error as Error).message}
              </div>
            )}
            {manifestRow && (
              <>
                <div
                  className="mt-2 max-h-56 overflow-y-auto border border-slate-200 rounded-md p-2 grid grid-cols-2 gap-1"
                  data-testid="list-columns"
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes(FIELD_DRAG_MIME)) {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "copy";
                    }
                  }}
                  onDrop={(e) => {
                    const drop = parseFieldDrop(e);
                    if (drop) { e.preventDefault(); applyFieldDrop(drop); }
                  }}
                >
                  {manifestRow.columns.map((col) => {
                    const checked = selectedColumns.includes(col);
                    const isDefault = manifestRow.defaultColumns.includes(col);
                    return (
                      <label
                        key={col}
                        className="flex items-center gap-2 text-[12px] text-slate-700 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer"
                        data-testid={`label-column-${col}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleColumn(col)}
                          className="h-3.5 w-3.5"
                          data-testid={`checkbox-column-${col}`}
                        />
                        <span className="flex-1 truncate font-mono">{col}</span>
                        {isDefault && (
                          <span className="text-[9px] tracking-wider px-1 py-0.5 rounded bg-slate-100 text-slate-500">DEF</span>
                        )}
                      </label>
                    );
                  })}
                </div>
                <div className="mt-1 text-[11px] text-slate-500" data-testid="text-columns-summary">
                  {selectedColumns.length === 0
                    ? `Ingen valg — bruker default (${manifestRow.defaultColumns.join(", ")})`
                    : `${selectedColumns.length} kolonner valgt`}
                </div>
                {/* Task #675 — rekkefølge-liste. Drawer-en viser kolonnene i
                    den faktiske rekkefølgen som havner i CSV-header og
                    HTML/PDF-tabellene, og admin kan flytte hver kolonne
                    opp/ned. `resolveColumns` bevarer rekkefølgen fra
                    `filters.columns`. */}
                {selectedColumns.length > 0 && (
                  <div className="mt-3" data-testid="section-column-order">
                    <div className="text-[11px] tracking-wider uppercase text-slate-500 mb-1">
                      Rekkefølge i rapporten
                    </div>
                    <ol className="border border-slate-200 rounded-md divide-y divide-slate-100" data-testid="list-column-order">
                      {selectedColumns.map((col, idx) => (
                        <li
                          key={col}
                          className="flex items-center gap-2 px-2 py-1.5 text-[12px]"
                          data-testid={`row-column-order-${col}`}
                        >
                          <span className="font-mono text-slate-400 w-5 text-right">{idx + 1}.</span>
                          <span className="flex-1 truncate font-mono text-slate-700">{col}</span>
                          <button
                            type="button"
                            onClick={() => moveColumn(col, -1)}
                            disabled={idx === 0}
                            className="text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed px-1"
                            aria-label={`Flytt ${col} opp`}
                            data-testid={`btn-column-up-${col}`}
                          >▲</button>
                          <button
                            type="button"
                            onClick={() => moveColumn(col, 1)}
                            disabled={idx === selectedColumns.length - 1}
                            className="text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed px-1"
                            aria-label={`Flytt ${col} ned`}
                            data-testid={`btn-column-down-${col}`}
                          >▼</button>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Task #682 — Strukturert filter-editor. Erstatter det tidligere
              JSON-tekstfeltet og den lokale enum-multiselecten. Hver rad
              er én filter-betingelse: key-dropdown (felter manifestet
              eksponerer for valgt dataSource) + typed value-input (string
              text, number, date, eller enum multi-select chips) + slett. */}
          <div data-testid="section-filter-editor">
            <div className="flex items-center justify-between">
              <label className="text-[11px] tracking-wider uppercase text-slate-500">Filtre</label>
              <button
                type="button"
                onClick={addFilterRow}
                disabled={filterFieldList.length === 0 || activeRowKeys.length >= filterFieldList.length}
                className="text-[11px] border border-slate-300 rounded px-2 py-0.5 hover:bg-slate-50 disabled:opacity-40"
                data-testid="btn-add-filter-row"
              >+ Legg til filter</button>
            </div>
            {filterFieldList.length === 0 && (
              <div className="mt-1 text-[11px] text-slate-500" data-testid="text-filter-no-fields">
                Ingen filter-felter er tilgjengelige for denne datakilden.
              </div>
            )}
            {filterFieldList.length > 0 && activeRowKeys.length === 0 && (
              <div className="mt-1 text-[11px] text-slate-500" data-testid="text-filter-empty">
                Ingen filtre — bruk «+ Legg til filter» for å begrense radene.
              </div>
            )}
            <div className="mt-2 space-y-2" data-testid="list-filter-rows">
              {activeRowKeys.map((key, idx) => {
                const def = filterFieldsByKey[key];
                const value = valuesForDs[key];
                const errMsg = filterRowError(key);
                // Bygg key-dropdown-alternativer: alltid ta med rad-nøkkelen
                // sjøl om den ikke matcher manifestet (datakilde byttet),
                // og ekskluder andre nøkler som allerede har en aktiv rad.
                const otherActive = new Set(activeRowKeys.filter((k) => k !== key));
                const options = filterFieldList.filter((ff) => !otherActive.has(ff.key));
                const optionContainsKey = options.some((o) => o.key === key);
                return (
                  <div
                    key={`${key}-${idx}`}
                    className="border border-slate-200 rounded-md p-2 bg-slate-50/40 space-y-1"
                    data-testid={`row-filter-${idx}`}
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={key}
                        onChange={(e) => changeFilterRowKey(key, e.target.value)}
                        className="text-[12px] border border-slate-200 rounded px-2 py-1 bg-white flex-1 min-w-0"
                        data-testid={`select-filter-key-${idx}`}
                      >
                        {!optionContainsKey && (
                          <option value={key} disabled>{key} (ukjent)</option>
                        )}
                        {options.map((o) => (
                          <option key={o.key} value={o.key}>{o.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => removeFilterRow(key)}
                        className="text-[11px] text-rose-600 border border-rose-200 rounded px-2 py-1 hover:bg-rose-50"
                        data-testid={`btn-filter-remove-${idx}`}
                      >Fjern</button>
                    </div>
                    {def && def.type === "string" && (
                      <input
                        type="text"
                        value={typeof value === "string" ? value : ""}
                        onChange={(e) => setFilterRowValue(key, e.target.value)}
                        placeholder={def.op === "contains" ? "Inneholder…" : "Eksakt verdi…"}
                        className="w-full text-[12px] border border-slate-200 rounded px-2 py-1"
                        data-testid={`input-filter-value-${idx}`}
                      />
                    )}
                    {def && def.type === "number" && (
                      <input
                        type="number"
                        value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
                        onChange={(e) => setFilterRowValue(key, e.target.value)}
                        placeholder="Tall…"
                        className="w-full text-[12px] border border-slate-200 rounded px-2 py-1 font-mono"
                        data-testid={`input-filter-value-${idx}`}
                      />
                    )}
                    {def && def.type === "date" && (
                      <input
                        type="date"
                        value={typeof value === "string" ? value.slice(0, 10) : ""}
                        onChange={(e) => setFilterRowValue(key, e.target.value)}
                        className="w-full text-[12px] border border-slate-200 rounded px-2 py-1 font-mono"
                        data-testid={`input-filter-value-${idx}`}
                      />
                    )}
                    {def && def.type === "enum" && def.allowed && (
                      <div className="flex flex-wrap gap-1.5" data-testid={`list-filter-enum-${idx}`}>
                        {def.allowed.map((opt) => {
                          const arr = Array.isArray(value) ? value : [];
                          const checked = arr.includes(opt);
                          return (
                            <label
                              key={opt}
                              className={`text-[11px] font-mono px-2 py-1 rounded border cursor-pointer ${
                                checked
                                  ? "bg-slate-900 text-white border-slate-900"
                                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                              }`}
                              data-testid={`label-filter-enum-${idx}-${opt}`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleEnumRowValue(key, opt)}
                                className="hidden"
                                data-testid={`checkbox-filter-enum-${idx}-${opt}`}
                              />
                              {opt}
                            </label>
                          );
                        })}
                      </div>
                    )}
                    {!def && (
                      <div className="text-[11px] text-amber-700" data-testid={`text-filter-unknown-${idx}`}>
                        «{key}» er ikke et gyldig filter for denne datakilden — fjern eller bytt nøkkel.
                      </div>
                    )}
                    {errMsg && (
                      <div className="text-[11px] text-rose-600" data-testid={`text-filter-error-${idx}`}>{errMsg}</div>
                    )}
                  </div>
                );
              })}
            </div>
            {duplicateRowKey && (
              <div className="mt-1 text-[11px] text-rose-600" data-testid="text-filter-duplicate">
                Dupliserte filter-nøkler oppdaget («{duplicateRowKey}») — endre eller fjern raden.
              </div>
            )}
          </div>

          {/* Task #672 — numerisk-terskel-velgere (seoScore/llmScore osv.).
              En seksjon pr. nøkkel manifestet eksponerer for valgt
              dataSource. Tomt min/max = ingen grense på den siden av
              spennet (runneren utelater WHERE-betingelsen). */}
          {manifestRow?.numericFilters?.map((nf) => {
            const cur = numericValue(nf.key);
            const placeholderMin = nf.min !== null ? String(nf.min) : "min";
            const placeholderMax = nf.max !== null ? String(nf.max) : "max";
            const isSet = cur.min !== "" || cur.max !== "";
            return (
              <div key={nf.key} data-testid={`section-numeric-filter-${nf.key}`}>
                <div className="flex items-center justify-between">
                  <label className="text-[11px] tracking-wider uppercase text-slate-500">{nf.label}</label>
                  <button
                    type="button"
                    onClick={() => clearNumericFilter(nf.key)}
                    className="text-[11px] text-slate-600 hover:underline"
                    data-testid={`btn-numeric-filter-clear-${nf.key}`}
                  >Vis alle</button>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    value={cur.min}
                    onChange={(e) => setNumericBound(nf.key, "min", e.target.value)}
                    placeholder={placeholderMin}
                    className="w-24 text-sm border border-slate-200 rounded-md px-2 py-1.5"
                    data-testid={`input-numeric-filter-${nf.key}-min`}
                  />
                  <span className="text-[12px] text-slate-400">til</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    value={cur.max}
                    onChange={(e) => setNumericBound(nf.key, "max", e.target.value)}
                    placeholder={placeholderMax}
                    className="w-24 text-sm border border-slate-200 rounded-md px-2 py-1.5"
                    data-testid={`input-numeric-filter-${nf.key}-max`}
                  />
                  {nf.min !== null && nf.max !== null && (
                    <span className="text-[11px] text-slate-400 font-mono">({nf.min}–{nf.max})</span>
                  )}
                </div>
                <div className="mt-1 text-[11px] text-slate-500" data-testid={`text-numeric-filter-summary-${nf.key}`}>
                  {!isSet
                    ? `Ingen terskel — viser alle ${nf.label.toLowerCase()}-verdier`
                    : `Filter: ${cur.min !== "" ? `≥ ${cur.min}` : "uten min"} ${cur.max !== "" ? `og ≤ ${cur.max}` : "og uten max"}`}
                </div>
              </div>
            );
          })}

          {error && <div className="text-[12px] text-rose-600">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">Avbryt</button>
            {/* Task #655 — Forhåndsvis output før lagring/utsending. */}
            <button
              disabled={previewing || saving || hasAnyFilterError() || duplicateRowKey !== null}
              onClick={async () => {
                setPreviewing(true); setPreviewError(null);
                try {
                  // Task #673 + #682 — bruk de aktuelle drawer-valgene
                  // (kolonner + strukturerte filtre) i preview-en. Slik ser
                  // admin nøyaktig de radene den planlagte rapporten ville
                  // sendt.
                  const result = await adminModulesApi.previewReportDefinition({
                    dataSource,
                    filters: buildFiltersForSubmit(),
                    format,
                    name: name.trim() || undefined,
                    limit: 10,
                  });
                  setPreview(result);
                } catch (e) {
                  setPreview(null);
                  setPreviewError(e instanceof Error ? e.message : String(e));
                } finally {
                  setPreviewing(false);
                }
              }}
              className="text-sm border border-slate-300 rounded-md px-3 py-1.5 disabled:opacity-50"
              data-testid="btn-preview-report"
            >{previewing ? "Henter…" : "Forhåndsvis"}</button>
            <button
              disabled={!name.trim() || saving || hasAnyFilterError() || duplicateRowKey !== null}
              onClick={async () => {
                setSaving(true); setError(null);
                try {
                  // Task #682 — bygg `filters` ved å bevare evt. ukjente
                  // felter, overstyre `columns` basert på admin-valget, og
                  // skrive de typede filter-feltene fra rad-editoren. Tomme
                  // / ugyldige rader dropper helt slik at runneren ser
                  // "ikke valgt" og inkluderer alle rader for det feltet.
                  const baseFilters = buildFiltersForSubmit();
                  const body = {
                    name: name.trim(), dataSource, visualization, schedule, format,
                    recipients: recipients.split(",").map((r) => r.trim()).filter(Boolean),
                    filters: baseFilters,
                  };
                  if (editing) await adminModulesApi.updateReportDefinition(editing.id, body);
                  else await adminModulesApi.createReportDefinition(body);
                  onSaved(); onClose();
                } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setSaving(false); }
              }}
              className={`text-sm ${accentBg} text-white rounded-md px-3 py-1.5 disabled:opacity-50`}
              data-testid="btn-save-report"
            >{saving ? "Lagrer…" : editing ? "Lagre" : "Opprett"}</button>
          </div>
          {(previewError || preview) && (
            <div className="border-t pt-4 mt-2">
              <div className="text-[11px] tracking-wider uppercase text-slate-500 mb-2">Forhåndsvisning (sample)</div>
              {previewError && (
                <div className="text-[12px] text-rose-600 bg-rose-50 border border-rose-200 rounded px-3 py-2" data-testid="text-preview-error">
                  {previewError}
                </div>
              )}
              {preview && <ReportPreviewView preview={preview} />}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Task #655 — Render preview-resultatet inline. CSV vises som monospaced
// tabell, HTML rendres direkte (server-side escapet), PDF tilbys som
// nedlastbar lenke + "åpne i ny fane" siden iframe-rendering varierer
// mellom nettlesere.
// Task #676 — Vi rendrer ALLTID en strukturert tabell med headere som
// matcher den valgte kolonnelista (`preview.columns`) over de
// format-spesifikke representasjonene. Slik ser admin øyeblikkelig
// hvordan dataSource + kolonner + datospenn ser ut, uavhengig av om
// utsendings-formatet er CSV, HTML eller PDF.
function formatCellValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function ReportPreviewView({ preview }: { preview: ReportPreviewResult }) {
  return (
    <div className="space-y-2" data-testid="container-preview-result">
      <div className="text-[11px] text-slate-500 flex items-center justify-between">
        <span data-testid="text-preview-summary">{preview.summary}</span>
        <span className="font-mono text-slate-400">{preview.sampleSize} rader · {preview.format.toUpperCase()}</span>
      </div>
      {/* Task #676 — strukturert tabell-forhåndsvisning. Headere kommer
          direkte fra `preview.columns` (samme liste runneren bruker når
          den faktisk sender ut rapporten), så admin ser at kolonne-valget
          deres faktisk treffer. Tom rad-liste håndteres eksplisitt for å
          unngå en blank tabell uten forklaring. */}
      {preview.rows.length === 0 ? (
        <div
          className="text-[12px] text-slate-500 bg-slate-50 border border-slate-200 rounded px-3 py-2"
          data-testid="text-preview-empty"
        >
          Ingen rader matcher de valgte filtrene i forhåndsvisningens datospenn.
        </div>
      ) : (
        <div className="border border-slate-200 rounded overflow-x-auto max-h-72" data-testid="container-preview-table">
          <table className="w-full text-[11px]">
            <thead className="bg-slate-50 text-slate-600 sticky top-0">
              <tr>
                {preview.columns.map((c) => (
                  <th
                    key={c}
                    className="text-left font-mono font-medium px-2 py-1.5 border-b border-slate-200 whitespace-nowrap"
                    data-testid={`th-preview-${c}`}
                  >{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.rows.map((row, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-0" data-testid={`row-preview-${i}`}>
                  {preview.columns.map((c) => (
                    <td
                      key={c}
                      className="px-2 py-1.5 text-slate-700 align-top whitespace-nowrap max-w-[200px] truncate"
                      title={formatCellValue(row[c])}
                      data-testid={`cell-preview-${i}-${c}`}
                    >{formatCellValue(row[c])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {preview.format === "csv" && (
        <pre
          className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded p-2 overflow-x-auto max-h-72 whitespace-pre"
          data-testid="text-preview-csv"
        >{preview.csv ?? ""}</pre>
      )}
      {preview.format === "html" && (
        <div
          className="text-[12px] bg-white border border-slate-200 rounded p-2 overflow-auto max-h-72"
          data-testid="container-preview-html"
          // Server-side bygd HTML, alle verdier kjørt gjennom escapeHtml
          // i runner-en — trygt å rendre direkte.
          dangerouslySetInnerHTML={{ __html: preview.html ?? "" }}
        />
      )}
      {preview.format === "pdf" && preview.pdfBase64 && (
        <div className="space-y-2">
          <div className="text-[12px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-3 py-2">
            PDF-forhåndsvisning er generert ({preview.sampleSize} rader, {preview.columns.length} kolonner).
          </div>
          <div className="flex gap-2">
            <a
              href={`data:application/pdf;base64,${preview.pdfBase64}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[12px] border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="link-preview-pdf-open"
            >Åpne PDF</a>
            <a
              href={`data:application/pdf;base64,${preview.pdfBase64}`}
              download="rapport-forhåndsvisning.pdf"
              className="text-[12px] border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="link-preview-pdf-download"
            >Last ned PDF</a>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RapportBygger() {
  const hub = useHubFromQuery() ?? "matrixcore";
  const accent = ACCENTS[HUB_ACCENT[hub]];
  const qc = useQueryClient();

  const channelQ = useChannelSplit(30);
  const revenueQ = useMonthlyRevenue(12);
  const statsQ = useOrderStats(30);
  const channels = channelQ.data?.channels || [];
  const revenue = revenueQ.data;
  const stats = statsQ.data;

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const reportsQ = useReportDefinitions({ page, search });
  // Task #636 — sist-kjørt-status fra automation_runs (kind=report_definition).
  const runsQ = useAutomationRuns({ kind: "report_definition", limit: 100 });
  const lastRunByReport = new Map<string, AutomationRunRow>();
  for (const r of runsQ.data?.rows ?? []) {
    if (r.referenceId && !lastRunByReport.has(r.referenceId)) lastRunByReport.set(r.referenceId, r);
  }
  const reports = reportsQ.data?.rows ?? [];
  const total = reportsQ.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / 25));

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<ReportDefinitionRow | null>(null);
  // Task #677 — Seed for drawer-en når admin klikker et felt i Felt-bibliotek-card-en.
  const [drawerSeed, setDrawerSeed] = useState<{ dataSource: string; columns: string[] } | null>(null);
  // Task #1021 — felt sluppet på kanvas-en, leveres til drawer-en når den
  // åpnes. Drawer rapporterer tilbake via `onConsumePendingDrop`.
  const [pendingDrop, setPendingDrop] = useState<PendingFieldDrop | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["/api/admin/report-definitions"] });

  const onDelete = async (r: ReportDefinitionRow) => {
    if (!confirm(`Slette rapport «${r.name}»?`)) return;
    await adminModulesApi.deleteReportDefinition(r.id);
    refresh();
  };

  return (
    <NerveShell
      activeHub={hub} brand="Royal Tan" productName={hub === "matrixcore" ? "MATRIXCORE" : "MATRIX"}
      pageCrumbs={[HUB_CRUMB[hub], "Rapport-bygger"]}
      pageTitle="Rapport-bygger" pageSubtitle="Bygg, lagre og planlegg rapporter på tvers av alle hubs"
      nav={navForHub(hub, "rapport")} accent={accent}
      headerActions={
        <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-schedule">+ Ny planlagt rapport</button>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Salg per kanal — siste 30 dager</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `${stats.totalOrders} ordre · ${formatNok(stats.totalRevenue)} kr omsetning · snitt ${formatNok(stats.averageOrderValue)} kr/ordre.` : "Henter rapport-data…"}
        </div>
      </div>

      <Card title="Mine planlagte rapporter" subtitle={reportsQ.isSuccess ? `${total} rapport-definisjoner` : "Henter…"}
        action={
          <input type="text" placeholder="Søk rapport…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-cyan-500" data-testid="input-search-report" />
        }
      >
        {reportsQ.isLoading && <StateNote testId="state-rep-loading">Henter rapporter…</StateNote>}
        {reportsQ.isError && <StateNote testId="state-rep-error" tone="warn">Feil: {(reportsQ.error as Error).message}</StateNote>}
        {reportsQ.isSuccess && reports.length === 0 && (
          <AdminEmptyState
            primaryAction={{
              label: "Opprett din første rapport",
              onClick: () => { setEditing(null); setDrawerOpen(true); },
              testId: "btn-empty-create-report",
            }}
          />
        )}
        {reports.length > 0 && (
          <>
            <table className="w-full text-sm">
              <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                <tr>
                  <th className="text-left py-2">Navn</th><th className="text-left">Tidsplan</th>
                  <th className="text-left">Mottakere</th><th className="text-left">Format</th>
                  <th className="text-left">Siste sendt</th><th className="text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r, i) => (
                  <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`row-schedule-${i}`}>
                    <td className="py-3 font-medium text-slate-800">{r.name}</td>
                    <td className="text-[12px] text-slate-600">{r.schedule ?? "—"}</td>
                    <td className="text-[12px] text-slate-600">{r.recipients.length === 0 ? <span className="text-slate-400">—</span> : `${r.recipients.length} mottakere`}</td>
                    <td className="space-y-1">
                      <StatusPill tone={FORMAT_TONE[r.format] ?? "neutral"}>{r.format.toUpperCase()}</StatusPill>
                      {(() => {
                        // Task #636 — Felles ærlig sannhetstabell. For rapporter
                        // har vi en faktisk schedule-kadens (daily/weekly/monthly)
                        // så foreldet-sjekken slår inn (>2× intervall siden siste
                        // OK-kjøring → gul "Forsinket").
                        const last = lastRunByReport.get(r.id);
                        const pill = runStatusPill({
                          isActive: r.isActive ?? true,
                          lastStatus: last?.status ?? null,
                          lastFinishedAt: last?.finishedAt ?? last?.startedAt ?? null,
                          schedule: r.schedule,
                        });
                        if (!pill) return null;
                        return <div data-testid={`pill-report-runstatus-${i}`}><StatusPill tone={pill.tone}>{pill.label}</StatusPill></div>;
                      })()}
                    </td>
                    <td className="text-[11px] text-slate-500 font-mono">{r.lastSentAt ?? "—"}</td>
                    <td className="text-right space-x-2">
                      <button onClick={() => { setEditing(r); setDrawerOpen(true); }} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-edit-schedule-${i}`}>Rediger</button>
                      <button onClick={() => onDelete(r)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-schedule-${i}`}>Slett</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-100">
              <div className="text-[11px] text-slate-500" data-testid="text-pagination">Side {page} av {totalPages} · {total} totalt</div>
              <div className="flex gap-2">
                <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-prev-page">← Forrige</button>
                <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="text-[11px] border border-slate-200 rounded px-2 py-1 disabled:opacity-50" data-testid="btn-next-page">Neste →</button>
              </div>
            </div>
          </>
        )}
      </Card>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MULIGHET",
            text: revenue ? `Omsetning siste 12 mnd: ${formatNok(revenue.current.reduce((s, n) => s + n, 0))} kr` : "Henter…",
            sub: "Sett opp planlagt månedsrapport for omsetnings-trend." },
          { tone: "advarsel", label: "TIPS",
            text: channels.length > 0 ? `${channels.length} kanaler i datasettet — bruk linjegraf for trend, donut for fordeling` : "Ingen kanal-data ennå",
            sub: "Bytt visualisering i rapport-definisjonen." },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <FeltBibliotekCard
          onPickField={(ds, col) => {
            setEditing(null);
            setDrawerSeed({ dataSource: ds, columns: [col] });
            setDrawerOpen(true);
          }}
        />

        <Card title="Rapport-kanvas" subtitle="Salg per kanal — siste 30 dager" className="col-span-9">
          {/* Task #1021 — kanvas-en er drop-zone for felt-biblioteket. Når
              admin slipper et felt åpner vi drawer-en med riktig dataSource
              og legger kolonnen inn i `columnsByDs`. */}
          <div
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(FIELD_DRAG_MIME)) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
              }
            }}
            onDrop={(e) => {
              const drop = parseFieldDrop(e);
              if (!drop) return;
              e.preventDefault();
              setPendingDrop(drop);
              setEditing(null);
              setDrawerOpen(true);
            }}
            data-testid="dropzone-canvas"
          >
          <div className="border border-slate-200 rounded-md p-4 bg-slate-50/40">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Linjegraf · omsetning per måned (siste 12)</div>
            {revenueQ.isLoading && <StateNote testId="state-rev-loading">Henter omsetning…</StateNote>}
            {revenueQ.isError && <StateNote testId="state-rev-error" tone="warn">Feil: {(revenueQ.error as Error).message}</StateNote>}
            {revenue && <LineChart series={revenue.current.map((v) => Math.round(v / 1000))} color={accent.hex} labels={revenue.labels.map((l) => l.slice(0, 3))} height={200} />}
          </div>

          <div className="mt-4">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">Datatabell — kanal-fordeling</div>
            {channelQ.isLoading && <StateNote testId="state-ch-loading">Henter kanal-data…</StateNote>}
            {channelQ.isError && <StateNote testId="state-ch-error" tone="warn">Feil: {(channelQ.error as Error).message}</StateNote>}
            {channelQ.isSuccess && channels.length === 0 && <StateNote testId="state-ch-empty">Ingen kanal-data tilgjengelig.</StateNote>}
            {channels.length > 0 && (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr><th className="text-left py-2">Kanal</th><th className="text-right">Ordre</th><th className="text-right">Omsetning</th><th className="text-right">AOV</th><th className="text-right">Andel</th></tr>
                </thead>
                <tbody>
                  {channels.map((r, i) => {
                    const aov = r.orders > 0 ? r.revenue / r.orders : 0;
                    const totalRev = channels.reduce((s, c) => s + c.revenue, 0);
                    const share = totalRev > 0 ? (r.revenue / totalRev) * 100 : 0;
                    return (
                      <tr key={r.channel} className="border-b border-slate-50 last:border-0" data-testid={`row-canvas-${i}`}>
                        <td className="py-2 font-medium text-slate-800">{r.channel}</td>
                        <td className="text-right tabular-nums">{r.orders}</td>
                        <td className="text-right tabular-nums font-semibold">{formatNok(r.revenue)}</td>
                        <td className="text-right tabular-nums text-slate-600">{formatNok(aov)}</td>
                        <td className="text-right tabular-nums text-slate-600">{share.toFixed(1)} %</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          </div>
        </Card>

        {/* Task #448 — Trafikk-fordeling per kanal-gruppe fra ga4_metrics. */}
        <Ga4ChannelCard accent={accent} />
      </div>

      <ReportDefinitionDrawer
        key={editing?.id ?? (drawerSeed ? `seed-${drawerSeed.dataSource}-${drawerSeed.columns.join(",")}` : "new")}
        open={drawerOpen}
        onClose={() => { setDrawerOpen(false); setDrawerSeed(null); setPendingDrop(null); }}
        onSaved={refresh}
        editing={editing}
        accentBg={accent.bg}
        seed={drawerSeed}
        pendingDrop={pendingDrop}
        onConsumePendingDrop={() => setPendingDrop(null)}
      />
    </NerveShell>
  );
}

// Task #677 — Felt-bibliotek-card-en. Henter ekte kolonne-manifest fra
// `useReportColumnsManifest()` (samme kilde som drawer-en bruker), lar admin
// velge dataSource, søke i kolonne-navn, og klikke et felt for å åpne drawer-en
// med det feltet ferdig avkrysset for valgt dataSource. Erstatter den gamle
// hardkodede `fieldGroups`-konstanten som drev to ulike "felt-bibliotek".
function FeltBibliotekCard({ onPickField }: { onPickField: (dataSource: string, column: string) => void }) {
  const manifestQ = useReportColumnsManifest();
  const rows = manifestQ.data?.rows ?? [];
  const dataSources = useMemo(() => rows.map((r) => r.dataSource), [rows]);
  const [activeDs, setActiveDs] = useState<string>("orders");
  const [search, setSearch] = useState("");

  // Når manifestet kommer inn, sørg for at activeDs faktisk finnes i listen.
  const effectiveDs = dataSources.includes(activeDs) ? activeDs : (dataSources[0] ?? "orders");
  const activeRow = rows.find((r) => r.dataSource === effectiveDs);
  const q = search.trim().toLowerCase();
  const filteredCols = activeRow?.columns.filter((c) => !q || c.toLowerCase().includes(q)) ?? [];

  return (
    <Card title="Felt-bibliotek" subtitle="Ekte kolonner fra rapport-runneren" className="col-span-3">
      <div className="flex flex-wrap gap-1 mb-3" data-testid="list-felt-bibliotek-datasources">
        {dataSources.map((ds) => {
          const active = ds === effectiveDs;
          return (
            <button
              key={ds}
              type="button"
              onClick={() => setActiveDs(ds)}
              className={`text-[11px] px-2 py-1 rounded border ${active ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}`}
              data-testid={`btn-felt-bibliotek-ds-${ds}`}
            >
              {DATA_SOURCE_LABELS[ds] ?? ds}
            </button>
          );
        })}
      </div>
      <input
        type="text"
        placeholder="Søk i felt…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="w-full text-[12px] border border-slate-200 rounded-md px-2 py-1.5 mb-3 focus:outline-none focus:ring-1 focus:ring-cyan-500"
        data-testid="input-field-search"
      />
      {manifestQ.isLoading && (
        <StateNote testId="state-felt-bibliotek-loading">Henter kolonner…</StateNote>
      )}
      {manifestQ.isError && (
        <StateNote testId="state-felt-bibliotek-error" tone="warn">
          Kunne ikke hente kolonneliste: {(manifestQ.error as Error).message}
        </StateNote>
      )}
      {activeRow && (
        <>
          <ul className="space-y-1 max-h-[380px] overflow-y-auto pr-1" data-testid={`list-felt-bibliotek-${effectiveDs}`}>
            {filteredCols.length === 0 && (
              <li className="text-[12px] text-slate-400 px-2 py-1.5" data-testid="text-felt-bibliotek-empty">
                Ingen felt matcher «{search}».
              </li>
            )}
            {filteredCols.map((col) => {
              const isDefault = activeRow.defaultColumns.includes(col);
              return (
                <li key={col}>
                  <button
                    type="button"
                    onClick={() => onPickField(effectiveDs, col)}
                    draggable
                    onDragStart={(e) => {
                      // Task #1021 — start drag fra felt-biblioteket. Payload
                      // er JSON med `dataSource` + `column`. Drop-zoner i
                      // kanvas/drawer leser denne MIME-typen og legger
                      // kolonnen inn i `columnsByDs`.
                      e.dataTransfer.setData(
                        FIELD_DRAG_MIME,
                        JSON.stringify({ dataSource: effectiveDs, column: col }),
                      );
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 text-[12px] text-slate-700 border border-slate-200 rounded hover:bg-slate-50 text-left cursor-grab active:cursor-grabbing"
                    data-testid={`btn-felt-bibliotek-field-${effectiveDs}-${col}`}
                    title={`Klikk eller dra ${col} inn i kanvas/drawer`}
                  >
                    <span className="text-slate-400 text-[10px] font-mono select-none">+</span>
                    <span className="flex-1 truncate font-mono">{col}</span>
                    {isDefault && (
                      <span className="text-[9px] tracking-wider px-1 py-0.5 rounded bg-slate-100 text-slate-500">DEF</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 text-[11px] text-slate-500" data-testid="text-felt-bibliotek-summary">
            {activeRow.columns.length} felt totalt · {activeRow.defaultColumns.length} default
          </div>
        </>
      )}
    </Card>
  );
}

// Task #448 — Kanal-fordeling fra GA4 (ga4_metrics).
// Viser sesjoner, brukere, sidevisninger, konverteringer og omsetning per
// sessionDefaultChannelGroup-verdi for de siste 7 dagene.
function Ga4ChannelCard({ accent }: { accent: { hex: string; bg: string } }) {
  const ga4Q = useGa4ByChannel(7, "sessionDefaultChannelGroup");
  const rows = ga4Q.data?.rows ?? [];
  const totalSessions = rows.reduce((s, r) => s + r.sessions, 0);
  return (
    <Card title="GA4 · Kanal-fordeling" subtitle="Siste 7 dager · sessionDefaultChannelGroup" className="col-span-12">
      {ga4Q.isLoading && <StateNote testId="state-ga4ch-loading">Henter GA4-data…</StateNote>}
      {ga4Q.isError && <StateNote testId="state-ga4ch-error" tone="warn">Feil: {(ga4Q.error as Error).message}</StateNote>}
      {ga4Q.isSuccess && rows.length === 0 && <StateNote testId="state-ga4ch-empty">Ingen GA4-data tilgjengelig ennå. Daglig synk fyller tabellen.</StateNote>}
      {rows.length > 0 && (
        <table className="w-full text-sm" data-testid="table-ga4-by-channel">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Kanal</th>
              <th className="text-right">Sesjoner</th>
              <th className="text-right">Brukere</th>
              <th className="text-right">Sidevisn.</th>
              <th className="text-right">Konv.</th>
              <th className="text-right">Omsetning</th>
              <th className="text-right">Andel</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const share = totalSessions > 0 ? (r.sessions / totalSessions) * 100 : 0;
              return (
                <tr key={r.dimensionValue} className="border-b border-slate-50 last:border-0" data-testid={`row-ga4-channel-${i}`}>
                  <td className="py-2 font-medium text-slate-800">{r.dimensionValue || "(ukjent)"}</td>
                  <td className="text-right tabular-nums font-semibold">{r.sessions}</td>
                  <td className="text-right tabular-nums text-slate-600">{r.users}</td>
                  <td className="text-right tabular-nums text-slate-600">{r.pageViews}</td>
                  <td className="text-right tabular-nums text-slate-600">{r.conversions}</td>
                  <td className="text-right tabular-nums text-slate-600">{formatNok(r.revenue)}</td>
                  <td className="text-right tabular-nums" style={{ color: accent.hex }}>{share.toFixed(1)} %</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}
