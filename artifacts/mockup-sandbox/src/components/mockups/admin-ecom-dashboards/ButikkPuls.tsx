import {
  TrendingUp, TrendingDown, ShoppingBag, Users, DollarSign,
  Package, Search, Bell, ChevronDown, MoreHorizontal, ArrowUpRight,
  Filter, Download, Eye, RefreshCw,
} from "lucide-react";

const GOLD = "#D4AF37";

function Sparkline({ values, color, area = false }: { values: number[]; color: string; area?: boolean }) {
  const w = 110, h = 32;
  const max = Math.max(...values), min = Math.min(...values);
  const range = max - min || 1;
  const xStep = w / (values.length - 1);
  const pts = values.map((v, i) => `${i * xStep},${h - ((v - min) / range) * (h - 4) - 2}`);
  const path = "M " + pts.join(" L ");
  const areaPath = `${path} L ${w},${h} L 0,${h} Z`;
  return (
    <svg width={w} height={h} className="inline-block">
      {area && <path d={areaPath} fill={color} fillOpacity={0.12} />}
      <path d={path} fill="none" stroke={color} strokeWidth={1.5} />
      <circle cx={(values.length - 1) * xStep} cy={h - ((values[values.length-1] - min) / range) * (h - 4) - 2} r={2.5} fill={color} />
    </svg>
  );
}

function RevenueChart() {
  const w = 720, h = 240, pad = 32;
  const months = ["Jan","Feb","Mar","Apr","Mai","Jun","Jul","Aug","Sep","Okt","Nov","Des"];
  const current = [180,220,260,310,290,340,380,420,400,460,520,580];
  const prev = [140,180,200,240,260,280,310,330,340,360,380,420];
  const max = 600;
  const xStep = (w - pad * 2) / (months.length - 1);
  const toPath = (vals: number[]) =>
    vals.map((v,i) => `${i===0?"M":"L"} ${pad + i*xStep} ${h - pad - (v/max)*(h-pad*2)}`).join(" ");
  const areaPath = toPath(current) + ` L ${pad+(months.length-1)*xStep} ${h-pad} L ${pad} ${h-pad} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full">
      <defs>
        <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={GOLD} stopOpacity={0.18} />
          <stop offset="100%" stopColor={GOLD} stopOpacity={0} />
        </linearGradient>
      </defs>
      {[0,1,2,3,4].map(i => (
        <line key={i} x1={pad} x2={w-pad} y1={pad + ((h-pad*2)/4)*i} y2={pad + ((h-pad*2)/4)*i} stroke="#e7e5e4" strokeWidth={0.5} />
      ))}
      {[600,450,300,150,0].map((v,i) => (
        <text key={i} x={pad-6} y={pad + ((h-pad*2)/4)*i + 3} fontSize="9" fill="#a8a29e" textAnchor="end">{v}k</text>
      ))}
      {months.map((m,i) => (
        <text key={i} x={pad + i*xStep} y={h-8} fontSize="9" fill="#a8a29e" textAnchor="middle">{m}</text>
      ))}
      <path d={areaPath} fill="url(#grad)" />
      <path d={toPath(prev)} fill="none" stroke="#d6d3d1" strokeWidth={1.5} strokeDasharray="3,3" />
      <path d={toPath(current)} fill="none" stroke={GOLD} strokeWidth={2.5} />
      {/* Highlight Sep */}
      <circle cx={pad + 8*xStep} cy={h-pad-(current[8]/max)*(h-pad*2)} r={4} fill={GOLD} stroke="white" strokeWidth={2} />
      <g transform={`translate(${pad + 8*xStep - 50}, ${h-pad-(current[8]/max)*(h-pad*2) - 50})`}>
        <rect width="100" height="36" fill="#1c1917" rx="2" />
        <text x="50" y="14" fontSize="9" fill="#a8a29e" textAnchor="middle">Sep 2026</text>
        <text x="50" y="28" fontSize="11" fill="#fafaf9" fontWeight="600" textAnchor="middle">400 320 kr</text>
      </g>
    </svg>
  );
}

const ORDERS = [
  { id: "#10247", customer: "Anne Berg",      product: "Adriana 32 Premium",    location: "Oslo",        amount: "84 900 kr",  status: "Pakket",    statusColor: "bg-blue-100 text-blue-800" },
  { id: "#10246", customer: "Ola Nordmann",   product: "Sahara Pro 48",         location: "Bergen",      amount: "112 400 kr", status: "Levert",    statusColor: "bg-green-100 text-green-800" },
  { id: "#10245", customer: "Kari Hansen",    product: "Cleopatra Vertical",    location: "Trondheim",   amount: "67 500 kr",  status: "Underveis", statusColor: "bg-amber-100 text-amber-800" },
  { id: "#10244", customer: "Bjørn Lien",     product: "Riviera Standard",      location: "Stavanger",   amount: "48 200 kr",  status: "Ny",        statusColor: "bg-stone-200 text-stone-800" },
  { id: "#10243", customer: "Maria Andersen", product: "Adriana 32 Premium",    location: "Tromsø",      amount: "84 900 kr",  status: "Levert",    statusColor: "bg-green-100 text-green-800" },
  { id: "#10242", customer: "Erik Solberg",   product: "Solarium Studio Pack",  location: "Kristiansand",amount: "215 000 kr", status: "Behandles", statusColor: "bg-violet-100 text-violet-800" },
  { id: "#10241", customer: "Ingrid Eide",    product: "Sahara Pro 48",         location: "Bodø",        amount: "112 400 kr", status: "Levert",    statusColor: "bg-green-100 text-green-800" },
];

export function ButikkPuls() {
  return (
    <div className="min-h-screen bg-stone-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* TOP NAV */}
      <header className="bg-white border-b border-stone-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
              <span className="text-stone-900 text-xs font-bold tracking-tight">RT</span>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] font-bold text-stone-500">Variant 1 · Butikk-puls</div>
              <h1 className="text-base font-semibold text-stone-900">Velkommen tilbake, André</h1>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-stone-100 px-3 py-1.5 w-72">
            <Search className="w-3.5 h-3.5 text-stone-500" />
            <input className="bg-transparent text-[12px] outline-none flex-1 placeholder-stone-500" placeholder="Søk produkt, ordre, kunde…" />
            <span className="text-[10px] text-stone-400 border border-stone-300 px-1">⌘K</span>
          </div>
          <button className="relative p-2 hover:bg-stone-100">
            <Bell className="w-4 h-4 text-stone-700" strokeWidth={1.5} />
            <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full" />
          </button>
          <div className="flex items-center gap-2 bg-stone-100 px-2 py-1">
            <div className="w-6 h-6 bg-stone-700 text-white text-[10px] font-bold flex items-center justify-center">AS</div>
            <span className="text-[12px] font-medium text-stone-900">André S.</span>
            <ChevronDown className="w-3 h-3 text-stone-500" />
          </div>
        </div>
      </header>

      <div className="p-6">
        {/* PERIOD CONTROL */}
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Butikk-oversikt</h2>
            <p className="text-[12px] text-stone-500">Sist oppdatert kl. 14:23 · 3 ordrer venter på behandling</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-white border border-stone-200">
              {["I dag", "7 d", "30 d", "12 mnd", "Egendefinert"].map((p, i) => (
                <button key={p} className={`text-[11px] px-3 py-1.5 ${i === 3 ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-50"}`}>{p}</button>
              ))}
            </div>
            <button className="text-[11px] px-2.5 py-1.5 border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 flex items-center gap-1">
              <Download className="w-3 h-3" /> Eksport
            </button>
            <button className="text-[11px] px-3 py-1.5 font-semibold text-stone-900 flex items-center gap-1.5" style={{ backgroundColor: GOLD }}>
              + Ny ordre
            </button>
          </div>
        </div>

        {/* STAT CARDS — sparkline style */}
        <div className="grid grid-cols-4 gap-3 mb-4">
          {[
            { label: "Total inntekt", value: "5 248 900 kr", change: "+18.2 %", trendUp: true, color: GOLD,      vals: [120,180,160,220,260,310,290,340,380,420,400,460,520,580], icon: DollarSign },
            { label: "Ordrer",        value: "1 247",        change: "+12.4 %", trendUp: true, color: "#16a34a", vals: [40,42,45,50,48,55,52,60,58,65,68,72,70,75], icon: ShoppingBag },
            { label: "Nye kunder",    value: "186",          change: "+8.7 %",  trendUp: true, color: "#3b82f6", vals: [12,15,14,18,16,20,22,19,24,26,28,25,30,32], icon: Users },
            { label: "AOV (snitt)",   value: "94 350 kr",    change: "−2.1 %",  trendUp: false, color: "#dc2626", vals: [85,88,92,90,95,93,90,88,86,89,87,85,84,82], icon: TrendingUp },
          ].map((s, i) => {
            const Icon = s.icon;
            return (
              <div key={i} className="bg-white border border-stone-200 p-4 hover:border-stone-400 transition-colors">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <Icon className="w-3 h-3 text-stone-400" strokeWidth={1.5} />
                      <span className="text-[10px] uppercase tracking-wider text-stone-500 font-medium">{s.label}</span>
                    </div>
                    <div className="text-xl font-semibold text-stone-900 tabular-nums">{s.value}</div>
                    <div className={`text-[11px] font-medium mt-0.5 flex items-center gap-1 ${s.trendUp ? "text-green-700" : "text-red-700"}`}>
                      {s.trendUp ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                      {s.change} <span className="text-stone-400 font-normal">vs forrige periode</span>
                    </div>
                  </div>
                  <div style={{ color: s.color }}>
                    <Sparkline values={s.vals} color={s.color} area />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* MAIN GRID */}
        <div className="grid grid-cols-12 gap-3 mb-4">
          {/* Revenue chart */}
          <div className="col-span-8 bg-white border border-stone-200">
            <div className="px-5 py-3 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">Salgsutvikling</h3>
                <p className="text-[11px] text-stone-500">Inntekt per måned · sammenlignet med fjoråret</p>
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5" style={{ backgroundColor: GOLD }} /><span className="text-stone-700">2026</span></div>
                <div className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 bg-stone-300" /><span className="text-stone-500">2025</span></div>
              </div>
            </div>
            <div className="p-3 h-[270px]">
              <RevenueChart />
            </div>
          </div>

          {/* Traffic sources */}
          <div className="col-span-4 bg-white border border-stone-200">
            <div className="px-5 py-3 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-stone-900">Trafikk-kilder</h3>
              <button className="text-[10px] text-stone-500 hover:text-stone-900 flex items-center gap-0.5">Detaljer <ArrowUpRight className="w-2.5 h-2.5" /></button>
            </div>
            <div className="p-4 space-y-3">
              {[
                { name: "Google Ads",     visits: "8 240", conv: "4.2 %", share: 34, color: "#10b981" },
                { name: "Organisk søk",   visits: "6 180", conv: "3.1 %", share: 26, color: GOLD },
                { name: "Direkte",        visits: "4 920", conv: "5.8 %", share: 21, color: "#3b82f6" },
                { name: "Meta-annonser",  visits: "2 840", conv: "2.4 %", share: 12, color: "#dc2626" },
                { name: "E-post",         visits: "1 620", conv: "8.2 %", share: 7,  color: "#a855f7" },
              ].map((s, i) => (
                <div key={i}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-2">
                      <span className="w-1.5 h-1.5" style={{ backgroundColor: s.color }} />
                      <span className="text-[12px] text-stone-900 font-medium">{s.name}</span>
                    </div>
                    <span className="text-[11px] text-stone-500 tabular-nums">{s.visits} · <span className="text-green-700 font-medium">{s.conv}</span></span>
                  </div>
                  <div className="h-1.5 bg-stone-100">
                    <div className="h-full" style={{ backgroundColor: s.color, width: `${s.share}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="px-5 py-2.5 bg-stone-50 border-t border-stone-100 flex items-center justify-between">
              <span className="text-[11px] text-stone-600">Total: <strong className="text-stone-900 tabular-nums">23 800</strong> besøk</span>
              <span className="text-[11px] text-green-700 font-medium">+14 % uke/uke</span>
            </div>
          </div>
        </div>

        {/* ORDERS TABLE */}
        <div className="bg-white border border-stone-200">
          <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">Siste ordrer</h3>
              <p className="text-[11px] text-stone-500">Viser 7 av 1 247 — sortert etter dato</p>
            </div>
            <div className="flex items-center gap-2">
              <button className="text-[11px] px-2.5 py-1.5 border border-stone-200 text-stone-700 hover:bg-stone-50 flex items-center gap-1">
                <Filter className="w-3 h-3" /> Filter
              </button>
              <button className="text-[11px] px-2.5 py-1.5 border border-stone-200 text-stone-700 hover:bg-stone-50">
                Se alle ordrer →
              </button>
            </div>
          </div>
          <table className="w-full text-[12px]">
            <thead className="bg-stone-50 border-b border-stone-200">
              <tr className="text-[10px] uppercase tracking-wider text-stone-500">
                <th className="text-left px-5 py-2 font-medium">Ordre</th>
                <th className="text-left px-3 py-2 font-medium">Kunde</th>
                <th className="text-left px-3 py-2 font-medium">Produkt</th>
                <th className="text-left px-3 py-2 font-medium">Sted</th>
                <th className="text-right px-3 py-2 font-medium">Beløp</th>
                <th className="text-center px-3 py-2 font-medium">Status</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {ORDERS.map((o, i) => (
                <tr key={o.id} className="border-b border-stone-100 hover:bg-stone-50">
                  <td className="px-5 py-2.5 font-mono text-[11px] text-stone-700 tabular-nums">{o.id}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-6 h-6 bg-stone-700 text-white text-[10px] font-bold flex items-center justify-center">
                        {o.customer.split(" ").map(n => n[0]).join("")}
                      </div>
                      <span className="text-stone-900 font-medium">{o.customer}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-stone-700">{o.product}</td>
                  <td className="px-3 py-2.5 text-stone-500">{o.location}</td>
                  <td className="px-3 py-2.5 text-right text-stone-900 font-semibold tabular-nums">{o.amount}</td>
                  <td className="px-3 py-2.5 text-center">
                    <span className={`inline-block text-[10px] px-2 py-0.5 ${o.statusColor} font-medium uppercase tracking-wider`}>{o.status}</span>
                  </td>
                  <td><button className="text-stone-400 hover:text-stone-900 px-2"><MoreHorizontal className="w-4 h-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
