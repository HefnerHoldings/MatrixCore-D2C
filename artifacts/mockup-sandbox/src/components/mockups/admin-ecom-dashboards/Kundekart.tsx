import {
  MapPin, Users, TrendingUp, TrendingDown, Search, Bell, ChevronDown,
  ArrowUpRight, MoreHorizontal, Filter, Crown, Sparkles, Heart,
} from "lucide-react";

const GOLD = "#D4AF37";

// Approximate coords on a stylized Norway shape (viewBox 0 0 200 400)
const CITIES = [
  { name: "Oslo",         x: 132, y: 295, customers: 412, revenue: 2840, share: 34 },
  { name: "Bergen",       x: 65,  y: 250, customers: 218, revenue: 1620, share: 18 },
  { name: "Trondheim",    x: 110, y: 175, customers: 156, revenue: 1180, share: 13 },
  { name: "Stavanger",    x: 70,  y: 305, customers: 142, revenue: 980,  share: 11 },
  { name: "Tromsø",       x: 145, y: 75,  customers: 86,  revenue: 640,  share: 7 },
  { name: "Kristiansand", x: 95,  y: 340, customers: 78,  revenue: 520,  share: 6 },
  { name: "Bodø",         x: 130, y: 130, customers: 64,  revenue: 410,  share: 5 },
  { name: "Drammen",      x: 124, y: 300, customers: 58,  revenue: 380,  share: 4 },
  { name: "Fredrikstad",  x: 138, y: 310, customers: 36,  revenue: 240,  share: 2 },
];

function NorwayMap() {
  // Stylized Norway silhouette (very simplified)
  const path = "M 130 50 Q 145 40 155 60 L 160 90 Q 158 110 150 130 L 155 160 Q 148 180 140 200 L 135 230 Q 130 250 120 260 L 105 280 Q 95 300 100 320 L 95 350 Q 88 365 75 360 L 70 340 Q 60 320 55 300 L 50 270 Q 45 240 55 220 L 60 200 Q 70 180 80 160 L 85 130 Q 95 110 100 90 L 110 70 Q 120 55 130 50 Z";
  return (
    <svg viewBox="0 0 200 400" className="w-full h-full">
      <path d={path} fill="#f5f5f4" stroke="#d6d3d1" strokeWidth={0.8} />
      {/* Heat dots */}
      {CITIES.map((c) => {
        const r = 4 + Math.sqrt(c.customers) / 4;
        return (
          <g key={c.name}>
            <circle cx={c.x} cy={c.y} r={r + 6} fill={GOLD} fillOpacity={0.12} />
            <circle cx={c.x} cy={c.y} r={r} fill={GOLD} fillOpacity={0.7} stroke="white" strokeWidth={1} />
            <text x={c.x + r + 4} y={c.y - r - 2} fontSize="7" fill="#1c1917" fontWeight="600">{c.name}</text>
            <text x={c.x + r + 4} y={c.y - r + 6} fontSize="6" fill="#78716c">{c.customers}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Donut({ segments }: { segments: { name: string; pct: number; color: string }[] }) {
  const cx = 90, cy = 90, r = 60, sw = 22;
  let acc = 0;
  const circumference = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 180 180" className="w-full h-full">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f5f5f4" strokeWidth={sw} />
      {segments.map((s, i) => {
        const len = (s.pct / 100) * circumference;
        const offset = (acc / 100) * circumference;
        acc += s.pct;
        return (
          <circle
            key={i}
            cx={cx} cy={cy} r={r}
            fill="none"
            stroke={s.color}
            strokeWidth={sw}
            strokeDasharray={`${len} ${circumference}`}
            strokeDashoffset={-offset}
            transform={`rotate(-90 ${cx} ${cy})`}
          />
        );
      })}
      <text x={cx} y={cy - 4} fontSize="20" fontWeight="700" fill="#1c1917" textAnchor="middle">1 247</text>
      <text x={cx} y={cy + 12} fontSize="9" fill="#78716c" textAnchor="middle">aktive kunder</text>
    </svg>
  );
}

const SEGMENTS = [
  { name: "Champions",     count: 142, color: GOLD,        pct: 11 },
  { name: "Loyale",        count: 318, color: "#0f766e",   pct: 26 },
  { name: "Nye",           count: 286, color: "#3b82f6",   pct: 23 },
  { name: "I fare",        count: 248, color: "#f59e0b",   pct: 20 },
  { name: "Tapt",          count: 253, color: "#dc2626",   pct: 20 },
];

const TOP_CUSTOMERS = [
  { name: "Anne Berg",      email: "anne@klinikkpro.no",     orders: 14, total: "1 248 600 kr", segment: "Champions",  city: "Oslo",      lastOrder: "2 d siden", trend: "up" },
  { name: "Solstudio Vest", email: "post@solstudiovest.no",  orders: 22, total: "892 400 kr",   segment: "Champions",  city: "Bergen",    lastOrder: "1 d siden", trend: "up" },
  { name: "Erik Solberg",   email: "erik.solberg@gmail.com", orders: 8,  total: "684 000 kr",   segment: "Loyale",     city: "Stavanger", lastOrder: "5 d siden", trend: "up" },
  { name: "Bronze Nord AS", email: "bestill@bronzenord.no",  orders: 11, total: "612 800 kr",   segment: "Loyale",     city: "Trondheim", lastOrder: "8 d siden", trend: "down" },
  { name: "Kari Hansen",    email: "kari.hansen@me.com",     orders: 6,  total: "508 200 kr",   segment: "Loyale",     city: "Trondheim", lastOrder: "12 d siden", trend: "up" },
  { name: "Maria Andersen", email: "maria@beautystudio.no",  orders: 5,  total: "424 500 kr",   segment: "Nye",        city: "Tromsø",    lastOrder: "3 d siden", trend: "up" },
];

const segmentBadge: Record<string, string> = {
  "Champions":  "bg-amber-100 text-amber-900",
  "Loyale":     "bg-teal-100 text-teal-900",
  "Nye":        "bg-blue-100 text-blue-900",
  "I fare":     "bg-orange-100 text-orange-900",
  "Tapt":       "bg-red-100 text-red-900",
};

export function Kundekart() {
  return (
    <div className="min-h-screen bg-stone-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <header className="bg-white border-b border-stone-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
            <span className="text-stone-900 text-xs font-bold tracking-tight">RT</span>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] font-bold text-stone-500">Variant 2 · Kundekart</div>
            <h1 className="text-base font-semibold text-stone-900">Kunde-oversikt — geografi & segmenter</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button className="text-[11px] px-3 py-1.5 border border-stone-200 bg-white text-stone-700 hover:bg-stone-50">Eksport CSV</button>
          <button className="text-[11px] px-3 py-1.5 font-semibold text-stone-900" style={{ backgroundColor: GOLD }}>+ Legg til kunde</button>
        </div>
      </header>

      <div className="p-6">
        {/* KPI strip */}
        <div className="grid grid-cols-5 gap-3 mb-4">
          {[
            { l: "Aktive kunder",     v: "1 247",         d: "+86 nye denne mnd",   color: "text-stone-900" },
            { l: "Customer LTV (snitt)", v: "247 800 kr",    d: "+12 % vs i fjor",     color: "text-stone-900" },
            { l: "Repeat rate",       v: "38.2 %",        d: "+2.4 pp",             color: "text-green-700" },
            { l: "Churn-risiko",      v: "248 kunder",    d: "20 % av basen",       color: "text-orange-700" },
            { l: "Champions-andel",   v: "11.4 %",        d: "142 kunder",          color: "text-amber-700" },
          ].map((s, i) => (
            <div key={i} className="bg-white border border-stone-200 p-3">
              <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium">{s.l}</div>
              <div className={`text-lg font-semibold mt-0.5 tabular-nums ${s.color}`}>{s.v}</div>
              <div className="text-[10px] text-stone-500 mt-0.5">{s.d}</div>
            </div>
          ))}
        </div>

        {/* MAP + DONUT */}
        <div className="grid grid-cols-12 gap-3 mb-4">
          {/* Norway map */}
          <div className="col-span-7 bg-white border border-stone-200">
            <div className="px-5 py-3 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">Hvor er kundene dine?</h3>
                <p className="text-[11px] text-stone-500">Geografisk fordeling · klikk en by for detaljer</p>
              </div>
              <div className="flex items-center gap-2 text-[10px]">
                <button className="px-2 py-0.5 bg-stone-900 text-white">Antall kunder</button>
                <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">Inntekt</button>
                <button className="px-2 py-0.5 text-stone-600 hover:bg-stone-100">AOV</button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-0">
              <div className="h-[420px] bg-stone-50/40 p-4">
                <NorwayMap />
              </div>
              <div className="border-l border-stone-100">
                <div className="px-4 py-2 bg-stone-50 border-b border-stone-100 text-[10px] uppercase tracking-wider text-stone-500 font-medium">
                  Topp regioner
                </div>
                {CITIES.slice(0, 7).map((c, i) => (
                  <div key={c.name} className="px-4 py-2.5 border-b border-stone-100 hover:bg-stone-50 cursor-pointer flex items-center gap-3">
                    <div className="text-[10px] w-5 text-stone-400 font-mono">{i+1}</div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] font-semibold text-stone-900">{c.name}</span>
                        <span className="text-[11px] text-stone-700 tabular-nums">{c.customers}</span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <div className="flex-1 h-1 bg-stone-100">
                          <div className="h-full" style={{ backgroundColor: GOLD, width: `${c.share * 2}%` }} />
                        </div>
                        <span className="text-[10px] text-stone-500 tabular-nums w-12 text-right">{c.revenue}k</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Segment donut + breakdown */}
          <div className="col-span-5 bg-white border border-stone-200">
            <div className="px-5 py-3 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">RFM-segmenter</h3>
                <p className="text-[11px] text-stone-500">Recency · Frequency · Monetary</p>
              </div>
              <button className="text-[11px] text-stone-500 hover:text-stone-900 flex items-center gap-1">Detaljer <ArrowUpRight className="w-3 h-3" /></button>
            </div>
            <div className="p-4 grid grid-cols-2 gap-4 items-center">
              <div className="h-[180px]">
                <Donut segments={SEGMENTS} />
              </div>
              <div className="space-y-1.5">
                {SEGMENTS.map((s) => (
                  <div key={s.name} className="flex items-center justify-between text-[11px] py-1 border-b border-stone-100 last:border-b-0">
                    <div className="flex items-center gap-1.5 flex-1">
                      <span className="w-2 h-2" style={{ backgroundColor: s.color }} />
                      <span className="text-stone-700 font-medium">{s.name}</span>
                    </div>
                    <span className="text-stone-900 tabular-nums font-semibold">{s.count}</span>
                    <span className="text-stone-400 tabular-nums w-9 text-right">{s.pct}%</span>
                  </div>
                ))}
              </div>
            </div>
            {/* AI suggestion strip */}
            <div className="px-4 py-3 bg-stone-900 border-t border-stone-200">
              <div className="flex items-start gap-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-300 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <div className="text-[10px] uppercase tracking-wider font-bold mb-0.5" style={{ color: GOLD }}>AI-Salgsleder</div>
                  <p className="text-[11px] text-stone-200 leading-snug">
                    248 kunder er i risiko-segmentet (ikke kjøpt på 90+ dager). Foreslår en re-aktiverings-kampanje med 15% rabatt — estimerer +180 000 kr.
                  </p>
                  <div className="flex gap-1.5 mt-2">
                    <button className="text-[10px] px-2 py-0.5 font-semibold text-stone-900" style={{ backgroundColor: GOLD }}>Sett opp kampanje</button>
                    <button className="text-[10px] px-2 py-0.5 text-stone-400 hover:text-stone-200">Senere</button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* TOP CUSTOMERS */}
        <div className="bg-white border border-stone-200">
          <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-stone-900 flex items-center gap-2">
                <Crown className="w-3.5 h-3.5" style={{ color: GOLD }} strokeWidth={1.5} />
                Topp kunder
              </h3>
              <p className="text-[11px] text-stone-500">Sortert etter total verdi · siste 12 måneder</p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 bg-stone-100 px-2 py-1.5 w-56">
                <Search className="w-3 h-3 text-stone-500" />
                <input className="bg-transparent text-[11px] outline-none flex-1" placeholder="Søk navn, e-post…" />
              </div>
              <button className="text-[11px] px-2.5 py-1.5 border border-stone-200 text-stone-700 hover:bg-stone-50 flex items-center gap-1">
                <Filter className="w-3 h-3" /> Segment
              </button>
            </div>
          </div>
          <table className="w-full text-[12px]">
            <thead className="bg-stone-50 border-b border-stone-200">
              <tr className="text-[10px] uppercase tracking-wider text-stone-500">
                <th className="text-left px-5 py-2 font-medium">Kunde</th>
                <th className="text-left px-3 py-2 font-medium">Segment</th>
                <th className="text-left px-3 py-2 font-medium">Sted</th>
                <th className="text-right px-3 py-2 font-medium">Ordrer</th>
                <th className="text-right px-3 py-2 font-medium">Total verdi</th>
                <th className="text-left px-3 py-2 font-medium">Siste ordre</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody>
              {TOP_CUSTOMERS.map((c) => (
                <tr key={c.name} className="border-b border-stone-100 hover:bg-stone-50">
                  <td className="px-5 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-7 h-7 bg-stone-700 text-white text-[10px] font-bold flex items-center justify-center">
                        {c.name.split(" ").map(n => n[0]).join("").slice(0,2)}
                      </div>
                      <div>
                        <div className="text-stone-900 font-semibold">{c.name}</div>
                        <div className="text-[10px] text-stone-500">{c.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`inline-block text-[10px] px-1.5 py-0.5 ${segmentBadge[c.segment]} font-medium`}>{c.segment}</span>
                  </td>
                  <td className="px-3 py-2.5 text-stone-600 flex items-center gap-1"><MapPin className="w-3 h-3 text-stone-400" /> {c.city}</td>
                  <td className="px-3 py-2.5 text-right text-stone-700 tabular-nums">{c.orders}</td>
                  <td className="px-3 py-2.5 text-right text-stone-900 font-semibold tabular-nums">{c.total}</td>
                  <td className="px-3 py-2.5 text-stone-500">
                    <span className="flex items-center gap-1">
                      {c.lastOrder}
                      {c.trend === "up" ? <TrendingUp className="w-3 h-3 text-green-600" /> : <TrendingDown className="w-3 h-3 text-red-600" />}
                    </span>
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
