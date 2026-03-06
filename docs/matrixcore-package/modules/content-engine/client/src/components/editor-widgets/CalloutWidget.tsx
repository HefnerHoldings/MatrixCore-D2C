import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { AlertCircle, Info, CheckCircle, AlertTriangle, X } from "lucide-react";

const calloutTypes = {
  info: { icon: Info, color: "bg-blue-50 border-blue-200 text-blue-800" },
  success: { icon: CheckCircle, color: "bg-green-50 border-green-200 text-green-800" },
  warning: { icon: AlertTriangle, color: "bg-amber-50 border-amber-200 text-amber-800" },
  error: { icon: AlertCircle, color: "bg-red-50 border-red-200 text-red-800" },
};

type CalloutType = "info" | "success" | "warning" | "error";

function CalloutComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const type = (node.attrs.type || "info") as CalloutType;
  const { icon: Icon, color } = calloutTypes[type] || calloutTypes.info;

  return (
    <NodeViewWrapper className="my-4">
      <div 
        className={`relative p-4 border rounded-lg ${color} ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid={`widget-callout-${type}`}
      >
        <button
          onClick={deleteNode}
          className="absolute top-2 right-2 p-1 rounded hover:bg-black/10"
          data-testid="button-delete-callout"
        >
          <X size={14} />
        </button>

        <div className="flex gap-3">
          <Icon size={20} className="flex-shrink-0 mt-0.5" />
          <div className="flex-1 space-y-2">
            <input
              type="text"
              value={node.attrs.title}
              onChange={(e) => updateAttributes({ title: e.target.value })}
              placeholder="Tittel..."
              className="font-semibold bg-transparent border-none outline-none w-full placeholder:opacity-50"
              data-testid="input-callout-title"
            />
            <textarea
              value={node.attrs.content}
              onChange={(e) => updateAttributes({ content: e.target.value })}
              placeholder="Innhold..."
              rows={2}
              className="w-full bg-transparent border-none outline-none resize-none placeholder:opacity-50"
              data-testid="input-callout-content"
            />
          </div>
        </div>

        <div className="absolute bottom-2 right-2 flex gap-1">
          {(Object.keys(calloutTypes) as Array<keyof typeof calloutTypes>).map((t) => (
            <button
              key={t}
              onClick={() => updateAttributes({ type: t })}
              className={`w-4 h-4 rounded-full ${
                t === "info" ? "bg-blue-500" :
                t === "success" ? "bg-green-500" :
                t === "warning" ? "bg-amber-500" : "bg-red-500"
              } ${type === t ? "ring-2 ring-offset-1 ring-black/30" : "opacity-40"}`}
              title={t}
              data-testid={`button-callout-type-${t}`}
            />
          ))}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const CalloutExtension = Node.create({
  name: "callout",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      type: { default: "info" },
      title: { default: "" },
      content: { default: "" },
    };
  },

  parseHTML() {
    return [{ 
      tag: 'div[data-type="callout"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        return {
          type: el.getAttribute("data-callout-type") || "info",
          title: el.getAttribute("data-callout-title") || "",
          content: el.getAttribute("data-callout-content") || el.textContent || "",
        };
      },
    }];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const colors = {
      info: "background: #eff6ff; border-color: #bfdbfe; color: #1e40af;",
      success: "background: #f0fdf4; border-color: #bbf7d0; color: #166534;",
      warning: "background: #fffbeb; border-color: #fde68a; color: #92400e;",
      error: "background: #fef2f2; border-color: #fecaca; color: #991b1b;",
    }[attrs.type as string] || "";

    return ["div", { 
      "data-type": "callout",
      "data-callout-type": attrs.type,
      "data-callout-title": attrs.title,
      "data-callout-content": attrs.content,
      style: `padding: 1rem; border: 1px solid; border-radius: 0.5rem; margin: 1rem 0; ${colors}`,
      class: "widget-callout",
    }, 
      ["div", { style: "display: flex; gap: 0.75rem;" },
        ["span", { style: "font-size: 1.25rem;" }, attrs.type === "info" ? "ℹ️" : attrs.type === "success" ? "✅" : attrs.type === "warning" ? "⚠️" : "❌"],
        ["div", {},
          ...(attrs.title ? [["strong", { style: "display: block; margin-bottom: 0.25rem;" }, attrs.title]] : []),
          ["p", { style: "margin: 0;" }, attrs.content],
        ],
      ],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(CalloutComponent);
  },
});

export function renderCalloutHTML(attrs: { type: string; title: string; content: string }) {
  const colors = {
    info: "background: #eff6ff; border-color: #bfdbfe; color: #1e40af;",
    success: "background: #f0fdf4; border-color: #bbf7d0; color: #166534;",
    warning: "background: #fffbeb; border-color: #fde68a; color: #92400e;",
    error: "background: #fef2f2; border-color: #fecaca; color: #991b1b;",
  }[attrs.type] || "";

  return `
    <div style="padding: 1rem; border: 1px solid; border-radius: 0.5rem; margin: 1rem 0; ${colors}">
      ${attrs.title ? `<strong style="display: block; margin-bottom: 0.5rem;">${attrs.title}</strong>` : ""}
      <p>${attrs.content}</p>
    </div>
  `;
}
