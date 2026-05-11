// Task #2006 (RR-4) — Regel-basert valg av retur-metode.
//
// Når en angrerett-sak er godkjent (auto eller manuell) må vi bestemme
// HVORDAN kunden skal returnere varen. Vi har fire mulige metoder:
//
//   - printable_label  : kunden skriver ut PDF-fraktlapp og leverer på
//                        nærmeste utleverings-sted.
//   - dropoff_qr       : kunden får en QR-kode på e-post som scannes på
//                        Posten / PostNord-utlevering — ingen utskrift.
//   - pickup_at_home   : transportør henter pakken hjemme hos kunden
//                        (brukes for tunge / verdifulle ordrer).
//   - mail_to_address  : kunden sender selv via vanlig post til vår
//                        retur-adresse (siste utvei / fallback).
//
// Reglene er konfigurerbare via `system_settings.RETURN_POLICY.methodRules`
// (se `return-policy.ts`). Default-reglene speiler norsk e-com-praksis:
//   - VIP-kunder + ordre over en viss verdi → pickup_at_home
//   - tunge pakker (> 5 kg) → pickup_at_home
//   - normalt → dropoff_qr (ingen skriver, raskest for kunden)
//   - hvis QR ikke er tilgjengelig (transport-fallback) → printable_label
//   - mail_to_address er bare en eksplisitt admin-override for små,
//     ikke-sporede returer (utenfor auto-flyten).
//
// Funksjonen er REN — ingen DB-kall. Kallere må selv hente kontekst
// (vekt, ordrebeløp, kunde-tagger) og sende inn.

export type ReturnMethod =
  | "printable_label"
  | "dropoff_qr"
  | "pickup_at_home"
  | "mail_to_address";

export const RETURN_METHODS: readonly ReturnMethod[] = [
  "printable_label",
  "dropoff_qr",
  "pickup_at_home",
  "mail_to_address",
] as const;

export interface ReturnMethodRule {
  // Maskin-lesbar id for matching/audit (f.eks. "vip_high_value").
  id: string;
  // Norsk forklaring (vises i admin når regelen trigget).
  label: string;
  // Hvilken metode regelen velger.
  method: ReturnMethod;
  // Vekt-tak i gram. Regelen matcher når faktisk vekt <= denne. Sett
  // null for "ingen vekt-grense".
  maxWeightGrams?: number | null;
  // Ordreverdi-tak i øre. Regelen matcher når orderValueOre <= dette.
  // Sett null for "ingen tak".
  maxOrderValueOre?: number | null;
  // Ordreverdi-gulv i øre. Regelen matcher når orderValueOre >= dette.
  minOrderValueOre?: number | null;
  // VIP-tag-krav. Hvis satt MÅ kunden ha denne taggen for at regelen
  // skal matche.
  requireCustomerTag?: string | null;
}

export const DEFAULT_RETURN_METHOD_RULES: ReturnMethodRule[] = [
  {
    id: "vip_high_value_pickup",
    label: "VIP-kunde med ordre ≥ 2000 kr → henting hjemme",
    method: "pickup_at_home",
    minOrderValueOre: 200_000,
    requireCustomerTag: "vip",
  },
  {
    id: "heavy_parcel_pickup",
    label: "Tung pakke (> 5 kg) → henting hjemme",
    method: "pickup_at_home",
    maxWeightGrams: null,
    minOrderValueOre: null,
  },
  {
    id: "default_dropoff_qr",
    label: "Standard: QR-kode for innlevering uten utskrift",
    method: "dropoff_qr",
  },
];

export interface ReturnMethodInput {
  // Total vekt på pakken i gram. Null = ukjent (faller til standard).
  parcelWeightGrams: number | null;
  // Ordreverdi i øre.
  orderValueOre: number;
  // Kundens tagger (f.eks. ["vip"]).
  customerTags: readonly string[];
  // Hvilke metoder er TEKNISK tilgjengelige akkurat nå (fronts-config /
  // transport-tilgjengelighet). Dropoff-QR krever f.eks. PostNord QR.
  availableMethods: readonly ReturnMethod[];
  // Reglene som skal evalueres (vanligvis fra `policy.methodRules`).
  rules: readonly ReturnMethodRule[];
}

export interface ReturnMethodPick {
  method: ReturnMethod;
  ruleId: string;
  ruleLabel: string;
}

// Fallback-prioritet brukes hvis ingen regler matcher (eller den valgte
// metoden ikke er teknisk tilgjengelig). Vi prøver fra mest til minst
// kunde-vennlig.
const FALLBACK_PRIORITY: ReturnMethod[] = [
  "dropoff_qr",
  "printable_label",
  "pickup_at_home",
  "mail_to_address",
];

function ruleMatches(rule: ReturnMethodRule, input: ReturnMethodInput): boolean {
  if (rule.maxWeightGrams != null) {
    if (input.parcelWeightGrams == null) return false;
    if (input.parcelWeightGrams > rule.maxWeightGrams) return false;
  }
  if (rule.minOrderValueOre != null && input.orderValueOre < rule.minOrderValueOre) {
    return false;
  }
  if (rule.maxOrderValueOre != null && input.orderValueOre > rule.maxOrderValueOre) {
    return false;
  }
  if (rule.requireCustomerTag) {
    const need = rule.requireCustomerTag.toLowerCase();
    const has = input.customerTags.some((t) => t.toLowerCase() === need);
    if (!has) return false;
  }
  // Spesial: heavy_parcel — håndter eksplisitt vekt-gulv via id-konvensjon.
  if (rule.id === "heavy_parcel_pickup") {
    if (input.parcelWeightGrams == null) return false;
    if (input.parcelWeightGrams <= 5000) return false;
  }
  return true;
}

export function pickReturnMethod(input: ReturnMethodInput): ReturnMethodPick {
  const available = new Set(input.availableMethods);
  for (const rule of input.rules) {
    if (!available.has(rule.method)) continue;
    if (ruleMatches(rule, input)) {
      return { method: rule.method, ruleId: rule.id, ruleLabel: rule.label };
    }
  }
  // Ingen match → første tilgjengelige fra fallback-prioriteten.
  for (const m of FALLBACK_PRIORITY) {
    if (available.has(m)) {
      return {
        method: m,
        ruleId: "fallback_priority",
        ruleLabel: `Standard fallback (${m}).`,
      };
    }
  }
  // Helt siste utvei.
  return {
    method: "mail_to_address",
    ruleId: "fallback_no_methods",
    ruleLabel: "Ingen tilgjengelige metoder — kunden sender via vanlig post.",
  };
}

// Mapping fra metode → e-post-mal-kind (rendres av EmailDispatcher).
export function emailKindForMethod(method: ReturnMethod): string {
  switch (method) {
    case "printable_label":  return "withdrawal_method_printable_label";
    case "dropoff_qr":       return "withdrawal_method_dropoff_qr";
    case "pickup_at_home":   return "withdrawal_method_pickup_at_home";
    case "mail_to_address":  return "withdrawal_method_mail_to_address";
  }
}
