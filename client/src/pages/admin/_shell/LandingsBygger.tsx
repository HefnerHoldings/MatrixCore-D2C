import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ACCENTS, AiInsightRow, Card, NerveShell, StatusPill, innholdNav, useNerveNavSelect } from "./_shell";
import { useCampaignPages, useBlockDefinitions, formatRelative, type CampaignPage } from "@/hooks/useAdminApi";
import { apiRequest } from "@/lib/admin-utils";
import { useToast } from "@/hooks/use-toast";
import type { CampaignPageSection } from "@shared/schema";

const accent = ACCENTS.violet;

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


// Task #482 — Blokk-bibliotek leses nå fra DB (block_definitions),
// ikke som en hardkodet konstant. Definisjoner administreres i
// «Innhold → Blokk-bibliotek»-siden.

type BlockKind = "hero" | "text" | "product" | "usp" | "cta";
type CanvasBlock = { id: string; navn: string; ikon: string; preview: string; kind: BlockKind };

const kanvas: CanvasBlock[] = [
  { id: "1", navn: "Topp-banner",   ikon: "◧", preview: "«Sommer 2026 — bygg din bronse uten sol»",   kind: "hero" },
  { id: "2", navn: "Vitnesbyrd",    ikon: "★", preview: "3 kunde-sitater · Anna B., Marius O., Solveig E.", kind: "text" },
  { id: "3", navn: "Bilde + tekst", ikon: "▤", preview: "«Slik virker Bronze Glow Drops» — produkt-shot",   kind: "product" },
  { id: "4", navn: "Quiz",          ikon: "◇", preview: "4 spørsmål → produkt-anbefaling",            kind: "usp" },
  { id: "5", navn: "CTA",           ikon: "→", preview: "«Kom i gang — fri frakt over 599 kr»",       kind: "cta" },
];

export default function LandingsBygger() {
  const onNavSelect = useNerveNavSelect();
  const goto = (id: string) => () => onNavSelect?.(id, "innhold");
  const pagesQ = useCampaignPages();
  const blocksQ = useBlockDefinitions({ activeOnly: true });
  const bibliotek = useMemo(() => blocksQ.data ?? [], [blocksQ.data]);
  const all = useMemo(() => pagesQ.data ?? [], [pagesQ.data]);
  const drafts = useMemo(() => {
    return [...all]
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 12);
  }, [all]);
  const draftsCount = useMemo(() => all.filter((p) => p.status !== "published" && p.status !== "archived").length, [all]);
  const liveCount = useMemo(() => all.filter((p) => p.status === "published").length, [all]);
  const abPagesCount = useMemo(() => all.filter((p) => p.abVariantOf !== null).length, [all]);
  const [selectedBlockId, setSelectedBlockId] = useState<string>(kanvas[0]!.id);
  const selectedBlock = kanvas.find((b) => b.id === selectedBlockId) ?? kanvas[0]!;
  return (
    <NerveShell
      activeHub="innhold"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["Innhold & SEO", "Landingsside-bygger"]}
      pageTitle="Landingsside-bygger"
      pageSubtitle="Dra-og-slipp-bygger for kampanje-sider — med AI-utfylling og A/B-tester"
      nav={innholdNav("lp")}
      accent={accent}
      headerActions={
        <>
          <button className="text-sm border border-slate-300 rounded-md px-3 py-1.5 hover:bg-slate-50" data-testid="btn-preview-lp">◎ Forhåndsvis</button>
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
        title="Pågående utkast"
        subtitle={pagesQ.isSuccess ? `${draftsCount} sider under arbeid` : "Henter sider…"}
        action={
          <button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-new-draft">+ NY SIDE</button>
        }
      >
        {pagesQ.isLoading && <StateNote testId="state-lp-loading">Henter landingssider…</StateNote>}
        {pagesQ.isError && <StateNote testId="state-lp-error">Kunne ikke hente landingssider: {String((pagesQ.error as Error).message)}</StateNote>}
        {pagesQ.isSuccess && drafts.length === 0 && (
          <StateNote testId="state-lp-empty">Ingen landingssider i databasen ennå.</StateNote>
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {drafts.map((p: CampaignPage) => {
                const s = statusInfo(p.status);
                const isAb = p.abVariantOf !== null;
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
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Card>

      <AiInsightRow
        items={[
          { tone: "mulighet", label: "AI-FORSLAG",   text: "Quiz-blokken konverterer 3,2x bedre enn statisk-tekst på sammenliknbare LP", sub: "Vurder å erstatte «Bilde + tekst» med en quiz-modul — estimert +1,4 pp konvertering.", onClick: goto("abtest"), testId: "ai-lp-0" },
          { tone: "advarsel", label: "MOBIL-SJEKK", text: "Topp-banner-blokken er 1 240 px høy på mobil — over 100 % viewport-høyde", sub: "Reduser bildehøyde eller flytt CTA over folden for å unngå at brukere bouncer.", onClick: goto("rapport"), testId: "ai-lp-1" },
        ]}
      />

      <div className="grid grid-cols-12 gap-4">
        <Card title="Blokk-bibliotek" subtitle="Dra inn på kanvas" className="col-span-3">
          {blocksQ.isLoading && <StateNote testId="state-blocks-loading">Henter blokk-typer…</StateNote>}
          {blocksQ.isError && <StateNote testId="state-blocks-error">Kunne ikke hente blokk-typer.</StateNote>}
          {blocksQ.isSuccess && bibliotek.length === 0 && (
            <StateNote testId="state-blocks-empty">Ingen blokk-typer aktivert. Aktiver dem under «Blokk-bibliotek».</StateNote>
          )}
          {blocksQ.isSuccess && bibliotek.length > 0 && (
            <ul className="space-y-1.5">
              {bibliotek.map((b) => (
                <li
                  key={b.id}
                  className="flex items-start gap-2 px-2 py-2 rounded border border-slate-200 hover:border-slate-300 hover:bg-slate-50 cursor-grab transition"
                  data-testid={`block-library-${b.kind}`}
                >
                  <span className="text-slate-400 text-[12px] font-mono pt-0.5 select-none" aria-hidden="true">≡</span>
                  <div className="w-7 h-7 rounded bg-slate-100 grid place-items-center text-slate-600 text-[14px] shrink-0">{b.icon}</div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] font-semibold text-slate-800 leading-tight">{b.label}</div>
                    <div className="text-[10px] text-slate-500 leading-tight mt-0.5">{b.description}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Sidekanvas — Sommer 2026 LP"
          subtitle="5 blokker valgt · klikk for å redigere"
          className="col-span-6"
          action={<button className={`text-[11px] ${accent.text} font-mono tracking-wider`} data-testid="btn-add-block">+ LEGG TIL BLOKK</button>}
        >
          <ul className="space-y-2">
            {kanvas.map((b, i) => {
              const isActive = b.id === selectedBlockId;
              return (
              <li
                key={b.id}
                className={`relative rounded-md border-2 p-3 transition cursor-pointer ${
                  isActive
                    ? "border-violet-500 bg-violet-50/40 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
                onClick={() => setSelectedBlockId(b.id)}
                data-testid={`canvas-block-${i}`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded grid place-items-center text-[14px] shrink-0 ${isActive ? "bg-violet-500 text-white" : "bg-slate-100 text-slate-600"}`}>
                    {b.ikon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">{b.navn}</span>
                      <span className="text-[10px] font-mono tracking-wider text-slate-400 uppercase">Blokk {i + 1} av {kanvas.length}</span>
                      {isActive && <span className={`text-[10px] font-mono tracking-wider ${accent.text} uppercase`}>● Aktiv</span>}
                    </div>
                    <div className="text-[12px] text-slate-500 truncate mt-0.5">{b.preview}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="w-7 h-7 rounded border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                      disabled={i === 0}
                      data-testid={`btn-block-up-${i}`}
                      aria-label="Flytt opp"
                    >
                      <span className="text-[10px] font-mono">Opp</span>
                    </button>
                    <button
                      className="w-9 h-7 rounded border border-slate-200 grid place-items-center text-slate-500 hover:bg-slate-50 disabled:opacity-30"
                      disabled={i === kanvas.length - 1}
                      data-testid={`btn-block-down-${i}`}
                      aria-label="Flytt ned"
                    >
                      <span className="text-[10px] font-mono">Ned</span>
                    </button>
                    <button
                      className="w-7 h-7 rounded border border-rose-200 grid place-items-center text-rose-500 hover:bg-rose-50"
                      data-testid={`btn-block-delete-${i}`}
                      aria-label="Slett blokk"
                    >
                      !
                    </button>
                  </div>
                </div>
              </li>
              );
            })}
          </ul>
        </Card>

        <Card title="Innstillinger" subtitle="Side + valgt blokk" className="col-span-3">
          <div className="space-y-5 text-sm">
            <div>
              <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500 mb-2">Side-innstillinger</div>
              <div className="space-y-2.5">
                <label className="block" data-testid="field-slug">
                  <span className="text-[11px] text-slate-600 block mb-1">URL-slug</span>
                  <input
                    type="text"
                    defaultValue="/sommer-2026"
                    className="w-full text-[12px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-slug"
                  />
                </label>
                <label className="block" data-testid="field-title-tag">
                  <span className="text-[11px] text-slate-600 block mb-1">Tittel-tag</span>
                  <input
                    type="text"
                    defaultValue="Sommer 2026 — Bronze Glow"
                    className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-title-tag"
                  />
                </label>
                <label className="block" data-testid="field-meta">
                  <span className="text-[11px] text-slate-600 block mb-1">Meta-beskrivelse</span>
                  <textarea
                    rows={2}
                    defaultValue="Bygg en jevn, naturlig brunfarge i sommer — med Bronze Glow Drops og Self-Tan Mousse Light."
                    className="w-full text-[11px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
                    data-testid="input-meta"
                  />
                </label>
                <label className="block" data-testid="field-og">
                  <span className="text-[11px] text-slate-600 block mb-1">OG-bilde</span>
                  <div className="flex items-center gap-2">
                    <div className="w-12 h-8 rounded bg-gradient-to-br from-amber-200 to-orange-400 shrink-0" aria-hidden="true" />
                    <button className="text-[11px] border border-slate-200 rounded px-2 py-1 hover:bg-slate-50" data-testid="btn-upload-og">Bytt</button>
                  </div>
                </label>
                <label className="flex items-center justify-between text-[11px] text-slate-700 pt-1" data-testid="field-ab">
                  <span>A/B-test aktiv</span>
                  <input type="checkbox" defaultChecked className="rounded border-slate-300" data-testid="toggle-ab" />
                </label>
              </div>
            </div>

            <MessageMatchSection />


            <BlockSegmentEditor block={selectedBlock} pages={all} />

          </div>
        </Card>
      </div>
    </NerveShell>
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

// Task #765 / #1121 / #1119 / #1193 — Per-segment editor for alle redigerbare blokker.
// Tre faner (Standard / Returnerende / Abonnent). Datamodellen
// (`CampaignPageSection.contentBySegment` + `landingPageBlock.propsBySegment`
// i storefront-v1) støtter dette for alle blokker; her får UI samme tre
// faner for hero, tekst, produkt, USP og CTA via en gjenbrukbar
// <SegmentTabs>-komponent og en kind→fields-tabell.
//
// Persistens:
// - Hero-blokken lagres mot `campaign_landing_blocks.props_by_segment` i
//   Postgres (#1119) via subscription-campaign-API'et og leveres ut via
//   storefront `/api/storefront/v1/landing/:slug`.
// - Øvrige blokk-kinds (text/product/usp/cta) lagres mot den valgte
//   campaign-page sin `sections[].contentBySegment` (#1193) via
//   `PUT /api/campaign-pages/:id`, slik at variantene følger en
//   bestemt landingsside og deles på tvers av nettlesere/økter.
//   Tomme returning/subscriber-varianter skrives som fravær av
//   overstyring (ikke tom verdi).
type SegmentKey = "anonymous" | "returning" | "subscriber";

type ServerLandingBlock = {
  kind: string;
  position?: number;
  props?: Record<string, unknown> | null;
  styling?: Record<string, unknown> | null;
  propsBySegment?: {
    returning?: Record<string, unknown> | null;
    subscriber?: Record<string, unknown> | null;
  } | null;
};

type SubscriptionCampaignSummary = { id: string; slug: string; name: string; status: string };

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

const DEFAULT_ANONYMOUS_BY_BLOCK_ID: Record<string, Record<string, string>> = {
  "1": {
    title: "Sommer 2026 — bygg din bronse uten sol",
    subtitle: "Bronze Glow Drops + Self-Tan Mousse — testet av Solveig E.",
    image: "https://cdn.eksempel.no/lp/sommer26/hero.jpg",
    ctaLabel: "Bestill nå — fri frakt",
    ctaHref: "/sommer-2026/bestill",
    bg: "#F5E6C8",
  },
  "2": {
    heading: "«Endelig en selvbruning som ikke streker»",
    body: "Tre kunder forteller hvordan Bronze Glow ble en del av kveldsrutinen.",
  },
  "3": {
    heading: "Slik virker Bronze Glow Drops",
    body: "4 dråper i din vanlige fuktighetskrem — utvikler farge over 3–6 timer.",
    image: "https://cdn.eksempel.no/lp/sommer26/product.jpg",
    ctaLabel: "Se produktet",
  },
  "4": {
    heading: "Hvilken bronse passer deg?",
    item1: "4 spørsmål · 30 sekunder",
    item2: "Personlig produkt-anbefaling",
    item3: "10 % rabatt etter quizen",
  },
  "5": {
    heading: "Klar for sommerens bronse?",
    ctaLabel: "Kom i gang — fri frakt over 599 kr",
    ctaHref: "/sommer-2026/bestill",
    bg: "#1F2937",
  },
};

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

function BlockSegmentEditor({ block, pages }: { block: CanvasBlock; pages: CampaignPage[] }) {
  const isHero = block.kind === "hero";
  const fields = FIELDS_BY_KIND[block.kind];
  const empty = useMemo(() => emptyValuesFor(block.kind), [block.kind]);
  const [activeSegment, setActiveSegment] = useState<SegmentKey>("anonymous");

  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Hero-server-state (Task #1119) — knyttet til subscription-campaigns.
  const [campaignId, setCampaignId] = useState<string>("");

  const campaignsQ = useQuery<{ campaigns: SubscriptionCampaignSummary[] }>({
    queryKey: ["admin", "subscription-campaigns"],
    queryFn: () => apiRequest<{ campaigns: SubscriptionCampaignSummary[] }>("/api/admin/subscription-campaigns"),
    enabled: isHero,
  });
  const campaignList = useMemo(() => campaignsQ.data?.campaigns ?? [], [campaignsQ.data]);

  useEffect(() => {
    if (!isHero) return;
    if (campaignId || campaignList.length === 0) return;
    const firstActive = campaignList.find((c) => c.status === "active") ?? campaignList[0];
    if (firstActive) setCampaignId(firstActive.id);
  }, [isHero, campaignId, campaignList]);

  const blocksQ = useQuery<{ blocks: ServerLandingBlock[] }>({
    queryKey: ["admin", "subscription-campaign-blocks", campaignId],
    queryFn: () => apiRequest<{ blocks: ServerLandingBlock[] }>(`/api/admin/subscription-campaigns/${campaignId}/blocks`),
    enabled: isHero && campaignId.length > 0,
  });

  const [serverVariants, setServerVariants] = useState<Record<SegmentKey, Record<string, string>>>({
    anonymous: {}, returning: {}, subscriber: {},
  });
  const [dirty, setDirty] = useState(false);
  const [serverSavedAt, setServerSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (!isHero || !blocksQ.data) return;
    const hero = blocksQ.data.blocks.find((b) => b.kind === "hero");
    setServerVariants({
      anonymous:  readVariantFromUnknown(hero?.props ?? null, fields),
      returning:  readVariantFromUnknown(hero?.propsBySegment?.returning ?? null, fields),
      subscriber: readVariantFromUnknown(hero?.propsBySegment?.subscriber ?? null, fields),
    });
    setDirty(false);
    setServerSavedAt(null);
  }, [isHero, blocksQ.data, fields]);

  const save = useMutation({
    mutationFn: async () => {
      // Sikkerhets-vakt: vi PUT-er hele blocks-arrayet, så vi må ha lest
      // den eksisterende lista først. Uten det kunne et mislykket GET
      // ført til at vi overskrev kampanjen med kun hero-blokken.
      if (!blocksQ.isSuccess || !blocksQ.data) {
        throw new Error("Kan ikke lagre før eksisterende blokker er hentet.");
      }
      const existing = blocksQ.data.blocks;
      const heroIdx = existing.findIndex((b) => b.kind === "hero");
      const heroBlock: ServerLandingBlock = {
        kind: "hero",
        position: heroIdx >= 0 ? (existing[heroIdx].position ?? heroIdx) : 0,
        props: { ...empty, ...serverVariants.anonymous },
        propsBySegment: {
          returning:  isVariantEmpty(serverVariants.returning)  ? null : { ...serverVariants.returning },
          subscriber: isVariantEmpty(serverVariants.subscriber) ? null : { ...serverVariants.subscriber },
        },
      };
      const next: ServerLandingBlock[] = heroIdx >= 0
        ? existing.map((b, i) => (i === heroIdx ? { ...b, ...heroBlock } : b))
        : [heroBlock, ...existing];
      return apiRequest<{ blocks: ServerLandingBlock[] }>(
        `/api/admin/subscription-campaigns/${campaignId}/blocks`,
        { method: "PUT", body: JSON.stringify({ blocks: next }) },
      );
    },
    onSuccess: () => {
      setServerSavedAt(Date.now());
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ["admin", "subscription-campaign-blocks", campaignId] });
      toast({ title: "Hero-varianter lagret" });
    },
    onError: (err) => {
      toast({
        title: "Kunne ikke lagre hero-varianter",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  // Non-hero (Task #1193) — server-state knyttet til en valgt
  // campaign-page sin `sections[].contentBySegment`.
  const [pageId, setPageId] = useState<string>("");
  useEffect(() => {
    if (isHero) return;
    if (pageId || pages.length === 0) return;
    setPageId(pages[0].id);
  }, [isHero, pageId, pages]);

  const pageQueryKey = useMemo(() => ["admin", "campaign-page", pageId] as const, [pageId]);
  const pageQ = useQuery<CampaignPage>({
    queryKey: pageQueryKey,
    queryFn: () => apiRequest<CampaignPage>(`/api/campaign-pages/${pageId}`),
    enabled: !isHero && pageId.length > 0,
  });

  const sectionId = useMemo(() => `block-${block.id}`, [block.id]);

  const [pageVariants, setPageVariants] = useState<Record<SegmentKey, Record<string, string>>>({
    anonymous: {}, returning: {}, subscriber: {},
  });
  const [pageDirty, setPageDirty] = useState(false);
  const [pageSavedAt, setPageSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (isHero) return;
    if (!pageQ.data) return;
    const sec = (pageQ.data.sections ?? []).find((s) => s.id === sectionId);
    setPageVariants({
      anonymous: {
        ...(DEFAULT_ANONYMOUS_BY_BLOCK_ID[block.id] ?? {}),
        ...readVariantFromUnknown(sec?.content ?? null, fields),
      },
      returning:  readVariantFromUnknown(sec?.contentBySegment?.returning ?? null, fields),
      subscriber: readVariantFromUnknown(sec?.contentBySegment?.subscriber ?? null, fields),
    });
    setPageDirty(false);
    setPageSavedAt(null);
  }, [isHero, pageQ.data, sectionId, fields, block.id]);

  const savePage = useMutation({
    mutationFn: async () => {
      if (!pageQ.isSuccess || !pageQ.data) {
        throw new Error("Kan ikke lagre før siden er hentet.");
      }
      const existing: CampaignPageSection[] = pageQ.data.sections ?? [];
      const idx = existing.findIndex((s) => s.id === sectionId);
      const overrides: { returning?: Record<string, unknown>; subscriber?: Record<string, unknown> } = {};
      if (!isVariantEmpty(pageVariants.returning))  overrides.returning  = { ...pageVariants.returning };
      if (!isVariantEmpty(pageVariants.subscriber)) overrides.subscriber = { ...pageVariants.subscriber };
      const newSection: CampaignPageSection = {
        id: sectionId,
        type: block.kind,
        order: idx >= 0 ? existing[idx].order : existing.length,
        content: { ...empty, ...pageVariants.anonymous },
        ...(Object.keys(overrides).length > 0 ? { contentBySegment: overrides } : {}),
      };
      const nextSections: CampaignPageSection[] = idx >= 0
        ? existing.map((s, i) => (i === idx ? newSection : s))
        : [...existing, newSection];

      // Optimistisk oppdatering: skriv inn direkte i React Query-cachen
      // og rull tilbake på feil.
      const previous = queryClient.getQueryData<CampaignPage>(pageQueryKey);
      if (previous) {
        queryClient.setQueryData<CampaignPage>(pageQueryKey, { ...previous, sections: nextSections });
      }
      try {
        return await apiRequest<CampaignPage>(`/api/campaign-pages/${pageId}`, {
          method: "PUT",
          body: JSON.stringify({ sections: nextSections }),
        });
      } catch (err) {
        if (previous) queryClient.setQueryData(pageQueryKey, previous);
        throw err;
      }
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<CampaignPage>(pageQueryKey, updated);
      setPageSavedAt(Date.now());
      setPageDirty(false);
      toast({ title: `${block.navn}-varianter lagret` });
    },
    onError: (err) => {
      toast({
        title: `Kunne ikke lagre ${block.navn.toLowerCase()}-varianter`,
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    },
  });

  // Beregn aktive felt-verdier + fallback-status per segment.
  let segmentValues: Record<string, string>;
  let isFallback: boolean;
  if (isHero) {
    const v = serverVariants[activeSegment] ?? {};
    segmentValues = { ...empty, ...v };
    isFallback = activeSegment !== "anonymous" && isVariantEmpty(v);
  } else {
    const v = pageVariants[activeSegment] ?? {};
    segmentValues = { ...empty, ...v };
    isFallback = activeSegment !== "anonymous" && isVariantEmpty(v);
  }

  const tab = SEGMENT_TABS.find((t) => t.key === activeSegment)!;

  function update(fieldKey: string, value: string) {
    if (isHero) {
      setServerVariants((prev) => ({
        ...prev,
        [activeSegment]: { ...prev[activeSegment], [fieldKey]: value },
      }));
      setDirty(true);
    } else {
      setPageVariants((prev) => ({
        ...prev,
        [activeSegment]: { ...prev[activeSegment], [fieldKey]: value },
      }));
      setPageDirty(true);
    }
  }

  const noCampaigns = isHero && campaignsQ.isSuccess && campaignList.length === 0;
  const blocksLoading = isHero && campaignId.length > 0 && blocksQ.isLoading;
  const blocksFailed = isHero && campaignId.length > 0 && blocksQ.isError;
  const blocksReady = isHero && campaignId.length > 0 && blocksQ.isSuccess;

  const noPages = !isHero && pages.length === 0;
  const pageLoading = !isHero && pageId.length > 0 && pageQ.isLoading;
  const pageFailed = !isHero && pageId.length > 0 && pageQ.isError;
  const pageReady = !isHero && pageId.length > 0 && pageQ.isSuccess;

  // Vi må ha lest gjeldende blokk-/seksjons-liste før vi tillater
  // redigering; ellers kan en PUT etter et mislykket GET overskrive
  // andre blokker/seksjoner.
  const disableInputs = isHero ? !blocksReady : !pageReady;
  const dirtyFlag = isHero ? dirty : pageDirty;
  const savedAt = isHero ? serverSavedAt : pageSavedAt;

  return (
    <div className="border-t border-slate-100 pt-4" data-testid={`section-block-segment-editor-${block.id}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">
          {block.navn}-blokk · varianter per segment
          {savedAt !== null && !dirtyFlag && <span className="ml-2 text-emerald-600 normal-case tracking-normal" data-testid={`text-block-saved-${block.id}`}>lagret</span>}
          {dirtyFlag && <span className="ml-2 text-amber-600 normal-case tracking-normal" data-testid={`text-block-dirty-${block.id}`}>ulagrede endringer</span>}
        </div>
      </div>

      {!isHero && (
        <>
          <label className="block mb-2" data-testid={`field-block-page-${block.id}`}>
            <span className="text-[11px] text-slate-600 block mb-1">Landingsside</span>
            <select
              value={pageId}
              onChange={(e) => setPageId(e.target.value)}
              disabled={noPages}
              className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:opacity-60"
              data-testid={`select-block-page-${block.id}`}
            >
              {noPages && <option>Ingen landingssider ennå</option>}
              {pages.map((p) => (
                <option key={p.id} value={p.id} data-testid={`option-block-page-${block.id}-${p.id}`}>
                  {p.title} · /{p.slug}{p.status !== "published" ? ` (${p.status})` : ""}
                </option>
              ))}
            </select>
          </label>

          {pageFailed && (
            <div className="text-[11px] text-rose-600 mb-2" data-testid={`text-block-page-error-${block.id}`}>
              Kunne ikke hente siden: {String((pageQ.error as Error).message)}
            </div>
          )}
          {pageLoading && (
            <div className="text-[11px] text-slate-500 mb-2" data-testid={`text-block-page-loading-${block.id}`}>Henter side…</div>
          )}
        </>
      )}

      {isHero && (
        <>
          <label className="block mb-2" data-testid="field-hero-campaign">
            <span className="text-[11px] text-slate-600 block mb-1">Kampanje</span>
            <select
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              disabled={campaignsQ.isLoading || noCampaigns}
              className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:opacity-60"
              data-testid="select-hero-campaign"
            >
              {campaignsQ.isLoading && <option>Henter kampanjer…</option>}
              {noCampaigns && <option>Ingen abonnementskampanjer ennå</option>}
              {campaignList.map((c) => (
                <option key={c.id} value={c.id} data-testid={`option-hero-campaign-${c.id}`}>
                  {c.name} · /{c.slug}{c.status !== "active" ? ` (${c.status})` : ""}
                </option>
              ))}
            </select>
          </label>

          {campaignsQ.isError && (
            <div className="text-[11px] text-rose-600 mb-2" data-testid="text-hero-campaigns-error">
              Kunne ikke hente kampanjer: {String((campaignsQ.error as Error).message)}
            </div>
          )}
          {blocksQ.isError && (
            <div className="text-[11px] text-rose-600 mb-2" data-testid="text-hero-blocks-error">
              Kunne ikke hente blokker: {String((blocksQ.error as Error).message)}
            </div>
          )}
          {blocksLoading && (
            <div className="text-[11px] text-slate-500 mb-2" data-testid="text-hero-blocks-loading">Henter hero-blokk…</div>
          )}
        </>
      )}

      <SegmentTabs active={activeSegment} onChange={setActiveSegment} testIdPrefix={`block-segment-${block.id}`} />

      <div className="text-[11px] text-slate-500 mb-3" data-testid={`text-block-helper-${block.id}-${activeSegment}`}>{tab.helper}</div>

      {isFallback && (
        <div className="text-[11px] text-amber-700 mb-3 p-2 bg-amber-50 border border-amber-100 rounded" data-testid={`note-block-fallback-${block.id}`}>
          Tom variant — besøkere i dette segmentet vil se «Standard»-varianten. Lagres som fravær av overstyring.
        </div>
      )}

      <div className="space-y-2.5">
        {fields.map((f) => {
          const value = segmentValues[f.key] ?? "";
          const isRequired = activeSegment === "anonymous" && (f.key === "title" || f.key === "heading");
          const baseClass = `w-full ${f.mono ? "text-[11px] font-mono" : "text-[12px]"} border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500 disabled:bg-slate-50`;
          return (
            <label className="block" key={f.key} data-testid={`field-block-${block.id}-${f.key}-${activeSegment}`}>
              <span className="text-[11px] text-slate-600 block mb-1">{f.label}{isRequired ? " *" : ""}</span>
              {f.type === "textarea" ? (
                <textarea
                  rows={3}
                  value={value}
                  onChange={(e) => update(f.key, e.target.value)}
                  placeholder={f.placeholder}
                  disabled={disableInputs}
                  className={baseClass}
                  data-testid={`input-block-${block.id}-${f.key}-${activeSegment}`}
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
                    data-testid={`input-block-${block.id}-${f.key}-${activeSegment}`}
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
                  data-testid={`input-block-${block.id}-${f.key}-${activeSegment}`}
                />
              )}
            </label>
          );
        })}
      </div>

      {isHero ? (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => save.mutate()}
            disabled={!blocksReady || save.isPending || !dirty || blocksFailed}
            className={`text-[12px] ${accent.bg} text-white rounded px-3 py-1.5 disabled:opacity-50`}
            data-testid="button-hero-save"
          >
            {save.isPending ? "Lagrer…" : "Lagre hero-varianter"}
          </button>
        </div>
      ) : (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={() => savePage.mutate()}
            disabled={!pageReady || savePage.isPending || !pageDirty || pageFailed}
            className={`text-[12px] ${accent.bg} text-white rounded px-3 py-1.5 disabled:opacity-50`}
            data-testid={`button-block-save-${block.id}`}
          >
            {savePage.isPending ? "Lagrer…" : `Lagre ${block.navn.toLowerCase()}-varianter`}
          </button>
        </div>
      )}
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
          <div className="text-[11px] text-slate-500">Match hero/CTA mot UTM fra kampanjen som sendte besøkeren hit.</div>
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
            Ingen regler ennå — alle besøkende ser standard hero.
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
                Slett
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
