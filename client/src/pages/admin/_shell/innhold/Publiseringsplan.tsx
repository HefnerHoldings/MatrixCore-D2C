import { useMemo, useState } from "react";
import { Link } from "wouter";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS } from "../shared/_shell";
import { useHubFromQuery, navForHub, type HubName } from "../shared/useHubContext";
import {
  useContentPlans,
  useContentPlanDetail,
  useMarketingCalendarEvents,
  formatRelative,
  type MarketingCalendarEvent,
  type MarketingCalendarEventType,
} from "@/hooks/useAdminApi";

const HUB_ACCENT: Record<HubName, keyof typeof ACCENTS> = {
  matrixcore: "cyan",
  nettbutikk: "blue",
  innhold: "violet",
  marked: "pink",
  koblinger: "emerald",
};

const HUB_CRUMB: Record<HubName, string> = {
  matrixcore: "MatrixCore",
  nettbutikk: "Nettbutikk",
  innhold: "Innhold & SEO",
  marked: "Marked & vekst",
  koblinger: "Koblinger",
};

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

// Task #2115 — én farge-skala per event-type. Brukes i kalender-cellene,
// chips-velgeren og "Kommende"-listen.
const TYPE_STYLE: Record<MarketingCalendarEventType, { bg: string; text: string; dot: string; label: string }> = {
  content:    { bg: "bg-violet-100",  text: "text-violet-700",  dot: "bg-violet-500",  label: "Innhold" },
  ad_flight:  { bg: "bg-amber-100",   text: "text-amber-700",   dot: "bg-amber-500",   label: "Annonse-flight" },
  message:    { bg: "bg-sky-100",     text: "text-sky-700",     dot: "bg-sky-500",     label: "Melding" },
  live:       { bg: "bg-rose-100",    text: "text-rose-700",    dot: "bg-rose-500",    label: "Live" },
  experiment: { bg: "bg-emerald-100", text: "text-emerald-700", dot: "bg-emerald-500", label: "Eksperiment" },
  campaign:   { bg: "bg-pink-100",    text: "text-pink-700",    dot: "bg-pink-500",    label: "Kampanje" },
};

const ALL_TYPES: MarketingCalendarEventType[] = ["content", "ad_flight", "message", "live", "experiment", "campaign"];

function statusInfo(s: string): { tone: "ok" | "warn" | "crit" | "info" | "neutral"; label: string } {
  switch (s) {
    case "published": return { tone: "ok", label: "Publisert" };
    case "ready": return { tone: "ok", label: "Klar" };
    case "active": return { tone: "ok", label: "Aktiv" };
    case "live": return { tone: "ok", label: "Live" };
    case "sent": return { tone: "ok", label: "Sendt" };
    case "completed": return { tone: "ok", label: "Fullført" };
    case "ended": return { tone: "neutral", label: "Avsluttet" };
    case "generating":
    case "sending":
      return { tone: "info", label: s === "generating" ? "Genererer" : "Sender" };
    case "review": return { tone: "warn", label: "Vurdering" };
    case "draft":
    case "planned":
    case "scheduled":
      return { tone: "neutral", label: s === "draft" ? "Utkast" : s === "scheduled" ? "Planlagt" : "Planlagt" };
    case "paused": return { tone: "warn", label: "Pauset" };
    case "failed": return { tone: "crit", label: "Feilet" };
    default: return { tone: "neutral", label: s };
  }
}

const ukedager = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];

function buildCalendarGrid(year: number, month: number, events: MarketingCalendarEvent[]) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const firstWeekday = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const daysInPrev = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();

  const cells: Array<{ d: number; mute?: boolean; today?: boolean; key: string; events: MarketingCalendarEvent[] }> = [];

  for (let i = 0; i < firstWeekday; i++) {
    const d = daysInPrev - firstWeekday + 1 + i;
    cells.push({ d, mute: true, key: `prev-${d}`, events: [] });
  }

  const today = new Date();
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  // Et event vises på alle dager mellom start og slutt (inkl. begge ender);
  // single-day-events (uten end) vises bare på start-dagen.
  const eventsByDay: Map<number, MarketingCalendarEvent[]> = new Map();
  const monthStart = new Date(Date.UTC(year, month - 1, 1)).getTime();
  // Eksklusiv øvre grense = midnatt 1. i neste måned, så hele siste dag inkluderes.
  const monthEndExclusive = new Date(Date.UTC(year, month, 1)).getTime();
  for (const ev of events) {
    const startMs = new Date(ev.start).getTime();
    const endMs = ev.end ? new Date(ev.end).getTime() : startMs;
    const lo = Math.max(startMs, monthStart);
    const hi = Math.min(endMs, monthEndExclusive - 1);
    if (hi < lo) continue;
    const startDay = new Date(lo).getUTCDate();
    const endDay = new Date(hi).getUTCDate();
    for (let d = startDay; d <= endDay; d++) {
      const arr = eventsByDay.get(d) ?? [];
      arr.push(ev);
      eventsByDay.set(d, arr);
    }
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const cellDate = new Date(Date.UTC(year, month - 1, d));
    const isToday = cellDate.getTime() === todayUtc.getTime();
    cells.push({ d, today: isToday, key: `cur-${d}`, events: eventsByDay.get(d) ?? [] });
  }

  let trail = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ d: trail, mute: true, key: `next-${trail}`, events: [] });
    trail += 1;
  }

  return cells;
}

const NB_MONTHS = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

function EventChip({ ev, testId, onOpen }: { ev: MarketingCalendarEvent; testId: string; onOpen: (ev: MarketingCalendarEvent) => void }) {
  const style = TYPE_STYLE[ev.type];
  const overdueRing = ev.overdue ? "ring-1 ring-red-400" : "";
  return (
    <button
      type="button"
      onClick={() => onOpen(ev)}
      className={`w-full text-left text-[10px] px-1.5 py-0.5 rounded truncate flex items-center gap-1 ${style.bg} ${style.text} ${overdueRing} hover:opacity-90`}
      title={`${style.label}: ${ev.title}${ev.overdue ? " (forsinket)" : ""}`}
      data-testid={testId}
    >
      {ev.overdue && <span className="text-red-600 font-bold">!</span>}
      <span className="truncate">{ev.title}</span>
    </button>
  );
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const date = `${d.getUTCDate()}. ${NB_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const time = `${d.getUTCHours().toString().padStart(2, "0")}:${d.getUTCMinutes().toString().padStart(2, "0")}`;
  return `${date} kl. ${time}`;
}

function EventDrawer({ ev, onClose }: { ev: MarketingCalendarEvent | null; onClose: () => void }) {
  if (!ev) return null;
  const style = TYPE_STYLE[ev.type];
  const status = statusInfo(ev.status);
  return (
    <div className="fixed inset-0 z-50" data-testid="drawer-event">
      <div
        className="absolute inset-0 bg-slate-900/30"
        onClick={onClose}
        data-testid="drawer-event-backdrop"
        aria-hidden
      />
      <div className="absolute right-0 top-0 h-full w-full max-w-md bg-white shadow-xl flex flex-col">
        <div className="flex items-start justify-between px-5 py-4 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] tracking-wider uppercase text-slate-500">
              <span className={`w-2 h-2 rounded-full ${style.dot}`} />
              <span data-testid="drawer-event-type">{style.label}</span>
            </div>
            <div className="mt-1 text-[16px] font-semibold text-slate-900 truncate" data-testid="drawer-event-title">
              {ev.title}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-xl leading-none px-2 -mr-2"
            aria-label="Lukk"
            data-testid="btn-drawer-close"
          >
            ×
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 text-[13px]">
          <div className="flex items-center gap-2">
            <StatusPill tone={status.tone}>{status.label}</StatusPill>
            {ev.overdue && (
              <span className="text-[11px] font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded" data-testid="drawer-event-overdue">
                FORSINKET
              </span>
            )}
          </div>
          {ev.sub && (
            <div className="text-slate-600" data-testid="drawer-event-sub">{ev.sub}</div>
          )}
          <div className="grid grid-cols-1 gap-3">
            <div>
              <div className="text-[10px] tracking-wider uppercase text-slate-500">Start</div>
              <div className="font-medium text-slate-800 mt-0.5" data-testid="drawer-event-start">{formatDateTime(ev.start)}</div>
            </div>
            {ev.end && (
              <div>
                <div className="text-[10px] tracking-wider uppercase text-slate-500">Slutt</div>
                <div className="font-medium text-slate-800 mt-0.5" data-testid="drawer-event-end">{formatDateTime(ev.end)}</div>
              </div>
            )}
          </div>
        </div>
        {ev.link && (
          <div className="px-5 py-3 border-t border-slate-100">
            <Link
              href={ev.link}
              className="block w-full text-center text-sm bg-slate-900 text-white rounded-md px-3 py-2 hover:bg-slate-700"
              data-testid="link-drawer-detail"
            >
              Åpne detaljer →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Publiseringsplan() {
  const hub = useHubFromQuery() ?? "innhold";
  const accent = ACCENTS[HUB_ACCENT[hub]];

  const plansQ = useContentPlans();

  const today = new Date();
  const targetYear = today.getUTCFullYear();
  const targetMonth = today.getUTCMonth() + 1;

  const allPlans = useMemo(() => plansQ.data ?? [], [plansQ.data]);
  const currentPlan = useMemo(() => {
    return allPlans.find((p) => p.year === targetYear && p.month === targetMonth)
      ?? [...allPlans].sort((a, b) => (b.year - a.year) * 12 + (b.month - a.month))[0]
      ?? null;
  }, [allPlans, targetYear, targetMonth]);

  const planQ = useContentPlanDetail(currentPlan?.id);

  // Task #2119 — la brukeren bla mellom måneder. Default = inneværende måned.
  const [display, setDisplay] = useState<{ year: number; month: number }>(() => ({ year: targetYear, month: targetMonth }));
  const displayYear = display.year;
  const displayMonth = display.month;
  const shiftMonth = (delta: number) => {
    setDisplay((prev) => {
      const idx = prev.year * 12 + (prev.month - 1) + delta;
      return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
    });
  };
  const goToday = () => setDisplay({ year: targetYear, month: targetMonth });
  const isCurrentMonth = displayYear === targetYear && displayMonth === targetMonth;

  // Task #2115 — aggregerte events fra alle markedsførings-kanaler.
  const eventsQ = useMarketingCalendarEvents(displayYear, displayMonth);
  const allEvents = useMemo(() => eventsQ.data?.events ?? [], [eventsQ.data]);

  // Task #2120 — drawer for event-detaljer i samme side.
  const [openEvent, setOpenEvent] = useState<MarketingCalendarEvent | null>(null);

  // Type-filter chips (alle på som default).
  const [activeTypes, setActiveTypes] = useState<Set<MarketingCalendarEventType>>(
    () => new Set<MarketingCalendarEventType>(ALL_TYPES),
  );
  const toggleType = (t: MarketingCalendarEventType) => {
    setActiveTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t); else next.add(t);
      return next;
    });
  };

  const events = useMemo(() => allEvents.filter((e) => activeTypes.has(e.type)), [allEvents, activeTypes]);

  // Antall per type for chip-badges.
  const countsByType = useMemo(() => {
    const map = new Map<MarketingCalendarEventType, number>();
    for (const e of allEvents) map.set(e.type, (map.get(e.type) ?? 0) + 1);
    return map;
  }, [allEvents]);

  const cells = useMemo(() => buildCalendarGrid(displayYear, displayMonth, events), [displayYear, displayMonth, events]);

  const stats = useMemo(() => {
    const now = today.getTime();
    const sevenDaysAhead = now + 7 * 86400000;
    let plannedNext7 = 0;
    let publishedLast7 = 0;
    let overdue = 0;
    for (const ev of events) {
      const dt = new Date(ev.start).getTime();
      if (dt >= now && dt <= sevenDaysAhead && !["published", "sent", "active", "live", "completed", "ended"].includes(ev.status)) plannedNext7 += 1;
      if (dt >= now - 7 * 86400000 && dt < now && ["published", "sent", "completed", "ended"].includes(ev.status)) publishedLast7 += 1;
      if (ev.overdue) overdue += 1;
    }
    return { plannedNext7, publishedLast7, overdue, total: events.length };
  }, [events]);

  const upcoming = useMemo(() => {
    const now = today.getTime();
    return [...events]
      .filter((ev) => new Date(ev.start).getTime() >= now - 86400000)
      .sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())
      .slice(0, 8);
  }, [events]);

  // Capacity per uke fra content-plan-items (fortsatt en innholds-metric).
  const planItems = planQ.data?.items ?? [];
  const capacity = useMemo(() => {
    const now = today;
    const weeks: { label: string; planlagt: number; ledig: number }[] = [];
    for (let w = 0; w < 4; w++) {
      const start = new Date(now);
      start.setDate(start.getDate() + w * 7);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const planlagt = planItems.filter((it) => {
        const t = new Date(it.publishDate).getTime();
        return t >= start.getTime() && t < end.getTime() && it.status !== "published";
      }).length;
      const target = 16;
      weeks.push({
        label: `Uke ${getISOWeek(start)}`,
        planlagt,
        ledig: Math.max(0, target - planlagt),
      });
    }
    return weeks;
  }, [planItems]);

  const aiInsights = (eventsQ.isSuccess) ? (() => {
    const arr: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub?: string; testId?: string }[] = [];
    if (stats.overdue > 0) {
      arr.push({
        tone: "advarsel",
        label: "FORSINKELSER",
        text: `${stats.overdue} markedsførings-events har passert tidspunktet uten å være aktive`,
        sub: "Sjekk annonse-flighter, planlagte sendinger og innhold som ikke har gått live.",
        testId: "ai-plan-0",
      });
    }
    if (stats.plannedNext7 > 0) {
      arr.push({
        tone: "mulighet",
        label: "NESTE 7 DAGER",
        text: `${stats.plannedNext7} markedsførings-events er planlagt de neste 7 dagene`,
        sub: currentPlan?.notes ?? "På tvers av innhold, annonser, meldinger og live.",
        testId: "ai-plan-1",
      });
    }
    return arr;
  })() : [];

  return (
    <NerveShell
      activeHub={hub}
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={[HUB_CRUMB[hub], "Markedsføringskalender"]}
      pageTitle="Markedsføringskalender"
      pageSubtitle="Innhold, annonser, meldinger, live og eksperimenter — på tvers av kanaler"
      nav={navForHub(hub, "kalender")}
      accent={accent}
      headerActions={
        <>
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden text-[12px]">
            <button className={`px-3 py-1.5 ${accent.bg} text-white`} data-testid="btn-view-month">Måned</button>
            <button className="px-3 py-1.5 bg-white text-slate-600 hover:bg-slate-50" data-testid="btn-view-week">Uke</button>
          </div>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-schedule-content">+ Planlegg innhold</button>
        </>
      }
    >
      <EventDrawer ev={openEvent} onClose={() => setOpenEvent(null)} />
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-plan-heading">
          Markedsføringskalender — {NB_MONTHS[displayMonth - 1]} {displayYear}
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-plan-sub">
          {eventsQ.isSuccess
            ? `${stats.total} events synlige · ${stats.plannedNext7} planlagt neste 7 dager${stats.overdue > 0 ? ` · ${stats.overdue} forsinket` : ""}.`
            : eventsQ.isError
              ? "Kunne ikke hente kalender-events."
              : "Henter kalender-events…"}
        </div>
      </div>

      {/* Type-filter chips */}
      <div className="flex flex-wrap gap-2" data-testid="row-type-filters">
        {ALL_TYPES.map((t) => {
          const style = TYPE_STYLE[t];
          const active = activeTypes.has(t);
          const c = countsByType.get(t) ?? 0;
          return (
            <button
              key={t}
              onClick={() => toggleType(t)}
              className={`text-[12px] px-3 py-1.5 rounded-full border inline-flex items-center gap-2 transition ${active ? `${style.bg} ${style.text} border-transparent` : "bg-white text-slate-500 border-slate-200 hover:border-slate-300"}`}
              data-testid={`chip-type-${t}`}
              aria-pressed={active}
            >
              <span className={`w-2 h-2 rounded-full ${style.dot}`} />
              {style.label}
              <span className={`tabular-nums ${active ? "opacity-70" : "text-slate-400"}`}>{c}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="PLANLAGT 7d" value={eventsQ.isSuccess ? String(stats.plannedNext7) : "—"} sub="kommende events" icon="▤" />
        <KpiCard accent={accent} label="PUBLISERT 7d" value={eventsQ.isSuccess ? String(stats.publishedLast7) : "—"} sub="siste uke" icon="✓" />
        <KpiCard accent={accent} label="FORSINKEDE" value={eventsQ.isSuccess ? String(stats.overdue) : "—"} sub="over tidspunkt" deltaTone={stats.overdue > 0 ? "down" : "neutral"} icon="!" />
        <KpiCard accent={accent} label="TOTALT I FILTER" value={eventsQ.isSuccess ? String(stats.total) : "—"} sub="alle valgte typer" icon="◎" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
      <Card
        title={`Kalender — ${NB_MONTHS[displayMonth - 1]} ${displayYear}`}
        subtitle="Måneds-visning · klikk på event for detaljer"
        className="col-span-12"
        action={
          <div className="flex items-center gap-3 flex-wrap">
            <div className="inline-flex items-center gap-1">
              <button
                onClick={() => shiftMonth(-1)}
                className="w-7 h-7 grid place-items-center rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                aria-label="Forrige måned"
                data-testid="btn-prev-month"
              >
                ‹
              </button>
              <div
                className="text-[12px] font-semibold text-slate-700 min-w-[110px] text-center tabular-nums"
                data-testid="text-current-month"
              >
                {NB_MONTHS[displayMonth - 1]} {displayYear}
              </div>
              <button
                onClick={() => shiftMonth(1)}
                className="w-7 h-7 grid place-items-center rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                aria-label="Neste måned"
                data-testid="btn-next-month"
              >
                ›
              </button>
              {!isCurrentMonth && (
                <button
                  onClick={goToday}
                  className="ml-1 text-[11px] px-2 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                  data-testid="btn-today"
                >
                  I dag
                </button>
              )}
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 flex-wrap">
              {ALL_TYPES.map((t) => (
                <span key={t} className="flex items-center gap-1.5">
                  <span className={`w-2.5 h-2.5 rounded ${TYPE_STYLE[t].dot}`} />
                  {TYPE_STYLE[t].label}
                </span>
              ))}
            </div>
          </div>
        }
      >
        {eventsQ.isLoading && <StateNote testId="state-events-loading">Henter kalender-events…</StateNote>}
        {eventsQ.isError && <StateNote testId="state-events-error">Kunne ikke hente events: {String((eventsQ.error as Error).message)}</StateNote>}
        {eventsQ.isSuccess && (
          <div className="grid grid-cols-7 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden">
            {ukedager.map((u) => (
              <div key={u} className="bg-slate-50 text-[10px] tracking-wider uppercase text-slate-500 font-semibold py-2 text-center">
                {u}
              </div>
            ))}
            {cells.map((day, i) => (
              <div
                key={day.key}
                className={`min-h-[100px] p-1.5 ${day.mute ? "bg-slate-50/60" : "bg-white"} ${day.today ? "ring-2 ring-violet-500 ring-inset" : ""}`}
                data-testid={`day-cell-${i}`}
              >
                <div className={`text-[11px] font-semibold mb-1 ${day.mute ? "text-slate-400" : day.today ? "text-violet-600" : "text-slate-700"}`}>
                  {day.d}
                  {day.today && <span className="ml-1 text-[9px] tracking-wider uppercase text-violet-600">i dag</span>}
                </div>
                <div className="space-y-1">
                  {day.events.slice(0, 3).map((ev, j) => (
                    <EventChip key={`${ev.id}-${j}`} ev={ev} testId={`day-item-${i}-${j}`} onOpen={setOpenEvent} />
                  ))}
                  {day.events.length > 3 && (
                    <div className="text-[10px] text-slate-500 px-1.5">+{day.events.length - 3} flere</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Card
          title="Kommende markedsføring"
          subtitle="Neste events fra kalenderen"
          className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-upcoming">Se alle →</button>}
        >
          {eventsQ.isLoading && <StateNote testId="state-coming-loading">Henter…</StateNote>}
          {eventsQ.isError && <StateNote testId="state-coming-error">Kunne ikke hente kommende events.</StateNote>}
          {eventsQ.isSuccess && upcoming.length === 0 && (
            <StateNote testId="state-coming-empty">Ingen kommende events i valgte filtre.</StateNote>
          )}
          {eventsQ.isSuccess && upcoming.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {upcoming.map((ev) => {
                const style = TYPE_STYLE[ev.type];
                const status = statusInfo(ev.status);
                const dt = new Date(ev.start);
                const datoStr = `${dt.getUTCDate()}. ${NB_MONTHS[dt.getUTCMonth()].slice(0, 3)}`;
                const tidStr = dt.getUTCHours().toString().padStart(2, "0") + ":" + dt.getUTCMinutes().toString().padStart(2, "0");
                const inner = (
                  <>
                    <div className="text-[11px] font-mono text-slate-500 w-16 shrink-0 leading-tight">
                      <div className="font-semibold text-slate-700">{datoStr}</div>
                      <div>{tidStr}</div>
                    </div>
                    <div className={`w-6 h-6 rounded grid place-items-center text-[11px] shrink-0 ${style.bg} ${style.text}`}>
                      ●
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-800 truncate">{ev.title}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {style.label}{ev.sub ? ` · ${ev.sub}` : ""}
                        {ev.overdue && <span className="ml-2 text-red-600 font-semibold">FORSINKET</span>}
                      </div>
                    </div>
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                  </>
                );
                return (
                  <li key={ev.id} data-testid={`row-coming-${ev.id}`}>
                    <button
                      type="button"
                      onClick={() => setOpenEvent(ev)}
                      className="w-full py-2.5 flex items-center gap-3 hover:bg-slate-50 -mx-3 px-3 rounded text-left"
                    >
                      {inner}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card
          title="Innholds-kapasitet per uke"
          subtitle="Neste 4 uker — planlagt vs ledig (mål 16/uke)"
          className="col-span-6"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-violet-500" />Planlagt</span>
              <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-slate-300" />Ledig</span>
            </div>
          }
        >
          {planQ.isSuccess && capacity.length > 0 && (
            <>
              <div className="space-y-3">
                {capacity.map((u, i) => {
                  const total = u.planlagt + u.ledig;
                  const pct = total > 0 ? (u.planlagt / total) * 100 : 0;
                  return (
                    <div key={u.label} data-testid={`row-capacity-${i}`}>
                      <div className="flex justify-between text-[11px] mb-1">
                        <span className="font-semibold text-slate-700">{u.label}</span>
                        <span className="text-slate-500">
                          <span className="font-semibold text-slate-700 tabular-nums">{u.planlagt}</span> planlagt ·{" "}
                          <span className="tabular-nums">{u.ledig}</span> ledig
                        </span>
                      </div>
                      <div className="h-3 rounded-full bg-slate-100 overflow-hidden flex">
                        <div className="h-full bg-violet-500" style={{ width: `${pct}%` }} />
                        <div className="h-full bg-slate-300" style={{ width: `${100 - pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100">
                <Bars data={capacity.map((c) => c.planlagt)} color={accent.hex} labels={capacity.map((c) => c.label)} height={80} />
              </div>
            </>
          )}
          {!planQ.isSuccess && <StateNote testId="state-cap-loading">Henter kapasitet…</StateNote>}
        </Card>

        {currentPlan && (
          <Card title="Innholds-plan-detaljer" subtitle={`Sist oppdatert ${formatRelative(currentPlan.createdAt)}`} className="col-span-12">
            <div className="grid grid-cols-4 gap-4 text-[12px]">
              <div>
                <div className="text-[10px] tracking-wider uppercase text-slate-500">Status</div>
                <div className="font-semibold text-slate-800 mt-0.5">{currentPlan.status}</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider uppercase text-slate-500">Planlagte artikler</div>
                <div className="font-semibold text-slate-800 mt-0.5">{currentPlan.totalArticles ?? "—"}</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider uppercase text-slate-500">Godkjent</div>
                <div className="font-semibold text-slate-800 mt-0.5">{currentPlan.approvedAt ? formatRelative(currentPlan.approvedAt) : "Ikke godkjent"}</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider uppercase text-slate-500">Måned</div>
                <div className="font-semibold text-slate-800 mt-0.5">{NB_MONTHS[displayMonth - 1]} {displayYear}</div>
              </div>
            </div>
            {currentPlan.notes && (
              <div className="mt-4 pt-3 border-t border-slate-100 text-[12px] text-slate-600 leading-relaxed">
                {currentPlan.notes}
              </div>
            )}
          </Card>
        )}
      </div>
    </NerveShell>
  );
}

function getISOWeek(date: Date): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}
