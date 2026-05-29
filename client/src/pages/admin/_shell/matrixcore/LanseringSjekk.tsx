// Task #3097 — Lansering-klar sjekkliste.
// Task #3103 — Viser probe-badge ("verifisert nylig") per rad.
//
// Sentral admin-flate som viser status på alle prod-krav (env-vars,
// webhook-secrets, RLS, CORS, push-config, admin-passord) i sanntid.
// Bruker /api/admin/launch-checklist som sannhetskilde, så samme svar
// brukes både av admin-UI og boot-loggen.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ACCENTS,
  Card,
  NerveShell,
  StatusPill,
  matrixcoreNav,
} from "../shared/_shell";

const accent = ACCENTS.amber;

type LaunchStatus = "ok" | "warn" | "crit";
type LaunchSeverity = "blocker" | "warning" | "info";

interface ProbeResult {
  ok: boolean;
  latencyMs: number;
  detail?: string;
  provedAt: string;
}

interface LaunchCheckRow {
  id: string;
  category: string;
  label: string;
  status: LaunchStatus;
  severity: LaunchSeverity;
  detail: string;
  hint: string;
  docLink?: string;
  probe?: ProbeResult;
}

interface LaunchChecklistSummary {
  generatedAt: string;
  rows: LaunchCheckRow[];
  totals: { ok: number; warn: number; crit: number; blockers: number };
}

function toneFor(status: LaunchStatus): "ok" | "warn" | "crit" {
  if (status === "ok") return "ok";
  if (status === "warn") return "warn";
  return "crit";
}

function statusLabel(status: LaunchStatus): string {
  if (status === "ok") return "OK";
  if (status === "warn") return "Advarsel";
  return "Kritisk";
}

function severityLabel(sev: LaunchSeverity): string {
  if (sev === "blocker") return "Blokker";
  if (sev === "warning") return "Anbefalt";
  return "Info";
}

function ProbeBadge({ probe }: { probe: ProbeResult }) {
  const age = Math.round((Date.now() - new Date(probe.provedAt).getTime()) / 1000);
  const ageLabel = age < 60 ? `${age}s siden` : `${Math.round(age / 60)}m siden`;
  const latLabel = probe.latencyMs > 0 ? ` · ${probe.latencyMs}ms` : "";

  if (probe.ok) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200"
        title={`Probe OK: ${probe.detail ?? ""}`}
        data-testid="badge-probe-ok"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
        verifisert {ageLabel}{latLabel}
      </span>
    );
  }

  return (
    <span
      className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-red-50 text-red-700 border border-red-200"
      title={`Probe feilet: ${probe.detail ?? ""}`}
      data-testid="badge-probe-fail"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" />
      probe feilet {ageLabel}
    </span>
  );
}

function buildMarkdown(summary: LaunchChecklistSummary): string {
  const lines: string[] = [];
  lines.push(`# Lansering-klar sjekkliste`);
  lines.push("");
  lines.push(`Generert: ${new Date(summary.generatedAt).toLocaleString("nb-NO")}`);
  lines.push("");
  lines.push(
    `**${summary.totals.ok} OK** · **${summary.totals.warn} advarsler** · **${summary.totals.crit} kritiske** (${summary.totals.blockers} blokker(e))`,
  );
  lines.push("");
  lines.push(`| Status | Probe | Alvor | Kategori | Krav | Detalj | Tips |`);
  lines.push(`| --- | --- | --- | --- | --- | --- | --- |`);
  for (const r of summary.rows) {
    const probeCell = r.probe
      ? r.probe.ok
        ? `✓ verifisert (${r.probe.latencyMs}ms)`
        : `✗ feilet: ${r.probe.detail ?? ""}`
      : "—";
    lines.push(
      `| ${statusLabel(r.status)} | ${probeCell} | ${severityLabel(r.severity)} | ${r.category} | ${r.label} | ${r.detail.replace(/\|/g, "\\|")} | ${r.hint.replace(/\|/g, "\\|")} |`,
    );
  }
  return lines.join("\n");
}

export default function LanseringSjekk() {
  const [onlyBlockers, setOnlyBlockers] = useState(false);

  const dataQ = useQuery<LaunchChecklistSummary>({
    queryKey: ["launch-checklist"],
    queryFn: async () => {
      const r = await fetch("/api/admin/launch-checklist", { credentials: "include" });
      if (!r.ok) throw new Error("Kunne ikke hente sjekklisten");
      return r.json();
    },
  });

  const filteredRows = useMemo(() => {
    if (!dataQ.data) return [];
    if (!onlyBlockers) return dataQ.data.rows;
    return dataQ.data.rows.filter((r) => r.severity === "blocker" && r.status !== "ok");
  }, [dataQ.data, onlyBlockers]);

  const probeCount = useMemo(() => {
    if (!dataQ.data) return { total: 0, ok: 0, fail: 0 };
    const probed = dataQ.data.rows.filter((r) => r.probe);
    return {
      total: probed.length,
      ok: probed.filter((r) => r.probe!.ok).length,
      fail: probed.filter((r) => !r.probe!.ok).length,
    };
  }, [dataQ.data]);

  const handleExport = () => {
    if (!dataQ.data) return;
    const md = buildMarkdown(dataQ.data);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const ts = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
    a.download = `lansering-sjekk-${ts}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift", "Lansering-sjekk"]}
      pageTitle="Lansering-klar sjekkliste"
      pageSubtitle="Sjekker at alle kritiske prod-krav er på plass: secrets, webhook-hemmeligheter, RLS, CORS, push og admin-passord. Probes verifiserer at secrets faktisk virker (cachet i 60 s)."
      nav={matrixcoreNav("lansering-sjekk")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card title="Sammendrag">
        {dataQ.isLoading && <div className="text-sm opacity-70">Laster…</div>}
        {dataQ.isError && (
          <div className="text-sm text-red-600" data-testid="text-launch-error">
            {String(dataQ.error)}
          </div>
        )}
        {dataQ.data && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 flex-1 min-w-[280px]">
              <Stat label="OK" value={String(dataQ.data.totals.ok)} tone="ok" testId="stat-ok" />
              <Stat label="Advarsler" value={String(dataQ.data.totals.warn)} tone="warn" testId="stat-warn" />
              <Stat label="Kritiske" value={String(dataQ.data.totals.crit)} tone={dataQ.data.totals.crit > 0 ? "crit" : "ok"} testId="stat-crit" />
              <Stat label="Blokkere" value={String(dataQ.data.totals.blockers)} tone={dataQ.data.totals.blockers > 0 ? "crit" : "ok"} testId="stat-blockers" />
              <Stat
                label={`Probes (${probeCount.total})`}
                value={probeCount.fail > 0 ? `${probeCount.fail} feil` : `${probeCount.ok} OK`}
                tone={probeCount.fail > 0 ? "crit" : probeCount.ok > 0 ? "ok" : undefined}
                testId="stat-probes"
              />
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={onlyBlockers}
                  onChange={(e) => setOnlyBlockers(e.target.checked)}
                  data-testid="checkbox-only-blockers"
                />
                Kun blokkere
              </label>
              <button
                type="button"
                className="text-xs px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50"
                onClick={() => dataQ.refetch()}
                data-testid="button-refresh"
              >
                Oppdater
              </button>
              <button
                type="button"
                className="text-xs px-2.5 py-1 rounded border border-slate-300 hover:bg-slate-50"
                onClick={handleExport}
                disabled={!dataQ.data}
                data-testid="button-export-md"
              >
                Eksporter Markdown
              </button>
            </div>
          </div>
        )}
        {dataQ.data && (
          <p className="text-[11px] opacity-60 mt-3">
            Generert {new Date(dataQ.data.generatedAt).toLocaleString("nb-NO")}. Probes caches i 60 s.
          </p>
        )}
      </Card>

      <div className="mt-4">
        <Card title={`Krav (${filteredRows.length})`} subtitle="Rader med probe-badge er verifisert mot den faktiske tjenesten.">
          {!filteredRows.length && (
            <div className="text-sm opacity-60" data-testid="text-no-rows">
              Ingen krav matcher filteret.
            </div>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left opacity-60 border-b border-slate-100">
                <th className="py-1.5 pr-2">Status</th>
                <th className="py-1.5 pr-2">Probe</th>
                <th className="py-1.5 pr-2">Kategori</th>
                <th className="py-1.5 pr-2">Krav</th>
                <th className="py-1.5 pr-2">Detalj</th>
                <th className="py-1.5 pr-2">Tips</th>
                <th className="py-1.5 pr-2">Alvor</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-slate-50 align-top"
                  data-testid={`row-check-${r.id}`}
                >
                  <td className="py-2 pr-2">
                    <StatusPill tone={toneFor(r.status)}>{statusLabel(r.status)}</StatusPill>
                  </td>
                  <td className="py-2 pr-2 whitespace-nowrap">
                    {r.probe ? (
                      <ProbeBadge probe={r.probe} />
                    ) : (
                      <span className="text-[10px] text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-2 pr-2 text-xs text-slate-600">{r.category}</td>
                  <td className="py-2 pr-2 font-mono text-xs">{r.label}</td>
                  <td className="py-2 pr-2 text-xs text-slate-700 max-w-[22rem]">{r.detail}</td>
                  <td className="py-2 pr-2 text-xs text-slate-600 max-w-[20rem]">
                    {r.hint}
                    {r.docLink && (
                      <>
                        {" "}
                        <a
                          href={`/${r.docLink}`}
                          target="_blank"
                          rel="noreferrer"
                          className="underline"
                          data-testid={`link-doc-${r.id}`}
                        >
                          dokumentasjon
                        </a>
                      </>
                    )}
                  </td>
                  <td className="py-2 pr-2 text-xs text-slate-600">{severityLabel(r.severity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </NerveShell>
  );
}

function Stat({
  label,
  value,
  tone,
  testId,
}: {
  label: string;
  value: string;
  tone?: "ok" | "warn" | "crit";
  testId?: string;
}) {
  const toneClass =
    tone === "ok"
      ? "text-emerald-600"
      : tone === "warn"
        ? "text-amber-600"
        : tone === "crit"
          ? "text-red-600"
          : "";
  return (
    <div className="border rounded p-3" data-testid={testId}>
      <div className="text-[11px] opacity-60">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${toneClass}`}>{value}</div>
    </div>
  );
}
