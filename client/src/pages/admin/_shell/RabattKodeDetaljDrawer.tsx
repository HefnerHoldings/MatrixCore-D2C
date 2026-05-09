import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "./_shell";
import {
  formatCurrency,
  useDiscountCodeTimeseries,
  useDiscountCodeAudit,
  useFronts,
  type DiscountCodeRow,
  type DiscountCodeTimeseriesPoint,
} from "@/hooks/useAdminApi";
import { RabattSkaperOverlay } from "./RabattSkaper";
import { Sparkline } from "@/components/admin/dashboard-charts";

import { useTranslation } from "react-i18next";
function FadedParent() {
  return (
    <div aria-hidden className="absolute inset-0 opacity-30 pointer-events-none">
      <div className="h-12 bg-zinc-900" />
      <div className="flex">
        <div className="w-56 h-screen bg-white border-r border-slate-200" />
        <div className="flex-1 p-8 space-y-3">
          <div className="h-6 w-72 bg-slate-200 rounded" />
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 bg-white rounded border border-slate-200" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const TYPE_LABEL: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "%",
  fixed_amount: "kr",
  free_shipping: "Frakt-fri",
};

const TYPE_CHIP: Record<DiscountCodeRow["discountType"], string> = {
  percentage: "bg-blue-50 text-blue-700",
  fixed_amount: "bg-emerald-50 text-emerald-700",
  free_shipping: "bg-cyan-50 text-cyan-700",
};

function statusFor(r: DiscountCodeRow): { label: string; tone: string } {
  const now = Date.now();
  if (!r.isActive) return { label: "Pauset", tone: "text-amber-600" };
  if (r.expiresAt && new Date(r.expiresAt).getTime() < now) return { label: "Utløpt", tone: "text-slate-500" };
  if (r.startsAt && new Date(r.startsAt).getTime() > now) return { label: "Planlagt", tone: "text-blue-600" };
  return { label: "Aktiv", tone: "text-emerald-600" };
}

function formatVerdi(r: DiscountCodeRow): string {
  if (r.discountType === "percentage") return `${r.discountValue} %`;
  if (r.discountType === "fixed_amount") return `kr ${r.discountValue}`;
  return "Frakt gratis";
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("nb-NO", { day: "numeric", month: "short", year: "numeric" });
}

function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("nb-NO", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

interface DrawerProps {
  onClose: () => void;
  record: DiscountCodeRow;
}

// Bruker Sparkline fra dashboard-charts (delt komponent på Hjemskjerm/Pulse)
// for konsistent visuell stil. To kurver vises stablet — én for innløsninger,
// én for omsetning — så vi unngår to forskjellige y-akser i samme bilde.
function TimeseriesChart({ series }: { series: DiscountCodeTimeseriesPoint[] }) {
  const { t } = useTranslation();
  const counts = series.map((p) => p.count);
  const revenues = series.map((p) => p.revenueOre);
  const totalUses = counts.reduce((s, v) => s + v, 0);
  const totalRev = revenues.reduce((s, v) => s + v, 0);
  return (
    <div data-testid="chart-timeseries" aria-label={t("rabatt.tidsserieAria")}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-[11px] text-slate-500">{t("rabatt.innlosninger")}</span>
        <span className="text-[12px] text-slate-800 font-medium tabular-nums" data-testid="text-ts-uses-total">{totalUses}</span>
      </div>
      <Sparkline data={counts.length > 1 ? counts : [0, ...counts]} color="#3b82f6" height={40} width={560} />
      <div className="flex items-center justify-between mb-1 mt-3">
        <span className="text-[11px] text-slate-500">{t("rabatt.omsetning")}</span>
        <span className="text-[12px] text-slate-800 font-medium tabular-nums" data-testid="text-ts-revenue-total">{formatCurrency(totalRev)}</span>
      </div>
      <Sparkline data={revenues.length > 1 ? revenues : [0, ...revenues]} color="#10b981" height={40} width={560} />
    </div>
  );
}

// Task #1965 — Debug-panel: test om koden ville matche en gitt kunde.
function TestMotKundePanel({ codeId }: { codeId: string }) {
  const { t } = useTranslation();
  const [customerId, setCustomerId] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [context, setContext] = useState<"one_time" | "subscription">("one_time");
  // Task #1965 — Søkebar for kunde-picker. Treff fyller inn id/email/
  // phone-feltene under, slik at admin kan teste mot en eksisterende
  // kunde uten å huske eller kopiere identifikatorer.
  const [search, setSearch] = useState("");
  type CustomerHit = { id: string; email?: string | null; phone?: string | null; name?: string | null };
  const [hits, setHits] = useState<CustomerHit[]>([]);
  const [searching, setSearching] = useState(false);
  const runSearch = async () => {
    if (!search.trim()) { setHits([]); return; }
    setSearching(true);
    try {
      const r = await fetch(`/api/admin/customers?search=${encodeURIComponent(search.trim())}&limit=8`, { credentials: "include" });
      const data = await r.json().catch(() => []);
      setHits(Array.isArray(data) ? data.slice(0, 8) : []);
    } finally { setSearching(false); }
  };
  const pickHit = (h: CustomerHit) => {
    setCustomerId(h.id);
    setEmail(h.email ?? "");
    setPhone(h.phone ?? "");
    setHits([]);
  };
  const [result, setResult] = useState<{
    wouldApply: boolean;
    audience?: { match: boolean; reasons: Array<{ rule: string; ok: boolean; reason?: string }> };
    appliesTo?: { ok: boolean };
    trigger?: { ok: boolean; kind: string };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/discount-codes/${codeId}/test-customer`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: customerId || null,
          email: email || null,
          phone: phone || null,
          context,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Kunne ikke teste");
      return data;
    },
    onSuccess: (data) => { setResult(data); setError(null); },
    onError: (err: Error) => { setError(err.message); setResult(null); },
  });
  return (
    <section data-testid="section-test-customer" className="border border-slate-200 rounded-md p-3 bg-slate-50/40">
      <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{t("rabatt.testMotKundeTittel")}</div>
      <div className="text-[11px] text-slate-500 mb-2">{t("rabatt.testMotKundeBeskrivelse")}</div>
      <div className="mb-2 flex gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") runSearch(); }}
          placeholder={t("rabatt.testMotKundeSok")}
          className="flex-1 text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
          data-testid="input-test-customer-search"
        />
        <button
          type="button"
          onClick={runSearch}
          disabled={searching}
          className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-100 disabled:opacity-50"
          data-testid="btn-test-customer-search"
        >{searching ? "…" : t("rabatt.testMotKundeSokKnapp")}</button>
      </div>
      {hits.length > 0 && (
        <ul className="mb-2 border border-slate-200 rounded-md divide-y divide-slate-100 bg-white max-h-40 overflow-y-auto" data-testid="list-test-customer-hits">
          {hits.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                onClick={() => pickHit(h)}
                className="w-full text-left text-[12px] px-2 py-1.5 hover:bg-slate-50"
                data-testid={`btn-test-customer-pick-${h.id}`}
              >
                <span className="font-medium text-slate-800">{h.name || h.email || h.phone || h.id}</span>
                {(h.email || h.phone) && <span className="ml-2 text-slate-500">{[h.email, h.phone].filter(Boolean).join(" · ")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          value={customerId}
          onChange={(e) => setCustomerId(e.target.value)}
          placeholder="customerId"
          className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
          data-testid="input-test-customer-id"
        />
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="e-post"
          className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
          data-testid="input-test-email"
        />
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="telefon"
          className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5"
          data-testid="input-test-phone"
        />
        <select
          value={context}
          onChange={(e) => setContext(e.target.value as "one_time" | "subscription")}
          className="text-[12px] border border-slate-200 rounded-md px-2 py-1.5 bg-white"
          data-testid="select-test-context"
        >
          <option value="one_time">{t("rabatt.appliesOneTime")}</option>
          <option value="subscription">{t("rabatt.appliesSubscription")}</option>
        </select>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending || (!customerId && !email && !phone)}
          className="text-sm bg-slate-800 text-white rounded-md px-3 py-1.5 hover:bg-slate-900 disabled:opacity-50"
          data-testid="btn-run-test-customer"
        >
          {mutation.isPending ? "…" : t("rabatt.testMotKundeKjor")}
        </button>
        {!customerId && !email && !phone && (
          <span className="text-[11px] text-slate-500">{t("rabatt.testMotKundeIngen")}</span>
        )}
      </div>
      {error && (
        <div className="mt-2 text-[12px] px-2 py-1 border border-rose-200 bg-rose-50 text-rose-700 rounded" data-testid="text-test-error">{error}</div>
      )}
      {result && (
        <div className="mt-2 space-y-1.5" data-testid="block-test-result">
          <div className={`text-[12px] font-medium ${result.wouldApply ? "text-emerald-700" : "text-rose-700"}`} data-testid="text-test-would-apply">
            {result.wouldApply ? t("rabatt.testMotKundeMatch") : t("rabatt.testMotKundeIngenMatch")}
          </div>
          {result.audience?.reasons && (
            <ul className="space-y-1">
              {result.audience.reasons.map((r, i) => (
                <li key={i} className="text-[11px] flex items-baseline gap-2" data-testid={`test-rule-${r.rule}`}>
                  <span className={`inline-block w-3 h-3 rounded-full ${r.ok ? "bg-emerald-500" : "bg-rose-500"}`} />
                  <span className="font-mono text-slate-600">{r.rule}</span>
                  {r.reason && <span className="text-slate-500">— {r.reason}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export function RabattKodeDetaljDrawerOverlay({ onClose, record }: DrawerProps) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const queryClient = useQueryClient();
  const [visEditor, setVisEditor] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const status = statusFor(record);
  const [tsDays, setTsDays] = useState(30);
  const tsQ = useDiscountCodeTimeseries(record.id, tsDays);
  const auditQ = useDiscountCodeAudit(record.id);
  const frontsQ = useFronts();

  // Forhåndsvisning: åpne storefront for tilhørende front (eller default)
  // med ?preview_code=KODE som auto-applisert i Checkout.tsx (storefront-template).
  const previewUrl = useMemo(() => {
    const fronts = frontsQ.data ?? [];
    const front = record.frontId ? fronts.find((f) => f.id === record.frontId) : (fronts.find((f) => f.isDefault) ?? fronts[0] ?? null);
    const fallback = (typeof window !== "undefined" && window.location?.origin) ? window.location.origin : "";
    let base = (front?.domain ? (front.domain.startsWith("http") ? front.domain : `https://${front.domain}`) : fallback).replace(/\/+$/, "");
    if (!base) base = "";
    const param = `preview_code=${encodeURIComponent(record.code)}`;
    return `${base}/?${param}`;
  }, [frontsQ.data, record.code, record.frontId]);

  const togglePauseMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/discount-codes/${record.id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !record.isActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Kunne ikke oppdatere status");
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      queryClient.invalidateQueries({ queryKey: [`/api/admin/discount-codes/${record.id}/audit`] });
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/discount-codes/${record.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "Kunne ikke slette kode");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/discount-codes"] });
      onClose();
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const usesLabel = record.maxUses != null ? `${record.usesCount} / ${record.maxUses}` : `${record.usesCount}`;

  return (
    <>
      <div className="fixed inset-0 z-50" data-testid="overlay-rabatt-detalj">
        <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" onClick={onClose} data-testid="backdrop-rabatt-detalj" />
        <div className="absolute right-0 top-0 bottom-0 w-[640px] bg-white shadow-2xl border-l border-slate-200 flex flex-col" data-testid="drawer-rabatt-detalj">
          <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-base font-semibold text-slate-900" data-testid="text-rabatt-kode">{record.code}</span>
                <span className={`text-[11px] font-medium px-2 py-0.5 rounded ${TYPE_CHIP[record.discountType]}`}>{TYPE_LABEL[record.discountType]}</span>
              </div>
              <div className={`text-[12px] mt-1 ${status.tone}`} data-testid="text-rabatt-status">
                {status.label} · {"utløper"} {formatDate(record.expiresAt)}
              </div>
              {record.description && (
                <div className="text-[12px] text-slate-500 mt-1" data-testid="text-rabatt-beskrivelse">{record.description}</div>
              )}
            </div>
            <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100" data-testid="btn-lukk-drawer">Lukk</button>
          </div>

          <div className="flex-1 overflow-auto px-6 py-5 space-y-5">
            {errorMsg && (
              <div className="text-[12px] px-3 py-2 border border-rose-200 bg-rose-50 text-rose-700 rounded" data-testid="text-detalj-error">{errorMsg}</div>
            )}

            <section className="grid grid-cols-2 gap-4">
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Verdi</div>
                <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-rabatt-verdi">{formatVerdi(record)}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Bruk</div>
                <div className="text-[22px] font-semibold text-slate-900 tabular-nums" data-testid="text-rabatt-bruk">{usesLabel}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Min. ordre</div>
                <div className="text-[14px] text-slate-700 tabular-nums">{record.minOrderValue ? `kr ${record.minOrderValue}` : "—"}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Maks per kunde</div>
                <div className="text-[14px] text-slate-700 tabular-nums">{record.maxUsesPerCustomer ?? "—"}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Gyldig fra</div>
                <div className="text-[14px] text-slate-700">{formatDate(record.startsAt)}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Gyldig til</div>
                <div className="text-[14px] text-slate-700">{formatDate(record.expiresAt)}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Stables</div>
                <div className="text-[14px] text-slate-700">{record.stackable ? "Ja" : "Nei"}</div>
              </div>
              <div>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">{"Målgruppe"}</div>
                <div className="text-[14px] text-slate-700">{record.audience ?? "—"}</div>
              </div>
            </section>

            {(record.channels ?? []).length > 0 && (
              <section>
                <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-1">Kanaler</div>
                <div className="flex flex-wrap gap-1">
                  {(record.channels ?? []).map((c) => (
                    <span key={c} className="text-[11px] px-2 py-0.5 rounded border border-slate-200 bg-slate-50 text-slate-700">{c}</span>
                  ))}
                </div>
              </section>
            )}

            {/* Tidsserie — Task #1964 */}
            <section data-testid="section-timeseries">
              <div className="flex items-center justify-between mb-2">
                <div className="text-[11px] tracking-wider text-slate-500 uppercase">{t("rabatt.tidsserieTittel")}</div>
                <select
                  value={tsDays}
                  onChange={(e) => setTsDays(Number(e.target.value))}
                  className="text-[11px] border border-slate-200 rounded-md px-2 py-0.5 bg-white"
                  data-testid="select-ts-days"
                >
                  <option value={7}>7d</option>
                  <option value={30}>30d</option>
                  <option value={90}>90d</option>
                </select>
              </div>
              {tsQ.isLoading && <div className="text-[12px] text-slate-500 py-3" data-testid="text-ts-loading">{t("rabatt.henter")}</div>}
              {tsQ.isError && <div className="text-[12px] text-rose-600 py-3" data-testid="text-ts-error">{t("rabatt.kunneIkkeHenteTidsserie")}</div>}
              {!tsQ.isLoading && !tsQ.isError && tsQ.data && (
                <TimeseriesChart series={tsQ.data.series} />
              )}
            </section>

            {/* Audit-historikk — Task #1964 */}
            <section data-testid="section-audit">
              <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("rabatt.audithistorikk")}</div>
              {auditQ.isLoading && <div className="text-[12px] text-slate-500" data-testid="text-audit-loading">{t("rabatt.henter")}</div>}
              {auditQ.isError && <div className="text-[12px] text-rose-600" data-testid="text-audit-error">{t("rabatt.kunneIkkeHenteAudit")}</div>}
              {!auditQ.isLoading && !auditQ.isError && (auditQ.data?.rows.length ?? 0) === 0 && (
                <div className="text-[12px] text-slate-500" data-testid="text-audit-empty">{t("rabatt.ingenAuditEnda")}</div>
              )}
              {!auditQ.isLoading && !auditQ.isError && (auditQ.data?.rows.length ?? 0) > 0 && (
                <ul className="space-y-1.5" data-testid="list-audit">
                  {auditQ.data!.rows.map((r) => (
                    <li key={r.id} className="text-[12px] flex items-baseline gap-2 border-b border-slate-50 pb-1.5 last:border-0" data-testid={`audit-row-${r.id}`}>
                      <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{r.action}</span>
                      <span className="text-slate-700 truncate flex-1">{r.adminUser ?? "—"}</span>
                      <span className="text-slate-400 tabular-nums whitespace-nowrap">{formatDateTime(r.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Task #1965 — Test mot kunde (debug-panel) */}
            <TestMotKundePanel codeId={record.id} />

            <section className="text-[11px] text-slate-400 border-t border-slate-100 pt-3">
              Opprettet {formatDate(record.createdAt)} · Sist endret {formatDate(record.updatedAt)}
            </section>
          </div>

          <div className="flex justify-between gap-2 px-6 py-3 border-t border-slate-200 bg-slate-50/60">
            <button
              type="button"
              onClick={() => {
                if (confirm( t("rabattKodeDetaljDrawer.slettRabattkodenRecordcode", { recordcode: record.code }))) deleteMutation.mutate();
              }}
              disabled={deleteMutation.isPending}
              className="text-sm border border-rose-200 text-rose-700 rounded-md px-3 py-1.5 hover:bg-rose-50 disabled:opacity-50"
              data-testid="btn-slett-rabatt"
            >
              {deleteMutation.isPending ? "Sletter …" : "Slett"}
            </button>
            <div className="flex gap-2">
              <a
                href={previewUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700"
                data-testid="btn-forhandsvis-rabatt"
              >{t("rabatt.forhandsvis")}</a>
              <button
                type="button"
                onClick={() => togglePauseMutation.mutate()}
                disabled={togglePauseMutation.isPending}
                className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 text-slate-700 disabled:opacity-50"
                data-testid="btn-pause-rabatt"
              >
                {record.isActive ? "Pause" : "Aktiver"}
              </button>
              <button
                type="button"
                onClick={() => setVisEditor(true)}
                className="text-sm bg-blue-600 text-white rounded-md px-3 py-1.5 hover:bg-blue-700"
                data-testid="btn-rediger-rabatt"
              >
                {"Rediger kode"}
              </button>
            </div>
          </div>
        </div>
      </div>
      {visEditor && (
        <RabattSkaperOverlay
          record={record}
          onClose={() => setVisEditor(false)}
          onSaved={() => setVisEditor(false)}
        />
      )}
    </>
  );
}

export type RabattKodeRecord = DiscountCodeRow;

export default function RabattKodeDetaljDrawer() {
  return (
    <div className="min-h-screen bg-slate-100 relative" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <FadedParent />
    </div>
  );
}
