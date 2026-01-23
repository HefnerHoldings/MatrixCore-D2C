import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

type CTAStyle = "primary" | "secondary" | "minimal";

const ctaStyles = {
  primary: "bg-gradient-to-r from-[#D4AF37] to-[#B8962E] text-black",
  secondary: "bg-stone-800 text-white border border-[#D4AF37]",
  minimal: "bg-transparent border-2 border-[#D4AF37] text-[#D4AF37]",
};

function CTAComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const style = (node.attrs.style || "primary") as CTAStyle;
  const title = node.attrs.title as string || "";
  const description = node.attrs.description as string || "";
  const buttonText = node.attrs.buttonText as string || "Les mer";
  const buttonUrl = node.attrs.buttonUrl as string || "";

  return (
    <NodeViewWrapper className="my-4">
      <div 
        className={`relative p-6 rounded-xl bg-gradient-to-br from-stone-900 to-stone-800 text-white ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-cta"
      >
        <button
          onClick={deleteNode}
          className="absolute top-2 right-2 p-1 rounded hover:bg-white/10"
          data-testid="button-delete-cta"
        >
          <X size={14} className="text-white/60" />
        </button>

        <div className="space-y-4">
          <div>
            <input
              type="text"
              value={title}
              onChange={(e) => updateAttributes({ title: e.target.value })}
              placeholder="Overskrift for CTA..."
              className="w-full bg-transparent border-none outline-none text-xl font-bold placeholder:text-white/40"
              data-testid="input-cta-title"
            />
          </div>

          <div>
            <textarea
              value={description}
              onChange={(e) => updateAttributes({ description: e.target.value })}
              placeholder="Beskrivelse eller call-to-action tekst..."
              rows={2}
              className="w-full bg-transparent border-none outline-none text-white/80 resize-none placeholder:text-white/40"
              data-testid="input-cta-description"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className={`px-6 py-2 rounded-lg font-semibold ${ctaStyles[style]}`}>
              <input
                type="text"
                value={buttonText}
                onChange={(e) => updateAttributes({ buttonText: e.target.value })}
                placeholder="Knappetekst..."
                className="bg-transparent border-none outline-none w-32 text-center placeholder:opacity-50"
                data-testid="input-cta-button-text"
              />
            </div>
            <input
              type="url"
              value={buttonUrl}
              onChange={(e) => updateAttributes({ buttonUrl: e.target.value })}
              placeholder="https://..."
              className="flex-1 bg-white/10 rounded px-3 py-2 text-sm outline-none placeholder:text-white/40"
              data-testid="input-cta-button-url"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <span className="text-xs text-white/40">Stil:</span>
            {(["primary", "secondary", "minimal"] as CTAStyle[]).map((s) => (
              <button
                key={s}
                onClick={() => updateAttributes({ style: s })}
                className={`px-2 py-1 text-xs rounded ${
                  style === s 
                    ? "bg-[#D4AF37] text-black" 
                    : "bg-white/10 text-white/60 hover:bg-white/20"
                }`}
                data-testid={`button-cta-style-${s}`}
              >
                {s === "primary" ? "Primær" : s === "secondary" ? "Sekundær" : "Minimal"}
              </button>
            ))}
          </div>
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const CTAExtension = Node.create({
  name: "ctaWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      title: { default: "" },
      description: { default: "" },
      buttonText: { default: "Les mer" },
      buttonUrl: { default: "" },
      style: { default: "primary" },
    };
  },

  parseHTML() {
    return [{ 
      tag: 'div[data-type="cta-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        return {
          title: el.getAttribute("data-title") || "",
          description: el.getAttribute("data-description") || "",
          buttonText: el.getAttribute("data-button-text") || "Les mer",
          buttonUrl: el.getAttribute("data-button-url") || "",
          style: el.getAttribute("data-style") || "primary",
        };
      },
    }];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const buttonStyle = {
      primary: "background: linear-gradient(to right, #D4AF37, #B8962E); color: black;",
      secondary: "background: #292524; color: white; border: 1px solid #D4AF37;",
      minimal: "background: transparent; border: 2px solid #D4AF37; color: #D4AF37;",
    }[attrs.style as string] || "";

    const buttonEl = attrs.buttonUrl 
      ? ["a", { 
          href: attrs.buttonUrl, 
          style: `${buttonStyle} display: inline-block; padding: 0.5rem 1.5rem; border-radius: 0.5rem; font-weight: 600; text-decoration: none;` 
        }, attrs.buttonText || "Les mer"]
      : ["span", {}];

    return ["div", { 
      "data-type": "cta-widget",
      "data-title": attrs.title,
      "data-description": attrs.description,
      "data-button-text": attrs.buttonText,
      "data-button-url": attrs.buttonUrl,
      "data-style": attrs.style,
      style: "background: linear-gradient(to bottom right, #1c1917, #292524); color: white; padding: 1.5rem; border-radius: 0.75rem; margin: 1rem 0;",
      class: "widget-cta",
    }, 
      ...(attrs.title ? [["h3", { style: "font-size: 1.25rem; font-weight: 700; margin-bottom: 0.5rem;" }, attrs.title]] : []),
      ...(attrs.description ? [["p", { style: "color: rgba(255,255,255,0.8); margin-bottom: 1rem;" }, attrs.description]] : []),
      buttonEl,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CTAComponent);
  },
});

export function renderCTAHTML(attrs: { 
  title: string; 
  description: string; 
  buttonText: string; 
  buttonUrl: string;
  style: CTAStyle;
}) {
  const buttonStyle = {
    primary: "background: linear-gradient(to right, #D4AF37, #B8962E); color: black;",
    secondary: "background: #292524; color: white; border: 1px solid #D4AF37;",
    minimal: "background: transparent; border: 2px solid #D4AF37; color: #D4AF37;",
  }[attrs.style];

  return `
    <div style="background: linear-gradient(to bottom right, #1c1917, #292524); color: white; padding: 1.5rem; border-radius: 0.75rem; margin: 1rem 0;">
      ${attrs.title ? `<h3 style="font-size: 1.25rem; font-weight: 700; margin-bottom: 0.5rem;">${attrs.title}</h3>` : ""}
      ${attrs.description ? `<p style="color: rgba(255,255,255,0.8); margin-bottom: 1rem;">${attrs.description}</p>` : ""}
      ${attrs.buttonUrl ? `<a href="${attrs.buttonUrl}" style="${buttonStyle} display: inline-block; padding: 0.5rem 1.5rem; border-radius: 0.5rem; font-weight: 600; text-decoration: none;">${attrs.buttonText}</a>` : ""}
    </div>
  `;
}
