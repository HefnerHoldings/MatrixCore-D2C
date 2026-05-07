import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { NyOrdreModalOverlay } from "./NyOrdreModal";
import { OrdreDetaljDrawerOverlay, OrdreRecord } from "./OrdreDetaljDrawer";
import { ProductThumb } from "./_thumb";
import { HubTabs, ORDRE_HUB_TABS } from "./HubTabs";
import { useOverlayParam } from "./useOverlayParam";
import {
  useOrdersList,
  useOrdersCurrencyBreakdown,
  useOrderStats,
  formatNok,
  formatRelative,
  rowKeyboardProps,
  buildOrdersListQuery,
  type AdminOrderRow,
  type AdminOrderSortBy,
  type UseOrdersListParams,
} from "@/hooks/useAdminApi";

type PlatformMode = "woo_only" | "hybrid" | "standalone";

function usePlatformMode(): PlatformMode | null {
  const [mode, setMode] = useState<PlatformMode | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/setup/health", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d) return;
        const m = d.platformMode;
        if (m === "woo_only" || m === "hybrid" || m === "standalone") setMode(m);
        else setMode("hybrid");
      })
      .catch(() => { if (!cancelled) setMode("hybrid"); });
    return () => { cancelled = true; };
  }, []);
  return mode;
}

const accent = ACCENTS.blue;
const nav = nettbutikkNav("ordre");

const PENDING_STATUSES = new Set(["pending", "woo_created", "processing"]);
const CANCELLED_STATUSES = new Set(["cancelled", "refunded", "fraud_held", "failed", "woo_failed", "woo_failed_permanent"]);

function statusLabel(s: string): "Ny" | "Behandles" | "Sendt" | "Levert" | "Returnert" | "Avbrutt" {
  if (s === "pending") return "Ny";
  if (s === "woo_created" || s === "processing") return "Behandles";
  if (s === "shipped") return "Sendt";
  if (s === "completed" || s === "delivered") return "Levert";
  if (s === "refunded") return "Returnert";
  if (CANCELLED_STATUSES.has(s)) return "Avbrutt";
  return "Behandles";
}

function statusTone(s: string): "info" | "warn" | "ok" | "neutral" | "crit" {
  if (s === "pending") return "info";
  if (s === "woo_created" || s === "processing") return "warn";
  if (s === "shipped") return "ok";
  if (s === "completed" || s === "delivered") return "neutral";
  if (CANCELLED_STATUSES.has(s)) return "crit";
  return "neutral";
}

function customerNameOf(o: AdminOrderRow): string {
  const full = [o.firstName, o.lastName].filter(Boolean).join(" ").trim();
  return full || o.email || o.phone || "Ukjent";
}

function platformOf(o: AdminOrderRow): "S" | "W" {
  return (o.sourceKind && o.sourceKind.toLowerCase().includes("woo")) ? "W" : "S";
}

function customerTypeLabel(t: AdminOrderRow["customerType"]): string {
  if (t === "subscriber") return "Abo";
  if (t === "returning") return "Retur";
  if (t === "new") return "Ny";
  return "—";
}

function customerTypeTone(t: AdminOrderRow["customerType"]): "info" | "warn" | "ok" | "neutral" {
  if (t === "subscriber") return "ok";
  if (t === "returning") return "info";
  if (t === "new") return "warn";
  return "neutral";
}

// Kolonne-definisjoner. `id` brukes både som data-testid-suffix og som
// localStorage-nøkkel-element. Endre ikke uten migrering.
type ColumnId =
  | "ordre"
  | "tid"
  | "kunde"
  | "kundetype"
  | "produkt"
  | "linjer"
  | "belop"
  | "valuta"
  | "status"
  | "kilde"
  | "kampanje"
  | "fraud"
  | "plattform"
  | "handling";

const ALL_COLUMNS: { id: ColumnId; label: string; defaultOn: boolean; alwaysOn?: boolean }[] = [
  { id: "ordre",     label: "#",               defaultOn: true,  alwaysOn: true },
  { id: "tid",       label: "Tid",             defaultOn: true },
  { id: "kunde",     label: "Kunde",           defaultOn: true,  alwaysOn: true },
  { id: "kundetype", label: "Kundetype",       defaultOn: true },
  { id: "produkt",   label: "Produkt",         defaultOn: true },
  { id: "linjer",    label: "Linjer",          defaultOn: false },
  { id: "belop",     label: "Beløp",           defaultOn: true },
  { id: "valuta",    label: "Visningsvaluta",  defaultOn: false },
  { id: "status",    label: "Status",          defaultOn: true },
  { id: "kilde",     label: "Kilde",           defaultOn: true },
  { id: "kampanje",  label: "Kampanje",        defaultOn: false },
  { id: "fraud",     label: "Fraud",           defaultOn: false },
  { id: "plattform", label: "Plattform",       defaultOn: false },
  { id: "handling",  label: "Handling",        defaultOn: true,  alwaysOn: true },
];

const COLUMN_LS_KEY = "admin:ordre:columns:v1";

function loadColumns(): Set<ColumnId> {
  try {
    const raw = localStorage.getItem(COLUMN_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ColumnId[];
      const set = new Set<ColumnId>(parsed);
      // Tving alltid-på-kolonner inn uavhengig av lagret state.
      for (const c of ALL_COLUMNS) if (c.alwaysOn) set.add(c.id);
      return set;
    }
  } catch { /* ignore */ }
  return new Set<ColumnId>(ALL_COLUMNS.filter((c) => c.defaultOn).map((c) => c.id));
}

function saveColumns(set: Set<ColumnId>) {
  try { localStorage.setItem(COLUMN_LS_KEY, JSON.stringify(Array.from(set))); } catch { /* ignore */ }
}

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "pending", label: "Ny" },
  { value: "processing", label: "Behandles" },
  { value: "woo_created", label: "Behandles (Woo)" },
  { value: "shipped", label: "Sendt" },
  { value: "completed", label: "Levert" },
  { value: "delivered", label: "Levert" },
  { value: "refunded", label: "Returnert" },
  { value: "cancelled", label: "Avbrutt" },
  { value: "failed", label: "Mislyktes" },
  { value: "fraud_held", label: "Holdt (fraud)" },
];

// Task #896 — visningsvalutaer som backend-en støtter (SUPPORTED_DISPLAY_CCY
// i server/routes/orders.ts). Hold listen i synk med den.
const DISPLAY_CURRENCY_OPTIONS: { value: string; label: string }[] = [
  { value: "NOK", label: "NOK" },
  { value: "SEK", label: "SEK" },
  { value: "DKK", label: "DKK" },
  { value: "EUR", label: "EUR" },
  { value: "USD", label: "USD" },
];

const SOURCE_OPTIONS: { value: string; label: string }[] = [
  { value: "direct", label: "Direkte" },
  { value: "google", label: "Google" },
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "email", label: "E-post" },
  { value: "youtube", label: "YouTube" },
  { value: "snapchat", label: "Snapchat" },
];

const PAGE_SIZE_OPTIONS = [20, 50, 100, 200];

// Leser ren state ut av URL ved montering. Holder filter-shapen liten:
// bare ikke-default verdier serialiseres for kortere URL.
function readFiltersFromUrl(): UseOrdersListParams & { page: number } {
  const sp = new URLSearchParams(window.location.search);
  const num = (k: string, fallback: number) => {
    const v = sp.get(k);
    if (!v) return fallback;
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const limit = num("limit", 20);
  const page = num("page", 1);
  const sortByRaw = sp.get("sortBy") ?? "createdAt";
  const allowedSort: AdminOrderSortBy[] = ["createdAt", "orderValue", "status", "customer", "fraudScore", "displayCurrency"];
  const sortBy = (allowedSort as string[]).includes(sortByRaw) ? (sortByRaw as AdminOrderSortBy) : "createdAt";
  const sortDir = sp.get("sortDir") === "asc" ? "asc" : "desc";
  return {
    limit,
    offset: (page - 1) * limit,
    page,
    search: sp.get("search") ?? undefined,
    sortBy,
    sortDir,
    status: sp.getAll("status").length > 0 ? sp.getAll("status") : undefined,
    source: sp.getAll("source").length > 0 ? sp.getAll("source") : undefined,
    kind: sp.getAll("kind").length > 0 ? sp.getAll("kind") : undefined,
    displayCurrency: sp.getAll("displayCurrency").length > 0 ? sp.getAll("displayCurrency").map((c) => c.toUpperCase()) : undefined,
    campaign: sp.get("campaign") ?? undefined,
    dateFrom: sp.get("dateFrom") ?? undefined,
    dateTo: sp.get("dateTo") ?? undefined,
    sku: sp.get("sku") ?? undefined,
    customerType: (sp.get("customerType") as UseOrdersListParams["customerType"]) ?? undefined,
    isRenewal: sp.get("isRenewal") === "true" ? true : sp.get("isRenewal") === "false" ? false : undefined,
    hasSubscription: sp.get("hasSubscription") === "true" ? true : sp.get("hasSubscription") === "false" ? false : undefined,
  };
}

function writeFiltersToUrl(state: { page: number } & UseOrdersListParams) {
  const sp = new URLSearchParams();
  if (state.page !== 1) sp.set("page", String(state.page));
  if (state.limit && state.limit !== 20) sp.set("limit", String(state.limit));
  if (state.sortBy && state.sortBy !== "createdAt") sp.set("sortBy", state.sortBy);
  if (state.sortDir && state.sortDir !== "desc") sp.set("sortDir", state.sortDir);
  if (state.search) sp.set("search", state.search);
  for (const s of state.status ?? []) sp.append("status", s);
  for (const s of state.source ?? []) sp.append("source", s);
  for (const k of state.kind ?? []) sp.append("kind", k);
  for (const c of state.displayCurrency ?? []) sp.append("displayCurrency", c);
  if (state.campaign) sp.set("campaign", state.campaign);
  if (state.dateFrom) sp.set("dateFrom", state.dateFrom);
  if (state.dateTo) sp.set("dateTo", state.dateTo);
  if (state.sku) sp.set("sku", state.sku);
  if (state.customerType) sp.set("customerType", state.customerType);
  if (state.isRenewal !== undefined) sp.set("isRenewal", String(state.isRenewal));
  if (state.hasSubscription !== undefined) sp.set("hasSubscription", String(state.hasSubscription));
  const qs = sp.toString();
  const newUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
  window.history.replaceState(null, "", newUrl);
}

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function csvEscape(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

// Eksporterer det filteret brukeren akkurat ser — uten paginering. Backend
// klamper limit til 500 per side, så vi pager til vi har dekket `total`
// (med en hard sikkerhetsgrense på 50 000 rader for å unngå utilsiktet
// gigantisk eksport).
async function exportCsv(filters: UseOrdersListParams) {
  const PAGE = 500;
  const HARD_CAP = 50_000;
  const allRows: AdminOrderRow[] = [];
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  let truncated = false;
  while (offset < total && allRows.length < HARD_CAP) {
    const remaining = HARD_CAP - allRows.length;
    const want = Math.min(PAGE, remaining);
    const qs = buildOrdersListQuery({ ...filters, limit: want, offset });
    const res = await fetch(`/api/admin/orders${qs ? `?${qs}` : ""}`, { credentials: "include" });
    if (!res.ok) throw new Error(`Eksport feilet: ${res.status}`);
    const data = await res.json() as { rows: AdminOrderRow[]; total: number };
    total = data.total;
    if (!data.rows || data.rows.length === 0) break;
    allRows.push(...data.rows);
    offset += data.rows.length;
    if (allRows.length >= HARD_CAP && offset < total) {
      truncated = true;
      break;
    }
  }
  const headers = [
    "ordrenummer", "opprettet", "status", "belop", "valuta", "visningsvaluta", "kunde_navn", "epost", "telefon",
    "kundetype", "tidligere_ordre", "fornyelse", "abo_id",
    "kilde", "utm_source", "utm_medium", "utm_campaign",
    "produkt", "sku", "antall_linjer", "fraud_score",
  ];
  const lines = [headers.join(",")];
  for (const r of allRows) {
    lines.push([
      r.orderNumber ?? r.id,
      r.createdAt,
      r.status,
      r.orderValue,
      r.currency ?? "NOK",
      r.displayCurrency ?? "",
      [r.firstName, r.lastName].filter(Boolean).join(" "),
      r.email ?? "",
      r.phone,
      r.customerType,
      r.customerTotalOrders,
      r.isRenewal ? "ja" : "nei",
      r.subscriptionId ?? "",
      r.sourceKind ?? "",
      r.utmSource ?? "",
      r.utmMedium ?? "",
      r.utmCampaign ?? "",
      r.primaryProductName ?? "",
      r.primarySku ?? "",
      r.itemCount,
      r.compositeFraudScore ?? r.fraudScore,
    ].map(csvEscape).join(","));
  }
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const today = new Date().toISOString().slice(0, 10);
  a.download = `ordre-${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  if (truncated) {
    // Synlig melding når eksporten ble klippet av sikkerhetsgrunner.
    alert(`Eksport begrenset til ${allRows.length.toLocaleString("nb-NO")} rader (totalt ${total.toLocaleString("nb-NO")}). Bruk strammere filter for å få med alt.`);
  }
}

export default function Ordre() {
  const [showNyOrdre, setShowNyOrdre] = useState(false);
  const platformMode = usePlatformMode();
  const showManualOrderButton = platformMode === null || platformMode !== "woo_only";

  // Filter-state. Initialiseres fra URL slik at kopiering av URL gir
  // identisk visning. Holder `page` adskilt fra `offset` så UI-knapper kan
  // jobbe med 1-baserte sidetall mens API mottar 0-basert offset.
  const initial = useRef(readFiltersFromUrl()).current;
  const [page, setPage] = useState<number>(initial.page);
  const [pageSize, setPageSize] = useState<number>(initial.limit ?? 20);
  const [search, setSearch] = useState<string>(initial.search ?? "");
  const [searchInput, setSearchInput] = useState<string>(initial.search ?? "");
  const [sortBy, setSortBy] = useState<AdminOrderSortBy>(initial.sortBy ?? "createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initial.sortDir ?? "desc");
  const [statusFilter, setStatusFilter] = useState<string[]>(initial.status ?? []);
  const [sourceFilter, setSourceFilter] = useState<string[]>(initial.source ?? []);
  // Task #451 — orders.kind (online/manual/draft/b2b).
  const [kindFilter, setKindFilter] = useState<string[]>(initial.kind ?? []);
  // Task #896 — orders.display_currency (vist valuta i kassen).
  const [displayCurrencyFilter, setDisplayCurrencyFilter] = useState<string[]>(initial.displayCurrency ?? []);
  const [campaign, setCampaign] = useState<string>(initial.campaign ?? "");
  const [dateFrom, setDateFrom] = useState<string>(initial.dateFrom ?? "");
  const [dateTo, setDateTo] = useState<string>(initial.dateTo ?? "");
  const [sku, setSku] = useState<string>(initial.sku ?? "");
  const [customerType, setCustomerType] = useState<UseOrdersListParams["customerType"] | "">(initial.customerType ?? "");
  const [isRenewal, setIsRenewal] = useState<boolean | undefined>(initial.isRenewal);
  const [hasSubscription, setHasSubscription] = useState<boolean | undefined>(initial.hasSubscription);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(
    !!(initial.campaign || initial.dateFrom || initial.dateTo || initial.sku || initial.isRenewal !== undefined || initial.hasSubscription !== undefined)
  );
  const [columns, setColumns] = useState<Set<ColumnId>>(() => loadColumns());
  const [showColumnPicker, setShowColumnPicker] = useState(false);

  // Debounce søk slik at vi ikke spør backend ved hvert tastetrykk.
  useEffect(() => {
    const t = setTimeout(() => {
      if (searchInput !== search) {
        setSearch(searchInput);
        setPage(1);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput, search]);

  const filters: UseOrdersListParams = useMemo(() => ({
    limit: pageSize,
    offset: (page - 1) * pageSize,
    search: search || undefined,
    sortBy,
    sortDir,
    status: statusFilter.length > 0 ? statusFilter : undefined,
    source: sourceFilter.length > 0 ? sourceFilter : undefined,
    kind: kindFilter.length > 0 ? kindFilter : undefined,
    displayCurrency: displayCurrencyFilter.length > 0 ? displayCurrencyFilter : undefined,
    campaign: campaign || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    sku: sku || undefined,
    customerType: customerType || undefined,
    isRenewal,
    hasSubscription,
  }), [pageSize, page, search, sortBy, sortDir, statusFilter, sourceFilter, kindFilter, displayCurrencyFilter, campaign, dateFrom, dateTo, sku, customerType, isRenewal, hasSubscription]);

  // URL-sync uten å gjøre full navigasjon.
  useEffect(() => {
    writeFiltersToUrl({ ...filters, page });
  }, [filters, page]);

  const ordersQ = useOrdersList(filters);
  const currencyBreakdownQ = useOrdersCurrencyBreakdown(filters);
  const statsQ = useOrderStats(30);

  // Task #932 — map valuta → antall ordrer (respekterer øvrige filtre, men
  // ikke selve valuta-filteret) for å vise et lite tellertall på chipsene.
  const currencyCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of currencyBreakdownQ.data?.rows ?? []) {
      if (!r.currency) continue;
      map.set(r.currency.toUpperCase(), Number(r.count ?? 0));
    }
    return map;
  }, [currencyBreakdownQ.data]);

  // Task #1442 — sum omsetning per visningsvaluta (uten konvertering). Vises
  // i et lite panel under chipsene slik at admin ser både volum og verdi
  // per valuta uten å måtte klikke seg inn på en valuta.
  const currencyRevenue = useMemo(() => {
    const rows: { currency: string; count: number; revenue: number }[] = [];
    for (const r of currencyBreakdownQ.data?.rows ?? []) {
      if (!r.currency) continue;
      rows.push({
        currency: r.currency.toUpperCase(),
        count: Number(r.count ?? 0),
        revenue: Number(r.revenue ?? 0),
      });
    }
    return rows.sort((a, b) => b.revenue - a.revenue);
  }, [currencyBreakdownQ.data]);

  const data = ordersQ.data;
  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const stats = statsQ.data;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const visibleFrom = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const visibleTo = Math.min(page * pageSize, total);

  const lateRisk = useMemo(() => {
    const cutoff = Date.now() - 48 * 60 * 60 * 1000;
    return rows.filter((o) => PENDING_STATUSES.has(o.status) && new Date(o.createdAt).getTime() < cutoff).length;
  }, [rows]);

  const resolveOrdre = useCallback((id: string): OrdreRecord | null => {
    const o = rows.find((x) => x.id === id);
    if (!o) return null;
    const navn = customerNameOf(o);
    // dbId = orders.id (UUID) — drawer-en bruker dette for å hente ekte
    // detaljer (linjer, tidslinje, betaling, adresse, kontakt) fra
    // /api/admin/orders/:id i stedet for mock-tabellen. Task #804.
    return { id: `#${o.orderNumber || o.id.slice(0, 6)}`, dbId: o.id, kunde: navn, tid: formatRelative(o.createdAt), belop: `kr ${formatNok(o.orderValue)}`, status: statusLabel(o.status), valuta: o.currency, visningsValuta: o.displayCurrency };
  }, [rows]);
  const [valgtOrdre, setValgtOrdre] = useOverlayParam<OrdreRecord>("ordre", resolveOrdre);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

  // Sort-knapp veksler retning hvis kolonnen allerede er aktiv, ellers setter
  // den ny kolonne med fornuftig default-retning.
  const sortClick = (col: AdminOrderSortBy) => {
    if (sortBy === col) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortBy(col);
      setSortDir(col === "createdAt" || col === "orderValue" || col === "fraudScore" ? "desc" : "asc");
    }
    setPage(1);
  };

  const sortIndicator = (col: AdminOrderSortBy) => {
    if (sortBy !== col) return null;
    return <span className="ml-1 text-[10px]">{sortDir === "asc" ? "▲" : "▼"}</span>;
  };

  const toggleArr = (curr: string[], v: string): string[] => curr.includes(v) ? curr.filter((x) => x !== v) : [...curr, v];

  const toggleColumn = (id: ColumnId) => {
    const col = ALL_COLUMNS.find((c) => c.id === id);
    if (col?.alwaysOn) return;
    const next = new Set(columns);
    if (next.has(id)) next.delete(id); else next.add(id);
    setColumns(next);
    saveColumns(next);
  };

  const resetFilters = () => {
    setSearch("");
    setSearchInput("");
    setSortBy("createdAt");
    setSortDir("desc");
    setStatusFilter([]);
    setSourceFilter([]);
    setKindFilter([]);
    setDisplayCurrencyFilter([]);
    setCampaign("");
    setDateFrom("");
    setDateTo("");
    setSku("");
    setCustomerType("");
    setIsRenewal(undefined);
    setHasSubscription(undefined);
    setPage(1);
  };

  const activeFilterCount = (statusFilter.length > 0 ? 1 : 0)
    + (sourceFilter.length > 0 ? 1 : 0)
    + (kindFilter.length > 0 ? 1 : 0)
    + (displayCurrencyFilter.length > 0 ? 1 : 0)
    + (campaign ? 1 : 0)
    + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0)
    + (sku ? 1 : 0)
    + (customerType ? 1 : 0)
    + (isRenewal !== undefined ? 1 : 0)
    + (hasSubscription !== undefined ? 1 : 0);

  return (
    <>
      <NerveShell
        activeHub="nettbutikk"
        brand="Royal Tan"
        productName="MATRIX"
        pageCrumbs={["Nettbutikk", "Ordre"]}
        pageTitle="Ordre"
        pageSubtitle={stats ? `${stats.totalOrders} ordre siste 30 dager — kr ${formatNok(stats.totalRevenue)} omsetning` : "Henter ordre…"}
        nav={nav}
        accent={accent}
        headerActions={
          <>
            <button onClick={() => exportCsv(filters)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-csv">↧ Eksporter CSV</button>
            {showManualOrderButton && (
              <button onClick={() => setShowNyOrdre(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-ordre">+ Ny manuell ordre</button>
            )}
            {platformMode && platformMode !== "hybrid" && (
              <span className="text-[11px] text-slate-500 self-center font-mono" data-testid="text-platform-mode-badge">{platformMode}</span>
            )}
          </>
        }
      >
        <HubTabs activeId="ordre" tabs={ORDRE_HUB_TABS} />
        <div>
          <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">Ordre</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
            {stats ? `${stats.pendingOrders} åpne, ${stats.completedOrders} fullført, ${stats.cancelledOrders} avbrutt` : "Henter statistikk…"}.
          </div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label="ÅPNE" value={stats ? String(stats.pendingOrders) : "—"} sub="ikke ferdig pakket" delta={stats ? `kr ${formatNok(stats.pendingRevenue)} pendende` : "henter…"} deltaTone={stats && stats.pendingOrders > 0 ? "up" : "neutral"} icon="$" />
          <KpiCard accent={accent} label="FULLFØRT 30 D" value={stats ? String(stats.completedOrders) : "—"} sub="leverte ordre" delta={stats ? `snitt kr ${formatNok(stats.averageOrderValue)}` : "henter…"} deltaTone="up" icon="↻" />
          <KpiCard accent={accent} label="OMSETNING 30 D" value={stats ? `kr ${formatNok(stats.totalRevenue)}` : "—"} sub="kun fullførte" delta={stats ? `${stats.totalOrders} ordre i alt` : ""} deltaTone="up" icon="▦" />
          <KpiCard accent={accent} label="SENT-LEVERANSE" value={data ? String(lateRisk) : "—"} sub="over 48 t i pendende (denne siden)" delta={lateRisk > 0 ? "krever handling" : "ingen forsinkelser"} deltaTone={lateRisk > 0 ? "down" : "up"} icon="!" />
        </div>

        <AiInsightRow
          items={[
            { tone: "advarsel", label: "ADVARSEL",
              text: ordersQ.isError ? "Ordredata utilgjengelig" : (lateRisk > 0 ? `${lateRisk} ordre over 48 timer i pending (denne siden)` : "Ingen forsinkelser i pending"),
              sub: ordersQ.isError ? `Feil: ${(ordersQ.error as Error).message}` : "Sjekk lager-bekreftelse og fraktstatus.", onClick: goto("lager"), testId: "ai-ordre-0" },
            { tone: "mulighet", label: "MULIGHET",
              text: total > 0 ? `${total} ordre matcher gjeldende filter` : "Ingen ordre matcher filter",
              sub: "Juster filtere for å snevre eller utvide søket.", onClick: () => undefined, testId: "ai-ordre-1" },
          ]}
        />

        <Card title="Ordre" subtitle={`Side ${page} av ${totalPages} — viser ${visibleFrom}–${visibleTo} av ${total}`} className="col-span-12"
          action={
            <div className="flex items-center gap-2">
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Søk navn, e-post, telefon, ordrenr, produkt…"
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-72 focus:outline-none focus:border-slate-400"
                data-testid="input-search"
              />
              <button
                onClick={() => setShowAdvanced((v) => !v)}
                className={`text-[11px] px-2.5 py-1 rounded-md border ${showAdvanced || activeFilterCount > 0 ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid="btn-toggle-advanced"
              >
                Filtere{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </button>
              <div className="relative">
                <button onClick={() => setShowColumnPicker((v) => !v)} className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50" data-testid="btn-columns">Kolonner</button>
                {showColumnPicker && (
                  <div className="absolute right-0 top-full mt-1 z-10 w-56 bg-white border border-slate-200 rounded-md shadow-lg p-2" data-testid="popover-columns">
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase px-1 pb-1">Vis kolonner</div>
                    {ALL_COLUMNS.map((c) => (
                      <label key={c.id} className={`flex items-center gap-2 px-2 py-1 text-xs rounded hover:bg-slate-50 ${c.alwaysOn ? "opacity-50" : "cursor-pointer"}`}>
                        <input type="checkbox" checked={columns.has(c.id)} disabled={c.alwaysOn} onChange={() => toggleColumn(c.id)} data-testid={`checkbox-col-${c.id}`} />
                        <span>{c.label}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          }
        >
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Status:</div>
            {STATUS_OPTIONS.map((s) => (
              <button
                key={s.value}
                onClick={() => { setStatusFilter((c) => toggleArr(c, s.value)); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${statusFilter.includes(s.value) ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-status-${s.value}`}
              >{s.label}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Kilde:</div>
            {SOURCE_OPTIONS.map((s) => (
              <button
                key={s.value}
                onClick={() => { setSourceFilter((c) => toggleArr(c, s.value)); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${sourceFilter.includes(s.value) ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-source-${s.value}`}
              >{s.label}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Type:</div>
            {([
              { v: "online", l: "Online" },
              { v: "manual", l: "Manuell" },
              { v: "draft", l: "Draft" },
              { v: "b2b", l: "B2B" },
            ] as const).map((k) => (
              <button
                key={k.v}
                onClick={() => { setKindFilter((c) => toggleArr(c, k.v)); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${kindFilter.includes(k.v) ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-kind-${k.v}`}
              >{k.l}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Valuta:</div>
            {DISPLAY_CURRENCY_OPTIONS.map((c) => {
              const count = currencyCounts.get(c.value) ?? 0;
              const isSelected = displayCurrencyFilter.includes(c.value);
              const isEmpty = count === 0 && !isSelected;
              // Task #932 — chips med 0 ordrer rendres dimmet (men fortsatt
              // klikkbare så admin kan «slå av» et utvalg igjen).
              return (
                <button
                  key={c.value}
                  onClick={() => { setDisplayCurrencyFilter((curr) => toggleArr(curr, c.value)); setPage(1); }}
                  className={`text-[11px] px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${isSelected ? `${accent.soft} ${accent.text} border-transparent` : isEmpty ? "border-slate-200 text-slate-300 hover:bg-slate-50" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  data-testid={`chip-display-currency-${c.value}`}
                  title={`${c.label} · ${count} ordre${count === 1 ? "" : "r"}`}
                >
                  <span>{c.label}</span>
                  <span
                    className={`tabular-nums text-[10px] ${isSelected ? "opacity-80" : isEmpty ? "text-slate-300" : "text-slate-400"}`}
                    data-testid={`text-currency-count-${c.value}`}
                  >· {count}</span>
                </button>
              );
            })}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Kunde:</div>
            {([
              { v: "new", l: "Nye" },
              { v: "returning", l: "Retur" },
              { v: "subscriber", l: "Abo" },
            ] as const).map((c) => (
              <button
                key={c.v}
                onClick={() => { setCustomerType(customerType === c.v ? "" : c.v); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${customerType === c.v ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-customertype-${c.v}`}
              >{c.l}</button>
            ))}
            {activeFilterCount > 0 && (
              <button onClick={resetFilters} className="ml-auto text-[11px] text-slate-500 hover:text-slate-700 underline" data-testid="btn-reset-filters">Nullstill</button>
            )}
          </div>

          {/* Task #1442 — Omsetning per visningsvaluta (uten konvertering).
              Speiler øvrige aktive filtre via samme breakdown-spørring som
              chipsene over, så admin ser både volum og verdi per valuta. */}
          {currencyRevenue.length > 0 && (
            <div
              className="mb-3 px-3 py-2 rounded-md border border-slate-100 bg-slate-50/60 flex flex-wrap items-center gap-x-4 gap-y-1"
              data-testid="panel-currency-revenue"
            >
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Omsetning per valuta:</div>
              {currencyRevenue.map((r) => (
                <div
                  key={r.currency}
                  className="text-[11px] text-slate-600 inline-flex items-baseline gap-1"
                  data-testid={`currency-revenue-${r.currency}`}
                  title={`${r.count} ordre${r.count === 1 ? "" : "r"} i ${r.currency} (uten valutakonvertering)`}
                >
                  <span className="font-medium text-slate-700">{r.currency}</span>
                  <span className="tabular-nums" data-testid={`text-currency-revenue-${r.currency}`}>
                    {formatNok(r.revenue)}
                  </span>
                  <span className="text-slate-400">· {r.count}</span>
                </div>
              ))}
            </div>
          )}

          {showAdvanced && (
            <div className="grid grid-cols-6 gap-2 mb-3 p-3 bg-slate-50 rounded-md border border-slate-100">
              <label className="text-[11px] text-slate-600 col-span-2">
                Kampanje
                <input value={campaign} onChange={(e) => { setCampaign(e.target.value); setPage(1); }} placeholder="utm_campaign inneholder…" className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-campaign" />
              </label>
              <label className="text-[11px] text-slate-600">
                Dato fra
                <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-date-from" />
              </label>
              <label className="text-[11px] text-slate-600">
                Dato til
                <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-date-to" />
              </label>
              <label className="text-[11px] text-slate-600">
                SKU
                <input value={sku} onChange={(e) => { setSku(e.target.value); setPage(1); }} placeholder="produkt-SKU" className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-sku" />
              </label>
              <label className="text-[11px] text-slate-600">
                Fornyelse
                <select
                  value={isRenewal === undefined ? "" : isRenewal ? "true" : "false"}
                  onChange={(e) => { const v = e.target.value; setIsRenewal(v === "" ? undefined : v === "true"); setPage(1); }}
                  className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1"
                  data-testid="select-renewal"
                >
                  <option value="">Begge</option>
                  <option value="true">Ja</option>
                  <option value="false">Nei</option>
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                Har abo
                <select
                  value={hasSubscription === undefined ? "" : hasSubscription ? "true" : "false"}
                  onChange={(e) => { const v = e.target.value; setHasSubscription(v === "" ? undefined : v === "true"); setPage(1); }}
                  className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1"
                  data-testid="select-has-subscription"
                >
                  <option value="">Begge</option>
                  <option value="true">Ja</option>
                  <option value="false">Nei</option>
                </select>
              </label>
            </div>
          )}

          {ordersQ.isLoading && !data && <StateNote testId="state-ordre-loading">Henter ordre fra databasen…</StateNote>}
          {ordersQ.isError && <StateNote testId="state-ordre-error">Kunne ikke hente ordre: {String((ordersQ.error as Error).message)}</StateNote>}
          {data && rows.length === 0 && (
            <StateNote testId="state-ordre-empty">Ingen ordre matcher gjeldende filter.</StateNote>
          )}

          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    {columns.has("ordre") && <th className="text-left py-2">#</th>}
                    {columns.has("tid") && <th className="text-left">
                      <button onClick={() => sortClick("createdAt")} className="hover:text-slate-700" data-testid="btn-sort-tid">Tid{sortIndicator("createdAt")}</button>
                    </th>}
                    {columns.has("kunde") && <th className="text-left">
                      <button onClick={() => sortClick("customer")} className="hover:text-slate-700" data-testid="btn-sort-kunde">Kunde{sortIndicator("customer")}</button>
                    </th>}
                    {columns.has("kundetype") && <th className="text-left">Type</th>}
                    {columns.has("produkt") && <th className="text-left">Produkt</th>}
                    {columns.has("linjer") && <th className="text-left">Linjer</th>}
                    {columns.has("belop") && <th className="text-right">
                      <button onClick={() => sortClick("orderValue")} className="hover:text-slate-700" data-testid="btn-sort-belop">Beløp{sortIndicator("orderValue")}</button>
                    </th>}
                    {columns.has("valuta") && <th className="text-left pl-4">
                      <button onClick={() => sortClick("displayCurrency")} className="hover:text-slate-700" data-testid="btn-sort-display-currency">Visningsvaluta{sortIndicator("displayCurrency")}</button>
                    </th>}
                    {columns.has("status") && <th className="text-left pl-4">
                      <button onClick={() => sortClick("status")} className="hover:text-slate-700" data-testid="btn-sort-status">Status{sortIndicator("status")}</button>
                    </th>}
                    {columns.has("kilde") && <th className="text-left">Kilde</th>}
                    {columns.has("kampanje") && <th className="text-left">Kampanje</th>}
                    {columns.has("fraud") && <th className="text-right">
                      <button onClick={() => sortClick("fraudScore")} className="hover:text-slate-700" data-testid="btn-sort-fraud">Fraud{sortIndicator("fraudScore")}</button>
                    </th>}
                    {columns.has("plattform") && <th className="text-center">Plattform</th>}
                    {columns.has("handling") && <th className="text-right">Handling</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => {
                    const display = `#${o.orderNumber || o.id.slice(0, 6).toUpperCase()}`;
                    const lab = statusLabel(o.status);
                    const navn = customerNameOf(o);
                    const linjer = o.itemCount ? `${o.itemCount}` : "—";
                    const plat = platformOf(o);
                    const productLabel = o.primaryProductName
                      ? (o.itemCount > 1 ? `${o.primaryProductName} +${o.itemCount - 1}` : o.primaryProductName)
                      : "—";
                    const kilde = o.utmSource || (o.sourceKind === "wordpress_woocommerce" ? "woo" : "direkte");
                    const fraud = o.compositeFraudScore ?? o.fraudScore ?? 0;
                    const fraudTone = fraud >= 70 ? "text-red-600" : fraud >= 40 ? "text-amber-600" : "text-slate-500";
                    const activate = () => setValgtOrdre({ id: display, dbId: o.id, kunde: navn, tid: formatRelative(o.createdAt), belop: `kr ${formatNok(o.orderValue)}`, status: lab, valuta: o.currency, visningsValuta: o.displayCurrency }, o.id);
                    return (
                      <tr key={o.id} className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100" onClick={activate} {...rowKeyboardProps(activate)} aria-label={`Åpne ordre ${display}`} data-testid={`row-ordre-${o.id.slice(0, 8)}`}>
                        {columns.has("ordre") && <td className="py-2.5 font-medium text-slate-800 tabular-nums">{display}</td>}
                        {columns.has("tid") && <td className="text-slate-500 text-xs whitespace-nowrap">{formatRelative(o.createdAt)}</td>}
                        {columns.has("kunde") && <td className="text-slate-800">{navn}{o.isRenewal && <span className="ml-1 text-[10px] text-slate-400">↻</span>}</td>}
                        {columns.has("kundetype") && <td><StatusPill tone={customerTypeTone(o.customerType)}>{customerTypeLabel(o.customerType)}</StatusPill></td>}
                        {columns.has("produkt") && (
                          <td className="text-slate-700 text-xs max-w-[260px]" title={o.items.map((i) => `${i.productName} ×${i.quantity}`).join(", ")}>
                            <div className="flex items-center gap-2">
                              <ProductThumb url={o.primaryImageUrl ?? o.items[0]?.primaryImageUrl ?? null} name={o.primaryProductName} fallbackKey={o.primarySku ?? o.primaryProductSlug} testIdPrefix="ordre-prod" testIdSuffix={o.id.slice(0, 8)} />
                              <span className="truncate">{productLabel}</span>
                            </div>
                          </td>
                        )}
                        {columns.has("linjer") && <td className="text-slate-500 text-xs tabular-nums">{linjer}</td>}
                        {columns.has("belop") && <td className="text-right font-semibold tabular-nums">kr {formatNok(o.orderValue)}</td>}
                        {columns.has("valuta") && (
                          <td className="pl-4 text-slate-600 text-xs tabular-nums" data-testid={`text-display-currency-${o.id.slice(0, 8)}`}>{o.displayCurrency ?? "—"}</td>
                        )}
                        {columns.has("status") && <td className="pl-4"><StatusPill tone={statusTone(o.status)}>{lab}</StatusPill></td>}
                        {columns.has("kilde") && <td className="text-slate-600 text-xs">{kilde}</td>}
                        {columns.has("kampanje") && <td className="text-slate-500 text-xs max-w-[160px] truncate" title={o.utmCampaign ?? ""}>{o.utmCampaign ?? "—"}</td>}
                        {columns.has("fraud") && <td className={`text-right text-xs tabular-nums ${fraudTone}`}>{fraud > 0 ? fraud.toFixed(0) : "—"}</td>}
                        {columns.has("plattform") && (
                          <td className="text-center">
                            <span className={`inline-grid place-items-center w-5 h-5 rounded text-[10px] font-bold text-white ${plat === "S" ? "bg-[#95BF47]" : "bg-[#7F54B3]"}`}>{plat}</span>
                          </td>
                        )}
                        {columns.has("handling") && (
                          <td className="text-right">
                            <button onClick={(e) => { e.stopPropagation(); activate(); }} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-vis-${o.id.slice(0, 8)}`}>Vis →</button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <span>Side per side:</span>
              <select
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                className="border border-slate-200 rounded px-1.5 py-0.5"
                data-testid="select-page-size"
              >
                {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(1)} disabled={page === 1} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-first">«</button>
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-prev">‹</button>
              <span className="px-2 tabular-nums" data-testid="text-page-indicator">{page} / {totalPages}</span>
              <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-next">›</button>
              <button onClick={() => setPage(totalPages)} disabled={page >= totalPages} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-last">»</button>
            </div>
          </div>
        </Card>
      </NerveShell>
      {showNyOrdre && <NyOrdreModalOverlay onClose={() => setShowNyOrdre(false)} />}
      {valgtOrdre && <OrdreDetaljDrawerOverlay record={valgtOrdre} onClose={() => setValgtOrdre(null)} />}
    </>
  );
}
