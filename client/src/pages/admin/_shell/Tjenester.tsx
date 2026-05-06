import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill } from "./_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";

// Backend-typer — speiler shape fra GET /api/admin/services
type CredentialKind = "replit_connector" | "env_var" | "db_row";
type ServiceStatus = "connected" | "missing" | "error";
type ServiceCategory = "kommunikasjon" | "ai" | "lagring" | "betaling";

interface ServiceState {
  slug: string;
  name: string;
  category: ServiceCategory;
  description: string;
  credentialKind: CredentialKind;
  envVarName?: string;
  connectorName?: string;
  manageUrl?: string;
  setupHint: string;
  status: ServiceStatus;
  statusDetail: string;
  configuredFrontsCount?: number;
}

interface ServicesResponse {
  services: ServiceState[];
  summary: { connected: number; missing: number; error: number; total: number };
}

interface TestResult {
  ok: boolean;
  message: string;
}

const accent = ACCENTS.cyan;

const CATEGORY_LABEL: Record<ServiceCategory, string> = {
  kommunikasjon: "Kommunikasjon",
  ai: "Kunstig intelligens",
  lagring: "Lagring",
  betaling: "Betaling",
};

const CREDENTIAL_LABEL: Record<CredentialKind, string> = {
  replit_connector: "Replit-konnektor",
  env_var: "Hemmelighet (env)",
  db_row: "Lagret per front i admin",
};

// Replit Connectors-panelet er tilgjengelig som en workspace-tool. Vi
// kan ikke navigere brukeren direkte til verktøypanelet via en lenke
// (det er en intern workspace-UI), så vi bruker tooltip + instruksjon.
function describeReplitConnectorAction(connectorName: string): string {
  return `Åpne «Connectors»-panelet i workspace og søk etter «${connectorName}». Logg inn én gang så hentes alle credentials automatisk.`;
}

function describeEnvVarAction(envVarName: string): string {
  return `Åpne «Secrets»-panelet i workspace og legg til ${envVarName} med din API-key. Restart appen når den er lagt til.`;
}

function statusTone(status: ServiceStatus): "ok" | "warn" | "crit" {
  if (status === "connected") return "ok";
  if (status === "error") return "crit";
  return "warn";
}

function statusLabel(status: ServiceStatus): string {
  if (status === "connected") return "● tilkoblet";
  if (status === "error") return "! feil";
  return "○ ikke koblet";
}

export function Tjenester() {
  const queryClient = useQueryClient();
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const [testingSlug, setTestingSlug] = useState<string | null>(null);

  const servicesQ = useQuery<ServicesResponse>({
    queryKey: ["/api/admin/services"],
    queryFn: async () => {
      const res = await fetch("/api/admin/services", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    staleTime: 30_000,
  });

  const testMutation = useMutation({
    mutationFn: async (slug: string): Promise<TestResult & { slug: string }> => {
      const res = await fetch(`/api/admin/services/${slug}/test`, {
        method: "POST",
        credentials: "include",
      });
      // Backend kan svare med ikke-JSON ved proxy-/auth-feil. Beskytt mot det.
      let json: TestResult | null = null;
      try {
        json = (await res.json()) as TestResult;
      } catch {
        json = null;
      }
      if (!res.ok) {
        return {
          slug,
          ok: false,
          message:
            json?.message ??
            (res.status === 401 || res.status === 403
              ? "Mangler tilgang — er du logget inn som admin?"
              : `Server svarte ${res.status}.`),
        };
      }
      if (!json) {
        return { slug, ok: false, message: "Tomt eller ugyldig svar fra server." };
      }
      return { ...json, slug };
    },
    onMutate: (slug) => setTestingSlug(slug),
    onSuccess: (result) => {
      setTestResults((prev) => ({ ...prev, [result.slug]: { ok: result.ok, message: result.message } }));
      // Test kan ha endret tilstand (f.eks. om nye credentials er lagt til via Secrets) — refresh status.
      queryClient.invalidateQueries({ queryKey: ["/api/admin/services"] });
    },
    onSettled: () => setTestingSlug(null),
  });

  const data = servicesQ.data;
  const summary = data?.summary;

  // Grupper tjenester etter kategori for visning
  const byCategory = useMemo(() => {
    if (!data) return null;
    const groups: Record<ServiceCategory, ServiceState[]> = {
      kommunikasjon: [],
      ai: [],
      lagring: [],
      betaling: [],
    };
    for (const svc of data.services) groups[svc.category].push(svc);
    return groups;
  }, [data]);

  const isLoading = servicesQ.isLoading;
  const error = servicesQ.error;

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Tjenester"]}
      pageTitle="Tjenester"
      pageSubtitle="Eksterne integrasjoner — status, oppsett og test"
      nav={useKoblingerNav("tjenester")}
      accent={accent}
    >
      {isLoading && <LoadingPanel label="Henter tjeneste-status …" />}
      {error && <ErrorBanner title="Kunne ikke hente tjeneste-status" message={describeError(error)} onRetry={() => servicesQ.refetch()} />}

      {summary && (
        <div className="grid grid-cols-12 gap-3 mb-4" data-testid="grid-services-kpi">
          <div className="col-span-12 md:col-span-3"><KpiCard accent={accent}           label="TOTALT"      value={String(summary.total)}     sub="kjernetjenester"     icon="◉" testId="kpi-total" /></div>
          <div className="col-span-12 md:col-span-3"><KpiCard accent={ACCENTS.emerald} label="TILKOBLET"   value={String(summary.connected)} sub="aktive"              icon="●" testId="kpi-connected" /></div>
          <div className="col-span-12 md:col-span-3"><KpiCard accent={ACCENTS.amber}   label="IKKE KOBLET" value={String(summary.missing)}   sub="venter på oppsett"   icon="○" testId="kpi-missing" /></div>
          <div className="col-span-12 md:col-span-3"><KpiCard accent={ACCENTS.pink}    label="FEIL"        value={String(summary.error)}     sub="krever oppfølging"   icon="!" testId="kpi-error" /></div>
        </div>
      )}

      {byCategory && (
        <div className="space-y-4" data-testid="services-list">
          {(Object.keys(byCategory) as ServiceCategory[]).map((cat) => {
            const services = byCategory[cat];
            if (services.length === 0) return null;
            return (
              <Card
                key={cat}
                title={CATEGORY_LABEL[cat]}
                subtitle={`${services.length} tjeneste${services.length === 1 ? "" : "r"}`}
                className="col-span-12"
              >
                <div className="divide-y divide-slate-100">
                  {services.map((svc) => {
                    const tone = statusTone(svc.status);
                    const test = testResults[svc.slug];
                    const isTestingThis = testingSlug === svc.slug && testMutation.isPending;
                    return (
                      <div
                        key={svc.slug}
                        className="py-3 first:pt-0 last:pb-0"
                        data-testid={`service-row-${svc.slug}`}
                      >
                        <div className="flex items-start justify-between gap-3 flex-wrap">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3
                                className="text-sm font-medium text-slate-900"
                                data-testid={`text-service-name-${svc.slug}`}
                              >
                                {svc.name}
                              </h3>
                              <span data-testid={`status-${svc.slug}`}>
                                <StatusPill tone={tone}>{statusLabel(svc.status)}</StatusPill>
                              </span>
                              <span className="text-[10px] uppercase tracking-wider text-slate-500 border border-slate-200 px-1.5 py-0.5">
                                {CREDENTIAL_LABEL[svc.credentialKind]}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 mt-1">{svc.description}</p>
                            <p
                              className="text-xs text-slate-500 mt-1"
                              data-testid={`text-status-detail-${svc.slug}`}
                            >
                              {svc.statusDetail}
                            </p>
                            {svc.status !== "connected" && (
                              <p className="text-xs text-slate-700 mt-2 bg-amber-50 border border-amber-200 px-2 py-1.5">
                                <span className="font-medium">Slik aktiverer du: </span>
                                {svc.credentialKind === "replit_connector" && svc.connectorName
                                  ? describeReplitConnectorAction(svc.connectorName)
                                  : svc.credentialKind === "env_var" && svc.envVarName
                                    ? describeEnvVarAction(svc.envVarName)
                                    : svc.setupHint}
                              </p>
                            )}
                            {test && (
                              <p
                                className={`text-xs mt-2 px-2 py-1.5 border ${
                                  test.ok
                                    ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                                    : "bg-rose-50 border-rose-200 text-rose-800"
                                }`}
                                data-testid={`test-result-${svc.slug}`}
                              >
                                <span className="font-medium">{test.ok ? "Test OK: " : "Test feilet: "}</span>
                                {test.message}
                              </p>
                            )}
                          </div>
                          <div className="flex flex-col gap-1.5 items-stretch shrink-0">
                            <button
                              type="button"
                              onClick={() => testMutation.mutate(svc.slug)}
                              disabled={isTestingThis}
                              className="text-xs px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
                              data-testid={`button-test-${svc.slug}`}
                            >
                              {isTestingThis ? "Tester …" : "Test tilkobling"}
                            </button>
                            {svc.credentialKind === "db_row" && svc.manageUrl && (
                              <a
                                href={svc.manageUrl}
                                className="text-xs px-3 py-1.5 bg-slate-900 text-white text-center hover:bg-slate-800"
                                data-testid={`link-manage-${svc.slug}`}
                              >
                                Konfigurer →
                              </a>
                            )}
                            {svc.credentialKind === "replit_connector" && svc.status !== "connected" && (
                              <span
                                className="text-xs px-3 py-1.5 bg-slate-100 text-slate-700 text-center border border-slate-200"
                                data-testid={`hint-connector-${svc.slug}`}
                              >
                                Connectors-panel
                              </span>
                            )}
                            {svc.credentialKind === "env_var" && svc.status !== "connected" && (
                              <span
                                className="text-xs px-3 py-1.5 bg-slate-100 text-slate-700 text-center border border-slate-200"
                                data-testid={`hint-secret-${svc.slug}`}
                              >
                                Secrets-panel
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="mt-6">
        <Card title="Hvordan virker dette?" subtitle="Tre måter å koble opp tjenester på" className="col-span-12">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-700">
            <div className="border border-slate-200 p-3">
              <div className="text-[10px] uppercase tracking-wider text-cyan-700 font-semibold mb-1">Replit-konnektor</div>
              <p>For Twilio, Resend, OpenAI og Object Storage. Du logger inn én gang i workspace sitt Connectors-panel — credentials hentes automatisk og fornyes ved utløp. Ingen API-keys å håndtere selv.</p>
            </div>
            <div className="border border-slate-200 p-3">
              <div className="text-[10px] uppercase tracking-wider text-cyan-700 font-semibold mb-1">Hemmelighet (env)</div>
              <p>For Anthropic Claude. Lim inn API-keyen i Secrets-panelet i workspace med riktig variabelnavn. Krever restart av appen for å aktiveres.</p>
            </div>
            <div className="border border-slate-200 p-3">
              <div className="text-[10px] uppercase tracking-wider text-cyan-700 font-semibold mb-1">Lagret per front</div>
              <p>For Stripe, Vipps og Klarna. Hver front kan ha egne credentials (multi-tenant). Konfigureres i admin-skjemaet for hver leverandør, ikke som global hemmelighet.</p>
            </div>
          </div>
        </Card>
      </div>
    </NerveShell>
  );
}

export default Tjenester;
