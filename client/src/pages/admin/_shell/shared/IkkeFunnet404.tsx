import { Trans, useTranslation } from "react-i18next";

const FORSLAG_IDS = ["sentralpanel", "ordreRt10847", "hjelpsenter"] as const;
const FORSLAG_TESTID: Record<(typeof FORSLAG_IDS)[number], string> = {
  sentralpanel: "sentralpanel",
  ordreRt10847: "ordre-rt-10847",
  hjelpsenter: "hjelpsenter",
};

export default function IkkeFunnet404() {
  const { t } = useTranslation();
  const path = "/admin/ordre/RT-99999";
  return (
    <div className="min-h-screen bg-white grid place-items-center px-6 py-10" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="w-full max-w-[560px] text-center">
        <div className="flex justify-center">
          <span className="w-9 h-9 rounded-md bg-slate-900 text-white grid place-items-center text-base" aria-hidden>◧</span>
        </div>

        <div className="text-7xl font-light text-slate-300 tabular-nums mt-8" data-testid="text-404">{t("notFound404.code")}</div>

        <h1 className="mt-2 text-[20px] font-semibold text-slate-900">{t("notFound404.title")}</h1>
        <p className="text-sm text-slate-500 mt-2 leading-relaxed">
          <Trans
            i18nKey="notFound404.description"
            values={{ path }}
            components={[<span key="0" className="font-mono text-slate-700" />]}
          />
        </p>

        <div className="mt-5 mx-auto inline-block bg-slate-50 border border-slate-200 rounded-md px-3 py-2 font-mono text-[12px] text-slate-700" data-testid="text-url-path">
          {path}
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          <button className="text-sm bg-slate-900 hover:bg-black text-white rounded-md px-4 py-2" data-testid="btn-tilbake-sentralpanel">{t("notFound404.backToDashboard")}</button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50 flex items-center gap-1.5" data-testid="btn-sok-admin">
            <span>{t("notFound404.searchAdmin")}</span>
            <span aria-hidden>⌕</span>
          </button>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-2 hover:bg-slate-50 flex items-center gap-1.5" data-testid="btn-kontakt-support">
            <span>{t("notFound404.contactSupport")}</span>
            <span aria-hidden>✉</span>
          </button>
        </div>

        <div className="mt-10 text-left">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">{t("notFound404.didYouMean")}</div>
          <ul className="border border-slate-200 rounded-md divide-y divide-slate-100 bg-white">
            {FORSLAG_IDS.map((key) => (
              <li key={key}>
                <button
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-slate-50 text-left"
                  data-testid={`link-forslag-${FORSLAG_TESTID[key]}`}
                >
                  <div>
                    <div className="text-sm text-slate-800 font-medium">{t(`notFound404.suggestions.${key}.label`)}</div>
                    <div className="text-[11px] text-slate-500">{t(`notFound404.suggestions.${key}.sub`)}</div>
                  </div>
                  <span className="text-slate-400 text-sm" aria-hidden>→</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-10 text-[11px] text-slate-400 font-mono" data-testid="text-build-info">
          {t("notFound404.buildInfo")}
        </div>
      </div>
    </div>
  );
}
