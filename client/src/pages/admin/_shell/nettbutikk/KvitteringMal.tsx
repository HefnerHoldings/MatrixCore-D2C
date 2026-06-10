import { useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
import {
  OrderNotFoundError,
  useOrderDetail,
  type OrderDetail,
  type OrderDetailLine,
} from "@/hooks/useAdminApi";

type RecLine = { tekst: string; sum: string };

function readOrdreFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("ordre");
  return raw ? raw.trim() : "";
}

function parseBelopTallNok(belop: string): number {
  const tall = belop.replace(/[^\d]/g, "");
  return tall ? parseInt(tall, 10) : 0;
}

function parseLineSumOre(sum: string): number {
  // Endepunktet formaterer som "kr 349,00" — desimalene er øre.
  const m = sum.match(/(\d[\d\s]*),(\d{2})/);
  if (m) {
    const kr = parseInt(m[1].replace(/\s/g, ""), 10);
    const ore = parseInt(m[2], 10);
    return kr * 100 + ore;
  }
  return parseBelopTallNok(sum) * 100;
}

function formatNokFromOre(ore: number): string {
  const kr = Math.floor(ore / 100);
  return kr.toLocaleString("nb-NO").replace(/\u00a0/g, " ");
}

function formatOreToDes(ore: number): string {
  return (ore / 100)
    .toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .replace(/\u00a0/g, " ");
}

function padTekst(navn: string, antall: number, prisPerStkOre: number): string {
  const venstre = navn.slice(0, 22).padEnd(22, " ");
  return `${venstre} ${antall} x ${formatOreToDes(prisPerStkOre)}`;
}

function buildProduktLinjer(linjer: OrderDetailLine[]): { linjer: RecLine[]; sumProdukterOre: number } {
  let sumProdukterOre = 0;
  const ut: RecLine[] = linjer.map((l) => {
    const sumOre = typeof l.unitPriceOre === "number"
      ? l.unitPriceOre * l.antall
      : parseLineSumOre(l.sum);
    sumProdukterOre += sumOre;
    const prisPerStkOre = l.antall > 0 ? Math.round(sumOre / l.antall) : sumOre;
    return {
      tekst: padTekst(l.navn, l.antall, prisPerStkOre),
      sum: formatOreToDes(sumOre),
    };
  });
  return { linjer: ut, sumProdukterOre };
}

function tidFraTidslinje(d: OrderDetail | undefined): string {
  const første = d?.tidslinje?.[0]?.tid;
  return første && første !== "—" ? første : "—";
}

function Sep() { return <div className="my-2 text-slate-400 text-[11px] tracking-tight">----------------------------</div>; }

function Row({ l }: { l: RecLine }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[11px] leading-tight">
      <span className="whitespace-pre">{l.tekst}</span>
      <span className="tabular-nums">{l.sum}</span>
    </div>
  );
}

function buildKvitteringTekst(
  ordreNr: string,
  kunde: string,
  tid: string,
  detalj: OrderDetail,
  linjer: RecLine[],
  totaler: RecLine[],
  totalOre: number,
): string {
  const w = 32;
  const sep = "-".repeat(w);
  const center = (s: string) => {
    const pad = Math.max(0, Math.floor((w - s.length) / 2));
    return " ".repeat(pad) + s;
  };
  const between = (left: string, right: string) => {
    const space = Math.max(1, w - left.length - right.length);
    return left + " ".repeat(space) + right;
  };
  const lines: string[] = [];
  lines.push(center("Ditt Produkt AS"));
  lines.push(center("Storgata 1"));
  lines.push(center("0184 Oslo, NO"));
  lines.push(center("MVA 924 188 762"));
  lines.push(sep);
  lines.push(`Ordre #${ordreNr}`);
  lines.push(tid);
  lines.push(`Kunde: ${kunde}`);
  lines.push("Kasse: Nettbutikk");
  lines.push("Selger: Selvbetjent");
  lines.push(sep);
  for (const l of linjer) lines.push(between(l.tekst, l.sum));
  lines.push(sep);
  for (const l of totaler) lines.push(between(l.tekst, l.sum));
  lines.push(between("TOTAL", `${formatNokFromOre(totalOre)},${String(totalOre % 100).padStart(2, "0")}`));
  lines.push(sep);
  lines.push(`Betalt med ${detalj.betaling.metode}`);
  lines.push(`Trans-ID: ${detalj.betaling.ref}`);
  lines.push(sep);
  lines.push(center("Takk for handelen *"));
  lines.push(center("Bytte: 30 dager med kvittering"));
  lines.push(center("eksempel.no"));
  lines.push("");
  return lines.join("\n");
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function KvitteringMal() {
  const search = useSearch();
  const [, setLocation] = useLocation();

  useEffect(() => {
    const styleId = "kvittering-print-style";
    if (document.getElementById(styleId)) return;
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      @media print {
        @page { size: 320px auto; margin: 0; }
        html, body { background: #ffffff !important; margin: 0 !important; padding: 0 !important; }
        body * { visibility: hidden !important; }
        [data-testid="paper-kvittering"], [data-testid="paper-kvittering"] * { visibility: visible !important; }
        [data-testid="paper-kvittering"] {
          position: absolute !important;
          left: 0 !important;
          top: 0 !important;
          width: 320px !important;
          min-height: 0 !important;
          margin: 0 !important;
          padding: 24px 20px !important;
          box-shadow: none !important;
          border: 0 !important;
          background: #ffffff !important;
          color: #000000 !important;
        }
      }
    `;
    document.head.appendChild(style);
    return () => {
      const existing = document.getElementById(styleId);
      if (existing) existing.remove();
    };
  }, []);

  const ordreParam = useMemo(() => readOrdreFromSearch(search), [search]);
  const detailQ = useOrderDetail(ordreParam || null);

  function handleClose() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    setLocation("/admin/p/Ordre");
  }

  // Tom URL — vis tydelig melding i stedet for å laste/feile.
  if (!ordreParam) {
    return (
      <div className="min-h-screen bg-slate-200 py-8 px-6 grid place-items-center" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
        <div className="max-w-md w-full bg-white rounded-md border border-slate-200 p-6 text-center shadow-sm" data-testid="card-mangler-ordre">
          <div className="text-sm font-semibold text-slate-900">Mangler ordre-id</div>
          <div className="text-[12px] text-slate-600 mt-1">Åpne kvitteringen fra en ordre i Ordre-listen.</div>
          <button onClick={handleClose} className="mt-4 text-[12px] bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-lukk">Lukk</button>
        </div>
      </div>
    );
  }

  const erIkkeFunnet = detailQ.error instanceof OrderNotFoundError;
  const detalj = detailQ.data;

  const { linjer: produktLinjer, sumProdukterOre } = useMemo(
    () => detalj ? buildProduktLinjer(detalj.linjer) : { linjer: [] as RecLine[], sumProdukterOre: 0 },
    [detalj],
  );

  // Vi har ikke en separat frakt-sum eller bokført total tilgjengelig fra
  // /api/admin/orders/:id-responsen, så total beregnes som sum av linjer.
  // MVA 25 % er inkludert (25/125 = 20 % av total).
  const totalOre = sumProdukterOre;
  const fraktOre = 0;
  const mvaInklOre = Math.round(totalOre * 0.2);
  const subtotalEksMvaOre = totalOre - mvaInklOre;

  const linjer: RecLine[] = [...produktLinjer, { tekst: "Frakt".padEnd(22, " "), sum: formatOreToDes(fraktOre) }];

  const totaler: RecLine[] = [
    { tekst: "Subtotal", sum: formatOreToDes(subtotalEksMvaOre) },
    { tekst: "MVA 25 %", sum: formatOreToDes(mvaInklOre) },
    { tekst: "Frakt",    sum: formatOreToDes(fraktOre) },
  ];

  const ordreNr = detalj?.orderNumber ?? detalj?.id?.slice(0, 8).toUpperCase() ?? ordreParam.replace(/^#/, "");
  const kunde = detalj?.kontakt?.epost && detalj.kontakt.epost !== "—" ? detalj.kontakt.epost : "—";
  const tid = tidFraTidslinje(detalj);

  function handleLastNed() {
    if (!detalj) return;
    const tekst = buildKvitteringTekst(ordreNr, kunde, tid, detalj, linjer, totaler, totalOre);
    downloadTextFile(`Kvittering-${ordreNr}.txt`, tekst);
  }

  function handleSkrivUt() {
    if (typeof window !== "undefined") window.print();
  }

  // Loading-skjelett.
  if (detailQ.isLoading && !detalj) {
    return (
      <div className="min-h-screen bg-slate-200 py-8 px-6 grid place-items-center" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
        <div className="max-w-[320px] w-full bg-white rounded-md border border-slate-200 p-6 text-center shadow-sm" data-testid="card-laster">
          <div className="text-sm text-slate-700">Laster kvittering …</div>
        </div>
      </div>
    );
  }

  // Ordre ikke funnet — tydelig melding, ingen mock.
  if (erIkkeFunnet || (!detalj && !detailQ.isLoading)) {
    const isError = !!detailQ.error && !erIkkeFunnet;
    return (
      <div className="min-h-screen bg-slate-200 py-8 px-6 grid place-items-center" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
        <div className="max-w-md w-full bg-white rounded-md border border-slate-200 p-6 text-center shadow-sm" data-testid={isError ? "card-feil" : "card-ikke-funnet"}>
          <div className="text-sm font-semibold text-slate-900">
            {isError ? "Kunne ikke hente ordre" : "Ordre ikke funnet"}
          </div>
          <div className="text-[12px] text-slate-600 mt-1" data-testid="text-ordre-param">
            {isError
              ? "Det oppsto en feil ved henting av kvitteringen. Prøv igjen."
              : `Det finnes ingen ordre med id ${ordreParam} i databasen.`}
          </div>
          <div className="flex items-center justify-center gap-2 mt-4">
            <button onClick={() => detailQ.refetch()} className="text-[12px] border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-prov-igjen">Prøv igjen</button>
            <button onClick={handleClose} className="text-[12px] bg-slate-900 text-white rounded-md px-3 py-1.5" data-testid="btn-lukk">Lukk</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-200 py-8 px-6" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="max-w-[320px] mx-auto mb-4 flex items-center justify-between bg-white rounded-md border border-slate-200 px-3 py-2 shadow-sm">
        <div className="text-[11px] text-slate-600 font-mono" data-testid="text-fil-navn">{ordreNr}.txt</div>
        <div className="flex items-center gap-1.5">
          <button onClick={handleLastNed} className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50 flex items-center gap-1" data-testid="btn-last-ned">
            <span aria-hidden>▤</span> Last ned
          </button>
          <button onClick={handleSkrivUt} className="text-[11px] border border-slate-200 rounded-md px-2 py-1 hover:bg-slate-50" data-testid="btn-skriv-ut">Skriv ut</button>
          <button onClick={handleClose} className="text-[11px] bg-slate-900 text-white rounded-md px-2 py-1" data-testid="btn-lukk">Lukk</button>
        </div>
      </div>

      <div
        className="mx-auto bg-white shadow-xl border border-slate-300 font-mono text-slate-900 px-5 py-6"
        style={{ width: 320, minHeight: 860 }}
        data-testid="paper-kvittering"
      >
        <div className="flex flex-col items-center text-center">
          <span className="w-8 h-8 rounded-md bg-slate-900 text-white grid place-items-center text-sm" aria-hidden>◧</span>
          <div className="mt-2 text-[12px] font-bold tracking-widest">Ditt Produkt AS</div>
          <div className="text-[10px] text-slate-600 leading-tight mt-1">
            Storgata 1<br />
            0184 Oslo, NO<br />
            MVA 924 188 762
          </div>
        </div>

        <Sep />

        <div className="text-[11px] leading-tight">
          <div data-testid="text-ordre-id">Ordre #{ordreNr}</div>
          <div className="tabular-nums" data-testid="text-tid">{tid}</div>
          <div data-testid="text-kunde">Kunde: {kunde}</div>
          <div>Kasse: Nettbutikk</div>
        </div>

        <Sep />

        <div className="space-y-1">
          {linjer.map((l, i) => <Row key={i} l={l} />)}
        </div>

        <Sep />

        <div className="space-y-1">
          {totaler.map((l, i) => <Row key={i} l={l} />)}
          <div className="flex items-baseline justify-between gap-3 text-[12px] font-bold">
            <span>TOTAL</span>
            <span className="tabular-nums" data-testid="text-kvittering-total">
              {formatNokFromOre(totalOre)},{String(totalOre % 100).padStart(2, "0")}
            </span>
          </div>
        </div>

        <Sep />

        <div className="text-[11px] leading-tight">
          <div>Betalt med {detalj!.betaling.metode}</div>
          <div data-testid="text-trans-id">Trans-ID: {detalj!.betaling.ref}</div>
        </div>

        <Sep />

        <div className="flex flex-col items-center mt-1">
          <div
            className="w-[120px] h-[120px] grid place-items-center text-white"
            style={{
              background:
                "repeating-conic-gradient(#0f172a 0% 12.5%, #ffffff 12.5% 25%) 50% 50% / 18px 18px",
              border: "4px solid #0f172a",
            }}
            aria-label="QR-kode"
            data-testid="img-qr-kode"
          >
            <span aria-hidden className="text-[20px] tracking-widest">◧ ◧</span>
          </div>
          <div className="text-[10px] text-slate-500 mt-1.5">Skann for sporing</div>
        </div>

        <div className="text-center text-[11px] mt-4 leading-tight">
          <div>Takk for handelen <span aria-hidden>★</span></div>
          <div className="text-slate-600 mt-1">Bytte: 30 dager med kvittering</div>
          <div className="text-slate-700 mt-1">eksempel.no</div>
        </div>
      </div>
    </div>
  );
}
