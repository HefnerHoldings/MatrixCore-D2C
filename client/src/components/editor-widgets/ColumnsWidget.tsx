import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, NodeViewContent, ReactNodeViewRenderer } from "@tiptap/react";
import { Columns2, Columns3, X, GripVertical } from "lucide-react";

function ColumnNodeView({ node, updateAttributes, deleteNode, editor }: any) {
  const columnCount = node.attrs.columns || 2;
  const isEditable = editor?.isEditable;

  return (
    <NodeViewWrapper className="my-6">
      <div className="relative group">
        {isEditable && (
          <div className="absolute -top-8 left-0 right-0 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
            <div className="flex items-center gap-1 bg-[#1C1C1C] rounded-lg px-2 py-1">
              <GripVertical size={12} className="text-stone-400" />
              <button
                onClick={() => updateAttributes({ columns: 2 })}
                className={`p-1 rounded text-xs ${columnCount === 2 ? "bg-[#D4AF37] text-black" : "text-white hover:bg-white/10"}`}
                title="2 kolonner"
              >
                <Columns2 size={14} />
              </button>
              <button
                onClick={() => updateAttributes({ columns: 3 })}
                className={`p-1 rounded text-xs ${columnCount === 3 ? "bg-[#D4AF37] text-black" : "text-white hover:bg-white/10"}`}
                title="3 kolonner"
              >
                <Columns3 size={14} />
              </button>
            </div>
            <button
              onClick={deleteNode}
              className="p-1 bg-[#1C1C1C] text-white rounded-lg hover:bg-red-600"
            >
              <X size={14} />
            </button>
          </div>
        )}
        <NodeViewContent
          className={`column-layout column-layout-${columnCount} ${isEditable ? "border border-dashed border-stone-300 rounded-xl p-4" : ""}`}
          as="div"
        />
      </div>
    </NodeViewWrapper>
  );
}

function ColumnItemNodeView({ editor }: any) {
  const isEditable = editor?.isEditable;
  return (
    <NodeViewWrapper className={`column-item ${isEditable ? "border border-dashed border-stone-200 rounded-lg p-3 min-h-[80px]" : ""}`}>
      <NodeViewContent className="column-item-content" />
    </NodeViewWrapper>
  );
}

export const ColumnLayoutExtension = Node.create({
  name: "columnLayout",
  group: "block",
  content: "columnItem+",
  draggable: true,

  addAttributes() {
    return {
      columns: { default: 2 },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-widget="columns"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes({
        "data-widget": "columns",
        "data-columns": HTMLAttributes.columns,
        class: `column-layout column-layout-${HTMLAttributes.columns}`,
      }),
      0,
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ColumnNodeView);
  },
});

export const ColumnItemExtension = Node.create({
  name: "columnItem",
  group: "",
  content: "block+",

  parseHTML() {
    return [{ tag: 'div[data-type="column-item"]' }];
  },

  renderHTML() {
    return ["div", mergeAttributes({ "data-type": "column-item", class: "column-item" }), 0];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ColumnItemNodeView);
  },
});

export function createColumnsContent(count: number) {
  const items = Array.from({ length: count }, () => ({
    type: "columnItem",
    content: [{ type: "paragraph", content: [{ type: "text", text: " " }] }],
  }));
  return {
    type: "columnLayout",
    attrs: { columns: count },
    content: items,
  };
}

export function renderColumnsHTML(attrs: any, content: string): string {
  const cols = attrs.columns || 2;
  return `<div data-widget="columns" data-columns="${cols}" class="column-layout column-layout-${cols}">${content}</div>`;
}
