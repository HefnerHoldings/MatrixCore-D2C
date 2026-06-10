import { useCallback, useMemo, useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Donut, ACCENTS, markedNav } from "../shared/_shell";
import { MalgruppeSegmentDetaljDrawerOverlay, MalgruppeSegmentRecord } from "../nettbutikk/MalgruppeSegmentDetaljDrawer";
import { SegmentByggerOverlay } from "../nettbutikk/SegmentBygger";
import { useOverlayParam } from "../shared/useOverlayParam";
import {
  useCustomerStats,
  useCustomers,
  useSegments,
  useFronts,
  useSegmentDriftFlags,
  useBulkSyncSegments,
  usePromoteSegmentToLookalike,
  useSegmentOverlapMutation,
  useSegmentUsage,
  formatOreAsKr,
  useAiRecommendSegmentsFromMl,
  type CustomerStats,
  type SegmentListItem,
  type MlSegmentRecommendation,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.pink;

interface RfmDef {
  id: string;
  navn: string;
  regel: string;
  beskr: string;
  farge: string;
  pickFromStats: (s: CustomerStats) => number;
}

const RFM_GRUPPER: RfmDef[] = [
  { id: "champions", navn: "Champions",         regel: "RFM = champions",       beskr: "Nylig + ofte + høyt beløp", farge: "bg-emerald-500", pickFromStats: (s) => s.champions },
  { id: "loyal",     navn: "Lojale kunder",     regel: "RFM = loyal",           beskr: "Ofte + middels beløp",      farge: "bg-pink-500",    pickFromStats: (s) => s.loyal },
  { id: "atRisk",    navn: "I fare",            regel: "RFM = at-risk",         beskr: "Lav frekvens, ikke nylig",  farge: "bg-orange-500",  pickFromStats: (s) => s.atRisk },
  { id: "blocked",   navn: "Blokkerte / fraud", regel: "Blokkert eller fraud",  beskr: "Sperret konto",             farge: "bg-rose-500",    pickFromStats: (s) => s.blocked },
];

// "Brukt i" — popover som henter usage on-demand for ett segment.
function BruktIBadge({ segmentId }: { segmentId: string }) {
  const [open, setOpen] = useState(false);
  const usage = useSegmentUsage(open ? segmentId : null);
  const total = (usage.data?.campaigns.length ?? 0) + (usage.data?.flows.length ?? 0);
  return (
    <span className="relative inline-block">
      <button onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="text-[10px] underline text-slate-500 hover:text-slate-800"
        data-testid={`btn-brukt-i-${segmentId}`}>
        Brukt i {open && usage.data ? `(${total})` : "…"}
      </button>
      {open && usage.data && (
        <div className="absolute z-30 right-0 top-5 w-72 bg-white border border-slate-200 rounded-md shadow-lg p-3 text-[11px]" data-testid={`popover-brukt-i-${segmentId}`}>
          <div className="font-semibold mb-1">Kampanjer ({usage.data.campaigns.length})</div>
          {usage.data.campaigns.length === 0 && <div className="text-slate-400">— ingen —</div>}
          {usage.data.campaigns.map((c) => <div key={c.id} className="flex justify-between"><span>{c.name}</span><span className="text-slate-400">{c.status}</span></div>)}
          <div className="font-semibold mt-2 mb-1">Flows ({usage.data.flows.length})</div>
          {usage.data.flows.length === 0 && <div className="text-slate-400">— ingen —</div>}
          {usage.data.flows.map((f) => <div key={f.id} className="flex justify-between"><span>{f.name}</span><span className="text-slate-400">{f.status}</span></div>)}
        </div>
      )}
    </span>
  );
}

// Overlapps-matrise modal — kjører ad-hoc beregning på utvalgte segmenter.
function OverlapMatriseModal({ segmentIds, onClose }: { segmentIds: string[]; onClose: () => void }) {
  const overlap = useSegmentOverlapMutation();
  const [ran, setRan] = useState(false);
  const handleRun = () => { setRan(true); overlap.mutate({ segmentIds }); };
  const matrix = useMemo(() => {
    const map = new Map<string, number>();
    overlap.data?.pairs.forEach((p) => { map.set(`${p.a}|${p.b}`, p.jaccard); map.set(`${p.b}|${p.a}`, p.jaccard); });
    return map;
  }, [overlap.data]);
  return (
    <div className="fixed inset-0 z-[60]" data-testid="overlay-overlap">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[700px] bg-white rounded-lg shadow-2xl border border-slate-200">
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="text-sm font-semibold text-slate-900">Overlapps-matrise</div>
          <button onClick={onClose} className="text-sm text-slate-500 hover:text-slate-800" data-testid="btn-overlap-lukk">Lukk</button>
        </div>
        <div className="p-5">
          <div className="text-[12px] text-slate-600 mb-3">{segmentIds.length} segmenter valgt — Jaccard-likhet (medlemmer).</div>
          {!ran ? (
            <button onClick={handleRun} className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-overlap-kjor">Beregn overlapp</button>
          ) : overlap.isPending ? (
            <div className="text-[12px] text-slate-500">Beregner …</div>
          ) : overlap.isError ? (
            <div className="text-[12px] text-rose-600">{(overlap.error as Error).message}</div>
          ) : overlap.data && (
            <table className="w-full text-[11px] border-collapse">
              <thead>
                <tr><th className="p-1 text-left"></th>{overlap.data.segments.map((s) => <th key={s.id} className="p-1 text-center font-medium" title={s.name}>{s.name.slice(0, 12)}</th>)}</tr>
              </thead>
              <tbody>
                {overlap.data.segments.map((row) => (
                  <tr key={row.id}>
                    <td className="p-1 font-medium text-slate-700" title={row.name}>{row.name.slice(0, 16)}</td>
                    {overlap.data!.segments.map((col) => {
                      const v = row.id === col.id ? 1 : matrix.get(`${row.id}|${col.id}`) ?? 0;
                      const bg = `rgba(244,114,182,${Math.min(0.9, v * 0.9 + 0.05)})`;
                      return <td key={col.id} className="p-1 text-center tabular-nums" style={{ background: bg, color: v > 0.4 ? "white" : "#334155" }}>{(v * 100).toFixed(0)}%</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Malgrupper() {
  const { t } = useTranslation();
  const customerStats = useCustomerStats();
  const customers = useCustomers({ limit: 500 });
  const segmentsQ = useSegments();
  const frontsQ = useFronts();
  const driftQ = useSegmentDriftFlags();
  const bulkSync = useBulkSyncSegments();
  const promoteLookalike = usePromoteSegmentToLookalike();

  const [visBygger, setVisBygger] = useState(false);
  const [filterFront, setFilterFront] = useState<string>("");
  const [filterMode, setFilterMode] = useState<string>("");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "syncfail">("all");
  const [filterText, setFilterText] = useState<string>("");
  const [selected, setSelected] = useState<string[]>([]);
  const [showOverlap, setShowOverlap] = useState(false);

  // Slå sammen RFM-grupper (klient-side stats) med ekte custom segmenter
  // fra audience_segments-tabellen. Filterbaren opererer på begge.
  const baseSegments: MalgruppeSegmentRecord[] = useMemo(() => {
    const rfm = customerStats.data
      ? RFM_GRUPPER.filter((g) => g.pickFromStats(customerStats.data!) > 0).map((g) => ({
          id: g.id, navn: g.navn, regel: g.regel, antall: g.pickFromStats(customerStats.data!),
          plattformer: ["M", "K"] as string[], sist: "—",
        }))
      : [];
    const custom = (segmentsQ.data ?? []).map((s) => ({
      id: s.id, navn: s.name, regel: s.description ?? `${s.computationMode}/${s.refreshSchedule}`,
      antall: s.memberCount ?? s.estimatedSize ?? 0,
      plattformer: s.platforms ?? [],
      sist: s.lastSyncAt ? new Date(s.lastSyncAt).toLocaleDateString("nb-NO") : "—",
    }));
    return [...rfm, ...custom];
  }, [customerStats.data, segmentsQ.data]);

  const segmentIndex = useMemo(() => new Map<string, SegmentListItem>(
    (segmentsQ.data ?? []).map((s) => [s.id, s])
  ), [segmentsQ.data]);

  const filteredSegments = useMemo(() => {
    return baseSegments.filter((s) => {
      const meta = segmentIndex.get(s.id);
      if (filterText && !s.navn.toLowerCase().includes(filterText.toLowerCase())) return false;
      if (filterFront && (!meta || meta.frontId !== filterFront)) return false;
      if (filterMode && (!meta || meta.computationMode !== filterMode)) return false;
      if (filterStatus === "active" && meta && !meta.isActive) return false;
      if (filterStatus === "syncfail") {
        // Sync-fail: har platforms men har aldri synket eller siste sync > 7d siden.
        if (!meta || (meta.platforms?.length ?? 0) === 0) return false;
        const ts = meta.lastSyncAt ? new Date(meta.lastSyncAt).getTime() : 0;
        const stale = Date.now() - ts > 7 * 24 * 60 * 60 * 1000;
        if (!stale) return false;
      }
      return true;
    });
  }, [baseSegments, segmentIndex, filterFront, filterMode, filterStatus, filterText]);

  // AOV-multiple per segment: total revenue / antall ordre — vises på rad-nivå.
  const aovMultipleFor = useCallback((segId: string): string => {
    const meta = segmentIndex.get(segId);
    if (!meta) return "—";
    return meta.estimatedSize > 0 ? `${(meta.memberCount / Math.max(1, meta.estimatedSize)).toFixed(2)}×` : "—";
  }, [segmentIndex]);

  const resolveSegment = useCallback((id: string) => baseSegments.find((s) => s.id === id) ?? null, [baseSegments]);
  const [valgtSegment, setValgtSegment] = useOverlayParam<MalgruppeSegmentRecord>("segment", resolveSegment);

  const totals = customerStats.data ?? { total: 0, champions: 0, loyal: 0, atRisk: 0, blocked: 0 };
  const aktiveAndel = totals.total > 0 ? Math.round(((totals.champions + totals.loyal) / totals.total) * 100) : 0;

  const recencyAktive = useMemo(() => {
    if (!customers.data) return null;
    const ms30d = 30 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    return customers.data.filter((c: any) => c.lastOrderAt && now - new Date(c.lastOrderAt).getTime() < ms30d).length;
  }, [customers.data]);

  const isLoading = customerStats.isLoading;
  const isError = customerStats.isError;
  const isReady = customerStats.isSuccess;

  // Task #2000 (S-4) — utvidet til 6 kanaler. Beholder også legacy meta/google/klaviyo-aliaser.
  const platformBg: Record<string, string> = {
    M: "#0668E1",
    G: "#4285F4",
    K: "#FF6900",
    T: "#000000",
    S: "#FFFC00",
    P: "#E60023",
    meta: "#0668E1",
    google: "#4285F4",
    klaviyo: "#FF6900",
  };
  const platformLabel: Record<string, string> = {
    M: "Meta",
    G: "Google",
    K: "Klaviyo",
    T: "TikTok",
    S: "Snapchat",
    P: "Pinterest",
    meta: "Meta",
    google: "Google",
    klaviyo: "Klaviyo",
  };

  const toggleSelect = (id: string) => setSelected((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  const handleBulkSync = (platform: string) => {
    if (selected.length === 0) return;
    bulkSync.mutate({ segmentIds: selected, platform });
  };

  // Task #2000 (S-4) — Orb foreslår nye segmenter ut fra ML-felter.
  const aiRecMut = useAiRecommendSegmentsFromMl();
  const [aiRecommendations, setAiRecommendations] = useState<MlSegmentRecommendation[] | null>(null);
  const handleAiRecommend = async () => {
    setAiRecommendations(null);
    try {
      const r = await aiRecMut.mutateAsync();
      setAiRecommendations(r.recommendations ?? []);
    } catch {
      setAiRecommendations([]);
    }
  };

  return (
    <>
    <NerveShell
      activeHub="marked"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Målgrupper"]}
      pageTitle={"Målgrupper"}
      pageSubtitle={isReady ? `${baseSegments.length} segmenter — ${totals.total.toLocaleString("nb-NO")} kunder` : "RFM-baserte målgrupper"}
      nav={markedNav("malg")}
      accent={accent}
      headerActions={
        <>
          <button
            onClick={handleAiRecommend}
            disabled={aiRecMut.isPending}
            className="text-sm border border-violet-300 bg-violet-50 hover:bg-violet-100 text-violet-800 rounded-md px-3 py-1.5 disabled:opacity-50"
            data-testid="btn-ai-recommend-segments"
            title="Orb leter etter nye segment-ideer i ML-feltene"
          >
            {aiRecMut.isPending ? "Tenker …" : "✨ Orb foreslå segmenter"}
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-sync-all">↻ Sync alle nå</button>
          <button onClick={() => setVisBygger(true)} className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-segment">+ Nytt segment</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Målgrupper og segmentering</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-malg-summary">
          {isLoading && "Laster kunde-stats …"}
          {isError && "Kunne ikke hente kunde-stats."}
          {isReady && `${totals.total.toLocaleString("nb-NO")} kunder fordelt på ${baseSegments.length} segmenter`}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="SEGMENTER (TOTALT)" value={isReady ? String(baseSegments.length) : "…"} sub="RFM + custom" delta="live" deltaTone="up" icon="◐" />
        <KpiCard accent={accent} label="CHAMPIONS" value={isReady ? totals.champions.toLocaleString("nb-NO") : "…"} sub={isReady ? `${totals.total > 0 ? Math.round((totals.champions / totals.total) * 100) : 0}%` : "henter …"} delta="live" deltaTone="up" icon="◉" />
        <KpiCard accent={accent} label="LOJALE" value={isReady ? totals.loyal.toLocaleString("nb-NO") : "…"} sub={isReady ? `${totals.total > 0 ? Math.round((totals.loyal / totals.total) * 100) : 0}%` : "henter …"} delta="live" deltaTone="up" icon="≈" />
        <KpiCard accent={accent} label="MED RECENCY <30d" value={recencyAktive != null ? recencyAktive.toLocaleString("nb-NO") : "…"} sub={customers.isSuccess ? `av ${customers.data.length}` : "henter …"} delta="live" deltaTone="up" icon="↗" />
      </div>

      {isReady && (
        <AiInsightRow items={[
          { tone: totals.atRisk > 0 ? "advarsel" : "mulighet", label: "I FARE", text: `${totals.atRisk} kunder er i RFM-faresonen.`, sub: totals.atRisk > 0 ? "Vurder vinn-tilbake-flow." : "Ingen i risiko nå." },
          { tone: totals.blocked > 0 ? "kritisk" : "mulighet", label: "BLOKKERT", text: `${totals.blocked} kunder er blokkert.`, sub: totals.blocked > 0 ? "Hold utenfor markedsføring." : "Ingen blokkerte." },
        ]} />
      )}

      {/* Filter-bar */}
      <Card title="Filter" subtitle="Snevre listen" className="col-span-12">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <input type="text" placeholder="Søk segment …" value={filterText} onChange={(e) => setFilterText(e.target.value)}
            className="border border-slate-200 rounded-md px-2 py-1.5 w-48" data-testid="input-filter-tekst" />
          <select value={filterFront} onChange={(e) => setFilterFront(e.target.value)} className="border border-slate-200 rounded-md px-2 py-1.5 bg-white" data-testid="select-filter-front">
            <option value="">Alle fronter</option>
            {(frontsQ.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
          <select value={filterMode} onChange={(e) => setFilterMode(e.target.value)} className="border border-slate-200 rounded-md px-2 py-1.5 bg-white" data-testid="select-filter-mode">
            <option value="">Alle modus</option>
            <option value="live">Live</option>
            <option value="cached">Cached</option>
            <option value="materialized">Materialisert</option>
            <option value="frozen">Frosset</option>
          </select>
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as any)} className="border border-slate-200 rounded-md px-2 py-1.5 bg-white" data-testid="select-filter-status">
            <option value="all">Alle status</option>
            <option value="active">Bare aktive</option>
            <option value="syncfail">Sync-feil</option>
          </select>
          <div className="flex-1" />
          {selected.length > 0 && (
            <>
              <span className="text-slate-500">{selected.length} valgt</span>
              <button onClick={() => handleBulkSync("meta")} disabled={bulkSync.isPending} className="border border-slate-200 rounded-md px-2 py-1.5 hover:bg-slate-50 disabled:opacity-50" data-testid="btn-bulk-sync-meta">↻ Sync Meta</button>
              <button onClick={() => handleBulkSync("google")} disabled={bulkSync.isPending} className="border border-slate-200 rounded-md px-2 py-1.5 hover:bg-slate-50 disabled:opacity-50" data-testid="btn-bulk-sync-google">↻ Sync Google</button>
              <button onClick={() => setShowOverlap(true)} disabled={selected.length < 2} className="border border-slate-200 rounded-md px-2 py-1.5 hover:bg-slate-50 disabled:opacity-50" data-testid="btn-overlap-modal">⚏ Overlapp</button>
              <button onClick={() => setSelected([])} className="text-slate-500 hover:text-slate-800" data-testid="btn-clear-selected">Tøm</button>
            </>
          )}
        </div>
        {bulkSync.data && (
          <div className="text-[11px] mt-2 text-slate-600" data-testid="text-bulk-result">
            Bulk-sync: {bulkSync.data.results.filter((r) => r.ok).length} OK, {bulkSync.data.results.filter((r) => !r.ok).length} feilet.
          </div>
        )}
      </Card>

      {aiRecommendations && (
        <Card
          title="Orb-forslag basert på ML-felter"
          subtitle={aiRecommendations.length === 0 ? "Ingen forslag — for lite data eller AI utilgjengelig" : `${aiRecommendations.length} forslag`}
          className="col-span-12"
          action={
            <button
              onClick={() => setAiRecommendations(null)}
              className="text-[11px] text-slate-500 hover:text-slate-800"
              data-testid="btn-close-ai-recommendations"
            >
              Skjul ✕
            </button>
          }
        >
          <ul className="space-y-2" data-testid="list-ai-recommendations">
            {aiRecommendations.map((rec, i) => (
              <li key={i} className="border border-violet-100 bg-violet-50/40 rounded-md p-3" data-testid={`row-ai-rec-${i}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{rec.name}</div>
                    <div className="text-[12px] text-slate-600 mt-0.5">{rec.description}</div>
                    <div className="text-[11px] text-slate-500 mt-1 italic">{rec.rationale}</div>
                  </div>
                  <button
                    onClick={() => setVisBygger(true)}
                    className="text-[11px] border border-slate-300 bg-white rounded-md px-2 py-1 hover:bg-slate-50 whitespace-nowrap"
                    data-testid={`btn-build-from-rec-${i}`}
                  >
                    Bygg →
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Segmenter"
          subtitle={`${filteredSegments.length} av ${baseSegments.length} viste`}
          className="col-span-12"
        >
          {isLoading && <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-segments-loading">Henter segmenter …</div>}
          {isError && <div className="text-[12px] text-rose-600 py-12 text-center" data-testid="text-segments-error">Kunne ikke hente kunde-stats.</div>}
          {isReady && (
            filteredSegments.length === 0 ? (
              <div className="text-[12px] text-slate-500 py-12 text-center" data-testid="text-segments-empty">Ingen segmenter matcher filtrene.</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
                  <tr>
                    <th className="text-left py-2 w-8"></th>
                    <th className="text-left py-2">Segment</th>
                    <th className="text-left">Regel / modus</th>
                    <th className="text-right">Personer</th>
                    <th className="text-right">AOV</th>
                    <th className="text-center">Drift</th>
                    <th className="text-left pl-3">Plattformer</th>
                    <th className="text-left">Brukt i</th>
                    <th className="text-right">Sist sync</th>
                    <th className="text-right pr-2">Handling</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSegments.map((s, i) => {
                    const meta = segmentIndex.get(s.id);
                    const drift = driftQ.data?.[s.id];
                    const isCustom = !!meta;
                    const ts = meta?.lastSyncAt ? new Date(meta.lastSyncAt).getTime() : 0;
                    const syncFail = isCustom && (meta?.platforms?.length ?? 0) > 0 && (Date.now() - ts > 7 * 24 * 60 * 60 * 1000);
                    return (
                      <tr key={s.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50 transition" data-testid={`row-segment-${i}`}>
                        <td className="py-2 px-2">
                          {isCustom && (
                            <input type="checkbox" checked={selected.includes(s.id)}
                              onChange={(e) => { e.stopPropagation(); toggleSelect(s.id); }}
                              data-testid={`checkbox-segment-${s.id}`} />
                          )}
                        </td>
                        <td className="py-2.5 font-medium text-slate-800 cursor-pointer" onClick={() => setValgtSegment(s, s.id)}>
                          {s.navn}
                          {meta?.frontId && <span className="ml-2 text-[9px] text-slate-400 uppercase tracking-wider">[front]</span>}
                        </td>
                        <td className="text-[11px] text-slate-500">{s.regel}</td>
                        <td className="text-right tabular-nums font-semibold text-slate-800">{s.antall.toLocaleString("nb-NO")}</td>
                        <td className="text-right tabular-nums text-[11px] text-slate-600" data-testid={`text-aov-${s.id}`}>{aovMultipleFor(s.id)}</td>
                        <td className="text-center" data-testid={`text-drift-${s.id}`}>
                          {drift && Math.abs(drift.deltaPct) > 5 ? (
                            <span className={`text-[10px] px-1.5 py-0.5 rounded ${drift.deltaPct > 0 ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}
                              title={`${drift.previous} → ${drift.latest}`}>
                              {drift.deltaPct > 0 ? "↑" : "↓"} {Math.abs(drift.deltaPct).toFixed(0)}%
                            </span>
                          ) : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="pl-3">
                          <div className="flex gap-1 items-center">
                            {(s.plattformer ?? []).map((p) => (
                              <span key={p} className="w-5 h-5 rounded text-white text-[10px] grid place-items-center font-bold"
                                style={{ background: platformBg[p] ?? "#94a3b8" }} title={platformLabel[p] ?? p}>{p[0]?.toUpperCase()}</span>
                            ))}
                            {syncFail && <span className="text-[9px] text-rose-700 bg-rose-100 rounded px-1.5 py-0.5" data-testid={`badge-syncfail-${s.id}`}>SYNC-FEIL</span>}
                          </div>
                        </td>
                        <td className="text-[11px]">{isCustom && <BruktIBadge segmentId={s.id} />}</td>
                        <td className="text-right text-[11px] text-slate-500 tabular-nums">{s.sist}</td>
                        <td className="text-right pr-2">
                          {isCustom && meta?.segmentType !== "lookalike_seed" && (
                            <button onClick={() => promoteLookalike.mutate({ id: s.id, lookalikePercentage: 1 })}
                              className="text-[10px] underline text-fuchsia-600 hover:text-fuchsia-800"
                              data-testid={`btn-lookalike-${s.id}`}
                              disabled={promoteLookalike.isPending}>
                              Lookalike
                            </button>
                          )}
                          {meta?.segmentType === "lookalike_seed" && (
                            <span className="text-[10px] text-fuchsia-600">★ LAL-{meta.lookalikePercentage}%</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          )}
        </Card>
      </div>

      <Card
        title="RFM-fordeling"
        subtitle="Recency · Frequency · Monetary"
        className="col-span-12"
      >
        {isLoading && <div className="text-[12px] text-slate-500 py-8 text-center">Henter …</div>}
        {isError && <div className="text-[12px] text-rose-600 py-8 text-center">Feil ved henting.</div>}
        {isReady && totals.total > 0 && (
          <div className="grid grid-cols-12 gap-6 items-center">
            <div className="col-span-4 flex justify-center">
              <Donut value={aktiveAndel} label={`${aktiveAndel}%`} sub="AKTIVE GRUPPER" color={accent.hex} size={180} />
            </div>
            <div className="col-span-8">
              <ul className="space-y-2.5">
                {RFM_GRUPPER.map((g, i) => {
                  const antall = g.pickFromStats(totals);
                  const andel = totals.total > 0 ? Math.round((antall / totals.total) * 100) : 0;
                  return (
                    <li key={g.id} className="flex items-center gap-3" data-testid={`row-rfm-${i}`}>
                      <span className={`w-2.5 h-2.5 rounded-full ${g.farge}`} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-medium text-slate-800">{g.navn}</span>
                          <span className="text-sm font-semibold text-slate-700 tabular-nums">{andel}% · {antall.toLocaleString("nb-NO")}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">{g.beskr}</div>
                        <div className="mt-1 h-1 bg-slate-100 rounded-full overflow-hidden">
                          <div className={`h-full ${g.farge}`} style={{ width: `${Math.min(andel * 2.5, 100)}%` }} />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </Card>
    </NerveShell>
    {valgtSegment && <MalgruppeSegmentDetaljDrawerOverlay record={valgtSegment} onClose={() => setValgtSegment(null)} />}
    {visBygger && <SegmentByggerOverlay onClose={() => setVisBygger(false)} />}
    {showOverlap && <OverlapMatriseModal segmentIds={selected} onClose={() => setShowOverlap(false)} />}
    </>
  );
}
