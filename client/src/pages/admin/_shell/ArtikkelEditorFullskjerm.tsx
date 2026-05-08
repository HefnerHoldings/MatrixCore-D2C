import { useEffect, useMemo, useRef, useState } from "react";
import { useEscClose } from "./_shell";
import { loadArticleDraft, saveArticleDraft, loadJSON, saveJSON, nowHM, nowDateTime, nowTs } from "./_hubPersistence";
import { useMockApiResource, useMockApiMutation } from "@/lib/useMockApi";
import { useArticle } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";

import { useTranslation } from "react-i18next";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const verktoy = [
  { id: "b",  ikon: "B",  navn: "Bold" },
  { id: "i",  ikon: "I",  navn: "Italic" },
  { id: "u",  ikon: "U",  navn: "Underline" },
  { id: "h1", ikon: "H1", navn: "Tittel 1" },
  { id: "h2", ikon: "H2", navn: "Tittel 2" },
  { id: "lenke", ikon: "⊙", navn: "Lenke" },
  { id: "bilde", ikon: "▤", navn: "Bilde" },
  { id: "ai",   ikon: "✎", navn: "AI-skriv" },
];

const alvorTone: Record<string, string> = {
  advarsel: "bg-amber-50 text-amber-700 border-amber-200",
  info:     "bg-blue-50 text-blue-700 border-blue-200",
  ok:       "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export type ArtikkelRecord = {
  id: string;
  tittel: string;
  forfatter?: string;
  status?: string;
};

type Svakhet = { tittel: string; sub: string; alvor: keyof typeof alvorTone };

type ArtikkelDetalj = {
  avsnitt: string[];
  kvalitetScore: number;
  kvalitetTekst: string;
  kvalitetTone: "ok" | "warn" | "low";
  svakheter: Svakhet[];
  sistLagret: string;
};

const standardRecord: ArtikkelRecord = {
  id: "Ny",
  tittel: "Slik velger du riktig sjattering for din hudtype",
  status: "Utkast",
};

const standardAvsnitt = [
  "Self-Tan Mousse Light er bygget for nordisk hud — den lyseste sjatteringen i Royal Tan-serien. Mange tror at jo mørkere produkt, jo bedre resultat. Sannheten er det motsatte: starter du med Light, bygger du fargen i kontrollerte lag og unngår striper og oransje toner.",
  "Slik finner du riktig sjattering: kjenner du på huden din etter en uke i sola? Hvis den blir rosa først, er du Type I–II — og bør holde deg til Light. Blir den brun raskt, er du Type III–IV, og kan trygt gå opp til Bronze Glow Drops eller Express Bronze Tan.",
  "Vi anbefaler alltid å starte med en testflekk på innsiden av albuen 4 timer før første full påføring. Da ser du både hvordan fargen utvikler seg og om huden tåler formuleringen — selv om Royal Tan er parfymefri og dermatologisk testet.",
];

const detaljerByArtikkel: Record<string, ArtikkelDetalj> = {
  "0": {
    avsnitt: [
      "Self-tan handler ikke om mørkest mulig farge — det handler om riktig sjattering for din hudtype. Royal Tan deler hudtoner inn i fire grupper: lys nordisk (I), medium nordisk (II), olivenmedium (III) og mørk (IV).",
      "Lys hud (Type I–II) bør starte med Self-Tan Mousse Light eller Express Bronze Tan i lyseste sjattering. Bygg fargen over to-tre dager — én pumpe pr. ben, halv pumpe pr. arm.",
      "Medium og mørk hud (III–IV) tåler Bronze Glow Drops dråpe-i-krem og kan også bruke Express Bronze Tan i mellom- eller mørk sjattering. Husk å eksfoliere før påføring og holde knokler og ankler mer fuktige.",
      "Uansett type: tørket hud = striper. Bruk After-Sun Balm 12 timer før selvbruning.",
    ],
    kvalitetScore: 92, kvalitetTone: "ok",  kvalitetTekst: "Utmerket kvalitet",
    svakheter: [
      { tittel: "Vurder å legge til intern lenke", sub: "Lenk til /produkter/express-bronze-tan",  alvor: "info"     },
      { tittel: "Topp-resultat på lesetid",        sub: "Gjennomsnitt 4 min 12 s — over snittet",   alvor: "ok"       },
    ],
    sistLagret: "i går 18:04",
  },
  "1": {
    avsnitt: [
      "«SPF50 stopper D-vitamin-produksjonen» og «mineralfilter er bare for barn» — dette er to av de vanligste mytene vi hører i butikken. Forskningen sier noe annet.",
      "Myte 1: SPF50 hindrer D-vitamin. Faktum: studier fra Mayo Clinic (2024) viser at vanlig bruk gir kun 3–5 % reduksjon. Solskinn på underarmer 10 minutter pr. dag er nok til normal D-vitamin-syntese.",
      "Myte 2: Mineralfilter føles tjukt og hvitt. Faktum: nye micronized zinc-formuleringer (som SPF50 Mineral fra 2025) etterlater ingen hvit film og passer både hverdag og strand.",
      "Myte 3: Du trenger ikke ny SPF til høsten. Faktum: UV-A trenger gjennom skyer hele året — og SPF taper effekt etter 12 mnd.",
    ],
    kvalitetScore: 88, kvalitetTone: "ok",  kvalitetTekst: "God kvalitet",
    svakheter: [
      { tittel: "Manglende kildehenvisning",         sub: "Mayo Clinic-studien bør lenkes med URL",   alvor: "advarsel" },
      { tittel: "H2-struktur er sterk",              sub: "3 myter = 3 H2-overskrifter — bra for SEO", alvor: "ok"      },
    ],
    sistLagret: "for 2 dager 09:48",
  },
  "2": {
    avsnitt: [
      "Bronze Glow Drops er en konsentrert dråpe-formulering som blandes inn i din vanlige fuktighetskrem.",
      "Bruksanvisning: 2–4 dråper i én pumpe krem, masser inn jevnt over ansiktet. Vask hender umiddelbart.",
      "Resultat sees etter 3–4 timer og varer i 4–6 dager. Bygg gradvis ved å øke dråpe-mengde dag for dag.",
      "! Trenger menneskelig review: faktasjekk at «4–6 dager» stemmer med produktdata-arkene fra labb.",
    ],
    kvalitetScore: 64, kvalitetTone: "warn", kvalitetTekst: "Trenger gjennomgang",
    svakheter: [
      { tittel: "AI-utkast — ikke faktasjekket", sub: "Verifisert mot labb-data før publisering",   alvor: "advarsel" },
      { tittel: "Mangler intern lenke",          sub: "Lenk til /produkter/bronze-glow-drops",      alvor: "advarsel" },
      { tittel: "Bilde-alt mangler helt",        sub: "Hero-bildet har ingen alt-tekst",            alvor: "advarsel" },
      { tittel: "Meta-beskrivelse mangler",      sub: "Skriv 140–160 tegn som lokker til klikk",    alvor: "info"     },
    ],
    sistLagret: "for 4 t 08:12",
  },
  "3": {
    avsnitt: [
      "Etter en lang dag i sola — eller etter selvbruning — er huden tørrere enn normalt. Det er da brunfargen forsvinner raskest, ikke under solen.",
      "Ritual 1: Kjølig dusj først. Varmt vann åpner porene og trekker ut fukt. 60 sekunder kjølig avslutning lukker porene og bevarer fargen.",
      "Ritual 2: After-Sun Balm i tjukt lag på underarmer, skuldre og ben. Aloe vera + panthenol fukter inn i 12 timer.",
      "Ritual 3: Hver tredje dag — bytt ut After-Sun Balm med Tan Maintainer Drops for å forlenge fargen 5–7 ekstra dager.",
    ],
    kvalitetScore: 90, kvalitetTone: "ok",  kvalitetTekst: "Utmerket kvalitet",
    svakheter: [
      { tittel: "Vurder produkt-CTA i bunn", sub: "Lenk til Tan Maintainer Drops",          alvor: "info" },
      { tittel: "Topp-engasjement i mai",     sub: "Konvertering 5,2 % vs snitt 3,8 %",      alvor: "ok"  },
    ],
    sistLagret: "for 3 dager",
  },
  "4": {
    avsnitt: [
      "Solskin Oil og Tinted Moisturizer er begge populære, men løser ulike behov.",
      "Solskin Oil: tynn, glir lett, gir glød — ideelt for kveldsbruk eller etter dusj.",
      "Tinted Moisturizer: dekkende, fuktig, jevner ut hudtonen — bedre som dagskrem under makeup.",
    ],
    kvalitetScore: 58, kvalitetTone: "warn", kvalitetTekst: "Trenger fullføring",
    svakheter: [
      { tittel: "Avsnittene er for korte",         sub: "Skriv ut hver fordel — minst 80 ord pr. avsnitt", alvor: "advarsel" },
      { tittel: "Mangler sammenligningstabell",    sub: "Gir +18 % gjennomlesningstid på den slags artikler", alvor: "info" },
      { tittel: "Mangler prisinfo",                sub: "Notert i utkast — legg inn pris før publisering",  alvor: "info" },
      { tittel: "Tittel kan A/B-testes",           sub: "Foreslå variant: «Solskin Oil eller Tinted Moisturizer — hva passer din hud»", alvor: "info" },
    ],
    sistLagret: "for 6 t",
  },
  "5": {
    avsnitt: [
      "Sommer-kampanjen «Bronze Glow 2026» går live samtidig med produkt-relansering.",
      "Hero-budskap: «Bygg fargen — slik proffene gjør det.»",
      "Tilbud: kjøp 2 Bronze Glow Drops, få After-Sun Balm 50 ml gratis. Gjelder t.o.m. 31 mai.",
      "Ressurser: hero-bilde levert av studio 28 apr, video-snutt klar 30 apr.",
    ],
    kvalitetScore: 78, kvalitetTone: "ok",  kvalitetTekst: "Klar for review",
    svakheter: [
      { tittel: "Bilde-bekreftelse mangler",   sub: "Hero-bilde må godkjennes av Marius senest 02 mai", alvor: "advarsel" },
      { tittel: "Velg rabatt-kode",            sub: "Foreslått: BRONZE2026",                            alvor: "info"     },
    ],
    sistLagret: "i går 16:30",
  },
  "6": {
    avsnitt: [
      "Self-Tan Mousse Light gir naturlig glød og bygges trygt opp dag for dag.",
      "Aktive ingredienser: DHA 4 %, aloe vera, vitamin E.",
      "Påføring: bruk Tan Application Mitt for jevn dekning. Vent 4 timer før dusj.",
      "! Trenger menneskelig review: faktasjekk DHA-prosent mot ferdig produkt.",
    ],
    kvalitetScore: 70, kvalitetTone: "warn", kvalitetTekst: "Trenger gjennomgang",
    svakheter: [
      { tittel: "AI-utkast — ikke faktasjekket", sub: "Verifiser DHA-prosent mot labb-spec",     alvor: "advarsel" },
      { tittel: "Mangler ingredienser-liste",     sub: "INCI-liste skal være komplett iht. forskrift", alvor: "advarsel" },
    ],
    sistLagret: "for 8 t",
  },
  "7": {
    avsnitt: [
      "Striper i selvbruning er nesten alltid forårsaket av tørr hud, ikke produktet. Slik unngår du dem.",
      "Steg 1: Eksfoliér 12 timer før — gi huden tid til å roe seg. Bruk Tan Eraser Mitt på albuer, knær og ankler.",
      "Steg 2: Fukt punkt-områdene rett før påføring — knokler, ankler, knehaser. Det beskytter mot opptak av for mye DHA.",
      "Steg 3: Påfør i lange, runde bevegelser med Tan Application Mitt — aldri rette linjer.",
      "Steg 4: Ikke dusj i minst 4 timer. Selv vann eller svette i denne perioden gir striper.",
    ],
    kvalitetScore: 91, kvalitetTone: "ok",  kvalitetTekst: "Utmerket kvalitet",
    svakheter: [
      { tittel: "Vurder video-tutorial",         sub: "Steg-for-steg påføring — øker konvertering 22 %", alvor: "info" },
    ],
    sistLagret: "for 5 dager",
  },
  "8": {
    avsnitt: [
      "After-Sun Balm er mer enn etter-sol-pleie — det er den viktigste delen av en god brunfarge-rutine.",
      "Klinisk testet med dermatolog Tone Engh: 14 dagers studie viste 38 % økt fuktighetsnivå hos deltakere som brukte balmen daglig.",
      "Aktive: aloe vera 12 %, panthenol 5 %, allantoin og vitamin E. Parfymefri og hypoallergen.",
      "Bruk: påfør raskt etter dusj mens huden fortsatt er fuktig. To pumper pr. arm, fire pr. ben.",
    ],
    kvalitetScore: 87, kvalitetTone: "ok",  kvalitetTekst: "God kvalitet",
    svakheter: [
      { tittel: "Vurder å lenke til studie-PDF",  sub: "Bygger tillit hos lesere som søker «klinisk testet»", alvor: "info"     },
      { tittel: "Bilde-alt for kort",              sub: "«balm» er bare 4 tegn — bør være 10–14 tegn",         alvor: "advarsel" },
    ],
    sistLagret: "for 6 dager",
  },
  "9": {
    avsnitt: [
      "Mineralfilter (sink, titanium) virker fysisk — de reflekterer UV-stråling.",
      "Kjemiske filtre absorberer UV og omdanner til varme.",
      "Mineralfilter er trygt for korallrev, gravide og barn fra 6 mnd.",
    ],
    kvalitetScore: 60, kvalitetTone: "warn", kvalitetTekst: "Trenger fullføring",
    svakheter: [
      { tittel: "For kort innhold",        sub: "Mindre enn 250 ord — minimum 600 for SEO-konkurransedyktighet", alvor: "advarsel" },
      { tittel: "Mangler kilder",          sub: "Lenk til EWG og koralrev-studier",                              alvor: "advarsel" },
      { tittel: "Mangler bilde",           sub: "Legg inn bilde av micronized zinc",                             alvor: "advarsel" },
      { tittel: "Mangler forskningskilder", sub: "Notert i utkast — fyll inn referanser før publisering",        alvor: "info"     },
    ],
    sistLagret: "i dag 09:18",
  },
  "10": {
    avsnitt: [
      "En komplett guide til hud, sol og selvbruning — fra mai til september.",
      "Mai: forberedelse — eksfoliering, fukt og første lag selvbruning. Bygg fargen i lave doser.",
      "Juni–juli: vedlikehold — SPF50 daglig, After-Sun Balm hver kveld, Bronze Glow Drops 2x i uka.",
      "August–september: utfasing — la huden roe seg, gjør comeback med Tan Maintainer Drops.",
    ],
    kvalitetScore: 83, kvalitetTone: "ok",  kvalitetTekst: "God kvalitet",
    svakheter: [
      { tittel: "Vurder å oppdatere for 2026",     sub: "Artikkel ble publisert i 2025 — datoer kan justeres", alvor: "info"     },
      { tittel: "Topp-konvertering 5,8 %",          sub: "Over snittet — ikke endre struktur",                  alvor: "ok"       },
    ],
    sistLagret: "for 7 dager",
  },
  "11": {
    avsnitt: [
      "Tinted Moisturizer er hverdagskremen som dekker, fukter og gir farge.",
      "Bygg fargen lett ved å applisere før solkrem — eller alene som «no-makeup makeup».",
      "Tre nyanser: Light, Medium, Bronze. Velg ett trinn lysere enn naturlig hudtone for jevn dekning.",
    ],
    kvalitetScore: 72, kvalitetTone: "warn", kvalitetTekst: "Trenger gjennomgang",
    svakheter: [
      { tittel: "Avklar målgruppe",           sub: "Er artikkelen for nybegynnere eller eksisterende kunder?",   alvor: "info"     },
      { tittel: "Foto-eksempler mangler",     sub: "Vis nyanseskala i ekte lys",                                  alvor: "advarsel" },
      { tittel: "Mangler CTA",                 sub: "Legg til skjønnhetsråd-CTA mot Bronze Glow Drops",          alvor: "info"     },
    ],
    sistLagret: "for 12 t",
  },
  "ny-artikkel": {
    avsnitt: [
      "Begynn å skrive eller bruk AI-assistent for å generere et utkast basert på tittelen.",
      "Tips: legg til en H2 før du skriver første avsnitt — det styrker SEO-strukturen.",
    ],
    kvalitetScore: 0, kvalitetTone: "low", kvalitetTekst: "Ikke analysert ennå",
    svakheter: [
      { tittel: "Ingen tittel ennå",      sub: "Skriv en tittel før Kvalitets-AI kan kjøre",   alvor: "info"     },
      { tittel: "Tom artikkel",           sub: "AI venter på minst 100 ord for analyse",       alvor: "info"     },
    ],
    sistLagret: "lagrer automatisk",
  },
};

const standardDetalj: ArtikkelDetalj = {
  avsnitt: standardAvsnitt,
  kvalitetScore: 84,
  kvalitetTone: "ok",
  kvalitetTekst: "God kvalitet",
  svakheter: [
    { tittel: "Mangler intern lenke",      sub: "Lenk til /produkter/self-tan-mousse-light", alvor: "advarsel" },
    { tittel: "Bilde-alt for kort",        sub: "Hero-bildet har bare 14 tegn alt-tekst",     alvor: "info"     },
    { tittel: "Meta-beskrivelse for lang", sub: "186 tegn — anbefalt under 160",              alvor: "advarsel" },
  ],
  sistLagret: "14:32",
};

function statusPillTone(status?: string) {
  switch (status) {
    case "Publisert":  return "bg-emerald-50 text-emerald-700";
    case "Til review": return "bg-amber-50 text-amber-700";
    case "Planlagt":   return "bg-blue-50 text-blue-700";
    case "Utkast":
    default:           return "bg-slate-100 text-slate-700";
  }
}

function donutColor(tone: ArtikkelDetalj["kvalitetTone"]) {
  switch (tone) {
    case "ok":   return "#10b981";
    case "warn": return "#f59e0b";
    case "low":  return "#cbd5e1";
  }
}

function kvalitetTextClass(tone: ArtikkelDetalj["kvalitetTone"]) {
  switch (tone) {
    case "ok":   return "text-emerald-700";
    case "warn": return "text-amber-700";
    case "low":  return "text-slate-500";
  }
}

type ArtikkelUtkast = { tittel: string; avsnitt: string[] };
export type ArtikkelHistorikkEntry = { tid: string; ts: number; av: string; tittel: string; ord: number };

const MAX_HISTORIKK = 10;

function ordTeller(avsnitt: string[]): number {
  return avsnitt.reduce((acc, p) => acc + p.trim().split(/\s+/).filter(Boolean).length, 0);
}

// Filtrerer "TODO"-strenger fra fixture-avsnitt så de ikke lekker til UI.
const TODO_RE = /\bTODO[:\s]/i;
// Status-markører som tidligere stod inne i brødteksten — disse er metadata,
// ikke innhold, og strippes som defense-in-depth selv om fixture-data er ryddet.
const STATUS_MARKER_RE = /^\s*\[(?:Utkast|AI-utkast|Til review|Planlagt[^\]]*|AI-generert[^\]]*)\]\s*/i;
function sanitizeFixtureAvsnitt(avsnitt: string[]): string[] {
  return avsnitt
    .filter((line) => !TODO_RE.test(line))
    .map((line) => line.replace(STATUS_MARKER_RE, ""))
    .filter((line) => line.trim().length > 0);
}
function sanitizeFixtureDetalj(d: ArtikkelDetalj): ArtikkelDetalj {
  const cleaned = sanitizeFixtureAvsnitt(d.avsnitt);
  const unchanged =
    cleaned.length === d.avsnitt.length &&
    cleaned.every((line, idx) => line === d.avsnitt[idx]);
  if (unchanged) return d;
  return { ...d, avsnitt: cleaned };
}

function EditorBody({ onClose, record }: { onClose: () => void; record?: ArtikkelRecord }) {
  const { t } = useTranslation();
  useEscClose(onClose);
  const r = record ?? standardRecord;
  const { user: innloggetBruker } = useAdminMe();
  const innloggetNavn = innloggetBruker?.name ?? "—";
  const isUuid = UUID_RE.test(r.id);

  // Når r.id er en UUID, hent ekte artikkel fra backend.
  // Ellers kjører editoren mot mock-fixturedata som før.
  const realArticleQ = useArticle(isUuid ? r.id : null);
  const realDetalj: ArtikkelDetalj | null = useMemo(() => {
    if (!isUuid || !realArticleQ.isSuccess || !realArticleQ.data) return null;
    const a = realArticleQ.data;
    const paragraphs = a.content
      ? a.content.split(/\n\n+/).map((p) => p.trim()).filter(Boolean)
      : (a.excerpt ? [a.excerpt] : standardAvsnitt);
    const seo = a.seoScore ?? 0;
    const kvalitetTone: ArtikkelDetalj["kvalitetTone"] = seo >= 80 ? "ok" : seo >= 60 ? "warn" : "low";
    return {
      avsnitt: paragraphs,
      kvalitetScore: seo,
      kvalitetTone,
      kvalitetTekst: seo >= 80 ? "God kvalitet" : seo >= 60 ? "Trenger gjennomgang" : "Ikke analysert",
      svakheter: [],
      sistLagret: a.updatedAt ? new Date(a.updatedAt).toLocaleString("nb-NO") : "ukjent",
    };
  }, [isUuid, realArticleQ.isSuccess, realArticleQ.data]);

  const resourceState = useMockApiResource<ArtikkelDetalj>("articles", r.id, {
    refetchIntervalMs: 3000,
  });
  const detalj: ArtikkelDetalj =
    realDetalj ??
    (resourceState.status === "ready"
      ? resourceState.data
      : sanitizeFixtureDetalj(detaljerByArtikkel[r.id] ?? standardDetalj));
  const dashOffset = `${detalj.kvalitetScore} 100`;

  const historikkNokkel = `artikkel-historikk:${r.id}`;
  const seedUtkast: ArtikkelUtkast = { tittel: r.tittel, avsnitt: detalj.avsnitt };
  const forfatterNavn = r.forfatter ?? innloggetNavn;

  const [tittel, setTittel] = useState<string>(r.tittel);
  const [avsnitt, setAvsnitt] = useState<string[]>(detalj.avsnitt);
  const [sistLagret, setSistLagret] = useState<string>(detalj.sistLagret);
  const [dirty, setDirty] = useState<boolean>(false);
  const [hasLocalDraft, setHasLocalDraft] = useState<boolean>(false);
  const [lagringsFeil, setLagringsFeil] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { state: apiState, mutate, reset } = useMockApiMutation<unknown>("articles", r.id);

  const apiTittelFeil =
    apiState.status === "error" ? apiState.fieldErrors.tittel ?? null : null;
  const apiAvsnittFeil =
    apiState.status === "error" ? apiState.fieldErrors.avsnitt ?? null : null;
  const apiGenerellFeil =
    apiState.status === "error"
      ? apiState.fieldErrors._root ??
        (Object.keys(apiState.fieldErrors).length === 0 ? apiState.message : null)
      : null;

  // Last lagret utkast fra serveren for denne artikkel-id-en. Andre brukere
  // som åpner samme artikkel ser samme utkast.
  useEffect(() => {
    let avbrutt = false;
    setDirty(false);
    setLagringsFeil(null);
    loadArticleDraft(r.id).then((lagret) => {
      if (avbrutt) return;
      if (lagret) {
        setTittel(lagret.utkast.tittel);
        setAvsnitt(lagret.utkast.avsnitt);
        if (lagret.meta?.tid) setSistLagret(lagret.meta.tid);
        setHasLocalDraft(true);
      } else {
        setTittel(seedUtkast.tittel);
        setAvsnitt(seedUtkast.avsnitt);
        setSistLagret(detalj.sistLagret);
        setHasLocalDraft(false);
      }
    });
    reset();
    return () => {
      avbrutt = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.id, reset]);

  // Når mock-API-en returnerer ferskere innhold (annen fane redigerer
  // samme artikkel) — synk inn endringene, men bare hvis brukeren ikke
  // har et lokalt utkast eller usavede endringer som vil bli overskrevet.
  useEffect(() => {
    if (resourceState.status !== "ready") return;
    if (hasLocalDraft || dirty) return;
    setAvsnitt(resourceState.data.avsnitt);
    setSistLagret(resourceState.data.sistLagret);
  }, [resourceState, hasLocalDraft, dirty]);

  const lagreNa = async (nyTittel: string, nyttAvsnitt: string[]) => {
    const tid = nowHM();
    const ok = await saveArticleDraft(r.id, {
      utkast: { tittel: nyTittel, avsnitt: nyttAvsnitt },
      meta: { tid },
    });
    if (!ok) {
      setLagringsFeil("Kunne ikke lagre utkast på server — endringer er kun i minnet.");
      return;
    }
    const tidligere = loadJSON<ArtikkelHistorikkEntry[]>(historikkNokkel, []);
    const ny: ArtikkelHistorikkEntry = {
      tid: nowDateTime(),
      ts: nowTs(),
      av: forfatterNavn,
      tittel: nyTittel,
      ord: ordTeller(nyttAvsnitt),
    };
    const oppdatert = [...tidligere, ny].slice(-MAX_HISTORIKK);
    saveJSON(historikkNokkel, oppdatert);
    setLagringsFeil(null);
    setSistLagret(tid);
    setDirty(false);
    setHasLocalDraft(true);

    // Send også til mock API slik at endringer kommer tilbake hvis noen henter
    // artikkelen senere i samme økt (in-memory på serveren).
    await mutate("PUT", {
      tittel: nyTittel,
      avsnitt: nyttAvsnitt,
      kvalitetScore: detalj.kvalitetScore,
      kvalitetTone: detalj.kvalitetTone,
      kvalitetTekst: detalj.kvalitetTekst,
      svakheter: detalj.svakheter,
      sistLagret: tid,
    });
  };

  // Debounced auto-lagring 800 ms etter siste endring.
  useEffect(() => {
    if (!dirty) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => lagreNa(tittel, avsnitt), 800);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tittel, avsnitt, dirty]);

  const oppdaterTittel = (v: string) => {
    setTittel(v);
    setDirty(true);
  };
  const oppdaterAvsnitt = (i: number, v: string) => {
    setAvsnitt((prev) => {
      const next = [...prev];
      next[i] = v;
      return next;
    });
    setDirty(true);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col" style={{ fontFamily: "Inter, system-ui, sans-serif" }} data-testid="page-artikkel-editor">
      <header className="h-14 bg-white border-b border-slate-200 flex items-center px-4 gap-4">
        <button onClick={onClose} className="text-sm text-slate-600 hover:text-slate-900 flex items-center gap-2" data-testid="btn-tilbake">
          <span className="inline-block rotate-180 text-base">→</span>
          <span>{"Tilbake til Artikler"}</span>
        </button>
        <div className="flex-1 flex items-center gap-3 max-w-3xl">
          <input
            type="text"
            value={tittel}
            onChange={(e) => oppdaterTittel(e.target.value)}
            className={`flex-1 text-base font-semibold text-slate-900 bg-transparent border-0 focus:outline-none focus:ring-1 rounded px-1 ${apiTittelFeil ? "ring-1 ring-rose-300" : "focus:ring-slate-300"}`}
            data-testid="input-tittel"
          />
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${statusPillTone(r.status)}`} data-testid="status-utkast">{r.status ?? "Utkast"}</span>
          <span className="text-[11px] text-slate-500 flex items-center gap-1.5" data-testid="text-lagret">
            {apiState.status === "error" ? (
              <span className="text-rose-600" title={apiState.message} data-testid="text-api-feil-pill">! Validering feilet</span>
            ) : lagringsFeil ? (
              <span className="text-rose-600" title={lagringsFeil}>! Ikke lagret</span>
            ) : dirty || apiState.status === "saving" ? (
              <>
                <span className="text-amber-600">●</span> Lagrer …
              </>
            ) : (
              <>
                <span className="text-emerald-600">✓</span> Lagret {sistLagret}
              </>
            )}
          </span>
        </div>
      </header>

      {!isUuid && (
        <div
          className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[12px] text-amber-900 flex items-center gap-2"
          role="note"
          data-testid="banner-demo-innhold"
        >
          <span aria-hidden className="text-base leading-none">⚠</span>
          <span><span className="font-semibold">Demo-innhold</span> {"— ikke for publisering. Åpne en ekte artikkel for å redigere produksjonsdata."}</span>
        </div>
      )}

      {(apiTittelFeil || apiAvsnittFeil || apiGenerellFeil) && (
        <div className="px-4 py-2 bg-rose-50 border-b border-rose-200" data-testid="banner-api-feil">
          <ul className="text-[12px] text-rose-700 space-y-0.5">
            {apiTittelFeil && <li data-testid="text-tittel-feil">Tittel: {apiTittelFeil}</li>}
            {apiAvsnittFeil && <li data-testid="text-avsnitt-feil">Innhold: {apiAvsnittFeil}</li>}
            {apiGenerellFeil && <li>{apiGenerellFeil}</li>}
          </ul>
        </div>
      )}

      <div className="flex-1 flex overflow-hidden">
        <aside className="w-12 bg-white border-r border-slate-200 flex flex-col items-center py-4 gap-1.5">
          {verktoy.map((v) => (
            <button
              key={v.id}
              title={v.navn}
              className="w-8 h-8 grid place-items-center rounded text-[12px] font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              data-testid={`btn-tool-${v.id}`}
            >
              {v.ikon}
            </button>
          ))}
        </aside>

        <main className="flex-1 overflow-auto bg-slate-50">
          <div className="max-w-3xl mx-auto py-12 px-12 bg-white min-h-full shadow-sm border-x border-slate-200">
            <article className="prose prose-slate max-w-none space-y-1" data-testid="article-body">
              {avsnitt.map((p, i) => (
                <textarea
                  key={i}
                  value={p}
                  onChange={(e) => oppdaterAvsnitt(i, e.target.value)}
                  rows={Math.max(2, Math.ceil(p.length / 80))}
                  className={`block w-full text-base text-slate-800 leading-relaxed bg-transparent border-0 focus:outline-none focus:ring-1 focus:ring-slate-300 rounded px-1 py-1 resize-none${i > 0 ? " mt-3" : ""}`}
                  data-testid={`paragraph-${i}`}
                />
              ))}
            </article>
          </div>
        </main>

        <aside className="w-[320px] bg-white border-l border-slate-200 overflow-auto p-5 space-y-5">
          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-3">Kvalitets-AI</div>
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16">
                <svg viewBox="0 0 36 36" className="w-16 h-16 -rotate-90">
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke="#e2e8f0" strokeWidth="3" />
                  <circle cx="18" cy="18" r="15.9" fill="none" stroke={donutColor(detalj.kvalitetTone)} strokeWidth="3" strokeDasharray={dashOffset} strokeLinecap="round" />
                </svg>
                <div className="absolute inset-0 grid place-items-center text-base font-semibold text-slate-900 tabular-nums" data-testid="text-kvalitet-score">{detalj.kvalitetScore || "—"}</div>
              </div>
              <div className="flex-1">
                <div className={`text-sm font-semibold ${kvalitetTextClass(detalj.kvalitetTone)}`} data-testid="text-kvalitet-tekst">{detalj.kvalitetTekst}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {detalj.svakheter.length === 0
                    ? "Ingen svakheter funnet."
                    : t("artikkelEditorFullskjerm.detaljsvakheterlengtDetaljsvakheterlengtFunnetGjen", { detaljsvakheterlengt: detalj.svakheter.length, detaljsvakheterlengt: detalj.svakheter.length === 1 ? "punkt" : "punkter" })}
                </div>
              </div>
            </div>
          </section>

          <section>
            <div className="text-[11px] tracking-wider text-slate-500 uppercase mb-2">Svakheter</div>
            {detalj.svakheter.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 p-3 text-[12px] text-slate-500" data-testid="text-svakheter-tom">
                {"Ingen svakheter funnet på denne artikkelen."}
              </div>
            ) : (
              <ul className="space-y-2">
                {detalj.svakheter.map((s, i) => (
                  <li key={i} className={`rounded-md border p-3 ${alvorTone[s.alvor]}`} data-testid={`svakhet-${i}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{s.tittel}</div>
                        <div className="text-[11px] mt-0.5 opacity-80">{s.sub}</div>
                      </div>
                    </div>
                    {s.alvor !== "ok" && (
                      <button className="mt-2 text-[11px] font-medium bg-white border border-slate-200 text-slate-800 rounded px-2 py-1 hover:bg-slate-50" data-testid={`btn-fiks-ai-${i}`}>
                        ✎ Fiks med AI
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <footer className="h-14 bg-white border-t border-slate-200 flex items-center justify-between px-4">
        <div className="text-[11px] text-slate-500" data-testid="text-redigert-av">Royal Tan — Innhold & SEO — Sist redigert av {r.forfatter ?? innloggetNavn}</div>
        <div className="flex items-center gap-2">
          <button className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-forhandsvis">{"Forhåndsvis"}</button>
          <button onClick={() => lagreNa(tittel, avsnitt)} className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-lagre-utkast">{"Lagre utkast"}</button>
          <button className="text-sm bg-slate-900 text-white rounded-md px-3 py-1.5 hover:bg-slate-800" data-testid="btn-publiser">Publiser</button>
        </div>
      </footer>
    </div>
  );
}

export function ArtikkelEditorFullskjermOverlay({ onClose, record }: { onClose: () => void; record?: ArtikkelRecord }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-50" data-testid="overlay-artikkel-editor">
      <EditorBody onClose={onClose} record={record} />
    </div>
  );
}

export default function ArtikkelEditorFullskjerm() {
  return <EditorBody onClose={() => {}} />;
}
