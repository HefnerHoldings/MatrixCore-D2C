import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { X, Plus, Trash2, CheckSquare } from "lucide-react";

interface ChecklistItem {
  text: string;
  checked: boolean;
}

function ChecklistComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const title = node.attrs.title as string || "";
  const items = (node.attrs.items as ChecklistItem[]) || [{ text: "", checked: false }];

  const updateItem = (index: number, field: "text" | "checked", value: string | boolean) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    updateAttributes({ items: newItems });
  };

  const addItem = () => {
    updateAttributes({ items: [...items, { text: "", checked: false }] });
  };

  const removeItem = (index: number) => {
    if (items.length > 1) {
      updateAttributes({ items: items.filter((_: ChecklistItem, i: number) => i !== index) });
    }
  };

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative border border-stone-200 rounded-xl p-4 bg-white ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-checklist"
      >
        <button
          onClick={deleteNode}
          className="absolute top-2 right-2 p-1 rounded hover:bg-stone-100"
          data-testid="button-delete-checklist"
        >
          <X size={14} className="text-stone-400" />
        </button>

        <div className="flex items-center gap-2 mb-3">
          <CheckSquare size={18} className="text-[#D4AF37]" />
          <input
            type="text"
            value={title}
            onChange={(e) => updateAttributes({ title: e.target.value })}
            placeholder="Sjekkliste-tittel..."
            className="flex-1 bg-transparent border-none outline-none font-semibold text-stone-800 placeholder:text-stone-400"
            data-testid="input-checklist-title"
          />
        </div>

        <div className="space-y-2">
          {items.map((item: ChecklistItem, index: number) => (
            <div key={index} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => updateItem(index, "checked", e.target.checked)}
                className="w-4 h-4 rounded border-stone-300 text-[#D4AF37] focus:ring-[#D4AF37]"
                data-testid={`checkbox-item-${index}`}
              />
              <input
                type="text"
                value={item.text}
                onChange={(e) => updateItem(index, "text", e.target.value)}
                placeholder="Sjekkpunkt..."
                className={`flex-1 bg-transparent border-none outline-none text-sm ${
                  item.checked ? "line-through text-stone-400" : "text-stone-700"
                } placeholder:text-stone-400`}
                data-testid={`input-checklist-item-${index}`}
              />
              {items.length > 1 && (
                <button onClick={() => removeItem(index)} className="p-0.5 hover:bg-stone-100 rounded" data-testid={`button-remove-checklist-item-${index}`}>
                  <Trash2 size={12} className="text-stone-400" />
                </button>
              )}
            </div>
          ))}
        </div>

        <button
          onClick={addItem}
          className="flex items-center gap-1 text-xs text-[#D4AF37] hover:text-[#B8962E] mt-3"
          data-testid="button-add-checklist-item"
        >
          <Plus size={12} /> Legg til punkt
        </button>
      </div>
    </NodeViewWrapper>
  );
}

export const ChecklistExtension = Node.create({
  name: "checklistWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      title: { default: "" },
      items: {
        default: [{ text: "", checked: false }],
        parseHTML: (element) => {
          const data = element.getAttribute("data-items");
          return data ? JSON.parse(data) : [{ text: "", checked: false }];
        },
        renderHTML: (attributes) => {
          return { "data-items": JSON.stringify(attributes.items) };
        },
      },
    };
  },

  parseHTML() {
    return [{
      tag: 'div[data-type="checklist-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        const data = el.getAttribute("data-items");
        return {
          title: el.getAttribute("data-title") || "",
          items: data ? JSON.parse(data) : [{ text: "", checked: false }],
        };
      },
    }];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const items = attrs.items as ChecklistItem[];

    const listItems = items.map((item) =>
      ["li", { style: "display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;" },
        ["input", { type: "checkbox", ...(item.checked ? { checked: "true" } : {}), style: "width: 1rem; height: 1rem; accent-color: #D4AF37;" }],
        ["span", { style: item.checked ? "text-decoration: line-through; color: #a8a29e;" : "" }, item.text],
      ]
    );

    return ["div", {
      "data-type": "checklist-widget",
      "data-title": attrs.title,
      "data-items": JSON.stringify(items),
      style: "border: 1px solid #e7e5e4; border-radius: 0.75rem; padding: 1rem; margin: 1rem 0;",
      class: "widget-checklist",
    },
      ...(attrs.title ? [["h4", { style: "font-weight: 600; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem; color: #1c1917;" }, `\u2611 ${attrs.title}`]] : []),
      ["ul", { style: "list-style: none; padding: 0; margin: 0;" }, ...listItems],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ChecklistComponent);
  },
});

export function renderChecklistHTML(attrs: { title: string; items: ChecklistItem[] }) {
  return `
    <div class="not-prose checklist-interactive" style="border: 1px solid #e7e5e4; border-radius: 0.75rem; padding: 1.25rem; margin: 1.5rem 0; background: #FAF8F5;">
      ${attrs.title ? `<h4 style="font-weight: 600; margin: 0 0 0.75rem 0; font-size: 0.9375rem; color: #1c1917; display: flex; align-items: center; gap: 0.5rem;"><span style="color: #D4AF37;">\u2611</span> ${attrs.title}</h4>` : ""}
      <ul style="list-style: none; padding: 0; margin: 0;">
        ${attrs.items.map((item, i) => `
          <li style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem; font-size: 0.875rem;">
            <input type="checkbox" ${item.checked ? "checked" : ""} data-testid="public-checkbox-${i}" style="width: 1rem; height: 1rem; accent-color: #D4AF37; cursor: pointer;" />
            <span>${item.text}</span>
          </li>
        `).join("")}
      </ul>
    </div>
  `;
}
