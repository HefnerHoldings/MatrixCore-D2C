import { useMemo, useState } from "react";
import { useToast } from "@/hooks/use-toast";

import { useTranslation } from "react-i18next";
type StepState = "done" | "active" | "todo";

type StepDef = {
  id: number;
  label: string;
  glyph: string;
  title: string;
  description: string;
  nextLabel: string;
};

const STEP_DEFS: StepDef[] = [
  {
    id: 1,
    label: "Koble Shopify",
    glyph: "●",
    title: "Koble Shopify-butikken din",
    description:
      "Vi henter produkter, ordre og kunder direkte fra Shopify. Du finner Admin-API-token under Apps → Develop apps i din Shopify-konto.",
    {t("onboardingVeiviser:nextLabelNesteImporterProdukter")}
  },
  {
    id: 2,
    label: t("onboardingVeiviser:importerProdukter"),
    glyph: "◯",
    title: "Importer produktene dine",
    description:
      "Vi henter alle aktive produkter fra Shopify og speiler dem inn i MatrixCORE. Du kan velge hva som skal synkroniseres automatisk videre.",
    nextLabel: "Neste — Sett brand →",
  },
  {
    id: 3,
    label: t("onboardingVeiviser:settBrand"),
    glyph: "◯",
    title: t("onboardingVeiviser:velgBrandUttrykk"),
    description:
      "Last opp logo, velg hovedfarge og typografi. MatrixCORE bruker dette i e-post-maler, kvitteringer og kundeportalen.",
    nextLabel: "Neste — Inviter team →",
  },
  {
    id: 4,
    label: "Inviter team",
    glyph: "◯",
    title: "Inviter team-medlemmene dine",
    description:
      t("onboardingVeiviser:leggTilKollegaerPaaE"),
    nextLabel: t("onboardingVeiviser:fullfoerOppsett"),
  },
];

export default function OnboardingVeiviser() {
  const { toast } = useToast();
  const [activeStep, setActiveStep] = useState(1);
  const [completed, setCompleted] = useState<number[]>([]);
  const [shopifyDomain, setShopifyDomain] = useState("royal-tan.myshopify.com");
  const [adminToken, setAdminToken] = useState("EKSEMPEL-TOKEN-IKKE-EKTE");
  const webhookUrl = "https://api.eksempel.no/webhooks/shopify-orders-create";

  type ConnState = "idle" | "testing" | "ok" | "error";
  const [conn, setConn] = useState<ConnState>("ok");

  const stepStates: Record<number, StepState> = useMemo(() => {
    const result: Record<number, StepState> = {} as Record<number, StepState>;
    for (const s of STEP_DEFS) {
      if (completed.includes(s.id)) result[s.id] = "done";
      else if (s.id === activeStep) result[s.id] = "active";
      else result[s.id] = "todo";
    }
    return result;
  }, [activeStep, completed]);

  const current = STEP_DEFS.find((s) => s.id === activeStep) ?? STEP_DEFS[0];
  const progressPct = Math.round(
    ((completed.length + (completed.includes(activeStep) ? 0 : 0.5)) / STEP_DEFS.length) * 100,
  );

  const goToStep = (id: number) => {
    if (id < 1 || id > STEP_DEFS.length) return;
    setActiveStep(id);
  };

  const handleTestConnection = () => {
    if (!shopifyDomain.trim() || !adminToken.trim()) {
      setConn("error");
      toast({
        title: "Mangler felt",
        description: t("onboardingVeiviser:fyllInnBaadeDomeneOg"),
        variant: "destructive",
      });
      return;
    }
    setConn("testing");
    setTimeout(() => {
      setConn("ok");
      toast({
        title: "Tilkobling OK",
        description: "Fant 1 600 produkter og 248 ordre i Shopify-butikken.",
      });
    }, 700);
  };

  const handleNext = () => {
    if (activeStep === 1 && conn !== "ok") {
      toast({
        title: t("onboardingVeiviser:testTilkoblingenFoerst"),
        description: t("onboardingVeiviser:viMaaVerifisereShopifyTilkoblingen"),
        variant: "destructive",
      });
      return;
    }
    setCompleted((prev) => (prev.includes(activeStep) ? prev : [...prev, activeStep]));
    if (activeStep === STEP_DEFS.length) {
      toast({
        title: t("onboardingVeiviser:onboardingFullfoert"),
        description: t("onboardingVeiviser:duErKlarTilAa"),
      });
      return;
    }
    goToStep(activeStep + 1);
  };

  const handleBack = () => {
    if (activeStep === 1) {
      toast({ title: t("onboardingVeiviser:duErPaaFoersteSteg") });
      return;
    }
    goToStep(activeStep - 1);
  };

  const handleSkip = () => {
    toast({
      title: t("onboardingVeiviser:hoppetOverForNaa"),
      description: "Du kan fortsette oppsettet senere fra MatrixCORE-dashbordet.",
    });
  };

  return (
    <div className="min-h-screen flex bg-white" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <aside className="w-[320px] shrink-0 bg-slate-50 border-r border-slate-200 flex flex-col">
        <div className="px-6 py-6 border-b border-slate-200 flex items-center gap-2.5">
          <span className="w-7 h-7 rounded-md bg-slate-900 text-white grid place-items-center text-sm" aria-hidden>◧</span>
          <div>
            <div className="text-[13px] font-semibold text-slate-900">Royal Tan</div>
            <div className="text-[10px] tracking-wider text-slate-500 uppercase">Onboarding</div>
          </div>
        </div>
        <nav className="flex-1 px-4 py-6 space-y-1.5">
          {STEP_DEFS.map((s) => {
            const state = stepStates[s.id];
            const active = state === "active";
            const done = state === "done";
            const glyph = done ? "✓" : active ? "●" : "◯";
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => goToStep(s.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-left text-sm transition ${
                  active ? "bg-white border border-slate-200 shadow-sm font-semibold text-slate-900"
                  : done ? "text-slate-700 hover:bg-white"
                  : "text-slate-500 hover:bg-white"
                }`}
                data-testid={`step-${s.id}`}
              >
                <span className={`w-6 h-6 rounded-full grid place-items-center text-[11px] ${
                  done ? "bg-emerald-100 text-emerald-700"
                  : active ? "bg-slate-900 text-white"
                  : "bg-slate-200 text-slate-400"
                }`}>{glyph}</span>
                <span className="flex-1">{s.label}</span>
                <span className="text-[10px] tabular-nums text-slate-400">Steg {s.id}</span>
              </button>
            );
          })}
        </nav>
        <div className="px-6 py-4 border-t border-slate-200 text-[10px] tracking-wider text-slate-400 uppercase">matrixCORE 4.2.1</div>
      </aside>

      <main className="flex-1 flex flex-col">
        <div className="flex-1 max-w-[640px] w-full mx-auto px-10 py-12">
          <div className="text-[11px] tracking-wider text-slate-500 uppercase" data-testid="text-step-counter">
            Steg {current.id} av {STEP_DEFS.length}
          </div>
          <h1 className="text-[28px] font-semibold text-slate-900 mt-1" data-testid="text-step-title">{current.title}</h1>
          <p className="text-sm text-slate-500 mt-2 leading-relaxed">{current.description}</p>

          <div className="mt-6">
            <div className="flex items-center justify-between text-[11px] text-slate-500 mb-1.5">
              <span>Fremdrift</span>
              <span className="tabular-nums" data-testid="text-progress">{progressPct} %</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div className="h-full bg-slate-900 transition-all" style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          {current.id === 1 && (
            <div className="mt-8 space-y-5" data-testid="panel-step-1">
              <div>
                <label className="text-[12px] font-medium text-slate-700">Shopify-domene</label>
                <input
                  type="text"
                  value={shopifyDomain}
                  onChange={(e) => { setShopifyDomain(e.target.value); setConn("idle"); }}
                  className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-slate-900"
                  data-testid="input-shopify-domene"
                />
                <div className="text-[11px] text-slate-500 mt-1">Bruk fullt myshopify.com-domene — ikke det offentlige.</div>
              </div>

              <div>
                <label className="text-[12px] font-medium text-slate-700">Admin-API-token</label>
                <input
                  type="password"
                  value={adminToken}
                  onChange={(e) => { setAdminToken(e.target.value); setConn("idle"); }}
                  className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-slate-900"
                  data-testid="input-admin-token"
                />
                <div className="text-[11px] text-slate-500 mt-1">Lim inn Admin-API-token fra Shopify-appen din.</div>
              </div>

              <div>
                <label className="text-[12px] font-medium text-slate-700">Webhook-URL</label>
                <input
                  type="text"
                  readOnly
                  value={webhookUrl}
                  className="mt-1.5 w-full text-[12px] border border-slate-200 rounded-md px-3 py-2 font-mono bg-slate-50 text-slate-600"
                  data-testid="input-webhook-url"
                />
                <div className="text-[11px] text-slate-500 mt-1">Kopier denne inn i Shopify under Notifications → Webhooks.</div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleTestConnection}
                  disabled={conn === "testing"}
                  className="text-sm border border-slate-300 rounded-md px-3.5 py-2 hover:bg-slate-50 disabled:opacity-60"
                  data-testid="btn-test-tilkobling"
                >
                  {conn === "testing" ? "Tester…" : "Test tilkobling"}
                </button>
                {conn === "ok" && (
                  <div className="flex items-center gap-2 text-[12px] text-emerald-700" data-testid="status-tilkobling">
                    <span className="w-5 h-5 rounded-full bg-emerald-100 grid place-items-center text-[10px]">✓</span>
                    <span>{t("onboardingVeiviser:tilkobletFant")}</span>
                  </div>
                )}
                {conn === "error" && (
                  <div className="flex items-center gap-2 text-[12px] text-red-700" data-testid="status-tilkobling">
                    <span className="w-5 h-5 rounded-full bg-red-100 grid place-items-center text-[10px]">✕</span>
                    <span>Tilkobling feilet — sjekk domene og token.</span>
                  </div>
                )}
                {conn === "idle" && (
                  <div className="flex items-center gap-2 text-[12px] text-slate-500" data-testid="status-tilkobling">
                    <span className="w-5 h-5 rounded-full bg-slate-100 grid place-items-center text-[10px]">·</span>
                    <span>Ikke testet enda.</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {current.id === 2 && (
            <div className="mt-8 space-y-3 text-sm text-slate-700" data-testid="panel-step-2">
              <div className="border border-slate-200 rounded-md px-4 py-3 flex items-center justify-between">
                <span>{t("onboardingVeiviser:aktiveProdukter")}</span>
                <span className="font-mono tabular-nums font-semibold">1 600</span>
              </div>
              <div className="border border-slate-200 rounded-md px-4 py-3 flex items-center justify-between">
                <span>Varianter</span>
                <span className="font-mono tabular-nums font-semibold">3 240</span>
              </div>
              <div className="border border-slate-200 rounded-md px-4 py-3 flex items-center justify-between">
                <span>Bilder</span>
                <span className="font-mono tabular-nums font-semibold">5 980</span>
              </div>
              <p className="text-[12px] text-slate-500 pt-1">
                {t("onboardingVeiviser:trykkNesteForAaStarte")}
              </p>
            </div>
          )}

          {current.id === 3 && (
            <div className="mt-8 space-y-5 text-sm" data-testid="panel-step-3">
              <div>
                <label className="text-[12px] font-medium text-slate-700">Brand-navn</label>
                <input
                  type="text"
                  defaultValue="Royal Tan"
                  className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                  data-testid="input-brand-navn"
                />
              </div>
              <div>
                <label className="text-[12px] font-medium text-slate-700">Hovedfarge</label>
                <input
                  type="text"
                  defaultValue="#0F172A"
                  className="mt-1.5 w-full text-sm border border-slate-200 rounded-md px-3 py-2 font-mono focus:outline-none focus:ring-1 focus:ring-slate-900"
                  data-testid="input-brand-farge"
                />
              </div>
            </div>
          )}

          {current.id === 4 && (
            <div className="mt-8 space-y-3 text-sm" data-testid="panel-step-4">
              <label className="text-[12px] font-medium text-slate-700">E-post til kollega</label>
              <input
                type="email"
                placeholder="navn@firma.no"
                className="w-full text-sm border border-slate-200 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-slate-900"
                data-testid="input-team-epost"
              />
              <p className="text-[12px] text-slate-500">
                {t("onboardingVeiviser:duKanInvitereFlereSenere")}
              </p>
            </div>
          )}
        </div>

        <footer className="border-t border-slate-200 bg-white">
          <div className="max-w-[640px] mx-auto px-10 py-4 flex items-center justify-between">
            <button
              type="button"
              onClick={handleSkip}
              className="text-[12px] text-slate-500 hover:text-slate-800 hover:underline"
              data-testid="link-hopp-over"
            >
              {t("onboardingVeiviser:hoppOverForNaa")}
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBack}
                disabled={activeStep === 1}
                className="text-sm border border-slate-200 rounded-md px-3.5 py-2 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                data-testid="btn-tilbake"
              >
                {t("onboardingVeiviser:tilbake")}
              </button>
              <button
                type="button"
                onClick={handleNext}
                className="text-sm bg-slate-900 text-white rounded-md px-4 py-2 hover:bg-black"
                data-testid="btn-neste"
              >
                {current.nextLabel}
              </button>
            </div>
          </div>
        </footer>
      </main>
    </div>
  );
}
