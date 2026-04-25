import { ReactNode } from "react";

export type NavSection = {
  label: string;
  items: { id: string; label: string; icon: ReactNode; badge?: string | number; active?: boolean; dot?: boolean }[];
};

export type NerveAccent = {
  hex: string;
  bg: string;
  text: string;
  ring: string;
  soft: string;
};

export const ACCENTS: Record<string, NerveAccent> = {
  blue:   { hex: "#2563EB", bg: "bg-blue-600",   text: "text-blue-600",   ring: "ring-blue-500",   soft: "bg-blue-50" },
  cyan:   { hex: "#0891B2", bg: "bg-cyan-600",   text: "text-cyan-600",   ring: "ring-cyan-500",   soft: "bg-cyan-50" },
  emerald:{ hex: "#059669", bg: "bg-emerald-600",text: "text-emerald-600",ring: "ring-emerald-500",soft: "bg-emerald-50" },
  pink:   { hex: "#DB2777", bg: "bg-pink-600",   text: "text-pink-600",   ring: "ring-pink-500",   soft: "bg-pink-50" },
  violet: { hex: "#7C3AED", bg: "bg-violet-600", text: "text-violet-600", ring: "ring-violet-500", soft: "bg-violet-50" },
};

export type HubKey = "matrixcore" | "nettbutikk" | "innhold" | "marked" | "koblinger";

export const HUBS: { key: HubKey; label: string; icon: string; color: string }[] = [
  { key: "matrixcore", label: "MatrixCore",     icon: "◈", color: "#0F172A" },
  { key: "nettbutikk", label: "Nettbutikk",     icon: "$", color: "#2563EB" },
  { key: "innhold",    label: "Innhold & SEO",  icon: "✎", color: "#7C3AED" },
  { key: "marked",     label: "Markedsføring",  icon: "◎", color: "#DB2777" },
  { key: "koblinger",  label: "Koblinger",      icon: "⊕", color: "#059669" },
];

export function NerveShell({
  brand,
  productName,
  pageCrumbs,
  pageTitle,
  pageSubtitle,
  nav,
  accent,
  activeHub,
  headerActions,
  liveLabel = "LIVE",
  user = { name: "Silje Larsen", role: "Daglig leder", initials: "SL" },
  notifications = 3,
  children,
}: {
  brand: string;
  productName: string;
  pageCrumbs: string[];
  pageTitle: string;
  pageSubtitle: string;
  nav: NavSection[];
  accent: NerveAccent;
  activeHub?: HubKey;
  headerActions?: ReactNode;
  liveLabel?: string;
  user?: { name: string; role: string; initials: string };
  notifications?: number;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      {/* Sidebar */}
      <aside
        className="w-[240px] shrink-0 text-zinc-100 min-h-screen flex flex-col relative overflow-hidden"
        style={{
          background:
            "radial-gradient(120% 80% at 0% 0%, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 60%), linear-gradient(180deg, #050507 0%, #0a0a0f 35%, #08080c 100%)",
          boxShadow: "inset -1px 0 0 rgba(255,255,255,0.04)",
        }}
      >
        {/* Ambient glow that follows the accent color */}
        <div
          aria-hidden
          className="absolute -top-24 -left-16 w-72 h-72 rounded-full opacity-30 blur-3xl pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${accent.hex}55, transparent)` }}
        />
        <div
          aria-hidden
          className="absolute -bottom-20 -right-10 w-56 h-56 rounded-full opacity-20 blur-3xl pointer-events-none"
          style={{ background: `radial-gradient(closest-side, ${accent.hex}33, transparent)` }}
        />
        {/* Right edge hairline gradient */}
        <div
          aria-hidden
          className="absolute top-0 right-0 bottom-0 w-px pointer-events-none"
          style={{ background: `linear-gradient(180deg, transparent 0%, ${accent.hex}55 30%, ${accent.hex}55 70%, transparent 100%)` }}
        />
        {/* Faint scanline texture */}
        <div
          aria-hidden
          className="absolute inset-0 pointer-events-none opacity-[0.04]"
          style={{ backgroundImage: "repeating-linear-gradient(180deg, rgba(255,255,255,0.6) 0px, rgba(255,255,255,0.6) 1px, transparent 1px, transparent 3px)" }}
        />

        {/* Brand */}
        <div className="relative px-5 pt-6 pb-5 border-b border-white/5">
          <div className="flex items-center gap-2.5">
            <div
              className="w-9 h-9 rounded-md grid place-items-center text-white font-bold text-sm shadow-lg"
              style={{
                background: `linear-gradient(135deg, ${accent.hex} 0%, #18181b 100%)`,
                boxShadow: `0 0 0 1px ${accent.hex}55, 0 8px 24px -10px ${accent.hex}aa`,
              }}
            >
              {brand.slice(0, 1)}
            </div>
            <div>
              <div className="text-white font-semibold tracking-tight text-[15px] leading-tight">{brand}</div>
              <div className="text-[9px] tracking-[0.35em] text-zinc-500 mt-0.5 font-mono">{productName}</div>
            </div>
          </div>
        </div>

        {/* Nav */}
        <nav className="relative flex-1 overflow-y-auto py-4">
          {nav.map((section) => (
            <div key={section.label} className="mb-5">
              <div className="px-5 text-[9px] tracking-[0.3em] text-zinc-600 mb-2 font-mono">{section.label}</div>
              <ul className="px-2.5 space-y-0.5">
                {section.items.map((it) => (
                  <li key={it.id}>
                    <button
                      data-testid={`nav-${it.id}`}
                      className={`group relative w-full flex items-center gap-3 px-3 py-2 rounded-md text-[13px] transition-all ${
                        it.active
                          ? "text-white"
                          : "text-zinc-400 hover:text-white hover:bg-white/[0.04]"
                      }`}
                      style={
                        it.active
                          ? {
                              background: `linear-gradient(90deg, ${accent.hex}25 0%, ${accent.hex}08 60%, transparent 100%)`,
                              boxShadow: `inset 0 0 0 1px ${accent.hex}40, 0 4px 18px -8px ${accent.hex}80`,
                            }
                          : undefined
                      }
                    >
                      {/* Left rail highlight */}
                      {it.active && (
                        <span
                          aria-hidden
                          className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r"
                          style={{
                            background: `linear-gradient(180deg, ${accent.hex} 0%, ${accent.hex}66 100%)`,
                            boxShadow: `0 0 8px ${accent.hex}, 0 0 14px ${accent.hex}80`,
                          }}
                        />
                      )}
                      <span
                        className={`w-5 h-5 grid place-items-center text-[12px] ${it.active ? "" : "opacity-70 group-hover:opacity-100"}`}
                        style={it.active ? { color: accent.hex, filter: `drop-shadow(0 0 6px ${accent.hex}aa)` } : undefined}
                      >
                        {it.icon}
                      </span>
                      <span className="flex-1 text-left tracking-tight">{it.label}</span>
                      {it.badge != null && (
                        <span
                          className="text-[9px] px-1.5 py-0.5 rounded-sm font-mono tabular-nums"
                          style={
                            it.active
                              ? { background: `${accent.hex}30`, color: "#fff", boxShadow: `inset 0 0 0 1px ${accent.hex}55` }
                              : { background: "rgba(255,255,255,0.06)", color: "rgb(161 161 170)" }
                          }
                        >
                          {it.badge}
                        </span>
                      )}
                      {it.dot && (
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ background: accent.hex, boxShadow: `0 0 8px ${accent.hex}, 0 0 14px ${accent.hex}80` }}
                        />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* System status footer */}
        <div className="relative px-5 py-3.5 border-t border-white/5 bg-black/20 backdrop-blur-sm">
          <div className="flex items-center justify-between text-[10px]">
            <div className="flex items-center gap-2 text-emerald-400 font-mono tracking-wider">
              <span className="relative flex w-1.5 h-1.5">
                <span className="absolute inset-0 rounded-full bg-emerald-400 animate-ping opacity-60" />
                <span className="relative w-1.5 h-1.5 rounded-full bg-emerald-400" />
              </span>
              SYSTEM ONLINE
            </div>
            <div className="text-zinc-600 font-mono">v2.4.1</div>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1">
            {[78, 92, 64].map((v, i) => (
              <div key={i} className="space-y-0.5">
                <div className="text-[8px] text-zinc-600 font-mono tracking-wider">
                  {["CPU", "MEM", "I/O"][i]}
                </div>
                <div className="h-1 bg-white/[0.05] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${v}%`,
                      background: `linear-gradient(90deg, ${accent.hex}, ${accent.hex}88)`,
                      boxShadow: `0 0 6px ${accent.hex}80`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Hub-strip — global hub-velger (OS-style menu bar) */}
        <div
          className="relative flex items-center gap-1 px-6 h-10 shrink-0"
          style={{
            background: "linear-gradient(180deg, #0a0a0d 0%, #050507 100%)",
            boxShadow: "inset 0 -1px 0 rgba(255,255,255,0.04)",
          }}
        >
          {/* Faint scanline texture */}
          <div
            aria-hidden
            className="absolute inset-0 pointer-events-none opacity-[0.05]"
            style={{ backgroundImage: "repeating-linear-gradient(180deg, rgba(255,255,255,0.6) 0px, rgba(255,255,255,0.6) 1px, transparent 1px, transparent 3px)" }}
          />
          <div className="text-[9px] tracking-[0.25em] text-zinc-500 font-mono uppercase mr-3 relative z-10">HUB</div>
          {HUBS.map((h) => {
            const isActive = activeHub === h.key;
            return (
              <button
                key={h.key}
                className="relative flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[10px] font-mono tracking-[0.1em] uppercase transition-all z-10"
                style={{
                  color: isActive ? "#ffffff" : "rgba(244,244,245,0.55)",
                  background: isActive ? `linear-gradient(180deg, ${h.color}ee 0%, ${h.color}aa 100%)` : "transparent",
                  boxShadow: isActive
                    ? `inset 0 0 0 1px ${h.color}, 0 0 14px -2px ${h.color}cc, inset 0 1px 0 rgba(255,255,255,0.18)`
                    : "none",
                }}
                onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.background = "rgba(255,255,255,0.05)"; }}
                onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.background = "transparent"; }}
                data-testid={`hub-tab-${h.key}`}
              >
                <span className="text-[12px]" style={{ color: isActive ? "#fff" : h.color }}>{h.icon}</span>
                <span className="font-semibold">{h.label}</span>
                {isActive && (
                  <span
                    aria-hidden
                    className="absolute -bottom-px left-2 right-2 h-px"
                    style={{ background: "#fff", boxShadow: `0 0 8px ${h.color}` }}
                  />
                )}
              </button>
            );
          })}

          {/* Right side — workspace + env + source filter */}
          <div className="ml-auto flex items-center gap-3 text-[9px] font-mono tracking-[0.2em] uppercase relative z-10">
            <span className="text-zinc-500">WORKSPACE: <span className="text-zinc-200">ROYAL TAN</span></span>
            <span className="text-zinc-700">│</span>
            <span className="text-zinc-500">ENV: <span className="text-emerald-400" style={{ textShadow: "0 0 6px rgba(16,185,129,0.6)" }}>● PROD</span></span>
            <span className="text-zinc-700">│</span>
            <button className="text-zinc-500 hover:text-zinc-200 transition flex items-center gap-1">
              SOURCE: <span className="text-zinc-200">ALLE KILDER</span>
              <span className="text-zinc-600">▾</span>
            </button>
          </div>
        </div>

        {/* Top bar */}
        <header
          className="relative px-8 py-3.5 flex items-center gap-6"
          style={{
            background: "linear-gradient(180deg, #ffffff 0%, #fafafa 100%)",
            boxShadow: "0 1px 0 rgba(0,0,0,0.04), 0 4px 24px -12px rgba(0,0,0,0.06)",
          }}
        >
          {/* Bottom hairline with accent gradient */}
          <div
            aria-hidden
            className="absolute left-0 right-0 bottom-0 h-px pointer-events-none"
            style={{
              background: `linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.06) 8%, rgba(0,0,0,0.06) 92%, transparent 100%)`,
            }}
          />
          <div
            aria-hidden
            className="absolute left-0 bottom-0 h-px pointer-events-none"
            style={{
              width: "180px",
              background: `linear-gradient(90deg, ${accent.hex}cc 0%, ${accent.hex}55 60%, transparent 100%)`,
              boxShadow: `0 0 12px ${accent.hex}80`,
            }}
          />

          <div className="flex-1 min-w-0 relative">
            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono tracking-wider uppercase">
              <span className="opacity-60">⌂</span>
              {pageCrumbs.map((c, i) => (
                <span key={i} className="flex items-center gap-1.5">
                  <span className="text-slate-300">/</span>
                  <span className={i === pageCrumbs.length - 1 ? "text-slate-700 font-semibold" : ""}>{c}</span>
                </span>
              ))}
              <span className="ml-2 text-slate-300">·</span>
              <span className="text-slate-400">ID: <span className="text-slate-600">RT-{(Math.abs(pageTitle.split("").reduce((a,c)=>a+c.charCodeAt(0),0)) % 9000 + 1000)}</span></span>
            </div>
            <div className="flex items-center gap-3 mt-1">
              <h1 className="text-[22px] font-semibold tracking-tight text-slate-900 leading-none">{pageTitle}</h1>
              <span
                className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.15em] font-mono font-semibold px-2.5 py-1 rounded-md"
                style={{
                  color: accent.hex,
                  background: `${accent.hex}10`,
                  boxShadow: `inset 0 0 0 1px ${accent.hex}30, 0 0 12px -4px ${accent.hex}80`,
                }}
              >
                <span className="relative flex w-1.5 h-1.5">
                  <span className="absolute inset-0 rounded-full animate-ping opacity-75" style={{ background: accent.hex }} />
                  <span className="relative w-1.5 h-1.5 rounded-full" style={{ background: accent.hex, boxShadow: `0 0 6px ${accent.hex}` }} />
                </span>
                {liveLabel}
              </span>
              <span className="text-[10px] text-slate-400 font-mono tracking-wider">
                <span className="text-emerald-600">●</span> 99.98% UPTIME
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{pageSubtitle}</div>
          </div>

          <div className="flex items-center gap-2.5 relative">
            {/* Clock + date in mono */}
            <div className="flex flex-col items-end mr-1">
              <div className="text-[11px] text-slate-700 font-mono font-semibold tabular-nums tracking-wider">
                <span className="text-slate-400">[</span>
                19:42:08
                <span className="text-slate-400">]</span>
              </div>
              <div className="text-[9px] text-slate-400 font-mono tracking-[0.15em] uppercase">FRE 24 APR 2026</div>
            </div>

            {/* Terminal-style search with kbd hint */}
            <div className="relative group">
              <input
                placeholder="Søk i systemet…"
                className="pl-8 pr-14 py-2 text-[13px] bg-slate-50/80 border border-slate-200 rounded-md w-64 font-mono placeholder:text-slate-400 focus:outline-none focus:bg-white transition-all"
                style={{
                  boxShadow: "inset 0 1px 2px rgba(0,0,0,0.03)",
                }}
                onFocus={(e) => { e.currentTarget.style.boxShadow = `inset 0 1px 2px rgba(0,0,0,0.03), 0 0 0 3px ${accent.hex}20, 0 0 0 1px ${accent.hex}80`; }}
                onBlur={(e) => { e.currentTarget.style.boxShadow = "inset 0 1px 2px rgba(0,0,0,0.03)"; }}
              />
              <span className="absolute left-2.5 top-2 text-slate-400 text-sm">⌕</span>
              <kbd className="absolute right-2 top-1.5 text-[9px] font-mono text-slate-400 bg-white border border-slate-200 rounded px-1.5 py-0.5 shadow-sm">
                ⌘K
              </kbd>
            </div>

            {/* Help button */}
            <button
              className="relative w-9 h-9 grid place-items-center rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition border border-transparent hover:border-slate-200 font-mono text-sm"
              data-testid="btn-help"
            >?</button>

            {/* Notifications with glow ring */}
            <button
              className="relative w-9 h-9 grid place-items-center rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition border border-transparent hover:border-slate-200"
              data-testid="btn-notif"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              {notifications > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 text-white text-[9px] rounded-full w-4 h-4 grid place-items-center font-bold font-mono"
                  style={{
                    background: "linear-gradient(135deg, #f43f5e, #e11d48)",
                    boxShadow: "0 0 0 2px white, 0 0 8px rgba(244, 63, 94, 0.6)",
                  }}
                >
                  {notifications}
                </span>
              )}
            </button>

            {/* Vertical divider */}
            <div className="w-px h-9 bg-gradient-to-b from-transparent via-slate-200 to-transparent mx-1" />

            {/* User chip with glow ring */}
            <div className="flex items-center gap-2.5 pr-1">
              <div className="relative">
                <div
                  className="w-9 h-9 rounded-md text-white text-xs grid place-items-center font-bold font-mono tracking-wider"
                  style={{
                    background: `linear-gradient(135deg, ${accent.hex} 0%, #18181b 120%)`,
                    boxShadow: `0 0 0 1px ${accent.hex}66, 0 4px 14px -4px ${accent.hex}aa`,
                  }}
                >
                  {user.initials}
                </div>
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white"
                  style={{ background: "#10b981", boxShadow: "0 0 6px #10b981" }}
                />
              </div>
              <div className="text-xs leading-tight">
                <div className="font-semibold text-slate-800 tracking-tight">{user.name}</div>
                <div className="text-slate-500 text-[10px] font-mono tracking-wider uppercase">{user.role}</div>
              </div>
              <span className="text-slate-300 text-xs ml-1">▾</span>
            </div>
          </div>
        </header>

        {/* Page action row */}
        {headerActions && (
          <div className="bg-white border-b border-slate-200 px-8 py-3 flex justify-end gap-2">{headerActions}</div>
        )}

        {/* Content */}
        <main className="flex-1 px-8 py-6 space-y-6">{children}</main>
      </div>
    </div>
  );
}

export function KpiCard({
  label, value, sub, delta, deltaTone = "up", icon, accent,
}: {
  label: string; value: string; sub?: string; delta?: string; deltaTone?: "up" | "down" | "neutral"; icon?: ReactNode; accent: NerveAccent;
}) {
  const toneClass = deltaTone === "up" ? "text-emerald-600" : deltaTone === "down" ? "text-rose-600" : "text-slate-500";
  const arrow = deltaTone === "up" ? "↗" : deltaTone === "down" ? "↘" : "→";
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-4 relative overflow-hidden">
      <div className={`absolute left-0 top-0 bottom-0 w-1 ${accent.bg}`} />
      <div className="flex items-start justify-between mb-3">
        <div className="text-[10px] tracking-[0.15em] text-slate-500 uppercase">{label}</div>
        {icon && <div className={`w-8 h-8 grid place-items-center rounded-md ${accent.soft} ${accent.text}`}>{icon}</div>}
      </div>
      <div className="text-2xl font-semibold text-slate-900 leading-none">{value}</div>
      {sub && <div className="text-[11px] text-slate-500 mt-1">{sub}</div>}
      {delta && (
        <div className={`text-[11px] mt-3 ${toneClass}`}>
          {arrow} <span className="font-semibold">{delta}</span>
        </div>
      )}
    </div>
  );
}

export function AiInsightRow({
  title = "AI-innsikt — Dagens anbefalinger",
  updated = "OPPDATERT 08:45",
  items,
}: {
  title?: string; updated?: string;
  items: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub?: string }[];
}) {
  const toneCfg = {
    kritisk: { color: "text-rose-600", icon: "⚠", bg: "bg-rose-50" },
    mulighet: { color: "text-emerald-600", icon: "↗", bg: "bg-emerald-50" },
    advarsel: { color: "text-amber-600", icon: "!", bg: "bg-amber-50" },
  } as const;
  return (
    <div className="bg-white rounded-lg border border-slate-200 p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-md bg-blue-50 text-blue-600 grid place-items-center text-sm">◇</div>
          <div className="font-semibold text-slate-800 text-sm">{title}</div>
        </div>
        <div className="text-[10px] tracking-wider text-slate-400">{updated}</div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {items.map((it, i) => (
          <div key={i} className="border border-slate-200 rounded-md p-3">
            <div className="flex items-start gap-2 mb-1">
              <div className={`w-5 h-5 rounded ${toneCfg[it.tone].bg} ${toneCfg[it.tone].color} grid place-items-center text-[11px] shrink-0`}>{toneCfg[it.tone].icon}</div>
              <div className={`text-[10px] tracking-[0.15em] uppercase font-semibold ${toneCfg[it.tone].color}`}>{it.label}</div>
            </div>
            <div className="text-sm font-medium text-slate-800 leading-snug">{it.text}</div>
            {it.sub && <div className="text-[11px] text-slate-500 mt-1">{it.sub}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Card({ title, subtitle, action, children, className = "" }: { title?: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`bg-white rounded-lg border border-slate-200 ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div>
            {title && <div className="font-semibold text-slate-800 text-sm">{title}</div>}
            {subtitle && <div className="text-[11px] text-slate-500 mt-0.5">{subtitle}</div>}
          </div>
          {action}
        </div>
      )}
      <div className="p-5">{children}</div>
    </div>
  );
}

export function Sparkline({ data, color = "#2563EB", height = 32 }: { data: number[]; color?: string; height?: number }) {
  const w = 80, max = Math.max(...data), min = Math.min(...data);
  const range = max - min || 1;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${height - ((v - min) / range) * height}`).join(" ");
  return (
    <svg width={w} height={height} className="overflow-visible">
      <polyline fill="none" stroke={color} strokeWidth="1.5" points={pts} />
    </svg>
  );
}

export function LineChart({ series, height = 200, color = "#2563EB", labels }: { series: number[]; height?: number; color?: string; labels?: string[] }) {
  const w = 600;
  const max = Math.max(...series), min = Math.min(...series);
  const range = max - min || 1;
  const pts = series.map((v, i) => `${(i / (series.length - 1)) * w},${height - ((v - min) / range) * (height - 30) - 10}`).join(" ");
  const area = `${pts} ${w},${height} 0,${height}`;
  return (
    <svg viewBox={`0 0 ${w} ${height + 20}`} className="w-full">
      <defs>
        <linearGradient id={`lg-${color.slice(1)}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.18" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={area} fill={`url(#lg-${color.slice(1)})`} />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" />
      {labels && (
        <g className="text-[9px] fill-slate-400">
          {labels.map((l, i) => (
            <text key={i} x={(i / (labels.length - 1)) * w} y={height + 14} textAnchor="middle">{l}</text>
          ))}
        </g>
      )}
    </svg>
  );
}

export function Bars({ data, color = "#2563EB", labels, height = 140, highlight = -1 }: { data: number[]; color?: string; labels?: string[]; height?: number; highlight?: number }) {
  const max = Math.max(...data) || 1;
  return (
    <div className="w-full">
      <div className="flex items-end gap-2" style={{ height }}>
        {data.map((v, i) => (
          <div key={i} className="flex-1 flex flex-col items-center justify-end">
            <div
              className="w-full rounded-t-sm transition"
              style={{
                height: `${(v / max) * 100}%`,
                background: i === highlight ? "#F59E0B" : color,
                opacity: i === highlight ? 1 : 0.9,
              }}
            />
          </div>
        ))}
      </div>
      {labels && (
        <div className="flex gap-2 mt-2">
          {labels.map((l, i) => (
            <div key={i} className="flex-1 text-center text-[10px] text-slate-500">{l}</div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Donut({ value, label, sub, color = "#2563EB", size = 140 }: { value: number; label: string; sub?: string; color?: string; size?: number }) {
  const r = size / 2 - 12, c = 2 * Math.PI * r;
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="#E5E7EB" strokeWidth="10" fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth="10" fill="none" strokeDasharray={`${(value / 100) * c} ${c}`} strokeLinecap="round" />
      </svg>
      <div className="absolute text-center">
        <div className="text-xl font-semibold text-slate-900 leading-none">{label}</div>
        {sub && <div className="text-[10px] text-slate-500 mt-0.5 tracking-wider uppercase">{sub}</div>}
      </div>
    </div>
  );
}

export function StatusPill({ tone, children }: { tone: "ok" | "warn" | "crit" | "info" | "neutral"; children: ReactNode }) {
  const map = {
    ok: "bg-emerald-50 text-emerald-700",
    warn: "bg-amber-50 text-amber-700",
    crit: "bg-rose-50 text-rose-700",
    info: "bg-blue-50 text-blue-700",
    neutral: "bg-slate-100 text-slate-600",
  };
  return <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${map[tone]}`}>{children}</span>;
}
