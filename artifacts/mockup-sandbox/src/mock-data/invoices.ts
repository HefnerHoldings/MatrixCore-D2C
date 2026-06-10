/**
 * Task #2402 — Delt mock-modul for sandbox-faktura.
 *
 * Tidligere lå `fakturaer`-listen og avsender/mottaker/betalings-info
 * inline i `FakturaDetaljDrawer.tsx` (én kopi pr. variant-mappe). Nå
 * eier denne fila listen og konstantene, slik at FakturaAbo,
 * FakturaDetaljDrawer og FakturaPdfMal trekker fra én kilde. Listen
 * speiler `mock-api/invoices.json` — drawer-en henter enkelt-fakturaer
 * via `useMockApiResource("invoices", nr)` slik at sandbox-API-et er
 * primær kilde, mens listen brukes synkront for tabell-renderingen.
 */

export type FakturaRecord = {
  id: string;
  nr: string;
  periode: string;
  belop: string;
  status: "ok" | "warn" | "crit";
  statusLabel: string;
  forfall: string;
};

export type FakturaLinje = {
  beskrivelse: string;
  antall: number;
  pris: string;
  mva: string;
  sum: string;
};

export type FakturaPart = {
  navn: string;
  adresse1: string;
  adresse2: string;
  orgnr: string;
};

export type FakturaBetalingsInfo = {
  konto: string;
  bank: string;
};

// Avsender (MatrixCore som SaaS-leverandør) og mottaker (Ditt Produkt AS som
// kunde) er felles for hele faktura-historikken i denne mocken — Ditt Produkt
// har ett MatrixCore-abonnement.
export const fakturaAvsender: FakturaPart = {
  navn: "MATRIXCORE AS",
  adresse1: "Akersgata 24",
  adresse2: "0158 Oslo, NO",
  orgnr: "Org.nr 918 332 410 MVA",
};

export const fakturaMottaker: FakturaPart = {
  navn: "Ditt Produkt AS",
  adresse1: "Storgata 1",
  adresse2: "0184 Oslo",
  orgnr: "Org.nr 923 456 789 MVA",
};

export const fakturaBetaling: FakturaBetalingsInfo = {
  konto: "1234.56.78901",
  bank: "Sparebank 1",
};

// Faktura-historikken for Ditt Produkt AS sitt MatrixCore-abonnement.
// Speiler `mock-api/invoices.json` så lister og enkelt-oppslag har
// samme tall. Drawer-en henter enkelt-record via mock-API når
// tilgjengelig — listen her brukes synkront for tabell-rendering.
export const fakturaer: FakturaRecord[] = [
  { id: "FAK-2026-04", nr: "FAK-2026-04", periode: "Apr 2026", belop: "kr 19 240", status: "warn", statusLabel: "Skyldig",  forfall: "01.05.2026" },
  { id: "FAK-2026-03", nr: "FAK-2026-03", periode: "Mar 2026", belop: "kr 18 820", status: "ok",   statusLabel: "Betalt",   forfall: "01.04.2026" },
  { id: "FAK-2026-02", nr: "FAK-2026-02", periode: "Feb 2026", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.03.2026" },
  { id: "FAK-2026-01", nr: "FAK-2026-01", periode: "Jan 2026", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.02.2026" },
  { id: "FAK-2025-12", nr: "FAK-2025-12", periode: "Des 2025", belop: "kr 18 980", status: "ok",   statusLabel: "Betalt",   forfall: "01.01.2026" },
  { id: "FAK-2025-11", nr: "FAK-2025-11", periode: "Nov 2025", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.12.2025" },
  { id: "FAK-2025-10", nr: "FAK-2025-10", periode: "Okt 2025", belop: "kr 18 400", status: "ok",   statusLabel: "Betalt",   forfall: "01.11.2025" },
  { id: "FAK-2025-09", nr: "FAK-2025-09", periode: "Sep 2025", belop: "kr 17 940", status: "crit", statusLabel: "Forfalt",  forfall: "01.10.2025" },
];

export const fakturaerByNr: Record<string, FakturaRecord> = fakturaer.reduce(
  (akk, f) => {
    akk[f.nr] = f;
    return akk;
  },
  {} as Record<string, FakturaRecord>,
);

export const standardFakturaRecord: FakturaRecord = fakturaer[0];

function parseBelopTallNok(belop: string): number {
  const tall = belop.replace(/[^\d]/g, "");
  return tall ? parseInt(tall, 10) : 0;
}

function formatNokBeloep(verdi: number): string {
  return `kr ${verdi.toLocaleString("nb-NO").replace(/,/g, " ")}`;
}

// Bryter månedsbeløpet ned i basis-plan + AI-overforbruk når totalsummen er
// høyere enn standard mnd.pris (kr 18 400). For perioder under standardprisen
// (f.eks. proratert siste måned) viser vi i stedet plan-linjen + en
// kredit-linje slik at radene alltid summerer til record.belop.
export function fakturaLinjerFor(r: FakturaRecord): FakturaLinje[] {
  const total = parseBelopTallNok(r.belop);
  const basis = 18400;
  const linjer: FakturaLinje[] = [
    {
      beskrivelse: `MatrixCore Enterprise-plan ${r.periode}`,
      antall: 1,
      pris: formatNokBeloep(basis),
      mva: "25 %",
      sum: formatNokBeloep(basis),
    },
  ];
  if (total > basis) {
    linjer.push({
      beskrivelse: "AI-forbruk over plan",
      antall: 1,
      pris: formatNokBeloep(total - basis),
      mva: "25 %",
      sum: formatNokBeloep(total - basis),
    });
  } else if (total < basis) {
    linjer.push({
      beskrivelse: "Justering — proratert plan",
      antall: 1,
      pris: `-${formatNokBeloep(basis - total)}`,
      mva: "25 %",
      sum: `-${formatNokBeloep(basis - total)}`,
    });
  }
  return linjer;
}
