import type { LexiOrbState } from "@shared/lexi-orb/types";

export interface LexiSeedExample {
  id: string;
  input: string;
  state: LexiOrbState;
}

export const LEXI_ORB_SEED: LexiSeedExample[] = [
  {
    id: "kundespm-frakt",
    input: "En kunde spør hvorfor pakka fra Bring ikke har kommet etter fem dager.",
    state: {
      mode: "searching",
      emotion: "concerned",
      label: "Sporer pakka",
      sub: "Henter status fra Bring",
      detail: "Slår opp ordrenummer og henter sporingshendelser fra Bring API.",
      theme: "Forsinket leveranse",
      speaker: "kunde",
      category: "spørsmål",
      reasoning:
        "Kunde uttrykker uro om en konkret leveranse — passende modus er søkende, emosjon bekymret men kontrollert.",
    },
  },
  {
    id: "regnskap-mva",
    input: "Lag et utkast til MVA-melding for andre termin og vis avvik mot forrige periode.",
    state: {
      mode: "structuring",
      emotion: "serious",
      label: "Bygger MVA-utkast",
      sub: "Sammenligner mot forrige termin",
      detail: "Aggregerer bilag, beregner mva-grunnlag og kjører avviksanalyse.",
      theme: "MVA-rapportering",
      speaker: "ansatt",
      category: "oppgave",
      reasoning: "Strukturert finansiell oppgave — krever konsentrert, formell tone og strukturerende modus.",
    },
  },
  {
    id: "feiring-mal",
    input: "Vi nådde 10 millioner i omsetning denne måneden!",
    state: {
      mode: "broadcasting",
      emotion: "celebratory",
      label: "Feirer milepælen",
      sub: "Deler nyheten med teamet",
      detail: "Pinger #generelt-kanalen og oppdaterer KPI-widgeten på dashbordet.",
      theme: "Omsetningsmål",
      speaker: "leder",
      category: "feiring",
      reasoning: "Sterkt positiv hendelse fra leder — kringkastingsmodus med feirende emosjon.",
    },
  },
  {
    id: "kritisk-feil",
    input: "Stripe webhook har feilet 47 ganger siste time — ingen ordre kommer inn.",
    state: {
      mode: "executing",
      emotion: "urgent",
      label: "Iverksetter retry",
      sub: "Eskalerer til driftsteamet",
      detail: "Kjører webhook replay, åpner incident og pinger vakt-ingeniør.",
      theme: "Betalingsintegrasjon",
      speaker: "system",
      category: "feil",
      reasoning: "Kritisk systemfeil med inntektspåvirkning — utførende modus, akutt emosjon.",
    },
  },
  {
    id: "innsikt-trend",
    input: "Hva slags mønstre ser du i kundedialogene fra siste uke?",
    state: {
      mode: "analyzing",
      emotion: "curious",
      label: "Analyserer dialoger",
      sub: "Klustrer temaer fra siste 7 dager",
      detail: "Henter samtaler, kjører embedding-clustering og sammenstiller hovedtemaer.",
      theme: "Kundeinnsikt",
      speaker: "ansatt",
      category: "data",
      reasoning: "Åpent analytisk spørsmål — analyserende modus med nysgjerrig tone.",
    },
  },
  {
    id: "empati-klage",
    input: "Jeg er virkelig skuffet, dette er tredje gang jeg må kontakte dere om det samme.",
    state: {
      mode: "listening",
      emotion: "empathetic",
      label: "Lytter aktivt",
      sub: "Anerkjenner frustrasjon",
      detail: "Henter samtalehistorikk, markerer prioritert og forbereder eskalering om nødvendig.",
      theme: "Gjentakende klage",
      speaker: "kunde",
      category: "kommunikasjon",
      reasoning: "Kunde uttrykker tydelig frustrasjon — rolig lyttende modus med varm, empatisk tone.",
    },
  },
  {
    id: "idemyldring",
    input: "Foreslå tre vinkler for julekampanjen til vinmonopol-kunder.",
    state: {
      mode: "exploring",
      emotion: "joyful",
      label: "Utforsker konsepter",
      sub: "Genererer kreative vinkler",
      detail: "Trekker innsikt fra brand book, fjorårets kampanjer og søkeordsmotor.",
      theme: "Julekampanje 2025",
      speaker: "ansatt",
      category: "oppgave",
      reasoning: "Kreativ idémyldring — utforskende modus med lett, gledesfylt tone.",
    },
  },
  {
    id: "varsel-lager",
    input: "Lagernivået på SKU 8472 er under bestillingspunktet.",
    state: {
      mode: "reasoning",
      emotion: "concerned",
      label: "Vurderer påfyll",
      sub: "Beregner optimal bestilling",
      detail: "Sjekker leverandør-leadtime, sesongprognose og kapital­binding før forslag.",
      theme: "Lagerstyring",
      speaker: "system",
      category: "varsel",
      reasoning: "Lagervarsel som krever beslutning — resonnerende modus med bekymret undertone.",
    },
  },
  {
    id: "manifold-hvile",
    input: "",
    state: {
      mode: "manifold",
      emotion: "calm",
      label: "Hviler",
      sub: "Klar når noen trenger henne",
      detail: "Ingen aktiv oppgave — venter på neste signal fra hubene.",
      theme: "Hviler",
      speaker: "ukjent",
      category: "ukjent",
      reasoning: "Ingen input — hjemtilstand er manifold/calm.",
    },
  },
];

/**
 * Heuristisk fallback for når AI ikke er tilgjengelig.
 * Velger en seed-state basert på enkle keyword-matcher slik at orben
 * fortsatt reagerer meningsfullt på input.
 */
export function pickFallbackState(input: string): LexiOrbState {
  const text = input.toLowerCase().trim();
  if (!text) return LEXI_ORB_SEED[LEXI_ORB_SEED.length - 1].state;

  const rules: { match: RegExp; seedId: string }[] = [
    { match: /\b(feil|krasj|nede|webhook|stripe|down|kritisk|incident)\b/i, seedId: "kritisk-feil" },
    { match: /\b(skuffet|sint|frustrert|klage|misfornøyd|tredje gang)\b/i, seedId: "empati-klage" },
    { match: /\b(milepæl|mål|millioner|rekord|feirer|gratulerer|vant)\b/i, seedId: "feiring-mal" },
    { match: /\b(bring|posten|frakt|pakke|sporing|forsinket|leveranse)\b/i, seedId: "kundespm-frakt" },
    { match: /\b(mva|regnskap|bilag|saf-t|moms|merverdi|bokføring)\b/i, seedId: "regnskap-mva" },
    { match: /\b(lager|sku|stock|påfyll|bestillingspunkt|leverandør)\b/i, seedId: "varsel-lager" },
    { match: /\b(kampanje|idé|forslag|kreativ|vinkler|brainstorm|utforsk)\b/i, seedId: "idemyldring" },
    { match: /\b(analyser|mønster|trend|innsikt|hva ser du|cluster)\b/i, seedId: "innsikt-trend" },
  ];

  for (const r of rules) {
    if (r.match.test(text)) {
      const found = LEXI_ORB_SEED.find(s => s.id === r.seedId);
      if (found) return found.state;
    }
  }

  // Default for ukjent input — lyttende, nysgjerrig
  return {
    mode: "listening",
    emotion: "curious",
    label: "Lytter",
    sub: "Tar inn signalet",
    detail: "Vurderer konteksten før neste steg.",
    theme: "Innkommende signal",
    speaker: "ukjent",
    category: "ukjent",
    reasoning: "Fallback — ingen heuristisk regel matchet input.",
  };
}
