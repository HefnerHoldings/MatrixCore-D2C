import { useMemo } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, Bars, StatusPill, ACCENTS } from "./_shell";
import { useHubFromQuery, navForHub, type HubName } from "./useHubContext";
import { useContentPlans, useContentPlanDetail, formatRelative, type ContentPlanItem } from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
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

const trackStyle: Record<string, { bg: string; text: string; label: string }> = {
  pillar:   { bg: "bg-violet-100", text: "text-violet-700", label: "Pilar" },
  cluster:  { bg: "bg-pink-100",   text: "text-pink-700",   label: "Cluster" },
  evergreen: { bg: "bg-cyan-100",  text: "text-cyan-700",   label: "Evergreen" },
  campaign: { bg: "bg-amber-100",  text: "text-amber-700",  label: t("publiseringsplan:kampanje") },
  default:  { bg: "bg-slate-100",  text: "text-slate-600",  label: "Annet" },
};

function trackInfo(track: string | null) {
  if (!track) return trackStyle.default;
  return trackStyle[track] ?? trackStyle.default;
}

function statusInfo(s: string): { tone: "ok" | "warn" | "crit" | "info" | "neutral"; label: string } {
  switch (s) {
    case "published": return { tone: "ok", label: "Publisert" };
    case "ready": return { tone: "ok", label: "Klar" };
    case "generating": return { tone: "info", label: "Genererer" };
    case "review": return { tone: "warn", label: "Vurdering" };
    case "draft": return { tone: "info", label: "AI-utkast" };
    case "failed": return { tone: "crit", label: "Feilet" };
    case "planned": return { tone: "neutral", label: "Planlagt" };
    default: return { tone: "neutral", label: s };
  }
}

const ukedager = ["Man", "Tir", "Ons", "Tor", "Fre", t("publiseringsplan:loer"), t("publiseringsplan:soen")];

function buildCalendarGrid(year: number, month: number, items: ContentPlanItem[]) {
  // month is 1-12. Find first day of month.
  const first = new Date(Date.UTC(year, month - 1, 1));
  const firstWeekday = (first.getUTCDay() + 6) % 7; // Mon=0…Sun=6
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const daysInPrev = new Date(Date.UTC(year, month - 1, 0)).getUTCDate();

  const cells: Array<{ d: number; mute?: boolean; today?: boolean; key: string; items: ContentPlanItem[] }> = [];

  for (let i = 0; i < firstWeekday; i++) {
    const d = daysInPrev - firstWeekday + 1 + i;
    cells.push({ d, mute: true, key: `prev-${d}`, items: [] });
  }

  const today = new Date();
  const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

  const itemsByDay: Map<number, ContentPlanItem[]> = new Map();
  for (const it of items) {
    const dt = new Date(it.publishDate);
    if (dt.getUTCFullYear() !== year || dt.getUTCMonth() + 1 !== month) continue;
    const day = dt.getUTCDate();
    const arr = itemsByDay.get(day) ?? [];
    arr.push(it);
    itemsByDay.set(day, arr);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const cellDate = new Date(Date.UTC(year, month - 1, d));
    const isToday = cellDate.getTime() === todayUtc.getTime();
    cells.push({ d, today: isToday, key: `cur-${d}`, items: itemsByDay.get(d) ?? [] });
  }

  let trail = 1;
  while (cells.length % 7 !== 0) {
    cells.push({ d: trail, mute: true, key: `next-${trail}`, items: [] });
    trail += 1;
  }

  return cells;
}

const NB_MONTHS = ["januar", "februar", "mars", "april", "mai", "juni", "juli", "august", "september", "oktober", "november", "desember"];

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
  const items = planQ.data?.items ?? [];

  const displayYear = currentPlan?.year ?? targetYear;
  const displayMonth = currentPlan?.month ?? targetMonth;

  const cells = useMemo(() => buildCalendarGrid(displayYear, displayMonth, items), [displayYear, displayMonth, items]);

  const stats = useMemo(() => {
    const now = today.getTime();
    const sevenDaysAhead = now + 7 * 86400000;
    let plannedNext7 = 0;
    let publishedLast7 = 0;
    let overdue = 0;
    for (const it of items) {
      const dt = new Date(it.publishDate).getTime();
      if (dt >= now && dt <= sevenDaysAhead && it.status !== "published") plannedNext7 += 1;
      if (dt >= now - 7 * 86400000 && dt < now && it.status === "published") publishedLast7 += 1;
      if (dt < now && it.status !== "published") overdue += 1;
    }
    return { plannedNext7, publishedLast7, overdue, total: items.length };
  }, [items]);

  const upcoming = useMemo(() => {
    const now = today.getTime();
    return [...items]
      .filter((it) => new Date(it.publishDate).getTime() >= now - 86400000)
      .sort((a, b) => new Date(a.publishDate).getTime() - new Date(b.publishDate).getTime())
      .slice(0, 8);
  }, [items]);

  // Capacity per week = items per ISO week, next 4 weeks
  const capacity = useMemo(() => {
    const now = today;
    const weeks: { label: string; planlagt: number; ledig: number }[] = [];
    for (let w = 0; w < 4; w++) {
      const start = new Date(now);
      start.setDate(start.getDate() + w * 7);
      const end = new Date(start);
      end.setDate(end.getDate() + 7);
      const planlagt = items.filter((it) => {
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
  }, [items]);

  const aiInsights = (plansQ.isSuccess && planQ.isSuccess) ? (() => {
    const arr: { tone: "kritisk" | "mulighet" | "advarsel"; label: string; text: string; sub?: string; testId?: string }[] = [];
    if (stats.overdue > 0) {
      arr.push({
        tone: "advarsel",
        label: "FORSINKELSER",
        text: t("publiseringsplan:statsoverduePlanlagteOppfoeringerHarPassert", { statsoverdue: stats.overdue }),
        sub: t("publiseringsplan:vurderAaRePlanleggeEller"),
        testId: "ai-plan-0",
      });
    }
    if (stats.plannedNext7 > 0) {
      arr.push({
        tone: "mulighet",
        label: "NESTE 7 DAGER",
        text: t("publiseringsplan:statsplannedNext7OppfoeringerPlanlagtForDe", { statsplannedNext7: stats.plannedNext7 }),
        sub: `Plan: ${currentPlan?.notes ?? "Ingen notater for denne måneden."}`,
        testId: "ai-plan-1",
      });
    }
    return arr;
  })() : [];

  return (
    <NerveShell
      activeHub={hub}
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={[HUB_CRUMB[hub], "Publiseringsplan"]}
      pageTitle="Publiseringsplan"
      pageSubtitle="Innholds-kalender — planlagte artikler per dag"
      nav={navForHub(hub, "kalender")}
      accent={accent}
      headerActions={
        <>
          <div className="inline-flex rounded-md border border-slate-200 overflow-hidden text-[12px]">
            <button className={`px-3 py-1.5 ${accent.bg} text-white`} data-testid="btn-view-month">{t("publiseringsplan:maaned")}</button>
            <button className="px-3 py-1.5 bg-white text-slate-600 hover:bg-slate-50" data-testid="btn-view-week">Uke</button>
          </div>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-schedule-content">+ Planlegg innhold</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-plan-heading">
          Publiseringsplan — {NB_MONTHS[displayMonth - 1]} {displayYear}
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-plan-sub">
          {planQ.isSuccess
            ? t("publiseringsplan:statsTotalOppfoeringerIPlanen", { currentPlanstatussta: currentPlan?.status ? ` · status: ${currentPlan.status }) : ""}.`
            : plansQ.isSuccess && !currentPlan
              ? t("publiseringsplan:ingenInnholdsPlanOpprettetEnnaa")
              : "Henter innholds-plan…"}
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="PLANLAGT 7d" value={planQ.isSuccess ? String(stats.plannedNext7) : "—"} sub={t("publiseringsplan:kommendeOppfoeringer")} icon="▤" />
        <KpiCard accent={accent} label="PUBLISERT 7d" value={planQ.isSuccess ? String(stats.publishedLast7) : "—"} sub="siste uke" icon="✓" />
        <KpiCard accent={accent} label="FORSINKEDE" value={planQ.isSuccess ? String(stats.overdue) : "—"} sub="over publiseringstid" deltaTone={stats.overdue > 0 ? "down" : "neutral"} icon="!" />
        <KpiCard accent={accent} label="TOTALT I PLANEN" value={planQ.isSuccess ? String(stats.total) : "—"} sub={t("publiseringsplan:alleOppfoeringer")} icon="◎" />
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      <div className="grid grid-cols-12 gap-4">
      <Card
        title={`Kalender — ${NB_MONTHS[displayMonth - 1]} ${displayYear}`}
        subtitle={t("publiseringsplan:maanedsVisningKlikkDatoFor")}
        className="col-span-12"
        action={
          <div className="flex items-center gap-3 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-violet-400" />Pilar</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-pink-400" />Cluster</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded bg-cyan-400" />Evergreen</span>
          </div>
        }
      >
        {plansQ.isLoading && <StateNote testId="state-plan-loading">Henter innholds-planer…</StateNote>}
        {plansQ.isError && <StateNote testId="state-plan-error">Kunne ikke hente planer: {String((plansQ.error as Error).message)}</StateNote>}
        {plansQ.isSuccess && !currentPlan && (
          <StateNote testId="state-plan-empty">{t("publiseringsplan:ingenInnholdsPlanOpprettetEnnaa")}</StateNote>
        )}
        {planQ.isError && <StateNote testId="state-plan-detail-error">Kunne ikke hente plan-detaljer.</StateNote>}
        {currentPlan && (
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
                  {day.items.slice(0, 3).map((it, j) => {
                    const ts = trackInfo(it.track);
                    return (
                      <div
                        key={j}
                        className={`text-[10px] px-1.5 py-0.5 rounded truncate ${ts.bg} ${ts.text}`}
                        title={`${ts.label}: ${it.searchPhrase}`}
                        data-testid={`day-item-${i}-${j}`}
                      >
                        {it.searchPhrase}
                      </div>
                    );
                  })}
                  {day.items.length > 3 && (
                    <div className="text-[10px] text-slate-500 px-1.5">+{day.items.length - 3} flere</div>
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
          title="Kommende publiseringer"
          subtitle={t("publiseringsplan:nesteOppfoeringerFraPlanen")}
          className="col-span-6"
          action={<button className={`text-[11px] ${accent.text}`} data-testid="btn-all-upcoming">Se alle →</button>}
        >
          {planQ.isLoading && <StateNote testId="state-coming-loading">Henter…</StateNote>}
          {planQ.isError && <StateNote testId="state-coming-error">Kunne ikke hente kommende publiseringer.</StateNote>}
          {planQ.isSuccess && upcoming.length === 0 && (
            <StateNote testId="state-coming-empty">Ingen kommende publiseringer i planen.</StateNote>
          )}
          {planQ.isSuccess && upcoming.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {upcoming.map((k) => {
                const ts = trackInfo(k.track);
                const status = statusInfo(k.status);
                const dt = new Date(k.publishDate);
                const datoStr = `${dt.getUTCDate()}. ${NB_MONTHS[dt.getUTCMonth()].slice(0, 3)}`;
                const tidStr = dt.getUTCHours().toString().padStart(2, "0") + ":" + dt.getUTCMinutes().toString().padStart(2, "0");
                return (
                  <li key={k.id} className="py-2.5 flex items-center gap-3" data-testid={`row-coming-${k.id}`}>
                    <div className="text-[11px] font-mono text-slate-500 w-16 shrink-0 leading-tight">
                      <div className="font-semibold text-slate-700">{datoStr}</div>
                      <div>{tidStr}</div>
                    </div>
                    <div className={`w-6 h-6 rounded grid place-items-center text-[11px] shrink-0 ${ts.bg} ${ts.text}`}>
                      ✎
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-slate-800 truncate">{k.searchPhrase}</div>
                      <div className="text-[11px] text-slate-500 truncate">{ts.label}{k.searchIntent ? ` · ${k.searchIntent}` : ""}</div>
                    </div>
                    <StatusPill tone={status.tone}>{status.label}</StatusPill>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card
          title="Kapasitet per uke"
          subtitle={t("publiseringsplan:neste4UkerPlanlagtVs")}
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
          <Card title="Plan-detaljer" subtitle={`Sist oppdatert ${formatRelative(currentPlan.createdAt)}`} className="col-span-12">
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
                <div className="text-[10px] tracking-wider uppercase text-slate-500">{t("publiseringsplan:maaned")}</div>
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
