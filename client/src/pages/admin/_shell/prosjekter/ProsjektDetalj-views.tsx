// Task #2966 — View-renderere (Liste / Kanban / Matrix / Tidslinje) for
// et prosjekt. Bytter view-modi uten å miste data — alt deler samme
// task-array fra GET /api/admin/projects/:id og samme PATCH-mutasjon.
import { useMemo } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";

export type TaskRow = {
  id: string;
  title: string;
  status: string;
  priorityUrgent: boolean;
  priorityImportant: boolean;
  dueAt: string | null;
  startAt: string | null;
  bucketId: string | null;
  assigneeUserId: string | null;
  sortOrder: number;
  isMilestone: boolean;
  estimatedMinutes: number | null;
};

export type Bucket = { id: string; name: string; color: string | null; position: number };

export type PatchTask = (id: string, body: Record<string, unknown>) => void;

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("nb-NO", { day: "2-digit", month: "short" });
}

function statusColor(status: string): string {
  if (status === "done") return "bg-emerald-100 text-emerald-700";
  if (status === "in_progress") return "bg-sky-100 text-sky-700";
  if (status === "blocked") return "bg-rose-100 text-rose-700";
  if (status === "cancelled") return "bg-slate-100 text-slate-500";
  return "bg-amber-100 text-amber-700";
}

// =============================================== LISTE
export function ListeView({
  tasks,
  patch,
  openTask,
}: {
  tasks: TaskRow[];
  patch: PatchTask;
  openTask: (id: string) => void;
}) {
  if (tasks.length === 0) {
    return (
      <Card className="p-6 text-center text-sm text-slate-500" data-testid="empty-liste">
        Ingen oppgaver enda.
      </Card>
    );
  }
  return (
    <Card className="overflow-hidden" data-testid="view-liste">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="w-10 px-3 py-2"></th>
            <th className="px-3 py-2 text-left">Tittel</th>
            <th className="px-3 py-2 text-left">Status</th>
            <th className="px-3 py-2 text-left">Forfall</th>
            <th className="px-3 py-2 text-left">Prio</th>
            <th className="w-10 px-3 py-2"></th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((t) => (
            <tr
              key={t.id}
              className="border-t border-slate-100 hover:bg-slate-50"
              data-testid={`liste-row-${t.id}`}
            >
              <td className="px-3 py-2">
                <Checkbox
                  checked={t.status === "done"}
                  onCheckedChange={() =>
                    patch(t.id, { status: t.status === "done" ? "todo" : "done" })
                  }
                  data-testid={`liste-check-${t.id}`}
                />
              </td>
              <td className="px-3 py-2">
                <button
                  type="button"
                  className={`text-left ${t.status === "done" ? "text-slate-400 line-through" : "text-slate-800"}`}
                  onClick={() => openTask(t.id)}
                  data-testid={`liste-title-${t.id}`}
                >
                  {t.isMilestone && <span className="mr-1 text-amber-500">◆</span>}
                  {t.title}
                </button>
              </td>
              <td className="px-3 py-2">
                <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${statusColor(t.status)}`}>
                  {t.status}
                </span>
              </td>
              <td className="px-3 py-2 text-slate-500">{fmtDate(t.dueAt)}</td>
              <td className="px-3 py-2">
                {t.priorityUrgent && (
                  <span className="mr-1 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] text-rose-700">U</span>
                )}
                {t.priorityImportant && (
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] text-indigo-700">V</span>
                )}
              </td>
              <td className="px-3 py-2 text-right">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openTask(t.id)}
                  data-testid={`liste-open-${t.id}`}
                >
                  →
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

// =============================================== KANBAN
export function KanbanView({
  tasks,
  buckets,
  patch,
  openTask,
}: {
  tasks: TaskRow[];
  buckets: Bucket[];
  patch: PatchTask;
  openTask: (id: string) => void;
}) {
  const columns: { id: string | null; name: string; tasks: TaskRow[] }[] = useMemo(() => {
    if (buckets.length === 0) {
      // Fallback til status-baserte kolonner.
      const byStatus: Record<string, TaskRow[]> = {};
      for (const s of ["todo", "in_progress", "blocked", "done"]) byStatus[s] = [];
      for (const t of tasks) (byStatus[t.status] ??= []).push(t);
      return [
        { id: null, name: "Å gjøre", tasks: byStatus.todo ?? [] },
        { id: null, name: "Pågår", tasks: byStatus.in_progress ?? [] },
        { id: null, name: "Blokkert", tasks: byStatus.blocked ?? [] },
        { id: null, name: "Ferdig", tasks: byStatus.done ?? [] },
      ];
    }
    const map = new Map<string | null, TaskRow[]>();
    map.set(null, []);
    for (const b of buckets) map.set(b.id, []);
    for (const t of tasks) {
      const key = t.bucketId && map.has(t.bucketId) ? t.bucketId : null;
      map.get(key)!.push(t);
    }
    const out: { id: string | null; name: string; tasks: TaskRow[] }[] = [];
    if ((map.get(null) ?? []).length) out.push({ id: null, name: "Uten bucket", tasks: map.get(null) ?? [] });
    for (const b of [...buckets].sort((a, b) => a.position - b.position)) {
      out.push({ id: b.id, name: b.name, tasks: map.get(b.id) ?? [] });
    }
    return out;
  }, [tasks, buckets]);

  function onDrop(e: React.DragEvent, bucketId: string | null) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/task");
    if (!id) return;
    if (buckets.length === 0) {
      // Status-baserte kolonner — bucketId står for status-label.
      // Hopper over her, kun bucket-flyttinger.
      return;
    }
    patch(id, { bucketId });
  }

  return (
    <div className="grid grid-flow-col auto-cols-[260px] gap-3 overflow-x-auto pb-2" data-testid="view-kanban">
      {columns.map((col, idx) => (
        <Card
          key={col.id ?? `status-${idx}`}
          className="flex flex-col gap-2 bg-slate-50 p-3"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => onDrop(e, col.id)}
          data-testid={`kanban-col-${col.id ?? "status-" + idx}`}
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{col.name}</h3>
            <span className="text-[10px] text-slate-400">{col.tasks.length}</span>
          </div>
          <div className="flex flex-col gap-2">
            {col.tasks.map((t) => (
              <Card
                key={t.id}
                className="cursor-grab bg-white p-2 shadow-sm transition hover:shadow"
                draggable
                onDragStart={(e) => e.dataTransfer.setData("text/task", t.id)}
                onClick={() => openTask(t.id)}
                data-testid={`kanban-card-${t.id}`}
              >
                <p className="text-sm text-slate-800">
                  {t.isMilestone && <span className="mr-1 text-amber-500">◆</span>}
                  {t.title}
                </p>
                <div className="mt-2 flex items-center gap-2">
                  {t.dueAt && <span className="text-[10px] text-slate-400">{fmtDate(t.dueAt)}</span>}
                  {t.priorityUrgent && <Badge className="bg-rose-100 text-rose-700">U</Badge>}
                  {t.priorityImportant && <Badge className="bg-indigo-100 text-indigo-700">V</Badge>}
                </div>
              </Card>
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}

// =============================================== MATRIX (Eisenhower)
export function MatrixView({
  tasks,
  patch,
  openTask,
}: {
  tasks: TaskRow[];
  patch: PatchTask;
  openTask: (id: string) => void;
}) {
  const quads = useMemo(() => {
    const q = {
      do: [] as TaskRow[], // urgent + important
      plan: [] as TaskRow[], // !urgent + important
      delegate: [] as TaskRow[], // urgent + !important
      drop: [] as TaskRow[], // !urgent + !important
      none: [] as TaskRow[],
    };
    for (const t of tasks) {
      if (t.status === "done" || t.status === "cancelled") continue;
      if (t.priorityUrgent && t.priorityImportant) q.do.push(t);
      else if (!t.priorityUrgent && t.priorityImportant) q.plan.push(t);
      else if (t.priorityUrgent && !t.priorityImportant) q.delegate.push(t);
      else if (!t.priorityUrgent && !t.priorityImportant) q.drop.push(t);
    }
    // Ikke-prioritert pool = de uten noen flagg satt (allerede i drop her).
    return q;
  }, [tasks]);

  function onDrop(e: React.DragEvent, target: "do" | "plan" | "delegate" | "drop") {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/task");
    if (!id) return;
    const map = {
      do: { priorityUrgent: true, priorityImportant: true },
      plan: { priorityUrgent: false, priorityImportant: true },
      delegate: { priorityUrgent: true, priorityImportant: false },
      drop: { priorityUrgent: false, priorityImportant: false },
    };
    patch(id, map[target]);
  }

  function renderQuad(key: "do" | "plan" | "delegate" | "drop", title: string, subtitle: string, tone: string) {
    const items = quads[key];
    return (
      <Card
        className={`flex flex-col gap-2 border ${tone} p-3`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => onDrop(e, key)}
        data-testid={`matrix-quad-${key}`}
      >
        <div>
          <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
          <p className="text-[11px] text-slate-500">{subtitle}</p>
        </div>
        <div className="flex flex-col gap-1">
          {items.length === 0 && (
            <p className="text-xs text-slate-400" data-testid={`matrix-empty-${key}`}>Tom</p>
          )}
          {items.map((t) => (
            <button
              key={t.id}
              type="button"
              className="cursor-grab rounded border border-white bg-white px-2 py-1 text-left text-sm shadow-sm hover:border-slate-300"
              draggable
              onDragStart={(e) => e.dataTransfer.setData("text/task", t.id)}
              onClick={() => openTask(t.id)}
              data-testid={`matrix-item-${t.id}`}
            >
              {t.title}
            </button>
          ))}
        </div>
      </Card>
    );
  }

  return (
    <div className="grid gap-3 md:grid-cols-2" data-testid="view-matrix">
      {renderQuad("do", "Gjør nå", "Haster + viktig", "border-rose-200 bg-rose-50/40")}
      {renderQuad("plan", "Planlegg", "Viktig, ikke haster", "border-indigo-200 bg-indigo-50/40")}
      {renderQuad("delegate", "Delegér", "Haster, ikke viktig", "border-amber-200 bg-amber-50/40")}
      {renderQuad("drop", "Vurder å droppe", "Verken haster eller viktig", "border-slate-200 bg-slate-50")}
    </div>
  );
}

// =============================================== TIDSLINJE / GANTT (enkel)
export function TidslinjeView({
  tasks,
  dependencies,
  critical,
  openTask,
}: {
  tasks: TaskRow[];
  dependencies: { fromTaskId: string; toTaskId: string }[];
  critical: { earliestStart: Record<string, number>; totalLengthMinutes: number; criticalTaskIds: string[] };
  openTask: (id: string) => void;
}) {
  const totalDays = Math.max(1, Math.ceil(critical.totalLengthMinutes / (60 * 24)));
  const sorted = useMemo(
    () =>
      [...tasks].sort((a, b) => (critical.earliestStart[a.id] ?? 0) - (critical.earliestStart[b.id] ?? 0)),
    [tasks, critical.earliestStart],
  );
  const blockedSet = new Set<string>();
  for (const d of dependencies) {
    const from = tasks.find((t) => t.id === d.fromTaskId);
    if (from && from.status !== "done") blockedSet.add(d.toTaskId);
  }

  return (
    <Card className="space-y-3 p-4" data-testid="view-tidslinje">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Total estimert lengde: <strong>{(critical.totalLengthMinutes / 60).toFixed(1)} t</strong> ({totalDays} d)</span>
        <span>Critical path: <strong>{critical.criticalTaskIds.length}</strong> oppgaver</span>
      </div>
      <div className="space-y-2">
        {sorted.length === 0 && (
          <p className="text-sm text-slate-400" data-testid="empty-tidslinje">Ingen oppgaver enda.</p>
        )}
        {sorted.map((t) => {
          const start = critical.earliestStart[t.id] ?? 0;
          const dur = t.isMilestone ? 0 : Math.max(0, t.estimatedMinutes ?? 0);
          const startPct = critical.totalLengthMinutes > 0 ? (start / critical.totalLengthMinutes) * 100 : 0;
          const widthPct = critical.totalLengthMinutes > 0
            ? Math.max(2, (dur / critical.totalLengthMinutes) * 100)
            : 100;
          const isCritical = critical.criticalTaskIds.includes(t.id);
          const isBlocked = blockedSet.has(t.id);
          return (
            <div key={t.id} className="space-y-1" data-testid={`gantt-row-${t.id}`}>
              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  className="text-left text-slate-700 hover:underline"
                  onClick={() => openTask(t.id)}
                  data-testid={`gantt-title-${t.id}`}
                >
                  {t.isMilestone && <span className="mr-1 text-amber-500">◆</span>}
                  {t.title}
                  {isBlocked && (
                    <span className="ml-2 rounded bg-rose-100 px-1 text-[10px] text-rose-700" data-testid={`gantt-blocked-${t.id}`}>
                      Blokkert
                    </span>
                  )}
                </button>
                <span className="text-slate-400">{dur > 0 ? `${(dur / 60).toFixed(1)} t` : "—"}</span>
              </div>
              <div className="relative h-3 rounded bg-slate-100">
                {t.isMilestone ? (
                  <div
                    className="absolute top-1/2 -translate-y-1/2 text-amber-500"
                    style={{ left: `${startPct}%` }}
                  >
                    ◆
                  </div>
                ) : (
                  <div
                    className={`absolute top-0 h-3 rounded ${
                      isCritical ? "bg-rose-400" : t.status === "done" ? "bg-emerald-400" : "bg-sky-400"
                    }`}
                    style={{ left: `${startPct}%`, width: `${widthPct}%` }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-slate-400">
        Sett <strong>tidsestimat (minutter)</strong> og <strong>dependencies (blokkeres-av)</strong> på en oppgave for å fylle Gantt'en.
      </p>
    </Card>
  );
}
