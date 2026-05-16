// Task #2489 — Per-tenant status-side på /status/:slug.
//
// Henter cachet (60 s) status-data fra
// /api/public/observability/status/:slug. Designen følger den eksisterende
// /status-siden — minimal "statuspage.io"-stil — men er filtrert til den
// gitte tenanten.
import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";

interface IncidentDto {
  id: string;
  component: string;
  title: string;
  description: string | null;
  status: string;
  severity: string;
  startedAt: string;
  resolvedAt?: string | null;
  durationMinutes?: number | null;
}
interface StatusDto {
  tenant: { id: string; slug: string; name: string };
  generatedAt: string;
  uptimeWindowDays: number;
  uptimePercent: number;
  totalIncidents: number;
  totalDowntimeMinutes: number;
  ongoing: IncidentDto[];
  recent: IncidentDto[];
}

function overallFromUptime(pct: number, ongoingCount: number): "operational" | "degraded" | "partial" | "major" {
  if (ongoingCount > 0) return pct < 95 ? "major" : pct < 99 ? "partial" : "degraded";
  return "operational";
}

const STATUS_LABEL: Record<string, string> = {
  operational: "Alle systemer fungerer normalt",
  degraded: "Treghet i enkelte tjenester",
  partial: "Delvis avbrudd",
  major: "Større avbrudd",
};
const STATUS_BG: Record<string, string> = {
  operational: "bg-emerald-600",
  degraded: "bg-amber-500",
  partial: "bg-orange-600",
  major: "bg-red-600",
};

export default function TenantStatusPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params.slug || "").toLowerCase();

  const q = useQuery<StatusDto>({
    queryKey: ["public-status", slug],
    queryFn: async () => {
      const r = await fetch(`/api/public/observability/status/${encodeURIComponent(slug)}`);
      if (r.status === 404) throw new Error("Fant ingen tenant med denne slug-en");
      if (!r.ok) throw new Error("Status-data kunne ikke lastes");
      return r.json();
    },
    refetchInterval: 30_000,
    retry: 1,
  });

  if (q.isLoading) {
    return <div className="max-w-3xl mx-auto p-8 text-center text-zinc-500" data-testid="status-loading">Laster status…</div>;
  }
  if (q.isError) {
    return (
      <div className="max-w-3xl mx-auto p-8" data-testid="status-error">
        <h1 className="text-2xl font-semibold mb-2">Status</h1>
        <p className="text-red-600">{String((q.error as Error)?.message ?? "Ukjent feil")}</p>
      </div>
    );
  }
  const data = q.data!;
  const overall = overallFromUptime(data.uptimePercent, data.ongoing.length);

  return (
    <div className="max-w-3xl mx-auto p-6 sm:p-8" data-testid="page-tenant-status">
      <header className="mb-6">
        <div className="text-xs uppercase tracking-wide text-zinc-500" data-testid="text-tenant-slug">{data.tenant.slug}</div>
        <h1 className="text-2xl sm:text-3xl font-semibold" data-testid="text-tenant-name">{data.tenant.name}</h1>
      </header>

      <div
        data-testid="status-banner"
        className={`text-white rounded-lg p-5 mb-6 ${STATUS_BG[overall]}`}
      >
        <div className="text-sm opacity-90">Samlet status</div>
        <div className="text-xl font-medium" data-testid="text-overall-status">{STATUS_LABEL[overall]}</div>
        <div className="text-xs opacity-80 mt-1">Oppdatert {new Date(data.generatedAt).toLocaleString("nb-NO")}</div>
      </div>

      <div className="grid grid-cols-3 gap-3 mb-6 text-sm">
        <div className="border rounded p-3" data-testid="stat-uptime">
          <div className="text-xs opacity-60">Uptime ({data.uptimeWindowDays} d)</div>
          <div className="text-lg font-semibold tabular-nums">{data.uptimePercent.toFixed(2)} %</div>
        </div>
        <div className="border rounded p-3" data-testid="stat-incidents">
          <div className="text-xs opacity-60">Hendelser</div>
          <div className="text-lg font-semibold tabular-nums">{data.totalIncidents}</div>
        </div>
        <div className="border rounded p-3" data-testid="stat-downtime">
          <div className="text-xs opacity-60">Down-tid</div>
          <div className="text-lg font-semibold tabular-nums">{data.totalDowntimeMinutes} min</div>
        </div>
      </div>

      <section className="mb-8">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 mb-3">Pågående hendelser</h2>
        {data.ongoing.length === 0 ? (
          <p className="text-sm text-zinc-600" data-testid="text-no-active-incidents">Ingen pågående hendelser.</p>
        ) : (
          <ul className="space-y-3">
            {data.ongoing.map((i) => (
              <li key={i.id} className="border rounded p-3" data-testid={`row-active-${i.id}`}>
                <div className="text-sm font-medium">{i.title}</div>
                <div className="text-xs text-zinc-500">{i.severity} · {i.component} · startet {new Date(i.startedAt).toLocaleString("nb-NO")}</div>
                {i.description && <p className="text-sm mt-2">{i.description}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-zinc-500 mb-3">Historikk (siste {data.uptimeWindowDays} dager)</h2>
        {data.recent.length === 0 ? (
          <p className="text-sm text-zinc-600">Ingen hendelser i perioden.</p>
        ) : (
          <ul className="space-y-3">
            {data.recent.map((i) => (
              <li key={i.id} className="border rounded p-3" data-testid={`row-recent-${i.id}`}>
                <div className="text-sm font-medium">{i.title}</div>
                <div className="text-xs text-zinc-500">
                  {i.severity} · {new Date(i.startedAt).toLocaleString("nb-NO")}
                  {i.resolvedAt && ` → løst ${new Date(i.resolvedAt).toLocaleString("nb-NO")}`}
                  {typeof i.durationMinutes === "number" && ` (${i.durationMinutes} min)`}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
