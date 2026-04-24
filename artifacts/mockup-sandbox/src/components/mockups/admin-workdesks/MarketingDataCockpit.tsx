import {
  Megaphone, Filter, Search, Plus, Download, Settings2,
  ArrowUpDown, ChevronDown, MoreHorizontal, ChevronRight,
  TrendingUp, TrendingDown, AlertTriangle, CheckCircle2,
  Bot, Sparkles, Eye, Pause, Play, X, Save,
} from "lucide-react";

const GOLD = "#D4AF37";
const ACCENT = "#dc2626";

type Row = {
  id: string;
  selected?: boolean;
  status: "live" | "paused" | "draft" | "ended";
  name: string;
  channel: string;
  channelColor: string;
  owner: string;
  start: string;
  end: string;
  budget: number;
  spent: number;
  impr: number;
  clicks: number;
  ctr: number;
  conv: number;
  cpa: number;
  revenue: number;
  roas: number;
  trend: number[];
  flag?: "alert" | "warn" | "good";
};

const ROWS: Row[] = [
  { id: "1", status: "live", name: "Sommer-2026 · Variant A", channel: "Meta", channelColor: "#3b82f6", owner: "MK", start: "20.04", end: "01.05", budget: 25000, spent: 12400, impr: 142000, clicks: 2556, ctr: 1.8, conv: 32, cpa: 388, revenue: 52080, roas: 4.2, trend: [3,4,5,5,6,7,8,8,9,10], flag: "good" },
  { id: "2", status: "live", name: "Sommer-2026 · Variant B", channel: "Meta", channelColor: "#3b82f6", owner: "MK", start: "20.04", end: "27.04", budget: 22500, spent: 18900, impr: 198000, clicks: 1188, ctr: 0.6, conv: 15, cpa: 1260, revenue: 17010, roas: 0.9, trend: [6,5,5,4,3,3,3,2,2,1], flag: "alert", selected: true },
  { id: "3", status: "live", name: "Påske-retargeting", channel: "Google", channelColor: "#10b981", owner: "AS", start: "10.04", end: "30.04", budget: 15000, spent: 6200, impr: 84000, clicks: 2016, ctr: 2.4, conv: 41, cpa: 151, revenue: 19220, roas: 3.1, trend: [2,3,3,4,4,5,5,5,6,6], flag: "good" },
  { id: "4", status: "live", name: "TikTok-test ungdom", channel: "TikTok", channelColor: "#000", owner: "MK", start: "22.04", end: "15.05", budget: 15000, spent: 2100, impr: 48000, clicks: 384, ctr: 0.8, conv: 4, cpa: 525, revenue: 2940, roas: 1.4, trend: [3,3,2,3,2,2,3,2,2,2], flag: "warn" },
  { id: "5", status: "live", name: "E-post — premium-segment", channel: "E-post", channelColor: "#a855f7", owner: "AS", start: "23.04", end: "23.04", budget: 800, spent: 800, impr: 4200, clicks: 521, ctr: 12.4, conv: 28, cpa: 29, revenue: 16240, roas: 20.3, trend: [12,14,18,16,15,12,10,8,6,5], flag: "good" },
  { id: "6", status: "live", name: "Google Display — generisk", channel: "Google", channelColor: "#10b981", owner: "AS", start: "15.04", end: "29.04", budget: 12000, spent: 8400, impr: 312000, clicks: 3744, ctr: 1.2, conv: 18, cpa: 467, revenue: 15120, roas: 1.8, trend: [5,4,4,4,3,3,3,3,2,3], flag: "warn" },
  { id: "7", status: "paused", name: "Vinter-utsalg langhale", channel: "Meta", channelColor: "#3b82f6", owner: "MK", start: "12.04", end: "—", budget: 8000, spent: 7200, impr: 92000, clicks: 644, ctr: 0.7, conv: 9, cpa: 800, revenue: 4860, roas: 0.7, trend: [4,3,3,2,2,1,1,0,0,0] },
  { id: "8", status: "draft", name: "Black Week-teaser", channel: "Meta", channelColor: "#3b82f6", owner: "MK", start: "—", end: "—", budget: 60000, spent: 0, impr: 0, clicks: 0, ctr: 0, conv: 0, cpa: 0, revenue: 0, roas: 0, trend: [] },
  { id: "9", status: "draft", name: "Black Friday-newsletter", channel: "E-post", channelColor: "#a855f7", owner: "AS", start: "—", end: "—", budget: 1200, spent: 0, impr: 0, clicks: 0, ctr: 0, conv: 0, cpa: 0, revenue: 0, roas: 0, trend: [] },
  { id: "10", status: "ended", name: "Påske-hovedkampanje", channel: "Multi", channelColor: "#1c1917", owner: "AS", start: "01.04", end: "10.04", budget: 80000, spent: 79400, impr: 1240000, clicks: 18600, ctr: 1.5, conv: 412, cpa: 193, revenue: 349360, roas: 4.4, trend: [2,3,5,7,8,9,8,7,6,4], flag: "good" },
  { id: "11", status: "ended", name: "Valentines-test", channel: "E-post", channelColor: "#a855f7", owner: "AS", start: "10.02", end: "14.02", budget: 600, spent: 600, impr: 3200, clicks: 262, ctr: 8.2, conv: 4, cpa: 150, revenue: 720, roas: 1.2, trend: [3,5,8,6,3], flag: "warn" },
];

function MicroLine({ values, color }: { values: number[]; color: string }) {
  if (values.length === 0) return <span className="text-[10px] text-stone-300">—</span>;
  const max = Math.max(...values, 1);
  const w = 60, h = 18;
  const xStep = w / (values.length - 1 || 1);
  const path = values.map((v, i) => `${i === 0 ? "M" : "L"} ${i * xStep} ${h - (v / max) * h}`).join(" ");
  return (
    <svg width={w} height={h} className="inline-block">
      <path d={path} fill="none" stroke={color} strokeWidth={1.5} />
    </svg>
  );
}

function fmt(n: number) {
  return n.toLocaleString("nb-NO");
}

export function MarketingDataCockpit() {
  const selected = ROWS.find(r => r.selected) || ROWS[0];
  return (
    <div className="min-h-screen bg-stone-100" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* HEADER */}
      <header className="bg-white border-b border-stone-200">
        <div className="px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 flex items-center justify-center" style={{ backgroundColor: ACCENT }}>
              <Megaphone className="w-3.5 h-3.5 text-white" strokeWidth={2} />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
                Variant C · Data Cockpit
              </div>
              <h1 className="text-sm font-semibold tracking-tight text-stone-900">Markedsføring — analyse-fokus</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-stone-100 px-2 py-1.5 w-72">
              <Search className="w-3 h-3 text-stone-500" />
              <input className="bg-transparent text-[11px] outline-none flex-1 placeholder-stone-500" placeholder="Søk · navn, kanal, eier, ID…" />
            </div>
            <button className="text-[11px] px-2.5 py-1.5 border border-stone-300 text-stone-700 hover:bg-stone-50 flex items-center gap-1">
              <Settings2 className="w-3 h-3" /> Kolonner (12 av 24)
            </button>
            <button className="text-[11px] px-2.5 py-1.5 border border-stone-300 text-stone-700 hover:bg-stone-50 flex items-center gap-1">
              <Download className="w-3 h-3" /> Eksport
            </button>
            <button className="text-[12px] px-3 py-1.5 bg-stone-900 text-white hover:bg-stone-800 flex items-center gap-1.5">
              <Plus className="w-3 h-3" /> Ny
            </button>
          </div>
        </div>

        {/* Filter row */}
        <div className="px-6 py-2 border-t border-stone-100 flex items-center gap-2 text-[11px]">
          <span className="text-stone-500 font-medium">Visning:</span>
          <button className="px-2 py-0.5 bg-stone-900 text-white">Alle aktive</button>
          <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">Mine</button>
          <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">Lav ROAS</button>
          <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">Q2 2026</button>
          <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">+ Lagre filter</button>
          <div className="w-px h-4 bg-stone-200 mx-2" />
          <span className="text-stone-500">Filtre:</span>
          <span className="px-2 py-0.5 bg-stone-100 text-stone-700">Kanal: alle <button className="ml-1 text-stone-400 hover:text-stone-700">×</button></span>
          <span className="px-2 py-0.5 bg-stone-100 text-stone-700">Status: live, paused <button className="ml-1 text-stone-400 hover:text-stone-700">×</button></span>
          <span className="px-2 py-0.5 bg-stone-100 text-stone-700">Spend &gt; 0 <button className="ml-1 text-stone-400 hover:text-stone-700">×</button></span>
          <span className="ml-auto text-stone-500">Viser <strong className="text-stone-900">{ROWS.length}</strong> av 47 kampanjer</span>
        </div>

        {/* Bulk actions */}
        <div className="px-6 py-2 bg-stone-900 text-stone-100 border-t border-stone-200 flex items-center gap-2 text-[11px]">
          <span><strong>1 valgt</strong> (Sommer-2026 · Variant B)</span>
          <div className="w-px h-4 bg-stone-700 mx-1" />
          <button className="px-2 py-0.5 hover:bg-stone-800 flex items-center gap-1"><Pause className="w-3 h-3" /> Pause</button>
          <button className="px-2 py-0.5 hover:bg-stone-800">Juster budsjett</button>
          <button className="px-2 py-0.5 hover:bg-stone-800">Dupliser</button>
          <button className="px-2 py-0.5 hover:bg-stone-800">Eksporter rad</button>
          <button className="px-2 py-0.5 hover:bg-stone-800 text-red-300">Avslutt</button>
          <button className="ml-auto text-stone-400 hover:text-stone-100"><X className="w-3 h-3" /></button>
        </div>
      </header>

      {/* MAIN — Table + detail panel */}
      <div className="grid grid-cols-12 gap-px bg-stone-200" style={{ minHeight: "calc(100vh - 156px)" }}>

        {/* TABLE */}
        <div className="col-span-8 bg-white overflow-x-auto">
          <table className="w-full text-[11px] tabular-nums">
            <thead className="bg-stone-50 sticky top-0 z-10">
              <tr className="border-b border-stone-200 text-[10px] uppercase tracking-wider text-stone-500 font-medium">
                <th className="text-center w-8 py-2"><input type="checkbox" className="accent-stone-900" /></th>
                <th className="text-left px-2 py-2"><button className="flex items-center gap-1 hover:text-stone-900">Status</button></th>
                <th className="text-left px-2 py-2"><button className="flex items-center gap-1 hover:text-stone-900">Navn <ArrowUpDown className="w-3 h-3" /></button></th>
                <th className="text-left px-2 py-2">Kanal</th>
                <th className="text-left px-2 py-2">Eier</th>
                <th className="text-right px-2 py-2"><button className="flex items-center gap-1 hover:text-stone-900 ml-auto">Budsjett <ArrowUpDown className="w-3 h-3" /></button></th>
                <th className="text-right px-2 py-2">Brukt</th>
                <th className="text-right px-2 py-2">Visn.</th>
                <th className="text-right px-2 py-2">CTR</th>
                <th className="text-right px-2 py-2">Konv.</th>
                <th className="text-right px-2 py-2">CPA</th>
                <th className="text-right px-2 py-2"><button className="flex items-center gap-1 hover:text-stone-900 ml-auto">ROAS <ChevronDown className="w-3 h-3" /></button></th>
                <th className="text-center px-2 py-2 w-20">Trend 10d</th>
                <th className="w-8"></th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => {
                const flagColor =
                  r.flag === "alert" ? "bg-red-50" :
                  r.flag === "warn"  ? "bg-amber-50/60" : "";
                const roasColor =
                  r.roas === 0      ? "text-stone-400" :
                  r.roas >= 3       ? "text-green-700 font-semibold" :
                  r.roas >= 1       ? "text-stone-900" : "text-red-700 font-semibold";
                const ctrColor = r.ctr === 0 ? "text-stone-400" : r.ctr < 1 ? "text-amber-700" : "text-stone-700";
                const statusBadge = {
                  live:   { bg: "bg-green-100",  fg: "text-green-800", dot: "bg-green-500" },
                  paused: { bg: "bg-stone-100",  fg: "text-stone-700", dot: "bg-stone-400" },
                  draft:  { bg: "bg-stone-100",  fg: "text-stone-700", dot: "bg-stone-300" },
                  ended:  { bg: "bg-stone-100",  fg: "text-stone-500", dot: "bg-stone-400" },
                }[r.status];
                const trendColor =
                  r.trend.length === 0 ? "#d6d3d1" :
                  r.trend[r.trend.length - 1] > r.trend[0] ? "#16a34a" :
                  r.trend[r.trend.length - 1] < r.trend[0] ? "#dc2626" : "#57534e";
                return (
                  <tr key={r.id} className={`border-b border-stone-100 hover:bg-stone-50 cursor-pointer ${r.selected ? "bg-amber-50/40 ring-1 ring-inset ring-amber-200" : flagColor}`}>
                    <td className="text-center"><input type="checkbox" defaultChecked={r.selected} className="accent-stone-900" /></td>
                    <td className="px-2 py-1.5">
                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 ${statusBadge.bg} ${statusBadge.fg} text-[10px] uppercase tracking-wider font-medium`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
                        {r.status}
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-stone-900 font-medium truncate max-w-[200px]">{r.name}</span>
                        {r.flag === "alert" && <AlertTriangle className="w-3 h-3 text-red-600 flex-shrink-0" />}
                        {r.flag === "warn" && <AlertTriangle className="w-3 h-3 text-amber-600 flex-shrink-0" />}
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-1.5 h-1.5" style={{ backgroundColor: r.channelColor }} />
                        <span className="text-stone-700">{r.channel}</span>
                      </span>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="w-4 h-4 bg-stone-700 text-white text-[9px] font-bold flex items-center justify-center inline-flex">{r.owner}</div>
                    </td>
                    <td className="text-right px-2 py-1.5 text-stone-700">{r.budget ? fmt(r.budget) : "—"}</td>
                    <td className="text-right px-2 py-1.5 text-stone-700">{r.spent ? fmt(r.spent) : "—"}</td>
                    <td className="text-right px-2 py-1.5 text-stone-500">{r.impr ? fmt(r.impr) : "—"}</td>
                    <td className={`text-right px-2 py-1.5 ${ctrColor}`}>{r.ctr ? `${r.ctr.toFixed(1)} %` : "—"}</td>
                    <td className="text-right px-2 py-1.5 text-stone-700">{r.conv || "—"}</td>
                    <td className="text-right px-2 py-1.5 text-stone-700">{r.cpa ? fmt(r.cpa) : "—"}</td>
                    <td className={`text-right px-2 py-1.5 ${roasColor}`}>{r.roas ? `${r.roas.toFixed(1)}×` : "—"}</td>
                    <td className="text-center px-2 py-1.5"><MicroLine values={r.trend} color={trendColor} /></td>
                    <td><button className="text-stone-400 hover:text-stone-900 px-1"><MoreHorizontal className="w-3 h-3" /></button></td>
                  </tr>
                );
              })}
            </tbody>
            {/* Aggregate footer */}
            <tfoot className="bg-stone-900 text-stone-100 sticky bottom-0">
              <tr className="border-t border-stone-700">
                <td colSpan={5} className="px-2 py-2 text-[11px] font-medium">SUM (filtrert · {ROWS.length} rader)</td>
                <td className="text-right px-2 py-2 font-semibold">{fmt(ROWS.reduce((s,r)=>s+r.budget,0))}</td>
                <td className="text-right px-2 py-2 font-semibold">{fmt(ROWS.reduce((s,r)=>s+r.spent,0))}</td>
                <td className="text-right px-2 py-2">{fmt(ROWS.reduce((s,r)=>s+r.impr,0))}</td>
                <td className="text-right px-2 py-2 text-stone-400">snitt {(ROWS.reduce((s,r)=>s+r.ctr,0)/ROWS.filter(r=>r.ctr).length).toFixed(1)} %</td>
                <td className="text-right px-2 py-2 font-semibold">{ROWS.reduce((s,r)=>s+r.conv,0)}</td>
                <td className="text-right px-2 py-2 text-stone-400">snitt 451</td>
                <td className="text-right px-2 py-2 font-semibold text-green-400">snitt {(ROWS.reduce((s,r)=>s+r.roas,0)/ROWS.filter(r=>r.roas).length).toFixed(1)}×</td>
                <td colSpan={2}></td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* RIGHT — DETAIL PANEL for selected */}
        <div className="col-span-4 bg-white">
          <div className="px-4 py-3 border-b border-stone-200 flex items-start justify-between">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-1">Valgt kampanje</div>
              <h3 className="text-sm font-semibold text-stone-900">{selected.name}</h3>
              <div className="flex items-center gap-1.5 mt-1 text-[11px] text-stone-500">
                <span className="w-1.5 h-1.5" style={{ backgroundColor: selected.channelColor }} />
                <span>{selected.channel}</span>
                <span>·</span>
                <span>{selected.start} → {selected.end}</span>
              </div>
            </div>
            <span className="text-[10px] px-1.5 py-0.5 bg-red-100 text-red-800 uppercase tracking-wider font-medium">{selected.flag === "alert" ? "Brenner" : selected.status}</span>
          </div>

          {/* AI alert */}
          <div className="bg-stone-900 text-stone-100 px-4 py-3 border-l-2" style={{ borderLeftColor: GOLD }}>
            <div className="flex items-start gap-2">
              <Bot className="w-3.5 h-3.5 text-amber-300 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <div className="text-[10px] uppercase tracking-wider font-bold mb-1" style={{ color: GOLD }}>AI-Strateg</div>
                <p className="text-[11px] leading-snug text-stone-200">
                  Pause anbefales. CPA er 3.2× mål, og siste 5 dager viser fallende ROAS. Estimat: −18 400 kr i tap hvis den får gå ut budsjettet.
                </p>
                <div className="flex gap-1.5 mt-2">
                  <button className="text-[10px] px-2 py-0.5 font-medium text-stone-900" style={{ backgroundColor: GOLD }}>Pause</button>
                  <button className="text-[10px] px-2 py-0.5 border border-stone-700 text-stone-300">Detaljer</button>
                </div>
              </div>
            </div>
          </div>

          {/* Tabs */}
          <div className="border-b border-stone-200 flex">
            {["Sammendrag","Kreativ","Målgruppe","Hendelser","Læring"].map((t,i) => (
              <button key={t} className={`flex-1 px-2 py-2 text-[11px] font-medium ${i === 0 ? "text-stone-900 border-b-2 border-stone-900" : "text-stone-500 hover:text-stone-900"}`}>{t}</button>
            ))}
          </div>

          {/* KPI grid */}
          <div className="grid grid-cols-3 divide-x divide-stone-100 border-b border-stone-200">
            {[
              { l: "Spend", v: `${fmt(selected.spent)} kr`, d: `${Math.round(selected.spent/selected.budget*100)} % av budsjett` },
              { l: "ROAS", v: `${selected.roas.toFixed(1)}×`, d: "mål 3.0×", warn: true },
              { l: "CPA", v: `${fmt(selected.cpa)} kr`, d: "mål 700 kr", warn: true },
              { l: "CTR", v: `${selected.ctr.toFixed(1)} %`, d: "snitt 1.5 %", warn: true },
              { l: "Konv.", v: String(selected.conv), d: "siste 7 d" },
              { l: "Visn.", v: fmt(selected.impr), d: "totalt" },
            ].map((m,i) => (
              <div key={i} className="px-2 py-2.5 text-center">
                <div className="text-[9px] uppercase tracking-wider text-stone-500">{m.l}</div>
                <div className={`text-[13px] font-semibold mt-0.5 tabular-nums ${m.warn ? "text-red-700" : "text-stone-900"}`}>{m.v}</div>
                <div className="text-[9px] text-stone-500 mt-0.5">{m.d}</div>
              </div>
            ))}
          </div>

          {/* Trend chart placeholder */}
          <div className="px-4 py-3 border-b border-stone-200">
            <div className="flex items-center justify-between mb-2">
              <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium">ROAS-trend · siste 10 dager</div>
              <div className="text-[10px] text-red-700 flex items-center gap-1"><TrendingDown className="w-3 h-3" /> −68 %</div>
            </div>
            <div className="bg-stone-50 h-24 flex items-end gap-1 px-2 py-1">
              {selected.trend.map((v,i) => (
                <div key={i} className="flex-1 bg-red-500" style={{ height: `${(v / Math.max(...selected.trend)) * 100}%`, opacity: 0.5 + (i/selected.trend.length)*0.5 }} />
              ))}
            </div>
            <div className="flex justify-between mt-1 text-[9px] text-stone-400">
              <span>14.04</span>
              <span>I dag</span>
            </div>
          </div>

          {/* Channel breakdown */}
          <div className="px-4 py-3 border-b border-stone-200">
            <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-2">Sub-segmenter (4)</div>
            {[
              { name: "iOS · Premium", roas: 1.8, share: 40 },
              { name: "Android · Premium", roas: 1.2, share: 25 },
              { name: "iOS · Generisk", roas: 0.4, share: 20 },
              { name: "Android · Generisk", roas: 0.3, share: 15 },
            ].map((s,i) => (
              <div key={i} className="flex items-center justify-between text-[11px] py-1">
                <span className="text-stone-700">{s.name}</span>
                <span className="flex items-center gap-3">
                  <span className="text-stone-500 tabular-nums">{s.share} %</span>
                  <span className={`tabular-nums font-semibold ${s.roas >= 1 ? "text-stone-900" : "text-red-700"}`}>{s.roas.toFixed(1)}×</span>
                </span>
              </div>
            ))}
          </div>

          {/* Quick actions */}
          <div className="px-4 py-3 grid grid-cols-2 gap-2">
            <button className="text-[11px] px-2 py-2 bg-stone-900 text-white hover:bg-stone-800 flex items-center justify-center gap-1"><Pause className="w-3 h-3" /> Pause kampanje</button>
            <button className="text-[11px] px-2 py-2 border border-stone-300 text-stone-700 hover:bg-stone-50">Juster budsjett</button>
            <button className="text-[11px] px-2 py-2 border border-stone-300 text-stone-700 hover:bg-stone-50">Bytt kreativ</button>
            <button className="text-[11px] px-2 py-2 border border-stone-300 text-stone-700 hover:bg-stone-50">Dupliser</button>
          </div>
        </div>
      </div>
    </div>
  );
}
