import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Mail, Save, RotateCcw, Send, Eye, Code, ChevronRight, Check, AlertCircle, Info } from "lucide-react";

interface TemplateListItem {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  variables: string[];
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
}

interface TemplateDetail {
  type: string;
  name: string;
  subject: string;
  htmlContent: string;
  defaultSubject: string;
  defaultHtmlContent: string;
  variables: string[];
  isActive: boolean;
  isCustomized: boolean;
  updatedAt: string | null;
}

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

export function EpostMalerTab() {
  const queryClient = useQueryClient();
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editHtml, setEditHtml] = useState("");
  const [viewMode, setViewMode] = useState<"code" | "preview">("code");
  const [testEmail, setTestEmail] = useState("");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [testStatus, setTestStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [hasChanges, setHasChanges] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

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

  const previewQuery = useQuery<{ subject: string; html: string }>({
    queryKey: ["email-template-preview", selectedType, editSubject, editHtml],
    queryFn: async () => {
      const res = await fetch(`/api/admin/email-templates/${selectedType}/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: editSubject, htmlContent: editHtml }),
      });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    enabled: !!selectedType && viewMode === "preview",
  });

  useEffect(() => {
    if (detailQuery.data) {
      setEditSubject(detailQuery.data.subject);
      setEditHtml(detailQuery.data.htmlContent);
      setHasChanges(false);
      setSaveStatus("idle");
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

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/email-templates/${selectedType}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject: editSubject, htmlContent: editHtml }),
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
      setHasChanges(false);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/email-templates", selectedType] });
    },
  });

  const sendTestMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/admin/email-templates/${selectedType}/test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: testEmail }),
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

  const templates = templatesQuery.data || [];
  const detail = detailQuery.data;

  return (
    <div data-testid="panel-epost-maler" className="flex h-[calc(100vh-140px)] gap-0">
      <div className="w-64 border-r border-stone-200 bg-stone-50 overflow-y-auto flex-shrink-0">
        <div className="p-3 border-b border-stone-200">
          <h3 className="text-sm font-semibold text-stone-700 flex items-center gap-2">
            <Mail className="w-4 h-4" />
            E-postmaler
          </h3>
          <p className="text-xs text-stone-500 mt-1">{templates.length} maler</p>
        </div>
        <div className="py-1">
          {templates.map((tpl) => (
            <button
              key={tpl.type}
              data-testid={`template-item-${tpl.type}`}
              onClick={() => {
                setSelectedType(tpl.type);
                setViewMode("code");
              }}
              className={`w-full text-left px-3 py-2.5 flex items-center gap-2 text-sm transition-colors ${
                selectedType === tpl.type
                  ? "bg-stone-200 text-stone-900"
                  : "text-stone-600 hover:bg-stone-100"
              }`}
            >
              <span className="text-base flex-shrink-0">{TYPE_ICONS[tpl.type] || "📧"}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{tpl.name}</div>
                {tpl.isCustomized && (
                  <div className="text-[10px] text-amber-600 mt-0.5">Tilpasset</div>
                )}
              </div>
              <ChevronRight className="w-3 h-3 text-stone-400 flex-shrink-0" />
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        {!selectedType ? (
          <div className="flex-1 flex items-center justify-center text-stone-400">
            <div className="text-center">
              <Mail className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="text-sm">Velg en e-postmal fra listen</p>
            </div>
          </div>
        ) : !detail ? (
          <div className="flex-1 flex items-center justify-center text-stone-400">
            <p className="text-sm">Laster...</p>
          </div>
        ) : (
          <>
            <div className="border-b border-stone-200 bg-white p-4 flex items-center justify-between flex-shrink-0">
              <div>
                <h2 className="text-base font-semibold text-stone-800 flex items-center gap-2">
                  <span>{TYPE_ICONS[detail.type] || "📧"}</span>
                  {detail.name}
                </h2>
                {detail.isCustomized && detail.updatedAt && (
                  <p className="text-xs text-stone-500 mt-0.5">
                    Sist endret: {new Date(detail.updatedAt).toLocaleDateString("nb-NO", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  data-testid="btn-toggle-view"
                  onClick={() => setViewMode(viewMode === "code" ? "preview" : "code")}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-stone-300 bg-white text-stone-600 hover:bg-stone-50 transition-colors"
                >
                  {viewMode === "code" ? <Eye className="w-3.5 h-3.5" /> : <Code className="w-3.5 h-3.5" />}
                  {viewMode === "code" ? "Forhåndsvisning" : "Rediger kode"}
                </button>
                <button
                  data-testid="btn-reset-template"
                  onClick={() => resetMutation.mutate()}
                  disabled={!detail.isCustomized || resetMutation.isPending}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs border border-stone-300 bg-white text-stone-600 hover:bg-stone-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Tilbakestill
                </button>
                <button
                  data-testid="btn-save-template"
                  onClick={() => saveMutation.mutate()}
                  disabled={!hasChanges || saveMutation.isPending}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs border transition-colors ${
                    hasChanges
                      ? "bg-stone-800 text-white border-stone-800 hover:bg-stone-700"
                      : "bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed"
                  }`}
                >
                  {saveStatus === "saving" ? (
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white animate-spin" style={{ borderRadius: "50%" }} />
                  ) : saveStatus === "saved" ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {saveStatus === "saved" ? "Lagret" : "Lagre"}
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {viewMode === "code" ? (
                <div className="p-4 space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1.5">Emnelinje</label>
                    <input
                      data-testid="input-subject"
                      type="text"
                      value={editSubject}
                      onChange={(e) => setEditSubject(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 bg-white text-stone-800 text-sm focus:outline-none focus:ring-1 focus:ring-stone-400"
                    />
                    <p className="text-[11px] text-stone-400 mt-1">Bruk {"{{variabel}}"} for dynamiske verdier</p>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs text-stone-500">Tilgjengelige variabler:</span>
                    {detail.variables.map((v) => (
                      <button
                        key={v}
                        onClick={() => {
                          const tag = `{{${v}}}`;
                          setEditHtml(editHtml + tag);
                        }}
                        className="px-2 py-0.5 text-[11px] bg-stone-100 border border-stone-200 text-stone-600 hover:bg-stone-200 transition-colors font-mono"
                      >
                        {`{{${v}}}`}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1.5">HTML-innhold</label>
                    <textarea
                      data-testid="textarea-html"
                      value={editHtml}
                      onChange={(e) => setEditHtml(e.target.value)}
                      className="w-full h-[420px] px-3 py-2 border border-stone-300 bg-stone-50 text-stone-800 text-xs font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-stone-400 resize-none"
                      spellCheck={false}
                    />
                  </div>

                  <div className="border-t border-stone-200 pt-4">
                    <h4 className="text-xs font-medium text-stone-600 mb-2 flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5" />
                      Send test-epost
                    </h4>
                    <div className="flex gap-2">
                      <input
                        data-testid="input-test-email"
                        type="email"
                        value={testEmail}
                        onChange={(e) => setTestEmail(e.target.value)}
                        placeholder="din@epost.no"
                        className="flex-1 px-3 py-2 border border-stone-300 bg-white text-stone-800 text-sm focus:outline-none focus:ring-1 focus:ring-stone-400"
                      />
                      <button
                        data-testid="btn-send-test"
                        onClick={() => sendTestMutation.mutate()}
                        disabled={!testEmail || sendTestMutation.isPending}
                        className="flex items-center gap-1.5 px-4 py-2 text-xs bg-stone-800 text-white hover:bg-stone-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        {testStatus === "sending" ? (
                          <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white animate-spin" style={{ borderRadius: "50%" }} />
                        ) : testStatus === "sent" ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : testStatus === "error" ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        {testStatus === "sent" ? "Sendt!" : testStatus === "error" ? "Feilet" : "Send test"}
                      </button>
                    </div>
                  </div>

                  <div className="bg-stone-50 border border-stone-200 p-3">
                    <div className="flex items-start gap-2">
                      <Info className="w-4 h-4 text-stone-400 mt-0.5 flex-shrink-0" />
                      <div className="text-xs text-stone-500 leading-relaxed">
                        <p className="font-medium text-stone-600 mb-1">Tips for e-postredigering</p>
                        <ul className="space-y-0.5">
                          <li>Bruk inline CSS — eksterne stilark fungerer ikke i e-postklienter</li>
                          <li>Test alltid med "Send test" før du lagrer endringer</li>
                          <li>"Tilbakestill" gjenoppretter standardmalen</li>
                          <li>Variabler som {"{{firstName}}"} fylles inn automatisk ved sending</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4">
                  <div className="mb-3 bg-stone-100 border border-stone-200 px-3 py-2">
                    <span className="text-xs text-stone-500">Emnelinje: </span>
                    <span className="text-sm text-stone-800 font-medium">{previewQuery.data?.subject || editSubject}</span>
                  </div>
                  <div className="border border-stone-200 bg-white" style={{ minHeight: 500 }}>
                    <iframe
                      ref={iframeRef}
                      data-testid="preview-iframe"
                      title="E-postforhåndsvisning"
                      className="w-full border-0"
                      style={{ minHeight: 500 }}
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
