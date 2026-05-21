/**
 * Sentralisert ordliste for admin-UI.
 *
 * All bruk av ordrestatuser, omsetningsbegreper, attribusjonsmodeller og
 * trafikk-kategorier i admin skal hente labels herfra slik at vi har én
 * sannhetskilde for navngivning.
 *
 * Se docs/admin/01-begreper.md for full forklaring av hvert begrep.
 */

// =============================================================================
// ORDRESTATUS — UI-labels og badge-varianter
// =============================================================================

// Task #2987 — `OrderStatus` er nå alias til kanonisk `OrderStatusValue`
// fra shared/schema/orders.ts slik at admin-UI og DB-skjema deler én
// sannhetskilde for hvilke statuser som finnes.
import type { OrderStatusValue } from "./schema/orders";
export type OrderStatus = OrderStatusValue;

export type StatusVariant =
  | "neutral"
  | "warning"
  | "info"
  | "success"
  | "danger"
  | "muted";

interface OrderStatusMeta {
  label: string;
  description: string;
  variant: StatusVariant;
  color: string;
  bgColor: string;
}

export const ORDER_STATUS_META: Record<OrderStatus, OrderStatusMeta> = {
  pending: {
    label: "Mottatt",
    description: "Bestillingen er nettopp opprettet og venter på Woo-sync.",
    variant: "warning",
    color: "text-stone-700",
    bgColor: "bg-amber-50",
  },
  fraud_held: {
    label: "Til vurdering",
    description: "Svindelmotor har stoppet bestillingen for manuell sjekk.",
    variant: "warning",
    color: "text-amber-800",
    bgColor: "bg-amber-100",
  },
  processing: {
    label: "Betalt",
    description: "WooCommerce har bekreftet betalingen — pakkes/sendes.",
    variant: "info",
    color: "text-blue-800",
    bgColor: "bg-blue-50",
  },
  shipped: {
    label: "Sendt",
    description: "Pakken er sendt fra lager.",
    variant: "info",
    color: "text-stone-700",
    bgColor: "bg-stone-100",
  },
  delivered: {
    label: "Levert",
    description: "Pakken er bekreftet levert til kunden av 3PL.",
    variant: "success",
    color: "text-emerald-800",
    bgColor: "bg-emerald-50",
  },
  fulfilled: {
    label: "Oppfylt",
    description: "Ordren er fullført fra lagerets perspektiv (sendt/levert).",
    variant: "success",
    color: "text-emerald-800",
    bgColor: "bg-emerald-50",
  },
  completed: {
    label: "Levert",
    description: "Fullført levering — telles som realisert salg.",
    variant: "success",
    color: "text-emerald-800",
    bgColor: "bg-emerald-50",
  },
  cancelled: {
    label: "Kansellert",
    description: "Bruker eller admin kansellerte bestillingen.",
    variant: "danger",
    color: "text-red-700",
    bgColor: "bg-red-50",
  },
  failed: {
    label: "Mislyktes",
    description: "Betaling mislyktes — kan retries.",
    variant: "danger",
    color: "text-red-700",
    bgColor: "bg-red-50",
  },
  refunded: {
    label: "Refundert",
    description: "Penger er tilbakebetalt til kunden.",
    variant: "warning",
    color: "text-orange-800",
    bgColor: "bg-orange-50",
  },
  partially_refunded: {
    label: "Delvis refundert",
    description: "Deler av ordrebeløpet er tilbakebetalt til kunden.",
    variant: "warning",
    color: "text-orange-800",
    bgColor: "bg-orange-50",
  },
  woo_created: {
    label: "Sendt til Woo",
    description: "Bestillingen er overført til WooCommerce, venter på status.",
    variant: "info",
    color: "text-stone-700",
    bgColor: "bg-stone-100",
  },
  woo_failed: {
    label: "Woo-feil",
    description: "Synkronisering til WooCommerce feilet — vil retries.",
    variant: "danger",
    color: "text-red-700",
    bgColor: "bg-red-50",
  },
  woo_failed_permanent: {
    label: "Woo-feil (permanent)",
    description:
      "Synkronisering til WooCommerce feilet etter alle retry-forsøk. Krever manuell handling.",
    variant: "danger",
    color: "text-red-800",
    bgColor: "bg-red-100",
  },
};

const FALLBACK_STATUS: OrderStatusMeta = {
  label: "Ukjent",
  description: "Ukjent status — kontakt utvikler.",
  variant: "muted",
  color: "text-stone-600",
  bgColor: "bg-stone-100",
};

export function getOrderStatusMeta(status: string | null | undefined): OrderStatusMeta {
  if (!status) return ORDER_STATUS_META.pending;
  return ORDER_STATUS_META[status as OrderStatus] ?? FALLBACK_STATUS;
}

export function getOrderStatusLabel(status: string | null | undefined): string {
  return getOrderStatusMeta(status).label;
}

export function getOrderStatusDescription(status: string | null | undefined): string {
  return getOrderStatusMeta(status).description;
}

/**
 * Statuser som teller som realisert salg/omsetning.
 *
 * NB: Backend bruker `processing` og `completed` som "paid" — `shipped` er
 * en sjelden brukt mellomstatus som ikke pt. inngår i SQL-queries som
 * beregner omsetning. Hold dette synkronisert med queries i
 * server/storage/* og docs/admin/05-rapportering.md.
 */
export const PAID_ORDER_STATUSES: OrderStatus[] = ["processing", "completed"];

export function isPaidOrderStatus(status: string | null | undefined): boolean {
  return !!status && (PAID_ORDER_STATUSES as string[]).includes(status);
}

// =============================================================================
// PENDING CONVERSION — statuser
// =============================================================================

export const PENDING_CONVERSION_STATUS_LABELS: Record<string, string> = {
  pending: "Venter på bekreftelse",
  fired: "Sendt til Meta/Google",
  cancelled: "Avlyst (ordre kansellert)",
  fraud_blocked: "Blokkert (svindelmistanke)",
};

export function getPendingConversionLabel(status: string | null | undefined): string {
  if (!status) return "Ukjent";
  return PENDING_CONVERSION_STATUS_LABELS[status] ?? status;
}

// =============================================================================
// OMSETNING — definisjoner som brukes i tooltips
// =============================================================================

export const REVENUE_DEFINITIONS = {
  brutto:
    "Bruttoomsetning: alt kunden betalte (inkl. frakt og mva). Beregnes kun for betalte ordrer (status Betalt eller Levert).",
  netto:
    "Nettoomsetning: bruttoomsetning eks. mva. Brukes for regnskapsformål.",
  produkt:
    "Produktomsetning: bare produktbeløpene — uten frakt og mva. Best mål på faktisk salgsverdi.",
  frakt:
    "Fraktinntekt: 49 kr per betalt ordre. Vises separat for transparens.",
  realisert:
    "Realisert omsetning: bare ordrer som faktisk ble betalt (status Betalt/Sendt/Levert). Dette er det vi har fått penger for.",
  forventet:
    "Forventet omsetning: inkluderer Mottatt-bestillinger som ennå ikke er bekreftet. Brukes for prognoser.",
  aov: "Snitt ordreverdi (AOV): bruttoomsetning delt på antall betalte ordrer.",
  ordersPerDay: "Gjennomsnittlig antall betalte ordrer per dag i valgt periode.",
} as const;

// =============================================================================
// METRICS — definisjoner for KPI-tall
// =============================================================================

export const METRIC_DEFINITIONS = {
  salgAntall:
    "Antall betalte ordrer (status Betalt, Sendt eller Levert) i valgt periode. NB: Dette er ikke det samme som 'sporete konverteringer' i Analyse, som bare teller events som ble sendt til Meta/Google.",
  bestillingerAntall:
    "Antall mottatte bestillinger uavhengig av betalingsstatus. Inkluderer mottatte, til vurdering, betalte, sendte, leverte og kansellerte.",
  konverteringsrate:
    "Andel besøkende som fullfører et kjøp: (antall betalte ordrer / unike besøkende) × 100. Bruker bestillingskilde (last-touch i sesjon).",
  sporeteKonverteringer:
    "Antall konverteringsevents som faktisk ble firet til Meta CAPI eller Google Enhanced Conversions. Subset av salg — ekskluderer ordrer uten gclid/fbclid og fraud-blokkerte.",
  cancellationRate:
    "Andel kanselleringer: kansellerte / (leverte + kansellerte). Høy rate kan indikere svindel eller dårlig matching.",
  channelQualityScore:
    "Kanalkvalitet (0–100): sammensatt mål av conversion rate, kanselleringsrate, fraud-rate og refusjons-rate.",
  emqScore:
    "EMQ (Event Match Quality): Facebook CAPI sin score for hvor godt vårt event ble matchet til en bruker. Skala 0–10. >7 er bra, <5 er svakt.",
  roas: "ROAS (Return on Ad Spend): attribuert omsetning delt på annonsekostnad for samme kampanje.",
  cpa: "CPA (Cost per Acquisition): annonsekostnad delt på antall salg fra kampanjen.",
  fraudScore:
    "Svindelscore (0–100): beregnet av FraudEngine basert på IP-historikk, telefon-/adresse-mønstre og VPN-mistanke.",
  clv: "Kundeverdi (CLV — Customer Lifetime Value): forventet samlet omsetning fra denne kunden over tid.",
} as const;

// =============================================================================
// ATTRIBUSJON — modell-labels
// =============================================================================

export const ATTRIBUTION_MODEL_LABELS = {
  firstTouch: "Første kontakt",
  lastTouch: "Siste kontakt",
  orderSource: "Bestillingskilde",
  sessionSource: "Sesjonskilde",
} as const;

export const ATTRIBUTION_MODEL_DESCRIPTIONS = {
  firstTouch:
    "Den aller første kilden kunden ble vunnet via. Lagres på kunden ved første ordre og endres aldri.",
  lastTouch:
    "Den siste kilden før kunden bestilte. Oppdateres ved hver ny ordre — gir deg det mest relevante bildet av hva som faktisk drev kjøpet nå.",
  orderSource:
    "Last-touch innen den spesifikke sesjonen som førte til bestillingen. Brukes for ROAS-beregning per kampanje.",
  sessionSource:
    "UTM/klikk-ID som lå i URL ved sesjonsstart.",
} as const;

// =============================================================================
// TRAFIKK-KATEGORIER
// =============================================================================

export type TrafficCategory =
  | "ai_search"
  | "organic"
  | "social"
  | "paid"
  | "direct"
  | "referral";

export const TRAFFIC_CATEGORY_LABELS: Record<TrafficCategory, string> = {
  ai_search: "AI-søk (ChatGPT m.fl.)",
  organic: "Organisk søk",
  social: "Sosiale medier (organisk)",
  paid: "Betalt annonsering",
  direct: "Direkte trafikk",
  referral: "Henvisning",
};

export const TRAFFIC_CATEGORY_DESCRIPTIONS: Record<TrafficCategory, string> = {
  ai_search:
    "Trafikk fra AI-søkemotorer (ChatGPT, Perplexity, Claude, Gemini m.fl.). Voksende kanal — viktig å være synlig for AI-svar.",
  organic:
    "Trafikk fra Google/Bing/Yahoo uten betaling. Resultat av SEO-arbeid og innhold.",
  social:
    "Organisk trafikk fra Facebook, Instagram, TikTok osv. — uten utm_medium=cpc.",
  paid:
    "Betalt annonsering (utm_medium=cpc/paid eller har gclid/fbclid).",
  direct:
    "Bruker som skrev URL direkte eller klikket bokmerke. Inkluderer 'dark social' (apper, messenger).",
  referral:
    "Trafikk fra andre nettsteder som ikke er søkemotorer eller sosiale medier.",
};

export function getTrafficCategoryLabel(
  category: string | null | undefined,
): string {
  if (!category) return "Ukjent";
  return TRAFFIC_CATEGORY_LABELS[category as TrafficCategory] ?? category;
}

// =============================================================================
// FUNNEL-STEG
// =============================================================================

export const FUNNEL_STEP_LABELS: Record<string, string> = {
  landing: "Landing",
  product_view: "Så produkt",
  checkout_start: "Startet bestilling",
  phone_entered: "Skrev telefon",
  purchase: "Fullførte kjøp",
  checkout_complete: "Fullførte kjøp",
};

export function getFunnelStepLabel(step: string | null | undefined): string {
  if (!step) return "Ukjent";
  return FUNNEL_STEP_LABELS[step] ?? step;
}
