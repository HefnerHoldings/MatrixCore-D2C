import { useMemo, type ReactNode } from "react";

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let remaining = text;
  let key = 0;

  while (remaining.length > 0) {
    const boldMatch = remaining.match(/\*\*(.+?)\*\*/);
    if (boldMatch && boldMatch.index !== undefined) {
      if (boldMatch.index > 0) {
        parts.push(remaining.slice(0, boldMatch.index));
      }
      parts.push(<strong key={key++} className="font-semibold text-stone-900">{boldMatch[1]}</strong>);
      remaining = remaining.slice(boldMatch.index + boldMatch[0].length);
    } else {
      parts.push(remaining);
      break;
    }
  }
  return parts;
}

export function AiMarkdown({ content, className }: { content: string; className?: string }) {
  const rendered = useMemo(() => {
    const lines = content.split("\n");
    const elements: ReactNode[] = [];
    let listItems: string[] = [];
    let key = 0;

    function flushList() {
      if (listItems.length > 0) {
        elements.push(
          <ul key={key++} className="space-y-1 ml-4 mb-3">
            {listItems.map((item, i) => (
              <li key={i} className="flex items-start gap-2 text-sm text-stone-700">
                <span className="text-stone-500 mt-0.5 shrink-0">•</span>
                <span>{renderInline(item)}</span>
              </li>
            ))}
          </ul>
        );
        listItems = [];
      }
    }

    for (const line of lines) {
      const trimmed = line.trim();

      if (!trimmed) {
        flushList();
        continue;
      }

      if (trimmed.startsWith("# ")) {
        flushList();
        elements.push(
          <h3 key={key++} className="text-base font-bold text-stone-900 mt-4 mb-2 first:mt-0">
            {renderInline(trimmed.slice(2))}
          </h3>
        );
      } else if (trimmed.startsWith("## ")) {
        flushList();
        elements.push(
          <h4 key={key++} className="text-sm font-bold text-stone-800 mt-3 mb-1.5 flex items-center gap-2">
            <span className="w-1 h-4 bg-amber-400 shrink-0" />
            {renderInline(trimmed.slice(3))}
          </h4>
        );
      } else if (trimmed.startsWith("### ")) {
        flushList();
        elements.push(
          <h5 key={key++} className="text-sm font-semibold text-stone-700 mt-2 mb-1">
            {renderInline(trimmed.slice(4))}
          </h5>
        );
      } else if (/^[-*]\s/.test(trimmed) || /^\d+\.\s/.test(trimmed)) {
        const itemText = trimmed.replace(/^[-*]\s+/, "").replace(/^\d+\.\s+/, "");
        listItems.push(itemText);
      } else {
        flushList();
        elements.push(
          <p key={key++} className="text-sm text-stone-700 mb-2 leading-relaxed">
            {renderInline(trimmed)}
          </p>
        );
      }
    }

    flushList();
    return elements;
  }, [content]);

  return <div className={className}>{rendered}</div>;
}
