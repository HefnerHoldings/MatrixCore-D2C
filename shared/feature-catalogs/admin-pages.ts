// Task #783 — Katalog over enkelt admin-sider som kan skrus av/på.
//
// Vi fokuserer her på tunge / ikke-alle-trenger-sider. Default `off` for
// vanlige brukere, `on` for superadmin. Siden mappes mot `_routes.ts`-
// nøkkelen slik at venstremenyen kan filtrere ut elementer som er off.

export interface AdminPageMeta {
  /** `page:<route-id>` — stabil og lett å filtrere mot menyen. */
  key: string;
  /** Synlig navn i Funksjoner-fanen. */
  label: string;
  /** Kort forklaring. */
  description: string;
  /** Menyens "id" i `_shell.tsx` (matcher `_routes.ts`-keyen). */
  menuId: string;
  /** Default `false` — krever bevisst aktivering. */
  defaultEnabled: boolean;
  /** Setup-nøkler som må være oppfylt før siden kan aktiveres. */
  requiresSetupKeys?: ReadonlyArray<string>;
}

export const ADMIN_PAGE_CATALOG: ReadonlyArray<AdminPageMeta> = [
  {
    key: "page:bestilling-prognose",
    label: "Bestillings-prognose",
    description: "ML-basert prognose for innkjøp og lager.",
    menuId: "bestilling-prognose",
    defaultEnabled: false,
  },
  {
    key: "page:mcp-klienter",
    label: "MCP-klienter (AI)",
    description: "Agentic-handel via MCP. Eksperimentelt.",
    menuId: "mcp-klienter",
    defaultEnabled: false,
    requiresSetupKeys: ["mcp.signing_key"],
  },
  {
    key: "page:ai-copilot",
    label: "AI-copilot",
    description: "Proaktiv AI-assistent med skrivetilgang.",
    menuId: "ai",
    defaultEnabled: false,
  },
  {
    key: "page:checkout-migrasjon",
    label: "Checkout-migrasjon",
    description: "Vipps Checkout → Kustom-migrasjon med roll-back.",
    menuId: "checkout-migrasjon",
    defaultEnabled: false,
  },
  {
    key: "page:designer",
    label: "Designer-Oversikt",
    description: "Per-front design-fremdrift og mockup-sandbox.",
    menuId: "designer-oversikt",
    defaultEnabled: false,
  },
  {
    key: "page:autobygger",
    label: "Automatiserings-bygger",
    description: "Visuell flow-bygger som faktisk kjører.",
    menuId: "autobygger",
    defaultEnabled: false,
  },
  {
    key: "page:nattrapporter",
    label: "Natt-rapporter",
    description: "Daglige rapporter generert om natten.",
    menuId: "nattrapporter",
    defaultEnabled: false,
  },
  {
    key: "page:bnpl",
    label: "Delbetaling og senere",
    description: "BNPL-konfig per front: Klarna pay_later/pay_over_time + Vipps Senere (stub).",
    menuId: "bnpl",
    defaultEnabled: false,
    requiresSetupKeys: ["klarna.api_keys"],
  },
  // Task #823 — Inntekts-prognose 30/60/90 dager. Default off; krever
  // bevisst aktivering siden modellen + AI-tolkningen er ressurskrevende.
  {
    key: "page:inntekts-prognose",
    label: "Inntekts-prognose",
    description: "30/60/90-dagers omsetnings-prognose med konfidens-bånd og AI-tolkning.",
    menuId: "inntekts-prognose",
    defaultEnabled: false,
  },
  // Multi-front gavekort-saldo. Admin-side (separat fra
  // gavekort-design-katalogen) for utstedelse, sperring, justering og
  // liability-rapport. Default off; krever bevisst aktivering.
  {
    key: "page:gavekort-saldo",
    label: "Gavekort-saldo",
    description: "Multi-front gavekort: utstedelse, saldo, sperring og liability-rapport.",
    menuId: "gavekort-saldo",
    defaultEnabled: true,
  },
  {
    key: "page:tomt-snart",
    label: "Tomt-snart-prognose",
    description: "Proaktive replenishment-prognoser med ferdig handlekurv-lenke.",
    menuId: "tomt-snart",
    defaultEnabled: false,
  },
  // Task #808 — Re-bestillings-invitasjoner (admin-oversikt + manuell utsending).
  {
    key: "page:rebestillings-invitasjoner",
    label: "Re-bestillings-invitasjoner",
    description: "Liste over én-klikk-rebestillingslenker + knapp for å sende manuelt.",
    menuId: "rebestillings-invitasjoner",
    defaultEnabled: false,
  },
  // Task #843 — AI-prompts redaktør (versjonering, rollback, statistikk).
  {
    key: "page:ai-prompts",
    label: "AI-prompts",
    description: "Rediger system+user-prompts for survey-AI-assistenten med versjonering og rollback.",
    menuId: "ai-prompts",
    defaultEnabled: false,
  },
];

export type AdminPageKey = (typeof ADMIN_PAGE_CATALOG)[number]["key"];
