// Task #624 — "Siste Kaptein-svar"-panel for AI-stemme-flata.
//
// Henter de siste 5 assistant-svarene fra alle Kaptein-sesjoner via
// `/api/admin/kaptein/recent-responses`. Viser tidsstempel, bruker-prompt
// og selve AI-svaret slik at admin ser hva gjeldende AI-stemme-overstyringer
// faktisk produserer i Kaptein-chat.
import { useQuery } from "@tanstack/react-query";
import { Loader2, MessageSquare, User, Bot } from "lucide-react";
import { apiRequest } from "@/lib/admin-utils";

interface KapteinResponse {
  id: number;
  sessionId: string;
  userPrompt: string | null;
  assistantResponse: string;
  activeTab: string | null;
  createdAt: string;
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
        De fem siste assistant-meldingene fra Kaptein-chat. Hver melding ble
        generert med systemprompten du redigerer over — endre overstyringene
        og send et nytt spørsmål i chatten for å se forskjellen.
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
          {data.map((r) => (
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
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
