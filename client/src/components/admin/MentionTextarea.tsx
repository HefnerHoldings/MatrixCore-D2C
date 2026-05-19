// Task #2427 — Textarea med @-autocomplete for kollega-nevnelser.
// Brukes i timeline-kommentarer (CustomerHub) for å unngå stille
// feil-staving av brukernavn i mentions. Matchen mot kandidatlisten
// gjøres på både username og displayName, men selve teksten vi setter
// inn er alltid `@username` siden server-parseren (customer-extras.ts)
// matcher på lower(users.username).

import * as React from "react";
import { Textarea } from "@/components/ui/textarea";
import { useMentionCandidates, type MentionCandidate } from "@/hooks/useAdminApi";
import { cn } from "@/lib/utils";

export interface MentionTextareaProps
  extends Omit<React.ComponentProps<"textarea">, "onChange" | "value"> {
  value: string;
  onChange: (value: string) => void;
  "data-testid"?: string;
}

interface TriggerState {
  start: number; // index of '@'
  query: string;
}

function detectTrigger(value: string, caret: number): TriggerState | null {
  if (caret <= 0) return null;
  // Søk bakover fra caret til vi finner '@' eller whitespace.
  for (let i = caret - 1; i >= 0 && caret - i <= 40; i--) {
    const ch = value[i];
    if (ch === "@") {
      // Krev whitespace eller start på linje før '@' for å unngå
      // false positives midt i e-postadresser.
      const prev = i > 0 ? value[i - 1] : "";
      if (i === 0 || /\s/.test(prev)) {
        const query = value.slice(i + 1, caret);
        // Avbryt hvis spørringen inneholder ulovlige tegn.
        if (/^[a-zA-Z0-9._-]*$/.test(query)) {
          return { start: i, query };
        }
      }
      return null;
    }
    if (/\s/.test(ch)) return null;
  }
  return null;
}

function filterCandidates(list: MentionCandidate[], query: string): MentionCandidate[] {
  const q = query.toLowerCase();
  if (!q) return list.slice(0, 8);
  return list
    .filter((u) => {
      if (u.username.toLowerCase().includes(q)) return true;
      if (u.displayName && u.displayName.toLowerCase().includes(q)) return true;
      return false;
    })
    .slice(0, 8);
}

export const MentionTextarea = React.forwardRef<HTMLTextAreaElement, MentionTextareaProps>(
  function MentionTextarea({ value, onChange, onKeyDown, onBlur, className, ...rest }, ref) {
    const innerRef = React.useRef<HTMLTextAreaElement | null>(null);
    const setRefs = (el: HTMLTextAreaElement | null) => {
      innerRef.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) (ref as React.MutableRefObject<HTMLTextAreaElement | null>).current = el;
    };

    const [trigger, setTrigger] = React.useState<TriggerState | null>(null);
    const [highlight, setHighlight] = React.useState(0);

    const { data } = useMentionCandidates(true);
    const candidates = data?.users ?? [];
    const filtered = React.useMemo(
      () => (trigger ? filterCandidates(candidates, trigger.query) : []),
      [trigger, candidates],
    );

    React.useEffect(() => {
      setHighlight(0);
    }, [trigger?.query]);

    const updateTrigger = (val: string, caret: number) => {
      setTrigger(detectTrigger(val, caret));
    };

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const next = e.target.value;
      onChange(next);
      const caret = e.target.selectionStart ?? next.length;
      updateTrigger(next, caret);
    };

    const insertMention = (cand: MentionCandidate) => {
      const el = innerRef.current;
      if (!el || !trigger) return;
      const before = value.slice(0, trigger.start);
      const after = value.slice((el.selectionStart ?? trigger.start + 1 + trigger.query.length));
      const insert = `@${cand.username} `;
      const next = `${before}${insert}${after}`;
      onChange(next);
      setTrigger(null);
      // Plasser caret etter innsatt tekst neste tick.
      requestAnimationFrame(() => {
        const pos = before.length + insert.length;
        el.focus();
        el.setSelectionRange(pos, pos);
      });
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (trigger && filtered.length > 0) {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setHighlight((h) => (h + 1) % filtered.length);
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setHighlight((h) => (h - 1 + filtered.length) % filtered.length);
          return;
        }
        if (e.key === "Enter" || e.key === "Tab") {
          e.preventDefault();
          insertMention(filtered[highlight] ?? filtered[0]);
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setTrigger(null);
          return;
        }
      }
      onKeyDown?.(e);
    };

    const handleSelect = (e: React.SyntheticEvent<HTMLTextAreaElement>) => {
      const el = e.currentTarget;
      updateTrigger(el.value, el.selectionStart ?? el.value.length);
    };

    const handleBlur = (e: React.FocusEvent<HTMLTextAreaElement>) => {
      // Liten delay så klikk på liste-element rekker å fyre først.
      window.setTimeout(() => setTrigger(null), 120);
      onBlur?.(e);
    };

    const testId = rest["data-testid"];
    const listTestId = testId ? `${testId}-mention-list` : "mention-list";

    return (
      <div className="relative flex-1">
        <Textarea
          ref={setRefs}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onSelect={handleSelect}
          onBlur={handleBlur}
          className={cn(className)}
          {...rest}
        />
        {trigger && filtered.length > 0 && (
          <div
            className="absolute z-50 left-0 top-full mt-1 w-64 max-h-56 overflow-auto border border-stone-200 bg-white shadow-md text-xs"
            data-testid={listTestId}
            role="listbox"
          >
            {filtered.map((cand, idx) => (
              <button
                key={cand.id}
                type="button"
                role="option"
                aria-selected={idx === highlight}
                onMouseDown={(e) => {
                  // Hindre at textarea mister fokus før vi rekker å sette inn.
                  e.preventDefault();
                  insertMention(cand);
                }}
                onMouseEnter={() => setHighlight(idx)}
                className={cn(
                  "w-full text-left px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-stone-100",
                  idx === highlight && "bg-stone-100",
                )}
                data-testid={`option-mention-${cand.username}`}
              >
                <span className="text-stone-800 truncate">
                  {cand.displayName || cand.username}
                </span>
                <span className="text-stone-500 shrink-0">@{cand.username}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  },
);
