import { useState, useRef, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Sparkles, Send, Cpu, Zap, History } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { User } from "@shared/schema";
import type {
  LexiOrbInferResponse,
  LexiOrbState,
} from "@shared/lexi-orb/types";
import { LexiOrb } from "./LexiOrb";

interface SeedExample {
  id: string;
  input: string;
  state: LexiOrbState;
}

interface HistoryEntry {
  id: string;
  input: string;
  response: LexiOrbInferResponse;
  ts: number;
}

const REST_STATE: LexiOrbState = {
  mode: "manifold",
  emotion: "calm",
  label: "Hviler",
  sub: "Klar når noen trenger henne",
  detail: "Ingen aktiv oppgave — venter på neste signal.",
  theme: "Hviler",
  speaker: "ukjent",
  category: "ukjent",
  reasoning: "Hjemtilstand — manifold + calm.",
};

interface Props {
  user: User;
}

export default function LexiOrbPage({ user: _user }: Props) {
  const { toast } = useToast();
  const [input, setInput] = useState("");
  const [current, setCurrent] = useState<LexiOrbState>(REST_STATE);
  const [meta, setMeta] = useState<{ source: "ai" | "fallback"; model?: string; latencyMs: number } | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const restTimer = useRef<number | null>(null);

  const { data: examples = [] } = useQuery<SeedExample[]>({
    queryKey: ["/api/lexi-orb/examples"],
  });

  const inferMutation = useMutation({
    mutationFn: async (text: string): Promise<LexiOrbInferResponse> => {
      const r = await apiRequest("POST", "/api/lexi-orb/infer", { input: text });
      return r.json();
    },
    onSuccess: (resp, text) => {
      setCurrent(resp.state);
      setMeta({ source: resp.source, model: resp.model, latencyMs: resp.latencyMs });
      setHistory(prev =>
        [{ id: `${Date.now()}`, input: text, response: resp, ts: Date.now() }, ...prev].slice(0, 12),
      );
      if (restTimer.current) window.clearTimeout(restTimer.current);
      restTimer.current = window.setTimeout(() => setCurrent(REST_STATE), 14000);
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke kontakte Lexi",
        description: err instanceof Error ? err.message : "Ukjent feil",
        variant: "destructive",
      });
    },
  });

  useEffect(() => () => {
    if (restTimer.current) window.clearTimeout(restTimer.current);
  }, []);

  const submit = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || inferMutation.isPending) return;
    inferMutation.mutate(trimmed);
    setInput("");
  };

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto" data-testid="page-lexi-orb">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-violet-500 dark:text-violet-400" />
            Lexi Orb
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Skriv hva som skjer — Lexi tolker meldingen, velger modus og emosjon, og orben skifter tilstand i sanntid.
          </p>
        </div>
        {meta && (
          <div className="flex items-center gap-2 flex-wrap" data-testid="meta-orb">
            <Badge variant={meta.source === "ai" ? "default" : "secondary"} className="gap-1">
              {meta.source === "ai" ? <Cpu className="w-3 h-3" /> : <Zap className="w-3 h-3" />}
              {meta.source === "ai" ? "AI" : "Heuristisk"}
            </Badge>
            {meta.model && (
              <Badge variant="outline" data-testid="badge-model">
                {meta.model}
              </Badge>
            )}
            <Badge variant="outline">{meta.latencyMs} ms</Badge>
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[420px_1fr]">
        {/* Orb-stage */}
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <div
              className="relative flex items-center justify-center aspect-square"
              style={{
                background:
                  "radial-gradient(circle at 50% 45%, rgba(15,23,42,1) 0%, rgba(8,12,24,1) 60%, rgba(2,6,14,1) 100%)",
              }}
              data-testid="stage-orb"
            >
              {inferMutation.isPending && (
                <div className="absolute top-3 right-3 flex items-center gap-1.5 text-xs text-sky-300/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />
                  Lexi tenker
                </div>
              )}
              <LexiOrb mode={current.mode} emotion={current.emotion} size={360} />
            </div>
          </CardContent>
        </Card>

        {/* State + input */}
        <div className="space-y-4">
          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <span
                  className="w-1.5 h-1.5 rounded-full bg-sky-500 dark:bg-sky-400"
                  aria-hidden
                />
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground" data-testid="text-mode">
                  {current.mode}
                </span>
                <span className="text-muted-foreground/40">·</span>
                <span className="text-xs font-mono uppercase tracking-wider text-muted-foreground" data-testid="text-emotion">
                  {current.emotion}
                </span>
              </div>
              <div>
                <h2 className="text-2xl font-semibold tracking-tight" data-testid="text-label">
                  {current.label}
                </h2>
                <p className="text-base text-muted-foreground mt-1" data-testid="text-sub">
                  {current.sub}
                </p>
                <p className="text-sm text-muted-foreground/80 mt-3" data-testid="text-detail">
                  {current.detail}
                </p>
              </div>
              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-border/50">
                <MetaCell label="Tema" value={current.theme} testId="meta-theme" />
                <MetaCell label="Avsender" value={current.speaker} testId="meta-speaker" />
                <MetaCell label="Kategori" value={current.category} testId="meta-category" />
              </div>
              {current.reasoning && (
                <p
                  className="text-xs italic text-muted-foreground/70 border-l-2 border-violet-500/40 pl-3"
                  data-testid="text-reasoning"
                >
                  {current.reasoning}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4 space-y-3">
              <Textarea
                placeholder="Beskriv en hendelse, et spørsmål eller en kundedialog… Lexi tolker tone og kontekst."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    submit(input);
                  }
                }}
                rows={3}
                className="resize-none"
                disabled={inferMutation.isPending}
                data-testid="input-orb-prompt"
              />
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs text-muted-foreground">
                  Tips: Cmd/Ctrl + Enter for å sende
                </span>
                <Button
                  onClick={() => submit(input)}
                  disabled={!input.trim() || inferMutation.isPending}
                  data-testid="button-send-prompt"
                >
                  <Send className="w-4 h-4" />
                  {inferMutation.isPending ? "Tolker…" : "Send til Lexi"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Eksempler */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-500 dark:text-violet-400" />
            Prøv et eksempel
          </CardTitle>
        </CardHeader>
        <CardContent>
          {!examples.length ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <Skeleton key={i} className="h-20" />
              ))}
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {examples
                .filter((ex) => ex.input)
                .map((ex) => (
                  <button
                    key={ex.id}
                    onClick={() => submit(ex.input)}
                    disabled={inferMutation.isPending}
                    className="text-left p-3 rounded-md border border-border hover-elevate active-elevate-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    data-testid={`button-example-${ex.id}`}
                  >
                    <div className="flex items-center gap-2 mb-1.5">
                      <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                        {ex.state.mode}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px] uppercase tracking-wider">
                        {ex.state.emotion}
                      </Badge>
                    </div>
                    <p className="text-sm line-clamp-2">{ex.input}</p>
                  </button>
                ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Historikk */}
      {history.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <History className="w-4 h-4" />
              Siste tolkninger
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {history.map((h) => (
              <div
                key={h.id}
                className="flex items-start justify-between gap-3 p-3 rounded-md border border-border/60"
                data-testid={`row-history-${h.id}`}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm truncate">{h.input}</p>
                  <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    <Badge variant="outline" className="text-[10px] uppercase">
                      {h.response.state.mode}
                    </Badge>
                    <Badge variant="secondary" className="text-[10px] uppercase">
                      {h.response.state.emotion}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {h.response.state.label}
                    </span>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setCurrent(h.response.state);
                    setMeta({
                      source: h.response.source,
                      model: h.response.model,
                      latencyMs: h.response.latencyMs,
                    });
                  }}
                  data-testid={`button-replay-${h.id}`}
                >
                  Spill av
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function MetaCell({ label, value, testId }: { label: string; value: string; testId: string }) {
  return (
    <div data-testid={testId}>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">{label}</p>
      <p className="text-sm capitalize truncate">{value}</p>
    </div>
  );
}
