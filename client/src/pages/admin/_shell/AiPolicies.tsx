import { useCallback, useMemo } from "react";
import { HubTabs, AI_SENTER_HUB_TABS } from "./HubTabs";
import { NerveShell, KpiCard, AiInsightRow, Card, ACCENTS, matrixcoreNav, StatusPill } from "./_shell";
import { AiPolicyDetaljDrawerOverlay, AiPolicyRecord } from "./AiPolicyDetaljDrawer";
import { useOverlayParam } from "./useOverlayParam";
import { ErrorBanner, LoadingPanel, MockDataDisclaimer, describeError, AdminEmptyState } from "./_states";
import { useAiProviderStatus, useAutopilotDashboard } from "@/hooks/useAdminApi";
import { useTranslation } from "react-i18next";

const accent = ACCENTS.cyan;

const tabs = ["Oversikt", "Org-profil", "Faktura & abo", "Domener & lokaler", "Audit-logg", "AI-policies", "Team & roller"];
const activeTab = "AI-policies";

const providerLabel = (p: string): string => {
  if (p === "anthropic") return "Claude (Anthropic)";
  if (p === "openai") return "GPT (OpenAI)";
  return p;
};

export default function AiPolicies() {
  const { t } = useTranslation();
  const provider = useAiProviderStatus();
  const autopilot = useAutopilotDashboard();

  const status = provider.data;
  const config = autopilot.data?.config;

  const policies: AiPolicyRecord[] = useMemo(() => {
    if (!status) return [];
    const primary = providerLabel(status.activeProvider);

    const rows: AiPolicyRecord[] = [];
    if (config) {
      if (config.textsPerRun > 0) {
        rows.push({
          id: "tekst-generering",
          bruksomrade: "Tekst-generering (autopilot)",
          modell: primary,
          begrensninger: [
  t("aiPolicies.maksConfigtextsperrunTeksterPerKjoering", { configtextsPerRun: config.textsPerRun }),
            `Kvalitets-terskel ${config.qualityGateThreshold}`,
          ],
        });
      }
      if (config.imagesPerRun > 0) {
        rows.push({
          id: "bilde-generering",
          bruksomrade: "Bilde-generering (autopilot)",
          modell: primary,
          begrensninger: [ t("aiPolicies.maksConfigimagesperrunBilderPerKjoering", { configimagesPerRun: config.imagesPerRun })],
        });
      }
      if (config.videosPerRun > 0) {
        rows.push({
          id: "video-generering",
          bruksomrade: "Video-generering (autopilot)",
          modell: primary,
          begrensninger: [ t("aiPolicies.maksConfigvideosperrunVideoerPerKjoering", { configvideosPerRun: config.videosPerRun })],
        });
      }
      if (config.landingPagesPerRun > 0) {
        rows.push({
          id: "landingsside-generering",
          bruksomrade: "Landings-side (autopilot)",
          modell: primary,
          begrensninger: [ t("aiPolicies.maksConfiglandingpagespePerKjoering", { configlandingPagesPe: config.landingPagesPerRun })],
        });
      }
    }
    rows.push({
      id: "chat-assistent",
      bruksomrade: "Chat-assistent (live)",
      modell: primary,
      begrensninger: ["Fallback til sekundær leverandør ved feil"],
    });
    return rows;
  }, [status, config]);

  const resolvePolicy = useCallback(
    (id: string): AiPolicyRecord | null => policies.find((p) => p.id === id) ?? null,
    [policies],
  );
  const [valgtPolicy, setValgtPolicy] = useOverlayParam<AiPolicyRecord>("policy", resolvePolicy);

  const aiInsights: { tone: "kritisk" | "advarsel" | "mulighet"; label: string; text: string; sub: string }[] = [];
  if (status?.lastError) {
    aiInsights.push({
      tone: "kritisk",
      label: "AI-FEIL",
      text: "Siste AI-kall returnerte en feil",
      sub: status.lastError,
    });
  }
  if (status && !status.anthropicAvailable) {
    aiInsights.push({
      tone: "advarsel",
      label: "ANTHROPIC NEDE",
      text: "Anthropic-leverandøren er ikke tilgjengelig",
      sub: "Systemet faller tilbake til OpenAI inntil Anthropic er klar igjen.",
    });
  }
  if (status?.fallbackCount && status.fallbackCount > 0) {
    aiInsights.push({
      tone: "mulighet",
      label: "FALLBACK BRUKT",
      text: `${status.fallbackCount} fallback-kall registrert`,
      sub: "Sjekk hvorfor primær-leverandør feiler.",
    });
  }

  const errs = [provider.error, autopilot.error].filter(Boolean) as Error[];

  return (
    <>
      <NerveShell
        activeHub="matrixcore"
        brand="Royal Tan"
        productName="MATRIXCORE"
        pageCrumbs={["MatrixCore", "Innstillinger", "AI-policies"]}
        pageTitle={t("aiPolicies.page.title")}
        pageSubtitle={t("aiPolicies.page.subtitle")}
        nav={matrixcoreNav("ai-pol")}
        accent={accent}
        headerActions={
          <>
            <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-test-policy">↗ Test policy</button>
            <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-add-policy">+ Ny policy</button>
          </>
        }
      >
      <HubTabs activeId="ai-pol" tabs={AI_SENTER_HUB_TABS} />
        {errs.length > 0 && (
          <ErrorBanner
            title="Kunne ikke hente AI-status"
            detail={errs.map((e) => describeError(e)).join(" · ")}
            onRetry={() => { provider.refetch(); autopilot.refetch(); }}
          />
        )}

        <div>
          <div className="text-[22px] font-semibold text-slate-900">AI-policies</div>
          <div className="text-sm text-slate-500 mt-0.5">
            {provider.isLoading
              ? "Laster …"
              : status
              ? t("aiPolicies.aktivLeverandoerProviderlabelStatusActiveprovider", { policieslength: policies.length })
              : "Ingen AI-status"}
          </div>
        </div>

        <div className="border-b border-slate-200">
          <div className="flex gap-6 -mb-px">
            {tabs.map((t) => {
              const active = t === activeTab;
              return (
                <button
                  key={t}
                  className={`text-[13px] py-3 border-b-2 transition ${active ? `${accent.text} border-cyan-500 font-semibold` : "text-slate-500 border-transparent hover:text-slate-700"}`}
                  data-testid={`tab-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <KpiCard
            accent={accent}
            label={"AKTIV LEVERANDØR"}
            value={provider.isLoading ? "…" : status ? providerLabel(status.activeProvider) : "—"}
            sub={"primær AI-modell"}
            icon="◇"
          />
          <KpiCard
            accent={accent}
            label="ANTHROPIC"
            value={provider.isLoading ? "…" : status?.anthropicAvailable ? "OK" : "AV"}
            sub={status?.anthropicAvailable ? "tilgjengelig" : "ikke tilgjengelig"}
            deltaTone={status?.anthropicAvailable ? "up" : "down"}
            icon="✓"
          />
          <KpiCard
            accent={accent}
            label="FALLBACK-KALL"
            value={provider.isLoading ? "…" : String(status?.fallbackCount ?? 0)}
            sub="siden oppstart"
            icon="↻"
          />
          <KpiCard
            accent={accent}
            label={"SISTE FEIL"}
            value={status?.lastError ? "Feil" : "Ingen"}
            sub={status?.lastError ? "se detaljer under" : "alle kall OK"}
            deltaTone={status?.lastError ? "down" : "up"}
            icon="!"
          />
        </div>

        {aiInsights.length > 0 && <AiInsightRow items={aiInsights} />}

        <div className="grid grid-cols-12 gap-4">
          <Card title="Policies" subtitle={`${policies.length} avledet fra autopilot + AI-status`} className="col-span-12">
            {provider.isLoading && <LoadingPanel label={"Laster policies …"} />}
            {!provider.isLoading && policies.length === 0 && (
              <AdminEmptyState />
            )}
            {policies.length > 0 && (
              <ul className="divide-y divide-slate-100">
                {policies.map((p) => (
                  <li
                    key={p.id}
                    className="py-3 cursor-pointer hover:bg-slate-50 -mx-3 px-3 rounded transition"
                    onClick={() => setValgtPolicy(p, p.id)}
                    data-testid={`policy-row-${p.id}`}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] tracking-wider text-violet-600 font-mono">BR</span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-100 font-medium">{p.bruksomrade}</span>
                      <span className="text-slate-300 text-xs">→</span>
                      <span className="text-[10px] tracking-wider text-cyan-600 font-mono">MO</span>
                      <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-50 text-cyan-700 border border-cyan-100 font-medium">{p.modell}</span>
                      <span className="text-slate-300 text-xs">→</span>
                      <span className="text-[10px] tracking-wider text-slate-500 font-mono">BG</span>
                      {p.begrensninger.map((b, j) => (
                        <span key={j} className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">{b}</span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={"Leverandør-status"} subtitle="Helse for AI-providere" className="col-span-12">
            {provider.isLoading && <LoadingPanel label="Sjekker status …" />}
            {status && (
              <ul className="divide-y divide-slate-100">
                <li className="py-3 flex items-center justify-between" data-testid="status-anthropic">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800">Anthropic (Claude)</div>
                    <div className="text-[11px] text-slate-500">Brukes for chat og generering</div>
                  </div>
                  {status.anthropicAvailable
                    ? <StatusPill tone="ok">Tilgjengelig</StatusPill>
                    : <StatusPill tone="crit">Ikke tilgjengelig</StatusPill>}
                </li>
                <li className="py-3 flex items-center justify-between" data-testid="status-active">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800">Aktiv ruter</div>
                    <div className="text-[11px] text-slate-500">{"Velger leverandør per forespørsel"}</div>
                  </div>
                  <StatusPill tone="info">{providerLabel(status.activeProvider)}</StatusPill>
                </li>
                {status.lastError && (
                  <li className="py-3" data-testid="status-last-error">
                    <div className="text-[11px] text-rose-700 font-mono break-words">Siste feil: {status.lastError}</div>
                  </li>
                )}
              </ul>
            )}
          </Card>

          <div className="col-span-12">
            <MockDataDisclaimer accent={accent}>
              {"Sikkerhets-regler under (PII-redaksjon, prompt-injeksjon-deteksjon, audit, allowlist) er foreslåtte standard-policies og ikke koblet til en backend-tabell ennå."}
            </MockDataDisclaimer>
          </div>

          <Card title="Sikkerhets-regler" subtitle="Anbefalte globale regler" className="col-span-12">
            <ul className="divide-y divide-slate-100">
              {[
                { navn: "PII-redaksjon", beskrivelse: "Maskerer e-post, telefon og personnr i prompts før de sendes til modell." },
                { navn: "Sjekk for prompt-injeksjon", beskrivelse: "Heuristisk + AI-basert sjekk av input mot kjente injeksjons-mønstre." },
                { navn: "Audit-logg av alle prompt + respons", beskrivelse: "Lagrer komplett spor (justérbart i innstillinger)." },
                { navn: "Blokker eksterne lekkasjer", beskrivelse: "Hindrer at AI-modell kaller ukjente domener (URL-allowlist håndheves)." },
              ].map((s, i) => (
                <li key={i} className="py-3 flex items-start gap-4" data-testid={`security-row-${i}`}>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium text-slate-800">{s.navn}</div>
                    <div className="text-[12px] text-slate-500 mt-0.5">{s.beskrivelse}</div>
                  </div>
                  <StatusPill tone="neutral">Anbefalt</StatusPill>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </NerveShell>
      {valgtPolicy && <AiPolicyDetaljDrawerOverlay record={valgtPolicy} onClose={() => setValgtPolicy(null)} />}
    </>
  );
}
