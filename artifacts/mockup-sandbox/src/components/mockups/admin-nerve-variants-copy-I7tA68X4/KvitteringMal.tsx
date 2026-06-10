import { useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";
// Task #2402 — KvitteringMal hentet tidligere full detalj fra inline
// `detaljerByOrdre` i drawer-fila. Inline-mocken er fjernet; vi bruker
// nå `fallbackDetalj(r)` for kvittering-previewet (samme deterministiske
// data som drawer-en faller tilbake til når mock-API-et ikke svarer).
import {
  fallbackDetalj,
  ordreOversiktByOrdre,
  standardOrdreRecord,
  type Linje,
  type OrdreDetalj,
  type OrdreRecord,
} from "./OrdreDetaljDrawer";

type RecLine = { tekst: string; sum: string };

function readOrdreFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("ordre");
  if (raw && raw.trim().length > 0) return raw.trim();
  return standardOrdreRecord.id;
}

function normaliserOrdreId(rå: string): string {
  return rå.startsWith("#") ? rå : `#${rå}`;
}

function parseBelopTallNok(belop: string): number {
  const tall = belop.replace(/[^\d]/g, "");
  return tall ? parseInt(tall, 10) : 0;
}

function formatNok(verdi: number): string {
  return verdi.toLocaleString("nb-NO").replace(/,/g, " ").replace(".", ",");
}

function formatNokToDes(verdi: number): string {
  return verdi
    .toLocaleString("nb-NO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    .replace(/\u00a0/g, " ");
}

function padTekst(navn: string, antall: number, prisPerStk: number): string {
  const venstre = navn.slice(0, 22).padEnd(22, " ");
  return `${venstre} ${antall} x ${formatNokToDes(prisPerStk)}`;
}

function buildProduktLinjer(detalj: OrdreDetalj): { linjer: RecLine[]; sumProdukter: number } {
  let sumProdukter = 0;
  const linjer: RecLine[] = (detalj.linjer ?? []).map((l: Linje) => {
    const sumNok = parseBelopTallNok(l.sum);
    sumProdukter += sumNok;
    const prisPerStk = l.antall > 0 ? sumNok / l.antall : sumNok;
    return {
      tekst: padTekst(l.navn, l.antall, prisPerStk),
      sum: formatNokToDes(sumNok),
    };
  });
  return { linjer, sumProdukter };
}

function dagFraTid(tid: string | undefined): string {
  if (tid && /\d{1,2}\.\d{1,2}\.\d{4}|\d{1,2} \w{3} \d{4}/.test(tid)) return tid;
  return "24.04.2026 14:23";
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
  record: OrdreRecord,
  detalj: OrdreDetalj,
  linjer: RecLine[],
  totaler: RecLine[],
  total: number,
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
  lines.push(dagFraTid(record.tid));
  lines.push(`Kunde: ${record.kunde}`);
  lines.push("Kasse: Nettbutikk");
  lines.push("Selger: Selvbetjent");
  lines.push(sep);
  for (const l of linjer) lines.push(between(l.tekst, l.sum));
  lines.push(sep);
  for (const l of totaler) lines.push(between(l.tekst, l.sum));
  lines.push(between("TOTAL", `${formatNok(total)},00`));
  lines.push(sep);
  lines.push(`Betalt med ${detalj.betaling.metode}`);
  lines.push(`Trans-ID: ${detalj.betaling.ref}`);
  lines.push(sep);
  lines.push(center("Takk for handelen *"));
  lines.push(center("Bytte: 30 dager med kvittering"));
  lines.push(center("royal-tan.no"));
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

  const { record, detalj, ordreNr } = useMemo(() => {
    const rå = readOrdreFromSearch(search);
    const id = normaliserOrdreId(rå);
    const r: OrdreRecord = ordreOversiktByOrdre[id] ?? standardOrdreRecord;
    const d: OrdreDetalj = fallbackDetalj(r);
    return { record: r, detalj: d, ordreNr: r.id.replace(/^#/, "") };
  }, [search]);

  const { linjer: produktLinjer, sumProdukter } = useMemo(
    () => buildProduktLinjer(detalj),
    [detalj],
  );
  // Total er det som faktisk er belastet på ordren — kommer fra
  // `record.belop` (samme felt som Ordre-listen og drawer-en viser). Frakt
  // utledes som residual mellom belop og produktsum, slik at kvitteringen
  // alltid summerer til samme tall som drawer/Ordre-listen.
  const belopTotal = parseBelopTallNok(record.belop ?? "");
  const total = belopTotal > 0 ? belopTotal : sumProdukter;
  const fraktNok = Math.max(0, total - sumProdukter);
  // MVA 25 % er inkludert i total: 25/125 = 20 % av total.
  const mvaInkl = Math.round(total * 0.2);
  const subtotalEksMva = total - mvaInkl;

  const linjer: RecLine[] = [...produktLinjer];
  if (fraktNok > 0) {
    linjer.push({ tekst: "Frakt".padEnd(22, " "), sum: formatNokToDes(fraktNok) });
  } else {
    linjer.push({ tekst: "Frakt".padEnd(22, " "), sum: "0,00" });
  }

  const totaler: RecLine[] = [
    { tekst: "Subtotal", sum: formatNokToDes(subtotalEksMva) },
    { tekst: "MVA 25 %", sum: formatNokToDes(mvaInkl) },
    { tekst: "Frakt",    sum: formatNokToDes(fraktNok) },
  ];

  function handleClose() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    setLocation("/admin/p/Ordre");
  }

  function handleLastNed() {
    const tekst = buildKvitteringTekst(ordreNr, record, detalj, linjer, totaler, total);
    downloadTextFile(`Kvittering-${ordreNr}.txt`, tekst);
  }

  function handleSkrivUt() {
    if (typeof window !== "undefined") window.print();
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
          <div className="tabular-nums">{dagFraTid(record.tid)}</div>
          <div data-testid="text-kunde">Kunde: {record.kunde}</div>
          <div>Kasse: Nettbutikk</div>
        </div>

        <Sep />

        <div className="space-y-1">
          {(linjer ?? []).map((l, i) => <Row key={i} l={l} />)}
        </div>

        <Sep />

        <div className="space-y-1">
          {(totaler ?? []).map((l, i) => <Row key={i} l={l} />)}
          <div className="flex items-baseline justify-between gap-3 text-[12px] font-bold">
            <span>TOTAL</span>
            <span className="tabular-nums" data-testid="text-kvittering-total">{formatNok(total)},00</span>
          </div>
        </div>

        <Sep />

        <div className="text-[11px] leading-tight">
          <div>Betalt med {detalj.betaling.metode}</div>
          <div data-testid="text-trans-id">Trans-ID: {detalj.betaling.ref}</div>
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
          <div className="text-slate-700 mt-1">royal-tan.no</div>
        </div>
      </div>
    </div>
  );
}
