import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { List, X, RefreshCw } from "lucide-react";
import { useState, useEffect } from "react";

interface TOCItem {
  level: number;
  text: string;
  id: string;
}

function TOCComponent({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const [items, setItems] = useState<TOCItem[]>([]);
  const title = (node.attrs.title as string) || "Innholdsfortegnelse";

  const scanHeadings = () => {
    if (!editor) return;
    
    const headings: TOCItem[] = [];
    const doc = editor.state.doc;
    
    doc.descendants((node, pos) => {
      if (node.type.name === "heading") {
        const level = node.attrs.level as number;
        const text = node.textContent;
        const id = text.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
        headings.push({ level, text, id });
      }
    });
    
    setItems(headings);
  };

  useEffect(() => {
    scanHeadings();
  }, [editor?.state.doc]);

  return (
    <NodeViewWrapper className="my-4">
      <div 
        className={`relative p-4 bg-stone-50 border border-stone-200 rounded-lg ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-toc"
      >
        <div className="absolute top-2 right-2 flex gap-1">
          <button
            onClick={scanHeadings}
            className="p-1 rounded hover:bg-stone-200"
            title="Oppdater"
            data-testid="button-refresh-toc"
          >
            <RefreshCw size={14} className="text-stone-400" />
          </button>
          <button
            onClick={deleteNode}
            className="p-1 rounded hover:bg-stone-200"
            data-testid="button-delete-toc"
          >
            <X size={14} className="text-stone-400" />
          </button>
        </div>

        <div className="flex items-center gap-2 mb-3">
          <List size={18} className="text-[#D4AF37]" />
          <input
            type="text"
            value={title}
            onChange={(e) => updateAttributes({ title: e.target.value })}
            className="font-semibold bg-transparent border-none outline-none"
            data-testid="input-toc-title"
          />
        </div>

        {items.length > 0 ? (
          <nav className="space-y-1">
            {items.map((item, i) => (
              <div
                key={i}
                className="text-sm text-stone-600 hover:text-[#D4AF37] cursor-pointer"
                style={{ paddingLeft: `${(item.level - 1) * 1}rem` }}
              >
                <span className="text-stone-400 mr-2">•</span>
                {item.text}
              </div>
            ))}
          </nav>
        ) : (
          <p className="text-sm text-stone-400 italic">
            Ingen overskrifter funnet. Legg til H1, H2 eller H3 i artikkelen.
          </p>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const TOCExtension = Node.create({
  name: "tocWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      title: { default: "Innholdsfortegnelse" },
    };
  },

  parseHTML() {
    return [{ 
      tag: 'div[data-type="toc-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        return {
          title: el.getAttribute("data-title") || "Innholdsfortegnelse",
        };
      },
    }];
  },

  renderHTML({ node }) {
    return ["div", { 
      "data-type": "toc-widget",
      "data-title": node.attrs.title,
      style: "background: #fafaf9; border: 1px solid #e7e5e4; border-radius: 0.5rem; padding: 1rem; margin: 1rem 0;",
      class: "widget-toc",
    }, 
      ["h4", { style: "font-weight: 600; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem;" }, 
        ["span", { style: "color: #D4AF37;" }, "📋"],
        node.attrs.title || "Innholdsfortegnelse",
      ],
      ["p", { style: "color: #78716c; font-size: 0.875rem; font-style: italic;" }, "(Genereres automatisk fra overskrifter)"],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(TOCComponent);
  },
});

export function renderTOCHTML(headings: TOCItem[], title: string = "Innholdsfortegnelse") {
  if (!headings.length) return "";
  
  return `
    <nav style="background: #fafaf9; border: 1px solid #e7e5e4; border-radius: 0.5rem; padding: 1rem; margin: 1rem 0;">
      <h4 style="font-weight: 600; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem;">
        <span style="color: #D4AF37;">📋</span> ${title}
      </h4>
      <ul style="list-style: none; padding: 0; margin: 0;">
        ${headings.map(h => `
          <li style="padding-left: ${(h.level - 1) * 1}rem; margin: 0.25rem 0;">
            <a href="#${h.id}" style="color: #57534e; text-decoration: none;">• ${h.text}</a>
          </li>
        `).join("")}
      </ul>
    </nav>
  `;
}
