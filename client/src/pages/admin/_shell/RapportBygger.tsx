import { useEffect, useMemo, useRef, useState } from "react";
import { HubTabs, RAPPORTER_HUB_TABS } from "./HubTabs";
import { useQueryClient } from "@tanstack/react-query";
import { NerveShell, AiInsightRow, Card, LineChart, StatusPill, ACCENTS, runStatusPill } from "./_shell";
import { useHubFromQuery, navForHub, type HubName } from "./useHubContext";
import { AdminEmptyState } from "./_states";
import {
  useChannelSplit, useMonthlyRevenue, useOrderStats, formatNok, formatOreAsKr,
  useReportDefinitions, useAutomationRuns, adminModulesApi,
  useReportColumnsManifest,
  type ReportDefinitionRow, type AutomationRunRow, type ReportPreviewResult,
  type ReportColumnsManifestRow, type ReportFilterFieldManifest,
  type ReportFilterFieldOp,
  useGa4ByChannel,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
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
  customers: t("rapportBygger:kunder"),
  campaigns: t("rapportBygger:kampanjer"),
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

// Task #1521 — kompakt oppsummering av aktive filtre brukt i rapport-listen.
// Hver rapport kan nå ha flere conditions pr. kolonne (AND-es), pluss
// numerisk-terskel-filtre (`{ min, max }`) og evt. legacy single-key-felter
// fra rapporter som ikke er re-lagret etter Task #1332. Helperen samler alle
// aktive klausuler til lesbare strenger som "price ≥ 100", slik at admin
// kan skille rapporter uten å åpne drawer-en. Bruker manifestets label
// (samme som drawer-en viser) når den er tilgjengelig.
function summarizeReportFilters(
  filters: unknown,
  fieldsByKey: Record<string, ReportFilterFieldManifest>,
): string[] {
  if (!filters || typeof filters !== "object") return [];
  const obj = filters as Record<string, unknown>;
  const parts: string[] = [];
  const labelFor = (key: string) => fieldsByKey[key]?.label ?? key;
  const fmtVal = (v: unknown): string => {
    if (Array.isArray(v)) return `[${v.join(", ")}]`;
    if (typeof v === "string") return v;
    if (typeof v === "number") return String(v);
    return JSON.stringify(v);
  };
  const opSym = (op: string): string => OP_LABELS[op as ReportFilterFieldOp] ?? op;

  const conds = obj.conditions;
  const hasConditions = Array.isArray(conds);
  if (hasConditions) {
    for (const c of conds as unknown[]) {
      if (!c || typeof c !== "object") continue;
      const cc = c as Record<string, unknown>;
      const key = typeof cc.key === "string" ? cc.key : null;
      if (!key) continue;
      const op = typeof cc.op === "string" ? cc.op : "eq";
      parts.push(`${labelFor(key)} ${opSym(op)} ${fmtVal(cc.value)}`);
    }
  }

  for (const [k, v] of Object.entries(obj)) {
    if (k === "columns" || k === "conditions") continue;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const vv = v as Record<string, unknown>;
      const lab = labelFor(k);
      const min = vv.min;
      const max = vv.max;
      const hasMin = typeof min === "number" || (typeof min === "string" && min !== "");
      const hasMax = typeof max === "number" || (typeof max === "string" && max !== "");
      if (hasMin) parts.push(`${lab} ≥ ${min}`);
      if (hasMax) parts.push(`${lab} ≤ ${max}`);
      continue;
    }
    if (hasConditions) continue;
    if (typeof v === "string" && v.trim() !== "") {
      parts.push(`${labelFor(k)} = ${v}`);
    } else if (typeof v === "number") {
      parts.push(`${labelFor(k)} = ${v}`);
    } else if (Array.isArray(v) && v.length > 0) {
      parts.push(`${labelFor(k)} i [${v.join(", ")}]`);
    }
  }

  return parts;
}

function StateNote({ children, testId, tone = "info" }: { children: React.ReactNode; testId: string; tone?: "info" | "warn" }) {
  const cls = tone === "warn" ? "bg-amber-50 border-amber-200 text-amber-800" : "bg-slate-50 border-slate-100 text-slate-500";
  return <div className={`text-[12px] px-3 py-2 border rounded ${cls}`} data-testid={testId}>{children}</div>;
}

const FORMAT_TONE: Record<string, "info" | "ok" | "neutral" | "warn"> = { pdf: "info", html: "ok", csv: "neutral" };

// Task #1332 — labels for per-rad operator-dropdown. Bruker matematiske
// symboler der det er mer kompakt enn skreven tekst.
const OP_LABELS: Record<ReportFilterFieldOp, string> = {
  eq: "=",
  gte: "≥",
  lte: "≤",
  contains: "inneholder",
  in: "i",
};

// Task #653 — leser eksisterende `filters.columns` (kan være null/missing
// på gamle rader) og returnerer kun strenger. Brukes for å forhåndsutfylle
// drawer-en når admin redigerer en rapport.
function readColumnsFromFilters(filters: unknown): string[] {
  if (!filters || typeof filters !== "object") return [];
  const c = (filters as Record<string, unknown>).columns;
  if (!Array.isArray(c)) return [];
  return c.filter((v): v is string => typeof v === "string");
}

// Task #682 / #1332 — Hver filter-rad har en stabil id, valgt felt-key,
// per-rad operator og typed value. Tillater nå flere rader pr. key, slik
// at admin kan kombinere f.eks. `orderValue >= 100 AND orderValue <= 500`
// uten å måtte skrive JSON.
type FilterRowValue = string | number | string[];
type FilterRow = {
  id: string;
  key: string;
  op: ReportFilterFieldOp;
  value: FilterRowValue;
};

let filterRowIdCounter = 0;
function nextFilterRowId(): string {
  filterRowIdCounter += 1;
  return `frow-${filterRowIdCounter}`;
}

// Task #1332 — leser den nye `filters.conditions[]`-formen. Hver rad får
// en frisk id slik at React-listen er stabil; ugyldige entries hoppes over
// (server-en re-validerer uansett).
function readConditionsFromFilters(filters: unknown): FilterRow[] {
  if (!filters || typeof filters !== "object") return [];
  const raw = (filters as Record<string, unknown>).conditions;
  if (!Array.isArray(raw)) return [];
  const out: FilterRow[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    const key = typeof c.key === "string" ? c.key : null;
    if (!key) continue;
    const op = typeof c.op === "string" ? (c.op as ReportFilterFieldOp) : "eq";
    let value: FilterRowValue;
    if (Array.isArray(c.value)) {
      value = c.value.filter((v): v is string => typeof v === "string");
    } else if (typeof c.value === "number") {
      value = c.value;
    } else if (typeof c.value === "string") {
      value = c.value;
    } else {
      continue;
    }
    out.push({ id: nextFilterRowId(), key, op, value });
  }
  return out;
}

// Task #1332 — leser eksisterende filter-verdier (alle nøkler unntatt
// `columns`/`conditions`) fra et lagret `filters`-jsonb. Brukes til å
// migrere legacy-rapporter inn i den nye rad-baserte editoren første
// gang admin åpner dem. KRITISK: vi må kjenne til manifestets per-felt
// `op` for å bevare original semantikk (f.eks. et tekst-felt som
// `email` med op `contains` skal ikke degraderes til `eq` ved
// re-lagring). Derfor tar funksjonen imot `fieldsByKey` fra manifestet
// og bruker `def.op` som operator. For ukjente keys (datakilden er
// fjernet eller endret) gjetter vi konservativt `eq`/`in`.
function readLegacyFilterRows(
  filters: unknown,
  fieldsByKey: Record<string, ReportFilterFieldManifest>,
): FilterRow[] {
  if (!filters || typeof filters !== "object") return [];
  const out: FilterRow[] = [];
  for (const [k, v] of Object.entries(filters as Record<string, unknown>)) {
    if (k === "columns" || k === "conditions") continue;
    const def = fieldsByKey[k];
    if (typeof v === "string") {
      if (v.trim().length === 0) continue;
      out.push({ id: nextFilterRowId(), key: k, op: def?.op ?? "eq", value: v });
    } else if (typeof v === "number") {
      out.push({ id: nextFilterRowId(), key: k, op: def?.op ?? "eq", value: v });
    } else if (Array.isArray(v)) {
      const arr = v.filter((s): s is string => typeof s === "string");
      if (arr.length === 0) continue;
      out.push({ id: nextFilterRowId(), key: k, op: "in", value: arr });
    }
    // Hopp over objekter (numericFilters `{ min, max }` håndteres separat).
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
  // Task #682 / #1332 — strukturert filter-editor pr. dataSource. Hver
  // datakilde har sin egen ordnet liste av rader (id + key + op + value).
  // Flere rader pr. key er tillatt slik at admin kan kombinere `gte`/
  // `lte` (eller flere `contains`-klausuler) på samme kolonne.
  const [filterRowsByDs, setFilterRowsByDs] = useState<Record<string, FilterRow[]>>(() => {
    if (!editing) return {};
    // Task #1332 — Initial state laster KUN den nye `conditions[]`-formen
    // (som har eksplisitt op pr. rad). Legacy single-key-filtre migreres
    // i en useEffect under, etter at manifestet er hentet — vi trenger
    // manifestets `def.op` for å bevare original semantikk (f.eks.
    // `contains` på tekst-felt) ved re-lagring.
    const rows = readConditionsFromFilters(editing.filters);
    return rows.length > 0 ? { [editing.dataSource]: rows } : {};
  });
  const [legacyMigrationDone, setLegacyMigrationDone] = useState(false);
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
  const activeRows: FilterRow[] = filterRowsByDs[dataSource] ?? [];

  // Task #1332 — Migrér legacy single-key-filtre til radstruktur når
  // manifestet er ferdig hentet. Vi venter på manifestet for å bevare
  // hvert felts originale operator (`def.op`) — uten dette ville
  // tekst-felt med `contains`-semantikk blitt degradert til `eq` ved
  // re-lagring. Kjøres én gang pr. drawer-instans og kun hvis admin
  // ikke allerede har modifisert raden eller rapporten allerede har
  // den nye `conditions[]`-formen.
  useEffect(() => {
    if (!editing || legacyMigrationDone) return;
    if (filterFieldList.length === 0) return;
    if (editing.dataSource !== dataSource) return;
    setLegacyMigrationDone(true);
    if (readConditionsFromFilters(editing.filters).length > 0) return;
    const migrated = readLegacyFilterRows(editing.filters, filterFieldsByKey);
    if (migrated.length === 0) return;
    setFilterRowsByDs((prev) => {
      if ((prev[editing.dataSource] ?? []).length > 0) return prev;
      return { ...prev, [editing.dataSource]: migrated };
    });
  }, [editing, legacyMigrationDone, filterFieldList.length, filterFieldsByKey, dataSource]);

  const initialValueForType = (t: ReportFilterFieldManifest["type"]): FilterRowValue =>
    t === "enum" ? [] : "";

  // Task #1332 — fall-back-operator: bruk feltets default-op hvis det er
  // i `allowedOps`-lista, ellers første lovlige operator.
  const defaultOpForField = (def: ReportFilterFieldManifest): ReportFilterFieldOp => {
    const allowed = def.allowedOps ?? [def.op];
    return allowed.includes(def.op) ? def.op : allowed[0] ?? def.op;
  };

  const updateRowsForDs = (updater: (rows: FilterRow[]) => FilterRow[]) => {
    setFilterRowsByDs((prev) => ({
      ...prev,
      [dataSource]: updater(prev[dataSource] ?? []),
    }));
  };

  const addFilterRow = () => {
    // Velg første tilgjengelige felt — vi tillater nå duplikater, så
    // vi favoriserer et felt som ikke allerede er brukt for å gi admin
    // en variert default, men faller tilbake til første felt hvis alle
    // er i bruk.
    const usedKeys = new Set(activeRows.map((r) => r.key));
    const candidate = filterFieldList.find((ff) => !usedKeys.has(ff.key)) ?? filterFieldList[0];
    if (!candidate) return;
    const newRow: FilterRow = {
      id: nextFilterRowId(),
      key: candidate.key,
      op: defaultOpForField(candidate),
      value: initialValueForType(candidate.type),
    };
    updateRowsForDs((rows) => [...rows, newRow]);
  };

  const removeFilterRow = (id: string) => {
    updateRowsForDs((rows) => rows.filter((r) => r.id !== id));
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

  const changeFilterRowKey = (id: string, newKey: string) => {
    const newDef = filterFieldsByKey[newKey];
    if (!newDef) return;
    updateRowsForDs((rows) =>
      rows.map((r) =>
        r.id === id
          ? { ...r, key: newKey, op: defaultOpForField(newDef), value: initialValueForType(newDef.type) }
          : r,
      ),
    );
  };

  const changeFilterRowOp = (id: string, newOp: ReportFilterFieldOp) => {
    updateRowsForDs((rows) => rows.map((r) => (r.id === id ? { ...r, op: newOp } : r)));
  };

  const setFilterRowValue = (id: string, value: FilterRowValue) => {
    updateRowsForDs((rows) => rows.map((r) => (r.id === id ? { ...r, value } : r)));
  };

  const toggleEnumRowValue = (id: string, value: string) => {
    updateRowsForDs((rows) =>
      rows.map((r) => {
        if (r.id !== id) return r;
        const arr = Array.isArray(r.value) ? r.value : [];
        const next = arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
        return { ...r, value: next };
      }),
    );
  };

  // Task #682 — Validerer hver aktive rad og returnerer evt. feil-tekst
  // som UI-en viser inline. Tomme verdier behandles som "fjern raden"
  // og blir ikke en feil — de ekskluderes bare fra det lagrede
  // `filters`-objektet.
  const filterRowError = (row: FilterRow): string | null => {
    const def = filterFieldsByKey[row.key];
    if (!def) return null; // ukjent key (datakilde byttet) — vi viser advarsel separat
    const v = row.value;
    if (v === undefined || v === null) return null;
    if (def.type === "enum") return null; // tom = ikke filter
    if (def.type === "number") {
      if (typeof v !== "string" && typeof v !== "number") return "Ugyldig tall";
      const s = String(v).trim();
      if (s.length === 0) return null;
      if (!Number.isFinite(Number(s))) return t("rapportBygger:maaVaereEtTall");
      return null;
    }
    if (def.type === "date") {
      if (typeof v !== "string") return "Ugyldig dato";
      if (v.trim().length === 0) return null;
      if (Number.isNaN(Date.parse(v))) return t("rapportBygger:maaVaereEnGyldigDato");
      return null;
    }
    // string: alltid gyldig (tom = ikke filter)
    return null;
  };
  const hasAnyFilterError = (): boolean =>
    activeRows.some((r) => filterRowError(r) !== null);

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
    // Task #1332 — den nye `conditions[]`-formen er kanonisk: vi fjerner
    // de gamle single-key-feltene (legacy migrert i `initialFilterRows`)
    // og skriver alle aktive rader inn som ett objekt pr. rad.
    for (const ff of filterFieldList) delete base[ff.key];
    delete base.conditions;
    const conditions: Array<Record<string, unknown>> = [];
    for (const row of activeRows) {
      const def = filterFieldsByKey[row.key];
      if (!def) continue;
      const allowedOps = def.allowedOps ?? [def.op];
      const op = allowedOps.includes(row.op) ? row.op : defaultOpForField(def);
      if (def.type === "enum") {
        if (Array.isArray(row.value) && row.value.length > 0) {
          conditions.push({ key: row.key, op: "in", value: row.value });
        }
        continue;
      }
      if (def.type === "number") {
        const s = String(row.value ?? "").trim();
        if (s.length === 0) continue;
        const n = Number(s);
        if (!Number.isFinite(n)) continue;
        conditions.push({ key: row.key, op, value: n });
        continue;
      }
      if (def.type === "date") {
        const s = String(row.value ?? "").trim();
        if (s.length === 0) continue;
        if (Number.isNaN(Date.parse(s))) continue;
        conditions.push({ key: row.key, op, value: s });
        continue;
      }
      // string
      const s = String(row.value ?? "").trim();
      if (s.length === 0) continue;
      conditions.push({ key: row.key, op, value: s });
    }
    if (conditions.length > 0) base.conditions = conditions;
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
          <h2 className="text-lg font-semibold">{editing ? t("rapportBygger:redigerRapport") : t("rapportBygger:nyPlanlagtRapport")}</h2>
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
                <option value="orders">Ordre</option><option value="products">{t("rapportBygger:produkter")}</option>
                <option value="customers">{t("rapportBygger:kunder")}</option><option value="campaigns">{t("rapportBygger:kampanjer")}</option><option value="articles">Artikler</option>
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
                <option value="monthly">{t("rapportBygger:maanedlig")}</option>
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
                  >{t("rapportBygger:velgAlle")}</button>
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
                    ? t("rapportBygger:ingenValgBrukerDefaultManifestrowdefaultco", { manifestRowdefaultCo: manifestRow.defaultColumns.join(", ") })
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
                      {t("rapportBygger:rekkefoelgeIRapporten")}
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
                disabled={filterFieldList.length === 0}
                className="text-[11px] border border-slate-300 rounded px-2 py-0.5 hover:bg-slate-50 disabled:opacity-40"
                data-testid="btn-add-filter-row"
              >+ Legg til filter</button>
            </div>
            {filterFieldList.length === 0 && (
              <div className="mt-1 text-[11px] text-slate-500" data-testid="text-filter-no-fields">
                Ingen filter-felter er tilgjengelige for denne datakilden.
              </div>
            )}
            {filterFieldList.length > 0 && activeRows.length === 0 && (
              <div className="mt-1 text-[11px] text-slate-500" data-testid="text-filter-empty">
                {t("rapportBygger:ingenFiltreBrukLeggTil")}
              </div>
            )}
            <div className="mt-2 space-y-2" data-testid="list-filter-rows">
              {activeRows.map((row, idx) => {
                const def = filterFieldsByKey[row.key];
                const value = row.value;
                const errMsg = filterRowError(row);
                // Task #1332 — duplikater er nå tillatt; key-dropdown-en
                // viser hele manifestet og legger til en disabled
                // "(ukjent)"-entry hvis raden refererer en key som ikke
                // matcher dagens dataSource (f.eks. byttet datakilde).
                const optionContainsKey = filterFieldList.some((o) => o.key === row.key);
                const allowedOps = def?.allowedOps ?? (def ? [def.op] : []);
                const showOpDropdown = def && def.type !== "enum" && allowedOps.length > 1;
                return (
                  <div
                    key={row.id}
                    className="border border-slate-200 rounded-md p-2 bg-slate-50/40 space-y-1"
                    data-testid={`row-filter-${idx}`}
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={row.key}
                        onChange={(e) => changeFilterRowKey(row.id, e.target.value)}
                        className="text-[12px] border border-slate-200 rounded px-2 py-1 bg-white flex-1 min-w-0"
                        data-testid={`select-filter-key-${idx}`}
                      >
                        {!optionContainsKey && (
                          <option value={row.key} disabled>{row.key} (ukjent)</option>
                        )}
                        {filterFieldList.map((o) => (
                          <option key={o.key} value={o.key}>{o.label}</option>
                        ))}
                      </select>
                      {showOpDropdown && (
                        <select
                          value={row.op}
                          onChange={(e) => changeFilterRowOp(row.id, e.target.value as ReportFilterFieldOp)}
                          className="text-[11px] border border-slate-200 rounded px-1.5 py-1 bg-white font-mono"
                          data-testid={`select-filter-op-${idx}`}
                        >
                          {allowedOps.map((op) => (
                            <option key={op} value={op}>{OP_LABELS[op] ?? op}</option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => removeFilterRow(row.id)}
                        className="text-[11px] text-rose-600 border border-rose-200 rounded px-2 py-1 hover:bg-rose-50"
                        data-testid={`btn-filter-remove-${idx}`}
                      >Fjern</button>
                    </div>
                    {def && def.type === "string" && (
                      <input
                        type="text"
                        value={typeof value === "string" ? value : ""}
                        onChange={(e) => setFilterRowValue(row.id, e.target.value)}
                        placeholder={row.op === "contains" ? "Inneholder…" : "Eksakt verdi…"}
                        className="w-full text-[12px] border border-slate-200 rounded px-2 py-1"
                        data-testid={`input-filter-value-${idx}`}
                      />
                    )}
                    {def && def.type === "number" && (
                      <input
                        type="number"
                        value={typeof value === "string" || typeof value === "number" ? String(value) : ""}
                        onChange={(e) => setFilterRowValue(row.id, e.target.value)}
                        placeholder="Tall…"
                        className="w-full text-[12px] border border-slate-200 rounded px-2 py-1 font-mono"
                        data-testid={`input-filter-value-${idx}`}
                      />
                    )}
                    {def && def.type === "date" && (
                      <input
                        type="date"
                        value={typeof value === "string" ? value.slice(0, 10) : ""}
                        onChange={(e) => setFilterRowValue(row.id, e.target.value)}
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
                                onChange={() => toggleEnumRowValue(row.id, opt)}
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
                        {t("rapportBygger:rowKeyErIkkeEtGyldigFilter", { key: row.key })}
                      </div>
                    )}
                    {errMsg && (
                      <div className="text-[11px] text-rose-600" data-testid={`text-filter-error-${idx}`}>{errMsg}</div>
                    )}
                  </div>
                );
              })}
            </div>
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
                    ? t("rapportBygger:ingenTerskelViserAlleNflabeltolowercase", { nflabeltoLowerCase: nf.label.toLowerCase() })
                    : `Filter: ${cur.min !== "" ? `≥ ${cur.min}` : "uten min"} ${cur.max !== "" ? `og ≤ ${cur.max}` : "og uten max"}`}
                </div>
              </div>
            );
          })}

          {error && <div className="text-[12px] text-rose-600">{error}</div>}
          <div className="flex justify-end gap-2 pt-4 border-t">
            <button onClick={onClose} className="text-sm border border-slate-200 rounded-md px-3 py-1.5">{t("rapportBygger:avbryt")}<//button>
            {/* Task #655 — Forhåndsvis output før lagring/utsending. */}
            <button
              disabled={previewing || saving || hasAnyFilterError()}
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
            >{previewing ? "Henter…" : t("rapportBygger:forhaandsvis")}</button>
            <button
              disabled={!name.trim() || saving || hasAnyFilterError()}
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
            >{saving ? t("rapportBygger:lagrer") : editing ? t("rapportBygger:lagre") : "Opprett"}</button>
          </div>
          {(previewError || preview) && (
            <div className="border-t pt-4 mt-2">
              <div className="text-[11px] tracking-wider uppercase text-slate-500 mb-2">{t("rapportBygger:forhaandsvisningSample")}</div>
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
          {t("rapportBygger:ingenRaderMatcherDeValgte")}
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
            {t("rapportBygger:pdfForhaandsvisningErGenerert", { sampleSize: preview.sampleSize, columns: preview.columns.length })}
          </div>
          <div className="flex gap-2">
            <a
              href={`data:application/pdf;base64,${preview.pdfBase64}`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[12px] border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50"
              data-testid="link-preview-pdf-open"
            >{t("rapportBygger:aapnePdf")}</a>
            <a
              href={`data:application/pdf;base64,${preview.pdfBase64}`}
              download=t("rapportBygger:rapportForhaandsvisningPdf")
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
  // Task #1521 — manifest gir oss menneskelige labels (samme som drawer-en
  // bruker) per dataSource, slik at summary-strengen i listen sier
  // "Ordreverdi ≥ 100" istedenfor "orderValue ≥ 100" når mulig.
  const manifestQ = useReportColumnsManifest();
  const fieldsByDataSource = useMemo(() => {
    const map: Record<string, Record<string, ReportFilterFieldManifest>> = {};
    for (const row of manifestQ.data?.rows ?? []) {
      const inner: Record<string, ReportFilterFieldManifest> = {};
      for (const ff of row.filterFields ?? []) inner[ff.key] = ff;
      for (const nf of row.numericFilters ?? []) {
        if (!inner[nf.key]) {
          inner[nf.key] = { key: nf.key, label: nf.label, type: "number", op: "gte" };
        }
      }
      map[row.dataSource] = inner;
    }
    return map;
  }, [manifestQ.data]);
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
    if (!confirm( t("rapportBygger:sletteRapportRname", { rname: r.name }))) return;
    await adminModulesApi.deleteReportDefinition(r.id);
    refresh();
  };

  return (
    <NerveShell
      activeHub={hub} brand="Royal Tan" productName={hub === "matrixcore" ? "MATRIXCORE" : "MATRIX"}
      pageCrumbs={[HUB_CRUMB[hub], "Rapport-bygger"]}
      pageTitle={t("rapportBygger:rapportBygger")} pageSubtitle={t("rapportBygger:byggLagreOgPlanleggRapporter")}
      nav={navForHub(hub, "rapport")} accent={accent}
      headerActions={
        <button onClick={() => { setEditing(null); setDrawerOpen(true); }} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-schedule">+ {t("rapportBygger:nyPlanlagtRapport")}</button>
      }
    >
      <HubTabs activeId="rapport" tabs={RAPPORTER_HUB_TABS} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Salg per kanal — siste 30 dager</div>
        <div className="text-sm text-slate-500 mt-0.5">
          {stats ? `${stats.totalOrders} ordre · ${formatOreAsKr(stats.totalRevenue)} kr omsetning · snitt ${formatOreAsKr(stats.averageOrderValue)} kr/ordre.` : "Henter rapport-data…"}
        </div>
      </div>

      <Card title={t("rapportBygger:minePlanlagteRapporter")} subtitle={reportsQ.isSuccess ? t("rapportBygger:totalRapportDefinisjoner", { total }) : t("rapportBygger:henter")}
        action={
          <input type="text" placeholder={t("rapportBygger:soekRapport")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 w-44 focus:outline-none focus:ring-1 focus:ring-cyan-500" data-testid="input-search-report" />
        }
      >
        {reportsQ.isLoading && <StateNote testId="state-rep-loading">{t("rapportBygger:henterRapporter")}</StateNote>}
        {reportsQ.isError && <StateNote testId="state-rep-error" tone="warn">Feil: {(reportsQ.error as Error).message}</StateNote>}
        {reportsQ.isSuccess && reports.length === 0 && (
          <AdminEmptyState
            primaryAction={{
              label: t("rapportBygger:opprettDinFoersteRapport"),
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
                {reports.map((r, i) => {
                  // Task #1521 — kompakt liste over aktive conditions/numeric/legacy
                  // filtre i hver rapport-rad. Tomt = vis "ingen filtre" eksplisitt.
                  const fieldsByKey = fieldsByDataSource[r.dataSource] ?? {};
                  const filterParts = summarizeReportFilters(r.filters, fieldsByKey);
                  return (
                  <tr key={r.id} className="border-b border-slate-50 last:border-0" data-testid={`row-schedule-${i}`}>
                    <td className="py-3 font-medium text-slate-800">
                      <div>{r.name}</div>
                      {filterParts.length === 0 ? (
                        <div
                          className="mt-0.5 text-[11px] text-slate-400 italic"
                          data-testid={`text-report-filters-${i}`}
                        >ingen filtre</div>
                      ) : (
                        <div
                          className="mt-0.5 text-[11px] text-slate-500 font-mono leading-snug"
                          data-testid={`text-report-filters-${i}`}
                          title={filterParts.join(" AND ")}
                        >{filterParts.join(" AND ")}</div>
                      )}
                    </td>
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
                      <button onClick={() => { setEditing(r); setDrawerOpen(true); }} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-edit-schedule-${i}`}>{t("rapportBygger:rediger")}</button>
                      <button onClick={() => onDelete(r)} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-schedule-${i}`}>{t("rapportBygger:slett")}</button>
                    </td>
                  </tr>
                  );
                })}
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
            sub: t("rapportBygger:settOppPlanlagtMaanedsrapportFor") },
          { tone: "advarsel", label: "TIPS",
            text: channels.length > 0 ? `${channels.length} kanaler i datasettet — bruk linjegraf for trend, donut for fordeling` : "Ingen kanal-data ennå",
            sub: t("rapportBygger:byttVisualiseringIRapportDefinisjonen") },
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

        <Card title={t("rapportBygger:rapportKanvas")} subtitle="Salg per kanal — siste 30 dager" className="col-span-9">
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
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-2">{t("rapportBygger:linjegrafOmsetningPerMaanedSiste")}</div>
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
                        <td className="text-right tabular-nums font-semibold">{formatOreAsKr(r.revenue)}</td>
                        <td className="text-right tabular-nums text-slate-600">{formatOreAsKr(aov)}</td>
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
    <Card title="Felt-bibliotek" subtitle={t("rapportBygger:ekteKolonnerFraRapportRunneren")} className="col-span-3">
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
        placeholder={t("rapportBygger:soekIFelt")}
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
      {ga4Q.isSuccess && rows.length === 0 && <StateNote testId="state-ga4ch-empty">{t("rapportBygger:ingenGa4DataTilgjengeligEnnaa")}</StateNote>}
      {rows.length > 0 && (
        <table className="w-full text-sm" data-testid="table-ga4-by-channel">
          <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
            <tr>
              <th className="text-left py-2">Kanal</th>
              <th className="text-right">Sesjoner</th>
              <th className="text-right">{t("rapportBygger:brukere")}</th>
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
                  <td className="text-right tabular-nums text-slate-600">{formatOreAsKr(r.revenue)}</td>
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
