import { useMemo } from "react";
import { useSearch } from "wouter";
import { NerveShell, nettbutikkNav, KpiCard, Card, ACCENTS } from "./_shell";
import { useMockApiResource } from "@/lib/useMockApi";

const accent = ACCENTS.blue;
const nav = nettbutikkNav("kunder");

const faner = ["Profil", "Ordrehistorikk", "Sporings-tidslinje", "Kommunikasjon", "AI-anbefalinger"];

const DEFAULT_CUSTOMER_ID = "AB";

type Kpi = { label: string; verdi: string };
type Tag = { navn: string; tone: string };
type Ordre = { id: string; dato: string; belop: string; status: string };
type Hendelse = { ikon: string; tekst: string; tid: string };
type Adresse = { gate: string; postnr: string; by: string; type: string };

type CustomerRecord = {
  navn?: string;
  initialer?: string;
  segment?: string;
  by?: string;
  aktivSiden?: string;
  epost?: string;
  telefon?: string;
  kpiRader: Kpi[];
  tagger: Tag[];
  ordrer: Ordre[];
  totalAntallOrdrer: number;
  interaksjoner: Hendelse[];
  adresse: Adresse;
};

const KPI_ICONS = ["$", "◐", "▣", "◔"];
const KPI_SUBS = ["livstidsverdi", "RFM-score", "snitt pr ordre", "siste aktivitet"];

function tagPillClass(tone: string): string {
  switch (tone) {
    case "VIP":     return "bg-amber-50 text-amber-700";
    case "Loyal":   return "bg-emerald-50 text-emerald-700";
    case "Steady":  return "bg-cyan-50 text-cyan-700";
    case "Risiko":  return "bg-rose-50 text-rose-700";
    case "Tapt":    return "bg-slate-100 text-slate-500";
    case "Ny":      return "bg-blue-50 text-blue-700";
    case "violet":  return "bg-violet-50 text-violet-700";
    default:        return `${accent.soft} ${accent.text}`;
  }
}

function buildSubtitle(record: CustomerRecord): string {
  const bits: string[] = [];
  if (record.segment) bits.push(record.segment);
  if (record.by) bits.push(record.by);
  if (record.aktivSiden) bits.push(`Aktiv siden ${record.aktivSiden}`);
  return bits.join(" — ");
}

function readIdFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("id");
  if (raw && raw.trim().length > 0) return raw.trim();
  return DEFAULT_CUSTOMER_ID;
}

export default function KundeDetalj() {
  const search = useSearch();
  const id = useMemo(() => readIdFromSearch(search), [search]);
  const state = useMockApiResource<CustomerRecord>("customers", id);

  const fallbackNavn = `Kunde ${id}`;
  const navn = state.status === "ready" ? (state.data.navn ?? fallbackNavn) : fallbackNavn;
  const subtitle = state.status === "ready" ? buildSubtitle(state.data) : "Henter kunde-data …";

  return (
    <NerveShell
      activeHub="nettbutikk"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Nettbutikk", "Kunder", navn]}
      pageTitle={navn}
      pageSubtitle={subtitle}
      nav={nav}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-vis-historikk">Vis historikk →</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-rediger-kunde">Rediger ✎</button>
        </>
      }
    >
      {state.status === "loading" && (
        <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500" data-testid="state-laster">
          <span className="animate-pulse">◐ Henter kunde …</span>
        </div>
      )}

      {state.status === "error" && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700" data-testid="state-feil">
          <div className="font-medium">Kunne ikke hente kunde-data</div>
          <div className="text-[12px] mt-1 opacity-90">{state.message}</div>
        </div>
      )}

      {state.status === "empty" && (
        <div className="rounded-lg border border-dashed border-slate-200 bg-white p-6 text-sm text-slate-500" data-testid="state-ikke-funnet">
          <div className="font-medium text-slate-700">Fant ingen kunde med id «{id}»</div>
          <div className="mt-1 text-[12px]">
            Søk etter kunden på nytt, eller velg en annen kunde fra kommando-paletten (⌘K).
          </div>
        </div>
      )}

      {state.status === "ready" && (
        <ReadyContent record={state.data} customerId={id} />
      )}
    </NerveShell>
  );
}

function ReadyContent({ record, customerId }: { record: CustomerRecord; customerId: string }) {
  const kpis = record.kpiRader.slice(0, 4);
  return (
    <>
      <div className="grid grid-cols-4 gap-4" data-testid={`kunde-detalj-${customerId}`}>
        {(kpis ?? []).map((k, i) => (
          <KpiCard
            key={k.label}
            accent={accent}
            label={(k.label ?? "").toUpperCase()}
            value={k.verdi}
            sub={KPI_SUBS[i] ?? ""}
            icon={KPI_ICONS[i] ?? "◐"}
          />
        ))}
      </div>

      <div className="bg-white rounded-lg border border-slate-200 px-4">
        <div className="flex gap-1">
          {(faner ?? []).map((f, i) => (
            <button
              key={f}
              className={`text-[12px] px-3 py-3 border-b-2 transition ${i === 0 ? `${accent.text} border-blue-600 font-semibold` : "border-transparent text-slate-500 hover:text-slate-800"}`}
              data-testid={`tab-${(f ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
            >
              {f}{i === 0 ? " ●" : ""}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-9 space-y-4">
          <Card title="Kontakt">
            <div className="grid grid-cols-3 gap-4 text-[12px]">
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">E-post</div>
                <div className="text-slate-800 font-mono text-[12px]" data-testid="text-kunde-epost">{record.epost ?? "—"}</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Telefon</div>
                <div className="text-slate-800 tabular-nums" data-testid="text-kunde-telefon">{record.telefon ?? "—"}</div>
              </div>
              <div>
                <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1">Adresse</div>
                <div className="text-slate-800" data-testid="text-kunde-adresse">
                  {record.adresse.gate}
                  {record.adresse.postnr ? `, ${record.adresse.postnr} ${record.adresse.by}` : ""}
                </div>
              </div>
            </div>
            {record.tagger.length > 0 && (
              <div className="flex gap-1.5 mt-4 pt-4 border-t border-slate-100">
                {(record.tagger ?? []).map((t) => (
                  <span
                    key={t.navn}
                    className={`text-[11px] px-2 py-0.5 rounded-full font-medium ${tagPillClass(t.tone)}`}
                    data-testid={`tag-kunde-${(t.navn ?? "").toLowerCase()}`}
                  >
                    {t.navn}
                  </span>
                ))}
              </div>
            )}
          </Card>

          <Card title={`Siste ordrer (${record.totalAntallOrdrer} totalt)`}>
            {record.ordrer.length === 0 ? (
              <div className="text-[12px] text-slate-500" data-testid="text-ordrer-tom">
                Ingen ordrer registrert på denne kunden.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {record.ordrer.slice(0, 4).map((o, i) => (
                  <li key={o.id} className="py-2 flex items-center justify-between text-[12px]" data-testid={`row-ordre-${i}`}>
                    <div>
                      <div className="font-mono text-slate-800">{o.id}</div>
                      <div className="text-[11px] text-slate-500">{o.dato} — {o.status}</div>
                    </div>
                    <div className="font-semibold tabular-nums text-slate-800">{o.belop}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="col-span-3" style={{ width: 320 }}>
          <Card title="Verktøy">
            <ul className="space-y-2 text-[12px]">
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-send-epost"><span>Send e-post</span><span className="text-slate-400">✉</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-eksport-csv"><span>Eksport CSV</span><span className="text-slate-400">▤</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-slaa-sammen-duplikater"><span>Slå sammen duplikater</span><span className="text-slate-400">◉</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-slate-50 border border-slate-200" data-testid="btn-manuell-rfm"><span>Manuell RFM-justering</span><span className="text-slate-400">◐</span></button></li>
              <li><button className="w-full text-left flex items-center justify-between px-3 py-2 rounded hover:bg-rose-50 border border-rose-200 text-rose-700" data-testid="btn-blokker-kunde"><span>Blokker</span><span>!</span></button></li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
