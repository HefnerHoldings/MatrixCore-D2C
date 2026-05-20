// Task #2965 — Mine oppgaver (personlig To-Do MVP).
//
// Quick-add med norsk dato-parser, seksjoner I dag / Denne uka / Senere /
// Ferdig, sjekkboks for ferdig, inline-edit av tittel + due, hover-actions
// for slett, og j/k-tastatursnarvei for å bla mellom oppgaver. Multi-view-
// renderere (kanban/matrix/gantt) er ute av scope — kommer i påfølgende task.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { prosjekterNav } from "./_nav";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { parseNorskDato } from "@/lib/parseNorskDato";

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priorityUrgent: boolean;
  priorityImportant: boolean;
  dueAt: string | null;
  projectId: string | null;
  ownerUserId: string;
  assigneeUserId: string | null;
  completedAt: string | null;
  createdAt: string;
};

type TasksResponse = { tasks: TaskRow[] };

const accent = ACCENTS.amber;
const QUERY_KEY = ["/api/admin/tasks", "mine"] as const;

function startOfDay(d: Date) {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

function endOfWeek(d: Date) {
  // Slutten av inneværende uke (mandag-første, søndag-sist).
  const out = startOfDay(d);
  const day = out.getDay() === 0 ? 7 : out.getDay();
  const daysUntilSunday = 7 - day;
  out.setDate(out.getDate() + daysUntilSunday);
  out.setHours(23, 59, 59, 999);
  return out;
}

type Section = "today" | "week" | "later" | "done";

function sectionFor(task: TaskRow, now: Date): Section {
  if (task.status === "done") return "done";
  if (!task.dueAt) return "later";
  const due = new Date(task.dueAt);
  const today = startOfDay(now);
  const todayEnd = new Date(today);
  todayEnd.setHours(23, 59, 59, 999);
  if (due <= todayEnd) return "today";
  if (due <= endOfWeek(now)) return "week";
  return "later";
}

const SECTION_LABEL: Record<Section, string> = {
  today: "I dag",
  week: "Denne uka",
  later: "Senere",
  done: "Ferdig",
};

const SECTION_ORDER: Section[] = ["today", "week", "later", "done"];

function formatDue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("nb-NO", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

function dueLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function MineOppgaver() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const tasksQ = useQuery<TasksResponse>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/admin/tasks?view=mine");
      return (await res.json()) as TasksResponse;
    },
    staleTime: 10_000,
  });

  const [quickAdd, setQuickAdd] = useState("");
  const [focusIndex, setFocusIndex] = useState(0);
  const [editing, setEditing] = useState<{ id: string; field: "title" | "due" } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const createMut = useMutation({
    mutationFn: async (body: { title: string; dueAt: string | null }) => {
      const res = await apiRequest("POST", "/api/admin/tasks", body);
      return res.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: QUERY_KEY });
      setQuickAdd("");
    },
    onError: (err: Error) => toast({ title: "Kunne ikke opprette oppgave", description: err.message, variant: "destructive" }),
  });

  const patchMut = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: Record<string, unknown> }) => {
      const res = await apiRequest("PATCH", `/api/admin/tasks/${id}`, body);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: QUERY_KEY }),
    onError: (err: Error) => toast({ title: "Kunne ikke oppdatere", description: err.message, variant: "destructive" }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("DELETE", `/api/admin/tasks/${id}`);
      return res.json();
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: QUERY_KEY }),
    onError: (err: Error) => toast({ title: "Kunne ikke slette", description: err.message, variant: "destructive" }),
  });

  const handleQuickAdd = useCallback(() => {
    const text = quickAdd.trim();
    if (!text) return;
    const parsed = parseNorskDato(text);
    createMut.mutate({
      title: parsed.title,
      dueAt: parsed.dueAt ? parsed.dueAt.toISOString() : null,
    });
  }, [quickAdd, createMut]);

  const grouped = useMemo(() => {
    const now = new Date();
    const map: Record<Section, TaskRow[]> = { today: [], week: [], later: [], done: [] };
    for (const t of tasksQ.data?.tasks ?? []) {
      map[sectionFor(t, now)].push(t);
    }
    for (const s of SECTION_ORDER) {
      map[s].sort((a, b) => {
        if (a.dueAt && b.dueAt) return a.dueAt.localeCompare(b.dueAt);
        if (a.dueAt) return -1;
        if (b.dueAt) return 1;
        return a.createdAt.localeCompare(b.createdAt);
      });
    }
    return map;
  }, [tasksQ.data]);

  const flatList = useMemo(
    () => SECTION_ORDER.flatMap((s) => grouped[s]),
    [grouped],
  );

  useEffect(() => {
    if (focusIndex >= flatList.length) setFocusIndex(Math.max(0, flatList.length - 1));
  }, [flatList.length, focusIndex]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (editing) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "j") {
        e.preventDefault();
        setFocusIndex((i) => Math.min(flatList.length - 1, i + 1));
      } else if (e.key === "k") {
        e.preventDefault();
        setFocusIndex((i) => Math.max(0, i - 1));
      } else if (e.key === " " && flatList[focusIndex]) {
        e.preventDefault();
        const t = flatList[focusIndex];
        patchMut.mutate({
          id: t.id,
          body: { status: t.status === "done" ? "todo" : "done" },
        });
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [flatList, focusIndex, patchMut, editing]);

  const toggleDone = (t: TaskRow) =>
    patchMut.mutate({ id: t.id, body: { status: t.status === "done" ? "todo" : "done" } });

  const togglePrio = (t: TaskRow, field: "priorityUrgent" | "priorityImportant") =>
    patchMut.mutate({ id: t.id, body: { [field]: !t[field] } });

  return (
    <NerveShell
      activeHub="prosjekter"
      brand="Hefner Holdings"
      productName="MATRIX"
      pageCrumbs={["Prosjekter", "Mine oppgaver"]}
      pageTitle="Mine oppgaver"
      pageSubtitle="Personlig To-Do — gruppert etter forfall"
      nav={prosjekterNav({ id: "mine" })}
      accent={accent}
    >
      <div ref={containerRef} className="space-y-6" data-testid="page-mine-oppgaver">
        <Card className="p-4">
          <div className="flex items-center gap-3">
            <Input
              value={quickAdd}
              onChange={(e) => setQuickAdd(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleQuickAdd();
                }
              }}
              placeholder="Ny oppgave — skriv f.eks. «Ringe Anders i morgen kl 9»"
              data-testid="input-quick-add"
            />
            <Button
              onClick={handleQuickAdd}
              disabled={!quickAdd.trim() || createMut.isPending}
              data-testid="button-quick-add"
            >
              Legg til
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Parser «i dag», «i morgen», ukedager og «kl 9» / «14:30» automatisk.
          </p>
        </Card>

        {tasksQ.isLoading && (
          <p className="text-sm text-slate-500" data-testid="status-loading">Laster oppgaver…</p>
        )}
        {tasksQ.isError && (
          <p className="text-sm text-rose-600" data-testid="status-error">
            Kunne ikke laste oppgaver: {(tasksQ.error as Error).message}
          </p>
        )}

        {SECTION_ORDER.map((section) => {
          const items = grouped[section];
          if (!items.length && section !== "today") return null;
          return (
            <section key={section} data-testid={`section-${section}`}>
              <div className="mb-2 flex items-baseline gap-3">
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
                  {SECTION_LABEL[section]}
                </h2>
                <span className="text-xs text-slate-400" data-testid={`count-${section}`}>
                  {items.length}
                </span>
              </div>
              {items.length === 0 ? (
                <p className="text-sm text-slate-400" data-testid={`empty-${section}`}>
                  Ingen oppgaver i denne seksjonen.
                </p>
              ) : (
                <ul className="space-y-1">
                  {items.map((t) => {
                    const globalIdx = flatList.findIndex((x) => x.id === t.id);
                    const isFocused = globalIdx === focusIndex;
                    const isEditingTitle = editing?.id === t.id && editing.field === "title";
                    const isEditingDue = editing?.id === t.id && editing.field === "due";
                    return (
                      <li
                        key={t.id}
                        className={`group flex items-center gap-3 rounded-md border px-3 py-2 transition ${
                          isFocused ? "border-amber-500 bg-amber-50/50" : "border-slate-200 bg-white hover:border-slate-300"
                        }`}
                        onClick={() => setFocusIndex(globalIdx)}
                        data-testid={`row-task-${t.id}`}
                      >
                        <Checkbox
                          checked={t.status === "done"}
                          onCheckedChange={() => toggleDone(t)}
                          data-testid={`checkbox-task-${t.id}`}
                        />
                        {isEditingTitle ? (
                          <Input
                            autoFocus
                            defaultValue={t.title}
                            onBlur={(e) => {
                              const v = e.currentTarget.value.trim();
                              setEditing(null);
                              if (v && v !== t.title) patchMut.mutate({ id: t.id, body: { title: v } });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                              if (e.key === "Escape") setEditing(null);
                            }}
                            className="flex-1"
                            data-testid={`input-title-${t.id}`}
                          />
                        ) : (
                          <button
                            type="button"
                            className={`flex-1 text-left text-sm ${t.status === "done" ? "text-slate-400 line-through" : "text-slate-800"}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditing({ id: t.id, field: "title" });
                            }}
                            data-testid={`text-title-${t.id}`}
                          >
                            {t.title}
                          </button>
                        )}

                        {isEditingDue ? (
                          <Input
                            type="datetime-local"
                            autoFocus
                            defaultValue={dueLocalInput(t.dueAt)}
                            onBlur={(e) => {
                              const v = e.currentTarget.value;
                              setEditing(null);
                              const iso = v ? new Date(v).toISOString() : null;
                              if (iso !== t.dueAt) patchMut.mutate({ id: t.id, body: { dueAt: iso } });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                              if (e.key === "Escape") setEditing(null);
                            }}
                            className="w-52"
                            data-testid={`input-due-${t.id}`}
                          />
                        ) : (
                          <button
                            type="button"
                            className="text-xs text-slate-500 hover:text-slate-800"
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditing({ id: t.id, field: "due" });
                            }}
                            data-testid={`text-due-${t.id}`}
                          >
                            {t.dueAt ? formatDue(t.dueAt) : "Sett dato"}
                          </button>
                        )}

                        <button
                          type="button"
                          className={`rounded px-2 py-1 text-[10px] font-semibold uppercase ${
                            t.priorityUrgent ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-500"
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePrio(t, "priorityUrgent");
                          }}
                          data-testid={`button-urgent-${t.id}`}
                          title="Haster (Eisenhower)"
                        >
                          U
                        </button>
                        <button
                          type="button"
                          className={`rounded px-2 py-1 text-[10px] font-semibold uppercase ${
                            t.priorityImportant ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-500"
                          }`}
                          onClick={(e) => {
                            e.stopPropagation();
                            togglePrio(t, "priorityImportant");
                          }}
                          data-testid={`button-important-${t.id}`}
                          title="Viktig (Eisenhower)"
                        >
                          V
                        </button>

                        {t.projectId && (
                          <Badge variant="secondary" className="text-[10px]">
                            Prosjekt
                          </Badge>
                        )}

                        <button
                          type="button"
                          className="opacity-0 transition group-hover:opacity-100"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (confirm("Slett denne oppgaven?")) deleteMut.mutate(t.id);
                          }}
                          data-testid={`button-delete-${t.id}`}
                          title="Slett"
                        >
                          <span className="text-rose-500">×</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}

        <p className="text-xs text-slate-400">
          Tastatursnarveier: <kbd className="rounded border px-1">j</kbd>/<kbd className="rounded border px-1">k</kbd> bla, <kbd className="rounded border px-1">mellomrom</kbd> marker ferdig.
        </p>
      </div>
    </NerveShell>
  );
}
