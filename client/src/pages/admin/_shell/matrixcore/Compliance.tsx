// Task #2755 — Modul J: Compliance-skjerm.
// MatrixCORE → Compliance. Viser data-residency-valg pr. tenant, DPA-
// signaturer pr. integrasjon, og siste WCAG 2.2-skann pr. front. Manuell
// "Skann nå"-knapp pr. front. Audit-logging skjer server-side.

import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { NerveShell, matrixcoreNav, KpiCard, Card, StatusPill, ACCENTS } from "../shared/_shell";
import { queryClient } from "@/lib/queryClient";
import { fetchJson, useFronts } from "@/hooks/useAdminApi";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

const accent = ACCENTS.violet;
const nav = matrixcoreNav("compliance");

interface DpaTemplate {
  id: string;
  provider: string;
  title: string;
  version: number;
  dataRegion: string;
  bodyMd: string;
  effectiveAt: string;
}
interface DpaAcceptance {
  id: string;
  templateId: string;
  provider: string;
  templateVersion: number;
  templateTitle: string;
  acceptedAt: string;
  acceptedByName: string | null;
}
interface BlockedActivation {
  tenantId: string;
  provider: string;
  templateVersion: number;
  flow: string;
  connectorId?: string;
  connectorKind?: string;
  blockedAt: string;
  actorUserId?: string | null;
}
interface WcagRun {
  id: string;
  frontId: string;
  url: string;
  status: string;
  score: number;
  violationCount: number;
  criticalCount: number;
  seriousCount: number;
  startedAt: string;
  completedAt: string | null;
  errorMessage: string | null;
}
// Task #2798 — Per-front WCAG-varslings-config (terskel + mottakere).
interface WcagAlertCfg {
  enabled: boolean;
  scoreThreshold: number;
  criticalAlwaysTriggers: boolean;
  extraRecipients: string[];
  replaceOwnerRecipients: boolean;
}
interface AlertSettingsResponse {
  frontId: string;
  wcag: WcagAlertCfg;
}
interface DpaDocument {
  tenantId: string;
  generatedAt: string;
  region: string;
  markdown: string;
  providerCount: number;
}
interface Summary {
  tenantId: string | null;
  residency: "EU" | "US" | "global";
  dpa: {
    totalTemplates: number;
    accepted: number;
    pending: Array<{ id: string; provider: string; title: string; version: number }>;
  };
  wcag: { recentRuns: number; avgScore: number | null; worst: WcagRun[] };
}

function scoreTone(score: number): "ok" | "warn" | "crit" {
  if (score >= 90) return "ok";
  if (score >= 70) return "warn";
  return "crit";
}

export default function Compliance() {
  const { toast } = useToast();
  const frontsQ = useFronts();
  const [selectedRunsFront, setSelectedRunsFront] = useState<string>("");

  const summaryQ = useQuery<Summary>({
    queryKey: ["/api/admin/compliance/summary"],
    queryFn: () => fetchJson<Summary>("/api/admin/compliance/summary"),
  });
  const templatesQ = useQuery<{ templates: DpaTemplate[] }>({
    queryKey: ["/api/admin/compliance/dpa-templates"],
    queryFn: () => fetchJson<{ templates: DpaTemplate[] }>("/api/admin/compliance/dpa-templates"),
  });
  const acceptancesQ = useQuery<{ acceptances: DpaAcceptance[] }>({
    queryKey: ["/api/admin/compliance/dpa-acceptances"],
    queryFn: () => fetchJson<{ acceptances: DpaAcceptance[] }>("/api/admin/compliance/dpa-acceptances"),
  });
  const blockedQ = useQuery<{ blocked: BlockedActivation[] }>({
    queryKey: ["/api/admin/compliance/blocked-activations"],
    queryFn: () => fetchJson<{ blocked: BlockedActivation[] }>("/api/admin/compliance/blocked-activations"),
    refetchInterval: 15_000,
  });
  const dpaDocQ = useQuery<DpaDocument>({
    queryKey: ["/api/admin/compliance/dpa-document"],
    queryFn: () => fetchJson<DpaDocument>("/api/admin/compliance/dpa-document"),
  });
  const runsUrl = selectedRunsFront
    ? `/api/admin/compliance/wcag-runs?frontId=${encodeURIComponent(selectedRunsFront)}`
    : "/api/admin/compliance/wcag-runs";
  const runsQ = useQuery<{ runs: WcagRun[] }>({
    queryKey: [runsUrl],
    queryFn: () => fetchJson<{ runs: WcagRun[] }>(runsUrl),
  });

  const setRegionMut = useMutation({
    mutationFn: async (region: "EU" | "US" | "global") => {
      const res = await fetch("/api/admin/compliance/residency", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region }),
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/compliance/summary"] });
      toast({ title: "Region oppdatert" });
    },
    onError: (e: Error) => toast({ title: "Kunne ikke endre region", description: e.message, variant: "destructive" }),
  });

  const acceptMut = useMutation({
    mutationFn: async (templateId: string) => {
      const res = await fetch("/api/admin/compliance/dpa-acceptances", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateId }),
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/compliance/dpa-acceptances"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/compliance/summary"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/compliance/dpa-document"] });
      toast({ title: "DPA signert" });
    },
    onError: (e: Error) => toast({ title: "Signering feilet", description: e.message, variant: "destructive" }),
  });

  const scanMut = useMutation({
    mutationFn: async (frontId: string) => {
      const res = await fetch("/api/admin/compliance/wcag-scan", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frontId }),
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: [runsUrl] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/compliance/summary"] });
      toast({ title: "Skann fullført", description: `Score ${data.score}, ${data.violationCount} avvik` });
    },
    onError: (e: Error) => toast({ title: "Skann feilet", description: e.message, variant: "destructive" }),
  });

  const summary = summaryQ.data;
  const templates = templatesQ.data?.templates ?? [];
  const acceptances = acceptancesQ.data?.acceptances ?? [];
  const acceptedSet = new Set(acceptances.map((a) => a.templateId));
  const runs = runsQ.data?.runs ?? [];
  const blocked = blockedQ.data?.blocked ?? [];
  const templateByProvider = new Map(templates.map((t) => [t.provider, t]));

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["MatrixCORE", "Compliance"]}
      pageTitle="Compliance"
      pageSubtitle="GDPR DSR, cookie-orchestrator, WCAG 2.2-skann, data-residency og DPA-håndtering"
      nav={nav}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="RESIDENCY" value={summary?.residency ?? "EU"} sub="Tenant data-region" delta={summary?.tenantId ? summary.tenantId.slice(0, 8) : "—"} deltaTone="neutral" icon="◧" />
        <KpiCard accent={accent} label="DPA SIGNERT" value={`${summary?.dpa.accepted ?? 0}/${summary?.dpa.totalTemplates ?? 0}`} sub="Aktive integrasjoner" delta={`${summary?.dpa.pending.length ?? 0} mangler`} deltaTone={summary?.dpa.pending.length ? "warn" : "ok"} icon="≡" />
        <KpiCard accent={accent} label="WCAG SCORE" value={summary?.wcag.avgScore != null ? String(summary.wcag.avgScore) : "—"} sub={`Snitt av ${summary?.wcag.recentRuns ?? 0} skann`} delta={summary?.wcag.avgScore != null && summary.wcag.avgScore >= 90 ? "OK" : "Sjekk"} deltaTone={summary?.wcag.avgScore != null && summary.wcag.avgScore >= 90 ? "ok" : "warn"} icon="◔" />
        <KpiCard accent={accent} label="MODUL J" value="Levert" sub="GDPR + WCAG + DPA" delta="aktiv" deltaTone="ok" icon="✓" />
      </div>

      <Card title="Data-residency" subtitle="Bestemmer hvilken region tenantens PII lagres i — påvirker object-storage og integrasjons-valg">
        <div className="flex items-center gap-3">
          {(["EU", "US", "global"] as const).map((r) => (
            <button
              key={r}
              onClick={() => setRegionMut.mutate(r)}
              disabled={setRegionMut.isPending}
              className={`px-3 py-1.5 rounded text-[12px] border ${summary?.residency === r ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
              data-testid={`btn-residency-${r}`}
            >
              {r}
            </button>
          ))}
          <span className="text-[11px] text-slate-500 ml-2">
            EU = nordiske/europeiske kunder. US = nord-amerikanske. global = ingen tvang.
          </span>
        </div>
      </Card>

      {blocked.length > 0 && (
        <Card
          title="Blokkerte connector-aktiveringer"
          subtitle="Aktiveringer som ble stoppet fordi DPA-en ikke er signert. Klikk for å hoppe rett til riktig mal."
        >
          <div className="space-y-2">
            {blocked.map((b, idx) => {
              const tpl = templateByProvider.get(b.provider);
              return (
                <div
                  key={`${b.blockedAt}-${idx}`}
                  className="flex items-center gap-3 border border-amber-200 bg-amber-50/40 rounded p-3"
                  data-testid={`row-blocked-${b.provider}-${idx}`}
                >
                  <StatusPill tone="warn">{b.flow}</StatusPill>
                  <div className="flex-1">
                    <div className="text-sm font-medium" data-testid={`text-blocked-provider-${idx}`}>
                      {b.provider}
                      {b.connectorKind ? <span className="text-[11px] text-slate-500 ml-2">{b.connectorKind}</span> : null}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      Blokkert {new Date(b.blockedAt).toLocaleString("nb-NO")} · DPA v{b.templateVersion}
                    </div>
                  </div>
                  {tpl ? (
                    <a
                      href={`#dpa-${tpl.provider}`}
                      onClick={(e) => {
                        e.preventDefault();
                        document.querySelector(`[data-testid="row-dpa-${tpl.provider}"]`)
                          ?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                      className="text-[12px] underline text-slate-700"
                      data-testid={`link-blocked-goto-${tpl.provider}`}
                    >
                      Gå til signering
                    </a>
                  ) : (
                    <span className="text-[11px] text-slate-400">Ingen mal funnet</span>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <Card
        title="Tenantens DPA-pakke"
        subtitle="Samlet databehandleravtale med alle leverandører + tenant-detaljer. Auto-genereres ved onboarding og oppdateres når en ny DPA signeres."
      >
        {dpaDocQ.isLoading && <div className="text-[12px] text-slate-500">Genererer DPA…</div>}
        {dpaDocQ.isError && (
          <div className="text-[12px] text-rose-700" data-testid="text-dpa-doc-error">
            Feil: {(dpaDocQ.error as Error).message}
          </div>
        )}
        {dpaDocQ.data && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <div className="border border-slate-200 rounded p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Leverandører</div>
                <div className="text-lg font-medium" data-testid="text-dpa-doc-provider-count">
                  {dpaDocQ.data.providerCount}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Region</div>
                <div className="text-lg font-medium" data-testid="text-dpa-doc-region">
                  {dpaDocQ.data.region}
                </div>
              </div>
              <div className="border border-slate-200 rounded p-3">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Generert</div>
                <div className="text-sm" data-testid="text-dpa-doc-generated-at">
                  {new Date(dpaDocQ.data.generatedAt).toLocaleString("nb-NO")}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="/api/admin/compliance/dpa-document?format=markdown"
                download={`dpa-${dpaDocQ.data.tenantId.slice(0, 8)}.md`}
                className={`${accent.bg} text-white text-[12px] px-3 py-1.5 rounded hover:opacity-90`}
                data-testid="link-download-dpa-md"
              >
                Last ned .md
              </a>
              <button
                type="button"
                onClick={() => dpaDocQ.refetch()}
                disabled={dpaDocQ.isFetching}
                className="text-[12px] border border-slate-200 px-3 py-1.5 rounded hover:bg-slate-50 disabled:opacity-50"
                data-testid="btn-dpa-doc-refresh"
              >
                {dpaDocQ.isFetching ? "Oppdaterer…" : "Generer på nytt"}
              </button>
            </div>
            <details>
              <summary className="text-[11px] text-slate-600 cursor-pointer" data-testid="summary-dpa-doc-preview">
                Forhåndsvis avtaletekst
              </summary>
              <pre
                className="text-[11px] whitespace-pre-wrap mt-2 bg-slate-50 p-3 rounded border border-slate-100 max-h-96 overflow-auto"
                data-testid="text-dpa-doc-markdown"
              >
                {dpaDocQ.data.markdown}
              </pre>
            </details>
          </div>
        )}
      </Card>

      <Card title="DPA — databehandleravtaler" subtitle="Signér én gang pr. integrasjon. Connector-aktivering blokkeres uten gyldig signatur.">
        {templatesQ.isLoading && <div className="text-[12px] text-slate-500">Henter maler…</div>}
        <div className="space-y-2">
          {templates.map((t) => {
            const accepted = acceptedSet.has(t.id);
            const acc = acceptances.find((a) => a.templateId === t.id);
            return (
              <div key={t.id} className="flex items-start gap-3 border border-slate-200 rounded p-3" data-testid={`row-dpa-${t.provider}`}>
                <div className="flex-1">
                  <div className="text-sm font-medium">{t.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {t.provider} · v{t.version} · region {t.dataRegion}
                  </div>
                  <details className="mt-2">
                    <summary className="text-[11px] text-slate-600 cursor-pointer">Vis avtaletekst</summary>
                    <pre className="text-[11px] whitespace-pre-wrap mt-2 bg-slate-50 p-2 rounded border border-slate-100">{t.bodyMd}</pre>
                  </details>
                </div>
                <div className="text-right">
                  {accepted ? (
                    <div>
                      <StatusPill tone="ok">Signert</StatusPill>
                      {acc && (
                        <div className="text-[10px] text-slate-500 mt-1">
                          {new Date(acc.acceptedAt).toLocaleString("nb-NO")}
                        </div>
                      )}
                    </div>
                  ) : (
                    <Button
                      onClick={() => acceptMut.mutate(t.id)}
                      disabled={acceptMut.isPending}
                      className={`${accent.bg} text-white hover:opacity-90`}
                      data-testid={`btn-accept-dpa-${t.provider}`}
                    >
                      {acceptMut.isPending ? "Signerer…" : "Signér"}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        title="WCAG-varsling pr. front"
        subtitle="Eier kan styre terskel, slå varsel av/på og legge til delte mottakere (team@, support@) i tillegg til front-eierne."
      >
        <div className="space-y-3">
          {(frontsQ.data ?? []).length === 0 && (
            <div className="text-[12px] text-slate-500">Ingen fronter funnet.</div>
          )}
          {(frontsQ.data ?? []).map((f) => (
            <WcagAlertSettingsRow key={f.id} frontId={f.id} frontName={f.name} frontSlug={f.slug} />
          ))}
        </div>
      </Card>

      <Card title="WCAG 2.2-skann" subtitle="Nattlig axe-core-skann pr. aktiv front — manuell trigger pr. front under">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-[11px] text-slate-500">Filter:</span>
          <button
            onClick={() => setSelectedRunsFront("")}
            className={`px-2 py-1 rounded text-[11px] border ${selectedRunsFront === "" ? `${accent.bg} text-white border-transparent` : "border-slate-200"}`}
            data-testid="btn-wcag-front-all"
          >
            Alle
          </button>
          {(frontsQ.data ?? []).map((f) => (
            <button
              key={f.id}
              onClick={() => setSelectedRunsFront(f.id)}
              className={`px-2 py-1 rounded text-[11px] border ${selectedRunsFront === f.id ? `${accent.bg} text-white border-transparent` : "border-slate-200"}`}
              data-testid={`btn-wcag-front-${f.slug}`}
            >
              {f.name}
            </button>
          ))}
          <div className="ml-auto flex gap-2">
            {(frontsQ.data ?? []).map((f) => (
              <Button
                key={f.id}
                variant="outline"
                onClick={() => scanMut.mutate(f.id)}
                disabled={scanMut.isPending}
                data-testid={`btn-wcag-scan-${f.slug}`}
              >
                Skann {f.name}
              </Button>
            ))}
          </div>
        </div>
        {runsQ.isLoading && <div className="text-[12px] text-slate-500">Henter skann…</div>}
        {runs.length === 0 && !runsQ.isLoading && (
          <div className="text-[12px] text-slate-500">Ingen skann ennå. Klikk "Skann …" over for å starte.</div>
        )}
        {runs.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] tracking-wider text-slate-500 uppercase border-b border-slate-100">
              <tr>
                <th className="text-left py-2">Tidspunkt</th>
                <th className="text-left">URL</th>
                <th className="text-left">Status</th>
                <th className="text-right">Score</th>
                <th className="text-right">Avvik</th>
                <th className="text-right">Krit/Alv</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-b border-slate-50" data-testid={`row-wcag-${r.id}`}>
                  <td className="py-2 text-[11px] text-slate-500">{new Date(r.startedAt).toLocaleString("nb-NO")}</td>
                  <td className="text-[12px] text-slate-700 font-mono truncate max-w-[280px]">{r.url}</td>
                  <td>
                    {r.status === "completed"
                      ? <StatusPill tone={scoreTone(r.score)}>{r.status}</StatusPill>
                      : r.status === "failed"
                        ? <StatusPill tone="crit">{r.status}</StatusPill>
                        : <StatusPill tone="info">{r.status}</StatusPill>}
                  </td>
                  <td className="text-right">
                    <span data-testid={`text-wcag-score-${r.id}`}>{r.status === "completed" ? r.score : "—"}</span>
                  </td>
                  <td className="text-right text-[12px]">{r.violationCount}</td>
                  <td className="text-right text-[11px]">{r.criticalCount}/{r.seriousCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </NerveShell>
  );
}

// Task #2798 — Editor for per-front WCAG-varslings-config.
//
// Default-policy (score < 70 ELLER kritisk > 0, sendt til alle eier-brukere)
// matcher API-default når raden er tom. UI-en lar eier heve terskelen, slå
// av varselet, eller dirigere varselet til en delt postkasse i stedet for
// personlige eier-adresser. Vi henter effektiv config via samme endepunkt
// som lavt-lager-varselet (`/api/admin/fronts/:id/alert-settings`).
function WcagAlertSettingsRow({
  frontId, frontName, frontSlug,
}: { frontId: string; frontName: string; frontSlug: string }) {
  const { toast } = useToast();
  const queryKey = [`/api/admin/fronts/${frontId}/alert-settings`];
  const cfgQ = useQuery<AlertSettingsResponse>({
    queryKey,
    queryFn: () => fetchJson<AlertSettingsResponse>(`/api/admin/fronts/${frontId}/alert-settings`),
  });
  const [draft, setDraft] = useState<WcagAlertCfg | null>(null);
  const [recipientInput, setRecipientInput] = useState("");
  const current = draft ?? cfgQ.data?.wcag ?? null;
  const dirty = draft !== null && cfgQ.data && JSON.stringify(draft) !== JSON.stringify(cfgQ.data.wcag);

  const saveMut = useMutation({
    mutationFn: async (next: WcagAlertCfg) => {
      const res = await fetch(`/api/admin/fronts/${frontId}/alert-settings`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wcag: next }),
      });
      if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
      return res.json() as Promise<AlertSettingsResponse>;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey });
      setDraft(null);
      setRecipientInput("");
      toast({ title: "WCAG-varsling lagret" });
    },
    onError: (e: Error) =>
      toast({ title: "Kunne ikke lagre", description: e.message, variant: "destructive" }),
  });

  const update = (patch: Partial<WcagAlertCfg>) => {
    if (!current) return;
    setDraft({ ...current, ...patch });
  };

  const addRecipient = () => {
    if (!current) return;
    const v = recipientInput.trim().toLowerCase();
    if (!v) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
      toast({ title: "Ugyldig e-post", description: v, variant: "destructive" });
      return;
    }
    if (current.extraRecipients.includes(v)) {
      setRecipientInput("");
      return;
    }
    update({ extraRecipients: [...current.extraRecipients, v] });
    setRecipientInput("");
  };

  const removeRecipient = (email: string) => {
    if (!current) return;
    update({ extraRecipients: current.extraRecipients.filter((r) => r !== email) });
  };

  return (
    <div
      className="border border-slate-200 rounded p-3 space-y-2"
      data-testid={`row-wcag-alert-${frontSlug}`}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-[160px]">
          <div className="text-sm font-medium text-slate-800">{frontName}</div>
          <div className="text-[11px] text-slate-500 font-mono">{frontSlug}</div>
        </div>
        {cfgQ.isLoading && <div className="text-[11px] text-slate-500">Henter…</div>}
        {cfgQ.isError && (
          <div className="text-[11px] text-rose-700">
            Feil: {(cfgQ.error as Error).message}
          </div>
        )}
        {current && (
          <>
            <label className="text-[12px] text-slate-600 flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={current.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
                data-testid={`checkbox-wcag-enabled-${frontSlug}`}
              />
              Aktivert
            </label>
            <label className="text-[12px] text-slate-600 flex items-center gap-1.5">
              Terskel-score
              <input
                type="number"
                min={0}
                max={100}
                className="w-20 border border-slate-200 px-2 py-1 text-xs disabled:opacity-50"
                value={current.scoreThreshold}
                disabled={!current.enabled}
                onChange={(e) => {
                  const n = Math.max(0, Math.min(100, Math.floor(Number(e.target.value) || 0)));
                  update({ scoreThreshold: n });
                }}
                data-testid={`input-wcag-threshold-${frontSlug}`}
              />
            </label>
            <label className="text-[12px] text-slate-600 flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={current.criticalAlwaysTriggers}
                disabled={!current.enabled}
                onChange={(e) => update({ criticalAlwaysTriggers: e.target.checked })}
                data-testid={`checkbox-wcag-critical-${frontSlug}`}
              />
              Kritiske avvik utløser alltid
            </label>
            <label className="text-[12px] text-slate-600 flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={current.replaceOwnerRecipients}
                disabled={!current.enabled}
                onChange={(e) => update({ replaceOwnerRecipients: e.target.checked })}
                data-testid={`checkbox-wcag-replace-owners-${frontSlug}`}
              />
              Erstatt eier-mottakere
            </label>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                className="text-xs border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
                onClick={() => { setDraft(null); setRecipientInput(""); }}
                disabled={!dirty || saveMut.isPending}
                data-testid={`btn-wcag-cancel-${frontSlug}`}
              >
                Forkast
              </button>
              <button
                type="button"
                className="text-xs bg-blue-600 text-white px-2 py-1 disabled:opacity-40"
                onClick={() => draft && saveMut.mutate(draft)}
                disabled={!dirty || saveMut.isPending}
                data-testid={`btn-wcag-save-${frontSlug}`}
              >
                {saveMut.isPending ? "Lagrer…" : "Lagre"}
              </button>
            </div>
          </>
        )}
      </div>
      {current && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-slate-500 min-w-[160px]">
            Ekstra mottakere
            {current.replaceOwnerRecipients
              ? " (eier-listen droppes)"
              : " (i tillegg til eierne)"}
          </span>
          <div
            className="flex flex-wrap gap-1"
            data-testid={`list-wcag-recipients-${frontSlug}`}
          >
            {current.extraRecipients.length === 0 && (
              <span className="text-[11px] text-slate-400 italic">Ingen lagt til</span>
            )}
            {current.extraRecipients.map((email) => (
              <span
                key={email}
                className="inline-flex items-center gap-1 bg-violet-50 border border-violet-200 px-1.5 py-0.5 text-[11px] font-mono rounded"
                data-testid={`chip-wcag-recipient-${frontSlug}-${email}`}
              >
                {email}
                <button
                  type="button"
                  className="text-violet-700 hover:text-violet-900"
                  onClick={() => removeRecipient(email)}
                  disabled={!current.enabled}
                  data-testid={`btn-wcag-remove-recipient-${frontSlug}-${email}`}
                  aria-label={`Fjern ${email}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <input
            type="email"
            className="border border-slate-200 px-2 py-1 text-xs flex-1 min-w-[200px] disabled:opacity-50"
            placeholder="team@firma.no"
            value={recipientInput}
            disabled={!current.enabled || current.extraRecipients.length >= 20}
            onChange={(e) => setRecipientInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); addRecipient(); }
            }}
            data-testid={`input-wcag-recipient-${frontSlug}`}
          />
          <button
            type="button"
            className="text-xs border border-slate-200 px-2 py-1 hover:bg-slate-50 disabled:opacity-40"
            onClick={addRecipient}
            disabled={!current.enabled || !recipientInput.trim() || current.extraRecipients.length >= 20}
            data-testid={`btn-wcag-add-recipient-${frontSlug}`}
          >
            Legg til
          </button>
        </div>
      )}
    </div>
  );
}
