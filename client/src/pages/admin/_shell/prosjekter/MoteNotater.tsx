// Task #2967 — Lim inn møte-notater → AI plukker action items → tasks.
// Task #2982 — Last opp lydfil → Whisper-transkripsjon → action items.
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell } from "../shared/_shell";
import { prosjekterNav } from "./_nav";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";

type ProjectsResponse = { projects: Array<{ id: string; name: string }> };
type ExtractResp = {
  extracted: Array<{ title: string; ownerHint?: string | null; dueHint?: string | null; notes?: string | null }>;
  created: Array<{ id: string; title: string }>;
  costOre: number;
};

const accent = ACCENTS.amber;

export default function MoteNotater() {
  const { toast } = useToast();
  const [notes, setNotes] = useState("");
  const [projectId, setProjectId] = useState<string>("");
  const [transcribing, setTranscribing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const projectsQ = useQuery<ProjectsResponse>({
    queryKey: ["/api/admin/projects"],
    queryFn: async () => (await apiRequest("GET", "/api/admin/projects")).json(),
    staleTime: 60_000,
  });

  const extractMut = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/pm-agent/meeting-notes", {
        notes,
        projectId: projectId || null,
      });
      return (await res.json()) as ExtractResp;
    },
    onSuccess: (data) => {
      toast({
        title: `${data.created.length} oppgaver opprettet`,
        description: `AI-kost: ${data.costOre} øre.`,
      });
      setNotes("");
    },
    onError: (err: Error) => toast({ title: "Feilet", description: err.message, variant: "destructive" }),
  });

  async function handleAudioUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Reset so same file can be selected again
    e.target.value = "";
    setTranscribing(true);
    try {
      const formData = new FormData();
      formData.append("audio", file);
      const res = await fetch("/api/admin/pm-agent/meeting-notes/transcribe", {
        method: "POST",
        body: formData,
        credentials: "include",
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? `HTTP ${res.status}`);
      }
      const { text } = (await res.json()) as { text: string };
      setNotes((prev) => (prev.trim() ? prev.trim() + "\n\n" + text : text));
      toast({ title: "Transkripsjon ferdig", description: "Teksten er lagt inn i notat-feltet." });
    } catch (err) {
      toast({
        title: "Transkripsjon feilet",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setTranscribing(false);
    }
  }

  const busy = extractMut.isPending || transcribing;

  return (
    <NerveShell
      activeHub="prosjekter"
      brand="Hefner Holdings"
      productName="MATRIX"
      pageCrumbs={["Prosjekter", "Møte-notater"]}
      pageTitle="Møte-notater"
      pageSubtitle="Lim inn eller last opp lyd — AI plukker action items"
      nav={prosjekterNav({ id: "mote-notater" })}
      accent={accent}
    >
      <div className="space-y-4" data-testid="page-mote-notater">
        <Card className="p-4">
          <label className="mb-2 block text-xs font-medium uppercase text-slate-500">Prosjekt (valgfritt)</label>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="mb-3 w-full rounded border border-slate-300 px-2 py-1 text-sm"
            data-testid="select-project"
          >
            <option value="">Ingen — legg som mine oppgaver</option>
            {(projectsQ.data?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="mb-2 flex items-center justify-between">
            <label className="block text-xs font-medium uppercase text-slate-500">Notater</label>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.mp3,.m4a,.wav,.ogg,.flac,.webm"
                className="hidden"
                data-testid="input-audio-file"
                onChange={handleAudioUpload}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                data-testid="button-upload-audio"
              >
                {transcribing ? "Transkriberer…" : "Last opp lyd"}
              </Button>
            </div>
          </div>

          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Lim inn referat / notater her — f.eks. fra Teams, Zoom, eller håndskrevne stikkord. Eller last opp en lydfil (mp3/m4a) for automatisk transkripsjon."
            className="h-64 w-full rounded border border-slate-300 px-3 py-2 font-mono text-sm"
            data-testid="textarea-notes"
          />
          <div className="mt-3 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              {notes.length} tegn • AI-kall ~25s timeout
            </span>
            <Button
              onClick={() => extractMut.mutate()}
              disabled={!notes.trim() || busy}
              data-testid="button-extract"
            >
              {extractMut.isPending ? "Plukker action items…" : "Plukk action items"}
            </Button>
          </div>
        </Card>

        {extractMut.data && (
          <Card className="p-4" data-testid="card-extracted">
            <h3 className="mb-2 text-sm font-semibold">Funnet ({extractMut.data.created.length}):</h3>
            <ul className="space-y-1 text-sm">
              {extractMut.data.created.map((t) => (
                <li key={t.id} data-testid={`item-extracted-${t.id}`} className="rounded border border-slate-200 px-3 py-2">
                  {t.title}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </NerveShell>
  );
}
