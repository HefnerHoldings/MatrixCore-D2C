import { Link } from "wouter";

import { useTranslation } from "react-i18next";
export interface HubTab {
  id: string;
  label: string;
  href: string;
}

export function HubTabs({
  activeId,
  tabs,
  ariaLabel = "Hub-faner",
}: {
  activeId: string;
  tabs: HubTab[];
  ariaLabel?: string;
}) {
  // Hver "fane" er en egen URL — derfor er semantikken navigasjon, ikke en
  // ARIA-tabwidget. Aktiv lenke markeres med aria-current="page" slik at
  // skjermlesere annonserer den som gjeldende side.
  return (
    <nav
      className="flex items-center gap-1 border-b border-slate-200 -mt-2 mb-4 overflow-x-auto"
      data-testid="hub-tabs"
      aria-label={ariaLabel}
    >
      {tabs.map((t) => {
        const active = t.id === activeId;
        return (
          <Link
            key={t.id}
            href={t.href}
            className={`px-4 py-2 text-[12px] font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
              active
                ? "border-blue-600 text-blue-700"
                : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
            }`}
            data-testid={`tab-hub-${t.id}`}
            aria-current={active ? "page" : undefined}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const ORDRE_HUB_TABS: HubTab[] = [
  { id: "ordre", label: "Ordre", href: "/admin/nettbutikk/ordre" },
  { id: "ref", label: "Refusjoner & returer", href: "/admin/nettbutikk/ref" },
];

export const RABATT_HUB_TABS: HubTab[] = [
  { id: "rabatt", label: "Rabatt-koder", href: "/admin/nettbutikk/rabatt" },
  // Task #1966 — Batch-generering + LTV-rapport (R-4).
  { id: "rabatt-batch", label: "Batch-generering", href: "/admin/nettbutikk/rabatt-batch" },
  { id: "rabatt-ltv", label: "LTV-rapport", href: "/admin/nettbutikk/rabatt-ltv" },
  { id: "gavekort", label: "Gavekort-design", href: "/admin/nettbutikk/gavekort" },
  { id: "gavekort-saldo", label: "Gavekort-saldo", href: "/admin/nettbutikk/gavekort-saldo" },
  // Task #946 — Påminnelses-tekst og terskler for utløpende gavekort.
  { id: "gavekort-paminnelser", label: "Påminnelser", href: "/admin/nettbutikk/gavekort-paminnelser" },
];

export const ABO_HUB_TABS: HubTab[] = [
  { id: "abo", label: "Kunder", href: "/admin/nettbutikk/abo" },
  // Task #3142 — MRR-dashboard med Activation/Expansion/Contraction.
  { id: "abo-mrr", label: "MRR-dashboard", href: "/admin/nettbutikk/abo-mrr" },
  // Task #3144 — Revenue Action Queue + Customer Health.
  { id: "revenue-senter", label: "Revenue-senter", href: "/admin/nettbutikk/revenue-senter" },
  { id: "abo-kampanjer", label: "Abo-kampanjer", href: "/admin/nettbutikk/abo-kampanjer" },
  { id: "abo-planer", label: "Abo-planer", href: "/admin/nettbutikk/abo-planer" },
  // Task #M-3 — delte plan-maler + multi-abo-rabatt-regler
  { id: "abo-maler", label: "Maler & multi-rabatt", href: "/admin/nettbutikk/abo-maler" },
  // Task #1661 — Re-bestillings-invitasjoner flyttet inn som fane på
  // Abonnementer-flaten (var tidligere egen sidebar-rad under SERVICE).
  { id: "rebestillings-invitasjoner", label: "Re-bestillings-invitasjoner", href: "/admin/nettbutikk/rebestillings-invitasjoner" },
];

// Task #966 Fase 2 — Svindel-hub samler tidligere "Svindel-senter" (SALG) +
// "Review-kø" + "Adferds-profiler" + "Signaturer" (RISIKO).
export const SVINDEL_HUB_TABS: HubTab[] = [
  { id: "svindel", label: "Svindel-senter", href: "/admin/nettbutikk/svindel" },
  { id: "review", label: "Review-kø", href: "/admin/nettbutikk/review" },
  { id: "fraud-profiles", label: "Adferds-profiler", href: "/admin/nettbutikk/fraud-profiles" },
  { id: "fraud-signatures", label: "Signaturer", href: "/admin/nettbutikk/fraud-signatures" },
];

// Task #1662 — Innhold/Produksjon-hub: tidligere "Generering-kø" + "Til
// review" som to sidebar-rader. URL-ene bevares slik at gamle bookmarks
// virker — `?filter=ko/review` styrer rader på Artikler-siden.
export const INNHOLD_PRODUKSJON_HUB_TABS: HubTab[] = [
  // `?filter=…` er nødvendig fordi Artikler-siden leser visning kun fra
  // search-params (parseFilter). Path-segmentet alene treffer rute-mappen
  // til samme komponent, men uten filter ender vi på "alle" — som
  // skjuler fane-baren og bryter Produksjon-flyten.
  { id: "ko",     label: "Kø",     href: "/admin/innhold/ko?filter=ko" },
  { id: "review", label: "Review", href: "/admin/innhold/review?filter=review" },
];

// Task #1662 — Innhold/Blokker-hub: tidligere "Blokk-bibliotek" (data-
// drevne blokk-varianter) + "Blokk-galleri" (mockup-preview-ruter) som
// to sidebar-rader. Sidene gjør forskjellige ting og bevares som faner.
export const INNHOLD_BLOKKER_HUB_TABS: HubTab[] = [
  { id: "blokker",       label: "Bibliotek", href: "/admin/innhold/blokker" },
  { id: "blokk-galleri", label: "Galleri",   href: "/admin/innhold/blokk-galleri" },
];

// Task #966 Fase 2 — Avstemming-hub samler PSP-avstemming + Bank-matching.
export const AVSTEMMING_HUB_TABS: HubTab[] = [
  { id: "avstemming", label: "PSP-avstemming", href: "/admin/nettbutikk/avstemming" },
  { id: "regnskap-import", label: "Bank-matching", href: "/admin/nettbutikk/regnskap-import" },
];

// Task #966 Fase 2 — Lager-hub samler Lager + Innkjøps-ordrer + Pris-import.
// Bundles & kit forblir egen rad (produkt-konstruksjon, ikke forsyning).
// Task #1661 — Tomt-snart-prognose flyttet inn som fane (var egen sidebar-rad).
export const LAGER_HUB_TABS: HubTab[] = [
  { id: "lager", label: "Lager", href: "/admin/nettbutikk/lager" },
  { id: "innkjop", label: "Innkjøps-ordrer", href: "/admin/nettbutikk/innkjop" },
  { id: "pris-import", label: "Pris-import", href: "/admin/nettbutikk/pris-import" },
  { id: "tomt-snart", label: "Tomt-snart-prognose", href: "/admin/nettbutikk/tomt-snart" },
];

// Task #1661 — Økonomi-detaljer-hub samler de fem dyptliggende økonomi-
// flatene (Avstemming, Tvister, Inkasso, MVA per land, Delbetaling og
// senere) som faner. Fakturaer + Regnskap forblir egne sidebar-rader siden
// de brukes ofte. URL-ene består — fanene er deep-linkbare aliaser for de
// eksisterende sidene under /admin/nettbutikk/<slug>.
export const OKONOMI_HUB_TABS: HubTab[] = [
  { id: "avstemming", label: "Avstemming", href: "/admin/nettbutikk/avstemming" },
  { id: "tvister", label: "Tvister", href: "/admin/nettbutikk/tvister" },
  { id: "inkasso", label: "Inkasso", href: "/admin/nettbutikk/inkasso" },
  { id: "mva-land", label: "MVA per land", href: "/admin/nettbutikk/mva-land" },
  { id: "bnpl", label: "Delbetaling og senere", href: "/admin/nettbutikk/bnpl" },
];

// Task #1660 — MatrixCore IA-rydding. Sidebaren er konsolidert fra 40+ valg
// til ~12, og relaterte sider grupperes nå som faner inne på én "huvud"-side
// per arbeidsflate. URL-ene består — fanene er bare deep-linkbare aliaser
// for de eksisterende sidene under /admin/matrixcore/<slug>.

export const AUTOMATISERING_HUB_TABS: HubTab[] = [
  { id: "auto", label: "Automatiseringer", href: "/admin/matrixcore/auto" },
  { id: "autobygger", label: "Bygger", href: "/admin/matrixcore/autobygger" },
  { id: "workflows", label: "Workflows", href: "/admin/matrixcore/workflows" },
];

export const AI_SENTER_HUB_TABS: HubTab[] = [
  { id: "ai", label: "Assistent", href: "/admin/matrixcore/ai" },
  { id: "ai-stemme", label: "Stemme", href: "/admin/matrixcore/ai-stemme" },
  { id: "ai-pol", label: "Policies", href: "/admin/matrixcore/ai-pol" },
  { id: "ai-prompts", label: "Prompts", href: "/admin/matrixcore/ai-prompts" },
  { id: "mcp-klienter", label: "MCP-klienter", href: "/admin/matrixcore/mcp-klienter" },
  { id: "annonse-dna", label: "Annonse-DNA", href: "/admin/matrixcore/annonse-dna" },
];

export const RAPPORTER_HUB_TABS: HubTab[] = [
  { id: "rapport", label: "Rapport-bygger", href: "/admin/matrixcore/rapport" },
  { id: "regnskap-rapport", label: "Regnskap", href: "/admin/matrixcore/regnskap-rapport" },
  { id: "nattrapporter", label: "Natt-rapporter", href: "/admin/matrixcore/nattrapporter" },
  { id: "inntekts-prognose", label: "Inntekts-prognose", href: "/admin/matrixcore/inntekts-prognose" },
];

export const ORG_HUB_TABS: HubTab[] = [
  { id: "org-profil", label: "Profil", href: "/admin/matrixcore/org-profil" },
  { id: "dom-lok", label: "Domener & lokaler", href: "/admin/matrixcore/dom-lok" },
  { id: "domene-providere", label: "Domeneleverandører", href: "/admin/matrixcore/domene-providere" },
  { id: "sso", label: "SSO & MFA", href: "/admin/matrixcore/sso" },
  { id: "team", label: "Team & roller", href: "/admin/matrixcore/team" },
  { id: "fakt-abo", label: "Faktura & abonnement", href: "/admin/matrixcore/fakt-abo" },
  { id: "audit", label: "Audit-logg", href: "/admin/matrixcore/audit" },
  { id: "tilgang-logg", label: "Tilgangs-logg", href: "/admin/matrixcore/tilgang-logg" },
  { id: "gdpr", label: "GDPR-saker", href: "/admin/matrixcore/gdpr" },
];

export const FUNKSJONER_HUB_TABS: HubTab[] = [
  { id: "funksjoner", label: "Alle funksjoner", href: "/admin/matrixcore/funksjoner" },
  { id: "funksjoner-per-front", label: "Per front", href: "/admin/matrixcore/funksjoner-per-front" },
];

// Task #1663 — Markedsføring → Innsikt-rydding. "Tilfredshet" wrapper
// Oppsett-dashbordet (TilfredshetsUndersokelse) og rapporten
// (TilfredshetsRapport) som faner; "Undersøkelser" wrapper bygger,
// status og godkjennings-kø. URL-ene består — fanene er bare deep-
// linkbare aliaser som rendrer hver sin eksisterende side.
export const TILFREDSHET_HUB_TABS: HubTab[] = [
  { id: "tilfredshet", label: "Oppsett", href: "/admin/marked/tilfredshet" },
  { id: "tilfredshets-rapport", label: "Rapport", href: "/admin/marked/tilfredshets-rapport" },
];

export const UNDERSOKELSER_HUB_TABS: HubTab[] = [
  { id: "undersokelser", label: "Bygger", href: "/admin/marked/undersokelser" },
  { id: "und-status", label: "Status", href: "/admin/marked/und-status" },
  { id: "godkjennings-ko", label: "Godkjennings-kø", href: "/admin/marked/godkjennings-ko" },
];
