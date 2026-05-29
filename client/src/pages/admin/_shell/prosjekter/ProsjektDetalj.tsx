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
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";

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

// ===== Task #2972 — filtre & lagrede visninger =====
const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: "todo", label: "Å gjøre" },
  { value: "in_progress", label: "Pågår" },
  { value: "blocked", label: "Blokkert" },
  { value: "done", label: "Ferdig" },
  { value: "cancelled", label: "Avlyst" },
];
const PRIORITY_OPTIONS: { value: TaskFilters["priority"]; label: string }[] = [
  { value: undefined, label: "Alle" },
  { value: "urgent_and_important", label: "Haster + viktig" },
  { value: "urgent", label: "Haster" },
  { value: "important", label: "Viktig" },
  { value: "none", label: "Uten flagg" },
];
const DUE_RANGE_OPTIONS: { value: TaskFilters["dueRange"]; label: string }[] = [
  { value: undefined, label: "Alle" },
  { value: "overdue", label: "Forfalt" },
  { value: "today", label: "I dag" },
  { value: "this_week", label: "Denne uka" },
  { value: "next_week", label: "Neste uke" },
  { value: "no_due", label: "Uten forfall" },
];

type TaskFilters = {
  statuses?: string[];
  assigneeUserIds?: string[];
  priority?: "urgent" | "important" | "urgent_and_important" | "none";
  dueRange?: "overdue" | "today" | "this_week" | "next_week" | "no_due";
};

type SavedView = {
  id: string;
  userId: string;
  scope: string;
  name: string;
  viewMode: string | null;
  filters: TaskFilters;
};

function startOfDay(d: Date): Date { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function endOfDay(d: Date): Date { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }
function startOfWeek(d: Date): Date {
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7; // mandag = 0
  x.setDate(x.getDate() - dow);
  return x;
}

function applyFilters(rows: TaskRow[], f: TaskFilters): TaskRow[] {
  if (!f.statuses && !f.assigneeUserIds && !f.priority && !f.dueRange) return rows;
  const now = new Date();
  const today0 = startOfDay(now);
  const today1 = endOfDay(now);
  const week0 = startOfWeek(now);
  const week1 = endOfDay(new Date(week0.getTime() + 6 * 86400000));
  const next0 = new Date(week0.getTime() + 7 * 86400000);
  const next1 = endOfDay(new Date(next0.getTime() + 6 * 86400000));
  return rows.filter((t) => {
    if (f.statuses && f.statuses.length && !f.statuses.includes(t.status)) return false;
    if (f.assigneeUserIds && f.assigneeUserIds.length) {
      const a = t.assigneeUserId ?? "__none__";
      if (!f.assigneeUserIds.includes(a)) return false;
    }
    if (f.priority) {
      if (f.priority === "urgent_and_important" && !(t.priorityUrgent && t.priorityImportant)) return false;
      if (f.priority === "urgent" && !t.priorityUrgent) return false;
      if (f.priority === "important" && !t.priorityImportant) return false;
      if (f.priority === "none" && (t.priorityUrgent || t.priorityImportant)) return false;
    }
    if (f.dueRange) {
      if (f.dueRange === "no_due") return !t.dueAt;
      if (!t.dueAt) return false;
      const due = new Date(t.dueAt);
      if (f.dueRange === "overdue" && !(due < today0 && t.status !== "done")) return false;
      if (f.dueRange === "today" && !(due >= today0 && due <= today1)) return false;
      if (f.dueRange === "this_week" && !(due >= week0 && due <= week1)) return false;
      if (f.dueRange === "next_week" && !(due >= next0 && due <= next1)) return false;
    }
    return true;
  });
}

function filterCount(f: TaskFilters): number {
  let n = 0;
  if (f.statuses && f.statuses.length) n++;
  if (f.assigneeUserIds && f.assigneeUserIds.length) n++;
  if (f.priority) n++;
  if (f.dueRange) n++;
  return n;
}

function useUrlParams(): { p: string | null; t: string | null } {
  if (typeof window === "undefined") return { p: null, t: null };
  const sp = new URLSearchParams(window.location.search);
  return { p: sp.get("p"), t: sp.get("t") };
}

function parseStateFromUrl(): { view: ViewMode; filters: TaskFilters } {
  if (typeof window === "undefined") return { view: "liste", filters: {} };
  const sp = new URLSearchParams(window.location.search);
  const viewParam = sp.get("view");
  const view: ViewMode =
    (VIEW_MODES as ReadonlyArray<{ id: string }>).some((m) => m.id === viewParam)
      ? (viewParam as ViewMode)
      : "liste";
  const statusesParam = sp.get("statuses");
  const statuses = statusesParam ? statusesParam.split(",").filter(Boolean) : undefined;
  const priorityParam = sp.get("priority") as TaskFilters["priority"] | null;
  const priority = priorityParam || undefined;
  const dueParam = sp.get("due") as TaskFilters["dueRange"] | null;
  const dueRange = dueParam || undefined;
  const assigneesParam = sp.get("assignees");
  const assigneeUserIds = assigneesParam ? assigneesParam.split(",").filter(Boolean) : undefined;
  return { view, filters: { statuses, priority, dueRange, assigneeUserIds } };
}

function buildQueryString(
  projectId: string | null,
  taskId: string | null,
  view: ViewMode,
  filters: TaskFilters,
): string {
  const sp = new URLSearchParams();
  if (projectId) sp.set("p", projectId);
  if (taskId) sp.set("t", taskId);
  if (view !== "liste") sp.set("view", view);
  if (filters.statuses?.length) sp.set("statuses", filters.statuses.join(","));
  if (filters.priority) sp.set("priority", filters.priority);
  if (filters.dueRange) sp.set("due", filters.dueRange);
  if (filters.assigneeUserIds?.length) sp.set("assignees", filters.assigneeUserIds.join(","));
  return sp.toString();
}

function sortedJoin(a?: string[]): string {
  return (a ?? []).slice().sort().join(",");
}

export default function ProsjektDetalj() {
  const [, setLocation] = useLocation();
  const params = useUrlParams();
  const projectId = params.p;
  const initialState = useMemo(() => parseStateFromUrl(), []);
  const [view, setView] = useState<ViewMode>(initialState.view);
  const [openTaskId, setOpenTaskId] = useState<string | null>(params.t);
  const [filters, setFilters] = useState<TaskFilters>(initialState.filters);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [shareWithTeam, setShareWithTeam] = useState(false);
  const qc = useQueryClient();
  const { toast } = useToast();

  // Reflekter ?t=… i state ved første render.
  useEffect(() => { setOpenTaskId(params.t); }, [params.t]);

  // Speile view + filtre i URL via replaceState (spammer ikke Back-knappen).
  useEffect(() => {
    const qs = buildQueryString(projectId, openTaskId, view, filters);
    const newUrl = `${window.location.pathname}?${qs}`;
    window.history.replaceState(null, "", newUrl);
  }, [projectId, openTaskId, view, filters]);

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

  // ----- saved views (Task #2972)
  const savedViewsQ = useQuery<{ views: SavedView[] }>({
    queryKey: ["/api/admin/projects", projectId, "saved-views"],
    enabled: !!projectId,
    queryFn: async () => (await apiRequest("GET", `/api/admin/projects/${projectId}/saved-views`)).json(),
  });
  function invalidateSavedViews() {
    qc.invalidateQueries({ queryKey: ["/api/admin/projects", projectId, "saved-views"] });
  }
  const createSavedView = useMutation({
    mutationFn: async ({ name, share }: { name: string; share: boolean }) =>
      (await apiRequest("POST", `/api/admin/projects/${projectId}/saved-views`, {
        name,
        viewMode: view,
        filters,
        scope: share ? "project" : "user",
      })).json(),
    onSuccess: (data: { view: SavedView }) => {
      setSaveName(""); setSaveOpen(false); setShareWithTeam(false);
      invalidateSavedViews();
      toast({ title: data.view?.scope === "project" ? "Team-visning lagret" : "Visning lagret" });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke lagre", description: e.message, variant: "destructive" }),
  });
  const deleteSavedView = useMutation({
    mutationFn: async (id: string) =>
      (await apiRequest("DELETE", `/api/admin/projects/${projectId}/saved-views/${id}`)).json(),
    onSuccess: () => { invalidateSavedViews(); },
  });

  // activeViewId avledes ved å sammenligne nåværende filtre + view mot lagrede visninger.
  const activeViewId = useMemo(() => {
    const views = savedViewsQ.data?.views ?? [];
    if (!views.length) return null;
    return views.find((v) => {
      if (v.viewMode && v.viewMode !== view) return false;
      const vf = v.filters ?? {};
      if (sortedJoin(vf.statuses) !== sortedJoin(filters.statuses)) return false;
      if ((vf.priority ?? "") !== (filters.priority ?? "")) return false;
      if ((vf.dueRange ?? "") !== (filters.dueRange ?? "")) return false;
      if (sortedJoin(vf.assigneeUserIds) !== sortedJoin(filters.assigneeUserIds)) return false;
      return true;
    })?.id ?? null;
  }, [filters, view, savedViewsQ.data?.views]);

  function applySavedView(v: SavedView) {
    setFilters(v.filters ?? {});
    if (v.viewMode && (VIEW_MODES as ReadonlyArray<{ id: string }>).some((m) => m.id === v.viewMode)) {
      setView(v.viewMode as ViewMode);
    }
  }
  function clearFilters() {
    setFilters({});
  }
  function toggleStatus(s: string) {
    setFilters((f) => {
      const cur = new Set(f.statuses ?? []);
      if (cur.has(s)) cur.delete(s); else cur.add(s);
      return { ...f, statuses: cur.size ? Array.from(cur) : undefined };
    });
  }
  function toggleAssignee(id: string) {
    setFilters((f) => {
      const cur = new Set(f.assigneeUserIds ?? []);
      if (cur.has(id)) cur.delete(id); else cur.add(id);
      return { ...f, assigneeUserIds: cur.size ? Array.from(cur) : undefined };
    });
  }

  const allTasks = useMemo(() => projQ.data?.tasks ?? [], [projQ.data?.tasks]);
  const tasks = useMemo(() => applyFilters(allTasks, filters), [allTasks, filters]);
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

        {/* FILTER-BAR (Task #2972) */}
        {view !== "aktivitet" && (
          <FilterBar
            filters={filters}
            members={projQ.data?.members ?? []}
            tasksCount={tasks.length}
            totalCount={allTasks.length}
            onToggleStatus={toggleStatus}
            onToggleAssignee={toggleAssignee}
            onPriority={(p) => { setFilters((f) => ({ ...f, priority: p })); }}
            onDueRange={(d) => { setFilters((f) => ({ ...f, dueRange: d })); }}
            onClear={clearFilters}
            savedViews={savedViewsQ.data?.views ?? []}
            activeViewId={activeViewId}
            onApplyView={applySavedView}
            onDeleteView={(id) => deleteSavedView.mutate(id)}
            saveOpen={saveOpen}
            setSaveOpen={setSaveOpen}
            saveName={saveName}
            setSaveName={setSaveName}
            shareWithTeam={shareWithTeam}
            setShareWithTeam={setShareWithTeam}
            canSave={!!projectId && filterCount(filters) > 0}
            canShare={projQ.data?.myRole === "owner"}
            saving={createSavedView.isPending}
            onSave={() => saveName.trim() && createSavedView.mutate({ name: saveName.trim(), share: shareWithTeam })}
          />
        )}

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

// =============================== FILTER-BAR ===============================
type FilterBarProps = {
  filters: TaskFilters;
  members: { userId: string; displayName: string | null; email: string | null }[];
  tasksCount: number;
  totalCount: number;
  onToggleStatus: (s: string) => void;
  onToggleAssignee: (id: string) => void;
  onPriority: (p: TaskFilters["priority"]) => void;
  onDueRange: (d: TaskFilters["dueRange"]) => void;
  onClear: () => void;
  savedViews: SavedView[];
  activeViewId: string | null;
  onApplyView: (v: SavedView) => void;
  onDeleteView: (id: string) => void;
  saveOpen: boolean;
  setSaveOpen: (b: boolean) => void;
  saveName: string;
  setSaveName: (s: string) => void;
  shareWithTeam: boolean;
  setShareWithTeam: (b: boolean) => void;
  canSave: boolean;
  canShare: boolean;
  saving: boolean;
  onSave: () => void;
};

function FilterBar(p: FilterBarProps) {
  const activeStatuses = new Set(p.filters.statuses ?? []);
  const activeAssignees = new Set(p.filters.assigneeUserIds ?? []);
  const count = filterCount(p.filters);
  const assigneeOptions: { value: string; label: string }[] = [
    { value: "__none__", label: "Uten tildelt" },
    ...p.members.map((m) => ({
      value: m.userId,
      label: m.displayName ?? m.email ?? m.userId,
    })),
  ];

  return (
    <Card className="flex flex-wrap items-center gap-2 p-2" data-testid="filter-bar">
      {/* Status multi-select */}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" data-testid="filter-status">
            Status{activeStatuses.size > 0 && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-700">{activeStatuses.size}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-56 p-2">
          <ul className="space-y-1">
            {STATUS_OPTIONS.map((s) => (
              <li key={s.value} className="flex items-center gap-2">
                <Checkbox
                  id={`f-status-${s.value}`}
                  checked={activeStatuses.has(s.value)}
                  onCheckedChange={() => p.onToggleStatus(s.value)}
                  data-testid={`filter-status-${s.value}`}
                />
                <label htmlFor={`f-status-${s.value}`} className="cursor-pointer text-sm">{s.label}</label>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>

      {/* Assignee multi-select */}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" data-testid="filter-assignee">
            Tilordnet{activeAssignees.size > 0 && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] text-amber-700">{activeAssignees.size}</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="max-h-64 w-64 overflow-y-auto p-2">
          {assigneeOptions.length === 0 && (
            <p className="text-xs text-slate-400">Ingen medlemmer enda.</p>
          )}
          <ul className="space-y-1">
            {assigneeOptions.map((a) => (
              <li key={a.value} className="flex items-center gap-2">
                <Checkbox
                  id={`f-assignee-${a.value}`}
                  checked={activeAssignees.has(a.value)}
                  onCheckedChange={() => p.onToggleAssignee(a.value)}
                  data-testid={`filter-assignee-${a.value}`}
                />
                <label htmlFor={`f-assignee-${a.value}`} className="cursor-pointer truncate text-sm">{a.label}</label>
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>

      {/* Priority single-select */}
      <select
        className="rounded border border-slate-300 bg-white px-2 py-1 text-sm"
        value={p.filters.priority ?? ""}
        onChange={(e) => p.onPriority((e.target.value || undefined) as TaskFilters["priority"])}
        data-testid="filter-priority"
      >
        {PRIORITY_OPTIONS.map((o) => (
          <option key={o.value ?? "any"} value={o.value ?? ""}>Prio: {o.label}</option>
        ))}
      </select>

      {/* Due range single-select */}
      <select
        className="rounded border border-slate-300 bg-white px-2 py-1 text-sm"
        value={p.filters.dueRange ?? ""}
        onChange={(e) => p.onDueRange((e.target.value || undefined) as TaskFilters["dueRange"])}
        data-testid="filter-due"
      >
        {DUE_RANGE_OPTIONS.map((o) => (
          <option key={o.value ?? "any"} value={o.value ?? ""}>Forfall: {o.label}</option>
        ))}
      </select>

      {count > 0 && (
        <Button variant="ghost" size="sm" onClick={p.onClear} data-testid="filter-clear">
          Nullstill
        </Button>
      )}

      <span className="text-xs text-slate-500" data-testid="filter-count">
        Viser {p.tasksCount} av {p.totalCount}
      </span>

      <div className="ml-auto flex items-center gap-2">
        {/* Saved-views dropdown */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" data-testid="saved-views-trigger">
              {p.activeViewId
                ? p.savedViews.find((v) => v.id === p.activeViewId)?.name ?? "Lagrede visninger"
                : "Lagrede visninger"}
              <span className="ml-1 text-slate-400">▾</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-1" align="end">
            {(() => {
              // API returnerer kun egne user-scoped visninger + alle project-scoped.
              // Dermed: scope==='user' => alltid "mine", scope==='project' => team.
              const myViews = p.savedViews.filter((v) => v.scope !== "project");
              const teamViews = p.savedViews.filter((v) => v.scope === "project");
              const hasAny = myViews.length > 0 || teamViews.length > 0;

              function renderView(v: SavedView, canDelete: boolean) {
                return (
                  <li key={v.id} className="flex items-center gap-1" data-testid={`saved-view-${v.id}`}>
                    <button
                      type="button"
                      className={`flex-1 truncate rounded px-2 py-1 text-left text-sm hover:bg-slate-100 ${
                        p.activeViewId === v.id ? "bg-amber-50 text-amber-800" : ""
                      }`}
                      onClick={() => p.onApplyView(v)}
                      data-testid={`saved-view-apply-${v.id}`}
                    >
                      {v.name}
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        className="rounded px-2 py-1 text-xs text-slate-400 hover:text-rose-600"
                        onClick={() => p.onDeleteView(v.id)}
                        data-testid={`saved-view-delete-${v.id}`}
                        title="Slett"
                      >
                        ×
                      </button>
                    )}
                  </li>
                );
              }

              return (
                <>
                  {!hasAny && (
                    <p className="px-2 py-2 text-xs text-slate-400" data-testid="saved-views-empty">
                      Ingen lagrede visninger enda.
                    </p>
                  )}
                  {myViews.length > 0 && (
                    <div>
                      <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Mine visninger
                      </p>
                      <ul className="space-y-0.5" data-testid="saved-views-mine">
                        {myViews.map((v) => renderView(v, true))}
                      </ul>
                    </div>
                  )}
                  {teamViews.length > 0 && (
                    <div className={myViews.length > 0 ? "mt-2 border-t border-slate-100 pt-1" : ""}>
                      <p className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Team-visninger
                      </p>
                      <ul className="space-y-0.5" data-testid="saved-views-team">
                        {teamViews.map((v) => renderView(v, p.canShare))}
                      </ul>
                    </div>
                  )}
                </>
              );
            })()}
          </PopoverContent>
        </Popover>

        {/* Save current filter as view */}
        <Popover open={p.saveOpen} onOpenChange={p.setSaveOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" disabled={!p.canSave} data-testid="saved-views-save">
              Lagre som visning
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 space-y-2 p-3" align="end">
            <p className="text-xs text-slate-500">Navn på visning</p>
            <Input
              value={p.saveName}
              onChange={(e) => p.setSaveName(e.target.value)}
              placeholder="Mine pågående"
              onKeyDown={(e) => { if (e.key === "Enter" && p.saveName.trim()) p.onSave(); }}
              data-testid="saved-views-name"
            />
            {p.canShare && (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-700">
                <Checkbox
                  checked={p.shareWithTeam}
                  onCheckedChange={(checked) => p.setShareWithTeam(!!checked)}
                  data-testid="saved-views-share-team"
                />
                Del med teamet
              </label>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => p.setSaveOpen(false)}>Avbryt</Button>
              <Button
                size="sm"
                disabled={!p.saveName.trim() || p.saving}
                onClick={p.onSave}
                data-testid="saved-views-confirm"
              >
                Lagre
              </Button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </Card>
  );
}
