import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
interface AiActionSuggestion {
  id: string;
  type: string;
  title: string;
  consequenceText: string;
  context: Record<string, unknown>;
  score: number;
  status: string;
  createdAt: string;
  executedAt: string | null;
}

interface WhitelistInfo {
  type: string;
  label: string;
  description: string;
  defaultRoles: string[];
  modifiableFields: string[];
}

interface SuggestionsResponse {
  suggestions: AiActionSuggestion[];
  generated: number;
  skipped: number;
  revertWindowMs: number;
}

interface WhitelistResponse {
  whitelist: WhitelistInfo[];
  limits: Record<string, unknown>;
}

type EditFieldKind = "text" | "number" | "string-array";
interface EditField {
  name: string;
  kind: EditFieldKind;
  helper: string;
}

interface RecentExecution {
  suggestionId: string;
  reversalToken: string;
  message: string;
  revertableUntil: string;
  title: string;
}

interface PreviewResult {
  count: number;
  examples: string[];
  warning?: string;
}

interface BatchPreviewResponse {
  previews: Record<string, PreviewResult | { error: string }>;
}

export function AiCopilotWidget() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [recent, setRecent] = useState<RecentExecution[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFields, setEditFields] = useState<EditField[]>([]);
  const [editValues, setEditValues] = useState<Record<string, string>>({});
  const [editError, setEditError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  const q = useQuery<SuggestionsResponse>({
    queryKey: ["/api/admin/ai-copilot/suggestions"],
    queryFn: () => fetchJson<SuggestionsResponse>("/api/admin/ai-copilot/suggestions?limit=5"),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const suggestionIds = (q.data?.suggestions ?? []).map((s) => s.id);
  const suggestionIdsKey = suggestionIds.join(",");
  const previewsQ = useQuery<BatchPreviewResponse>({
    queryKey: ["/api/admin/ai-copilot/previews", suggestionIdsKey],
    enabled: suggestionIds.length > 0,
    queryFn: async () => {
      const res = await apiRequest("POST", "/api/admin/ai-copilot/previews", {
        ids: suggestionIds,
      });
      return res.json() as Promise<BatchPreviewResponse>;
    },
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });

  const whitelistQ = useQuery<WhitelistResponse>({
    queryKey: ["/api/admin/ai-copilot/whitelist"],
    queryFn: () => fetchJson<WhitelistResponse>("/api/admin/ai-copilot/whitelist"),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const executeMutation = useMutation({
    mutationFn: async (input: { id: string; overrides?: Record<string, unknown> }) => {
      const body = input.overrides ? { overrides: input.overrides } : undefined;
      const res = await apiRequest("POST", `/api/admin/ai-copilot/${input.id}/execute`, body);
      return res.json() as Promise<{
        suggestion: AiActionSuggestion;
        reversalToken: string;
        message: string;
        revertableUntil: string;
      }>;
    },
    onSuccess: (data, input) => {
      const sug = q.data?.suggestions.find((s) => s.id === input.id);
      setRecent((r) => [
        {
          suggestionId: data.suggestion.id,
          reversalToken: data.reversalToken,
          message: data.message,
          revertableUntil: data.revertableUntil,
          title: sug?.title ?? data.suggestion.title,
        },
        ...r,
      ]);
      toast({ title: t("aiCopilotWidget:handlingUtfoert"), description: data.message });
      setEditingId(null);
      setEditError(null);
      setPreview(null);
      setPreviewError(null);
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-copilot/suggestions"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-copilot/previews"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/audit-logs"] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({ title: t("aiCopilotWidget:klarteIkkeAaUtfoere"), description: msg, variant: "destructive" });
    },
    onSettled: () => setBusyId(null),
  });

  const dismissMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiRequest("POST", `/api/admin/ai-copilot/${id}/dismiss`);
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Forslag avvist" });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-copilot/suggestions"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-copilot/previews"] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({ title: t("aiCopilotWidget:klarteIkkeAaAvvise"), description: msg, variant: "destructive" });
    },
    onSettled: () => setBusyId(null),
  });

  const revertMutation = useMutation({
    mutationFn: async (input: { id: string; token: string }) => {
      const res = await apiRequest("POST", `/api/admin/ai-copilot/${input.id}/revert`, {
        reversalToken: input.token,
      });
      return res.json() as Promise<{ message: string }>;
    },
    onSuccess: (data, input) => {
      toast({ title: "Handling reversert", description: data.message });
      setRecent((r) => r.filter((e) => e.suggestionId !== input.id));
      qc.invalidateQueries({ queryKey: ["/api/admin/ai-copilot/suggestions"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/audit-logs"] });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      toast({ title: t("aiCopilotWidget:klarteIkkeAaReversere"), description: msg, variant: "destructive" });
    },
  });

  const handleExecute = (id: string, overrides?: Record<string, unknown>) => {
    if (busyId) return;
    setBusyId(id);
    executeMutation.mutate({ id, overrides });
  };
  const handleDismiss = (id: string) => {
    if (busyId) return;
    setBusyId(id);
    dismissMutation.mutate(id);
  };
  const closeEditor = () => {
    setEditingId(null);
    setEditError(null);
    setPreview(null);
    setPreviewError(null);
  };
  const openEditor = (s: AiActionSuggestion) => {
    setEditingId(s.id);
    setEditError(null);
    setPreview(null);
    setPreviewError(null);
    const wl = whitelistQ.data?.whitelist.find((w) => w.type === s.type);
    const fieldNames = wl?.modifiableFields ?? [];
    const fields: EditField[] = [];
    const values: Record<string, string> = {};
    for (const name of fieldNames) {
      const v = (s.context as Record<string, unknown>)[name];
      let kind: EditFieldKind = "text";
      let helper = "";
      let value = "";
      if (Array.isArray(v)) {
        kind = "string-array";
        helper = "Komma-separert liste";
        value = v.filter((x) => typeof x === "string" || typeof x === "number").join(", ");
      } else if (typeof v === "number") {
        kind = "number";
        helper = "Tall";
        value = String(v);
      } else if (typeof v === "string") {
        kind = "text";
        helper = "Tekst";
        value = v;
      } else if (v === undefined || v === null) {
        kind = "text";
        helper = "Tekst (ikke satt)";
        value = "";
      } else {
        kind = "text";
        helper = "Tekst";
        value = JSON.stringify(v);
      }
      fields.push({ name, kind, helper });
      values[name] = value;
    }
    setEditFields(fields);
    setEditValues(values);
  };
  const buildOverrides = (): Record<string, unknown> | { error: string } => {
    const overrides: Record<string, unknown> = {};
    for (const f of editFields) {
      const raw = (editValues[f.name] ?? "").trim();
      if (raw === "") continue;
      if (f.kind === "number") {
        const n = Number(raw);
        if (!Number.isFinite(n)) {
          return { error: t("aiCopilotWidget:fnameMaaVaereEtTall", { fname: f.name })};
        }
        overrides[f.name] = n;
      } else if (f.kind === "string-array") {
        overrides[f.name] = raw
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
      } else {
        overrides[f.name] = raw;
      }
    }
    return overrides;
  };
  const submitEdit = () => {
    if (!editingId) return;
    const built = buildOverrides();
    if ("error" in built) {
      setEditError(built.error);
      return;
    }
    setEditError(null);
    handleExecute(editingId, built);
  };
  const runPreview = async () => {
    if (!editingId) return;
    const built = buildOverrides();
    if ("error" in built) {
      setEditError(built.error);
      return;
    }
    setEditError(null);
    setPreviewError(null);
    setPreview(null);
    setPreviewing(true);
    try {
      const res = await apiRequest("POST", `/api/admin/ai-copilot/${editingId}/preview`, {
        overrides: built,
      });
      const data = (await res.json()) as PreviewResult;
      setPreview(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setPreviewError(msg);
    } finally {
      setPreviewing(false);
    }
  };

  const suggestions = q.data?.suggestions ?? [];

  if (q.isLoading) {
    return (
      <div
        className="bg-white rounded-xl border border-slate-200 p-5"
        data-testid="card-ai-copilot-loading"
      >
        <div className="text-[10px] tracking-[0.2em] uppercase font-mono text-violet-700">
          AI-COPILOT
        </div>
        <div className="text-sm text-slate-500 mt-2">Henter forslag …</div>
      </div>
    );
  }

  if (q.isError) {
    return (
      <div
        className="bg-white rounded-xl border border-rose-200 p-5"
        data-testid="card-ai-copilot-error"
      >
        <div className="text-[10px] tracking-[0.2em] uppercase font-mono text-rose-700">
          AI-COPILOT — FEIL
        </div>
        <div className="text-sm text-slate-700 mt-2">
          {t("aiCopilotWidget:kunneIkkeHenteForslagProev")}
        </div>
      </div>
    );
  }

  if (suggestions.length === 0 && recent.length === 0) {
    return (
      <div
        className="bg-white rounded-xl border border-slate-200 p-5"
        data-testid="card-ai-copilot-empty"
        style={{ boxShadow: "inset 4px 0 0 #7C3AED" }}
      >
        <div className="text-[10px] tracking-[0.2em] uppercase font-mono text-violet-700">
          AI-COPILOT — INGEN FORSLAG
        </div>
        <div className="text-sm text-slate-700 mt-1.5">
          {t("aiCopilotWidget:altSerBraUtAkkurat")}
          snart noe trenger oppmerksomhet.
        </div>
      </div>
    );
  }

  return (
    <div
      className="bg-white rounded-xl border border-slate-200 p-5"
      data-testid="card-ai-copilot"
      style={{ boxShadow: "inset 4px 0 0 #7C3AED" }}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <div className="text-[10px] tracking-[0.2em] uppercase font-mono text-violet-700">
            ANBEFALTE HANDLINGER
          </div>
          <div className="text-base font-semibold text-slate-900 mt-0.5">
            {t("aiCopilotWidget:aiCopilotForeslaerHandlinger", { count: suggestions.length })}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Hver handling er reversibel innen 24 timer og logges i audit-loggen.
          </div>
        </div>
        <button
          type="button"
          onClick={() => q.refetch()}
          className="text-[11px] text-violet-700 hover:text-violet-900 font-mono uppercase tracking-wider"
          data-testid="btn-ai-copilot-refresh"
        >
          ↻ Oppdater
        </button>
      </div>

      {recent.length > 0 && (
        <div className="space-y-2 mb-3" data-testid="list-ai-copilot-recent">
          {recent.map((r) => (
            <div
              key={r.suggestionId}
              className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 flex items-center gap-3"
              data-testid={`recent-execution-${r.suggestionId}`}
            >
              <span className="text-emerald-700 text-base" aria-hidden>
                ✓
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[12px] font-medium text-emerald-900 truncate">
                  {r.title}
                </div>
                <div className="text-[11px] text-emerald-800 truncate">{r.message}</div>
              </div>
              <button
                type="button"
                onClick={() =>
                  revertMutation.mutate({ id: r.suggestionId, token: r.reversalToken })
                }
                disabled={revertMutation.isPending}
                className="text-[11px] font-mono uppercase tracking-wider text-emerald-700 hover:text-emerald-900 border border-emerald-300 rounded px-2 py-1 disabled:opacity-50"
                data-testid={`btn-revert-${r.suggestionId}`}
              >
                ↶ Reverser
              </button>
            </div>
          ))}
        </div>
      )}

      <ul className="divide-y divide-slate-100">
        {suggestions.map((s) => (
          <li
            key={s.id}
            className="py-3 first:pt-0 last:pb-0"
            data-testid={`row-ai-suggestion-${s.id}`}
          >
            <div className="flex items-start gap-3">
              <span
                className="w-7 h-7 rounded-md bg-violet-50 text-violet-700 grid place-items-center text-sm shrink-0"
                aria-hidden
              >
                ◇
              </span>
              <div className="flex-1 min-w-0">
                <div
                  className="text-[13px] font-semibold text-slate-900"
                  data-testid={`text-ai-suggestion-title-${s.id}`}
                >
                  {s.title}
                </div>
                <div
                  className="text-[12px] text-slate-600 mt-0.5"
                  data-testid={`text-ai-suggestion-consequence-${s.id}`}
                >
                  {s.consequenceText}
                </div>
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 mt-1 flex items-center gap-2">
                  <span>{s.type}</span>
                  {(() => {
                    const p = previewsQ.data?.previews?.[s.id];
                    if (previewsQ.isLoading || (previewsQ.isFetching && !p && !previewsQ.isError)) {
                      return (
                        <span
                          className="text-slate-400 normal-case tracking-normal font-sans"
                          data-testid={`text-preview-rowcount-loading-${s.id}`}
                        >
                          beregner antall …
                        </span>
                      );
                    }
                    if (!p) {
                      return (
                        <span
                          className="text-rose-600 normal-case tracking-normal font-sans"
                          data-testid={`text-preview-rowcount-error-${s.id}`}
                        >
                          kunne ikke beregne antall
                        </span>
                      );
                    }
                    if ("error" in p) {
                      return (
                        <span
                          className="text-rose-600 normal-case tracking-normal font-sans"
                          data-testid={`text-preview-rowcount-error-${s.id}`}
                        >
                          kunne ikke beregne antall
                        </span>
                      );
                    }
                    const isZero = p.count === 0;
                    return (
                      <span
                        className={`normal-case tracking-normal font-sans px-1.5 py-0.5 rounded ${
                          isZero
                            ? "bg-amber-100 text-amber-900 border border-amber-300"
                            : "bg-violet-50 text-violet-800"
                        }`}
                        data-testid={`text-preview-rowcount-${s.id}`}
                        title={isZero ? t("aiCopilotWidget:vilIkkePaavirkeNoenRader") : undefined}
                      >
                        {isZero
                          ? "0 rader — ingen effekt"
                          : `${p.count} ${p.count === 1 ? "rad" : "rader"}`}
                      </span>
                    );
                  })()}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleExecute(s.id)}
                  disabled={busyId === s.id}
                  className="text-[12px] bg-violet-600 hover:bg-violet-700 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
                  data-testid={`btn-execute-suggestion-${s.id}`}
                >
                  {t("aiCopilotWidget:utfoer")}
                </button>
                <button
                  type="button"
                  onClick={() => openEditor(s)}
                  className="text-[12px] border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-md px-3 py-1.5"
                  data-testid={`btn-modify-suggestion-${s.id}`}
                >
                  Endre
                </button>
                <button
                  type="button"
                  onClick={() => handleDismiss(s.id)}
                  disabled={busyId === s.id}
                  className="text-[12px] text-slate-500 hover:text-slate-800 px-2 py-1.5 disabled:opacity-50"
                  data-testid={`btn-dismiss-suggestion-${s.id}`}
                >
                  Avvis
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>

      {editingId && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 grid place-items-center p-4"
          data-testid="modal-edit-suggestion"
          onClick={closeEditor}
        >
          <div
            className="bg-white rounded-xl border border-slate-200 shadow-xl max-w-lg w-full p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-[10px] tracking-[0.2em] uppercase font-mono text-violet-700">
              {t("aiCopilotWidget:eNDREFoerUtfoering")}
            </div>
            <div className="text-sm font-semibold text-slate-900 mt-1 mb-2">
              {q.data?.suggestions.find((s) => s.id === editingId)?.title ?? "Forslag"}
            </div>
            <p className="text-[12px] text-slate-600 mb-3">
              {t("aiCopilotWidget:duKanJustereFelteneUnder")}
              eksplisitt markert som endringsbare for denne handlings-typen
              vises her — andre verdier kan ikke overstyres.
            </p>
            {editFields.length === 0 ? (
              <div
                className="text-[12px] text-slate-500 italic"
                data-testid="text-edit-no-fields"
              >
                {t("aiCopilotWidget:denneHandlingenHarIngenFelter")}
                {t("aiCopilotWidget:utfoering")}
              </div>
            ) : (
              <div className="space-y-3">
                {editFields.map((f) => (
                  <div key={f.name}>
                    <label
                      className="block text-[11px] font-mono uppercase tracking-wider text-slate-600 mb-1"
                      htmlFor={`edit-field-${f.name}`}
                    >
                      {f.name}
                    </label>
                    <input
                      id={`edit-field-${f.name}`}
                      type={f.kind === "number" ? "number" : "text"}
                      value={editValues[f.name] ?? ""}
                      onChange={(e) =>
                        setEditValues((v) => ({ ...v, [f.name]: e.target.value }))
                      }
                      className="w-full text-[13px] border border-slate-300 rounded-md p-2"
                      data-testid={`input-edit-field-${f.name}`}
                    />
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {f.helper}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {editError && (
              <div
                className="text-[12px] text-rose-700 mt-2"
                data-testid="text-edit-error"
              >
                {editError}
              </div>
            )}
            {(preview || previewError || previewing) && (
              <div
                className={`mt-3 rounded-md border px-3 py-2 text-[12px] ${
                  previewError
                    ? "border-rose-200 bg-rose-50 text-rose-800"
                    : preview && preview.count === 0
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : "border-violet-200 bg-violet-50 text-violet-900"
                }`}
                data-testid="text-preview-result"
              >
                {previewing && <span>Beregner …</span>}
                {!previewing && previewError && <span>{t("aiCopilotWidget:forhaandsvisningFeilet")}: {previewError}</span>}
                {!previewing && preview && (
                  <div>
                    <div className="font-medium" data-testid="text-preview-count">
                      {preview.count === 0
                        ? t("aiCopilotWidget:vilIkkePaavirkeNoenRader")
                        : t("aiCopilotWidget:vilPaavirkePreviewCountPreviewcount1radrade", { previewcount1radrade: preview.count === 1 ? "rad" : "rader" })}
                    </div>
                    {preview.warning && (
                      <div className="mt-0.5">{preview.warning}</div>
                    )}
                    {preview.examples.length > 0 && (
                      <div className="mt-0.5 text-[11px] opacity-80">
                        Eksempler: {preview.examples.join(", ")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-end gap-2 mt-3">
              <button
                type="button"
                onClick={closeEditor}
                className="text-[12px] text-slate-600 hover:text-slate-900 px-3 py-1.5"
                data-testid="btn-edit-cancel"
              >
                {t("aiCopilotWidget:avbryt")}
              </button>
              <button
                type="button"
                onClick={runPreview}
                disabled={previewing || busyId !== null}
                className="text-[12px] border border-violet-300 text-violet-700 hover:bg-violet-50 rounded-md px-3 py-1.5 disabled:opacity-50"
                data-testid="btn-edit-preview"
              >
                {previewing ? "Beregner …" : t("aiCopilotWidget:forhaandsvis")}
              </button>
              <button
                type="button"
                onClick={submitEdit}
                disabled={busyId !== null}
                className="text-[12px] bg-violet-600 hover:bg-violet-700 text-white rounded-md px-3 py-1.5 disabled:opacity-50"
                data-testid="btn-edit-confirm"
              >
                {t("aiCopilotWidget:utfoerMedEndringer")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
