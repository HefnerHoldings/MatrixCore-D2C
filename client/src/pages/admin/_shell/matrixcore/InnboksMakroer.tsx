// Drift-konsoll → Innboks-makroer & SLA. To kolonner: makroer (svar-
// templater) og SLA-konfig per kategori. Begge er front-scoped med
// fallback til globale rader (frontId = null).
import { useState } from "react";
import { ACCENTS, NerveShell, Card, matrixcoreNav } from "../shared/_shell";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { fetchJson, useSupportAgentStats } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.amber;

interface MacroRow {
  id: string;
  frontId: string | null;
  title: string;
  category: string | null;
  body: string;
  shortcut: string | null;
  isActive: boolean;
  usageCount: number;
}

interface SlaRow {
  id: string;
  frontId: string | null;
  category: string;
  firstResponseMinutes: number;
  resolutionMinutes: number;
  escalateOnBreach: boolean;
}

interface MacroDraft {
  id?: string;
  title: string;
  category: string;
  body: string;
  shortcut: string;
  isActive: boolean;
}

const EMPTY_MACRO: MacroDraft = { title: "", category: "", body: "", shortcut: "", isActive: true };

export default function InnboksMakroer() {
  const qc = useQueryClient();
  const macrosQ = useQuery({
    queryKey: ["/api/admin/inbox/macros"],
    queryFn: () => fetchJson<{ rows: MacroRow[] }>("/api/admin/inbox/macros"),
  });
  const slasQ = useQuery({
    queryKey: ["/api/admin/inbox/sla"],
    queryFn: () => fetchJson<{ rows: SlaRow[] }>("/api/admin/inbox/sla"),
  });

  const [draft, setDraft] = useState<MacroDraft | null>(null);
  const [slaDraft, setSlaDraft] = useState<{ category: string; firstResponseMinutes: number; resolutionMinutes: number; escalateOnBreach: boolean } | null>(null);

  const macroSave = useMutation({
    mutationFn: async (d: MacroDraft) => {
      const body = { title: d.title, category: d.category || null, body: d.body, shortcut: d.shortcut || null, isActive: d.isActive };
      if (d.id) {
        const res = await apiRequest("PATCH", `/api/admin/inbox/macros/${d.id}`, body);
        return res.json();
      }
      const res = await apiRequest("POST", "/api/admin/inbox/macros", body);
      return res.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/admin/inbox/macros"] }); setDraft(null); },
  });
  const macroDelete = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/inbox/macros/${id}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/inbox/macros"] }),
  });
  const slaSave = useMutation({
    mutationFn: async (d: { category: string; firstResponseMinutes: number; resolutionMinutes: number; escalateOnBreach: boolean }) => {
      const res = await apiRequest("POST", "/api/admin/inbox/sla", d);
      return res.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/admin/inbox/sla"] }); setSlaDraft(null); },
  });
  const slaDelete = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/inbox/sla/${id}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/inbox/sla"] }),
  });

  const macros = macrosQ.data?.rows ?? [];
  const slas = slasQ.data?.rows ?? [];

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Innboks-makroer & SLA"]}
      pageTitle="Innboks-makroer & SLA"
      pageSubtitle="Standard-svar agent kan sette inn med ett klikk, og frist-konfig per kategori."
      nav={matrixcoreNav("innboks-makroer")}
      accent={accent}
      activeHub="matrixcore"
    >
      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Makroer (svar-templater)"
          subtitle={"Brukes i kundeservice-innboksen. Mest brukte kommer øverst."}
          className="col-span-7"
          action={<button onClick={() => setDraft(EMPTY_MACRO)} className="text-sm bg-slate-900 text-white px-3 py-1 rounded hover:bg-slate-700" data-testid="btn-ny-makro">+ Ny makro</button>}
        >
          {macrosQ.isLoading && <div className="text-sm text-slate-500">Laster …</div>}
          {!macrosQ.isLoading && macros.length === 0 && <div className="text-sm text-slate-500" data-testid="text-empty-macros">{"Ingen makroer ennå."}</div>}
          <div className="space-y-2">
            {macros.map((m) => (
              <div key={m.id} className="border border-slate-200 rounded-md px-3 py-2" data-testid={`row-macro-${m.id}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{m.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {m.category ?? "uten kategori"} · brukt {m.usageCount} ganger {m.shortcut && <span className="ml-1 font-mono">{m.shortcut}</span>}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setDraft({ id: m.id, title: m.title, category: m.category ?? "", body: m.body, shortcut: m.shortcut ?? "", isActive: m.isActive })} className="text-[12px] text-blue-600 hover:underline" data-testid={`btn-edit-macro-${m.id}`}>Endre</button>
                    <button onClick={() => { if (confirm(`Slette "${m.title}"?`)) macroDelete.mutate(m.id); }} className="text-[12px] text-rose-600 hover:underline" data-testid={`btn-delete-macro-${m.id}`}>{"Slett"}</button>
                  </div>
                </div>
                <pre className="mt-2 text-[11px] text-slate-600 bg-slate-50 border border-slate-100 rounded px-2 py-1 whitespace-pre-wrap line-clamp-3">{m.body}</pre>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title="SLA-konfig per kategori"
          subtitle={"Første-respons og full løsning, i minutter. Brudd kan eskalere via varslings-tjenesten."}
          className="col-span-5"
          action={<button onClick={() => setSlaDraft({ category: "", firstResponseMinutes: 60, resolutionMinutes: 1440, escalateOnBreach: true })} className="text-sm bg-slate-900 text-white px-3 py-1 rounded hover:bg-slate-700" data-testid="btn-ny-sla">+ Ny SLA</button>}
        >
          {slasQ.isLoading && <div className="text-sm text-slate-500">Laster …</div>}
          {!slasQ.isLoading && slas.length === 0 && <div className="text-sm text-slate-500" data-testid="text-empty-sla">Ingen SLA-konfig.</div>}
          <table className="w-full text-sm">
            <thead className="text-[11px] tracking-wider text-slate-500 uppercase">
              <tr className="border-b border-slate-200">
                <th className="text-left py-2">Kategori</th>
                <th className="text-right py-2">Respons</th>
                <th className="text-right py-2">{"Løsning"}</th>
                <th className="text-right py-2"></th>
              </tr>
            </thead>
            <tbody>
              {slas.map((s) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0" data-testid={`row-sla-${s.id}`}>
                  <td className="py-2">{s.category}{s.escalateOnBreach && <span className="ml-1 text-[10px] text-amber-700">↑</span>}</td>
                  <td className="py-2 text-right tabular-nums">{s.firstResponseMinutes} min</td>
                  <td className="py-2 text-right tabular-nums">{s.resolutionMinutes} min</td>
                  <td className="py-2 text-right">
                    <button onClick={() => setSlaDraft({ category: s.category, firstResponseMinutes: s.firstResponseMinutes, resolutionMinutes: s.resolutionMinutes, escalateOnBreach: s.escalateOnBreach })} className="text-[11px] text-blue-600 hover:underline mr-2" data-testid={`btn-edit-sla-${s.id}`}>Endre</button>
                    <button onClick={() => { if (confirm(`Slette SLA for ${s.category}?`)) slaDelete.mutate(s.id); }} className="text-[11px] text-rose-600 hover:underline" data-testid={`btn-delete-sla-${s.id}`}>{"Slett"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="mt-5 grid grid-cols-12 gap-4">
        <Card title="CSAT siste 30 dager" subtitle={"Kundetilfredshet samlet på tvers av alle tickets med svar."} className="col-span-7">
          <CsatStats />
        </Card>
        <Card title="Agent-aktivitet siste 30 dager" subtitle={"Send, AI-utkast og KB-bruk per agent. Topp 10."} className="col-span-5">
          <AgentLeaderboard />
        </Card>
      </div>

      {draft && <MacroModal draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onSave={() => macroSave.mutate(draft)} isSaving={macroSave.isPending} />}
      {slaDraft && <SlaModal draft={slaDraft} onChange={setSlaDraft} onClose={() => setSlaDraft(null)} onSave={() => slaSave.mutate(slaDraft)} isSaving={slaSave.isPending} />}
    </NerveShell>
  );
}

interface CsatRow { id: string; ticketRef: string; score: number; comment: string | null; submittedAt: string; category: string | null; channel: string | null }
interface CsatStats { total: number; average: number; distribution: Record<number, number> }

function CsatStats() {
  const q = useQuery({
    queryKey: ["/api/admin/csat"],
    queryFn: () => fetchJson<{ rows: CsatRow[]; stats: CsatStats }>("/api/admin/csat?days=30"),
  });
  if (q.isLoading) return <div className="text-sm text-slate-500">Laster …</div>;
  const data = q.data;
  if (!data || data.stats.total === 0) return <div className="text-sm text-slate-500" data-testid="text-csat-empty">Ingen CSAT-svar siste 30 dager.</div>;
  return (
    <div className="grid grid-cols-12 gap-4">
      <div className="col-span-3">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">Snitt</div>
        <div className="text-3xl font-semibold tabular-nums" data-testid="kpi-csat-avg">{data.stats.average.toFixed(2)}</div>
        <div className="text-[12px] text-slate-500 mt-1">av 5 — {data.stats.total} svar</div>
      </div>
      <div className="col-span-9">
        <div className="space-y-1">
          {[5, 4, 3, 2, 1].map((s) => {
            const n = data.stats.distribution[s] ?? 0;
            const pct = data.stats.total > 0 ? (n / data.stats.total) * 100 : 0;
            return (
              <div key={s} className="flex items-center gap-2 text-[12px]" data-testid={`csat-bar-${s}`}>
                <div className="w-6 text-right">{s}★</div>
                <div className="flex-1 bg-slate-100 rounded h-2 overflow-hidden">
                  <div className={`h-2 ${s >= 4 ? "bg-emerald-500" : s === 3 ? "bg-amber-500" : "bg-rose-500"}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="w-12 text-right tabular-nums">{n}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function AgentLeaderboard() {
  const q = useSupportAgentStats(30);
  if (q.isLoading) return <div className="text-sm text-slate-500" data-testid="state-leaderboard-loading">Laster …</div>;
  if (q.isError) return <div className="text-sm text-rose-600" data-testid="state-leaderboard-error">Feil: {(q.error as Error).message}</div>;
  const agents = (q.data?.agents ?? []).slice(0, 10);
  if (agents.length === 0) return <div className="text-sm text-slate-500" data-testid="state-leaderboard-empty">Ingen agent-aktivitet siste 30 dager.</div>;
  const maxSends = Math.max(...agents.map((a) => a.sends), 1);
  return (
    <table className="w-full text-sm" data-testid="table-agent-leaderboard">
      <thead className="text-[11px] tracking-wider text-slate-500 uppercase">
        <tr className="border-b border-slate-200">
          <th className="text-left py-2">Agent</th>
          <th className="text-right py-2">Send</th>
          <th className="text-right py-2">AI</th>
          <th className="text-right py-2">KB</th>
          <th className="text-right py-2">Makro</th>
          <th className="text-right py-2">CSAT</th>
          <th className="text-right py-2">Trend 30d</th>
        </tr>
      </thead>
      <tbody>
        {agents.map((a) => {
          const pct = (a.sends / maxSends) * 100;
          const csatColor = a.csatAverage == null
            ? "text-slate-400"
            : a.csatAverage >= 4 ? "text-emerald-700"
            : a.csatAverage >= 3 ? "text-amber-600"
            : "text-rose-600";
          return (
            <tr key={a.agentId} className="border-b border-slate-100 last:border-0" data-testid={`row-agent-${a.agentId}`}>
              <td className="py-2 truncate max-w-[140px]">
                <div className="font-mono text-[12px] text-slate-700 truncate" title={a.agentId}>{a.agentId}</div>
                <div className="h-1 mt-1 bg-slate-100 rounded overflow-hidden">
                  <div className="h-1 bg-amber-500" style={{ width: `${pct}%` }} />
                </div>
              </td>
              <td className="py-2 text-right tabular-nums" data-testid={`agent-sends-${a.agentId}`}>{a.sends}</td>
              <td className="py-2 text-right tabular-nums text-blue-700">{a.aiDraftUsed}</td>
              <td className="py-2 text-right tabular-nums text-emerald-700">{a.kbInserted}</td>
              <td className="py-2 text-right tabular-nums text-slate-600">{a.macroUsed}</td>
              <td className={`py-2 text-right tabular-nums ${csatColor}`} data-testid={`agent-csat-${a.agentId}`}>
                {a.csatAverage == null
                  ? <span className="text-slate-300">—</span>
                  : <>{a.csatAverage.toFixed(2)}<span className="text-slate-400 text-[11px] ml-1">({a.csatCount})</span></>}
              </td>
              <td className="py-2 text-right" data-testid={`agent-csat-trend-${a.agentId}`}>
                <CsatSparkline values={a.csatTrend} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Task #1923 — Liten inline SVG-sparkline. Skala 1..5 (CSAT).
// Tegner en polyline med markører for dager som har svar; dager uten svar
// (null) bryter linjen så vi ikke interpolerer over hull.
function CsatSparkline({ values }: { values: Array<number | null> }) {
  const w = 70;
  const h = 22;
  const pad = 2;
  const n = values.length;
  if (n === 0) return <span className="text-slate-300 text-[11px]">—</span>;
  const hasAny = values.some((v) => v != null);
  if (!hasAny) return <span className="text-slate-300 text-[11px]">—</span>;
  const yFor = (v: number) => {
    const clamped = Math.max(1, Math.min(5, v));
    return h - pad - ((clamped - 1) / 4) * (h - pad * 2);
  };
  const xFor = (i: number) => (n === 1 ? w / 2 : pad + (i / (n - 1)) * (w - pad * 2));
  // Bygg segmenter brutt på null.
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let current: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    const v = values[i];
    if (v == null) {
      if (current.length > 0) { segments.push(current); current = []; }
    } else {
      current.push({ x: xFor(i), y: yFor(v) });
    }
  }
  if (current.length > 0) segments.push(current);
  return (
    <svg width={w} height={h} className="inline-block align-middle" role="img" aria-label="CSAT-trend siste 30 dager">
      <line x1={pad} y1={yFor(3)} x2={w - pad} y2={yFor(3)} stroke="#e2e8f0" strokeWidth={1} strokeDasharray="2 2" />
      {segments.map((seg, idx) => (
        <polyline
          key={idx}
          fill="none"
          stroke="#0ea5e9"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={seg.map((p) => `${p.x},${p.y}`).join(" ")}
        />
      ))}
      {segments.flat().map((p, idx) => (
        <circle key={idx} cx={p.x} cy={p.y} r={1.4} fill="#0284c7" />
      ))}
    </svg>
  );
}

function MacroModal({ draft, onChange, onClose, onSave, isSaving }: { draft: MacroDraft; onChange: (d: MacroDraft) => void; onClose: () => void; onSave: () => void; isSaving: boolean }) {
  return (
    <Modal title={draft.id ? "Endre makro" : "Ny makro"} onClose={onClose} testId="modal-macro" wide>
      <Field label="Tittel"><input value={draft.title} onChange={(e) => onChange({ ...draft, title: e.target.value })} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-macro-title" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kategori"><input value={draft.category} onChange={(e) => onChange({ ...draft, category: e.target.value })} placeholder="ordre, retur, …" className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-macro-cat" /></Field>
        <Field label="Hurtigtast"><input value={draft.shortcut} onChange={(e) => onChange({ ...draft, shortcut: e.target.value })} placeholder=":refund" className="w-full text-sm border border-slate-200 rounded px-3 py-2 font-mono" data-testid="input-macro-shortcut" /></Field>
      </div>
      <Field label="Tekst"><textarea rows={6} value={draft.body} onChange={(e) => onChange({ ...draft, body: e.target.value })} className="w-full text-sm border border-slate-200 rounded px-3 py-2 font-mono" data-testid="input-macro-body" /></Field>
      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={draft.isActive} onChange={(e) => onChange({ ...draft, isActive: e.target.checked })} data-testid="check-macro-active" /> Aktiv</label>
      <ModalFooter onClose={onClose} onSave={onSave} isSaving={isSaving} disabled={!draft.title || !draft.body} />
    </Modal>
  );
}

function SlaModal({ draft, onChange, onClose, onSave, isSaving }: { draft: { category: string; firstResponseMinutes: number; resolutionMinutes: number; escalateOnBreach: boolean }; onChange: (d: { category: string; firstResponseMinutes: number; resolutionMinutes: number; escalateOnBreach: boolean }) => void; onClose: () => void; onSave: () => void; isSaving: boolean }) {
  return (
    <Modal title="SLA-konfig" onClose={onClose} testId="modal-sla">
      <Field label="Kategori"><input value={draft.category} onChange={(e) => onChange({ ...draft, category: e.target.value })} placeholder="ordre, retur, frakt, …" className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-sla-cat" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={"Første-respons (min)"}><input type="number" value={draft.firstResponseMinutes} onChange={(e) => onChange({ ...draft, firstResponseMinutes: parseInt(e.target.value, 10) || 0 })} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-sla-resp" /></Field>
        <Field label={"Full løsning (min)"}><input type="number" value={draft.resolutionMinutes} onChange={(e) => onChange({ ...draft, resolutionMinutes: parseInt(e.target.value, 10) || 0 })} className="w-full text-sm border border-slate-200 rounded px-3 py-2" data-testid="input-sla-res" /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={draft.escalateOnBreach} onChange={(e) => onChange({ ...draft, escalateOnBreach: e.target.checked })} data-testid="check-sla-escalate" /> Eskaler ved brudd</label>
      <ModalFooter onClose={onClose} onSave={onSave} isSaving={isSaving} disabled={!draft.category} />
    </Modal>
  );
}

function Modal({ title, onClose, testId, wide, children }: { title: string; onClose: () => void; testId: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-6" data-testid={testId}>
      <div className={`bg-white rounded-lg shadow-2xl w-full ${wide ? "max-w-2xl" : "max-w-lg"} border border-slate-200`}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200">
          <div className="text-base font-semibold text-slate-900">{title}</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-lukk-modal">Lukk</button>
        </div>
        <div className="p-5 space-y-3">{children}</div>
      </div>
    </div>
  );
}

function ModalFooter({ onClose, onSave, isSaving, disabled }: { onClose: () => void; onSave: () => void; isSaving: boolean; disabled: boolean }) {
  return (
    <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 -mx-5 px-5">
      <button onClick={onClose} className="text-sm text-slate-600 px-3 py-1.5 rounded hover:bg-slate-100" data-testid="btn-cancel">{"Avbryt"}</button>
      <button onClick={onSave} disabled={disabled || isSaving} className="text-sm bg-amber-600 text-white px-3 py-1.5 rounded hover:bg-amber-700 disabled:opacity-50" data-testid="btn-save">{isSaving ? "Lagrer …" : "Lagre"}</button>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (<div><label className="text-[11px] tracking-wider text-slate-500 uppercase">{label}</label><div className="mt-1">{children}</div></div>);
}
