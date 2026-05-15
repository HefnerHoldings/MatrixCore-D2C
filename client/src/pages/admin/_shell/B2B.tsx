// Task #2297 — B2B-administrasjon. Samler bedriftskunder, prislister,
// tilbud, godkjenninger, kreditt og purring i én side med faner.
//
// DTO-felter speiler shared/schema/b2b.ts (creditLimitOre, paymentTermsDays,
// totalOre, etc.) — ikke endre uten å oppdatere både route og UI.

import { Fragment, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, KpiCard, Card, StatusPill, ACCENTS } from "./_shell";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatCurrency } from "@/hooks/useAdminApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("b2b");

type TabId = "kunder" | "prislister" | "tilbud" | "godkjenninger" | "kontrakt" | "purring";

const TABS: Array<{ id: TabId; label: string }> = [
  { id: "kunder", label: "Bedriftskunder" },
  { id: "prislister", label: "Prislister" },
  { id: "tilbud", label: "Tilbud" },
  { id: "godkjenninger", label: "Godkjenninger" },
  { id: "kontrakt", label: "Kontrakt-priser" },
  { id: "purring", label: "Purring" },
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

interface PriceList {
  id: string;
  name: string;
  currency: string;
  isActive: boolean;
  validFrom: string | null;
  validTo: string | null;
}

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

function KunderPanel() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "business-accounts"],
    queryFn: () => getJSON<{ items: BusinessAccount[] }>("/api/admin/b2b/business-accounts"),
  });

  const [expanded, setExpanded] = useState<string | null>(null);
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

  const creditMut = useMutation({
    mutationFn: (id: string) => postJSON(`/api/admin/b2b/business-accounts/${id}/credit-check`),
    onSuccess: () => {
      toast({ title: "Kredittsjekk kjørt" });
      queryClient.invalidateQueries({ queryKey: ["b2b", "business-accounts"] });
    },
    onError: (e: Error) => toast({ title: "Kredittsjekk feilet", description: e.message, variant: "destructive" }),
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
                      onClick={() => creditMut.mutate(a.id)}
                      disabled={creditMut.isPending}
                      data-testid={`button-credit-check-${a.id}`}
                    >
                      Kredittsjekk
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
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function PrislisterPanel() {
  const { toast } = useToast();
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "price-lists"],
    queryFn: () => getJSON<{ items: PriceList[] }>("/api/admin/b2b/price-lists"),
  });
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState("NOK");
  const createMut = useMutation({
    mutationFn: () => postJSON("/api/admin/b2b/price-lists", { name, currency, isActive: true }),
    onSuccess: () => {
      toast({ title: "Prisliste opprettet" });
      setName("");
      queryClient.invalidateQueries({ queryKey: ["b2b", "price-lists"] });
    },
    onError: (e: Error) => toast({ title: "Feilet", description: e.message, variant: "destructive" }),
  });

  return (
    <Card title="Prislister">
      <div className="mb-4 flex gap-2 items-center">
        <input
          className="px-2 py-1.5 rounded border border-slate-300 text-sm flex-1"
          placeholder="Navn på prisliste"
          value={name}
          onChange={(e) => setName(e.target.value)}
          data-testid="input-price-list-name"
        />
        <select
          className="px-2 py-1.5 rounded border border-slate-300 text-sm"
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          data-testid="select-price-list-currency"
        >
          <option value="NOK">NOK</option>
          <option value="EUR">EUR</option>
          <option value="USD">USD</option>
          <option value="SEK">SEK</option>
        </select>
        <button
          type="button"
          className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs disabled:opacity-50"
          disabled={!name || createMut.isPending}
          onClick={() => createMut.mutate()}
          data-testid="button-create-price-list"
        >
          + Opprett
        </button>
      </div>
      {isLoading ? (
        <div className="text-sm text-slate-500 py-6">Laster prislister...</div>
      ) : !data?.items?.length ? (
        <div className="text-sm text-slate-500 py-6">Ingen prislister enda.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-2">Navn</th>
              <th className="text-left px-2 py-2">Valuta</th>
              <th className="text-left px-2 py-2">Status</th>
              <th className="text-left px-2 py-2">Gyldig fra</th>
              <th className="text-left px-2 py-2">Gyldig til</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((p) => (
              <tr key={p.id} className="border-t border-slate-100" data-testid={`row-price-list-${p.id}`}>
                <td className="px-2 py-2">{p.name}</td>
                <td className="px-2 py-2">{p.currency}</td>
                <td className="px-2 py-2">
                  <StatusPill tone={p.isActive ? "ok" : "neutral"}>{p.isActive ? "aktiv" : "inaktiv"}</StatusPill>
                </td>
                <td className="px-2 py-2 text-slate-500">{fmtDate(p.validFrom)}</td>
                <td className="px-2 py-2 text-slate-500">{fmtDate(p.validTo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

function TilbudPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "quotes"],
    queryFn: () => getJSON<{ items: Quote[] }>("/api/admin/b2b/quotes"),
  });
  return (
    <Card title="B2B-tilbud">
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

  return (
    <Card title="Innkjøps-godkjenninger">
      {isLoading ? (
        <div className="text-sm text-slate-500 py-6">Laster...</div>
      ) : !data?.items?.length ? (
        <div className="text-sm text-slate-500 py-6">Ingen ventende godkjenninger.</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-500">
            <tr>
              <th className="text-left px-2 py-2">Opprettet</th>
              <th className="text-right px-2 py-2">Beløp</th>
              <th className="text-left px-2 py-2">PO-ref</th>
              <th className="text-right px-2 py-2">Handling</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((a) => (
              <tr key={a.id} className="border-t border-slate-100" data-testid={`row-approval-${a.id}`}>
                <td className="px-2 py-2 text-slate-500">{fmtDate(a.requestedAt)}</td>
                <td className="px-2 py-2 text-right">{formatCurrency(a.amountOre, a.currency)}</td>
                <td className="px-2 py-2 text-slate-600">{a.purchaseOrderRef ?? "—"}</td>
                <td className="px-2 py-2 text-right">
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
                </td>
              </tr>
            ))}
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

function PurringPanel() {
  const { data, isLoading } = useQuery({
    queryKey: ["b2b", "dunning"],
    queryFn: () => getJSON<{ items: DunningRow[] }>("/api/admin/b2b/dunning"),
  });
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
      return r.items.length;
    },
  });

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="MatrixCORE"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "B2B"]}
      pageTitle="B2B"
      pageSubtitle="Bedriftskunder, prislister, tilbud og kreditt"
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
        <KpiCard label="Bedriftskunder" value={String(accountsCount ?? 0)} accent={accent} testId="kpi-business-accounts" />
        <KpiCard label="Ventende godkjenninger" value={String(pendingApprovals ?? 0)} accent={ACCENTS.amber ?? accent} testId="kpi-pending-approvals" />
        <KpiCard label="Modul" value="Aktiv" accent={ACCENTS.emerald ?? accent} testId="kpi-b2b-status" />
      </div>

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
      {tab === "prislister" && <PrislisterPanel />}
      {tab === "tilbud" && <TilbudPanel />}
      {tab === "godkjenninger" && <GodkjenningerPanel />}
      {tab === "kontrakt" && <KontraktPanel />}
      {tab === "purring" && <PurringPanel />}
    </NerveShell>
  );
}
