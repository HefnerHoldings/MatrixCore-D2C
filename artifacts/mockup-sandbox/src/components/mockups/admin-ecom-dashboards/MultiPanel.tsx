import {
  LayoutDashboard, ShoppingBag, Users, Package, Megaphone, Settings,
  TrendingUp, TrendingDown, Search, Bell, ChevronDown, Plus, ArrowUpRight,
  Activity, AlertTriangle, CheckCircle2, Clock, MoreHorizontal, RefreshCw,
  Star, Mail, Bot, Zap, FileText, BarChart3, ChevronRight,
} from "lucide-react";

const GOLD = "#D4AF37";

function Sparkline({ values, color, area }: { values: number[]; color: string; area?: boolean }) {
  const w = 80, h = 24;
  const max = Math.max(...values), min = Math.min(...values);
  const range = max - min || 1;
  const xStep = w / (values.length - 1);
  const pts = values.map((v, i) => `${i * xStep},${h - ((v - min) / range) * (h - 3) - 1.5}`);
  const path = "M " + pts.join(" L ");
  return (
    <svg width={w} height={h}>
      {area && <path d={`${path} L ${w},${h} L 0,${h} Z`} fill={color} fillOpacity={0.15} />}
      <path d={path} fill="none" stroke={color} strokeWidth={1.5} />
    </svg>
  );
}

function CashflowChart() {
  const w = 460, h = 160, pad = 24;
  const days = 30;
  const income = Array.from({length: 30}, (_, i) => 30 + Math.sin(i/3)*15 + i*1.2 + Math.random()*8);
  const orders = Array.from({length: 30}, (_, i) => 8 + Math.cos(i/4)*4 + i*0.4 + Math.random()*3);
  const max = Math.max(...income, ...orders.map(v => v*4));
  const xStep = (w - pad*2) / (days - 1);
  const path = (vals: number[], scale = 1) =>
    vals.map((v,i) => `${i===0?"M":"L"} ${pad + i*xStep} ${h - pad - (v*scale/max)*(h-pad*2)}`).join(" ");
  const area = (vals: number[], scale = 1) =>
    `${path(vals, scale)} L ${pad+(days-1)*xStep} ${h-pad} L ${pad} ${h-pad} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full">
      <defs>
        <linearGradient id="cf-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={GOLD} stopOpacity={0.2}/><stop offset="100%" stopColor={GOLD} stopOpacity={0}/></linearGradient>
        <linearGradient id="cf-blue" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#3b82f6" stopOpacity={0.15}/><stop offset="100%" stopColor="#3b82f6" stopOpacity={0}/></linearGradient>
      </defs>
      {[0,1,2,3].map(i => (
        <line key={i} x1={pad} x2={w-pad} y1={pad + ((h-pad*2)/3)*i} y2={pad + ((h-pad*2)/3)*i} stroke="#e7e5e4" strokeWidth={0.4}/>
      ))}
      <path d={area(income)} fill="url(#cf-gold)" />
      <path d={area(orders, 4)} fill="url(#cf-blue)" />
      <path d={path(income)} fill="none" stroke={GOLD} strokeWidth={2} />
      <path d={path(orders, 4)} fill="none" stroke="#3b82f6" strokeWidth={1.8} />
    </svg>
  );
}

function CategoryDonut() {
  const cx = 70, cy = 70, r = 50, sw = 18;
  const cats = [
    { pct: 38, color: GOLD,      name: "Premium-bed" },
    { pct: 24, color: "#0f766e", name: "Standard-bed" },
    { pct: 18, color: "#3b82f6", name: "Vertikal" },
    { pct: 12, color: "#a855f7", name: "Tilbehør" },
    { pct: 8,  color: "#f59e0b", name: "Service" },
  ];
  let acc = 0;
  const circ = 2 * Math.PI * r;
  return (
    <div className="relative">
      <svg viewBox="0 0 140 140" className="w-full h-full">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="#f5f5f4" strokeWidth={sw}/>
        {cats.map((c, i) => {
          const len = (c.pct/100)*circ;
          const off = (acc/100)*circ;
          acc += c.pct;
          return <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={c.color} strokeWidth={sw} strokeDasharray={`${len} ${circ}`} strokeDashoffset={-off} transform={`rotate(-90 ${cx} ${cy})`}/>;
        })}
        <text x={cx} y={cy-3} fontSize="14" fontWeight="700" fill="#1c1917" textAnchor="middle">87</text>
        <text x={cx} y={cy+10} fontSize="7" fill="#78716c" textAnchor="middle">aktive SKUer</text>
      </svg>
    </div>
  );
}

const NAV = [
  { id: "dash", label: "Dashboard", icon: LayoutDashboard, active: true },
  { id: "ord",  label: "Ordrer",    icon: ShoppingBag, badge: 12 },
  { id: "cust", label: "Kunder",    icon: Users },
  { id: "prod", label: "Produkter", icon: Package },
  { id: "mark", label: "Markedsføring", icon: Megaphone, badge: 3 },
  { id: "ana",  label: "Analyse",   icon: BarChart3 },
  { id: "set",  label: "System",    icon: Settings },
];

export function MultiPanel() {
  return (
    <div className="min-h-screen flex bg-stone-100" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* SIDEBAR */}
      <aside className="w-56 bg-stone-900 text-stone-300 flex flex-col">
        <div className="px-5 py-4 border-b border-stone-800 flex items-center gap-2">
          <div className="w-8 h-8 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
            <span className="text-stone-900 text-xs font-bold">RT</span>
          </div>
          <div>
            <div className="text-[11px] font-semibold text-stone-100 leading-tight">Ditt Produkt</div>
            <div className="text-[9px] uppercase tracking-wider" style={{ color: GOLD }}>Variant 4 · Multi-panel</div>
          </div>
        </div>
        <nav className="p-2 flex-1">
          {NAV.map(n => {
            const Icon = n.icon;
            return (
              <a key={n.id} href="#" className={`flex items-center gap-3 px-3 py-2 text-[12px] mb-0.5 ${n.active ? "bg-stone-800 text-white" : "text-stone-400 hover:bg-stone-800/50 hover:text-stone-200"}`}>
                <Icon className="w-4 h-4" strokeWidth={1.5} />
                <span className="flex-1">{n.label}</span>
                {n.badge && <span className="text-[9px] px-1.5 py-0.5 bg-amber-500 text-stone-900 font-bold">{n.badge}</span>}
              </a>
            );
          })}
        </nav>
        <div className="p-3 border-t border-stone-800 bg-stone-950">
          <div className="text-[9px] uppercase tracking-wider text-stone-500 mb-2 font-medium">Drift-status</div>
          <div className="space-y-1.5 text-[10px]">
            <div className="flex items-center justify-between"><span className="text-stone-400">WooCommerce</span><span className="flex items-center gap-1 text-green-400"><span className="w-1.5 h-1.5 bg-green-400 rounded-full"/>OK</span></div>
            <div className="flex items-center justify-between"><span className="text-stone-400">Bring API</span><span className="flex items-center gap-1 text-green-400"><span className="w-1.5 h-1.5 bg-green-400 rounded-full"/>OK</span></div>
            <div className="flex items-center justify-between"><span className="text-stone-400">Sist synk</span><span className="text-stone-300 tabular-nums">12 min</span></div>
          </div>
        </div>
        <div className="p-3 border-t border-stone-800 flex items-center gap-2">
          <div className="w-7 h-7 bg-stone-700 text-white text-[10px] font-bold flex items-center justify-center">AS</div>
          <div className="flex-1 min-w-0">
            <div className="text-[11px] text-stone-200 font-medium truncate">André Solberg</div>
            <div className="text-[9px] text-stone-500">Daglig leder</div>
          </div>
          <ChevronDown className="w-3 h-3 text-stone-500" />
        </div>
      </aside>

      {/* MAIN */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="bg-white border-b border-stone-200 px-5 py-2.5 flex items-center justify-between">
          <div>
            <h1 className="text-base font-semibold text-stone-900">Dashboard</h1>
            <p className="text-[10px] text-stone-500">Fredag 24. april · 14:23 · sanntid</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center bg-stone-100">
              {["I dag", "7 d", "30 d", "År"].map((p, i) => (
                <button key={p} className={`text-[10px] px-2.5 py-1 ${i === 1 ? "bg-stone-900 text-white" : "text-stone-600 hover:bg-stone-200"}`}>{p}</button>
              ))}
            </div>
            <div className="flex items-center gap-1.5 bg-stone-100 px-2 py-1 w-56">
              <Search className="w-3 h-3 text-stone-500" />
              <input className="bg-transparent text-[11px] outline-none flex-1" placeholder="Søk…" />
            </div>
            <button className="relative p-1.5 hover:bg-stone-100"><Bell className="w-4 h-4 text-stone-700" strokeWidth={1.5}/><span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-red-500 rounded-full"/></button>
          </div>
        </header>

        {/* GRID */}
        <div className="p-3 grid grid-cols-12 gap-3 overflow-auto" style={{ minHeight: 0 }}>

          {/* TOP STATS — 5 small */}
          {[
            { l: "Inntekt 7d",   v: "847 200 kr", chg: "+18%", up: true,  vals: [40,50,48,60,58,72,80], color: GOLD },
            { l: "Ordrer",       v: "87",         chg: "+12%", up: true,  vals: [10,12,11,14,13,16,18], color: "#16a34a" },
            { l: "Kunder",       v: "1 247",      chg: "+24",  up: true,  vals: [200,210,215,225,232,240,247], color: "#3b82f6" },
            { l: "AOV",          v: "94 350",     chg: "−2%",  up: false, vals: [100,98,95,93,92,90,88], color: "#dc2626" },
            { l: "Konv.",        v: "3.42 %",     chg: "+0.4", up: true,  vals: [2.8,3.0,3.1,3.0,3.2,3.3,3.4], color: "#a855f7" },
            { l: "Lager-verdi",  v: "8.4 M",      chg: "−5%",  up: false, vals: [10,9.8,9.5,9.2,9,8.7,8.4], color: "#f59e0b" },
          ].map((s, i) => (
            <div key={i} className="col-span-2 bg-white border border-stone-200 p-3">
              <div className="flex items-start justify-between mb-1">
                <span className="text-[9px] uppercase tracking-wider text-stone-500 font-medium">{s.l}</span>
                <span className={`text-[10px] font-medium ${s.up ? "text-green-700" : "text-red-700"}`}>{s.chg}</span>
              </div>
              <div className="text-base font-semibold text-stone-900 tabular-nums">{s.v}</div>
              <div className="mt-1"><Sparkline values={s.vals} color={s.color} area /></div>
            </div>
          ))}

          {/* CASHFLOW */}
          <div className="col-span-6 bg-white border border-stone-200">
            <div className="px-4 py-2.5 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h3 className="text-[12px] font-semibold text-stone-900">Cashflow · 30 dager</h3>
              </div>
              <div className="flex items-center gap-3 text-[9px]">
                <span className="flex items-center gap-1"><span className="w-2 h-2" style={{backgroundColor:GOLD}}/>Inntekt</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 bg-blue-500"/>Ordrer (×4)</span>
              </div>
            </div>
            <div className="h-[180px] p-2"><CashflowChart /></div>
          </div>

          {/* CATEGORY DONUT */}
          <div className="col-span-3 bg-white border border-stone-200">
            <div className="px-4 py-2.5 border-b border-stone-100">
              <h3 className="text-[12px] font-semibold text-stone-900">Salg per kategori</h3>
            </div>
            <div className="p-3 flex items-center gap-3">
              <div className="w-[120px] h-[120px]"><CategoryDonut /></div>
              <div className="flex-1 space-y-1 text-[10px]">
                {[
                  { name: "Premium-bed", pct: 38, color: GOLD },
                  { name: "Standard-bed", pct: 24, color: "#0f766e" },
                  { name: "Vertikal", pct: 18, color: "#3b82f6" },
                  { name: "Tilbehør", pct: 12, color: "#a855f7" },
                  { name: "Service", pct: 8, color: "#f59e0b" },
                ].map(c => (
                  <div key={c.name} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5" style={{backgroundColor:c.color}}/><span className="text-stone-700">{c.name}</span></span>
                    <span className="text-stone-900 font-medium tabular-nums">{c.pct}%</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* AI STRATEGIST */}
          <div className="col-span-3 bg-stone-900 text-stone-100 border border-stone-800">
            <div className="px-4 py-2.5 border-b border-stone-800 flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5" style={{color:GOLD}} strokeWidth={1.5}/>
              <h3 className="text-[12px] font-semibold">AI-Forslag</h3>
              <span className="ml-auto text-[9px] text-stone-500">3 nye</span>
            </div>
            <div className="p-3 space-y-2">
              {[
                { sev: "alert", title: "Sahara Pro 48 — restock nå", body: "Selger 8/uke, 12 igjen. Estimert tom om 10d." },
                { sev: "warn",  title: "Var B brenner i Meta-kampanje", body: "CPA 1240 vs mål 700. Foreslår pause." },
                { sev: "info",  title: "Re-aktiver 248 churn-kunder", body: "20% rabatt, estimert +180k kr." },
              ].map((s, i) => (
                <div key={i} className="bg-stone-800/50 px-2.5 py-2 border-l-2" style={{borderLeftColor: s.sev==="alert"?"#dc2626":s.sev==="warn"?"#f59e0b":GOLD}}>
                  <div className="text-[10px] font-semibold text-stone-100 mb-0.5">{s.title}</div>
                  <p className="text-[9px] text-stone-400 leading-snug">{s.body}</p>
                </div>
              ))}
              <button className="w-full text-[10px] py-1.5 hover:bg-stone-800 text-stone-400 hover:text-stone-200">Se alle 8 forslag →</button>
            </div>
          </div>

          {/* RECENT ORDERS */}
          <div className="col-span-6 bg-white border border-stone-200">
            <div className="px-4 py-2.5 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-stone-900">Siste ordrer</h3>
              <a href="#" className="text-[10px] text-stone-500 hover:text-stone-900 flex items-center gap-0.5">Alle <ArrowUpRight className="w-2.5 h-2.5"/></a>
            </div>
            <table className="w-full text-[10px] tabular-nums">
              <thead className="bg-stone-50 border-b border-stone-100">
                <tr className="text-[9px] uppercase tracking-wider text-stone-500">
                  <th className="text-left px-3 py-1.5 font-medium">Ordre</th>
                  <th className="text-left px-2 py-1.5 font-medium">Kunde</th>
                  <th className="text-left px-2 py-1.5 font-medium">Produkt</th>
                  <th className="text-right px-2 py-1.5 font-medium">Beløp</th>
                  <th className="text-center px-2 py-1.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {[
                  { id:"#10247", c:"Anne Berg", p:"Adriana 32 Premium", a:"84 900", s:"Pakket", sc:"bg-blue-100 text-blue-800" },
                  { id:"#10246", c:"Ola Nordmann", p:"Sahara Pro 48", a:"112 400", s:"Levert", sc:"bg-green-100 text-green-800" },
                  { id:"#10245", c:"Kari Hansen", p:"Cleopatra Vertical", a:"67 500", s:"Underveis", sc:"bg-amber-100 text-amber-800" },
                  { id:"#10244", c:"Bjørn Lien", p:"Riviera Standard", a:"48 200", s:"Ny", sc:"bg-stone-200 text-stone-800" },
                  { id:"#10243", c:"Maria A.", p:"Adriana 32 Premium", a:"84 900", s:"Levert", sc:"bg-green-100 text-green-800" },
                ].map(o => (
                  <tr key={o.id} className="border-b border-stone-50 hover:bg-stone-50">
                    <td className="px-3 py-1.5 font-mono text-stone-700">{o.id}</td>
                    <td className="px-2 py-1.5 text-stone-900 font-medium">{o.c}</td>
                    <td className="px-2 py-1.5 text-stone-600">{o.p}</td>
                    <td className="px-2 py-1.5 text-right text-stone-900 font-semibold">{o.a} kr</td>
                    <td className="px-2 py-1.5 text-center"><span className={`text-[8px] px-1.5 py-0.5 ${o.sc} font-medium uppercase tracking-wider`}>{o.s}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* TOP PRODUCTS */}
          <div className="col-span-3 bg-white border border-stone-200">
            <div className="px-4 py-2.5 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-stone-900">Bestselgere · 30d</h3>
            </div>
            <div className="divide-y divide-stone-100">
              {[
                { name: "Sahara Pro 48",        sold: 24, rev: "2.7M kr", trend: "up",   stock: 12 },
                { name: "Adriana 32 Premium",   sold: 18, rev: "1.5M kr", trend: "up",   stock: 8 },
                { name: "Cleopatra Vertical",   sold: 14, rev: "945k kr", trend: "down", stock: 18 },
                { name: "Riviera Standard",     sold: 12, rev: "578k kr", trend: "up",   stock: 22 },
              ].map((p, i) => (
                <div key={p.name} className="px-3 py-2 hover:bg-stone-50 flex items-center gap-2">
                  <div className="text-[10px] text-stone-400 font-mono w-3">{i+1}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-medium text-stone-900 truncate">{p.name}</div>
                    <div className="text-[9px] text-stone-500">{p.sold} solgt · {p.stock} på lager</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-stone-900 font-semibold tabular-nums">{p.rev}</div>
                    {p.trend === "up" ? <TrendingUp className="w-2.5 h-2.5 text-green-600 ml-auto"/> : <TrendingDown className="w-2.5 h-2.5 text-red-600 ml-auto"/>}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ACTIVITIES */}
          <div className="col-span-3 bg-white border border-stone-200">
            <div className="px-4 py-2.5 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-stone-900">Aktivitet</h3>
              <span className="text-[9px] text-green-700 flex items-center gap-1"><span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse"/>Live</span>
            </div>
            <div className="divide-y divide-stone-100">
              {[
                { t: "14:23", text: "Ny ordre #10247", who: "Anne Berg", icon: ShoppingBag },
                { t: "14:18", text: "Lagerbeholdning oppdatert", who: "WooCommerce", icon: RefreshCw },
                { t: "14:02", text: "AI: Sahara Pro 48 trenger restock", who: "AI", icon: Bot },
                { t: "13:54", text: "Ordre #10246 levert", who: "PostNord", icon: CheckCircle2 },
                { t: "13:38", text: "Ny anmeldelse · 5★", who: "Maria A.", icon: Star },
              ].map((a, i) => {
                const Icon = a.icon;
                return (
                  <div key={i} className="px-3 py-2 flex items-start gap-2 hover:bg-stone-50">
                    <Icon className="w-3 h-3 text-stone-500 mt-0.5 flex-shrink-0" strokeWidth={1.5}/>
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] text-stone-900 truncate">{a.text}</div>
                      <div className="text-[9px] text-stone-500">{a.who}</div>
                    </div>
                    <span className="text-[9px] text-stone-400 tabular-nums flex-shrink-0">{a.t}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* INVENTORY HEALTH */}
          <div className="col-span-6 bg-white border border-stone-200">
            <div className="px-4 py-2.5 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-stone-900">Lager-helse</h3>
              <span className="text-[10px] text-orange-700 font-medium">2 produkter trenger restock</span>
            </div>
            <div className="p-3 grid grid-cols-2 gap-2">
              {[
                { name: "Sahara Pro 48", stock: 12, need: 30, status: "alert" },
                { name: "Adriana 32 Premium", stock: 8, need: 20, status: "alert" },
                { name: "Cleopatra Vertical", stock: 18, need: 20, status: "warn" },
                { name: "Riviera Standard", stock: 22, need: 20, status: "good" },
                { name: "Tilbehør UV-filter", stock: 142, need: 100, status: "good" },
                { name: "Reservedeler", stock: 84, need: 50, status: "good" },
              ].map((p, i) => {
                const pct = Math.min(100, (p.stock / p.need) * 100);
                const color = p.status === "alert" ? "bg-red-500" : p.status === "warn" ? "bg-amber-500" : "bg-green-500";
                return (
                  <div key={i} className="bg-stone-50 border border-stone-100 p-2">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-medium text-stone-900 truncate">{p.name}</span>
                      <span className={`text-[10px] tabular-nums ${p.status === "alert" ? "text-red-700 font-semibold" : p.status === "warn" ? "text-amber-700" : "text-stone-600"}`}>{p.stock}/{p.need}</span>
                    </div>
                    <div className="h-1 bg-stone-200">
                      <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ACTIVE CAMPAIGNS */}
          <div className="col-span-6 bg-white border border-stone-200">
            <div className="px-4 py-2.5 border-b border-stone-100 flex items-center justify-between">
              <h3 className="text-[12px] font-semibold text-stone-900">Aktive kampanjer</h3>
              <a href="#" className="text-[10px] text-stone-500 hover:text-stone-900">Markedsføring →</a>
            </div>
            <div className="divide-y divide-stone-100">
              {[
                { name: "Sommer-2026 · Var A", channel: "Meta", spend: "12.4k", roas: "4.2×", status: "good" },
                { name: "Sommer-2026 · Var B", channel: "Meta", spend: "18.9k", roas: "0.9×", status: "alert" },
                { name: "Påske-retargeting",   channel: "Google", spend: "6.2k", roas: "3.1×", status: "good" },
                { name: "Black Week-teaser",   channel: "Meta", spend: "0",     roas: "—",    status: "draft" },
              ].map((c, i) => (
                <div key={i} className="px-4 py-2 flex items-center gap-2 hover:bg-stone-50">
                  <span className={`w-1 h-6 ${c.status === "alert" ? "bg-red-500" : c.status === "good" ? "bg-green-500" : "bg-stone-300"}`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-medium text-stone-900 truncate">{c.name}</div>
                    <div className="text-[9px] text-stone-500">{c.channel} · brukt {c.spend} kr</div>
                  </div>
                  <div className="text-right">
                    <div className={`text-[12px] font-semibold tabular-nums ${c.status === "alert" ? "text-red-700" : c.status === "good" ? "text-green-700" : "text-stone-400"}`}>{c.roas}</div>
                    <div className="text-[9px] text-stone-500">ROAS</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
