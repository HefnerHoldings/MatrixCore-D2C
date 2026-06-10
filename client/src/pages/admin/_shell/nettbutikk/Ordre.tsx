import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { NerveShell, nettbutikkNav, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, useNerveNavSelect } from "../shared/_shell";
import { NyOrdreModalOverlay } from "./NyOrdreModal";
import { OrdreDetaljDrawerOverlay, OrdreRecord } from "./OrdreDetaljDrawer";
import { ProduktDetaljDrawerOverlay, ProduktRecord, buildProduktRecord } from "./ProduktDetaljDrawer";
import { SalgDetaljDrawerOverlay } from "./SalgDetaljDrawer";
import { BillettDetaljDrawerOverlay } from "./BillettDetaljDrawer";
import { ProductThumb } from "../shared/_thumb";
import { HubTabs, ORDRE_HUB_TABS } from "../shared/HubTabs";
import { useOverlayParam } from "../shared/useOverlayParam";
import { apiRequest } from "@/lib/queryClient";
import { useQuery } from "@tanstack/react-query";
import {
  useOrdersList,
  useUnifiedOrdersList,
  useOrdersCurrencyBreakdown,
  useOrderStats,
  useSavedViews,
  useCreateSavedView,
  useDeleteSavedView,
  formatCurrency,
  formatRelative,
  rowKeyboardProps,
  buildOrdersListQuery,
  type AdminOrderRow,
  type AdminOrderSortBy,
  type UseOrdersListParams,
  type UnifiedOrderRow,
} from "@/hooks/useAdminApi";

// Task #2512 — Type-tag på unified salg-rad. Holder mapping på ett sted.
const UNIFIED_KIND_LABEL: Record<UnifiedOrderRow["kind"], string> = {
  product: "Vare",
  booking: "Booking",
  ticket: "Billett",
};
const UNIFIED_KIND_TONE: Record<UnifiedOrderRow["kind"], string> = {
  product: "bg-slate-100 text-slate-700",
  booking: "bg-emerald-100 text-emerald-800",
  ticket: "bg-violet-100 text-violet-800",
};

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

// Task #1864 — SLA-konfig: pakke-frist i timer fra ordre opprettet for
// pendende/processing-statuser. Konstant fram til per-front-config kommer
// (se docs/architecture/05-3pl-integration.md). 24 t er Ditt Produkt-default.
const SLA_PACK_HOURS = 24;

type StatusLabelKey = "new" | "processing" | "shipped" | "delivered" | "partiallyRefunded" | "returned" | "cancelled";

function statusLabelKey(s: string): StatusLabelKey {
  if (s === "pending") return "new";
  if (s === "woo_created" || s === "processing") return "processing";
  if (s === "shipped") return "shipped";
  if (s === "completed" || s === "delivered" || s === "fulfilled") return "delivered";
  if (s === "partially_refunded") return "partiallyRefunded";
  if (s === "refunded") return "returned";
  if (CANCELLED_STATUSES.has(s)) return "cancelled";
  return "processing";
}

function statusTone(s: string): "info" | "warn" | "ok" | "neutral" | "crit" {
  if (s === "pending") return "info";
  if (s === "woo_created" || s === "processing") return "warn";
  if (s === "shipped") return "ok";
  if (s === "completed" || s === "delivered" || s === "fulfilled") return "neutral";
  if (s === "partially_refunded") return "warn";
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
  | "lager"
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
  { id: "lager",     defaultOn: false },
  { id: "handling",  defaultOn: true,  alwaysOn: true },
];

function columnLabel(t: (key: string) => string, id: ColumnId): string {
  if (id === "ordre") return "#";
  return t(`orders.columns.${id}`);
}

const COLUMN_LS_KEY = "admin:ordre:columns:v1";

function defaultColumns(): Set<ColumnId> {
  return new Set<ColumnId>(ALL_COLUMNS.filter((c) => c.defaultOn || c.alwaysOn).map((c) => c.id));
}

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
  return defaultColumns();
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
  { value: "fulfilled", key: "fulfilled" },
  { value: "partially_refunded", key: "partially_refunded" },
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
function readFiltersFromUrl(): UseOrdersListParams & { page: number; suspectOnly?: boolean } {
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
    warehouseId: sp.getAll("warehouseId").length > 0 ? sp.getAll("warehouseId") : undefined,
    displayCurrency: sp.getAll("displayCurrency").length > 0 ? sp.getAll("displayCurrency").map((c) => c.toUpperCase()) : undefined,
    campaign: sp.get("campaign") ?? undefined,
    dateFrom: sp.get("dateFrom") ?? undefined,
    dateTo: sp.get("dateTo") ?? undefined,
    sku: sp.get("sku") ?? undefined,
    customerType: (sp.get("customerType") as UseOrdersListParams["customerType"]) ?? undefined,
    isRenewal: sp.get("isRenewal") === "true" ? true : sp.get("isRenewal") === "false" ? false : undefined,
    hasSubscription: sp.get("hasSubscription") === "true" ? true : sp.get("hasSubscription") === "false" ? false : undefined,
    suspectOnly: sp.get("suspectOnly") === "true" ? true : undefined,
  };
}

function buildFiltersUrlQuery(state: { page: number; suspectOnly?: boolean } & UseOrdersListParams): string {
  const sp = new URLSearchParams();
  if (state.page !== 1) sp.set("page", String(state.page));
  if (state.limit && state.limit !== 20) sp.set("limit", String(state.limit));
  if (state.sortBy && state.sortBy !== "createdAt") sp.set("sortBy", state.sortBy);
  if (state.sortDir && state.sortDir !== "desc") sp.set("sortDir", state.sortDir);
  if (state.search) sp.set("search", state.search);
  for (const s of state.status ?? []) sp.append("status", s);
  for (const s of state.source ?? []) sp.append("source", s);
  for (const k of state.kind ?? []) sp.append("kind", k);
  for (const w of state.warehouseId ?? []) sp.append("warehouseId", w);
  for (const c of state.displayCurrency ?? []) sp.append("displayCurrency", c);
  if (state.campaign) sp.set("campaign", state.campaign);
  if (state.dateFrom) sp.set("dateFrom", state.dateFrom);
  if (state.dateTo) sp.set("dateTo", state.dateTo);
  if (state.sku) sp.set("sku", state.sku);
  if (state.customerType) sp.set("customerType", state.customerType);
  if (state.isRenewal !== undefined) sp.set("isRenewal", String(state.isRenewal));
  if (state.hasSubscription !== undefined) sp.set("hasSubscription", String(state.hasSubscription));
  if (state.suspectOnly) sp.set("suspectOnly", "true");
  return sp.toString();
}

function writeFiltersToUrl(state: { page: number; suspectOnly?: boolean } & UseOrdersListParams) {
  const qs = buildFiltersUrlQuery(state);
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

// Task #1861 — eksporten går nå direkte mot det streamede endepunktet
// `GET /api/admin/orders/export`. Nettleseren laster ned filen via en
// vanlig navigasjon (Content-Disposition: attachment), uten å bygge en
// Blob i minnet — så vi kan eksportere store dataset uten å sprenge
// klient-RAM. Cookies følger med via `same-origin`-navigasjonen, og
// rate-limiteren (`adminOrdersExportLimiter`) + in-flight-guarden i
// stream-handleren sikrer at parallelle klikk ikke slår ut DB-en.
function exportCsv(filters: UseOrdersListParams) {
  const qs = buildOrdersListQuery({ ...filters, limit: undefined, offset: undefined });
  const url = `/api/admin/orders/export${qs ? `?${qs}` : ""}`;
  // Bruker skjult <a>-trigger heller enn `window.location` så at vi
  // ikke blokkerer/forlater gjeldende side hvis serveren returnerer en
  // 429 / 409 (i så fall kommer feil-JSON i et nytt tab via `target`).
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

// Task #1864 — SLA-badge for pendende ordre. Returnerer null når ordren
// er ferdig (sendt/levert/avbrutt) eller når status faller utenfor pakke-
// flyten. Sammenligner createdAt + SLA_PACK_HOURS mot now().
type SlaInfo = { state: "ok" | "warn" | "overdue"; remainingMs: number; relative: string };

function slaInfoFor(o: AdminOrderRow): SlaInfo | null {
  if (!PENDING_STATUSES.has(o.status)) return null;
  const dueAt = new Date(o.createdAt).getTime() + SLA_PACK_HOURS * 3600_000;
  const now = Date.now();
  const remainingMs = dueAt - now;
  const abs = Math.abs(remainingMs);
  const hrs = Math.floor(abs / 3600_000);
  const mins = Math.floor((abs % 3600_000) / 60_000);
  const relative = hrs >= 1 ? `${hrs} t ${mins} min` : `${mins} min`;
  if (remainingMs < 0) return { state: "overdue", remainingMs, relative };
  if (remainingMs < 4 * 3600_000) return { state: "warn", remainingMs, relative };
  return { state: "ok", remainingMs, relative };
}

// Task #1864 — Bulk-handlingskø med begrenset samtidighet. Kjører `task`
// for hver id sekvensielt i batcher av maks `concurrency` for ikke å
// drukne backend.
async function runBulk<T>(
  ids: string[],
  task: (id: string) => Promise<T>,
  onProgress: (done: number, ok: number, fail: number) => void,
  concurrency = 3,
): Promise<{ ok: number; fail: number }> {
  let done = 0; let ok = 0; let fail = 0;
  let cursor = 0;
  async function worker() {
    while (cursor < ids.length) {
      const i = cursor++;
      try { await task(ids[i]); ok++; } catch { fail++; }
      done++; onProgress(done, ok, fail);
    }
  }
  const workers: Promise<void>[] = [];
  for (let i = 0; i < Math.min(concurrency, ids.length); i++) workers.push(worker());
  await Promise.all(workers);
  return { ok, fail };
}

// Task #1864 — Tracking-firewall-ikon ved siden av status-pillen. Vises
// kun når orders.tracking_gate_status er satt. Klikk åpner svindel-senter.
function TrackingGateIcon({ status, t, onOpen }: { status: string; t: (k: string, opts?: Record<string, unknown>) => string; onOpen: () => void }) {
  const tone = status === "approved" ? "text-emerald-700" : status === "rejected" ? "text-rose-800" : "text-amber-800";
  const tip = status === "approved" ? t("orders.trackingGate.approved")
    : status === "rejected" ? t("orders.trackingGate.rejected")
    : t("orders.trackingGate.pending");
  const symbol = status === "approved" ? "✓" : status === "rejected" ? "✕" : "◐";
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); onOpen(); }}
      className={`ml-1 inline-grid place-items-center w-4 h-4 rounded-full border border-current ${tone} text-[9px] font-bold hover:bg-slate-100`}
      title={`${tip} — ${t("orders.trackingGate.review")}`}
      aria-label={tip}
      data-testid={`tracking-gate-${status}`}
    >{symbol}</button>
  );
}

export default function Ordre() {
  const { t } = useTranslation();
  const [showNyOrdre, setShowNyOrdre] = useState(false);
  const platformMode = usePlatformMode();
  const showManualOrderButton = platformMode === null || platformMode !== "woo_only";

  // Filter-state. Initialiseres fra URL slik at kopiering av URL gir
  // identisk visning.
  const initial = useRef(readFiltersFromUrl()).current;
  const [page, setPage] = useState<number>(initial.page);
  const [pageSize, setPageSize] = useState<number>(initial.limit ?? 20);
  const [search, setSearch] = useState<string>(initial.search ?? "");
  const [searchInput, setSearchInput] = useState<string>(initial.search ?? "");
  const [sortBy, setSortBy] = useState<AdminOrderSortBy>(initial.sortBy ?? "createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">(initial.sortDir ?? "desc");
  const [statusFilter, setStatusFilter] = useState<string[]>(initial.status ?? []);
  const [sourceFilter, setSourceFilter] = useState<string[]>(initial.source ?? []);
  const [kindFilter, setKindFilter] = useState<string[]>(initial.kind ?? []);
  const [warehouseFilter, setWarehouseFilter] = useState<string[]>(initial.warehouseId ?? []);
  const [displayCurrencyFilter, setDisplayCurrencyFilter] = useState<string[]>(initial.displayCurrency ?? []);
  const [campaign, setCampaign] = useState<string>(initial.campaign ?? "");
  const [dateFrom, setDateFrom] = useState<string>(initial.dateFrom ?? "");
  const [dateTo, setDateTo] = useState<string>(initial.dateTo ?? "");
  const [sku, setSku] = useState<string>(initial.sku ?? "");
  const [customerType, setCustomerType] = useState<UseOrdersListParams["customerType"] | "">(initial.customerType ?? "");
  const [isRenewal, setIsRenewal] = useState<boolean | undefined>(initial.isRenewal);
  const [hasSubscription, setHasSubscription] = useState<boolean | undefined>(initial.hasSubscription);
  const [suspectOnly, setSuspectOnly] = useState<boolean>(!!initial.suspectOnly);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(
    !!(initial.campaign || initial.dateFrom || initial.dateTo || initial.sku || initial.isRenewal !== undefined || initial.hasSubscription !== undefined)
  );
  // Task #2512 — Unified mode: viser vare-ordre + bookinger + billetter
  // i samme tabell. Når av brukes den klassiske /api/admin/orders.
  const [unifiedMode, setUnifiedMode] = useState<boolean>(() => {
    try { return localStorage.getItem("admin:ordre:unified") === "1"; } catch { return false; }
  });
  const [unifiedKindFilter, setUnifiedKindFilter] = useState<Set<UnifiedOrderRow["kind"]>>(new Set());
  const [valgtSalg, setValgtSalg] = useState<UnifiedOrderRow | null>(null);
  useEffect(() => {
    try { localStorage.setItem("admin:ordre:unified", unifiedMode ? "1" : "0"); } catch { /* ignore */ }
  }, [unifiedMode]);
  const [columns, setColumns] = useState<Set<ColumnId>>(() => loadColumns());
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const [showSavedViews, setShowSavedViews] = useState(false);

  // Task #1864 — bulk-utvalg. Holder Map fra ordre-id (UUID) til row-snapshot
  // slik at eksport kan inkludere rader fra andre sider enn den synlige.
  const [selected, setSelected] = useState<Map<string, AdminOrderRow>>(new Map());
  const [bulkProgress, setBulkProgress] = useState<{ kind: string; done: number; total: number; ok: number; fail: number } | null>(null);

  // Task #1864 — keyboard shortcut state.
  const [activeRowIdx, setActiveRowIdx] = useState<number>(-1);
  const [showShortcuts, setShowShortcuts] = useState(false);

  // Refs for søke-input (snarvei /).
  const searchRef = useRef<HTMLInputElement | null>(null);

  // Debounce søk slik at vi ikke spør backend ved hvert tastetrykk.
  useEffect(() => {
    const tm = setTimeout(() => {
      if (searchInput !== search) {
        setSearch(searchInput);
        setPage(1);
      }
    }, 300);
    return () => clearTimeout(tm);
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
    warehouseId: warehouseFilter.length > 0 ? warehouseFilter : undefined,
    displayCurrency: displayCurrencyFilter.length > 0 ? displayCurrencyFilter : undefined,
    campaign: campaign || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    sku: sku || undefined,
    customerType: customerType || undefined,
    isRenewal,
    hasSubscription,
  }), [pageSize, page, search, sortBy, sortDir, statusFilter, sourceFilter, kindFilter, warehouseFilter, displayCurrencyFilter, campaign, dateFrom, dateTo, sku, customerType, isRenewal, hasSubscription]);

  // URL-sync uten å gjøre full navigasjon.
  useEffect(() => {
    writeFiltersToUrl({ ...filters, page, suspectOnly });
  }, [filters, page, suspectOnly]);

  const ordersQ = useOrdersList(filters);
  // Task #2512 — Unified salg-liste. Henter kun når toggle er på, så vi
  // ikke spør server-en når brukeren bare ser klassisk ordre-liste.
  const unifiedQ = useUnifiedOrdersList({ limit: 200, enabled: unifiedMode });
  const unifiedItems = unifiedQ.data?.items ?? [];
  const unifiedFiltered = useMemo(() => {
    let items = unifiedItems;
    if (unifiedKindFilter.size > 0) items = items.filter((r) => unifiedKindFilter.has(r.kind));
    const q = search.trim().toLowerCase();
    if (q) items = items.filter((r) =>
      r.customerName.toLowerCase().includes(q)
      || (r.customerEmail ?? "").toLowerCase().includes(q)
      || r.productOrServiceName.toLowerCase().includes(q)
      || r.reference.toLowerCase().includes(q),
    );
    return items;
  }, [unifiedItems, unifiedKindFilter, search]);
  const unifiedKindCounts = useMemo(() => {
    const m: Record<UnifiedOrderRow["kind"], number> = { product: 0, booking: 0, ticket: 0 };
    for (const it of unifiedItems) m[it.kind]++;
    return m;
  }, [unifiedItems]);
  const toggleUnifiedKind = (k: UnifiedOrderRow["kind"]) => {
    const next = new Set(unifiedKindFilter);
    if (next.has(k)) next.delete(k); else next.add(k);
    setUnifiedKindFilter(next);
  };
  const openUnifiedRow = (row: UnifiedOrderRow) => {
    if (row.kind === "product") {
      // Vare-ordre: åpne vanlig OrdreDetaljDrawer via dbId.
      setValgtOrdre({
        id: `#${row.reference.slice(0, 6)}`,
        dbId: row.id,
        kunde: row.customerName || row.customerEmail || "—",
        tid: formatRelative(row.createdAt),
        belop: formatCurrency(row.totalOre, row.currency),
        status: row.status,
        valuta: row.currency,
      }, row.id);
      return;
    }
    setValgtSalg(row);
  };
  const warehousesQ = useQuery<{ id: string; code: string; name: string }[]>({
    queryKey: ["/api/admin/warehouses", "for-orders-filter"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/warehouses");
      const data = await res.json();
      const list = (data?.warehouses ?? []) as Array<{ id: string; code: string; name: string; isActive?: boolean }>;
      return list.filter((w) => w.isActive !== false).map((w) => ({ id: w.id, code: w.code, name: w.name }));
    },
    staleTime: 60_000,
  });
  const currencyBreakdownQ = useOrdersCurrencyBreakdown(filters);
  const statsQ = useOrderStats(30);
  const savedViewsQ = useSavedViews("orders");
  const createView = useCreateSavedView("orders");
  const deleteView = useDeleteSavedView("orders");

  const currencyCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of currencyBreakdownQ.data?.rows ?? []) {
      if (!r.currency) continue;
      map.set(r.currency.toUpperCase(), Number(r.count ?? 0));
    }
    return map;
  }, [currencyBreakdownQ.data]);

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
  const allRows = data?.rows ?? [];
  // Task #1864 — klient-side filter på fraud-score for "Kun mistenkelige".
  // Backend mangler eget felt-filter for composite_fraud_score, så vi
  // filtrerer den synlige siden lokalt.
  const rows = useMemo(
    () => suspectOnly ? allRows.filter((o) => (o.compositeFraudScore ?? o.fraudScore) >= 70) : allRows,
    [allRows, suspectOnly],
  );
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
    return { id: `#${o.orderNumber || o.id.slice(0, 6)}`, dbId: o.id, kunde: navn, tid: formatRelative(o.createdAt), belop: formatCurrency(o.orderValue, o.displayCurrency ?? o.currency), status: t(`orders.statusLabel.${statusLabelKey(o.status)}`), valuta: o.currency, visningsValuta: o.displayCurrency };
  }, [rows, t, unknownCustomer]);
  const [valgtOrdre, setValgtOrdre] = useOverlayParam<OrdreRecord>("ordre", resolveOrdre);
  const resolveProdukt = useCallback((id: string): ProduktRecord | null => {
    const o = rows.find((x) => (x.primarySku ?? x.primaryProductSlug) === id);
    if (!o || !o.primaryProductName) return null;
    return buildProduktRecord({
      id,
      navn: o.primaryProductName,
      sku: o.primarySku ?? o.primaryProductSlug ?? id,
      pris: formatCurrency(o.orderValue, o.displayCurrency ?? o.currency),
    });
  }, [rows]);
  const [valgtProdukt, setValgtProdukt] = useOverlayParam<ProduktRecord>("produkt", resolveProdukt);
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk");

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

  const resetColumns = () => {
    const next = defaultColumns();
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
    setWarehouseFilter([]);
    setDisplayCurrencyFilter([]);
    setCampaign("");
    setDateFrom("");
    setDateTo("");
    setSku("");
    setCustomerType("");
    setIsRenewal(undefined);
    setHasSubscription(undefined);
    setSuspectOnly(false);
    setPage(1);
  };

  // Task #1864 — Aktive filter-chips for smart empty state. Hver chip har
  // en label + en remove-callback som tømmer akkurat det filteret.
  type ActiveChip = { id: string; label: string; remove: () => void };
  const activeChips = useMemo<ActiveChip[]>(() => {
    const chips: ActiveChip[] = [];
    if (search) chips.push({ id: "search", label: `${t("orders.searchPlaceholder")}: ${search}`, remove: () => { setSearch(""); setSearchInput(""); setPage(1); } });
    for (const s of statusFilter) chips.push({ id: `status:${s}`, label: t(`orders.statusOptions.${s}`), remove: () => { setStatusFilter((c) => c.filter((x) => x !== s)); setPage(1); } });
    for (const s of sourceFilter) chips.push({ id: `source:${s}`, label: t(`orders.sourceOptions.${s}`), remove: () => { setSourceFilter((c) => c.filter((x) => x !== s)); setPage(1); } });
    for (const k of kindFilter) chips.push({ id: `kind:${k}`, label: t(`orders.kindOptions.${k}`), remove: () => { setKindFilter((c) => c.filter((x) => x !== k)); setPage(1); } });
    for (const w of warehouseFilter) {
      const wh = warehousesQ.data?.find((x) => x.id === w);
      const label = w === "__none__"
        ? t("orders.warehouseOptions.unrouted", "Ikke rutet")
        : (wh ? `${wh.name} (${wh.code})` : w);
      chips.push({ id: `wh:${w}`, label: `${t("orders.columns.lager")}: ${label}`, remove: () => { setWarehouseFilter((c) => c.filter((x) => x !== w)); setPage(1); } });
    }
    for (const c of displayCurrencyFilter) chips.push({ id: `ccy:${c}`, label: c, remove: () => { setDisplayCurrencyFilter((curr) => curr.filter((x) => x !== c)); setPage(1); } });
    if (customerType) chips.push({ id: `ct:${customerType}`, label: t(`orders.customerTypeOptions.${customerType}`), remove: () => { setCustomerType(""); setPage(1); } });
    if (campaign) chips.push({ id: "campaign", label: `${t("orders.advanced.campaign")}: ${campaign}`, remove: () => { setCampaign(""); setPage(1); } });
    if (dateFrom) chips.push({ id: "dateFrom", label: `${t("orders.advanced.dateFrom")}: ${dateFrom}`, remove: () => { setDateFrom(""); setPage(1); } });
    if (dateTo) chips.push({ id: "dateTo", label: `${t("orders.advanced.dateTo")}: ${dateTo}`, remove: () => { setDateTo(""); setPage(1); } });
    if (sku) chips.push({ id: "sku", label: `SKU: ${sku}`, remove: () => { setSku(""); setPage(1); } });
    if (isRenewal !== undefined) chips.push({ id: "renewal", label: `${t("orders.advanced.renewal")}: ${isRenewal ? t("orders.advanced.yes") : t("orders.advanced.no")}`, remove: () => { setIsRenewal(undefined); setPage(1); } });
    if (hasSubscription !== undefined) chips.push({ id: "hasSub", label: `${t("orders.advanced.hasSubscription")}: ${hasSubscription ? t("orders.advanced.yes") : t("orders.advanced.no")}`, remove: () => { setHasSubscription(undefined); setPage(1); } });
    if (suspectOnly) chips.push({ id: "suspect", label: t("orders.suspectFilter"), remove: () => setSuspectOnly(false) });
    return chips;
  }, [t, search, statusFilter, sourceFilter, kindFilter, warehouseFilter, displayCurrencyFilter, customerType, campaign, dateFrom, dateTo, sku, isRenewal, hasSubscription, suspectOnly, warehousesQ.data]);

  const activeFilterCount = activeChips.length;

  // Task #1864 — bulk-utvalg helpers. Map-store gjør at eksport av "valgte"
  // også inkluderer rader fra andre sider (selektoren persisterer på tvers
  // av paginering).
  const allVisibleSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleSelect = (row: AdminOrderRow) => {
    const next = new Map(selected);
    if (next.has(row.id)) next.delete(row.id); else next.set(row.id, row);
    setSelected(next);
  };
  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      const next = new Map(selected);
      for (const r of rows) next.delete(r.id);
      setSelected(next);
    } else {
      const next = new Map(selected);
      for (const r of rows) next.set(r.id, r);
      setSelected(next);
    }
  };
  const clearSelection = () => setSelected(new Map());

  const selectedRows = useMemo(() => Array.from(selected.values()), [selected]);

  // Task #1864 — bulk-handlinger. Felles wrapper som kjører `task` over alle
  // valgte ordre-id med konsurrens 3 og oppdaterer fremdrifts-modalen.
  async function runBulkAction(kind: string, confirmMsg: string, task: (id: string) => Promise<void>) {
    const ids = Array.from(selected.keys());
    if (ids.length === 0) return;
    if (!confirm(confirmMsg)) return;
    setBulkProgress({ kind, done: 0, total: ids.length, ok: 0, fail: 0 });
    const result = await runBulk(ids, task, (done, ok, fail) =>
      setBulkProgress({ kind, done, total: ids.length, ok, fail }),
    );
    setBulkProgress({ kind, done: ids.length, total: ids.length, ok: result.ok, fail: result.fail });
    ordersQ.refetch();
  }

  async function bulkCreateLabels() {
    await runBulkAction("label", t("orders.bulk.labelConfirm", { count: selected.size }), async (id) => {
      const res = await apiRequest("POST", `/api/admin/orders/${id}/shipping-label`, {});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    });
  }

  async function bulkMarkShipped() {
    await runBulkAction("shipped", t("orders.bulk.shippedConfirm", { count: selected.size }), async (id) => {
      const res = await apiRequest("POST", `/api/admin/orders/${id}/mark-shipped`, {});
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    });
  }

  async function bulkRefund() {
    await runBulkAction("refund", t("orders.bulk.refundConfirm", { count: selected.size }), async (id) => {
      const res = await apiRequest("POST", `/api/admin/refunds`, { orderId: id, type: "full", reason: "other" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    });
  }

  function bulkExport() {
    if (selectedRows.length === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    downloadCsv(selectedRows, `ordre-utvalg-${today}.csv`);
  }

  // Task #1864 — keyboard shortcuts.
  useEffect(() => {
    function handler(ev: KeyboardEvent) {
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping = tag === "input" || tag === "textarea" || tag === "select" || (target?.isContentEditable ?? false);
      if (ev.key === "/" && !isTyping) { ev.preventDefault(); searchRef.current?.focus(); return; }
      if (ev.key === "?" && !isTyping) { ev.preventDefault(); setShowShortcuts((v) => !v); return; }
      if (ev.key === "Escape" && showShortcuts) { setShowShortcuts(false); return; }
      if (isTyping) return;
      if (ev.key === "j") { ev.preventDefault(); setActiveRowIdx((i) => Math.min(rows.length - 1, i + 1)); return; }
      if (ev.key === "k") { ev.preventDefault(); setActiveRowIdx((i) => Math.max(0, i - 1)); return; }
      if (ev.key === "Enter" && activeRowIdx >= 0 && activeRowIdx < rows.length) {
        ev.preventDefault();
        const o = rows[activeRowIdx];
        const display = `#${o.orderNumber || o.id.slice(0, 6).toUpperCase()}`;
        const navn = customerNameOf(o, unknownCustomer);
        setValgtOrdre({ id: display, dbId: o.id, kunde: navn, tid: formatRelative(o.createdAt), belop: formatCurrency(o.orderValue, o.displayCurrency ?? o.currency), status: t(`orders.statusLabel.${statusLabelKey(o.status)}`), valuta: o.currency, visningsValuta: o.displayCurrency }, o.id);
        return;
      }
      if (ev.key === "e" && !ev.metaKey && !ev.ctrlKey) {
        ev.preventDefault();
        // Hvis brukeren har valgt rader: eksporter utvalget. Ellers
        // eksporter hele filtrerte settet.
        if (selected.size > 0) {
          const today = new Date().toISOString().slice(0, 10);
          downloadCsv(Array.from(selected.values()), `ordre-utvalg-${today}.csv`);
        } else {
          exportCsv(filters, { exportFailed: t("orders.exportFailed"), truncated: (rs, tt) => t("orders.exportTruncated", { rows: rs, total: tt }) }).catch(() => undefined);
        }
        return;
      }
      if (ev.key === "s" && activeRowIdx >= 0 && activeRowIdx < rows.length) {
        ev.preventDefault();
        const o = rows[activeRowIdx];
        apiRequest("POST", `/api/admin/orders/${o.id}/mark-shipped`, {}).then(() => ordersQ.refetch()).catch(() => undefined);
        return;
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [rows, activeRowIdx, filters, t, unknownCustomer, setValgtOrdre, ordersQ, showShortcuts, selected]);

  // Reset rad-cursor når data endres.
  useEffect(() => { setActiveRowIdx(-1); }, [rows.length, page]);

  // Saved views — apply oversetter query-streng tilbake til filter-state
  // ved å pushe URL og rerefreshe state via readFiltersFromUrl().
  function applyView(query: string) {
    const url = `${window.location.pathname}${query ? `?${query}` : ""}`;
    window.history.replaceState(null, "", url);
    const f = readFiltersFromUrl();
    setPage(f.page);
    setPageSize(f.limit ?? 20);
    setSearch(f.search ?? "");
    setSearchInput(f.search ?? "");
    setSortBy(f.sortBy ?? "createdAt");
    setSortDir(f.sortDir ?? "desc");
    setStatusFilter(f.status ?? []);
    setSourceFilter(f.source ?? []);
    setKindFilter(f.kind ?? []);
    setDisplayCurrencyFilter(f.displayCurrency ?? []);
    setCampaign(f.campaign ?? "");
    setDateFrom(f.dateFrom ?? "");
    setDateTo(f.dateTo ?? "");
    setSku(f.sku ?? "");
    setCustomerType(f.customerType ?? "");
    setIsRenewal(f.isRenewal);
    setHasSubscription(f.hasSubscription);
    setSuspectOnly(!!f.suspectOnly);
    setShowSavedViews(false);
  }

  async function saveCurrentView() {
    const name = window.prompt(t("orders.savedViews.saveTitle"));
    if (!name || !name.trim()) return;
    const query = buildFiltersUrlQuery({ ...filters, page, suspectOnly });
    await createView.mutateAsync({ name: name.trim(), query });
  }

  function openSvindelSenter(orderId: string) {
    const url = `/admin/nettbutikk/svindel?ordre=${encodeURIComponent(orderId)}`;
    window.open(url, "_blank", "noopener");
  }

  return (
    <>
      <NerveShell
        activeHub="nettbutikk"
        brand="Ditt Produkt"
        productName="MATRIX"
        pageCrumbs={[t("orders.crumbStore"), t("orders.crumbOrders")]}
        pageTitle={t("orders.pageTitle")}
        pageSubtitle={stats ? t("orders.subtitleStats", { total: stats.totalOrders, revenue: formatCurrency(stats.totalRevenue) }) : t("orders.subtitleLoading")}
        nav={nav}
        accent={accent}
        headerActions={
          <>
            <button
              onClick={() => setShowShortcuts(true)}
              className="text-sm border border-slate-200 rounded-md px-2 py-1.5 hover:bg-slate-50 text-slate-600"
              title={t("orders.shortcuts.help")}
              data-testid="btn-shortcuts-help"
              aria-label={t("orders.shortcuts.help")}
            >?</button>
            <button
              onClick={() => setUnifiedMode((v) => !v)}
              className={`text-sm border rounded-md px-3 py-1.5 ${unifiedMode ? `${accent.bg} text-white border-transparent` : "border-slate-200 hover:bg-slate-50 text-slate-600"}`}
              data-testid="btn-toggle-unified"
              aria-pressed={unifiedMode}
              title="Vis vare-ordre, bookinger og billetter samlet"
            >Alt salg</button>
            <button onClick={() => exportCsv(filters)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-eksporter-csv">{t("orders.exportCsv")}</button>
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
          <KpiCard accent={accent} label={t("orders.kpi.open")} value={stats ? String(stats.pendingOrders) : "—"} sub={t("orders.kpi.openSub")} delta={stats ? t("orders.kpi.openDelta", { amount: formatCurrency(stats.pendingRevenue) }) : t("orders.kpi.fetching")} deltaTone={stats && stats.pendingOrders > 0 ? "up" : "neutral"} icon="$" />
          <KpiCard accent={accent} label={t("orders.kpi.completed")} value={stats ? String(stats.completedOrders) : "—"} sub={t("orders.kpi.completedSub")} delta={stats ? t("orders.kpi.completedDelta", { amount: formatCurrency(stats.averageOrderValue) }) : t("orders.kpi.fetching")} deltaTone="up" icon="↻" />
          <KpiCard accent={accent} label={t("orders.kpi.revenue")} value={stats ? `${formatCurrency(stats.totalRevenue)}` : "—"} sub={t("orders.kpi.revenueSub")} delta={stats ? t("orders.kpi.revenueDelta", { count: stats.totalOrders }) : ""} deltaTone="up" icon="▦" />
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
                ref={searchRef}
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("orders.searchPlaceholder")}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 w-72 focus:outline-none focus:border-slate-400"
                data-testid="input-search"
                aria-label={t("orders.searchPlaceholder")}
              />
              <button
                onClick={() => setSuspectOnly((v) => !v)}
                className={`text-[11px] px-2.5 py-1 rounded-md border ${suspectOnly ? "bg-rose-100 text-rose-900 border-transparent" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid="btn-suspect-only"
                aria-pressed={suspectOnly}
              >{t("orders.suspectFilter")}</button>
              <button
                onClick={() => setShowAdvanced((v) => !v)}
                className={`text-[11px] px-2.5 py-1 rounded-md border ${showAdvanced || activeFilterCount > 0 ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid="btn-toggle-advanced"
              >
                {t("orders.filtersBtn")}{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
              </button>
              <div className="relative">
                <button
                  onClick={() => setShowSavedViews((v) => !v)}
                  className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50"
                  data-testid="btn-saved-views"
                  aria-haspopup="menu"
                  aria-expanded={showSavedViews}
                >{t("orders.savedViews.label")}</button>
                {showSavedViews && (
                  <div role="menu" className="absolute right-0 top-full mt-1 z-10 w-72 bg-white border border-slate-200 rounded-md shadow-lg p-2" data-testid="popover-saved-views">
                    <button
                      onClick={saveCurrentView}
                      className={`w-full text-left text-[12px] px-2 py-1 rounded ${accent.text} font-medium hover:bg-slate-50`}
                      data-testid="btn-save-view"
                    >+ {t("orders.savedViews.save")}</button>
                    <div className="h-px bg-slate-100 my-1" />
                    {(savedViewsQ.data?.views ?? []).length === 0 && (
                      <div className="text-[11px] text-slate-400 px-2 py-1.5" data-testid="text-no-views">{t("orders.savedViews.noViews")}</div>
                    )}
                    {(savedViewsQ.data?.views ?? []).map((v) => (
                      <div key={v.id} className="flex items-center gap-1 group">
                        <button
                          onClick={() => applyView(v.query)}
                          className="flex-1 text-left text-[12px] px-2 py-1 rounded hover:bg-slate-50 truncate"
                          data-testid={`btn-apply-view-${v.id}`}
                          aria-label={t("orders.savedViews.applyAria", { name: v.name })}
                          title={v.query}
                        >{v.name}</button>
                        <button
                          onClick={() => { if (confirm(t("orders.savedViews.confirmDelete", { name: v.name }))) deleteView.mutate(v.id); }}
                          className="text-[10px] text-slate-400 hover:text-rose-700 px-1"
                          data-testid={`btn-delete-view-${v.id}`}
                          aria-label={`${t("orders.savedViews.delete")} ${v.name}`}
                        >×</button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="relative">
                <button onClick={() => setShowColumnPicker((v) => !v)} className="text-[11px] px-2.5 py-1 rounded-md border border-slate-200 text-slate-500 hover:bg-slate-50" data-testid="btn-columns" aria-haspopup="menu" aria-expanded={showColumnPicker}>{t("orders.columnsBtn")}</button>
                {showColumnPicker && (
                  <div role="menu" className="absolute right-0 top-full mt-1 z-10 w-56 bg-white border border-slate-200 rounded-md shadow-lg p-2" data-testid="popover-columns">
                    <div className="text-[10px] tracking-wider text-slate-500 uppercase px-1 pb-1">{t("orders.showColumns")}</div>
                    {ALL_COLUMNS.map((c) => {
                      const checked = columns.has(c.id);
                      return (
                        <div
                          key={c.id}
                          role="menuitemcheckbox"
                          aria-checked={checked}
                          aria-disabled={c.alwaysOn || undefined}
                          tabIndex={c.alwaysOn ? -1 : 0}
                          onClick={() => toggleColumn(c.id)}
                          onKeyDown={(ev) => { if ((ev.key === " " || ev.key === "Enter") && !c.alwaysOn) { ev.preventDefault(); toggleColumn(c.id); } }}
                          className={`flex items-center gap-2 px-2 py-1 text-xs rounded hover:bg-slate-50 ${c.alwaysOn ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}
                          data-testid={`menuitemcheckbox-col-${c.id}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={c.alwaysOn}
                            onChange={() => toggleColumn(c.id)}
                            onClick={(e) => e.stopPropagation()}
                            tabIndex={-1}
                            aria-hidden="true"
                            data-testid={`checkbox-col-${c.id}`}
                          />
                          <span>{columnLabel(t, c.id)}</span>
                        </div>
                      );
                    })}
                    <div className="h-px bg-slate-100 my-1" />
                    <button
                      onClick={resetColumns}
                      className="w-full text-left text-[11px] text-slate-600 hover:text-slate-900 px-2 py-1 rounded hover:bg-slate-50"
                      data-testid="btn-reset-columns"
                    >↺ {t("orders.resetColumns")}</button>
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
                aria-pressed={statusFilter.includes(s.value)}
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
                aria-pressed={sourceFilter.includes(s.value)}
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
                aria-pressed={kindFilter.includes(k)}
              >{t(`orders.kindOptions.${k}`)}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.filterWarehouse")}</div>
            <button
              key="__none__"
              onClick={() => { setWarehouseFilter((c) => toggleArr(c, "__none__")); setPage(1); }}
              className={`text-[11px] px-2 py-0.5 rounded-full border ${warehouseFilter.includes("__none__") ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
              data-testid="chip-warehouse-unrouted"
              aria-pressed={warehouseFilter.includes("__none__")}
            >{t("orders.warehouseOptions.unrouted", "Ikke rutet")}</button>
            {(warehousesQ.data ?? []).map((w) => (
              <button
                key={w.id}
                onClick={() => { setWarehouseFilter((c) => toggleArr(c, w.id)); setPage(1); }}
                className={`text-[11px] px-2 py-0.5 rounded-full border ${warehouseFilter.includes(w.id) ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                data-testid={`chip-warehouse-${w.code}`}
                aria-pressed={warehouseFilter.includes(w.id)}
                title={w.name}
              >{w.code}</button>
            ))}
            <span className="mx-2 h-3 w-px bg-slate-200" />
            <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">{t("orders.filterCurrency")}</div>
            {DISPLAY_CURRENCY_OPTIONS.map((c) => {
              const count = currencyCounts.get(c.value) ?? 0;
              const isSelected = displayCurrencyFilter.includes(c.value);
              const isEmpty = count === 0 && !isSelected;
              return (
                <button
                  key={c.value}
                  onClick={() => { setDisplayCurrencyFilter((curr) => toggleArr(curr, c.value)); setPage(1); }}
                  className={`text-[11px] px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${isSelected ? `${accent.soft} ${accent.text} border-transparent` : isEmpty ? "border-slate-200 text-slate-300 hover:bg-slate-50" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                  data-testid={`chip-display-currency-${c.value}`}
                  title={`${c.label} · ${count} ordre${count === 1 ? "" : "r"}`}
                  aria-pressed={isSelected}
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
                aria-pressed={customerType === c}
              >{t(`orders.customerTypeOptions.${c}`)}</button>
            ))}
            {activeFilterCount > 0 && (
              <button onClick={resetFilters} className="ml-auto text-[11px] text-slate-600 hover:text-slate-900 underline" data-testid="btn-reset-filters">{t("orders.resetFilters")}</button>
            )}
          </div>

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
                    {formatCurrency(r.revenue, r.currency)}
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

          {/* Task #2512 — Unified salg-liste (vare + booking + billett). */}
          {unifiedMode && (
            <div data-testid="panel-unified-orders">
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mr-1">Type</div>
                {(["product", "booking", "ticket"] as const).map((k) => {
                  const active = unifiedKindFilter.has(k);
                  return (
                    <button
                      key={k}
                      onClick={() => toggleUnifiedKind(k)}
                      className={`text-[11px] px-2 py-0.5 rounded-full border ${active ? `${accent.soft} ${accent.text} border-transparent` : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}
                      data-testid={`chip-unified-kind-${k}`}
                      aria-pressed={active}
                    >
                      <span>{UNIFIED_KIND_LABEL[k]}</span>
                      <span className="ml-1 tabular-nums text-[10px] opacity-70">· {unifiedKindCounts[k]}</span>
                    </button>
                  );
                })}
                {unifiedKindFilter.size > 0 && (
                  <button
                    onClick={() => setUnifiedKindFilter(new Set())}
                    className="ml-auto text-[11px] text-slate-600 hover:text-slate-900 underline"
                    data-testid="btn-unified-reset-kind"
                  >Vis alle typer</button>
                )}
              </div>
              {unifiedQ.isLoading && !unifiedQ.data && <StateNote testId="state-unified-loading">{t("orders.state.loading")}</StateNote>}
              {unifiedQ.isError && <StateNote testId="state-unified-error">{t("orders.state.errorPrefix")} {String((unifiedQ.error as Error).message)}</StateNote>}
              {unifiedQ.data && unifiedFiltered.length === 0 && (
                <div className="px-4 py-6 bg-slate-50 border border-slate-100 rounded text-center text-sm text-slate-600" data-testid="state-unified-empty">
                  Ingen salg matcher filteret.
                </div>
              )}
              {unifiedFiltered.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm" data-testid="table-unified-orders">
                    <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                      <tr>
                        <th className="text-left py-2">Type</th>
                        <th className="text-left">Ref</th>
                        <th className="text-left">Tid</th>
                        <th className="text-left">Kunde</th>
                        <th className="text-left">Produkt / tjeneste</th>
                        <th className="text-right">Beløp</th>
                        <th className="text-left pl-4">Status</th>
                        <th className="text-right">Handling</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unifiedFiltered.map((row) => {
                        const shortRef = row.reference.slice(0, 8);
                        const activate = () => openUnifiedRow(row);
                        return (
                          <tr
                            key={`${row.kind}:${row.id}`}
                            className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100"
                            onClick={activate}
                            {...rowKeyboardProps(activate)}
                            aria-label={`Åpne ${UNIFIED_KIND_LABEL[row.kind]} ${shortRef}`}
                            data-testid={`row-unified-${row.kind}-${shortRef}`}
                          >
                            <td className="py-2.5">
                              <span
                                className={`inline-block text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${UNIFIED_KIND_TONE[row.kind]}`}
                                data-testid={`tag-unified-kind-${shortRef}`}
                              >{UNIFIED_KIND_LABEL[row.kind]}</span>
                            </td>
                            <td className="font-mono text-[11px] text-slate-600 tabular-nums">{shortRef}</td>
                            <td className="text-slate-500 text-xs whitespace-nowrap">
                              {formatRelative(row.createdAt)}
                              {row.scheduledFor && (
                                <div className="text-[10px] text-slate-400" title={row.kind === "booking" ? "Avtalt tid" : "Event-start"}>
                                  → {new Date(row.scheduledFor).toLocaleString("nb-NO", { dateStyle: "short", timeStyle: "short" })}
                                </div>
                              )}
                            </td>
                            <td className="text-slate-800 text-xs">
                              <div>{row.customerName || "—"}</div>
                              {row.customerEmail && <div className="text-[10px] text-slate-400">{row.customerEmail}</div>}
                            </td>
                            <td className="text-slate-700 text-xs max-w-[260px] truncate" title={row.productOrServiceName}>{row.productOrServiceName}</td>
                            <td className="text-right font-semibold tabular-nums">{formatCurrency(row.totalOre, row.currency)}</td>
                            <td className="pl-4 text-xs text-slate-700">{row.status}</td>
                            <td className="text-right">
                              <button
                                onClick={(e) => { e.stopPropagation(); activate(); }}
                                className={`text-[11px] ${accent.text} font-medium hover:underline`}
                                data-testid={`btn-unified-open-${shortRef}`}
                              >{t("orders.show")}</button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="mt-3 pt-3 border-t border-slate-100 text-[11px] text-slate-500" data-testid="text-unified-summary">
                Viser {unifiedFiltered.length} av {unifiedItems.length} salg (vare + booking + billett).
              </div>
            </div>
          )}

          {/* Task #1864 — bulk-handlingsbar når brukeren har valgt rader. */}
          {!unifiedMode && selected.size > 0 && (
            <div
              className="sticky top-0 z-10 flex items-center gap-2 px-3 py-2 mb-2 bg-blue-50 border border-blue-200 rounded-md"
              data-testid="bar-bulk-actions"
              role="region"
              aria-label="bulk-handlinger"
            >
              <span className="text-[12px] font-medium text-blue-900" data-testid="text-bulk-count">{t("orders.bulk.selected", { count: selected.size })}</span>
              <button onClick={bulkCreateLabels} disabled={!!bulkProgress} className="text-[11px] px-2 py-1 rounded bg-white border border-blue-200 text-blue-900 hover:bg-blue-100 disabled:opacity-50" data-testid="btn-bulk-label">{t("orders.bulk.label")}</button>
              <button onClick={bulkMarkShipped} disabled={!!bulkProgress} className="text-[11px] px-2 py-1 rounded bg-white border border-emerald-200 text-emerald-800 hover:bg-emerald-100 disabled:opacity-50" data-testid="btn-bulk-mark-shipped">{t("orders.bulk.markShipped")}</button>
              <button onClick={bulkExport} className="text-[11px] px-2 py-1 rounded bg-white border border-blue-200 text-blue-900 hover:bg-blue-100" data-testid="btn-bulk-export">{t("orders.bulk.exportSelected")}</button>
              <button onClick={bulkRefund} disabled={!!bulkProgress} className="text-[11px] px-2 py-1 rounded bg-white border border-rose-200 text-rose-900 hover:bg-rose-100 disabled:opacity-50" data-testid="btn-bulk-refund">{t("orders.bulk.refund")}</button>
              <button onClick={() => { clearSelection(); setBulkProgress(null); }} className="ml-auto text-[11px] text-blue-900 hover:underline" data-testid="btn-bulk-clear">{t("orders.bulk.clear")}</button>
            </div>
          )}

          {!unifiedMode && ordersQ.isLoading && !data && <StateNote testId="state-ordre-loading">{t("orders.state.loading")}</StateNote>}
          {ordersQ.isError && <StateNote testId="state-ordre-error">{t("orders.state.errorPrefix")} {String((ordersQ.error as Error).message)}</StateNote>}
          {!unifiedMode && data && rows.length === 0 && (
            activeChips.length === 0 && total === 0 ? (
              // Task #1864 — onboarding-CTA: systemet er helt tomt (ingen
              // ordre uavhengig av filter). Tilby manuell ordre + lenke
              // til storefront.
              <div className="px-6 py-10 bg-slate-50 border border-slate-100 rounded text-center" data-testid="state-ordre-empty-system">
                <div className="text-base font-semibold text-slate-800 mb-1">{t("orders.emptySystem.title")}</div>
                <div className="text-sm text-slate-500 mb-4">{t("orders.emptySystem.body")}</div>
                <div className="flex items-center justify-center gap-2">
                  {showManualOrderButton && (
                    <button onClick={() => setShowNyOrdre(true)} className={`text-sm ${accent.bg} text-white rounded-md px-4 py-2`} data-testid="btn-empty-new-manual">{t("orders.emptySystem.newManual")}</button>
                  )}
                  <a href="/" target="_blank" rel="noopener noreferrer" className="text-sm border border-slate-300 text-slate-700 rounded-md px-4 py-2 hover:bg-white" data-testid="link-empty-open-store">{t("orders.emptySystem.openStore")}</a>
                </div>
              </div>
            ) : (
              <div className="px-4 py-6 bg-slate-50 border border-slate-100 rounded text-center" data-testid="state-ordre-empty">
                <div className="text-sm font-medium text-slate-700 mb-2">{t("orders.smartEmpty.title")}</div>
                {activeChips.length > 0 && (
                  <>
                    <div className="text-[11px] text-slate-500 mb-2">{t("orders.smartEmpty.active")}</div>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 mb-3">
                      {activeChips.map((chip) => (
                        <button
                          key={chip.id}
                          onClick={chip.remove}
                          className="text-[11px] px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-900 inline-flex items-center gap-1"
                          data-testid={`chip-active-${chip.id}`}
                          aria-label={`${t("orders.smartEmpty.remove")} ${chip.label}`}
                          title={t("orders.smartEmpty.remove")}
                        >
                          <span>{chip.label}</span>
                          <span aria-hidden="true">×</span>
                        </button>
                      ))}
                    </div>
                    <button onClick={resetFilters} className="text-[11px] text-slate-600 hover:text-slate-900 underline" data-testid="btn-empty-clear-all">{t("orders.smartEmpty.clearAll")}</button>
                  </>
                )}
              </div>
            )
          )}

          {!unifiedMode && rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 w-6">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label={t("orders.bulk.selectAllAria")}
                        data-testid="checkbox-select-all"
                      />
                    </th>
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
                    {columns.has("lager") && <th className="text-left">{t("orders.columns.lager")}</th>}
                    {columns.has("handling") && <th className="text-right">{t("orders.columns.handling")}</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o, idx) => {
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
                    const fraudTone = fraud >= 70 ? "text-rose-800" : fraud >= 40 ? "text-amber-800" : "text-slate-500";
                    // Task #1864 — synlig fraud-flag (venstre kant + a11y label).
                    const fraudFlag = fraud >= 70 ? "high" : fraud >= 40 ? "medium" : null;
                    const flagBorder = fraudFlag === "high" ? "border-l-4 border-l-rose-700"
                      : fraudFlag === "medium" ? "border-l-4 border-l-amber-700"
                      : "";
                    const flagTitle = fraudFlag === "high" ? t("orders.fraud.high", { score: fraud.toFixed(0) })
                      : fraudFlag === "medium" ? t("orders.fraud.medium", { score: fraud.toFixed(0) })
                      : "";
                    const sla = slaInfoFor(o);
                    const isSelected = selected.has(o.id);
                    const isActiveCursor = idx === activeRowIdx;
                    const activate = () => setValgtOrdre({ id: display, dbId: o.id, kunde: navn, tid: formatRelative(o.createdAt), belop: formatCurrency(o.orderValue, o.displayCurrency ?? o.currency), status: lab, valuta: o.currency, visningsValuta: o.displayCurrency }, o.id);
                    const rowClasses = [
                      "border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60 focus:outline-none focus:bg-slate-100",
                      flagBorder,
                      isSelected ? "bg-blue-50/60" : "",
                      isActiveCursor ? "ring-2 ring-inset ring-blue-300" : "",
                    ].filter(Boolean).join(" ");
                    return (
                      <tr
                        key={o.id}
                        className={rowClasses}
                        onClick={activate}
                        {...rowKeyboardProps(activate)}
                        aria-label={fraudFlag ? `${t("orders.openOrderAria", { id: display })} — ${flagTitle}` : t("orders.openOrderAria", { id: display })}
                        data-testid={`row-ordre-${o.id.slice(0, 8)}`}
                      >
                        <td className="py-2.5" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(o)}
                            aria-label={t("orders.bulk.selectRowAria", { id: display })}
                            data-testid={`checkbox-row-${o.id.slice(0, 8)}`}
                          />
                        </td>
                        {columns.has("ordre") && <td className="py-2.5 font-medium text-slate-800 tabular-nums">{display}</td>}
                        {columns.has("tid") && (
                          <td className="text-slate-500 text-xs whitespace-nowrap">
                            {formatRelative(o.createdAt)}
                            {sla && (
                              <div
                                className={`mt-0.5 inline-block text-[10px] font-medium px-1.5 py-0.5 rounded ${sla.state === "overdue" ? "bg-rose-100 text-rose-900" : sla.state === "warn" ? "bg-amber-100 text-amber-900" : "bg-emerald-50 text-emerald-800"}`}
                                title={sla.state === "overdue" ? t("orders.sla.overdue", { relative: sla.relative }) : sla.state === "warn" ? t("orders.sla.due", { relative: sla.relative }) : t("orders.sla.ok")}
                                data-testid={`sla-${o.id.slice(0, 8)}-${sla.state}`}
                              >
                                ⏱ {sla.relative}
                              </div>
                            )}
                          </td>
                        )}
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
                                    pris: formatCurrency(o.orderValue, o.displayCurrency ?? o.currency),
                                  }), id);
                                } : undefined}
                              />
                              <span className="truncate">{productLabel}</span>
                            </div>
                          </td>
                        )}
                        {columns.has("linjer") && <td className="text-slate-500 text-xs tabular-nums">{linjer}</td>}
                        {columns.has("belop") && <td className="text-right font-semibold tabular-nums">{formatCurrency(o.orderValue, o.displayCurrency ?? o.currency)}</td>}
                        {columns.has("valuta") && (
                          <td className="pl-4 text-slate-600 text-xs tabular-nums" data-testid={`text-display-currency-${o.id.slice(0, 8)}`}>{o.displayCurrency ?? "—"}</td>
                        )}
                        {columns.has("status") && (
                          <td className="pl-4">
                            <span className="inline-flex items-center">
                              <StatusPill tone={statusTone(o.status)}>{lab}</StatusPill>
                              {o.trackingGateStatus && (
                                <TrackingGateIcon status={o.trackingGateStatus} t={t} onOpen={() => openSvindelSenter(o.id)} />
                              )}
                            </span>
                          </td>
                        )}
                        {columns.has("kilde") && <td className="text-slate-600 text-xs">{kilde}</td>}
                        {columns.has("kampanje") && <td className="text-slate-500 text-xs max-w-[160px] truncate" title={o.utmCampaign ?? ""}>{o.utmCampaign ?? "—"}</td>}
                        {columns.has("fraud") && <td className={`text-right text-xs tabular-nums ${fraudTone}`}>{fraud > 0 ? fraud.toFixed(0) : "—"}</td>}
                        {columns.has("plattform") && (
                          <td className="text-center">
                            <span className={`inline-grid place-items-center w-5 h-5 rounded text-[10px] font-bold text-white ${plat === "S" ? "bg-[#95BF47]" : "bg-[#7F54B3]"}`}>{plat}</span>
                          </td>
                        )}
                        {columns.has("lager") && (
                          <td className="text-slate-600 text-xs" data-testid={`cell-warehouse-${o.id.slice(0, 8)}`}>
                            {o.warehouseCode ? (
                              <span title={o.warehouseName ?? o.warehouseCode}>{o.warehouseCode}</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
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

          {!unifiedMode && (
          <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
            <div className="flex items-center gap-2">
              <span>{t("orders.pageSizeLabel")}</span>
              <select
                value={pageSize}
                onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                className="border border-slate-200 rounded px-1.5 py-0.5"
                data-testid="select-page-size"
                aria-label={t("orders.pageSizeLabel")}
              >
                {PAGE_SIZE_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-1">
              <button onClick={() => setPage(1)} disabled={page === 1} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-first" aria-label="Første side">«</button>
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-prev" aria-label="Forrige side">‹</button>
              <span className="px-2 tabular-nums" data-testid="text-page-indicator">{page} / {totalPages}</span>
              <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-next" aria-label="Neste side">›</button>
              <button onClick={() => setPage(totalPages)} disabled={page >= totalPages} className="px-2 py-1 border border-slate-200 rounded disabled:opacity-40" data-testid="btn-page-last" aria-label="Siste side">»</button>
            </div>
          </div>
          )}
        </Card>
      </NerveShell>

      {/* Task #1864 — Bulk-fremdrifts-modal. Vises mens en bulk-handling
          kjører og holdes oppe etter ferdig så brukeren kan se OK/feilet
          før modal lukkes manuelt. */}
      {bulkProgress && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center" data-testid="modal-bulk-progress" role="dialog" aria-label={t("orders.bulk.progressTitle")} aria-live="polite">
          <div className="bg-white rounded-lg shadow-xl p-5 w-96">
            <div className="text-sm font-semibold text-slate-900 mb-3">{t("orders.bulk.progressTitle")}</div>
            <div className="text-[12px] text-slate-700 mb-2" data-testid="text-bulk-progress">
              {bulkProgress.done < bulkProgress.total
                ? t("orders.bulk.running", { done: bulkProgress.done, total: bulkProgress.total })
                : t("orders.bulk.done", { ok: bulkProgress.ok, fail: bulkProgress.fail })}
            </div>
            <div className="w-full h-2 bg-slate-100 rounded overflow-hidden mb-4" aria-hidden="true">
              <div
                className={`h-full ${bulkProgress.fail > 0 && bulkProgress.done === bulkProgress.total ? "bg-rose-600" : "bg-blue-600"} transition-all`}
                style={{ width: `${bulkProgress.total === 0 ? 0 : Math.round((bulkProgress.done / bulkProgress.total) * 100)}%` }}
              />
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setBulkProgress(null)}
                disabled={bulkProgress.done < bulkProgress.total}
                className={`text-sm px-3 py-1.5 rounded ${bulkProgress.done < bulkProgress.total ? "bg-slate-200 text-slate-500 cursor-not-allowed" : `${accent.bg} text-white`}`}
                data-testid="btn-bulk-progress-close"
              >{t("orders.bulk.close")}</button>
            </div>
          </div>
        </div>
      )}

      {/* Task #1864 — Tastatursnarvei-overlay (åpnes med ?). */}
      {showShortcuts && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center" onClick={() => setShowShortcuts(false)} data-testid="modal-shortcuts">
          <div className="bg-white rounded-lg shadow-xl p-5 w-80" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t("orders.shortcuts.title")}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold text-slate-900">{t("orders.shortcuts.title")}</h3>
              <button onClick={() => setShowShortcuts(false)} className="text-slate-500 hover:text-slate-900" data-testid="btn-shortcuts-close" aria-label={t("orders.shortcuts.close")}>×</button>
            </div>
            <ul className="space-y-1.5 text-[12px] text-slate-700">
              {[
                { key: "j", label: t("orders.shortcuts.rowDown") },
                { key: "k", label: t("orders.shortcuts.rowUp") },
                { key: "Enter", label: t("orders.shortcuts.open") },
                { key: "/", label: t("orders.shortcuts.search") },
                { key: "e", label: t("orders.shortcuts.export") },
                { key: "s", label: t("orders.shortcuts.markShipped") },
                { key: "?", label: t("orders.shortcuts.help") },
              ].map((s) => (
                <li key={s.key} className="flex items-center justify-between">
                  <span>{s.label}</span>
                  <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-slate-100 border border-slate-200 rounded">{s.key}</kbd>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {showNyOrdre && <NyOrdreModalOverlay onClose={() => setShowNyOrdre(false)} />}
      {valgtOrdre && <OrdreDetaljDrawerOverlay record={valgtOrdre} onClose={() => setValgtOrdre(null)} />}
      {valgtProdukt && <ProduktDetaljDrawerOverlay record={valgtProdukt} onClose={() => setValgtProdukt(null)} />}
      {valgtSalg && valgtSalg.kind === "ticket" && (
        <BillettDetaljDrawerOverlay record={valgtSalg} onClose={() => setValgtSalg(null)} />
      )}
      {valgtSalg && valgtSalg.kind !== "ticket" && (
        <SalgDetaljDrawerOverlay record={valgtSalg} onClose={() => setValgtSalg(null)} />
      )}
    </>
  );
}
