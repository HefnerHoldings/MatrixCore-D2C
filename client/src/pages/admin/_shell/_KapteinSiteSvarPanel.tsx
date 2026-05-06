// Task #624 — "Siste Kaptein-svar"-panel for AI-stemme-flata.
//
// Henter de siste 5 assistant-svarene fra alle Kaptein-sesjoner via
// `/api/admin/kaptein/recent-responses`. Viser tidsstempel, bruker-prompt
// og selve AI-svaret slik at admin ser hva gjeldende AI-stemme-overstyringer
// faktisk produserer i Kaptein-chat.
//
// Task #1048 — Hver rad har en "Kjør på nytt"-knapp som re-spiller samme
// bruker-prompt mot `/api/admin/kaptein/rerun-with-voice` med den lagrede
// AI-stemmen. Det nye svaret vises rett under det opprinnelige slik at
// admin får en før/etter-sammenligning uten å åpne chatten i en ny fane.
//
// Task #1185 — Hver rad kan utvide en redigerbar prompt-boks (forhåndsutfylt
// med original prompt). Når admin trykker "Kjør på nytt" brukes den redigerte
// teksten i stedet for den opprinnelige. Dette er en ren prøvekjøring — den
// redigerte prompten lagres ikke noe sted.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, MessageSquare, User, Bot, Play, AlertCircle, Sparkles, Pencil, RotateCcw } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";
import { Button } from "@/components/ui/button";

interface KapteinResponse {
  id: number;
  sessionId: string;
  userPrompt: string | null;
  assistantResponse: string;
  activeTab: string | null;
  createdAt: string;
}

interface RerunResult {
  status: "loading" | "success" | "error";
  message?: string;
  error?: string;
  generatedAt?: string;
}

function truncate(s: string | null, max = 280): string {
  if (!s) return "";
  return s.length <= max ? s : s.slice(0, max).trimEnd() + "…";
}

export function KapteinSisteSvarPanel() {
  const { data, isLoading, error } = useQuery<KapteinResponse[]>({
    queryKey: ["/api/admin/kaptein/recent-responses"],
    queryFn: () =>
      apiRequest<KapteinResponse[]>("/api/admin/kaptein/recent-responses"),
  });

  const [reruns, setReruns] = useState<Record<number, RerunResult>>({});
  const [editing, setEditing] = useState<Record<number, boolean>>({});
  const [edits, setEdits] = useState<Record<number, string>>({});

  const getPromptFor = (r: KapteinResponse): string => {
    const draft = edits[r.id];
    if (typeof draft === "string") return draft;
    return r.userPrompt ?? "";
  };

  const toggleEdit = (r: KapteinResponse) => {
    setEditing((prev) => {
      const next = !prev[r.id];
      if (next && typeof edits[r.id] !== "string") {
        setEdits((p) => ({ ...p, [r.id]: r.userPrompt ?? "" }));
      }
      return { ...prev, [r.id]: next };
    });
  };

  const resetPrompt = (r: KapteinResponse) => {
    setEdits((prev) => ({ ...prev, [r.id]: r.userPrompt ?? "" }));
  };

  const handleRerun = async (r: KapteinResponse) => {
    const promptToSend = getPromptFor(r).trim();
    if (!promptToSend) return;
    setReruns((prev) => ({ ...prev, [r.id]: { status: "loading" } }));
    try {
      const result = await apiRequest<{ message: string; generatedAt: string }>(
        "/api/admin/kaptein/rerun-with-voice",
        {
          method: "POST",
          body: JSON.stringify({
            userPrompt: promptToSend,
            activeTab: r.activeTab,
          }),
        },
      );
      setReruns((prev) => ({
        ...prev,
        [r.id]: {
          status: "success",
          message: result.message,
          generatedAt: result.generatedAt,
        },
      }));
    } catch (err) {
      setReruns((prev) => ({
        ...prev,
        [r.id]: {
          status: "error",
          error: err instanceof Error ? err.message : "Ukjent feil",
        },
      }));
    }
  };

  return (
    <div
      className="bg-white border border-stone-200 p-5 mt-6"
      data-testid="panel-kaptein-siste-svar"
    >
      <div className="flex items-center gap-2 mb-1">
        <MessageSquare size={16} className="text-[#D4AF37]" />
        <h2 className="text-sm font-semibold text-stone-800 uppercase tracking-wide">
          Siste Kaptein-svar med gjeldende AI-stemme
        </h2>
      </div>
      <p className="text-xs text-stone-500 mb-4 max-w-2xl">
        De fem siste assistant-meldingene fra Kaptein-chat. Klikk «Kjør på nytt»
        for å sende samme bruker-prompt med dagens lagrede AI-stemme — så ser du
        før og etter side ved side.
      </p>

      {isLoading ? (
        <div
          className="flex items-center justify-center py-10"
          data-testid="loading-kaptein-siste-svar"
        >
          <Loader2 size={18} className="animate-spin text-stone-400" />
        </div>
      ) : error ? (
        <div className="text-xs text-red-600" data-testid="error-kaptein-siste-svar">
          Kunne ikke hente Kaptein-historikk: {(error as Error).message}
        </div>
      ) : !data || data.length === 0 ? (
        <div className="text-xs text-stone-500 py-8 text-center border border-dashed border-stone-200">
          Ingen Kaptein-samtaler ennå. Åpne Kaptein-chatten og still et
          spørsmål — svaret dukker opp her.
        </div>
      ) : (
        <ul className="space-y-3">
          {data.map((r) => {
            const rerun = reruns[r.id];
            return (
              <li
                key={r.id}
                className="border border-stone-200 bg-stone-50 p-3"
                data-testid={`item-kaptein-svar-${r.id}`}
              >
                <div className="flex items-center justify-between text-[10px] text-stone-500 mb-2">
                  <span className="font-mono">{r.sessionId}</span>
                  <span>
                    {new Date(r.createdAt).toLocaleString("nb-NO")}
                    {r.activeTab ? ` · ${r.activeTab}` : ""}
                  </span>
                </div>
                {r.userPrompt && (
                  <div className="flex items-start gap-2 mb-2">
                    <User size={12} className="text-stone-400 mt-0.5 flex-shrink-0" />
                    <div className="text-xs text-stone-600 leading-relaxed">
                      {truncate(r.userPrompt, 200)}
                    </div>
                  </div>
                )}
                <div className="flex items-start gap-2">
                  <Bot size={12} className="text-[#D4AF37] mt-0.5 flex-shrink-0" />
                  <div
                    className="text-xs text-stone-800 leading-relaxed whitespace-pre-wrap"
                    data-testid={`text-kaptein-respons-${r.id}`}
                  >
                    {truncate(r.assistantResponse, 600)}
                  </div>
                </div>

                <div className="flex items-center justify-between mt-3 pt-2 border-t border-stone-200 gap-2 flex-wrap">
                  <span className="text-[10px] uppercase tracking-wide text-stone-400">
                    Opprinnelig svar
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => toggleEdit(r)}
                      disabled={!r.userPrompt}
                      className="h-7 text-xs"
                      data-testid={`button-edit-prompt-${r.id}`}
                      title={
                        r.userPrompt
                          ? "Rediger prompten før prøvekjøring"
                          : "Mangler bruker-prompt"
                      }
                    >
                      <Pencil size={12} className="mr-1.5" />
                      {editing[r.id] ? "Skjul redigering" : "Rediger prompt"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRerun(r)}
                      disabled={
                        !getPromptFor(r).trim() || rerun?.status === "loading"
                      }
                      className="h-7 text-xs"
                      data-testid={`button-rerun-${r.id}`}
                      title={
                        getPromptFor(r).trim()
                          ? "Send prompten mot Kaptein med dagens AI-stemme"
                          : "Mangler bruker-prompt — kan ikke kjøres på nytt"
                      }
                    >
                      {rerun?.status === "loading" ? (
                        <Loader2 size={12} className="animate-spin mr-1.5" />
                      ) : (
                        <Play size={12} className="mr-1.5" />
                      )}
                      Kjør på nytt med gjeldende stemme
                    </Button>
                  </div>
                </div>

                {editing[r.id] && r.userPrompt && (
                  <div
                    className="mt-2 border-l-2 border-stone-300 bg-white px-3 py-2"
                    data-testid={`editor-prompt-${r.id}`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] uppercase tracking-wide text-stone-500">
                        Redigerbar prompt (kun for prøvekjøring — lagres ikke)
                      </span>
                      <button
                        type="button"
                        onClick={() => resetPrompt(r)}
                        disabled={getPromptFor(r) === (r.userPrompt ?? "")}
                        className="text-[10px] text-stone-500 hover:text-stone-800 disabled:opacity-40 inline-flex items-center gap-1"
                        data-testid={`button-reset-prompt-${r.id}`}
                        title="Tilbakestill til opprinnelig prompt"
                      >
                        <RotateCcw size={10} />
                        Tilbakestill
                      </button>
                    </div>
                    <textarea
                      value={getPromptFor(r)}
                      onChange={(e) =>
                        setEdits((prev) => ({ ...prev, [r.id]: e.target.value }))
                      }
                      rows={4}
                      className="w-full text-xs text-stone-800 leading-relaxed border border-stone-200 bg-stone-50 px-2 py-1.5 font-mono focus:outline-none focus:border-[#D4AF37]"
                      data-testid={`textarea-prompt-${r.id}`}
                      placeholder="Skriv inn varianten du vil teste…"
                    />
                  </div>
                )}

                {rerun?.status === "loading" && (
                  <div
                    className="mt-2 flex items-center gap-2 text-[11px] text-stone-500 border-l-2 border-[#D4AF37] bg-amber-50/50 px-3 py-2"
                    data-testid={`loading-rerun-${r.id}`}
                  >
                    <Loader2 size={12} className="animate-spin" />
                    Genererer nytt svar med gjeldende AI-stemme…
                  </div>
                )}

                {rerun?.status === "error" && (
                  <div
                    className="mt-2 flex items-start gap-2 text-[11px] text-red-700 border-l-2 border-red-400 bg-red-50 px-3 py-2"
                    data-testid={`error-rerun-${r.id}`}
                  >
                    <AlertCircle size={12} className="mt-0.5 flex-shrink-0" />
                    <div>
                      Kunne ikke kjøre på nytt: {rerun.error}
                    </div>
                  </div>
                )}

                {rerun?.status === "success" && rerun.message !== undefined && (
                  <div
                    className="mt-2 border-l-2 border-violet-400 bg-violet-50/60 px-3 py-2"
                    data-testid={`rerun-result-${r.id}`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] uppercase tracking-wide text-violet-700 flex items-center gap-1">
                        <Sparkles size={10} />
                        Nytt svar med gjeldende AI-stemme
                      </span>
                      {rerun.generatedAt && (
                        <span className="text-[10px] text-stone-400 font-mono">
                          {new Date(rerun.generatedAt).toLocaleTimeString("nb-NO")}
                        </span>
                      )}
                    </div>
                    <div className="flex items-start gap-2">
                      <Bot size={12} className="text-violet-600 mt-0.5 flex-shrink-0" />
                      <div
                        className="text-xs text-stone-800 leading-relaxed whitespace-pre-wrap"
                        data-testid={`text-rerun-respons-${r.id}`}
                      >
                        {rerun.message?.trim()
                          ? truncate(rerun.message, 600)
                          : "(Tomt svar)"}
                      </div>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
