import {
  Megaphone, Plus, Filter, Search, MoreHorizontal, Calendar,
  TrendingUp, TrendingDown, AlertTriangle, CheckCircle2, Clock,
  Sparkles, Bot, ChevronRight, Users, DollarSign, Target,
  Image as ImageIcon, Zap, Eye,
} from "lucide-react";

const GOLD = "#D4AF37";
const ACCENT = "#dc2626";

type Stage = "idea" | "production" | "live" | "optimize" | "ending";

type Card = {
  id: string;
  title: string;
  channel: string;
  channelColor: string;
  owner: string;
  budget: string;
  spent?: number; // 0–100
  daysLeft?: string;
  roas?: string;
  ctr?: string;
  health?: "good" | "warn" | "alert";
  flag?: string;
  hasCreative?: boolean;
  abTest?: boolean;
  trend?: number[];
};

const COLUMNS: { id: Stage; title: string; sub: string; count: number }[] = [
  { id: "idea",       title: "Idé",            sub: "Brainstorm + budsjettforslag", count: 3 },
  { id: "production", title: "I produksjon",   sub: "Kreativ + målgruppe + setup",  count: 4 },
  { id: "live",       title: "Live",           sub: "Aktive kampanjer",             count: 4 },
  { id: "optimize",   title: "Optimaliseres",  sub: "Trenger justering",            count: 2 },
  { id: "ending",     title: "Avsluttes",      sub: "Siste dager / etterarbeid",    count: 3 },
];

const CARDS: Record<Stage, Card[]> = {
  idea: [
    { id: "i1", title: "Black Week 2026 — hovedkampanje", channel: "Multi", channelColor: "#1c1917", owner: "AS", budget: "Foreslått: 250 000", flag: "Brainstorm" },
    { id: "i2", title: "Influencer-samarbeid sommer", channel: "TikTok", channelColor: "#000", owner: "MK", budget: "Foreslått: 80 000" },
    { id: "i3", title: "Loyalty-relansering", channel: "E-post", channelColor: "#a855f7", owner: "AS", budget: "Foreslått: 12 000" },
  ],
  production: [
    { id: "p1", title: "Black Week-teaser", channel: "Meta", channelColor: "#3b82f6", owner: "MK", budget: "60 000 kr", flag: "Kreativ mangler", hasCreative: false, abTest: true },
    { id: "p2", title: "Premium-segment vinn-tilbake", channel: "E-post", channelColor: "#a855f7", owner: "AS", budget: "8 000 kr", hasCreative: true },
    { id: "p3", title: "Google Shopping — boblebad", channel: "Google", channelColor: "#10b981", owner: "MK", budget: "45 000 kr", hasCreative: true, abTest: true },
    { id: "p4", title: "TikTok-test ungdom", channel: "TikTok", channelColor: "#000", owner: "MK", budget: "15 000 kr", flag: "Klar for godkjenning" },
  ],
  live: [
    { id: "l1", title: "Sommer-2026 · Variant A", channel: "Meta", channelColor: "#3b82f6", owner: "MK", budget: "12 400 / 25 000", spent: 50, daysLeft: "7 d", roas: "4.2×", ctr: "1.8 %", health: "good", abTest: true, trend: [3,4,4,5,6,7,8] },
    { id: "l2", title: "Påske-retargeting", channel: "Google", channelColor: "#10b981", owner: "AS", budget: "6 200 / 15 000", spent: 41, daysLeft: "Pågår", roas: "3.1×", ctr: "2.4 %", health: "good", trend: [2,3,3,4,5,5,6] },
    { id: "l3", title: "Black Friday-newsletter", channel: "E-post", channelColor: "#a855f7", owner: "AS", budget: "Sendt", roas: "5.8×", ctr: "12.4 %", health: "good" },
    { id: "l4", title: "TikTok-test ungdom", channel: "TikTok", channelColor: "#000", owner: "MK", budget: "2 100 / 15 000", spent: 14, daysLeft: "21 d", roas: "1.4×", ctr: "0.8 %", health: "warn", trend: [3,3,2,3,2,2,3] },
  ],
  optimize: [
    { id: "o1", title: "Sommer-2026 · Variant B", channel: "Meta", channelColor: "#3b82f6", owner: "MK", budget: "18 900 / 22 500", spent: 84, daysLeft: "3 d", roas: "0.9×", ctr: "0.6 %", health: "alert", flag: "AI foreslår pause", trend: [6,5,5,4,3,3,2] },
    { id: "o2", title: "Google Display — generisk", channel: "Google", channelColor: "#10b981", owner: "AS", budget: "8 400 / 12 000", spent: 70, daysLeft: "5 d", roas: "1.8×", ctr: "1.2 %", health: "warn", flag: "Kreativ-tretthet", trend: [5,4,4,4,3,4,3] },
  ],
  ending: [
    { id: "e1", title: "Påske-hovedkampanje", channel: "Multi", channelColor: "#1c1917", owner: "AS", budget: "Avsluttet", roas: "4.4×", ctr: "1.9 %", health: "good", flag: "Rapport venter" },
    { id: "e2", title: "Vinter-utsalg 2026", channel: "Meta", channelColor: "#3b82f6", owner: "MK", budget: "Avsluttet", roas: "2.8×", ctr: "1.4 %", health: "good", flag: "Læring dokumentert" },
    { id: "e3", title: "Valentines-test", channel: "E-post", channelColor: "#a855f7", owner: "AS", budget: "Avsluttet", roas: "1.2×", ctr: "8.2 %", health: "warn", flag: "Læring mangler" },
  ],
};

function MicroSpark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1);
  return (
    <svg width={56} height={16} className="inline-block">
      {values.map((v, i) => {
        const h = (v / max) * 14;
        return <rect key={i} x={i * 8} y={16 - h} width={6} height={h} fill="currentColor" opacity={0.6} />;
      })}
    </svg>
  );
}

function CampaignCard({ card }: { card: Card }) {
  const healthColor =
    card.health === "alert" ? "border-l-red-500" :
    card.health === "warn"  ? "border-l-amber-500" :
    card.health === "good"  ? "border-l-green-500" : "border-l-stone-300";
  return (
    <div className={`bg-white border border-stone-200 border-l-2 ${healthColor} hover:shadow-sm transition-shadow cursor-pointer mb-2 group`}>
      {/* Header */}
      <div className="px-3 py-2 border-b border-stone-100">
        <div className="flex items-start gap-2 mb-1.5">
          <div className="w-1.5 h-1.5 mt-1 flex-shrink-0" style={{ backgroundColor: card.channelColor }} />
          <h4 className="text-[12px] font-semibold text-stone-900 leading-tight flex-1">{card.title}</h4>
          <button className="opacity-0 group-hover:opacity-100 text-stone-400 hover:text-stone-700">
            <MoreHorizontal className="w-3 h-3" />
          </button>
        </div>
        <div className="flex items-center gap-1.5 text-[10px]">
          <span className="px-1.5 py-0.5 bg-stone-100 text-stone-700 font-medium">{card.channel}</span>
          <span className="text-stone-500">{card.budget}</span>
        </div>
      </div>

      {/* Spend bar */}
      {card.spent !== undefined && (
        <div className="px-3 py-2 border-b border-stone-100">
          <div className="flex items-center justify-between text-[10px] text-stone-500 mb-1">
            <span>Brukt {card.spent} %</span>
            {card.daysLeft && <span>{card.daysLeft}</span>}
          </div>
          <div className="h-1 bg-stone-100">
            <div className={`h-full ${
              card.spent > 80 ? "bg-red-500" : card.spent > 60 ? "bg-amber-500" : "bg-stone-700"
            }`} style={{ width: `${card.spent}%` }} />
          </div>
        </div>
      )}

      {/* KPIs */}
      {(card.roas || card.ctr) && (
        <div className="px-3 py-2 grid grid-cols-2 gap-2 border-b border-stone-100">
          {card.roas && (
            <div>
              <div className="text-[9px] uppercase tracking-wider text-stone-400">ROAS</div>
              <div className={`text-[12px] font-semibold flex items-center gap-1 ${
                card.health === "alert" ? "text-red-700" : card.health === "warn" ? "text-amber-700" : "text-green-700"
              }`}>
                {card.roas}
                {card.trend && <span className={
                  card.health === "alert" ? "text-red-700" : card.health === "warn" ? "text-amber-700" : "text-green-700"
                }><MicroSpark values={card.trend} /></span>}
              </div>
            </div>
          )}
          {card.ctr && (
            <div>
              <div className="text-[9px] uppercase tracking-wider text-stone-400">CTR</div>
              <div className="text-[12px] font-semibold text-stone-900">{card.ctr}</div>
            </div>
          )}
        </div>
      )}

      {/* Flags */}
      {card.flag && (
        <div className={`px-3 py-1.5 border-b border-stone-100 flex items-center gap-1.5 text-[10px] ${
          card.health === "alert" ? "bg-red-50 text-red-800" :
          card.flag.includes("AI") ? "bg-amber-50 text-amber-800" :
          card.flag.includes("mangler") || card.flag.includes("tretthet") ? "bg-amber-50 text-amber-800" :
          "bg-stone-50 text-stone-700"
        }`}>
          {card.flag.includes("AI") ? <Sparkles className="w-3 h-3" /> :
           card.flag.includes("mangler") ? <AlertTriangle className="w-3 h-3" /> :
           <CheckCircle2 className="w-3 h-3" />}
          <span>{card.flag}</span>
        </div>
      )}

      {/* Footer */}
      <div className="px-3 py-1.5 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <div className="w-4 h-4 bg-stone-700 text-white text-[9px] font-bold flex items-center justify-center">
            {card.owner}
          </div>
          {card.abTest && (
            <span className="text-[9px] px-1 py-0.5 bg-purple-100 text-purple-800 font-medium">A/B</span>
          )}
          {card.hasCreative === false && (
            <span className="text-[9px] px-1 py-0.5 bg-amber-100 text-amber-800 font-medium flex items-center gap-0.5">
              <ImageIcon className="w-2.5 h-2.5" /> mangler
            </span>
          )}
        </div>
        <ChevronRight className="w-3 h-3 text-stone-300 group-hover:text-stone-700" />
      </div>
    </div>
  );
}

export function MarketingKanbanPipeline() {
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
                Variant B · Kanban Pipeline
              </div>
              <h1 className="text-sm font-semibold tracking-tight text-stone-900">Markedsføring — flyt-fokus</h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-stone-100 px-2 py-1.5 w-64">
              <Search className="w-3 h-3 text-stone-500" />
              <input className="bg-transparent text-[11px] outline-none flex-1 placeholder-stone-500" placeholder="Søk i kampanjer…" />
            </div>
            <button className="text-[11px] px-2.5 py-1.5 border border-stone-300 text-stone-700 hover:bg-stone-50 flex items-center gap-1">
              <Filter className="w-3 h-3" /> Filter (3)
            </button>
            <div className="w-px h-5 bg-stone-200 mx-1" />
            <div className="flex items-center bg-stone-100">
              <button className="text-[11px] px-2.5 py-1.5 bg-stone-900 text-white">Kanban</button>
              <button className="text-[11px] px-2.5 py-1.5 text-stone-500">Tidslinje</button>
              <button className="text-[11px] px-2.5 py-1.5 text-stone-500">Tabell</button>
            </div>
            <button className="text-[12px] px-3 py-1.5 bg-stone-900 text-white hover:bg-stone-800 flex items-center gap-1.5">
              <Plus className="w-3 h-3" /> Ny
            </button>
          </div>
        </div>

        {/* Filter chips */}
        <div className="px-6 py-2 border-t border-stone-100 flex items-center gap-2 text-[11px]">
          <span className="text-stone-500">Aktive filtre:</span>
          {[
            { label: "Kanal: Meta, Google, E-post", color: "bg-stone-100" },
            { label: "Eier: MK, AS", color: "bg-stone-100" },
            { label: "Q2 2026", color: "bg-stone-100" },
          ].map((f, i) => (
            <span key={i} className={`px-2 py-0.5 ${f.color} text-stone-700`}>
              {f.label} <button className="ml-1 text-stone-400 hover:text-stone-700">×</button>
            </span>
          ))}
          <button className="text-stone-500 hover:text-stone-900 ml-auto">+ Lagre som visning</button>
        </div>
      </header>

      {/* PIPELINE STATS BAR */}
      <div className="px-6 py-3 bg-white border-b border-stone-200 flex items-center gap-6">
        {[
          { l: "I pipeline", v: "16", d: "kampanjer totalt", color: "text-stone-900" },
          { l: "Live spend", v: "39 600 kr", d: "denne uken", color: "text-stone-900" },
          { l: "Total ROAS", v: "3.2×", d: "snitt aktive", color: "text-green-700" },
          { l: "Kritiske", v: "1", d: "trenger handling nå", color: "text-red-700" },
          { l: "Mangler kreativ", v: "1", d: "kan ikke lanseres", color: "text-amber-700" },
        ].map((s, i) => (
          <div key={i} className="flex items-center gap-2 pr-6 border-r border-stone-200 last:border-r-0">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-stone-500">{s.l}</div>
              <div className={`text-base font-semibold ${s.color} tabular-nums`}>{s.v}</div>
              <div className="text-[10px] text-stone-500">{s.d}</div>
            </div>
          </div>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <Bot className="w-3.5 h-3.5 text-stone-700" strokeWidth={1.5} />
          <span className="text-[11px] text-stone-700">AI-Strateg har <strong>3 nye forslag</strong></span>
          <button className="text-[11px] px-2 py-1 bg-stone-900 text-white hover:bg-stone-800">Se forslag</button>
        </div>
      </div>

      {/* KANBAN */}
      <div className="p-4 flex gap-3 overflow-x-auto" style={{ minHeight: "calc(100vh - 160px)" }}>
        {COLUMNS.map((col) => {
          const cards = CARDS[col.id];
          return (
            <div key={col.id} className="flex flex-col w-72 flex-shrink-0">
              {/* Column header */}
              <div className="bg-white border border-stone-200 border-b-0 px-3 py-2 flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-[12px] font-semibold text-stone-900 uppercase tracking-wider">{col.title}</h3>
                    <span className="text-[10px] px-1.5 py-0.5 bg-stone-100 text-stone-700 font-medium tabular-nums">{cards.length}</span>
                  </div>
                  <p className="text-[10px] text-stone-500 mt-0.5">{col.sub}</p>
                </div>
                <button className="text-stone-400 hover:text-stone-900">
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Cards container */}
              <div className="bg-stone-50 border border-stone-200 p-2 flex-1 overflow-y-auto" style={{ minHeight: 600 }}>
                {cards.map(c => <CampaignCard key={c.id} card={c} />)}
                {/* Empty drop zone */}
                <button className="w-full mt-1 py-2 text-[11px] text-stone-400 hover:text-stone-700 hover:bg-white border border-dashed border-stone-300 transition-colors flex items-center justify-center gap-1">
                  <Plus className="w-3 h-3" /> Legg til
                </button>
              </div>

              {/* Column footer summary */}
              <div className="bg-white border border-stone-200 border-t-0 px-3 py-2 text-[10px] text-stone-500">
                {col.id === "idea" && <span>Foreslått budsjett: <strong className="text-stone-900">342 000 kr</strong></span>}
                {col.id === "production" && <span>Samlet budsjett: <strong className="text-stone-900">128 000 kr</strong></span>}
                {col.id === "live" && <span>Spend: <strong className="text-stone-900">20 700 kr</strong> · ROAS <strong className="text-green-700">3.6×</strong></span>}
                {col.id === "optimize" && <span>Risiko: <strong className="text-red-700">−24 000 kr</strong> hvis uendret</span>}
                {col.id === "ending" && <span>Total avkastning: <strong className="text-green-700">+418 000 kr</strong></span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
