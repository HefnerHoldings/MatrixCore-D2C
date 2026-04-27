import { useMemo } from "react";
import { useLocation, useSearch } from "wouter";

type Linje = { beskrivelse: string; antall: number; pris: string; mva: string; sum: string };

const DEFAULT_FAKTURA_NR = "2026-1248";

function readFakturaNrFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  const raw = params.get("nr");
  if (raw && raw.trim().length > 0) return raw.trim();
  return DEFAULT_FAKTURA_NR;
}

const linjer: Linje[] = [
  { beskrivelse: "Self-Tan Mousse Light",        antall: 2, pris: "kr 349", mva: "25 %", sum: "kr 698" },
  { beskrivelse: "Bronze Glow Drops",            antall: 1, pris: "kr 349", mva: "25 %", sum: "kr 349" },
  { beskrivelse: "After-Sun Balm",               antall: 1, pris: "kr 269", mva: "25 %", sum: "kr 269" },
  { beskrivelse: "Frakt — Posten servicepakke", antall: 1, pris: "kr 79",  mva: "25 %", sum: "kr 79"  },
];

export default function FakturaPdfMal() {
  const search = useSearch();
  const fakturaNr = useMemo(() => readFakturaNrFromSearch(search), [search]);
  const [, setLocation] = useLocation();

  function handleClose() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      window.history.back();
      return;
    }
    setLocation("/admin/p/FakturaAbo");
  }

  return (
    <div className="min-h-screen bg-slate-200 py-8 px-6" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="max-w-[680px] mx-auto mb-4 flex items-center justify-between bg-white rounded-md border border-slate-200 px-4 py-2 shadow-sm">
        <div className="text-[12px] text-slate-600 font-mono" data-testid="text-fil-navn">Faktura {fakturaNr}.pdf</div>
        <div className="flex items-center gap-1.5">
          <button className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 flex items-center gap-1" data-testid="btn-last-ned">
            <span aria-hidden>▤</span> Last ned
          </button>
          <button className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50" data-testid="btn-skriv-ut">Skriv ut</button>
          <button className="text-[12px] border border-slate-200 rounded-md px-2.5 py-1 hover:bg-slate-50 flex items-center gap-1" data-testid="btn-send-epost">
            <span aria-hidden>✉</span> Send via e-post
          </button>
          <button onClick={handleClose} className="text-[12px] bg-slate-900 text-white rounded-md px-2.5 py-1" data-testid="btn-lukk">Lukk</button>
        </div>
      </div>

      <div
        className="mx-auto bg-white shadow-xl border border-slate-300"
        style={{ width: 794 * 0.8, minHeight: 1123 * 0.8, padding: 56 }}
        data-testid="paper-faktura"
      >
        <div className="flex items-start justify-between">
          <div className="flex items-start gap-3">
            <span className="w-9 h-9 rounded-md bg-slate-900 text-white grid place-items-center text-base" aria-hidden>◧</span>
            <div>
              <div className="text-[15px] font-bold text-slate-900 tracking-wide">ROYAL TAN AS</div>
              <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                Storgata 1<br />
                0184 Oslo, NO<br />
                Org.nr 924 188 762 MVA
              </div>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[28px] font-light text-slate-900 tracking-widest">FAKTURA</div>
            <table className="text-[11px] text-slate-700 mt-2 ml-auto">
              <tbody>
                <tr><td className="text-slate-500 pr-3 text-left">Faktura-nr</td><td className="font-mono tabular-nums" data-testid="text-faktura-nr">{fakturaNr}</td></tr>
                <tr><td className="text-slate-500 pr-3 text-left">Fakturadato</td><td className="font-mono tabular-nums">24.04.2026</td></tr>
                <tr><td className="text-slate-500 pr-3 text-left">Forfallsdato</td><td className="font-mono tabular-nums">08.05.2026</td></tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-10">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase">Til</div>
          <div className="text-[13px] text-slate-900 font-semibold mt-1">Anna Bergersen</div>
          <div className="text-[11px] text-slate-600 leading-relaxed">
            Storgata 12<br />
            0184 Oslo<br />
            anna.b@example.no
          </div>
        </div>

        <table className="w-full text-[12px] mt-8">
          <thead>
            <tr className="text-[10px] tracking-wider text-slate-500 uppercase border-b-2 border-slate-900">
              <th className="text-left py-2">Beskrivelse</th>
              <th className="text-center w-16">Antall</th>
              <th className="text-right w-20">Pris</th>
              <th className="text-right w-16">MVA</th>
              <th className="text-right w-24">Sum</th>
            </tr>
          </thead>
          <tbody>
            {linjer.map((l, i) => (
              <tr key={i} className="border-b border-slate-200" data-testid={`row-fakturalinje-${i}`}>
                <td className="py-2.5 text-slate-800">{l.beskrivelse}</td>
                <td className="text-center tabular-nums text-slate-700">{l.antall}</td>
                <td className="text-right tabular-nums text-slate-700">{l.pris}</td>
                <td className="text-right tabular-nums text-slate-500">{l.mva}</td>
                <td className="text-right tabular-nums font-semibold text-slate-900">{l.sum}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end mt-6">
          <table className="text-[12px] text-slate-700 w-72">
            <tbody>
              <tr>
                <td className="text-slate-500 py-1">Subtotal</td>
                <td className="text-right tabular-nums">kr 1 395</td>
              </tr>
              <tr>
                <td className="text-slate-500 py-1">MVA 25 %</td>
                <td className="text-right tabular-nums">kr 349</td>
              </tr>
              <tr>
                <td className="text-slate-500 py-1">Frakt</td>
                <td className="text-right tabular-nums">kr 79</td>
              </tr>
              <tr className="border-t-2 border-slate-900">
                <td className="text-slate-900 font-semibold pt-2">Total</td>
                <td className="text-right tabular-nums font-bold text-[18px] text-slate-900 pt-2" data-testid="text-faktura-total">kr 1 890</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="mt-8 border border-slate-200 rounded-md bg-slate-50 px-4 py-3">
          <div className="text-[10px] tracking-wider text-slate-500 uppercase mb-1.5">Betalingsinformasjon</div>
          <ul className="text-[12px] text-slate-700 grid grid-cols-3 gap-3">
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">Konto</div><div className="font-mono tabular-nums mt-0.5">1234.56.78901</div></li>
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">KID</div><div className="font-mono tabular-nums mt-0.5" data-testid="text-kid">248104781</div></li>
            <li><div className="text-[10px] text-slate-500 uppercase tracking-wider">Bank</div><div className="mt-0.5">Sparebank 1</div></li>
          </ul>
        </div>

        <div className="mt-12 text-center text-[11px] text-slate-500 leading-relaxed">
          <div className="text-slate-700">Takk for handelen <span aria-hidden>★</span></div>
          <div className="mt-1">Spørsmål: hei@royal-tan.no</div>
          <div className="font-mono mt-0.5">royal-tan.no</div>
        </div>
      </div>
    </div>
  );
}
