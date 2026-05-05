import { useEffect, useMemo, useState } from "react";
import { ACCENTS, AiInsightRow, Card, NerveShell, StatusPill, innholdNav, useNerveNavSelect } from "./_shell";
import { useCampaignPages, useBlockDefinitions, formatRelative, type CampaignPage } from "@/hooks/useAdminApi";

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

type CanvasBlock = { id: string; navn: string; ikon: string; preview: string; aktiv?: boolean };

const kanvas: CanvasBlock[] = [
  { id: "1", navn: "Topp-banner", ikon: "◧", preview: "«Sommer 2026 — bygg din bronse uten sol»",    aktiv: true },
  { id: "2", navn: "Vitnesbyrd",  ikon: "★", preview: "3 kunde-sitater · Anna B., Marius O., Solveig E." },
  { id: "3", navn: "Bilde + tekst", ikon: "▤", preview: "«Slik virker Bronze Glow Drops» — produkt-shot" },
  { id: "4", navn: "Quiz",        ikon: "◇", preview: "4 spørsmål → produkt-anbefaling" },
  { id: "5", navn: "CTA",         ikon: "→", preview: "«Kom i gang — fri frakt over 599 kr»" },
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
            {kanvas.map((b, i) => (
              <li
                key={b.id}
                className={`relative rounded-md border-2 p-3 transition ${
                  b.aktiv
                    ? "border-violet-500 bg-violet-50/40 shadow-sm"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
                data-testid={`canvas-block-${i}`}
              >
                <div className="flex items-center gap-3">
                  <div className={`w-8 h-8 rounded grid place-items-center text-[14px] shrink-0 ${b.aktiv ? "bg-violet-500 text-white" : "bg-slate-100 text-slate-600"}`}>
                    {b.ikon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">{b.navn}</span>
                      <span className="text-[10px] font-mono tracking-wider text-slate-400 uppercase">Blokk {i + 1} av {kanvas.length}</span>
                      {b.aktiv && <span className={`text-[10px] font-mono tracking-wider ${accent.text} uppercase`}>● Aktiv</span>}
                    </div>
                    <div className="text-[12px] text-slate-500 truncate mt-0.5">{b.preview}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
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

                {b.aktiv && (
                  <div className="mt-3 pt-3 border-t border-violet-200 grid grid-cols-3 gap-3 text-[11px]">
                    <div>
                      <div className="text-[9px] tracking-[0.15em] uppercase font-mono text-slate-500">Bakgrunn</div>
                      <div className="font-medium text-slate-800 mt-0.5">Bilde + gradient</div>
                    </div>
                    <div>
                      <div className="text-[9px] tracking-[0.15em] uppercase font-mono text-slate-500">CTA</div>
                      <div className="font-medium text-slate-800 mt-0.5">«Bestill nå»</div>
                    </div>
                    <div>
                      <div className="text-[9px] tracking-[0.15em] uppercase font-mono text-slate-500">Link</div>
                      <div className="font-mono text-slate-600 mt-0.5 truncate">/sommer-2026/bestill</div>
                    </div>
                  </div>
                )}
              </li>
            ))}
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


            <HeroSegmentEditor />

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

// Task #765 — Per-segment hero-editor i landings-byggeren.
// Tre faner (Standard / Returnerende / Abonnent) hver med sitt eget sett
// hero-felter (tittel, undertittel, bilde, CTA-tekst, CTA-link, BG-farge).
// Bytter du fane skal verdiene fra forrige fane bli stående — derfor
// holder vi alle tre variantene i én state-record og lagrer hele settet
// til localStorage på hver edit. Server-persistens kobles til når
// LandingsBygger-skjemaet får ekte campaign-page-IDer (kontrakten i
// shared/contracts/storefront-v1.ts og sections-typen i marketing.ts er
// allerede utvidet med propsBySegment / contentBySegment).
type HeroSegmentKey = "anonymous" | "returning" | "subscriber";
type HeroVariant = {
  title: string;
  subtitle: string;
  image: string;
  ctaLabel: string;
  ctaHref: string;
  bg: string;
};
type HeroVariants = Record<HeroSegmentKey, HeroVariant>;

const HERO_SEGMENT_TABS: Array<{ key: HeroSegmentKey; label: string; helper: string }> = [
  { key: "anonymous",  label: "Standard",      helper: "Vises til alle nye / utlogga besøkende. Påkrevd." },
  { key: "returning",  label: "Returnerende",  helper: "Vises til kunder som har handlet før. Faller tilbake til Standard hvis tom." },
  { key: "subscriber", label: "Abonnent",      helper: "Vises til aktive abonnenter. Faller tilbake til Standard hvis tom." },
];

const HERO_VARIANTS_STORAGE_KEY = "landings:heroVariants:v1";
const DEFAULT_HERO_VARIANTS: HeroVariants = {
  anonymous: {
    title: "Sommer 2026 — bygg din bronse uten sol",
    subtitle: "Bronze Glow Drops + Self-Tan Mousse — testet av Solveig E.",
    image: "https://cdn.eksempel.no/lp/sommer26/hero.jpg",
    ctaLabel: "Bestill nå — fri frakt",
    ctaHref: "/sommer-2026/bestill",
    bg: "#F5E6C8",
  },
  returning: {
    title: "",
    subtitle: "",
    image: "",
    ctaLabel: "",
    ctaHref: "",
    bg: "",
  },
  subscriber: {
    title: "",
    subtitle: "",
    image: "",
    ctaLabel: "",
    ctaHref: "",
    bg: "",
  },
};

function HeroSegmentEditor() {
  const [variants, setVariants] = useState<HeroVariants>(() => {
    if (typeof window === "undefined") return DEFAULT_HERO_VARIANTS;
    try {
      const raw = window.localStorage.getItem(HERO_VARIANTS_STORAGE_KEY);
      if (!raw) return DEFAULT_HERO_VARIANTS;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return DEFAULT_HERO_VARIANTS;
      return {
        anonymous:  { ...DEFAULT_HERO_VARIANTS.anonymous,  ...(parsed.anonymous  ?? {}) },
        returning:  { ...DEFAULT_HERO_VARIANTS.returning,  ...(parsed.returning  ?? {}) },
        subscriber: { ...DEFAULT_HERO_VARIANTS.subscriber, ...(parsed.subscriber ?? {}) },
      } as HeroVariants;
    } catch {
      return DEFAULT_HERO_VARIANTS;
    }
  });
  const [activeSegment, setActiveSegment] = useState<HeroSegmentKey>("anonymous");
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(HERO_VARIANTS_STORAGE_KEY, JSON.stringify(variants));
      setSavedAt(Date.now());
    } catch { /* swallow quota / private-mode errors */ }
  }, [variants]);

  function update(field: keyof HeroVariant, value: string) {
    setVariants((prev) => ({
      ...prev,
      [activeSegment]: { ...prev[activeSegment], [field]: value },
    }));
  }

  const v = variants[activeSegment];
  const tab = HERO_SEGMENT_TABS.find((t) => t.key === activeSegment)!;
  const fallbackTo = activeSegment !== "anonymous" && !v.title.trim() ? variants.anonymous : null;

  return (
    <div className="border-t border-slate-100 pt-4" data-testid="section-hero-segment-editor">
      <div className="flex items-center justify-between mb-2">
        <div className="text-[10px] tracking-[0.15em] uppercase font-mono text-slate-500">
          Topp-banner-blokk · varianter per segment
          {savedAt !== null && <span className="ml-2 text-emerald-600 normal-case tracking-normal" data-testid="text-hero-saved">lagret</span>}
        </div>
      </div>

      <div className="flex gap-1 mb-2 border border-slate-200 rounded p-0.5 bg-slate-50" role="tablist" data-testid="tabs-hero-segment">
        {HERO_SEGMENT_TABS.map((t) => {
          const isActive = activeSegment === t.key;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveSegment(t.key)}
              className={`flex-1 text-[11px] font-medium rounded px-2 py-1 transition ${
                isActive ? "bg-white text-violet-700 shadow-sm" : "text-slate-600 hover:text-slate-800"
              }`}
              data-testid={`tab-hero-segment-${t.key}`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div className="text-[11px] text-slate-500 mb-3" data-testid={`text-hero-helper-${activeSegment}`}>{tab.helper}</div>

      {fallbackTo && (
        <div className="text-[11px] text-amber-700 mb-3 p-2 bg-amber-50 border border-amber-100 rounded" data-testid="note-hero-fallback">
          Tom variant — besøkere i dette segmentet vil se «Standard»-varianten («{fallbackTo.title}»).
        </div>
      )}

      <div className="space-y-2.5">
        <label className="block" data-testid={`field-hero-title-${activeSegment}`}>
          <span className="text-[11px] text-slate-600 block mb-1">Tittel{activeSegment === "anonymous" ? " *" : ""}</span>
          <input
            type="text"
            value={v.title}
            onChange={(e) => update("title", e.target.value)}
            className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
            data-testid={`input-hero-title-${activeSegment}`}
          />
        </label>
        <label className="block" data-testid={`field-hero-sub-${activeSegment}`}>
          <span className="text-[11px] text-slate-600 block mb-1">Undertittel</span>
          <input
            type="text"
            value={v.subtitle}
            onChange={(e) => update("subtitle", e.target.value)}
            className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
            data-testid={`input-hero-sub-${activeSegment}`}
          />
        </label>
        <label className="block" data-testid={`field-hero-image-${activeSegment}`}>
          <span className="text-[11px] text-slate-600 block mb-1">Bilde-URL</span>
          <input
            type="text"
            value={v.image}
            onChange={(e) => update("image", e.target.value)}
            className="w-full text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
            data-testid={`input-hero-image-${activeSegment}`}
          />
        </label>
        <label className="block" data-testid={`field-hero-cta-${activeSegment}`}>
          <span className="text-[11px] text-slate-600 block mb-1">CTA-tekst</span>
          <input
            type="text"
            value={v.ctaLabel}
            onChange={(e) => update("ctaLabel", e.target.value)}
            className="w-full text-[12px] border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
            data-testid={`input-hero-cta-${activeSegment}`}
          />
        </label>
        <label className="block" data-testid={`field-hero-link-${activeSegment}`}>
          <span className="text-[11px] text-slate-600 block mb-1">CTA-link</span>
          <input
            type="text"
            value={v.ctaHref}
            onChange={(e) => update("ctaHref", e.target.value)}
            className="w-full text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
            data-testid={`input-hero-link-${activeSegment}`}
          />
        </label>
        <label className="block" data-testid={`field-hero-bg-${activeSegment}`}>
          <span className="text-[11px] text-slate-600 block mb-1">Bakgrunns-farge</span>
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded border border-slate-300 shrink-0" style={{ background: v.bg || "transparent" }} aria-hidden="true" />
            <input
              type="text"
              value={v.bg}
              onChange={(e) => update("bg", e.target.value)}
              placeholder="#F5E6C8"
              className="flex-1 text-[11px] font-mono border border-slate-200 rounded px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-violet-500"
              data-testid={`input-hero-bg-${activeSegment}`}
            />
          </div>
        </label>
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
