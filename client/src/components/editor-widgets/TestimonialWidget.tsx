import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { X, Quote } from "lucide-react";

type TestimonialStyle = "light" | "dark";

function TestimonialComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const style = (node.attrs.style || "light") as TestimonialStyle;
  const quote = node.attrs.quote as string || "";
  const name = node.attrs.name as string || "";
  const role = node.attrs.role as string || "";
  const imageUrl = node.attrs.imageUrl as string || "";

  const isLight = style === "light";

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative p-6 rounded-xl border ${
          isLight
            ? "bg-[#FAF8F5] border-[#D4AF37]/30 text-stone-900"
            : "bg-stone-900 border-stone-700 text-white"
        } ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-testimonial"
      >
        <button
          onClick={deleteNode}
          className={`absolute top-2 right-2 p-1 rounded ${isLight ? "hover:bg-stone-200" : "hover:bg-white/10"}`}
          data-testid="button-delete-testimonial"
        >
          <X size={14} className={isLight ? "text-stone-400" : "text-white/60"} />
        </button>

        <div className="space-y-4">
          <Quote size={24} className="text-[#D4AF37]" />

          <textarea
            value={quote}
            onChange={(e) => updateAttributes({ quote: e.target.value })}
            placeholder="Skriv kundesitatet her..."
            rows={3}
            className={`w-full bg-transparent border-none outline-none resize-none text-lg italic font-serif leading-relaxed ${
              isLight ? "placeholder:text-stone-400" : "placeholder:text-white/40"
            }`}
            data-testid="input-testimonial-quote"
          />

          <div className="flex items-center gap-3 pt-2 border-t border-current/10">
            <div className="flex-shrink-0">
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => updateAttributes({ imageUrl: e.target.value })}
                placeholder="Bilde-URL (valgfritt)"
                className={`w-28 text-xs bg-transparent border-b outline-none ${
                  isLight ? "border-stone-300 placeholder:text-stone-400" : "border-white/20 placeholder:text-white/40"
                }`}
                data-testid="input-testimonial-image"
              />
            </div>
            <div className="flex-1 space-y-1">
              <input
                type="text"
                value={name}
                onChange={(e) => updateAttributes({ name: e.target.value })}
                placeholder="Navn..."
                className={`w-full bg-transparent border-none outline-none font-semibold text-sm ${
                  isLight ? "placeholder:text-stone-400" : "placeholder:text-white/40"
                }`}
                data-testid="input-testimonial-name"
              />
              <input
                type="text"
                value={role}
                onChange={(e) => updateAttributes({ role: e.target.value })}
                placeholder="Rolle / alder..."
                className={`w-full bg-transparent border-none outline-none text-xs ${
                  isLight ? "text-stone-500 placeholder:text-stone-400" : "text-white/60 placeholder:text-white/40"
                }`}
                data-testid="input-testimonial-role"
              />
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <span className={`text-xs ${isLight ? "text-stone-400" : "text-white/40"}`}>Stil:</span>
            {(["light", "dark"] as TestimonialStyle[]).map((s) => (
              <button
                key={s}
                onClick={() => updateAttributes({ style: s })}
                className={`px-2 py-1 text-xs rounded ${
                  style === s
                    ? "bg-[#D4AF37] text-black"
                    : isLight ? "bg-stone-200 text-stone-600 hover:bg-stone-300" : "bg-white/10 text-white/60 hover:bg-white/20"
                }`}
                data-testid={`button-testimonial-style-${s}`}
              >
                {s === "light" ? "Lys" : "Mørk"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const TestimonialExtension = Node.create({
  name: "testimonialWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      quote: { default: "" },
      name: { default: "" },
      role: { default: "" },
      imageUrl: { default: "" },
      style: { default: "light" },
    };
  },

  parseHTML() {
    return [{
      tag: 'div[data-type="testimonial-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        return {
          quote: el.getAttribute("data-quote") || "",
          name: el.getAttribute("data-name") || "",
          role: el.getAttribute("data-role") || "",
          imageUrl: el.getAttribute("data-image-url") || "",
          style: el.getAttribute("data-style") || "light",
        };
      },
    }];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const isLight = attrs.style === "light";

    const imageEl = attrs.imageUrl
      ? ["img", { src: attrs.imageUrl, style: "width: 40px; height: 40px; border-radius: 50%; object-fit: cover;", alt: attrs.name || "" }]
      : ["span", {}];

    return ["div", {
      "data-type": "testimonial-widget",
      "data-quote": attrs.quote,
      "data-name": attrs.name,
      "data-role": attrs.role,
      "data-image-url": attrs.imageUrl,
      "data-style": attrs.style,
      style: `padding: 1.5rem; border-radius: 0.75rem; margin: 1rem 0; border: 1px solid ${isLight ? "rgba(212,175,55,0.3)" : "#44403c"}; background: ${isLight ? "#FAF8F5" : "#1c1917"}; color: ${isLight ? "#1c1917" : "#fff"};`,
      class: "widget-testimonial",
    },
      ["div", { style: "color: #D4AF37; font-size: 1.5rem; margin-bottom: 0.5rem;" }, "\u201C"],
      ["p", { style: `font-style: italic; font-family: 'Playfair Display', serif; font-size: 1.125rem; line-height: 1.7; margin-bottom: 1rem; color: ${isLight ? "#1c1917" : "#fff"};` }, attrs.quote],
      ["div", { style: "display: flex; align-items: center; gap: 0.75rem; padding-top: 0.75rem; border-top: 1px solid rgba(0,0,0,0.1);" },
        imageEl,
        ["div", {},
          ["strong", { style: `font-size: 0.875rem; color: ${isLight ? "#1c1917" : "#fff"};` }, attrs.name],
          ...(attrs.role ? [["span", { style: `display: block; font-size: 0.75rem; color: ${isLight ? "#78716c" : "#a8a29e"};` }, attrs.role]] : []),
        ],
      ],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TestimonialComponent);
  },
});

export function renderTestimonialHTML(attrs: {
  quote: string;
  name: string;
  role: string;
  imageUrl: string;
  style: string;
}) {
  const isLight = attrs.style === "light";
  const imageHtml = attrs.imageUrl
    ? `<img src="${attrs.imageUrl}" alt="${attrs.name}" style="width: 40px; height: 40px; border-radius: 50%; object-fit: cover;" />`
    : "";

  return `
    <div class="not-prose" style="padding: 1.5rem; border-radius: 0.75rem; margin: 1.5rem 0; border-left: 3px solid #D4AF37; background: ${isLight ? "#FAF8F5" : "#1C1C1C"}; color: ${isLight ? "#1c1917" : "#fff"};">
      <p style="font-style: italic; font-family: 'Playfair Display', serif; font-size: 1.125rem; line-height: 1.7; margin: 0 0 1rem 0; color: ${isLight ? "#1c1917" : "#fff"};">\u201C${attrs.quote}\u201D</p>
      <div style="display: flex; align-items: center; gap: 0.75rem; padding-top: 0.75rem; border-top: 1px solid ${isLight ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.1)"};">
        ${imageHtml}
        <div>
          <strong style="font-size: 0.875rem; color: ${isLight ? "#1c1917" : "#fff"};">${attrs.name}</strong>
          ${attrs.role ? `<span style="display: block; font-size: 0.75rem; color: ${isLight ? "#78716c" : "#a8a29e"};">${attrs.role}</span>` : ""}
        </div>
      </div>
    </div>
  `;
}
