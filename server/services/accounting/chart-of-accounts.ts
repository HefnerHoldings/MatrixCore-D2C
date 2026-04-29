// NS 4102-kontoplan — relevante kontoer for nettbutikk-faktura-flyten.
// Brukes som konstanter i regnskaps-bokførings-koden.

export const NS4102 = {
  // Eiendeler
  KUNDEFORDRINGER: "1500",
  BANK: "1920",
  // Gjeld
  UTGAENDE_MVA_HOY: "2700",   // 25%
  UTGAENDE_MVA_LAV: "2710",   // 15% (mat)
  UTGAENDE_MVA_RED: "2720",   // 12% (rom/transport)
  // Inntekt
  SALG_MVA_HOY: "3000",
  SALG_MVA_LAV: "3100",
  SALG_AVG_FRI: "3200",
  // Kostnad
  TAP_FORDRINGER: "7830",
  VALUTA: "8060",
} as const;

export interface AccountSeed {
  code: string;
  name: string;
  kind: "asset" | "liability" | "income" | "expense" | "equity";
  vatRate?: number;
}

export const NS4102_SEED: AccountSeed[] = [
  { code: "1500", name: "Kundefordringer", kind: "asset" },
  { code: "1920", name: "Bankinnskudd",    kind: "asset" },
  { code: "2700", name: "Utgående merverdiavgift, høy sats (25 %)", kind: "liability", vatRate: 25 },
  { code: "2710", name: "Utgående merverdiavgift, lav sats (15 %)", kind: "liability", vatRate: 15 },
  { code: "2720", name: "Utgående merverdiavgift, redusert (12 %)", kind: "liability", vatRate: 12 },
  { code: "3000", name: "Salgsinntekt, avgiftspliktig høy sats",    kind: "income",    vatRate: 25 },
  { code: "3100", name: "Salgsinntekt, avgiftspliktig lav sats",    kind: "income",    vatRate: 15 },
  { code: "3200", name: "Salgsinntekt, avgiftsfri",                  kind: "income",    vatRate: 0 },
  { code: "7830", name: "Tap på fordringer",                         kind: "expense" },
  { code: "8060", name: "Valutagevinst/-tap",                        kind: "expense" },
];

/** Returnerer riktig MVA-konto for gitt sats. */
export function vatAccountFor(rate: number): string | null {
  if (rate === 25) return NS4102.UTGAENDE_MVA_HOY;
  if (rate === 15) return NS4102.UTGAENDE_MVA_LAV;
  if (rate === 12) return NS4102.UTGAENDE_MVA_RED;
  if (rate === 0) return null;
  return NS4102.UTGAENDE_MVA_HOY;
}

/** Returnerer riktig salgs-konto for gitt MVA-sats. */
export function salesAccountFor(rate: number): string {
  if (rate === 25) return NS4102.SALG_MVA_HOY;
  if (rate === 15) return NS4102.SALG_MVA_LAV;
  if (rate === 0) return NS4102.SALG_AVG_FRI;
  return NS4102.SALG_MVA_HOY;
}
