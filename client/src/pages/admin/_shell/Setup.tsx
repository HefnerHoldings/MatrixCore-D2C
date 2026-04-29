// Route-segmentert 10-stegs setup-wizard for matrixcore-hub.
//
// Hvert steg er sin egen URL: `/admin/matrixcore/setup/:step` (f.eks.
// `/admin/matrixcore/setup/company`). Resume-flyten bygger på dette —
// hopp tilbake/frem direkte i nettleseren tar deg til riktig kort.
//
// `/admin/matrixcore/setup` (uten step) viser oversikt med fremdrifts-
// måler og lar admin starte/fortsette. Status persisteres i
// `system_settings.setup_progress` (jsonb) via /api/admin/setup/step/:id.
import { useEffect, useMemo, useState } from "react";
import { useRoute, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NerveShell, Card, StatusPill, ACCENTS, matrixcoreNav } from "./_shell";
import { LoadingPanel, ErrorBanner, describeError } from "./_states";
import { fetchJson } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/queryClient";

const accent = ACCENTS.cyan;

interface SetupStep {
  id: string;
  label: string;
  required: boolean;
  done: boolean;
  skipped: boolean;
  completedAt: string | null;
}

interface SetupHealth {
  ok: boolean;
  requiredOutstanding: number;
  totalDone: number;
  totalSteps: number;
  platformMode: string | null;
  defaultFrontId: string | null;
  steps: SetupStep[];
}

interface CompanyProfileLite {
  id: string;
  name: string;
  orgNumber: string | null;
  isDefault: boolean | null;
}

interface EmailSenderLite {
  id: string;
  name: string;
  fromEmail: string;
  domainVerified: boolean | null;
  isDefault: boolean | null;
}

const STEP_DESCRIPTIONS: Record<string, string> = {
  company:    "Standard firma-info: organisasjonsnummer, adresse, MVA-nummer.",
  invoice:    "Faktura-default: betalingsfrist, purreregler, KID-format.",
  accounting: "Regnskaps-eksport: Tripletex/Fiken/Visma kobling.",
  email:      "E-post-avsender: from-navn, from-adresse, signatur, Resend-domene.",
  sms:        "SMS-avsender: avsendernavn, leverandør, default-template.",
  credit:     "Kreditt-regler: hvilke betalingsmetoder er tilgjengelige som default.",
  fraud:      "Svindel-policy: terskel for fraud-score, manuelle review-regler.",
  tracking:   "Tracking-default: GA4, Google Ads, Meta Pixel, GTM-container.",
  platform:   "Plattform-modus: woo_only / hybrid / standalone.",
  front:      "Første front: opprett din første kunde-vendte enhet.",
};

// =====================================================================
// Hver steg-komponent får { step, onAdvance } — komponenten kan kalle
// `onAdvance` etter en suksess-fullført handling for å gå til neste.
// =====================================================================
interface StepProps {
  step: SetupStep;
  onMarkDone: () => void;
  onMarkSkipped: () => void;
  onReset: () => void;
  busy: boolean;
}

function StepActions({ step, onMarkDone, onMarkSkipped, onReset, busy }: StepProps) {
  return (
    <div className="flex gap-2 mt-4 pt-3 border-t border-slate-100">
      <button
        type="button"
        disabled={busy || step.done}
        onClick={onMarkDone}
        className={`text-[12px] px-3 py-1.5 rounded ${accent.bg} text-white disabled:opacity-50`}
        data-testid={`btn-step-done-${step.id}`}
      >
        {step.done ? "Fullført" : "Marker ferdig"}
      </button>
      {!step.required && !step.skipped && (
        <button
          type="button"
          disabled={busy}
          onClick={onMarkSkipped}
          className="text-[12px] px-3 py-1.5 rounded border border-slate-200 hover:bg-slate-50"
          data-testid={`btn-step-skip-${step.id}`}
        >
          Hopp over
        </button>
      )}
      {(step.done || step.skipped) && (
        <button
          type="button"
          disabled={busy}
          onClick={onReset}
          className="text-[12px] px-3 py-1.5 rounded border border-slate-200 hover:bg-slate-50"
          data-testid={`btn-step-reset-${step.id}`}
        >
          Nullstill
        </button>
      )}
    </div>
  );
}

// ----- Steg-spesifikke kort -----
function CompanyStep(props: StepProps) {
  const list = useQuery<CompanyProfileLite[]>({
    queryKey: ["/api/admin/company-profiles"],
    queryFn: () => fetchJson<CompanyProfileLite[]>("/api/admin/company-profiles"),
  });
  return (
    <div className="space-y-3">
      <div className="text-[13px] text-slate-600">{STEP_DESCRIPTIONS.company}</div>
      {list.isLoading && <div className="text-[12px] text-slate-500">Laster firma-profiler …</div>}
      {list.data && list.data.length === 0 && (
        <div className="text-[12px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-2" data-testid="state-no-companies">
          Ingen firma-profiler er opprettet ennå. Default firma opprettes automatisk ved første oppstart, men du bør redigere navn/org.nr i innstillinger før du fakturerer.
        </div>
      )}
      {list.data && list.data.length > 0 && (
        <ul className="text-[12px] space-y-1" data-testid="list-companies">
          {list.data.map((c) => (
            <li key={c.id} className="flex justify-between border border-slate-100 rounded px-2 py-1.5">
              <span><span className="font-medium">{c.name}</span> {c.orgNumber && <span className="text-slate-500">— {c.orgNumber}</span>}</span>
              {c.isDefault && <StatusPill tone="ok">Default</StatusPill>}
            </li>
          ))}
        </ul>
      )}
      <StepActions {...props} />
    </div>
  );
}

function EmailStep(props: StepProps) {
  const list = useQuery<EmailSenderLite[]>({
    queryKey: ["/api/admin/email-sender-profiles"],
    queryFn: () => fetchJson<EmailSenderLite[]>("/api/admin/email-sender-profiles"),
  });
  return (
    <div className="space-y-3">
      <div className="text-[13px] text-slate-600">{STEP_DESCRIPTIONS.email}</div>
      {list.isLoading && <div className="text-[12px] text-slate-500">Laster avsendere …</div>}
      {list.data && list.data.length > 0 && (
        <ul className="text-[12px] space-y-1" data-testid="list-senders">
          {list.data.map((s) => (
            <li key={s.id} className="flex justify-between border border-slate-100 rounded px-2 py-1.5">
              <span>
                <span className="font-medium">{s.name}</span>{" "}
                <span className="text-slate-500">— {s.fromEmail}</span>
              </span>
              {s.domainVerified ? <StatusPill tone="ok">Domene verifisert</StatusPill> : <StatusPill tone="warn">Domene ikke verifisert</StatusPill>}
            </li>
          ))}
        </ul>
      )}
      <StepActions {...props} />
    </div>
  );
}

function PlatformStep(props: StepProps & { platformMode: string | null }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const setMode = async (mode: "woo_only" | "hybrid" | "standalone") => {
    setBusy(true);
    try {
      await apiRequest("PATCH", "/api/admin/system-settings", { platform_mode: { mode } });
      qc.invalidateQueries({ queryKey: ["/api/setup/health"] });
    } finally {
      setBusy(false);
    }
  };
  const opts: Array<{ v: "woo_only" | "hybrid" | "standalone"; label: string; desc: string }> = [
    { v: "woo_only",   label: "WooCommerce-only", desc: "Legacy. Woo er sannhets-kilden." },
    { v: "hybrid",     label: "Hybrid",           desc: "Woo + Matrixcore side om side." },
    { v: "standalone", label: "Standalone",       desc: "Full Matrixcore. Woo er av." },
  ];
  return (
    <div className="space-y-3">
      <div className="text-[13px] text-slate-600">{STEP_DESCRIPTIONS.platform}</div>
      <div className="grid grid-cols-3 gap-2">
        {opts.map((o) => (
          <button
            key={o.v}
            type="button"
            disabled={busy}
            onClick={() => setMode(o.v)}
            className={`text-left rounded border p-3 transition disabled:opacity-50 ${
              props.platformMode === o.v ? "border-cyan-400 bg-cyan-50" : "border-slate-200 hover:border-cyan-300"
            }`}
            data-testid={`btn-step-platform-${o.v}`}
          >
            <div className="text-sm font-semibold text-slate-800">{o.label}</div>
            <div className="text-[11px] text-slate-500 mt-1">{o.desc}</div>
          </button>
        ))}
      </div>
      <StepActions {...props} />
    </div>
  );
}

interface FrontLite { id: string; slug: string; name: string; isDefault: boolean }
function FrontStep(props: StepProps) {
  const list = useQuery<FrontLite[]>({
    queryKey: ["/api/admin/fronts"],
    queryFn: () => fetchJson<FrontLite[]>("/api/admin/fronts"),
  });
  const [, setLocation] = useLocation();
  return (
    <div className="space-y-3">
      <div className="text-[13px] text-slate-600">{STEP_DESCRIPTIONS.front}</div>
      {list.data && list.data.length > 0 && (
        <ul className="text-[12px] space-y-1" data-testid="list-fronts-mini">
          {list.data.map((f) => (
            <li key={f.id} className="flex justify-between border border-slate-100 rounded px-2 py-1.5">
              <span><span className="font-medium">{f.name}</span> <span className="text-slate-400 font-mono">— {f.slug}</span></span>
              {f.isDefault && <StatusPill tone="warn">Default</StatusPill>}
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={() => setLocation("/admin/matrixcore/fronts")}
        className={`text-[12px] px-3 py-1.5 rounded border ${accent.text} border-cyan-300 hover:bg-cyan-50`}
        data-testid="btn-go-fronts"
      >
        Åpne front-administrasjon →
      </button>
      <StepActions {...props} />
    </div>
  );
}

// Generisk fallback for steg uten egen komponent (invoice/accounting/sms/credit/fraud/tracking).
// Disse vil få egne kort i T2/T3, men kan markeres ferdig manuelt nå.
function GenericStep(props: StepProps) {
  return (
    <div className="space-y-3">
      <div className="text-[13px] text-slate-600">{STEP_DESCRIPTIONS[props.step.id] ?? ""}</div>
      <div className="text-[12px] text-slate-500 bg-slate-50 border border-slate-100 rounded p-2">
        Detaljert konfigurasjon av dette steget kommer i en senere utgivelse. Du kan markere det ferdig her når du har konfigurert det utenfor wizardet, eller hoppe over hvis det ikke er aktuelt.
      </div>
      <StepActions {...props} />
    </div>
  );
}

function renderStepBody(step: SetupStep, props: Omit<StepProps, "step">, platformMode: string | null) {
  if (step.id === "company") return <CompanyStep step={step} {...props} />;
  if (step.id === "email")   return <EmailStep step={step} {...props} />;
  if (step.id === "platform") return <PlatformStep step={step} {...props} platformMode={platformMode} />;
  if (step.id === "front")   return <FrontStep step={step} {...props} />;
  return <GenericStep step={step} {...props} />;
}

export default function Setup() {
  const qc = useQueryClient();
  const [, setLocation] = useLocation();
  const [, params] = useRoute<{ hub: string; page: string; step: string }>("/admin/:hub/:page/:step");
  const activeStepId = params?.step ?? null;

  const health = useQuery<SetupHealth>({
    queryKey: ["/api/setup/health"],
    queryFn: () => fetchJson<SetupHealth>("/api/setup/health"),
    refetchOnWindowFocus: false,
  });
  const [busyStep, setBusyStep] = useState<string | null>(null);

  const markStep = useMutation({
    mutationFn: async ({ id, done, skipped }: { id: string; done?: boolean; skipped?: boolean }) => {
      setBusyStep(id);
      try {
        const res = await apiRequest("POST", `/api/admin/setup/step/${id}`, { done, skipped });
        return res.json();
      } finally {
        setBusyStep(null);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/setup/health"] });
    },
  });

  // Resume-flyt: hvis URL er /admin/matrixcore/setup uten :step og det
  // finnes et ufullstendig påkrevd steg, hopper vi automatisk dit.
  useEffect(() => {
    if (activeStepId || !health.data) return;
    const next = health.data.steps.find((s) => s.required && !s.done && !s.skipped);
    if (next && typeof window !== "undefined" && window.sessionStorage.getItem("setup-resumed") !== "1") {
      window.sessionStorage.setItem("setup-resumed", "1");
      setLocation(`/admin/matrixcore/setup/${next.id}`);
    }
  }, [activeStepId, health.data, setLocation]);

  const summary = useMemo(() => {
    if (!health.data) return null;
    const { totalDone, totalSteps, requiredOutstanding } = health.data;
    // Guard mot NaN/Infinity når serveren returnerer 0 totale steg
    // (kan skje før migrasjoner har kjørt eller hvis steg-listen er tom).
    const pct = totalSteps > 0 ? Math.round((totalDone / totalSteps) * 100) : null;
    return { pct, pctLabel: pct === null ? "—" : `${pct}%`, requiredOutstanding };
  }, [health.data]);

  const activeStep = activeStepId && health.data
    ? health.data.steps.find((s) => s.id === activeStepId)
    : null;

  const goNextStep = (currentId: string) => {
    if (!health.data) return;
    const idx = health.data.steps.findIndex((s) => s.id === currentId);
    const next = health.data.steps.slice(idx + 1).find((s) => !s.done && !s.skipped) ?? health.data.steps[idx + 1];
    if (next) setLocation(`/admin/matrixcore/setup/${next.id}`);
    else setLocation("/admin/matrixcore/setup");
  };

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIXCORE"
      pageCrumbs={["MatrixCore", "Setup", ...(activeStep ? [activeStep.label] : [])]}
      pageTitle="Setup-wizard"
      pageSubtitle={activeStep ? `Steg ${health.data!.steps.findIndex((s) => s.id === activeStep.id) + 1} av ${health.data!.totalSteps}: ${activeStep.label}` : "Sjekkliste for å gjøre baksiden klar for nye fronter"}
      nav={matrixcoreNav("setup")}
      accent={accent}
      headerActions={
        activeStep ? (
          <button
            type="button"
            onClick={() => setLocation("/admin/matrixcore/setup")}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-back-to-overview"
          >
            ← Oversikt
          </button>
        ) : null
      }
    >
      {health.isLoading && <LoadingPanel label="Laster setup-status …" />}
      {health.error && <ErrorBanner title="Kunne ikke hente setup-status" detail={describeError(health.error)} onRetry={() => health.refetch()} />}

      {health.data && (
        <>
          <div className="grid grid-cols-12 gap-4">
            <Card title="Fremdrift" subtitle={`${health.data.totalDone} av ${health.data.totalSteps} steg ferdig`} className="col-span-8">
              <div className="space-y-3">
                <div className="flex items-center justify-between text-[12px] font-mono text-slate-500">
                  <span>Fremdrift</span>
                  <span className="tabular-nums" data-testid="text-progress-percent">{summary?.pctLabel ?? "—"}</span>
                </div>
                <div className="h-2 bg-slate-100 rounded-full overflow-hidden" data-testid="progress-bar">
                  <div className={`h-full ${accent.bg}`} style={{ width: `${summary?.pct ?? 0}%` }} />
                </div>
                <div className="text-sm text-slate-600">
                  {summary?.requiredOutstanding === 0
                    ? "Alle påkrevde steg er fullført. Du kan opprette nye fronter."
                    : `${summary?.requiredOutstanding} påkrevd(e) steg gjenstår før plattformen er klar.`}
                </div>
                {health.data.platformMode && (
                  <div className="text-[12px] text-slate-500">Plattform-modus: <span className="font-mono text-slate-700">{health.data.platformMode}</span></div>
                )}
              </div>
            </Card>
            <Card title="Status" subtitle="Helse-snapshot" className="col-span-4">
              <div className="flex items-center gap-2">
                {health.data.ok
                  ? <StatusPill tone="ok">Klar</StatusPill>
                  : <StatusPill tone="warn">Mangler steg</StatusPill>}
              </div>
              <div className="text-[12px] text-slate-500 mt-2">Default-front: {health.data.defaultFrontId ? "satt opp" : "ikke satt"}</div>
            </Card>
          </div>

          <div className="grid grid-cols-12 gap-4">
            {/* Sidekol: liste over alle 10 steg som linker til hver enkelt URL. */}
            <Card title="Steg" subtitle="Klikk for å åpne" className="col-span-4">
              <ol className="space-y-1">
                {health.data.steps.map((s, idx) => {
                  const active = activeStepId === s.id;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => setLocation(`/admin/matrixcore/setup/${s.id}`)}
                        className={`w-full text-left text-[12px] px-2 py-1.5 rounded flex items-center gap-2 ${
                          active ? "bg-cyan-50 border border-cyan-300" : "hover:bg-slate-50 border border-transparent"
                        }`}
                        data-testid={`link-step-${s.id}`}
                      >
                        <span className={`w-5 h-5 rounded-full grid place-items-center text-[10px] font-bold ${
                          s.done ? "bg-emerald-500 text-white" : s.skipped ? "bg-slate-300 text-white" : "bg-slate-100 text-slate-500"
                        }`}>
                          {s.done ? "✓" : s.skipped ? "–" : idx + 1}
                        </span>
                        <span className="flex-1 truncate">{s.label}</span>
                        {s.required && <span className="text-[9px] text-amber-600 uppercase tracking-wider">Påkrevd</span>}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </Card>

            {/* Hovedpanel: enten aktivt steg eller oversiktsraster. */}
            {activeStep ? (
              <Card
                key={activeStep.id}
                className="col-span-8"
                title={activeStep.label}
                subtitle={activeStep.required ? "Påkrevd" : "Valgfri"}
                action={
                  activeStep.done
                    ? <StatusPill tone="ok">Fullført</StatusPill>
                    : activeStep.skipped
                      ? <StatusPill tone="neutral">Hoppet over</StatusPill>
                      : <StatusPill tone="warn">Ikke fullført</StatusPill>
                }
              >
                {renderStepBody(activeStep, {
                  busy: busyStep === activeStep.id,
                  onMarkDone: () => {
                    markStep.mutate({ id: activeStep.id, done: true, skipped: false }, {
                      onSuccess: () => goNextStep(activeStep.id),
                    });
                  },
                  onMarkSkipped: () => {
                    markStep.mutate({ id: activeStep.id, skipped: true, done: false }, {
                      onSuccess: () => goNextStep(activeStep.id),
                    });
                  },
                  onReset: () => markStep.mutate({ id: activeStep.id, done: false, skipped: false }),
                }, health.data.platformMode)}
              </Card>
            ) : (
              <Card className="col-span-8" title="Velg et steg" subtitle="Eller fortsett der du slapp">
                <div className="text-[13px] text-slate-600 mb-3">
                  Klikk på et steg i listen til venstre for å åpne det. Påkrevde steg er merket. Hver steg-side har sin egen URL — del med kollegaer eller bokmark for raskere navigasjon.
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = health.data?.steps.find((s) => s.required && !s.done && !s.skipped);
                    if (next) setLocation(`/admin/matrixcore/setup/${next.id}`);
                    else if (health.data?.steps[0]) setLocation(`/admin/matrixcore/setup/${health.data.steps[0].id}`);
                  }}
                  className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`}
                  data-testid="btn-resume-setup"
                >
                  {summary?.requiredOutstanding === 0 ? "Start på toppen" : "Fortsett der du slapp →"}
                </button>
              </Card>
            )}
          </div>
        </>
      )}
    </NerveShell>
  );
}
