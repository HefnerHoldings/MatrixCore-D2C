// Task #301 — Adferds-signaturer (admin).
//
// Viser alle signaturer (candidate / active / retired) med treff-statistikk
// og knapp for å bekrefte / pensjonere. Manuell promote-knapp tvinger
// promoteringsjobben å kjøre umiddelbart.
import { useEffect, useMemo, useState } from "react";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("fraud-signatures");

interface BehaviorSignature {
  id: string;
  signature_hash: string;
  status: "candidate" | "active" | "retired";
  observation_count: number | null;
  fraud_hit_count: number | null;
  precision: number | null;
  promoted_at: string | null;
  retired_at: string | null;
  fingerprint_hashes: string[] | null;
  ip_prefixes: string[] | null;
  contact_hashes: string[] | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

function fmtRel(d: string | null): string {
  if (!d) return "—";
  const diff = Date.now() - new Date(d).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "nå";
  if (min < 60) return `${min} min siden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} t siden`;
  return `${Math.floor(hr / 24)} d siden`;
}

function statusChip(status: string): { text: string; cls: string } {
  if (status === "active") return { text: "Aktiv", cls: "bg-rose-50 text-rose-700 border-rose-200" };
  if (status === "candidate") return { text: "Kandidat", cls: "bg-amber-50 text-amber-700 border-amber-200" };
  return { text: "Pensjonert", cls: "bg-slate-50 text-slate-500 border-slate-200" };
}

export default function FraudSignatures() {
  const [signatures, setSignatures] = useState<BehaviorSignature[]>([]);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "candidate" | "retired">("all");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [promoting, setPromoting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", "200");
      if (statusFilter !== "all") params.set("status", statusFilter);
      const res = await fetch(`/api/admin/behavioral/signatures?${params.toString()}`, { credentials: "include" });
      if (res.ok) {
        const j = await res.json();
        setSignatures(j.signatures ?? []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const stats = useMemo(() => {
    const active = signatures.filter((s) => s.status === "active").length;
    const candidate = signatures.filter((s) => s.status === "candidate").length;
    const retired = signatures.filter((s) => s.status === "retired").length;
    const totalHits = signatures.reduce((acc, s) => acc + (s.fraud_hit_count ?? 0), 0);
    return { active, candidate, retired, totalHits };
  }, [signatures]);

  const submitLabel = async (id: string, label: "confirmed_fraud" | "confirmed_safe" | "retire", reason?: string) => {
    setActing(id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/admin/behavioral/signatures/${id}/label`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label, reason }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setFeedback({
        kind: "ok",
        msg: label === "confirmed_fraud" ? "Signatur aktivert." : label === "retire" ? "Signatur pensjonert." : "Signatur markert trygg.",
      });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: `Feil: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setActing(null);
    }
  };

  const runPromotion = async () => {
    setPromoting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/behavioral/signatures/promote", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      setFeedback({ kind: "ok", msg: `Promoterte ${j.promoted}, pensjonerte ${j.retired}, ${j.candidates} kandidater.` });
      await load();
    } catch (e) {
      setFeedback({ kind: "err", msg: `Feil: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setPromoting(false);
    }
  };

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Risiko", "Signaturer"]}
      pageTitle="Adferds-signaturer"
      pageSubtitle="Aktive, kandidater og pensjonerte mønstre — bekreft eller pensjoner for å justere stoppkraft."
      nav={nav}
      accent={accent}
    >
      <div className="space-y-4" data-testid="page-fraud-signatures">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <KpiCard accent={accent} label="Aktive signaturer" value={String(stats.active)} testId="kpi-sig-active" />
          <KpiCard accent={accent} label="Kandidater" value={String(stats.candidate)} testId="kpi-sig-candidate" />
          <KpiCard accent={accent} label="Pensjonerte" value={String(stats.retired)} testId="kpi-sig-retired" />
          <KpiCard accent={accent} label="Total svindel-treff" value={String(stats.totalHits)} testId="kpi-sig-hits" />
        </div>

        <Card title="Adferds-signaturer">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            {(["all", "active", "candidate", "retired"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`px-3 py-1.5 text-[13px] rounded border ${statusFilter === f ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}`}
                data-testid={`filter-sig-${f}`}
              >
                {f === "all" && "Alle"}
                {f === "active" && "Aktive"}
                {f === "candidate" && "Kandidater"}
                {f === "retired" && "Pensjonert"}
              </button>
            ))}
            <button
              type="button"
              onClick={runPromotion}
              disabled={promoting}
              className="ml-auto px-3 py-1.5 text-[13px] rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
              data-testid="button-run-promotion"
            >
              {promoting ? "Kjører…" : "Kjør promotering nå"}
            </button>
            <div className="text-[12px] text-slate-500">{loading ? "Laster…" : `${signatures.length} signaturer`}</div>
          </div>

          {feedback && (
            <div
              className={`mb-3 px-3 py-2 rounded text-[13px] ${feedback.kind === "ok" ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-rose-50 text-rose-800 border border-rose-200"}`}
              data-testid="feedback-signature-action"
            >
              {feedback.msg}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="text-left text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Signatur</th>
                  <th className="py-2 pr-3">Treff (svindel / observasjoner)</th>
                  <th className="py-2 pr-3">Presisjon</th>
                  <th className="py-2 pr-3">Komponenter</th>
                  <th className="py-2 pr-3">Sist oppdatert</th>
                  <th className="py-2"></th>
                </tr>
              </thead>
              <tbody>
                {signatures.map((s) => {
                  const chip = statusChip(s.status);
                  const fpCount = (s.fingerprint_hashes ?? []).length;
                  const ipCount = (s.ip_prefixes ?? []).length;
                  const contactCount = (s.contact_hashes ?? []).length;
                  return (
                    <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50/50" data-testid={`row-signature-${s.id}`}>
                      <td className="py-2 pr-3">
                        <span className={`px-2 py-0.5 text-[11px] rounded border ${chip.cls}`} data-testid={`status-sig-${s.id}`}>
                          {chip.text}
                        </span>
                      </td>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-700" data-testid={`text-sig-hash-${s.id}`}>
                        {s.signature_hash.slice(0, 16)}…
                      </td>
                      <td className="py-2 pr-3 text-slate-700">
                        <span className="font-medium">{s.fraud_hit_count ?? 0}</span>
                        <span className="text-slate-400"> / {s.observation_count ?? 0}</span>
                      </td>
                      <td className="py-2 pr-3 text-slate-700">{s.precision != null ? `${s.precision}%` : "—"}</td>
                      <td className="py-2 pr-3 text-[12px] text-slate-600">
                        {fpCount > 0 && <span className="mr-2">FP×{fpCount}</span>}
                        {ipCount > 0 && <span className="mr-2">IP×{ipCount}</span>}
                        {contactCount > 0 && <span>Kontakt×{contactCount}</span>}
                      </td>
                      <td className="py-2 pr-3 text-[12px] text-slate-500">{fmtRel(s.updated_at)}</td>
                      <td className="py-2 text-right space-x-1">
                        {s.status !== "active" && (
                          <button
                            type="button"
                            disabled={acting === s.id}
                            onClick={() => submitLabel(s.id, "confirmed_fraud")}
                            className="px-2 py-1 text-[12px] rounded bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
                            data-testid={`button-activate-${s.id}`}
                          >
                            Bekreft svindel
                          </button>
                        )}
                        {s.status !== "retired" && (
                          <button
                            type="button"
                            disabled={acting === s.id}
                            onClick={() => submitLabel(s.id, "retire")}
                            className="px-2 py-1 text-[12px] rounded border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                            data-testid={`button-retire-${s.id}`}
                          >
                            Pensjoner
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {!loading && signatures.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-500 text-[13px]" data-testid="empty-signatures">
                      Ingen signaturer matcher filteret.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}
