import {
  CheckCircle2, Clock, Calendar as CalendarIcon, Package, Users, Megaphone,
  Bell, Search, ChevronDown, ChevronRight, ChevronLeft, Plus, Sparkles, Bot,
  AlertTriangle, TrendingUp, ArrowRight, MoreHorizontal, Zap, Phone, Mail,
} from "lucide-react";

const GOLD = "#D4AF37";

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const w = 80, h = 24;
  const max = Math.max(...values), min = Math.min(...values);
  const range = max - min || 1;
  const xStep = w / (values.length - 1);
  const pts = values.map((v, i) => `${i * xStep},${h - ((v - min) / range) * (h - 2) - 1}`);
  return (
    <svg width={w} height={h}>
      <path d={"M " + pts.join(" L ")} fill="none" stroke={color} strokeWidth={1.5} />
    </svg>
  );
}

const FOCUS_TASKS = [
  { id: 1, time: "09:30", title: "Pakke 8 ordrer (klar for plukk)",     subtitle: "Bring henter 14:00",        cta: "Til ordrelisten",   priority: "high",   done: true },
  { id: 2, time: "10:15", title: "Ring tilbake — Anne Berg (#10247)",   subtitle: "Spurte om leveringstid",    cta: "Åpne kunde",        priority: "high",   done: true },
  { id: 3, time: "11:00", title: "Godkjenn 5 nye anmeldelser",          subtitle: "ReviewQueue · 3 stk 5★",    cta: "Til moderering",    priority: "med",    done: false },
  { id: 4, time: "13:00", title: "Sommer-2026 · Variant B brenner",     subtitle: "AI foreslår pause — vent på godkjenning", cta: "Behandle nå", priority: "high",   done: false, ai: true },
  { id: 5, time: "14:30", title: "Sjekk lagerbeholdning — Sahara Pro 48", subtitle: "Estimert tom om 10 dager", cta: "Bestill påfyll",    priority: "med",    done: false, ai: true },
  { id: 6, time: "16:00", title: "Ukerapport sendes til styret",        subtitle: "Auto-generert kl. 16:00",   cta: "Forhåndsvis",       priority: "low",    done: false },
];

const ACTIVE_CAMPAIGNS = [
  { name: "Sommer-2026 · Var A",   channel: "Meta",    spend: "12 400",  roas: "4.2×", status: "good", spark: [3,4,4,5,6,7,8] },
  { name: "Sommer-2026 · Var B",   channel: "Meta",    spend: "18 900",  roas: "0.9×", status: "alert", spark: [6,5,5,4,3,3,2] },
  { name: "Påske-retargeting",     channel: "Google",  spend: "6 200",   roas: "3.1×", status: "good", spark: [2,3,3,4,5,5,6] },
  { name: "Black Week-teaser",     channel: "Meta",    spend: "0",       roas: "—",    status: "draft", spark: [] },
];

function MiniCalendar() {
  const days = ["M","T","O","T","F","L","S"];
  const today = 24;
  const grid = [
    [null,null,null,1,2,3,4],
    [5,6,7,8,9,10,11],
    [12,13,14,15,16,17,18],
    [19,20,21,22,23,24,25],
    [26,27,28,29,30,null,null],
  ];
  // events on certain days
  const events: Record<number, number> = { 8:1, 14:2, 17:1, 20:3, 22:1, 24:6, 25:2, 28:1 };
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-[12px] font-semibold text-stone-900">April 2026</h3>
        <div className="flex items-center gap-1">
          <button className="w-5 h-5 hover:bg-stone-100 flex items-center justify-center"><ChevronLeft className="w-3 h-3 text-stone-600"/></button>
          <button className="w-5 h-5 hover:bg-stone-100 flex items-center justify-center"><ChevronRight className="w-3 h-3 text-stone-600"/></button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {days.map(d => <div key={d} className="text-[9px] text-stone-400 text-center font-medium py-1">{d}</div>)}
        {grid.flat().map((d, i) => {
          if (d === null) return <div key={i} />;
          const isToday = d === today;
          const evCount = events[d];
          return (
            <button key={i} className={`relative aspect-square flex flex-col items-center justify-center text-[10px] tabular-nums ${
              isToday ? "bg-stone-900 text-white font-bold" :
              evCount ? "bg-stone-50 text-stone-900 hover:bg-stone-100" : "text-stone-600 hover:bg-stone-50"
            }`}>
              <span>{d}</span>
              {evCount && !isToday && (
                <span className="absolute bottom-0.5 w-0.5 h-0.5 rounded-full" style={{backgroundColor:GOLD}}/>
              )}
              {isToday && evCount && (
                <span className="absolute bottom-0.5 text-[7px] font-bold" style={{color:GOLD}}>•{evCount}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const UPCOMING_EVENTS = [
  { day: "I dag",      time: "11:00", title: "Godkjenn anmeldelser",    type: "task",     color: "border-blue-400",  count: "5 stk" },
  { day: "I dag",      time: "13:00", title: "Var B brenner — beslutt", type: "alert",    color: "border-red-500",   count: "" },
  { day: "I dag",      time: "14:00", title: "Bring henter ordrer",     type: "delivery", color: "border-amber-500", count: "8 ordrer" },
  { day: "I dag",      time: "16:00", title: "Ukerapport til styret",   type: "report",   color: "border-stone-400", count: "" },
  { day: "Lør 25.04",  time: "09:00", title: "Black Week-planlegging",  type: "meeting",  color: "border-violet-500", count: "André + Marte" },
  { day: "Tir 28.04",  time: "10:00", title: "Lansere Black Week-teaser", type: "campaign", color: "border-amber-500", count: "Meta + Google" },
];

export function DagensFokus() {
  return (
    <div className="min-h-screen bg-stone-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <header className="bg-white border-b border-stone-200 px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
            <span className="text-stone-900 text-xs font-bold tracking-tight">RT</span>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-[0.18em] font-bold text-stone-500">Variant 5 · Dagens fokus</div>
            <h1 className="text-base font-semibold text-stone-900">God morgen, André</h1>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 bg-stone-100 px-3 py-1.5 w-72">
            <Search className="w-3.5 h-3.5 text-stone-500" />
            <input className="bg-transparent text-[12px] outline-none flex-1 placeholder-stone-500" placeholder="Søk eller spør AI…" />
          </div>
          <button className="relative p-2 hover:bg-stone-100"><Bell className="w-4 h-4 text-stone-700" strokeWidth={1.5}/><span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full"/></button>
          <div className="flex items-center gap-2 bg-stone-100 px-2 py-1">
            <div className="w-6 h-6 bg-stone-700 text-white text-[10px] font-bold flex items-center justify-center">AS</div>
            <span className="text-[12px] font-medium text-stone-900">André S.</span>
          </div>
        </div>
      </header>

      <div className="p-6">
        {/* HERO TODAY-CARD */}
        <div className="bg-stone-900 text-stone-100 mb-4 relative overflow-hidden">
          <div className="px-6 py-5 flex items-center justify-between">
            <div className="flex-1">
              <div className="text-[10px] uppercase tracking-[0.18em] font-bold mb-1" style={{ color: GOLD }}>FREDAG 24. APRIL · KL 09:14</div>
              <h2 className="text-2xl font-semibold mb-1">Du har 6 ting på agendaen i dag</h2>
              <p className="text-[12px] text-stone-400">2 fullført · 4 venter · 1 brenner. Estimert tid igjen: 2t 40min.</p>
            </div>
            <div className="flex items-center gap-6">
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Inntekt i dag</div>
                <div className="text-2xl font-semibold tabular-nums">248 600 kr</div>
                <div className="text-[10px] text-green-400 flex items-center gap-1 justify-end"><TrendingUp className="w-3 h-3"/>+24% vs i går</div>
              </div>
              <div className="w-px h-12 bg-stone-700" />
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-stone-500">Nye ordrer</div>
                <div className="text-2xl font-semibold tabular-nums">12</div>
                <div className="text-[10px] text-stone-400">snitt 8/dag</div>
              </div>
              <div className="w-px h-12 bg-stone-700" />
              <button className="px-4 py-2 font-semibold text-stone-900" style={{ backgroundColor: GOLD }}>
                Start dagen →
              </button>
            </div>
          </div>
          {/* decorative line */}
          <div className="h-1 bg-gradient-to-r from-amber-500 via-amber-400 to-amber-500" style={{ background: `linear-gradient(90deg, ${GOLD} 0%, #f5d784 50%, ${GOLD} 100%)` }} />
        </div>

        {/* MAIN GRID */}
        <div className="grid grid-cols-12 gap-4">

          {/* LEFT — Today's tasks */}
          <div className="col-span-5 bg-white border border-stone-200">
            <div className="px-5 py-3 border-b border-stone-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-stone-900">Dagens fokus</h3>
                <p className="text-[11px] text-stone-500">AI-prioritert · klikk for å starte</p>
              </div>
              <button className="text-[11px] px-2 py-1 text-stone-500 hover:bg-stone-100 flex items-center gap-1"><Plus className="w-3 h-3"/> Legg til</button>
            </div>
            <div>
              {FOCUS_TASKS.map(t => (
                <div key={t.id} className={`px-5 py-3 border-b border-stone-100 flex items-start gap-3 hover:bg-stone-50 cursor-pointer ${t.done ? "opacity-60" : ""}`}>
                  <button className={`w-4 h-4 mt-0.5 border ${t.done ? "bg-stone-900 border-stone-900" : "border-stone-300 hover:border-stone-700"} flex items-center justify-center flex-shrink-0`}>
                    {t.done && <CheckCircle2 className="w-3 h-3 text-white" strokeWidth={2.5}/>}
                  </button>
                  <div className={`w-1 self-stretch flex-shrink-0 ${
                    t.priority === "high" ? "bg-red-500" : t.priority === "med" ? "bg-amber-500" : "bg-stone-300"
                  }`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[10px] tabular-nums text-stone-500 font-mono">{t.time}</span>
                      {t.ai && <span className="text-[9px] px-1 py-0 bg-amber-100 text-amber-900 font-medium uppercase tracking-wider flex items-center gap-0.5"><Sparkles className="w-2.5 h-2.5"/>AI</span>}
                    </div>
                    <div className={`text-[12px] font-medium ${t.done ? "text-stone-500 line-through" : "text-stone-900"}`}>{t.title}</div>
                    <div className="text-[10px] text-stone-500 mt-0.5">{t.subtitle}</div>
                    {!t.done && (
                      <button className="text-[10px] text-stone-700 hover:text-stone-900 mt-1.5 flex items-center gap-0.5 font-medium">
                        {t.cta} <ArrowRight className="w-2.5 h-2.5"/>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <div className="px-5 py-3 bg-stone-50 border-t border-stone-200 flex items-center justify-between text-[11px]">
              <span className="text-stone-600">Fullført <strong className="text-stone-900">2 av 6</strong></span>
              <div className="flex-1 mx-3 h-1.5 bg-stone-200">
                <div className="h-full" style={{ backgroundColor: GOLD, width: "33%" }} />
              </div>
              <span className="text-stone-500 tabular-nums">2t 40min igjen</span>
            </div>
          </div>

          {/* CENTER — Active campaigns + AI assistant */}
          <div className="col-span-4 space-y-4">
            {/* Active campaigns */}
            <div className="bg-white border border-stone-200">
              <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-3.5 h-3.5 text-stone-700" strokeWidth={1.5}/>
                  <h3 className="text-sm font-semibold text-stone-900">Aktive kampanjer</h3>
                </div>
                <span className="text-[10px] px-1.5 py-0.5 bg-red-100 text-red-800 font-medium uppercase tracking-wider">1 brenner</span>
              </div>
              <div className="divide-y divide-stone-100">
                {ACTIVE_CAMPAIGNS.map((c, i) => (
                  <div key={i} className="px-4 py-2.5 flex items-center gap-3 hover:bg-stone-50">
                    <span className={`w-1 h-10 ${c.status === "alert" ? "bg-red-500" : c.status === "good" ? "bg-green-500" : "bg-stone-300"}`} />
                    <div className="flex-1 min-w-0">
                      <div className="text-[12px] font-medium text-stone-900 truncate">{c.name}</div>
                      <div className="text-[10px] text-stone-500">{c.channel} · {c.spend} kr brukt</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {c.spark.length > 0 && <Sparkline values={c.spark} color={c.status === "alert" ? "#dc2626" : "#16a34a"}/>}
                      <div className="text-right w-12">
                        <div className={`text-[13px] font-semibold tabular-nums ${c.status === "alert" ? "text-red-700" : c.status === "good" ? "text-green-700" : "text-stone-400"}`}>{c.roas}</div>
                        <div className="text-[8px] text-stone-500 uppercase tracking-wider">ROAS</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <a href="#" className="block px-4 py-2 text-[11px] text-stone-600 hover:text-stone-900 hover:bg-stone-50 border-t border-stone-200 text-center">Til kampanje-styring →</a>
            </div>

            {/* AI assistant */}
            <div className="bg-stone-900 text-stone-100">
              <div className="px-4 py-3 border-b border-stone-800 flex items-center gap-2">
                <div className="w-7 h-7 flex items-center justify-center" style={{ backgroundColor: GOLD }}>
                  <Bot className="w-3.5 h-3.5 text-stone-900" strokeWidth={2}/>
                </div>
                <div className="flex-1">
                  <h3 className="text-sm font-semibold">AI-Daglig leder</h3>
                  <p className="text-[10px] text-stone-400">Vurderer 12 datapunkter for deg</p>
                </div>
              </div>
              <div className="px-4 py-3 border-b border-stone-800">
                <div className="flex items-start gap-2 mb-2">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300 mt-0.5 flex-shrink-0" strokeWidth={1.5}/>
                  <p className="text-[12px] leading-snug">
                    <strong className="text-white">Toppforslag i dag:</strong> Pause Sommer-2026 Var B før lunsj. Hvis du venter til kvelden, taper du estimert <span className="text-amber-300 font-semibold">−18 400 kr</span>.
                  </p>
                </div>
                <div className="flex gap-1.5 ml-5">
                  <button className="text-[10px] px-2 py-1 font-semibold text-stone-900" style={{ backgroundColor: GOLD }}>Behandle nå</button>
                  <button className="text-[10px] px-2 py-1 border border-stone-700 text-stone-300 hover:bg-stone-800">Detaljer</button>
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[10px] uppercase tracking-wider text-stone-500 font-medium mb-2">Andre forslag</div>
                <div className="space-y-1.5">
                  {[
                    "Bestill 30 stk Sahara Pro 48 — selger 8/uke",
                    "Send takk-melding til Anne Berg (3. kjøp)",
                    "Black Week-teaser trenger kreativ innen lørdag",
                  ].map((s, i) => (
                    <div key={i} className="flex items-center gap-2 text-[11px] text-stone-300 hover:text-white cursor-pointer">
                      <ChevronRight className="w-3 h-3 text-stone-500" />
                      <span className="flex-1">{s}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="px-4 py-2 border-t border-stone-800 bg-stone-950">
                <div className="bg-stone-800 border border-stone-700 px-3 py-1.5 flex items-center gap-2">
                  <input className="bg-transparent flex-1 text-[11px] text-stone-100 outline-none placeholder-stone-500" placeholder="Spør AI om noe…" />
                  <ArrowRight className="w-3 h-3 text-stone-500" />
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT — Calendar + Upcoming */}
          <div className="col-span-3 space-y-4">
            <div className="bg-white border border-stone-200 p-4">
              <MiniCalendar />
            </div>

            <div className="bg-white border border-stone-200">
              <div className="px-4 py-3 border-b border-stone-200">
                <h3 className="text-sm font-semibold text-stone-900">Kommende</h3>
                <p className="text-[10px] text-stone-500">Neste 7 dager</p>
              </div>
              <div className="divide-y divide-stone-100">
                {UPCOMING_EVENTS.map((e, i) => (
                  <div key={i} className={`px-4 py-2.5 hover:bg-stone-50 cursor-pointer border-l-2 ${e.color}`}>
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-[9px] uppercase tracking-wider text-stone-500 font-medium">{e.day}</span>
                      <span className="text-[9px] text-stone-400 tabular-nums">{e.time}</span>
                    </div>
                    <div className="text-[11px] font-medium text-stone-900">{e.title}</div>
                    {e.count && <div className="text-[10px] text-stone-500 mt-0.5">{e.count}</div>}
                  </div>
                ))}
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
