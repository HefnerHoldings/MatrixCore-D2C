import { useEffect, useRef, useState } from "react";
import type { AiActivityItem, ContentUpcomingItem } from "@/hooks/useAdminApi";
import { formatRelative } from "@/hooks/useAdminApi";

type Pulse = {
  id: string;
  kind: "ai" | "scheduled" | "risk" | "autofill";
  title: string;
  detail: string;
  ts: number;
};

function classify(it: AiActivityItem): { kind: Pulse["kind"]; detail: string } {
  if (it.type.includes("publish") || it.title.toLowerCase().includes("publis")) {
    return { kind: "scheduled", detail: "Publisert" };
  }
  if (it.type.includes("quality") || it.type.includes("low_quality") || it.type.includes("score")) {
    return { kind: "risk", detail: "Kvalitets-endring" };
  }
  if (it.type.includes("autofill") || it.type.includes("auto_fill")) {
    return { kind: "autofill", detail: "Auto-fyll" };
  }
  return { kind: "ai", detail: "AI-handling" };
}

function colourFor(kind: Pulse["kind"]): string {
  switch (kind) {
    case "scheduled":
      return "bg-emerald-500";
    case "risk":
      return "bg-rose-500";
    case "autofill":
      return "bg-slate-400";
    default:
      return "bg-violet-500";
  }
}

function labelFor(kind: Pulse["kind"]): string {
  switch (kind) {
    case "scheduled":
      return "Publisert";
    case "risk":
      return "Risiko";
    case "autofill":
      return "Auto-fyll";
    default:
      return "AI-aktivitet";
  }
}

export function LivePulseBand({
  aiActivity,
  upcoming,
}: {
  aiActivity: AiActivityItem[];
  upcoming: ContentUpcomingItem[];
}) {
  // Holder de siste 30 hendelsene som prikker. Når feeden får nye element,
  // legger vi til en prikk og lar den eldste rulle ut.
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const seenAi = useRef<Set<string>>(new Set());
  const seenUpcoming = useRef<Set<string>>(new Set());

  useEffect(() => {
    const fresh: Pulse[] = [];
    for (const it of aiActivity) {
      if (seenAi.current.has(it.id)) continue;
      seenAi.current.add(it.id);
      const { kind, detail } = classify(it);
      fresh.push({
        id: `ai-${it.id}`,
        kind,
        title: it.title,
        detail,
        ts: it.executedAt ? new Date(it.executedAt).getTime() : Date.now(),
      });
    }
    if (fresh.length === 0) return;
    setPulses((prev) => {
      const next = [...prev, ...fresh].slice(-30);
      return next;
    });
    setFlashIds((prev) => {
      const next = new Set(prev);
      fresh.forEach((p) => next.add(p.id));
      return next;
    });
    const t = window.setTimeout(() => {
      setFlashIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set(prev);
        fresh.forEach((p) => next.delete(p.id));
        return next;
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [aiActivity]);

  useEffect(() => {
    const fresh: Pulse[] = [];
    for (const it of upcoming.slice(0, 12)) {
      const key = `up-${it.id}`;
      if (seenUpcoming.current.has(key)) continue;
      seenUpcoming.current.add(key);
      const kind: Pulse["kind"] =
        it.risks.length > 0
          ? "risk"
          : it.type === "autofill_planned"
            ? "autofill"
            : it.type === "ai_queue_eta"
              ? "ai"
              : "scheduled";
      fresh.push({
        id: key,
        kind,
        title: it.title,
        detail:
          it.risks.length > 0
            ? `Mangler: ${it.risks.join(", ")}`
            : `Planlagt ${formatRelative(it.eta)}`,
        ts: new Date(it.eta).getTime(),
      });
    }
    if (fresh.length === 0) return;
    setPulses((prev) => [...prev, ...fresh].slice(-30));
  }, [upcoming]);

  const counts = {
    scheduled: pulses.filter((p) => p.kind === "scheduled").length,
    ai: pulses.filter((p) => p.kind === "ai").length,
    risk: pulses.filter((p) => p.kind === "risk").length,
    autofill: pulses.filter((p) => p.kind === "autofill").length,
  };

  return (
    <div
      className="bg-white rounded-lg border border-slate-200 px-4 py-3"
      data-testid="live-pulse-band"
    >
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2" aria-hidden>
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-violet-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-violet-500" />
          </span>
          <span className="text-[11px] tracking-wider uppercase font-semibold text-slate-700">
            Live puls
          </span>
        </div>
        <div className="flex items-center gap-3 text-[10px] text-slate-500">
          <span className="flex items-center gap-1" data-testid="pulse-count-scheduled">
            <span className={`w-2 h-2 rounded-full ${colourFor("scheduled")}`} />
            {counts.scheduled}
          </span>
          <span className="flex items-center gap-1" data-testid="pulse-count-ai">
            <span className={`w-2 h-2 rounded-full ${colourFor("ai")}`} />
            {counts.ai}
          </span>
          <span className="flex items-center gap-1" data-testid="pulse-count-risk">
            <span className={`w-2 h-2 rounded-full ${colourFor("risk")}`} />
            {counts.risk}
          </span>
          <span className="flex items-center gap-1" data-testid="pulse-count-autofill">
            <span className={`w-2 h-2 rounded-full ${colourFor("autofill")}`} />
            {counts.autofill}
          </span>
        </div>
      </div>
      <div
        className="relative h-6 bg-slate-50 rounded overflow-hidden"
        data-testid="pulse-stripe"
      >
        {pulses.length === 0 ? (
          <div
            className="absolute inset-0 flex items-center justify-center text-[10px] text-slate-400"
            data-testid="pulse-empty"
          >
            Venter på første hendelse…
          </div>
        ) : (
          pulses.map((p, idx) => {
            const pct = ((idx + 1) / Math.max(pulses.length, 1)) * 100;
            const isFlash = flashIds.has(p.id);
            return (
              <span
                key={p.id}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full ring-2 ring-white ${colourFor(p.kind)} ${isFlash ? "animate-pulse scale-150" : ""} transition-transform`}
                style={{ left: `${pct}%` }}
                title={`${labelFor(p.kind)}: ${p.title} — ${p.detail}`}
                data-testid={`pulse-dot-${p.kind}-${idx}`}
                data-flash={isFlash ? "true" : "false"}
              />
            );
          })
        )}
      </div>
    </div>
  );
}
