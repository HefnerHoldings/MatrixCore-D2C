// Task #808 — Admin-oversikt over re-bestillings-invitasjoner.
//
// Viser hvilke kunder som har fått én-klikk-rebestillingslenker, om de er
// aktive / brukt / utløpt, og lar support sende en helt ny invitasjon
// manuelt for et utvalgt (kunde, produkt)-par.

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "../shared/_shell";
import { HubTabs, ABO_HUB_TABS } from "../shared/HubTabs";
import { fetchJson } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";

import { useTranslation } from "react-i18next";
interface CustomerOption {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
}

interface ProductOption {
  id: string;
  name: string;
  slug: string;
}

function customerLabel(c: CustomerOption): string {
  const name = `${c.firstName ?? ""} ${c.lastName ?? ""}`.trim();
  return name || c.email || c.phone || c.id.slice(0, 8);
}

function customerSubLabel(c: CustomerOption): string {
  const parts = [c.email, c.phone].filter((v): v is string => !!v && v.trim().length > 0);
  return parts.join(" · ");
}

// Task #1105 — "Nylig brukt"-snarveier for manuell utsending. Vi husker
// inntil 5 nylig valgte kunder og 5 nylig valgte produkter per nettleser
// (localStorage), og rydder bort poster eldre enn 30 dager.
const RECENT_LIMIT = 5;
const RECENT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Nøkler scopes per innlogget admin-bruker slik at to support-medarbeidere
// som deler nettleserprofil ikke ser hverandres «nylig brukt»-historikk.
function recentCustomersKey(userId: string): string {
  return `reorder-invitations:${userId}:recent-customers`;
}
function recentProductsKey(userId: string): string {
  return `reorder-invitations:${userId}:recent-products`;
}

interface RecentEntry<T> {
  item: T;
  ts: number;
}

function loadRecent<T extends { id: string }>(key: string | null): RecentEntry<T>[] {
  if (!key || typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as RecentEntry<T>[];
    if (!Array.isArray(parsed)) return [];
    const cutoff = Date.now() - RECENT_TTL_MS;
    return parsed
      .filter((e) => e && e.item && typeof e.ts === "number" && e.ts >= cutoff)
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

function saveRecent<T extends { id: string }>(key: string | null, item: T): RecentEntry<T>[] {
  if (!key || typeof window === "undefined") return [];
  const existing = loadRecent<T>(key).filter((e) => e.item.id !== item.id);
  const next: RecentEntry<T>[] = [{ item, ts: Date.now() }, ...existing].slice(0, RECENT_LIMIT);
  try {
    window.localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // Ignore quota / private mode errors.
  }
  return next;
}

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(t);
  }, [value, delayMs]);
  return debounced;
}

interface AutocompleteProps<T> {
  query: string;
  setQuery: (s: string) => void;
  selected: T | null;
  setSelected: (t: T | null) => void;
  results: T[];
  isLoading: boolean;
  placeholder: string;
  renderLabel: (t: T) => string;
  renderSub: (t: T) => string;
  testIdPrefix: string;
  inputWidth?: string;
}

function Autocomplete<T extends { id: string }>(props: AutocompleteProps<T>) {
  const {
    query, setQuery, selected, setSelected, results, isLoading,
    placeholder, renderLabel, renderSub, testIdPrefix, inputWidth,
  } = props;
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  if (selected) {
    return (
      <span
        className="inline-flex items-center gap-2 px-2 py-1 mt-1 bg-cyan-50 border border-cyan-200 rounded text-[13px]"
        data-testid={`${testIdPrefix}-chip`}
      >
        <span className="font-medium" data-testid={`${testIdPrefix}-chip-label`}>
          {renderLabel(selected)}
        </span>
        {renderSub(selected) && (
          <span className="text-slate-500">{renderSub(selected)}</span>
        )}
        <span className="text-slate-400 font-mono">#{selected.id.slice(0, 6)}</span>
        <button
          type="button"
          onClick={() => { setSelected(null); setQuery(""); }}
          className="ml-1 text-slate-500 hover:text-red-600"
          aria-label="Fjern valg"
          data-testid={`${testIdPrefix}-clear`}
        >
          ×
        </button>
      </span>
    );
  }

  return (
    <div ref={containerRef} className="relative mt-1" style={{ width: inputWidth ?? "18rem" }}>
      <input
        type="text"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        className="w-full px-2 py-1.5 border rounded text-sm"
        data-testid={`${testIdPrefix}-input`}
      />
      {open && query.trim().length > 0 && (
        <div
          className="absolute z-20 mt-1 w-full max-h-64 overflow-auto bg-white border rounded shadow"
          data-testid={`${testIdPrefix}-list`}
        >
          {isLoading && (
            <div className="px-3 py-2 text-[12px] text-slate-500" data-testid={`${testIdPrefix}-loading`}>
              {"Søker …"}
            </div>
          )}
          {!isLoading && results.length === 0 && (
            <div className="px-3 py-2 text-[12px] text-slate-500" data-testid={`${testIdPrefix}-empty`}>
              Ingen treff.
            </div>
          )}
          {!isLoading && results.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => { setSelected(r); setOpen(false); }}
              className="w-full text-left px-3 py-2 text-[13px] hover:bg-slate-50 border-b last:border-b-0"
              data-testid={`${testIdPrefix}-option-${r.id}`}
            >
              <div className="font-medium">{renderLabel(r)}</div>
              {renderSub(r) && <div className="text-[11px] text-slate-500">{renderSub(r)}</div>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const accent = ACCENTS.cyan;
// Task #1661 — Re-bestillings-invitasjoner er nå en fane på Abonnementer-
// flaten. Sidebar markerer "Abonnementer"-raden, og HubTabs viser fane-rekka
// med aktiv "rebestillings-invitasjoner".
const nav = nettbutikkNav("abo");

type Status = "active" | "used" | "expired";

interface OrderRef {
  id: string;
  orderNumber: string | null;
  orderValue: number | null;
  currency: string | null;
}

interface InvitationRow {
  id: string;
  customerId: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  productId: string;
  productName: string | null;
  productSlug: string | null;
  intervalDays: number;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  status: Status;
  order: OrderRef | null;
  usedWithoutOrder: boolean;
}

interface ListResponse {
  rows: InvitationRow[];
  conversion: { sent: number; used: number; rate: number; usedWithoutOrder: number };
}

function formatMoney(amount: number | null, currency: string | null): string {
  if (amount == null) return "—";
  const cur = currency ?? "NOK";
  try {
    return new Intl.NumberFormat("nb-NO", {
      style: "currency",
      currency: cur,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${amount} ${cur}`;
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("nb-NO", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function statusLabel(status: Status): string {
  switch (status) {
    case "active": return "Aktiv";
    case "used": return "Brukt";
    case "expired": return "Utløpt";
  }
}

function statusClass(status: Status): string {
  switch (status) {
    case "active": return "bg-emerald-50 text-emerald-700 border border-emerald-200";
    case "used": return "bg-slate-100 text-slate-700 border border-slate-200";
    case "expired": return "bg-amber-50 text-amber-800 border border-amber-200";
  }
}

type StatusFilter = "all" | Status | "used_without_order";

export default function RebestillingsInvitasjoner() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackKind, setFeedbackKind] = useState<"ok" | "err">("ok");
  const [customerQuery, setCustomerQuery] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<CustomerOption | null>(null);
  const [productQuery, setProductQuery] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<ProductOption | null>(null);
  const { user: adminUser } = useAdminMe();
  const customerStorageKey = adminUser ? recentCustomersKey(adminUser.id) : null;
  const productStorageKey = adminUser ? recentProductsKey(adminUser.id) : null;
  const [recentCustomers, setRecentCustomers] = useState<RecentEntry<CustomerOption>[]>([]);
  const [recentProducts, setRecentProducts] = useState<RecentEntry<ProductOption>[]>([]);

  // Hydrer fra localStorage når innlogget bruker er kjent. Bytter brukeren
  // (eller logger ut/inn på samme nettleserprofil) re-hydreres listene fra
  // den nye nøkkelen, slik at lister ikke lekker mellom support-medarbeidere.
  useEffect(() => {
    setRecentCustomers(loadRecent<CustomerOption>(customerStorageKey));
    setRecentProducts(loadRecent<ProductOption>(productStorageKey));
  }, [customerStorageKey, productStorageKey]);

  const debouncedCustomerQuery = useDebounced(customerQuery, 200);
  const debouncedProductQuery = useDebounced(productQuery, 200);

  const customerSearch = useQuery<CustomerOption[]>({
    queryKey: ["admin", "customers", "autocomplete", debouncedCustomerQuery],
    queryFn: () => fetchJson<CustomerOption[]>(
      `/api/admin/customers?limit=10&search=${encodeURIComponent(debouncedCustomerQuery)}`,
    ),
    enabled: !selectedCustomer && debouncedCustomerQuery.trim().length > 0,
  });

  const productSearch = useQuery<ProductOption[]>({
    queryKey: ["admin", "products", "autocomplete", debouncedProductQuery],
    queryFn: () => fetchJson<ProductOption[]>(
      `/api/admin/products?limit=10&search=${encodeURIComponent(debouncedProductQuery)}`,
    ),
    enabled: !selectedProduct && debouncedProductQuery.trim().length > 0,
  });

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    if (search.trim().length > 0) params.set("search", search.trim());
    if (statusFilter !== "all") params.set("status", statusFilter);
    const qs = params.toString();
    return qs.length > 0 ? `?${qs}` : "";
  }, [search, statusFilter]);

  const query = useQuery<ListResponse>({
    queryKey: ["admin", "reorder-invitations", queryString],
    queryFn: () => fetchJson<ListResponse>(`/api/admin/reorder-invitations${queryString}`),
  });

  const summary = useMemo(() => {
    const rows = query.data?.rows ?? [];
    return {
      total: rows.length,
      active: rows.filter((r) => r.status === "active").length,
      used: rows.filter((r) => r.status === "used").length,
      expired: rows.filter((r) => r.status === "expired").length,
    };
  }, [query.data]);

  const conversion = query.data?.conversion ?? { sent: 0, used: 0, rate: 0, usedWithoutOrder: 0 };
  const conversionRevenue = useMemo(() => {
    const rows = query.data?.rows ?? [];
    return rows.reduce((sum, r) => sum + (r.order?.orderValue ?? 0), 0);
  }, [query.data]);

  function showFeedback(text: string, kind: "ok" | "err") {
    setFeedback(text);
    setFeedbackKind(kind);
    setTimeout(() => setFeedback(null), 4000);
  }

  const sendMutation = useMutation({
    mutationFn: async (input: { customerId: string; productId: string }) => {
      const res = await fetch("/api/admin/reorder-invitations/send", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(body.error ?? `${res.status}`);
      return body;
    },
    onSuccess: () => {
      showFeedback("Invitasjon sendt.", "ok");
      qc.invalidateQueries({ queryKey: ["admin", "reorder-invitations"], exact: false });
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      showFeedback(`Klarte ikke sende: ${msg}`, "err");
    },
  });

  function handleManualSend() {
    if (!selectedCustomer || !selectedProduct) {
      showFeedback("Velg både kunde og produkt.", "err");
      return;
    }
    const customer = selectedCustomer;
    const product = selectedProduct;
    sendMutation.mutate(
      { customerId: customer.id, productId: product.id },
      {
        onSuccess: () => {
          setRecentCustomers(saveRecent<CustomerOption>(customerStorageKey, customer));
          setRecentProducts(saveRecent<ProductOption>(productStorageKey, product));
          setSelectedCustomer(null);
          setSelectedProduct(null);
          setCustomerQuery("");
          setProductQuery("");
        },
      },
    );
  }

  function handleResend(row: InvitationRow) {
    sendMutation.mutate({ customerId: row.customerId, productId: row.productId });
  }

  const rows = query.data?.rows ?? [];

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Abonnementer", "Re-bestillings-invitasjoner"]}
      pageTitle="Re-bestillings-invitasjoner"
      pageSubtitle={"Oversikt over én-klikk-rebestillingslenker. Send manuelt når kunder ringer inn."}
      nav={nav}
      accent={accent}
    >
      <HubTabs activeId="rebestillings-invitasjoner" tabs={ABO_HUB_TABS} />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 mb-4">
        <KpiCard accent={accent} label="Totalt" value={String(summary.total)} testId="kpi-total" />
        <KpiCard accent={accent} label={"Aktive"} value={String(summary.active)} testId="kpi-active" />
        <KpiCard accent={accent} label="Brukt" value={String(summary.used)} testId="kpi-used" />
        <KpiCard accent={accent} label={"Utløpt"} value={String(summary.expired)} testId="kpi-expired" />
        <KpiCard
          accent={accent}
          label="Konvertering"
          value={`${(conversion.rate * 100).toFixed(1)} %`}
          testId="kpi-conversion-rate"
        />
        <KpiCard
          accent={accent}
          label="Omsetning fra invitasjoner"
          value={formatMoney(conversionRevenue, "NOK")}
          testId="kpi-conversion-revenue"
        />
      </div>

      {conversion.usedWithoutOrder > 0 && (
        <div
          className="mb-4 px-3 py-2 text-[13px] rounded border bg-amber-50 border-amber-200 text-amber-900 flex items-center justify-between gap-3"
          data-testid="banner-used-without-order"
        >
          <div>
            <strong>{conversion.usedWithoutOrder}</strong> brukte invitasjoner mangler kobling til ordre.
            Dette er typisk eldre rader der bakoverkompatibel kobling (heuristikk) ikke fant et 1:1-treff —
            f.eks. fordi ordren ble slettet eller har annet kildemerke. Nyere invitasjoner kobles 1:1
            samtidig som ordren opprettes.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStatusFilter("used_without_order")}
              className="text-[12px] px-2 py-1 border border-amber-300 rounded hover:bg-amber-100"
              data-testid="button-filter-used-without-order"
            >
              Vis kun disse
            </button>
            <a
              href={`/api/admin/reorder-invitations/used-without-order.csv${
                search.trim().length > 0 ? `?search=${encodeURIComponent(search.trim())}` : ""
              }`}
              className="text-[12px] px-2 py-1 border border-amber-300 rounded hover:bg-amber-100"
              data-testid="link-export-used-without-order"
            >
              Eksporter CSV
            </a>
          </div>
        </div>
      )}

      <div className="mb-4">
        <Card title="Send manuell invitasjon">
          <div className="flex flex-wrap items-end gap-3">
            <div className="text-[12px] flex flex-col">
              <span>Kunde</span>
              <Autocomplete<CustomerOption>
                query={customerQuery}
                setQuery={setCustomerQuery}
                selected={selectedCustomer}
                setSelected={setSelectedCustomer}
                results={customerSearch.data ?? []}
                isLoading={customerSearch.isFetching}
                placeholder={"Søk på navn, e-post eller telefon"}
                renderLabel={customerLabel}
                renderSub={customerSubLabel}
                testIdPrefix="customer"
                inputWidth="20rem"
              />
              {!selectedCustomer && recentCustomers.length > 0 && (
                <div
                  className="mt-1.5 flex flex-wrap items-center gap-1 max-w-[20rem]"
                  data-testid="recent-customers"
                >
                  <span className="text-[11px] text-slate-500 mr-1">Nylig:</span>
                  {recentCustomers.map((entry) => (
                    <button
                      key={entry.item.id}
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(entry.item);
                        setCustomerQuery("");
                      }}
                      title={customerSubLabel(entry.item) || customerLabel(entry.item)}
                      className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-800 hover:bg-cyan-100"
                      data-testid={`chip-recent-customer-${entry.item.id}`}
                    >
                      {customerLabel(entry.item)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="text-[12px] flex flex-col">
              <span>Produkt</span>
              <Autocomplete<ProductOption>
                query={productQuery}
                setQuery={setProductQuery}
                selected={selectedProduct}
                setSelected={setSelectedProduct}
                results={productSearch.data ?? []}
                isLoading={productSearch.isFetching}
                placeholder={"Søk på navn eller slug"}
                renderLabel={(p) => p.name}
                renderSub={(p) => p.slug}
                testIdPrefix="product"
                inputWidth="20rem"
              />
              {!selectedProduct && recentProducts.length > 0 && (
                <div
                  className="mt-1.5 flex flex-wrap items-center gap-1 max-w-[20rem]"
                  data-testid="recent-products"
                >
                  <span className="text-[11px] text-slate-500 mr-1">Nylig:</span>
                  {recentProducts.map((entry) => (
                    <button
                      key={entry.item.id}
                      type="button"
                      onClick={() => {
                        setSelectedProduct(entry.item);
                        setProductQuery("");
                      }}
                      title={entry.item.slug}
                      className="text-[11px] px-2 py-0.5 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-800 hover:bg-cyan-100"
                      data-testid={`chip-recent-product-${entry.item.id}`}
                    >
                      {entry.item.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleManualSend}
              disabled={sendMutation.isPending}
              className="text-[13px] px-3 py-1.5 bg-cyan-600 text-white rounded hover:bg-cyan-700 disabled:opacity-50"
              data-testid="button-manual-send"
            >
              {sendMutation.isPending ? "Sender…" : "Send invitasjon"}
            </button>
          </div>
          <div className="mt-2 text-[11px] text-slate-500">
            En ny invitasjon opprettes uavhengig av throttle-vinduet og sendes via vanlig
            e-post + SMS-dispatcher. Lenken er gyldig i 7 dager.
          </div>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={"Søk på kunde, e-post, telefon eller produkt"}
          className="px-3 py-1.5 text-sm border rounded w-72"
          data-testid="input-search"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          className="px-2 py-1.5 text-sm border rounded"
          data-testid="select-status"
        >
          <option value="all">Alle statuser</option>
          <option value="active">Aktiv</option>
          <option value="used">Brukt</option>
          <option value="expired">{"Utløpt"}</option>
          <option value="used_without_order">Brukt uten ordre</option>
        </select>
        {(search || statusFilter !== "all") && (
          <button
            type="button"
            onClick={() => { setSearch(""); setStatusFilter("all"); }}
            className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50"
            data-testid="button-clear-filters"
          >
            Nullstill
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`mb-3 px-3 py-2 text-[13px] rounded border ${
            feedbackKind === "ok"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-red-50 border-red-200 text-red-800"
          }`}
          data-testid="text-feedback"
        >
          {feedback}
        </div>
      )}

      {query.isLoading && <div data-testid="text-loading">Laster invitasjoner …</div>}
      {query.error && (
        <div data-testid="text-error" className="text-red-700 text-sm">
          Kunne ikke hente invitasjoner: {String(query.error)}
        </div>
      )}

      {query.data && (
        <Card title={`Invitasjoner (${rows.length})`}>
          {rows.length === 0 ? (
            <div data-testid="text-empty" className="text-sm text-slate-500 px-4 py-6">
              Ingen invitasjoner matcher filteret.
            </div>
          ) : (
            <table className="w-full text-sm" data-testid="table-invitations">
              <thead>
                <tr className="text-left text-slate-500 text-[12px] uppercase tracking-wide border-b">
                  <th className="py-2 px-3">Kunde</th>
                  <th className="py-2 px-3">Produkt</th>
                  <th className="py-2 px-3">Intervall</th>
                  <th className="py-2 px-3">Opprettet</th>
                  <th className="py-2 px-3">{"Utløp"}</th>
                  <th className="py-2 px-3">Brukt</th>
                  <th className="py-2 px-3">Ordre</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Handling</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-b-0" data-testid={`row-invitation-${r.id}`}>
                    <td className="py-2 px-3">
                      <div data-testid={`text-customer-name-${r.id}`}>
                        {r.customerName ?? r.customerId.slice(0, 8)}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {r.customerEmail ?? r.customerPhone ?? "—"}
                      </div>
                    </td>
                    <td className="py-2 px-3" data-testid={`text-product-name-${r.id}`}>
                      {r.productName ?? r.productId.slice(0, 8)}
                      {r.productSlug && (
                        <div className="text-[11px] text-slate-500 font-mono">{r.productSlug}</div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-slate-600">{r.intervalDays} d</td>
                    <td className="py-2 px-3 text-slate-600" data-testid={`text-created-${r.id}`}>
                      {formatDate(r.createdAt)}
                    </td>
                    <td className="py-2 px-3 text-slate-600" data-testid={`text-expires-${r.id}`}>
                      {formatDate(r.expiresAt)}
                    </td>
                    <td className="py-2 px-3 text-slate-600" data-testid={`text-used-${r.id}`}>
                      {formatDate(r.usedAt)}
                    </td>
                    <td className="py-2 px-3" data-testid={`text-order-${r.id}`}>
                      {r.order ? (
                        <a
                          href={`/admin/nettbutikk/ordre?ordre=${r.order.id}`}
                          className="text-cyan-700 hover:underline"
                          data-testid={`link-order-${r.id}`}
                        >
                          <div className="font-mono text-[12px]">
                            {r.order.orderNumber ?? `#${r.order.id.slice(0, 8)}`}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {formatMoney(r.order.orderValue, r.order.currency)}
                          </div>
                        </a>
                      ) : r.usedWithoutOrder ? (
                        <span
                          className="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 cursor-help"
                          title={"Backfill-heuristikken fant ingen ordre for denne brukte invitasjonen. Dette gjelder typisk eldre rader (før 1:1-FK-koblingen ble innført) der ordren kan være slettet, har annet kildemerke, eller ble opprettet utenfor det forventede tidsvinduet. Nyere invitasjoner kobles 1:1 samtidig som ordren opprettes."}
                          data-testid={`text-no-order-${r.id}`}
                        >
                          <span aria-hidden="true">⚠</span>
                          Ingen ordre funnet (eldre invitasjon)
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2 px-3">
                      <span
                        className={`text-[12px] px-2 py-0.5 rounded ${statusClass(r.status)}`}
                        data-testid={`status-invitation-${r.id}`}
                      >
                        {statusLabel(r.status)}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleResend(r)}
                        disabled={sendMutation.isPending}
                        className="text-[12px] px-2 py-1 border rounded hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`button-resend-${r.id}`}
                      >
                        {"Send på nytt"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      )}
    </NerveShell>
  );
}
