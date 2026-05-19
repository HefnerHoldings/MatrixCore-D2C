import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, NerveShell, StatusPill, matrixcoreNav } from "../shared/_shell";
import { useAdminMe } from "@/hooks/useAdminMe";
import { fetchJson } from "@/hooks/useAdminApi";
import {
  ADMIN_HOME_WIDGETS,
  defaultLayoutForRole,
  widgetsForRole,
  type AdminHomeWidgetKey,
  type AdminHomeWidgetMeta,
  type AdminRole,
} from "@shared/feature-catalogs/admin-home-widgets";
import { ROLE_LABELS, type UserRole } from "@shared/permissions";
import { useHomeConfirmTrashRemoval } from "../shared/homeRemovePref";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.cyan;

const ROLE_TABS: AdminRole[] = ["superadmin", "admin", "marketer", "editor", "viewer"];

type LayoutResponse = {
  role: AdminRole;
  frontId: string | null;
  widgets: AdminHomeWidgetKey[];
  hidden: AdminHomeWidgetKey[];
  isDefault: boolean;
  updatedAt: string | null;
  source?: "personal" | "role" | "default";
  hasPersonal?: boolean;
  hasRoleDefault?: boolean;
};

type LayoutScope = "personal" | "role";

// Task #869 — `scope` styrer om layouten lagres per bruker (default) eller
// som rolle-default for alle brukere med samme rolle.
async function putLayout(role: AdminRole, widgets: AdminHomeWidgetKey[], scope: LayoutScope): Promise<void> {
  const res = await fetch(`/api/admin/home/layout/${role}`, {
    method: "PUT",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ widgets, hidden: [], scope }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Kunne ikke lagre");
}

async function resetLayout(role: AdminRole, scope: LayoutScope): Promise<void> {
  const res = await fetch(`/api/admin/home/layout/${role}/reset`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scope }),
  });
  if (!res.ok) throw new Error("Kunne ikke nullstille");
}

export default function HjemskjermOppsett() {
  const { user } = useAdminMe();
  const sessionRole = (user?.role ?? "viewer") as AdminRole;
  const isPriv = sessionRole === "superadmin" || sessionRole === "admin";
  const allowedRoles = isPriv ? ROLE_TABS : [sessionRole];
  const [activeRole, setActiveRole] = useState<AdminRole>(sessionRole);
  // Task #869 — Velg om endringene gjelder kun deg selv (personlig) eller
  // alle med samme rolle (rolle-default). Ikke-admins kan kun lagre
  // personlig på sin egen rolle.
  const [scope, setScope] = useState<LayoutScope>("personal");
  // Task #1648 — Bryter for «bekreft før fjerning via søppelkasse-dra».
  // Lagres per nettleser i localStorage og leses av HjemskjermRouter.
  const [confirmTrashRemoval, setConfirmTrashRemoval] = useHomeConfirmTrashRemoval();
  const qc = useQueryClient();

  useEffect(() => {
    if (!allowedRoles.includes(activeRole)) {
      setActiveRole(allowedRoles[0]);
    }
  }, [allowedRoles, activeRole]);

  const layoutQ = useQuery<LayoutResponse>({
    queryKey: [`/api/admin/home/layout/${activeRole}`],
    queryFn: () => fetchJson(`/api/admin/home/layout/${activeRole}`),
    staleTime: 0,
  });

  const allowed = useMemo(() => widgetsForRole(activeRole), [activeRole]);
  const allowedKeys = useMemo(() => new Set(allowed.map((w) => w.key)), [allowed]);

  const [draft, setDraft] = useState<AdminHomeWidgetKey[]>([]);
  useEffect(() => {
    if (!layoutQ.data) return;
    const next = (layoutQ.data.widgets.length > 0 ? layoutQ.data.widgets : defaultLayoutForRole(activeRole))
      .filter((k) => allowedKeys.has(k));
    setDraft([...next]);
  }, [layoutQ.data, activeRole, allowedKeys]);

  const available = useMemo(
    () => allowed.filter((w) => !draft.includes(w.key)),
    [allowed, draft],
  );

  const metaByKey = useMemo(() => {
    const m = new Map<AdminHomeWidgetKey, AdminHomeWidgetMeta>();
    ADMIN_HOME_WIDGETS.forEach((w) => m.set(w.key, w));
    return m;
  }, []);

  // Task #869 — Hvis brukeren ikke er admin, tving "personal" som scope og
  // ikke vis rolle-toggle. Admin kan velge fritt.
  const effectiveScope: LayoutScope = isPriv ? scope : "personal";
  const canSaveRoleScope = isPriv;

  const saveMut = useMutation({
    mutationFn: () => putLayout(activeRole, draft, effectiveScope),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/home/layout/${activeRole}`] });
    },
  });
  const resetMut = useMutation({
    mutationFn: () => resetLayout(activeRole, effectiveScope),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [`/api/admin/home/layout/${activeRole}`] });
      setDraft([...defaultLayoutForRole(activeRole)] as AdminHomeWidgetKey[]);
    },
  });

  const move = (idx: number, dir: -1 | 1) => {
    setDraft((prev) => {
      const j = idx + dir;
      if (j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(idx, 1);
      next.splice(j, 0, item);
      return next;
    });
  };
  const remove = (key: AdminHomeWidgetKey) => setDraft((prev) => prev.filter((k) => k !== key));
  const add = (key: AdminHomeWidgetKey) => setDraft((prev) => (prev.includes(key) ? prev : [...prev, key]));

  // Task #1361 — Eksporter og importer personlig hjemskjerm-oppsett som JSON.
  // Importen valideres mot `widgetsForRole(activeRole)` slik at ulovlige
  // widgets fjernes før forhåndsvisning og lagring.
  const exportLayout = () => {
    const payload = {
      kind: "royal-tan/admin-home-layout",
      version: 1,
      role: activeRole,
      widgets: draft,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hjemskjerm-${activeRole}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const [importPreview, setImportPreview] = useState<{
    sourceRole: string | null;
    accepted: AdminHomeWidgetKey[];
    rejected: string[];
    fileName: string;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const handleImportFile = async (file: File) => {
    setImportError(null);
    setImportPreview(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== "object") {
        throw new Error("Filen er ikke et gyldig JSON-objekt.");
      }
      const obj = parsed as Record<string, unknown>;
      const rawWidgets = obj.widgets;
      if (!Array.isArray(rawWidgets)) {
        throw new Error("JSON mangler `widgets`-array.");
      }
      const sourceRole = typeof obj.role === "string" ? obj.role : null;
      const accepted: AdminHomeWidgetKey[] = [];
      const rejected: string[] = [];
      const seen = new Set<string>();
      for (const item of rawWidgets) {
        if (typeof item !== "string" || seen.has(item)) continue;
        seen.add(item);
        if (allowedKeys.has(item as AdminHomeWidgetKey)) {
          accepted.push(item as AdminHomeWidgetKey);
        } else {
          rejected.push(item);
        }
      }
      setImportPreview({ sourceRole, accepted, rejected, fileName: file.name });
    } catch (err) {
      setImportError((err as Error).message ?? "Kunne ikke lese filen.");
    }
  };

  const applyImport = () => {
    if (!importPreview) return;
    // Revalidér mot gjeldende `allowedKeys` i tilfelle brukeren byttet
    // rolle-fane mellom forhåndsvisning og bruk.
    const safe = importPreview.accepted.filter((k) => allowedKeys.has(k));
    setDraft([...safe]);
    setImportPreview(null);
  };

  // Nullstill forhåndsvisning og feilmelding når brukeren bytter rolle —
  // forhåndsvisningen er bundet til en spesifikk rolle og blir ellers stale.
  useEffect(() => {
    setImportPreview(null);
    setImportError(null);
  }, [activeRole]);

  // HTML5-drag-state
  const [dragKey, setDragKey] = useState<AdminHomeWidgetKey | null>(null);
  const onDragStart = (key: AdminHomeWidgetKey) => () => setDragKey(key);
  const onDragOver = (overKey: AdminHomeWidgetKey) => (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragKey || dragKey === overKey) return;
    setDraft((prev) => {
      const fromIdx = prev.indexOf(dragKey);
      const toIdx = prev.indexOf(overKey);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      next.splice(fromIdx, 1);
      next.splice(toIdx, 0, dragKey);
      return next;
    });
  };
  const onDragEnd = () => setDragKey(null);

  const dirty = useMemo(() => {
    const current = layoutQ.data?.widgets ?? defaultLayoutForRole(activeRole);
    if (current.length !== draft.length) return true;
    return current.some((k, i) => draft[i] !== k);
  }, [layoutQ.data, activeRole, draft]);

  const nav = matrixcoreNav("hjemskjerm-oppsett");

  return (
    <NerveShell
      brand="matrixCORE"
      productName="MatrixCore"
      pageCrumbs={["MatrixCore", "Innstillinger", "Hjemskjerm-oppsett"]}
      pageTitle="Hjemskjerm-oppsett"
      pageSubtitle={effectiveScope === "role"
        ? "Velg og sortér widgets per rolle. Endringer gjelder alle brukere med samme rolle."
        : "Velg og sortér widgets for din personlige hjemskjerm. Endringer gjelder kun deg."}
      nav={nav}
      accent={accent}
      activeHub="matrixcore"
    >
      <div className="px-6 py-6 space-y-4" data-testid="hjemskjerm-oppsett">
        <div className="flex items-center gap-2 flex-wrap" data-testid="role-tabs">
          {ROLE_TABS.map((r) => {
            const enabled = allowedRoles.includes(r);
            const active = activeRole === r;
            return (
              <button
                key={r}
                type="button"
                disabled={!enabled}
                onClick={() => setActiveRole(r)}
                className={`text-[12px] font-mono px-3 py-1.5 rounded border ${active ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"} ${enabled ? "" : "opacity-40 cursor-not-allowed"}`}
                data-testid={`tab-role-${r}`}
              >
                {ROLE_LABELS[r as UserRole]}
              </button>
            );
          })}
          {!isPriv && (
            <span className="text-[11px] text-slate-500 ml-2" data-testid="hint-role-restricted">
              {"Kun admin kan lagre på vegne av andre roller."}
            </span>
          )}
        </div>

        {/* Task #869 — Scope-toggle: personlig vs rolle-default. Vises kun
            for admin/superadmin; andre roller kan kun lagre personlig. */}
        {canSaveRoleScope && (
          <div className="flex items-center gap-2" data-testid="scope-row">
            <span className="text-[11px] text-slate-500 font-mono">{"Lagre som:"}</span>
            <div
              className="flex items-center rounded border border-slate-300 bg-white text-[11px] font-mono overflow-hidden"
              role="group"
              aria-label="Scope for lagring"
            >
              <button
                type="button"
                onClick={() => setScope("personal")}
                className={`px-2.5 py-1 ${scope === "personal" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-50"}`}
                data-testid="btn-scope-personal"
                aria-pressed={scope === "personal"}
              >
                Personlig (kun deg)
              </button>
              <button
                type="button"
                onClick={() => setScope("role")}
                className={`px-2.5 py-1 border-l border-slate-300 ${scope === "role" ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-50"}`}
                data-testid="btn-scope-role"
                aria-pressed={scope === "role"}
              >
                Rolle-default (alle)
              </button>
            </div>
            <span className="text-[11px] text-slate-500" data-testid="scope-source-hint">
              {layoutQ.data?.source === "personal"
                ? "Du har en personlig overstyring lagret."
                : layoutQ.data?.source === "role"
                  ? "Vises fra rolle-default."
                  : "Vises fra katalog-default."}
            </span>
          </div>
        )}
        {!canSaveRoleScope && (
          <div className="text-[11px] text-slate-500" data-testid="scope-personal-only">
            Endringer lagres som din personlige hjemskjerm.
          </div>
        )}

        {/* Task #1648 — Bryter for å slå av/på bekreftelse før widgets
            fjernes via søppelkasse-dra på hjemskjermen. Lagres lokalt i
            denne nettleseren. */}
        <div
          className="flex items-center gap-2 flex-wrap rounded border border-slate-200 bg-white px-3 py-2"
          data-testid="row-confirm-trash-removal"
        >
          <label className="flex items-center gap-2 text-[12px] text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmTrashRemoval}
              onChange={(e) => setConfirmTrashRemoval(e.target.checked)}
              className="h-3.5 w-3.5 accent-cyan-600"
              data-testid="checkbox-confirm-trash-removal"
            />
            <span className="font-medium">{"Bekreft før fjerning via søppelkasse-dra"}</span>
          </label>
          <span className="text-[11px] text-slate-500">
            {confirmTrashRemoval
              ? "En liten dialog vises før widgeten tas ut av draften."
              : "Widgets fjernes umiddelbart når de slippes på 🗑-sonen (du kan fortsatt angre i 5 sekunder)."}
          </span>
        </div>

        {/* Task #1361 — Eksporter/importer personlig oppsett som JSON. */}
        <div className="flex items-center gap-2 flex-wrap" data-testid="export-import-row">
          <button
            type="button"
            onClick={exportLayout}
            disabled={draft.length === 0}
            className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            data-testid="btn-export-layout"
          >
            ⬇ Eksporter mitt oppsett
          </button>
          <label
            className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
            data-testid="label-import-layout"
          >
            ⬆ Importer oppsett
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              data-testid="input-import-layout"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleImportFile(file);
                e.target.value = "";
              }}
            />
          </label>
          {importError && (
            <span className="text-[11px] text-rose-700" data-testid="error-import">
              {importError}
            </span>
          )}
        </div>

        {importPreview && (
          <div
            className="rounded border border-cyan-200 bg-cyan-50 px-3 py-2 text-[12px] space-y-2"
            data-testid="import-preview"
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-slate-700">
                <strong>{"Forhåndsvisning av import"}</strong> — {importPreview.fileName}
                {importPreview.sourceRole && importPreview.sourceRole !== activeRole && (
                  <span className="ml-2 text-slate-500">
                    (eksportert fra rolle <code>{importPreview.sourceRole}</code>)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setImportPreview(null)}
                  className="text-[11px] font-mono px-2 py-0.5 rounded border border-slate-200 text-slate-600 hover:bg-white"
                  data-testid="btn-import-cancel"
                >
                  {"Avbryt"}
                </button>
                <button
                  type="button"
                  onClick={applyImport}
                  disabled={importPreview.accepted.length === 0}
                  className="text-[11px] font-mono px-2 py-0.5 rounded bg-cyan-700 text-white hover:bg-cyan-800 disabled:opacity-40"
                  data-testid="btn-import-apply"
                >
                  Bruk {importPreview.accepted.length} widget(s)
                </button>
              </div>
            </div>
            {importPreview.accepted.length > 0 && (
              <div data-testid="import-accepted">
                <div className="text-[11px] text-slate-500 mb-1">
                  Aksepterte widgets ({importPreview.accepted.length}):
                </div>
                <ul className="flex flex-wrap gap-1">
                  {importPreview.accepted.map((k) => (
                    <li
                      key={k}
                      className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white border border-cyan-200 text-slate-700"
                      data-testid={`import-accepted-${k}`}
                    >
                      {metaByKey.get(k)?.label ?? k}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {importPreview.rejected.length > 0 && (
              <div data-testid="import-rejected">
                <div className="text-[11px] text-slate-500 mb-1">
                  Fjernet — ikke tilgjengelig for rollen {ROLE_LABELS[activeRole as UserRole]} ({importPreview.rejected.length}):
                </div>
                <ul className="flex flex-wrap gap-1">
                  {importPreview.rejected.map((k) => (
                    <li
                      key={k}
                      className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-white border border-rose-200 text-rose-700"
                      data-testid={`import-rejected-${k}`}
                    >
                      {k}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {importPreview.accepted.length === 0 && (
              <div className="text-[11px] text-rose-700" data-testid="import-empty-warning">
                Ingen av widgets-ene i filen er tilgjengelige for denne rollen.
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card
            title={`Aktivert (${draft.length})`}
            subtitle={"Dra for å endre rekkefølgen — eller bruk pilene"}
            action={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="text-[11px] font-mono px-2.5 py-1 rounded border border-slate-200 text-slate-600 hover:bg-slate-50"
                  onClick={() => resetMut.mutate()}
                  disabled={resetMut.isPending}
                  data-testid="btn-reset-layout"
                  title={effectiveScope === "role" ? "Sletter rolle-default" : "Sletter din personlige overstyring"}
                >
                  ⟲ Tilbakestill {effectiveScope === "role" ? "rolle-default" : "personlig"}
                </button>
                <button
                  type="button"
                  className={`text-[11px] font-mono px-2.5 py-1 rounded ${dirty ? "bg-emerald-600 text-white hover:bg-emerald-700" : "bg-slate-100 text-slate-400 cursor-not-allowed"}`}
                  onClick={() => saveMut.mutate()}
                  disabled={!dirty || saveMut.isPending}
                  data-testid="btn-save-layout"
                >
                  {saveMut.isPending ? "Lagrer…" : effectiveScope === "role" ? "Lagre for rolle" : "Lagre personlig"}
                </button>
              </div>
            }
          >
            {draft.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid="state-active-empty">
                {"Ingen widgets aktivert ennå — legg til fra panelet til høyre."}
              </div>
            ) : (
              <ul className="space-y-1.5" data-testid="list-active-widgets">
                {draft.map((key, idx) => {
                  const meta = metaByKey.get(key);
                  return (
                    <li
                      key={key}
                      draggable
                      onDragStart={onDragStart(key)}
                      onDragOver={onDragOver(key)}
                      onDragEnd={onDragEnd}
                      onDrop={(e) => e.preventDefault()}
                      className={`flex items-center gap-2 rounded border ${dragKey === key ? "border-cyan-400 bg-cyan-50" : "border-slate-200 bg-white"} px-2.5 py-2 text-[12px] cursor-move`}
                      data-testid={`row-active-${key}`}
                    >
                      <span className="text-slate-400 font-mono">⋮⋮</span>
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-slate-800 truncate">{meta?.label ?? key}</div>
                        <div className="text-[10px] text-slate-500 truncate">{meta?.description}</div>
                      </div>
                      <StatusPill tone="info">{meta?.category ?? "—"}</StatusPill>
                      <div className="flex items-center gap-0.5 ml-1">
                        <button type="button" onClick={() => move(idx, -1)} disabled={idx === 0} className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-slate-200 disabled:opacity-30" data-testid={`btn-up-${key}`}>↑</button>
                        <button type="button" onClick={() => move(idx, 1)} disabled={idx === draft.length - 1} className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-slate-200 disabled:opacity-30" data-testid={`btn-down-${key}`}>↓</button>
                      </div>
                      <button type="button" onClick={() => remove(key)} className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-slate-200 text-rose-600 hover:bg-rose-50" data-testid={`btn-remove-${key}`}>✕</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          <Card
            title={`Tilgjengelig (${available.length})`}
            subtitle={"Klikk for å legge til på hjemskjermen"}
          >
            {available.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid="state-available-empty">
                Alle tilgjengelige widgets for denne rollen er allerede aktivert.
              </div>
            ) : (
              <ul className="space-y-1.5" data-testid="list-available-widgets">
                {available.map((meta) => (
                  <li
                    key={meta.key}
                    className="flex items-center gap-2 rounded border border-slate-200 bg-white px-2.5 py-2 text-[12px]"
                    data-testid={`row-available-${meta.key}`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-slate-800 truncate">{meta.label}</div>
                      <div className="text-[10px] text-slate-500 truncate">{meta.description}</div>
                    </div>
                    <StatusPill tone="info">{meta.category}</StatusPill>
                    <button
                      type="button"
                      onClick={() => add(meta.key)}
                      className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-900 text-white hover:bg-slate-800"
                      data-testid={`btn-add-${meta.key}`}
                    >
                      + Legg til
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        {saveMut.isError && (
          <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2" data-testid="error-save">
            Kunne ikke lagre: {(saveMut.error as Error).message}
          </div>
        )}
        {saveMut.isSuccess && !dirty && (
          <div className="text-[12px] text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-3 py-2" data-testid="status-saved">
            {effectiveScope === "role"
              ? `Rolle-default lagret for ${ROLE_LABELS[activeRole as UserRole]}.`
              : `Personlig hjemskjerm lagret for ${ROLE_LABELS[activeRole as UserRole]}.`}
          </div>
        )}
      </div>
    </NerveShell>
  );
}
