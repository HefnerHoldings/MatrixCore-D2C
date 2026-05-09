import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "./_shell";
import { NyOrdreModalOverlay } from "./NyOrdreModal";
import { OrdreDetaljDrawerOverlay, OrdreRecord } from "./OrdreDetaljDrawer";
import { ProduktDetaljDrawerOverlay, ProduktRecord, buildProduktRecord } from "./ProduktDetaljDrawer";
import { ProductThumb } from "./_thumb";
import { HubTabs, ORDRE_HUB_TABS } from "./HubTabs";
import { useOverlayParam } from "./useOverlayParam";
import {
  useOrdersList,
  useOrdersCurrencyBreakdown,
  useOrderStats,
  formatOreAsKr,
  formatRelative,
  rowKeyboardProps,
  buildOrdersListQuery,
  usePrefetchOrderDetail,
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

type StatusLabelKey = "new" | "processing" | "shipped" | "delivered" | "returned" | "cancelled";

function statusLabelKey(s: string): StatusLabelKey {
  if (s === "pending") return "new";
  if (s === "woo_created" || s === "processing") return "processing";
  if (s === "shipped") return "shipped";
  if (s === "completed" || s === "delivered") return "delivered";
  if (s === "refunded") return "returned";
  if (CANCELLED_STATUSES.has(s)) return "cancelled";
  return "processing";
}

function statusTone(s: string): "info" | "warn" | "ok" | "neutral" | "crit" {
  if (s === "pending") return "info";
  if (s === "woo_created" || s === "processing") return "warn";
  if (s === "shipped") return "ok";
  if (s === "completed" || s === "delivered") return "neutral";
  if (CANCELLED_STATUSES.has(s)) return "crit";
  return "neutral";
}

function customerNameOf(o: AdminOrderRow, unknownLabel = "Ukjent"): string {
  const full = [o.firstName, o.lastName].filter(Boolean).join(" ").trim();
  return full || o.email || o.phone || unknownLabel;
}

function platformOf(o: AdminOrderRow): "S" | "W" {
  return (o.sourceKind && o.sourceKind.toLowerCase().includes("woo")) ? "W" : "S";
}

type CustomerTypeKey = "subscriber" | "returning" | "new" | "unknown";

function customerTypeLabelKey(t: AdminOrderRow["customerType"]): CustomerTypeKey {
  if (t === "subscriber") return "subscriber";
  if (t === "returning") return "returning";
  if (t === "new") return "new";
  return "unknown";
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

const ALL_COLUMNS: { id: ColumnId; defaultOn: boolean; alwaysOn?: boolean }[] = [
  { id: "ordre",     defaultOn: true,  alwaysOn: true },
  { id: "tid",       defaultOn: true },
  { id: "kunde",     defaultOn: true,  alwaysOn: true },
  { id: "kundetype", defaultOn: true },
  { id: "produkt",   defaultOn: true },
  { id: "linjer",    defaultOn: false },
  { id: "belop",     defaultOn: true },
  { id: "valuta",    defaultOn: false },
  { id: "status",    defaultOn: true },
  { id: "kilde",     defaultOn: true },
  { id: "kampanje",  defaultOn: false },
  { id: "fraud",     defaultOn: false },
  { id: "plattform", defaultOn: false },
  { id: "handling",  defaultOn: true,  alwaysOn: true },
];

function columnLabel(t: (key: string) => string, id: ColumnId): string {
  if (id === "ordre") return "#";
  return t(`orders.columns.${id}`);
}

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

const STATUS_OPTIONS: { value: string; key: string }[] = [
  { value: "pending", key: "pending" },
  { value: "processing", key: "processing" },
  { value: "woo_created", key: "woo_created" },
  { value: "shipped", key: "shipped" },
  { value: "completed", key: "completed" },
  { value: "delivered", key: "delivered" },
  { value: "refunded", key: "refunded" },
  { value: "cancelled", key: "cancelled" },
  { value: "failed", key: "failed" },
  { value: "fraud_held", key: "fraud_held" },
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

const SOURCE_OPTIONS: { value: string; key: string }[] = [
  { value: "direct", key: "direct" },
  { value: "google", key: "google" },
  { value: "facebook", key: "facebook" },
  { value: "instagram", key: "instagram" },
  { value: "tiktok", key: "tiktok" },
  { value: "email", key: "email" },
  { value: "youtube", key: "youtube" },
  { value: "snapchat", key: "snapchat" },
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
async function exportCsv(
  filters: UseOrdersListParams,
  msgs: { exportFailed: string; truncated: (rows: string, total: string) => string },
) {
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
    if (!res.ok) throw new Error(`${msgs.exportFailed}: ${res.status}`);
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
    alert(msgs.truncated(allRows.length.toLocaleString("nb-NO"), total.toLocaleString("nb-NO")));
  }
}

export default function Ordre() {
  const { t } = useTranslation();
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
  const columnPickerRef = useRef<HTMLDivElement | null>(null);
  const columnPickerButtonRef = useRef<HTMLButtonElement | null>(null);
  const prefetchOrderDetail = usePrefetchOrderDetail();
  const prefetchTimerRef = useRef<number | null>(null);
  const prefetchedRef = useRef<Set<string>>(new Set());

  // Task #1865 — debounced hover/focus prefetch av ordre-detalj. 300 ms
  // debouncing demper støy fra rask musbevegelse over rader, og en lokal
  // dedup-set sørger for at vi ikke spør samme ordre flere ganger pr.
  // sesjon (TanStack-cachen håndterer videre dedup).
  const schedulePrefetch = useCallback((dbId: string) => {
    if (!dbId || prefetchedRef.current.has(dbId)) return;
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
    }
    prefetchTimerRef.current = window.setTimeout(() => {
      prefetchTimerRef.current = null;
      if (prefetchedRef.current.has(dbId)) return;
      prefetchedRef.current.add(dbId);
      void prefetchOrderDetail(dbId);
    }, 300);
  }, [prefetchOrderDetail]);
  const cancelPrefetch = useCallback(() => {
    if (prefetchTimerRef.current !== null) {
      window.clearTimeout(prefetchTimerRef.current);
      prefetchTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => cancelPrefetch(), [cancelPrefetch]);

  // Lukk kolonne-velgeren ved klikk utenfor og ved Escape, og gi den
  // korrekt menu-rolle for skjermlesere.
  useEffect(() => {
    if (!showColumnPicker) return;
    const onDown = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (
        columnPickerRef.current?.contains(target!) ||
        columnPickerButtonRef.current?.contains(target!)
      ) return;
      setShowColumnPicker(false);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setShowColumnPicker(false);
        columnPickerButtonRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [showColumnPicker]);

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

  const unknownCustomer = t("orders.customerLabels.unknown");
  const resolveOrdre = useCallback((id: string): OrdreRecord | null => {
    const o = rows.find((x) => x.id === id);
    if (!o) return null;
    const navn = customerNameOf(o, unknownCustomer);
    // dbId = orders.id (UUID) — drawer-en bruker dette for å hente ekte
    // detaljer (linjer, tidslinje, betaling, adresse, kontakt) fra
    // /api/admin/orders/:id i stedet for mock-tabellen. Task #804.
    return { id: `#${o.orderNumber || o.id.slice(0, 6)}`, dbId: o.id, kunde: navn, tid: formatRelative(o.createdAt), belop: `kr ${formatOreAsKr(o.orderValue)}`, status: t(`orders.statusLabel.${statusLabelKey(o.status)}`), valuta: o.currency, visningsValuta: o.displayCurrency };
  }, [rows, t, unknownCustomer]);
  const [valgtOrdre, setValgtOrdre] = useOverlayParam<OrdreRecord>("ordre", resolveOrdre);
  // Task #1600 — produkt-drawer kan åpnes ved å klikke på produkt-thumbnailen
  // i ordre-raden uten å trigge selve rad-onClick (som åpner ordre-drawer).
  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const o = rows.find((x) => (x.primarySku ?? x.primaryProductSlug) === id);
    if (!o || !o.primaryProductName) return null;
    return buildProduktRecord({
      id,
      navn: o.primaryProductName,
      sku: o.primarySku ?? o.primaryProductSlug ?? id,
      pris: `kr ${formatOreAsKr(o.orderValue)}`,
    });
  }, [rows]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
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
        pageCrumbs={[t("orders.crumbStore"), t("orders.crumbOrders")]}
        pageTitle={t("orders.pageTitle")}
        pageSubtitle={stats ? t("orders.subtitleStats", { total: stats.totalOrders, revenue: formatOreAsKr(stats.totalRevenue) }) : t("orders.subtitleLoading")}
        nav={nav}
        accent={accent}
        headerActions={
          <>
            <button onClick={() => exportCsv(filters, { exportFailed: t("orders.exportFailed"), truncated: (rows, total) => t("orders.exportTruncated", { rows, total }) })} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-csv">{t("orders.exportCsv")}</button>
            {showManualOrderButton && (
              <button onClick={() => setShowNyOrdre(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-ny-ordre">{t("orders.newManualOrder")}</button>
            )}
            {platformMode && platformMode !== "hybrid" && (
              <span className="text-[11px] text-slate-500 self-center font-mono" data-testid="text-platform-mode-badge">{platformMode}</span>
            )}
          </>
        }
      >
        <HubTabs activeId="ordre" tabs={ORDRE_HUB_TABS} />
        <div>
          <div className="text-[22px] font-semibold text-slate-900" data-testid="text-page-title">{t("orders.pageTitle")}</div>
          <div className="text-sm text-slate-500 mt-0.5" data-testid="text-summary">
            {stats ? t("orders.summary", { pending: stats.pendingOrders, completed: stats.completedOrders, cancelled: stats.cancelledOrders }) : t("orders.summaryLoading")}.
          </div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <KpiCard accent={accent} label={t("orders.kpi.open")} value={stats ? String(stats.pendingOrders) : "—"} sub={t("orders.kpi.openSub")} delta={stats ? t("orders.kpi.openDelta", { amount: formatOreAsKr(stats.pendingRevenue) }) : t("orders.kpi.fetching")} deltaTone={stats && stats.pendingOrders > 0 ? "up" : "neutral"} icon="$" />
          <KpiCard accent={accent} label={t("orders.kpi.completed")} value={stats ? String(stats.completedOrders) : "—"} sub={t("orders.kpi.completedSub")} delta={stats ? t("orders.kpi.completedDelta", { amount: formatOreAsKr(stats.averageOrderValue) }) : t("orders.kpi.fetching")} deltaTone="up" icon="↻" />
          <KpiCard accent={accent} label={t("orders.kpi.revenue")} value={stats ? `kr ${formatOreAsKr(stats.totalRevenue)}` : "—"} sub={t("orders.kpi.revenueSub")} delta={stats ? t("orders.kpi.revenueDelta", { count: stats.totalOrders }) : ""} deltaTone="up" icon="▦" />
          <KpiCard accent={accent} label={t("orders.kpi.lateRisk")} value={data ? String(lateRisk) : "—"} sub={t("orders.kpi.lateRiskSub")} delta={lateRisk > 0 ? t("orders.kpi.lateRiskAction") : t("orders.kpi.lateRiskOk")} deltaTone={lateRisk > 0 ? "down" : "up"} icon="!" />
        </div>

        <AiInsightRow
          items={[
            { tone: "advarsel", label: t("orders.insight.warningLabel"),
              text: ordersQ.isError ? t("orders.insight.warningUnavailable") : (lateRisk > 0 ? t("orders.insight.warningLate", { count: lateRisk }) : t("orders.insight.warningOk")),
              sub: ordersQ.isError ? `${t("orders.insight.errorPrefix")}: ${(ordersQ.error as Error).message}` : t("orders.insight.warningSub"), onClick: goto("lager"), testId: "ai-ordre-0" },
            { tone: "mulighet", label: t("orders.insight.opportunityLabel"),
              text: total > 0 ? t("orders.insight.opportunityMatch", { count: total }) : t("orders.insight.opportunityNoMatch"),
              sub: t("orders.insight.opportunitySub"), onClick: () => undefined, testId: "ai-ordre-1" },
          ]}
        />

        <Card title={t("orders.tableTitle")} subtitle={t("orders.tableSubtitle", { page, total: totalPages, from: visibleFrom, to: visibleTo, count: total })} className="col-span-12"
          action={
            <div className="flex items-center gap-2">
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("orders.searchPlaceholder")}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-72 focus:outline-none focus:border-slate-400"
                data-testid="input-search"
              />
              <button
                onClick={() => setShowAdvanced((v) => !v)}
                className={`text-[11px] px-2.5 py-1 rounded-md border ${showAdvanced || activeFilterCount > 0 ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid="btn-toggle-advanced"
              >
                {t("orders.filtersBtn")}{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </button>
              <div className="relative">
                <button
                  ref={columnPickerButtonRef}
                  onClick={() => setShowColumnPicker((v) => !v)}
                  className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50"
                  data-testid="btn-columns"
                  aria-haspopup="menu"
                  aria-expanded={showColumnPicker}
                  aria-controls="popover-columns"
                >{t("orders.columnsBtn")}</button>
                {showColumnPicker && (
                  <div
                    ref={columnPickerRef}
                    id="popover-columns"
                    role="menu"
                    aria-label={t("orders.showColumns")}
                    className="absolute right-0 top-full mt-1 z-10 w-56 bg-white border border-slate-200 rounded-md shadow-lg p-2"
                    data-testid="popover-columns"
                  >
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase px-1 pb-1">{t("orders.showColumns")}</div>
                    {ALL_COLUMNS.map((c) => (
                      <label
                        key={c.id}
                        role="menuitemcheckbox"
                        aria-checked={columns.has(c.id)}
                        className={`flex items-center gap-2 px-2 py-1 text-xs rounded hover:bg-slate-50 ${c.alwaysOn ? "opacity-50" : "cursor-pointer"}`}
                      >
                        <input type="checkbox" checked={columns.has(c.id)} disabled={c.alwaysOn} onChange={() => toggleColumn(c.id)} data-testid={`checkbox-col-${c.id}`} />
                        <span>{columnLabel(t, c.id)}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            </div>
          }
        >
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.filterStatus")}</div>
            {STATUS_OPTIONS.map((s) => (
              <button
                key={s.value}
                onClick={() => { setStatusFilter((c) => toggleArr(c, s.value)); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${statusFilter.includes(s.value) ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-status-${s.value}`}
              >{t(`orders.statusOptions.${s.key}`)}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.filterSource")}</div>
            {SOURCE_OPTIONS.map((s) => (
              <button
                key={s.value}
                onClick={() => { setSourceFilter((c) => toggleArr(c, s.value)); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${sourceFilter.includes(s.value) ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-source-${s.value}`}
              >{t(`orders.sourceOptions.${s.key}`)}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.filterType")}</div>
            {(["online", "manual", "draft", "b2b"] as const).map((k) => (
              <button
                key={k}
                onClick={() => { setKindFilter((c) => toggleArr(c, k)); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${kindFilter.includes(k) ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-kind-${k}`}
              >{t(`orders.kindOptions.${k}`)}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.filterCurrency")}</div>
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
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.filterCustomer")}</div>
            {(["new", "returning", "subscriber"] as const).map((c) => (
              <button
                key={c}
                onClick={() => { setCustomerType(customerType === c ? "" : c); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${customerType === c ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-customertype-${c}`}
              >{t(`orders.customerTypeOptions.${c}`)}</button>
            ))}
            {activeFilterCount > 0 && (
              <button onClick={resetFilters} className="ml-auto text-[11px] text-slate-500 hover:text-slate-700 underline" data-testid="btn-reset-filters">{t("orders.resetFilters")}</button>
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
              <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.currencyRevenue")}</div>
              {currencyRevenue.map((r) => (
                <div
                  key={r.currency}
                  className="text-[11px] text-slate-600 inline-flex items-baseline gap-1"
                  data-testid={`currency-revenue-${r.currency}`}
                  title={`${r.count} ordre${r.count === 1 ? "" : "r"} i ${r.currency} (uten valutakonvertering)`}
                >
                  <span className="font-medium text-slate-700">{r.currency}</span>
                  <span className="tabular-nums" data-testid={`text-currency-revenue-${r.currency}`}>
                    {formatOreAsKr(r.revenue)}
                  </span>
                  <span className="text-slate-400">· {r.count}</span>
                </div>
              ))}
            </div>
          )}

          {showAdvanced && (
            <div className="grid grid-cols-6 gap-2 mb-3 p-3 bg-slate-50 rounded-md border border-slate-100">
              <label className="text-[11px] text-slate-600 col-span-2">
                {t("orders.advanced.campaign")}
                <input value={campaign} onChange={(e) => { setCampaign(e.target.value); setPage(1); }} placeholder={t("orders.advanced.campaignPlaceholder")} className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-campaign" />
              </label>
              <label className="text-[11px] text-slate-600">
                {t("orders.advanced.dateFrom")}
                <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-date-from" />
              </label>
              <label className="text-[11px] text-slate-600">
                {t("orders.advanced.dateTo")}
                <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-date-to" />
              </label>
              <label className="text-[11px] text-slate-600">
                {t("orders.advanced.sku")}
                <input value={sku} onChange={(e) => { setSku(e.target.value); setPage(1); }} placeholder={t("orders.advanced.skuPlaceholder")} className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1" data-testid="input-sku" />
              </label>
              <label className="text-[11px] text-slate-600">
                {t("orders.advanced.renewal")}
                <select
                  value={isRenewal === undefined ? "" : isRenewal ? "true" : "false"}
                  onChange={(e) => { const v = e.target.value; setIsRenewal(v === "" ? undefined : v === "true"); setPage(1); }}
                  className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1"
                  data-testid="select-renewal"
                >
                  <option value="">{t("orders.advanced.both")}</option>
                  <option value="true">{t("orders.advanced.yes")}</option>
                  <option value="false">{t("orders.advanced.no")}</option>
                </select>
              </label>
              <label className="text-[11px] text-slate-600">
                {t("orders.advanced.hasSubscription")}
                <select
                  value={hasSubscription === undefined ? "" : hasSubscription ? "true" : "false"}
                  onChange={(e) => { const v = e.target.value; setHasSubscription(v === "" ? undefined : v === "true"); setPage(1); }}
                  className="mt-0.5 w-full text-sm border border-slate-200 rounded px-2 py-1"
                  data-testid="select-has-subscription"
                >
                  <option value="">{t("orders.advanced.both")}</option>
                  <option value="true">{t("orders.advanced.yes")}</option>
                  <option value="false">{t("orders.advanced.no")}</option>
                </select>
              </label>
            </div>
          )}

          {ordersQ.isLoading && !data && <StateNote testId="state-ordre-loading">{t("orders.state.loading")}</StateNote>}
          {ordersQ.isError && <StateNote testId="state-ordre-error">{t("orders.state.errorPrefix")} {String((ordersQ.error as Error).message)}</StateNote>}
          {data && rows.length === 0 && (
            <StateNote testId="state-ordre-empty">{t("orders.state.empty")}</StateNote>
          )}

          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    {columns.has("ordre") && <th className="text-left py-2">#</th>}
                    {columns.has("tid") && <th className="text-left">
                      <button onClick={() => sortClick("createdAt")} className="hover:text-slate-700" data-testid="btn-sort-tid">{t("orders.columns.tid")}{sortIndicator("createdAt")}</button>
                    </th>}
                    {columns.has("kunde") && <th className="text-left">
                      <button onClick={() => sortClick("customer")} className="hover:text-slate-700" data-testid="btn-sort-kunde">{t("orders.columns.kunde")}{sortIndicator("customer")}</button>
                    </th>}
                    {columns.has("kundetype") && <th className="text-left">{t("orders.columns.type")}</th>}
                    {columns.has("produkt") && <th className="text-left">{t("orders.columns.produkt")}</th>}
                    {columns.has("linjer") && <th className="text-left">{t("orders.columns.linjer")}</th>}
                    {columns.has("belop") && <th className="text-right">
                      <button onClick={() => sortClick("orderValue")} className="hover:text-slate-700" data-testid="btn-sort-belop">{t("orders.columns.belop")}{sortIndicator("orderValue")}</button>
                    </th>}
                    {columns.has("valuta") && <th className="text-left pl-4">
                      <button onClick={() => sortClick("displayCurrency")} className="hover:text-slate-700" data-testid="btn-sort-display-currency">{t("orders.columns.valuta")}{sortIndicator("displayCurrency")}</button>
                    </th>}
                    {columns.has("status") && <th className="text-left pl-4">
                      <button onClick={() => sortClick("status")} className="hover:text-slate-700" data-testid="btn-sort-status">{t("orders.columns.status")}{sortIndicator("status")}</button>
                    </th>}
                    {columns.has("kilde") && <th className="text-left">{t("orders.columns.kilde")}</th>}
                    {columns.has("kampanje") && <th className="text-left">{t("orders.columns.kampanje")}</th>}
                    {columns.has("fraud") && <th className="text-right">
                      <button onClick={() => sortClick("fraudScore")} className="hover:text-slate-700" data-testid="btn-sort-fraud">{t("orders.columns.fraud")}{sortIndicator("fraudScore")}</button>
                    </th>}
                    {columns.has("plattform") && <th className="text-center">{t("orders.columns.plattform")}</th>}
                    {columns.has("handling") && <th className="text-right">{t("orders.columns.handling")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => {
                    const display = `#${o.orderNumber || o.id.slice(0, 6).toUpperCase()}`;
                    const lab = t(`orders.statusLabel.${statusLabelKey(o.status)}`);
                    const navn = customerNameOf(o, unknownCustomer);
                    const linjer = o.itemCount ? `${o.itemCount}` : "—";
                    const plat = platformOf(o);
                    const productLabel = o.primaryProductName
                      ? (o.itemCount > 1 ? `${o.primaryProductName} +${o.itemCount - 1}` : o.primaryProductName)
                      : "—";
                    const kilde = o.utmSource || (o.sourceKind === "wordpress_woocommerce" ? "woo" : "direkte");
                    const fraud = o.compositeFraudScore ?? o.fraudScore ?? 0;
                    const fraudTone = fraud >= 70 ? "text-red-600" : fraud >= 40 ? "text-amber-600" : "text-slate-500";
                    const activate = () => setValgtOrdre({ id: display, dbId: o.id, kunde: navn, tid: formatRelative(o.createdAt), belop: `kr ${formatOreAsKr(o.orderValue)}`, status: lab, valuta: o.currency, visningsValuta: o.displayCurrency }, o.id);
                    return (
                      <tr
                        key={o.id}
                        className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100"
                        onClick={activate}
                        onMouseEnter={() => schedulePrefetch(o.id)}
                        onMouseLeave={cancelPrefetch}
                        onFocus={() => schedulePrefetch(o.id)}
                        onBlur={cancelPrefetch}
                        {...rowKeyboardProps(activate)}
                        aria-label={t("orders.openOrderAria", { id: display })}
                        data-testid={`row-ordre-${o.id.slice(0, 8)}`}
                      >
                        {columns.has("ordre") && <td className="py-2.5 font-medium text-slate-800 tabular-nums">{display}</td>}
                        {columns.has("tid") && <td className="text-slate-500 text-xs whitespace-nowrap">{formatRelative(o.createdAt)}</td>}
                        {columns.has("kunde") && <td className="text-slate-800">{navn}{o.isRenewal && <span className="ml-1 text-[10px] text-slate-400">↻</span>}</td>}
                        {columns.has("kundetype") && <td><StatusPill tone={customerTypeTone(o.customerType)}>{t(`orders.customerLabels.${customerTypeLabelKey(o.customerType)}`)}</StatusPill></td>}
                        {columns.has("produkt") && (
                          <td className="text-slate-700 text-xs max-w-[260px]" title={o.items.map((i) => `${i.productName} ×${i.quantity}`).join(", ")}>
                            <div className="flex items-center gap-2">
                              <ProductThumb
                                url={o.primaryImageUrl ?? o.items[0]?.primaryImageUrl ?? null}
                                name={o.primaryProductName}
                                fallbackKey={o.primarySku ?? o.primaryProductSlug}
                                testIdPrefix="ordre-prod"
                                testIdSuffix={o.id.slice(0, 8)}
                                onActivate={o.primaryProductName ? () => {
                                  const id = o.primarySku ?? o.primaryProductSlug ?? o.id;
                                  setValgtProdukt(buildProduktRecord({
                                    id,
                                    navn: o.primaryProductName!,
                                    sku: o.primarySku ?? o.primaryProductSlug ?? id,
                                    pris: `kr ${formatOreAsKr(o.orderValue)}`,
                                  }), id);
                                } : undefined}
                              />
                              <span className="truncate">{productLabel}</span>
                            </div>
                          </td>
                        )}
                        {columns.has("linjer") && <td className="text-slate-500 text-xs tabular-nums">{linjer}</td>}
                        {columns.has("belop") && <td className="text-right font-semibold tabular-nums">kr {formatOreAsKr(o.orderValue)}</td>}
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
                            <button onClick={(e) => { e.stopPropagation(); activate(); }} className={`text-[11px] ${accent.text} font-medium hover:underline`} data-testid={`btn-vis-${o.id.slice(0, 8)}`}>{t("orders.show")}</button>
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
              <span>{t("orders.pageSizeLabel")}</span>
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
      {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
    </>
  );
}
