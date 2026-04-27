import { useState } from "react";
import { NerveShell, KpiCard, AiInsightRow, Card, StatusPill, ACCENTS, markedNav } from "./_shell";

const accent = ACCENTS.pink;

type Kanal = "epost" | "sms";
type Status = "publisert" | "utkast" | "arkivert";

type Mal = {
  id: string;
  navn: string;
  kanal: Kanal;
  kategori: string;
  status: Status;
  brukt: number;
  sistRedigert: string;
  apning?: string;
  ctr?: string;
  forhandsvisning: string;
};

const maler: Mal[] = [
  { id: "M-101", navn: "Velkomst — VIP", kanal: "epost", kategori: "Velkomst", status: "publisert", brukt: 1248, sistRedigert: "2 d siden", apning: "42%", ctr: "8.4%", forhandsvisning: "Velkommen til Royal Tan, Sara. Ditt personlige tilbud venter inne." },
  { id: "M-102", navn: "Velkomst — Standard", kanal: "epost", kategori: "Velkomst", status: "publisert", brukt: 8420, sistRedigert: "1 uke siden", apning: "38%", ctr: "6.2%", forhandsvisning: "Hei og velkommen! Her er en 10% rabatt på første kjøp." },
  { id: "M-103", navn: "Forlatt-vogn 1t", kanal: "epost", kategori: "Forlatt vogn", status: "publisert", brukt: 4120, sistRedigert: "3 d siden", apning: "32%", ctr: "12.6%", forhandsvisning: "Du glemte noe — varene venter fortsatt i handlevognen din." },
  { id: "M-104", navn: "Forlatt-vogn 24t (rabatt 5%)", kanal: "epost", kategori: "Forlatt vogn", status: "publisert", brukt: 2840, sistRedigert: "1 uke siden", apning: "28%", ctr: "9.8%", forhandsvisning: "Siste sjanse — bruk koden VENT5 for 5% rabatt på det du la igjen." },
  { id: "M-201", navn: "Forlatt-vogn SMS", kanal: "sms", kategori: "Forlatt vogn", status: "publisert", brukt: 624, sistRedigert: "4 d siden", ctr: "18.4%", forhandsvisning: "Royal Tan: Du glemte noe i handlekurven. Fullfør: rt.no/v/4892" },
  { id: "M-202", navn: "Ordre-bekreftelse SMS", kanal: "sms", kategori: "Transaksjon", status: "publisert", brukt: 412, sistRedigert: "2 uker siden", ctr: "—", forhandsvisning: "Royal Tan: Ordre #4884 er bekreftet. Spor pakken: rt.no/s/4884" },
  { id: "M-203", navn: "Bursdag SMS", kanal: "sms", kategori: "Lojalitet", status: "publisert", brukt: 38, sistRedigert: "1 mnd siden", ctr: "32.4%", forhandsvisning: "Gratulerer med dagen, Sara! Bruk BURS25 for 25% rabatt i dag." },
  { id: "M-105", navn: "Vinn-tilbake 30 d", kanal: "epost", kategori: "Vinn-tilbake", status: "publisert", brukt: 2870, sistRedigert: "6 d siden", apning: "34%", ctr: "6.2%", forhandsvisning: "Vi savner deg, Sara — her er 15% rabatt på din neste bestilling." },
  { id: "M-106", navn: "Mersalg etter kjøp", kanal: "epost", kategori: "Mersalg", status: "utkast", brukt: 0, sistRedigert: "I går", forhandsvisning: "Komplettér Royal Tan-rutinen din med disse anbefalte produktene." },
  { id: "M-107", navn: "Sommerlansering 2026", kanal: "epost", kategori: "Kampanje", status: "utkast", brukt: 0, sistRedigert: "3 d siden", forhandsvisning: "Sommeren er her — utforsk vår nye kolleksjon med begrenset opplag." },
  { id: "M-108", navn: "Black Friday teaser", kanal: "epost", kategori: "Kampanje", status: "arkivert", brukt: 18420, sistRedigert: "5 mnd siden", apning: "48%", ctr: "14.2%", forhandsvisning: "Det starter snart — meld deg på Black Friday-ventelisten." },
  { id: "M-204", navn: "Lager-tilbake SMS", kanal: "sms", kategori: "Lager", status: "publisert", brukt: 64, sistRedigert: "1 uke siden", ctr: "24.6%", forhandsvisning: "Royal Tan: Produktet du ønsket er tilbake på lager. Kjøp her: rt.no/p/{id}" },
];

const kategorier = ["Alle", "Velkomst", "Forlatt vogn", "Vinn-tilbake", "Lojalitet", "Mersalg", "Kampanje", "Transaksjon", "Lager"];

const STATUS_TONE: Record<Status, "ok" | "warn" | "neutral"> = {
  publisert: "ok",
  utkast: "warn",
  arkivert: "neutral",
};

const STATUS_LABEL: Record<Status, string> = {
  publisert: "Publisert",
  utkast: "Utkast",
  arkivert: "Arkivert",
};

const KANAL_LABEL: Record<Kanal, string> = {
  epost: "E-post",
  sms: "SMS",
};

const KANAL_ICON: Record<Kanal, string> = {
  epost: "✉",
  sms: "◇",
};

export default function MalBibliotek() {
  const [kanal, setKanal] = useState<Kanal | "alle">("alle");
  const [kategori, setKategori] = useState<string>("Alle");
  const [statusFilter, setStatusFilter] = useState<Status | "alle">("alle");
  const [valgt, setValgt] = useState<string | null>(null);

  const filtrert = maler.filter((m) => {
    if (kanal !== "alle" && m.kanal !== kanal) return false;
    if (kategori !== "Alle" && m.kategori !== kategori) return false;
    if (statusFilter !== "alle" && m.status !== statusFilter) return false;
    return true;
  });

  const antallEpost = maler.filter((m) => m.kanal === "epost").length;
  const antallSms = maler.filter((m) => m.kanal === "sms").length;
  const antallUtkast = maler.filter((m) => m.status === "utkast").length;

  return (
    <NerveShell
      activeHub="marked"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Markedsføring", "Mal-bibliotek"]}
      pageTitle="Mal-bibliotek"
      pageSubtitle={`${maler.length} maler · ${antallEpost} e-post · ${antallSms} SMS`}
      nav={markedNav("mal")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-import-mal">↶ Importer</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-new-mal">+ Ny mal</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900">Bibliotek for e-post og SMS-maler</div>
        <div className="text-sm text-slate-500 mt-0.5">Sentrale, gjenbrukbare maler for alle markedsføring-flows og kampanjer.</div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard accent={accent} label="TOTALT MALER" value={String(maler.length)} sub={`${antallUtkast} utkast`} delta="+2 denne måneden" deltaTone="up" icon="▤" />
        <KpiCard accent={accent} label="E-POST-MALER" value={String(antallEpost)} sub="publisert + utkast" delta="+1 denne uken" deltaTone="up" icon="✉" />
        <KpiCard accent={accent} label="SMS-MALER" value={String(antallSms)} sub="publisert" delta="0 endring" deltaTone="neutral" icon="◇" />
        <KpiCard accent={accent} label="MEST BRUKT" value="18k" sub="Black Friday teaser" delta="arkivert mal" deltaTone="neutral" icon="★" />
      </div>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "MAL FORESLÅTT", text: "Generer en SMS-versjon av 'Vinn-tilbake 30 d' for å øke konvertering", sub: "Nåværende e-post har 6.2% CTR — SMS-supplementer gir typisk +3-5pp." },
          { tone: "advarsel", label: "GAMMEL MAL I BRUK", text: "'Velkomst — Standard' redigert sist for 1 uke siden", sub: "Brukes i 3 flows. Vurder oppdatering med ny brand-stemme fra februar." },
        ]}
      />

      <Card
        title="Filter"
        subtitle="Smal ned bibliotek på kanal, kategori eller status"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <span className="text-[10px] tracking-wider text-slate-500 uppercase w-16">Kanal</span>
            <div className="flex gap-2">
              {(["alle", "epost", "sms"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setKanal(k)}
                  className={`text-[11px] px-2.5 py-1 rounded-md border ${kanal === k ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                  data-testid={`filter-kanal-${k}`}
                >
                  {k === "alle" ? "Alle" : KANAL_LABEL[k]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] tracking-wider text-slate-500 uppercase w-16">Status</span>
            <div className="flex gap-2">
              {(["alle", "publisert", "utkast", "arkivert"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatusFilter(s)}
                  className={`text-[11px] px-2.5 py-1 rounded-md border ${statusFilter === s ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                  data-testid={`filter-status-${s}`}
                >
                  {s === "alle" ? "Alle" : STATUS_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[10px] tracking-wider text-slate-500 uppercase w-16">Kategori</span>
            <div className="flex gap-2 flex-wrap">
              {kategorier.map((k) => (
                <button
                  key={k}
                  onClick={() => setKategori(k)}
                  className={`text-[11px] px-2.5 py-1 rounded-md border ${kategori === k ? `${accent.bg} text-white border-transparent` : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}
                  data-testid={`filter-kategori-${k.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <Card
        title={`Maler (${filtrert.length})`}
        subtitle="Klikk en mal for forhåndsvisning"
      >
        {filtrert.length === 0 ? (
          <div className="text-center py-12 text-sm text-slate-500" data-testid="text-empty-maler">
            Ingen maler matcher filtrene. Prøv å justere kanal, kategori eller status.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filtrert.map((m) => {
              const erValgt = valgt === m.id;
              return (
                <div
                  key={m.id}
                  onClick={() => setValgt(erValgt ? null : m.id)}
                  className={`border rounded-md p-3 cursor-pointer transition ${erValgt ? "border-pink-400 bg-pink-50/30" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"}`}
                  data-testid={`card-mal-${m.id}`}
                >
                  <div className="flex items-start gap-3">
                    <div className={`w-9 h-9 rounded-md grid place-items-center text-sm shrink-0 ${m.kanal === "epost" ? "bg-pink-50 text-pink-600" : "bg-slate-100 text-slate-600"}`}>
                      {KANAL_ICON[m.kanal]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium text-slate-800" data-testid={`text-mal-navn-${m.id}`}>{m.navn}</span>
                        <StatusPill tone={STATUS_TONE[m.status]}>{STATUS_LABEL[m.status]}</StatusPill>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2 flex-wrap">
                        <span data-testid={`text-mal-kanal-${m.id}`}>{KANAL_LABEL[m.kanal]}</span>
                        <span className="text-slate-300">·</span>
                        <span data-testid={`text-mal-kategori-${m.id}`}>{m.kategori}</span>
                        <span className="text-slate-300">·</span>
                        <span data-testid={`text-mal-redigert-${m.id}`}>Sist {m.sistRedigert}</span>
                      </div>
                      {erValgt && (
                        <div className="mt-3 pt-3 border-t border-slate-100 space-y-2" data-testid={`detalj-mal-${m.id}`}>
                          <div className="text-[10px] tracking-wider text-slate-500 uppercase">Forhåndsvisning</div>
                          <div className="text-[12px] text-slate-700 italic bg-slate-50 rounded p-2 border border-slate-100">
                            "{m.forhandsvisning}"
                          </div>
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            <div>
                              <div className="text-[10px] text-slate-500">Brukt</div>
                              <div className="text-[12px] font-semibold text-slate-800 tabular-nums">{m.brukt.toLocaleString("no-NO")}</div>
                            </div>
                            {m.apning && (
                              <div>
                                <div className="text-[10px] text-slate-500">Åpning</div>
                                <div className="text-[12px] font-semibold text-slate-800 tabular-nums">{m.apning}</div>
                              </div>
                            )}
                            {m.ctr && (
                              <div>
                                <div className="text-[10px] text-slate-500">CTR</div>
                                <div className={`text-[12px] font-semibold tabular-nums ${accent.text}`}>{m.ctr}</div>
                              </div>
                            )}
                          </div>
                          <div className="flex gap-2 pt-1">
                            <button
                              onClick={(e) => { e.stopPropagation(); }}
                              className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700"
                              data-testid={`btn-mal-rediger-${m.id}`}
                            >
                              Rediger →
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); }}
                              className="text-[11px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 text-slate-700"
                              data-testid={`btn-mal-dupliser-${m.id}`}
                            >
                              Dupliser
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </NerveShell>
  );
}
