import { Extension } from "@tiptap/core";
import { ReactRenderer } from "@tiptap/react";
import Suggestion from "@tiptap/suggestion";
import tippy, { Instance, Props } from "tippy.js";
import { 
  MessageSquare, 
  ListCollapse, 
  Megaphone, 
  List, 
  Link2,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Quote,
  Code,
  Minus,
  Pilcrow,
  ListOrdered,
  Image,
  Play,
  Columns2,
  Columns3,
  Table2,
  LayoutGrid,
  Sparkles,
  GalleryVertical,
  UserCheck,
  ThumbsUp,
  CheckSquare,
  BarChart3,
} from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useState, useRef } from "react";
import { createColumnsContent } from "./ColumnsWidget";

export interface SlashCommand {
  title: string;
  description: string;
  icon: React.ReactNode;
  command: (editor: any) => void;
  category: "text" | "lists" | "media" | "layout" | "widgets" | "table";
}

export const slashCommands: SlashCommand[] = [
  {
    title: "Avsnitt",
    description: "Vanlig brødtekst",
    icon: <Pilcrow size={18} />,
    category: "text",
    command: (editor) => { editor.chain().focus().setParagraph().run(); },
  },
  {
    title: "Overskrift 1",
    description: "Stor overskrift",
    icon: <Heading1 size={18} />,
    category: "text",
    command: (editor) => { editor.chain().focus().toggleHeading({ level: 1 }).run(); },
  },
  {
    title: "Overskrift 2",
    description: "Mellom overskrift",
    icon: <Heading2 size={18} />,
    category: "text",
    command: (editor) => { editor.chain().focus().toggleHeading({ level: 2 }).run(); },
  },
  {
    title: "Overskrift 3",
    description: "Liten overskrift",
    icon: <Heading3 size={18} />,
    category: "text",
    command: (editor) => { editor.chain().focus().toggleHeading({ level: 3 }).run(); },
  },
  {
    title: "Overskrift 4",
    description: "Minste overskrift",
    icon: <Heading4 size={18} />,
    category: "text",
    command: (editor) => { editor.chain().focus().toggleHeading({ level: 4 }).run(); },
  },
  {
    title: "Sitat",
    description: "Blokksitat med vertikal linje",
    icon: <Quote size={18} />,
    category: "text",
    command: (editor) => { editor.chain().focus().toggleBlockquote().run(); },
  },
  {
    title: "Kodeblokk",
    description: "Formattert kode",
    icon: <Code size={18} />,
    category: "text",
    command: (editor) => { editor.chain().focus().toggleCodeBlock().run(); },
  },
  {
    title: "Punktliste",
    description: "Uordnet liste med kulepunkter",
    icon: <List size={18} />,
    category: "lists",
    command: (editor) => { editor.chain().focus().toggleBulletList().run(); },
  },
  {
    title: "Nummerert liste",
    description: "Ordnet liste med tall",
    icon: <ListOrdered size={18} />,
    category: "lists",
    command: (editor) => { editor.chain().focus().toggleOrderedList().run(); },
  },
  {
    title: "Bilde",
    description: "Sett inn bilde fra URL",
    icon: <Image size={18} />,
    category: "media",
    command: (editor) => {
      const url = window.prompt("Bilde-URL:");
      if (url) {
        editor.chain().focus().setImage({ src: url }).run();
      }
    },
  },
  {
    title: "Video (YouTube/Vimeo)",
    description: "Sett inn videoavspiller",
    icon: <Play size={18} />,
    category: "media",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "embedWidget",
        attrs: { src: null, provider: null, originalUrl: null },
      }).run();
    },
  },
  {
    title: "Bildeseksjon",
    description: "Bildegalleri med drag & drop",
    icon: <GalleryVertical size={18} />,
    category: "media",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "imageGalleryWidget",
        attrs: { images: [], layout: "grid-3", galleryTitle: "" },
      }).run();
    },
  },
  {
    title: "Skillelinje",
    description: "Horisontal linje mellom seksjoner",
    icon: <Minus size={18} />,
    category: "layout",
    command: (editor) => { editor.chain().focus().setHorizontalRule().run(); },
  },
  {
    title: "2 kolonner",
    description: "Todelt layout side om side",
    icon: <Columns2 size={18} />,
    category: "layout",
    command: (editor) => {
      editor.chain().focus().insertContent(createColumnsContent(2)).run();
    },
  },
  {
    title: "3 kolonner",
    description: "Tredelt layout side om side",
    icon: <Columns3 size={18} />,
    category: "layout",
    command: (editor) => {
      editor.chain().focus().insertContent(createColumnsContent(3)).run();
    },
  },
  {
    title: "Tabell",
    description: "Sett inn tabell med rader og kolonner",
    icon: <Table2 size={18} />,
    category: "table",
    command: (editor) => {
      editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
    },
  },
  {
    title: "Callout",
    description: "Info-boks med ikon og innhold",
    icon: <MessageSquare size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "callout",
        attrs: { type: "info", title: "", content: "" },
      }).run();
    },
  },
  {
    title: "Accordion (FAQ)",
    description: "Sammenleggbare seksjoner",
    icon: <ListCollapse size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "accordionWidget",
        attrs: { items: [{ title: "", content: "" }] },
      }).run();
    },
  },
  {
    title: "CTA-blokk",
    description: "Call-to-action med knapp",
    icon: <Megaphone size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "ctaWidget",
        attrs: { title: "", description: "", buttonText: "Les mer", buttonUrl: "", style: "primary" },
      }).run();
    },
  },
  {
    title: "Innholdsfortegnelse",
    description: "Automatisk generert TOC",
    icon: <LayoutGrid size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "tocWidget",
        attrs: { title: "Innholdsfortegnelse" },
      }).run();
    },
  },
  {
    title: "Relatert innhold",
    description: "Lenker til andre artikler",
    icon: <Link2 size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "relatedContentWidget",
        attrs: { title: "Relatert innhold", items: [] },
      }).run();
    },
  },
  {
    title: "Kundevurdering",
    description: "Stilisert kundesitat med navn og rolle",
    icon: <UserCheck size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "testimonialWidget",
        attrs: { quote: "", name: "", role: "", imageUrl: "", style: "light" },
      }).run();
    },
  },
  {
    title: "Fordeler / Ulemper",
    description: "To-kolonne liste med pros og cons",
    icon: <ThumbsUp size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "prosConsWidget",
        attrs: { prosTitle: "Fordeler", consTitle: "Ulemper", pros: [""], cons: [""] },
      }).run();
    },
  },
  {
    title: "Sjekkliste",
    description: "Interaktiv avkrysningsliste",
    icon: <CheckSquare size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "checklistWidget",
        attrs: { title: "", items: [{ text: "", checked: false }] },
      }).run();
    },
  },
  {
    title: "Statistikk",
    description: "Fremhevede nøkkeltall side om side",
    icon: <BarChart3 size={18} />,
    category: "widgets",
    command: (editor) => {
      editor.chain().focus().insertContent({
        type: "statsWidget",
        attrs: { items: [{ value: "", label: "" }, { value: "", label: "" }], style: "light" },
      }).run();
    },
  },
];

interface CommandListProps {
  items: SlashCommand[];
  command: (item: SlashCommand) => void;
}

interface CommandListRef {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
}

const categoryLabels: Record<string, string> = {
  text: "Tekst",
  lists: "Lister",
  media: "Media",
  layout: "Layout",
  table: "Tabell",
  widgets: "Widgets",
};

const categoryOrder = ["text", "lists", "media", "layout", "table", "widgets"];

const CommandList = forwardRef<CommandListRef, CommandListProps>(({ items, command }, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);

  const selectItem = (index: number) => {
    const item = items[index];
    if (item) {
      command(item);
    }
  };

  useEffect(() => {
    setSelectedIndex(0);
  }, [items]);

  useEffect(() => {
    const selectedEl = scrollRef.current?.querySelector(`[data-index="${selectedIndex}"]`);
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex]);

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (event.key === "ArrowUp") {
        setSelectedIndex((selectedIndex + items.length - 1) % items.length);
        return true;
      }
      if (event.key === "ArrowDown") {
        setSelectedIndex((selectedIndex + 1) % items.length);
        return true;
      }
      if (event.key === "Enter") {
        selectItem(selectedIndex);
        return true;
      }
      return false;
    },
  }));

  const groupedItems: Record<string, SlashCommand[]> = {};
  items.forEach((item) => {
    if (!groupedItems[item.category]) {
      groupedItems[item.category] = [];
    }
    groupedItems[item.category].push(item);
  });

  const sortedCategories = categoryOrder.filter((cat) => groupedItems[cat]);

  if (items.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-xl shadow-2xl p-4 min-w-[200px]">
        <p className="text-sm text-stone-400">Ingen kommandoer funnet</p>
      </div>
    );
  }

  let globalIndex = -1;

  return (
    <div 
      ref={scrollRef}
      className="bg-white border border-stone-200 rounded-xl shadow-2xl overflow-hidden min-w-[300px] max-h-[380px] overflow-y-auto"
      data-testid="slash-command-menu"
    >
      {sortedCategories.map((category) => (
        <div key={category}>
          <div className="px-3 py-1.5 text-[10px] font-semibold text-stone-400 uppercase tracking-wider bg-stone-50/80 sticky top-0 backdrop-blur-sm border-b border-stone-100">
            {categoryLabels[category] || category}
          </div>
          {groupedItems[category].map((item) => {
            globalIndex++;
            const currentIndex = globalIndex;
            return (
              <button
                key={item.title}
                data-index={currentIndex}
                onClick={() => selectItem(currentIndex)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                  currentIndex === selectedIndex ? "bg-[#D4AF37]/10" : "hover:bg-stone-50"
                }`}
                data-testid={`slash-command-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <span className={`flex items-center justify-center w-8 h-8 rounded-lg ${
                  currentIndex === selectedIndex 
                    ? "bg-[#D4AF37]/20 text-[#D4AF37]" 
                    : "bg-stone-100 text-stone-500"
                }`}>
                  {item.icon}
                </span>
                <div className="flex-1 min-w-0">
                  <p className={`font-medium text-sm ${currentIndex === selectedIndex ? "text-[#D4AF37]" : "text-stone-700"}`}>
                    {item.title}
                  </p>
                  <p className="text-xs text-stone-400 truncate">{item.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
});

CommandList.displayName = "CommandList";

export const SlashCommandExtension = Extension.create({
  name: "slashCommand",

  addOptions() {
    return {
      suggestion: {
        char: "/",
        command: ({ editor, range, props }: { editor: any; range: any; props: SlashCommand }) => {
          editor.chain().focus().deleteRange(range).run();
          props.command(editor);
        },
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
        items: ({ query }: { query: string }) => {
          const q = query.toLowerCase();
          return slashCommands.filter((item) =>
            item.title.toLowerCase().includes(q) ||
            item.description.toLowerCase().includes(q) ||
            item.category.toLowerCase().includes(q)
          );
        },
        render: () => {
          let component: ReactRenderer<CommandListRef, CommandListProps>;
          let popup: Instance<Props>[];

          return {
            onStart: (props: any) => {
              component = new ReactRenderer(CommandList, {
                props,
                editor: props.editor,
              });

              if (!props.clientRect) {
                return;
              }

              popup = tippy("body", {
                getReferenceClientRect: props.clientRect,
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: "manual",
                placement: "bottom-start",
              });
            },

            onUpdate(props: any) {
              component.updateProps(props);

              if (!props.clientRect) {
                return;
              }

              popup[0].setProps({
                getReferenceClientRect: props.clientRect,
              });
            },

            onKeyDown(props: any) {
              if (props.event.key === "Escape") {
                popup[0].hide();
                return true;
              }

              return component.ref?.onKeyDown(props) ?? false;
            },

            onExit() {
              popup[0].destroy();
              component.destroy();
            },
          };
        },
      }),
    ];
  },
});
