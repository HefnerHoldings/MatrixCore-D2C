import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { X, ImageIcon, RefreshCw, Trash2 } from "lucide-react";

function ContextualImageComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const query = node.attrs.query as string || "";
  const alt = node.attrs.alt as string || "";
  const caption = node.attrs.caption as string || "";
  const src = node.attrs.src as string || "";

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative rounded-xl overflow-hidden border ${selected ? "ring-2 ring-[#D4AF37] border-[#D4AF37]" : "border-stone-200"}`}
        data-testid="widget-contextual-image"
      >
        <div className="absolute top-2 right-2 flex gap-1 z-10">
          <button
            onClick={deleteNode}
            className="p-1.5 rounded bg-black/50 hover:bg-black/70 text-white"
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
              className="w-full bg-stone-50 border border-stone-200 rounded px-2 py-1 text-sm outline-none focus:border-[#D4AF37]"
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
              className="w-full bg-stone-50 border border-stone-200 rounded px-2 py-1 text-sm outline-none focus:border-[#D4AF37]"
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
              className="w-full bg-stone-50 border border-stone-200 rounded px-2 py-1 text-sm outline-none focus:border-[#D4AF37]"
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
