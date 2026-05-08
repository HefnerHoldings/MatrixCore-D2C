import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import {
  NerveShell,
  KpiCard,
  AiInsightRow,
  Card,
  LineChart,
  Bars,
  Donut,
  StatusPill,
  ACCENTS,
  innholdNav,
  useNerveNavSelect,
} from "./_shell";
import {
  useContentStats,
  useArticles,
  useContentVolume,
  useContentTypes,
  useContentPublishedThisWeek,
  useContentTopPerformers,
  useEditorialBrief,
  useContentAiActivity,
  useContentTopicGaps,
  useContentAiQueueAnomaly,
  useContentJobStatus,
  useContentAutoFillToday,
  useContentAutoFillRecent,
  useContentUpcoming,
  useDashboardLive,
  formatRelative,
  contentWindowLabel,
  type ArticleSummary,
  type AiActivityItem,
  type ContentUpcomingItem,
  type ContentUpcomingResponse,
  type ContentWindowKey,
} from "@/hooks/useAdminApi";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div
      className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded"
      data-testid={testId}
    >
      {children}
    </div>
  );
}

function ErrorNote({ message, testId }: { message: string; testId: string }) {
  // Task #799 — rød feilboks med konkret melding (ingen silent fallbacks).
  return (
    <div
      className="text-[12px] text-rose-700 px-3 py-2 bg-rose-50 border border-rose-200 rounded"
      data-testid={testId}
    >
      {message}
    </div>
  );
}

const mndShort = ["Jan", "Feb", "Mar", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Des"];
const dayLabels: Record<string, string> = {
  mon: "Man",
  tue: "Tir",
  wed: "Ons",
  thu: "Tor",
  fri: "Fre",
  sat: "Lør",
  sun: "Søn",
};
const donutPalette = [
  "bg-violet-500",
  "bg-violet-400",
  "bg-blue-500",
  "bg-amber-500",
  "bg-emerald-500",
  "bg-rose-500",
  "bg-slate-400",
];

function reviewStatus(a: ArticleSummary): {
  tone: "ok" | "warn" | "crit" | "info" | "neutral";
  label: string;
} {
  switch (a.status) {
    case "draft":
      return { tone: "neutral", label: "Utkast" };
    case "in_review":
    case "review":
      return { tone: "warn", label: "Til review" };
    case "scheduled":
      return { tone: "info", label: "Planlagt" };
    case "published":
      return { tone: "ok", label: "Publisert" };
    case "failed":
      return { tone: "crit", label: "Feilet" };
    default:
      return { tone: "neutral", label: a.status };
  }
}

function formatNumber(n: number): string {
  if (n >= 1000) {
    return (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, "") + "k";
  }
  return String(n);
}

function formatMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m > 0 ? `${h}t ${m}m` : `${h}t`;
}

function formatRevertWindow(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 60) return `${min} min igjen`;
  return `${Math.floor(min / 60)}t ${min % 60}m igjen`;
}

// AI har gjort i dag — stripe over siste 24t med utførte AI-handlinger.
function AutoPublishPill({ jobs }: { jobs: { name: string; lastRunAt: string | null; lastSuccessAt: string | null; lastError: string | null; ageMinutes: number | null; lastResult: string | null }[] | null }) {
  const { t } = useTranslation();
  const job = jobs?.find((j) => j.name === "auto_publish") ?? null;
  if (!job || (!job.lastRunAt && !job.lastSuccessAt)) {
    return (
      <span
        className="text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500"
        data-testid="pill-auto-publish"
        title={"Auto-publish-jobben har ikke kjørt ennå i denne prosessen."}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
        {"Auto-publish: venter på første kjøring"}
      </span>
    );
  }
  const isError = !!job.lastError;
  const stale = (job.ageMinutes ?? 0) > 30;
  const colour = isError
    ? "bg-rose-50 text-rose-700"
    : stale
      ? "bg-amber-50 text-amber-700"
      : "bg-emerald-50 text-emerald-700";
  const dot = isError ? "bg-rose-500" : stale ? "bg-amber-500" : "bg-emerald-500 animate-pulse";
  const label = isError
    ? t("innholdsStudio.autoPublishFeilForJobageminutes", { jobageMinutes__0: job.ageMinutes ?? 0 })
    : `Auto-publish: ok for ${job.ageMinutes ?? 0} min siden`;
  return (
    <span
      className={`text-[10px] flex items-center gap-1 px-2 py-0.5 rounded-full ${colour}`}
      data-testid="pill-auto-publish"
      title={job.lastError ?? job.lastResult ?? "Auto-publish-jobben kjøres av scheduleren."}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

function AiTodayStripe({
  items,
  onRevert,
  pendingRevertId,
}: {
  items: AiActivityItem[];
  onRevert: (item: AiActivityItem) => void;
  pendingRevertId: string | null;
}) {
  const { t } = useTranslation();
  if (items.length === 0) {
    return (
      <Card title="AI har gjort i dag" subtitle={"Siste 24 timer — utførte co-pilot-handlinger"}>
        <StateNote testId="state-ai-today-empty">
          {"Ingen AI-handlinger utført siste 24 timer. Co-piloten venter på godkjente forslag."}
        </StateNote>
      </Card>
    );
  }
  return (
    <Card title="AI har gjort i dag" subtitle={t("innholdsStudio.itemslengthUtfoerteCoPilotHandlinger", { itemslength: items.length })}>
      <ul className="space-y-2" data-testid="list-ai-today">
        {items.map((it) => (
          <li
            key={it.id}
            className="flex items-start justify-between gap-3 border border-slate-100 rounded p-2.5"
            data-testid={`row-ai-activity-${it.id}`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded bg-violet-50 text-violet-600 grid place-items-center text-[11px] shrink-0">
                  ✦
                </span>
                <div className="text-sm font-medium text-slate-800 truncate">{it.title}</div>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 truncate">{it.consequenceText}</div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                {it.executedAt ? formatRelative(it.executedAt) : "ukjent tidspunkt"}
                {it.status === "reverted" && " · rullet tilbake"}
              </div>
            </div>
            {it.revertable ? (
              <button
                type="button"
                onClick={() => onRevert(it)}
                disabled={pendingRevertId === it.id}
                className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 disabled:opacity-50 shrink-0"
                data-testid={`btn-revert-${it.id}`}
              >
                {pendingRevertId === it.id
                  ? "Ruller tilbake…"
                  : t("innholdsStudio.rullTilbakeFormatrevertwindowit", { formatRevertWindowit: formatRevertWindow(it.revertWindowRemainingMs) })}
              </button>
            ) : (
              <StatusPill tone={it.status === "reverted" ? "neutral" : "info"}>
                {it.status === "reverted" ? "Tilbakerullet" : "Bekreftet"}
              </StatusPill>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

// Task #1139 — «Neste 24t»-tidslinje. Horisontal stripe delt i timer-grupper
// med fargede prikker for planlagte publiseringer, mangler og auto-fyll-plan.
function Next24Timeline({
  items,
  windowHours,
  nowIso,
  horizonIso,
  onItemClick,
  onAction,
  pendingAction,
  onAutoFill,
  pendingAutoFill,
  onReschedule,
  rescheduleError,
}: {
  items: ContentUpcomingItem[];
  windowHours: number;
  nowIso: string;
  horizonIso: string;
  onItemClick: (it: ContentUpcomingItem) => void;
  onAction: (articleId: string, action: "image" | "source" | "postpone") => void;
  pendingAction: string | null;
  onAutoFill: () => void;
  pendingAutoFill: boolean;
  onReschedule: (
    target: { kind: "article"; articleId: string } | { kind: "plan-item"; planItemId: string },
    newScheduledAtIso: string,
  ) => void;
  rescheduleError: string | null;
}) {
  const nowMs = new Date(nowIso).getTime();
  const horizonMs = new Date(horizonIso).getTime();
  const span = Math.max(1, horizonMs - nowMs);

  // Task #1155 — drag-and-drop omplanlegging.
  // `dragging` holder informasjon om aktiv prikk under dra. `dragPctById` lar
  // oss vise prikken på ny posisjon før vi committer mot serveren. `axisRef`
  // brukes til å mappe pekerposisjon → prosent → ETA.
  const axisRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<
    | {
        target:
          | { kind: "article"; articleId: string }
          | { kind: "plan-item"; planItemId: string };
        itemId: string;
        startClientX: number;
        startPct: number;
      }
    | null
  >(null);
  const [dragPctById, setDragPctById] = useState<Record<string, number>>({});
  // Minste tillatte prosent: 1 minutt fram i tid (matcher backend-slingringsmonn
  // og forhindrer drop nøyaktig på "nå").
  const minAllowedPct = Math.max(0, ((60 * 1000) / span) * 100);

  useEffect(() => {
    if (!dragging) return;
    function handleMove(e: PointerEvent) {
      const axis = axisRef.current;
      if (!axis) return;
      const rect = axis.getBoundingClientRect();
      const rawPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const clamped = Math.max(minAllowedPct, Math.min(100, rawPct));
      setDragPctById((prev) =>
        prev[dragging.itemId] === clamped ? prev : { ...prev, [dragging.itemId]: clamped },
      );
    }
    function handleUp(e: PointerEvent) {
      const axis = axisRef.current;
      if (axis) {
        const rect = axis.getBoundingClientRect();
        const rawPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
        const clamped = Math.max(minAllowedPct, Math.min(100, rawPct));
        // Tolkning: bare committ hvis brukeren faktisk har dratt (>2px), ellers
        // var dette et klikk og vi lar `onItemClick` håndtere det.
        const moved = Math.abs(e.clientX - dragging.startClientX) > 2;
        if (moved) {
          const newMs = nowMs + (clamped / 100) * span;
          onReschedule(dragging.target, new Date(newMs).toISOString());
        }
      }
      setDragging(null);
      // Hold prikken på ny posisjon til React-Query refetch returnerer ny ETA;
      // da plukker `items` selv opp ny eta og overrides ryddes opp via effect under.
    }
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [dragging, nowMs, span, minAllowedPct, onReschedule]);

  // Når items oppdateres etter en vellykket reschedule, fjerner vi override så
  // serverens kanoniske posisjon vinner.
  useEffect(() => {
    setDragPctById((prev) => {
      if (Object.keys(prev).length === 0) return prev;
      const stillRelevant: Record<string, number> = {};
      for (const it of items) {
        if (prev[it.id] !== undefined && dragging?.itemId === it.id) {
          stillRelevant[it.id] = prev[it.id];
        }
      }
      return stillRelevant;
    });
  }, [items, dragging]);

  // Time-axis ticks: hver 4. time
  const tickStep = 4;
  const ticks: { offsetH: number; pct: number }[] = [];
  for (let h = 0; h <= windowHours; h += tickStep) {
    ticks.push({ offsetH: h, pct: (h / windowHours) * 100 });
  }

  if (items.length === 0) {
    return (
      <Card title="Neste 24 timer" subtitle="Tidslinje for planlagte publiseringer, AI-leveranser og auto-fyll">
        <div
          className="border border-dashed border-violet-200 bg-violet-50/40 rounded p-4 flex items-center justify-between gap-3"
          data-testid="state-upcoming-empty"
        >
          <div>
            <div className="text-sm font-semibold text-violet-800">
              {"Stille de neste 24t — vil du fylle køen?"}
            </div>
            <div className="text-[12px] text-slate-600 mt-0.5">
              {"Ingen planlagte publiseringer eller AI-leveranser. Kjør auto-fyll for å plukke nye temaer"}
              fra SEO-radar og cluster-gap.
            </div>
          </div>
          <button
            type="button"
            onClick={onAutoFill}
            disabled={pendingAutoFill}
            className={`text-[12px] ${accent.bg} text-white px-3 py-1.5 rounded disabled:opacity-50 shrink-0`}
            data-testid="btn-upcoming-autofill"
          >
            {pendingAutoFill ? "Starter…" : "⚡ Kjør auto-fyll nå"}
          </button>
        </div>
      </Card>
    );
  }

  return (
    <Card
      title="Neste 24 timer"
      subtitle={`${items.length} elementer i tidslinjen — live-oppdatert`}
      action={
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-blue-500" />
            Planlagt
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            AI-leveranse
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-rose-500" />
            Risiko
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-slate-400" />
            Auto-fyll
          </span>
        </div>
      }
    >
      <div className="relative pt-3 pb-12" data-testid="timeline-next-24h" ref={axisRef}>
        {/* Akse-linje */}
        <div className="absolute left-0 right-0 top-8 h-px bg-slate-200" />
        {/* Tick-merker */}
        {ticks.map((t) => (
          <div
            key={t.offsetH}
            className="absolute top-6 text-[9px] text-slate-400 -translate-x-1/2 select-none"
            style={{ left: `${t.pct}%` }}
            data-testid={`tick-${t.offsetH}h`}
          >
            <div className="h-2 w-px bg-slate-300 mx-auto mb-0.5" />
            +{t.offsetH}t
          </div>
        ))}
        {/* Prikker */}
        {items.map((it) => {
          const ts = new Date(it.eta).getTime();
          const basePct = Math.max(0, Math.min(100, ((ts - nowMs) / span) * 100));
          const overridePct = dragPctById[it.id];
          const pct = overridePct !== undefined ? overridePct : basePct;
          const hasRisk = it.risks.length > 0;
          const isAutofill = it.type === "autofill_planned";
          const isAiQueue = it.type === "ai_queue_eta";
          const dotColour = isAutofill
            ? "bg-slate-400"
            : isAiQueue
              ? "bg-amber-500"
              : hasRisk
                ? "bg-rose-500"
                : "bg-blue-500";
          const typeLabel = isAutofill
            ? "Auto-fyll"
            : isAiQueue
              ? "AI-leveranse"
              : "Planlagt publisering";
          // Planlagte publiseringer (artikkel.scheduledAt) og auto-fyll-prikker
          // (contentPlanItems.publishDate) kan dras. AI-kø-ETA-prikker er
          // avledet og har ikke en egen redigerbar tid.
          const isDraggable =
            (it.type === "scheduled" && !!it.articleId) ||
            (it.type === "autofill_planned" && !!it.planItemId);
          const isThisDragging = dragging?.itemId === it.id;
          // Vis dynamisk ETA-tooltip mens vi drar.
          const liveEta =
            overridePct !== undefined
              ? new Date(nowMs + (overridePct / 100) * span).toISOString()
              : it.eta;
          const tooltip = `${typeLabel}: ${it.title}\n${formatRelative(liveEta)}${
            hasRisk ? `\nMangler: ${it.risks.map(riskLabel).join(", ")}` : ""
          }${isDraggable ? `\n(${"Dra for å omplanlegge"})` : ""}`;

          return (
            <button
              key={it.id}
              type="button"
              onClick={() => {
                // Klikk uten foregående drag — åpne artikkelen som før.
                if (!isThisDragging) onItemClick(it);
              }}
              onPointerDown={(e) => {
                if (!isDraggable) return;
                const target =
                  it.type === "scheduled" && it.articleId
                    ? ({ kind: "article", articleId: it.articleId } as const)
                    : it.type === "autofill_planned" && it.planItemId
                      ? ({ kind: "plan-item", planItemId: it.planItemId } as const)
                      : null;
                if (!target) return;
                e.preventDefault();
                const axis = axisRef.current;
                const rect = axis?.getBoundingClientRect();
                const startPct = rect
                  ? ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100
                  : basePct;
                setDragging({
                  target,
                  itemId: it.id,
                  startClientX: e.clientX,
                  startPct,
                });
              }}
              className={`absolute top-7 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full ${dotColour} ring-2 ring-white transition-transform ${
                isDraggable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
              } ${isThisDragging ? "scale-150 ring-violet-300" : "hover:scale-125"}`}
              style={{ left: `${pct}%`, touchAction: "none" }}
              title={tooltip}
              data-testid={`dot-upcoming-${it.id}`}
              data-draggable={isDraggable ? "true" : "false"}
              aria-label={tooltip}
            />
          );
        })}
      </div>
      {rescheduleError && (
        <div
          className="text-[11px] text-rose-700 mt-1"
          data-testid="text-reschedule-error"
        >
          {rescheduleError}
        </div>
      )}
      <div className="text-[10px] text-slate-400 mt-1" data-testid="hint-timeline-drag">
        Tips: Dra en blå/rosa prikk for å omplanlegge publiseringen, eller en grå auto-fyll-prikk for å justere når innholdet skal genereres.
      </div>

      {/* Risiko-handlinger */}
      {items.some((it) => it.risks.length > 0) && (
        <div className="mt-2 pt-3 border-t border-slate-100">
          <div className="text-[10px] tracking-wider uppercase text-slate-500 font-semibold mb-2">
            Risiko-elementer — foretrukne handlinger
          </div>
          <ul className="space-y-2" data-testid="list-upcoming-risks">
            {Array.from(
              new Map(
                items
                  .filter((it) => it.risks.length > 0 && it.articleId)
                  .map((it) => [it.articleId as string, it]),
              ).values(),
            )
              .slice(0, 6)
              .map((it) => {
                const aid = it.articleId as string;
                return (
                  <li
                    key={it.id}
                    className="flex items-start justify-between gap-3 border border-rose-100 bg-rose-50/30 rounded p-2"
                    data-testid={`row-upcoming-risk-${it.id}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[12px] font-medium text-slate-800 truncate">{it.title}</div>
                      <div className="text-[11px] text-rose-700 mt-0.5">
                        Mangler: {it.risks.map(riskLabel).join(", ")} · ETA {formatRelative(it.eta)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {it.risks.includes("missing_hero") && (
                        <button
                          type="button"
                          onClick={() => onAction(aid, "image")}
                          disabled={pendingAction === `${aid}:image`}
                          className="text-[10px] px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                          data-testid={`btn-upcoming-image-${it.id}`}
                        >
                          {pendingAction === `${aid}:image` ? "…" : "Generer bilde nå"}
                        </button>
                      )}
                      {it.risks.includes("missing_sources") && (
                        <button
                          type="button"
                          onClick={() => onAction(aid, "source")}
                          disabled={pendingAction === `${aid}:source`}
                          className="text-[10px] px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                          data-testid={`btn-upcoming-source-${it.id}`}
                        >
                          {pendingAction === `${aid}:source` ? "…" : "Tildel kilde-research"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onAction(aid, "postpone")}
                        disabled={pendingAction === `${aid}:postpone`}
                        className="text-[10px] px-2 py-1 rounded bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                        data-testid={`btn-upcoming-postpone-${it.id}`}
                      >
                        {pendingAction === `${aid}:postpone` ? "…" : "Utsett 2t"}
                      </button>
                    </div>
                  </li>
                );
              })}
          </ul>
        </div>
      )}
    </Card>
  );
}

function riskLabel(r: "missing_hero" | "missing_sources" | "missing_factcheck"): string {
  switch (r) {
    case "missing_hero":
      return "hero-bilde";
    case "missing_sources":
      return "kilder";
    case "missing_factcheck":
      return "faktasjekk";
  }
}

export default function InnholdsStudio() {
  const { t } = useTranslation();
  const onNavSelect = useNerveNavSelect();
  const [, navigate] = useLocation();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const queryClient = useQueryClient();

  // Task #407 — Felles tidsvindu-velger over de tre analyse-grafene.
  const [chartsWindow, setChartsWindow] = useState<ContentWindowKey>("12mnd");

  const statsQ = useContentStats();
  const reviewQ = useArticles({ status: "draft", limit: 6 });
  const volumeQ = useContentVolume(chartsWindow);
  const typesQ = useContentTypes();
  const publishedWeekQ = useContentPublishedThisWeek(chartsWindow);
  const topPerformersQ = useContentTopPerformers(5, chartsWindow);
  const briefQ = useEditorialBrief();
  const aiActivityQ = useContentAiActivity();
  const topicGapsQ = useContentTopicGaps();
  const anomalyQ = useContentAiQueueAnomaly();
  const jobStatusQ = useContentJobStatus();
  const autoFillTodayQ = useContentAutoFillToday();
  const autoFillRecentQ = useContentAutoFillRecent();
  const upcomingQ = useContentUpcoming(24);

  // SSE-koblet live-oppdatering: invalidér upcoming + stats når
  // dashbord-strømmen sender snapshot. Faller tilbake til polling automatisk.
  useDashboardLive(() => {
    void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
    void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/stats"] });
  });

  const stats = statsQ.data;
  const reviewArticles = useMemo(() => reviewQ.data ?? [], [reviewQ.data]);
  const aiActivity = aiActivityQ.data?.items ?? [];
  const topicGaps = topicGapsQ.data?.gaps ?? [];
  const anomaly = anomalyQ.data;

  const [pendingRevertId, setPendingRevertId] = useState<string | null>(null);
  const [revertError, setRevertError] = useState<string | null>(null);
  const [pendingUpcomingAction, setPendingUpcomingAction] = useState<string | null>(null);
  const [upcomingError, setUpcomingError] = useState<string | null>(null);
  const [upcomingAutoFillPending, setUpcomingAutoFillPending] = useState(false);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  // Task #1158 — Angre-toast etter omplanlegging fra tidslinjen.
  const [undoToast, setUndoToast] = useState<
    | { articleId: string; previousScheduledAt: string; newScheduledAt: string }
    | null
  >(null);

  // Task #1155 + #1157 — drag-and-drop reschedule for både artikler
  // (scheduledAt) og auto-fyll-plan-items (publishDate).
  type RescheduleTarget =
    | { kind: "article"; articleId: string }
    | { kind: "plan-item"; planItemId: string };
  const upcomingRescheduleMut = useMutation({
    mutationFn: async ({
      target,
      scheduledAt,
    }: {
      target: RescheduleTarget;
      scheduledAt: string;
      isUndo?: boolean;
    }) => {
      const url =
        target.kind === "article"
          ? `/api/admin/content/upcoming/${target.articleId}/reschedule`
          : `/api/admin/content/upcoming/plan-item/${target.planItemId}/reschedule`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ scheduledAt }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json() as Promise<{ success: true; scheduledAt: string }>;
    },
    onMutate: async ({ target, scheduledAt }) => {
      setRescheduleError(null);
      const queryKey = ["/api/admin/content/upcoming?hours=24"];
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ContentUpcomingResponse>(queryKey);
      // Snappshot av forrige scheduledAt for ev. Angre-toast (kun fra
      // 'scheduled'-prikker for artikler — det er disse som faktisk kan dras
      // og angres). Auto-fyll-plan-items har ikke en meningsfull undo.
      const previousScheduledItem =
        target.kind === "article"
          ? previous?.items.find(
              (it) => it.articleId === target.articleId && it.type === "scheduled",
            )
          : undefined;
      const previousScheduledAt = previousScheduledItem?.eta ?? null;
      if (previous) {
        // Optimistisk: oppdater matchende items. For artikler oppdaterer vi
        // både 'scheduled' og 'ai_queue_eta' (deler scheduledAt-anker). For
        // plan-items oppdaterer vi auto-fyll-prikken.
        const next: ContentUpcomingResponse = {
          ...previous,
          items: previous.items
            .map((it) => {
              if (target.kind === "article" && it.articleId === target.articleId) {
                return { ...it, eta: scheduledAt };
              }
              if (target.kind === "plan-item" && it.planItemId === target.planItemId) {
                return { ...it, eta: scheduledAt };
              }
              return it;
            })
            .sort((a, b) => new Date(a.eta).getTime() - new Date(b.eta).getTime()),
        };
        queryClient.setQueryData(queryKey, next);
      }
      return { previous, previousScheduledAt };
    },
    onSuccess: (_data, vars, ctx) => {
      // Vis Angre-toast kun for vanlige drops (ikke når brukeren selv klikker
      // Angre) og kun når vi faktisk har en forrige scheduledAt å gå tilbake til.
      if (vars.isUndo) {
        setUndoToast(null);
        return;
      }
      if (
        vars.target.kind === "article" &&
        ctx?.previousScheduledAt &&
        ctx.previousScheduledAt !== vars.scheduledAt
      ) {
        setUndoToast({
          articleId: vars.target.articleId,
          previousScheduledAt: ctx.previousScheduledAt,
          newScheduledAt: vars.scheduledAt,
        });
      }
    },
    onError: (e, _vars, ctx) => {
      const queryKey = ["/api/admin/content/upcoming?hours=24"];
      if (ctx?.previous) queryClient.setQueryData(queryKey, ctx.previous);
      setRescheduleError(e instanceof Error ? e.message : String(e));
      setUndoToast(null);
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
    },
  });

  // Task #1158 — Auto-skjul Angre-toast etter 8 sekunder.
  useEffect(() => {
    if (!undoToast) return;
    const t = window.setTimeout(() => setUndoToast(null), 8000);
    return () => window.clearTimeout(t);
  }, [undoToast]);

  const upcomingActionMut = useMutation({
    mutationFn: async ({ articleId, action }: { articleId: string; action: "image" | "source" | "postpone" }) => {
      const url =
        action === "image"
          ? `/api/articles/${articleId}/generate-images?force=true`
          : action === "source"
            ? `/api/admin/content/upcoming/${articleId}/assign-source-research`
            : `/api/admin/content/upcoming/${articleId}/postpone`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: action === "postpone" ? JSON.stringify({ hours: 2 }) : undefined,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onMutate: ({ articleId, action }) => {
      setPendingUpcomingAction(`${articleId}:${action}`);
      setUpcomingError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
    },
    onError: (e) => {
      setUpcomingError(e instanceof Error ? e.message : String(e));
    },
    onSettled: () => {
      setPendingUpcomingAction(null);
    },
  });

  const upcomingAutoFillMut = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/admin/content/autofill/run-now", {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onMutate: () => {
      setUpcomingAutoFillPending(true);
      setUpcomingError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/upcoming?hours=24"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/autofill/today"] });
    },
    onError: (e) => {
      setUpcomingError(e instanceof Error ? e.message : String(e));
    },
    onSettled: () => {
      setUpcomingAutoFillPending(false);
    },
  });

  const handleUpcomingClick = (it: ContentUpcomingItem) => {
    if (it.articleId) navigate(`/admin/artikkel/${it.articleId}`);
    else if (it.planItemId) onNavSelect?.("kalender", "innhold");
  };

  const revertMut = useMutation({
    mutationFn: async (item: AiActivityItem) => {
      if (!item.reversalToken) {
        throw new Error("Mangler reverseringstoken — kan ikke rulle tilbake.");
      }
      const res = await fetch(`/api/admin/ai-copilot/${item.id}/revert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reversalToken: item.reversalToken }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      return res.json();
    },
    onMutate: (item) => {
      setPendingRevertId(item.id);
      setRevertError(null);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/ai-activity"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/admin/content/stats"] });
    },
    onError: (e) => {
      setRevertError(e instanceof Error ? e.message : String(e));
    },
    onSettled: () => {
      setPendingRevertId(null);
    },
  });

  const volumeChart = useMemo(() => {
    const rows = volumeQ.data ?? [];
    const generatedTotal = rows.reduce((acc, r) => acc + r.generated, 0);
    const publishedTotal = rows.reduce((acc, r) => acc + r.published, 0);
    return {
      generated: rows.map((r) => r.generated),
      published: rows.map((r) => r.published),
      labels: rows.map((r) => {
        // Task #407 — `month`-feltet er enten "YYYY-MM" (månedlig bucketing)
        // eller "YYYY-MM-DD" (daglig bucketing for korte vinduer).
        if (r.month.length === 10) {
          return r.month.slice(8, 10).replace(/^0/, "");
        }
        const monthIdx = parseInt(r.month.slice(5, 7), 10) - 1;
        return mndShort[monthIdx] ?? r.month.slice(5, 7);
      }),
      generatedTotal,
      publishedTotal,
      total: generatedTotal + publishedTotal,
    };
  }, [volumeQ.data]);

  // Forecast for tomme volum-perioder: snitt av siste 3 ikke-tomme måneder
  // brukes som et lett "neste mnd-anslag" når serien er kort.
  const volumeForecast = useMemo(() => {
    const rows = volumeQ.data ?? [];
    const recent = rows.slice(-6).map((r) => r.generated).filter((v) => v > 0);
    if (recent.length === 0) return null;
    const avg = Math.round(recent.reduce((a, b) => a + b, 0) / recent.length);
    return avg;
  }, [volumeQ.data]);

  const typesData = useMemo(() => {
    const rows = typesQ.data ?? [];
    const total = rows.reduce((acc, r) => acc + r.count, 0);
    const top = rows.slice(0, 6);
    const restCount = rows.slice(6).reduce((acc, r) => acc + r.count, 0);
    const display = restCount > 0 ? [...top, { type: "_other", label: "Andre", count: restCount }] : top;
    const topShare = total > 0 && rows.length > 0 ? Math.round((rows[0].count / total) * 100) : 0;
    return { rows: display, total, topShare, topLabel: rows[0]?.label ?? "" };
  }, [typesQ.data]);

  const publishedWeekData = useMemo(() => {
    const rows = publishedWeekQ.data ?? [];
    return {
      counts: rows.map((r) => r.count),
      labels: rows.map((r) => dayLabels[r.day] ?? r.day),
      total: rows.reduce((acc, r) => acc + r.count, 0),
      highlight: rows.reduce(
        (bestIdx, r, i, arr) => (r.count > (arr[bestIdx]?.count ?? -1) ? i : bestIdx),
        0,
      ),
    };
  }, [publishedWeekQ.data]);

  const aiInsights =
    statsQ.isSuccess && reviewQ.isSuccess
      ? (() => {
          const items: {
            tone: "kritisk" | "mulighet" | "advarsel";
            label: string;
            text: string;
            sub?: string;
            onClick?: () => void;
            testId?: string;
          }[] = [];
          if (stats && stats.needsReview > 0) {
            items.push({
              tone: stats.needsReview > 10 ? "kritisk" : "advarsel",
              label: "REVIEW-KØ",
              text: t("innholdsStudio.statsneedsReviewElementerVenterPaaReview", { statsneedsReview: stats.needsReview }),
              sub: "Auto-tildeling kjører hver time. Dekker vakuum mens du sover.",
              onClick: goto("review"),
              testId: "ai-insight-review",
            });
          }
          if (stats && stats.lastPublished) {
            items.push({
              tone: "mulighet",
              label: "SIST PUBLISERT",
              text: stats.lastPublished.title,
              sub: stats.lastPublished.publishedAt
                ? t("innholdsStudio.publisertFormatrelativeStatsLastpublishedPublished", { statslastPublishedsl: stats.lastPublished.slug })
                : t("innholdsStudio.publisertPaaStatslastpublishedsl", { statslastPublishedsl: stats.lastPublished.slug }),
              onClick: goto("art"),
              testId: "ai-insight-sist",
            });
          }
          if (stats && stats.queued > 0) {
            const sub = anomaly?.anomaly
              ? `⚠ Eldste element ${formatMinutes(anomaly.oldestAgeMinutes)} gammelt — sjekk pipeline.`
              : "Pipelines kjører — auto-publish frigjør planlagte utkast.";
            items.push({
              tone: anomaly?.anomaly ? "kritisk" : "mulighet",
              label: "AI-KØ",
              text: t("innholdsStudio.statsqueuedElementerIAiGenereringskoe", { statsqueued: stats.queued }),
              sub,
              onClick: goto("auto"),
              testId: "ai-insight-ai-ko",
            });
          }
          return items;
        })()
      : [];

  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innholds-studio", "Hovedoversikt"]}
      pageTitle="Innholds-studio"
      pageSubtitle="AI-generering, redaksjonell flyt og publisering — sanntid"
      nav={innholdNav("studio")}
      accent={accent}
      headerActions={
        <>
          <button
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-prompts"
          >
            ◎ Prompt-bibliotek
          </button>
          <button
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
            data-testid="btn-new"
          >
            + Generer innhold
          </button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-studio-heading">
          Innholds-flyten
        </div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-studio-sub">
          {statsQ.isSuccess && stats
            ? t("innholdsStudio.statsTotalArticlesArtiklerTotalt", { totalArticles: stats.totalArticles, published: stats.published, drafts: stats.drafts, needsReview: stats.needsReview, queued: stats.queued })
            : "Henter innholds-statistikk…"}
        </div>
        {autoFillTodayQ.isSuccess && (
          <div className="mt-2 inline-flex items-center gap-2">
            <span
              className="text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200"
              title={
                autoFillTodayQ.data!.items.length > 0
                  ? autoFillTodayQ.data!.items
                      .slice(0, 5)
                      .map((it) => `• ${it.topic} (${it.source})`)
                      .join("\n")
                  : "Ingen auto-fyll i dag"
              }
              data-testid="badge-autofill-today"
            >
              ⚡ Auto-fylt: {autoFillTodayQ.data!.count} i dag
            </span>
          </div>
        )}
      </div>

      {/* AI redaksjonell brief */}
      <Card title="Redaksjonell brief — i dag" subtitle="Generert av AI co-pilot">
        {briefQ.isLoading && <StateNote testId="state-brief-loading">Henter dagens brief…</StateNote>}
        {briefQ.isError && (
          <ErrorNote
            testId="state-brief-error"
            message={`Kunne ikke generere brief: ${(briefQ.error as Error).message}`}
          />
        )}
        {briefQ.isSuccess && briefQ.data && (
          <div data-testid="card-editorial-brief">
            <div className="text-base font-semibold text-slate-900" data-testid="text-brief-headline">
              {briefQ.data.headline}
            </div>
            {briefQ.data.bullets.length > 0 && (
              <ul className="mt-2 space-y-1">
                {briefQ.data.bullets.map((b, i) => (
                  <li key={i} className="text-[13px] text-slate-600 flex items-start gap-2">
                    <span className={`${accent.text} mt-0.5`}>·</span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            )}
            {briefQ.data.recommendedAction && (
              <button
                type="button"
                onClick={goto(briefQ.data.recommendedAction.href)}
                className={`mt-3 inline-flex items-center gap-1 text-[12px] ${accent.bg} text-white px-3 py-1.5 rounded`}
                data-testid="btn-brief-action"
              >
                {briefQ.data.recommendedAction.label} →
              </button>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          accent={accent}
          label="ARTIKLER TOTALT"
          value={statsQ.isSuccess && stats ? String(stats.totalArticles) : "—"}
          sub="hele katalog"
          icon="◎"
          onClick={goto("art")}
          testId="kpi-totalt"
        />
        <KpiCard
          accent={accent}
          label="PUBLISERT"
          value={statsQ.isSuccess && stats ? String(stats.published) : "—"}
          sub={"live på sider"}
          icon="✓"
          onClick={goto("kalender")}
          testId="kpi-publisert"
        />
        <KpiCard
          accent={accent}
          label="VENTER REVIEW"
          value={statsQ.isSuccess && stats ? String(stats.needsReview) : "—"}
          sub={"auto-tildeling kjører hver time"}
          deltaTone={stats && stats.needsReview > 0 ? "down" : "neutral"}
          icon="!"
          onClick={goto("review")}
          testId="kpi-review"
        />
        <div className="relative">
          <KpiCard
            accent={accent}
            label={"I AI-KØ"}
            value={statsQ.isSuccess && stats ? String(stats.queued) : "—"}
            sub={
              anomaly?.anomaly
                ? `Eldste ${formatMinutes(anomaly.oldestAgeMinutes)} — sjekk pipeline`
                : "genereres nå"
            }
            deltaTone={anomaly?.anomaly ? "down" : "neutral"}
            icon="↻"
            onClick={goto("auto")}
            testId="kpi-ai-ko"
          />
          {anomaly?.anomaly && (
            <span
              className="absolute top-2 right-2 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 cursor-help"
              data-testid="badge-ai-ko-anomaly"
              title={`Eldste planlagte artikkel er ${formatMinutes(anomaly.oldestAgeMinutes)} gammel — over 2-times-grensen. Sjekk content-pipeline.`}
            >
              ANOMALI
            </span>
          )}
        </div>
      </div>

      {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

      {/* Task #1139 — «Neste 24t»-tidslinje under puls/KPI-båndet */}
      {upcomingQ.isLoading && (
        <StateNote testId="state-upcoming-loading">Henter tidslinje for neste 24 timer…</StateNote>
      )}
      {upcomingQ.isError && (
        <ErrorNote
          testId="state-upcoming-error"
          message={`Kunne ikke hente tidslinje: ${(upcomingQ.error as Error).message}`}
        />
      )}
      {upcomingQ.isSuccess && upcomingQ.data && (
        <Next24Timeline
          items={upcomingQ.data.items}
          windowHours={upcomingQ.data.windowHours}
          nowIso={upcomingQ.data.now}
          horizonIso={upcomingQ.data.horizon}
          onItemClick={handleUpcomingClick}
          onAction={(articleId, action) => upcomingActionMut.mutate({ articleId, action })}
          pendingAction={pendingUpcomingAction}
          onAutoFill={() => upcomingAutoFillMut.mutate()}
          pendingAutoFill={upcomingAutoFillPending}
          onReschedule={(target, scheduledAt) =>
            upcomingRescheduleMut.mutate({ target, scheduledAt })
          }
          rescheduleError={rescheduleError}
        />
      )}
      {upcomingError && (
        <ErrorNote testId="state-upcoming-action-error" message={ t("innholdsStudio.handlingFeiletUpcomingerror", { upcomingError: upcomingError })} />
      )}

      {/* AI har gjort i dag */}
      {aiActivityQ.isError && (
        <ErrorNote
          testId="state-ai-today-error"
          message={`Kunne ikke hente AI-aktivitet: ${(aiActivityQ.error as Error).message}`}
        />
      )}
      {aiActivityQ.isSuccess && (
        <AiTodayStripe items={aiActivity} onRevert={(it) => revertMut.mutate(it)} pendingRevertId={pendingRevertId} />
      )}
      {revertError && (
        <ErrorNote testId="state-revert-error" message={ t("innholdsStudio.tilbakerullingFeiletReverterror", { revertError: revertError })} />
      )}

      <Card
        title="Innholds-pipeline"
        subtitle={"Status nå — fra databasen"}
        action={<AutoPublishPill jobs={jobStatusQ.data?.jobs ?? null} />}
      >
        {statsQ.isLoading && <StateNote testId="state-pipeline-loading">Henter pipeline-tall…</StateNote>}
        {statsQ.isError && (
          <ErrorNote
            testId="state-pipeline-error"
            message={`Kunne ikke hente innholds-statistikk: ${(statsQ.error as Error).message}`}
          />
        )}
        {statsQ.isSuccess && stats && (
          <div className="grid grid-cols-5 gap-2">
            {[
              { stage: "I AI-kø", n: stats.queued, c: "bg-slate-200", txt: "text-slate-700" },
              { stage: "Utkast", n: stats.drafts, c: accent.soft, txt: accent.text },
              { stage: "Til review", n: stats.needsReview, c: "bg-amber-50", txt: "text-amber-700" },
              {
                stage: "Klar publisering",
                n: Math.max(
                  0,
                  stats.totalArticles - stats.published - stats.drafts - stats.needsReview - stats.queued,
                ),
                c: "bg-blue-50",
                txt: "text-blue-700",
              },
              { stage: "Publisert", n: stats.published, c: "bg-emerald-50", txt: "text-emerald-700" },
            ].map((s, i, a) => (
              <div key={i} className={`relative p-4 rounded-md ${s.c}`}>
                <div className={`text-[10px] tracking-wider uppercase ${s.txt} font-semibold`}>
                  {s.stage}
                </div>
                <div className={`text-3xl font-bold ${s.txt} mt-1`}>{s.n}</div>
                {i < a.length - 1 && (
                  <div className="absolute -right-3 top-1/2 -translate-y-1/2 text-slate-400 z-10">→</div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Tema-hull (topic gap) */}
      <Card
        title="Tema-hull — underdekkede kategorier"
        subtitle={"AI peker på områder med få artikler eller lav trafikk"}
      >
        {topicGapsQ.isLoading && <StateNote testId="state-gaps-loading">Henter tema-hull…</StateNote>}
        {topicGapsQ.isError && (
          <ErrorNote
            testId="state-gaps-error"
            message={`Kunne ikke hente tema-hull: ${(topicGapsQ.error as Error).message}`}
          />
        )}
        {topicGapsQ.isSuccess && topicGaps.length === 0 && (
          <StateNote testId="state-gaps-empty">
            {"Alle kategorier har god dekning og trafikk — ingen åpenbare hull akkurat nå."}
          </StateNote>
        )}
        {topicGapsQ.isSuccess && topicGaps.length > 0 && (
          <ul className="grid grid-cols-2 gap-2" data-testid="list-topic-gaps">
            {topicGaps.map((g) => (
              <li
                key={g.categoryId}
                className="border border-slate-100 rounded-md p-3 hover:border-slate-300"
                data-testid={`row-topic-gap-${g.categoryId}`}
              >
                <div className="flex items-center justify-between">
                  <div className="text-sm font-medium text-slate-800">{g.categoryName}</div>
                  <StatusPill tone={g.articleCount < 3 ? "crit" : "warn"}>
                    {g.articleCount} artikler
                  </StatusPill>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  {g.views30d} visninger siste 30 d
                  {g.suggestedKeyword ? ` · forslag: «${g.suggestedKeyword}»` : ""}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Task #407 — Felles tidsvindu-velger for analyse-grafene. */}
      <div
        className="flex items-center justify-between gap-3 px-1"
        data-testid="bar-charts-window"
      >
        <div className="text-[11px] tracking-wider uppercase text-slate-500 font-semibold">
          Analyse-vindu
        </div>
        <div className="inline-flex items-center gap-1 bg-slate-100 rounded-md p-0.5">
          {(["7d", "30d", "90d", "12mnd"] as const).map((opt) => {
            const active = chartsWindow === opt;
            return (
              <button
                key={opt}
                type="button"
                onClick={() => setChartsWindow(opt)}
                className={`text-[11px] px-2.5 py-1 rounded transition-colors ${
                  active
                    ? `${accent.bg} text-white shadow-sm`
                    : "text-slate-600 hover:bg-white"
                }`}
                aria-pressed={active}
                data-testid={`btn-charts-window-${opt}`}
              >
                {opt === "12mnd" ? "12 mnd" : opt}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Card
          title="Generering-volum"
          subtitle={
            volumeQ.isSuccess
              ? `${contentWindowLabel(chartsWindow).replace(/^siste /, "Siste ")} — ${volumeChart.generatedTotal} generert, ${volumeChart.publishedTotal} publisert`
              : contentWindowLabel(chartsWindow).replace(/^siste /, "Siste ")
          }
          className="col-span-2"
          action={
            <div className="flex gap-3 text-[11px] text-slate-500">
              <span className="flex items-center gap-1">
                <span className={`w-2 h-2 rounded-full ${accent.bg}`} />
                Generert
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-slate-300" />
                Publisert
              </span>
            </div>
          }
        >
          {volumeQ.isLoading && <StateNote testId="state-volume-loading">Henter volum-data…</StateNote>}
          {volumeQ.isError && (
            <ErrorNote
              testId="state-volume-error"
              message={`Kunne ikke hente volum-data: ${(volumeQ.error as Error).message}`}
            />
          )}
          {volumeQ.isSuccess && volumeChart.total === 0 && (
            <StateNote testId="state-volume-empty">
              {"Ingen historikk ennå — anslår ~5 artikler/mnd basert på publiseringskadens."}
            </StateNote>
          )}
          {volumeQ.isSuccess && volumeChart.total > 0 && (
            <div data-testid="chart-volume">
              <LineChart
                series={volumeChart.generated}
                previousSeries={volumeChart.published}
                color={accent.hex}
                previousColor="#CBD5E1"
                labels={volumeChart.labels}
              />
              {volumeForecast !== null && (
                <div className="text-[11px] text-slate-500 mt-2" data-testid="text-volume-forecast">
                  Anslag neste mnd: <span className="font-semibold text-slate-700">{volumeForecast}</span>{" "}
                  artikler (snitt av siste perioder)
                </div>
              )}
            </div>
          )}
        </Card>
        <Card
          title="Innholds-typer"
          subtitle={
            typesQ.isSuccess
              ? `${typesData.total} artikler i ${(typesQ.data ?? []).length} kategorier`
              : "Henter…"
          }
        >
          {typesQ.isLoading && <StateNote testId="state-types-loading">Henter type-fordeling…</StateNote>}
          {typesQ.isError && (
            <ErrorNote
              testId="state-types-error"
              message={`Kunne ikke hente type-fordeling: ${(typesQ.error as Error).message}`}
            />
          )}
          {typesQ.isSuccess && typesData.total === 0 && (
            <StateNote testId="state-types-empty">
              {"Ingen kategorisert data ennå — første kategori får 100% andel."}
            </StateNote>
          )}
          {typesQ.isSuccess && typesData.total > 0 && (
            <>
              <div className="flex justify-center" data-testid="chart-types">
                <Donut
                  value={typesData.topShare}
                  label={`${typesData.topShare}%`}
                  sub={typesData.topLabel.toUpperCase()}
                  color={accent.hex}
                />
              </div>
              <ul className="text-[12px] mt-3 space-y-1.5">
                {typesData.rows.map((s, i) => (
                  <li
                    key={s.type}
                    className="flex items-center justify-between"
                    data-testid={`type-row-${s.type}`}
                  >
                    <span className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${donutPalette[i % donutPalette.length]}`} />
                      {s.label}
                    </span>
                    <span className="text-slate-500 tabular-nums">{s.count}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>
      </div>

      <Card
        title="Til review"
        subtitle={reviewQ.isSuccess ? `${reviewArticles.length} utkast (status: draft)` : "Henter…"}
        action={
          <button className={`text-[11px] ${accent.text}`} onClick={goto("review")}>
            Tildel alle →
          </button>
        }
      >
        {reviewQ.isLoading && <StateNote testId="state-review-loading">Henter utkast…</StateNote>}
        {reviewQ.isError && (
          <ErrorNote
            testId="state-review-error"
            message={`Kunne ikke hente utkast: ${(reviewQ.error as Error).message}`}
          />
        )}
        {reviewQ.isSuccess && reviewArticles.length === 0 && (
          <StateNote testId="state-review-empty">
            {"Køen er tom — auto-tildelingen har sannsynligvis fordelt alt. Generer nytt innhold for å fylle på."}
          </StateNote>
        )}
        {reviewQ.isSuccess && reviewArticles.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tittel</th>
                <th className="text-left">Status</th>
                <th className="text-right">AI-kvalitet</th>
                <th className="text-right">SEO-score</th>
                <th className="text-right">Sist endret</th>
                <th className="text-right">Handling</th>
              </tr>
            </thead>
            <tbody>
              {reviewArticles.map((r) => {
                const status = reviewStatus(r);
                const ai = r.aiQualityScore;
                const seo = r.seoScore;
                const autoEntry = autoFillRecentQ.data?.byArticleId?.[r.id];
                const isAutoFilled = !!autoEntry;
                const autoLabel = autoEntry?.source === "cluster_gap" ? "Auto · Cluster-gap" : autoEntry?.source === "seasonal" ? "Auto · Sesong" : "Auto · SEO-gap";
                return (
                  <tr
                    key={r.id}
                    className="border-b border-slate-50 last:border-0 cursor-pointer hover:bg-slate-50/60"
                    onClick={goto("review")}
                    data-testid={`row-review-${r.id}`}
                  >
                    <td className="py-2.5 font-medium text-slate-800 max-w-md truncate">
                      <span>{r.title}</span>
                      {isAutoFilled && (
                        <span
                          className="ml-2 align-middle text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200"
                          data-testid={`badge-autosuggested-review-${r.id}`}
                          title={autoEntry?.reason || "Auto-foreslått fra SEO-radar / cluster-gap"}
                        >
                          {autoLabel}
                        </span>
                      )}
                    </td>
                    <td>
                      <StatusPill tone={status.tone}>{status.label}</StatusPill>
                    </td>
                    <td className="text-right">
                      {ai === null || ai === undefined ? (
                        <span className="text-slate-400 text-[11px]">—</span>
                      ) : (
                        <span
                          className={`tabular-nums font-semibold ${ai >= 90 ? "text-emerald-600" : ai >= 80 ? "text-amber-600" : "text-rose-600"}`}
                        >
                          {ai}%
                        </span>
                      )}
                    </td>
                    <td className="text-right tabular-nums text-slate-600">
                      {seo === null || seo === undefined ? "—" : `${seo}/100`}
                    </td>
                    <td className="text-right text-[11px] text-slate-500">{formatRelative(r.updatedAt)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                        className={`text-[10px] ${accent.bg} text-white px-2 py-1 rounded`}
                        data-testid={`btn-tildel-${r.id}`}
                      >
                        Tildel
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <div className="grid grid-cols-3 gap-4">
        <Card
          title="Publisert i valgt vindu"
          subtitle={`Ekte data — ${contentWindowLabel(chartsWindow)}`}
          className="col-span-1"
        >
          {publishedWeekQ.isLoading && (
            <StateNote testId="state-week-loading">Henter ukens publiseringer…</StateNote>
          )}
          {publishedWeekQ.isError && (
            <ErrorNote
              testId="state-week-error"
              message={`Kunne ikke hente ukens publiseringer: ${(publishedWeekQ.error as Error).message}`}
            />
          )}
          {publishedWeekQ.isSuccess && publishedWeekData.total === 0 && (
            <div data-testid="state-week-empty" className="text-[12px] text-slate-500 px-3 py-3 bg-slate-50 border border-slate-100 rounded">
              {"Ingen publiseringer denne uka. Basert på siste 4 uker forventes ca."}{" "}
              <span className="font-semibold text-slate-700">
                {Math.max(1, Math.round((stats?.published ?? 0) / 52))}–{Math.max(2, Math.round((stats?.published ?? 0) / 26))} artikler
              </span>{" "}
              denne uka.
              <button
                type="button"
                onClick={goto("kalender")}
                className={`ml-2 text-[11px] ${accent.text} underline`}
                data-testid="btn-week-empty-cta"
              >
                {"Åpne kalender →"}
              </button>
            </div>
          )}
          {publishedWeekQ.isSuccess && publishedWeekData.total > 0 && (
            <>
              <div data-testid="chart-published-week">
                <Bars
                  data={publishedWeekData.counts}
                  color={accent.hex}
                  labels={publishedWeekData.labels}
                  height={140}
                  highlight={publishedWeekData.highlight}
                />
              </div>
              <div className="text-[11px] text-slate-500 text-center mt-2">
                Total: <span className="font-semibold text-slate-800">{publishedWeekData.total} artikler</span>
              </div>
            </>
          )}
        </Card>
        <Card
          title="Topp-presterende innhold"
          subtitle={`${contentWindowLabel(chartsWindow).replace(/^siste /, "Siste ")} — etter visninger`}
          className="col-span-2"
          action={
            <button className={`text-[11px] ${accent.text}`} onClick={goto("art")}>
              {"Full rapport →"}
            </button>
          }
        >
          {topPerformersQ.isLoading && (
            <StateNote testId="state-top-loading">Henter topp-presterende…</StateNote>
          )}
          {topPerformersQ.isError && (
            <ErrorNote
              testId="state-top-error"
              message={`Kunne ikke hente topp-presterende: ${(topPerformersQ.error as Error).message}`}
            />
          )}
          {topPerformersQ.isSuccess && (topPerformersQ.data ?? []).length === 0 && (
            <StateNote testId="state-top-empty">
              {"For tidlig å rangere — første publiserte artikkel vil dukke opp her etter ~24 timer trafikk."}
            </StateNote>
          )}
          {topPerformersQ.isSuccess && (topPerformersQ.data ?? []).length > 0 && (
            <ul className="space-y-2.5">
              {(topPerformersQ.data ?? []).map((r, i) => (
                <li
                  key={r.articleId}
                  className="flex items-center gap-3 py-1 cursor-pointer hover:bg-slate-50 rounded px-1 -mx-1"
                  onClick={() => navigate(`/admin/artikkel/${r.articleId}`)}
                  data-testid={`row-top-performer-${r.articleId}`}
                >
                  <div
                    className={`w-7 h-7 rounded ${accent.soft} ${accent.text} grid place-items-center text-[10px] font-bold shrink-0`}
                  >
                    {i + 1}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{r.title}</div>
                    <div className="text-[10px] text-slate-500">/blogg/{r.slug}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[11px] tabular-nums font-semibold" data-testid={`text-views-${r.articleId}`}>
                      {formatNumber(r.views7d)}
                    </div>
                    <div className={`text-[10px] ${accent.text}`} data-testid={`text-ctr-${r.articleId}`}>
                      {r.conversions7d > 0 ? `${r.conversions7d} konv. — ${r.ctr7d}%` : "0 konv."}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {/* Task #1158 — Angre-toast etter omplanlegging fra tidslinjen */}
      {undoToast && (
        <div
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-slate-900 text-white text-[12px] rounded-lg shadow-xl px-4 py-2.5"
          data-testid="toast-reschedule-undo"
          role="status"
          aria-live="polite"
        >
          <span data-testid="text-reschedule-undo-body">
            Flyttet til {formatRelative(undoToast.newScheduledAt)}
          </span>
          <span aria-hidden className="text-slate-500">·</span>
          <button
            type="button"
            onClick={() => {
              const t = undoToast;
              setUndoToast(null);
              upcomingRescheduleMut.mutate({
                target: { kind: "article", articleId: t.articleId },
                scheduledAt: t.previousScheduledAt,
                isUndo: true,
              });
            }}
            className="text-violet-300 hover:text-violet-200 font-semibold"
            data-testid="btn-reschedule-undo"
          >
            Angre
          </button>
        </div>
      )}
    </NerveShell>
  );
}
