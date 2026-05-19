import { useEffect, useRef, useState } from "react";
import { Card } from "../../shared/_shell";
import type { ContentUpcomingItem } from "@/hooks/useAdminApi";
import { formatRelative } from "@/hooks/useAdminApi";
import { riskLabel } from "./helpers";
import i18n from "@/i18n";

const accentBg = "bg-violet-600";

export function Next24Timeline({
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
  const minAllowedPct = Math.max(0, ((60 * 1000) / span) * 100);

  useEffect(() => {
    if (!dragging) return;
    const drag = dragging;
    function handleMove(e: PointerEvent) {
      const axis = axisRef.current;
      if (!axis) return;
      const rect = axis.getBoundingClientRect();
      const rawPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const clamped = Math.max(minAllowedPct, Math.min(100, rawPct));
      setDragPctById((prev) =>
        prev[drag.itemId] === clamped ? prev : { ...prev, [drag.itemId]: clamped },
      );
    }
    function handleUp(e: PointerEvent) {
      const axis = axisRef.current;
      if (axis) {
        const rect = axis.getBoundingClientRect();
        const rawPct = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
        const clamped = Math.max(minAllowedPct, Math.min(100, rawPct));
        const moved = Math.abs(e.clientX - drag.startClientX) > 2;
        if (moved) {
          const newMs = nowMs + (clamped / 100) * span;
          onReschedule(drag.target, new Date(newMs).toISOString());
        }
      }
      setDragging(null);
    }
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    };
  }, [dragging, nowMs, span, minAllowedPct, onReschedule]);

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
              {i18n.t("adminI18n.next24Timeline.stilleNeste24t", "Stille de neste 24t — vil du fylle køen?")}
            </div>
            <div className="text-[12px] text-slate-600 mt-0.5">
              {i18n.t("adminI18n.next24Timeline.ingenPlanlagte", "Ingen planlagte publiseringer eller AI-leveranser. Kjør auto-fyll for å plukke nye temaer")}
              fra SEO-radar og cluster-gap.
            </div>
          </div>
          <button
            type="button"
            onClick={onAutoFill}
            disabled={pendingAutoFill}
            className={`text-[12px] ${accentBg} text-white px-3 py-1.5 rounded disabled:opacity-50 shrink-0`}
            data-testid="btn-upcoming-autofill"
          >
            {pendingAutoFill ? i18n.t("adminI18n.next24Timeline.starter", "Starter…") : i18n.t("adminI18n.next24Timeline.kjorAutoFyll", "⚡ Kjør auto-fyll nå")}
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
        <div className="absolute left-0 right-0 top-8 h-px bg-slate-200" />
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
          const isDraggable =
            (it.type === "scheduled" && !!it.articleId) ||
            (it.type === "autofill_planned" && !!it.planItemId);
          const isThisDragging = dragging?.itemId === it.id;
          const liveEta =
            overridePct !== undefined
              ? new Date(nowMs + (overridePct / 100) * span).toISOString()
              : it.eta;
          const tooltip = `${typeLabel}: ${it.title}\n${formatRelative(liveEta)}${
            hasRisk ? `\nMangler: ${it.risks.map(riskLabel).join(", ")}` : ""
          }${isDraggable ? `\n(${i18n.t("adminI18n.next24Timeline.draForAOmplanlegge", "Dra for å omplanlegge")})` : ""}`;

          return (
            <button
              key={it.id}
              type="button"
              onClick={() => {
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
        {i18n.t("adminI18n.next24Timeline.tipsDra", "Tips: Dra en blå/rosa prikk for å omplanlegge publiseringen, eller en grå auto-fyll-prikk for å justere når innholdet skal genereres.")}
      </div>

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
                          {pendingAction === `${aid}:image` ? "…" : i18n.t("adminI18n.next24Timeline.genererBildeNa", "Generer bilde nå")}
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
