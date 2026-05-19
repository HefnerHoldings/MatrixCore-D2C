import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEscClose } from "../../shared/_shell";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import i18n from "@/i18n";

interface PromptRow {
  id: string;
  key: string;
  version: number;
  name: string;
  description: string | null;
  model: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature: number;
  isActive: boolean;
  createdAt: string;
  createdBy: string | null;
  createdByName: string | null;
}

function formatLastEditedBy(row: PromptRow, seededKeys: readonly string[]): string {
  let who: string;
  if (row.createdByName) who = row.createdByName;
  else if (row.createdBy) who = "ukjent";
  else who = seededKeys.includes(row.key) && row.version === 1 ? "seed" : "system";
  const when = new Date(row.createdAt).toLocaleDateString("nb-NO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `Sist endret av ${who}, ${when}`;
}

interface PromptsListResponse {
  templates: PromptRow[];
  seededKeys: readonly string[];
}

function categoryFor(key: string): string {
  const prefix = key.split("_")[0] ?? "annet";
  switch (prefix) {
    case "survey":
      return i18n.t("adminI18n.promptsLibraryDrawer.undersokelse", "Undersøkelse");
    case "product":
      return "Produkt";
    case "segment":
      return "Segment";
    case "search":
      return i18n.t("adminI18n.promptsLibraryDrawer.sok", "Søk");
    case "return":
      return "Retur";
    default:
      return prefix.charAt(0).toUpperCase() + prefix.slice(1);
  }
}

interface DraftState {
  name: string;
  description: string;
  model: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature: number;
}

export function PromptsLibraryDrawer({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  const [filter, setFilter] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [toggleErrorKey, setToggleErrorKey] = useState<string | null>(null);
  const qc = useQueryClient();

  const promptsQ = useQuery<PromptsListResponse>({
    queryKey: ["/api/admin/ai-prompts"],
    queryFn: () => fetchJson<PromptsListResponse>("/api/admin/ai-prompts"),
  });

  const grouped = useMemo(() => {
    const rows = promptsQ.data?.templates ?? [];
    const filtered = filter.trim()
      ? rows.filter(
          (r) =>
            r.name.toLowerCase().includes(filter.toLowerCase()) ||
            r.key.toLowerCase().includes(filter.toLowerCase()) ||
            (r.description ?? "").toLowerCase().includes(filter.toLowerCase()),
        )
      : rows;
    const map = new Map<string, PromptRow[]>();
    for (const r of filtered) {
      const cat = categoryFor(r.key);
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(r);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [promptsQ.data, filter]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      setCopiedKey(null);
    }
  }

  function startEdit(r: PromptRow) {
    setEditingKey(r.key);
    setSaveError(null);
    setDraft({
      name: r.name,
      description: r.description ?? "",
      model: r.model,
      systemPrompt: r.systemPrompt,
      userPromptTemplate: r.userPromptTemplate,
      temperature: r.temperature,
    });
  }

  function cancelEdit() {
    setEditingKey(null);
    setDraft(null);
    setSaveError(null);
  }

  async function invalidatePrompts() {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-prompts"] }),
      qc.invalidateQueries({
        predicate: (q) => {
          const k = q.queryKey[0];
          return typeof k === "string" && k.startsWith("/api/admin/ai-prompts/");
        },
      }),
    ]);
  }

  const saveMut = useMutation({
    mutationFn: async (vars: { key: string; draft: DraftState }) => {
      const r = await apiRequest("PATCH", `/api/admin/ai-prompts/${vars.key}`, {
        name: vars.draft.name,
        description: vars.draft.description ? vars.draft.description : null,
        model: vars.draft.model,
        systemPrompt: vars.draft.systemPrompt,
        userPromptTemplate: vars.draft.userPromptTemplate,
        temperature: vars.draft.temperature,
      });
      return r.json();
    },
    onSuccess: async () => {
      await invalidatePrompts();
      cancelEdit();
    },
    onError: (e) => {
      setSaveError(e instanceof Error ? e.message : String(e));
    },
  });

  const toggleMut = useMutation({
    mutationFn: async (vars: { key: string; isActive: boolean }) => {
      const r = await apiRequest("PATCH", `/api/admin/ai-prompts/${vars.key}`, {
        isActive: vars.isActive,
      });
      return r.json();
    },
    onSuccess: async () => {
      setToggleErrorKey(null);
      await invalidatePrompts();
    },
    onError: (_e, vars) => {
      setToggleErrorKey(vars.key);
    },
  });

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-prompts-library">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-prompts-library"
      />
      <aside
        className="absolute top-0 right-0 h-full w-full max-w-xl bg-white shadow-2xl border-l border-slate-200 flex flex-col"
        data-testid="drawer-prompts-library"
        role="dialog"
        aria-label="Prompt-bibliotek"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <div className="text-base font-semibold text-slate-900">Prompt-bibliotek</div>
            <div className="text-[12px] text-slate-500 mt-0.5">
              Aktive AI-prompter. Rediger eller deaktiver direkte herfra.
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
            data-testid="btn-close-prompts-library"
          >
            Lukk
          </button>
        </div>

        <div className="px-6 py-3 border-b border-slate-100">
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={i18n.t("adminI18n.promptsLibraryDrawer.phFiltrer", "Filtrer på navn, nøkkel eller beskrivelse…")}
            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
            data-testid="input-prompts-filter"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5" data-testid="list-prompts">
          {promptsQ.isLoading && (
            <div className="text-[12px] text-slate-500" data-testid="state-prompts-loading">
              Henter prompt-bibliotek…
            </div>
          )}
          {promptsQ.isError && (
            <div
              className="text-[12px] text-rose-700 px-3 py-2 bg-rose-50 border border-rose-200 rounded"
              data-testid="state-prompts-error"
            >
              Kunne ikke hente prompts: {(promptsQ.error as Error).message}
            </div>
          )}
          {promptsQ.isSuccess && grouped.length === 0 && (
            <div className="text-[12px] text-slate-500" data-testid="state-prompts-empty">
              Ingen prompts matcher filteret.
            </div>
          )}
          {grouped.map(([cat, rows]) => (
            <section key={cat} data-testid={`group-prompts-${cat}`}>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                {cat}
              </div>
              <ul className="space-y-2">
                {rows.map((r) => {
                  const isEditing = editingKey === r.key && draft !== null;
                  const togglePending =
                    toggleMut.isPending && toggleMut.variables?.key === r.key;
                  return (
                    <li
                      key={r.id}
                      className="border border-slate-100 rounded-md p-3 hover:border-slate-300"
                      data-testid={`row-prompt-${r.key}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <div className="text-sm font-medium text-slate-800 truncate">
                              {r.name}
                            </div>
                            {!r.isActive && (
                              <span
                                className="text-[10px] uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5"
                                data-testid={`badge-inactive-${r.key}`}
                              >
                                Inaktiv
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            <span className="font-mono">{r.key}</span> · v{r.version} · {r.model}
                          </div>
                          <div
                            className="text-[10px] text-slate-500 mt-0.5"
                            data-testid={`text-last-edited-${r.key}`}
                          >
                            {formatLastEditedBy(r, promptsQ.data?.seededKeys ?? [])}
                          </div>
                          {r.description && (
                            <div className="text-[11px] text-slate-600 mt-1">{r.description}</div>
                          )}
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                copy(`${r.systemPrompt}\n\n---\n\n${r.userPromptTemplate}`, r.key)
                              }
                              className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                              data-testid={`btn-copy-prompt-${r.key}`}
                            >
                              {copiedKey === r.key ? "Kopiert ✓" : "Kopier"}
                            </button>
                            {!isEditing && (
                              <button
                                type="button"
                                onClick={() => startEdit(r)}
                                className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
                                data-testid={`btn-edit-prompt-${r.key}`}
                              >
                                Rediger
                              </button>
                            )}
                          </div>
                          <label
                            className="flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer select-none"
                            data-testid={`label-toggle-active-${r.key}`}
                          >
                            <input
                              type="checkbox"
                              checked={r.isActive}
                              disabled={togglePending}
                              onChange={(e) =>
                                toggleMut.mutate({ key: r.key, isActive: e.target.checked })
                              }
                              data-testid={`toggle-active-${r.key}`}
                            />
                            Aktiv
                          </label>
                          {toggleErrorKey === r.key && (
                            <div
                              className="text-[10px] text-rose-700"
                              data-testid={`text-toggle-error-${r.key}`}
                            >
                              Kunne ikke endre status
                            </div>
                          )}
                        </div>
                      </div>

                      {isEditing && draft && (
                        <div
                          className="mt-3 pt-3 border-t border-slate-100 space-y-2"
                          data-testid={`form-edit-prompt-${r.key}`}
                        >
                          <div className="grid grid-cols-2 gap-2">
                            <label className="text-[11px] text-slate-600">
                              Modell
                              <select
                                value={draft.model}
                                onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                                className="mt-1 w-full border border-slate-200 rounded px-2 py-1 text-[12px]"
                                data-testid={`select-edit-model-${r.key}`}
                              >
                                <option value="gpt-4o">gpt-4o</option>
                                <option value="gpt-4o-mini">gpt-4o-mini</option>
                              </select>
                            </label>
                            <label className="text-[11px] text-slate-600">
                              Temperatur ({draft.temperature.toFixed(2)})
                              <input
                                type="range"
                                min={0}
                                max={1.5}
                                step={0.05}
                                value={draft.temperature}
                                onChange={(e) =>
                                  setDraft({ ...draft, temperature: Number(e.target.value) })
                                }
                                className="mt-1 w-full"
                                data-testid={`input-edit-temperature-${r.key}`}
                              />
                            </label>
                          </div>
                          <label className="block text-[11px] text-slate-600">
                            System-prompt
                            <textarea
                              value={draft.systemPrompt}
                              onChange={(e) =>
                                setDraft({ ...draft, systemPrompt: e.target.value })
                              }
                              className="mt-1 w-full border border-slate-200 rounded px-2 py-1 text-[12px] font-mono h-32"
                              data-testid={`input-edit-system-${r.key}`}
                            />
                          </label>
                          <label className="block text-[11px] text-slate-600">
                            User-prompt-mal
                            <textarea
                              value={draft.userPromptTemplate}
                              onChange={(e) =>
                                setDraft({ ...draft, userPromptTemplate: e.target.value })
                              }
                              className="mt-1 w-full border border-slate-200 rounded px-2 py-1 text-[12px] font-mono h-24"
                              data-testid={`input-edit-user-${r.key}`}
                            />
                          </label>
                          {saveError && (
                            <div
                              className="text-[11px] text-rose-700"
                              data-testid={`text-save-error-${r.key}`}
                            >
                              {saveError}
                            </div>
                          )}
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => saveMut.mutate({ key: r.key, draft })}
                              disabled={saveMut.isPending}
                              className="text-[11px] bg-slate-900 text-white rounded px-3 py-1.5 disabled:opacity-50"
                              data-testid={`btn-save-prompt-${r.key}`}
                            >
                              {saveMut.isPending ? "Lagrer…" : "Lagre"}
                            </button>
                            <button
                              type="button"
                              onClick={cancelEdit}
                              disabled={saveMut.isPending}
                              className="text-[11px] border border-slate-200 rounded px-3 py-1.5 hover:bg-slate-50"
                              data-testid={`btn-cancel-edit-${r.key}`}
                            >
                              Avbryt
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </aside>
    </div>
  );
}
