import { useState } from "react";
import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { ImageIcon, RefreshCw, Trash2 } from "lucide-react";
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

function ContextualImageComponent({ node, updateAttributes, deleteNode, selected, extension, getPos, editor }: NodeViewProps) {
  const query = node.attrs.query as string || "";
  const alt = node.attrs.alt as string || "";
  const caption = node.attrs.caption as string || "";
  const src = node.attrs.src as string || "";
  const articleId = extension.options.articleId || "";

  const [isRegenerating, setIsRegenerating] = useState(false);

  const handleRegenerate = async () => {
    if (!articleId || !query) return;
    setIsRegenerating(true);
    try {
      const pos = typeof getPos === 'function' ? getPos() : 0;
      const sectionContext = extractSectionContext(editor, pos);
      
      const res = await apiRequest<{ url: string; alt: string }>(
        `/api/articles/${articleId}/regenerate-single-image`,
        { method: "POST", body: JSON.stringify({ query, sectionContext }) }
      );
      if (res.url) {
        updateAttributes({ src: res.url, alt: res.alt || alt });
      }
    } catch (err) {
      console.error("Failed to regenerate image:", err);
    } finally {
      setIsRegenerating(false);
    }
  };

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative overflow-hidden border ${selected ? "ring-2 ring-[#D4AF37] border-[#D4AF37]" : "border-stone-200"}`}
        data-testid="widget-contextual-image"
      >
        <div className="absolute top-2 right-2 flex gap-1 z-10">
          {src && articleId && (
            <button
              onClick={handleRegenerate}
              disabled={isRegenerating}
              className="p-1.5 bg-black/50 hover:bg-black/70 text-white disabled:opacity-50"
              title="Regenerer bilde"
              data-testid="button-regenerate-contextual-image"
            >
              <RefreshCw size={14} className={isRegenerating ? "animate-spin" : ""} />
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
            <p className="text-sm">Bilde genereres automatisk</p>
            {query && <p className="text-xs mt-1 text-stone-300">Søk: {query}</p>}
            {articleId && query && (
              <button
                onClick={handleRegenerate}
                disabled={isRegenerating}
                className="mt-3 flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37]/5 transition-colors disabled:opacity-50"
                data-testid="button-generate-contextual-image"
              >
                <RefreshCw size={12} className={isRegenerating ? "animate-spin" : ""} />
                {isRegenerating ? "Genererer..." : "Generer bilde"}
              </button>
            )}
          </div>
        )}

        {isRegenerating && src && (
          <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
            <div className="bg-white px-4 py-2 flex items-center gap-2 text-sm font-medium text-stone-700">
              <RefreshCw size={14} className="animate-spin" /> Regenererer...
            </div>
          </div>
        )}

        <div className="p-3 bg-white space-y-2">
          <div>
            <label className="text-[10px] uppercase tracking-wider text-stone-400 font-medium">Søkeord (Pexels)</label>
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
