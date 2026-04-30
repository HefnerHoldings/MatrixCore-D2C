// Public /status — viser komponent-status og pågående/historiske
// hendelser. Pollerer hvert 30. sek. så banneret oppdateres uten reload.
// Designen er bevisst minimal og kjent fra "statuspage.io"-standarden:
// stor banner med samlet status, komponent-tabell, åpne hendelser,
// historikk siste 14 dager.
import { useQuery } from "@tanstack/react-query";

interface ComponentDto {
  key: string;
  name: string;
  description: string | null;
  status: string;
  updatedAt: string;
}
interface UpdateDto { id: string; status: string; message: string; postedAt: string }
interface IncidentDto {
  id: string;
  title: string;
  status: string;
  severity: string;
  componentKeys: string[] | null;
  body: string | null;
  startedAt: string;
  resolvedAt: string | null;
  updates: UpdateDto[];
}
interface StatusDto {
  overall: string;
  updatedAt: string;
  components: ComponentDto[];
  activeIncidents: IncidentDto[];
  recentIncidents: IncidentDto[];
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
  major: "bg-rose-600",
};

const STATUS_DOT: Record<string, string> = {
  operational: "bg-emerald-500",
  degraded: "bg-amber-500",
  partial: "bg-orange-500",
  major: "bg-rose-500",
};

const COMP_STATUS_LABEL: Record<string, string> = {
  operational: "OK",
  degraded: "Treghet",
  partial: "Delvis nede",
  major: "Nede",
};

const INC_STATUS_LABEL: Record<string, string> = {
  investigating: "Undersøker",
  identified: "Identifisert",
  monitoring: "Monitorerer",
  resolved: "Løst",
};

const SEVERITY_LABEL: Record<string, string> = {
  minor: "Mindre", major: "Stor", critical: "Kritisk", maintenance: "Vedlikehold",
};

export default function StatusPage() {
  const q = useQuery({
    queryKey: ["/api/status"],
    queryFn: async () => {
      const res = await fetch("/api/status");
      if (!res.ok) throw new Error(`${res.status}`);
      return (await res.json()) as StatusDto;
    },
    refetchInterval: 30_000,
  });

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" data-testid="page-status">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-6 py-5 flex items-center justify-between">
          <div>
            <div className="text-lg font-semibold tracking-tight">matrixCORE Status</div>
            <div className="text-[12px] text-slate-500">Sanntidsstatus for plattformen og kjernesystemene.</div>
          </div>
          <a href="/" className="text-[12px] text-slate-500 hover:text-slate-800" data-testid="link-home">← Tilbake</a>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-6">
        {q.isLoading && <div className="text-sm text-slate-500" data-testid="text-loading">Henter status …</div>}
        {q.isError && <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded px-3 py-2" data-testid="text-error">Kunne ikke hente status. Prøv på nytt om litt.</div>}
        {q.data && (
          <>
            <div className={`rounded-lg text-white px-5 py-4 ${STATUS_BG[q.data.overall] ?? "bg-slate-600"}`} data-testid="banner-overall">
              <div className="text-sm font-semibold tracking-wider uppercase opacity-90">Status</div>
              <div className="text-xl font-semibold mt-0.5">{STATUS_LABEL[q.data.overall] ?? q.data.overall}</div>
              <div className="text-[11px] opacity-80 mt-1">Sist oppdatert {new Date(q.data.updatedAt).toLocaleString("nb-NO")}</div>
            </div>

            <section className="mt-6 bg-white border border-slate-200 rounded-lg overflow-hidden" data-testid="section-components">
              <div className="px-5 py-3 border-b border-slate-200 text-sm font-semibold">Komponenter</div>
              {q.data.components.length === 0 && <div className="px-5 py-4 text-sm text-slate-500" data-testid="text-no-components">Ingen komponenter overvåkes.</div>}
              {q.data.components.map((c) => (
                <div key={c.key} className="flex items-center justify-between px-5 py-3 border-b border-slate-100 last:border-0" data-testid={`row-comp-${c.key}`}>
                  <div>
                    <div className="text-sm font-medium">{c.name}</div>
                    {c.description && <div className="text-[11px] text-slate-500">{c.description}</div>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${STATUS_DOT[c.status] ?? "bg-slate-300"}`} />
                    <span className="text-[12px] text-slate-700">{COMP_STATUS_LABEL[c.status] ?? c.status}</span>
                  </div>
                </div>
              ))}
            </section>

            {q.data.activeIncidents.length > 0 && (
              <section className="mt-6" data-testid="section-active">
                <div className="text-sm font-semibold mb-2">Aktive hendelser</div>
                <div className="space-y-3">
                  {q.data.activeIncidents.map((i) => <IncidentCard key={i.id} inc={i} />)}
                </div>
              </section>
            )}

            <section className="mt-6" data-testid="section-recent">
              <div className="text-sm font-semibold mb-2">Historikk siste 14 dager</div>
              {q.data.recentIncidents.length === 0 ? (
                <div className="text-[12px] text-slate-500 bg-white border border-slate-200 rounded px-4 py-3" data-testid="text-no-recent">Ingen registrerte hendelser i denne perioden.</div>
              ) : (
                <div className="space-y-3">
                  {q.data.recentIncidents.map((i) => <IncidentCard key={i.id} inc={i} />)}
                </div>
              )}
            </section>
          </>
        )}
        <footer className="mt-10 text-center text-[11px] text-slate-400">
          Denne siden oppdateres automatisk. Spørsmål? Kontakt drift på support@matrixcore.no
        </footer>
      </main>
    </div>
  );
}

function IncidentCard({ inc }: { inc: IncidentDto }) {
  return (
    <div className="bg-white border border-slate-200 rounded-lg" data-testid={`card-incident-${inc.id}`}>
      <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between">
        <div className="text-sm font-semibold">{inc.title}</div>
        <span className={`text-[10px] px-2 py-0.5 rounded ${inc.status === "resolved" ? "bg-emerald-100 text-emerald-800" : inc.severity === "critical" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}`}>
          {inc.status === "resolved" ? "LØST" : SEVERITY_LABEL[inc.severity] ?? inc.severity}
        </span>
      </div>
      <div className="px-5 py-3 text-[11px] text-slate-500">
        Startet {new Date(inc.startedAt).toLocaleString("nb-NO")}
        {inc.resolvedAt && <> · løst {new Date(inc.resolvedAt).toLocaleString("nb-NO")}</>}
        {inc.componentKeys && inc.componentKeys.length > 0 && <> · {inc.componentKeys.join(", ")}</>}
      </div>
      {inc.body && <div className="px-5 pb-3 text-[12px] text-slate-700 whitespace-pre-wrap">{inc.body}</div>}
      {inc.updates.length > 0 && (
        <div className="border-t border-slate-100 px-5 py-3 space-y-2">
          {inc.updates.map((u) => (
            <div key={u.id} data-testid={`update-${u.id}`}>
              <div className="text-[11px] text-slate-500">{INC_STATUS_LABEL[u.status] ?? u.status} · {new Date(u.postedAt).toLocaleString("nb-NO")}</div>
              <div className="text-[12px] text-slate-800 mt-0.5">{u.message}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
