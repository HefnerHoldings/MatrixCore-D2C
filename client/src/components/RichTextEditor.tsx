import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import { 
  Bold, 
  Italic, 
  List, 
  ListOrdered, 
  Heading1, 
  Heading2, 
  Heading3,
  Quote,
  Code,
  Link as LinkIcon,
  Image as ImageIcon,
  Undo,
  Redo,
  Minus,
  MessageSquare,
  ListCollapse,
  Megaphone
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { 
  CalloutExtension, 
  AccordionExtension, 
  CTAExtension, 
  TOCExtension, 
  RelatedContentExtension,
  SlashCommandExtension 
} from "./editor-widgets";

interface RichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  onImageRequest?: () => void;
}

export function RichTextEditor({ 
  content, 
  onChange, 
  placeholder = "Begynn å skrive...",
  onImageRequest 
}: RichTextEditorProps) {
  const [linkUrl, setLinkUrl] = useState("");
  const [showLinkInput, setShowLinkInput] = useState(false);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3],
        },
      }),
      Image.configure({
        HTMLAttributes: {
          class: "max-w-full h-auto rounded-lg",
        },
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: "text-[#D4AF37] hover:underline",
        },
      }),
      Placeholder.configure({
        placeholder,
      }),
      CalloutExtension,
      AccordionExtension,
      CTAExtension,
      TOCExtension,
      RelatedContentExtension,
      SlashCommandExtension,
    ],
    content,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  if (!editor) {
    return null;
  }

  const addLink = () => {
    if (linkUrl) {
      editor.chain().focus().extendMarkRange("link").setLink({ href: linkUrl }).run();
      setLinkUrl("");
      setShowLinkInput(false);
    }
  };

  const insertImage = (url: string) => {
    editor.chain().focus().setImage({ src: url }).run();
  };

  const ToolbarButton = ({ 
    onClick, 
    isActive = false, 
    children, 
    title 
  }: { 
    onClick: () => void; 
    isActive?: boolean; 
    children: React.ReactNode;
    title: string;
  }) => (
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

  return (
    <div className="border border-stone-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center gap-1 p-2 border-b border-stone-200 bg-stone-50">
        <ToolbarButton
          onClick={() => editor.chain().focus().toggleBold().run()}
          isActive={editor.isActive("bold")}
          title="Fet"
        >
          <Bold size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleItalic().run()}
          isActive={editor.isActive("italic")}
          title="Kursiv"
        >
          <Italic size={16} />
        </ToolbarButton>

        <div className="w-px h-6 bg-stone-200 mx-1" />

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
          isActive={editor.isActive("heading", { level: 1 })}
          title="Overskrift 1"
        >
          <Heading1 size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          isActive={editor.isActive("heading", { level: 2 })}
          title="Overskrift 2"
        >
          <Heading2 size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
          isActive={editor.isActive("heading", { level: 3 })}
          title="Overskrift 3"
        >
          <Heading3 size={16} />
        </ToolbarButton>

        <div className="w-px h-6 bg-stone-200 mx-1" />

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          isActive={editor.isActive("bulletList")}
          title="Punktliste"
        >
          <List size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          isActive={editor.isActive("orderedList")}
          title="Nummerert liste"
        >
          <ListOrdered size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleBlockquote().run()}
          isActive={editor.isActive("blockquote")}
          title="Sitat"
        >
          <Quote size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().toggleCodeBlock().run()}
          isActive={editor.isActive("codeBlock")}
          title="Kodeblokk"
        >
          <Code size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().setHorizontalRule().run()}
          title="Horisontal linje"
        >
          <Minus size={16} />
        </ToolbarButton>

        <div className="w-px h-6 bg-stone-200 mx-1" />

        <div className="relative">
          <ToolbarButton
            onClick={() => setShowLinkInput(!showLinkInput)}
            isActive={editor.isActive("link")}
            title="Lenke"
          >
            <LinkIcon size={16} />
          </ToolbarButton>
          {showLinkInput && (
            <div className="absolute top-full left-0 mt-1 p-2 bg-white border border-stone-200 rounded-lg shadow-lg z-10 flex gap-2">
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://..."
                className="px-2 py-1 text-sm border border-stone-200 rounded w-48"
                onKeyDown={(e) => e.key === "Enter" && addLink()}
              />
              <Button size="sm" onClick={addLink}>
                Legg til
              </Button>
            </div>
          )}
        </div>

        {onImageRequest && (
          <ToolbarButton
            onClick={onImageRequest}
            title="Sett inn bilde"
          >
            <ImageIcon size={16} />
          </ToolbarButton>
        )}

        <div className="w-px h-6 bg-stone-200 mx-1" />

        <ToolbarButton
          onClick={() => editor.chain().focus().insertContent({
            type: "callout",
            attrs: { type: "info", title: "", content: "" },
          }).run()}
          title="Callout-boks"
        >
          <MessageSquare size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().insertContent({
            type: "accordionWidget",
            attrs: { items: [{ title: "", content: "" }] },
          }).run()}
          title="Accordion (FAQ)"
        >
          <ListCollapse size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().insertContent({
            type: "ctaWidget",
            attrs: { title: "", description: "", buttonText: "Les mer", buttonUrl: "", style: "primary" },
          }).run()}
          title="CTA-blokk"
        >
          <Megaphone size={16} />
        </ToolbarButton>

        <div className="flex-1" />

        <ToolbarButton
          onClick={() => editor.chain().focus().undo().run()}
          title="Angre"
        >
          <Undo size={16} />
        </ToolbarButton>

        <ToolbarButton
          onClick={() => editor.chain().focus().redo().run()}
          title="Gjør om"
        >
          <Redo size={16} />
        </ToolbarButton>
      </div>

      <EditorContent 
        editor={editor} 
        className="prose prose-stone max-w-none p-4 min-h-[300px] focus:outline-none"
      />

      <style>{`
        .ProseMirror {
          min-height: 300px;
          outline: none;
        }
        .ProseMirror p.is-editor-empty:first-child::before {
          content: attr(data-placeholder);
          float: left;
          color: #adb5bd;
          pointer-events: none;
          height: 0;
        }
        .ProseMirror img {
          max-width: 100%;
          height: auto;
          border-radius: 8px;
          margin: 1rem 0;
        }
      `}</style>
    </div>
  );
}

export default RichTextEditor;
