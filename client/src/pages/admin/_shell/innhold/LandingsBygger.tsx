import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useMutation, useQueries, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, NerveShell, StatusPill, innholdNav, useNerveNavSelect } from "../shared/_shell";
import { useCampaignPages, useBlockDefinitions, formatRelative, type CampaignPage, type BlockDefinitionRow } from "@/hooks/useAdminApi";
import { useAdminMe } from "@/hooks/useAdminMe";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import type { CampaignPageSection, CampaignPageSeoMeta } from "@shared/schema";

import { useTranslation } from "react-i18next";
// Task #1520 — Segment-rapport. Hentes fra
// `GET /api/campaign-pages/:id/segment-report` og viser views/konv. pr
// segment + hvilke seksjoner som har segment-varianter konfigurert.
type SegmentReport = {
  pageId: string;
  slug: string;
  title: string;
  // Task #1544 — `directConversions` (matchet på utmContent eller
  // `/lp/<slug>` på checkouten) og `indirectConversions` (matchet via
  // `touchpoints`-fallback når kunden gikk innom produkt-siden først).
  // Summen = `conversions`.
  totals: { views: number; conversions: number; directConversions: number; indirectConversions: number };
  // Task #1585 — `direct` / `indirect` pr segment speiler totalsplitten i
  // `totals.directConversions` / `indirectConversions`. Sum pr segment =
  // `conversions`. Brukes til å vise hvor mye av segmentets CVR som kommer
  // fra ren landings-side-trafikk vs "lekkasje-stien" (LP → produkt → kjøp).
  perSegment: Record<
    "anonymous" | "returning" | "subscriber",
    { views: number; conversions: number; cvr: number | null; direct?: number; indirect?: number }
  >;
  sections: Array<{ id: string; type: string; order: number; hasReturning: boolean; hasSubscriber: boolean }>;
  sectionsConfigured: { returning: number; subscriber: number };
  sectionCount: number;
  // Task #1535 — Daglig views-tidsserie pr segment siste 30 dager.
  // Task #1540 — `bySegmentConversions` er parallell tidsserie for
  // konverteringer pr segment, slik at vi kan tegne CVR-trend (ikke
  // bare visnings-trend) og fange varianter som slutter å konvertere
  // selv om trafikken holder seg.
  trend: {
    days: string[];
    bySegment: Record<"anonymous" | "returning" | "subscriber", number[]>;
    bySegmentConversions?: Record<"anonymous" | "returning" | "subscriber", number[]>;
  };
};
const SEGMENT_REPORT_LABELS: Array<{ key: "anonymous" | "returning" | "subscriber"; label: string }> = [
  { key: "anonymous",  label: "Anonyme" },
  { key: "returning",  label: "Returnerende" },
  { key: "subscriber", label: "Abonnenter" },
];

// Task #1545 — Statistisk signifikans for CVR pr segment.
// Vi bruker to-proporsjons z-test (chi-square ekvivalent) mot
// Anonym-segmentet som baseline, og Wilson-score-intervall (95 %) for å
// vise konfidens-bånd i tooltip. Min-N (antall visninger som kreves før
// vi uttaler oss om signifikans) er justerbar pr front via
// `system_settings.landing_page_significance` (Task #1547). Konstanten
// under er kun en sikker fallback hvis konfig-endepunktet ikke svarer
// (f.eks. ved første render før hooken har data) og speiler default-
// verdien på serveren.
const MIN_VIEWS_FOR_SIGNIFICANCE_FALLBACK = 100;
const MIN_VIEWS_FOR_SIGNIFICANCE_LIMIT_LO = 10;
const MIN_VIEWS_FOR_SIGNIFICANCE_LIMIT_HI = 100_000;

type LandingPageSignificanceConfig = {
  globalMinViews: number;
  perFront: Record<string, number>;
  resolved: number;
  sessionFrontId: string | null;
  updatedAt?: string;
  updatedBy?: string | null;
};

// Standard normalfordeling CDF (approksimasjon, Abramowitz & Stegun 7.1.26).
function normalCdf(z: number): number {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

// Wilson-score-intervall (95 %) for én proporsjon. Robust ved små N
// og når p≈0/1, der normal-tilnærming feiler.
function wilsonInterval(successes: number, trials: number, z = 1.96): { lo: number; hi: number } {
  if (trials <= 0) return { lo: 0, hi: 0 };
  const phat = successes / trials;
  const denom = 1 + (z * z) / trials;
  const center = phat + (z * z) / (2 * trials);
  const margin = z * Math.sqrt((phat * (1 - phat) + (z * z) / (4 * trials)) / trials);
  return { lo: Math.max(0, (center - margin) / denom), hi: Math.min(1, (center + margin) / denom) };
}

// To-proporsjons z-test med pooled varians. Returnerer to-sidig p-verdi.
function twoProportionPValue(s1: number, n1: number, s2: number, n2: number): number | null {
  if (n1 <= 0 || n2 <= 0) return null;
  const p1 = s1 / n1;
  const p2 = s2 / n2;
  const pPool = (s1 + s2) / (n1 + n2);
  const se = Math.sqrt(pPool * (1 - pPool) * (1 / n1 + 1 / n2));
  if (se === 0) return null;
  const z = (p1 - p2) / se;
  return 2 * (1 - normalCdf(Math.abs(z)));
}

type SignificanceBadge =
  | { kind: "baseline"; ciLo: number; ciHi: number }
  | { kind: "low-data"; reason: "self" | "baseline" | "both"; ciLo: number; ciHi: number }
  | { kind: "sig"; direction: "up" | "down"; pValue: number; deltaPp: number; ciLo: number; ciHi: number }
  | { kind: "ns"; pValue: number; deltaPp: number; ciLo: number; ciHi: number };

function computeSignificance(
  segViews: number,
  segConv: number,
  baselineViews: number,
  baselineConv: number,
  isBaseline: boolean,
  minN: number,
): SignificanceBadge {
  const ci = wilsonInterval(segConv, segViews);
  if (isBaseline) {
    return { kind: "baseline", ciLo: ci.lo, ciHi: ci.hi };
  }
  const selfLow = segViews < minN;
  const baseLow = baselineViews < minN;
  if (selfLow || baseLow) {
    return {
      kind: "low-data",
      reason: selfLow && baseLow ? "both" : selfLow ? "self" : "baseline",
      ciLo: ci.lo,
      ciHi: ci.hi,
    };
  }
  const p = twoProportionPValue(segConv, segViews, baselineConv, baselineViews);
  const segCvr = segConv / segViews;
  const baseCvr = baselineConv / baselineViews;
  const deltaPp = (segCvr - baseCvr) * 100;
  if (p == null) return { kind: "ns", pValue: 1, deltaPp, ciLo: ci.lo, ciHi: ci.hi };
  if (p < 0.05) {
    return {
      kind: "sig",
      direction: deltaPp >= 0 ? "up" : "down",
      pValue: p,
      deltaPp,
      ciLo: ci.lo,
      ciHi: ci.hi,
    };
  }
  return { kind: "ns", pValue: p, deltaPp, ciLo: ci.lo, ciHi: ci.hi };
}

// Task #1545 / #1548 — Felles badge-renderer for "sig +/-/ns/for lite data".
// Brukes både i den kompakte CVR-tabellen i utkast-listen og i
// `SegmentReportCard`-tabellen så signalene er konsistente begge steder.
function renderSignificanceBadge(args: {
  sig: SignificanceBadge;
  views: number;
  conversions: number;
  cvr: number;
  baselineViews: number;
  segmentLabel?: string;
  baselineLabel?: string;
  minViews: number;
  testId: string;
}): { badge: React.ReactNode; title: string } {
  const { sig, views, conversions, cvr, baselineViews, minViews, testId } = args;
  const baselineLabel = args.baselineLabel ?? "Anonym";
  const ciText = `95 % KI: ${formatPercent1(sig.ciLo)} – ${formatPercent1(sig.ciHi)}`;
  let title = `${formatPercent1(cvr)} (${conversions.toLocaleString("nb-NO")} av ${views.toLocaleString("nb-NO")} visn.) · ${ciText}`;
  let badge: React.ReactNode = null;
  if (sig.kind === "low-data") {
    const reasonText = sig.reason === "self"
      ? `Trenger ≥ ${minViews} visn. i dette segmentet (har ${views.toLocaleString("nb-NO")}).`
      : sig.reason === "baseline"
        ? `${baselineLabel} (baseline) har for få visninger (trenger ≥ ${minViews}).`
        : `Både segmentet og baseline har for få visninger (trenger ≥ ${minViews}).`;
    title = `${title}\nFor lite data til signifikans-test. ${reasonText}`;
    badge = (
      <span
        className="inline-block px-1 py-px rounded text-[8px] font-mono uppercase tracking-wider bg-slate-100 text-slate-500 border border-slate-200"
        data-testid={testId}
        data-sig-kind="low-data"
      >
        for lite data
      </span>
    );
  } else if (sig.kind === "sig") {
    const sign = sig.direction === "up" ? "+" : "−";
    const pretty = `${sign}${Math.abs(sig.deltaPp).toFixed(1).replace(".", ",")} pp`;
    title = `${title}\nForskjell mot ${baselineLabel}: ${pretty} · ${formatPValue(sig.pValue)} (signifikant, p < 0,05).`;
    badge = (
      <span
        className={`inline-block px-1 py-px rounded text-[8px] font-mono uppercase tracking-wider border ${
          sig.direction === "up"
            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
            : "bg-rose-50 text-rose-700 border-rose-200"
        }`}
        data-testid={testId}
        data-sig-kind={sig.direction === "up" ? "sig-up" : "sig-down"}
      >
        sig {sign}
      </span>
    );
  } else if (sig.kind === "ns") {
    const sign = sig.deltaPp >= 0 ? "+" : "−";
    const pretty = `${sign}${Math.abs(sig.deltaPp).toFixed(1).replace(".", ",")} pp`;
    title = `${title}\nForskjell mot ${baselineLabel}: ${pretty} · ${formatPValue(sig.pValue)} (ikke signifikant).`;
    badge = (
      <span
        className="inline-block px-1 py-px rounded text-[8px] font-mono uppercase tracking-wider bg-slate-50 text-slate-500 border border-slate-200"
        data-testid={testId}
        data-sig-kind="ns"
      >
        ns
      </span>
    );
  } else {
    title = `${title}\nBaseline-segment (${baselineLabel}).`;
  }
  return { badge, title };
}

function formatPValue(p: number): string {
  if (p < 0.001) return "p < 0,001";
  if (p < 0.01) return `p = ${p.toFixed(3).replace(".", ",")}`;
  return `p = ${p.toFixed(2).replace(".", ",")}`;
}

function formatPercent1(v: number): string {
  return `${(v * 100).toFixed(1).replace(".", ",")} %`;
}

const accent = ACCENTS.violet;

type CampaignPageDetail = CampaignPage & { sections?: CampaignPageSection[] };

function StateNote({ children, testId }: { children: React.ReactNode; testId: string }) {
  return (
    <div className="text-[12px] text-slate-500 px-3 py-2 bg-slate-50 border border-slate-100 rounded" data-testid={testId}>{children}</div>
  );
}

function statusInfo(s: string): { label: string; tone: "ok" | "warn" | "crit" | "neutral" | "info" } {
  switch (s) {
    case "published": return { label: "Live", tone: "ok" };
    case "review": return { label: "Review", tone: "info" };
    case "approved": return { label: "Godkjent", tone: "ok" };
    case "scheduled": return { label: "Planlagt", tone: "info" };
    case "archived": return { label: "Arkivert", tone: "crit" };
    case "draft":
    default: return { label: "Utkast", tone: "neutral" };
  }
}


// Task #482 — Blokk-bibliotek leses fra DB (block_definitions),
// ikke som en hardkodet konstant. Definisjoner administreres i
// «Innhold → Blokk-bibliotek»-siden.

type BlockKind = "hero" | "text" | "product" | "usp" | "cta";

// Task #765 / #1121 / #1119 / #1193 / #1510 — Per-segment editor for alle
// redigerbare blokker. Tre faner (Standard / Returnerende / Abonnent).
// Datamodellen (`CampaignPageSection.contentBySegment`) støtter dette for
// alle blokk-typer, og sidekanvaset rendres nå direkte fra valgt sides
// `sections[]` (#1510) slik at brukeren ser det de redigerer.
type SegmentKey = "anonymous" | "returning" | "subscriber";

const SEGMENT_TABS: Array<{ key: SegmentKey; label: string; helper: string }> = [
  { key: "anonymous",  label: "Standard",      helper: "Vises til alle nye / utlogga besøkende. Påkrevd." },
  { key: "returning",  label: "Returnerende",  helper: "Vises til kunder som har handlet før. Faller tilbake til Standard hvis tom." },
  { key: "subscriber", label: "Abonnent",      helper: "Vises til aktive abonnenter. Faller tilbake til Standard hvis tom." },
];

type FieldType = "text" | "textarea" | "color";
type FieldDef = { key: string; label: string; type?: FieldType; mono?: boolean; placeholder?: string };

const FIELDS_BY_KIND: Record<BlockKind, FieldDef[]> = {
  hero: [
    { key: "title",    label: "Tittel" },
    { key: "subtitle", label: "Undertittel" },
    { key: "image",    label: "Bilde-URL", mono: true },
    { key: "ctaLabel", label: "CTA-tekst" },
    { key: "ctaHref",  label: "CTA-link", mono: true },
    { key: "bg",       label: "Bakgrunns-farge", type: "color", mono: true, placeholder: "#F5E6C8" },
  ],
  text: [
    { key: "heading", label: "Overskrift" },
    { key: "body",    label: "Brødtekst", type: "textarea" },
  ],
  product: [
    { key: "heading",  label: "Produkt-tittel" },
    { key: "body",     label: "Beskrivelse", type: "textarea" },
    { key: "image",    label: "Bilde-URL", mono: true },
    { key: "ctaLabel", label: "CTA-tekst" },
  ],
  usp: [
    { key: "heading", label: "Overskrift" },
    { key: "item1",   label: "USP 1" },
    { key: "item2",   label: "USP 2" },
    { key: "item3",   label: "USP 3" },
  ],
  cta: [
    { key: "heading",  label: "Overskrift" },
    { key: "ctaLabel", label: "CTA-tekst" },
    { key: "ctaHref",  label: "CTA-link", mono: true },
    { key: "bg",       label: "Bakgrunns-farge", type: "color", mono: true, placeholder: "#1F2937" },
  ],
};

const KIND_DEFAULTS: Record<BlockKind, Record<string, string>> = {
  hero: {
    title: "Ny hero-tittel",
    subtitle: "Beskriv tilbudet kort.",
    image: "",
    ctaLabel: "Bestill nå",
    ctaHref: "/bestill",
    bg: "#F5E6C8",
  },
  text: {
    heading: "Ny tekst-blokk",
    body: "Skriv inn brødtekst her.",
  },
  product: {
    heading: "Produkt-tittel",
    body: "Kort beskrivelse av produktet.",
    image: "",
    ctaLabel: "Se produktet",
  },
  usp: {
    heading: "Hvorfor Ditt Produkt?",
    item1: "USP 1",
    item2: "USP 2",
    item3: "USP 3",
  },
  cta: {
    heading: "Klar for å starte?",
    ctaLabel: "Kom i gang",
    ctaHref: "/bestill",
    bg: "#1F2937",
  },
};

const KNOWN_KINDS = Object.keys(FIELDS_BY_KIND) as BlockKind[];

function isKnownKind(t: string): t is BlockKind {
  return (KNOWN_KINDS as string[]).includes(t);
}

function emptyValuesFor(kind: BlockKind): Record<string, string> {
  return Object.fromEntries(FIELDS_BY_KIND[kind].map((f) => [f.key, ""]));
}

function isVariantEmpty(v: Record<string, string> | undefined): boolean {
  if (!v) return true;
  return Object.values(v).every((x) => !x || !x.trim());
}

function readVariantFromUnknown(
  source: Record<string, unknown> | null | undefined,
  fields: FieldDef[],
): Record<string, string> {
  if (!source || typeof source !== "object") return {};
  const out: Record<string, string> = {};
  for (const f of fields) {
    const v = (source as Record<string, unknown>)[f.key];
    if (typeof v === "string" && v.length > 0) out[f.key] = v;
  }
  return out;
}

type SectionPreview = { icon: string; label: string; preview: string; isFallback: boolean };

function previewForSection(
  section: CampaignPageSection,
  segment: SegmentKey,
  libByKind: Map<string, BlockDefinitionRow>,
): SectionPreview {
  const def = libByKind.get(section.type);
  const icon = def?.icon ?? "▤";
  const label = def?.label ?? section.type;
  if (!isKnownKind(section.type)) {
    return { icon, label, preview: "(ukjent blokk-type)", isFallback: false };
  }
  const fields = FIELDS_BY_KIND[section.type];
  const baseVals = readVariantFromUnknown(section.content as Record<string, unknown> | null, fields);
  const overlayRaw = segment !== "anonymous" ? (section.contentBySegment?.[segment] ?? null) : null;
  const overlayVals = readVariantFromUnknown(overlayRaw as Record<string, unknown> | null, fields);
  const isFallback = segment !== "anonymous" && isVariantEmpty(overlayVals);
  const merged = { ...baseVals, ...overlayVals };
  const cand = fields.find((f) => merged[f.key]);
  const preview = cand ? merged[cand.key] : "(tom blokk)";
  return { icon, label, preview, isFallback };
}

function newSectionId(): string {
  return `sec-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

function SegmentTabs({
  active,
  onChange,
  testIdPrefix,
}: {
  active: SegmentKey;
  onChange: (k: SegmentKey) => void;
  testIdPrefix: string;
}) {
  return (
    <div className="flex gap-1 mb-2 border border-slate-200 rounded p-0.5 bg-slate-50" role="tablist" data-testid={`tabs-${testIdPrefix}`}>
      {SEGMENT_TABS.map((t) => {
        const isActive = active === t.key;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(t.key)}
            className={`flex-1 text-[11px] font-medium rounded px-2 py-1 transition ${
              isActive ? "bg-white text-violet-700 shadow-sm" : "text-slate-600 hover:text-slate-800"
            }`}
            data-testid={`tab-${testIdPrefix}-${t.key}`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export default function LandingsBygger() {
  const { t } = useTranslation();
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const pagesQ = useCampaignPages();
  const adminMe = useAdminMe();
  // Task #1547 — Kun superadmin (frontId === null) skal kunne endre
  // signifikans-terskelen — partner-admins skal slippe å skru på
  // plattform-globaler.
  const isSuperadmin = adminMe.user?.frontId === null;
  const blocksQ = useBlockDefinitions({ activeOnly: true });
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const bibliotek = useMemo(() => blocksQ.data ?? [], [blocksQ.data]);
  const libByKind = useMemo(() => {
    const m = new Map<string, BlockDefinitionRow>();
    for (const b of bibliotek) m.set(b.kind, b);
    return m;
  }, [bibliotek]);
  const all = useMemo(() => pagesQ.data ?? [], [pagesQ.data]);

  // Task #2090 — Deep-link fra Sider-listen: `?pageId=` forhåndsvelger
  // siden i editoren og scroller kanvas-kortet inn i view, mens
  // `?mode=new` / `?mode=import` åpner et faktisk opprett-/import-flow.
  const [routeLocation, setRouteLocation] = useLocation();
  const initialSearch = useMemo(() => {
    if (typeof window === "undefined") return new URLSearchParams();
    return new URLSearchParams(window.location.search);
  }, [routeLocation]);
  const requestedPageId = initialSearch.get("pageId");
  const requestedMode = initialSearch.get("mode");
  const [createMode, setCreateMode] = useState<"new" | "import" | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const handledRequestedPageRef = useRef<string | null>(null);

  function clearLpQuery(keepPageId?: string) {
    const next = new URLSearchParams();
    if (keepPageId) next.set("pageId", keepPageId);
    const qs = next.toString();
    setRouteLocation(`/admin/innhold/lp${qs ? `?${qs}` : ""}`, { replace: true });
  }

  // Åpne modal når URL-en sier mode=new/import. Oppryddingen av query-
  // paramen gjøres ved lukking, slik at refresh holder modalen åpen.
  useEffect(() => {
    if (requestedMode === "new") setCreateMode("new");
    else if (requestedMode === "import") setCreateMode("import");
  }, [requestedMode]);

  const createPageMutation = useMutation<CampaignPage, Error, Partial<CampaignPage> & { title: string; slug: string }>({
    mutationFn: (body) =>
      apiRequest<CampaignPage>("/api/campaign-pages", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: (page) => {
      queryClient.invalidateQueries({ queryKey: ["/api/campaign-pages"] });
      toast({ title: createMode === "import" ? "Side importert" : "Side opprettet", description: page.title });
      setPageId(page.id);
      setCreateMode(null);
      clearLpQuery(page.id);
      requestAnimationFrame(() => {
        canvasRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    },
    onError: (err) => {
      toast({
        title: createMode === "import" ? "Kunne ikke importere siden" : "Kunne ikke opprette siden",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  function handleCloseCreateModal() {
    setCreateMode(null);
    clearLpQuery(pageId || undefined);
  }

  // Task #1542 — CVR pr segment direkte i landings-side-listen.
  // Vi henter segment-rapport for de 30 sist endrede sidene (kapper for å
  // unngå N+1 mot mange arkiverte sider) og lar admin sortere på "best
  // CVR for X" eller "sist endret". Topp 12 etter valgt sortering ender
  // opp i "Pågående utkast"-tabellen og i Segment-rapport-kortet (som
  // gjenbruker samme rapportdata, ingen dobbel-fetch).
  const REPORT_CANDIDATE_LIMIT = 30;
  const DRAFTS_LIMIT = 12;
  type DraftSort = "updated" | "cvr-anonymous" | "cvr-returning" | "cvr-subscriber";
  const [draftSort, setDraftSort] = useState<DraftSort>("updated");
  // Task #1549 — Velg omfang for CSV-eksport (alle / live / utkast /
  // arkivert) før nedlasting. Mappes til ?status= på endepunktet.
  type CsvScope = "all" | "published" | "draft" | "archived";
  const [csvScope, setCsvScope] = useState<CsvScope>("all");
  const csvHref = useMemo(() => {
    const params = new URLSearchParams();
    if (csvScope !== "all") params.set("status", csvScope);
    const qs = params.toString();
    return `/api/campaign-pages/segment-report.csv${qs ? `?${qs}` : ""}`;
  }, [csvScope]);

  // Task #1547 — Hent justerbar terskel for "for lite data". Brukes både
  // i CVR-cellen i Pågående utkast-tabellen og i superadmin-feltet i
  // samme card der admin kan endre verdien.
  const significanceQ = useQuery<LandingPageSignificanceConfig>({
    queryKey: ["admin", "landing-page-significance"] as const,
    queryFn: () => apiRequest<LandingPageSignificanceConfig>("/api/admin/landing-page-significance"),
    staleTime: 60_000,
  });
  const minViewsForSignificance =
    significanceQ.data?.resolved ?? MIN_VIEWS_FOR_SIGNIFICANCE_FALLBACK;
  const updateSignificance = useMutation<
    LandingPageSignificanceConfig,
    Error,
    { globalMinViews?: number; setFront?: { frontId: string; minViews: number }; clearFrontId?: string }
  >({
    mutationFn: (body) =>
      apiRequest<LandingPageSignificanceConfig>("/api/admin/landing-page-significance", {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    onSuccess: (next) => {
      queryClient.setQueryData(["admin", "landing-page-significance"], next);
      // Segment-rapportene returnerer også `minViewsForSignificance`; tving
      // refetch så tooltip-tekstene viser den nye verdien.
      queryClient.invalidateQueries({ queryKey: ["admin", "campaign-page-segment-report"] });
      toast({ title: "Signifikans-terskel oppdatert" });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke oppdatere terskel",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  const reportCandidates = useMemo(() => {
    return [...all]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, REPORT_CANDIDATE_LIMIT);
  }, [all]);

  const segmentReportQueries = useQueries({
    queries: reportCandidates.map((p) => ({
      queryKey: ["admin", "campaign-page-segment-report", p.id] as const,
      queryFn: () => apiRequest<SegmentReport>(`/api/campaign-pages/${p.id}/segment-report`),
      staleTime: 30_000,
    })),
  });
  const segmentReportsById = useMemo(() => {
    const m = new Map<string, SegmentReport>();
    reportCandidates.forEach((p, i) => {
      const r = segmentReportQueries[i]?.data;
      if (r) m.set(p.id, r);
    });
    return m;
  }, [reportCandidates, segmentReportQueries]);
  const segmentReportsLoading = segmentReportQueries.some((r) => r.isLoading);
  const segmentReportsError = segmentReportQueries.some((r) => r.isError);

  const drafts = useMemo(() => {
    if (draftSort === "updated") {
      return reportCandidates.slice(0, DRAFTS_LIMIT);
    }
    const segKey = draftSort === "cvr-anonymous"
      ? "anonymous"
      : draftSort === "cvr-returning"
        ? "returning"
        : "subscriber";
    return [...reportCandidates]
      .sort((a, b) => {
        const ra = segmentReportsById.get(a.id)?.perSegment[segKey].cvr;
        const rb = segmentReportsById.get(b.id)?.perSegment[segKey].cvr;
        // null CVR (ingen visn.) sorteres sist; ellers desc CVR.
        const av = ra == null ? -1 : ra;
        const bv = rb == null ? -1 : rb;
        if (av === bv) {
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        }
        return bv - av;
      })
      .slice(0, DRAFTS_LIMIT);
  }, [reportCandidates, draftSort, segmentReportsById]);
  const draftsCount = useMemo(() => all.filter((p) => p.status !== "published" && p.status !== "archived").length, [all]);
  const liveCount = useMemo(() => all.filter((p) => p.status === "published").length, [all]);
  const abPagesCount = useMemo(() => all.filter((p) => p.abVariantOf !== null).length, [all]);

  // Task #1510 — Sidekanvas-state lever på bygger-nivå slik at både
  // selve kanvaset og innstillings-kortet jobber mot samme valgt side
  // og samme valgt seksjon.
  // Task #2107 — Når GenerateContentModal lager ny landingsside, navigerer
  // den hit med ?id=<nyId> slik at redaktøren lander rett på utkastet.
  // Vi leser id-en deterministisk i useState-initializeren (før fallback-
  // effekten under får en sjanse til å velge første side i lista), så
  // valget overlever selv når React Query allerede har cachet `all`-lista.
  const [pageId, setPageId] = useState<string>(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("id") ?? "";
  });
  const [selectedSectionId, setSelectedSectionId] = useState<string>("");
  const [previewSegment, setPreviewSegment] = useState<SegmentKey>("anonymous");
  const [showAddPicker, setShowAddPicker] = useState(false);

  useEffect(() => {
    if (all.length === 0) return;
    // Task #2090 — Honorer ?pageId fra Sider-listen og scroll kanvas
    // inn i view første gang vi treffer en match.
    if (requestedPageId && all.some((p) => p.id === requestedPageId)) {
      if (handledRequestedPageRef.current !== requestedPageId) {
        setPageId(requestedPageId);
        handledRequestedPageRef.current = requestedPageId;
        requestAnimationFrame(() => {
          canvasRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        });
      }
      return;
    }
    if (pageId) return;
    setPageId(all[0].id);
  }, [pageId, all, requestedPageId]);

  const pageQueryKey = useMemo(() => ["admin", "campaign-page", pageId] as const, [pageId]);
  const pageQ = useQuery<CampaignPageDetail>({
    queryKey: pageQueryKey,
    queryFn: () => apiRequest<CampaignPageDetail>(`/api/campaign-pages/${pageId}`),
    enabled: pageId.length > 0,
  });

  const sections = useMemo<CampaignPageSection[]>(
    () => (pageQ.data?.sections ?? []) as CampaignPageSection[],
    [pageQ.data],
  );

  useEffect(() => {
    if (sections.length === 0) {
      if (selectedSectionId) setSelectedSectionId("");
      return;
    }
    if (!sections.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId(sections[0].id);
    }
  }, [sections, selectedSectionId]);

  const selectedSection = sections.find((s) => s.id === selectedSectionId) ?? null;

  // Felles mutasjon for legg-til/slett/flytt — vi skriver hele
  // sections-arrayet og ruller tilbake optimistic-cachen ved feil.
  const updateSections = useMutation<CampaignPageDetail, Error, CampaignPageSection[]>({
    mutationFn: async (next: CampaignPageSection[]) => {
      if (!pageId) throw new Error("Ingen side valgt");
      const previous = queryClient.getQueryData<CampaignPageDetail>(pageQueryKey);
      if (previous) queryClient.setQueryData<CampaignPageDetail>(pageQueryKey, { ...previous, sections: next });
      try {
        return await apiRequest<CampaignPageDetail>(`/api/campaign-pages/${pageId}`, {
          method: "PUT",
          body: JSON.stringify({ sections: next }),
        });
      } catch (err) {
        if (previous) queryClient.setQueryData(pageQueryKey, previous);
        throw err;
      }
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<CampaignPageDetail>(pageQueryKey, updated);
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke oppdatere sidekanvaset",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  function reorder(next: CampaignPageSection[]): CampaignPageSection[] {
    return next.map((s, i) => ({ ...s, order: i }));
  }

  function handleAdd(kind: BlockKind) {
    if (!pageQ.isSuccess) return;
    const id = newSectionId();
    const next: CampaignPageSection[] = reorder([
      ...sections,
      { id, type: kind, order: sections.length, content: { ...KIND_DEFAULTS[kind] } },
    ]);
    setSelectedSectionId(id);
    setShowAddPicker(false);
    updateSections.mutate(next);
  }

  function handleDelete(idx: number) {
    if (!pageQ.isSuccess) return;
    updateSections.mutate(reorder(sections.filter((_, i) => i !== idx)));
  }

  function handleMove(idx: number, dir: -1 | 1) {
    if (!pageQ.isSuccess) return;
    const j = idx + dir;
    if (j < 0 || j >= sections.length) return;
    const swapped = [...sections];
    [swapped[idx], swapped[j]] = [swapped[j], swapped[idx]];
    updateSections.mutate(reorder(swapped));
  }

  const activePage = pageQ.data;
  const canvasTitle = activePage ? `Sidekanvas — ${activePage.title}` : "Sidekanvas";
  const canvasSubtitle = pageQ.isSuccess
    ? sections.length > 0
      ? t("landingsBygger.blokkerKlikkRedigere", { sectionslength: sections.length })
      : "Ingen blokker ennå"
    : "Velg en landingsside";

  return (
    <NerveShell
      activeHub="innhold"
      brand="Ditt Produkt"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Landingsside-bygger"]}
      pageTitle="Landingsside-bygger"
      pageSubtitle={"Dra-og-slipp-bygger for kampanje-sider — med AI-utfylling og A/B-tester"}
      nav={innholdNav("lp")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-preview-lp">{"◎ Forhåndsvis"}</button>
          <button className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5`} data-testid="btn-publish-lp">→ Publiser</button>
        </>
      }
    >
      <div>
        <div className="text-[22px] font-semibold text-slate-900" data-testid="text-lp-heading">Landingsside-bygger</div>
        <div className="text-sm text-slate-500 mt-0.5" data-testid="text-lp-sub">
          {pagesQ.isSuccess
            ? `${all.length} sider totalt · ${liveCount} live · ${draftsCount} under arbeid${abPagesCount ? ` · ${abPagesCount} A/B-varianter` : ""}.`
            : "Henter landingssider…"}
        </div>
      </div>

      <div className="grid grid-cols-5 gap-3">
        {[
          { slug: "blank",       label: "Start fra blank",    bg: "bg-white border-2 border-dashed border-violet-300",          icon: "⊕", text: "Tom side",              textColor: "text-violet-600" },
          { slug: "produkt",     label: "Produkt-lansering",  bg: "bg-gradient-to-br from-amber-200 to-orange-400",             icon: "★", text: "Self-Tan Mousse Light", textColor: "text-white" },
          { slug: "sesong",      label: "Sesong-kampanje",    bg: "bg-gradient-to-br from-cyan-300 to-blue-500",                icon: "◎", text: "Sommer 2026",           textColor: "text-white" },
          { slug: "webinar",     label: "Webinar-påmelding",  bg: "bg-gradient-to-br from-emerald-300 to-emerald-600",          icon: "▤", text: "Live event",            textColor: "text-white" },
          { slug: "blackfriday", label: "Black Friday",       bg: "bg-gradient-to-br from-slate-800 to-slate-950",              icon: "%", text: "BF Edition",            textColor: "text-amber-300" },
        ].map((m) => (
          <button
            key={m.slug}
            className="rounded-lg overflow-hidden border border-slate-200 bg-white text-left hover:border-violet-400 transition"
            data-testid={`card-mal-${m.slug}`}
          >
            <div className={`h-24 ${m.bg} grid place-items-center`}>
              <div className="text-center px-2">
                <div className={`text-2xl ${m.textColor}`}>{m.icon}</div>
                <div className={`text-[11px] font-semibold ${m.textColor} mt-0.5 leading-tight`}>{m.text}</div>
              </div>
            </div>
            <div className="px-3 py-2 text-[12px] font-semibold text-slate-800">{m.label}</div>
          </button>
        ))}
      </div>

      <Card
        title={"Pågående utkast"}
        subtitle={pagesQ.isSuccess ? `${draftsCount} sider under arbeid` : "Henter sider…"}
        action={
          <div className="flex items-center gap-2">
            {/* Task #1542 — Sortering på beste CVR pr segment, slik at admin
                raskt kan finne hvilke sider som faktisk konverterer best for
                f.eks. abonnenter uten å åpne hver enkelt side. */}
            <label className="flex items-center gap-1.5 text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500" data-testid="field-drafts-sort">
              <span>Sorter</span>
              <select
                value={draftSort}
                onChange={(e) => setDraftSort(e.target.value as DraftSort)}
                className="text-[11px] border border-slate-200 rounded px-1.5 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 normal-case tracking-normal font-sans text-slate-700"
                data-testid="select-drafts-sort"
              >
                <option value="updated">Sist endret</option>
                <option value="cvr-anonymous">Beste CVR · Anonyme</option>
                <option value="cvr-returning">Beste CVR · Returnerende</option>
                <option value="cvr-subscriber">Beste CVR · Abonnenter</option>
              </select>
            </label>
            {/* Task #1547 — Justerbar terskel for "for lite data" pr front. */}
            <SignificanceThresholdField
              cfg={significanceQ.data ?? null}
              isLoading={significanceQ.isLoading}
              isSuperadmin={isSuperadmin}
              isSaving={updateSignificance.isPending}
              onSave={(minViews) => {
                const sessionFrontId = significanceQ.data?.sessionFrontId ?? null;
                if (sessionFrontId) {
                  updateSignificance.mutate({ setFront: { frontId: sessionFrontId, minViews } });
                } else {
                  updateSignificance.mutate({ globalMinViews: minViews });
                }
              }}
              onClearFrontOverride={() => {
                const sessionFrontId = significanceQ.data?.sessionFrontId ?? null;
                if (sessionFrontId) updateSignificance.mutate({ clearFrontId: sessionFrontId });
              }}
            />
            {/* Task #1546 — CSV-eksport av CVR pr segment for ALLE
                landingssider (ikke bare topp-12 som vises i tabellen).
                Bruker en ren <a download> mot bulk-endepunktet slik at
                browseren håndterer nedlasting/filnavn — ingen fetch +
                blob-juggling nødvendig her.
                Task #1549 — Velg omfang før nedlasting (status-filter)
                slik at marketing slipper å rense ut feil status-rader i
                Excel etterpå. Mappes til ?status= på CVR-endepunktet.
                Task #1550 — Andre lenke gir én rad pr (side × segment ×
                dag) siste 30 dager (daglig views-trend) for sparkline /
                uke-aggregater i Sheets. `title`-attributtene
                dokumenterer hvilken eksport som gir hva. */}
            <label className="flex items-center gap-1.5 text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500" data-testid="field-csv-scope">
              <span>Omfang</span>
              <select
                value={csvScope}
                onChange={(e) => setCsvScope(e.target.value as typeof csvScope)}
                className="text-[11px] border border-slate-200 rounded px-1.5 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 normal-case tracking-normal font-sans text-slate-700"
                data-testid="select-csv-scope"
              >
                <option value="all">Alle</option>
                <option value="published">Live</option>
                <option value="draft">Utkast</option>
                <option value="archived">Arkivert</option>
              </select>
            </label>
            <a
              href={csvHref}
              className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 text-slate-700 font-mono tracking-wider"
              title="Aggregert CSV: én rad pr landingsside med totale visninger, konverteringer og CVR pr segment."
              data-testid="link-export-drafts-csv"
            >
              ↓ CSV CVR
            </a>
            <a
              href="/api/campaign-pages/segment-trend.csv"
              className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50 text-slate-700 font-mono tracking-wider"
              title="Daglig trend-CSV: én rad pr (side × segment × dag) siste 30 dager. Bruk for sparkline / uke-aggregater i Sheets."
              data-testid="link-export-segment-trend-csv"
            >
              ↓ CSV TREND 30D
            </a>
            <button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-new-draft">+ NY SIDE</button>
          </div>
        }
      >
        {pagesQ.isLoading && <StateNote testId="state-lp-loading">Henter landingssider…</StateNote>}
        {pagesQ.isError && <StateNote testId="state-lp-error">Kunne ikke hente landingssider: {String((pagesQ.error as Error).message)}</StateNote>}
        {pagesQ.isSuccess && drafts.length === 0 && (
          <StateNote testId="state-lp-empty">{"Ingen landingssider i databasen ennå."}</StateNote>
        )}
        {pagesQ.isSuccess && drafts.length > 0 && (
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Side-navn</th>
                <th className="text-left py-2 font-medium">Sist endret</th>
                <th className="text-left py-2 font-medium">Status</th>
                <th className="text-left py-2 font-medium">A/B-variant</th>
                <th className="text-right py-2 font-medium">Visn / Konv.</th>
                {/* Task #1542 — Kompakt CVR pr segment direkte i listen. */}
                <th className="text-right py-2 font-medium">CVR Anon<br/><span className="text-[9px] text-slate-300">visn</span></th>
                <th className="text-right py-2 font-medium">CVR Ret.<br/><span className="text-[9px] text-slate-300">visn</span></th>
                <th className="text-right py-2 font-medium">CVR Abo.<br/><span className="text-[9px] text-slate-300">visn</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {drafts.map((p: CampaignPage) => {
                const s = statusInfo(p.status);
                const isAb = p.abVariantOf !== null;
                const report = segmentReportsById.get(p.id);
                // Task #1542 — Tomme segmenter (0 visn.) vises som "—",
                // ikke "0 %", for å unngå falske inntrykk om at varianten
                // har blitt testet og bommet. CVR vises alltid med 1
                // desimal (samme presisjon som segment-rapport-kortet).
                const cvrCell = (seg: "anonymous" | "returning" | "subscriber") => {
                  if (!report) {
                    return <span className="text-slate-300 italic text-[10px]">…</span>;
                  }
                  const { views, conversions, cvr } = report.perSegment[seg];
                  if (views === 0 || cvr == null) {
                    return (
                      <>
                        <div className="text-slate-300">—</div>
                        <div className="text-[9px] text-slate-300 tabular-nums">0</div>
                      </>
                    );
                  }
                  // Task #1545 — Beregn signifikans mot Anonym-segmentet som
                  // baseline. Anonym-cellen viser bare CI; Returnerende/
                  // Abonnent-cellene får "sig +/-", "ns" eller "for lite data".
                  const baseline = report.perSegment.anonymous;
                  const sig = computeSignificance(
                    views,
                    conversions,
                    baseline.views,
                    baseline.conversions,
                    seg === "anonymous",
                    minViewsForSignificance,
                  );
                  const { badge, title } = renderSignificanceBadge({
                    sig,
                    views,
                    conversions,
                    cvr,
                    baselineViews: baseline.views,
                    minViews: minViewsForSignificance,
                    testId: `badge-cvr-sig-${p.id}-${seg}`,
                  });
                  return (
                    <div title={title} data-testid={`cvr-cell-content-${p.id}-${seg}`}>
                      <div className="text-slate-700">{(cvr * 100).toFixed(1)} %</div>
                      <div className="text-[9px] text-slate-400 tabular-nums">{views.toLocaleString("nb-NO")}</div>
                      {badge ? <div className="mt-0.5">{badge}</div> : null}
                    </div>
                  );
                };
                return (
                  <tr key={p.id} className="hover:bg-slate-50 transition" data-testid={`row-draft-${p.id}`}>
                    <td className="py-2.5 font-medium text-slate-800">
                      <div>{p.title}</div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">/{p.slug}</div>
                    </td>
                    <td className="py-2.5 text-[12px] text-slate-600">{formatRelative(p.updatedAt)}</td>
                    <td className="py-2.5">
                      <StatusPill tone={s.tone}>{s.label}</StatusPill>
                    </td>
                    <td className="py-2.5 text-[12px] text-slate-600">
                      {isAb ? (
                        <span className="text-violet-700 font-semibold">{p.abVariantLabel ?? "Variant"}</span>
                      ) : (
                        <span className="text-slate-400">Ingen</span>
                      )}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-700">
                      {(p.views ?? 0).toLocaleString("nb-NO")} / {(p.conversions ?? 0).toLocaleString("nb-NO")}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px]" data-testid={`cell-draft-cvr-${p.id}-anonymous`}>
                      {cvrCell("anonymous")}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px]" data-testid={`cell-draft-cvr-${p.id}-returning`}>
                      {cvrCell("returning")}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px]" data-testid={`cell-draft-cvr-${p.id}-subscriber`}>
                      {cvrCell("subscriber")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {pagesQ.isSuccess && drafts.length > 0 && segmentReportsLoading && (
          <div className="text-[10px] text-slate-400 italic mt-2" data-testid="text-drafts-cvr-loading">Henter CVR pr segment…</div>
        )}
        {pagesQ.isSuccess && drafts.length > 0 && segmentReportsError && !segmentReportsLoading && (
          <div className="text-[10px] text-amber-600 mt-2" data-testid="text-drafts-cvr-error">CVR pr segment kunne ikke hentes for én eller flere sider.</div>
        )}
      </Card>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "AI-FORSLAG",   text: "Quiz-blokken konverterer 3,2x bedre enn statisk-tekst på sammenliknbare LP", sub: "Vurder å erstatte «Bilde + tekst» med en quiz-modul — estimert +1,4 pp konvertering.", onClick: goto("abtest"), testId: "ai-lp-0" },
          { tone: "advarsel", label: "MOBIL-SJEKK", text: "Topp-banner-blokken er 1 240 px høy på mobil — over 100 % viewport-høyde", sub: "Reduser bildehøyde eller flytt CTA over folden for å unngå at brukere bouncer.", onClick: goto("rapport"), testId: "ai-lp-1" },
        ]}
      />

      <SegmentReportCard
        pages={drafts}
        reportsById={segmentReportsById}
        isLoading={segmentReportsLoading}
        isError={segmentReportsError}
        minViewsForSignificance={minViewsForSignificance}
      />

      {/* Task #1539 — Egen "Arkiv-trend"-visning som lar admin se
          views-historikken pr segment for arkiverte/avpubliserte sider
          (de havner ikke i drafts-listen og dermed heller ikke i
          SegmentReportCard). Vinduet kan utvides utover 30d slik at
          man ser hva som faktisk skjedde før / etter en variant ble
          pauset. */}
      <ArchivedSegmentTrendCard pages={all} />


      <div ref={canvasRef} className="grid grid-cols-12 gap-4" data-testid="grid-lp-canvas">
        <Card title="Blokk-bibliotek" subtitle={"Klikk for å legge til på siden"} className="col-span-3">
          {blocksQ.isLoading && <StateNote testId="state-blocks-loading">Henter blokk-typer…</StateNote>}
          {blocksQ.isError && <StateNote testId="state-blocks-error">Kunne ikke hente blokk-typer.</StateNote>}
          {blocksQ.isSuccess && bibliotek.length === 0 && (
            <StateNote testId="state-blocks-empty">Ingen blokk-typer aktivert. Aktiver dem under «Blokk-bibliotek».</StateNote>
          )}
          {blocksQ.isSuccess && bibliotek.length > 0 && (
            <ul className="space-y-1.5">
              {bibliotek.map((b) => {
                const supported = isKnownKind(b.kind);
                const disabled = !supported || !pageQ.isSuccess || updateSections.isPending;
                return (
                  <li key={b.id}>
                    <button
                      type="button"
                      onClick={() => supported && handleAdd(b.kind as BlockKind)}
                      disabled={disabled}
                      className="w-full flex items-start gap-2 px-2 py-2 rounded border border-slate-200 hover:border-violet-300 hover:bg-violet-50/40 cursor-pointer transition text-left disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-slate-200 disabled:hover:bg-transparent"
                      data-testid={`block-library-${b.kind}`}
                      title={supported ? "Legg til på siden" : "Ikke støttet i builderen ennå"}
                    >
                      <span className="text-slate-400 text-[12px] font-mono pt-0.5 select-none" aria-hidden="true">+</span>
                      <div className="w-7 h-7 rounded bg-slate-100 grid place-items-center text-slate-600 text-[14px] shrink-0">{b.icon}</div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[12px] font-semibold text-slate-800 leading-tight">{b.label}</div>
                        <div className="text-[10px] text-slate-500 leading-tight mt-0.5">{b.description}</div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card
          title={canvasTitle}
          subtitle={canvasSubtitle}
          className="col-span-6"
          action={
            <button
              type="button"
              onClick={() => setShowAddPicker((v) => !v)}
              disabled={!pageQ.isSuccess}
              className={`text-[11px] ${accent.text} font-mono tracking-wider disabled:opacity-50`}
              data-testid="btn-add-block"
            >
              + LEGG TIL BLOKK
            </button>
          }
        >
          <label className="block mb-2" data-testid="field-canvas-page">
            <span className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 block mb-1">Side</span>
            <select
              value={pageId}
              onChange={(e) => setPageId(e.target.value)}
              disabled={all.length === 0}
              className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:opacity-60"
              data-testid="select-canvas-page"
            >
              {all.length === 0 && <option>{"Ingen sider ennå"}</option>}
              {all.map((p) => (
                <option key={p.id} value={p.id} data-testid={`option-canvas-page-${p.id}`}>
                  {p.title} · /{p.slug}{p.status !== "published" ? ` (${p.status})` : ""}
                </option>
              ))}
            </select>
          </label>

          <SegmentTabs active={previewSegment} onChange={setPreviewSegment} testIdPrefix="canvas-segment" />
          <div className="text-[11px] text-slate-500 mb-3" data-testid={`text-canvas-segment-helper-${previewSegment}`}>
            Forhåndsvisning: {SEGMENT_TABS.find((t) => t.key === previewSegment)!.helper}
          </div>

          {pageQ.isLoading && <StateNote testId="state-canvas-loading">Henter side…</StateNote>}
          {pageQ.isError && <StateNote testId="state-canvas-error">Kunne ikke hente siden: {String((pageQ.error as Error).message)}</StateNote>}

          {showAddPicker && pageQ.isSuccess && (
            <div className="mb-3 p-2 border border-violet-200 bg-violet-50/40 rounded" data-testid="picker-add-block">
              <div className="text-[10px] uppercase font-mono text-slate-500 mb-1.5">{"Velg blokk-type"}</div>
              <div className="flex flex-wrap gap-1.5">
                {KNOWN_KINDS.map((k) => {
                  const def = libByKind.get(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleAdd(k)}
                      disabled={updateSections.isPending}
                      className="text-[11px] border border-slate-200 bg-white rounded px-2 py-1 hover:bg-violet-100 disabled:opacity-50"
                      data-testid={`button-add-kind-${k}`}
                    >
                      <span className="mr-1">{def?.icon ?? "▤"}</span>
                      {def?.label ?? k}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {pageQ.isSuccess && sections.length === 0 && (
            <StateNote testId="state-canvas-empty">
              {"Siden har ingen blokker ennå. Bruk «+ LEGG TIL BLOKK» eller klikk på blokk-biblioteket til venstre."}
            </StateNote>
          )}

          {pageQ.isSuccess && sections.length > 0 && (
            <ul className="space-y-2" data-testid="list-canvas-sections">
              {sections.map((s, i) => {
                const isActive = s.id === selectedSectionId;
                const meta = previewForSection(s, previewSegment, libByKind);
                return (
                  <li
                    key={s.id}
                    className={`relative rounded-md border-2 p-3 transition cursor-pointer ${
                      isActive
                        ? "border-violet-500 bg-violet-50/40 shadow-sm"
                        : "border-slate-200 bg-white hover:border-slate-300"
                    }`}
                    onClick={() => setSelectedSectionId(s.id)}
                    data-testid={`canvas-section-${i}`}
                    data-section-id={s.id}
                  >
                    <div className="flex items-center gap-3">
                      <div className={`w-8 h-8 rounded grid place-items-center text-[14px] shrink-0 ${isActive ? "bg-violet-500 text-white" : "bg-slate-100 text-slate-600"}`}>
                        {meta.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-slate-800">{meta.label}</span>
                          <span className="text-[10px] font-mono tracking-wider text-slate-400 uppercase">Blokk {i + 1} av {sections.length}</span>
                          {isActive && <span className={`text-[10px] font-mono tracking-wider ${accent.text} uppercase`}>● Aktiv</span>}
                          {meta.isFallback && (
                            <span className="text-[10px] font-mono tracking-wider text-amber-600 uppercase" data-testid={`badge-canvas-fallback-${i}`}>fallback → standard</span>
                          )}
                        </div>
                        <div className="text-[12px] text-slate-500 truncate mt-0.5" data-testid={`text-canvas-preview-${i}`}>{meta.preview}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => handleMove(i, -1)}
                          className="w-7 h-7 rounded border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                          disabled={i === 0 || updateSections.isPending}
                          data-testid={`btn-section-up-${i}`}
                          aria-label="Flytt opp"
                        >
                          <span className="text-[10px] font-mono">Opp</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMove(i, +1)}
                          className="w-9 h-7 rounded border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                          disabled={i === sections.length - 1 || updateSections.isPending}
                          data-testid={`btn-section-down-${i}`}
                          aria-label="Flytt ned"
                        >
                          <span className="text-[10px] font-mono">Ned</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(i)}
                          className="w-7 h-7 rounded border border-rose-200 grid place-items-center text-rose-500 hover:bg-rose-50 disabled:opacity-50"
                          disabled={updateSections.isPending}
                          data-testid={`btn-section-delete-${i}`}
                          aria-label={"Slett blokk"}
                        >
                          !
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title={"Innstillinger"} subtitle={selectedSection ? "Side + valgt blokk" : "Velg en blokk"} className="col-span-3">
          <div className="space-y-5 text-sm">
            <PageSettingsEditor
              pageId={pageId}
              pageQ={pageQ}
              pageQueryKey={pageQueryKey}
            />

            <MessageMatchSection />

            {selectedSection ? (
              <BlockSegmentEditor
                section={selectedSection}
                pageId={pageId}
                pageQ={pageQ}
                pageQueryKey={pageQueryKey}
              />
            ) : (
              <div className="border-t border-slate-100 pt-4">
                <StateNote testId="state-no-section-selected">
                  {"Ingen blokk valgt. Legg til en blokk i kanvaset for å redigere segment-varianter."}
                </StateNote>
              </div>
            )}

          </div>
        </Card>
      </div>

      {createMode !== null && (
        <CreatePageModal
          mode={createMode}
          onClose={handleCloseCreateModal}
          onSubmit={(payload) => createPageMutation.mutate(payload)}
          isSubmitting={createPageMutation.isPending}
        />
      )}
    </NerveShell>
  );
}

// Task #2090 — Modal for "+ Ny side" og "⊕ Importer side" som åpnes
// fra Sider-listen via `?mode=new` / `?mode=import`. New-modus oppretter
// en tom side med valgt type. Import-modus tar i tillegg seksjons-JSON
// (kopiert fra en annen side) slik at brukeren kan dra inn et eksisterende
// oppsett uten å bygge fra bunnen.
function CreatePageModal({
  mode,
  onClose,
  onSubmit,
  isSubmitting,
}: {
  mode: "new" | "import";
  onClose: () => void;
  onSubmit: (payload: { title: string; slug: string; pageType: string; sections?: CampaignPageSection[] }) => void;
  isSubmitting: boolean;
}) {
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [pageType, setPageType] = useState<"conversion_lp" | "native_advertorial" | "editorial_review">("conversion_lp");
  const [sectionsJson, setSectionsJson] = useState("");
  const [error, setError] = useState<string | null>(null);

  function slugify(s: string): string {
    return s
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[æ]/g, "ae").replace(/[ø]/g, "o").replace(/[å]/g, "a")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  }

  function handleTitleChange(v: string) {
    setTitle(v);
    if (!slug || slug === slugify(title)) {
      setSlug(slugify(v));
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const t = title.trim();
    const s = slug.trim();
    if (!t) return setError("Tittel er påkrevd.");
    if (!s) return setError("Slug er påkrevd.");
    if (!/^[a-z0-9-]+$/.test(s)) return setError("Slug kan kun inneholde små bokstaver, tall og bindestrek.");
    let parsedSections: CampaignPageSection[] | undefined;
    if (mode === "import" && sectionsJson.trim()) {
      try {
        const parsed = JSON.parse(sectionsJson);
        if (!Array.isArray(parsed)) throw new Error("Forventet en JSON-array av seksjoner.");
        parsedSections = parsed as CampaignPageSection[];
      } catch (err) {
        return setError(`Kunne ikke lese seksjons-JSON: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    onSubmit({ title: t, slug: s, pageType, sections: parsedSections });
  }

  const isImport = mode === "import";

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      data-testid={`modal-${isImport ? "import" : "new"}-page`}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg bg-white shadow-xl"
        data-testid={`form-${isImport ? "import" : "new"}-page`}
      >
        <div className="border-b border-slate-100 px-5 py-3 flex items-center justify-between">
          <div>
            <div className="text-[15px] font-semibold text-slate-900">{isImport ? "Importer side" : "Ny landingsside"}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{isImport ? "Lim inn seksjons-JSON fra en annen side, eller la den stå tom for å starte med samme metadata." : "Opprett en ny tom side — du kan legge til blokker etterpå."}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 text-lg leading-none px-1"
            aria-label="Lukk"
            data-testid="btn-close-create-modal"
          >×</button>
        </div>
        <div className="p-5 space-y-3">
          <label className="block">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Tittel</span>
            <input
              type="text"
              value={title}
              onChange={(e) => handleTitleChange(e.target.value)}
              className="mt-1 w-full text-sm border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
              placeholder="F.eks. Sommerkampanje 2026"
              data-testid="input-new-page-title"
              autoFocus
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">URL-slug</span>
            <input
              type="text"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="mt-1 w-full text-sm font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
              placeholder="sommerkampanje-2026"
              data-testid="input-new-page-slug"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Type</span>
            <select
              value={pageType}
              onChange={(e) => setPageType(e.target.value as typeof pageType)}
              className="mt-1 w-full text-sm border border-slate-200 rounded px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500"
              data-testid="select-new-page-type"
            >
              <option value="conversion_lp">Konverterings-LP</option>
              <option value="native_advertorial">Native</option>
              <option value="editorial_review">Redaksjonell</option>
            </select>
          </label>
          {isImport && (
            <label className="block">
              <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500">Seksjons-JSON (valgfritt)</span>
              <textarea
                value={sectionsJson}
                onChange={(e) => setSectionsJson(e.target.value)}
                rows={6}
                className="mt-1 w-full text-[12px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                placeholder='[{"id":"sec-1","type":"hero","order":0,"content":{"title":"…"}}]'
                data-testid="input-import-sections-json"
              />
              <span className="text-[10px] text-slate-400 mt-1 block">Lim inn `sections`-arrayet fra en annen side. La feltet stå tomt for å starte uten blokker.</span>
            </label>
          )}
          {error && (
            <div className="text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1.5" data-testid="text-create-modal-error">{error}</div>
          )}
        </div>
        <div className="border-t border-slate-100 px-5 py-3 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-sm border border-slate-200 rounded-md px-3 py-1.5 hover:bg-slate-50"
            data-testid="btn-cancel-create-page"
          >Avbryt</button>
          <button
            type="submit"
            disabled={isSubmitting}
            className={`text-sm ${accent.bg} text-white rounded-md px-3 py-1.5 disabled:opacity-60`}
            data-testid="btn-submit-create-page"
          >{isSubmitting ? "Lagrer…" : (isImport ? "Importer" : "Opprett side")}</button>
        </div>
      </form>
    </div>
  );
}

// Task #746 — Message-match. Lar landings-byggeren overstyre hero-tittel
// og primær-CTA basert på hvilken UTM-kampanje besøkeren kom inn fra.
// Reglene matches på utm_source/utm_medium/utm_campaign (case-insensitiv,
// første treff vinner) og hopper inn ved første render. Mockup-state i
// builder-skallet — persisteres i `front.landings.messageMatch` når
// kontrakten utvides i Task #487-pipelinen.
type MatchRule = {
  id: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  heroOverride: string;
  ctaOverride: string;
};

const MESSAGE_MATCH_STORAGE_KEY = "landings:messageMatch:v1";
const DEFAULT_MATCH_RULES: MatchRule[] = [
  {
    id: "rule-meta-betakaroten",
    utmSource: "facebook",
    utmMedium: "paid_social",
    utmCampaign: "betakaroten-q2",
    heroOverride: "Få brun glød uten sol — start abonnementet",
    ctaOverride: "Prøv første pakke 1 kr",
  },
  {
    id: "rule-google-search",
    utmSource: "google",
    utmMedium: "cpc",
    utmCampaign: "selvbruning",
    heroOverride: "Selvbruning som faktisk holder",
    ctaOverride: "Se prøvepakken",
  },
];

// Task #1524 — Side-innstillinger leses fra og skrives mot `campaign_pages`
// (`title`, `slug`, `seoMeta`) i stedet for å vise hardkodede defaults.
// Bruker samme optimistic-mønster som sections-mutasjonen: PUT-en sender
// kun feltene som faktisk endres, og rull-back skjer ved server-feil
// (f.eks. slug-konflikt).
const SLUG_REGEX = /^[a-z0-9-]+$/;

function PageSettingsEditor({
  pageId,
  pageQ,
  pageQueryKey,
}: {
  pageId: string;
  pageQ: UseQueryResult<CampaignPageDetail>;
  pageQueryKey: readonly unknown[];
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const page = pageQ.data;

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDescription, setMetaDescription] = useState("");
  const [ogImage, setOgImage] = useState("");
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!page) return;
    setTitle(page.title ?? "");
    setSlug(page.slug ?? "");
    setMetaTitle(page.seoMeta?.title ?? "");
    setMetaDescription(page.seoMeta?.description ?? "");
    setOgImage(page.seoMeta?.ogImage ?? "");
    setDirty(false);
  }, [page?.id, page?.title, page?.slug, page?.seoMeta]);

  const slugTrimmed = slug.trim();
  const slugInvalid = slugTrimmed.length > 0 && !SLUG_REGEX.test(slugTrimmed);
  const titleEmpty = title.trim().length === 0;
  const slugEmpty = slugTrimmed.length === 0;
  const canSave = dirty && !slugInvalid && !slugEmpty && !titleEmpty;

  const save = useMutation<CampaignPageDetail, Error, void>({
    mutationFn: async () => {
      if (!page) throw new Error("Ingen side valgt");
      const previous = queryClient.getQueryData<CampaignPageDetail>(pageQueryKey);
      // Bygg PUT-body fra kun feltene som faktisk er endret. seoMeta-
      // objektet sendes bare hvis tittel-tag, meta-beskrivelse eller
      // OG-bilde er endret — og da som et komplett objekt slik at vi
      // ikke mister felt på serveren.
      const trimmedMetaTitle = metaTitle.trim();
      const trimmedMetaDescription = metaDescription.trim();
      const trimmedOgImage = ogImage.trim();
      const seoChanged =
        trimmedMetaTitle !== (page.seoMeta?.title ?? "") ||
        trimmedMetaDescription !== (page.seoMeta?.description ?? "") ||
        trimmedOgImage !== (page.seoMeta?.ogImage ?? "");
      const nextSeo: CampaignPageSeoMeta = {
        ...(page.seoMeta ?? { title: "", description: "" }),
        title: trimmedMetaTitle,
        description: trimmedMetaDescription,
        ogImage: trimmedOgImage.length > 0 ? trimmedOgImage : undefined,
      };
      const body: Record<string, unknown> = {};
      const trimmedTitle = title.trim();
      if (trimmedTitle !== (page.title ?? "")) body.title = trimmedTitle;
      if (slugTrimmed !== (page.slug ?? "")) body.slug = slugTrimmed;
      if (seoChanged) body.seoMeta = nextSeo;
      if (Object.keys(body).length === 0) {
        return page;
      }
      if (previous) {
        queryClient.setQueryData<CampaignPageDetail>(pageQueryKey, {
          ...previous,
          ...(body.title !== undefined ? { title: body.title as string } : {}),
          ...(body.slug !== undefined ? { slug: body.slug as string } : {}),
          ...(body.seoMeta !== undefined ? { seoMeta: nextSeo } : {}),
        });
      }
      try {
        return await apiRequest<CampaignPageDetail>(`/api/campaign-pages/${pageId}`, {
          method: "PUT",
          body: JSON.stringify(body),
        });
      } catch (err) {
        if (previous) queryClient.setQueryData(pageQueryKey, previous);
        throw err;
      }
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<CampaignPageDetail>(pageQueryKey, updated);
      queryClient.invalidateQueries({ queryKey: ["/api/campaign-pages"] });
      setDirty(false);
      toast({ title: "Side-innstillinger lagret" });
    },
    onError: (err) => {
      const errStatus = (err as { status?: number }).status;
      const errCode = (err as { code?: string }).code;
      const isSlugConflict = errStatus === 409 || errCode === "SLUG_TAKEN";
      const msg = err instanceof Error ? err.message : String(err);
      toast({
        title: isSlugConflict ? "Slug er allerede i bruk" : "Kunne ikke lagre side-innstillinger",
        description: isSlugConflict
          ? "Velg en annen slug — denne er allerede koblet til en annen landingsside."
          : msg,
        variant: "destructive",
      });
    },
  });

  function handleReset() {
    if (!page) return;
    setTitle(page.title ?? "");
    setSlug(page.slug ?? "");
    setMetaTitle(page.seoMeta?.title ?? "");
    setMetaDescription(page.seoMeta?.description ?? "");
    setOgImage(page.seoMeta?.ogImage ?? "");
    setDirty(false);
  }

  const disabled = !pageQ.isSuccess || save.isPending;

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">{"Side-innstillinger"}</div>
        {dirty && <span className="text-[10px] text-amber-600" data-testid="text-page-settings-dirty">Ulagrede endringer</span>}
      </div>
      <div className="space-y-2.5">
        <label className="block" data-testid="field-page-title">
          <span className="text-[11px] text-slate-600 block mb-1">Side-tittel</span>
          <input
            type="text"
            value={title}
            onChange={(e) => { setTitle(e.target.value); setDirty(true); }}
            disabled={disabled}
            className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50 disabled:text-slate-400"
            data-testid="input-page-title"
          />
          {titleEmpty && (
            <span className="block text-[10px] text-rose-600 mt-1" data-testid="text-title-empty">{"Tittel kan ikke være tom."}</span>
          )}
        </label>
        <label className="block" data-testid="field-slug">
          <span className="text-[11px] text-slate-600 block mb-1">URL-slug</span>
          <div className="flex items-center gap-1">
            <span className="text-[11px] text-slate-400 font-mono">/lp/</span>
            <input
              type="text"
              value={slug}
              onChange={(e) => { setSlug(e.target.value.toLowerCase()); setDirty(true); }}
              disabled={disabled}
              className="flex-1 text-[12px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50 disabled:text-slate-400"
              data-testid="input-slug"
            />
          </div>
          {slugInvalid && (
            <span className="block text-[10px] text-rose-600 mt-1" data-testid="text-slug-invalid">
              {"Bruk kun små bokstaver (a–z), tall og bindestrek."}
            </span>
          )}
          {slugEmpty && (
            <span className="block text-[10px] text-rose-600 mt-1" data-testid="text-slug-empty">{"Slug kan ikke være tom."}</span>
          )}
        </label>
        <label className="block" data-testid="field-title-tag">
          <span className="text-[11px] text-slate-600 block mb-1">Tittel-tag (SEO)</span>
          <input
            type="text"
            value={metaTitle}
            onChange={(e) => { setMetaTitle(e.target.value); setDirty(true); }}
            disabled={disabled}
            className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50 disabled:text-slate-400"
            data-testid="input-title-tag"
          />
        </label>
        <label className="block" data-testid="field-meta">
          <span className="text-[11px] text-slate-600 block mb-1">Meta-beskrivelse</span>
          <textarea
            rows={2}
            value={metaDescription}
            onChange={(e) => { setMetaDescription(e.target.value); setDirty(true); }}
            disabled={disabled}
            className="w-full text-[11px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50 disabled:text-slate-400"
            data-testid="input-meta"
          />
        </label>
        <label className="block" data-testid="field-og">
          <span className="text-[11px] text-slate-600 block mb-1">OG-bilde (URL)</span>
          <div className="flex items-center gap-2">
            {ogImage.trim() ? (
              <img
                src={ogImage}
                alt=""
                className="w-12 h-8 rounded object-cover shrink-0 border border-slate-200"
                data-testid="img-og-preview"
                onError={(e) => { (e.currentTarget as HTMLImageElement).style.visibility = "hidden"; }}
              />
            ) : (
              <div className="w-12 h-8 rounded bg-gradient-to-br from-amber-200 to-orange-400 shrink-0" aria-hidden="true" />
            )}
            <input
              type="url"
              value={ogImage}
              onChange={(e) => { setOgImage(e.target.value); setDirty(true); }}
              disabled={disabled}
              placeholder="https://…"
              className="flex-1 text-[11px] border border-slate-200 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50 disabled:text-slate-400"
              data-testid="input-og-image"
            />
          </div>
        </label>
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={() => save.mutate()}
            disabled={!canSave || save.isPending}
            className="text-[11px] bg-violet-600 text-white rounded px-2.5 py-1.5 hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid="btn-save-page-settings"
          >
            {save.isPending ? "Lagrer…" : "Lagre"}
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={!dirty || save.isPending}
            className="text-[11px] border border-slate-200 rounded px-2.5 py-1.5 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed"
            data-testid="btn-reset-page-settings"
          >
            Forkast
          </button>
        </div>
        <label className="flex items-center justify-between text-[11px] text-slate-700 pt-1" data-testid="field-ab">
          <span>A/B-test aktiv</span>
          <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="toggle-ab" />
        </label>
      </div>
    </div>
  );
}

function BlockSegmentEditor({
  section,
  pageId,
  pageQ,
  pageQueryKey,
}: {
  section: CampaignPageSection;
  pageId: string;
  pageQ: UseQueryResult<CampaignPageDetail>;
  pageQueryKey: readonly unknown[];
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const supported = isKnownKind(section.type);
  const fields = useMemo(
    () => (supported ? FIELDS_BY_KIND[section.type as BlockKind] : []),
    [supported, section.type],
  );
  const empty = useMemo(
    () => (supported ? emptyValuesFor(section.type as BlockKind) : {}),
    [supported, section.type],
  );

  const [activeSegment, setActiveSegment] = useState<SegmentKey>("anonymous");
  const [variants, setVariants] = useState<Record<SegmentKey, Record<string, string>>>({
    anonymous: {}, returning: {}, subscriber: {},
  });
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (!supported) return;
    setVariants({
      anonymous: readVariantFromUnknown(section.content as Record<string, unknown> | null, fields),
      returning: readVariantFromUnknown(section.contentBySegment?.returning ?? null, fields),
      subscriber: readVariantFromUnknown(section.contentBySegment?.subscriber ?? null, fields),
    });
    setDirty(false);
    setSavedAt(null);
    setActiveSegment("anonymous");
  }, [supported, section.id, section.content, section.contentBySegment, fields]);

  const save = useMutation({
    mutationFn: async () => {
      if (!pageQ.isSuccess || !pageQ.data) throw new Error("Kan ikke lagre før siden er hentet.");
      if (!supported) throw new Error("Ukjent blokk-type kan ikke redigeres her.");
      const existing: CampaignPageSection[] = (pageQ.data.sections ?? []) as CampaignPageSection[];
      const idx = existing.findIndex((s) => s.id === section.id);
      if (idx < 0) throw new Error("Fant ikke blokken på siden.");
      const overrides: { returning?: Record<string, unknown>; subscriber?: Record<string, unknown> } = {};
      if (!isVariantEmpty(variants.returning)) overrides.returning = { ...variants.returning };
      if (!isVariantEmpty(variants.subscriber)) overrides.subscriber = { ...variants.subscriber };
      const newSection: CampaignPageSection = {
        id: section.id,
        type: section.type,
        order: existing[idx].order,
        content: { ...empty, ...variants.anonymous },
        ...(Object.keys(overrides).length > 0 ? { contentBySegment: overrides } : {}),
      };
      const next = existing.map((s, i) => (i === idx ? newSection : s));

      const previous = queryClient.getQueryData<CampaignPageDetail>(pageQueryKey);
      if (previous) queryClient.setQueryData<CampaignPageDetail>(pageQueryKey, { ...previous, sections: next });
      try {
        return await apiRequest<CampaignPageDetail>(`/api/campaign-pages/${pageId}`, {
          method: "PUT",
          body: JSON.stringify({ sections: next }),
        });
      } catch (err) {
        if (previous) queryClient.setQueryData(pageQueryKey, previous);
        throw err;
      }
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<CampaignPageDetail>(pageQueryKey, updated);
      setSavedAt(Date.now());
      setDirty(false);
      toast({ title: "Blokk-varianter lagret" });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke lagre blokk-varianter",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  if (!supported) {
    return (
      <div className="border-t border-slate-100 pt-4" data-testid={`section-block-segment-editor-${section.id}`}>
        <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">
          {section.type}-blokk
        </div>
        <StateNote testId={`note-block-unsupported-${section.id}`}>
          {"Denne blokk-typen har ikke et redigerings-skjema her ennå."}
        </StateNote>
      </div>
    );
  }

  const v = variants[activeSegment] ?? {};
  const segmentValues = { ...empty, ...v };
  const isFallback = activeSegment !== "anonymous" && isVariantEmpty(v);
  const tab = SEGMENT_TABS.find((t) => t.key === activeSegment)!;
  const disableInputs = !pageQ.isSuccess;

  function update(fieldKey: string, value: string) {
    setVariants((prev) => ({
      ...prev,
      [activeSegment]: { ...prev[activeSegment], [fieldKey]: value },
    }));
    setDirty(true);
  }

  return (
    <div className="border-t border-slate-100 pt-4" data-testid={`section-block-segment-editor-${section.id}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">
          {section.type}-blokk · varianter per segment
          {savedAt !== null && !dirty && <span className="ml-2 text-emerald-600 normal-case tracking-normal" data-testid={`text-block-saved-${section.id}`}>lagret</span>}
          {dirty && <span className="ml-2 text-amber-600 normal-case tracking-normal" data-testid={`text-block-dirty-${section.id}`}>ulagrede endringer</span>}
        </div>
      </div>

      <SegmentTabs active={activeSegment} onChange={setActiveSegment} testIdPrefix={`block-segment-${section.id}`} />

      <div className="text-[11px] text-slate-500 mb-3" data-testid={`text-block-helper-${section.id}-${activeSegment}`}>{tab.helper}</div>

      {isFallback && (
        <div className="text-[11px] text-amber-700 mb-3 p-2 bg-amber-50 border border-amber-100 rounded" data-testid={`note-block-fallback-${section.id}`}>
          {"Tom variant — besøkere i dette segmentet vil se «Standard»-varianten. Lagres som fravær av overstyring."}
        </div>
      )}

      <div className="space-y-2.5">
        {fields.map((f) => {
          const value = segmentValues[f.key] ?? "";
          const isRequired = activeSegment === "anonymous" && (f.key === "title" || f.key === "heading");
          const baseClass = `w-full ${f.mono ? "text-[11px] font-mono" : "text-[12px]"} border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50`;
          return (
            <label className="block" key={f.key} data-testid={`field-block-${section.id}-${f.key}-${activeSegment}`}>
              <span className="text-[11px] text-slate-600 block mb-1">{f.label}{isRequired ? " *" : ""}</span>
              {f.type === "textarea" ? (
                <textarea
                  rows={3}
                  value={value}
                  onChange={(e) => update(f.key, e.target.value)}
                  placeholder={f.placeholder}
                  disabled={disableInputs}
                  className={baseClass}
                  data-testid={`input-block-${section.id}-${f.key}-${activeSegment}`}
                />
              ) : f.type === "color" ? (
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded border border-slate-300 shrink-0" style={{ background: value || "transparent" }} aria-hidden="true" />
                  <input
                    type="text"
                    value={value}
                    onChange={(e) => update(f.key, e.target.value)}
                    placeholder={f.placeholder}
                    disabled={disableInputs}
                    className={`flex-1 ${f.mono ? "text-[11px] font-mono" : "text-[12px]"} border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50`}
                    data-testid={`input-block-${section.id}-${f.key}-${activeSegment}`}
                  />
                </div>
              ) : (
                <input
                  type="text"
                  value={value}
                  onChange={(e) => update(f.key, e.target.value)}
                  placeholder={f.placeholder}
                  disabled={disableInputs}
                  className={baseClass}
                  data-testid={`input-block-${section.id}-${f.key}-${activeSegment}`}
                />
              )}
            </label>
          );
        })}
      </div>

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          onClick={() => save.mutate()}
          disabled={!pageQ.isSuccess || save.isPending || !dirty}
          className={`text-[12px] ${accent.bg} text-white rounded px-3 py-1.5 disabled:opacity-50`}
          data-testid={`button-block-save-${section.id}`}
        >
          {save.isPending ? "Lagrer…" : "Lagre blokk-varianter"}
        </button>
      </div>
    </div>
  );
}

function MessageMatchSection() {
  const [rules, setRules] = useState<MatchRule[]>(() => {
    if (typeof window === "undefined") return DEFAULT_MATCH_RULES;
    try {
      const raw = window.localStorage.getItem(MESSAGE_MATCH_STORAGE_KEY);
      if (!raw) return DEFAULT_MATCH_RULES;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return DEFAULT_MATCH_RULES;
      return parsed.filter((r) => r && typeof r.id === "string");
    } catch {
      return DEFAULT_MATCH_RULES;
    }
  });
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(MESSAGE_MATCH_STORAGE_KEY, JSON.stringify(rules));
      setSavedAt(Date.now());
    } catch { /* swallow quota / private-mode errors */ }
  }, [rules]);
  function update(id: string, patch: Partial<MatchRule>) {
    setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function add() {
    setRules((rs) => [
      ...rs,
      {
        id: `rule-${Date.now()}`,
        utmSource: "",
        utmMedium: "",
        utmCampaign: "",
        heroOverride: "",
        ctaOverride: "",
      },
    ]);
  }
  function remove(id: string) {
    setRules((rs) => rs.filter((r) => r.id !== id));
  }
  return (
    <div className="border-t border-slate-100 pt-4" data-testid="section-message-match">
      <div className="flex items-center justify-between mb-2">
        <div>
          <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">
            Annonse-tilpasning
            {savedAt !== null && <span className="ml-2 text-emerald-600 normal-case tracking-normal" data-testid="text-match-saved">lagret</span>}
          </div>
          <div className="text-[11px] text-slate-500">{"Match hero/CTA mot UTM fra kampanjen som sendte besøkeren hit."}</div>
        </div>
        <button
          type="button"
          onClick={add}
          className="text-[11px] font-mono border border-slate-200 rounded px-2 py-1 hover:bg-slate-50"
          data-testid="button-add-match-rule"
        >
          + Ny regel
        </button>
      </div>
      <div className="space-y-2">
        {rules.length === 0 && (
          <div className="text-[11px] text-slate-400 italic" data-testid="text-match-empty">
            {"Ingen regler ennå — alle besøkende ser standard hero."}
          </div>
        )}
        {rules.map((rule, idx) => (
          <div
            key={rule.id}
            className="border border-slate-200 rounded p-2.5 bg-slate-50/50 space-y-1.5"
            data-testid={`row-match-rule-${rule.id}`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono text-slate-500">REGEL {idx + 1}</span>
              <button
                type="button"
                onClick={() => remove(rule.id)}
                className="text-[10px] text-slate-400 hover:text-rose-600"
                data-testid={`button-remove-match-${rule.id}`}
              >
                {"Slett"}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <input
                value={rule.utmSource}
                onChange={(e) => update(rule.id, { utmSource: e.target.value })}
                placeholder="utm_source"
                className="text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid={`input-match-source-${rule.id}`}
              />
              <input
                value={rule.utmMedium}
                onChange={(e) => update(rule.id, { utmMedium: e.target.value })}
                placeholder="utm_medium"
                className="text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid={`input-match-medium-${rule.id}`}
              />
              <input
                value={rule.utmCampaign}
                onChange={(e) => update(rule.id, { utmCampaign: e.target.value })}
                placeholder="utm_campaign"
                className="text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                data-testid={`input-match-campaign-${rule.id}`}
              />
            </div>
            <input
              value={rule.heroOverride}
              onChange={(e) => update(rule.id, { heroOverride: e.target.value })}
              placeholder="Hero-tittel for denne kampanjen"
              className="w-full text-[11px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
              data-testid={`input-match-hero-${rule.id}`}
            />
            <input
              value={rule.ctaOverride}
              onChange={(e) => update(rule.id, { ctaOverride: e.target.value })}
              placeholder="CTA-tekst for denne kampanjen"
              className="w-full text-[11px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
              data-testid={`input-match-cta-${rule.id}`}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

// Task #1520 — Segment-rapport-panel for landingssider. Henter
// `/api/campaign-pages/:id/segment-report` for hver av sidene som
// vises i "Pågående utkast"-tabellen og presenterer views/konv pr
// segment (anonymous/returning/subscriber) + hvor mange seksjoner
// som faktisk har varianter konfigurert. Slik kan admin se hvor mye
// trafikk hvert segment får og om det er verdt å vedlikeholde
// variantene.
function SegmentReportCard({
  pages,
  reportsById,
  isLoading,
  isError,
  minViewsForSignificance,
}: {
  pages: CampaignPage[];
  reportsById: Map<string, SegmentReport>;
  isLoading: boolean;
  isError: boolean;
  minViewsForSignificance: number;
}) {
  // Task #1542 — Bygger en stabil rapport-array i samme rekkefølge som
  // `pages`, så hjelpe-radene under (totaler/tabell) kan slå opp uten å
  // måtte gjøre Map-lookups på hver render.
  const { t } = useTranslation();
  const reports = useMemo(
    () => pages.map((p) => reportsById.get(p.id) ?? null),
    [pages, reportsById],
  );
  const totalsBySegment = useMemo(() => {
    const acc = { anonymous: 0, returning: 0, subscriber: 0 };
    for (const r of reports) {
      if (!r) continue;
      acc.anonymous  += r.perSegment.anonymous.views;
      acc.returning  += r.perSegment.returning.views;
      acc.subscriber += r.perSegment.subscriber.views;
    }
    return acc;
  }, [reports]);
  const grandTotal = totalsBySegment.anonymous + totalsBySegment.returning + totalsBySegment.subscriber;

  // Task #1544 — Aggreger direkte vs indirekte konverteringer på tvers av
  // alle landingssidene som vises. Lar marketing se om CVR-løftet faktisk
  // kommer fra ren landings-side-trafikk eller fra "lekkasje-stien" der
  // kunden går via produkt-siden før kjøp.
  const conversionAttribution = useMemo(() => {
    let direct = 0;
    let indirect = 0;
    for (const r of reports) {
      if (!r) continue;
      direct += r.totals.directConversions ?? 0;
      indirect += r.totals.indirectConversions ?? 0;
    }
    return { direct, indirect, total: direct + indirect };
  }, [reports]);

  // Task #1551 — Sortér tabellen etter signifikante vinnere. Vi pre-beregner
  // signifikans pr segment for hver side så vi både kan sortere på CVR pr
  // kolonne, telle hvor mange signifikante "+"-vinnere en side har, og
  // filtrere bort rader uten noen sig-badge.
  type SegRowSig = {
    page: CampaignPage;
    report: SegmentReport | null;
    cvr: { anonymous: number | null; returning: number | null; subscriber: number | null };
    sig: { returning: SignificanceBadge | null; subscriber: SignificanceBadge | null };
    winnerCount: number;
    hasAnySig: boolean;
  };
  const rows = useMemo<SegRowSig[]>(() => {
    return pages.map((p, idx) => {
      const r = reports[idx];
      if (!r) {
        return { page: p, report: null, cvr: { anonymous: null, returning: null, subscriber: null }, sig: { returning: null, subscriber: null }, winnerCount: 0, hasAnySig: false };
      }
      const baseline = r.perSegment.anonymous;
      const sigFor = (seg: "returning" | "subscriber"): SignificanceBadge | null => {
        const s = r.perSegment[seg];
        if (s.views === 0 || s.cvr == null) return null;
        return computeSignificance(s.views, s.conversions, baseline.views, baseline.conversions, false, minViewsForSignificance);
      };
      const sigRet = sigFor("returning");
      const sigSub = sigFor("subscriber");
      let winners = 0;
      if (sigRet?.kind === "sig" && sigRet.direction === "up") winners += 1;
      if (sigSub?.kind === "sig" && sigSub.direction === "up") winners += 1;
      const hasAnySig = (sigRet?.kind === "sig") || (sigSub?.kind === "sig");
      return {
        page: p,
        report: r,
        cvr: {
          anonymous: r.perSegment.anonymous.cvr,
          returning: r.perSegment.returning.cvr,
          subscriber: r.perSegment.subscriber.cvr,
        },
        sig: { returning: sigRet, subscriber: sigSub },
        winnerCount: winners,
        hasAnySig,
      };
    });
  }, [pages, reports, minViewsForSignificance]);

  type SortKey = "winners" | "anonymous" | "returning" | "subscriber";
  const [sortKey, setSortKey] = useState<SortKey>("winners");
  const [onlySignificant, setOnlySignificant] = useState(false);

  const visibleRows = useMemo(() => {
    const filtered = onlySignificant ? rows.filter((r) => r.hasAnySig) : rows.slice();
    const score = (row: SegRowSig): [number, number] => {
      if (sortKey === "winners") {
        // Sider uten rapport havner sist (winnerCount=0, ingen visn).
        const totalViews = row.report
          ? row.report.perSegment.anonymous.views + row.report.perSegment.returning.views + row.report.perSegment.subscriber.views
          : -1;
        return [row.winnerCount, totalViews];
      }
      const cvr = row.cvr[sortKey];
      // null-CVR (ingen visn / venter på data) sorteres alltid sist.
      if (cvr == null) return [-1, -Infinity];
      return [0, cvr];
    };
    filtered.sort((a, b) => {
      const sa = score(a);
      const sb = score(b);
      if (sb[0] !== sa[0]) return sb[0] - sa[0];
      return sb[1] - sa[1];
    });
    return filtered;
  }, [rows, sortKey, onlySignificant]);

  const totalWinners = useMemo(() => rows.reduce((acc, r) => acc + r.winnerCount, 0), [rows]);
  const totalSigRows = useMemo(() => rows.filter((r) => r.hasAnySig).length, [rows]);

  return (
    <Card
      title={"Segment-rapport"}
      subtitle={pages.length === 0
        ? "Ingen landingssider ennå."
        : `Trafikk og varianter pr kunde-segment (${pages.length} sider)`}
    >
      {isLoading && <StateNote testId="state-segment-report-loading">{"Henter segment-rapport…"}</StateNote>}
      {isError && <StateNote testId="state-segment-report-error">{"Kunne ikke hente segment-rapport for en eller flere sider."}</StateNote>}

      {pages.length > 0 && (
        <>
          {/* Task #1544 — Direkte vs indirekte attribusjon side om side. */}
          <div
            className="border border-slate-200 rounded p-2.5 bg-slate-50/50 mb-3 grid grid-cols-3 gap-2"
            data-testid="segment-report-attribution"
          >
            <div data-testid="segment-report-attribution-total">
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">
                Konverteringer totalt
              </div>
              <div className="text-[18px] font-semibold text-slate-900 tabular-nums mt-0.5">
                {conversionAttribution.total.toLocaleString("nb-NO")}
              </div>
              <div className="text-[11px] text-slate-500">direkte + indirekte</div>
            </div>
            <div data-testid="segment-report-attribution-direct">
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">
                Direkte
              </div>
              <div className="text-[18px] font-semibold text-emerald-700 tabular-nums mt-0.5">
                {conversionAttribution.direct.toLocaleString("nb-NO")}
              </div>
              <div className="text-[11px] text-slate-500">
                {conversionAttribution.total > 0
                  ? t("landingsBygger.utmLandings", { MathroundconversionA: Math.round((conversionAttribution.direct / conversionAttribution.total) * 100) })
                  : "utm/landings-side på checkout"}
              </div>
            </div>
            <div data-testid="segment-report-attribution-indirect">
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">
                Indirekte
              </div>
              <div className="text-[18px] font-semibold text-indigo-700 tabular-nums mt-0.5">
                {conversionAttribution.indirect.toLocaleString("nb-NO")}
              </div>
              <div className="text-[11px] text-slate-500">
                {conversionAttribution.total > 0
                  ? `${Math.round((conversionAttribution.indirect / conversionAttribution.total) * 100)}% — via produkt-side (touchpoints)`
                  : "via produkt-side (touchpoints)"}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 mb-3" data-testid="segment-report-totals">
            {SEGMENT_REPORT_LABELS.map(({ key, label }) => {
              const v = totalsBySegment[key];
              const pct = grandTotal > 0 ? Math.round((v / grandTotal) * 100) : 0;
              return (
                <div key={key} className="border border-slate-200 rounded p-2.5 bg-slate-50/50" data-testid={`segment-report-total-${key}`}>
                  <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">{label}</div>
                  <div className="text-[18px] font-semibold text-slate-900 tabular-nums mt-0.5">{v.toLocaleString("nb-NO")}</div>
                  <div className="text-[11px] text-slate-500">{pct}% av total trafikk</div>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 mb-2 text-[11px] text-slate-500">
            <div data-testid="text-segment-report-sort-summary">
              Sortering: <span className="font-mono text-slate-700">
                {sortKey === "winners" ? `signifikante vinnere (${totalWinners} totalt)` : `CVR ${SEGMENT_REPORT_LABELS.find((s) => s.key === sortKey)?.label}`}
              </span>
            </div>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none" data-testid="label-segment-report-only-significant">
              <input
                type="checkbox"
                className="accent-slate-700"
                checked={onlySignificant}
                onChange={(e) => setOnlySignificant(e.target.checked)}
                data-testid="toggle-segment-report-only-significant"
              />
              <span>Vis kun signifikante <span className="text-slate-400">({totalSigRows})</span></span>
            </label>
          </div>

          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">
                  <button
                    type="button"
                    onClick={() => setSortKey("winners")}
                    className={`text-left uppercase tracking-wider font-mono ${sortKey === "winners" ? "text-slate-700" : "text-slate-400 hover:text-slate-600"}`}
                    data-testid="button-sort-segment-report-winners"
                    title="Sortér etter antall signifikante vinnere"
                  >
                    Side {sortKey === "winners" && <span aria-hidden>↓</span>}
                  </button>
                </th>
                {(["anonymous", "returning", "subscriber"] as const).map((seg) => {
                  const label = SEGMENT_REPORT_LABELS.find((s) => s.key === seg)!.label;
                  const active = sortKey === seg;
                  return (
                    <th key={seg} className="text-right py-2 font-medium">
                      <button
                        type="button"
                        onClick={() => setSortKey(seg)}
                        className={`uppercase tracking-wider font-mono ${active ? "text-slate-700" : "text-slate-400 hover:text-slate-600"}`}
                        data-testid={`button-sort-segment-report-${seg}`}
                        title={`Sortér etter CVR for ${label}`}
                      >
                        {label} {active && <span aria-hidden>↓</span>}
                      </button>
                      <br/>
                      <span className="text-[9px] text-slate-300">visn / konv · CVR</span>
                    </th>
                  );
                })}
                <th className="text-right py-2 font-medium">Trend 30d<br/><span className="text-[9px] text-slate-300">visn pr segment</span></th>
                <th className="text-right py-2 font-medium">Varianter<br/><span className="text-[9px] text-slate-300">ret / abo</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.length === 0 && onlySignificant && (
                <tr data-testid="row-segment-report-empty-significant">
                  <td colSpan={6} className="py-4 text-center text-[12px] text-slate-400 italic">
                    {"Ingen sider har signifikante segment-utslag ennå."}
                  </td>
                </tr>
              )}
              {visibleRows.map((row) => {
                const p = row.page;
                const r = row.report;
                if (!r) {
                  return (
                    <tr key={p.id} data-testid={`row-segment-report-${p.id}`}>
                      <td className="py-2.5 font-medium text-slate-800">
                        <div>{p.title}</div>
                        <div className="text-[10px] font-mono text-slate-400 mt-0.5">/{p.slug}</div>
                      </td>
                      <td colSpan={5} className="py-2.5 text-[11px] text-slate-400 italic text-right">{"venter på data…"}</td>
                    </tr>
                  );
                }
                const fmt = (n: number) => n.toLocaleString("nb-NO");
                const variantCell = (configured: number) => {
                  if (r.sectionCount === 0) return <span className="text-slate-300">–</span>;
                  const tone = configured === 0 ? "text-amber-600" : "text-emerald-600";
                  return <span className={tone}>{configured}/{r.sectionCount}</span>;
                };
                // Task #1548 — Vis samme signifikans-badge som i den kompakte
                // CVR-tabellen i utkast-listen, slik at signaler er konsistente
                // mellom oversikt og detalj. Anonym-cellen er baseline (kun CI
                // i tooltip), Returnerende/Abonnent får sig +/-, ns eller
                // "for lite data".
                const baselineSeg = r.perSegment.anonymous;
                const segmentCell = (seg: "anonymous" | "returning" | "subscriber") => {
                  const { views, conversions, cvr, direct, indirect } = r.perSegment[seg];
                  // Task #1585 — Direkte vs indirekte konverteringer pr
                  // segment. Vises under CVR slik at admin ser om
                  // segmentets konverteringer kommer fra ren LP-trafikk
                  // (utm/landings-side på checkout) eller via "lekkasje-
                  // stien" (LP → produkt → kjøp matchet via touchpoints).
                  // Skjul splitten hvis begge er 0 (eldre rader uten data).
                  const directN = Number(direct) || 0;
                  const indirectN = Number(indirect) || 0;
                  const hasAttrSplit = directN + indirectN > 0;
                  const attrTitle = hasAttrSplit
                    ? t("landingsBygger.direkteUtmLandingsSide", { fmtdirectN: fmt(directN), fmtindirectN: fmt(indirectN) })
                    : undefined;
                  const attrLine = hasAttrSplit ? (
                    <div
                      className="text-[10px] text-slate-400 tabular-nums mt-0.5 flex items-center justify-end gap-1"
                      title={attrTitle}
                      data-testid={`segment-report-attr-${p.id}-${seg}`}
                    >
                      <span
                        className="text-emerald-700"
                        data-testid={`segment-report-attr-direct-${p.id}-${seg}`}
                      >
                        dir {fmt(directN)}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className="text-indigo-700"
                        data-testid={`segment-report-attr-indirect-${p.id}-${seg}`}
                      >
                        indir {fmt(indirectN)}
                      </span>
                    </div>
                  ) : null;
                  if (views === 0 || cvr == null) {
                    return (
                      <div data-testid={`segment-report-cell-${p.id}-${seg}`}>
                        <div className="text-slate-700">{fmt(views)} / {fmt(conversions)}</div>
                        <div className="text-[10px] text-slate-300 italic">CVR —</div>
                        {attrLine}
                      </div>
                    );
                  }
                  const sig = computeSignificance(
                    views,
                    conversions,
                    baselineSeg.views,
                    baselineSeg.conversions,
                    seg === "anonymous",
                    minViewsForSignificance,
                  );
                  const { badge, title } = renderSignificanceBadge({
                    sig,
                    views,
                    conversions,
                    cvr,
                    baselineViews: baselineSeg.views,
                    minViews: minViewsForSignificance,
                    testId: `badge-segment-report-sig-${p.id}-${seg}`,
                  });
                  return (
                    <div title={title} data-testid={`segment-report-cell-${p.id}-${seg}`}>
                      <div className="text-slate-700">{fmt(views)} / {fmt(conversions)}</div>
                      <div className="text-[10px] text-slate-500 tabular-nums mt-0.5 flex items-center justify-end gap-1">
                        <span data-testid={`segment-report-cvr-${p.id}-${seg}`}>{(cvr * 100).toFixed(1).replace(".", ",")} %</span>
                        {badge}
                      </div>
                      {attrLine}
                    </div>
                  );
                };
                return (
                  <tr key={p.id} className="hover:bg-slate-50 transition" data-testid={`row-segment-report-${p.id}`}>
                    <td className="py-2.5 font-medium text-slate-800">
                      <div>{p.title}</div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">/{p.slug}</div>
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-700" data-testid={`cell-segment-${p.id}-anonymous`}>
                      {segmentCell("anonymous")}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-700" data-testid={`cell-segment-${p.id}-returning`}>
                      {segmentCell("returning")}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px] text-slate-700" data-testid={`cell-segment-${p.id}-subscriber`}>
                      {segmentCell("subscriber")}
                    </td>
                    <td className="py-2.5 text-right" data-testid={`cell-trend-${p.id}`}>
                      <SegmentTrendSparklines pageId={p.id} trend={r.trend} />
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-[12px]" data-testid={`cell-variants-${p.id}`}>
                      {variantCell(r.sectionsConfigured.returning)}
                      <span className="text-slate-300 mx-1">·</span>
                      {variantCell(r.sectionsConfigured.subscriber)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <div className="text-[11px] text-slate-500 mt-2" data-testid="text-segment-report-help">
            <span className="text-emerald-600">{"Grønn"}</span> = minst én seksjon har en variant for segmentet.
            <span className="text-amber-600 ml-2">{"Gul"}</span> = {"ingen variant konfigurert (besøkere får Standard)."}
            <span className="ml-2 text-slate-400">Trend = views (heltrukket) + CVR % (stiplet) pr dag siste 30 dager (anonyme · returnerende · abonnenter).</span>
          </div>
        </>
      )}
    </Card>
  );
}

// Task #1539 — Arkiv-trend pr segment for arkiverte/avpubliserte sider.
// Bygger på samme `/api/campaign-pages/:id/segment-report`-endepunkt som
// SegmentReportCard, men sender `?days=` slik at admin kan velge et
// utvidet vindu (90/180/365d) — nyttig for å se hva som faktisk skjedde
// før / etter en variant ble pauset. Vi kapper antall samtidige queries
// til 30 sider for å unngå N+1 mot store arkiv. Eldre rader i
// `campaign_page_segment_views_daily` blir ikke pruned for arkiverte
// sider (se schema-kommentar) — så historikken holder seg intakt.
function ArchivedSegmentTrendCard({ pages }: { pages: CampaignPage[] }) {
  const archived = useMemo(
    () => pages
      .filter((p) => p.status === "archived")
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [pages],
  );
  const ARCHIVED_LIMIT = 30;
  const visibleArchived = useMemo(() => archived.slice(0, ARCHIVED_LIMIT), [archived]);
  type WindowDays = 30 | 90 | 180 | 365;
  const [windowDays, setWindowDays] = useState<WindowDays>(90);

  const trendQueries = useQueries({
    queries: visibleArchived.map((p) => ({
      queryKey: ["admin", "campaign-page-segment-report", p.id, "archived-trend", windowDays] as const,
      queryFn: () => apiRequest<SegmentReport>(`/api/campaign-pages/${p.id}/segment-report?days=${windowDays}`),
      staleTime: 60_000,
      // Bare hent når kortet faktisk har arkiverte sider å vise.
      enabled: visibleArchived.length > 0,
    })),
  });
  const isLoading = trendQueries.some((q) => q.isLoading);
  const isError = trendQueries.some((q) => q.isError);

  return (
    <Card
      title="Arkiv-trend"
      subtitle={archived.length === 0
        ? "Ingen arkiverte landingssider ennå."
        : `Trafikk pr segment for arkiverte sider (${visibleArchived.length}${archived.length > ARCHIVED_LIMIT ? ` av ${archived.length}` : ""})`}
      action={
        <label className="flex items-center gap-1.5 text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500" data-testid="field-archived-trend-window">
          <span>Vindu</span>
          <select
            value={windowDays}
            onChange={(e) => setWindowDays(Number(e.target.value) as WindowDays)}
            className="text-[11px] border border-slate-200 rounded px-1.5 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 normal-case tracking-normal font-sans text-slate-700"
            data-testid="select-archived-trend-window"
          >
            <option value={30}>30 dager</option>
            <option value={90}>90 dager</option>
            <option value={180}>180 dager</option>
            <option value={365}>365 dager</option>
          </select>
        </label>
      }
    >
      {archived.length === 0 ? (
        <StateNote testId="state-archived-trend-empty">{"Ingen sider er arkivert. Når du arkiverer en variant vises trenden her."}</StateNote>
      ) : (
        <>
          {isLoading && <StateNote testId="state-archived-trend-loading">Henter arkiv-trend…</StateNote>}
          {isError && <StateNote testId="state-archived-trend-error">Kunne ikke hente trend for én eller flere arkiverte sider.</StateNote>}
          <table className="w-full text-sm">
            <thead className="text-[10px] text-slate-400 uppercase tracking-wider font-mono border-b border-slate-100">
              <tr>
                <th className="text-left py-2 font-medium">Side</th>
                <th className="text-left py-2 font-medium">Arkivert (sist endret)</th>
                <th className="text-right py-2 font-medium">
                  Trend {windowDays}d<br/>
                  <span className="text-[9px] text-slate-300">visn pr segment</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleArchived.map((p, i) => {
                const q = trendQueries[i];
                const r = q?.data ?? null;
                return (
                  <tr key={p.id} className="hover:bg-slate-50 transition" data-testid={`row-archived-trend-${p.id}`}>
                    <td className="py-2.5 font-medium text-slate-800">
                      <div>{p.title}</div>
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">/{p.slug}</div>
                    </td>
                    <td className="py-2.5 text-[12px] text-slate-600">{formatRelative(p.updatedAt)}</td>
                    <td className="py-2.5 text-right" data-testid={`cell-archived-trend-${p.id}`}>
                      {r ? (
                        <SegmentTrendSparklines pageId={p.id} trend={r.trend} />
                      ) : (
                        <span className="text-[11px] text-slate-300 italic">{"venter på data…"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {archived.length > ARCHIVED_LIMIT && (
            <div className="text-[11px] text-slate-500 mt-2" data-testid="text-archived-trend-truncated">
              Viser de {ARCHIVED_LIMIT} sist arkiverte sidene. Eldre arkiv-rader beholdes i databasen for fremtidig analyse.
            </div>
          )}
        </>
      )}
    </Card>
  );
}

// Task #1535 — Mini-sparkline pr segment for siste 30 dager. Bevisst lett
// implementert som ren SVG (ingen ny chart-avhengighet) — tre stablede
// linjer i kjent fargekode (slate=anonym, blå=returnerende, lilla=abonnent),
// hver normalisert mot eget maks slik at en svak linje ikke "drukner"
// ved siden av en sterk. Når det ikke finnes data tegnes en flat strek.
//
// Task #1540 — I tillegg til views-linjen tegnes en CVR-linje pr segment
// (konv./views pr dag, samme dense 30-dagers vindu). CVR-linjen lar oss
// se at en variant slutter å konvertere selv om trafikken holder seg —
// noe en ren views-sparkline ikke kan vise. Linjen er stiplet og litt
// blekere (samme farge som segmentet) så den ikke konkurrerer visuelt
// med trafikk-linjen, og rullende totalsum vises som "x · y%".
function SegmentTrendSparklines({ pageId, trend }: { pageId: string; trend: SegmentReport["trend"] }) {
  const series: Array<{ key: "anonymous" | "returning" | "subscriber"; color: string; label: string }> = [
    { key: "anonymous",  color: "#94a3b8", label: "Anonyme" },
    { key: "returning",  color: "#3b82f6", label: "Returnerende" },
    { key: "subscriber", color: "#8b5cf6", label: "Abonnenter" },
  ];
  const W = 90;
  const H = 14;
  const days = trend?.days ?? [];
  const n = days.length;
  const path = (values: number[]): string => {
    if (n === 0) return "";
    const max = Math.max(1, ...values);
    const stepX = n > 1 ? W / (n - 1) : 0;
    return values
      .map((v, i) => {
        const x = i * stepX;
        const y = H - (v / max) * H;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  };
  const totals = series.map((s) => (trend?.bySegment?.[s.key] ?? []).reduce((a, b) => a + b, 0));
  const convTotals = series.map((s) => (trend?.bySegmentConversions?.[s.key] ?? []).reduce((a, b) => a + b, 0));
  const grand = totals.reduce((a, b) => a + b, 0);
  return (
    <div className="inline-flex flex-col items-end gap-0.5" title={`Views & CVR siste ${n} dager`}>
      {series.map((s, i) => {
        const values = trend?.bySegment?.[s.key] ?? [];
        const conv = trend?.bySegmentConversions?.[s.key] ?? [];
        const sum = totals[i];
        const cSum = convTotals[i];
        // Per-dag CVR i % — 0 når views=0 så vi ikke lager spikes.
        const cvrSeries = values.map((v, j) => (v > 0 ? (Number(conv[j] ?? 0) / v) * 100 : 0));
        const cvrSum = sum > 0 ? (cSum / sum) * 100 : 0;
        return (
          <div key={s.key} className="flex items-center gap-1" data-testid={`sparkline-${pageId}-${s.key}`}>
            <span className="text-[9px] tabular-nums text-slate-400 w-12 text-right" title={`${sum.toLocaleString("nb-NO")} visninger · ${cSum.toLocaleString("nb-NO")} konv. (${cvrSum.toFixed(1)}%)`}>
              {sum.toLocaleString("nb-NO")}
              <span className="text-slate-300"> · </span>
              <span className="text-slate-500" data-testid={`sparkline-cvr-label-${pageId}-${s.key}`}>{cvrSum.toFixed(1)}%</span>
            </span>
            <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block">
              {sum > 0 ? (
                <>
                  <path d={path(values)} stroke={s.color} strokeWidth={1.25} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                  {/* Task #1540 — stiplet CVR-linje (% pr dag, normalisert mot eget maks). */}
                  <path d={path(cvrSeries)} stroke={s.color} strokeOpacity={0.55} strokeWidth={1} fill="none" strokeDasharray="2 2" strokeLinejoin="round" strokeLinecap="round" data-testid={`sparkline-cvr-${pageId}-${s.key}`} />
                </>
              ) : (
                <line x1={0} y1={H - 1} x2={W} y2={H - 1} stroke="#e2e8f0" strokeWidth={1} strokeDasharray="2 2" />
              )}
            </svg>
          </div>
        );
      })}
      {grand === 0 && (
        <span className="text-[9px] text-slate-300 italic" data-testid={`sparkline-empty-${pageId}`}>ingen visn. siste {n}d</span>
      )}
    </div>
  );
}

// Task #1547 — Lite innstillings-felt for å justere "for lite data"-
// terskelen pr front (eller globalt hvis admin er på "alle fronter"-
// kontekst). Vises som disabled inputfelt for ikke-superadmins så de
// fortsatt ser hvilken verdi som gjelder.
function SignificanceThresholdField({
  cfg,
  isLoading,
  isSuperadmin,
  isSaving,
  onSave,
  onClearFrontOverride,
}: {
  cfg: LandingPageSignificanceConfig | null;
  isLoading: boolean;
  isSuperadmin: boolean;
  isSaving: boolean;
  onSave: (minViews: number) => void;
  onClearFrontOverride: () => void;
}) {
  const { t } = useTranslation();
  const resolved = cfg?.resolved ?? MIN_VIEWS_FOR_SIGNIFICANCE_FALLBACK;
  const sessionFrontId = cfg?.sessionFrontId ?? null;
  const hasFrontOverride = !!(sessionFrontId && cfg?.perFront && Object.prototype.hasOwnProperty.call(cfg.perFront, sessionFrontId));
  const [draft, setDraft] = useState<string>(String(resolved));
  useEffect(() => { setDraft(String(resolved)); }, [resolved]);
  const parsed = Number(draft);
  const validNumber = Number.isFinite(parsed) && Number.isInteger(parsed)
    && parsed >= MIN_VIEWS_FOR_SIGNIFICANCE_LIMIT_LO
    && parsed <= MIN_VIEWS_FOR_SIGNIFICANCE_LIMIT_HI;
  const isDirty = validNumber && parsed !== resolved;
  const scopeLabel = sessionFrontId ? "denne fronten" : "globalt";
  const titleText = `${t("landingsBygger.minVisningerPrSegment", { scopeLabel })}. ${
    hasFrontOverride
      ? t("landingsBygger.overstyringSatt", { cfg_globalMinViews__: cfg?.globalMinViews ?? MIN_VIEWS_FOR_SIGNIFICANCE_FALLBACK })
      : "Bruker plattform-globalt om ingen front-overstyring er satt."
  }`;
  return (
    <label
      className="flex items-center gap-1.5 text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500"
      data-testid="field-significance-threshold"
      title={titleText}
    >
      <span>Min N · {scopeLabel}</span>
      <input
        type="number"
        inputMode="numeric"
        min={MIN_VIEWS_FOR_SIGNIFICANCE_LIMIT_LO}
        max={MIN_VIEWS_FOR_SIGNIFICANCE_LIMIT_HI}
        step={10}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        disabled={!isSuperadmin || isLoading || isSaving}
        className="w-16 text-[11px] border border-slate-200 rounded px-1.5 py-1 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 normal-case tracking-normal font-sans text-slate-700 disabled:bg-slate-50 disabled:text-slate-500 tabular-nums"
        data-testid="input-significance-threshold"
      />
      {isSuperadmin && (
        <button
          type="button"
          onClick={() => validNumber && onSave(parsed)}
          disabled={!isDirty || isSaving}
          className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-1 rounded border border-violet-300 text-violet-700 hover:bg-violet-50 disabled:opacity-40 disabled:cursor-not-allowed"
          data-testid="btn-save-significance-threshold"
        >
          {"Lagre"}
        </button>
      )}
      {isSuperadmin && hasFrontOverride && (
        <button
          type="button"
          onClick={onClearFrontOverride}
          disabled={isSaving}
          className="text-[10px] font-mono uppercase tracking-wider px-1.5 py-1 rounded border border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
          title={t("landingsBygger.fallTilbakeGlobalt", { cfgglobalMinViewsMIN: cfg?.globalMinViews ?? MIN_VIEWS_FOR_SIGNIFICANCE_FALLBACK })}
          data-testid="btn-clear-significance-front-override"
        >
          Bruk globalt
        </button>
      )}
    </label>
  );
}
