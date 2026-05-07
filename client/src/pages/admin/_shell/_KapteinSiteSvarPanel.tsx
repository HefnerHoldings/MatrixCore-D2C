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

import { useTranslation } from "react-i18next";
interface KapteinVoiceOverrideSnapshot {
  rolePersona?: string;
  brandVoice?: string;
  additionalGuidelines?: string;
}

interface KapteinResponse {
  id: number;
  sessionId: string;
  userPrompt: string | null;
  assistantResponse: string;
  activeTab: string | null;
  createdAt: string;
  // Task #1186 — Stempel for AI-stemme-overstyringen som var aktiv da svaret
  // ble produsert, slik at admin kan se hvilken konfig-versjon som lå bak
  // det opprinnelige svaret før de sammenligner med "Kjør på nytt".
  voiceVersionHash: string | null;
  voiceOverride: KapteinVoiceOverrideSnapshot | null;
}

interface KapteinResponsesResponse {
  currentVoiceVersionHash: string;
  responses: KapteinResponse[];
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
  const { data, isLoading, error } = useQuery<KapteinResponsesResponse>({
    queryKey: ["/api/admin/kaptein/recent-responses"],
    queryFn: () =>
      apiRequest<KapteinResponsesResponse>("/api/admin/kaptein/recent-responses"),
  });
  const responses = data?.responses ?? [];
  const currentHash = data?.currentVoiceVersionHash ?? null;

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

  // Task #1186 — Vis et lesbart navn for hash-en (8 tegn fra sha256, eller
  // "Ingen overstyring" hvis stemmen var blank). Brukes både som badge på
  // hver rad og i forklarings-tooltipen.
  const formatHash = (hash: string | null): string => {
    if (!hash) return "ukjent";
    if (hash === "none") return "Ingen overstyring";
    return hash;
  };

  const buildOverrideTooltip = (r: KapteinResponse): string => {
    if (!r.voiceOverride) {
      return "Ingen lagret AI-stemme-snapshot for dette svaret.";
    }
    const o = r.voiceOverride;
    const parts: string[] = [];
    if (o.rolePersona?.trim()) parts.push(`Rolle: ${o.rolePersona.trim()}`);
    if (o.brandVoice?.trim()) parts.push(`Merkevarestemme: ${o.brandVoice.trim()}`);
    if (o.additionalGuidelines?.trim())
      parts.push(`Retningslinjer: ${o.additionalGuidelines.trim()}`);
    return parts.length === 0 ? "Tom AI-stemme-overstyring." : parts.join("\n\n");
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
        {t("_KapteinSiteSvarPanel:deFemSisteAssistantMeldingene")}
        {t("_KapteinSiteSvarPanel:forAaSendeSammeBruker")}
        {t("_KapteinSiteSvarPanel:foerOgEtterSideVed")}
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
      ) : responses.length === 0 ? (
        <div className="text-xs text-stone-500 py-8 text-center border border-dashed border-stone-200">
          {t("_KapteinSiteSvarPanel:ingenKapteinSamtalerEnnaaAapne")}
          {t("_KapteinSiteSvarPanel:spoersmaalSvaretDukkerOppHer")}
        </div>
      ) : (
        <>
          {currentHash && (
            <div
              className="text-[10px] text-stone-500 mb-2 font-mono"
              data-testid="text-current-voice-hash"
              title={t("_KapteinSiteSvarPanel:hashAvAiStemmeOverstyringen")}
            >
              Dagens AI-stemme: <span className="text-stone-700">{formatHash(currentHash)}</span>
            </div>
          )}
        <ul className="space-y-3">
          {responses.map((r) => {
            const rerun = reruns[r.id];
            const sameAsCurrent =
              !!currentHash && !!r.voiceVersionHash && r.voiceVersionHash === currentHash;
            const hasStamp = !!r.voiceVersionHash;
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

                {/* Task #1186 — Versjons-stempel for AI-stemme-overstyringen */}
                <div
                  className={`flex items-center gap-2 mb-2 text-[10px] ${
                    sameAsCurrent
                      ? "text-emerald-700"
                      : hasStamp
                        ? "text-amber-700"
                        : "text-stone-400"
                  }`}
                  data-testid={`stamp-voice-version-${r.id}`}
                  title={buildOverrideTooltip(r)}
                >
                  <span
                    className={`inline-block px-1.5 py-0.5 font-mono border ${
                      sameAsCurrent
                        ? "border-emerald-300 bg-emerald-50"
                        : hasStamp
                          ? "border-amber-300 bg-amber-50"
                          : "border-stone-200 bg-white"
                    }`}
                  >
                    AI-stemme: {formatHash(r.voiceVersionHash)}
                  </span>
                  <span className="uppercase tracking-wide">
                    {!hasStamp
                      ? "Ukjent versjon (eldre svar)"
                      : sameAsCurrent
                        ? "Samme som dagens — ingen reell forskjell forventet"
                        : t("_KapteinSiteSvarPanel:eldreVersjonNyStemmeEr")}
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
                          ? t("_KapteinSiteSvarPanel:redigerPromptenFoerProevekjoering")
                          : "Mangler bruker-prompt"
                      }
                    >
                      <Pencil size={12} className="mr-1.5" />
                      {editing[r.id] ? t("_KapteinSiteSvarPanel:skjulRedigering") : t("_KapteinSiteSvarPanel:redigerPrompt")}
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
                          : t("_KapteinSiteSvarPanel:manglerBrukerPromptKanIkke")
                      }
                    >
                      {rerun?.status === "loading" ? (
                        <Loader2 size={12} className="animate-spin mr-1.5" />
                      ) : (
                        <Play size={12} className="mr-1.5" />
                      )}
                      {t("_KapteinSiteSvarPanel:kjoerPaaNyttMedGjeldende")}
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
                        {t("_KapteinSiteSvarPanel:redigerbarPromptKunForProevekjoering")}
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
                      {t("_kapteinSiteSvarPanel:kunneIkkeKjoerePaaNytt")}: {rerun.error}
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
        </>
      )}
    </div>
  );
}
