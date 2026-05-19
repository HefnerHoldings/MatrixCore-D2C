// Task #2501 — Kundeservice-rapporter (CSAT, FRT, løse-tid, SLA, kanal-volum)
// + ukentlig e-post-abonnement.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, nettbutikkNav } from "../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.amber;

interface AgentRow {
  userId: string | null;
  displayName: string | null;
  ticketsHandled: number;
  ticketsResolved: number;
  csatResponses: number;
  csatAverage: number | null;
  csatPositiveRatio: number | null;
  firstResponseAvgMinutes: number | null;
  resolutionAvgMinutes: number | null;
  slaFirstResponseMet: number;
  slaFirstResponseTotal: number;
  slaResolutionMet: number;
  slaResolutionTotal: number;
}

interface ChannelRow {
  channel: string;
  ticketsCreated: number;
  ticketsResolved: number;
  csatAverage: number | null;
  firstResponseAvgMinutes: number | null;
}

interface Report {
  fromIso: string;
  toIso: string;
  totals: {
    ticketsCreated: number;
    ticketsResolved: number;
    csatResponses: number;
    csatAverage: number | null;
    firstResponseAvgMinutes: number | null;
    resolutionAvgMinutes: number | null;
    slaFirstResponseRatio: number | null;
    slaResolutionRatio: number | null;
  };
  perAgent: AgentRow[];
  perChannel: ChannelRow[];
}

interface Subscription { id: string; email: string; enabled: boolean; lastSentWeekKey: string | null }

function fmtMin(v: number | null): string {
  if (v == null) return "—";
  if (v < 90) return `${v.toFixed(1).replace(".", ",")} min`;
  return `${(v / 60).toFixed(1).replace(".", ",")} t`;
}
function fmtPct(v: number | null): string {
  if (v == null) return "—";
  return `${(v * 100).toFixed(1).replace(".", ",")}%`;
}
function fmtScore(v: number | null): string {
  if (v == null) return "—";
  return v.toFixed(2).replace(".", ",");
}

export default function HelpdeskRapporter() {
  const qc = useQueryClient();
  const [days, setDays] = useState(30);
  const [newEmail, setNewEmail] = useState("");

  const reportQ = useQuery({
    queryKey: ["/api/admin/helpdesk/reports/summary", days],
    queryFn: () => fetchJson<{ report: Report }>(`/api/admin/helpdesk/reports/summary?days=${days}`),
  });
  const subsQ = useQuery({
    queryKey: ["/api/admin/helpdesk/report-subscriptions"],
    queryFn: () => fetchJson<{ subscriptions: Subscription[] }>("/api/admin/helpdesk/report-subscriptions"),
  });

  const addSub = useMutation({
    mutationFn: async (email: string) => apiRequest("POST", "/api/admin/helpdesk/report-subscriptions", { email, enabled: true }),
    onSuccess: () => { setNewEmail(""); qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/report-subscriptions"] }); },
  });
  const delSub = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/admin/helpdesk/report-subscriptions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/helpdesk/report-subscriptions"] }),
  });
  const sendNow = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/admin/helpdesk/reports/send-now", {}),
  });

  const r = reportQ.data?.report;
  const subs = subsQ.data?.subscriptions ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Kundeservice"
      pageCrumbs={["Nettbutikk","Kundeservice","Rapporter"]}
      pageTitle="Service-rapporter"
      pageSubtitle="CSAT, første-svar-tid, løse-tid, SLA-overholdelse og kanal-volum. CSV-eksport og ukentlig e-post."
      nav={nettbutikkNav("helpdesk-rapporter")}
      accent={accent}
      activeHub="nettbutikk"
    >
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12">
          <Card title="Periode" action={
            <div className="flex gap-2 items-center text-xs">
              <select data-testid="select-period" value={days} onChange={(e) => setDays(Number(e.target.value))} className="bg-black/20 border border-amber-700/30 rounded px-2 py-1">
                <option value={7}>Siste 7 dager</option>
                <option value={30}>Siste 30 dager</option>
                <option value={90}>Siste 90 dager</option>
                <option value={365}>Siste år</option>
              </select>
              <a data-testid="link-export-csv" href={`/api/admin/helpdesk/reports/summary.csv?days=${days}`} className="rounded border border-amber-700/30 px-2 py-1">Last ned CSV</a>
            </div>
          }>
            {!r ? <div className="text-sm text-amber-200/60">Laster rapport…</div> : (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                <Stat label="Saker opprettet" value={String(r.totals.ticketsCreated)} testId="stat-tickets-created" />
                <Stat label="Saker løst" value={String(r.totals.ticketsResolved)} testId="stat-tickets-resolved" />
                <Stat label={`CSAT-snitt (${r.totals.csatResponses} svar)`} value={fmtScore(r.totals.csatAverage)} testId="stat-csat-avg" />
                <Stat label="Snitt første-svar" value={fmtMin(r.totals.firstResponseAvgMinutes)} testId="stat-frt" />
                <Stat label="Snitt løse-tid" value={fmtMin(r.totals.resolutionAvgMinutes)} testId="stat-resolution" />
                <Stat label="SLA første-svar" value={fmtPct(r.totals.slaFirstResponseRatio)} testId="stat-sla-frt" />
                <Stat label="SLA løsning" value={fmtPct(r.totals.slaResolutionRatio)} testId="stat-sla-res" />
                <Stat label="Periode" value={`${r.fromIso.slice(0,10)} – ${r.toIso.slice(0,10)}`} testId="stat-range" />
              </div>
            )}
          </Card>
        </div>

        <div className="col-span-12 lg:col-span-7">
          <Card title="Pr. agent">
            <table className="w-full text-sm">
              <thead className="text-xs text-amber-200/60 text-left">
                <tr><th className="py-1">Agent</th><th>Saker</th><th>Løst</th><th>CSAT</th><th>Første-svar</th><th>SLA FRT</th></tr>
              </thead>
              <tbody>
                {(r?.perAgent ?? []).map((a, i) => (
                  <tr key={a.userId ?? `__u${i}`} data-testid={`agent-row-${a.userId ?? "unassigned"}`} className="border-t border-amber-700/10">
                    <td className="py-1.5">{a.displayName ?? "(utildelt)"}</td>
                    <td>{a.ticketsHandled}</td>
                    <td>{a.ticketsResolved}</td>
                    <td>{fmtScore(a.csatAverage)} <span className="text-amber-200/40">({a.csatResponses})</span></td>
                    <td>{fmtMin(a.firstResponseAvgMinutes)}</td>
                    <td>{a.slaFirstResponseTotal ? fmtPct(a.slaFirstResponseMet / a.slaFirstResponseTotal) : "—"}</td>
                  </tr>
                ))}
                {(!r || r.perAgent.length === 0) && <tr><td colSpan={6} className="py-4 text-amber-200/50">Ingen saker i perioden.</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>
        <div className="col-span-12 lg:col-span-5">
          <Card title="Pr. kanal">
            <table className="w-full text-sm">
              <thead className="text-xs text-amber-200/60 text-left">
                <tr><th className="py-1">Kanal</th><th>Saker</th><th>Løst</th><th>CSAT</th></tr>
              </thead>
              <tbody>
                {(r?.perChannel ?? []).map((c) => (
                  <tr key={c.channel} data-testid={`channel-row-${c.channel}`} className="border-t border-amber-700/10">
                    <td className="py-1.5">{c.channel}</td>
                    <td>{c.ticketsCreated}</td>
                    <td>{c.ticketsResolved}</td>
                    <td>{fmtScore(c.csatAverage)}</td>
                  </tr>
                ))}
                {(!r || r.perChannel.length === 0) && <tr><td colSpan={4} className="py-4 text-amber-200/50">Ingen saker.</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>

        <div className="col-span-12">
          <Card title="Ukentlig e-post-rapport" action={
            <button data-testid="button-send-now" disabled={sendNow.isPending} onClick={() => sendNow.mutate()} className="text-xs rounded bg-amber-500/80 text-black px-2 py-1">
              {sendNow.isPending ? "Sender…" : "Send nå"}
            </button>
          }>
            <div className="flex gap-2 mb-3 text-sm">
              <input data-testid="input-sub-email" type="email" placeholder="navn@firma.no" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="flex-1 rounded border border-amber-700/30 bg-black/20 px-2 py-1" />
              <button data-testid="button-add-sub" disabled={!newEmail || !newEmail.includes("@") || addSub.isPending} onClick={() => addSub.mutate(newEmail)} className="rounded bg-amber-500/80 text-black px-3 py-1 text-sm disabled:opacity-40">Abonner</button>
            </div>
            {sendNow.data ? <div className="text-xs text-amber-200/70 mb-2">Resultat: {JSON.stringify((sendNow.data as { result?: unknown }).result ?? sendNow.data)}</div> : null}
            <table className="w-full text-sm">
              <thead className="text-xs text-amber-200/60 text-left">
                <tr><th className="py-1">E-post</th><th>Aktiv</th><th>Sist sendt</th><th></th></tr>
              </thead>
              <tbody>
                {subs.map((s) => (
                  <tr key={s.id} data-testid={`sub-row-${s.id}`} className="border-t border-amber-700/10">
                    <td className="py-1.5">{s.email}</td>
                    <td>{s.enabled ? "Ja" : "Nei"}</td>
                    <td>{s.lastSentWeekKey ?? "—"}</td>
                    <td className="text-right">
                      <button className="text-xs text-rose-300 underline" onClick={() => { if (confirm(`Fjern ${s.email}?`)) delSub.mutate(s.id); }}>Fjern</button>
                    </td>
                  </tr>
                ))}
                {subs.length === 0 && <tr><td colSpan={4} className="py-4 text-amber-200/50">Ingen abonnementer.</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>
      </div>
    </NerveShell>
  );
}

function Stat({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div className="rounded border border-amber-700/20 bg-black/10 p-3">
      <div className="text-xs text-amber-200/60">{label}</div>
      <div data-testid={testId} className="text-lg font-semibold text-amber-100">{value}</div>
    </div>
  );
}
