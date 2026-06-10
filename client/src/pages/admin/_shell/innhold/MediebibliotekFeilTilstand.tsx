import { NerveShell, ACCENTS, innholdNav } from "../shared/_shell";

import { useTranslation } from "react-i18next";
const accent = ACCENTS.violet;


const tomFaner = ["Bilder", "Video", "Dokumenter"];

export default function MediebibliotekFeilTilstand() {
  const { t } = useTranslation();
  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Mediebibliotek"]}
      pageTitle="Mediebibliotek"
      pageSubtitle="Object Storage er midlertidig utilgjengelig"
      nav={innholdNav("media")}
      accent={accent}
    >
      <div className="grid place-items-center py-6">
        <div className="bg-rose-50 border border-rose-200 rounded-lg p-8 max-w-2xl w-full" data-testid="card-feil-tilstand">
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded bg-rose-500 text-white grid place-items-center text-xl font-bold shrink-0">!</div>
            <div className="flex-1">
              <div className="text-lg font-semibold text-rose-900" data-testid="text-feil-tittel">Kunne ikke laste mediefiler</div>
              <div className="text-sm text-rose-800 mt-1.5 leading-relaxed">
                Object Storage svarer ikke (timeout etter 30s). Vi har varslet driftsteamet automatisk.
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 text-[12px]">
                <div className="bg-white border border-rose-100 rounded px-3 py-2">
                  <div className="text-[10px] tracking-wider text-rose-600 uppercase mb-1">Korrelasjons-ID</div>
                  <div className="font-mono text-rose-900" data-testid="text-korrelasjons-id">incident-2026-04-25-a8f3-c012</div>
                </div>
                <div className="bg-white border border-rose-100 rounded px-3 py-2">
                  <div className="text-[10px] tracking-wider text-rose-600 uppercase mb-1">Siste vellykket sync</div>
                  <div className="font-medium text-rose-900">i dag 12:14</div>
                </div>
              </div>
              <div className="flex gap-2 mt-5">
                <button className="text-sm bg-rose-600 text-white rounded-md px-4 py-2 hover:bg-rose-700" data-testid="btn-prov-paa-nytt">{t("mediebibliotekFeil.retryAgain")}</button>
                <button className="text-sm border border-rose-300 text-rose-800 rounded-md px-4 py-2 hover:bg-rose-100" data-testid="btn-kontakt-support">Kontakt support ✉</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg border border-slate-200 p-5 opacity-50" data-testid="hint-tomme-faner">
        <div className="text-[10px] tracking-wider text-slate-400 uppercase mb-3">Hva som mangler</div>
        <div className="flex gap-2 mb-4">
          {tomFaner.map((f, i) => (
            <div key={f} className="text-[12px] px-3 py-1.5 rounded-full border border-slate-200 text-slate-400" data-testid={`tom-fane-${i}`}>
              {f} <span className="text-slate-300">(0)</span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="rounded border border-dashed border-slate-200 bg-slate-50" style={{ aspectRatio: "16 / 9" }} />
          ))}
        </div>
      </div>
    </NerveShell>
  );
}
