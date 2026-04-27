import { useEffect, useMemo } from "react";
import { useLocation, useSearch } from "wouter";

type RecLine = { tekst: string; sum: string };

const DEFAULT_ORDRE_ID = "RT-10847";

function readOrdreFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("ordre");
  if (raw && raw.trim().length > 0) return raw.trim();
  return DEFAULT_ORDRE_ID;
}

const linjer: RecLine[] = [
  { tekst: "Self-Tan Mousse Light    2 x 349,00", sum: "698,00" },
  { tekst: "Bronze Glow Drops        1 x 349,00", sum: "349,00" },
  { tekst: "After-Sun Balm           1 x 269,00", sum: "269,00" },
  { tekst: "Frakt",                                 sum: "79,00"  },
];

const totaler: RecLine[] = [
  { tekst: "Subtotal", sum: "1 395,00" },
  { tekst: "MVA 25 %", sum: "349,00"   },
  { tekst: "Frakt",    sum: "79,00"    },
];

function Sep() { return <div className="my-2 text-slate-400 text-[11px] tracking-tight">----------------------------</div>; }

function Row({ l }: { l: RecLine }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-[11px] leading-tight">
      <span className="whitespace-pre">{l.tekst}</span>
      <span className="tabular-nums">{l.sum}</span>
    </div>
  );
}

function buildKvitteringTekst(ordreId: string): string {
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
  lines.push(center("ROYAL TAN AS"));
  lines.push(center("Storgata 1"));
  lines.push(center("0184 Oslo, NO"));
  lines.push(center("MVA 924 188 762"));
  lines.push(sep);
  lines.push(`Ordre #${ordreId}`);
  lines.push("24.04.2026 14:23");
  lines.push("Kasse: Nettbutikk");
  lines.push("Selger: Selvbetjent");
  lines.push(sep);
  for (const l of linjer) lines.push(between(l.tekst, l.sum));
  lines.push(sep);
  for (const l of totaler) lines.push(between(l.tekst, l.sum));
  lines.push(between("TOTAL", "1 890,00"));
  lines.push(sep);
  lines.push("Betalt med Vipps");
  lines.push("Trans-ID: VPP-2026-748321");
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
  const ordreId = useMemo(() => readOrdreFromSearch(search), [search]);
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

  function handleClose() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    setLocation("/admin/p/Ordre");
  }

  function handleLastNed() {
    const tekst = buildKvitteringTekst(ordreId);
    downloadTextFile(`Kvittering-${ordreId}.txt`, tekst);
  }

  function handleSkrivUt() {
    if (typeof window !== "undefined") window.print();
  }

  return (
    <div className="min-h-screen bg-slate-200 py-8 px-6" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="max-w-[320px] mx-auto mb-4 flex items-center justify-between bg-white rounded-md border border-slate-200 px-3 py-2 shadow-sm">
        <div className="text-[11px] text-slate-600 font-mono" data-testid="text-fil-navn">{ordreId}.txt</div>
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
          <div className="mt-2 text-[12px] font-bold tracking-widest">ROYAL TAN AS</div>
          <div className="text-[10px] text-slate-600 leading-tight mt-1">
            Storgata 1<br />
            0184 Oslo, NO<br />
            MVA 924 188 762
          </div>
        </div>

        <Sep />

        <div className="text-[11px] leading-tight">
          <div data-testid="text-ordre-id">Ordre #{ordreId}</div>
          <div className="tabular-nums">24.04.2026 14:23</div>
          <div>Kasse: Nettbutikk</div>
          <div>Selger: Selvbetjent</div>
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
            <span className="tabular-nums" data-testid="text-kvittering-total">1 890,00</span>
          </div>
        </div>

        <Sep />

        <div className="text-[11px] leading-tight">
          <div>Betalt med Vipps</div>
          <div data-testid="text-trans-id">Trans-ID: VPP-2026-748321</div>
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
