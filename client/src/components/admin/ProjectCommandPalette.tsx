// Task #2966 — Cmd+K-palette for prosjekter & oppgaver. Mountes på prosjekt-
// hub-sidene. Bytter ikke ut /api/admin/global-search/GlobalSearch — den er
// for innholds-/ordre-søk på tvers av admin. Denne paletten er fokusert på
// "hopp til prosjekt", "ny oppgave i …" og "tilordne meg".
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "@/components/ui/command";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

type Hit =
  | { kind: "project"; id: string; name: string }
  | { kind: "task"; id: string; title: string; projectId: string; projectName: string };

type SearchResp = { hits: Hit[] };

export function ProjectCommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const isCmdK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k";
      if (isCmdK) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const search = useQuery<SearchResp>({
    queryKey: ["/api/admin/projects-search", q],
    enabled: open && q.trim().length > 0,
    queryFn: async () => {
      const r = await apiRequest("GET", `/api/admin/projects-search?q=${encodeURIComponent(q.trim())}`);
      return r.json();
    },
  });

  const projectHits = (search.data?.hits ?? []).filter((h): h is Extract<Hit, { kind: "project" }> => h.kind === "project");
  const taskHits = (search.data?.hits ?? []).filter((h): h is Extract<Hit, { kind: "task" }> => h.kind === "task");

  const createTask = useMutation({
    mutationFn: async ({ projectId, title }: { projectId: string; title: string }) =>
      (await apiRequest("POST", "/api/admin/tasks", { projectId, title })).json(),
    onSuccess: () => toast({ title: "Oppgave opprettet" }),
    onError: (e: Error) => toast({ title: "Kunne ikke opprette oppgave", description: e.message, variant: "destructive" }),
  });

  function go(path: string) {
    setOpen(false);
    setLocation(path);
  }

  function quickCreate() {
    if (!q.trim() || projectHits.length === 0) return;
    const target = projectHits[0];
    createTask.mutate({ projectId: target.id, title: q.trim() });
    setOpen(false);
    setQ("");
  }

  return (
    <CommandDialog open={open} onOpenChange={setOpen}>
      <CommandInput
        placeholder="Søk prosjekter & oppgaver — Cmd+K"
        value={q}
        onValueChange={setQ}
        data-testid="palette-input"
      />
      <CommandList>
        <CommandEmpty data-testid="palette-empty">
          {q.trim().length === 0 ? "Skriv for å søke…" : "Ingen treff."}
        </CommandEmpty>

        {projectHits.length > 0 && (
          <CommandGroup heading="Prosjekter">
            {projectHits.slice(0, 6).map((h) => (
              <CommandItem
                key={`p-${h.id}`}
                onSelect={() => go(`/admin/prosjekter/detalj?p=${h.id}`)}
                data-testid={`palette-project-${h.id}`}
              >
                {h.name}
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {taskHits.length > 0 && (
          <CommandGroup heading="Oppgaver">
            {taskHits.slice(0, 8).map((h) => (
              <CommandItem
                key={`t-${h.id}`}
                onSelect={() => go(`/admin/prosjekter/detalj?p=${h.projectId}&t=${h.id}`)}
                data-testid={`palette-task-${h.id}`}
              >
                {h.title}
                <span className="ml-2 text-xs text-slate-400">{h.projectName}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {q.trim().length > 0 && projectHits.length > 0 && (
          <CommandGroup heading="Handlinger">
            <CommandItem onSelect={quickCreate} data-testid="palette-quick-create">
              + Opprett oppgave "{q.trim()}" i {projectHits[0].name}
            </CommandItem>
          </CommandGroup>
        )}
      </CommandList>
    </CommandDialog>
  );
}
