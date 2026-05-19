// Task #2297 — B2B-administrasjon. Samler bedriftskunder, prislister,
// tilbud, godkjenninger, kreditt og purring i én side med faner.
//
// DTO-felter speiler shared/schema/b2b.ts (creditLimitOre, paymentTermsDays,
// totalOre, etc.) — ikke endre uten å oppdatere både route og UI.

import { Fragment, useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatCurrency } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("b2b");

// Task #2412 — "prislister"-fanen er fjernet sammen med legacy
// `b2b_price_lists*`-tabellene. Bruk unified-pricing-flyten i stedet.
type TabId = "kunder" | "rfq" | "tilbud" | "godkjenninger" | "kontrakt" | "purring" | "innstillinger";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "kunder", label: "Bedriftskunder" },
  { id: "rfq", label: "RFQ" },
  { id: "tilbud", label: "Tilbud" },
  { id: "godkjenninger", label: "Godkjenninger" },
  { id: "kontrakt", label: "Kontrakt-priser" },
  { id: "purring", label: "Purring" },
  { id: "innstillinger", label: "Innstillinger" },
];

async function getJSON<T>(url: string): Promise<T> {
  const res = await apiRequest("GET", url);
  return (await res.json()) as T;
}

async function postJSON<T>(url: string, body?: unknown): Promise<T> {
  const res = await apiRequest("POST", url, body);
  return (await res.json()) as T;
}

interface BusinessAccount {
  id: string;
  name: string;
  orgNumber: string | null;
  billingEmail: string | null;
  status: string;
  creditLimitOre: number;
  creditCurrency: string;
  paymentTermsDays: number;
  approvalThresholdOre: number;
}

interface BusinessUser {
  id: string;
  customerId: string;
  role: string;
  canApproveAboveOre: number;
  isActive: boolean;
  invitedAt: string | null;
  acceptedAt: string | null;
}

const MEMBER_ROLES = ["admin", "purchaser", "viewer"] as const;

interface Quote {
  id: string;
  quoteNumber: string;
  status: string;
  totalOre: number;
  currency: string;
  validUntil: string | null;
  createdAt: string;
}

interface Approval {
  id: string;
  amountOre: number;
  currency: string;
  status: string;
  comment: string | null;
  purchaseOrderRef: string | null;
  requestedAt: string;
  // Task #2551 — order_id settes når godkjenning auto-konverteres til
  // ordre. Null på approved-rader betyr at konverteringen feilet.
  orderId: string | null;
  decidedAt: string | null;
}

interface ContractTier {
  minVolume: number;
  priceOre: number;
}

interface ContractAgreement {
  id: string;
  productId: string;
  variantId: string | null;
  tiers: ContractTier[];
  year: number;
  status: string;
  validFrom: string | null;
  validTo: string | null;
}

interface DunningRow {
  orderId: string;
  invoiceNumber: string | null;
  amountOre: number;
  daysOverdue: number;
  step: 1 | 2 | 3 | "collections";
  // Task #2509 — sporing fra automatisk purrings-jobb.
  stepsSent: Array<1 | 2 | 3>;
  lastSentAt: string | null;
  collectionsAt: string | null;
}

interface DunningJobStatus {
  name: string;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastResult: string | null;
  lastError: string | null;
  ageMinutes: number | null;
}

function fmtDateTime(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("nb-NO");
}

function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("nb-NO");
}

function statusTone(s: string): "ok" | "warn" | "crit" | "info" | "neutral" {
  if (["active", "approved", "accepted", "ok"].includes(s)) return "ok";
  if (["pending", "sent", "viewed", "draft"].includes(s)) return "info";
  if (["suspended", "rejected", "expired", "declined"].includes(s)) return "crit";
  return "neutral";
}

function MembersPanel({ accountId, currency }: { accountId: string; currency: string }) {
  const { toast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "business-users", accountId],
    queryFn: () => getJSON<{ items: BusinessUser[] }>(`/api/admin/b2b/business-accounts/${accountId}/users`),
  });
  const [form, setForm] = useState({ customerId: "", role: "purchaser", limitKr: "" });

  const addMut = useMutation({
    mutationFn: () =>
      postJSON(`/api/admin/b2b/business-accounts/${accountId}/users`, {
        customerId: form.customerId,
        role: form.role,
        canApproveAboveOre: form.limitKr ? Math.round(Number(form.limitKr) * 100) : 0,
      }),
    onSuccess: () => {
      toast({ title: "Medlem lagt til" });
      setForm({ customerId: "", role: "purchaser", limitKr: "" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "business-users", accountId] });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke legge til", description: e.message, variant: "destructive" }),
  });

  const updateMut = useMutation({
    mutationFn: (vars: { id: string; patch: Partial<BusinessUser> }) =>
      apiRequest("PATCH", `/api/admin/b2b/business-users/${vars.id}`, vars.patch).then((r) => r.json()),
    onSuccess: () => {
      toast({ title: "Medlem oppdatert" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "business-users", accountId] });
    },
    onError: (e: Error) => toast({ title: "Feilet", description: e.message, variant: "destructive" }),
  });

  const removeMut = useMutation({
    mutationFn: (id: string) => apiRequest("DELETE", `/api/admin/b2b/business-users/${id}`),
    onSuccess: () => {
      toast({ title: "Medlem fjernet" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "business-users", accountId] });
    },
    onError: (e: Error) => toast({ title: "Feilet", description: e.message, variant: "destructive" }),
  });

  return (
    <div className="bg-slate-50 border-t border-slate-200 px-4 py-3">
      <div className="text-xs text-slate-500 uppercase tracking-wide mb-2">Medlemmer (innkjøpere)</div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2 mb-3">
        <input
          className="px-2 py-1.5 rounded border border-slate-300 text-sm md:col-span-2"
          placeholder="Kunde-ID (customer.id)"
          value={form.customerId}
          onChange={(e) => setForm({ ...form, customerId: e.target.value })}
          data-testid={`input-member-customer-${accountId}`}
        />
        <select
          className="px-2 py-1.5 rounded border border-slate-300 text-sm"
          value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value })}
          data-testid={`select-member-role-${accountId}`}
        >
          {MEMBER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
        <div className="flex gap-2">
          <input
            className="px-2 py-1.5 rounded border border-slate-300 text-sm flex-1"
            placeholder="Egen fullmakt (kr, 0 = av)"
            type="number"
            value={form.limitKr}
            onChange={(e) => setForm({ ...form, limitKr: e.target.value })}
            data-testid={`input-member-limit-${accountId}`}
          />
          <button
            type="button"
            disabled={!form.customerId || addMut.isPending}
            className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs disabled:opacity-50"
            onClick={() => addMut.mutate()}
            data-testid={`button-add-member-${accountId}`}
          >
            + Legg til
          </button>
        </div>
      </div>
      {isLoading ? (
        <div className="text-sm text-slate-500 py-3">Laster medlemmer...</div>
      ) : !data?.items?.length ? (
        <div className="text-sm text-slate-500 py-3">Ingen medlemmer registrert.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-1">Kunde-ID</th>
              <th className="text-left px-2 py-1">Rolle</th>
              <th className="text-right px-2 py-1">Egen fullmakt</th>
              <th className="text-left px-2 py-1">Status</th>
              <th className="text-right px-2 py-1">Handling</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((u) => (
              <tr key={u.id} className="border-t border-slate-200" data-testid={`row-member-${u.id}`}>
                <td className="px-2 py-1 font-mono text-xs">{u.customerId}</td>
                <td className="px-2 py-1">
                  <select
                    className="px-1.5 py-0.5 rounded border border-slate-300 text-xs"
                    value={u.role}
                    onChange={(e) => updateMut.mutate({ id: u.id, patch: { role: e.target.value } })}
                    data-testid={`select-role-${u.id}`}
                  >
                    {MEMBER_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                </td>
                <td className="px-2 py-1 text-right">
                  {u.canApproveAboveOre > 0 ? formatCurrency(u.canApproveAboveOre, currency) : "—"}
                </td>
                <td className="px-2 py-1">
                  <StatusPill tone={u.isActive ? "ok" : "neutral"}>{u.isActive ? "aktiv" : "inaktiv"}</StatusPill>
                </td>
                <td className="px-2 py-1 text-right">
                  <button
                    type="button"
                    className="px-2 py-0.5 rounded border border-slate-300 text-xs mr-1"
                    onClick={() => updateMut.mutate({ id: u.id, patch: { isActive: !u.isActive } })}
                    data-testid={`button-toggle-active-${u.id}`}
                  >
                    {u.isActive ? "Deaktiver" : "Aktiver"}
                  </button>
                  <button
                    type="button"
                    className="px-2 py-0.5 rounded bg-rose-600 text-white text-xs"
                    onClick={() => removeMut.mutate(u.id)}
                    data-testid={`button-remove-member-${u.id}`}
                  >
                    Fjern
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

interface PaymentHistoryDto {
  source?: string;
  totalReports?: number;
  onTime?: number;
  late?: number;
  defaults?: number;
  collections?: number;
  averagePaymentDays?: number | null;
  lastReportedAt?: string | null;
}

interface CreditCheckRow {
  id: string;
  provider: string;
  score: number | null;
  riskBand: string | null;
  recommendedLimitOre: number | null;
  paymentHistory: PaymentHistoryDto | null;
  status: string;
  errorMessage: string | null;
  checkedAt: string;
  expiresAt: string | null;
}

interface CreditProviderInfo {
  key: string;
  displayName: string;
  defaultCacheSeconds: number | null;
  // Task #2600 — autoritativ flagg fra server: provider-adapteren har
  // faktisk kjørbare credentials i runtime (env-vars + ev. tenant-config).
  runtimeReady?: boolean;
}

function riskTone(band: string | null | undefined): "ok" | "warn" | "crit" | "neutral" {
  if (band === "white") return "ok";
  if (band === "yellow") return "warn";
  if (band === "red") return "crit";
  return "neutral";
}

function CreditPanel({ accountId, currency }: { accountId: string; currency: string }) {
  const { toast } = useToast();
  const [providerOverride, setProviderOverride] = useState<string>("");
  const historyQ = useQuery({
    queryKey: ["b2b", "credit-history", accountId],
    queryFn: () => getJSON<{ items: CreditCheckRow[] }>(`/api/admin/b2b/business-accounts/${accountId}/credit-history?limit=10`),
  });
  const providersQ = useQuery({
    queryKey: ["b2b", "credit-providers"],
    queryFn: () => getJSON<{ items: CreditProviderInfo[] }>("/api/admin/b2b/credit-providers"),
  });

  const checkMut = useMutation({
    mutationFn: (vars: { force: boolean }) =>
      postJSON(`/api/admin/b2b/business-accounts/${accountId}/credit-check`, {
        provider: providerOverride || undefined,
        forceRefresh: vars.force,
      }),
    onSuccess: (res: { fromCache?: boolean; status?: string }) => {
      const cacheTxt = res?.fromCache ? " (cache)" : "";
      toast({ title: `Kredittsjekk: ${res?.status ?? "ok"}${cacheTxt}` });
      queryClient.invalidateQueries({ queryKey: ["b2b", "credit-history", accountId] });
      queryClient.invalidateQueries({ queryKey: ["b2b", "business-accounts"] });
    },
    onError: (e: Error) => toast({ title: "Kredittsjekk feilet", description: e.message, variant: "destructive" }),
  });

  const latest = historyQ.data?.items?.[0];

  return (
    <div className="bg-slate-50 border-t border-slate-200 px-4 py-3" data-testid={`panel-credit-${accountId}`}>
      <div className="text-xs text-slate-500 uppercase tracking-wide mb-2">Kreditt-sjekk og historikk</div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-2 mb-3">
        <div className="rounded border border-slate-200 bg-white p-2">
          <div className="text-[11px] text-slate-500">Siste score</div>
          <div className="text-lg font-semibold" data-testid={`text-credit-score-${accountId}`}>
            {latest?.score ?? "—"}
          </div>
          <StatusPill tone={riskTone(latest?.riskBand)}>{latest?.riskBand ?? "ukjent"}</StatusPill>
        </div>
        <div className="rounded border border-slate-200 bg-white p-2">
          <div className="text-[11px] text-slate-500">Anbefalt grense</div>
          <div className="text-lg font-semibold" data-testid={`text-credit-recommended-${accountId}`}>
            {latest?.recommendedLimitOre != null ? formatCurrency(latest.recommendedLimitOre, currency) : "—"}
          </div>
        </div>
        <div className="rounded border border-slate-200 bg-white p-2">
          <div className="text-[11px] text-slate-500">Provider</div>
          <div className="text-sm font-medium" data-testid={`text-credit-provider-${accountId}`}>
            {latest?.provider ?? "—"}
          </div>
          <div className="text-[11px] text-slate-500">{latest ? fmtDate(latest.checkedAt) : "Ingen sjekk enda"}</div>
        </div>
        <div className="rounded border border-slate-200 bg-white p-2">
          <div className="text-[11px] text-slate-500">Status</div>
          <div className="text-sm font-medium" data-testid={`text-credit-status-${accountId}`}>{latest?.status ?? "—"}</div>
          {latest?.errorMessage && <div className="text-[11px] text-rose-600 mt-1">{latest.errorMessage}</div>}
        </div>
      </div>
      {latest?.paymentHistory && (latest.paymentHistory.totalReports ?? 0) > 0 && (
        <div className="rounded border border-slate-200 bg-white p-2 mb-3 text-xs" data-testid={`text-payment-history-${accountId}`}>
          <div className="font-medium mb-1">Betalings-historikk ({latest.paymentHistory.source ?? latest.provider})</div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
            <div><span className="text-slate-500">Rapporter:</span> {latest.paymentHistory.totalReports ?? 0}</div>
            <div><span className="text-slate-500">I tide:</span> {latest.paymentHistory.onTime ?? 0}</div>
            <div><span className="text-slate-500">Sent:</span> {latest.paymentHistory.late ?? 0}</div>
            <div><span className="text-slate-500">Mislighold:</span> {latest.paymentHistory.defaults ?? 0}</div>
            <div><span className="text-slate-500">Inkasso:</span> {latest.paymentHistory.collections ?? 0}</div>
          </div>
          {latest.paymentHistory.averagePaymentDays != null && (
            <div className="mt-1 text-slate-500">
              Snitt forsinkelse: {latest.paymentHistory.averagePaymentDays} dager
              {latest.paymentHistory.lastReportedAt && ` · sist rapportert ${fmtDate(latest.paymentHistory.lastReportedAt)}`}
            </div>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2 items-center mb-3">
        <select
          className="px-2 py-1.5 rounded border border-slate-300 text-xs"
          value={providerOverride}
          onChange={(e) => setProviderOverride(e.target.value)}
          data-testid={`select-credit-provider-${accountId}`}
        >
          <option value="">Bruk tenant-default</option>
          {providersQ.data?.items?.map((p) => (
            <option key={p.key} value={p.key}>{p.displayName}</option>
          ))}
        </select>
        <button
          type="button"
          className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs disabled:opacity-50"
          onClick={() => checkMut.mutate({ force: false })}
          disabled={checkMut.isPending}
          data-testid={`button-credit-run-${accountId}`}
        >
          {checkMut.isPending ? "Kjører..." : "Kjør sjekk"}
        </button>
        <button
          type="button"
          className="px-3 py-1.5 rounded border border-slate-300 text-xs disabled:opacity-50"
          onClick={() => checkMut.mutate({ force: true })}
          disabled={checkMut.isPending}
          data-testid={`button-credit-refresh-${accountId}`}
        >
          Tving fersk
        </button>
      </div>
      {historyQ.isLoading ? (
        <div className="text-sm text-slate-500 py-3">Laster historikk...</div>
      ) : !historyQ.data?.items?.length ? (
        <div className="text-sm text-slate-500 py-3">Ingen tidligere sjekker.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-1">Tidspunkt</th>
              <th className="text-left px-2 py-1">Provider</th>
              <th className="text-right px-2 py-1">Score</th>
              <th className="text-left px-2 py-1">Risk</th>
              <th className="text-right px-2 py-1">Anbefalt grense</th>
              <th className="text-left px-2 py-1">Status</th>
              <th className="text-left px-2 py-1">Utløper</th>
            </tr>
          </thead>
          <tbody>
            {historyQ.data.items.map((row) => (
              <tr key={row.id} className="border-t border-slate-200" data-testid={`row-credit-history-${row.id}`}>
                <td className="px-2 py-1 text-xs">{new Date(row.checkedAt).toLocaleString("nb-NO")}</td>
                <td className="px-2 py-1 text-xs">{row.provider}</td>
                <td className="px-2 py-1 text-right">{row.score ?? "—"}</td>
                <td className="px-2 py-1"><StatusPill tone={riskTone(row.riskBand)}>{row.riskBand ?? "—"}</StatusPill></td>
                <td className="px-2 py-1 text-right">
                  {row.recommendedLimitOre != null ? formatCurrency(row.recommendedLimitOre, currency) : "—"}
                </td>
                <td className="px-2 py-1 text-xs">{row.status}</td>
                <td className="px-2 py-1 text-xs">{fmtDate(row.expiresAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function KunderPanel() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "business-accounts"],
    queryFn: () => getJSON<{ items: BusinessAccount[] }>("/api/admin/b2b/business-accounts"),
  });

  const [expanded, setExpanded] = useState<string | null>(null);
  const [creditExpanded, setCreditExpanded] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({
    name: "",
    orgNumber: "",
    billingEmail: "",
    creditLimitKr: "",
    paymentTermsDays: "30",
    approvalThresholdKr: "",
  });

  const createMut = useMutation({
    mutationFn: () =>
      postJSON("/api/admin/b2b/business-accounts", {
        name: form.name,
        orgNumber: form.orgNumber || undefined,
        billingEmail: form.billingEmail || undefined,
        creditLimitOre: form.creditLimitKr ? Math.round(Number(form.creditLimitKr) * 100) : 0,
        paymentTermsDays: Number(form.paymentTermsDays) || 14,
        approvalThresholdOre: form.approvalThresholdKr ? Math.round(Number(form.approvalThresholdKr) * 100) : 0,
      }),
    onSuccess: () => {
      toast({ title: "Bedriftskunde opprettet" });
      setCreating(false);
      setForm({ name: "", orgNumber: "", billingEmail: "", creditLimitKr: "", paymentTermsDays: "30", approvalThresholdKr: "" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "business-accounts"] });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke opprette", description: e.message, variant: "destructive" }),
  });


  return (
    <Card
      title="Bedriftskunder"
      action={
        <button
          type="button"
          className="px-3 py-1.5 rounded-md bg-slate-900 text-white text-xs"
          onClick={() => setCreating(true)}
          data-testid="button-new-business-account"
        >
          + Ny kunde
        </button>
      }
    >
      {creating && (
        <div className="mb-4 p-3 rounded-md border border-slate-200 bg-slate-50 grid grid-cols-1 md:grid-cols-2 gap-2">
          <input
            className="px-2 py-1.5 rounded border border-slate-300 text-sm"
            placeholder="Selskapsnavn (juridisk)"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            data-testid="input-legal-name"
          />
          <input
            className="px-2 py-1.5 rounded border border-slate-300 text-sm"
            placeholder="Org.nr"
            value={form.orgNumber}
            onChange={(e) => setForm({ ...form, orgNumber: e.target.value })}
            data-testid="input-org-number"
          />
          <input
            className="px-2 py-1.5 rounded border border-slate-300 text-sm"
            placeholder="Faktura-epost"
            value={form.billingEmail}
            onChange={(e) => setForm({ ...form, billingEmail: e.target.value })}
            data-testid="input-billing-email"
          />
          <input
            className="px-2 py-1.5 rounded border border-slate-300 text-sm"
            placeholder="Kredittgrense (kr)"
            type="number"
            value={form.creditLimitKr}
            onChange={(e) => setForm({ ...form, creditLimitKr: e.target.value })}
            data-testid="input-credit-limit"
          />
          <input
            className="px-2 py-1.5 rounded border border-slate-300 text-sm"
            placeholder="Betalingsfrist (dager)"
            type="number"
            value={form.paymentTermsDays}
            onChange={(e) => setForm({ ...form, paymentTermsDays: e.target.value })}
            data-testid="input-payment-terms"
          />
          <input
            className="px-2 py-1.5 rounded border border-slate-300 text-sm"
            placeholder="Godkjennings-terskel (kr, 0 = av)"
            type="number"
            value={form.approvalThresholdKr}
            onChange={(e) => setForm({ ...form, approvalThresholdKr: e.target.value })}
            data-testid="input-approval-threshold"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!form.name || createMut.isPending}
              className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs disabled:opacity-50"
              onClick={() => createMut.mutate()}
              data-testid="button-save-business-account"
            >
              {createMut.isPending ? "Lagrer..." : "Lagre"}
            </button>
            <button
              type="button"
              className="px-3 py-1.5 rounded border border-slate-300 text-xs"
              onClick={() => setCreating(false)}
              data-testid="button-cancel-business-account"
            >
              Avbryt
            </button>
          </div>
        </div>
      )}
      {isLoading ? (
        <div className="text-sm text-slate-500 py-6">Laster bedriftskunder...</div>
      ) : !data?.items?.length ? (
        <div className="text-sm text-slate-500 py-6">Ingen bedriftskunder enda. Opprett den første ovenfor.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-2">Selskap</th>
              <th className="text-left px-2 py-2">Org.nr</th>
              <th className="text-left px-2 py-2">Status</th>
              <th className="text-right px-2 py-2">Kredittgrense</th>
              <th className="text-right px-2 py-2">Betal.frist</th>
              <th className="text-right px-2 py-2">Godkj.terskel</th>
              <th className="text-right px-2 py-2">Handling</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((a) => (
              <Fragment key={a.id}>
                <tr className="border-t border-slate-100" data-testid={`row-business-account-${a.id}`}>
                  <td className="px-2 py-2">{a.name}</td>
                  <td className="px-2 py-2 text-slate-500">{a.orgNumber ?? "—"}</td>
                  <td className="px-2 py-2"><StatusPill tone={statusTone(a.status)}>{a.status}</StatusPill></td>
                  <td className="px-2 py-2 text-right">{formatCurrency(a.creditLimitOre, a.creditCurrency)}</td>
                  <td className="px-2 py-2 text-right">{a.paymentTermsDays} d</td>
                  <td className="px-2 py-2 text-right">{a.approvalThresholdOre > 0 ? formatCurrency(a.approvalThresholdOre, a.creditCurrency) : "—"}</td>
                  <td className="px-2 py-2 text-right">
                    <button
                      type="button"
                      className="px-2 py-1 rounded border border-slate-300 text-xs mr-1"
                      onClick={() => setExpanded(expanded === a.id ? null : a.id)}
                      data-testid={`button-toggle-members-${a.id}`}
                    >
                      {expanded === a.id ? "Skjul medlemmer" : "Medlemmer"}
                    </button>
                    <button
                      type="button"
                      className="px-2 py-1 rounded border border-slate-300 text-xs"
                      onClick={() => setCreditExpanded(creditExpanded === a.id ? null : a.id)}
                      data-testid={`button-credit-check-${a.id}`}
                    >
                      {creditExpanded === a.id ? "Skjul kreditt" : "Kreditt"}
                    </button>
                  </td>
                </tr>
                {expanded === a.id && (
                  <tr>
                    <td colSpan={7} className="p-0">
                      <MembersPanel accountId={a.id} currency={a.creditCurrency} />
                    </td>
                  </tr>
                )}
                {creditExpanded === a.id && (
                  <tr>
                    <td colSpan={7} className="p-0">
                      <CreditPanel accountId={a.id} currency={a.creditCurrency} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

interface BuilderLine {
  productId: string;
  productName: string;
  quantity: number;
  priceOre: number;
  costOre: number;
  marginOre: number;
  marginPct: number;
  mustBlock: boolean;
  hasWarn: boolean;
  warnReasons: string[];
  blockReasons: string[];
  suggestedPriceOre?: number;
  volumeLadder?: Array<{ minQty: number; priceOre: number; marginPct: number }>;
}

interface CostStackResp {
  costStack: { totalCostOre: number };
}

interface MarginAtPriceResp {
  marginOre: number;
  marginPct: number;
  costStack: { totalCostOre: number };
  warnings: Array<{ rule: { id: string; severity: string }; violated: boolean; reason: string }>;
}

interface PriceSuggestResp {
  recommendedPriceOre: number;
}

function TilbudPanel() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "quotes"],
    queryFn: () => getJSON<{ items: Quote[] }>("/api/admin/b2b/quotes"),
  });
  const productsQ = useQuery({
    queryKey: ["b2b", "products-for-builder"],
    queryFn: () => getJSON<{ products: Array<{ id: string; name: string; basePriceOre: number | null }> }>("/api/admin/products?limit=500"),
  });

  // Task #2374 — Tilbud-bygger med live margin pr. linje, rød ramme ved
  // pricing-rule-brudd, "foreslå pris" og volum-trapp-generator.
  const [lines, setLines] = useState<BuilderLine[]>([]);
  const [adding, setAdding] = useState<{ productId: string; quantity: number }>({ productId: "", quantity: 1 });

  async function recomputeLine(idx: number, productId: string, quantity: number, priceOre: number): Promise<BuilderLine> {
    const scenario = { channel: "b2b" as const, fulfillmentMethod: "all" as const, quantity };
    const res = await postJSON<MarginAtPriceResp & { warnings: Array<{ rule: { severity: string }; violated: boolean; reason: string }> }>(
      "/api/admin/profit-engine/margin-at-price",
      { productId, scenario, priceOre },
    );
    const blockReasons = res.warnings.filter((w) => w.violated && w.rule.severity === "block").map((w) => w.reason);
    const warnReasons = res.warnings.filter((w) => w.violated && w.rule.severity !== "block").map((w) => w.reason);
    const product = productsQ.data?.products.find((p) => p.id === productId);
    return {
      productId,
      productName: product?.name ?? productId,
      quantity,
      priceOre,
      costOre: res.costStack.totalCostOre,
      marginOre: res.marginOre,
      marginPct: res.marginPct,
      mustBlock: blockReasons.length > 0,
      hasWarn: warnReasons.length > 0,
      blockReasons,
      warnReasons,
    };
  }

  async function addLine() {
    if (!adding.productId) return;
    const product = productsQ.data?.products.find((p) => p.id === adding.productId);
    const priceOre = product?.basePriceOre ?? 0;
    try {
      const line = await recomputeLine(lines.length, adding.productId, adding.quantity, priceOre);
      setLines([...lines, line]);
      setAdding({ productId: "", quantity: 1 });
    } catch (e) {
      toast({ title: "Kunne ikke legge til linje", description: (e as Error).message, variant: "destructive" });
    }
  }

  async function updateLine(idx: number, patch: Partial<{ quantity: number; priceOre: number }>) {
    const cur = lines[idx];
    const next = { ...cur, ...patch };
    try {
      const updated = await recomputeLine(idx, next.productId, next.quantity, next.priceOre);
      setLines(lines.map((l, i) => (i === idx ? updated : l)));
    } catch (e) {
      toast({ title: "Kunne ikke oppdatere linje", description: (e as Error).message, variant: "destructive" });
    }
  }

  async function suggestPrice(idx: number) {
    const cur = lines[idx];
    try {
      const res = await postJSON<PriceSuggestResp>("/api/admin/profit-engine/price-suggest", {
        productId: cur.productId,
        scenario: { channel: "b2b", fulfillmentMethod: "all", quantity: cur.quantity },
        targetMarginPct: 35,
      });
      await updateLine(idx, { priceOre: res.recommendedPriceOre });
      toast({ title: "Foreslått pris satt", description: `${(res.recommendedPriceOre / 100).toFixed(2)} kr (35 % margin)` });
    } catch (e) {
      toast({ title: "Pris-forslag feilet", description: (e as Error).message, variant: "destructive" });
    }
  }

  async function generateLadder(idx: number) {
    const cur = lines[idx];
    const tiers = [1, 10, 50, 100, 500];
    const ladder: Array<{ minQty: number; priceOre: number; marginPct: number }> = [];
    for (const minQty of tiers) {
      try {
        const res = await postJSON<PriceSuggestResp>("/api/admin/profit-engine/price-suggest", {
          productId: cur.productId,
          scenario: { channel: "b2b", fulfillmentMethod: "all", quantity: minQty },
          targetMarginPct: Math.max(20, 40 - Math.log10(minQty) * 5),
        });
        const margin = await postJSON<MarginAtPriceResp>("/api/admin/profit-engine/margin-at-price", {
          productId: cur.productId,
          scenario: { channel: "b2b", fulfillmentMethod: "all", quantity: minQty },
          priceOre: res.recommendedPriceOre,
        });
        ladder.push({ minQty, priceOre: res.recommendedPriceOre, marginPct: margin.marginPct });
      } catch {
        // hopp over feil-tier
      }
    }
    setLines(lines.map((l, i) => (i === idx ? { ...l, volumeLadder: ladder } : l)));
  }

  function removeLine(idx: number) {
    setLines(lines.filter((_, i) => i !== idx));
  }

  const totalPriceOre = lines.reduce((s, l) => s + l.priceOre * l.quantity, 0);
  const totalMarginOre = lines.reduce((s, l) => s + l.marginOre * l.quantity, 0);
  const hasAnyBlock = lines.some((l) => l.mustBlock);

  return (
    <div className="space-y-4">
      <Card title="B2B-tilbud-bygger">
        <div className="text-xs text-slate-500 mb-3">
          Bygg en tilbud-linje pr. produkt med live margin-beregning. Rød ramme ⇒ pricing-regel blokkerer prisen
          (du må heve den eller overstyre regelen). Gul ramme ⇒ advarsel.
        </div>
        <div className="flex gap-2 mb-3 items-end">
          <label className="text-xs flex-1">
            Produkt
            <select
              data-testid="select-builder-product"
              value={adding.productId}
              onChange={(e) => setAdding({ ...adding, productId: e.target.value })}
              className="block w-full border border-slate-300 rounded px-2 py-1 text-sm"
            >
              <option value="">— velg —</option>
              {productsQ.data?.products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="text-xs">
            Antall
            <input
              type="number"
              min={1}
              data-testid="input-builder-qty"
              value={adding.quantity}
              onChange={(e) => setAdding({ ...adding, quantity: Math.max(1, Number(e.target.value) || 1) })}
              className="block w-24 border border-slate-300 rounded px-2 py-1 text-sm"
            />
          </label>
          <button
            type="button"
            data-testid="button-add-line"
            onClick={addLine}
            className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm"
          >Legg til</button>
        </div>

        {lines.length === 0 ? (
          <div className="text-sm text-slate-500 py-3">Ingen linjer ennå. Velg et produkt og legg til.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="text-left px-2 py-2">Produkt</th>
                <th className="text-right px-2 py-2">Antall</th>
                <th className="text-right px-2 py-2">Pris (kr)</th>
                <th className="text-right px-2 py-2">Kost (kr)</th>
                <th className="text-right px-2 py-2">Margin</th>
                <th className="text-right px-2 py-2">Margin %</th>
                <th className="text-right px-2 py-2">Handlinger</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => {
                const borderClass = l.mustBlock
                  ? "border-2 border-red-500"
                  : l.hasWarn
                  ? "border-2 border-yellow-400"
                  : "border-t border-slate-100";
                return (
                  <Fragment key={`${l.productId}-${i}`}>
                    <tr className={borderClass} data-testid={`row-builder-${i}`}>
                      <td className="px-2 py-2">{l.productName}</td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          min={1}
                          value={l.quantity}
                          onChange={(e) => updateLine(i, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-20 text-right border border-slate-300 rounded px-1"
                          data-testid={`input-qty-${i}`}
                        />
                      </td>
                      <td className="px-2 py-2 text-right">
                        <input
                          type="number"
                          step="0.01"
                          value={(l.priceOre / 100).toFixed(2)}
                          onChange={(e) => updateLine(i, { priceOre: Math.round(Number(e.target.value) * 100) })}
                          className="w-24 text-right border border-slate-300 rounded px-1"
                          data-testid={`input-price-${i}`}
                        />
                      </td>
                      <td className="px-2 py-2 text-right text-slate-500">{formatCurrency(l.costOre, "NOK")}</td>
                      <td className={`px-2 py-2 text-right ${l.marginOre < 0 ? "text-red-600" : ""}`} data-testid={`text-margin-${i}`}>
                        {formatCurrency(l.marginOre, "NOK")}
                      </td>
                      <td className="px-2 py-2 text-right" data-testid={`text-margin-pct-${i}`}>{l.marginPct.toFixed(1)} %</td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => suggestPrice(i)}
                          className="px-2 py-1 text-xs bg-amber-600 text-white rounded mr-1"
                          data-testid={`button-suggest-${i}`}
                        >Foreslå pris</button>
                        <button
                          type="button"
                          onClick={() => generateLadder(i)}
                          className="px-2 py-1 text-xs bg-slate-600 text-white rounded mr-1"
                          data-testid={`button-ladder-${i}`}
                        >Volum-trapp</button>
                        <button
                          type="button"
                          onClick={() => removeLine(i)}
                          className="px-2 py-1 text-xs bg-slate-200 text-slate-700 rounded"
                          data-testid={`button-remove-${i}`}
                        >Fjern</button>
                      </td>
                    </tr>
                    {(l.mustBlock || l.hasWarn) && (
                      <tr>
                        <td colSpan={7} className="px-2 pb-2">
                          {l.blockReasons.map((r, ri) => (
                            <div key={`b${ri}`} className="text-xs text-red-700">⛔ {r}</div>
                          ))}
                          {l.warnReasons.map((r, ri) => (
                            <div key={`w${ri}`} className="text-xs text-yellow-700">⚠ {r}</div>
                          ))}
                        </td>
                      </tr>
                    )}
                    {l.volumeLadder && (
                      <tr>
                        <td colSpan={7} className="px-2 pb-2">
                          <div className="text-xs text-slate-500 mb-1">Volum-trapp:</div>
                          <table className="text-xs">
                            <tbody>
                              {l.volumeLadder.map((t, ti) => (
                                <tr key={ti} data-testid={`row-ladder-${i}-${ti}`}>
                                  <td className="pr-3">≥ {t.minQty} stk</td>
                                  <td className="pr-3 text-right">{(t.priceOre / 100).toFixed(2)} kr</td>
                                  <td className="text-right text-slate-500">{t.marginPct.toFixed(1)} %</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-300">
                <td className="px-2 py-2 font-semibold">Sum</td>
                <td colSpan={3}></td>
                <td className="px-2 py-2 text-right font-semibold" data-testid="text-total-price">{formatCurrency(totalPriceOre, "NOK")}</td>
                <td className="px-2 py-2 text-right font-semibold" data-testid="text-total-margin">{formatCurrency(totalMarginOre, "NOK")}</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        )}
        {hasAnyBlock && (
          <div className="mt-3 p-2 rounded bg-red-50 border border-red-300 text-xs text-red-800" data-testid="text-block-banner">
            Minst én linje bryter en pricing-regel med severity=block. Lagring av tilbud blokkeres til prisene er hevet.
          </div>
        )}
      </Card>

      <Card title="Eksisterende tilbud">
        {isLoading ? (
          <div className="text-sm text-slate-500 py-6">Laster tilbud...</div>
        ) : !data?.items?.length ? (
          <div className="text-sm text-slate-500 py-6">Ingen tilbud enda. Opprett via API eller fra en kundeprofil.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="text-left px-2 py-2">Tilbudsnr</th>
                <th className="text-left px-2 py-2">Status</th>
                <th className="text-right px-2 py-2">Sum (inkl. mva)</th>
                <th className="text-left px-2 py-2">Gyldig til</th>
                <th className="text-left px-2 py-2">Opprettet</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((q) => (
                <tr key={q.id} className="border-t border-slate-100" data-testid={`row-quote-${q.id}`}>
                  <td className="px-2 py-2 font-mono">{q.quoteNumber}</td>
                  <td className="px-2 py-2"><StatusPill tone={statusTone(q.status)}>{q.status}</StatusPill></td>
                  <td className="px-2 py-2 text-right">{formatCurrency(q.totalOre, q.currency)}</td>
                  <td className="px-2 py-2 text-slate-500">{fmtDate(q.validUntil)}</td>
                  <td className="px-2 py-2 text-slate-500">{fmtDate(q.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function GodkjenningerPanel() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "approvals"],
    queryFn: () => getJSON<{ items: Approval[] }>("/api/admin/b2b/approvals"),
  });
  const decisionMut = useMutation({
    mutationFn: (vars: { id: string; approve: boolean }) =>
      postJSON(`/api/admin/b2b/approvals/${vars.id}/decision`, { approve: vars.approve }),
    onSuccess: () => {
      toast({ title: "Beslutning lagret" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "approvals"] });
    },
    onError: (e: Error) => toast({ title: "Feilet", description: e.message, variant: "destructive" }),
  });
  // Task #2551 — manuell retry når auto-konvertering feilet.
  const createOrderMut = useMutation({
    mutationFn: (id: string) => postJSON(`/api/admin/b2b/approvals/${id}/create-order`),
    onSuccess: () => {
      toast({ title: "Ordre opprettet" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "approvals"] });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke opprette ordre", description: e.message, variant: "destructive" }),
  });

  const items = data?.items ?? [];
  return (
    <Card title="Innkjøps-godkjenninger">
      {isLoading ? (
        <div className="text-sm text-slate-500 py-6">Laster...</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-slate-500 py-6">Ingen godkjenninger.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-2">Opprettet</th>
              <th className="text-right px-2 py-2">Beløp</th>
              <th className="text-left px-2 py-2">PO-ref</th>
              <th className="text-left px-2 py-2">Status</th>
              <th className="text-left px-2 py-2">Ordre</th>
              <th className="text-right px-2 py-2">Handling</th>
            </tr>
          </thead>
          <tbody>
            {items.map((a) => {
              const isPending = a.status === "pending";
              const isApproved = a.status === "approved";
              const orderMissing = isApproved && !a.orderId;
              return (
                <tr key={a.id} className="border-t border-slate-100" data-testid={`row-approval-${a.id}`}>
                  <td className="px-2 py-2 text-slate-500">{fmtDate(a.requestedAt)}</td>
                  <td className="px-2 py-2 text-right">{formatCurrency(a.amountOre, a.currency)}</td>
                  <td className="px-2 py-2 text-slate-600">{a.purchaseOrderRef ?? "—"}</td>
                  <td className="px-2 py-2">
                    <span data-testid={`status-approval-${a.id}`}>{a.status}</span>
                  </td>
                  <td className="px-2 py-2">
                    {a.orderId ? (
                      <a
                        href={`/admin/nettbutikk/ordre?ordre=${a.orderId}`}
                        className="text-blue-600 hover:underline font-mono text-xs"
                        data-testid={`link-order-${a.id}`}
                        title={a.orderId}
                      >
                        #{a.orderId.slice(0, 8)}
                      </a>
                    ) : orderMissing ? (
                      <span className="text-amber-700 text-xs" data-testid={`warning-no-order-${a.id}`}>
                        Auto-opprettelse feilet
                      </span>
                    ) : (
                      <span className="text-slate-400 text-xs">—</span>
                    )}
                  </td>
                  <td className="px-2 py-2 text-right">
                    {isPending ? (
                      <>
                        <button
                          type="button"
                          className="px-2 py-1 rounded bg-emerald-600 text-white text-xs mr-1"
                          onClick={() => decisionMut.mutate({ id: a.id, approve: true })}
                          disabled={decisionMut.isPending}
                          data-testid={`button-approve-${a.id}`}
                        >
                          Godkjenn
                        </button>
                        <button
                          type="button"
                          className="px-2 py-1 rounded bg-rose-600 text-white text-xs"
                          onClick={() => decisionMut.mutate({ id: a.id, approve: false })}
                          disabled={decisionMut.isPending}
                          data-testid={`button-reject-${a.id}`}
                        >
                          Avslå
                        </button>
                      </>
                    ) : orderMissing ? (
                      <button
                        type="button"
                        className="px-2 py-1 rounded bg-amber-600 text-white text-xs"
                        onClick={() => createOrderMut.mutate(a.id)}
                        disabled={createOrderMut.isPending}
                        data-testid={`button-create-order-${a.id}`}
                      >
                        Opprett ordre
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function KontraktPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "contract-pricing"],
    queryFn: () => getJSON<{ items: ContractAgreement[] }>("/api/admin/b2b/contract-pricing"),
  });
  return (
    <Card title="Kontrakt-priser">
      {isLoading ? (
        <div className="text-sm text-slate-500 py-6">Laster...</div>
      ) : !data?.items?.length ? (
        <div className="text-sm text-slate-500 py-6">Ingen aktive kontrakt-priser.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-2">Produkt</th>
              <th className="text-left px-2 py-2">Volum-trinn</th>
              <th className="text-right px-2 py-2">År</th>
              <th className="text-left px-2 py-2">Gyldig fra</th>
              <th className="text-left px-2 py-2">Gyldig til</th>
              <th className="text-left px-2 py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((a) => {
              const tiers = Array.isArray(a.tiers) ? a.tiers : [];
              return (
                <tr key={a.id} className="border-t border-slate-100" data-testid={`row-contract-${a.id}`}>
                  <td className="px-2 py-2 font-mono text-xs">{a.productId}</td>
                  <td className="px-2 py-2 text-xs">
                    {tiers.length === 0 ? "—" : tiers.map((t) => `${t.minVolume}+ → ${formatCurrency(t.priceOre, "NOK")}`).join(", ")}
                  </td>
                  <td className="px-2 py-2 text-right">{a.year}</td>
                  <td className="px-2 py-2 text-slate-500">{fmtDate(a.validFrom)}</td>
                  <td className="px-2 py-2 text-slate-500">{fmtDate(a.validTo)}</td>
                  <td className="px-2 py-2">
                    <StatusPill tone={statusTone(a.status)}>{a.status}</StatusPill>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

type RfqRow = {
  id: string;
  rfqNumber: string;
  status: string;
  contactName: string | null;
  contactEmail: string | null;
  currency: string;
  businessAccountId: string | null;
  createdAt: string;
};

function RfqPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "rfq"],
    queryFn: () => getJSON<{ items: RfqRow[] }>("/api/admin/b2b/rfq"),
  });
  const { data: approvalsData } = useQuery({
    queryKey: ["b2b", "approvals"],
    queryFn: () => getJSON<{ items: Array<{ id: string; amountOre: number; currency: string; status: string; requestedAt: string }> }>("/api/admin/b2b/approvals"),
  });
  const setStatus = useMutation({
    mutationFn: async (vars: { id: string; status: string }) => {
      const r = await apiRequest("PATCH", `/api/admin/b2b/rfq/${vars.id}/status`, { status: vars.status });
      return r.json();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["b2b", "rfq"] }),
  });

  const items = data?.items ?? [];
  // Task #2551 — endpoint returnerer nå også avgjorte; vis kun pending her.
  const approvals = (approvalsData?.items ?? []).filter((a) => a.status === "pending");

  return (
    <div className="space-y-6">
      <Card title="RFQ-køen" action={<span className="text-xs text-slate-500" data-testid="text-rfq-count">{items.length} forespørsler</span>}>
        {isLoading ? (
          <div className="text-sm text-slate-500 py-4">Laster RFQ...</div>
        ) : items.length === 0 ? (
          <div className="text-sm text-slate-500 py-4">Ingen forespørsler ennå. Kunder kan sende inn fra <code>/b2b</code>.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="text-left px-2 py-1">Nummer</th>
                <th className="text-left px-2 py-1">Kontakt</th>
                <th className="text-left px-2 py-1">Valuta</th>
                <th className="text-left px-2 py-1">Status</th>
                <th className="text-left px-2 py-1">Opprettet</th>
                <th className="text-right px-2 py-1">Handling</th>
              </tr>
            </thead>
            <tbody>
              {items.map((r) => (
                <tr key={r.id} className="border-t border-slate-200" data-testid={`row-rfq-${r.id}`}>
                  <td className="px-2 py-1 font-mono text-xs">{r.rfqNumber}</td>
                  <td className="px-2 py-1">{r.contactName ?? "-"}<br /><span className="text-xs text-slate-500">{r.contactEmail ?? ""}</span></td>
                  <td className="px-2 py-1">{r.currency}</td>
                  <td className="px-2 py-1">
                    <select
                      value={r.status}
                      onChange={(e) => setStatus.mutate({ id: r.id, status: e.target.value })}
                      className="px-1.5 py-0.5 rounded border border-slate-300 text-xs"
                      data-testid={`select-rfq-status-${r.id}`}
                    >
                      {["new", "in_review", "quoted", "won", "lost", "expired"].map((s) => (
                        <option key={s} value={s}>{s}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-1 text-xs text-slate-500">{fmtDate(r.createdAt)}</td>
                  <td className="px-2 py-1 text-right text-xs text-slate-500">RFQ → tilbud krever pris pr. linje (API).</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Card title="Ventende godkjenninger" action={<span className="text-xs text-slate-500">{approvals.length}</span>}>
        {approvals.length === 0 ? (
          <div className="text-sm text-slate-500 py-4">Ingen ventende godkjenninger.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-500">
              <tr>
                <th className="text-left px-2 py-1">ID</th>
                <th className="text-right px-2 py-1">Beløp</th>
                <th className="text-left px-2 py-1">Status</th>
                <th className="text-left px-2 py-1">Forespurt</th>
              </tr>
            </thead>
            <tbody>
              {approvals.map((a) => (
                <tr key={a.id} className="border-t border-slate-200" data-testid={`row-approval-inline-${a.id}`}>
                  <td className="px-2 py-1 font-mono text-xs">{a.id.slice(0, 8)}</td>
                  <td className="px-2 py-1 text-right">{(a.amountOre / 100).toLocaleString("nb-NO", { minimumFractionDigits: 2 })} {a.currency}</td>
                  <td className="px-2 py-1">{a.status}</td>
                  <td className="px-2 py-1 text-xs text-slate-500">{fmtDate(a.requestedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

function PurringPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "dunning"],
    queryFn: () => getJSON<{ items: DunningRow[]; jobStatus: DunningJobStatus | null }>("/api/admin/b2b/dunning"),
  });

  const jobStatus = data?.jobStatus ?? null;
  const jobTone: "ok" | "warn" | "crit" | "neutral" = jobStatus?.lastError
    ? "crit"
    : jobStatus?.lastRunAt
      ? "ok"
      : "neutral";
  const jobAgeText = jobStatus?.ageMinutes == null
    ? "Aldri kjørt"
    : jobStatus.ageMinutes < 60
      ? `${jobStatus.ageMinutes} min siden`
      : `${Math.floor(jobStatus.ageMinutes / 60)} t siden`;

  return (
    <Card
      title="Purring & inkasso"
      action={
        <a
          href="/api/admin/b2b/dunning/collections.csv"
          className="px-3 py-1.5 rounded-md border border-slate-300 text-xs"
          data-testid="link-export-collections-csv"
        >
          Eksporter inkasso (CSV)
        </a>
      }
    >
      <div
        className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap items-center gap-3 text-xs"
        data-testid="card-dunning-job-status"
      >
        <div className="text-slate-500 uppercase tracking-wide">Auto-purring</div>
        <StatusPill tone={jobTone}>
          {jobStatus?.lastError ? "feilet" : jobStatus?.lastRunAt ? "ok" : "venter"}
        </StatusPill>
        <div data-testid="text-dunning-job-last-run">
          <span className="text-slate-500">Sist kjørt:</span>{" "}
          <span className="font-medium">{fmtDateTime(jobStatus?.lastRunAt)}</span>
          {jobStatus?.lastRunAt && <span className="text-slate-400"> · {jobAgeText}</span>}
        </div>
        {jobStatus?.lastResult && (
          <div className="text-slate-500" data-testid="text-dunning-job-result">
            {jobStatus.lastResult}
          </div>
        )}
        {jobStatus?.lastError && (
          <div className="text-rose-600" data-testid="text-dunning-job-error">
            {jobStatus.lastError}
          </div>
        )}
      </div>
      {isLoading ? (
        <div className="text-sm text-slate-500 py-6">Laster...</div>
      ) : !data?.items?.length ? (
        <div className="text-sm text-slate-500 py-6">Ingen forfalte fakturaer.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-2">Faktura</th>
              <th className="text-right px-2 py-2">Beløp</th>
              <th className="text-right px-2 py-2">Dager forsinket</th>
              <th className="text-right px-2 py-2">Steg</th>
              <th className="text-left px-2 py-2">Sist sendt</th>
              <th className="text-left px-2 py-2">Inkasso</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((r) => (
              <tr key={r.orderId} className="border-t border-slate-100" data-testid={`row-dunning-${r.orderId}`}>
                <td className="px-2 py-2 font-mono">{r.invoiceNumber ?? r.orderId.slice(0, 8)}</td>
                <td className="px-2 py-2 text-right">{formatCurrency(r.amountOre, "NOK")}</td>
                <td className="px-2 py-2 text-right">{r.daysOverdue}</td>
                <td className="px-2 py-2 text-right">
                  <StatusPill tone={r.step === "collections" || r.step === 3 ? "crit" : r.step === 2 ? "warn" : "info"}>
                    {r.step === "collections" ? "inkasso" : `purring ${r.step}`}
                  </StatusPill>
                </td>
                <td className="px-2 py-2 text-xs" data-testid={`text-dunning-last-sent-${r.orderId}`}>
                  {r.lastSentAt ? (
                    <div>
                      <div>{fmtDateTime(r.lastSentAt)}</div>
                      {r.stepsSent.length > 0 && (
                        <div className="text-slate-400">Steg sendt: {r.stepsSent.join(", ")}</div>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-400">Ikke sendt</span>
                  )}
                </td>
                <td className="px-2 py-2 text-xs" data-testid={`text-dunning-collections-${r.orderId}`}>
                  {r.collectionsAt ? (
                    <div className="flex flex-col gap-1">
                      <StatusPill tone="crit">Til inkasso</StatusPill>
                      <span className="text-slate-500">{fmtDateTime(r.collectionsAt)}</span>
                    </div>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function B2B() {
  const [tab, setTab] = useState<TabId>("kunder");

  const { data: accountsCount } = useQuery({
    queryKey: ["b2b", "business-accounts", "count"],
    queryFn: async () => {
      const r = await getJSON<{ items: BusinessAccount[] }>("/api/admin/b2b/business-accounts");
      return r.items.length;
    },
  });
  const { data: pendingApprovals } = useQuery({
    queryKey: ["b2b", "approvals", "pending-count"],
    queryFn: async () => {
      const r = await getJSON<{ items: Approval[] }>("/api/admin/b2b/approvals");
      // Task #2551 — endpoint returnerer nå også avgjorte; tell kun pending.
      return r.items.filter((a) => a.status === "pending").length;
    },
  });
  // Task #2563 / #2600 — varsel når ingen kreditt-leverandør er kjørbar.
  // Tidligere brukte vi `credentialsSecretRef` som proxy for "env-prefix
  // er satt", men det fanget verken env-fallback uten config-rad eller
  // tilfellet der secretRef pekte på en env-prefix uten faktiske vars.
  // Nå leser vi serverens autoritative `anyRuntimeReady`-flagg.
  const providerConfigQ = useQuery({
    queryKey: ["b2b", "credit-provider-config"],
    queryFn: () => getJSON<{
      items: CreditProviderConfigRow[];
      anyRuntimeReady?: boolean;
    }>("/api/admin/b2b/credit-provider-config"),
  });
  const showProviderWarning =
    !providerConfigQ.isLoading && providerConfigQ.data?.anyRuntimeReady === false;

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="MatrixCORE"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "B2B"]}
      pageTitle="B2B"
      pageSubtitle="Bedriftskunder, tilbud og kreditt"
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <KpiCard label="Bedriftskunder" value={String(accountsCount ?? 0)} accent={accent} testId="kpi-business-accounts" />
        <KpiCard label="Ventende godkjenninger" value={String(pendingApprovals ?? 0)} accent={ACCENTS.amber ?? accent} testId="kpi-pending-approvals" />
        <KpiCard label="Modul" value="Aktiv" accent={ACCENTS.emerald ?? accent} testId="kpi-b2b-status" />
      </div>

      {showProviderWarning && (
        <div
          className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 flex items-start justify-between gap-3"
          data-testid="banner-credit-provider-missing"
        >
          <div className="text-sm text-amber-900">
            <div className="font-semibold">Ingen kreditt-leverandør konfigurert</div>
            <div className="text-xs text-amber-800 mt-0.5">
              Kreditt-sjekker vil feile med <code>not_configured</code> til en leverandør er valgt som default eller en env-prefix er satt.
            </div>
          </div>
          <button
            type="button"
            className="px-3 py-1.5 rounded bg-amber-700 text-white text-xs whitespace-nowrap"
            onClick={() => setTab("innstillinger")}
            data-testid="button-open-credit-provider-settings"
          >
            Gå til Innstillinger
          </button>
        </div>
      )}

      <div className="flex gap-1 mb-4 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`px-3 py-2 text-sm border-b-2 -mb-px ${tab === t.id ? "border-slate-900 text-slate-900 font-semibold" : "border-transparent text-slate-500"}`}
            onClick={() => setTab(t.id)}
            data-testid={`tab-${t.id}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "kunder" && <KunderPanel />}
      {tab === "rfq" && <RfqPanel />}
      {tab === "tilbud" && <TilbudPanel />}
      {tab === "godkjenninger" && <GodkjenningerPanel />}
      {tab === "kontrakt" && <KontraktPanel />}
      {tab === "purring" && <PurringPanel />}
      {tab === "innstillinger" && <InnstillingerPanel />}
    </NerveShell>
  );
}

// Task #2310 — Tenant-level credit-provider settings. API-nøkler ligger
// i env-vars (referert via `credentialsSecretRef`-prefix), aldri lagret
// i DB. Admin kan markere én provider som default, justere cache-TTL
// og sandbox-flagg pr. tenant.
interface CreditProviderConfigRow {
  id: string;
  provider: string;
  isDefault: boolean;
  credentialsSecretRef: string | null;
  settings: Record<string, unknown> | null;
  cacheTtlSeconds: number;
  updatedAt: string;
}

function InnstillingerPanel() {
  const { toast } = useToast();
  const providersQ = useQuery({
    queryKey: ["b2b", "credit-providers"],
    queryFn: () => getJSON<{ items: CreditProviderInfo[] }>("/api/admin/b2b/credit-providers"),
  });
  const configsQ = useQuery({
    queryKey: ["b2b", "credit-provider-config"],
    queryFn: () => getJSON<{
      items: CreditProviderConfigRow[];
      runtimeReady?: Record<string, boolean>;
      anyRuntimeReady?: boolean;
    }>("/api/admin/b2b/credit-provider-config"),
  });

  const saveMut = useMutation({
    mutationFn: (vars: { provider: string; body: Partial<CreditProviderConfigRow> }) =>
      apiRequest("PUT", `/api/admin/b2b/credit-provider-config/${vars.provider}`, vars.body).then((r) => r.json()),
    onSuccess: () => {
      toast({ title: "Provider-config lagret" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "credit-provider-config"] });
    },
    onError: (e: Error) => toast({ title: "Lagring feilet", description: e.message, variant: "destructive" }),
  });
  const deleteMut = useMutation({
    mutationFn: (provider: string) =>
      apiRequest("DELETE", `/api/admin/b2b/credit-provider-config/${provider}`),
    onSuccess: () => {
      toast({ title: "Provider-config fjernet" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "credit-provider-config"] });
    },
    onError: (e: Error) => toast({ title: "Sletting feilet", description: e.message, variant: "destructive" }),
  });

  const configsByProvider = new Map<string, CreditProviderConfigRow>(
    (configsQ.data?.items ?? []).map((r) => [r.provider, r]),
  );
  // Task #2563 / #2600 — speil banneret fra B2B-siden så admin ser status
  // også på Innstillinger-fanen. Bruker serverens autoritative
  // `anyRuntimeReady` i stedet for å gjette ut fra `credentialsSecretRef`.
  const runtimeReady = configsQ.data?.runtimeReady ?? {};
  const noProviderConfigured =
    !configsQ.isLoading && configsQ.data?.anyRuntimeReady === false;

  return (
    <Card title="Kreditt-leverandører pr. tenant" accent={accent} testId="card-credit-provider-settings">
      {noProviderConfigured && (
        <div
          className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          data-testid="banner-credit-provider-missing-settings"
        >
          <div className="font-semibold">Ingen kreditt-leverandør konfigurert</div>
          <div className="text-xs text-amber-800 mt-0.5">
            Sett en env-prefix i Secret-ref-feltet (f.eks. <code>BISNODE</code>) og kryss av <strong>Default</strong> for å aktivere kreditt-sjekk.
          </div>
        </div>
      )}
      <div className="text-xs text-slate-500 mb-3">
        Velg hvilken kredittsjekk-leverandør (Bisnode, Experian, Lindorff) som er default for tenanten din.
        API-nøkler ligger som miljøvariabler — referansen under (f.eks. <code>BISNODE</code>) blir prefiks for
        <code> _CLIENT_ID</code> / <code>_CLIENT_SECRET</code>. Settings-feltet er JSON for ikke-hemmelige
        verdier (sandbox, market-kode).
      </div>
      {providersQ.isLoading ? (
        <div className="text-sm text-slate-500 py-3">Laster leverandører...</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-1">Provider</th>
              <th className="text-left px-2 py-1">Default</th>
              <th className="text-left px-2 py-1">Secret-ref (env-prefix)</th>
              <th className="text-right px-2 py-1">Cache (timer)</th>
              <th className="text-left px-2 py-1">Settings (JSON)</th>
              <th className="text-right px-2 py-1">Handling</th>
            </tr>
          </thead>
          <tbody>
            {providersQ.data?.items?.map((p) => {
              const cfg = configsByProvider.get(p.key);
              // Foretrekk per-rad-flagg fra `credit-provider-config`-endepunktet,
              // fall tilbake på providers-listens flagg, og til slutt `false`.
              const ready = runtimeReady[p.key] ?? p.runtimeReady ?? false;
              return (
                <CreditProviderConfigRowView
                  key={p.key}
                  provider={p}
                  cfg={cfg}
                  runtimeReady={ready}
                  onSave={(body) => saveMut.mutate({ provider: p.key, body })}
                  onDelete={() => cfg && deleteMut.mutate(p.key)}
                  isSaving={saveMut.isPending}
                />
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function CreditProviderConfigRowView({
  provider, cfg, runtimeReady, onSave, onDelete, isSaving,
}: {
  provider: CreditProviderInfo;
  cfg?: CreditProviderConfigRow;
  runtimeReady: boolean;
  onSave: (body: Partial<CreditProviderConfigRow>) => void;
  onDelete: () => void;
  isSaving: boolean;
}) {
  const [secretRef, setSecretRef] = useState(cfg?.credentialsSecretRef ?? provider.key.toUpperCase());
  const [cacheHours, setCacheHours] = useState(
    String(Math.round((cfg?.cacheTtlSeconds ?? provider.defaultCacheSeconds ?? 60 * 60 * 24 * 30) / 3600)),
  );
  const [settingsText, setSettingsText] = useState(
    cfg?.settings ? JSON.stringify(cfg.settings, null, 0) : "{}",
  );
  const [isDefault, setIsDefault] = useState(cfg?.isDefault ?? false);
  const [jsonError, setJsonError] = useState<string | null>(null);
  // Provider-config-spørringen laster asynkront — uten denne sync-en
  // ville form-feltene bli stående på initial-default selv etter at
  // server-rad ankom, og en "Lagre" ville overskrive den lagrede
  // konfigen med default-verdier.
  const cfgKey = cfg?.id ?? "none";
  useEffect(() => {
    setSecretRef(cfg?.credentialsSecretRef ?? provider.key.toUpperCase());
    setCacheHours(
      String(Math.round((cfg?.cacheTtlSeconds ?? provider.defaultCacheSeconds ?? 60 * 60 * 24 * 30) / 3600)),
    );
    setSettingsText(cfg?.settings ? JSON.stringify(cfg.settings, null, 0) : "{}");
    setIsDefault(cfg?.isDefault ?? false);
    setJsonError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfgKey, provider.key]);

  function handleSave() {
    let settings: Record<string, unknown> = {};
    try {
      const parsed = settingsText.trim() ? JSON.parse(settingsText) : {};
      if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        setJsonError("Settings må være et JSON-objekt");
        return;
      }
      settings = parsed as Record<string, unknown>;
    } catch (err) {
      setJsonError((err as Error).message);
      return;
    }
    setJsonError(null);
    const hours = Math.max(1, Math.min(24 * 365, Number.parseInt(cacheHours, 10) || 24));
    onSave({
      credentialsSecretRef: secretRef.trim() || null,
      cacheTtlSeconds: hours * 3600,
      settings,
      isDefault,
    });
  }

  return (
    <tr className="border-t border-slate-200" data-testid={`row-credit-provider-${provider.key}`}>
      <td className="px-2 py-1">
        <div className="font-medium">{provider.displayName}</div>
        <div className="text-[11px] text-slate-500">{provider.key}</div>
      </td>
      <td className="px-2 py-1">
        <label className="inline-flex items-center gap-1 text-xs">
          <input
            type="checkbox"
            checked={isDefault}
            onChange={(e) => setIsDefault(e.target.checked)}
            data-testid={`checkbox-default-${provider.key}`}
          />
          Default
        </label>
      </td>
      <td className="px-2 py-1">
        <input
          className="px-2 py-1 rounded border border-slate-300 text-xs w-full font-mono"
          value={secretRef}
          onChange={(e) => setSecretRef(e.target.value)}
          placeholder="BISNODE"
          data-testid={`input-secret-ref-${provider.key}`}
        />
        <div
          className={`text-[11px] mt-1 inline-flex items-center gap-1 ${runtimeReady ? "text-emerald-700" : "text-amber-700"}`}
          data-testid={`status-runtime-ready-${provider.key}`}
        >
          <span className={`inline-block w-1.5 h-1.5 rounded-full ${runtimeReady ? "bg-emerald-500" : "bg-amber-500"}`} />
          {runtimeReady ? "Credentials OK i runtime" : "Mangler credentials i runtime"}
        </div>
      </td>
      <td className="px-2 py-1 text-right">
        <input
          type="number"
          min={1}
          className="px-2 py-1 rounded border border-slate-300 text-xs w-20 text-right"
          value={cacheHours}
          onChange={(e) => setCacheHours(e.target.value)}
          data-testid={`input-cache-hours-${provider.key}`}
        />
      </td>
      <td className="px-2 py-1">
        <input
          className="px-2 py-1 rounded border border-slate-300 text-xs w-full font-mono"
          value={settingsText}
          onChange={(e) => setSettingsText(e.target.value)}
          placeholder='{"sandbox":true,"market":"NO"}'
          data-testid={`input-settings-${provider.key}`}
        />
        {jsonError && <div className="text-[11px] text-rose-600 mt-0.5">{jsonError}</div>}
      </td>
      <td className="px-2 py-1 text-right">
        <button
          type="button"
          className="px-2 py-1 rounded bg-slate-900 text-white text-xs mr-1 disabled:opacity-50"
          onClick={handleSave}
          disabled={isSaving}
          data-testid={`button-save-provider-${provider.key}`}
        >
          Lagre
        </button>
        {cfg && (
          <button
            type="button"
            className="px-2 py-1 rounded border border-rose-300 text-rose-600 text-xs"
            onClick={onDelete}
            data-testid={`button-delete-provider-${provider.key}`}
          >
            Fjern
          </button>
        )}
      </td>
    </tr>
  );
}
