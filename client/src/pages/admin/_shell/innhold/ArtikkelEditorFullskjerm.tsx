import { useEffect, useMemo, useRef, useState } from "react";
import { useEscClose } from "../shared/_shell";
import { loadArticleDraft, saveArticleDraft, loadJSON, saveJSON, nowHM, nowDateTime, nowTs } from "../shared/_hubPersistence";
import { useMockApiMutation } from "@/lib/useMockApi";
import { useArticle, useArticleQuality, useArticleSuggestions, type ArticleQuality, type ArticleSuggestionField } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";

import { useTranslation } from "react-i18next";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const verktoy = [
  { id: "b",  ikon: "B",  navn: "Bold" },
  { id: "i",  ikon: "I",  navn: "Italic" },
  { id: "u",  ikon: "U",  navn: "Underline" },
  { id: "h1", ikon: "H1", navn: "Tittel 1" },
  { id: "h2", ikon: "H2", navn: "Tittel 2" },
  { id: "lenke", ikon: "⊙", navn: "Lenke" },
  { id: "bilde", ikon: "▤", navn: "Bilde" },
  { id: "ai",   ikon: "✎", navn: "AI-skriv" },
];

const alvorTone: Record<string, string> = {
  advarsel: "bg-amber-50 text-amber-700 border-amber-200",
  info:     "bg-blue-50 text-blue-700 border-blue-200",
  ok:       "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export type ArtikkelRecord = {
  id: string;
  tittel: string;
  forfatter?: string;
  status?: string;
};

function statusPillTone(status?: string) {
  switch (status) {
    case "Publisert":  return "bg-emerald-50 text-emerald-700";
    case "Til review": return "bg-amber-50 text-amber-700";
    case "Planlagt":   return "bg-blue-50 text-blue-700";
    case "Utkast":
    default:           return "bg-slate-100 text-slate-700";
  }
}

function donutColor(tone: ArticleQuality["qualityTone"]) {
  switch (tone) {
    case "ok":   return "#10b981";
    case "warn": return "#f59e0b";
    case "low":  return "#cbd5e1";
  }
}

function kvalitetTextClass(tone: ArticleQuality["qualityTone"]) {
  switch (tone) {
    case "ok":   return "text-emerald-700";
    case "warn": return "text-amber-700";
    case "low":  return "text-slate-500";
  }
}

type ArtikkelUtkast = { tittel: string; avsnitt: string[] };
export type ArtikkelHistorikkEntry = { tid: string; ts: number; av: string; tittel: string; ord: number };

const MAX_HISTORIKK = 10;

function ordTeller(avsnitt: string[]): number {
  return avsnitt.reduce((acc, p) => acc + p.trim().split(/\s+/).filter(Boolean).length, 0);
}

function formatLastSaved(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("nb-NO");
}

function EmptyState({ onClose }: { onClose: () => void }) {
  return (
    <div
      className="min-h-screen bg-slate-50 flex flex-col"
      style={{ fontFamily: "Inter, system-ui, sans-serif" }}
      data-testid="page-artikkel-editor-empty"
    >
      <header className="h-14 bg-white border-b border-slate-200 flex items-center px-4 gap-4">
        <button
          onClick={onClose}
          className="text-sm text-slate-600 hover:text-slate-900 flex items-center gap-2"
          data-testid="btn-tilbake"
        >
          <span className="inline-block rotate-180 text-base">→</span>
          <span>Tilbake til Artikler</span>
        </button>
      </header>
      <main className="flex-1 grid place-items-center p-8">
        <div className="max-w-md text-center space-y-3" data-testid="empty-velg-artikkel">
          <div className="text-4xl" aria-hidden>✎</div>
          <h1 className="text-xl font-semibold text-slate-900">Velg en artikkel for å begynne</h1>
          <p className="text-sm text-slate-500">
            Editoren krever en ekte artikkel. Åpne en artikkel fra listen for å redigere innhold,
            kvalitets-AI og svakhets-flagg.
          </p>
        </div>
      </main>
    </div>
  );
}

type AiPanelProps = {
  articleId: string;
  currentTittel: string;
  onClose: () => void;
  onApplyHeadline: (text: string) => void;
  onApplyParagraph: (text: string) => void;
  onApplySeo: (text: string) => void;
};

function AiSuggestPanel({ articleId, currentTittel, onClose, onApplyHeadline, onApplyParagraph, onApplySeo }: AiPanelProps) {
  const [field, setField] = useState<ArticleSuggestionField>("paragraph");
  const [prompt, setPrompt] = useState<string>("");
  const sug = useArticleSuggestions(articleId);

  useEffect(() => {
    if (!prompt && currentTittel) setPrompt(currentTittel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isBusy = sug.status === "loading" || sug.status === "streaming";
  const tabs: { id: ArticleSuggestionField; label: string }[] = [
    { id: "headline", label: "Tittel" },
    { id: "seo", label: "SEO" },
    { id: "paragraph", label: "Avsnitt" },
  ];

  const apply = () => {
    if (!sug.text) return;
    if (field === "headline") onApplyHeadline(sug.text);
    else if (field === "seo") onApplySeo(sug.text);
    else onApplyParagraph(sug.text);
  };

  return (
    <aside
      className="w-[320px] bg-white border-r border-slate-200 overflow-auto p-4 space-y-3"
      data-testid="panel-ai-suggest"
    >
      <div className="flex items-center justify-between">
        <div className="text-[11px] tracking-wider text-slate-500 uppercase">AI-skriv</div>
        <button
          onClick={onClose}
          className="text-[11px] text-slate-500 hover:text-slate-900"
          data-testid="btn-ai-lukk"
        >
          Lukk
        </button>
      </div>

      <div className="flex gap-1" data-testid="ai-tabs">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setField(tab.id)}
            className={`flex-1 text-[12px] rounded px-2 py-1 border ${field === tab.id ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"}`}
            data-testid={`btn-ai-tab-${tab.id}`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={3}
        placeholder="Beskriv hva du vil ha …"
        className="w-full text-[13px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-slate-300"
        data-testid="input-ai-prompt"
      />

      <div className="flex gap-2">
        <button
          onClick={() => sug.request({ field, prompt }).catch(() => {})}
          disabled={!prompt.trim() || isBusy}
          className="flex-1 text-[12px] bg-slate-900 text-white rounded px-3 py-1.5 hover:bg-slate-800 disabled:opacity-50"
          data-testid="btn-ai-generer"
        >
          {isBusy ? "Genererer …" : "Generer forslag"}
        </button>
        {sug.status !== "idle" && (
          <button
            onClick={() => sug.reset()}
            className="text-[12px] border border-slate-200 rounded px-2 py-1.5 hover:bg-slate-50"
            data-testid="btn-ai-nullstill"
          >
            Nullstill
          </button>
        )}
      </div>

      {sug.status === "error" && (
        <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1.5" data-testid="text-ai-feil">
          {sug.error ?? "AI-feil"}
        </div>
      )}

      {(sug.status === "streaming" || sug.status === "done" || (sug.status === "loading" && sug.text)) && (
        <div className="space-y-2" data-testid="ai-resultat">
          <div className="text-[13px] text-slate-800 whitespace-pre-wrap border border-slate-200 rounded p-2 bg-slate-50 min-h-[60px]" data-testid="text-ai-forslag">
            {sug.text || "…"}
            {sug.status === "streaming" && <span className="text-slate-400">▍</span>}
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span data-testid="text-ai-meta">
              {sug.cached
                ? "Cache-treff"
                : sug.ttftMs != null
                ? `Første tegn ${sug.ttftMs} ms${sug.latencyMs != null ? ` • ferdig ${sug.latencyMs} ms` : ""}`
                : sug.latencyMs != null
                ? `${sug.latencyMs} ms`
                : ""}
            </span>
            <button
              onClick={apply}
              disabled={!sug.text || isBusy}
              className="text-[12px] bg-emerald-600 text-white rounded px-2 py-1 hover:bg-emerald-700 disabled:opacity-50"
              data-testid="btn-ai-bruk"
            >
              Bruk
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}

function EditorBody({ onClose, record }: { onClose: () => void; record: ArtikkelRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r = record;
  const { user: innloggetBruker } = useAdminMe();
  const innloggetNavn = innloggetBruker?.name ?? "—";

  const realArticleQ = useArticle(r.id);
  const qualityQ = useArticleQuality(r.id);

  const seedAvsnitt = useMemo<string[]>(() => {
    const a = realArticleQ.data;
    if (!a) return [];
    if (a.content) {
      return a.content
        .split(/\n\n+/)
        .map((p) => p.trim())
        .filter(Boolean);
    }
    if (a.excerpt) return [a.excerpt];
    return [""];
  }, [realArticleQ.data]);

  const quality: ArticleQuality | null = qualityQ.data ?? null;
  const dashOffset = `${quality?.qualityScore ?? 0} 100`;
  const tone = quality?.qualityTone ?? "low";
  const weaknesses = quality?.weaknesses ?? [];

  const historikkNokkel = `artikkel-historikk:${r.id}`;
  const forfatterNavn = r.forfatter ?? innloggetNavn;

  const [tittel, setTittel] = useState<string>(r.tittel);
  const [avsnitt, setAvsnitt] = useState<string[]>([]);
  const [aiPanelOpen, setAiPanelOpen] = useState<boolean>(false);
  const [sistLagret, setSistLagret] = useState<string>(formatLastSaved(quality?.lastSavedAt ?? null));
  const [dirty, setDirty] = useState<boolean>(false);
  const [hasLocalDraft, setHasLocalDraft] = useState<boolean>(false);
  const [lagringsFeil, setLagringsFeil] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { state: apiState, mutate, reset } = useMockApiMutation<unknown>("articles", r.id);

  const apiTittelFeil =
    apiState.status === "error" ? apiState.fieldErrors.tittel ?? null : null;
  const apiAvsnittFeil =
    apiState.status === "error" ? apiState.fieldErrors.avsnitt ?? null : null;
  const apiGenerellFeil =
    apiState.status === "error"
      ? apiState.fieldErrors._root ??
        (Object.keys(apiState.fieldErrors).length === 0 ? apiState.message : null)
      : null;

  // Last lagret utkast fra serveren for denne artikkel-id-en. Andre brukere
  // som åpner samme artikkel ser samme utkast.
  useEffect(() => {
    let avbrutt = false;
    setDirty(false);
    setLagringsFeil(null);
    loadArticleDraft(r.id).then((lagret) => {
      if (avbrutt) return;
      if (lagret) {
        setTittel(lagret.utkast.tittel);
        setAvsnitt(lagret.utkast.avsnitt);
        if (lagret.meta?.tid) setSistLagret(lagret.meta.tid);
        setHasLocalDraft(true);
      } else {
        setTittel(r.tittel);
        setAvsnitt(seedAvsnitt);
        setSistLagret(formatLastSaved(quality?.lastSavedAt ?? null));
        setHasLocalDraft(false);
      }
    });
    reset();
    return () => {
      avbrutt = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id, reset]);

  // Når artikkel-data eller kvalitets-data lastes ferdig etter mount —
  // synk inn dem hvis brukeren ikke har et lokalt utkast eller usavede
  // endringer som vil bli overskrevet.
  useEffect(() => {
    if (hasLocalDraft || dirty) return;
    if (seedAvsnitt.length > 0 && avsnitt.length === 0) {
      setAvsnitt(seedAvsnitt);
    }
    if (quality?.lastSavedAt) {
      setSistLagret(formatLastSaved(quality.lastSavedAt));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedAvsnitt, quality?.lastSavedAt, hasLocalDraft, dirty]);

  const lagreNa = async (nyTittel: string, nyttAvsnitt: string[]) => {
    const tid = nowHM();
    const ok = await saveArticleDraft(r.id, {
      utkast: { tittel: nyTittel, avsnitt: nyttAvsnitt },
      meta: { tid },
    });
    if (!ok) {
      setLagringsFeil("Kunne ikke lagre utkast på server — endringer er kun i minnet.");
      return;
    }
    const tidligere = loadJSON<ArtikkelHistorikkEntry[]>(historikkNokkel, []);
    const ny: ArtikkelHistorikkEntry = {
      tid: nowDateTime(),
      ts: nowTs(),
      av: forfatterNavn,
      tittel: nyTittel,
      ord: ordTeller(nyttAvsnitt),
    };
    const oppdatert = [...tidligere, ny].slice(-MAX_HISTORIKK);
    saveJSON(historikkNokkel, oppdatert);
    setLagringsFeil(null);
    setSistLagret(tid);
    setDirty(false);
    setHasLocalDraft(true);

    await mutate("PUT", {
      tittel: nyTittel,
      avsnitt: nyttAvsnitt,
      sistLagret: tid,
    });
  };

  // Debounced auto-lagring 800 ms etter siste endring.
  useEffect(() => {
    if (!dirty) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => lagreNa(tittel, avsnitt), 800);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tittel, avsnitt, dirty]);

  const oppdaterTittel = (v: string) => {
    setTittel(v);
    setDirty(true);
  };
  const oppdaterAvsnitt = (i: number, v: string) => {
    setAvsnitt((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
    setDirty(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col" style={{ fontFamily: "Inter, system-ui, sans-serif" }} data-testid="page-artikkel-editor">
      <header className="h-14 bg-white border-b border-slate-200 flex items-center px-4 gap-4">
        <button onClick={onClose} className="text-sm text-slate-600 hover:text-slate-900 flex items-center gap-2" data-testid="btn-tilbake">
          <span className="inline-block rotate-180 text-base">→</span>
          <span>{"Tilbake til Artikler"}</span>
        </button>
        <div className="flex-1 flex items-center gap-3 max-w-3xl">
          <input
            type="text"
            value={tittel}
            onChange={(e) => oppdaterTittel(e.target.value)}
            className="flex-1 text-[15px] font-medium text-slate-900 border-0 focus:outline-none focus:ring-1 focus:ring-slate-300 rounded px-2 py-1"
            data-testid="input-tittel"
          />
          {r.status && (
            <span className={`text-[11px] px-2 py-0.5 rounded-full ${statusPillTone(r.status)}`} data-testid="pill-status">
              {r.status}
            </span>
          )}
          <span className="text-[11px] text-slate-500 flex items-center gap-1" data-testid="text-lagret">
            {lagringsFeil ? (
              <>
                <span className="text-rose-600">●</span> {lagringsFeil}
              </>
            ) : dirty ? (
              <>
                <span className="text-amber-600">●</span> Lagrer …
              </>
            ) : (
              <>
                <span className="text-emerald-600">✓</span> Lagret {sistLagret}
              </>
            )}
          </span>
        </div>
      </header>

      {(apiTittelFeil || apiAvsnittFeil || apiGenerellFeil) && (
        <div className="px-4 py-2 bg-rose-50 border-b border-rose-200" data-testid="banner-api-feil">
          <ul className="text-[12px] text-rose-700 space-y-0.5">
            {apiTittelFeil && <li data-testid="text-tittel-feil">Tittel: {apiTittelFeil}</li>}
            {apiAvsnittFeil && <li data-testid="text-avsnitt-feil">Innhold: {apiAvsnittFeil}</li>}
            {apiGenerellFeil && <li>{apiGenerellFeil}</li>}
          </ul>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        <aside className="w-12 bg-white border-r border-slate-200 flex flex-col items-center py-4 gap-1.5">
          {verktoy.map((v) => (
            <button
              key={v.id}
              title={v.navn}
              onClick={() => {
                if (v.id === "ai") setAiPanelOpen((o) => !o);
              }}
              className="w-8 h-8 grid place-items-center rounded text-[12px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              data-testid={`btn-tool-${v.id}`}
            >
              {v.ikon}
            </button>
          ))}
        </aside>

        {aiPanelOpen && (
          <AiSuggestPanel
            articleId={r.id}
            currentTittel={tittel}
            onClose={() => setAiPanelOpen(false)}
            onApplyHeadline={(text) => {
              oppdaterTittel(text);
              setAiPanelOpen(false);
            }}
            onApplyParagraph={(text) => {
              setAvsnitt((prev) => [...prev, text]);
              setDirty(true);
              setAiPanelOpen(false);
            }}
            onApplySeo={(text) => {
              setAvsnitt((prev) => [text, ...prev]);
              setDirty(true);
              setAiPanelOpen(false);
            }}
          />
        )}

        <main className="flex-1 overflow-auto bg-slate-50">
          <div className="max-w-3xl mx-auto py-12 px-12 bg-white min-h-full shadow-sm border-x border-slate-200">
            <article className="prose prose-slate max-w-none space-y-1" data-testid="article-body">
              {avsnitt.length === 0 ? (
                <p className="text-sm text-slate-400" data-testid="text-loading-content">
                  {realArticleQ.isLoading ? "Henter artikkel …" : "Tom artikkel — begynn å skrive."}
                </p>
              ) : (
                avsnitt.map((p, i) => (
                  <textarea
                    key={i}
                    value={p}
                    onChange={(e) => oppdaterAvsnitt(i, e.target.value)}
                    rows={Math.max(2, Math.ceil(p.length / 80))}
                    className={`block w-full text-base text-slate-800 leading-relaxed bg-transparent border-0 focus:outline-none focus:ring-1 focus:ring-slate-300 rounded px-1 py-1 resize-none${i > 0 ? " mt-3" : ""}`}
                    data-testid={`paragraph-${i}`}
                  />
                ))
              )}
            </article>
          </div>
        </main>

        <aside className="w-[320px] bg-white border-l border-slate-200 overflow-auto p-5 space-y-5" data-testid="panel-kvalitet">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-3">Kvalitets-AI</div>
            {qualityQ.isLoading ? (
              <div className="text-[12px] text-slate-500" data-testid="text-kvalitet-laster">Henter kvalitets-data …</div>
            ) : qualityQ.isError ? (
              <div className="text-[12px] text-rose-600" data-testid="text-kvalitet-feil">Kunne ikke hente kvalitets-data.</div>
            ) : (
              <div className="flex items-center gap-4">
                <div className="relative w-16 h-16">
                  <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
                    <circle cx="18" cy="18" r="15.9" fill="none" stroke="#e2e8f0" strokeWidth="3" />
                    <circle cx="18" cy="18" r="15.9" fill="none" stroke={donutColor(tone)} strokeWidth="3" strokeDasharray={dashOffset} strokeLinecap="round" />
                  </svg>
                  <div className="absolute inset-0 grid place-items-center text-base font-semibold text-slate-900 tabular-nums" data-testid="text-kvalitet-score">
                    {typeof quality?.qualityScore === "number" ? quality.qualityScore : "—"}
                  </div>
                </div>
                <div className="flex-1">
                  <div className={`text-sm font-semibold ${kvalitetTextClass(tone)}`} data-testid="text-kvalitet-tekst">
                    {quality?.qualityText ?? "Ikke analysert"}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {weaknesses.length === 0
                      ? "Ingen svakheter funnet."
                      : `${weaknesses.length} ${weaknesses.length === 1 ? "punkt" : "punkter"} funnet`}
                  </div>
                </div>
              </div>
            )}
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Svakheter</div>
            {qualityQ.isLoading ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-svakheter-laster">
                Henter svakhets-flagg …
              </div>
            ) : weaknesses.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-svakheter-tom">
                {"Ingen svakheter funnet på denne artikkelen."}
              </div>
            ) : (
              <ul className="space-y-2">
                {weaknesses.map((s, i) => (
                  <li key={i} className={`rounded-md border p-3 ${alvorTone[s.alvor]}`} data-testid={`svakhet-${i}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{s.tittel}</div>
                        <div className="text-[11px] mt-0.5 opacity-80">{s.sub}</div>
                      </div>
                    </div>
                    {s.alvor !== "ok" && (
                      <button className="mt-2 text-[11px] font-medium bg-white border border-slate-200 text-slate-800 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-fiks-ai-${i}`}>
                        ✎ Fiks med AI
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <footer className="h-14 bg-white border-t border-slate-200 flex items-center justify-between px-4">
        <div className="text-[11px] text-slate-500" data-testid="text-redigert-av">Ditt Produkt — Innhold & SEO — Sist redigert av {r.forfatter ?? innloggetNavn}</div>
        <div className="flex items-center gap-2">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-forhandsvis">{"Forhåndsvis"}</button>
          <button onClick={() => lagreNa(tittel, avsnitt)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-lagre-utkast">{"Lagre utkast"}</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-publiser">Publiser</button>
        </div>
      </footer>
    </div>
  );
}

export function ArtikkelEditorFullskjermOverlay({ onClose, record }: { onClose: () => void; record?: ArtikkelRecord }) {
  const isUuid = !!record && UUID_RE.test(record.id);
  return (
    <div className="fixed inset-0 z-50 bg-slate-50" data-testid="overlay-artikkel-editor">
      {isUuid && record ? (
        <EditorBody onClose={onClose} record={record} />
      ) : (
        <EmptyState onClose={onClose} />
      )}
    </div>
  );
}

export default function ArtikkelEditorFullskjerm() {
  return <EmptyState onClose={() => {}} />;
}
