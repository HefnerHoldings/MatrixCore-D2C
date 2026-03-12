import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { X, Plus, Trash2, BarChart3 } from "lucide-react";

type StatsStyle = "light" | "dark";

interface StatItem {
  value: string;
  label: string;
}

function StatsComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const style = (node.attrs.style || "light") as StatsStyle;
  const items = (node.attrs.items as StatItem[]) || [{ value: "", label: "" }];
  const isLight = style === "light";

  const updateItem = (index: number, field: "value" | "label", value: string) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    updateAttributes({ items: newItems });
  };

  const addItem = () => {
    if (items.length < 4) {
      updateAttributes({ items: [...items, { value: "", label: "" }] });
    }
  };

  const removeItem = (index: number) => {
    if (items.length > 2) {
      updateAttributes({ items: items.filter((_: StatItem, i: number) => i !== index) });
    }
  };

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative rounded-xl p-6 ${
          isLight
            ? "bg-[#FAF8F5] border border-[#D4AF37]/20"
            : "bg-stone-900 border border-stone-700"
        } ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-stats"
      >
        <button
          onClick={deleteNode}
          className={`absolute top-2 right-2 p-1 rounded ${isLight ? "hover:bg-stone-200" : "hover:bg-white/10"}`}
          data-testid="button-delete-stats"
        >
          <X size={14} className={isLight ? "text-stone-400" : "text-white/60"} />
        </button>

        <div className={`grid gap-4 ${
          items.length === 2 ? "grid-cols-2" :
          items.length === 3 ? "grid-cols-3" : "grid-cols-4"
        }`}>
          {items.map((item: StatItem, index: number) => (
            <div key={index} className="text-center space-y-1 relative group">
              <input
                type="text"
                value={item.value}
                onChange={(e) => updateItem(index, "value", e.target.value)}
                placeholder="500+"
                className={`w-full bg-transparent border-none outline-none text-center text-2xl font-bold font-serif ${
                  isLight ? "text-[#D4AF37] placeholder:text-[#D4AF37]/40" : "text-[#D4AF37] placeholder:text-[#D4AF37]/40"
                }`}
                data-testid={`input-stat-value-${index}`}
              />
              <input
                type="text"
                value={item.label}
                onChange={(e) => updateItem(index, "label", e.target.value)}
                placeholder="Beskrivelse"
                className={`w-full bg-transparent border-none outline-none text-center text-xs ${
                  isLight ? "text-stone-600 placeholder:text-stone-400" : "text-white/70 placeholder:text-white/40"
                }`}
                data-testid={`input-stat-label-${index}`}
              />
              {items.length > 2 && (
                <button
                  onClick={() => removeItem(index)}
                  className="absolute -top-1 -right-1 p-0.5 rounded opacity-0 group-hover:opacity-100 hover:bg-stone-200"
                  data-testid={`button-remove-stat-${index}`}
                >
                  <Trash2 size={10} className="text-stone-400" />
                </button>
              )}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between mt-4 pt-3 border-t border-current/10">
          <div className="flex gap-2">
            <span className={`text-xs ${isLight ? "text-stone-400" : "text-white/40"}`}>Stil:</span>
            {(["light", "dark"] as StatsStyle[]).map((s) => (
              <button
                key={s}
                onClick={() => updateAttributes({ style: s })}
                className={`px-2 py-1 text-xs rounded ${
                  style === s
                    ? "bg-[#D4AF37] text-black"
                    : isLight ? "bg-stone-200 text-stone-600 hover:bg-stone-300" : "bg-white/10 text-white/60 hover:bg-white/20"
                }`}
                data-testid={`button-stats-style-${s}`}
              >
                {s === "light" ? "Lys" : "Mørk"}
              </button>
            ))}
          </div>
          {items.length < 4 && (
            <button
              onClick={addItem}
              className={`flex items-center gap-1 text-xs ${isLight ? "text-[#D4AF37]" : "text-[#D4AF37]"}`}
              data-testid="button-add-stat"
            >
              <Plus size={12} /> Legg til tall
            </button>
          )}
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const StatsExtension = Node.create({
  name: "statsWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      items: {
        default: [{ value: "", label: "" }, { value: "", label: "" }],
        parseHTML: (element) => {
          const data = element.getAttribute("data-items");
          return data ? JSON.parse(data) : [{ value: "", label: "" }, { value: "", label: "" }];
        },
        renderHTML: (attributes) => {
          return { "data-items": JSON.stringify(attributes.items) };
        },
      },
      style: { default: "light" },
    };
  },

  parseHTML() {
    return [{
      tag: 'div[data-type="stats-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        const data = el.getAttribute("data-items");
        return {
          items: data ? JSON.parse(data) : [{ value: "", label: "" }, { value: "", label: "" }],
          style: el.getAttribute("data-style") || "light",
        };
      },
    }];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const items = attrs.items as StatItem[];
    const isLight = attrs.style === "light";

    const statEls = items.map((item) =>
      ["div", { style: "text-align: center; flex: 1;" },
        ["div", { style: "font-size: 1.75rem; font-weight: 700; font-family: 'Playfair Display', serif; color: #D4AF37; margin-bottom: 0.25rem;" }, item.value],
        ["div", { style: `font-size: 0.75rem; color: ${isLight ? "#57534e" : "#a8a29e"};` }, item.label],
      ]
    );

    return ["div", {
      "data-type": "stats-widget",
      "data-items": JSON.stringify(items),
      "data-style": attrs.style,
      style: `display: flex; gap: 1rem; padding: 1.5rem; border-radius: 0.75rem; margin: 1rem 0; background: ${isLight ? "#FAF8F5" : "#1c1917"}; border: 1px solid ${isLight ? "rgba(212,175,55,0.2)" : "#44403c"};`,
      class: "widget-stats",
    }, ...statEls];
  },

  addNodeView() {
    return ReactNodeViewRenderer(StatsComponent);
  },
});

export function renderStatsHTML(attrs: { items: StatItem[]; style: string }) {
  const isLight = attrs.style === "light";

  return `
    <div class="not-prose" style="display: flex; gap: 1rem; padding: 1.5rem; border-radius: 0.75rem; margin: 1.5rem 0; background: ${isLight ? "#FAF8F5" : "#1C1C1C"}; border-left: 3px solid #D4AF37;">
      ${attrs.items.map((item) => `
        <div style="text-align: center; flex: 1;">
          <div style="font-size: 1.75rem; font-weight: 700; font-family: 'Playfair Display', serif; color: #D4AF37; margin-bottom: 0.25rem;">${item.value}</div>
          <div style="font-size: 0.75rem; color: ${isLight ? "#57534e" : "#a8a29e"};">${item.label}</div>
        </div>
      `).join("")}
    </div>
  `;
}
