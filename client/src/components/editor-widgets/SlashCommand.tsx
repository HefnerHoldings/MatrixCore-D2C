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
  Image,
  Heading1,
  Heading2,
  Quote,
  Code,
  Minus,
  AlertCircle
} from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useState } from "react";

export interface SlashCommand {
  title: string;
  description: string;
  icon: React.ReactNode;
  command: (editor: any) => void;
  category: "widgets" | "format" | "insert";
}

export const slashCommands: SlashCommand[] = [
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
    title: "Accordion",
    description: "Sammenleggbare seksjoner (FAQ)",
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
    icon: <List size={18} />,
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
    title: "Overskrift 1",
    description: "Stor overskrift",
    icon: <Heading1 size={18} />,
    category: "format",
    command: (editor) => {
      editor.chain().focus().toggleHeading({ level: 1 }).run();
    },
  },
  {
    title: "Overskrift 2",
    description: "Mellom overskrift",
    icon: <Heading2 size={18} />,
    category: "format",
    command: (editor) => {
      editor.chain().focus().toggleHeading({ level: 2 }).run();
    },
  },
  {
    title: "Sitat",
    description: "Blokksitat",
    icon: <Quote size={18} />,
    category: "format",
    command: (editor) => {
      editor.chain().focus().toggleBlockquote().run();
    },
  },
  {
    title: "Kodeblokk",
    description: "Formattert kode",
    icon: <Code size={18} />,
    category: "format",
    command: (editor) => {
      editor.chain().focus().toggleCodeBlock().run();
    },
  },
  {
    title: "Skillelinje",
    description: "Horisontal linje",
    icon: <Minus size={18} />,
    category: "insert",
    command: (editor) => {
      editor.chain().focus().setHorizontalRule().run();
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

const CommandList = forwardRef<CommandListRef, CommandListProps>(({ items, command }, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  const selectItem = (index: number) => {
    const item = items[index];
    if (item) {
      command(item);
    }
  };

  useEffect(() => {
    setSelectedIndex(0);
  }, [items]);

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

  const groupedItems = items.reduce((acc, item) => {
    if (!acc[item.category]) {
      acc[item.category] = [];
    }
    acc[item.category].push(item);
    return acc;
  }, {} as Record<string, SlashCommand[]>);

  const categoryLabels = {
    widgets: "Widgets",
    format: "Formatering",
    insert: "Sett inn",
  };

  if (items.length === 0) {
    return (
      <div className="bg-white border border-stone-200 rounded-lg shadow-lg p-3 min-w-[200px]">
        <p className="text-sm text-stone-400">Ingen kommandoer funnet</p>
      </div>
    );
  }

  let globalIndex = -1;

  return (
    <div 
      className="bg-white border border-stone-200 rounded-lg shadow-lg overflow-hidden min-w-[280px] max-h-[400px] overflow-y-auto"
      data-testid="slash-command-menu"
    >
      {Object.entries(groupedItems).map(([category, categoryItems]) => (
        <div key={category}>
          <div className="px-3 py-1.5 text-xs font-semibold text-stone-400 uppercase tracking-wider bg-stone-50">
            {categoryLabels[category as keyof typeof categoryLabels]}
          </div>
          {categoryItems.map((item) => {
            globalIndex++;
            const currentIndex = globalIndex;
            return (
              <button
                key={item.title}
                onClick={() => selectItem(currentIndex)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-stone-100 ${
                  currentIndex === selectedIndex ? "bg-[#D4AF37]/10 text-[#D4AF37]" : ""
                }`}
                data-testid={`slash-command-${item.title.toLowerCase().replace(/\s+/g, "-")}`}
              >
                <span className={`${currentIndex === selectedIndex ? "text-[#D4AF37]" : "text-stone-400"}`}>
                  {item.icon}
                </span>
                <div>
                  <p className="font-medium text-sm">{item.title}</p>
                  <p className="text-xs text-stone-400">{item.description}</p>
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
          return slashCommands.filter((item) =>
            item.title.toLowerCase().includes(query.toLowerCase()) ||
            item.description.toLowerCase().includes(query.toLowerCase())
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
