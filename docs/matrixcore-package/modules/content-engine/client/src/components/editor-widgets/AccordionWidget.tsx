import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { ChevronDown, X, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

interface AccordionItem {
  title: string;
  content: string;
  open?: boolean;
}

function AccordionComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const items = (node.attrs.items as AccordionItem[]) || [{ title: "", content: "" }];
  const [expandedIndex, setExpandedIndex] = useState<number | null>(0);

  const updateItem = (index: number, field: "title" | "content", value: string) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    updateAttributes({ items: newItems });
  };

  const addItem = () => {
    updateAttributes({ items: [...items, { title: "", content: "" }] });
  };

  const removeItem = (index: number) => {
    if (items.length > 1) {
      const newItems = items.filter((_, i) => i !== index);
      updateAttributes({ items: newItems });
    }
  };

  return (
    <NodeViewWrapper className="my-4">
      <div 
        className={`relative border border-stone-200 rounded-lg overflow-hidden ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-accordion"
      >
        <button
          onClick={deleteNode}
          className="absolute top-2 right-2 p-1 rounded hover:bg-stone-100 z-10"
          data-testid="button-delete-accordion"
        >
          <X size={14} className="text-stone-400" />
        </button>

        <div className="divide-y divide-stone-200">
          {items.map((item, index) => (
            <div key={index} className="bg-white">
              <div className="flex items-center gap-2 p-3 bg-stone-50">
                <button
                  onClick={() => setExpandedIndex(expandedIndex === index ? null : index)}
                  className="flex-shrink-0"
                >
                  <ChevronDown
                    size={16}
                    className={`transition-transform ${expandedIndex === index ? "rotate-180" : ""}`}
                  />
                </button>
                <input
                  type="text"
                  value={item.title}
                  onChange={(e) => updateItem(index, "title", e.target.value)}
                  placeholder="Spørsmål eller tittel..."
                  className="flex-1 bg-transparent border-none outline-none font-medium"
                  data-testid={`input-accordion-title-${index}`}
                />
                {items.length > 1 && (
                  <button
                    onClick={() => removeItem(index)}
                    className="p-1 rounded hover:bg-stone-200"
                    data-testid={`button-remove-accordion-${index}`}
                  >
                    <Trash2 size={14} className="text-stone-400" />
                  </button>
                )}
              </div>
              {expandedIndex === index && (
                <div className="p-3">
                  <textarea
                    value={item.content}
                    onChange={(e) => updateItem(index, "content", e.target.value)}
                    placeholder="Svar eller innhold..."
                    rows={3}
                    className="w-full bg-stone-50 border border-stone-200 rounded p-2 outline-none resize-none"
                    data-testid={`input-accordion-content-${index}`}
                  />
                </div>
              )}
            </div>
          ))}
        </div>

        <button
          onClick={addItem}
          className="w-full p-2 flex items-center justify-center gap-2 text-sm text-stone-500 hover:bg-stone-50 border-t border-stone-200"
          data-testid="button-add-accordion-item"
        >
          <Plus size={14} />
          Legg til element
        </button>
      </div>
    </NodeViewWrapper>
  );
}

export const AccordionExtension = Node.create({
  name: "accordionWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      items: { 
        default: [{ title: "", content: "" }],
        parseHTML: (element) => {
          const data = element.getAttribute("data-items");
          return data ? JSON.parse(data) : [{ title: "", content: "" }];
        },
        renderHTML: (attributes) => {
          return { "data-items": JSON.stringify(attributes.items) };
        },
      },
    };
  },

  parseHTML() {
    return [{ 
      tag: 'div[data-type="accordion-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        const data = el.getAttribute("data-items");
        return {
          items: data ? JSON.parse(data) : [{ title: "", content: "" }],
        };
      },
    }];
  },

  renderHTML({ node }) {
    const items = node.attrs.items as AccordionItem[];
    const detailsElements = items.map((item, i) => 
      ["details", { ...(i === 0 ? { open: "true" } : {}) },
        ["summary", { style: "padding: 0.75rem 1rem; background: #fafaf9; cursor: pointer; font-weight: 500; list-style: none;" }, item.title || "Tittel"],
        ["div", { style: "padding: 0.75rem 1rem;" },
          ["p", {}, item.content || ""],
        ],
      ]
    );
    
    return ["div", { 
      "data-type": "accordion-widget",
      "data-items": JSON.stringify(items),
      style: "border: 1px solid #e7e5e4; border-radius: 0.5rem; overflow: hidden; margin: 1rem 0;",
      class: "widget-accordion",
    }, ...detailsElements];
  },

  addNodeView() {
    return ReactNodeViewRenderer(AccordionComponent);
  },
});

export function renderAccordionHTML(items: AccordionItem[]) {
  return `
    <div style="border: 1px solid #e7e5e4; border-radius: 0.5rem; overflow: hidden; margin: 1rem 0;">
      ${items.map((item, i) => `
        <details ${i === 0 ? "open" : ""} style="border-bottom: 1px solid #e7e5e4;">
          <summary style="padding: 0.75rem 1rem; background: #fafaf9; cursor: pointer; font-weight: 500;">
            ${item.title || "Tittel"}
          </summary>
          <div style="padding: 0.75rem 1rem;">
            <p>${item.content || ""}</p>
          </div>
        </details>
      `).join("")}
    </div>
  `;
}
