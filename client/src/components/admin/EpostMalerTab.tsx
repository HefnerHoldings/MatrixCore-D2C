import { useState, useEffect, useRef, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, Save, RotateCcw, Send, Eye, Code, Layout, ChevronRight, Check, AlertCircle, Info, Power, PowerOff } from "lucide-react";

const EmailEditor = lazy(() => import("react-email-editor"));

interface TemplateListItem {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  designJson: any | null;
  variables: string[];
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
  recommendationsEnabled?: boolean;
}

interface TemplateDetail {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  designJson: any | null;
  defaultSubject: string;
  defaultHtmlContent: string;
  variables: string[];
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
  recommendationsEnabled?: boolean;
}

// Task #2518 — Maler som rendrer den dynamiske produkt-anbefalings-
// blokken via `{{recommendedProducts}}`. Toggle vises kun for disse.
const RECOMMENDATIONS_TYPES = new Set([
  "order_confirmation",
  "winback_step1",
  "winback_step2",
  "winback_step3",
  "subscription_winback",
]);

const TYPE_ICONS: Record<string, string> = {
  order_pending: "📦",
  order_confirmation: "✅",
  fraud_alert: "🚨",
  abandoned_cart: "🛒",
  review_request: "⭐",
  article_review: "📝",
  content_plan: "📅",
  portal_alert: "📊",
  ad_sync_error: "⚠️",
  video_approved: "🎬",
  abandoned_cart_sms: "📱",
};

type ViewMode = "visual" | "code" | "preview";

interface EpostMalerTabProps {
  initialType?: string | null;
}

export function EpostMalerTab({ initialType = null }: EpostMalerTabProps = {}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [selectedType, setSelectedType] = useState<string | null>(initialType);
  const [editSubject, setEditSubject] = useState("");
  const [editHtml, setEditHtml] = useState("");
  const [editDesign, setEditDesign] = useState<any | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("visual");
  const [testEmail, setTestEmail] = useState("");
  // Task #993 — Visnings-valuta + locale for preview/test-send slik at admin
  // ser hvordan `*Formatted`-vars rendres for utenlandske kunder.
  const [previewCurrency, setPreviewCurrency] = useState<string>("NOK");
  const [previewLocale, setPreviewLocale] = useState<string>("nb-NO");
  // Task #2646 — Test-kunde for preview av `{{recommendedProducts}}`.
  // Tom verdi = fallback til trending.
  const [previewCustomerId, setPreviewCustomerId] = useState<string>("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [testStatus, setTestStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [hasChanges, setHasChanges] = useState(false);
  const [editorReady, setEditorReady] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const editorRef = useRef<any>(null);
  const loadedDesignKey = useRef<string | null>(null);

  const templatesQuery = useQuery<TemplateListItem[]>({
    queryKey: ["/api/admin/email-templates"],
  });

  const detailQuery = useQuery<TemplateDetail>({
    queryKey: ["/api/admin/email-templates", selectedType],
    queryFn: async () => {
      const res = await fetch(`/api/admin/email-templates/${selectedType}`);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!selectedType,
  });

  const previewQuery = useQuery<{
    subject: string;
    html: string;
    recommendations?: { enabled: boolean; count: number; source: "personalized" | "trending" | "empty" };
  }>({
    queryKey: ["email-template-preview", selectedType, editSubject, editHtml, previewCurrency, previewLocale, previewCustomerId],
    queryFn: async () => {
      const res = await fetch(`/api/admin/email-templates/${selectedType}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: editSubject,
          htmlContent: editHtml,
          displayCurrency: previewCurrency,
          locale: previewLocale,
          customerId: previewCustomerId || null,
        }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!selectedType && viewMode === "preview",
  });

  // Task #2646 — Hent en kort liste med test-kunder for preview-dropdown.
  // Lastes kun når aktuell mal støtter `{{recommendedProducts}}` og vi
  // faktisk viser preview, så vi ikke kaster bort en spørring på maler
  // uten anbefalings-blokk.
  const showRecommendationsPreview = !!selectedType && RECOMMENDATIONS_TYPES.has(selectedType);
  const previewCustomersQuery = useQuery<Array<{ id: string; firstName: string | null; lastName: string | null; email: string | null }>>({
    queryKey: ["/api/admin/customers", "preview-list"],
    queryFn: async () => {
      const res = await fetch("/api/admin/customers?limit=50");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: showRecommendationsPreview && viewMode === "preview",
    staleTime: 60_000,
  });

  useEffect(() => {
    if (detailQuery.data) {
      setEditSubject(detailQuery.data.subject);
      setEditHtml(detailQuery.data.htmlContent);
      setEditDesign(detailQuery.data.designJson);
      setHasChanges(false);
      setSaveStatus("idle");
      loadedDesignKey.current = null;
    }
  }, [detailQuery.data]);

  useEffect(() => {
    if (detailQuery.data) {
      const subjectChanged = editSubject !== detailQuery.data.subject;
      const htmlChanged = editHtml !== detailQuery.data.htmlContent;
      setHasChanges(subjectChanged || htmlChanged);
    }
  }, [editSubject, editHtml, detailQuery.data]);

  useEffect(() => {
    if (viewMode === "preview" && previewQuery.data && iframeRef.current) {
      const doc = iframeRef.current.contentDocument;
      if (doc) {
        doc.open();
        doc.write(previewQuery.data.html);
        doc.close();
      }
    }
  }, [previewQuery.data, viewMode]);

  // Load design into Unlayer when ready and template changes
  useEffect(() => {
    if (viewMode !== "visual") return;
    if (!editorReady || !editorRef.current || !selectedType) return;
    const key = `${selectedType}:${detailQuery.data?.updatedAt ?? "none"}`;
    if (loadedDesignKey.current === key) return;

    try {
      if (editDesign) {
        editorRef.current.loadDesign(editDesign);
      } else if (editHtml) {
        // Unlayer can import existing HTML so users can edit hardcoded defaults visually
        if (typeof editorRef.current.loadBlank === "function") {
          editorRef.current.loadBlank();
        }
      }
      loadedDesignKey.current = key;
    } catch (e) {
      console.warn("[EpostMaler] loadDesign failed", e);
    }
  }, [editorReady, selectedType, editDesign, editHtml, viewMode, detailQuery.data?.updatedAt]);

  const onEditorReady = () => {
    setEditorReady(true);
  };

  const captureFromEditor = (): Promise<{ html: string; design: any } | null> => {
    return new Promise((resolve) => {
      if (!editorRef.current) return resolve(null);
      try {
        editorRef.current.exportHtml((data: any) => {
          resolve({ html: data.html, design: data.design });
        });
      } catch (e) {
        console.error("[EpostMaler] exportHtml failed", e);
        resolve(null);
      }
    });
  };

  const handleEditorDesignUpdate = async () => {
    const out = await captureFromEditor();
    if (out) {
      setEditHtml(out.html);
      setEditDesign(out.design);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      let html = editHtml;
      let design = editDesign;
      if (viewMode === "visual") {
        const out = await captureFromEditor();
        if (out) {
          html = out.html;
          design = out.design;
          setEditHtml(html);
          setEditDesign(design);
        }
      }
      const res = await fetch(`/api/admin/email-templates/${selectedType}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: editSubject, htmlContent: html, designJson: design }),
      });
      if (!res.ok) throw new Error("Failed to save");
      return res.json();
    },
    onMutate: () => setSaveStatus("saving"),
    onSuccess: () => {
      setSaveStatus("saved");
      setHasChanges(false);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates", selectedType] });
      setTimeout(() => setSaveStatus("idle"), 2000);
    },
    onError: () => setSaveStatus("error"),
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/email-templates/${selectedType}/reset`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Failed to reset");
      return res.json();
    },
    onSuccess: (data: any) => {
      setEditSubject(data.subject);
      setEditHtml(data.htmlContent);
      setEditDesign(null);
      loadedDesignKey.current = null;
      setHasChanges(false);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates", selectedType] });
    },
  });

  const sendTestMutation = useMutation({
    mutationFn: async () => {
      let html = editHtml;
      if (viewMode === "visual") {
        const out = await captureFromEditor();
        if (out) html = out.html;
      }
      const res = await fetch(`/api/admin/email-templates/${selectedType}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: testEmail,
          subject: editSubject,
          htmlContent: html,
          displayCurrency: previewCurrency,
          locale: previewLocale,
        }),
      });
      if (!res.ok) throw new Error("Failed to send test");
      return res.json();
    },
    onMutate: () => setTestStatus("sending"),
    onSuccess: () => {
      setTestStatus("sent");
      setTimeout(() => setTestStatus("idle"), 3000);
    },
    onError: () => {
      setTestStatus("error");
      setTimeout(() => setTestStatus("idle"), 3000);
    },
  });

  // Task #2518 — Slå anbefalings-blokken av/på pr e-post-mal.
  const toggleRecommendationsMutation = useMutation({
    mutationFn: async ({ type, enabled }: { type: string; enabled: boolean }) => {
      const res = await fetch(`/api/admin/email-templates/${type}/recommendations`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled }),
      });
      if (!res.ok) throw new Error("Failed to toggle recommendations");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates"] });
      if (selectedType) {
        queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates", selectedType] });
      }
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ type, isActive }: { type: string; isActive: boolean }) => {
      const res = await fetch(`/api/admin/email-templates/${type}/active`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      });
      if (!res.ok) throw new Error("Failed to toggle");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates"] });
      if (selectedType) {
        queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates", selectedType] });
      }
    },
  });

  const insertVariable = (v: string) => {
    const tag = `{{${v}}}`;
    if (viewMode === "code") {
      setEditHtml(editHtml + tag);
    } else if (viewMode === "visual" && editorRef.current) {
      // Best UX: copy to clipboard so user can paste in any text block
      try {
        navigator.clipboard?.writeText(tag);
      } catch {}
    } else {
      setEditSubject(editSubject + tag);
    }
  };

  const templates = templatesQuery.data || [];
  const detail = detailQuery.data;

  return (
    <div data-testid="panel-epost-maler" className="flex h-[calc(100vh-140px)] gap-0">
      {/* Sidebar */}
      <div className="w-72 border-r border-stone-200 bg-stone-50 overflow-y-auto flex-shrink-0">
        <div className="p-3 border-b border-stone-200">
          <h3 className="text-sm font-semibold text-stone-700 flex items-center gap-2">
            <Mail className="w-4 h-4" />
            {t("emailFlow.title", "E-postmaler")}
          </h3>
          <p className="text-xs text-stone-500 mt-1">{t("emailFlow.templatesCount", "{{count}} maler", { count: templates.length })}</p>
        </div>
        <div className="py-1">
          {templates.map((tpl) => (
            <div
              key={tpl.type}
              className={`group w-full text-left px-3 py-2.5 flex items-center gap-2 text-sm transition-colors ${
                selectedType === tpl.type
                  ? "bg-stone-200 text-stone-900"
                  : "text-stone-600 hover:bg-stone-100"
              } ${!tpl.isActive ? "opacity-60" : ""}`}
            >
              <button
                data-testid={`template-item-${tpl.type}`}
                onClick={() => {
                  setSelectedType(tpl.type);
                  setViewMode("visual");
                  setEditorReady(false);
                  loadedDesignKey.current = null;
                }}
                className="flex items-center gap-2 flex-1 min-w-0"
              >
                <span className="text-base flex-shrink-0">{TYPE_ICONS[tpl.type] || "📧"}</span>
                <div className="min-w-0 flex-1 text-left">
                  <div className="truncate font-medium flex items-center gap-1.5">
                    {tpl.name}
                    {!tpl.isActive && (
                      <span className="text-[9px] uppercase tracking-wider px-1 py-0.5 bg-stone-200 text-stone-500 font-semibold">{t("emailFlow.badges.off", "Av")}</span>
                    )}
                  </div>
                  {tpl.isCustomized && (
                    <div className="text-[10px] text-amber-600 mt-0.5">{t("emailFlow.badges.customized", "Tilpasset")}</div>
                  )}
                </div>
              </button>
              <button
                data-testid={`toggle-active-${tpl.type}`}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleActiveMutation.mutate({ type: tpl.type, isActive: !tpl.isActive });
                }}
                title={tpl.isActive ? t("emailFlow.tooltips.deactivateTemplate", "Deaktiver mal — ingen e-poster vil sendes") : t("emailFlow.tooltips.activateTemplate", "Aktiver mal")}
                className={`relative inline-flex h-5 w-9 items-center transition-colors flex-shrink-0 ${
                  tpl.isActive ? "bg-emerald-500" : "bg-stone-300"
                }`}
                style={{ borderRadius: 999 }}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform bg-white transition-transform ${
                    tpl.isActive ? "translate-x-5" : "translate-x-1"
                  }`}
                  style={{ borderRadius: 999 }}
                />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden">
        {!selectedType ? (
          <div className="flex-1 overflow-y-auto bg-stone-100 p-6">
            <div className="max-w-[1400px] mx-auto">
              <div className="mb-6">
                <h2 className="text-xl font-serif text-stone-900 mb-1" style={{ fontFamily: "'Playfair Display', serif" }}>
                  {t("emailFlow.title", "E-postmaler")}
                </h2>
                <p className="text-sm text-stone-500">
                  {t("emailFlow.templatesIntro", "{{count}} ferdige e-poster i Royal Tan-stil. Klikk for å redigere.", { count: templates.length })}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                {templates.map((tpl) => (
                  <TemplateCard
                    key={tpl.type}
                    template={tpl}
                    onClick={() => {
                      setSelectedType(tpl.type);
                      setViewMode("visual");
                      setEditorReady(false);
                      loadedDesignKey.current = null;
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : !detail ? (
          <div className="flex-1 flex items-center justify-center text-stone-400">
            <p className="text-sm">{t("emailFlow.loading", "Laster...")}</p>
          </div>
        ) : (
          <>
            {/* Header */}
            <div className="border-b border-stone-200 bg-white p-4 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-3">
                <div>
                  <h2 className="text-base font-semibold text-stone-800 flex items-center gap-2">
                    <span>{TYPE_ICONS[detail.type] || "📧"}</span>
                    {detail.name}
                    {!detail.isActive && (
                      <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 bg-stone-200 text-stone-500 font-semibold">{t("emailFlow.badges.deactivated", "Deaktivert")}</span>
                    )}
                  </h2>
                  {detail.isCustomized && detail.updatedAt && (
                    <p className="text-xs text-stone-500 mt-0.5">
                      {t("emailFlow.lastModified", "Sist endret: {{date}}", { date: new Date(detail.updatedAt).toLocaleDateString("nb-NO", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) })}
                    </p>
                  )}
                </div>
                {RECOMMENDATIONS_TYPES.has(detail.type) && (
                  <button
                    data-testid={`btn-toggle-recommendations-${detail.type}`}
                    onClick={() => toggleRecommendationsMutation.mutate({ type: detail.type, enabled: !(detail.recommendationsEnabled ?? true) })}
                    className={`flex items-center gap-1.5 px-2.5 py-1 text-xs border transition-colors ${
                      (detail.recommendationsEnabled ?? true)
                        ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100"
                        : "border-stone-300 bg-stone-50 text-stone-500 hover:bg-stone-100"
                    }`}
                    title={(detail.recommendationsEnabled ?? true)
                      ? t("emailFlow.tooltips.disableRecommendations", "Slå av produkt-anbefalinger i denne malen")
                      : t("emailFlow.tooltips.enableRecommendations", "Slå på produkt-anbefalinger i denne malen")}
                  >
                    {(detail.recommendationsEnabled ?? true)
                      ? t("emailFlow.badges.recommendationsOn", "Anbefalinger: På")
                      : t("emailFlow.badges.recommendationsOff", "Anbefalinger: Av")}
                  </button>
                )}
                <button
                  data-testid="btn-toggle-active-header"
                  onClick={() => toggleActiveMutation.mutate({ type: detail.type, isActive: !detail.isActive })}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs border transition-colors ${
                    detail.isActive
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                      : "border-stone-300 bg-stone-50 text-stone-500 hover:bg-stone-100"
                  }`}
                  title={detail.isActive ? t("emailFlow.tooltips.deactivate", "Deaktiver") : t("emailFlow.tooltips.activate", "Aktiver")}
                >
                  {detail.isActive ? <Power className="w-3.5 h-3.5" /> : <PowerOff className="w-3.5 h-3.5" />}
                  {detail.isActive ? t("emailFlow.badges.active", "Aktiv") : t("emailFlow.badges.deactivated", "Deaktivert")}
                </button>
              </div>
              <div className="flex items-center gap-2">
                {/* View toggle */}
                <div className="flex border border-stone-300">
                  <button
                    data-testid="btn-view-visual"
                    onClick={() => setViewMode("visual")}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs transition-colors ${
                      viewMode === "visual" ? "bg-stone-800 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    <Layout className="w-3.5 h-3.5" />
                    {t("emailFlow.viewMode.visual", "Visuell")}
                  </button>
                  <button
                    data-testid="btn-view-code"
                    onClick={() => setViewMode("code")}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs border-l border-stone-300 transition-colors ${
                      viewMode === "code" ? "bg-stone-800 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    <Code className="w-3.5 h-3.5" />
                    HTML
                  </button>
                  <button
                    data-testid="btn-view-preview"
                    onClick={async () => {
                      if (viewMode === "visual") await handleEditorDesignUpdate();
                      setViewMode("preview");
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs border-l border-stone-300 transition-colors ${
                      viewMode === "preview" ? "bg-stone-800 text-white" : "bg-white text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {t("emailFlow.actions.preview", "Forhåndsvis")}
                  </button>
                </div>

                <button
                  data-testid="btn-reset-template"
                  onClick={() => resetMutation.mutate()}
                  disabled={!detail.isCustomized || resetMutation.isPending}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-stone-300 bg-white text-stone-600 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t("emailFlow.actions.reset", "Tilbakestill")}
                </button>
                <button
                  data-testid="btn-save-template"
                  onClick={() => saveMutation.mutate()}
                  disabled={saveMutation.isPending}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs border bg-stone-800 text-white border-stone-800 hover:bg-stone-700 disabled:opacity-40 transition-colors"
                >
                  {saveStatus === "saving" ? (
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white animate-spin" style={{ borderRadius: "50%" }} />
                  ) : saveStatus === "saved" ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {saveStatus === "saved" ? t("emailFlow.status.saved", "Lagret") : t("emailFlow.actions.save", "Lagre")}
                </button>
              </div>
            </div>

            {/* Subject + variable bar (always visible) */}
            <div className="border-b border-stone-200 bg-white px-4 py-3 flex-shrink-0 space-y-2">
              <div className="flex items-center gap-3">
                <label className="text-xs font-medium text-stone-600 w-20 flex-shrink-0">{t("emailFlow.fields.subjectLine", "Emnelinje")}</label>
                <input
                  data-testid="input-subject"
                  type="text"
                  value={editSubject}
                  onChange={(e) => setEditSubject(e.target.value)}
                  className="flex-1 px-3 py-1.5 border border-stone-300 bg-white text-stone-800 text-sm focus:outline-none focus:ring-1 focus:ring-stone-400"
                />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] text-stone-500 w-20 flex-shrink-0">{t("emailFlow.variablesLabel", "Variabler:")}</span>
                {detail.variables.map((v) => (
                  <button
                    key={v}
                    onClick={() => insertVariable(v)}
                    title={viewMode === "visual" ? t("emailFlow.tooltips.clickToCopy", "Klikk for å kopiere — lim inn i tekstblokk") : t("emailFlow.tooltips.insertVariable", "Sett inn variabel")}
                    className="px-2 py-0.5 text-[11px] bg-stone-100 border border-stone-200 text-stone-600 hover:bg-stone-200 transition-colors font-mono"
                  >
                    {`{{${v}}}`}
                  </button>
                ))}
              </div>
            </div>

            {/* Send test bar */}
            <div className="border-b border-stone-200 bg-stone-50 px-4 py-2 flex items-center gap-2 flex-shrink-0">
              <Send className="w-3.5 h-3.5 text-stone-500" />
              <span className="text-xs text-stone-600 font-medium">{t("emailFlow.testEmailLabel", "Test-epost:")}</span>
              <input
                data-testid="input-test-email"
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder={t("emailFlow.testEmailPlaceholder", "din@epost.no")}
                className="flex-1 max-w-xs px-2.5 py-1 border border-stone-300 bg-white text-stone-800 text-xs focus:outline-none focus:ring-1 focus:ring-stone-400"
              />
              <span
                className="text-[11px] text-stone-500 ml-2"
                title={t("emailFlow.tooltips.currency", "Visnings-valuta og locale brukes til å bygge {{vars}} dynamisk i preview og test-send.", { vars: "{{...Formatted}}-vars" })}
              >
                {t("emailFlow.currencyLabel", "Valuta:")}
              </span>
              <select
                data-testid="select-preview-currency"
                value={previewCurrency}
                onChange={(e) => setPreviewCurrency(e.target.value)}
                className="px-2 py-1 border border-stone-300 bg-white text-stone-800 text-xs focus:outline-none focus:ring-1 focus:ring-stone-400"
              >
                <option value="NOK">NOK (kr)</option>
                <option value="EUR">EUR (€)</option>
                <option value="USD">USD ($)</option>
                <option value="SEK">SEK</option>
                <option value="DKK">DKK</option>
              </select>
              <select
                data-testid="select-preview-locale"
                value={previewLocale}
                onChange={(e) => setPreviewLocale(e.target.value)}
                className="px-2 py-1 border border-stone-300 bg-white text-stone-800 text-xs focus:outline-none focus:ring-1 focus:ring-stone-400"
              >
                <option value="nb-NO">nb-NO</option>
                <option value="nn-NO">nn-NO</option>
                <option value="sv-SE">sv-SE</option>
                <option value="da-DK">da-DK</option>
                <option value="en-GB">en-GB</option>
              </select>
              <button
                data-testid="btn-send-test"
                onClick={() => sendTestMutation.mutate()}
                disabled={!testEmail || sendTestMutation.isPending}
                className="flex items-center gap-1.5 px-3 py-1 text-xs bg-stone-700 text-white hover:bg-stone-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                {testStatus === "sending" ? (
                  <span className="w-3 h-3 border-2 border-white/30 border-t-white animate-spin" style={{ borderRadius: "50%" }} />
                ) : testStatus === "sent" ? (
                  <Check className="w-3 h-3" />
                ) : testStatus === "error" ? (
                  <AlertCircle className="w-3 h-3" />
                ) : (
                  <Send className="w-3 h-3" />
                )}
                {testStatus === "sent" ? t("emailFlow.testStatus.sent", "Sendt!") : testStatus === "error" ? t("emailFlow.status.failed", "Feilet") : t("emailFlow.actions.send", "Send")}
              </button>
            </div>

            {/* Editor area */}
            <div className="flex-1 overflow-hidden bg-stone-100">
              {viewMode === "visual" && (
                <div className="w-full h-full">
                  <Suspense fallback={<div className="flex items-center justify-center h-full text-stone-400 text-sm">{t("emailFlow.loadingVisualEditor", "Laster visuell editor...")}</div>}>
                    <EmailEditor
                      ref={editorRef}
                      onReady={onEditorReady}
                      minHeight="100%"
                      options={{
                        appearance: {
                          theme: "modern_light",
                          panels: { tools: { dock: "left" } },
                        },
                        features: {
                          textEditor: { tables: true, emojis: true },
                        },
                        mergeTags: detail.variables.reduce((acc, v) => {
                          acc[v] = { name: v, value: `{{${v}}}` };
                          return acc;
                        }, {} as Record<string, { name: string; value: string }>),
                      }}
                    />
                  </Suspense>
                </div>
              )}

              {viewMode === "code" && (
                <div className="p-4 h-full overflow-y-auto">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1.5">{t("emailFlow.fields.htmlContent", "HTML-innhold")}</label>
                    <textarea
                      data-testid="textarea-html"
                      value={editHtml}
                      onChange={(e) => setEditHtml(e.target.value)}
                      className="w-full h-[calc(100vh-380px)] px-3 py-2 border border-stone-300 bg-white text-stone-800 text-xs font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-stone-400 resize-none"
                      spellCheck={false}
                    />
                  </div>
                  <div className="bg-stone-50 border border-stone-200 p-3 mt-3">
                    <div className="flex items-start gap-2">
                      <Info className="w-4 h-4 text-stone-400 mt-0.5 flex-shrink-0" />
                      <div className="text-xs text-stone-500 leading-relaxed">
                        <p className="font-medium text-stone-600 mb-1">{t("emailFlow.htmlTips.title", "Tips for HTML-redigering")}</p>
                        <ul className="space-y-0.5">
                          <li>{t("emailFlow.htmlTips.inlineCss", "Bruk inline CSS — eksterne stilark fungerer ikke i e-postklienter")}</li>
                          <li>{t("emailFlow.htmlTips.testBeforeSave", "Test alltid før du lagrer — bruk \\\"Send\\\" øverst")}</li>
                          <li>{t("emailFlow.htmlTips.variables", "Variabler som {{example}} fylles inn automatisk ved sending", { example: "{{firstName}}" })}</li>
                          <li>{t("emailFlow.htmlTips.switchToVisual", "Bytt til \"Visuell\" for drag-and-drop redigering")}</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {viewMode === "preview" && (
                <div className="p-4 h-full overflow-y-auto">
                  {showRecommendationsPreview && (
                    <div className="mb-3 bg-amber-50 border border-amber-200 px-3 py-2 flex items-center gap-3 flex-wrap">
                      <span className="text-xs text-amber-800 font-medium">
                        {t("emailFlow.previewCustomerLabel", "Test-kunde for anbefalinger:")}
                      </span>
                      <select
                        data-testid="select-preview-customer"
                        value={previewCustomerId}
                        onChange={(e) => setPreviewCustomerId(e.target.value)}
                        className="px-2 py-1 border border-amber-300 bg-white text-stone-800 text-xs focus:outline-none focus:ring-1 focus:ring-amber-400"
                      >
                        <option value="">
                          {t("emailFlow.previewCustomerFallback", "Ingen (trending som fallback)")}
                        </option>
                        {(previewCustomersQuery.data ?? []).map((c) => {
                          const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
                          const label = name && c.email ? `${name} — ${c.email}` : name || c.email || c.id.slice(0, 8);
                          return (
                            <option key={c.id} value={c.id} data-testid={`option-preview-customer-${c.id}`}>
                              {label}
                            </option>
                          );
                        })}
                      </select>
                      {previewQuery.data?.recommendations && (
                        <span
                          data-testid="text-preview-recommendations-meta"
                          className={`text-[11px] px-2 py-0.5 border ${
                            previewQuery.data.recommendations.count > 0
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-stone-200 bg-stone-50 text-stone-500"
                          }`}
                        >
                          {!previewQuery.data.recommendations.enabled
                            ? t("emailFlow.previewRecsDisabled", "Anbefalinger slått av")
                            : previewQuery.data.recommendations.count === 0
                              ? t("emailFlow.previewRecsEmpty", "Ingen anbefalinger funnet")
                              : previewQuery.data.recommendations.source === "personalized"
                                ? t("emailFlow.previewRecsPersonalized", "{{count}} personlige anbefalinger", { count: previewQuery.data.recommendations.count })
                                : t("emailFlow.previewRecsTrending", "{{count}} trending anbefalinger", { count: previewQuery.data.recommendations.count })}
                        </span>
                      )}
                    </div>
                  )}
                  <div className="mb-3 bg-white border border-stone-200 px-3 py-2">
                    <span className="text-xs text-stone-500">{t("emailFlow.previewSubjectLabel", "Emnelinje: ")}</span>
                    <span className="text-sm text-stone-800 font-medium">{previewQuery.data?.subject || editSubject}</span>
                  </div>
                  <div className="border border-stone-200 bg-white" style={{ minHeight: 500 }}>
                    <iframe
                      ref={iframeRef}
                      data-testid="preview-iframe"
                      title={t("emailFlow.previewIframeTitle", "E-postforhåndsvisning")}
                      className="w-full border-0"
                      style={{ minHeight: 600 }}
                      sandbox="allow-same-origin"
                    />
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const SAMPLE_VARS: Record<string, string> = {
  firstName: "Anne",
  lastName: "Hansen",
  customerName: "Anne Hansen",
  customerEmail: "anne@example.no",
  orderId: "RT-23124",
  orderNumber: "23124",
  orderTotal: "538",
  productName: "Royal Tan – Beta-karoten",
  productImage: "",
  cartUrl: "https://betakaroten.plus/handlekurv",
  reviewUrl: "https://betakaroten.plus/anmeldelse/abc",
  articleTitle: "Betakaroten Dosering for Huden",
  articleUrl: "https://betakaroten.plus/artikkel",
  reviewerName: "Kaisa",
  reason: "Mistenkelig adresse",
  riskScore: "85",
  weekRange: "12. – 18. april",
  partnerName: "VG",
  campaignName: "Royal Tan Native Ads",
  platform: "Google Ads",
  errorMessage: "OAuth2 token expired",
  videoTitle: "Royal Tan kundereise",
  videoUrl: "https://betakaroten.plus/video",
  smsCode: "4928",
  shortLink: "rtan.no/k/abc",
};

function interpolateSample(html: string): string {
  return html.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, key) => SAMPLE_VARS[key] ?? `{{${key}}}`);
}

interface TemplateCardProps {
  template: TemplateListItem;
  onClick: () => void;
}

function buildPreviewDoc(html: string, noPreviewText: string): string {
  const body = interpolateSample(
    html ||
      `<p style='font-family:sans-serif;color:#999;padding:40px;text-align:center'>${noPreviewText}</p>`,
  );
  return `<!doctype html>
<html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=640"/>
<style>
  html,body{margin:0;padding:0;background:#f5f5f4;}
  body{padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}
</style>
</head><body>${body}</body></html>`;
}

function TemplateCard({ template, onClick }: TemplateCardProps) {
  const { t } = useTranslation();
  const interpolatedSubject = interpolateSample(template.subject || "");
  const srcDoc = buildPreviewDoc(template.htmlContent, t("emailFlow.noPreview", "Ingen forhåndsvisning"));

  // Render full ~700px email at half-scale to fit the card.
  const SCALE = 0.5;
  const RENDER_W = 660;
  const RENDER_H = 720;

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`card-template-${template.type}`}
      className="group text-left bg-white border border-stone-200 hover:border-[#D4AF37] transition-all overflow-hidden flex flex-col"
    >
      {/* Email "client" header bar */}
      <div className="bg-[#1C1C1C] px-4 py-3 border-b border-black/40">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-base">{TYPE_ICONS[template.type] || "📧"}</span>
          <span
            className="text-sm font-medium text-white truncate flex-1"
            style={{ fontFamily: "'Playfair Display', serif" }}
          >
            {template.name}
          </span>
          {!template.isActive && (
            <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 bg-stone-700 text-stone-300 font-semibold flex-shrink-0">
              {t("emailFlow.badges.off", "Av")}
            </span>
          )}
        </div>
        <div className="flex items-baseline gap-2 text-[10px]">
          <span className="text-stone-500 uppercase tracking-wider">{t("emailFlow.fields.subject", "Emne")}</span>
          <span className="text-[#D4AF37] truncate font-medium">{interpolatedSubject || "—"}</span>
        </div>
      </div>

      {/* Mini preview — actual rendered email */}
      <div
        className="relative overflow-hidden bg-stone-100"
        style={{ height: RENDER_H * SCALE, width: "100%" }}
      >
        <iframe
          title={`Preview of ${template.name}`}
          srcDoc={srcDoc}
          className="absolute top-0 left-0 border-0 pointer-events-none"
          style={{
            width: RENDER_W,
            height: RENDER_H,
            transform: `scale(${SCALE})`,
            transformOrigin: "top left",
          }}
          sandbox="allow-same-origin"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/0 via-transparent to-transparent group-hover:from-[#D4AF37]/10 transition-colors pointer-events-none" />
      </div>

      {/* Footer */}
      <div className="px-4 py-2.5 border-t border-stone-200 bg-white flex items-center justify-between text-[11px]">
        <span className="text-stone-500">
          {template.isCustomized ? (
            <span className="text-amber-600 font-medium">● {t("emailFlow.badges.customized", "Tilpasset")}</span>
          ) : (
            <span>{t("emailFlow.badges.standardTemplate", "Standard mal")}</span>
          )}
        </span>
        <span className="text-stone-700 font-medium group-hover:text-[#D4AF37] transition-colors flex items-center gap-1">
          {t("emailFlow.actions.edit", "Rediger")}
          <ChevronRight size={12} />
        </span>
      </div>
    </button>
  );
}
