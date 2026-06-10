// Task #225 — Nettbutikk-innstillinger: kreditt, SMS, tracking-firewall.
//
// Tre faner i én side. Bevisst lett-vekts: vi ber serveren om gjeldende
// policy + audit-logg, og lar admin redigere via REST. Selve PUT-endepunktene
// bygges ut etter behov — denne siden er primært en oversikt + "se hva
// systemet gjør akkurat nå"-overflate.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { NerveShell, nettbutikkNav, Card, KpiCard, ACCENTS } from "../shared/_shell";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber ?? ACCENTS.blue;
const nav = nettbutikkNav("innst");

type Tab = "kreditt" | "sms" | "tracking";

interface CreditPolicyRow {
  id: string;
  scopeKind: string;
  scopeId: string | null;
  marketCode: string | null;
  hardCapNok: number;
  softCapNok: number;
  unpaidGraceDays: number;
  fallbackProviders: string[];
  isActive: boolean;
}

interface CheckoutAttemptRow {
  id: string;
  createdAt: string;
  attemptKind: string;
  outcome: string;
  reason: string | null;
  ipAddress: string | null;
  phone: string | null;
}

interface PendingTrackingRow {
  id: string;
  orderId: string;
  eventKind: string;
  status: string;
  attempts: number;
  lastError: string | null;
  createdAt: string;
}

export default function NettbutikkInnstillinger() {
  const [tab, setTab] = useState<Tab>("kreditt");

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Innstillinger"]}
      pageTitle={"Nettbutikk-innstillinger"}
      pageSubtitle="Kreditt-policy, SMS-verifisering og tracking-firewall"
      nav={nav}
      accent={accent}
    >
      <div className="flex gap-2 border-b border-slate-200 mb-4" data-testid="tabs-innst">
        {(["kreditt", "sms", "tracking"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm border-b-2 ${tab === t ? "border-amber-500 text-amber-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}
            data-testid={`tab-${t}`}
          >
            {t === "kreditt" ? "Kreditt-policy" : t === "sms" ? "SMS-verifisering" : "Tracking-firewall"}
          </button>
        ))}
      </div>

      {tab === "kreditt" && <CreditPolicyTab />}
      {tab === "sms" && <SmsTab />}
      {tab === "tracking" && <TrackingFirewallTab />}
    </NerveShell>
  );
}

function CreditPolicyTab() {
  const { data, isLoading } = useQuery<{ ok: boolean; policies: CreditPolicyRow[] }>({
    queryKey: ["/api/admin/credit-policies"],
    queryFn: async () => {
      const r = await fetch("/api/admin/credit-policies", { credentials: "include" });
      if (!r.ok) return { ok: false, policies: [] };
      return r.json();
    },
  });
  const policies = data?.policies ?? [];

  return (
    <div className="space-y-4">
      <Card title="Aktive kreditt-policyer">
        {isLoading ? (
          <div className="text-sm text-slate-500">Laster…</div>
        ) : policies.length === 0 ? (
          <div className="text-sm text-slate-500" data-testid="text-no-policies">
            {"Ingen kreditt-policyer satt opp ennå. Standard system-policy gjelder: hard-cap 5000 NOK, ingen ubetalte fakturaer eldre enn 30 dager → fallback til Stripe/Vipps."}
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500 border-b">
              <tr>
                <th className="py-2">Scope</th>
                <th className="py-2">Marked</th>
                <th className="py-2 text-right">Hard cap</th>
                <th className="py-2 text-right">Soft cap</th>
                <th className="py-2 text-right">Grace dager</th>
                <th className="py-2">Fallback</th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id} className="border-b last:border-0" data-testid={`row-policy-${p.id}`}>
                  <td className="py-2">{p.scopeKind}{p.scopeId ? ` (${p.scopeId.slice(0, 8)}…)` : ""}</td>
                  <td className="py-2">{p.marketCode ?? "—"}</td>
                  <td className="py-2 text-right">{(p.hardCapNok / 100).toFixed(0)} kr</td>
                  <td className="py-2 text-right">{(p.softCapNok / 100).toFixed(0)} kr</td>
                  <td className="py-2 text-right">{p.unpaidGraceDays}</td>
                  <td className="py-2">{p.fallbackProviders.join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Card title="Hvordan kreditt-policy fungerer">
        <ul className="text-sm text-slate-600 list-disc pl-5 space-y-1">
          <li>{"Vi sjekker kunde + ordre kun hvis betaling = faktura."}</li>
          <li>{"Eksisterende ubetalte fakturaer eldre enn grace dager → blokk + fallback."}</li>
          <li>{"Total åpen saldo + ny ordre over hard cap → blokk."}</li>
          <li>Over soft cap → tillat men flagg for review.</li>
          <li>Status og fallback skrives til <code>credit_check_log</code>.</li>
        </ul>
      </Card>
    </div>
  );
}

function SmsTab() {
  const { data } = useQuery<{ ok: boolean; attempts: CheckoutAttemptRow[] }>({
    queryKey: ["/api/admin/checkout-attempts", "sms"],
    queryFn: async () => {
      const r = await fetch("/api/admin/checkout-attempts?kind=sms_request", { credentials: "include" });
      if (!r.ok) return { ok: false, attempts: [] };
      return r.json();
    },
  });
  const attempts = data?.attempts ?? [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <KpiCard label="SMS sist 24t" value={attempts.length.toString()} testId="kpi-sms-24h" accent={accent} />
        <KpiCard label="Avvist (rate-limit)" value={attempts.filter((a) => a.outcome === "rate_limited").length.toString()} testId="kpi-sms-rate" accent={accent} />
        <KpiCard label="Bekreftet" value={attempts.filter((a) => a.outcome === "allowed").length.toString()} testId="kpi-sms-ok" accent={accent} />
      </div>
      <Card title="Standard-policy">
        <ul className="text-sm text-slate-600 list-disc pl-5 space-y-1">
          <li>Kunde har 90 dagers <strong>verification_bypass</strong> etter siste vellykkede ordre.</li>
          <li>{"Identitets-mutasjon (nytt navn/adr/email på samme telefon) → krever SMS uansett."}</li>
          <li>Fraud-score ≥ 31 → krever SMS.</li>
          <li>Ordre &gt; 2000 NOK → krever SMS.</li>
          <li>{"Faktura + ny kunde → krever SMS."}</li>
          <li>{"Rate-limit: 60s mellom kode-forespørsler, 3/30min per telefon, 5 telefoner/time per IP."}</li>
        </ul>
      </Card>
      <Card title={"Siste forsøk"}>
        {attempts.length === 0 ? (
          <div className="text-sm text-slate-500">{"Ingen SMS-forsøk logget ennå."}</div>
        ) : (
          <ul className="text-sm space-y-1">
            {attempts.slice(0, 20).map((a) => (
              <li key={a.id} className="text-xs font-mono text-slate-600" data-testid={`row-attempt-${a.id}`}>
                {a.createdAt} {a.outcome} {a.reason ?? ""} {a.phone ?? ""} {a.ipAddress ?? ""}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function TrackingFirewallTab() {
  const { data } = useQuery<{ ok: boolean; queue: PendingTrackingRow[] }>({
    queryKey: ["/api/admin/pending-tracking"],
    queryFn: async () => {
      const r = await fetch("/api/admin/pending-tracking", { credentials: "include" });
      if (!r.ok) return { ok: false, queue: [] };
      return r.json();
    },
  });
  const queue = data?.queue ?? [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <KpiCard label={"I kø"} value={queue.filter((q) => q.status === "queued").length.toString()} testId="kpi-tracking-queued" accent={accent} />
        <KpiCard label={"Sendt"} value={queue.filter((q) => q.status === "sent").length.toString()} testId="kpi-tracking-sent" accent={accent} />
        <KpiCard label="Forkastet" value={queue.filter((q) => q.status === "discarded").length.toString()} testId="kpi-tracking-discarded" accent={accent} />
      </div>
      <Card title="Hvordan tracking-firewall fungerer">
        <ul className="text-sm text-slate-600 list-disc pl-5 space-y-1">
          <li>Score 0–60 → <strong>approved</strong>: events sendes umiddelbart til Meta/Google.</li>
          <li>Score 61–90 → <strong>pending_review</strong>{": events kø-settes, fyrer hvis ordren godkjennes innen 24t."}</li>
          <li>Score 91+ → <strong>discarded</strong>: events sendes aldri, logges til <code>discarded_tracking_log</code>.</li>
          <li>Manuell admin-override: <code>POST /api/admin/orders/:id/tracking/approve</code> eller <code>/reject</code>.</li>
        </ul>
      </Card>
      <Card title={"Køstatus"}>
        {queue.length === 0 ? (
          <div className="text-sm text-slate-500">Ingen pending tracking-rader.</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500 border-b">
              <tr>
                <th className="py-2">Ordre</th>
                <th className="py-2">Event</th>
                <th className="py-2">Status</th>
                <th className="py-2 text-right">{"Forsøk"}</th>
                <th className="py-2">Sist feilet</th>
              </tr>
            </thead>
            <tbody>
              {queue.slice(0, 20).map((q) => (
                <tr key={q.id} className="border-b last:border-0" data-testid={`row-queue-${q.id}`}>
                  <td className="py-2 font-mono text-xs">{q.orderId.slice(0, 8)}…</td>
                  <td className="py-2">{q.eventKind}</td>
                  <td className="py-2">{q.status}</td>
                  <td className="py-2 text-right">{q.attempts}</td>
                  <td className="py-2 text-xs text-rose-600">{q.lastError ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
