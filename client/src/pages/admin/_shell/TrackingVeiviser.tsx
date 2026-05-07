// Task #704 — "Skru på tracking"-veiviser.
//
// Én side under Koblinger-huben med kort-rad pr. integrasjon (Meta CAPI,
// GA4, VAPID, PostNord, Bring). Hver kort viser status/missing keys/
// effekt/Test-knapp. Statusen leses live (refetch hver 15 sek + etter
// hver test) slik at admin ser effekten av nye Secrets uten restart.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, Card, KpiCard, NerveShell, StatusPill } from "./_shell";
import { useKoblingerNav } from "./useKoblingerNav";
import { ErrorBanner, LoadingPanel, describeError } from "./_states";

import { useTranslation } from "react-i18next";
type TrackingStatus = "on" | "off" | "error";

interface TrackingEnvVar {
  name: string;
  description: string;
  required: boolean;
  present: boolean;
}

interface TrackingTestHistoryItem {
  id: string;
  ok: boolean;
  message: string;
  latencyMs: number | null;
  userLabel: string | null;
  createdAt: string;
}

interface TrackingIntegration {
  slug: string;
  name: string;
  summary: string;
  effect: string;
  status: TrackingStatus;
  statusDetail: string;
  envVars: TrackingEnvVar[];
  manageUrl?: string;
  setupDocsUrl: string;
  recentTests: TrackingTestHistoryItem[];
}

interface TrackingResponse {
  integrations: TrackingIntegration[];
  summary: { total: number; on: number; off: number; error: number };
}

interface TestResult {
  ok: boolean;
  message: string;
  raw?: string;
}

const accent = ACCENTS.violet;

function statusTone(status: TrackingStatus): "ok" | "warn" | "crit" {
  if (status === "on") return "ok";
  if (status === "error") return "crit";
  return "warn";
}

function statusLabel(status: TrackingStatus): string {
  if (status === "on") return "● på";
  if (status === "error") return "! feil";
  return "○ av";
}

// Formater "x sek/min/t/d siden" for historikk-linja. Holder UI-en
// kompakt og gir en intuitiv følelse av nylighet.
function formatRelative(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return iso;
  const diff = Date.now() - then;
  if (diff < 0) return "akkurat nå";
  const sec = Math.round(diff / 1000);
  if (sec < 60) return `${sec} sek siden`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min siden`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} t siden`;
  const days = Math.round(hr / 24);
  return `${days} d siden`;
}

// Replit Secrets ligger som workspace-tool — vi kan ikke dyp-lenke til
// panelet, men vi viser en kopier-knapp pr. variabel + lenke til docs.
async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function TrackingVeiviser() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({});
  const [testingSlug, setTestingSlug] = useState<string | null>(null);
  const [copiedVar, setCopiedVar] = useState<string | null>(null);
  const [historyFailOnly, setHistoryFailOnly] = useState<Record<string, boolean>>({});

  const trackingQ = useQuery<TrackingResponse>({
    queryKey: ["/api/admin/tracking-config"],
    queryFn: async () => {
      const res = await fetch("/api/admin/tracking-config", { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    },
    // Refetch hver 15 sek så nye Secrets dukker opp uten å vente på
    // navigasjon; den interne env-sjekken er billig (bare process.env).
    refetchInterval: 15_000,
    staleTime: 5_000,
  });

  const testMutation = useMutation({
    mutationFn: async (slug: string): Promise<TestResult & { slug: string }> => {
      const res = await fetch(`/api/admin/tracking-config/${slug}/test`, {
        method: "POST",
        credentials: "include",
      });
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
      setTestResults((prev) => ({
        ...prev,
        [result.slug]: { ok: result.ok, message: result.message, raw: result.raw },
      }));
      // Et vellykket test-kall kan ha aktivert sider av integrasjonen
      // (f.eks. valgt property) — refresh status umiddelbart.
      queryClient.invalidateQueries({ queryKey: ["/api/admin/tracking-config"] });
    },
    onSettled: () => setTestingSlug(null),
  });

  const data = trackingQ.data;
  const summary = data?.summary;
  const isLoading = trackingQ.isLoading;
  const error = trackingQ.error;

  // Grupper postnord+bring under "Frakt-API" i UI-en mens backend holder
  // dem som separate slugs (egne env-var sett, egne test-kall).
  const grouped = useMemo(() => {
    if (!data) return null;
    const sections: Array<{ key: string; label: string; subtitle: string; items: TrackingIntegration[] }> = [];
    const meta = data.integrations.find((i) => i.slug === "meta_capi");
    const ga4 = data.integrations.find((i) => i.slug === "ga4");
    const vapid = data.integrations.find((i) => i.slug === "vapid");
    const shipping = data.integrations.filter((i) => i.slug === "postnord" || i.slug === "bring");
    if (meta)
      sections.push({ key: "meta_capi", label: "Annonse-tracking", subtitle: "Server-side til Meta", items: [meta] });
    if (ga4)
      sections.push({ key: "ga4", label: "Analytics", subtitle: "Sesjoner, attribusjon, kasse-frafall", items: [ga4] });
    if (vapid)
      sections.push({ key: "vapid", label: "Web Push", subtitle: "Varsler i nettleser og PWA", items: [vapid] });
    if (shipping.length > 0)
      sections.push({
        key: "frakt",
        label: "Frakt-API",
        subtitle: "Sporings-poller (PostNord + Bring)",
        items: shipping,
      });
    return sections;
  }, [data]);

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Tracking-veiviser"]}
      pageTitle={"Skru på tracking"}
      pageSubtitle={"Fire ferdig-kodede moduler er stille til disse nøklene er satt — sjekk status og test live"}
      nav={useKoblingerNav("tracking-veiviser")}
      accent={accent}
      headerActions={
        <button
          type="button"
          onClick={() => trackingQ.refetch()}
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-md hover:bg-slate-50 font-mono tracking-wider"
          data-testid="button-refresh-tracking"
          disabled={trackingQ.isFetching}
        >
          ⟳ {trackingQ.isFetching ? "OPPDATERER…" : "OPPDATER STATUS"}
        </button>
      }
    >
      {isLoading && <LoadingPanel label={"Henter tracking-status …"} />}
      {error && (
        <ErrorBanner
          title="Kunne ikke hente tracking-status"
          detail={describeError(error)}
          onRetry={() => {
            void trackingQ.refetch();
          }}
        />
      )}

      {summary && (
        <div className="grid grid-cols-12 gap-3 mb-4" data-testid="grid-tracking-kpi">
          <div className="col-span-12 md:col-span-3">
            <KpiCard accent={accent} label="TOTALT" value={String(summary.total)} sub="integrasjoner" icon="◉" testId="kpi-total" />
          </div>
          <div className="col-span-12 md:col-span-3">
            <KpiCard accent={ACCENTS.emerald} label={"PÅ"} value={String(summary.on)} sub={"aktive nå"} icon="●" testId="kpi-on" />
          </div>
          <div className="col-span-12 md:col-span-3">
            <KpiCard accent={ACCENTS.amber} label="AV" value={String(summary.off)} sub={"venter på nøkkel"} icon="○" testId="kpi-off" />
          </div>
          <div className="col-span-12 md:col-span-3">
            <KpiCard accent={ACCENTS.pink} label={"FEIL"} value={String(summary.error)} sub={"krever oppfølging"} icon="!" testId="kpi-error" />
          </div>
        </div>
      )}

      {grouped && (
        <div className="space-y-4" data-testid="tracking-list">
          {grouped.map((section) => (
            <Card
              key={section.key}
              title={section.label}
              subtitle={section.subtitle}
              className="col-span-12"
            >
              <div className="divide-y divide-slate-100">
                {section.items.map((it) => {
                  const tone = statusTone(it.status);
                  const test = testResults[it.slug];
                  const isTestingThis = testingSlug === it.slug && testMutation.isPending;
                  const missing = it.envVars.filter((v) => v.required && !v.present);
                  return (
                    <div
                      key={it.slug}
                      className="py-4 first:pt-0 last:pb-0"
                      data-testid={`integration-row-${it.slug}`}
                    >
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3
                              className="text-sm font-medium text-slate-900"
                              data-testid={`text-integration-name-${it.slug}`}
                            >
                              {it.name}
                            </h3>
                            <span data-testid={`status-${it.slug}`}>
                              <StatusPill tone={tone}>{statusLabel(it.status)}</StatusPill>
                            </span>
                            {it.recentTests.length > 0 && (() => {
                              const trend = it.recentTests.slice(0, 5).slice().reverse();
                              const oldest = trend[0];
                              const titleText =
                                t("trackingVeiviser:sisteTrendLengthTestkjoeringer", { trendLength: trend.length }) + " " +
                                `Eldste: ${formatRelative(oldest.createdAt)}.`;
                              return (
                                <span
                                  className="inline-flex items-center gap-1"
                                  title={titleText}
                                  aria-label={titleText}
                                  data-testid={`trend-${it.slug}`}
                                >
                                  {trend.map((h) => (
                                    <span
                                      key={h.id}
                                      className={`inline-block w-1.5 h-1.5 rounded-full ${
                                        h.ok ? "bg-emerald-500" : "bg-rose-500"
                                      }`}
                                      title={`${h.ok ? "✓" : "✕"} ${formatRelative(h.createdAt)} — ${h.message}`}
                                      data-testid={`trend-dot-${it.slug}-${h.id}`}
                                    />
                                  ))}
                                </span>
                              );
                            })()}
                          </div>
                          <p className="text-xs text-slate-600 mt-1">{it.summary}</p>
                          <p
                            className="text-xs text-slate-500 mt-1"
                            data-testid={`text-status-detail-${it.slug}`}
                          >
                            {it.statusDetail}
                          </p>
                          <p className="text-xs text-slate-700 mt-2 bg-slate-50 border border-slate-200 px-2 py-1.5">
                            <span className="font-medium">{"Hva skjer når den er på:"} </span>
                            {it.effect}
                          </p>
                        </div>
                        <div className="flex flex-col gap-1.5 items-stretch shrink-0 min-w-[160px]">
                          <button
                            type="button"
                            onClick={() => testMutation.mutate(it.slug)}
                            disabled={isTestingThis}
                            className="text-xs px-3 py-1.5 text-white disabled:opacity-50 disabled:cursor-not-allowed font-medium"
                            style={{ background: accent.hex }}
                            data-testid={`button-test-${it.slug}`}
                          >
                            {isTestingThis ? "Tester …" : "Test nå"}
                          </button>
                          {it.manageUrl && (
                            <a
                              href={it.manageUrl}
                              className="text-xs px-3 py-1.5 border border-slate-300 text-slate-700 hover:bg-slate-50 text-center"
                              data-testid={`link-manage-${it.slug}`}
                            >
                              Konfigurer →
                            </a>
                          )}
                        </div>
                      </div>

                      {missing.length > 0 && (
                        <div
                          className="mt-3 border border-amber-200 bg-amber-50 px-3 py-2"
                          data-testid={`missing-keys-${it.slug}`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <p className="text-xs font-medium text-amber-900">
                              {"Mangler"} {missing.length === 1 ? "nøkkel" : t("trackingVeiviser:missinglengthNoekler", { missinglength: missing.length })} —
                              legg til i Replit Secrets:
                            </p>
                            {missing.length > 1 && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const all = missing.map((v) => v.name).join("\n");
                                  if (await copyToClipboard(all)) {
                                    const key = `${it.slug}-all`;
                                    setCopiedVar(key);
                                    setTimeout(
                                      () => setCopiedVar((c) => (c === key ? null : c)),
                                      1500,
                                    );
                                  }
                                }}
                                className="text-[10px] px-2 py-0.5 border border-amber-400 text-amber-900 hover:bg-amber-100 shrink-0"
                                data-testid={`button-copy-all-${it.slug}`}
                              >
                                {copiedVar === `${it.slug}-all`
                                  ? "✓ alle kopiert"
                                  : "Kopier alle"}
                              </button>
                            )}
                          </div>
                          <ul className="space-y-1.5">
                            {missing.map((v) => (
                              <li
                                key={v.name}
                                className="flex items-start gap-2 text-xs"
                                data-testid={`missing-var-${it.slug}-${v.name}`}
                              >
                                <code className="font-mono bg-white border border-amber-300 px-1.5 py-0.5 text-amber-900 shrink-0">
                                  {v.name}
                                </code>
                                <span className="text-slate-700 flex-1">{v.description}</span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (await copyToClipboard(v.name)) {
                                      setCopiedVar(v.name);
                                      setTimeout(() => setCopiedVar((c) => (c === v.name ? null : c)), 1500);
                                    }
                                  }}
                                  className="text-[10px] px-2 py-0.5 border border-amber-300 text-amber-900 hover:bg-amber-100 shrink-0"
                                  data-testid={`button-copy-${v.name}`}
                                >
                                  {copiedVar === v.name ? "✓ kopiert" : "Kopier navn"}
                                </button>
                              </li>
                            ))}
                          </ul>
                          <div className="text-[11px] text-amber-800 mt-2 space-y-1">
                            <p>
                              <strong>{"Slik gjør du:"}</strong> {"Replit Secrets er et workspace-verktøy for å lagre sensitive nøkler trygt."}
                              {"uten direkte URL — vi kan derfor ikke åpne panelet for deg fra"}
                              {"produksjon. Åpne workspacet ditt på"}{" "}
                              <a
                                href="https://replit.com"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline hover:text-amber-900"
                                data-testid={`link-replit-workspace-${it.slug}`}
                              >
                                replit.com
                              </a>
                              , velg dette repl-et, og klikk{" "}
                              <span className="font-mono">Tools → Secrets</span>. Lim inn navnet
                              {"ovenfor som nøkkel og din verdi som verdi."}
                            </p>
                            <p>
                              <a
                                href={it.setupDocsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="underline hover:text-amber-900"
                                data-testid={`link-secrets-docs-${it.slug}`}
                              >
                                Les Replit Secrets-dokumentasjonen ↗
                              </a>
                            </p>
                          </div>
                        </div>
                      )}

                      {it.envVars.some((v) => !v.required && v.present) && (
                        <p className="text-[11px] text-slate-500 mt-2">
                          {"Valgfrie nøkler satt:"}{" "}
                          {it.envVars
                            .filter((v) => !v.required && v.present)
                            .map((v) => v.name)
                            .join(", ")}
                          .
                        </p>
                      )}

                      {test && (
                        <p
                          className={`text-xs mt-3 px-3 py-2 border ${
                            test.ok
                              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                              : "bg-rose-50 border-rose-200 text-rose-900"
                          }`}
                          data-testid={`test-result-${it.slug}`}
                        >
                          <span className="font-medium">
                            {test.ok ? "Test godkjent: " : "Test feilet: "}
                          </span>
                          {test.message}
                        </p>
                      )}

                      {it.recentTests.length > 0 && (() => {
                        const failOnly = historyFailOnly[it.slug] ?? false;
                        const visibleTests = failOnly
                          ? it.recentTests.filter((h) => !h.ok)
                          : it.recentTests;
                        return (
                        <div
                          className="mt-3 border border-slate-200 bg-slate-50/60 px-3 py-2"
                          data-testid={`test-history-${it.slug}`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                              {t("trackingVeiviser:sisteItRecentTestsLengthTestkjoeringer", { count: it.recentTests.length })}
                            </p>
                            <button
                              type="button"
                              onClick={() =>
                                setHistoryFailOnly((prev) => ({
                                  ...prev,
                                  [it.slug]: !failOnly,
                                }))
                              }
                              aria-pressed={failOnly}
                              className={`text-[10px] uppercase tracking-wider font-semibold px-2 py-0.5 border transition-colors ${
                                failOnly
                                  ? "bg-rose-100 border-rose-300 text-rose-800"
                                  : "bg-white border-slate-300 text-slate-600 hover:bg-slate-100"
                              }`}
                              data-testid={`toggle-history-fail-only-${it.slug}`}
                            >
                              {failOnly ? "Viser kun feil" : "Kun feil"}
                            </button>
                          </div>
                          {visibleTests.length === 0 ? (
                            <p
                              className="text-[11px] text-slate-500 italic"
                              data-testid={`test-history-empty-${it.slug}`}
                            >
                              {t("trackingVeiviser:ingenFeilIDeSiste", { count: it.recentTests.length })}
                            </p>
                          ) : (
                          <ul className="space-y-1">
                            {visibleTests.map((h) => (
                              <li
                                key={h.id}
                                className="text-[11px] text-slate-700 flex items-start gap-2"
                                data-testid={`test-history-item-${it.slug}-${h.id}`}
                                title={new Date(h.createdAt).toLocaleString("nb-NO")}
                              >
                                <span
                                  className={`shrink-0 font-mono ${
                                    h.ok ? "text-emerald-700" : "text-rose-700"
                                  }`}
                                  aria-label={h.ok ? "ok" : "feilet"}
                                >
                                  {h.ok ? "✓" : "✕"}
                                </span>
                                <span className="text-slate-500 shrink-0 tabular-nums">
                                  {formatRelative(h.createdAt)}
                                </span>
                                {h.userLabel && (
                                  <span className="text-slate-500 shrink-0">
                                    av {h.userLabel}
                                  </span>
                                )}
                                <span className="text-slate-700 truncate" title={h.message}>
                                  — {h.message}
                                </span>
                                {typeof h.latencyMs === "number" && (
                                  <span className="text-slate-400 shrink-0 tabular-nums ml-auto">
                                    {h.latencyMs} ms
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                          )}
                        </div>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}

          <Card
            title="Hvordan virker testene?"
            subtitle={"Hva «Test nå» faktisk gjør pr. integrasjon"}
            className="col-span-12"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-700">
              <div className="border border-slate-200 p-3">
                <div className="text-[10px] uppercase tracking-wider text-violet-700 font-semibold mb-1">
                  Meta CAPI
                </div>
                <p>
                  Sender en PageView-event med <code className="font-mono">test_event_code</code>{" "}
                  til Meta Graph API. Du ser eventet i Events Manager → «Test Events» innen 30 sek.
                  Ingen ekte konvertering registreres.
                </p>
              </div>
              <div className="border border-slate-200 p-3">
                <div className="text-[10px] uppercase tracking-wider text-violet-700 font-semibold mb-1">
                  GA4
                </div>
                <p>
                  {"Roterer refresh-token og kjører en mini-rapport (gårsdagens sesjoner og brukere)"}
                  {"mot din valgte GA4-property. Bekrefter både OAuth og at property-ID er gyldig."}
                </p>
              </div>
              <div className="border border-slate-200 p-3">
                <div className="text-[10px] uppercase tracking-wider text-violet-700 font-semibold mb-1">
                  VAPID
                </div>
                <p>
                  {"Genererer en signert push-header lokalt (uten å sende til en bruker). Bekrefter"}
                  {"at base64url-formatet på nøklene er riktig — den vanligste feilkilden."}
                </p>
              </div>
              <div className="border border-slate-200 p-3">
                <div className="text-[10px] uppercase tracking-wider text-violet-700 font-semibold mb-1">
                  PostNord / Bring
                </div>
                <p>
                  {"Slår opp et test-tracking-nummer (TESTPACKAGE0000). 200-svar bekrefter at"}
                  {"API-nøkkelen er gyldig — selv om sendingen ikke finnes returneres det riktig"}
                  «ikke funnet»-status.
                </p>
              </div>
            </div>
          </Card>
        </div>
      )}
    </NerveShell>
  );
}

export default TrackingVeiviser;
