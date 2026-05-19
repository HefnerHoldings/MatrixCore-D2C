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
      brand="Royal Tan"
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
