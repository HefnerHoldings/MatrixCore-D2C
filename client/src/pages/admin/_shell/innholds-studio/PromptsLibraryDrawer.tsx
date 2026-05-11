import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useEscClose } from "../_shell";
import { fetchJson } from "@/hooks/useAdminApi";

interface PromptRow {
  id: string;
  key: string;
  version: number;
  name: string;
  description: string | null;
  model: string;
  systemPrompt: string;
  userPromptTemplate: string;
  temperature: number;
  isActive: boolean;
  createdAt: string;
}

interface PromptsListResponse {
  templates: PromptRow[];
  seededKeys: readonly string[];
}

function categoryFor(key: string): string {
  const prefix = key.split("_")[0] ?? "annet";
  switch (prefix) {
    case "survey":
      return "Undersøkelse";
    case "product":
      return "Produkt";
    case "segment":
      return "Segment";
    case "search":
      return "Søk";
    case "return":
      return "Retur";
    default:
      return prefix.charAt(0).toUpperCase() + prefix.slice(1);
  }
}

export function PromptsLibraryDrawer({ onClose }: { onClose: () => void }) {
  useEscClose(onClose);
  const [filter, setFilter] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const promptsQ = useQuery<PromptsListResponse>({
    queryKey: ["/api/admin/ai-prompts"],
    queryFn: () => fetchJson<PromptsListResponse>("/api/admin/ai-prompts"),
  });

  const grouped = useMemo(() => {
    const rows = promptsQ.data?.templates ?? [];
    const filtered = filter.trim()
      ? rows.filter(
          (r) =>
            r.name.toLowerCase().includes(filter.toLowerCase()) ||
            r.key.toLowerCase().includes(filter.toLowerCase()) ||
            (r.description ?? "").toLowerCase().includes(filter.toLowerCase()),
        )
      : rows;
    const map = new Map<string, PromptRow[]>();
    for (const r of filtered) {
      const cat = categoryFor(r.key);
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(r);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [promptsQ.data, filter]);

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      setCopiedKey(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50" data-testid="overlay-prompts-library">
      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
        data-testid="backdrop-prompts-library"
      />
      <aside
        className="absolute top-0 right-0 h-full w-full max-w-xl bg-white shadow-2xl border-l border-slate-200 flex flex-col"
        data-testid="drawer-prompts-library"
        role="dialog"
        aria-label="Prompt-bibliotek"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <div className="text-base font-semibold text-slate-900">Prompt-bibliotek</div>
            <div className="text-[12px] text-slate-500 mt-0.5">
              Aktive AI-prompter. Bruk «Kopier» for å gjenbruke i nye verktøy.
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-sm text-slate-500 hover:text-slate-800 px-2 py-1 rounded hover:bg-slate-100"
            data-testid="btn-close-prompts-library"
          >
            Lukk
          </button>
        </div>

        <div className="px-6 py-3 border-b border-slate-100">
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filtrer på navn, nøkkel eller beskrivelse…"
            className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-400"
            data-testid="input-prompts-filter"
          />
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5" data-testid="list-prompts">
          {promptsQ.isLoading && (
            <div className="text-[12px] text-slate-500" data-testid="state-prompts-loading">
              Henter prompt-bibliotek…
            </div>
          )}
          {promptsQ.isError && (
            <div
              className="text-[12px] text-rose-700 px-3 py-2 bg-rose-50 border border-rose-200 rounded"
              data-testid="state-prompts-error"
            >
              Kunne ikke hente prompts: {(promptsQ.error as Error).message}
            </div>
          )}
          {promptsQ.isSuccess && grouped.length === 0 && (
            <div className="text-[12px] text-slate-500" data-testid="state-prompts-empty">
              Ingen prompts matcher filteret.
            </div>
          )}
          {grouped.map(([cat, rows]) => (
            <section key={cat} data-testid={`group-prompts-${cat}`}>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                {cat}
              </div>
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li
                    key={r.id}
                    className="border border-slate-100 rounded-md p-3 hover:border-slate-300"
                    data-testid={`row-prompt-${r.key}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-slate-800 truncate">{r.name}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          <span className="font-mono">{r.key}</span> · v{r.version} · {r.model}
                        </div>
                        {r.description && (
                          <div className="text-[11px] text-slate-600 mt-1">{r.description}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copy(`${r.systemPrompt}\n\n---\n\n${r.userPromptTemplate}`, r.key)
                        }
                        className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 shrink-0"
                        data-testid={`btn-copy-prompt-${r.key}`}
                      >
                        {copiedKey === r.key ? "Kopiert ✓" : "Kopier"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </aside>
    </div>
  );
}
