// Task #783 — Katalog over admin-hubs som kan skrus av/på.
//
// Default `on` for superadmin, men UI-en kan skjule hub-en for vanlige
// brukere når toggle er off / krever oppsett. Hubs som er off blir også
// filtrert bort fra venstremenyen i `_shell.tsx`.

export interface AdminModuleMeta {
  /** Stabil nøkkel — `hub:<id>` så det er lett å skille fra side-keys. */
  key: string;
  /** Synlig navn i Funksjoner-fanen og venstremeny. */
  label: string;
  /** Kort forklaring av hva hub-en inneholder. */
  description: string;
  /** Hub-id slik den brukes i admin-shell-en (`HubKey`). */
  hubId: "matrixcore" | "nettbutikk" | "innhold" | "marked" | "koblinger";
  /** Default-mode når ingen rad finnes. */
  defaultEnabled: boolean;
  /**
   * Setup-nøkler som må være oppfylt før hub-en kan aktiveres. Sjekkes
   * server-side i `applyToggleUpdates`. Tom liste = ingen forutsetninger.
   * Eksempler: `loyalty.program_configured`, `partner.portal_branding`.
   */
  requiresSetupKeys?: ReadonlyArray<string>;
}

export const ADMIN_MODULE_CATALOG: ReadonlyArray<AdminModuleMeta> = [
  {
    key: "hub:matrix-core",
    label: "MatrixCore",
    description: "Drift, organisasjon og plattform-konfigurasjon.",
    hubId: "matrixcore",
    defaultEnabled: true,
  },
  {
    key: "hub:nettbutikk",
    label: "Nettbutikk",
    description: "Produkter, ordrer, betaling og lager.",
    hubId: "nettbutikk",
    defaultEnabled: true,
  },
  {
    key: "hub:innhold",
    label: "Innhold & SEO",
    description: "Artikler, sider, brandbook og innholds-AI.",
    hubId: "innhold",
    defaultEnabled: true,
  },
  {
    key: "hub:marked",
    label: "Markedsføring",
    description: "Annonser, kampanjer, segmenter og attribusjon.",
    hubId: "marked",
    defaultEnabled: true,
  },
  {
    key: "hub:koblinger",
    label: "Koblinger",
    description: "Tracking, integrasjoner og eksterne kontoer.",
    hubId: "koblinger",
    defaultEnabled: true,
  },
  {
    key: "hub:lojalitet",
    label: "Lojalitet",
    description: "Lojalitets-program, poeng og belønnings-stiger.",
    hubId: "nettbutikk",
    defaultEnabled: false,
    requiresSetupKeys: ["loyalty.program_configured"],
  },
  {
    // Task #823 — system-bredt feature-toggle som styrer hele inntekts-prognose-
    // modulen (admin-side, API-routes og nattlig scheduler-jobb). Default off;
    // krever superadmin-aktivering før første snapshot kan genereres.
    key: "income_forecast",
    label: "Inntekts-prognose",
    description: "30/60/90-dagers omsetnings-prognose med AI-tolkning. Default off — superadmin må aktivere første gang.",
    hubId: "matrixcore",
    defaultEnabled: false,
  },
  {
    key: "hub:partner",
    label: "Partner",
    description: "Affiliate-/partner-portal og avtaler.",
    hubId: "marked",
    defaultEnabled: false,
    requiresSetupKeys: ["partner.portal_configured"],
  },
];

export type AdminModuleKey = (typeof ADMIN_MODULE_CATALOG)[number]["key"];
