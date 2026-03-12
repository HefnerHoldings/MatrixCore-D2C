import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { X, Plus, Trash2, Check, XCircle } from "lucide-react";

function ProsConsComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const prosTitle = node.attrs.prosTitle as string || "Fordeler";
  const consTitle = node.attrs.consTitle as string || "Ulemper";
  const pros = (node.attrs.pros as string[]) || [""];
  const cons = (node.attrs.cons as string[]) || [""];

  const updatePro = (index: number, value: string) => {
    const newPros = [...pros];
    newPros[index] = value;
    updateAttributes({ pros: newPros });
  };

  const updateCon = (index: number, value: string) => {
    const newCons = [...cons];
    newCons[index] = value;
    updateAttributes({ cons: newCons });
  };

  const addPro = () => updateAttributes({ pros: [...pros, ""] });
  const addCon = () => updateAttributes({ cons: [...cons, ""] });

  const removePro = (index: number) => {
    if (pros.length > 1) updateAttributes({ pros: pros.filter((_: string, i: number) => i !== index) });
  };

  const removeCon = (index: number) => {
    if (cons.length > 1) updateAttributes({ cons: cons.filter((_: string, i: number) => i !== index) });
  };

  return (
    <NodeViewWrapper className="my-4">
      <div
        className={`relative rounded-xl overflow-hidden border border-stone-200 ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-pros-cons"
      >
        <button
          onClick={deleteNode}
          className="absolute top-2 right-2 p-1 rounded hover:bg-stone-100 z-10"
          data-testid="button-delete-pros-cons"
        >
          <X size={14} className="text-stone-400" />
        </button>

        <div className="grid grid-cols-2 divide-x divide-stone-200">
          <div className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <Check size={16} className="text-green-600" />
              <input
                type="text"
                value={prosTitle}
                onChange={(e) => updateAttributes({ prosTitle: e.target.value })}
                className="font-semibold text-green-700 bg-transparent border-none outline-none w-full"
                data-testid="input-pros-title"
              />
            </div>
            <div className="space-y-2">
              {pros.map((pro: string, index: number) => (
                <div key={index} className="flex items-center gap-2">
                  <Check size={14} className="text-green-500 flex-shrink-0" />
                  <input
                    type="text"
                    value={pro}
                    onChange={(e) => updatePro(index, e.target.value)}
                    placeholder="Fordel..."
                    className="flex-1 bg-transparent border-none outline-none text-sm placeholder:text-stone-400"
                    data-testid={`input-pro-${index}`}
                  />
                  {pros.length > 1 && (
                    <button onClick={() => removePro(index)} className="p-0.5 hover:bg-stone-100 rounded" data-testid={`button-remove-pro-${index}`}>
                      <Trash2 size={12} className="text-stone-400" />
                    </button>
                  )}
                </div>
              ))}
              <button
                onClick={addPro}
                className="flex items-center gap-1 text-xs text-green-600 hover:text-green-700 mt-1"
                data-testid="button-add-pro"
              >
                <Plus size={12} /> Legg til
              </button>
            </div>
          </div>

          <div className="p-4">
            <div className="flex items-center gap-2 mb-3">
              <XCircle size={16} className="text-red-600" />
              <input
                type="text"
                value={consTitle}
                onChange={(e) => updateAttributes({ consTitle: e.target.value })}
                className="font-semibold text-red-700 bg-transparent border-none outline-none w-full"
                data-testid="input-cons-title"
              />
            </div>
            <div className="space-y-2">
              {cons.map((con: string, index: number) => (
                <div key={index} className="flex items-center gap-2">
                  <X size={14} className="text-red-500 flex-shrink-0" />
                  <input
                    type="text"
                    value={con}
                    onChange={(e) => updateCon(index, e.target.value)}
                    placeholder="Ulempe..."
                    className="flex-1 bg-transparent border-none outline-none text-sm placeholder:text-stone-400"
                    data-testid={`input-con-${index}`}
                  />
                  {cons.length > 1 && (
                    <button onClick={() => removeCon(index)} className="p-0.5 hover:bg-stone-100 rounded" data-testid={`button-remove-con-${index}`}>
                      <Trash2 size={12} className="text-stone-400" />
                    </button>
                  )}
                </div>
              ))}
              <button
                onClick={addCon}
                className="flex items-center gap-1 text-xs text-red-600 hover:text-red-700 mt-1"
                data-testid="button-add-con"
              >
                <Plus size={12} /> Legg til
              </button>
            </div>
          </div>
        </div>
      </div>
    </NodeViewWrapper>
  );
}

export const ProsConsExtension = Node.create({
  name: "prosConsWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      prosTitle: { default: "Fordeler" },
      consTitle: { default: "Ulemper" },
      pros: {
        default: [""],
        parseHTML: (element) => {
          const data = element.getAttribute("data-pros");
          return data ? JSON.parse(data) : [""];
        },
        renderHTML: (attributes) => {
          return { "data-pros": JSON.stringify(attributes.pros) };
        },
      },
      cons: {
        default: [""],
        parseHTML: (element) => {
          const data = element.getAttribute("data-cons");
          return data ? JSON.parse(data) : [""];
        },
        renderHTML: (attributes) => {
          return { "data-cons": JSON.stringify(attributes.cons) };
        },
      },
    };
  },

  parseHTML() {
    return [{
      tag: 'div[data-type="pros-cons-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        return {
          prosTitle: el.getAttribute("data-pros-title") || "Fordeler",
          consTitle: el.getAttribute("data-cons-title") || "Ulemper",
          pros: el.getAttribute("data-pros") ? JSON.parse(el.getAttribute("data-pros")!) : [""],
          cons: el.getAttribute("data-cons") ? JSON.parse(el.getAttribute("data-cons")!) : [""],
        };
      },
    }];
  },

  renderHTML({ node }) {
    const attrs = node.attrs;
    const pros = attrs.pros as string[];
    const cons = attrs.cons as string[];

    const prosItems = pros.map((p: string) =>
      ["li", { style: "display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;" },
        ["span", { style: "color: #16a34a; font-weight: bold;" }, "\u2713"],
        ["span", {}, p],
      ]
    );

    const consItems = cons.map((c: string) =>
      ["li", { style: "display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.5rem;" },
        ["span", { style: "color: #dc2626; font-weight: bold;" }, "\u2717"],
        ["span", {}, c],
      ]
    );

    return ["div", {
      "data-type": "pros-cons-widget",
      "data-pros-title": attrs.prosTitle,
      "data-cons-title": attrs.consTitle,
      "data-pros": JSON.stringify(pros),
      "data-cons": JSON.stringify(cons),
      style: "display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid #e7e5e4; border-radius: 0.75rem; overflow: hidden; margin: 1rem 0;",
      class: "widget-pros-cons",
    },
      ["div", { style: "padding: 1rem; border-right: 1px solid #e7e5e4;" },
        ["h4", { style: "font-weight: 600; color: #16a34a; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem;" }, `\u2713 ${attrs.prosTitle}`],
        ["ul", { style: "list-style: none; padding: 0; margin: 0;" }, ...prosItems],
      ],
      ["div", { style: "padding: 1rem;" },
        ["h4", { style: "font-weight: 600; color: #dc2626; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem;" }, `\u2717 ${attrs.consTitle}`],
        ["ul", { style: "list-style: none; padding: 0; margin: 0;" }, ...consItems],
      ],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ProsConsComponent);
  },
});

export function renderProsConsHTML(attrs: {
  prosTitle: string;
  consTitle: string;
  pros: string[];
  cons: string[];
}) {
  return `
    <div class="not-prose" style="display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid #e7e5e4; border-radius: 0.75rem; overflow: hidden; margin: 1.5rem 0;">
      <div style="padding: 1.25rem; border-right: 1px solid #e7e5e4; background: #f0fdf4;">
        <h4 style="font-weight: 600; color: #16a34a; margin: 0 0 0.75rem 0; font-size: 0.9375rem;">\u2713 ${attrs.prosTitle}</h4>
        <ul style="list-style: none; padding: 0; margin: 0;">
          ${attrs.pros.map((p) => `<li style="display: flex; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.5rem; font-size: 0.875rem; color: #1c1917;"><span style="color: #16a34a; font-weight: bold; flex-shrink: 0;">\u2713</span><span>${p}</span></li>`).join("")}
        </ul>
      </div>
      <div style="padding: 1.25rem; background: #fef2f2;">
        <h4 style="font-weight: 600; color: #dc2626; margin: 0 0 0.75rem 0; font-size: 0.9375rem;">\u2717 ${attrs.consTitle}</h4>
        <ul style="list-style: none; padding: 0; margin: 0;">
          ${attrs.cons.map((c) => `<li style="display: flex; align-items: flex-start; gap: 0.5rem; margin-bottom: 0.5rem; font-size: 0.875rem; color: #1c1917;"><span style="color: #dc2626; font-weight: bold; flex-shrink: 0;">\u2717</span><span>${c}</span></li>`).join("")}
        </ul>
      </div>
    </div>
  `;
}
