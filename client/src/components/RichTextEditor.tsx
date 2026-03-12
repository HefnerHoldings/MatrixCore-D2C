import { useEditor, EditorContent } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import Highlight from "@tiptap/extension-highlight";
import TextAlign from "@tiptap/extension-text-align";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableHeader } from "@tiptap/extension-table-header";
import { TableCell } from "@tiptap/extension-table-cell";
import Dropcursor from "@tiptap/extension-dropcursor";
import Superscript from "@tiptap/extension-superscript";
import { ARTICLE_PROSE_CLASSES, ARTICLE_CONTENT_CSS } from "@/lib/article-styles";
import Subscript from "@tiptap/extension-subscript";
import { 
  Bold, 
  Italic, 
  Underline as UnderlineIcon,
  List, 
  ListOrdered, 
  Quote,
  Code,
  Link as LinkIcon,
  Image as ImageIcon,
  Undo,
  Redo,
  Minus,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Highlighter,
  ChevronDown,
  Type,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Pilcrow,
  TextQuote,
  MessageSquare,
  ListCollapse,
  Megaphone,
  Wand2,
  Superscript as SuperscriptIcon,
  Subscript as SubscriptIcon,
  Table2,
  Play,
  Columns2,
  RowsIcon,
  Trash2,
  Plus,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  UserCheck,
  ThumbsUp,
  CheckSquare,
  BarChart3,
} from "lucide-react";
import { useState, useRef, useEffect, useCallback, forwardRef, useImperativeHandle } from "react";
import type { Editor } from "@tiptap/react";
import { 
  CalloutExtension, 
  AccordionExtension, 
  CTAExtension, 
  TOCExtension, 
  RelatedContentExtension,
  SlashCommandExtension,
  EmbedExtension,
  ColumnLayoutExtension,
  ColumnItemExtension,
  ContextualImageExtension,
  ImageGalleryExtension,
  TestimonialExtension,
  ProsConsExtension,
  ChecklistExtension,
  StatsExtension,
} from "./editor-widgets";

export interface RichTextEditorHandle {
  getEditor: () => Editor | null;
}

interface RichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  onImageRequest?: () => void;
  inline?: boolean;
  articleId?: string;
}

const TEXT_STYLES = [
  { label: "Brødtekst", value: "paragraph", icon: Pilcrow },
  { label: "Overskrift 1", value: "h1", icon: Heading1 },
  { label: "Overskrift 2", value: "h2", icon: Heading2 },
  { label: "Overskrift 3", value: "h3", icon: Heading3 },
  { label: "Overskrift 4", value: "h4", icon: Heading4 },
  { label: "Sitat", value: "blockquote", icon: TextQuote },
  { label: "Kode", value: "codeBlock", icon: Code },
];

function BlockHandleControls({ editor }: { editor: Editor }) {
  const [position, setPosition] = useState<{ top: number; show: boolean }>({ top: 0, show: false });
  const [showInsertMenu, setShowInsertMenu] = useState(false);
  const [hoveredBlockPos, setHoveredBlockPos] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const editorElement = editor.view.dom;
    const handleMouseMove = (e: MouseEvent) => {
      if (dragging) return;
      const editorRect = editorElement.getBoundingClientRect();
      const parentRect = editorElement.parentElement?.getBoundingClientRect();
      if (!parentRect) return;

      const pos = editor.view.posAtCoords({ left: editorRect.left + 10, top: e.clientY });
      if (!pos) {
        setPosition(p => ({ ...p, show: false }));
        return;
      }

      const resolvedPos = editor.view.state.doc.resolve(pos.pos);
      const blockNode = resolvedPos.node(1) || resolvedPos.parent;
      const blockStart = resolvedPos.start(1) || resolvedPos.start(0);

      if (blockNode) {
        const dom = editor.view.nodeDOM(blockStart - 1);
        if (dom && dom instanceof HTMLElement) {
          const domRect = dom.getBoundingClientRect();
          const top = domRect.top - parentRect.top;
          setPosition({ top, show: true });
          setHoveredBlockPos(blockStart - 1);
        }
      }
    };

    const handleMouseLeave = () => {
      if (!showInsertMenu) {
        setPosition(p => ({ ...p, show: false }));
      }
    };

    editorElement.addEventListener("mousemove", handleMouseMove);
    editorElement.addEventListener("mouseleave", handleMouseLeave);
    return () => {
      editorElement.removeEventListener("mousemove", handleMouseMove);
      editorElement.removeEventListener("mouseleave", handleMouseLeave);
    };
  }, [editor, dragging, showInsertMenu]);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowInsertMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const handleDragStart = (e: React.DragEvent) => {
    if (hoveredBlockPos === null) return;
    setDragging(true);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", String(hoveredBlockPos));
    const resolvedPos = editor.view.state.doc.resolve(hoveredBlockPos + 1);
    const blockNode = resolvedPos.node(1) || resolvedPos.parent;
    if (blockNode) {
      const dom = editor.view.nodeDOM(hoveredBlockPos);
      if (dom instanceof HTMLElement) {
        dom.style.opacity = "0.4";
      }
    }
  };

  const handleDragEnd = () => {
    setDragging(false);
    editor.view.dom.querySelectorAll("[style*='opacity']").forEach((el) => {
      (el as HTMLElement).style.opacity = "";
    });
  };

  const INSERT_ITEMS = [
    { icon: Heading2, label: "Overskrift", action: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { icon: ImageIcon, label: "Bilde", action: () => editor.chain().focus().insertContent({ type: "image", attrs: { src: "" } }).run() },
    { icon: Table2, label: "Tabell", action: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { icon: Minus, label: "Skillelinje", action: () => editor.chain().focus().setHorizontalRule().run() },
    { icon: MessageSquare, label: "Callout", action: () => editor.chain().focus().insertContent({ type: "callout", attrs: { type: "info", title: "", content: "" } }).run() },
    { icon: Megaphone, label: "CTA", action: () => editor.chain().focus().insertContent({ type: "ctaWidget", attrs: { title: "", description: "", buttonText: "Les mer", buttonUrl: "", style: "primary" } }).run() },
    { icon: ListCollapse, label: "Accordion", action: () => editor.chain().focus().insertContent({ type: "accordionWidget", attrs: { items: [{ title: "", content: "" }] } }).run() },
    { icon: ImageIcon, label: "Bildeseksjon", action: () => editor.chain().focus().insertContent({ type: "imageGalleryWidget", attrs: { images: [], layout: "grid-3", galleryTitle: "" } }).run() },
    { icon: UserCheck, label: "Kundevurdering", action: () => editor.chain().focus().insertContent({ type: "testimonialWidget", attrs: { quote: "", name: "", role: "", imageUrl: "", style: "light" } }).run() },
    { icon: ThumbsUp, label: "Fordeler/Ulemper", action: () => editor.chain().focus().insertContent({ type: "prosConsWidget", attrs: { prosTitle: "Fordeler", consTitle: "Ulemper", pros: [""], cons: [""] } }).run() },
    { icon: CheckSquare, label: "Sjekkliste", action: () => editor.chain().focus().insertContent({ type: "checklistWidget", attrs: { title: "", items: [{ text: "", checked: false }] } }).run() },
    { icon: BarChart3, label: "Statistikk", action: () => editor.chain().focus().insertContent({ type: "statsWidget", attrs: { items: [{ value: "", label: "" }, { value: "", label: "" }], style: "light" } }).run() },
  ];

  return (
    <div ref={containerRef} className="absolute left-0 top-0 w-8 h-full pointer-events-none z-10">
      <div
        className={`absolute -left-1 flex items-center gap-0 transition-all duration-150 pointer-events-auto ${
          position.show ? "opacity-100" : "opacity-0"
        }`}
        style={{ top: position.top + 2 }}
      >
        <button
          onClick={() => setShowInsertMenu(!showInsertMenu)}
          className="w-5 h-5 flex items-center justify-center rounded hover:bg-stone-100 text-stone-300 hover:text-stone-500 transition-colors"
          title="Sett inn blokk"
          data-testid="button-block-insert-plus"
        >
          <Plus size={14} />
        </button>
        <div
          draggable
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          className="w-5 h-5 flex items-center justify-center rounded hover:bg-stone-100 text-stone-300 hover:text-stone-500 transition-colors cursor-grab active:cursor-grabbing"
          title="Dra for å flytte"
          data-testid="button-block-drag-handle"
        >
          <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
            <circle cx="2.5" cy="2" r="1.2" /><circle cx="7.5" cy="2" r="1.2" />
            <circle cx="2.5" cy="7" r="1.2" /><circle cx="7.5" cy="7" r="1.2" />
            <circle cx="2.5" cy="12" r="1.2" /><circle cx="7.5" cy="12" r="1.2" />
          </svg>
        </div>
      </div>

      {showInsertMenu && (
        <div
          ref={menuRef}
          className="absolute left-0 bg-white rounded-xl shadow-xl border border-stone-200 py-1.5 w-44 pointer-events-auto z-50"
          style={{ top: position.top + 28 }}
        >
          <p className="px-3 py-1 text-[10px] font-semibold text-stone-400 uppercase tracking-wider">Sett inn</p>
          {INSERT_ITEMS.map((item, i) => {
            const Icon = item.icon;
            return (
              <button
                key={i}
                onClick={() => {
                  item.action();
                  setShowInsertMenu(false);
                }}
                className="w-full flex items-center gap-2.5 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-50 hover:text-stone-900 transition-colors"
                data-testid={`button-insert-${item.label.toLowerCase()}`}
              >
                <Icon size={14} className="text-stone-400" />
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(function RichTextEditor({ 
  content, 
  onChange, 
  placeholder = "Begynn å skrive...",
  onImageRequest,
  inline = false,
  articleId,
}: RichTextEditorProps, ref) {
  const [linkUrl, setLinkUrl] = useState("");
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [showStyleDropdown, setShowStyleDropdown] = useState(false);
  const styleDropdownRef = useRef<HTMLDivElement>(null);
  const linkInputRef = useRef<HTMLDivElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3, 4],
        },
        dropcursor: false,
      }),
      Image.configure({
        HTMLAttributes: {
          class: "w-full h-auto my-6",
        },
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: "text-[#B8965A] no-underline hover:underline font-normal",
        },
      }),
      Placeholder.configure({
        placeholder,
      }),
      Underline,
      Highlight.configure({
        HTMLAttributes: {
          class: "bg-yellow-200/60 rounded px-0.5",
        },
      }),
      TextAlign.configure({
        types: ["heading", "paragraph"],
      }),
      Table.configure({
        resizable: true,
        HTMLAttributes: {
          class: "editor-table",
        },
      }),
      TableRow,
      TableHeader,
      TableCell,
      Dropcursor.configure({
        color: "#D4AF37",
        width: 3,
        class: "dropcursor",
      }),
      Superscript,
      Subscript,
      CalloutExtension,
      AccordionExtension,
      CTAExtension,
      TOCExtension,
      RelatedContentExtension,
      SlashCommandExtension,
      EmbedExtension,
      ColumnLayoutExtension,
      ColumnItemExtension,
      ContextualImageExtension.configure({
        articleId: articleId || "",
      }),
      ImageGalleryExtension,
      TestimonialExtension,
      ProsConsExtension,
      ChecklistExtension,
      StatsExtension,
    ],
    content,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  useImperativeHandle(ref, () => ({
    getEditor: () => editor,
  }), [editor]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (styleDropdownRef.current && !styleDropdownRef.current.contains(e.target as Node)) {
        setShowStyleDropdown(false);
      }
      if (linkInputRef.current && !linkInputRef.current.contains(e.target as Node)) {
        setShowLinkInput(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const addLink = useCallback(() => {
    if (linkUrl && editor) {
      editor.chain().focus().extendMarkRange("link").setLink({ href: linkUrl }).run();
      setLinkUrl("");
      setShowLinkInput(false);
    }
  }, [linkUrl, editor]);

  const getCurrentStyle = useCallback(() => {
    if (!editor) return "paragraph";
    if (editor.isActive("heading", { level: 1 })) return "h1";
    if (editor.isActive("heading", { level: 2 })) return "h2";
    if (editor.isActive("heading", { level: 3 })) return "h3";
    if (editor.isActive("heading", { level: 4 })) return "h4";
    if (editor.isActive("blockquote")) return "blockquote";
    if (editor.isActive("codeBlock")) return "codeBlock";
    return "paragraph";
  }, [editor]);

  const applyStyle = useCallback((style: string) => {
    if (!editor) return;
    switch (style) {
      case "paragraph":
        editor.chain().focus().setParagraph().run();
        break;
      case "h1":
        editor.chain().focus().toggleHeading({ level: 1 }).run();
        break;
      case "h2":
        editor.chain().focus().toggleHeading({ level: 2 }).run();
        break;
      case "h3":
        editor.chain().focus().toggleHeading({ level: 3 }).run();
        break;
      case "h4":
        editor.chain().focus().toggleHeading({ level: 4 }).run();
        break;
      case "blockquote":
        editor.chain().focus().toggleBlockquote().run();
        break;
      case "codeBlock":
        editor.chain().focus().toggleCodeBlock().run();
        break;
    }
    setShowStyleDropdown(false);
  }, [editor]);

  if (!editor) {
    return null;
  }

  const currentStyleLabel = TEXT_STYLES.find(s => s.value === getCurrentStyle())?.label || "Brødtekst";

  const isInTable = editor.isActive("table");

  const BubbleToolbar = () => (
    <BubbleMenu 
      editor={editor} 
      className="flex items-center gap-0.5 bg-[#1C1C1C] rounded-xl shadow-2xl border border-stone-700/50 p-1 backdrop-blur-sm"
      tippyOptions={{ maxWidth: 500 }}
    >
      <div className="relative" ref={styleDropdownRef}>
        <button
          type="button"
          onClick={() => setShowStyleDropdown(!showStyleDropdown)}
          className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-sm text-white hover:bg-white/10 transition-colors min-w-[100px]"
          data-testid="button-style-selector"
        >
          <Type size={14} />
          <span className="text-xs font-medium">{currentStyleLabel}</span>
          <ChevronDown size={12} />
        </button>
        {showStyleDropdown && (
          <div className="absolute top-full left-0 mt-1 bg-[#1C1C1C] border border-stone-700 rounded-xl shadow-2xl py-1 min-w-[160px] z-50">
            {TEXT_STYLES.map((style) => {
              const Icon = style.icon;
              const isActive = getCurrentStyle() === style.value;
              return (
                <button
                  key={style.value}
                  type="button"
                  onClick={() => applyStyle(style.value)}
                  className={`flex items-center gap-2 w-full px-3 py-2 text-sm text-left transition-colors ${
                    isActive ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "text-white hover:bg-white/10"
                  }`}
                  data-testid={`button-style-${style.value}`}
                >
                  <Icon size={14} />
                  <span>{style.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <Separator />

      <ToolBtn
        onClick={() => editor.chain().focus().toggleBold().run()}
        isActive={editor.isActive("bold")}
        title="Fet (Ctrl+B)"
      >
        <Bold size={14} />
      </ToolBtn>
      <ToolBtn
        onClick={() => editor.chain().focus().toggleItalic().run()}
        isActive={editor.isActive("italic")}
        title="Kursiv (Ctrl+I)"
      >
        <Italic size={14} />
      </ToolBtn>
      <ToolBtn
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        isActive={editor.isActive("underline")}
        title="Understrek (Ctrl+U)"
      >
        <UnderlineIcon size={14} />
      </ToolBtn>
      <ToolBtn
        onClick={() => editor.chain().focus().toggleHighlight().run()}
        isActive={editor.isActive("highlight")}
        title="Uthev"
      >
        <Highlighter size={14} />
      </ToolBtn>
      <ToolBtn
        onClick={() => editor.chain().focus().toggleSuperscript().run()}
        isActive={editor.isActive("superscript")}
        title="Hevet skrift"
      >
        <SuperscriptIcon size={14} />
      </ToolBtn>
      <ToolBtn
        onClick={() => editor.chain().focus().toggleSubscript().run()}
        isActive={editor.isActive("subscript")}
        title="Senket skrift"
      >
        <SubscriptIcon size={14} />
      </ToolBtn>

      <Separator />

      <div className="relative" ref={linkInputRef}>
        <ToolBtn
          onClick={() => {
            if (editor.isActive("link")) {
              editor.chain().focus().unsetLink().run();
            } else {
              setShowLinkInput(!showLinkInput);
            }
          }}
          isActive={editor.isActive("link")}
          title="Lenke (Ctrl+K)"
        >
          <LinkIcon size={14} />
        </ToolBtn>
        {showLinkInput && (
          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 p-2 bg-[#1C1C1C] border border-stone-700 rounded-xl shadow-2xl z-50 flex gap-2">
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://..."
              className="px-3 py-1.5 text-sm bg-stone-800 text-white border border-stone-600 rounded-lg w-52 outline-none focus:border-[#D4AF37] transition-colors"
              onKeyDown={(e) => e.key === "Enter" && addLink()}
              autoFocus
            />
            <button 
              onClick={addLink}
              className="px-3 py-1.5 text-xs bg-[#D4AF37] text-black rounded-lg font-medium hover:bg-[#C4A030] transition-colors"
            >
              OK
            </button>
          </div>
        )}
      </div>

      <Separator />

      <ToolBtn
        onClick={() => editor.chain().focus().setTextAlign("left").run()}
        isActive={editor.isActive({ textAlign: "left" })}
        title="Venstrejuster"
      >
        <AlignLeft size={14} />
      </ToolBtn>
      <ToolBtn
        onClick={() => editor.chain().focus().setTextAlign("center").run()}
        isActive={editor.isActive({ textAlign: "center" })}
        title="Sentrer"
      >
        <AlignCenter size={14} />
      </ToolBtn>
      <ToolBtn
        onClick={() => editor.chain().focus().setTextAlign("right").run()}
        isActive={editor.isActive({ textAlign: "right" })}
        title="Høyrejuster"
      >
        <AlignRight size={14} />
      </ToolBtn>
    </BubbleMenu>
  );

  const TableToolbar = () => {
    if (!isInTable) return null;
    return (
      <div className="flex items-center gap-1 px-3 py-1.5 bg-stone-50 border-b border-stone-200 text-xs">
        <span className="text-stone-500 font-medium mr-2">Tabell:</span>
        <button onClick={() => editor.chain().focus().addColumnBefore().run()} className="px-2 py-1 hover:bg-stone-200 rounded transition-colors text-stone-600" title="Kolonne foran" data-testid="table-add-col-before">
          <ArrowLeft size={12} className="inline mr-1" />Kol
        </button>
        <button onClick={() => editor.chain().focus().addColumnAfter().run()} className="px-2 py-1 hover:bg-stone-200 rounded transition-colors text-stone-600" title="Kolonne etter" data-testid="table-add-col-after">
          Kol<ArrowRight size={12} className="inline ml-1" />
        </button>
        <button onClick={() => editor.chain().focus().addRowBefore().run()} className="px-2 py-1 hover:bg-stone-200 rounded transition-colors text-stone-600" title="Rad over" data-testid="table-add-row-before">
          <ArrowUp size={12} className="inline mr-1" />Rad
        </button>
        <button onClick={() => editor.chain().focus().addRowAfter().run()} className="px-2 py-1 hover:bg-stone-200 rounded transition-colors text-stone-600" title="Rad under" data-testid="table-add-row-after">
          Rad<ArrowDown size={12} className="inline ml-1" />
        </button>
        <div className="w-px h-4 bg-stone-300 mx-1" />
        <button onClick={() => editor.chain().focus().deleteColumn().run()} className="px-2 py-1 hover:bg-red-50 hover:text-red-600 rounded transition-colors text-stone-500" title="Slett kolonne" data-testid="table-delete-col">
          <Trash2 size={12} className="inline mr-1" />Kol
        </button>
        <button onClick={() => editor.chain().focus().deleteRow().run()} className="px-2 py-1 hover:bg-red-50 hover:text-red-600 rounded transition-colors text-stone-500" title="Slett rad" data-testid="table-delete-row">
          <Trash2 size={12} className="inline mr-1" />Rad
        </button>
        <button onClick={() => editor.chain().focus().deleteTable().run()} className="px-2 py-1 hover:bg-red-50 hover:text-red-600 rounded transition-colors text-stone-500" title="Slett tabell" data-testid="table-delete">
          <Trash2 size={12} className="inline mr-1" />Tabell
        </button>
        <button onClick={() => editor.chain().focus().toggleHeaderRow().run()} className="px-2 py-1 hover:bg-stone-200 rounded transition-colors text-stone-600" title="Topptekstrad" data-testid="table-toggle-header">
          <RowsIcon size={12} className="inline mr-1" />Header
        </button>
      </div>
    );
  };

  if (inline) {
    return (
      <>
        <BubbleToolbar />
        {isInTable && <TableToolbar />}
        <EditorContent 
          editor={editor} 
          className={`${ARTICLE_PROSE_CLASSES} focus:outline-none`}
          style={{ color: '#44403c' }}
        />
        <style>{editorCSS}</style>
        <style dangerouslySetInnerHTML={{ __html: ARTICLE_CONTENT_CSS }} />
      </>
    );
  }

  return (
    <div className="border border-stone-200 rounded-lg overflow-hidden" data-testid="rich-text-editor-container">
      <div className="flex flex-wrap items-center gap-1 p-2 border-b border-stone-200 bg-stone-50">
        <ToolBtn
          onClick={() => editor.chain().focus().toggleBold().run()}
          isActive={editor.isActive("bold")}
          title="Fet"
          light
        >
          <Bold size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().toggleItalic().run()}
          isActive={editor.isActive("italic")}
          title="Kursiv"
          light
        >
          <Italic size={16} />
        </ToolBtn>

        <div className="w-px h-6 bg-stone-200 mx-1" />

        <ToolBtn
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          isActive={editor.isActive("heading", { level: 1 })}
          title="Overskrift 1"
          light
        >
          <Heading1 size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          isActive={editor.isActive("heading", { level: 2 })}
          title="Overskrift 2"
          light
        >
          <Heading2 size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          isActive={editor.isActive("heading", { level: 3 })}
          title="Overskrift 3"
          light
        >
          <Heading3 size={16} />
        </ToolBtn>

        <div className="w-px h-6 bg-stone-200 mx-1" />

        <ToolBtn
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          isActive={editor.isActive("bulletList")}
          title="Punktliste"
          light
        >
          <List size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          isActive={editor.isActive("orderedList")}
          title="Nummerert liste"
          light
        >
          <ListOrdered size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          isActive={editor.isActive("blockquote")}
          title="Sitat"
          light
        >
          <Quote size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          isActive={editor.isActive("codeBlock")}
          title="Kodeblokk"
          light
        >
          <Code size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
          title="Horisontal linje"
          light
        >
          <Minus size={16} />
        </ToolBtn>

        <div className="w-px h-6 bg-stone-200 mx-1" />

        {onImageRequest && (
          <ToolBtn onClick={onImageRequest} title="Sett inn bilde" light>
            <ImageIcon size={16} />
          </ToolBtn>
        )}

        <ToolBtn
          onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          title="Sett inn tabell"
          light
        >
          <Table2 size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().insertContent({
            type: "callout",
            attrs: { type: "info", title: "", content: "" },
          }).run()}
          title="Callout-boks"
          light
        >
          <MessageSquare size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().insertContent({
            type: "accordionWidget",
            attrs: { items: [{ title: "", content: "" }] },
          }).run()}
          title="Accordion (FAQ)"
          light
        >
          <ListCollapse size={16} />
        </ToolBtn>

        <ToolBtn
          onClick={() => editor.chain().focus().insertContent({
            type: "ctaWidget",
            attrs: { title: "", description: "", buttonText: "Les mer", buttonUrl: "", style: "primary" },
          }).run()}
          title="CTA-blokk"
          light
        >
          <Megaphone size={16} />
        </ToolBtn>

        <div className="flex-1" />

        <ToolBtn onClick={() => editor.chain().focus().undo().run()} title="Angre" light>
          <Undo size={16} />
        </ToolBtn>
        <ToolBtn onClick={() => editor.chain().focus().redo().run()} title="Gjør om" light>
          <Redo size={16} />
        </ToolBtn>
      </div>

      <BubbleToolbar />
      {isInTable && <TableToolbar />}

      <div className="relative">
        <BlockHandleControls editor={editor} />
        <EditorContent 
          editor={editor} 
          className={`${ARTICLE_PROSE_CLASSES} p-4 pl-10 min-h-[300px] focus:outline-none`}
          style={{ color: '#44403c' }}
        />
      </div>

      <style>{editorCSS}</style>
    </div>
  );
});

function Separator() {
  return <div className="w-px h-5 bg-stone-600 mx-0.5" />;
}

function ToolBtn({ 
  onClick, 
  isActive = false, 
  children, 
  title,
  light = false,
}: { 
  onClick: () => void; 
  isActive?: boolean; 
  children: React.ReactNode;
  title: string;
  light?: boolean;
}) {
  if (light) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`p-2 rounded hover:bg-stone-100 transition-colors ${
          isActive ? "bg-stone-200 text-[#D4AF37]" : "text-stone-600"
        }`}
        title={title}
      >
        {children}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`p-1.5 rounded-lg transition-colors ${
        isActive ? "bg-white/20 text-[#D4AF37]" : "text-white/80 hover:text-white hover:bg-white/10"
      }`}
      title={title}
    >
      {children}
    </button>
  );
}

const editorCSS = `
  .ProseMirror {
    outline: none;
    min-height: 200px;
    color: #44403c;
  }
  .ProseMirror p {
    color: #44403c;
    font-size: 16.5px;
    line-height: 1.8;
  }
  .ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4 {
    color: #1C1C1C;
    font-family: 'Playfair Display', serif;
    font-weight: 400;
  }
  .ProseMirror h2 {
    font-size: 1.5rem;
    margin-top: 3rem;
    margin-bottom: 1rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid #f5f5f4;
  }
  .ProseMirror h3 {
    font-size: 1.25rem;
    margin-top: 2rem;
    margin-bottom: 0.75rem;
  }
  .ProseMirror blockquote {
    border-left-color: #B8965A;
    color: #57534e;
    font-style: normal;
    font-family: 'Playfair Display', serif;
    font-size: 1.25rem;
    padding-left: 1.5rem;
  }
  .ProseMirror strong {
    color: #1C1C1C;
    font-weight: 600;
  }
  .ProseMirror em {
    color: #57534e;
  }
  .ProseMirror li {
    color: #44403c;
    font-size: 16.5px;
  }
  .ProseMirror a {
    color: #B8965A;
    text-decoration: none;
  }
  .ProseMirror a:hover {
    text-decoration: underline;
  }
  .ProseMirror hr {
    border-color: #e7e5e4;
  }
  .ProseMirror ul {
    list-style-type: disc;
  }
  .ProseMirror ol {
    list-style-type: decimal;
  }
  .ProseMirror p.is-editor-empty:first-child::before {
    content: attr(data-placeholder);
    float: left;
    color: #adb5bd;
    pointer-events: none;
    height: 0;
  }
  .ProseMirror img {
    width: 100%;
    height: auto;
    margin: 2rem 0;
  }
  .ProseMirror:focus {
    outline: none;
  }

  /* Drag handle styling */
  .ProseMirror .drag-handle {
    position: absolute;
    left: -28px;
    top: 2px;
    width: 20px;
    height: 20px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: grab;
    color: #a8a29e;
    opacity: 0;
    transition: opacity 0.15s ease;
    border-radius: 4px;
  }
  .ProseMirror .drag-handle:hover {
    color: #78716c;
    background: #f5f5f4;
  }

  /* Drop cursor */
  .dropcursor {
    color: #D4AF37 !important;
  }

  /* Table styles */
  .ProseMirror .editor-table {
    border-collapse: collapse;
    width: 100%;
    margin: 1.5rem 0;
    border-radius: 8px;
    overflow: hidden;
  }
  .ProseMirror table {
    border-collapse: collapse;
    width: 100%;
    margin: 1.5rem 0;
  }
  .ProseMirror th,
  .ProseMirror td {
    border: 1px solid #e7e5e4;
    padding: 0.75rem 1rem;
    text-align: left;
    vertical-align: top;
    position: relative;
  }
  .ProseMirror th {
    background: #fafaf9;
    font-weight: 600;
    color: #1C1C1C;
    font-family: 'Playfair Display', serif;
    font-size: 0.875rem;
  }
  .ProseMirror td {
    color: #44403c;
    font-size: 0.875rem;
  }
  .ProseMirror tr:hover td {
    background: #fafaf9;
  }
  .ProseMirror .selectedCell {
    background: rgba(212, 175, 55, 0.1) !important;
    border-color: #D4AF37;
  }
  .ProseMirror .column-resize-handle {
    position: absolute;
    right: -2px;
    top: 0;
    bottom: 0;
    width: 4px;
    background-color: #D4AF37;
    pointer-events: none;
  }
  .ProseMirror.resize-cursor {
    cursor: col-resize;
  }

  /* Column layout */
  .ProseMirror .column-layout {
    display: grid;
    gap: 1.5rem;
    margin: 1.5rem 0;
  }
  .ProseMirror .column-layout-2 {
    grid-template-columns: 1fr 1fr;
  }
  .ProseMirror .column-layout-3 {
    grid-template-columns: 1fr 1fr 1fr;
  }
  .ProseMirror .column-item {
    min-height: 40px;
  }
  .ProseMirror .column-item-content {
    min-height: 40px;
  }

  /* Embed wrapper */
  .ProseMirror .embed-wrapper {
    margin: 1.5rem 0;
  }
  .ProseMirror .aspect-video {
    position: relative;
    padding-bottom: 56.25%;
    height: 0;
    overflow: hidden;
  }
  .ProseMirror .aspect-video iframe {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
  }
`;

export default RichTextEditor;
