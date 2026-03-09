import { useState, useCallback } from "react";
import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { ImageIcon, RefreshCw, Trash2, Sparkles, Check, X, Eye, Pencil, Wand2, Info, FileText } from "lucide-react";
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

type PreviewStep = "idle" | "details" | "generating-prompt" | "editing-prompt" | "generating-image" | "previewing";

function ContextualImageComponent({ node, updateAttributes, deleteNode, selected, extension, getPos, editor }: NodeViewProps) {
  const query = node.attrs.query as string || "";
  const alt = node.attrs.alt as string || "";
  const caption = node.attrs.caption as string || "";
  const src = node.attrs.src as string || "";
  const articleId = extension.options.articleId || "";

  const [step, setStep] = useState<PreviewStep>("idle");
  const [prompt, setPrompt] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [previewAlt, setPreviewAlt] = useState("");
  const [error, setError] = useState("");
  const [sectionContext, setSectionContext] = useState("");

  const getSectionContext = useCallback(() => {
    const pos = typeof getPos === 'function' ? getPos() : 0;
    return extractSectionContext(editor, pos);
  }, [editor, getPos]);

  const handleShowDetails = () => {
    const ctx = getSectionContext();
    setSectionContext(ctx);
    setError("");
    setPreviewUrl("");
    setPrompt("");
    setStep("details");
  };

  const handleStartGeneration = async () => {
    if (!articleId || !query) return;
    setError("");
    setStep("generating-prompt");
    try {
      const res = await apiRequest<{ prompt: string }>(
        `/api/articles/${articleId}/generate-image-prompt`,
        { method: "POST", body: JSON.stringify({ query, sectionContext }) }
      );
      setPrompt(res.prompt);
      setStep("editing-prompt");
    } catch (err: any) {
      setError(err.message || "Kunne ikke generere prompt");
      setStep("details");
    }
  };

  const handleGenerateImage = async () => {
    setError("");
    setStep("generating-image");
    try {
      const res = await apiRequest<{ url: string; alt: string; prompt: string }>(
        `/api/articles/${articleId}/generate-image-from-prompt`,
        { method: "POST", body: JSON.stringify({ prompt, query, suffix: "contextual" }) }
      );
      setPreviewUrl(res.url);
      setPreviewAlt(res.alt);
      setStep("previewing");
    } catch (err: any) {
      setError(err.message || "Kunne ikke generere bilde");
      setStep("editing-prompt");
    }
  };

  const handleApprove = () => {
    updateAttributes({ src: previewUrl, alt: previewAlt || alt });
    setStep("idle");
    setPreviewUrl("");
    setPrompt("");
  };

  const handleReject = () => {
    setStep("editing-prompt");
    setPreviewUrl("");
  };

  const handleCancel = () => {
    setStep("idle");
    setPrompt("");
    setPreviewUrl("");
    setError("");
    setSectionContext("");
  };

  const stepLabel: Record<PreviewStep, string> = {
    idle: "",
    details: "Detaljer — kontroller før generering",
    "generating-prompt": "Genererer prompt...",
    "editing-prompt": "Rediger prompt — klikk Generer når klar",
    "generating-image": "Genererer bilde...",
    previewing: "Forhåndsvisning — godkjenn eller prøv på nytt",
  };

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative overflow-hidden border ${selected ? "ring-2 ring-[#D4AF37] border-[#D4AF37]" : "border-stone-200"}`}
        data-testid="widget-contextual-image"
      >
        <div className="absolute top-2 right-2 flex gap-1 z-10">
          {src && articleId && step === "idle" && (
            <button
              onClick={handleShowDetails}
              className="p-1.5 bg-black/50 hover:bg-black/70 text-white"
              title="Regenerer bilde med forhåndsvisning"
              data-testid="button-regenerate-contextual-image"
            >
              <RefreshCw size={14} />
            </button>
          )}
          {step === "idle" && (
            <button
              onClick={deleteNode}
              className="p-1.5 bg-black/50 hover:bg-black/70 text-white"
              data-testid="button-delete-contextual-image"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>

        {step !== "idle" && (
          <div className="bg-stone-50 border-b border-stone-200">
            <div className="flex items-center justify-between px-3 py-2 border-b border-stone-100">
              <div className="flex items-center gap-2 text-xs font-medium text-stone-600">
                <Wand2 size={13} className="text-[#D4AF37]" />
                {stepLabel[step]}
              </div>
              <button
                onClick={handleCancel}
                className="text-stone-400 hover:text-stone-600 p-0.5"
                title="Avbryt"
                data-testid="button-cancel-preview"
              >
                <X size={14} />
              </button>
            </div>

            {step === "details" && (
              <div className="p-3 space-y-3">
                <div>
                  <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium flex items-center gap-1 mb-1">
                    <Info size={10} /> Søkeord / beskrivelse
                  </label>
                  <p className="text-sm text-stone-700 bg-white border border-stone-200 px-2 py-1.5">{query || <span className="text-stone-300 italic">Ikke angitt</span>}</p>
                </div>
                <div>
                  <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium flex items-center gap-1 mb-1">
                    <FileText size={10} /> Kontekst fra artikkel
                  </label>
                  <p className="text-xs text-stone-500 bg-white border border-stone-200 px-2 py-1.5 max-h-24 overflow-y-auto leading-relaxed">
                    {sectionContext ? sectionContext.slice(0, 400) + (sectionContext.length > 400 ? "..." : "") : <span className="text-stone-300 italic">Ingen kontekst funnet rundt bildet</span>}
                  </p>
                </div>
                {src && (
                  <div>
                    <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium mb-1 block">Nåværende bilde</label>
                    <img src={src} alt={alt} className="w-full max-h-32 object-cover border border-stone-200" />
                  </div>
                )}
                {error && <p className="text-xs text-red-600">{error}</p>}
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={handleStartGeneration}
                    disabled={!query}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-white hover:bg-[#b8962e] disabled:opacity-40 transition-colors"
                    data-testid="button-start-prompt-generation"
                  >
                    <Sparkles size={12} />
                    Generer AI-prompt
                  </button>
                  <button
                    onClick={handleCancel}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-300 text-stone-600 hover:bg-stone-100 transition-colors"
                    data-testid="button-cancel-details"
                  >
                    Avbryt
                  </button>
                </div>
              </div>
            )}

            {(step === "generating-prompt" || step === "generating-image") && (
              <div className="flex items-center justify-center py-10">
                <div className="flex items-center gap-2 text-sm text-stone-500">
                  <RefreshCw size={14} className="animate-spin" />
                  {step === "generating-prompt" ? "Lager AI-prompt basert på kontekst..." : "Genererer bilde fra prompt..."}
                </div>
              </div>
            )}

            {step === "editing-prompt" && (
              <div className="p-3 space-y-2">
                <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium">AI-prompt (rediger fritt)</label>
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  rows={4}
                  className="w-full bg-white border border-stone-200 px-2 py-1.5 text-sm outline-none focus:border-[#D4AF37] resize-y font-mono"
                  data-testid="textarea-image-prompt"
                />
                {error && <p className="text-xs text-red-600">{error}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={handleGenerateImage}
                    disabled={!prompt.trim()}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#D4AF37] text-white hover:bg-[#b8962e] disabled:opacity-40 transition-colors"
                    data-testid="button-generate-from-prompt"
                  >
                    <Sparkles size={12} />
                    Generer bilde
                  </button>
                  <button
                    onClick={handleStartGeneration}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-300 text-stone-600 hover:bg-stone-100 transition-colors"
                    data-testid="button-regenerate-prompt"
                  >
                    <RefreshCw size={12} />
                    Ny prompt
                  </button>
                </div>
              </div>
            )}

            {step === "previewing" && previewUrl && (
              <div className="space-y-0">
                <div className="relative">
                  <img
                    src={previewUrl}
                    alt={previewAlt}
                    className="w-full object-cover max-h-[400px]"
                  />
                  <div className="absolute top-2 left-2 bg-black/60 text-white text-[10px] font-medium px-2 py-0.5 flex items-center gap-1">
                    <Eye size={10} /> FORHÅNDSVISNING
                  </div>
                </div>
                <div className="p-3 flex items-center gap-2">
                  <button
                    onClick={handleApprove}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                    data-testid="button-approve-image"
                  >
                    <Check size={12} />
                    Godkjenn
                  </button>
                  <button
                    onClick={handleReject}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-stone-300 text-stone-600 hover:bg-stone-100 transition-colors"
                    data-testid="button-retry-image"
                  >
                    <RefreshCw size={12} />
                    Prøv igjen
                  </button>
                  <button
                    onClick={handleCancel}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-400 hover:text-stone-600 transition-colors"
                    data-testid="button-discard-preview"
                  >
                    Forkast
                  </button>
                </div>
                <div className="px-3 pb-3">
                  <details className="text-xs text-stone-400">
                    <summary className="cursor-pointer hover:text-stone-600 flex items-center gap-1">
                      <Pencil size={10} /> Vis prompt som ble brukt
                    </summary>
                    <p className="mt-1 font-mono text-[11px] text-stone-500 bg-stone-100 p-2 border border-stone-200">{prompt}</p>
                  </details>
                </div>
              </div>
            )}
          </div>
        )}

        {step === "idle" && (
          <>
            {src ? (
              <img
                src={src}
                alt={alt}
                className="w-full object-cover max-h-[400px]"
                loading="lazy"
              />
            ) : (
              <div className="flex flex-col items-center justify-center py-12 bg-stone-50 text-stone-400">
                <ImageIcon size={48} className="mb-2" />
                <p className="text-sm">Bilde genereres med forhåndsvisning</p>
                {query && <p className="text-xs mt-1 text-stone-300">Søk: {query}</p>}
                {articleId && query && (
                  <button
                    onClick={handleShowDetails}
                    className="mt-3 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/5 transition-colors"
                    data-testid="button-generate-contextual-image"
                  >
                    <Sparkles size={12} />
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