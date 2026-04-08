import { useState, useCallback } from "react";
import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { ImageIcon, RefreshCw, Trash2, Sparkles, Check, X, Eye, Pencil, Wand2, Brain, Send, ChevronDown, ChevronUp, Camera } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

function extractSectionContext(editor: any, nodePos: number): string {
  if (!editor) return "";
  try {
    const doc = editor.state.doc;
    const startPos = Math.max(0, nodePos - 500);
    const endPos = Math.min(doc.content.size, nodePos + 500);
    const beforeText = doc.textBetween(startPos, nodePos, ' ', ' ');
    const afterText = doc.textBetween(Math.min(nodePos + 1, endPos), endPos, ' ', ' ');
    return (beforeText.slice(-300) + ' ' + afterText.slice(0, 300)).trim();
  } catch {
    return "";
  }
}

type Step = "idle" | "thinking" | "prompt-ready" | "generating-image" | "preview";

function ContextualImageComponent({ node, updateAttributes, deleteNode, selected, extension, getPos, editor }: NodeViewProps) {
  const query = node.attrs.query as string || "";
  const alt = node.attrs.alt as string || "";
  const caption = node.attrs.caption as string || "";
  const src = node.attrs.src as string || "";
  const articleId = extension.options.articleId || "";

  const [step, setStep] = useState<Step>("idle");
  const [scenePrompt, setScenePrompt] = useState("");
  const [techBase, setTechBase] = useState("");
  const [reasoning, setReasoning] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewAlt, setPreviewAlt] = useState("");
  const [error, setError] = useState("");
  const [sectionContext, setSectionContext] = useState("");
  const [feedbackInput, setFeedbackInput] = useState("");
  const [showTech, setShowTech] = useState(false);
  const [editingScene, setEditingScene] = useState(false);

  const getSectionContext = useCallback(() => {
    const pos = (typeof getPos === 'function' ? getPos() : 0) ?? 0;
    return extractSectionContext(editor, pos);
  }, [editor, getPos]);

  const handleSuggest = async (feedback?: string) => {
    if (!articleId) return;
    const ctx = sectionContext || getSectionContext();
    if (!sectionContext) setSectionContext(ctx);
    setError("");
    setStep("thinking");
    try {
      const res = await apiRequest<{ prompt: string; reasoning: string; techBase: string }>(
        `/api/articles/${articleId}/suggest-image-prompt`,
        {
          method: "POST",
          body: JSON.stringify({
            query,
            sectionContext: ctx,
            userFeedback: feedback || undefined,
            previousPrompt: scenePrompt || undefined,
            previousReasoning: reasoning || undefined,
          }),
        }
      );
      setScenePrompt(res.prompt);
      setReasoning(res.reasoning);
      setTechBase(res.techBase);
      setEditingScene(false);
      setFeedbackInput("");
      setStep("prompt-ready");
    } catch (err: any) {
      setError(err.message || "Kunne ikke generere forslag");
      setStep("idle");
    }
  };

  const handleSendFeedback = () => {
    if (!feedbackInput.trim()) return;
    apiRequest<{ saved: boolean }>(
      `/api/articles/${articleId}/image-prompt-feedback`,
      {
        method: "POST",
        body: JSON.stringify({
          suggestedPrompt: scenePrompt,
          reasoning,
          userFeedback: feedbackInput,
          sectionContext,
          originalQuery: query,
          wasApproved: false,
        }),
      }
    ).catch(() => {});
    handleSuggest(feedbackInput);
  };

  const handleGenerateImage = async () => {
    setError("");
    setStep("generating-image");
    try {
      const fullPrompt = `Scene: ${scenePrompt}.\n${techBase}`;
      const res = await apiRequest<{ url: string; alt: string }>(
        `/api/articles/${articleId}/generate-image-from-prompt`,
        { method: "POST", body: JSON.stringify({ prompt: scenePrompt, query, suffix: "contextual" }) }
      );
      setPreviewUrl(res.url);
      setPreviewAlt(res.alt);
      setStep("preview");
    } catch (err: any) {
      setError(err.message || "Kunne ikke generere bilde");
      setStep("prompt-ready");
    }
  };

  const handleApprove = async () => {
    apiRequest<{ saved: boolean }>(
      `/api/articles/${articleId}/image-prompt-feedback`,
      {
        method: "POST",
        body: JSON.stringify({
          suggestedPrompt: scenePrompt,
          reasoning,
          correctedPrompt: scenePrompt,
          sectionContext,
          originalQuery: query,
          wasApproved: true,
        }),
      }
    ).catch(() => {});
    updateAttributes({ src: previewUrl, alt: previewAlt || alt });
    handleReset();
  };

  const handleBackToPrompt = () => {
    setPreviewUrl("");
    setStep("prompt-ready");
  };

  const handleReset = () => {
    setStep("idle");
    setScenePrompt("");
    setTechBase("");
    setReasoning("");
    setPreviewUrl("");
    setPreviewAlt("");
    setError("");
    setSectionContext("");
    setFeedbackInput("");
    setShowTech(false);
    setEditingScene(false);
  };

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative overflow-hidden border ${selected ? "ring-2 ring-[#D4AF37] border-[#D4AF37]" : "border-stone-200"}`}
        data-testid="widget-contextual-image"
      >
        {step === "idle" && (
          <div className="absolute top-2 right-2 flex gap-1 z-10">
            {src && articleId && (
              <button
                onClick={() => handleSuggest()}
                className="p-1.5 bg-black/50 hover:bg-black/70 text-white"
                title="Generer nytt bilde med AI"
                data-testid="button-regenerate-contextual-image"
              >
                <Wand2 size={14} />
              </button>
            )}
            <button
              onClick={deleteNode}
              className="p-1.5 bg-black/50 hover:bg-black/70 text-white"
              data-testid="button-delete-contextual-image"
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}

        {step !== "idle" && (
          <div className="bg-stone-50">
            <div className="flex items-center justify-between px-3 py-2 border-b border-stone-200">
              <div className="flex items-center gap-2 text-xs font-medium text-stone-600">
                {step === "thinking" || step === "generating-image" ? (
                  <RefreshCw size={13} className="text-[#D4AF37] animate-spin" />
                ) : (
                  <Brain size={13} className="text-[#D4AF37]" />
                )}
                {step === "thinking" && "AI analyserer kontekst..."}
                {step === "prompt-ready" && "Prompt klar"}
                {step === "generating-image" && "Genererer bilde..."}
                {step === "preview" && "Forhåndsvisning"}
              </div>
              <button onClick={handleReset} className="text-stone-400 hover:text-stone-600 p-0.5" data-testid="button-cancel-preview">
                <X size={14} />
              </button>
            </div>

            {step === "thinking" && (
              <div className="flex flex-col items-center justify-center py-12 gap-2">
                <Brain size={20} className="text-[#D4AF37] animate-pulse" />
                <p className="text-sm text-stone-500">Analyserer artikkeltekst...</p>
              </div>
            )}

            {step === "generating-image" && (
              <div className="flex flex-col items-center justify-center py-12 gap-2">
                <Camera size={20} className="text-[#D4AF37] animate-pulse" />
                <p className="text-sm text-stone-500">Genererer bilde fra prompt...</p>
              </div>
            )}

            {step === "prompt-ready" && (
              <div className="p-3 space-y-3">
                <div>
                  <label className="text-[10px] uppercase tracking-wider text-[#D4AF37] font-medium flex items-center gap-1 mb-1">
                    <Brain size={10} /> Begrunnelse
                  </label>
                  <p className="text-xs text-stone-600 bg-amber-50/60 border border-amber-200/50 px-2.5 py-2 leading-relaxed">{reasoning}</p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10px] uppercase tracking-wider text-stone-500 font-medium flex items-center gap-1">
                      <ImageIcon size={10} /> Scenebeskrivelse
                    </label>
                    <button
                      onClick={() => setEditingScene(!editingScene)}
                      className="text-[10px] text-stone-400 hover:text-[#D4AF37] flex items-center gap-0.5"
                      data-testid="button-toggle-edit-scene"
                    >
                      <Pencil size={9} />
                      {editingScene ? "Lås" : "Rediger"}
                    </button>
                  </div>
                  {editingScene ? (
                    <textarea
                      value={scenePrompt}
                      onChange={(e) => setScenePrompt(e.target.value)}
                      rows={3}
                      className="w-full bg-white border border-stone-200 px-2 py-1.5 text-sm outline-none focus:border-[#D4AF37] resize-y"
                      data-testid="textarea-scene-prompt"
                    />
                  ) : (
                    <p className="text-sm text-stone-700 bg-white border border-stone-200 px-2 py-1.5 leading-relaxed">{scenePrompt}</p>
                  )}
                </div>

                <div>
                  <button
                    onClick={() => setShowTech(!showTech)}
                    className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-stone-400 font-medium hover:text-stone-600"
                    data-testid="button-toggle-tech"
                  >
                    <Camera size={10} />
                    Fotorealistisk base
                    {showTech ? <ChevronUp size={10} /> : <ChevronDown size={10} />}
                  </button>
                  {showTech && (
                    <p className="mt-1 text-[11px] text-stone-400 bg-stone-100 border border-stone-200 px-2 py-1.5 font-mono leading-relaxed whitespace-pre-wrap">{techBase}</p>
                  )}
                </div>

                {error && <p className="text-xs text-red-600">{error}</p>}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    onClick={handleGenerateImage}
                    disabled={!scenePrompt.trim()}
                    className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#D4AF37] text-white hover:bg-[#b8962e] disabled:opacity-40 transition-colors"
                    data-testid="button-generate-image"
                  >
                    <Sparkles size={12} />
                    Generer bilde
                  </button>
                  <button
                    onClick={() => handleSuggest()}
                    className="p-2 border border-stone-300 text-stone-500 hover:text-[#D4AF37] hover:border-[#D4AF37] transition-colors"
                    title="Nytt forslag"
                    data-testid="button-new-suggestion"
                  >
                    <Wand2 size={14} />
                  </button>
                </div>

                <div className="border-t border-stone-200 pt-2">
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={feedbackInput}
                      onChange={(e) => setFeedbackInput(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && feedbackInput.trim() && handleSendFeedback()}
                      placeholder="Gi feedback, f.eks: Mer fokus på natur..."
                      className="flex-1 bg-white border border-stone-200 px-2 py-1.5 text-xs outline-none focus:border-[#D4AF37]"
                      data-testid="input-prompt-feedback"
                    />
                    <button
                      onClick={handleSendFeedback}
                      disabled={!feedbackInput.trim()}
                      className="px-2 py-1.5 bg-stone-700 text-white hover:bg-stone-800 disabled:opacity-40 transition-colors"
                      title="Send feedback"
                      data-testid="button-send-feedback"
                    >
                      <Send size={12} />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {step === "preview" && previewUrl && (
              <div>
                <div className="relative">
                  <img src={previewUrl} alt={previewAlt} className="w-full object-cover max-h-[400px]" />
                  <div className="absolute top-2 left-2 bg-black/60 text-white text-[10px] font-medium px-2 py-0.5 flex items-center gap-1">
                    <Eye size={10} /> FORHÅNDSVISNING
                  </div>
                </div>
                <div className="p-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleApprove}
                      className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                      data-testid="button-approve-image"
                    >
                      <Check size={12} />
                      Legg til
                    </button>
                    <button
                      onClick={handleBackToPrompt}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-stone-300 text-stone-600 hover:bg-stone-100 transition-colors"
                      data-testid="button-back-to-prompt"
                    >
                      <Pencil size={12} />
                      Tilpass prompt
                    </button>
                    <button
                      onClick={handleReset}
                      className="px-3 py-2 text-xs text-stone-400 hover:text-stone-600 transition-colors"
                      data-testid="button-discard-preview"
                    >
                      Forkast
                    </button>
                  </div>
                  <details className="text-xs text-stone-400">
                    <summary className="cursor-pointer hover:text-stone-600 flex items-center gap-1">
                      <Brain size={10} /> Vis detaljer
                    </summary>
                    <div className="mt-1 space-y-1">
                      <p className="text-[11px] text-stone-500 bg-amber-50/50 p-2 border border-amber-200/50">{reasoning}</p>
                      <p className="text-[11px] text-stone-600 bg-white p-2 border border-stone-200">{scenePrompt}</p>
                      <p className="font-mono text-[10px] text-stone-400 bg-stone-100 p-2 border border-stone-200">{techBase}</p>
                    </div>
                  </details>
                </div>
              </div>
            )}
          </div>
        )}

        {step === "idle" && (
          <>
            {src ? (
              <img src={src} alt={alt} className="w-full object-cover max-h-[400px]" loading="lazy" />
            ) : (
              <div className="flex flex-col items-center justify-center py-12 bg-stone-50 text-stone-400">
                <ImageIcon size={48} className="mb-2" />
                <p className="text-sm">AI-generert bilde</p>
                {query && <p className="text-xs mt-1 text-stone-300">Tema: {query}</p>}
                {articleId && query && (
                  <button
                    onClick={() => handleSuggest()}
                    className="mt-3 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/5 transition-colors"
                    data-testid="button-generate-contextual-image"
                  >
                    <Wand2 size={12} />
                    Generer bilde
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {step === "idle" && (
          <div className="p-3 bg-white space-y-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium">Søkeord / beskrivelse</label>
              <input
                type="text"
                value={query}
                onChange={(e) => updateAttributes({ query: e.target.value })}
                placeholder="f.eks. woman skincare beauty..."
                className="w-full bg-stone-50 border border-stone-200 px-2 py-1 text-sm outline-none focus:border-[#D4AF37]"
                data-testid="input-contextual-image-query"
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium">Alt-tekst</label>
              <input
                type="text"
                value={alt}
                onChange={(e) => updateAttributes({ alt: e.target.value })}
                placeholder="Beskrivende alt-tekst..."
                className="w-full bg-stone-50 border border-stone-200 px-2 py-1 text-sm outline-none focus:border-[#D4AF37]"
                data-testid="input-contextual-image-alt"
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium">Bildetekst</label>
              <input
                type="text"
                value={caption}
                onChange={(e) => updateAttributes({ caption: e.target.value })}
                placeholder="Kort bildetekst..."
                className="w-full bg-stone-50 border border-stone-200 px-2 py-1 text-sm outline-none focus:border-[#D4AF37]"
                data-testid="input-contextual-image-caption"
              />
            </div>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const ContextualImageExtension = Node.create({
  name: "contextualImageWidget",
  group: "block",
  atom: true,

  addOptions() {
    return {
      articleId: "",
    };
  },

  addAttributes() {
    return {
      query: { default: "" },
      alt: { default: "" },
      caption: { default: "" },
      src: { default: "" },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'div[data-widget="contextual-image"]',
        getAttrs: (element) => {
          const el = element as HTMLElement;
          return {
            query: el.getAttribute("data-query") || "",
            alt: el.getAttribute("data-alt") || "",
            caption: el.getAttribute("data-caption") || "",
            src: el.getAttribute("data-src") || "",
          };
        },
      },
      {
        tag: 'figure.contextual-image',
        getAttrs: (element) => {
          const el = element as HTMLElement;
          const img = el.querySelector("img");
          const figcaption = el.querySelector("figcaption");
          return {
            src: img?.getAttribute("src") || "",
            alt: img?.getAttribute("alt") || "",
            caption: figcaption?.textContent || "",
            query: "",
          };
        },
      },
    ];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;

    if (attrs.src) {
      return ["figure", { class: "contextual-image", style: "margin: 2rem 0;" },
        ["img", { src: attrs.src, alt: attrs.alt, loading: "lazy", style: "width: 100%; border-radius: 0.5rem;" }],
        ...(attrs.caption ? [["figcaption", { style: "text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;" }, attrs.caption]] : []),
      ];
    }

    return ["div", {
      "data-widget": "contextual-image",
      "data-query": attrs.query,
      "data-alt": attrs.alt,
      "data-caption": attrs.caption,
      "data-src": attrs.src,
    }];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ContextualImageComponent);
  },
});

export function renderContextualImageHTML(attrs: {
  src?: string;
  alt?: string;
  caption?: string;
  query?: string;
}) {
  if (attrs.src) {
    return `
      <figure class="contextual-image" style="margin: 2rem 0;">
        <img src="${attrs.src}" alt="${attrs.alt || ''}" loading="lazy" style="width: 100%; border-radius: 0.5rem;" />
        ${attrs.caption ? `<figcaption style="text-align: center; font-size: 0.875rem; color: #78716c; margin-top: 0.5rem;">${attrs.caption}</figcaption>` : ''}
      </figure>
    `;
  }
  return `<div data-widget="contextual-image" data-query="${attrs.query || ''}" data-alt="${attrs.alt || ''}" data-caption="${attrs.caption || ''}"></div>`;
}