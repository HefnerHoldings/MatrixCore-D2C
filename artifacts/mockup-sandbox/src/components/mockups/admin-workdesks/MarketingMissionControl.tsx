import {
  Megaphone, Bot, Sparkles, AlertTriangle, TrendingUp, TrendingDown,
  Plus, Calendar, ChevronRight, Clock, Target, Activity,
  CheckCircle2, Pause, Zap, Eye, ArrowRight,
} from "lucide-react";

const GOLD = "#D4AF37";
const ACCENT = "#dc2626";

function MultiCampaignChart() {
  const w = 720, h = 260, pad = 28;
  const days = 14;
  const series = [
    { name: "Sommer-2026 Var A", color: "#16a34a", values: [40,45,50,48,55,60,58,62,68,72,70,75,80,85] },
    { name: "Sommer-2026 Var B", color: "#dc2626", values: [50,52,48,45,42,38,35,32,28,25,22,20,18,15] },
    { name: "Påske-retargeting", color: "#3b82f6", values: [20,22,25,28,30,32,35,38,40,42,45,48,50,52] },
    { name: "Black Week-teaser", color: GOLD, values: [5,5,8,10,12,15,18,22,28,35,42,50,58,65] },
  ];
  const maxY = 100;
  const xStep = (w - pad * 2) / (days - 1);
  const toPath = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? "M" : "L"} ${pad + i * xStep} ${h - pad - (v / maxY) * (h - pad * 2)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full">
      {[0,1,2,3,4].map(i => (
        <line key={i} x1={pad} x2={w-pad} y1={pad + ((h-pad*2)/4)*i} y2={pad + ((h-pad*2)/4)*i} stroke="#374151" strokeWidth={0.5} strokeOpacity={0.5} />
      ))}
      {[0,3,6,9,12].map(i => (
        <text key={i} x={pad + i*xStep} y={h-6} fontSize="9" fill="#9ca3af" textAnchor="middle">{`d${i+1}`}</text>
      ))}
      {series.map(s => (
        <g key={s.name}>
          <path d={toPath(s.values)} fill="none" stroke={s.color} strokeWidth={2} />
          <circle cx={pad + (days-1)*xStep} cy={h-pad-(s.values[days-1]/maxY)*(h-pad*2)} r={3} fill={s.color} />
        </g>
      ))}
    </svg>
  );
}

export function MarketingMissionControl() {
  return (
    <div className="min-h-screen bg-stone-100" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* COMMAND BAR */}
      <header className="bg-stone-900 text-stone-100 border-b border-stone-800">
        <div className="px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 flex items-center justify-center" style={{ backgroundColor: ACCENT }}>
                <Megaphone className="w-3.5 h-3.5 text-white" strokeWidth={2} />
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-[0.18em] font-bold" style={{ color: GOLD }}>
                  Variant A · Mission Control
                </div>
                <h1 className="text-sm font-semibold tracking-tight">Markedsføring — sanntids-fokus</h1>
              </div>
            </div>
            <div className="w-px h-8 bg-stone-700" />
            <div className="flex items-center gap-5">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Spend i dag</div>
                <div className="text-sm font-semibold tabular-nums">42 380 kr</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-stone-500">ROAS · 7 d</div>
                <div className="text-sm font-semibold tabular-nums text-green-400">3.2×</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Aktive</div>
                <div className="text-sm font-semibold tabular-nums">4 kampanjer</div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Brenner</div>
                <div className="text-sm font-semibold tabular-nums text-red-400">1</div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {["I dag","7 d","30 d","90 d"].map((p,i) => (
              <button key={p} className={`text-[11px] px-2.5 py-1.5 ${i===0 ? "bg-stone-100 text-stone-900" : "text-stone-400 hover:text-stone-100"}`}>{p}</button>
            ))}
            <div className="w-px h-5 bg-stone-700 mx-2" />
            <button className="text-[12px] px-3 py-1.5 font-semibold text-stone-900 flex items-center gap-1.5" style={{ backgroundColor: GOLD }}>
              <Plus className="w-3 h-3" /> Ny kampanje
            </button>
          </div>
        </div>
      </header>

      {/* MAIN GRID */}
      <div className="grid grid-cols-12 gap-px bg-stone-200" style={{ minHeight: "calc(100vh - 60px)" }}>

        {/* LEFT — TIMELINE */}
        <div className="col-span-3 bg-white">
          <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Calendar className="w-3.5 h-3.5 text-stone-700" strokeWidth={1.5} />
              <h3 className="text-sm font-semibold text-stone-900">Dagens agenda</h3>
            </div>
            <span className="text-[10px] text-stone-500">Fre 24. apr</span>
          </div>
          <div>
            {[
              { time: "09:00", title: "Sommer-2026 Var A", note: "Auto-budsjett-justering kjørt — +15 %", status: "done" },
              { time: "10:30", title: "Var B brenner", note: "AI foreslår pause — venter på godkjenning", status: "alert" },
              { time: "11:00", title: "Black Week-teaser", note: "Lansering planlagt — kreativ mangler", status: "warn" },
              { time: "13:00", title: "A/B-test sluttføres", note: "Variant 3 vant — pushes til 100 %", status: "scheduled" },
              { time: "14:00", title: "Påske-retargeting", note: "Performance-rapport sendes til e-post", status: "scheduled" },
              { time: "16:00", title: "Ukerapport", note: "Auto-genereres", status: "scheduled" },
            ].map((e,i) => (
              <a href="#" key={i} className="block px-4 py-3 border-b border-stone-100 hover:bg-stone-50 group">
                <div className="flex items-start gap-3">
                  <div className="text-[11px] tabular-nums text-stone-500 font-mono w-10 flex-shrink-0 pt-0.5">{e.time}</div>
                  <div className={`w-1 self-stretch ${
                    e.status === "alert" ? "bg-red-500" :
                    e.status === "warn"  ? "bg-amber-500" :
                    e.status === "done"  ? "bg-green-500" : "bg-stone-300"
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-medium text-stone-900 truncate">{e.title}</div>
                    <div className="text-[10px] text-stone-500 mt-0.5 leading-tight">{e.note}</div>
                  </div>
                  {e.status === "done" && <CheckCircle2 className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />}
                  {e.status === "alert" && <AlertTriangle className="w-3.5 h-3.5 text-red-600 flex-shrink-0" />}
                </div>
              </a>
            ))}
          </div>
          <div className="px-4 py-3 bg-stone-50 border-t border-stone-200">
            <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-2">Denne uken</div>
            <div className="grid grid-cols-7 gap-1 text-center">
              {["M","T","O","T","F","L","S"].map((d, i) => (
                <div key={i} className="text-[10px] text-stone-400">
                  <div>{d}</div>
                  <div className={`mt-1 h-6 flex items-center justify-center text-[10px] tabular-nums ${
                    i === 4 ? "bg-stone-900 text-white font-semibold" : "bg-white text-stone-600"
                  }`}>{20+i}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* CENTER — LIVE PERFORMANCE */}
        <div className="col-span-6 bg-white">
          <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-stone-700" strokeWidth={1.5} />
              <h3 className="text-sm font-semibold text-stone-900">Live performance — alle aktive kampanjer</h3>
              <span className="flex items-center gap-1 text-[10px] text-green-700 font-medium">
                <span className="w-1.5 h-1.5 bg-green-500 rounded-full animate-pulse" /> Sanntid
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button className="text-[11px] px-2 py-1 bg-stone-100 text-stone-900 font-medium">ROAS</button>
              <button className="text-[11px] px-2 py-1 text-stone-500 hover:bg-stone-100">Spend</button>
              <button className="text-[11px] px-2 py-1 text-stone-500 hover:bg-stone-100">Konv.</button>
            </div>
          </div>

          {/* Chart */}
          <div className="bg-stone-900 px-2 pt-2 pb-1">
            <div className="h-[260px]">
              <MultiCampaignChart />
            </div>
            <div className="flex flex-wrap gap-3 px-3 py-2 border-t border-stone-800 text-[10px]">
              {[
                { name: "Sommer-2026 Var A", color: "#16a34a", val: "ROAS 4.2×" },
                { name: "Sommer-2026 Var B", color: "#dc2626", val: "ROAS 0.9×  ↓" },
                { name: "Påske-retargeting", color: "#3b82f6", val: "ROAS 3.1×" },
                { name: "Black Week-teaser", color: GOLD, val: "ROAS 5.8×  ↑" },
              ].map(s => (
                <div key={s.name} className="flex items-center gap-1.5 text-stone-300">
                  <span className="w-2 h-2" style={{ backgroundColor: s.color }} />
                  <span>{s.name}</span>
                  <span className="text-stone-500">·</span>
                  <span className="font-mono">{s.val}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Selected campaign detail */}
          <div className="border-t border-stone-200">
            <div className="px-5 py-2.5 border-b border-stone-100 flex items-center justify-between bg-stone-50">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 bg-red-500" />
                <span className="text-[12px] font-semibold text-stone-900">Sommer-2026 · Variant B</span>
                <span className="text-[10px] px-1.5 py-0.5 bg-red-100 text-red-800 uppercase tracking-wider font-medium">Brenner</span>
              </div>
              <div className="flex items-center gap-1">
                <button className="text-[11px] px-2 py-1 border border-stone-300 text-stone-700 hover:bg-stone-100 flex items-center gap-1"><Pause className="w-3 h-3" /> Pause</button>
                <button className="text-[11px] px-2 py-1 border border-stone-300 text-stone-700 hover:bg-stone-100">Juster budsjett</button>
                <button className="text-[11px] px-2 py-1 border border-stone-300 text-stone-700 hover:bg-stone-100">Se kreativ</button>
              </div>
            </div>
            <div className="grid grid-cols-5 divide-x divide-stone-100 text-center">
              {[
                { l: "Spend", v: "18 900", d: "84 % av budsjett", warn: true },
                { l: "ROAS", v: "0.9×", d: "mål 3.0×", warn: true },
                { l: "CPA", v: "1 240 kr", d: "mål 700 kr", warn: true },
                { l: "CTR", v: "0.6 %", d: "mål 1.5 %", warn: true },
                { l: "Konverteringer", v: "15", d: "siste 24 t" },
              ].map((m, i) => (
                <div key={i} className="px-3 py-3">
                  <div className="text-[10px] uppercase tracking-wider text-stone-500">{m.l}</div>
                  <div className={`text-base font-semibold mt-0.5 ${m.warn ? "text-red-700" : "text-stone-900"}`}>{m.v}</div>
                  <div className="text-[10px] text-stone-500 mt-0.5">{m.d}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Recent events */}
          <div className="border-t border-stone-200">
            <div className="px-5 py-2 bg-stone-50 border-b border-stone-100">
              <span className="text-[10px] uppercase tracking-wider text-stone-500 font-medium">Hendelses-strøm</span>
            </div>
            <div className="divide-y divide-stone-100">
              {[
                { t: "09:14", text: "AI-Strateg foreslår pause av Var B", who: "AI", icon: Bot },
                { t: "08:42", text: "Auto-budsjett-justering: Var A +15 %", who: "Auto", icon: Zap },
                { t: "07:30", text: "Påske-retargeting krysset 100 konv.", who: "System", icon: Target },
                { t: "I går", text: "André godkjente Black Week-kreativ", who: "André", icon: CheckCircle2 },
              ].map((e,i) => {
                const Icon = e.icon;
                return (
                  <div key={i} className="px-5 py-2 flex items-center gap-3 text-[11px] hover:bg-stone-50">
                    <span className="text-stone-400 tabular-nums w-10">{e.t}</span>
                    <Icon className="w-3 h-3 text-stone-500" />
                    <span className="flex-1 text-stone-700">{e.text}</span>
                    <span className="text-[10px] text-stone-400">{e.who}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT — AI STRATEGIST */}
        <div className="col-span-3 bg-stone-900 text-stone-100">
          <div className="px-4 py-3 border-b border-stone-800 flex items-center gap-2">
            <div className="w-7 h-7 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
              <Bot className="w-3.5 h-3.5 text-stone-900" strokeWidth={2} />
            </div>
            <div className="flex-1">
              <h3 className="text-sm font-semibold">AI-Strateg</h3>
              <p className="text-[10px] text-stone-400">Domene-kontekst: 4 aktive kampanjer · 14 d historie</p>
            </div>
          </div>

          {/* Top suggestion */}
          <div className="border-b border-stone-800">
            <div className="px-4 py-2 bg-red-950/30 flex items-center gap-2 border-b border-stone-800">
              <AlertTriangle className="w-3 h-3 text-red-400" />
              <span className="text-[10px] uppercase tracking-wider text-red-300 font-medium">Kritisk · 1</span>
            </div>
            <div className="px-4 py-3">
              <div className="flex items-start gap-2 mb-2">
                <Sparkles className="w-3.5 h-3.5 text-amber-300 mt-0.5 flex-shrink-0" strokeWidth={1.5} />
                <p className="text-[12px] leading-snug">
                  <strong className="text-white">Pause Variant B nå.</strong> CPA 1 240 vs mål 700, og 84 %
                  av budsjettet brukt på 4 dager. Estimerer −18 400 kr tap hvis den får gå ut.
                </p>
              </div>
              <div className="ml-5 flex flex-wrap gap-1.5">
                <button className="text-[11px] px-2.5 py-1 font-medium text-stone-900" style={{ backgroundColor: GOLD }}>Pause nå</button>
                <button className="text-[11px] px-2.5 py-1 border border-stone-700 text-stone-300 hover:bg-stone-800">Detaljer</button>
                <button className="text-[11px] px-2.5 py-1 text-stone-500 hover:text-stone-300">Avvis</button>
              </div>
            </div>
          </div>

          {/* Other suggestions */}
          <div className="divide-y divide-stone-800">
            {[
              { sev: "warn", title: "Omdisponer 8k til Black Week", body: "Den ligger på ROAS 5.8× men har lavt budsjett.", actions: ["Gjør det", "Senere"] },
              { sev: "info", title: "Test ny kreativ for Var A", body: "Performance flatet ut etter dag 10 — kreativ-tretthet sannsynlig.", actions: ["Generer", "Avvis"] },
              { sev: "info", title: "Påske-retargeting trenger ny målgruppe", body: "Lookalike 1 % har gått tom. Foreslår å utvide til 3 %.", actions: ["Utvid", "Senere"] },
            ].map((s, i) => (
              <div key={i} className="px-4 py-3">
                <div className="flex items-center gap-2 mb-1">
                  <span className={`w-1 h-3 ${s.sev === "warn" ? "bg-amber-500" : "bg-stone-500"}`} />
                  <span className={`text-[10px] uppercase tracking-wider font-medium ${s.sev === "warn" ? "text-amber-400" : "text-stone-400"}`}>
                    {s.sev === "warn" ? "Følg med" : "Forslag"}
                  </span>
                </div>
                <div className="text-[12px] font-medium text-stone-100 mb-0.5">{s.title}</div>
                <p className="text-[11px] text-stone-400 leading-snug mb-2">{s.body}</p>
                <div className="flex gap-1.5">
                  {s.actions.map((a, j) => (
                    <button key={j} className={`text-[10px] px-2 py-0.5 ${j === 0 ? "bg-stone-700 text-stone-100" : "text-stone-500 hover:text-stone-300"}`}>{a}</button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* Ask */}
          <div className="px-4 py-3 border-t border-stone-800 bg-stone-950">
            <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-2">Spør AI-Strategen</div>
            <div className="bg-stone-800 border border-stone-700 px-3 py-2 flex items-center gap-2">
              <input className="bg-transparent flex-1 text-[12px] text-stone-100 outline-none placeholder-stone-500" placeholder="«Hvilken kampanje gir best ROAS for premium-segmentet?»" />
              <ArrowRight className="w-3.5 h-3.5 text-stone-500" />
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {["Forklar Var B", "Sammenlign uker", "Optimaliser budsjett"].map(s => (
                <button key={s} className="text-[10px] px-1.5 py-0.5 bg-stone-800 text-stone-400 hover:bg-stone-700 hover:text-stone-200">{s}</button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
