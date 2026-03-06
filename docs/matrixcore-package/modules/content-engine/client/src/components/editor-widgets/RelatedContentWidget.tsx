import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewProps } from "@tiptap/react";
import { X, Plus, Trash2, ExternalLink, Search } from "lucide-react";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

interface RelatedItem {
  title: string;
  url: string;
  description?: string;
}

function RelatedContentComponent({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const title = (node.attrs.title as string) || "Relatert innhold";
  const items = (node.attrs.items as RelatedItem[]) || [];
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");

  const { data: articles } = useQuery<Array<{ id: number; title: string; slug: string; excerpt: string | null }>>({
    queryKey: ["/api/articles"],
    enabled: showSearch,
  });

  const filteredArticles = articles?.filter(
    (a) => a.title.toLowerCase().includes(searchTerm.toLowerCase()) &&
           !items.some((item) => item.url === `/${a.slug}`)
  );

  const addItem = (article: { title: string; slug: string; excerpt: string | null }) => {
    updateAttributes({
      items: [...items, {
        title: article.title,
        url: `/${article.slug}`,
        description: article.excerpt || "",
      }],
    });
    setShowSearch(false);
    setSearchTerm("");
  };

  const addManualItem = () => {
    updateAttributes({
      items: [...items, { title: "", url: "", description: "" }],
    });
  };

  const updateItem = (index: number, field: keyof RelatedItem, value: string) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    updateAttributes({ items: newItems });
  };

  const removeItem = (index: number) => {
    updateAttributes({ items: items.filter((_, i) => i !== index) });
  };

  return (
    <NodeViewWrapper className="my-4">
      <div 
        className={`relative p-4 border border-stone-200 rounded-lg bg-white ${selected ? "ring-2 ring-[#D4AF37]" : ""}`}
        data-testid="widget-related-content"
      >
        <button
          onClick={deleteNode}
          className="absolute top-2 right-2 p-1 rounded hover:bg-stone-100"
          data-testid="button-delete-related"
        >
          <X size={14} className="text-stone-400" />
        </button>

        <div className="flex items-center gap-2 mb-3">
          <ExternalLink size={18} className="text-[#D4AF37]" />
          <input
            type="text"
            value={title}
            onChange={(e) => updateAttributes({ title: e.target.value })}
            className="font-semibold bg-transparent border-none outline-none"
            placeholder="Relatert innhold"
            data-testid="input-related-title"
          />
        </div>

        <div className="space-y-3">
          {items.map((item, index) => (
            <div key={index} className="flex gap-2 p-2 bg-stone-50 rounded">
              <div className="flex-1 space-y-1">
                <input
                  type="text"
                  value={item.title}
                  onChange={(e) => updateItem(index, "title", e.target.value)}
                  placeholder="Tittel..."
                  className="w-full bg-transparent border-none outline-none font-medium text-sm"
                  data-testid={`input-related-item-title-${index}`}
                />
                <input
                  type="url"
                  value={item.url}
                  onChange={(e) => updateItem(index, "url", e.target.value)}
                  placeholder="/artikkel-url eller https://..."
                  className="w-full bg-transparent border-none outline-none text-xs text-stone-500"
                  data-testid={`input-related-item-url-${index}`}
                />
              </div>
              <button
                onClick={() => removeItem(index)}
                className="p-1 rounded hover:bg-stone-200 self-start"
                data-testid={`button-remove-related-${index}`}
              >
                <Trash2 size={14} className="text-stone-400" />
              </button>
            </div>
          ))}
        </div>

        {showSearch ? (
          <div className="mt-3 border border-stone-200 rounded p-2">
            <div className="flex items-center gap-2 mb-2">
              <Search size={14} className="text-stone-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Søk etter artikler..."
                className="flex-1 bg-transparent border-none outline-none text-sm"
                autoFocus
                data-testid="input-search-articles"
              />
              <button onClick={() => setShowSearch(false)} className="text-xs text-stone-400">
                Lukk
              </button>
            </div>
            <div className="max-h-40 overflow-y-auto space-y-1">
              {filteredArticles?.slice(0, 5).map((article) => (
                <button
                  key={article.id}
                  onClick={() => addItem(article)}
                  className="w-full text-left p-2 text-sm hover:bg-stone-100 rounded"
                  data-testid={`button-add-article-${article.id}`}
                >
                  {article.title}
                </button>
              ))}
              {filteredArticles?.length === 0 && (
                <p className="text-xs text-stone-400 p-2">Ingen artikler funnet</p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex gap-2 mt-3">
            <button
              onClick={() => setShowSearch(true)}
              className="flex-1 p-2 text-sm text-stone-500 hover:bg-stone-50 rounded border border-stone-200 flex items-center justify-center gap-1"
              data-testid="button-search-related"
            >
              <Search size={14} />
              Søk artikler
            </button>
            <button
              onClick={addManualItem}
              className="flex-1 p-2 text-sm text-stone-500 hover:bg-stone-50 rounded border border-stone-200 flex items-center justify-center gap-1"
              data-testid="button-add-manual-related"
            >
              <Plus size={14} />
              Legg til manuelt
            </button>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const RelatedContentExtension = Node.create({
  name: "relatedContentWidget",
  group: "block",
  atom: true,

  addAttributes() {
    return {
      title: { default: "Relatert innhold" },
      items: {
        default: [],
        parseHTML: (element) => {
          const data = element.getAttribute("data-items");
          return data ? JSON.parse(data) : [];
        },
        renderHTML: (attributes) => {
          return { "data-items": JSON.stringify(attributes.items) };
        },
      },
    };
  },

  parseHTML() {
    return [{ 
      tag: 'div[data-type="related-content-widget"]',
      getAttrs: (element) => {
        const el = element as HTMLElement;
        const data = el.getAttribute("data-items");
        return {
          title: el.getAttribute("data-title") || "Relatert innhold",
          items: data ? JSON.parse(data) : [],
        };
      },
    }];
  },

  renderHTML({ node }) {
    const items = node.attrs.items as RelatedItem[];
    const listItems = items.map((item) => 
      ["li", { style: "margin: 0.5rem 0;" },
        ["a", { href: item.url, style: "color: #D4AF37; text-decoration: none; font-weight: 500;" }, item.title],
        ...(item.description ? [["p", { style: "color: #78716c; font-size: 0.875rem; margin: 0.25rem 0 0 0;" }, item.description]] : []),
      ]
    );

    return ["div", { 
      "data-type": "related-content-widget",
      "data-title": node.attrs.title,
      "data-items": JSON.stringify(items),
      style: "border: 1px solid #e7e5e4; border-radius: 0.5rem; padding: 1rem; margin: 1rem 0;",
      class: "widget-related-content",
    }, 
      ["h4", { style: "font-weight: 600; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem;" }, 
        ["span", { style: "color: #D4AF37;" }, "🔗"],
        node.attrs.title || "Relatert innhold",
      ],
      items.length > 0 
        ? ["ul", { style: "list-style: none; padding: 0; margin: 0;" }, ...listItems]
        : ["p", { style: "color: #78716c; font-size: 0.875rem; font-style: italic;" }, "(Ingen relatert innhold lagt til)"],
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(RelatedContentComponent);
  },
});

export function renderRelatedContentHTML(items: RelatedItem[], title: string = "Relatert innhold") {
  if (!items.length) return "";

  return `
    <div style="border: 1px solid #e7e5e4; border-radius: 0.5rem; padding: 1rem; margin: 1rem 0;">
      <h4 style="font-weight: 600; margin-bottom: 0.75rem; display: flex; align-items: center; gap: 0.5rem;">
        <span style="color: #D4AF37;">🔗</span> ${title}
      </h4>
      <ul style="list-style: none; padding: 0; margin: 0;">
        ${items.map(item => `
          <li style="margin: 0.5rem 0;">
            <a href="${item.url}" style="color: #D4AF37; text-decoration: none; font-weight: 500;">${item.title}</a>
            ${item.description ? `<p style="color: #78716c; font-size: 0.875rem; margin: 0.25rem 0 0 0;">${item.description}</p>` : ""}
          </li>
        `).join("")}
      </ul>
    </div>
  `;
}
