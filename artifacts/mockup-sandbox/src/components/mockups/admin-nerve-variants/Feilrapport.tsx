import { useMemo, useState } from "react";
import { ACCENTS, AiInsightRow, Card, KpiCard, NerveShell, StatusPill, koblingerNav } from "./_shell";

const accent = ACCENTS.emerald;

type ErrorSeverity = "kritisk" | "varsel" | "info";
type ErrorStatus = "ny" | "behandles" | "lost";
type ErrorKategori = "webhook" | "sync" | "auth" | "ratelimit" | "schema" | "timeout";

type ErrorRow = {
  id: string;
  tid: string;
  kilde: string;
  kildeMark: string;
  kildeColor: string;
  kategori: ErrorKategori;
  melding: string;
  detalj: string;
  severity: ErrorSeverity;
  status: ErrorStatus;
  antall: number;
  forsteSett: string;
};

const errors: ErrorRow[] = [
  { id: "f01", tid: "for 38 min", kilde: "Snap Pixel",     kildeMark: "S", kildeColor: "#FFFC00", kategori: "auth",      severity: "kritisk", status: "ny",        antall: 4,   forsteSett: "for 38 min", melding: "Auth-token utløpt",                            detalj: "401 Unauthorized fra Snap Ads API. Token må fornyes via OAuth-flyt." },
  { id: "f02", tid: "for 2 min",  kilde: "Klaviyo",        kildeMark: "K", kildeColor: "#FF6900", kategori: "webhook",   severity: "kritisk", status: "behandles", antall: 12,  forsteSett: "for 18 min", melding: "Signature mismatch — profile.updated",         detalj: "HMAC-signatur stemmer ikke. Sannsynlig årsak: signing-secret rotert hos Klaviyo." },
  { id: "f03", tid: "for 4 min",  kilde: "Shopify",        kildeMark: "S", kildeColor: "#95BF47", kategori: "timeout",   severity: "varsel",  status: "ny",        antall: 1,   forsteSett: "for 4 min",  melding: "Webhook-timeout — fulfillment.update",         detalj: "Mottok ikke 200 OK innen 5s. Retry 1/3 om 30s." },
  { id: "f04", tid: "for 12 min", kilde: "Meta Ads",       kildeMark: "M", kildeColor: "#0668E1", kategori: "ratelimit", severity: "varsel",  status: "ny",        antall: 18,  forsteSett: "for 28 min", melding: "Rate-limit nådd — ads_insights",               detalj: "Brukt 200 av 200 calls/time. Sync pause til 15:32." },
  { id: "f05", tid: "for 22 min", kilde: "WooCommerce",    kildeMark: "W", kildeColor: "#7B57AB", kategori: "schema",    severity: "varsel",  status: "behandles", antall: 3,   forsteSett: "for 1 t",    melding: "Ukjent felt: meta_data.tax_class_v2",          detalj: "Schema-validering feilet på 3 ordre. Felt finnes ikke i mapping." },
  { id: "f06", tid: "for 32 min", kilde: "Klarna",         kildeMark: "K", kildeColor: "#FFB3C7", kategori: "sync",      severity: "info",    status: "lost",      antall: 1,   forsteSett: "for 32 min", melding: "Sync-konflikt løst",                            detalj: "Ordrenummer-kollisjon på #4892. Brukt nyeste timestamp." },
  { id: "f07", tid: "for 1 t",    kilde: "Twilio SMS",     kildeMark: "T", kildeColor: "#F22F46", kategori: "ratelimit", severity: "info",    status: "lost",      antall: 8,   forsteSett: "for 1 t",    melding: "Throttle aktivert",                             detalj: "Begrenset til 1 SMS/sek. Bursten gikk gjennom etter 4 sek pause." },
  { id: "f08", tid: "for 2 t",    kilde: "Resend",         kildeMark: "R", kildeColor: "#000000", kategori: "webhook",   severity: "info",    status: "lost",      antall: 2,   forsteSett: "for 2 t",    melding: "Bounce — ugyldig adresse",                      detalj: "marius.feilstavet@gmal.com — markert som hard bounce. Fjernet fra liste." },
  { id: "f09", tid: "for 3 t",    kilde: "Pinterest Tag",  kildeMark: "P", kildeColor: "#E60023", kategori: "schema",    severity: "varsel",  status: "behandles", antall: 6,   forsteSett: "for 3 t",    melding: "Manglende konvertering-event",                  detalj: "Sjekkout-side mangler Pinterest sin checkout-event-snippet." },
];

const severityPill: Record<ErrorSeverity, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  kritisk: "crit",
  varsel:  "warn",
  info:    "info",
};

const severityLabel: Record<ErrorSeverity, string> = {
  kritisk: "Kritisk",
  varsel:  "Varsel",
  info:    "Info",
};

const statusPill: Record<ErrorStatus, "ok" | "warn" | "crit" | "info" | "neutral"> = {
  ny:        "warn",
  behandles: "info",
  lost:      "ok",
};

const statusLabel: Record<ErrorStatus, string> = {
  ny:        "Ny",
  behandles: "Behandles",
  lost:      "Løst",
};

const kategoriLabel: Record<ErrorKategori, string> = {
  webhook:   "Webhook",
  sync:      "Sync",
  auth:      "Autentisering",
  ratelimit: "Rate-limit",
  schema:    "Schema",
  timeout:   "Timeout",
};

type SeverityFilter = "alle" | ErrorSeverity;
type StatusFilter = "alle" | ErrorStatus;

function KildeMark({ row }: { row: ErrorRow }) {
  const lightOnDark = row.kildeColor === "#FFFC00" ? "text-slate-900" : "text-white";
  return (
    <span
      className={`w-6 h-6 rounded grid place-items-center text-[11px] font-bold shrink-0 ${lightOnDark}`}
      style={{ background: row.kildeColor }}
    >
      {row.kildeMark}
    </span>
  );
}

export default function Feilrapport() {
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>("alle");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("alle");
  const [openId, setOpenId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return errors.filter((e) => {
      if (severityFilter !== "alle" && e.severity !== severityFilter) return false;
      if (statusFilter !== "alle" && e.status !== statusFilter) return false;
      return true;
    });
  }, [severityFilter, statusFilter]);

  const counts = useMemo(() => ({
    total:    errors.length,
    kritisk:  errors.filter((e) => e.severity === "kritisk").length,
    varsel:   errors.filter((e) => e.severity === "varsel").length,
    nye:      errors.filter((e) => e.status === "ny").length,
  }), []);

  const sevFilters: { id: SeverityFilter; label: string }[] = [
    { id: "alle",    label: `Alle (${counts.total})` },
    { id: "kritisk", label: `Kritiske (${counts.kritisk})` },
    { id: "varsel",  label: `Varsler (${counts.varsel})` },
    { id: "info",    label: "Info" },
  ];

  const statFilters: { id: StatusFilter; label: string }[] = [
    { id: "alle",      label: "Alle statuser" },
    { id: "ny",        label: `Nye (${counts.nye})` },
    { id: "behandles", label: "Behandles" },
    { id: "lost",      label: "Løst" },
  ];

  return (
    <NerveShell
      activeHub="koblinger"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Koblinger", "Synk & feil", "Feilrapport"]}
      pageTitle="Feilrapport"
      pageSubtitle="Feil og varsler fra alle koblinger og webhooks"
      nav={koblingerNav("feil")}
      accent={accent}
    >
      <div className="grid grid-cols-4 gap-3" data-testid="kpi-row">
        <KpiCard accent={accent} label="FEIL SISTE 24T" value={String(counts.total)}   sub="alle alvorlighetsgrader"     icon="!" />
        <KpiCard accent={accent} label="KRITISKE"        value={String(counts.kritisk)} sub="krever umiddelbar handling"  delta="2 åpne"          deltaTone="down" icon="!" />
        <KpiCard accent={accent} label="VARSLER"         value={String(counts.varsel)}  sub="bør sjekkes"                 icon="◔" />
        <KpiCard accent={accent} label="NYE"             value={String(counts.nye)}     sub="ikke behandlet ennå"         icon="⊕" />
      </div>

      <AiInsightRow
        items={[
          { tone: "kritisk",  label: "KRITISK · SNAP",     text: "Snap Pixel auth-token må fornyes — feilet 4 ganger siste 38 min.",                              sub: "401 Unauthorized fra Snap Ads API. Fornye token via OAuth-flyt." },
          { tone: "advarsel", label: "ADVARSEL · KLAVIYO", text: "Signature-mismatch: 12 hendelser på 18 min indikerer at signing-secret er rotert hos Klaviyo.", sub: "Hent ny secret fra Klaviyo-dashbordet og oppdater webhook-konfigurasjonen." },
          { tone: "mulighet", label: "OPPSUMMERING",        text: "2 kritiske, 3 varsler og 4 informasjonsfeil. 3 av 9 er løst.",                                  sub: "Median oppløsningstid: 18 min. Ingen feil har eskalert utover automatisk retry." },
        ]}
      />

      <Card title="Filtre">
        <div className="flex flex-wrap gap-2 mb-3" data-testid="filter-severity-row">
          {sevFilters.map((f) => (
            <button
              key={f.id}
              onClick={() => setSeverityFilter(f.id)}
              data-testid={`filter-severity-${f.id}`}
              className={`text-[12px] px-3 py-1.5 rounded-md border transition-colors ${
                severityFilter === f.id
                  ? `${accent.bg} text-white border-transparent`
                  : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2" data-testid="filter-status-row">
          {statFilters.map((f) => (
            <button
              key={f.id}
              onClick={() => setStatusFilter(f.id)}
              data-testid={`filter-status-${f.id}`}
              className={`text-[11px] px-2.5 py-1 rounded-md border transition-colors ${
                statusFilter === f.id
                  ? "bg-slate-900 text-white border-transparent"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </Card>

      <Card
        title={`Feil (${filtered.length})`}
        action={
          <div className="flex gap-2 items-center">
            <button
              className={`text-[11px] ${accent.text} font-mono tracking-wider`}
              data-testid="btn-eksporter-csv"
            >
              → EKSPORTER CSV
            </button>
            <button
              className="text-[11px] text-white rounded px-2.5 py-1 font-mono tracking-wider"
              style={{ background: accent.hex }}
              data-testid="btn-marker-lost"
            >
              ✓ MARKER VALGTE SOM LØST
            </button>
          </div>
        }
      >
        <div className="divide-y divide-slate-100" data-testid="list-errors">
          {filtered.map((e) => {
            const isOpen = openId === e.id;
            return (
              <div key={e.id} data-testid={`row-error-${e.id}`}>
                <button
                  className="w-full flex items-start gap-3 py-3 text-left hover:bg-slate-50/40 transition-colors"
                  onClick={() => setOpenId(isOpen ? null : e.id)}
                  data-testid={`btn-toggle-${e.id}`}
                >
                  <KildeMark row={e} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] font-medium text-slate-900" data-testid={`text-melding-${e.id}`}>
                        {e.melding}
                      </span>
                      <StatusPill tone={severityPill[e.severity]}>{severityLabel[e.severity]}</StatusPill>
                      <StatusPill tone={statusPill[e.status]}>{statusLabel[e.status]}</StatusPill>
                      <span className="text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded" data-testid={`badge-kategori-${e.id}`}>
                        {kategoriLabel[e.kategori]}
                      </span>
                      {e.antall > 1 && (
                        <span className="text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded font-medium" data-testid={`badge-antall-${e.id}`}>
                          ×{e.antall}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
                      <span data-testid={`text-kilde-${e.id}`}>{e.kilde}</span>
                      <span>·</span>
                      <span data-testid={`text-sist-${e.id}`}>Sist: {e.tid}</span>
                      <span>·</span>
                      <span data-testid={`text-forste-${e.id}`}>Først: {e.forsteSett}</span>
                    </div>
                  </div>
                  <span className="text-slate-400 text-[14px] shrink-0 pt-0.5">{isOpen ? "−" : "+"}</span>
                </button>
                {isOpen && (
                  <div className="pb-4 pl-9 pr-3" data-testid={`detail-${e.id}`}>
                    <div className="bg-slate-50 border border-slate-200 rounded-md p-3">
                      <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Detaljer</div>
                      <div className="text-[12px] text-slate-700 leading-relaxed">{e.detalj}</div>
                      <div className="flex gap-2 mt-3">
                        <button
                          className={`text-[11px] ${accent.bg} text-white rounded px-2.5 py-1`}
                          data-testid={`btn-fix-${e.id}`}
                        >
                          ↻ Forsøk på nytt
                        </button>
                        <button
                          className="text-[11px] border border-slate-200 text-slate-700 rounded px-2.5 py-1 hover:bg-white"
                          data-testid={`btn-marker-lost-${e.id}`}
                        >
                          ✓ Marker som løst
                        </button>
                        <button
                          className="text-[11px] border border-slate-200 text-slate-700 rounded px-2.5 py-1 hover:bg-white"
                          data-testid={`btn-vis-logg-${e.id}`}
                        >
                          ▤ Vis full logg
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <div className="py-8 text-center text-[12px] text-slate-500" data-testid="text-empty">
              Ingen feil matcher filtrene.
            </div>
          )}
        </div>
      </Card>
    </NerveShell>
  );
}
