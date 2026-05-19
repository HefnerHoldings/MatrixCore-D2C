// Task #2758 — Drift-konsoll → Status-side per tenant.
//
// Admin-intern visning av samme data som vises på den offentlige
// /api/public/observability/status/:slug-endpoint-en. Brukes av
// drifts-teamet til å se uptime og pågående/historiske hendelser uten å
// publisere en kunde-vendt status-page først.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { ACCENTS, NerveShell, Card, StatusPill, matrixcoreNav } from "../shared/_shell";

const accent = ACCENTS.amber;

interface StatusPageData {
  tenant: { id: string; slug: string; name: string } | null;
  generatedAt: string;
  uptimeWindowDays: number;
  uptimePercent: number;
  totalIncidents: number;
  totalDowntimeMinutes: number;
  ongoing: Array<{
    id: string;
    component: string;
    title: string;
    description: string | null;
    status: string;
    severity: string;
    startedAt: string;
  }>;
  recent: Array<{
    id: string;
    component: string;
    title: string;
    description: string | null;
    status: string;
    severity: string;
    startedAt: string;
    resolvedAt: string | null;
    durationMinutes: number | null;
  }>;
}

function fmtDate(s: string): string {
  return new Date(s).toLocaleString("nb-NO");
}

export default function StatusSide() {
  const dataQ = useQuery<StatusPageData>({
    queryKey: ["observability-status-page-admin"],
    queryFn: async () => {
      const r = await fetch("/api/admin/observability/status-page", { credentials: "include" });
      if (!r.ok) throw new Error("Status-page feilet");
      return r.json();
    },
  });

  const publicUrl = useMemo(() => {
    if (!dataQ.data?.tenant?.slug) return null;
    return `/api/public/observability/status/${dataQ.data.tenant.slug}`;
  }, [dataQ.data?.tenant?.slug]);

  const uptimeTone = (pct: number): "ok" | "warn" | "danger" => {
    if (pct >= 99.9) return "ok";
    if (pct >= 99.0) return "warn";
    return "danger";
  };

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Drift-konsoll"
      pageCrumbs={["matrixCORE", "Drift-konsoll", "Status-side"]}
      pageTitle="Status-side"
      pageSubtitle="Uptime og hendelser for tenanten. Samme data som leveres på det offentlige status-endpoint-et."
      nav={matrixcoreNav("status-side")}
      accent={accent}
      activeHub="matrixcore"
    >
      <Card title="Sammendrag (siste 90 dager)">
        {dataQ.isLoading && <div className="text-sm opacity-70">Laster…</div>}
        {dataQ.isError && <div className="text-sm text-red-600">{String(dataQ.error)}</div>}
        {dataQ.data && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <Stat label="Tenant" value={dataQ.data.tenant?.name ?? "—"} testId="stat-tenant-name" />
            <Stat
              label="Uptime"
              value={`${dataQ.data.uptimePercent.toFixed(3)} %`}
              tone={uptimeTone(dataQ.data.uptimePercent)}
              testId="stat-uptime-pct"
            />
            <Stat label="Hendelser" value={String(dataQ.data.totalIncidents)} testId="stat-total-incidents" />
            <Stat label="Down-tid (min)" value={String(dataQ.data.totalDowntimeMinutes)} testId="stat-downtime-min" />
          </div>
        )}
        {publicUrl && (
          <p className="text-xs opacity-70 mt-3">
            Offentlig endpoint:{" "}
            <a
              data-testid="link-public-status"
              href={publicUrl}
              target="_blank"
              rel="noreferrer"
              className="font-mono underline"
            >{publicUrl}</a>
          </p>
        )}
      </Card>

      <div className="mt-4">
        <Card title={`Pågående hendelser (${dataQ.data?.ongoing.length ?? 0})`}>
          {!dataQ.data?.ongoing.length && (
            <div className="text-sm opacity-60" data-testid="text-no-ongoing">
              Ingen pågående hendelser. Alt går normalt.
            </div>
          )}
          <ul className="space-y-2">
            {dataQ.data?.ongoing.map((i) => (
              <li key={i.id} className="border rounded p-2" data-testid={`row-ongoing-${i.id}`}>
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{i.title}</div>
                    <div className="text-xs opacity-70">
                      {i.component} · {i.severity} · {i.status} · startet {fmtDate(i.startedAt)}
                    </div>
                    {i.description && <div className="text-xs opacity-80 mt-1">{i.description}</div>}
                  </div>
                  <StatusPill tone={i.severity === "critical" ? "danger" : i.severity === "major" ? "warn" : "neutral"}>
                    {i.severity}
                  </StatusPill>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="mt-4">
        <Card title={`Historikk (${dataQ.data?.recent.length ?? 0})`} subtitle="Alle hendelser i de siste 90 dagene.">
          {!dataQ.data?.recent.length && (
            <div className="text-sm opacity-60">Ingen hendelser registrert.</div>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left opacity-60">
                <th>Tittel</th><th>Komponent</th><th>Alvor</th><th>Startet</th><th>Løst</th><th>Varighet</th>
              </tr>
            </thead>
            <tbody>
              {dataQ.data?.recent.map((i) => (
                <tr key={i.id} data-testid={`row-recent-${i.id}`}>
                  <td className="py-1">{i.title}</td>
                  <td className="py-1">{i.component}</td>
                  <td className="py-1">{i.severity}</td>
                  <td className="py-1 font-mono text-xs">{fmtDate(i.startedAt)}</td>
                  <td className="py-1 font-mono text-xs">{i.resolvedAt ? fmtDate(i.resolvedAt) : "—"}</td>
                  <td className="py-1 text-right tabular-nums">{i.durationMinutes != null ? `${i.durationMinutes} min` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </NerveShell>
  );
}

function Stat({ label, value, tone, testId }: { label: string; value: string; tone?: "ok" | "warn" | "danger"; testId?: string }) {
  const toneClass = tone === "ok" ? "text-emerald-600" : tone === "warn" ? "text-amber-600" : tone === "danger" ? "text-red-600" : "";
  return (
    <div className="border rounded p-3" data-testid={testId}>
      <div className="text-xs opacity-60">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${toneClass}`}>{value}</div>
    </div>
  );
}
