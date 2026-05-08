/**
 * Centralized demo data for admin-nerve-variants detail drawers.
 *
 * Each drawer (Produkt, Kampanje, Lager, Anmeldelse, Sak) used to inline its
 * own block of hardcoded "demo" numbers — KPI grid values, sparkline data,
 * varianter / innkjøp / ordre lists, kunde-info, AI-utkast text, etc. That
 * meant every record opened the drawer with the exact same numbers, which
 * looked weird in a richer prototype.
 *
 * This file lifts that data out of each drawer and exposes one lookup
 * function per drawer type. Each lookup takes the selected record, returns
 * a fully shaped data object, and varies its output by hashing the record
 * key into a deterministic RNG so different rows show different (but
 * stable) numbers without losing the curated look of "hero" records.
 *
 * To swap to real data later: replace the body of each `getXxxDrawerData`
 * function with a fetch / store-lookup that returns the same shape.
 */

import type { ProduktRecord } from "./ProduktDetaljDrawer";
import type { KampanjeRecord } from "./KampanjeDetaljDrawer";
import type { LagerRecord } from "./LagerDetaljDrawer";
import type { AnmeldelseRecord } from "./AnmeldelseDetaljDrawer";
import type { SakRecord } from "./SakDetaljDrawer";
import { formatProductPrice } from "@/lib/format";

// ---------------------------------------------------------------------------
// Deterministic RNG helpers — same key always yields the same numbers.
// ---------------------------------------------------------------------------

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1;
}

function seededRng(seed: string): () => number {
  let s = hash(seed);
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function rangeInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function trendSeries(rng: () => number, len: number, start: number, growth: number): number[] {
  const out: number[] = [];
  let v = start;
  for (let i = 0; i < len; i++) {
    v = Math.max(0, v + growth + (rng() - 0.4) * Math.max(start * 0.08, 1));
    out.push(Math.round(v));
  }
  return out;
}

function declineSeries(rng: () => number, len: number, start: number, end: number): number[] {
  const out: number[] = [];
  const step = (start - end) / (len - 1);
  for (let i = 0; i < len; i++) {
    const noise = (rng() - 0.5) * step * 0.6;
    out.push(Math.max(0, Math.round(start - step * i + noise)));
  }
  return out;
}

function nokFmt(n: number): string {
  return `kr ${n.toLocaleString("nb-NO")}`;
}

// ---------------------------------------------------------------------------
// PRODUKT
// ---------------------------------------------------------------------------

export type ProduktDrawerData = {
  kpi: { solgt: string; margin: string; lager: string; anm: string };
  bilder: string[];
  beskrivelse: string;
  varianter: { navn: string; sku: string; lager: number; pris: string; aktiv: boolean }[];
  spec: { k: string; v: string }[];
  salgsTrend: number[];
  trendDelta: string;
  trendTone: "up" | "down";
  plattformer: { mark: string; navn: string; bg: string }[];
  seo: { slug: string; meta: string };
};

const ALLE_PLATTFORMER = [
  { mark: "S", navn: "Shopify",     bg: "bg-[#95BF47]" },
  { mark: "W", navn: "WooCommerce", bg: "bg-[#7F54B3]" },
  { mark: "K", navn: "Klaviyo",     bg: "bg-[#FF6900]" },
];

const PRODUKT_BILDE_PALETTE: Record<string, string[]> = {
  amber:  ["from-amber-200 to-orange-500", "from-orange-200 to-orange-700", "from-yellow-200 to-amber-700", "from-orange-300 to-amber-900"],
  rose:   ["from-rose-200 to-rose-500",    "from-rose-300 to-pink-600",     "from-pink-200 to-rose-700",    "from-rose-400 to-rose-900"],
  sky:    ["from-sky-200 to-sky-600",      "from-blue-200 to-sky-700",      "from-cyan-200 to-sky-500",     "from-sky-300 to-blue-800"],
  slate:  ["from-slate-200 to-slate-500",  "from-zinc-200 to-slate-600",    "from-stone-200 to-slate-700",  "from-slate-300 to-slate-800"],
  yellow: ["from-yellow-200 to-amber-500", "from-yellow-100 to-orange-400", "from-amber-200 to-yellow-600", "from-yellow-300 to-amber-800"],
};

function bilderFromGrad(grad: string): string[] {
  if (grad.includes("rose") || grad.includes("pink")) return PRODUKT_BILDE_PALETTE.rose;
  if (grad.includes("sky") || grad.includes("blue") || grad.includes("cyan")) return PRODUKT_BILDE_PALETTE.sky;
  if (grad.includes("slate") || grad.includes("zinc") || grad.includes("stone")) return PRODUKT_BILDE_PALETTE.slate;
  if (grad.includes("yellow")) return PRODUKT_BILDE_PALETTE.yellow;
  return PRODUKT_BILDE_PALETTE.amber;
}

function specForProdukt(navn: string, sku: string): { k: string; v: string }[] {
  const volMatch = sku.match(/(\d{2,4})$/);
  const vol = volMatch ? `${volMatch[1]} ml` : "100 ml";
  const lower = navn.toLowerCase();
  if (lower.includes("spf") || lower.includes("solkrem") || lower.includes("mineral")) {
    return [
      { k: "Volum",      v: vol },
      { k: "SPF",        v: "50 (UVA/UVB)" },
      { k: "Hudtype",    v: "Sensitiv" },
      { k: "INCI",       v: "Aqua, Zinc Oxide, Glycerin, Tocopherol" },
      { k: "Kategori",   v: "Solbeskyttelse" },
    ];
  }
  if (lower.includes("after") || lower.includes("balm")) {
    return [
      { k: "Volum",      v: vol },
      { k: "Konsistens", v: "Balm" },
      { k: "Hudtype",    v: "Tørr / sensitiv" },
      { k: "INCI",       v: "Aqua, Aloe, Panthenol, Tocopherol" },
      { k: "Kategori",   v: "Etterpleie" },
    ];
  }
  if (lower.includes("drops") || lower.includes("dråper") || lower.includes("oil") || lower.includes("olje")) {
    return [
      { k: "Volum",      v: vol },
      { k: "Form",       v: "Dråpe / olje" },
      { k: "Hudtype",    v: "Alle" },
      { k: "INCI",       v: "Aqua, Glycerin, DHA, Squalane" },
      { k: "Kategori",   v: "Selvbruning" },
    ];
  }
  if (lower.includes("tinted") || lower.includes("moisturizer")) {
    return [
      { k: "Volum",      v: vol },
      { k: "Sjattering", v: "Light–Medium" },
      { k: "Hudtype",    v: "Normal / blandet" },
      { k: "INCI",       v: "Aqua, Glycerin, Mica, Iron Oxides" },
      { k: "Kategori",   v: "Tinted skincare" },
    ];
  }
  if (lower.includes("mitt") || lower.includes("eraser")) {
    return [
      { k: "Materiale",  v: "Mikrofiber" },
      { k: "Vasking",    v: "30 °C, ikke tørketrommel" },
      { k: "Bruksområde",v: "Påføring / fjerning" },
      { k: "Innhold",    v: "1 stk hanske" },
      { k: "Kategori",   v: "Tilbehør" },
    ];
  }
  // Selvbruning-default
  const sjat = lower.includes("dark") ? "Dark" : lower.includes("medium") ? "Medium" : "Light";
  return [
    { k: "Volum",      v: vol },
    { k: "Sjattering", v: sjat },
    { k: "Hudtype",    v: "Sensitiv" },
    { k: "INCI",       v: "Aqua, Glycerin, DHA, Erythrulose" },
    { k: "Kategori",   v: "Selvbruning" },
  ];
}

// Task #1187 — variantpriser skal følge samme valuta som hovedproduktet
// (`products.currency`). Vi tar inn `basePriceMinor` (øre/cent) + currency
// fra `ProduktRecord` og formaterer via den felles `formatProductPrice`-
// helperen i stedet for den hardkodede NOK-formatereren `nokFmt`. Når
// raden mangler basePrice (uimporterte demo-records) faller vi tilbake
// til en estimert øre-verdi så variantradene fortsatt har et tall å vise.
function variantFamily(
  navn: string,
  sku: string,
  basePriceMinor: number,
  currency: string | null,
): { navn: string; sku: string; lager: number; pris: string; aktiv: boolean }[] {
  const familjebase = sku.replace(/-\d+$/, "");
  const grunnNavn = navn.replace(/\s+(Light|Medium|Dark|Mini|Refill|Travel)$/i, "");
  // Rabattert 100 ml-variant: 70 % av basis, rundet til nærmeste 10 i
  // major unit (dvs. nærmeste 1000 minor units) for "pene" demo-priser.
  const smallMinor = Math.round((basePriceMinor * 0.7) / 1000) * 1000;
  const fmt = (minor: number) => formatProductPrice(minor, currency);
  return [
    { navn: `100 ml — ${grunnNavn}`, sku: `${familjebase}-100`, lager: 142, pris: fmt(smallMinor), aktiv: true  },
    { navn: `200 ml — Light`,        sku: `${familjebase}-200`, lager: 89,  pris: fmt(basePriceMinor), aktiv: true  },
    { navn: `200 ml — Medium`,       sku: `${familjebase.replace(/.{2}$/, "M")}-200`, lager: 64, pris: fmt(basePriceMinor), aktiv: true  },
    { navn: `200 ml — Dark`,         sku: `${familjebase.replace(/.{2}$/, "D")}-200`, lager: 41, pris: fmt(basePriceMinor), aktiv: false },
  ];
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[æå]/g, "a").replace(/ø/g, "o").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// Task #1187 — `prisTilTall` brukes nå kun som siste fallback for
// demo-records uten `basePrice`. Den parser den allerede formatterte
// `pris`-strengen (major units) og oppgraderer til minor units (×100)
// så drawer-pipelinen alltid jobber i øre/cent uavhengig av valuta.
function prisTilTallMinor(pris: string): number {
  const n = parseInt(pris.replace(/[^0-9]/g, ""), 10);
  const major = Number.isFinite(n) && n > 0 ? n : 489;
  return major * 100;
}

function lagerToNum(record: ProduktRecord, rng: () => number): number {
  if (record.lager === "Tom") return 0;
  if (record.lager === "Få igjen") return rangeInt(rng, 8, 38);
  return rangeInt(rng, 80, 220);
}

export function getProduktDrawerData(record: ProduktRecord): ProduktDrawerData {
  const rng = seededRng(`produkt:${record.id}:${record.sku}`);
  // Task #1187 — Foretrekk rå minor-units fra raden (`products.basePrice`)
  // så variantpriser bruker eksakt samme tall som hovedproduktet. Faller
  // tilbake til parsing av `pris`-strengen kun for demo-records uten
  // basePrice (preview-route uten ekte produkt).
  const basePriceMinor = record.basePrice ?? prisTilTallMinor(record.pris);
  const basePriceCurrency = record.currency;
  const lagerNum = lagerToNum(record, rng);
  const solgt = rangeInt(rng, 240, 1900);
  const margin = rangeInt(rng, 38, 68);
  const anm = (3.6 + rng() * 1.3).toFixed(1).replace(".", ",");
  const startsalg = rangeInt(rng, 18, 32);
  const trend = trendSeries(rng, 30, startsalg, (rng() - 0.25) * 1.4);
  const opp = rng() > 0.25;
  const trendDelta = `${opp ? "+" : "-"}${rangeInt(rng, 4, 32)} % MoM`;

  const plattformAntall = rangeInt(rng, 2, 3);
  const plattformer = ALLE_PLATTFORMER.slice(0, plattformAntall);

  const beskrivelser = [
    "Lett selvbruning som smelter inn og gir naturlig brunfarge for nordisk hud. Mousse-formelen tørker raskt, etterlater ingen klistrete følelse og holder i 5–7 dager. Påfør med tan-mitt i sirkelbevegelser på ren, tørr hud.",
    "Nøytral, parfymefri formel utviklet med Universitetet i Oslo. Trekker raskt inn, etterlater ingen flekker og er trygg å bruke under makeup. Ideelt valg for daglig bruk.",
    "Konsentrert pleie i en lett tekstur — perfekt for sensitiv hud som trenger ekstra fukt. Beriket med antioksidanter og pantenol for langvarig komfort. Brukes morgen og kveld.",
    "Et lite produkt med stor effekt — noen få dråper rekker langt og gir en subtil glød uten oransjeskjær. Bland inn i daglig krem eller serum etter behov.",
  ];

  return {
    kpi: {
      solgt: solgt.toLocaleString("nb-NO"),
      margin: `${margin} %`,
      lager: String(lagerNum),
      anm: `${anm} ★`,
    },
    bilder: bilderFromGrad(record.grad),
    beskrivelse: pick(rng, beskrivelser),
    varianter: variantFamily(record.navn, record.sku, basePriceMinor, basePriceCurrency),
    spec: specForProdukt(record.navn, record.sku),
    salgsTrend: trend,
    trendDelta,
    trendTone: opp ? "up" : "down",
    plattformer,
    seo: {
      slug: `/produkt/${slugify(record.navn)}`,
      meta: `${record.navn} — ${pick(rng, [
        "lett selvbruning for nordisk hud",
        "rik etterpleie for tørr hud",
        "subtil glød uten oransjeskjær",
        "trygg pleie for sensitiv hud",
      ])}. Parfymefri, dermatologisk testet.`,
    },
  };
}

// ---------------------------------------------------------------------------
// KAMPANJE
// ---------------------------------------------------------------------------

export type KampanjeDrawerData = {
  kpi: { spend: string; roas: string; konv: string; cpa: string };
  spendTrend: number[];
  spendSnitt: string;
  spendDelta: string;
  aiAnbefaling: string;
  info: {
    kanal: string;
    mal: string;
    oppstart: string;
    slutt: string;
    dagsbudsjett: string;
    totalbudsjett: string;
    eier: string;
    annonser: string;
    malgrupper: string;
    pacing: string;
  };
  annonser: { n: string; t: string; ctr: string; roas: string; tone: "ok" | "warn" | "crit"; grad: string }[];
  malgrupper: { navn: string; roas: string; andel: number }[];
};

const ANNONSE_MALER: { n: string; t: string; grad: string }[] = [
  { n: "Bronze Glow — video 02",     t: "Video",    grad: "from-amber-200 to-orange-400" },
  { n: "Selvbruning steg-for-steg",  t: "Karusell", grad: "from-rose-200 to-pink-400" },
  { n: "Sommer-tilbud — statisk",    t: "Bilde",    grad: "from-slate-200 to-slate-400" },
  { n: "UGC før/etter",              t: "Video",    grad: "from-yellow-200 to-amber-400" },
  { n: "Kunde-testimonial",          t: "Story",    grad: "from-pink-200 to-rose-400" },
  { n: "Bronze Drops produktklipp",  t: "Video",    grad: "from-orange-200 to-red-400" },
  { n: "After-sun bundle",           t: "Karusell", grad: "from-lime-200 to-emerald-400" },
];

const MAL = ["Konvertering", "Trafikk", "Rekkevidde", "Engasjement", "Leadgen"];
const MALGRUPPE_NAVN = ["VIP-kunder", "Lookalike 1%", "Sommer-intent", "Kald trafikk", "Retargeting 30d", "Klubbmedlemmer"];

function roasTone(roasNum: number): "ok" | "warn" | "crit" {
  if (roasNum < 2.0) return "crit";
  if (roasNum < 3.5) return "warn";
  return "ok";
}

export function getKampanjeDrawerData(record: KampanjeRecord, eiere: string[] = []): KampanjeDrawerData {
  const rng = seededRng(`kampanje:${record.kode}`);
  const baseRoas = parseFloat((record.roas ?? "").replace(",", ".")) || 3.5 + rng() * 3;
  const baseSpend = record.spend
    ? parseInt(record.spend.replace(/[^0-9]/g, ""), 10) || rangeInt(rng, 4000, 18000)
    : rangeInt(rng, 4000, 18000);
  const konv = rangeInt(rng, 60, 320);
  const cpa = Math.round(baseSpend / Math.max(konv, 1));

  const spendStart = Math.round(baseSpend * 0.4);
  const spendTrend = trendSeries(rng, 30, spendStart, baseSpend * 0.04);
  const spendSnitt = nokFmt(Math.round(spendTrend.reduce((a, b) => a + b, 0) / spendTrend.length / 100) * 100);
  const spendDelta = `${rng() > 0.3 ? "+" : "-"}${rangeInt(rng, 4, 28)} % vs. forrige uke`;

  const annonseAntall = rangeInt(rng, 3, 4);
  const valgteAnnonser = ANNONSE_MALER.slice(0, annonseAntall).map((a, i) => {
    const r = Math.max(0.6, baseRoas + (rng() - 0.4) * 2 - i * 0.4);
    const tone = roasTone(r);
    return {
      ...a,
      ctr: `${(0.8 + rng() * 4).toFixed(1).replace(".", ",")}%`,
      roas: `${r.toFixed(1).replace(".", ",")}x`,
      tone,
    };
  });

  const malgrupper = MALGRUPPE_NAVN.slice(0, 4).map((navn) => {
    const r = Math.max(2, baseRoas + (rng() - 0.5) * 1.6);
    return {
      navn,
      roas: `${r.toFixed(1).replace(".", ",")}x`,
      andel: rangeInt(rng, 12, 38),
    };
  });

  const aiAnbefalinger = [
    `${valgteAnnonser[0].n} leverer ${valgteAnnonser[0].roas} ROAS — øk dagsbudsjett +50 % for estimert +28k inntekt/uke.`,
    `Frekvens nærmer seg 4 på 2 av annonsene — bytt creative innen 5 dager for å unngå CTR-fall.`,
    `${malgrupper[0].navn} er sterkeste segment (${malgrupper[0].roas}) — vurder å løfte budsjett-andel fra ${malgrupper[0].andel} % til 45 %.`,
  ];

  return {
    kpi: {
      spend: record.spend ?? nokFmt(baseSpend),
      roas: record.roas ?? `${baseRoas.toFixed(1).replace(".", ",")}x`,
      konv: konv.toLocaleString("nb-NO"),
      cpa: cpa.toLocaleString("nb-NO"),
    },
    spendTrend,
    spendSnitt,
    spendDelta,
    aiAnbefaling: pick(rng, aiAnbefalinger),
    info: {
      kanal: record.kanal ?? "Meta + Instagram",
      mal: pick(rng, MAL),
      oppstart: "12. mar 2026",
      slutt: "30. sep 2026",
      dagsbudsjett: nokFmt(rangeInt(rng, 8, 24) * 100),
      totalbudsjett: nokFmt(rangeInt(rng, 180, 480) * 1000),
      eier: eiere.length > 0 ? pick(rng, eiere) : "—",
      annonser: `${rangeInt(rng, 3, 8)} aktive`,
      malgrupper: String(malgrupper.length),
      pacing: rng() > 0.2 ? "På spor" : "Etter skjema",
    },
    annonser: valgteAnnonser,
    malgrupper,
  };
}

// ---------------------------------------------------------------------------
// LAGER
// ---------------------------------------------------------------------------

export type LagerDrawerData = {
  historikk: number[];
  historikkDelta: string;
  fordeling: { lokasjon: string; antall: number; andel: number }[];
  pafyllGrense: number;
  innkjop: { kode: string; antall: number; dato: string; status: "ok" | "warn" | "neutral"; statusLabel: string }[];
  leverandor: { navn: string; ledetid: string; stykkpris: number };
};

const LEVERANDORER = [
  { navn: "Anwar Distribution",   ledetid: "4–6 dager",  stykkpris: 145 },
  { navn: "Nordic Cosmetics AS",  ledetid: "7–10 dager", stykkpris: 168 },
  { navn: "Bergen Pakkeri",       ledetid: "3–5 dager",  stykkpris: 138 },
  { navn: "PolarLab Sweden",      ledetid: "8–12 dager", stykkpris: 152 },
];

export function getLagerDrawerData(record: LagerRecord): LagerDrawerData {
  const rng = seededRng(`lager:${record.sku}`);
  const startBeholdning = Math.max(record.beholdning + 30, Math.round(record.maks * (0.7 + rng() * 0.3)));
  const historikk = declineSeries(rng, 30, startBeholdning, record.beholdning);
  const fallProsent = Math.round(((startBeholdning - record.beholdning) / Math.max(startBeholdning, 1)) * 100);
  const historikkDelta = `-${fallProsent} % på 30 dager`;

  // Lager-fordeling: gi den valgte lokasjonen den eksakte beholdningen,
  // og fordel resten på 2 andre nordiske lager.
  const andreLagre = ["Oslo", "Bergen", "Trondheim"].filter((l) => l !== record.lager);
  const annet1 = rangeInt(rng, 8, Math.max(record.beholdning + 10, 24));
  const annet2 = rangeInt(rng, 6, Math.max(record.beholdning + 8, 18));
  const totalt = record.beholdning + annet1 + annet2;
  // Guard mot 0/0 = NaN når alle tre lager er tomme samtidig (sjeldent,
  // men kan oppstå i fixture-data eller etter full tømming).
  const andel = (n: number) => (totalt > 0 ? Math.round((n / totalt) * 100) : 0);
  const fordeling = [
    { lokasjon: record.lager,   antall: record.beholdning, andel: andel(record.beholdning) },
    { lokasjon: andreLagre[0],  antall: annet1,            andel: andel(annet1) },
    { lokasjon: andreLagre[1],  antall: annet2,            andel: andel(annet2) },
  ];

  const innkjopBaseAntall = Math.max(150, Math.round(record.maks * 0.9));
  const poStart = rangeInt(rng, 2600, 2900);
  const innkjop: LagerDrawerData["innkjop"] = [
    { kode: `PO-${poStart + 4}`, antall: innkjopBaseAntall,                 dato: "venter — ETA 28. apr", status: "warn",    statusLabel: "På vei"  },
    { kode: `PO-${poStart - 1}`, antall: Math.round(innkjopBaseAntall * 0.9), dato: "mottatt 14. apr",     status: "ok",      statusLabel: "Mottatt" },
    { kode: `PO-${poStart - 8}`, antall: Math.round(innkjopBaseAntall * 0.75),dato: "mottatt 02. apr",     status: "neutral", statusLabel: "Lukket"  },
  ];

  return {
    historikk,
    historikkDelta,
    fordeling,
    pafyllGrense: rangeInt(rng, 40, 80),
    innkjop,
    leverandor: pick(rng, LEVERANDORER),
  };
}

// ---------------------------------------------------------------------------
// ANMELDELSE
// ---------------------------------------------------------------------------

export type AnmeldelseDrawerData = {
  kunde: { status: string; ordre: number; snittRating: string };
  ordre: { id: string; produkt: string; dato: string }[];
  tidligere: { rating: number; produkt: string; dato: string }[];
  aiUtkast: string;
};

const PRODUKT_NAVN_POOL = [
  "Self-Tan Mousse Light",
  "Bronze Glow Drops",
  "Tan Mitt Premium",
  "Bronze Glow Body Oil",
  "After-Sun Balm",
  "SPF50 Mineral",
  "Tinted Moisturizer",
  "Spray Tan Original",
];

export function getAnmeldelseDrawerData(record: AnmeldelseRecord): AnmeldelseDrawerData {
  const rng = seededRng(`anmeldelse:${record.id}:${record.navn}`);
  const fornavn = record.navn.split(" ")[0];
  const ordreAntall = rangeInt(rng, 3, 18);
  const status = ordreAntall >= 10 ? "VIP" : ordreAntall >= 5 ? "Klubb Gull" : "Ny";
  const snittRating = (3.6 + rng() * 1.3).toFixed(1).replace(".", ",");

  // Siste ordre — den øverste skal alltid være den anmeldte produktet
  const ordreNummerStart = rangeInt(rng, 2600, 2900);
  const ordre = [
    { id: `RT-${ordreNummerStart}`,     produkt: record.produkt,                 dato: "12. apr 2026" },
    { id: `RT-${ordreNummerStart - 12}`, produkt: pick(rng, PRODUKT_NAVN_POOL),  dato: "02. mar 2026" },
    { id: `RT-${ordreNummerStart - 24}`, produkt: pick(rng, PRODUKT_NAVN_POOL),  dato: "18. feb 2026" },
  ];

  const tidligereAntall = rangeInt(rng, 1, 3);
  const tidligere: AnmeldelseDrawerData["tidligere"] = [];
  for (let i = 0; i < tidligereAntall; i++) {
    tidligere.push({
      rating: rangeInt(rng, 3, 5),
      produkt: pick(rng, PRODUKT_NAVN_POOL),
      dato: `for ${rangeInt(rng, 3, 14)} uker`,
    });
  }

  const aiUtkast = record.ai === "Banneord"
    ? `Hei ${fornavn}! Takk for at du tok deg tid. Vi forstår at opplevelsen ikke ble som forventet og vil gjerne høre mer — vårt team tar kontakt direkte. Mvh Royal Tan`
    : record.ai === "Sjekk"
    ? `Hei ${fornavn}! Takk for tilbakemeldingen — vi setter pris på at du delte opplevelsen din. Vi tar punktene med oss og kommer tilbake hvis vi trenger mer info. Mvh Royal Tan`
    : `Hei ${fornavn}! Tusen takk for tilbakemeldingen — så fint å høre at du er fornøyd. Vi setter stor pris på at du tok deg tid til å dele opplevelsen. Mvh Royal Tan`;

  return {
    kunde: { status, ordre: ordreAntall, snittRating: `${snittRating} ★` },
    ordre,
    tidligere,
    aiUtkast,
  };
}

// ---------------------------------------------------------------------------
// SAK
// ---------------------------------------------------------------------------

export type SakDrawerData = {
  kontakt: { epost: string; telefon: string };
  klubb: string;
  ordreAntall: number;
  clv: string;
  samtale: { fra: "kunde" | "agent"; tid: string; tekst: string }[];
  aiUtkast: string;
  internt: { initialer: string; tid: string; tekst: string };
};

const KLUBB = ["Sølv", "Gull", "Platina"];

function epostFraNavn(navn: string): string {
  const parts = navn.toLowerCase().split(/\s+/);
  const e = parts[0].replace(/[^a-z]/g, "");
  const etter = parts.slice(1).join(".").replace(/[^a-z.]/g, "");
  return etter ? `${e}.${etter}@email.no` : `${e}@email.no`;
}

function genererSporingsNr(rng: () => number): string {
  const tall = rangeInt(rng, 10000, 99999);
  return `RT-${tall}`;
}

function aiUtkastForSak(record: SakRecord, rng: () => number): string {
  const fornavn = record.navn.split(" ")[0];
  switch (record.tag) {
    case "Frakt":
      return `Hei ${fornavn}! Sporings-link ble dessverre ikke sendt automatisk. Pakken din (${record.id}) er nå hos Posten — link: postnord.no/spor/${genererSporingsNr(rng)}. Den leveres tirsdag 28. apr. Beklager bryderiet! Mvh Royal Tan`;
    case "Ordre":
      return `Hei ${fornavn}! Vi har sett på ordren din (${record.id}) og kan bekrefte at endringen er registrert. Den nye leveringen sendes innen 24 t. Si fra om du trenger noe mer! Mvh Royal Tan`;
    case "Refusjon":
      return `Hei ${fornavn}! Beklager forsinkelsen — refusjonen din ble manuelt frigitt nå og skal være på kontoen innen 1–2 virkedager. Vi har lagt på 100 kr i kompensasjon som vil komme på neste ordre. Mvh Royal Tan`;
    case "Abonnement":
      return `Hei ${fornavn}! Abonnementet ditt er nå pauset frem til du selv velger å gjenåpne det fra "Min konto". Ingen flere leveranser belastes. Si fra om vi kan hjelpe med noe annet! Mvh Royal Tan`;
    case "Produkt":
      return `Hei ${fornavn}! Godt spørsmål — produktet er trygt å bruke som beskrevet, og du finner full bruksanvisning på produktsiden. Vi har sendt deg en lenke på e-post med ekstra tips. Mvh Royal Tan`;
    case "Gavekort":
      return `Hei ${fornavn}! Gavekortet ditt er fortsatt gyldig og har full saldo. Det ble sjekket nå og kan brukes ved neste kjøp på royaltan.no. Mvh Royal Tan`;
    default:
      return `Hei ${fornavn}! Takk for at du tok kontakt — vi har sett på saken din (${record.id}) og kommer tilbake med en oppdatering innen kort tid. Mvh Royal Tan`;
  }
}

function meldingsTrad(record: SakRecord): { fra: "kunde" | "agent"; tid: string; tekst: string }[] {
  const fornavn = record.navn.split(" ")[0];
  const agentSvar: Record<string, string> = {
    Frakt:      `Hei ${fornavn}! Beklager forsinkelsen. Jeg sjekker bestillingen din nå og kommer tilbake innen 30 min.`,
    Ordre:      `Hei ${fornavn}! Jeg ser ordren din nå — gi meg 15 min så får du svar.`,
    Refusjon:   `Hei ${fornavn}! Beklager bryderiet — jeg løfter dette med regnskap nå.`,
    Abonnement: `Hei ${fornavn}! Klart, jeg setter abonnementet ditt på pause med en gang.`,
    Produkt:    `Hei ${fornavn}! Godt spørsmål — jeg sjekker med produkt-teamet.`,
    Gavekort:   `Hei ${fornavn}! Jeg verifiserer gavekortet ditt umiddelbart.`,
  };
  const kundeOppfolging: Record<string, string> = {
    Frakt:      "Tusen takk! Trengte den til helgen så håper det går.",
    Ordre:      "Topp, takker så mye!",
    Refusjon:   "Setter pris på det — det haster litt for meg.",
    Abonnement: "Perfekt — kanskje jeg åpner igjen til høsten.",
    Produkt:    "Tusen takk, da prøver jeg det.",
    Gavekort:   "Supert — jeg bruker det med en gang.",
  };

  return [
    { fra: "kunde", tid: "12:14", tekst: record.preview },
    { fra: "agent", tid: "12:42", tekst: agentSvar[record.tag] ?? `Hei ${fornavn}! Jeg ser nå på saken din.` },
    { fra: "kunde", tid: "16:22", tekst: kundeOppfolging[record.tag] ?? "Tusen takk!" },
  ];
}

function intertNotatForSak(record: SakRecord, rng: () => number): { initialer: string; tid: string; tekst: string } {
  const notater: Record<string, string> = {
    Frakt:      "Sjekket sporing — pakken ligger på terminal i Oslo, sendt videre i dag.",
    Ordre:      "Bekreftet endring med lager — ny pakke sendes i kveld.",
    Refusjon:   "Refusjon manuelt frigitt i Stripe — bekreftelse sendt på e-post.",
    Abonnement: "Pauset abonnement i Recharge — neste billing skippet.",
    Produkt:    "Sjekket med produkt-team — ingen kjent batch-issue.",
    Gavekort:   "Verifiserte gavekort i kassen — saldo ok.",
  };
  return {
    initialer: record.tildelt,
    tid: `for ${rangeInt(rng, 1, 3)} t`,
    tekst: notater[record.tag] ?? "Tar kontakt med kunden i dag.",
  };
}

export function getSakDrawerData(record: SakRecord): SakDrawerData {
  const rng = seededRng(`sak:${record.id}`);
  const ordreAntall = rangeInt(rng, 4, 22);
  const klubb = ordreAntall >= 12 ? "Platina" : ordreAntall >= 6 ? "Gull" : "Sølv";
  const clv = nokFmt(rangeInt(rng, 4, 18) * 1000 + rangeInt(rng, 0, 999));

  return {
    kontakt: {
      epost: epostFraNavn(record.navn),
      telefon: `+47 ${rangeInt(rng, 900, 999)} ${rangeInt(rng, 10, 99)} ${rangeInt(rng, 100, 999)}`,
    },
    klubb,
    ordreAntall,
    clv,
    samtale: meldingsTrad(record),
    aiUtkast: aiUtkastForSak(record, rng),
    internt: intertNotatForSak(record, rng),
  };
}
