// Task #2492 — Marketplace / multi-vendor MVP-1 admin-side. Faner:
//   - Vendors: liste, opprett, endre status, Stripe Connect-onboarding.
//   - KYC: kø av uploaded-dokumenter, godkjenn/avvis.
//   - Kommisjon: regler pr vendor (+ valgfri kategori-scope).
//   - Payouts: aggregat-liste, ukens periode, manuell trigger.
//
// DTO-felter speiler shared/schema/marketplace.ts — ikke endre uten å
// oppdatere både route og UI.

import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatCurrency } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("marketplace");

type TabId = "vendors" | "kyc" | "kommisjon" | "payouts" | "splitter";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "vendors", label: "Vendors" },
  { id: "kyc", label: "KYC-kø" },
  { id: "kommisjon", label: "Kommisjon" },
  { id: "payouts", label: "Payouts" },
  // Task #2997 — Utsatte fulfillment-splittinger (vendor inactive / KYC pending).
  { id: "splitter", label: "Utsatte splitter" },
];

interface Vendor {
  id: string;
  name: string;
  slug: string;
  orgNumber: string | null;
  countryCode: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  iban: string | null;
  stripeAccountId: string | null;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  defaultCommissionBps: number;
  payoutSchedule: string;
  payoutCurrency: string;
  status: string;
  rejectedReason: string | null;
}

interface KycDoc {
  id: string;
  vendorId: string;
  vendorName?: string;
  kind: string;
  fileName: string;
  status: string;
  reviewerNote: string | null;
  createdAt: string;
}

interface CommissionRule {
  id: string;
  vendorId: string;
  categorySlug: string | null;
  commissionBps: number;
  notes: string | null;
  isActive: boolean;
}

interface Payout {
  id: string;
  vendorId: string;
  periodStart: string;
  periodEnd: string;
  currency: string;
  grossOre: number;
  feeOre: number;
  netOre: number;
  lineCount: number;
  status: string;
  stripeTransferId: string | null;
  failureReason: string | null;
  paidAt: string | null;
  createdAt: string;
}

async function getJSON<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return (await res.json()) as T;
}

async function postJSON<T>(url: string, body?: unknown): Promise<T> {
  const res = await apiRequest("POST", url, body);
  return (await res.json()) as T;
}

function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(2)} %`;
}

function statusVariant(status: string): "success" | "warning" | "danger" | "neutral" {
  if (["active", "approved", "paid"].includes(status)) return "success";
  if (["pending", "kyc_review", "uploaded", "processing"].includes(status)) return "warning";
  if (["rejected", "failed", "suspended"].includes(status)) return "danger";
  return "neutral";
}

// Task #3009 — leser ?tab= og ?vendor= fra URL-en så drift-varselet kan
// dyplinke rett inn på "Utsatte splitter"-fanen med vendor-id pre-utfylt.
function readInitialUrlState(): { tab: TabId; vendor: string | null } {
  if (typeof window === "undefined") return { tab: "vendors", vendor: null };
  const params = new URLSearchParams(window.location.search);
  const rawTab = params.get("tab");
  const validTabs: TabId[] = ["vendors", "kyc", "kommisjon", "payouts", "splitter"];
  const tab = (validTabs as string[]).includes(rawTab ?? "") ? (rawTab as TabId) : "vendors";
  const vendor = params.get("vendor");
  return { tab, vendor: vendor && vendor.trim().length > 0 ? vendor.trim() : null };
}

export default function Marketplace() {
  const initial = readInitialUrlState();
  const [tab, setTab] = useState<TabId>(initial.tab);
  const initialVendor = initial.vendor;
  return (
    <NerveShell activeHub="nettbutikk" brand="Ditt Produkt" productName="MATRIX" pageCrumbs={["Nettbutikk", "Marketplace"]} pageTitle="Marketplace" pageSubtitle="" nav={nav} accent={accent}>
      <div className="flex flex-col gap-4">
        <div className="flex gap-1 border-b border-white/10" data-testid="tabs-marketplace">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`tab-${t.id}`}
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-sm border-b-2 transition ${
                tab === t.id ? "border-blue-400 text-white" : "border-transparent text-white/60 hover:text-white/90"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === "vendors" && <VendorsTab />}
        {tab === "kyc" && <KycTab />}
        {tab === "kommisjon" && <CommissionTab />}
        {tab === "payouts" && <PayoutsTab />}
        {tab === "splitter" && <SplitRetriesTab initialVendor={initialVendor} />}
      </div>
    </NerveShell>
  );
}

// =====================================================================
// VENDORS
// =====================================================================

function VendorsTab() {
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const { data, isLoading } = useQuery<{ items: Vendor[] }>({
    queryKey: ["/api/admin/marketplace/vendors"],
    queryFn: () => getJSON("/api/admin/marketplace/vendors"),
  });
  const items = data?.items ?? [];

  const stripeOnboard = useMutation({
    mutationFn: (id: string) => postJSON<{ onboardingUrl: string; mock: boolean }>(
      `/api/admin/marketplace/vendors/${id}/stripe/onboarding`,
    ),
    onSuccess: (res) => {
      toast({
        title: res.mock ? "Mock Stripe-konto opprettet" : "Stripe-onboarding klar",
        description: res.onboardingUrl,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/vendors"] });
    },
    onError: (e: Error) => toast({ title: "Onboarding feilet", description: e.message, variant: "destructive" }),
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      postJSON(`/api/admin/marketplace/vendors/${id}/status`, { status }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/vendors"] }),
  });

  const inviteUser = useMutation({
    mutationFn: ({ id, email }: { id: string; email: string }) =>
      postJSON<{ inviteUrl: string }>(`/api/admin/marketplace/vendors/${id}/users`, { email, vendorId: id, role: "owner" }),
    onSuccess: (res) => toast({
      title: "Invitasjon opprettet",
      description: `Aktiverings-URL: ${res.inviteUrl}`,
    }),
    onError: (e: Error) => toast({ title: "Invite feilet", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-between items-center">
        <div className="grid grid-cols-3 gap-3 flex-1">
          <KpiCard label="Aktive vendors" value={String(items.filter((v) => v.status === "active").length)} accent={accent} />
          <KpiCard label="Venter på KYC" value={String(items.filter((v) => v.status === "pending" || v.status === "kyc_review").length)} accent={accent} />
          <KpiCard label="Suspendert/avvist" value={String(items.filter((v) => v.status === "suspended" || v.status === "rejected").length)} accent={accent} />
        </div>
        <button
          type="button"
          data-testid="button-create-vendor"
          onClick={() => setShowCreate(true)}
          className="ml-4 rounded bg-blue-500/80 px-3 py-2 text-sm text-white hover:bg-blue-500"
        >
          + Ny vendor
        </button>
      </div>

      {showCreate && <CreateVendorForm onClose={() => setShowCreate(false)} />}

      <Card title="Vendor-oversikt" accent={accent}>
        {isLoading ? (
          <div className="text-white/60 text-sm">Laster…</div>
        ) : items.length === 0 ? (
          <div className="text-white/60 text-sm" data-testid="text-empty-vendors">
            Ingen vendors enda. Opprett den første over.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-white/60">
              <tr>
                <th className="py-2">Navn</th>
                <th>Org.nr</th>
                <th>Kontakt</th>
                <th>Kommisjon</th>
                <th>Stripe</th>
                <th>Status</th>
                <th className="text-right">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {items.map((v) => (
                <tr key={v.id} className="border-t border-white/10" data-testid={`row-vendor-${v.id}`}>
                  <td className="py-2">
                    <div className="font-medium text-white" data-testid={`text-vendor-name-${v.id}`}>{v.name}</div>
                    <div className="text-xs text-white/50">/{v.slug}</div>
                  </td>
                  <td className="text-white/80">{v.orgNumber ?? "—"}</td>
                  <td className="text-white/80">
                    <div>{v.contactName ?? "—"}</div>
                    <div className="text-xs text-white/50">{v.contactEmail ?? ""}</div>
                  </td>
                  <td className="text-white/80">{formatBps(v.defaultCommissionBps)}</td>
                  <td className="text-xs text-white/60">
                    {v.stripeAccountId ? (
                      <>
                        <div data-testid={`text-stripe-${v.id}`}>{v.stripeAccountId.slice(0, 18)}…</div>
                        <div>{v.stripeChargesEnabled ? "✓ charges" : "× charges"} · {v.stripePayoutsEnabled ? "✓ payouts" : "× payouts"}</div>
                      </>
                    ) : (
                      <span className="text-white/40">Ikke koblet</span>
                    )}
                  </td>
                  <td><StatusPill variant={statusVariant(v.status)}>{v.status}</StatusPill></td>
                  <td className="text-right">
                    <div className="flex flex-col gap-1 items-end">
                      <button
                        type="button"
                        data-testid={`button-stripe-onboard-${v.id}`}
                        onClick={() => stripeOnboard.mutate(v.id)}
                        className="text-xs rounded bg-white/10 px-2 py-1 hover:bg-white/20"
                      >
                        {v.stripeAccountId ? "Reset Stripe" : "Koble Stripe"}
                      </button>
                      {v.status !== "active" && (
                        <button
                          type="button"
                          data-testid={`button-activate-${v.id}`}
                          onClick={() => setStatus.mutate({ id: v.id, status: "active" })}
                          className="text-xs rounded bg-emerald-500/30 px-2 py-1 hover:bg-emerald-500/50"
                        >
                          Aktiver
                        </button>
                      )}
                      {v.status === "active" && (
                        <button
                          type="button"
                          data-testid={`button-suspend-${v.id}`}
                          onClick={() => setStatus.mutate({ id: v.id, status: "suspended" })}
                          className="text-xs rounded bg-amber-500/30 px-2 py-1 hover:bg-amber-500/50"
                        >
                          Suspender
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`button-invite-user-${v.id}`}
                        onClick={() => {
                          const email = window.prompt("E-post for vendor-eier:");
                          if (email) inviteUser.mutate({ id: v.id, email });
                        }}
                        className="text-xs rounded bg-white/10 px-2 py-1 hover:bg-white/20"
                      >
                        Inviter eier
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function CreateVendorForm({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [orgNumber, setOrgNumber] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [iban, setIban] = useState("");
  const [defaultCommissionBps, setBps] = useState(1500);

  const m = useMutation({
    mutationFn: () => postJSON("/api/admin/marketplace/vendors", {
      name, slug, orgNumber: orgNumber || null, countryCode: "NO",
      contactEmail: contactEmail || null, iban: iban || null,
      defaultCommissionBps, payoutSchedule: "weekly", payoutCurrency: "NOK", status: "pending",
    }),
    onSuccess: () => {
      toast({ title: "Vendor opprettet" });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/vendors"] });
      onClose();
    },
    onError: (e: Error) => toast({ title: "Feilet", description: e.message, variant: "destructive" }),
  });

  return (
    <Card title="Ny vendor" accent={accent}>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-white/60">Navn</span>
          <input data-testid="input-name" value={name} onChange={(e) => setName(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-white/60">Slug</span>
          <input data-testid="input-slug" value={slug} onChange={(e) => setSlug(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-white/60">Org.nr</span>
          <input data-testid="input-orgnumber" value={orgNumber} onChange={(e) => setOrgNumber(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-white/60">Kontakt-epost</span>
          <input data-testid="input-email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-white/60">IBAN</span>
          <input data-testid="input-iban" value={iban} onChange={(e) => setIban(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-white/60">Plattform-kommisjon (bps, 10000=100%)</span>
          <input
            data-testid="input-commission-bps"
            type="number"
            value={defaultCommissionBps}
            onChange={(e) => setBps(Number(e.target.value))}
            className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white"
          />
        </label>
      </div>
      <div className="flex gap-2 mt-3">
        <button type="button" data-testid="button-submit-vendor" onClick={() => m.mutate()} className="rounded bg-blue-500/80 px-3 py-1.5 text-sm text-white hover:bg-blue-500">Opprett</button>
        <button type="button" data-testid="button-cancel-vendor" onClick={onClose} className="rounded bg-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/20">Avbryt</button>
      </div>
    </Card>
  );
}

// =====================================================================
// KYC
// =====================================================================

function KycTab() {
  const { toast } = useToast();
  const { data } = useQuery<{ items: KycDoc[] }>({
    queryKey: ["/api/admin/marketplace/kyc/pending"],
    queryFn: () => getJSON("/api/admin/marketplace/kyc/pending"),
  });
  const items = data?.items ?? [];
  const review = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approved" | "rejected" }) =>
      postJSON(`/api/admin/marketplace/kyc/${id}/review`, { decision }),
    onSuccess: () => {
      toast({ title: "KYC-vurdering lagret" });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/kyc/pending"] });
    },
  });
  return (
    <Card title="KYC-godkjenninger" accent={accent}>
      {items.length === 0 ? (
        <div className="text-white/60 text-sm" data-testid="text-empty-kyc">Ingen dokumenter venter på vurdering.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-left text-white/60"><tr><th>Vendor</th><th>Type</th><th>Fil</th><th>Lastet opp</th><th className="text-right">Handling</th></tr></thead>
          <tbody>
            {items.map((d) => (
              <tr key={d.id} className="border-t border-white/10" data-testid={`row-kyc-${d.id}`}>
                <td className="py-2 text-white">{d.vendorName ?? d.vendorId}</td>
                <td className="text-white/80">{d.kind}</td>
                <td className="text-white/80">{d.fileName}</td>
                <td className="text-xs text-white/60">{new Date(d.createdAt).toLocaleString("nb-NO")}</td>
                <td className="text-right">
                  <button type="button" data-testid={`button-approve-kyc-${d.id}`} onClick={() => review.mutate({ id: d.id, decision: "approved" })} className="text-xs rounded bg-emerald-500/30 px-2 py-1 mr-2 hover:bg-emerald-500/50">Godkjenn</button>
                  <button type="button" data-testid={`button-reject-kyc-${d.id}`} onClick={() => review.mutate({ id: d.id, decision: "rejected" })} className="text-xs rounded bg-rose-500/30 px-2 py-1 hover:bg-rose-500/50">Avvis</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

// =====================================================================
// COMMISSION RULES
// =====================================================================

function CommissionTab() {
  const { toast } = useToast();
  const { data: vendorData } = useQuery<{ items: Vendor[] }>({
    queryKey: ["/api/admin/marketplace/vendors"],
    queryFn: () => getJSON("/api/admin/marketplace/vendors"),
  });
  const { data: rulesData } = useQuery<{ items: CommissionRule[] }>({
    queryKey: ["/api/admin/marketplace/commission-rules"],
    queryFn: () => getJSON("/api/admin/marketplace/commission-rules"),
  });
  const vendors = vendorData?.items ?? [];
  const rules = rulesData?.items ?? [];

  const [vendorId, setVendorId] = useState("");
  const [categorySlug, setCategorySlug] = useState("");
  const [bps, setBps] = useState(1500);

  const upsert = useMutation({
    mutationFn: () => postJSON("/api/admin/marketplace/commission-rules", {
      vendorId, categorySlug: categorySlug || null, commissionBps: bps, isActive: true,
    }),
    onSuccess: () => {
      toast({ title: "Regel lagret" });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/commission-rules"] });
    },
    onError: (e: Error) => toast({ title: "Feilet", description: e.message, variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/admin/marketplace/commission-rules/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/commission-rules"] }),
  });

  const vendorName = (id: string) => vendors.find((v) => v.id === id)?.name ?? id;

  return (
    <div className="flex flex-col gap-4">
      <Card title="Ny regel" accent={accent}>
        <div className="grid grid-cols-3 gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-white/60">Vendor</span>
            <select data-testid="select-rule-vendor" value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white">
              <option value="">— velg —</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-white/60">Kategori-slug (valgfri)</span>
            <input data-testid="input-rule-category" value={categorySlug} onChange={(e) => setCategorySlug(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-white/60">Kommisjon (bps)</span>
            <input data-testid="input-rule-bps" type="number" value={bps} onChange={(e) => setBps(Number(e.target.value))} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
          </label>
        </div>
        <button type="button" data-testid="button-save-rule" onClick={() => upsert.mutate()} disabled={!vendorId} className="mt-3 rounded bg-blue-500/80 px-3 py-1.5 text-sm text-white hover:bg-blue-500 disabled:opacity-50">Lagre regel</button>
      </Card>
      <Card title="Aktive regler" accent={accent}>
        {rules.length === 0 ? (
          <div className="text-white/60 text-sm" data-testid="text-empty-rules">Ingen regler — vendor-default brukes.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-white/60"><tr><th>Vendor</th><th>Kategori</th><th>Kommisjon</th><th>Aktiv</th><th className="text-right">Handling</th></tr></thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} className="border-t border-white/10" data-testid={`row-rule-${r.id}`}>
                  <td className="py-2 text-white">{vendorName(r.vendorId)}</td>
                  <td className="text-white/80">{r.categorySlug ?? <span className="text-white/40">alle</span>}</td>
                  <td className="text-white/80">{formatBps(r.commissionBps)}</td>
                  <td>{r.isActive ? "✓" : "—"}</td>
                  <td className="text-right">
                    <button type="button" data-testid={`button-delete-rule-${r.id}`} onClick={() => remove.mutate(r.id)} className="text-xs rounded bg-rose-500/30 px-2 py-1 hover:bg-rose-500/50">Slett</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

// =====================================================================
// PAYOUTS
// =====================================================================

function isoDay(d: Date): string { return d.toISOString().slice(0, 10); }

function PayoutsTab() {
  const { toast } = useToast();
  const today = new Date();
  const lastWeekStart = new Date(today); lastWeekStart.setDate(today.getDate() - 7);
  const [periodStart, setPeriodStart] = useState(isoDay(lastWeekStart));
  const [periodEnd, setPeriodEnd] = useState(isoDay(today));

  const { data: vendorData } = useQuery<{ items: Vendor[] }>({
    queryKey: ["/api/admin/marketplace/vendors"],
    queryFn: () => getJSON("/api/admin/marketplace/vendors"),
  });
  const { data: payoutsData } = useQuery<{ items: Payout[] }>({
    queryKey: ["/api/admin/marketplace/payouts"],
    queryFn: () => getJSON("/api/admin/marketplace/payouts"),
  });
  const items = payoutsData?.items ?? [];
  const vendors = vendorData?.items ?? [];
  const vendorName = (id: string) => vendors.find((v) => v.id === id)?.name ?? id;

  const aggregate = useMutation({
    mutationFn: () => postJSON("/api/admin/marketplace/payouts/aggregate", {
      periodStart: new Date(periodStart).toISOString(),
      periodEnd: new Date(periodEnd).toISOString(),
    }),
    onSuccess: (res: unknown) => {
      const out = res as { payouts?: unknown[]; skippedReason?: string };
      toast({
        title: "Aggregering ferdig",
        description: out.skippedReason ?? `${out.payouts?.length ?? 0} payout(s) opprettet/oppdatert`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/payouts"] });
    },
  });

  const trigger = useMutation({
    mutationFn: (id: string) => postJSON(`/api/admin/marketplace/payouts/${id}/trigger`),
    onSuccess: () => {
      toast({ title: "Payout trigget" });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/marketplace/payouts"] });
    },
  });

  const totalNet = items.filter((p) => p.status === "paid").reduce((s, p) => s + p.netOre, 0);
  const totalPending = items.filter((p) => p.status === "pending" || p.status === "processing").reduce((s, p) => s + p.netOre, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        <KpiCard label="Utbetalt totalt" value={formatCurrency(totalNet, "NOK")} accent={accent} />
        <KpiCard label="Pending payouts" value={formatCurrency(totalPending, "NOK")} accent={accent} />
        <KpiCard label="Antall aggregat" value={String(items.length)} accent={accent} />
      </div>
      <Card title="Aggregerings-runde" accent={accent}>
        <div className="flex items-end gap-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-white/60">Periode start</span>
            <input data-testid="input-period-start" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-white/60">Periode slutt</span>
            <input data-testid="input-period-end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white" />
          </label>
          <button type="button" data-testid="button-aggregate-payouts" onClick={() => aggregate.mutate()} className="rounded bg-blue-500/80 px-3 py-1.5 text-white hover:bg-blue-500">Aggreger</button>
        </div>
        <div className="text-xs text-white/50 mt-2">
          Scheduler kjører ukentlig automatisk. Manuell aggregering er for ad-hoc rebuilds — eksisterende linjer hoppes over.
        </div>
      </Card>
      <Card title="Payouts" accent={accent}>
        {items.length === 0 ? (
          <div className="text-white/60 text-sm" data-testid="text-empty-payouts">Ingen payouts enda.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-white/60"><tr><th>Vendor</th><th>Periode</th><th>Linjer</th><th>Brutto</th><th>Plattform</th><th>Netto</th><th>Status</th><th className="text-right">Handling</th></tr></thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-t border-white/10" data-testid={`row-payout-${p.id}`}>
                  <td className="py-2 text-white">{vendorName(p.vendorId)}</td>
                  <td className="text-xs text-white/60">{new Date(p.periodStart).toLocaleDateString("nb-NO")} → {new Date(p.periodEnd).toLocaleDateString("nb-NO")}</td>
                  <td className="text-white/80">{p.lineCount}</td>
                  <td className="text-white/80">{formatCurrency(p.grossOre, p.currency)}</td>
                  <td className="text-white/80">{formatCurrency(p.feeOre, p.currency)}</td>
                  <td className="text-white font-medium" data-testid={`text-net-${p.id}`}>{formatCurrency(p.netOre, p.currency)}</td>
                  <td>
                    <StatusPill variant={statusVariant(p.status)}>{p.status}</StatusPill>
                    {p.failureReason && <div className="text-xs text-rose-300 mt-1">{p.failureReason}</div>}
                  </td>
                  <td className="text-right">
                    {(p.status === "pending" || p.status === "failed") && (
                      <button type="button" data-testid={`button-trigger-payout-${p.id}`} onClick={() => trigger.mutate(p.id)} className="text-xs rounded bg-emerald-500/30 px-2 py-1 hover:bg-emerald-500/50">Trigger</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

// =====================================================================
// Task #2997 — UTSATTE FULFILLMENT-SPLITTINGER
// =====================================================================

interface SplitRetry {
  id: string;
  orderId: string;
  status: string;
  attempts: number;
  vendorId: string | null;
  code: string | null;
  errorMessage: string | null;
  lastAttemptAt: string | null;
  startedAt: string;
  finishedAt: string | null;
  fatal: boolean;
  exhausted: boolean;
}

// Task #3007 — vendor-snooze: drift kvitterer ut én vendor som "kjent nede"
// midlertidig. Bruker eksisterende driftsko-snooze-mekanikk
// (kind=fulfillment_split_backlog, entityKey=vendorId).
interface SnoozeRow {
  kind: string;
  entityKey: string;
  expiresAt: string;
  reason: string | null;
  snoozedBy: string | null;
  snoozedAt: string;
}

const SNOOZE_DURATIONS: Array<{ label: string; hours: number }> = [
  { label: "4 timer", hours: 4 },
  { label: "1 dag", hours: 24 },
  { label: "3 dager", hours: 72 },
];

function formatSnoozeRemaining(expiresAt: string): string {
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return "utløpt";
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `${mins} min igjen`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `${hours} t igjen`;
  return `${Math.round(hours / 24)} d igjen`;
}

function VendorSnoozeDialog(props: {
  vendorId: string;
  vendorLabel: string;
  onClose: () => void;
  onSubmit: (input: { hours: number; reason: string }) => void;
  isSubmitting: boolean;
}) {
  const [hours, setHours] = useState<number>(SNOOZE_DURATIONS[0].hours);
  const [reason, setReason] = useState("");
  const canSubmit = reason.trim().length > 0 && !props.isSubmitting;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      data-testid={`dialog-snooze-vendor-${props.vendorId}`}
      onClick={props.onClose}
    >
      <div
        className="w-full max-w-md rounded-lg border border-white/10 bg-neutral-900 p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-white text-base font-medium mb-1">Snooze vendor-alarm</h3>
        <p className="text-xs text-white/60 mb-4 break-words">
          Vendor: <span className="font-mono">{props.vendorLabel}</span>
        </p>

        <label className="flex flex-col gap-1 text-sm mb-3">
          <span className="text-white/60">Varighet</span>
          <select
            data-testid="select-snooze-duration"
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
            className="bg-black/30 border border-white/10 rounded px-2 py-1.5 text-white"
          >
            {SNOOZE_DURATIONS.map((d) => (
              <option key={d.hours} value={d.hours}>{d.label}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm mb-4">
          <span className="text-white/60">Begrunnelse (kort)</span>
          <textarea
            data-testid="textarea-snooze-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="F.eks. Stripe KYC-godkjenning pågår, antatt klar i morgen."
            className="bg-black/30 border border-white/10 rounded px-2 py-1.5 text-white text-sm"
          />
        </label>

        <div className="flex justify-end gap-2">
          <button
            type="button"
            data-testid="button-snooze-cancel"
            onClick={props.onClose}
            className="rounded bg-white/10 px-3 py-1.5 text-sm text-white hover:bg-white/20"
          >
            Avbryt
          </button>
          <button
            type="button"
            data-testid="button-snooze-confirm"
            disabled={!canSubmit}
            onClick={() => props.onSubmit({ hours, reason: reason.trim() })}
            className="rounded bg-amber-500/80 px-3 py-1.5 text-sm text-white hover:bg-amber-500 disabled:opacity-40"
          >
            {props.isSubmitting ? "Lagrer…" : "Snooze"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Task #3008 — Vendor-aggregat over utsatte splitter.
interface VendorBacklog {
  vendorId: string | null;
  vendorName: string | null;
  pendingCount: number;
  failedCount: number;
  oldestStartedAt: string | null;
  oldestAgeSeconds: number | null;
  trend24h: number[];
}

function formatAge(seconds: number | null): string {
  if (seconds === null || seconds < 0) return "—";
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}t ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}t`;
}

function Sparkline({ values, testId }: { values: number[]; testId?: string }) {
  const w = 96;
  const h = 24;
  const max = Math.max(1, ...values);
  const n = values.length;
  const stepX = n > 1 ? w / (n - 1) : w;
  const pts = values.map((v, i) => {
    const x = i * stepX;
    const y = h - (v / max) * (h - 2) - 1;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const last = values[values.length - 1] ?? 0;
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible" data-testid={testId}>
      <polyline
        points={pts}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        className={last > 0 ? "text-amber-300" : "text-white/30"}
      />
    </svg>
  );
}

function SplitRetriesTab({ initialVendor = null }: { initialVendor?: string | null }) {
  const { toast } = useToast();
  // Task #3009 — `initialVendor` kommer fra ?vendor= i URL-en (lenke fra
  // drift-varselet). Når satt, åpner vi med vendor-id i søket og "alle
  // statuser" så drift ser hele backloggen for den vendoren, ikke bare
  // pending.
  const [statusFilter, setStatusFilter] = useState<"pending" | "failed" | "completed" | "all">(
    initialVendor ? "all" : "pending",
  );
  const [search, setSearch] = useState(initialVendor ?? "");
  const [searchInput, setSearchInput] = useState(initialVendor ?? "");
  // Task #3007 — vendor-id som er åpen i snooze-modalen, eller null.
  const [snoozeTarget, setSnoozeTarget] = useState<{ vendorId: string; label: string } | null>(null);
  // Task #3002 — utvalg for bulk-aksjoner. Holder kun id-er som
  // fortsatt finnes i den nåværende sidens `items` — alt annet renses
  // når data eller filter endrer seg.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const qs = new URLSearchParams();
  if (statusFilter !== "all") qs.set("status", statusFilter);
  if (search) qs.set("search", search);
  const url = `/api/admin/marketplace/fulfillment-split-retries?${qs.toString()}`;

  const { data, isLoading } = useQuery<{ items: SplitRetry[]; total: number }>({
    queryKey: [url],
    queryFn: () => getJSON(url),
  });
  const items = data?.items ?? [];

  // Task #3008 — Vendor-aggregat. Egen query slik at det oppdateres
  // uavhengig av status/søk-filteret på detalj-listen.
  const vendorBacklogUrl = `/api/admin/marketplace/fulfillment-split-retries/by-vendor`;
  const { data: vendorBacklog, isLoading: isLoadingBacklog } = useQuery<{ items: VendorBacklog[]; generatedAt: string }>({
    queryKey: [vendorBacklogUrl],
    queryFn: () => getJSON(vendorBacklogUrl),
  });
  const vendorRows = vendorBacklog?.items ?? [];

  // Klikk på vendor-rad åpner detalj-listen filtrert på vendor-id.
  const focusVendor = (vendorId: string | null) => {
    if (!vendorId) return;
    setSearchInput(vendorId);
    setSearch(vendorId);
    setStatusFilter("all");
  };

  // Rens utvalget når lasten endrer seg slik at vi aldri sender id-er
  // bruker ikke lenger ser. Speiler tab-bytte / filter-bytte / refetch.
  const visibleKey = items.map((i) => i.id).join(",");
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const visibleSet = new Set(items.map((i) => i.id));
      const next = new Set<string>();
      let changed = false;
      prev.forEach((id) => { if (visibleSet.has(id)) next.add(id); else changed = true; });
      return changed ? next : prev;
    });
    // items kommer fra samme query — visibleKey er den stabile signaturen.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleKey]);

  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };
  const allVisibleSelected = items.length > 0 && items.every((i) => selectedIds.has(i.id));
  const toggleAllVisible = () => {
    setSelectedIds((prev) => {
      if (allVisibleSelected) {
        const next = new Set(prev);
        items.forEach((i) => next.delete(i.id));
        return next;
      }
      const next = new Set(prev);
      items.forEach((i) => next.add(i.id));
      return next;
    });
  };

  const bulkRetry = useMutation({
    mutationFn: (ids: string[]) => postJSON<{
      results: Array<{ id: string; ok: boolean; outcome?: string; error?: string }>;
      summary: { total: number; completed: number; deferred: number; failed: number; errors: number };
    }>(`/api/admin/marketplace/fulfillment-split-retries/bulk-retry`, { ids }),
    onSuccess: (res) => {
      const s = res.summary;
      toast({
        title: `Bulk-retry: ${s.completed}/${s.total} fullført`,
        description: `Utsatt: ${s.deferred} · Feilet: ${s.failed} · Avvist: ${s.errors}`,
        variant: s.failed + s.errors > 0 ? "destructive" : undefined,
      });
      setSelectedIds(new Set());
      queryClient.invalidateQueries({ queryKey: [url] });
      queryClient.invalidateQueries({ queryKey: [vendorBacklogUrl] });
    },
    onError: (e: Error) => toast({ title: "Bulk-retry feilet", description: e.message, variant: "destructive" }),
  });

  const bulkMarkHandled = useMutation({
    mutationFn: (ids: string[]) => postJSON<{
      results: Array<{ id: string; ok: boolean; error?: string }>;
      summary: { total: number; handled: number; errors: number };
    }>(`/api/admin/marketplace/fulfillment-split-retries/bulk-mark-handled`, { ids }),
    onSuccess: (res) => {
      const s = res.summary;
      toast({
        title: `Markert håndtert: ${s.handled}/${s.total}`,
        description: s.errors > 0 ? `Avvist: ${s.errors}` : "Radene er flyttet ut av køen.",
        variant: s.errors > 0 ? "destructive" : undefined,
      });
      setSelectedIds(new Set());
      queryClient.invalidateQueries({ queryKey: [url] });
      queryClient.invalidateQueries({ queryKey: [vendorBacklogUrl] });
    },
    onError: (e: Error) => toast({ title: "Markering feilet", description: e.message, variant: "destructive" }),
  });

  const retry = useMutation({
    mutationFn: (id: string) => postJSON<{ outcome: string; errorMessage: string | null }>(
      `/api/admin/marketplace/fulfillment-split-retries/${id}/retry`,
    ),
    onSuccess: (res) => {
      toast({
        title: res.outcome === "completed" ? "Splittet på nytt" : res.outcome === "deferred" ? "Fortsatt utsatt" : "Feilet igjen",
        description: res.errorMessage ?? "Fulfillment-ordrer opprettet for ordren.",
        variant: res.outcome === "failed" ? "destructive" : undefined,
      });
      queryClient.invalidateQueries({ queryKey: [url] });
      queryClient.invalidateQueries({ queryKey: [vendorBacklogUrl] });
    },
    onError: (e: Error) => toast({ title: "Re-trigger feilet", description: e.message, variant: "destructive" }),
  });

  // Task #3007 — hent aktive vendor-snoozes for fulfillment-backlog så vi
  // kan vise badge på rader og bytte knapp-tekst pr vendor-gruppe.
  const snoozesUrl = "/api/admin/driftsko-alerts/snoozes?kind=fulfillment_split_backlog";
  const { data: snoozesData } = useQuery<{ rows: SnoozeRow[] }>({
    queryKey: [snoozesUrl],
    queryFn: () => getJSON(snoozesUrl),
    refetchInterval: 60_000,
  });
  const snoozeByVendor = new Map<string, SnoozeRow>();
  (snoozesData?.rows ?? []).forEach((r) => snoozeByVendor.set(r.entityKey, r));

  const snoozeMutation = useMutation({
    mutationFn: (input: { vendorId: string; hours: number; reason: string }) =>
      postJSON<{ snooze: SnoozeRow }>("/api/admin/driftsko-alerts/snooze", {
        kind: "fulfillment_split_backlog",
        entityKey: input.vendorId,
        hours: input.hours,
        reason: input.reason,
      }),
    onSuccess: () => {
      toast({ title: "Vendor-alarm snoozet", description: "Alarmen er midlertidig undertrykt." });
      setSnoozeTarget(null);
      queryClient.invalidateQueries({ queryKey: [snoozesUrl] });
    },
    onError: (e: Error) => toast({ title: "Snooze feilet", description: e.message, variant: "destructive" }),
  });

  const unsnoozeMutation = useMutation({
    mutationFn: (vendorId: string) =>
      apiRequest("DELETE", "/api/admin/driftsko-alerts/snooze", {
        kind: "fulfillment_split_backlog",
        entityKey: vendorId,
      }).then((r) => r.json()),
    onSuccess: () => {
      toast({ title: "Snooze opphevet", description: "Vendor-alarmen er aktiv igjen." });
      queryClient.invalidateQueries({ queryKey: [snoozesUrl] });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke oppheve snooze", description: e.message, variant: "destructive" }),
  });

  // Unike vendor-id-er i den nåværende sidens rader (skip null/duplicat).
  const vendorGroups = (() => {
    const seen = new Map<string, number>();
    for (const it of items) {
      if (!it.vendorId) continue;
      seen.set(it.vendorId, (seen.get(it.vendorId) ?? 0) + 1);
    }
    return Array.from(seen.entries()).map(([vendorId, count]) => ({ vendorId, count }));
  })();

  const pendingCount = items.filter((i) => i.status === "pending").length;
  const failedCount = items.filter((i) => i.status === "failed").length;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-3">
        <KpiCard label="Pending" value={String(pendingCount)} accent={accent} />
        <KpiCard label="Failed" value={String(failedCount)} accent={accent} />
        <KpiCard label="Totalt vist" value={String(items.length)} accent={accent} />
      </div>

      {/* Task #3008 — Vendor-aggregat: hvor lenge har hver vendor hatt
          utsatte ordrer? Klikk en rad for å filtrere detalj-listen. */}
      <Card title="Backlog pr. vendor" accent={accent}>
        {isLoadingBacklog ? (
          <div className="text-white/60 text-sm">Laster…</div>
        ) : vendorRows.length === 0 ? (
          <div className="text-white/60 text-sm" data-testid="text-empty-vendor-backlog">
            Ingen vendorer har åpne pending/failed-rader akkurat nå.
          </div>
        ) : (
          <table className="w-full text-sm" data-testid="table-vendor-backlog">
            <thead className="text-left text-white/60">
              <tr>
                <th className="py-2">Vendor</th>
                <th>Pending</th>
                <th>Failed</th>
                <th>Eldste rad</th>
                <th>Trend siste 24t</th>
              </tr>
            </thead>
            <tbody>
              {vendorRows.map((v) => {
                const key = v.vendorId ?? "__unknown__";
                const trend24Sum = v.trend24h.reduce((a, b) => a + b, 0);
                return (
                  <tr
                    key={key}
                    className={`border-t border-white/10 ${v.vendorId ? "cursor-pointer hover:bg-white/5" : ""}`}
                    onClick={() => focusVendor(v.vendorId)}
                    data-testid={`row-vendor-backlog-${key}`}
                  >
                    <td className="py-2 text-white">
                      <div data-testid={`text-vendor-backlog-name-${key}`}>
                        {v.vendorName ?? (v.vendorId ? "Ukjent vendor" : "Uten vendor-id")}
                      </div>
                      {v.vendorId && (
                        <div className="text-xs text-white/40 font-mono" data-testid={`text-vendor-backlog-id-${key}`}>
                          {v.vendorId}
                        </div>
                      )}
                    </td>
                    <td className="text-amber-300" data-testid={`text-vendor-backlog-pending-${key}`}>
                      {v.pendingCount}
                    </td>
                    <td className="text-rose-300" data-testid={`text-vendor-backlog-failed-${key}`}>
                      {v.failedCount}
                    </td>
                    <td className="text-white/80" data-testid={`text-vendor-backlog-age-${key}`}>
                      {formatAge(v.oldestAgeSeconds)}
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <Sparkline values={v.trend24h} testId={`sparkline-vendor-backlog-${key}`} />
                        <span className="text-xs text-white/50" data-testid={`text-vendor-backlog-trend-sum-${key}`}>
                          {trend24Sum}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Filter" accent={accent}>
        <div className="flex flex-wrap gap-3 items-end text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-white/60">Status</span>
            <select
              data-testid="select-split-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white"
            >
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="completed">Completed</option>
              <option value="all">Alle</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 flex-1 min-w-[220px]">
            <span className="text-white/60">Søk ordre-id eller vendor-id</span>
            <input
              data-testid="input-split-search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") setSearch(searchInput.trim()); }}
              placeholder="ord_… eller vendor-uuid"
              className="bg-black/30 border border-white/10 rounded px-2 py-1 text-white"
            />
          </label>
          <button
            type="button"
            data-testid="button-split-search"
            onClick={() => setSearch(searchInput.trim())}
            className="rounded bg-blue-500/80 px-3 py-1.5 text-white hover:bg-blue-500"
          >
            Søk
          </button>
          {search && (
            <button
              type="button"
              data-testid="button-split-clear-search"
              onClick={() => { setSearchInput(""); setSearch(""); }}
              className="rounded bg-white/10 px-3 py-1.5 text-white hover:bg-white/20"
            >
              Nullstill
            </button>
          )}
        </div>
      </Card>

      {/* Task #3007 — vendor-snooze-panel: én rad pr vendor i kø. */}
      {vendorGroups.length > 0 && (
        <Card title="Vendor-alarmer" accent={accent}>
          <div className="text-xs text-white/60 mb-2">
            Snooze undertrykker backlog-alarmen for en vendor i en kort periode (f.eks. når Stripe KYC tar 24 t). Selve rad-køen røres ikke.
          </div>
          <div className="flex flex-col gap-1.5">
            {vendorGroups.map(({ vendorId, count }) => {
              const snooze = snoozeByVendor.get(vendorId);
              return (
                <div
                  key={vendorId}
                  className="flex flex-wrap items-center gap-2 rounded border border-white/10 bg-black/20 px-3 py-2"
                  data-testid={`row-vendor-snooze-${vendorId}`}
                >
                  <span className="font-mono text-xs text-white/80">{vendorId}</span>
                  <span className="text-xs text-white/50">{count} rad{count === 1 ? "" : "er"} i kø</span>
                  {snooze && (
                    <span
                      data-testid={`badge-snoozed-${vendorId}`}
                      className="rounded bg-amber-500/30 px-2 py-0.5 text-xs text-amber-100"
                      title={snooze.reason ?? undefined}
                    >
                      Snoozet · {formatSnoozeRemaining(snooze.expiresAt)}
                      {snooze.reason ? ` · ${snooze.reason}` : ""}
                    </span>
                  )}
                  <div className="flex-1" />
                  {snooze ? (
                    <button
                      type="button"
                      data-testid={`button-unsnooze-vendor-${vendorId}`}
                      onClick={() => unsnoozeMutation.mutate(vendorId)}
                      disabled={unsnoozeMutation.isPending}
                      className="rounded bg-white/10 px-3 py-1 text-xs text-white hover:bg-white/20 disabled:opacity-40"
                    >
                      Aktiver alarm igjen
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid={`button-snooze-vendor-${vendorId}`}
                      onClick={() => setSnoozeTarget({ vendorId, label: vendorId })}
                      className="rounded bg-amber-500/30 px-3 py-1 text-xs text-white hover:bg-amber-500/50"
                    >
                      Snooze vendor-alarm
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {snoozeTarget && (
        <VendorSnoozeDialog
          vendorId={snoozeTarget.vendorId}
          vendorLabel={snoozeTarget.label}
          onClose={() => setSnoozeTarget(null)}
          onSubmit={({ hours, reason }) =>
            snoozeMutation.mutate({ vendorId: snoozeTarget.vendorId, hours, reason })
          }
          isSubmitting={snoozeMutation.isPending}
        />
      )}

      <Card title="Utsatte vendor-splitter" accent={accent}>
        {/* Task #3002 — Bulk-toolbar. Vises alltid når det finnes rader,
            knappene er disabled uten utvalg så drift skjønner kjapt at
            de må krysse av først. */}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 mb-3 pb-3 border-b border-white/10">
            <span className="text-xs text-white/60" data-testid="text-split-selected-count">
              {selectedIds.size} av {items.length} valgt
            </span>
            <div className="flex-1" />
            <button
              type="button"
              data-testid="button-bulk-retry-splits"
              onClick={() => bulkRetry.mutate(Array.from(selectedIds))}
              disabled={selectedIds.size === 0 || bulkRetry.isPending || bulkMarkHandled.isPending}
              className="text-xs rounded bg-emerald-500/30 px-3 py-1.5 hover:bg-emerald-500/50 disabled:opacity-40 text-white"
            >
              {bulkRetry.isPending ? "Kjører…" : "Prøv på nytt valgte"}
            </button>
            <button
              type="button"
              data-testid="button-bulk-mark-handled-splits"
              onClick={() => {
                if (selectedIds.size === 0) return;
                const ok = window.confirm(
                  `Markere ${selectedIds.size} rad(er) som manuelt håndtert? Fulfillment kjøres ikke — raden flyttes bare ut av køen.`,
                );
                if (ok) bulkMarkHandled.mutate(Array.from(selectedIds));
              }}
              disabled={selectedIds.size === 0 || bulkRetry.isPending || bulkMarkHandled.isPending}
              className="text-xs rounded bg-amber-500/30 px-3 py-1.5 hover:bg-amber-500/50 disabled:opacity-40 text-white"
            >
              {bulkMarkHandled.isPending ? "Lagrer…" : "Markér håndtert"}
            </button>
          </div>
        )}
        {isLoading ? (
          <div className="text-white/60 text-sm">Laster…</div>
        ) : items.length === 0 ? (
          <div className="text-white/60 text-sm" data-testid="text-empty-splits">
            Ingen rader matcher filteret.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-white/60">
              <tr>
                <th className="py-2 w-8">
                  <input
                    type="checkbox"
                    data-testid="checkbox-split-select-all"
                    checked={allVisibleSelected}
                    onChange={toggleAllVisible}
                    aria-label="Velg alle synlige"
                  />
                </th>
                <th className="py-2">Ordre</th>
                <th>Vendor</th>
                <th>Kode</th>
                <th>Forsøk</th>
                <th>Sist forsøkt</th>
                <th>Status</th>
                <th>Siste feilmelding</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="border-t border-white/10 align-top" data-testid={`row-split-${r.id}`}>
                  <td className="py-2">
                    <input
                      type="checkbox"
                      data-testid={`checkbox-split-${r.id}`}
                      checked={selectedIds.has(r.id)}
                      onChange={() => toggleOne(r.id)}
                      aria-label={`Velg ordre ${r.orderId}`}
                    />
                  </td>
                  <td className="py-2 text-white font-mono text-xs" data-testid={`text-split-order-${r.id}`}>{r.orderId}</td>
                  <td className="text-white/80 font-mono text-xs" data-testid={`text-split-vendor-${r.id}`}>
                    {r.vendorId ?? "—"}
                    {r.vendorId && snoozeByVendor.has(r.vendorId) && (
                      <span
                        data-testid={`badge-row-snoozed-${r.id}`}
                        className="ml-1 rounded bg-amber-500/30 px-1.5 py-0.5 text-[10px] text-amber-100 align-middle"
                      >
                        snoozet
                      </span>
                    )}
                  </td>
                  <td className="text-white/70 text-xs">{r.code ?? "—"}</td>
                  <td className="text-white/80">{r.attempts}</td>
                  <td className="text-xs text-white/60">
                    {r.lastAttemptAt ? new Date(r.lastAttemptAt).toLocaleString("nb-NO") : "—"}
                  </td>
                  <td>
                    <StatusPill variant={statusVariant(r.status)}>{r.status}</StatusPill>
                    {r.exhausted && <div className="text-xs text-amber-300 mt-1">Tom for retries</div>}
                    {r.fatal && <div className="text-xs text-rose-300 mt-1">Fatal</div>}
                  </td>
                  <td className="text-xs text-rose-300/90 max-w-[280px] break-words" data-testid={`text-split-error-${r.id}`}>
                    {r.errorMessage ?? "—"}
                  </td>
                  <td className="text-right">
                    <button
                      type="button"
                      data-testid={`button-retry-split-${r.id}`}
                      onClick={() => retry.mutate(r.id)}
                      disabled={retry.isPending}
                      className="text-xs rounded bg-emerald-500/30 px-2 py-1 hover:bg-emerald-500/50 disabled:opacity-50"
                    >
                      Prøv på nytt
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
