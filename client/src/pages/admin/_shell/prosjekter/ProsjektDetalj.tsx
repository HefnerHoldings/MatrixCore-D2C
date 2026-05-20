// Task #2966 — Full prosjekt-detalj med multi-view (Liste/Kanban/Matrix/
// Tidslinje), medlems-administrasjon, buckets, aktivitets-feed og
// task-drawer med kommentarer/checklist/vedlegg/dependencies/recurring.
// Cmd+K-paletten lever globalt via ProjectCommandPalette.
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { prosjekterNav } from "./_nav";
import { apiRequest } from "@/lib/queryClient";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { ListeView, KanbanView, MatrixView, TidslinjeView, type TaskRow, type Bucket } from "./ProsjektDetalj-views";
import { TaskDrawer } from "./ProsjektDetalj-drawer";
import { ProjectCommandPalette } from "@/components/admin/ProjectCommandPalette";

type ProjectDetail = {
  project: { id: string; name: string; description: string | null; status: string; ownerUserId: string };
  members: { id: string; userId: string; role: string; displayName: string | null; email: string | null }[];
  tasks: TaskRow[];
  buckets: Bucket[];
  dependencies: { id: string; fromTaskId: string; toTaskId: string; type: string }[];
  timeline?: { earliestStart: Record<string, number>; totalLengthMinutes: number; criticalTaskIds: string[] };
  myRole?: string;
  canManage?: boolean;
};

type ActivityEntry = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
  userId: string | null;
  userName: string | null;
};

const accent = ACCENTS.amber;
const VIEW_MODES = [
  { id: "liste", label: "Liste" },
  { id: "kanban", label: "Kanban" },
  { id: "matrix", label: "Matrix" },
  { id: "tidslinje", label: "Tidslinje" },
  { id: "aktivitet", label: "Aktivitet" },
] as const;
type ViewMode = (typeof VIEW_MODES)[number]["id"];

function useUrlParams(): { p: string | null; t: string | null } {
  if (typeof window === "undefined") return { p: null, t: null };
  const sp = new URLSearchParams(window.location.search);
  return { p: sp.get("p"), t: sp.get("t") };
}

export default function ProsjektDetalj() {
  const [, setLocation] = useLocation();
  const params = useUrlParams();
  const projectId = params.p;
  const [view, setView] = useState<ViewMode>("liste");
  const [openTaskId, setOpenTaskId] = useState<string | null>(params.t);
  const qc = useQueryClient();
  const { toast } = useToast();

  // Reflekter ?t=… i state ved første render.
  useEffect(() => { setOpenTaskId(params.t); }, [params.t]);

  const projQ = useQuery<ProjectDetail>({
    queryKey: ["/api/admin/projects", projectId],
    enabled: !!projectId,
    queryFn: async () => (await apiRequest("GET", `/api/admin/projects/${projectId}`)).json(),
  });

  const activityQ = useQuery<{ entries: ActivityEntry[] }>({
    queryKey: ["/api/admin/projects", projectId, "activity"],
    enabled: !!projectId && view === "aktivitet",
    queryFn: async () => (await apiRequest("GET", `/api/admin/projects/${projectId}/activity`)).json(),
  });

  function invalidate() {
    qc.invalidateQueries({ queryKey: ["/api/admin/projects", projectId] });
  }

  const patchTask = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      (await apiRequest("PATCH", `/api/admin/tasks/${id}`, body)).json(),
    onSuccess: () => invalidate(),
    onError: (e: Error) => toast({ title: "Kunne ikke oppdatere", description: e.message, variant: "destructive" }),
  });
  function patch(id: string, body: Record<string, unknown>) { patchTask.mutate({ id, body }); }

  // ----- task create
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const createTask = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/admin/tasks", { projectId, title: newTaskTitle.trim() })).json(),
    onSuccess: () => { setNewTaskTitle(""); invalidate(); },
    onError: (e: Error) => toast({ title: "Kunne ikke opprette", description: e.message, variant: "destructive" }),
  });

  // ----- members
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("contributor");
  const inviteMember = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", `/api/admin/projects/${projectId}/members`, { email: inviteEmail.trim(), role: inviteRole })).json(),
    onSuccess: () => { setInviteEmail(""); invalidate(); toast({ title: "Medlem invitert" }); },
    onError: (e: Error) => toast({ title: "Kunne ikke invitere", description: e.message, variant: "destructive" }),
  });
  const removeMember = useMutation({
    mutationFn: async (id: string) =>
      (await apiRequest("DELETE", `/api/admin/projects/${projectId}/members/${id}`)).json(),
    onSuccess: () => invalidate(),
  });
  const updateMemberRole = useMutation({
    mutationFn: async ({ id, role }: { id: string; role: string }) =>
      (await apiRequest("PATCH", `/api/admin/projects/${projectId}/members/${id}`, { role })).json(),
    onSuccess: () => invalidate(),
  });

  // ----- buckets
  const [bucketName, setBucketName] = useState("");
  const createBucket = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", `/api/admin/projects/${projectId}/buckets`, { name: bucketName.trim() })).json(),
    onSuccess: () => { setBucketName(""); invalidate(); },
    onError: (e: Error) => toast({ title: "Kunne ikke opprette bucket", description: e.message, variant: "destructive" }),
  });
  const renameBucket = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) =>
      (await apiRequest("PATCH", `/api/admin/projects/${projectId}/buckets/${id}`, { name })).json(),
    onSuccess: () => invalidate(),
  });
  const deleteBucket = useMutation({
    mutationFn: async (id: string) =>
      (await apiRequest("DELETE", `/api/admin/projects/${projectId}/buckets/${id}`)).json(),
    onSuccess: () => invalidate(),
  });
  const reorderBuckets = useMutation({
    mutationFn: async (order: string[]) =>
      (await apiRequest("POST", `/api/admin/projects/${projectId}/buckets/reorder`, { order })).json(),
    onSuccess: () => invalidate(),
  });

  const tasks = useMemo(() => projQ.data?.tasks ?? [], [projQ.data?.tasks]);
  const buckets = useMemo(() => projQ.data?.buckets ?? [], [projQ.data?.buckets]);
  const deps = useMemo(() => projQ.data?.dependencies ?? [], [projQ.data?.dependencies]);
  const critical = projQ.data?.timeline ?? { earliestStart: {}, totalLengthMinutes: 0, criticalTaskIds: [] };
  const canManage = projQ.data?.canManage ?? false;
  const project = projQ.data?.project;

  if (!projectId) {
    return (
      <NerveShell
        activeHub="prosjekter"
        brand="Hefner Holdings"
        productName="MATRIX"
        pageCrumbs={["Prosjekter", "Detalj"]}
        pageTitle="Prosjekt"
        pageSubtitle="Mangler prosjekt-id"
        nav={prosjekterNav({ id: "start" })}
        accent={accent}
      >
        <Card className="p-6" data-testid="empty-project-id">
          <p className="text-sm text-slate-600">
            Ingen prosjekt valgt.{" "}
            <button className="text-amber-700 underline" onClick={() => setLocation("/admin/prosjekter")} data-testid="button-back-to-list">
              Tilbake til lista
            </button>
            .
          </p>
        </Card>
      </NerveShell>
    );
  }

  return (
    <NerveShell
      activeHub="prosjekter"
      brand="Hefner Holdings"
      productName="MATRIX"
      pageCrumbs={["Prosjekter", project?.name ?? "Detalj"]}
      pageTitle={project?.name ?? "Prosjekt"}
      pageSubtitle={project?.description ?? "Team-prosjekt"}
      nav={prosjekterNav({ id: "start" })}
      accent={accent}
      headerActions={
        <div className="flex items-center gap-2">
          <Badge variant="secondary" data-testid="badge-my-role">Min rolle: {projQ.data?.myRole ?? "—"}</Badge>
          <Button variant="outline" onClick={() => setLocation("/admin/prosjekter")} data-testid="button-back">
            Tilbake
          </Button>
        </div>
      }
    >
      <ProjectCommandPalette />

      <div className="space-y-4" data-testid="page-prosjekt-detalj">
        {/* VIEW-TABS */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
          {VIEW_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setView(m.id)}
              className={`rounded-t px-3 py-1.5 text-sm transition ${
                view === m.id ? "bg-amber-100 text-amber-800" : "text-slate-500 hover:text-slate-700"
              }`}
              data-testid={`tab-view-${m.id}`}
            >
              {m.label}
            </button>
          ))}
          <span className="ml-auto text-xs text-slate-400">Cmd+K for hurtigsøk</span>
        </div>

        {/* NEW-TASK INPUT */}
        <Card className="flex items-center gap-2 p-3">
          <Input
            value={newTaskTitle}
            onChange={(e) => setNewTaskTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && newTaskTitle.trim()) createTask.mutate(); }}
            placeholder="Ny oppgave — trykk Enter"
            data-testid="input-new-task"
          />
          <Button
            disabled={!newTaskTitle.trim() || createTask.isPending}
            onClick={() => createTask.mutate()}
            data-testid="button-create-task"
          >
            Opprett
          </Button>
        </Card>

        {projQ.isLoading && <p className="text-sm text-slate-500" data-testid="status-loading">Laster…</p>}
        {projQ.isError && (
          <p className="text-sm text-rose-600" data-testid="status-error">
            Kunne ikke laste: {(projQ.error as Error).message}
          </p>
        )}

        {/* MAIN VIEW */}
        {view === "liste" && (
          <ListeView tasks={tasks} patch={patch} openTask={setOpenTaskId} />
        )}
        {view === "kanban" && (
          <KanbanView tasks={tasks} buckets={buckets} patch={patch} openTask={setOpenTaskId} />
        )}
        {view === "matrix" && (
          <MatrixView tasks={tasks} patch={patch} openTask={setOpenTaskId} />
        )}
        {view === "tidslinje" && (
          <TidslinjeView tasks={tasks} dependencies={deps} critical={critical} openTask={setOpenTaskId} />
        )}
        {view === "aktivitet" && (
          <Card className="space-y-2 p-4" data-testid="view-aktivitet">
            <h3 className="text-sm font-semibold text-slate-700">Aktivitet</h3>
            {activityQ.isLoading && <p className="text-sm text-slate-500">Laster…</p>}
            {(activityQ.data?.entries ?? []).length === 0 && !activityQ.isLoading && (
              <p className="text-sm text-slate-400" data-testid="empty-activity">Ingen hendelser enda.</p>
            )}
            <ul className="divide-y divide-slate-100">
              {(activityQ.data?.entries ?? []).map((e) => (
                <li key={e.id} className="flex items-start gap-3 py-2 text-sm" data-testid={`activity-${e.id}`}>
                  <span className="w-40 text-xs text-slate-400">{new Date(e.createdAt).toLocaleString("nb-NO")}</span>
                  <span className="flex-1">
                    <strong>{e.userName ?? "system"}</strong>
                    <span className="ml-1 text-slate-600">{e.action}</span>
                    <span className="ml-1 text-slate-400">({e.entityType})</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {/* MEDLEMMER + BUCKETS */}
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="space-y-3 p-4" data-testid="section-members">
            <h3 className="text-sm font-semibold text-slate-700">Medlemmer</h3>
            <ul className="space-y-1">
              {(projQ.data?.members ?? []).map((m) => (
                <li key={m.id} className="flex items-center justify-between text-sm" data-testid={`member-${m.id}`}>
                  <span>
                    {m.displayName ?? m.email ?? m.userId}
                    <span className="ml-2 text-xs text-slate-400">{m.email}</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <select
                      className="rounded border border-slate-300 px-1 py-0.5 text-xs"
                      value={m.role}
                      disabled={!canManage || m.role === "owner"}
                      onChange={(e) => updateMemberRole.mutate({ id: m.id, role: e.target.value })}
                      data-testid={`member-role-${m.id}`}
                    >
                      <option value="owner">owner</option>
                      <option value="member">member</option>
                      <option value="contributor">contributor</option>
                      <option value="viewer">viewer</option>
                    </select>
                    {canManage && m.role !== "owner" && (
                      <Button variant="ghost" size="sm" onClick={() => removeMember.mutate(m.id)} data-testid={`member-remove-${m.id}`}>×</Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {canManage && (
              <div className="space-y-2 border-t border-slate-100 pt-2">
                <Input
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="E-post"
                  data-testid="input-invite-email"
                />
                <div className="flex gap-2">
                  <select
                    className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    data-testid="select-invite-role"
                  >
                    <option value="member">Member</option>
                    <option value="contributor">Contributor</option>
                    <option value="viewer">Viewer</option>
                  </select>
                  <Button
                    size="sm"
                    disabled={!inviteEmail.trim()}
                    onClick={() => inviteMember.mutate()}
                    data-testid="button-invite"
                  >
                    Inviter
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <Card className="space-y-3 p-4" data-testid="section-buckets">
            <h3 className="text-sm font-semibold text-slate-700">Buckets</h3>
            <ul className="space-y-1">
              {[...buckets].sort((a, b) => a.position - b.position).map((b, idx, arr) => (
                <li key={b.id} className="flex items-center gap-2 text-sm" data-testid={`bucket-${b.id}`}>
                  <Input
                    defaultValue={b.name}
                    onBlur={(e) => e.currentTarget.value.trim() !== b.name && renameBucket.mutate({ id: b.id, name: e.currentTarget.value.trim() })}
                    className="flex-1"
                    data-testid={`bucket-name-${b.id}`}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === 0}
                    onClick={() => {
                      const order = arr.map((x) => x.id);
                      [order[idx - 1], order[idx]] = [order[idx], order[idx - 1]];
                      reorderBuckets.mutate(order);
                    }}
                    data-testid={`bucket-up-${b.id}`}
                  >↑</Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === arr.length - 1}
                    onClick={() => {
                      const order = arr.map((x) => x.id);
                      [order[idx + 1], order[idx]] = [order[idx], order[idx + 1]];
                      reorderBuckets.mutate(order);
                    }}
                    data-testid={`bucket-down-${b.id}`}
                  >↓</Button>
                  {canManage && (
                    <Button variant="ghost" size="sm" onClick={() => deleteBucket.mutate(b.id)} data-testid={`bucket-remove-${b.id}`}>×</Button>
                  )}
                </li>
              ))}
            </ul>
            <div className="flex gap-2 border-t border-slate-100 pt-2">
              <Input
                value={bucketName}
                onChange={(e) => setBucketName(e.target.value)}
                placeholder="Ny bucket"
                data-testid="input-new-bucket"
              />
              <Button
                size="sm"
                disabled={!bucketName.trim()}
                onClick={() => createBucket.mutate()}
                data-testid="button-create-bucket"
              >
                Legg til
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <TaskDrawer
        taskId={openTaskId}
        projectTasks={tasks.map((t) => ({ id: t.id, title: t.title }))}
        onClose={() => setOpenTaskId(null)}
        onChanged={invalidate}
      />
    </NerveShell>
  );
}
