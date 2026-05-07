// Task #633 — Admin-redaktør for SMS-mal-overstyringer. Bygd som et
// strippet søsken til EpostMalerTab: bare body + variabel-hjelp, ingen
// subject/HTML/visuell editor. Endringer lagres mot
// `/api/admin/sms-templates/:type` og brukes via `getResolvedSmsTemplate`
// av SMS-dispatcheren.
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Save, RotateCcw, Eye, Check, AlertCircle, Power, PowerOff } from "lucide-react";

interface SmsTemplateListItem {
  type: string;
  name: string;
  body: string;
  variables: string[];
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
}

interface SmsTemplateDetail extends SmsTemplateListItem {
  defaultBody: string;
}

interface SmsPreview {
  body: string;
  length: number;
  segments: number;
  encoding: "GSM-7" | "UCS-2";
}

const TYPE_ICONS: Record<string, string> = {
  shipping_label_ready_sms: "📦",
  return_label_ready_sms: "↩️",
  reorder_invitation: "🔁",
  shipment_out_for_delivery_sms: "🚚",
  shipment_delivered_sms: "✅",
  withdrawal_returned_at_warehouse_sms: "🏬",
  replenishment_prediction: "⏰",
};

export function SmsMalerTab() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [editBody, setEditBody] = useState("");
  const [hasChanges, setHasChanges] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const listQ = useQuery<SmsTemplateListItem[]>({
    queryKey: ["/api/admin/sms-templates"],
  });

  const detailQ = useQuery<SmsTemplateDetail>({
    queryKey: ["/api/admin/sms-templates", selectedType],
    queryFn: async () => {
      const res = await fetch(`/api/admin/sms-templates/${selectedType}`);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!selectedType,
  });

  const previewQ = useQuery<SmsPreview>({
    queryKey: ["sms-template-preview", selectedType, editBody],
    queryFn: async () => {
      const res = await fetch(`/api/admin/sms-templates/${selectedType}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: editBody }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!selectedType && editBody.length > 0,
  });

  useEffect(() => {
    if (detailQ.data) {
      setEditBody(detailQ.data.body);
      setHasChanges(false);
      setSaveStatus("idle");
    }
  }, [detailQ.data]);

  useEffect(() => {
    if (detailQ.data) setHasChanges(editBody !== detailQ.data.body);
  }, [editBody, detailQ.data]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/sms-templates/${selectedType}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: editBody }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Failed");
    },
    onMutate: () => setSaveStatus("saving"),
    onSuccess: () => {
      setSaveStatus("saved");
      qc.invalidateQueries({ queryKey: ["/api/admin/sms-templates"] });
      setTimeout(() => setSaveStatus("idle"), 1500);
    },
    onError: () => setSaveStatus("error"),
  });

  const resetMut = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/sms-templates/${selectedType}/reset`, { method: "POST" });
      if (!res.ok) throw new Error("Failed");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/sms-templates"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/sms-templates", selectedType] });
    },
  });

  const toggleActiveMut = useMutation({
    mutationFn: async (isActive: boolean) => {
      const res = await fetch(`/api/admin/sms-templates/${selectedType}/active`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!res.ok) throw new Error("Failed");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/admin/sms-templates"] });
      qc.invalidateQueries({ queryKey: ["/api/admin/sms-templates", selectedType] });
    },
  });

  const templates = listQ.data ?? [];
  const detail = detailQ.data;

  return (
    <div className="grid grid-cols-12 gap-6" data-testid="container-sms-maler">
      {/* Sidebar — liste over maler */}
      <aside className="col-span-12 lg:col-span-4 xl:col-span-3">
        <div className="border border-stone-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-stone-100 flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-stone-500" />
            <h3 className="text-sm font-semibold text-stone-700">{t("smsFlow.title", "SMS-maler")}</h3>
          </div>
          {listQ.isLoading && <div className="p-4 text-sm text-stone-400">{t("smsFlow.loading", "Laster…")}</div>}
          {!listQ.isLoading && templates.length === 0 && (
            <div className="p-4 text-sm text-stone-400">{t("smsFlow.empty.templates", "Ingen maler funnet.")}</div>
          )}
          <ul className="divide-y divide-stone-100">
            {templates.map((tpl) => {
              const active = selectedType === tpl.type;
              return (
                <li key={tpl.type}>
                  <button
                    onClick={() => setSelectedType(tpl.type)}
                    className={`w-full text-left px-4 py-3 hover:bg-stone-50 ${active ? "bg-stone-50" : ""}`}
                    data-testid={`btn-select-sms-template-${tpl.type}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-base">{TYPE_ICONS[tpl.type] ?? "💬"}</span>
                      <span className="text-sm font-medium text-stone-800 truncate">{tpl.name}</span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-stone-500">
                      <code className="font-mono">{tpl.type}</code>
                      {tpl.isCustomized && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">{t("smsFlow.customizedBadge", "tilpasset")}</span>
                      )}
                      {!tpl.isActive && (
                        <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-500 border border-stone-200">{t("smsFlow.offBadge", "av")}</span>
                      )}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>

      {/* Editor */}
      <section className="col-span-12 lg:col-span-8 xl:col-span-9">
        {!selectedType && (
          <div className="border border-dashed border-stone-200 rounded-lg p-12 text-center text-stone-400" data-testid="state-no-sms-template-selected">
            {t("smsFlow.empty.selectHint", "Velg en SMS-mal til venstre for å redigere teksten.")}
          </div>
        )}

        {selectedType && detailQ.isLoading && (
          <div className="p-8 text-stone-400">{t("smsFlow.loadingTemplate", "Laster mal…")}</div>
        )}

        {selectedType && detail && (
          <div className="border border-stone-200 rounded-lg bg-white">
            <header className="px-5 py-4 border-b border-stone-100 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-stone-800" data-testid="text-sms-template-name">{detail.name}</h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  <code className="font-mono">{detail.type}</code>
                  {detail.updatedAt && <span className="ml-2">· {t("smsFlow.lastModified", "Sist endret {{date}}", { date: new Date(detail.updatedAt).toLocaleString("nb-NO") })}</span>}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => toggleActiveMut.mutate(!detail.isActive)}
                  className="text-xs flex items-center gap-1 px-2.5 py-1.5 border border-stone-200 rounded hover:bg-stone-50"
                  data-testid="btn-toggle-sms-active"
                >
                  {detail.isActive ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
                  {detail.isActive ? t("smsFlow.actions.deactivate", "Deaktivér") : t("smsFlow.actions.activate", "Aktivér")}
                </button>
                {detail.isCustomized && (
                  <button
                    onClick={() => {
                      if (confirm(t("smsFlow.confirmReset", "Tilbakestille «{{name}}» til standard-tekst?", { name: detail.name }))) resetMut.mutate();
                    }}
                    className="text-xs flex items-center gap-1 px-2.5 py-1.5 border border-stone-200 rounded hover:bg-stone-50"
                    data-testid="btn-reset-sms-template"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    {t("smsFlow.actions.reset", "Tilbakestill")}
                  </button>
                )}
              </div>
            </header>

            <div className="p-5 grid grid-cols-12 gap-5">
              <div className="col-span-12 lg:col-span-8 space-y-4">
                <div>
                  <label className="text-[11px] tracking-wider uppercase text-stone-500">{t("smsFlow.fields.smsText", "SMS-tekst")}</label>
                  <textarea
                    value={editBody}
                    onChange={(e) => setEditBody(e.target.value)}
                    rows={6}
                    className="mt-1 w-full text-sm border border-stone-200 rounded-md px-3 py-2 font-mono"
                    placeholder={t("smsFlow.placeholders.body", "Skriv SMS-teksten her. Bruk {{variabel}} for å sette inn dynamiske verdier.")}
                    data-testid="textarea-sms-body"
                  />
                  <div className="mt-1 flex items-center justify-between text-[11px] text-stone-500">
                    <span data-testid="text-sms-default-hint">
                      {t("smsFlow.defaultHint", "Standard: «{{text}}»", { text: `${detail.defaultBody.slice(0, 80)}${detail.defaultBody.length > 80 ? "…" : ""}` })}
                    </span>
                    {previewQ.data && (
                      <span data-testid="text-sms-segment-info">
                        {previewQ.data.length} {t("smsFlow.unit.chars", "tegn")} · {previewQ.data.segments} {previewQ.data.segments === 1 ? t("smsFlow.unit.segment", "segment") : t("smsFlow.unit.segments", "segmenter")} · {previewQ.data.encoding}
                      </span>
                    )}
                  </div>
                </div>

                {previewQ.data && (
                  <div>
                    <label className="text-[11px] tracking-wider uppercase text-stone-500 flex items-center gap-1">
                      <Eye className="w-3 h-3" /> {t("smsFlow.previewLabel", "Forhåndsvisning (med eksempeldata)")}
                    </label>
                    <div className="mt-1 p-3 border border-stone-200 rounded-md bg-stone-50 text-sm text-stone-800 whitespace-pre-wrap" data-testid="text-sms-preview">
                      {previewQ.data.body}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => saveMut.mutate()}
                    disabled={!hasChanges || saveStatus === "saving" || !editBody.trim()}
                    className="flex items-center gap-2 text-sm bg-stone-800 text-white rounded-md px-3 py-2 disabled:opacity-50"
                    data-testid="btn-save-sms-template"
                  >
                    <Save className="w-4 h-4" />
                    {saveStatus === "saving" ? t("smsFlow.actions.saving", "Lagrer…") : t("smsFlow.actions.saveChanges", "Lagre endringer")}
                  </button>
                  {saveStatus === "saved" && (
                    <span className="text-xs flex items-center gap-1 text-emerald-700" data-testid="status-sms-saved">
                      <Check className="w-3.5 h-3.5" /> {t("smsFlow.status.saved", "Lagret")}
                    </span>
                  )}
                  {saveStatus === "error" && (
                    <span className="text-xs flex items-center gap-1 text-rose-700" data-testid="status-sms-save-error">
                      <AlertCircle className="w-3.5 h-3.5" /> {t("smsFlow.toasts.saveFailed", "Kunne ikke lagre")}
                    </span>
                  )}
                </div>
              </div>

              <aside className="col-span-12 lg:col-span-4">
                <div className="border border-stone-200 rounded-md p-3 bg-stone-50">
                  <h4 className="text-[11px] tracking-wider uppercase text-stone-500 mb-2">{t("smsFlow.availableVariables", "Tilgjengelige variabler")}</h4>
                  {detail.variables.length === 0 && (
                    <p className="text-xs text-stone-400">{t("smsFlow.noVariables", "Ingen variabler for denne malen.")}</p>
                  )}
                  <ul className="space-y-1.5">
                    {detail.variables.map((v) => (
                      <li key={v}>
                        <button
                          onClick={() => setEditBody((b) => b + `{{${v}}}`)}
                          className="w-full text-left text-xs font-mono px-2 py-1 rounded border border-stone-200 bg-white hover:bg-stone-100"
                          data-testid={`btn-insert-sms-variable-${v}`}
                          title={t("smsFlow.clickToInsert", "Klikk for å sette inn")}
                        >
                          {`{{${v}}}`}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-[11px] text-stone-500">
                    {t("smsFlow.variablesNote", "Variabler erstattes automatisk når SMS-en sendes. Ukjente variabler vises som-er.")}
                  </p>
                </div>
              </aside>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
