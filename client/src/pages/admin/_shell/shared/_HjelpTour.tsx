import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useEscClose } from "./_shell";

type NavItem = { labelKey: string; icon: string; highlighted?: boolean };

const navSections: { labelKey: "overview" | "sales" | "marketing" | "content"; items: NavItem[] }[] = [
  {
    labelKey: "overview",
    items: [
      { labelKey: "dashboard", icon: "⌂" },
      { labelKey: "reports", icon: "≡" },
    ],
  },
  {
    labelKey: "sales",
    items: [
      { labelKey: "orders", icon: "$" },
      { labelKey: "subscriptions", icon: "↻" },
      { labelKey: "refunds", icon: "↶" },
    ],
  },
  {
    labelKey: "marketing",
    items: [
      { labelKey: "marketplace", icon: "◎", highlighted: true },
      { labelKey: "ads", icon: "★" },
      { labelKey: "audiences", icon: "◐" },
    ],
  },
  {
    labelKey: "content",
    items: [
      { labelKey: "contentStudio", icon: "◧" },
      { labelKey: "mediaLibrary", icon: "▦" },
    ],
  },
];

type StegLayout = {
  spotTop: number;
  spotIkon: string;
  popTop: number;
  stepKey: "1" | "2" | "3" | "4" | "5" | "6" | "7";
};

// 7 steg som peker på utvalgte sidebar-elementer i bakgrunns-mockupen.
// Spotlight-/popover-koordinater holder seg innenfor venstre sidebar (y-offset
// regnes fra topp av viewport — sidebar starter etter 48px topp-bar).
const STEG: StegLayout[] = [
  { spotTop: 90,  spotIkon: "⌂", popTop: 64,  stepKey: "1" },
  { spotTop: 124, spotIkon: "≡", popTop: 98,  stepKey: "2" },
  { spotTop: 188, spotIkon: "$", popTop: 162, stepKey: "3" },
  { spotTop: 286, spotIkon: "◎", popTop: 260, stepKey: "4" },
  { spotTop: 320, spotIkon: "★", popTop: 294, stepKey: "5" },
  { spotTop: 388, spotIkon: "◧", popTop: 362, stepKey: "6" },
  { spotTop: 422, spotIkon: "▦", popTop: 396, stepKey: "7" },
];

export default function HjelpTour({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [steg, setSteg] = useState(0);
  useEscClose(onClose);

  // Lås body-scroll mens overlay er åpen så bakgrunnen ikke skroller bak.
  useEffect(() => {
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, []);

  const aktiv = STEG[steg];
  const erFørste = steg === 0;
  const erSiste = steg === STEG.length - 1;

  const neste = () => {
    if (erSiste) {
      onClose();
      return;
    }
    setSteg((s) => s + 1);
  };
  const tilbake = () => {
    if (erFørste) return;
    setSteg((s) => s - 1);
  };

  return (
    <div className="fixed inset-0 z-50" style={{ fontFamily: "Inter, system-ui, sans-serif" }} data-testid="overlay-hjelp-tour">
      <div className="absolute inset-0 opacity-40 pointer-events-none">
        <div className="h-12 bg-zinc-900" />
        <div className="flex">
          <div className="w-60 bg-white border-r border-slate-200 min-h-screen p-3 space-y-4">
            {navSections.map((s) => (
              <div key={s.labelKey}>
                <div className="text-[10px] tracking-wider text-slate-400 px-2 mb-1">{t(`helpTour.nav.${s.labelKey}`)}</div>
                <ul className="space-y-0.5">
                  {s.items.map((it) => (
                    <li
                      key={it.labelKey}
                      className="px-2 py-1.5 rounded text-[13px] text-slate-700 flex items-center gap-2"
                    >
                      <span className="w-4 text-center text-slate-500">{it.icon}</span>
                      <span>{t(`helpTour.nav.${it.labelKey}`)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="flex-1 p-8 space-y-3">
            <div className="h-7 w-72 bg-slate-200 rounded" />
            <div className="h-4 w-96 bg-slate-100 rounded" />
            <div className="grid grid-cols-4 gap-3 mt-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-20 bg-white rounded border border-slate-200" />
              ))}
            </div>
            <div className="bg-white rounded border border-slate-200 mt-3 h-64" />
          </div>
        </div>
      </div>

      <div className="absolute inset-0 bg-black/55" onClick={onClose} data-testid="backdrop-hjelp-tour" />

      <div
        className="absolute z-10 left-[80px] w-[200px] h-[36px] rounded-md ring-2 ring-amber-400 transition-all duration-200"
        style={{ top: aktiv.spotTop, boxShadow: "0 0 0 9999px rgba(0,0,0,0.55), 0 0 24px 6px rgba(251,191,36,0.55)" }}
        data-testid="spotlight-tour"
      >
        <div className="bg-amber-50/95 rounded-md px-2.5 py-1.5 flex items-center gap-2 h-full border border-amber-300">
          <span className="w-4 text-center text-amber-700">{aktiv.spotIkon}</span>
          <span className="text-[13px] font-semibold text-slate-800">{t(`helpTour.steps.${aktiv.stepKey}.spot`)}</span>
        </div>
      </div>

      <div
        className="absolute z-20 left-[300px] w-[340px] bg-white rounded-lg shadow-2xl border border-slate-200 transition-all duration-200"
        style={{ top: aktiv.popTop }}
        data-testid="popover-tour-step"
      >
        <div className="absolute -left-2 top-6 w-4 h-4 bg-white border-l border-b border-slate-200 rotate-45" />
        <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] tracking-wider text-amber-600 font-semibold">{t("helpTour.label")}</div>
            <div className="text-[15px] font-semibold text-slate-900 mt-0.5" data-testid="text-tour-title">{t(`helpTour.steps.${aktiv.stepKey}.title`)}</div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-lg leading-none px-1"
            aria-label={t("helpTour.ariaClose")}
            data-testid="btn-lukk-tour"
          >
            ×
          </button>
        </div>
        <div className="px-4 py-3 text-[13px] text-slate-600">
          {t(`helpTour.steps.${aktiv.stepKey}.text`)}
        </div>
        <div className="px-4 pt-1 pb-3">
          <div className="flex items-center justify-between">
            <div className="text-[11px] text-slate-500" data-testid="text-tour-step">{t("helpTour.step", { current: steg + 1, total: STEG.length })}</div>
            <div className="flex items-center gap-1.5" data-testid="dots-tour-progress">
              {STEG.map((_, i) => (
                <span
                  key={i}
                  className={`w-1.5 h-1.5 rounded-full ${i <= steg ? "bg-amber-500" : "bg-slate-200"}`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/60 rounded-b-lg flex items-center justify-between">
          <button onClick={onClose} className="text-[12px] text-slate-500 hover:underline" data-testid="link-hopp-over-tour">{t("helpTour.skip")}</button>
          <div className="flex items-center gap-2">
            <button
              onClick={tilbake}
              disabled={erFørste}
              className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              data-testid="btn-tour-tilbake"
            >
              {t("helpTour.back")}
            </button>
            <button
              onClick={neste}
              className="text-[12px] bg-amber-500 text-white rounded-md px-3 py-1.5 hover:bg-amber-600"
              data-testid="btn-tour-neste"
            >
              {erSiste ? t("helpTour.finish") : t("helpTour.next")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
