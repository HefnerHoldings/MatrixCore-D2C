// Task #2966 — Drawer for én oppgave i prosjekt-detalj: detaljer, kommentarer,
// sjekkliste, vedlegg, dependencies og recurring-regel.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
// Task #2970 — Direkte fil-opplasting til prosjekt-vedlegg via samme
// ObjectUploader-komponent som Studio/DAM bruker. Filene signeres
// med en task-spesifikk PUT-URL og registreres som vedlegg på samme
// måte som en manuelt limt-inn URL.
import { ObjectUploader } from "@/components/ObjectUploader";
import type { UppyFile } from "@uppy/core";

type TaskDetail = {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priorityUrgent: boolean;
  priorityImportant: boolean;
  dueAt: string | null;
  startAt: string | null;
  assigneeUserId: string | null;
  estimatedMinutes: number | null;
  actualMinutes: number | null;
  isMilestone: boolean;
  recurringRule: { freq?: string; interval?: number } | null;
};

type Comment = { id: string; body: string; mentions: string[]; createdAt: string; authorName: string | null; authorUserId: string };
type ChecklistItem = { id: string; title: string; done: boolean; position: number };
type Attachment = { id: string; name: string; url: string; sizeBytes: number | null };
type Dependency = { id: string; fromTaskId: string; toTaskId: string; type: string };

const STATUSES = ["todo", "in_progress", "blocked", "done", "cancelled"];

export function TaskDrawer({
  taskId,
  projectTasks,
  onClose,
  onChanged,
}: {
  taskId: string | null;
  projectTasks: { id: string; title: string }[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const qc = useQueryClient();
  const { toast } = useToast();
  const open = !!taskId;

  const taskQ = useQuery<{ task: TaskDetail }>({
    queryKey: ["/api/admin/tasks", taskId],
    enabled: open,
    queryFn: async () => {
      const r = await apiRequest("GET", `/api/admin/tasks/${taskId}`);
      return r.json();
    },
  });

  const commentsQ = useQuery<{ comments: Comment[] }>({
    queryKey: ["/api/admin/tasks", taskId, "comments"],
    enabled: open,
    queryFn: async () => (await apiRequest("GET", `/api/admin/tasks/${taskId}/comments`)).json(),
  });

  const checklistQ = useQuery<{ items: ChecklistItem[] }>({
    queryKey: ["/api/admin/tasks", taskId, "checklist"],
    enabled: open,
    queryFn: async () => (await apiRequest("GET", `/api/admin/tasks/${taskId}/checklist`)).json(),
  });

  const attachQ = useQuery<{ attachments: Attachment[] }>({
    queryKey: ["/api/admin/tasks", taskId, "attachments"],
    enabled: open,
    queryFn: async () => (await apiRequest("GET", `/api/admin/tasks/${taskId}/attachments`)).json(),
  });

  const depsQ = useQuery<{ dependencies: Dependency[] }>({
    queryKey: ["/api/admin/tasks", taskId, "dependencies"],
    enabled: open,
    queryFn: async () => (await apiRequest("GET", `/api/admin/tasks/${taskId}/dependencies`)).json(),
  });

  function invalidate(key: string) {
    qc.invalidateQueries({ queryKey: ["/api/admin/tasks", taskId, key] });
  }

  const patchTask = useMutation({
    mutationFn: async (body: Record<string, unknown>) => {
      const r = await apiRequest("PATCH", `/api/admin/tasks/${taskId}`, body);
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/tasks", taskId] });
      onChanged();
    },
    onError: (e: Error) => toast({ title: "Kunne ikke oppdatere", description: e.message, variant: "destructive" }),
  });

  const addComment = useMutation({
    mutationFn: async (body: string) => (await apiRequest("POST", `/api/admin/tasks/${taskId}/comments`, { body })).json(),
    onSuccess: () => invalidate("comments"),
    onError: (e: Error) => toast({ title: "Kunne ikke kommentere", description: e.message, variant: "destructive" }),
  });

  const addChecklist = useMutation({
    mutationFn: async (title: string) => (await apiRequest("POST", `/api/admin/tasks/${taskId}/checklist`, { title })).json(),
    onSuccess: () => invalidate("checklist"),
  });
  const patchChecklist = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      (await apiRequest("PATCH", `/api/admin/tasks/${taskId}/checklist/${id}`, body)).json(),
    onSuccess: () => invalidate("checklist"),
  });
  const deleteChecklist = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/tasks/${taskId}/checklist/${id}`)).json(),
    onSuccess: () => invalidate("checklist"),
  });

  const addAttachment = useMutation({
    mutationFn: async (body: { name: string; url: string }) =>
      (await apiRequest("POST", `/api/admin/tasks/${taskId}/attachments`, body)).json(),
    onSuccess: () => invalidate("attachments"),
    onError: (e: Error) => toast({ title: "Kunne ikke legge til vedlegg", description: e.message, variant: "destructive" }),
  });
  const deleteAttachment = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/tasks/${taskId}/attachments/${id}`)).json(),
    onSuccess: () => invalidate("attachments"),
  });

  const addDep = useMutation({
    mutationFn: async (fromTaskId: string) =>
      (await apiRequest("POST", `/api/admin/tasks/${taskId}/dependencies`, { fromTaskId })).json(),
    onSuccess: () => {
      invalidate("dependencies");
      onChanged();
    },
    onError: (e: Error) => toast({ title: "Kunne ikke koble", description: e.message, variant: "destructive" }),
  });
  const deleteDep = useMutation({
    mutationFn: async (id: string) => (await apiRequest("DELETE", `/api/admin/tasks/${taskId}/dependencies/${id}`)).json(),
    onSuccess: () => {
      invalidate("dependencies");
      onChanged();
    },
  });

  const setRecurring = useMutation({
    mutationFn: async (rule: object | null) =>
      (await apiRequest("PATCH", `/api/admin/tasks/${taskId}/recurring`, { rule })).json(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/tasks", taskId] }),
  });

  const [commentDraft, setCommentDraft] = useState("");
  const [checklistDraft, setChecklistDraft] = useState("");
  const [attachName, setAttachName] = useState("");
  const [attachUrl, setAttachUrl] = useState("");
  const [depFromId, setDepFromId] = useState("");

  useEffect(() => {
    setCommentDraft("");
    setChecklistDraft("");
    setAttachName("");
    setAttachUrl("");
    setDepFromId("");
  }, [taskId]);

  const task = taskQ.data?.task;

  return (
    <Sheet open={open} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl" data-testid="task-drawer">
        <SheetHeader>
          <SheetTitle>{task?.title ?? "Oppgave"}</SheetTitle>
        </SheetHeader>
        {!task ? (
          <p className="mt-4 text-sm text-slate-500">Laster…</p>
        ) : (
          <div className="mt-4 space-y-6">
            {/* DETALJER */}
            <section className="space-y-3" data-testid="drawer-section-details">
              <div>
                <label className="text-xs font-medium text-slate-600">Tittel</label>
                <Input
                  defaultValue={task.title}
                  onBlur={(e) =>
                    e.currentTarget.value.trim() !== task.title &&
                    patchTask.mutate({ title: e.currentTarget.value.trim() })
                  }
                  data-testid="drawer-title"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600">Beskrivelse</label>
                <Textarea
                  defaultValue={task.description ?? ""}
                  rows={3}
                  onBlur={(e) =>
                    e.currentTarget.value !== (task.description ?? "") &&
                    patchTask.mutate({ description: e.currentTarget.value })
                  }
                  data-testid="drawer-description"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600">Status</label>
                  <select
                    className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
                    value={task.status}
                    onChange={(e) => patchTask.mutate({ status: e.target.value })}
                    data-testid="drawer-status"
                  >
                    {STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600">Estimat (min)</label>
                  <Input
                    type="number"
                    defaultValue={task.estimatedMinutes ?? ""}
                    onBlur={(e) => {
                      const v = e.currentTarget.value === "" ? null : Number(e.currentTarget.value);
                      patchTask.mutate({ estimatedMinutes: v });
                    }}
                    data-testid="drawer-estimate"
                  />
                </div>
              </div>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={task.priorityUrgent}
                    onCheckedChange={(v) => patchTask.mutate({ priorityUrgent: !!v })}
                    data-testid="drawer-urgent"
                  />
                  Haster
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={task.priorityImportant}
                    onCheckedChange={(v) => patchTask.mutate({ priorityImportant: !!v })}
                    data-testid="drawer-important"
                  />
                  Viktig
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <Checkbox
                    checked={task.isMilestone}
                    onCheckedChange={(v) => patchTask.mutate({ isMilestone: !!v })}
                    data-testid="drawer-milestone"
                  />
                  Milepæl
                </label>
              </div>
            </section>

            {/* RECURRING */}
            <section className="space-y-2" data-testid="drawer-section-recurring">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Gjentagelse</h3>
              <div className="flex items-center gap-2">
                <select
                  className="rounded border border-slate-300 px-2 py-1 text-sm"
                  value={task.recurringRule?.freq ?? ""}
                  onChange={(e) => {
                    if (!e.target.value) setRecurring.mutate(null);
                    else setRecurring.mutate({ freq: e.target.value, interval: 1 });
                  }}
                  data-testid="drawer-recurring-freq"
                >
                  <option value="">Ingen</option>
                  <option value="daily">Daglig</option>
                  <option value="weekly">Ukentlig</option>
                  <option value="monthly">Månedlig</option>
                </select>
                {task.recurringRule?.freq && (
                  <span className="text-xs text-slate-500">
                    hver {task.recurringRule.interval ?? 1}. {task.recurringRule.freq === "daily" ? "dag" : task.recurringRule.freq === "weekly" ? "uke" : "måned"}
                  </span>
                )}
              </div>
            </section>

            {/* DEPENDENCIES */}
            <section className="space-y-2" data-testid="drawer-section-deps">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Blokkeres av</h3>
              <ul className="space-y-1">
                {(depsQ.data?.dependencies ?? [])
                  .filter((d) => d.toTaskId === taskId)
                  .map((d) => {
                    const from = projectTasks.find((p) => p.id === d.fromTaskId);
                    return (
                      <li key={d.id} className="flex items-center justify-between text-sm" data-testid={`drawer-dep-${d.id}`}>
                        <span>{from?.title ?? d.fromTaskId}</span>
                        <Button variant="ghost" size="sm" onClick={() => deleteDep.mutate(d.id)} data-testid={`drawer-dep-remove-${d.id}`}>×</Button>
                      </li>
                    );
                  })}
              </ul>
              <div className="flex gap-2">
                <select
                  className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
                  value={depFromId}
                  onChange={(e) => setDepFromId(e.target.value)}
                  data-testid="drawer-dep-select"
                >
                  <option value="">Velg blokker-oppgave…</option>
                  {projectTasks.filter((p) => p.id !== taskId).map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
                <Button
                  size="sm"
                  disabled={!depFromId}
                  onClick={() => { addDep.mutate(depFromId); setDepFromId(""); }}
                  data-testid="drawer-dep-add"
                >
                  Koble
                </Button>
              </div>
            </section>

            {/* CHECKLIST */}
            <section className="space-y-2" data-testid="drawer-section-checklist">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Sjekkliste</h3>
              <ul className="space-y-1">
                {(checklistQ.data?.items ?? []).map((it) => (
                  <li key={it.id} className="flex items-center gap-2 text-sm" data-testid={`drawer-cl-${it.id}`}>
                    <Checkbox
                      checked={it.done}
                      onCheckedChange={(v) => patchChecklist.mutate({ id: it.id, body: { done: !!v } })}
                      data-testid={`drawer-cl-check-${it.id}`}
                    />
                    <span className={it.done ? "flex-1 text-slate-400 line-through" : "flex-1 text-slate-700"}>{it.title}</span>
                    <Button variant="ghost" size="sm" onClick={() => deleteChecklist.mutate(it.id)}>×</Button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <Input
                  value={checklistDraft}
                  onChange={(e) => setChecklistDraft(e.target.value)}
                  placeholder="Nytt punkt…"
                  data-testid="drawer-cl-input"
                />
                <Button
                  size="sm"
                  disabled={!checklistDraft.trim()}
                  onClick={() => { addChecklist.mutate(checklistDraft.trim()); setChecklistDraft(""); }}
                  data-testid="drawer-cl-add"
                >
                  Legg til
                </Button>
              </div>
            </section>

            {/* ATTACHMENTS */}
            <section className="space-y-2" data-testid="drawer-section-attachments">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Vedlegg</h3>
              <ul className="space-y-1">
                {(attachQ.data?.attachments ?? []).map((a) => (
                  <li key={a.id} className="flex items-center justify-between text-sm" data-testid={`drawer-att-${a.id}`}>
                    <a href={a.url} target="_blank" rel="noreferrer" className="text-sky-700 hover:underline">{a.name}</a>
                    <Button variant="ghost" size="sm" onClick={() => deleteAttachment.mutate(a.id)}>×</Button>
                  </li>
                ))}
              </ul>
              {/* Task #2970 — Dra-og-slipp fil-opplasting. Filene havner
                  under uploads/projects/<projectId>/<taskId>/<filnavn>. */}
              <ObjectUploader
                maxNumberOfFiles={5}
                maxFileSize={50 * 1024 * 1024}
                onGetUploadParameters={async (
                  file: UppyFile<Record<string, unknown>, Record<string, unknown>>,
                ) => {
                  const res = await apiRequest(
                    "POST",
                    `/api/admin/tasks/${taskId}/attachments/upload-url`,
                    { name: file.name, size: file.size ?? null, contentType: file.type ?? null },
                  );
                  const data = (await res.json()) as {
                    uploadURL: string;
                    objectPath: string;
                    safeName: string;
                    requiredHeaders?: Record<string, string>;
                  };
                  (file.meta as Record<string, unknown>).__objectPath = data.objectPath;
                  return {
                    method: "PUT" as const,
                    url: data.uploadURL,
                    headers: {
                      "Content-Type": file.type || "application/octet-stream",
                      ...(data.requiredHeaders ?? {}),
                    },
                  };
                }}
                onComplete={(result) => {
                  for (const f of result.successful ?? []) {
                    const objectPath = (f.meta as Record<string, unknown>).__objectPath as
                      | string
                      | undefined;
                    if (!objectPath) continue;
                    addAttachment.mutate({
                      name: f.name ?? "fil",
                      url: objectPath,
                    });
                  }
                }}
                buttonClassName="!text-xs !px-2 !py-1 !bg-slate-100 !text-slate-700 hover:!bg-slate-200"
              >
                Last opp filer
              </ObjectUploader>
              <details className="rounded border border-dashed border-slate-300 p-2">
                <summary className="cursor-pointer text-xs text-slate-500">
                  …eller lim inn en URL
                </summary>
                <div className="mt-2 space-y-2">
                  <Input
                    value={attachName}
                    onChange={(e) => setAttachName(e.target.value)}
                    placeholder="Filnavn"
                    data-testid="drawer-att-name"
                  />
                  <Input
                    value={attachUrl}
                    onChange={(e) => setAttachUrl(e.target.value)}
                    placeholder="URL (uploads/… eller https://…)"
                    data-testid="drawer-att-url"
                  />
                  <Button
                    size="sm"
                    disabled={!attachName.trim() || !attachUrl.trim()}
                    onClick={() => {
                      addAttachment.mutate({ name: attachName.trim(), url: attachUrl.trim() });
                      setAttachName("");
                      setAttachUrl("");
                    }}
                    data-testid="drawer-att-add"
                  >
                    Legg til vedlegg
                  </Button>
                </div>
              </details>
            </section>

            {/* COMMENTS */}
            <section className="space-y-2" data-testid="drawer-section-comments">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Kommentarer</h3>
              <ul className="space-y-2">
                {(commentsQ.data?.comments ?? []).map((c) => (
                  <li key={c.id} className="rounded border border-slate-100 bg-slate-50 p-2" data-testid={`drawer-comment-${c.id}`}>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{c.authorName ?? c.authorUserId}</span>
                      <span>{new Date(c.createdAt).toLocaleString("nb-NO")}</span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{c.body}</p>
                    {c.mentions.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {c.mentions.map((m) => (
                          <Badge key={m} className="bg-amber-100 text-amber-800">@{m}</Badge>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <Textarea
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                placeholder="Skriv en kommentar — bruk @brukernavn for å nevne noen"
                rows={2}
                data-testid="drawer-comment-input"
              />
              <Button
                size="sm"
                disabled={!commentDraft.trim()}
                onClick={() => { addComment.mutate(commentDraft.trim()); setCommentDraft(""); }}
                data-testid="drawer-comment-add"
              >
                Send
              </Button>
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
