// Task #2492 — Vendor-portal hovedside (dashboard, ordrer, payouts).
// Auth-gate: hvis /api/vendor/auth/me feiler → redirect til /vendor/login.

import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatCurrency } from "@/hooks/useAdminApi";

interface Me {
  user: { id: string; email: string; role: string };
  vendor: { id: string; name: string; slug: string; status: string; stripeAccountId: string | null; payoutsEnabled: boolean };
}

interface Dashboard {
  windowDays: number;
  sales: { lineCount: number; grossOre: number; feeOre: number };
  payouts: {
    pendingNetOre: number;
    paidNetOre: number;
    recent: Array<{
      id: string; periodStart: string; periodEnd: string; netOre: number;
      grossOre: number; feeOre: number; currency: string; status: string;
    }>;
  };
}

interface OrderItem {
  orderItemId: string; orderId: string; orderStatus: string; orderCreatedAt: string;
  productName: string; sku: string | null; quantity: number; unitPrice: number;
  vendorAmountOre: number | null; platformCommissionOre: number | null;
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()) as T;
}

interface KycDoc { id: string; kind: string; fileName: string; status: string; reviewerNote: string | null; createdAt: string }
interface VendorProduct { id: string; name: string; slug: string; basePriceOre: number | null; status: string; category: string | null; vendorCommissionBps: number | null }

type Tab = "dashboard" | "ordrer" | "pakker" | "produkter" | "lager" | "payouts" | "compliance";

interface BlockedOrder {
  id: string;
  orderId: string;
  orderRef: string;
  code: string | null;
  attempts: number;
  startedAt: string | null;
}

interface BlockedOrdersResult {
  items: BlockedOrder[];
  count: number;
}

interface InventoryItem {
  productId: string; name: string; sku: string | null;
  totalQuantity: number; totalReserved: number; available: number;
  warehouses: Array<{ warehouseId: string; warehouseName: string | null; quantity: number; reserved: number }>;
}

interface FulfillmentRow {
  id: string; parentOrderId: string; status: string; lineCount: number;
  vendorTotalOre: number; platformCommissionOre: number;
  carrier: string | null; trackingNumber: string | null;
  shippedAt: string | null; deliveredAt: string | null; createdAt: string;
}

export default function VendorPortal() {
  const [, setLocation] = useLocation();
  const [tab, setTab] = useState<Tab>("dashboard");

  const meQ = useQuery<Me>({
    queryKey: ["/api/vendor/auth/me"],
    queryFn: () => getJSON("/api/vendor/auth/me"),
    retry: false,
  });

  useEffect(() => {
    if (meQ.isError) setLocation("/vendor/login");
  }, [meQ.isError, setLocation]);

  const logout = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/vendor/auth/logout"),
    onSuccess: () => {
      queryClient.clear();
      setLocation("/vendor/login");
    },
  });

  if (meQ.isLoading) return <div className="min-h-screen bg-zinc-950 text-white/60 flex items-center justify-center">Laster…</div>;
  if (!meQ.data) return null;
  const me = meQ.data;

  return (
    <div className="min-h-screen bg-zinc-950 text-white">
      <header className="border-b border-white/10 px-6 py-4 flex items-center justify-between" data-testid="vendor-portal-header">
        <div>
          <div className="text-xs text-white/50">Vendor-portal</div>
          <div className="text-lg font-semibold" data-testid="text-vendor-name">{me.vendor.name}</div>
        </div>
        <div className="flex items-center gap-4">
          <div className="text-xs text-white/60">
            <div>{me.user.email}</div>
            <div>Status: <span data-testid="text-vendor-status">{me.vendor.status}</span> {me.vendor.payoutsEnabled ? "· payouts ✓" : "· payouts ×"}</div>
          </div>
          <button type="button" data-testid="button-logout" onClick={() => logout.mutate()} className="text-sm rounded bg-white/10 px-3 py-1.5 hover:bg-white/20">Logg ut</button>
        </div>
      </header>

      <nav className="border-b border-white/10 px-6 flex gap-1" data-testid="vendor-portal-nav">
        {(["dashboard", "ordrer", "pakker", "produkter", "lager", "payouts", "compliance"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            data-testid={`tab-${t}`}
            onClick={() => setTab(t)}
            className={`px-4 py-3 text-sm border-b-2 transition ${tab === t ? "border-blue-400 text-white" : "border-transparent text-white/60 hover:text-white/90"}`}
          >
            {t === "dashboard" ? "Dashboard"
              : t === "ordrer" ? "Ordrer"
              : t === "pakker" ? "Pakker"
              : t === "produkter" ? "Produkter"
              : t === "lager" ? "Lager"
              : t === "payouts" ? "Payouts"
              : "Compliance"}
          </button>
        ))}
      </nav>

      <main className="p-6">
        {tab === "dashboard" && <DashboardView onNavigate={setTab} />}
        {tab === "ordrer" && <OrdersView />}
        {tab === "pakker" && <FulfillmentView />}
        {tab === "produkter" && <ProductsView />}
        {tab === "lager" && <InventoryView />}
        {tab === "payouts" && <PayoutsView />}
        {tab === "compliance" && <ComplianceView />}
      </main>
    </div>
  );
}

function codeLabel(code: string | null): string {
  switch (code) {
    case "VENDOR_KYC_PENDING": return "KYC ikke fullført";
    case "VENDOR_PAYOUTS_DISABLED": return "Stripe payouts deaktivert";
    case "VENDOR_INACTIVE": return "Vendor-konto inaktiv";
    default: return "Krever handling";
  }
}

function BlockedOrdersBanner({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const { data, isLoading } = useQuery<BlockedOrdersResult>({
    queryKey: ["/api/vendor/blocked-orders"],
    queryFn: () => getJSON("/api/vendor/blocked-orders"),
    refetchInterval: 60_000,
  });

  if (isLoading || !data || data.count === 0) return null;

  const { items, count } = data;
  const codes = [...new Set(items.map((i) => i.code))];

  return (
    <div
      className="rounded-lg border border-amber-500/40 bg-amber-950/40 p-4 flex flex-col gap-3"
      data-testid="banner-blocked-orders"
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-amber-300 font-semibold text-sm" data-testid="text-blocked-orders-count">
            {count} ordre{count === 1 ? "" : "r"} venter på din handling
          </div>
          <div className="text-amber-200/70 text-xs mt-0.5">
            {codes.map(codeLabel).join(" · ")}
          </div>
        </div>
        <button
          type="button"
          data-testid="button-go-to-compliance"
          onClick={() => onNavigate("compliance")}
          className="shrink-0 rounded bg-amber-500 hover:bg-amber-400 text-black text-xs font-semibold px-3 py-1.5 transition"
        >
          Gå til KYC / Compliance
        </button>
      </div>
      <table className="w-full text-xs">
        <thead className="text-left text-amber-200/60">
          <tr>
            <th className="pb-1">Ordre-ID</th>
            <th className="pb-1">Årsak</th>
            <th className="pb-1">Forsøk</th>
            <th className="pb-1">Blokkert siden</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="border-t border-amber-500/20" data-testid={`row-blocked-order-${item.id}`}>
              <td className="py-1 font-mono text-amber-100">{item.orderRef}</td>
              <td className="py-1 text-amber-200/80">{codeLabel(item.code)}</td>
              <td className="py-1 text-amber-200/60">{item.attempts}</td>
              <td className="py-1 text-amber-200/60">
                {item.startedAt ? new Date(item.startedAt).toLocaleString("nb-NO") : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DashboardView({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const { data, isLoading } = useQuery<Dashboard>({
    queryKey: ["/api/vendor/dashboard"],
    queryFn: () => getJSON("/api/vendor/dashboard"),
  });
  if (isLoading || !data) return <div className="text-white/60">Laster…</div>;
  return (
    <div className="flex flex-col gap-6">
      <BlockedOrdersBanner onNavigate={onNavigate} />
      <div className="grid grid-cols-4 gap-3">
        <Kpi label={`Salg siste ${data.windowDays} dg`} value={formatCurrency(data.sales.grossOre, "NOK")} testid="kpi-gross" />
        <Kpi label="Plattform-fee" value={formatCurrency(data.sales.feeOre, "NOK")} testid="kpi-fee" />
        <Kpi label="Pending payout" value={formatCurrency(data.payouts.pendingNetOre, "NOK")} testid="kpi-pending" />
        <Kpi label="Utbetalt totalt" value={formatCurrency(data.payouts.paidNetOre, "NOK")} testid="kpi-paid" />
      </div>
      <section className="bg-zinc-900 border border-white/10 rounded-lg p-4">
        <h2 className="text-sm font-semibold mb-3">Siste payouts</h2>
        {data.payouts.recent.length === 0 ? (
          <div className="text-white/60 text-sm" data-testid="text-empty-recent-payouts">Ingen payouts enda.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-white/60"><tr><th>Periode</th><th>Brutto</th><th>Fee</th><th>Netto</th><th>Status</th></tr></thead>
            <tbody>
              {data.payouts.recent.map((p) => (
                <tr key={p.id} className="border-t border-white/10" data-testid={`row-recent-payout-${p.id}`}>
                  <td className="py-2">{new Date(p.periodStart).toLocaleDateString("nb-NO")} → {new Date(p.periodEnd).toLocaleDateString("nb-NO")}</td>
                  <td>{formatCurrency(p.grossOre, p.currency)}</td>
                  <td>{formatCurrency(p.feeOre, p.currency)}</td>
                  <td className="font-medium">{formatCurrency(p.netOre, p.currency)}</td>
                  <td className="text-white/70">{p.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function OrdersView() {
  const { data, isLoading } = useQuery<{ items: OrderItem[] }>({
    queryKey: ["/api/vendor/orders"],
    queryFn: () => getJSON("/api/vendor/orders"),
  });
  if (isLoading) return <div className="text-white/60">Laster…</div>;
  const items = data?.items ?? [];
  return (
    <div className="bg-zinc-900 border border-white/10 rounded-lg p-4">
      <h2 className="text-sm font-semibold mb-3">Ordre-linjer</h2>
      {items.length === 0 ? (
        <div className="text-white/60 text-sm" data-testid="text-empty-orders">Ingen ordrer enda.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-white/60"><tr><th>Dato</th><th>Ordre</th><th>Produkt</th><th>Antall</th><th>Beløp</th><th>Fee</th><th>Status</th></tr></thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.orderItemId} className="border-t border-white/10" data-testid={`row-order-${it.orderItemId}`}>
                <td className="py-2 text-xs text-white/70">{new Date(it.orderCreatedAt).toLocaleDateString("nb-NO")}</td>
                <td className="font-mono text-xs">{it.orderId.slice(0, 8)}</td>
                <td>{it.productName}<div className="text-xs text-white/50">{it.sku ?? ""}</div></td>
                <td>{it.quantity}</td>
                <td>{it.vendorAmountOre != null ? formatCurrency(it.vendorAmountOre, "NOK") : "—"}</td>
                <td>{it.platformCommissionOre != null ? formatCurrency(it.platformCommissionOre, "NOK") : "—"}</td>
                <td className="text-white/70">{it.orderStatus}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function PayoutsView() {
  const { data, isLoading } = useQuery<{ items: Dashboard["payouts"]["recent"] }>({
    queryKey: ["/api/vendor/payouts"],
    queryFn: () => getJSON("/api/vendor/payouts"),
  });
  if (isLoading) return <div className="text-white/60">Laster…</div>;
  const items = data?.items ?? [];
  return (
    <div className="bg-zinc-900 border border-white/10 rounded-lg p-4">
      <h2 className="text-sm font-semibold mb-3">Alle payouts</h2>
      {items.length === 0 ? (
        <div className="text-white/60 text-sm" data-testid="text-empty-payouts">Ingen payouts enda.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-white/60"><tr><th>Periode</th><th>Brutto</th><th>Fee</th><th>Netto</th><th>Status</th></tr></thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className="border-t border-white/10" data-testid={`row-payout-${p.id}`}>
                <td className="py-2">{new Date(p.periodStart).toLocaleDateString("nb-NO")} → {new Date(p.periodEnd).toLocaleDateString("nb-NO")}</td>
                <td>{formatCurrency(p.grossOre, p.currency)}</td>
                <td>{formatCurrency(p.feeOre, p.currency)}</td>
                <td className="font-medium">{formatCurrency(p.netOre, p.currency)}</td>
                <td className="text-white/70">{p.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ProductsView() {
  const { data, isLoading } = useQuery<{ items: VendorProduct[] }>({
    queryKey: ["/api/vendor/products"],
    queryFn: () => getJSON("/api/vendor/products"),
  });
  const items = data?.items ?? [];
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<VendorProduct> }) =>
      apiRequest("PATCH", `/api/vendor/products/${id}`, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/vendor/products"] }),
  });
  if (isLoading) return <div className="text-white/60">Laster…</div>;
  return (
    <div className="bg-zinc-900 border border-white/10 rounded-lg p-4">
      <h2 className="text-sm font-semibold mb-3">Mine produkter</h2>
      {items.length === 0 ? (
        <div className="text-white/60 text-sm" data-testid="text-empty-products">Ingen produkter knyttet til vendor enda. Be admin koble produkter til deg.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-white/60"><tr><th>Navn</th><th>Slug</th><th>Pris</th><th>Status</th><th className="text-right">Handling</th></tr></thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className="border-t border-white/10" data-testid={`row-product-${p.id}`}>
                <td className="py-2">{p.name}</td>
                <td className="text-white/60 text-xs">{p.slug}</td>
                <td>{p.basePriceOre != null ? formatCurrency(p.basePriceOre, "NOK") : "—"}</td>
                <td>
                  <select
                    data-testid={`select-status-${p.id}`}
                    value={p.status}
                    onChange={(e) => update.mutate({ id: p.id, patch: { status: e.target.value } })}
                    className="bg-black/40 border border-white/10 rounded px-2 py-1 text-white text-xs"
                  >
                    <option value="active">active</option>
                    <option value="draft">draft</option>
                    <option value="archived">archived</option>
                  </select>
                </td>
                <td className="text-right">
                  <button
                    type="button"
                    data-testid={`button-edit-price-${p.id}`}
                    onClick={() => {
                      const v = window.prompt("Ny pris (kr):", p.basePriceOre != null ? String(p.basePriceOre / 100) : "");
                      if (!v) return;
                      const ore = Math.round(Number(v) * 100);
                      if (Number.isFinite(ore) && ore >= 0) update.mutate({ id: p.id, patch: { basePriceOre: ore } });
                    }}
                    className="text-xs rounded bg-white/10 px-2 py-1 hover:bg-white/20"
                  >
                    Endre pris
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function ComplianceView() {
  const { data, isLoading } = useQuery<{ items: KycDoc[] }>({
    queryKey: ["/api/vendor/kyc"],
    queryFn: () => getJSON("/api/vendor/kyc"),
  });
  const upload = useMutation({
    mutationFn: (body: { kind: string; fileName: string; storageKey: string; contentType?: string | null; sizeBytes?: number | null }) =>
      apiRequest("POST", "/api/vendor/kyc", body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/vendor/kyc"] }),
  });
  const [kind, setKind] = useState("company_registration");
  const [fileName, setFileName] = useState("");
  const [storageKey, setStorageKey] = useState("");
  const items = data?.items ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-zinc-900 border border-white/10 rounded-lg p-4">
        <h2 className="text-sm font-semibold mb-3">Last opp dokument</h2>
        <p className="text-xs text-white/50 mb-3">
          MVP-1: vendor laster opp filen til avtalt object-storage og oppgir nøkkelen her.
          Full upload-widget kommer i oppfølging (#2527).
        </p>
        <div className="grid grid-cols-3 gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-white/70">Type</span>
            <select data-testid="select-kyc-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="bg-black/40 border border-white/10 rounded px-2 py-1 text-white">
              <option value="company_registration">Firmaattest</option>
              <option value="owner_id">Eier-ID</option>
              <option value="bank_proof">Bank-bekreftelse</option>
              <option value="tax_certificate">Skatteattest</option>
              <option value="other">Annet</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-white/70">Filnavn</span>
            <input data-testid="input-kyc-filename" value={fileName} onChange={(e) => setFileName(e.target.value)} className="bg-black/40 border border-white/10 rounded px-2 py-1 text-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-white/70">Storage-nøkkel</span>
            <input data-testid="input-kyc-key" value={storageKey} onChange={(e) => setStorageKey(e.target.value)} className="bg-black/40 border border-white/10 rounded px-2 py-1 text-white" />
          </label>
        </div>
        <button
          type="button"
          data-testid="button-upload-kyc"
          disabled={!fileName || !storageKey}
          onClick={() => { upload.mutate({ kind, fileName, storageKey }); setFileName(""); setStorageKey(""); }}
          className="mt-3 rounded bg-blue-500 hover:bg-blue-400 text-white px-3 py-1.5 text-sm disabled:opacity-50"
        >
          Last opp
        </button>
      </div>
      <div className="bg-zinc-900 border border-white/10 rounded-lg p-4">
        <h2 className="text-sm font-semibold mb-3">Dokument-status</h2>
        {isLoading ? <div className="text-white/60">Laster…</div> : items.length === 0 ? (
          <div className="text-white/60 text-sm" data-testid="text-empty-kyc">Ingen dokumenter lastet opp.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-white/60"><tr><th>Type</th><th>Fil</th><th>Status</th><th>Notat</th><th>Lastet opp</th></tr></thead>
            <tbody>
              {items.map((d) => (
                <tr key={d.id} className="border-t border-white/10" data-testid={`row-kyc-${d.id}`}>
                  <td className="py-2">{d.kind}</td>
                  <td>{d.fileName}</td>
                  <td className="text-white/80">{d.status}</td>
                  <td className="text-xs text-white/60">{d.reviewerNote ?? ""}</td>
                  <td className="text-xs text-white/60">{new Date(d.createdAt).toLocaleString("nb-NO")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function InventoryView() {
  const { data, isLoading } = useQuery<{ items: InventoryItem[] }>({
    queryKey: ["/api/vendor/inventory"],
    queryFn: () => getJSON("/api/vendor/inventory"),
  });
  if (isLoading) return <div className="text-white/60">Laster…</div>;
  const items = data?.items ?? [];
  return (
    <div className="bg-zinc-900 border border-white/10 rounded-lg p-4">
      <h2 className="text-sm font-semibold mb-3">Lager pr. produkt</h2>
      {items.length === 0 ? (
        <div className="text-white/60 text-sm" data-testid="text-empty-inventory">Ingen produkter med lager-data.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-white/60"><tr><th>Produkt</th><th>SKU</th><th>På lager</th><th>Reservert</th><th>Tilgjengelig</th><th>Lokasjoner</th></tr></thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.productId} className="border-t border-white/10" data-testid={`row-inventory-${it.productId}`}>
                <td className="py-2">{it.name}</td>
                <td className="text-xs text-white/60">{it.sku ?? "—"}</td>
                <td>{it.totalQuantity}</td>
                <td className="text-white/70">{it.totalReserved}</td>
                <td className="font-medium">{it.available}</td>
                <td className="text-xs text-white/60">
                  {it.warehouses.length === 0 ? "—" : it.warehouses.map((w) => `${w.warehouseName ?? w.warehouseId.slice(0,6)}: ${w.quantity}`).join(", ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function FulfillmentView() {
  const { data, isLoading } = useQuery<{ items: FulfillmentRow[] }>({
    queryKey: ["/api/vendor/fulfillment"],
    queryFn: () => getJSON("/api/vendor/fulfillment"),
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<FulfillmentRow> }) =>
      apiRequest("PATCH", `/api/vendor/fulfillment/${id}`, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/vendor/fulfillment"] }),
  });
  if (isLoading) return <div className="text-white/60">Laster…</div>;
  const items = data?.items ?? [];
  return (
    <div className="bg-zinc-900 border border-white/10 rounded-lg p-4">
      <h2 className="text-sm font-semibold mb-3">Mine pakker</h2>
      <p className="text-xs text-white/50 mb-3">
        Per-vendor pakke-ordrer splittet ut av felles handlekurv. Sett status og legg inn sporings-nummer når du sender.
      </p>
      {items.length === 0 ? (
        <div className="text-white/60 text-sm" data-testid="text-empty-fulfillment">Ingen pakker å sende enda.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-white/60"><tr><th>Opprettet</th><th>Ordre</th><th>Linjer</th><th>Beløp</th><th>Status</th><th>Frakt</th><th>Tracking</th></tr></thead>
          <tbody>
            {items.map((f) => (
              <tr key={f.id} className="border-t border-white/10" data-testid={`row-fulfillment-${f.id}`}>
                <td className="py-2 text-xs text-white/70">{new Date(f.createdAt).toLocaleDateString("nb-NO")}</td>
                <td className="font-mono text-xs">{f.parentOrderId.slice(0, 8)}</td>
                <td>{f.lineCount}</td>
                <td>{formatCurrency(f.vendorTotalOre, "NOK")}</td>
                <td>
                  <select
                    data-testid={`select-fulfillment-status-${f.id}`}
                    value={f.status}
                    onChange={(e) => update.mutate({ id: f.id, patch: { status: e.target.value as FulfillmentRow["status"] } })}
                    className="bg-black/40 border border-white/10 rounded px-2 py-1 text-white text-xs"
                  >
                    <option value="pending">pending</option>
                    <option value="picking">picking</option>
                    <option value="shipped">shipped</option>
                    <option value="delivered">delivered</option>
                    <option value="cancelled">cancelled</option>
                  </select>
                </td>
                <td>
                  <input
                    data-testid={`input-carrier-${f.id}`}
                    defaultValue={f.carrier ?? ""}
                    placeholder="postnord"
                    onBlur={(e) => { const v = e.target.value.trim(); if (v !== (f.carrier ?? "")) update.mutate({ id: f.id, patch: { carrier: v || null } }); }}
                    className="bg-black/40 border border-white/10 rounded px-2 py-1 text-white text-xs w-24"
                  />
                </td>
                <td>
                  <input
                    data-testid={`input-tracking-${f.id}`}
                    defaultValue={f.trackingNumber ?? ""}
                    placeholder="ABC123"
                    onBlur={(e) => { const v = e.target.value.trim(); if (v !== (f.trackingNumber ?? "")) update.mutate({ id: f.id, patch: { trackingNumber: v || null } }); }}
                    className="bg-black/40 border border-white/10 rounded px-2 py-1 text-white text-xs w-32"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Kpi({ label, value, testid }: { label: string; value: string; testid: string }) {
  return (
    <div className="bg-zinc-900 border border-white/10 rounded-lg p-4" data-testid={testid}>
      <div className="text-xs text-white/50">{label}</div>
      <div className="text-lg font-semibold mt-1">{value}</div>
    </div>
  );
}
