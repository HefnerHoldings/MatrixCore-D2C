import { useEffect, useState } from "react";

import { useTranslation } from "react-i18next";
export type DemoRolle = "admin" | "bruker";

const FULL_KEY = "rt-hub-mockup:v1:demo:rolle";
const ENDRET_EVENT = "demo-rolle-endret";

function lesRolle(): DemoRolle {
  if (typeof window === "undefined") return "admin";
  try {
    const raw = window.localStorage.getItem(FULL_KEY);
    if (!raw) return "admin";
    const parsed = JSON.parse(raw);
    return parsed === "bruker" ? "bruker" : "admin";
  } catch {
    return "admin";
  }
}

function skrivRolle(r: DemoRolle): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(FULL_KEY, JSON.stringify(r));
  } catch {
    /* ignorer — quota / privatmodus */
  }
}

export function useDemoRolle(): [DemoRolle, (r: DemoRolle) => void] {
  const [rolle, setRolle] = useState<DemoRolle>(() => lesRolle());

  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key === FULL_KEY && e.newValue) {
        try {
          setRolle(JSON.parse(e.newValue) as DemoRolle);
        } catch {
          /* ignorer */
        }
      }
    }
    function onCustom(e: Event) {
      const detail = (e as CustomEvent<DemoRolle>).detail;
      if (detail === "admin" || detail === "bruker") setRolle(detail);
    }
    window.addEventListener("storage", onStorage);
    window.addEventListener(ENDRET_EVENT, onCustom);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(ENDRET_EVENT, onCustom);
    };
  }, []);

  const sett = (r: DemoRolle) => {
    setRolle(r);
    skrivRolle(r);
    window.dispatchEvent(new CustomEvent<DemoRolle>(ENDRET_EVENT, { detail: r }));
  };

  return [rolle, sett];
}

export function DemoRolleToggle({ navaerendeBruker }: { navaerendeBruker: string }) {
  const [rolle, setRolle] = useDemoRolle();
  const erAdmin = rolle === "admin";
  return (
    <div
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[60] pointer-events-auto"
      data-testid="demo-rolle-toggle"
    >
      <div className="flex items-center gap-2 rounded-full bg-white/95 backdrop-blur shadow-lg border border-slate-200 pl-3 pr-1 py-1 text-[11px] text-slate-600">
        <span className="font-medium text-slate-700">Demo-rolle</span>
        <span className="text-slate-400">·</span>
        <span className="text-slate-500" data-testid="text-demo-bruker">
          {navaerendeBruker}
        </span>
        <div
          role="tablist"
          className="ml-1 flex items-center bg-slate-100 rounded-full p-0.5"
          aria-label={t("_demoRolle:velgDemoRolle")}
        >
          <button
            type="button"
            role="tab"
            aria-selected={erAdmin}
            onClick={() => setRolle("admin")}
            title={t("_demoRolle:adminSerRedigerOgSlett")}
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
              erAdmin
                ? "bg-slate-900 text-white shadow"
                : "text-slate-600 hover:text-slate-900"
            }`}
            data-testid="btn-rolle-admin"
          >
            Admin
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!erAdmin}
            onClick={() => setRolle("bruker")}
            title="Vanlig bruker kan kun redigere sine egne notater."
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
              !erAdmin
                ? "bg-slate-900 text-white shadow"
                : "text-slate-600 hover:text-slate-900"
            }`}
            data-testid="btn-rolle-bruker"
          >
            Vanlig bruker
          </button>
        </div>
      </div>
      <div
        className="mt-1 text-center text-[10px] text-slate-500"
        data-testid="text-demo-rolle-hjelp"
      >
        {erAdmin
          ? t("_demoRolle:adminRedigerOgSlettVises")
          : `Vanlig bruker: kun «${navaerendeBruker}» sine egne notater kan redigeres.`}
      </div>
    </div>
  );
}

export function LaastForklaring({
  forfatter,
  testid,
}: {
  forfatter: string;
  testid: string;
}) {
  return (
    <div
      className="flex items-center gap-1 text-[11px] text-slate-400"
      title={`Skrevet av ${forfatter}. Bare forfatteren eller en admin kan redigere eller slette dette.`}
      data-testid={testid}
    >
      <span aria-hidden>!</span>
      <span>{t("_demoRolle:laastSkrevet")} {forfatter}</span>
    </div>
  );
}
