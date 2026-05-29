// Modul-katalog — full oversikt over alle moduler og funksjoner i bygget.
// Auto-genereres fra `HUB_ROUTES` slik at hver eneste admin-rute kommer med
// uten manuelt vedlikehold. Et lite META-lag overstyrer navn/beskrivelse/
// kategori/tags der vi vil ha det penere; resten faller tilbake til en
// humanisert slug + standard-kategori for huben. Eksterne integrasjoner uten
// admin-flate (Resend, Twilio, Stripe, OpenAI osv.) legges på toppen.
//
// Task #2950 — kort-forenkling, layout-konsolidering og backend A–O-farger.
// Tre konkurrerende navigasjons-systemer (backend-grid, tilstand-stripe,
// kategori-chips) er slått sammen til én sticky kategori-navigator. Backend
// A–O har egen kategori-farge per modul (ikke enhetlig violet) og er ikke
// lenger en stor grid på siden — kuratert liste i en drawer i stedet.
// Hub-route-moduler som tilhører en backend-kategori får et lite "A"-glyph
// ved tittelen + kobling til A–O-dialogen.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useSearch } from "wouter";
import { useAdminUserPrefs, saveModulerPinned, saveModulerListeVisning } from "@/hooks/useAdminApi";
import { queryClient } from "@/lib/queryClient";
import { ACCENTS, NerveShell, matrixcoreNav, type NerveAccent } from "../shared/_shell";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  ExternalLink,
  Search,
  BookOpen,
  Wrench,
  ShoppingCart,
  Package,
  TrendingUp,
  Users,
  Megaphone,
  FileText,
  Sparkles,
  BadgeDollarSign,
  Truck,
  CreditCard,
  Building2,
  Store,
  Plug,
  Headphones,
  Activity,
  Settings,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Layers,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Filter,
  Star,
  LayoutGrid,
  List as ListIcon,
  type LucideIcon,
} from "lucide-react";
import {
  useModuleHealth,
  deriveHealth,
  type DerivedHealth,
} from "@/hooks/useModuleHealth";
import { toggleFavoriteRoute } from "@/hooks/useAdminApi";
import { useQueryClient } from "@tanstack/react-query";
import { ModulListe, type ListeSort, type ListeSortKolonne, type ListeSortRetning } from "./ModulListe";
import { HUB_ROUTES, HUB_SLUGS, type HubSlug } from "../../_routes";
import {
  BACKEND_MODULER,
  BACKEND_MODUL_STATS,
  MODULE_RUNTIME_META,
  type BackendModul,
  type BackendStatus,
} from "./backendModulesCatalog";
import {
  BackendLiveHealthRow,
  ModulKort,
  ModulRad,
  type ModulStatus,
} from "./ModulKort";

const accent = ACCENTS.violet;

type ModulType = "Innebygd" | "Integrasjon" | "Innebygd + integrasjon";

export interface Modul {
  id: string;
  navn: string;
  beskrivelse: string;
  type: ModulType;
  rute?: string;
  ekstern?: string;
  tags?: string[];
  kategori: string;
}

// Task #2951 — Alias eksportert for `ModulListe.tsx`.
export type ModulRad = Modul;

export interface Kategori {
  id: string;
  navn: string;
  undertittel: string;
  accent: NerveAccent;
  icon: LucideIcon;
}

const KATEGORIER: Kategori[] = [
  { id: "ehandel",       navn: "E-handel og ordre",           undertittel: "Salgs-flyt fra ordre til retur",            accent: ACCENTS.blue,    icon: ShoppingCart },
  { id: "produkt",       navn: "Produkt, lager og innkjøp",   undertittel: "PIM, DAM, lager og leverandør-flyt",        accent: ACCENTS.emerald, icon: Package },
  { id: "lonnsomhet",    navn: "Pris og lønnsomhet",          undertittel: "Lønnsomhets-motor i fire faser",            accent: ACCENTS.amber,   icon: TrendingUp },
  { id: "kunde",         navn: "Kunde og lojalitet",          undertittel: "360°-profil, lojalitet og selvbetjening",   accent: ACCENTS.pink,    icon: Users },
  { id: "marketing",     navn: "Marketing og kanaler",        undertittel: "Kampanjer, flows og attribusjon",           accent: ACCENTS.violet,  icon: Megaphone },
  { id: "innhold",       navn: "Innhold og SEO",              undertittel: "Studio, blokker, kvalitet og publisering",  accent: ACCENTS.cyan,    icon: FileText },
  { id: "ai",            navn: "AI og automatisering",        undertittel: "Claude, GPT-4o, Orb og workflows",          accent: ACCENTS.violet,  icon: Sparkles },
  { id: "okonomi",       navn: "Økonomi og regnskap",         undertittel: "Faktura, MVA, regnskap og inkasso",         accent: ACCENTS.emerald, icon: BadgeDollarSign },
  { id: "frakt",         navn: "Frakt og 3PL",                undertittel: "Plukk, pakk, transportør og sporing",       accent: ACCENTS.blue,    icon: Truck },
  { id: "checkout",      navn: "Checkout og betaling",        undertittel: "Bot-vern, svindel, BNPL og PSPs",           accent: ACCENTS.amber,   icon: CreditCard },
  { id: "multifront",    navn: "Multi-tenant og fronter",     undertittel: "Tenant, org, brand og front",               accent: ACCENTS.cyan,    icon: Building2 },
  { id: "kanaler",       navn: "Salgskanaler og POS",         undertittel: "Multi-channel, kiosk og live-shopping",     accent: ACCENTS.pink,    icon: Store },
  { id: "integrasjoner", navn: "Integrasjoner og koblinger",  undertittel: "Connectors, webhooks, sporing og nøkler",   accent: ACCENTS.violet,  icon: Plug },
  { id: "helpdesk",      navn: "Kundeservice og helpdesk",    undertittel: "Innboks, SLA, makroer og knowledge-base",   accent: ACCENTS.blue,    icon: Headphones },
  { id: "drift",         navn: "Drift og observability",      undertittel: "Jobber, cache, backup og incidenter",       accent: ACCENTS.emerald, icon: Activity },
  { id: "innstillinger", navn: "Innstillinger og tilgang",    undertittel: "Team, SSO, GDPR og policies",               accent: ACCENTS.cyan,    icon: Settings },
];

const KATEGORI_BY_ID: Map<string, Kategori> = new Map(KATEGORIER.map((k) => [k.id, k]));
const FALLBACK_KATEGORI: Kategori = KATEGORIER[KATEGORIER.length - 1];
function kategoriFor(id: string): Kategori {
  return KATEGORI_BY_ID.get(id) ?? FALLBACK_KATEGORI;
}

const KATEGORI_IDS = new Set(KATEGORIER.map((k) => k.id));

type Meta = Partial<Omit<Modul, "id" | "rute">> & { skip?: boolean };

const META: Record<string, Meta> = {
  // MATRIXCORE
  "matrixcore/start": { kategori: "drift", navn: "Hjemskjerm", beskrivelse: "Konfigurerbar landings-skjerm for admin.", tags: ["dashboard"] },
  "matrixcore/hjemskjerm-oppsett": { kategori: "drift", navn: "Hjemskjerm-oppsett", beskrivelse: "Velg widgets og rekkefølge på hjemskjermen." },
  "matrixcore/matrixcore-panel": { kategori: "drift", navn: "MatrixCore-panel", beskrivelse: "System-puls, KPI og hurtigvalg." },
  "matrixcore/moduler": { skip: true },
  "matrixcore/app-marketplace": { kategori: "integrasjoner", navn: "App marketplace", beskrivelse: "Tredjeparts-apper, scopes, theme-marketplace og payouts (kategori N).", tags: ["extensions", "themes"] },
  "matrixcore/sok": { kategori: "drift", navn: "Globalt søk", beskrivelse: "Søk på tvers av kunder, ordrer og artikler." },
  "matrixcore/varsler": { kategori: "drift", navn: "Varsler", beskrivelse: "Innboks for system- og drift-varsler." },
  "matrixcore/aktivitet": { kategori: "drift", navn: "Aktivitets-strøm", beskrivelse: "Sanntids-strøm av handlinger i admin." },
  "matrixcore/ai": { kategori: "ai", navn: "AI-assistent", beskrivelse: "Claude- og GPT-4o-drevet hjelper.", type: "Innebygd + integrasjon", tags: ["claude", "gpt-4o"] },
  "matrixcore/rapport": { kategori: "drift", navn: "Rapport-bygger", beskrivelse: "Bygg egne rapporter på tvers av hubs." },
  "matrixcore/auto": { kategori: "ai", navn: "Automatiseringer", beskrivelse: "Aktive automatiseringer og kjøringer." },
  "matrixcore/autobygger": { kategori: "ai", navn: "Automatiserings-bygger", beskrivelse: "Visuell flow-bygger med ekte runtime." },
  "matrixcore/org-profil": { kategori: "multifront", navn: "Org-profil", beskrivelse: "Selskaps-info, logo og default-front." },
  "matrixcore/dom-lok": { kategori: "multifront", navn: "Domener og lokaler", beskrivelse: "Aliaser, host-bindinger og locale per front." },
  "matrixcore/fakt-abo": { kategori: "okonomi", navn: "Faktura-abonnement", beskrivelse: "SaaS-abonnement for plattformen." },
  "matrixcore/sso": { kategori: "innstillinger", navn: "SSO-konfig", beskrivelse: "SAML/OIDC for admin-pålogging." },
  "matrixcore/team": { kategori: "innstillinger", navn: "Team og roller", beskrivelse: "Brukere, roller og tilgangs-policies." },
  "matrixcore/ai-pol": { kategori: "innstillinger", navn: "AI-policies", beskrivelse: "Bruk-policies for AI per modell." },
  "matrixcore/ai-prompts": { kategori: "ai", navn: "AI-prompts", beskrivelse: "Versjonert redaktør for system-prompts." },
  "matrixcore/utvikler": { kategori: "integrasjoner", navn: "Utvikler-konsoll", beskrivelse: "API-nøkler, webhooks, leveringer og audit." },
  "matrixcore/audit": { kategori: "innstillinger", navn: "Audit-logg", beskrivelse: "Endrings-logg for sensitive operasjoner." },
  "matrixcore/tilgang-logg": { kategori: "innstillinger", navn: "Tilgangs-logg", beskrivelse: "Avviste forsøk og sensitiv tilgang." },
  "matrixcore/mcp-klienter": { kategori: "ai", navn: "MCP-klienter", beskrivelse: "ChatGPT/Copilot/Gemini onboarding til /mcp.", tags: ["agentic"] },
  "matrixcore/innst": { kategori: "innstillinger", navn: "Innstillinger", beskrivelse: "Globale innstillinger for plattformen." },
  "matrixcore/epostmaler": { kategori: "marketing", navn: "E-post-maler", beskrivelse: "Maler for transaksjonelle e-poster." },
  "matrixcore/sms-maler": { kategori: "marketing", navn: "SMS-maler", beskrivelse: "Maler for transaksjonelle SMS-er." },
  "matrixcore/setup": { kategori: "multifront", navn: "Setup-wizard", beskrivelse: "Påkrevde steg for ny front." },
  "matrixcore/fronts": { kategori: "multifront", navn: "Fronter", beskrivelse: "Front-administrasjon (domener, status)." },
  "matrixcore/temaer": { kategori: "innhold", navn: "Temaer", beskrivelse: "Tema, Hello-Front-mal og overrides per front." },
  "matrixcore/network": { kategori: "multifront", navn: "Network-admin", beskrivelse: "Superadmin-oversikt over alle fronter." },
  "matrixcore/plattform-fakturering": { kategori: "okonomi", navn: "Plattform-fakturering", beskrivelse: "Tenant-fakturering og ressurs-forbruk." },
  "matrixcore/regnskap-rapport": { kategori: "okonomi", navn: "Regnskaps-rapport", beskrivelse: "Hovedbok-eksport og perioder." },
  "matrixcore/skatte-rapporter": { kategori: "okonomi", navn: "Skatte-rapporter", beskrivelse: "OSS-rapporter og CN22/CN23 for utland." },
  "matrixcore/skatt-konfig": { kategori: "okonomi", navn: "Tax-konfig", beskrivelse: "Per-land provider: built-in/Avalara/TaxJar.", type: "Innebygd + integrasjon" },
  "matrixcore/driftsko": { kategori: "drift", navn: "Driftskø", beskrivelse: "Operativ kø av jobber." },
  "matrixcore/store-imports": { kategori: "drift", navn: "Butikk-importer", beskrivelse: "Importer-jobber på tvers av fronter." },
  "matrixcore/checkout-migrasjon": { kategori: "checkout", navn: "Checkout-migrasjon", beskrivelse: "Vipps→Kustom rull-ut per front." },
  "matrixcore/workflows": { kategori: "ai", navn: "Workflows", beskrivelse: "iPaaS-motor for orkestrering." },
  "matrixcore/workflows-bygger": { kategori: "ai", navn: "Workflow-bygger", beskrivelse: "Visuell node-bygger for workflows." },
  "matrixcore/workflows-kjoringer": { kategori: "ai", navn: "Workflow-kjøringer", beskrivelse: "Historikk og status per kjøring." },
  "matrixcore/feature-flags": { kategori: "drift", navn: "Feature flags", beskrivelse: "Skru funksjoner av/på globalt eller per front." },
  "matrixcore/status-incidenter": { kategori: "drift", navn: "Status og incidenter", beskrivelse: "Drifts-status og publiserte incidenter." },
  "matrixcore/jobber": { kategori: "drift", navn: "Jobber", beskrivelse: "Bakgrunns-jobber med retry og logger." },
  "matrixcore/nattrapporter": { kategori: "drift", navn: "Natt-rapporter", beskrivelse: "Daglige rapport-snapshot." },
  "matrixcore/inntekts-prognose": { kategori: "okonomi", navn: "Inntekts-prognose", beskrivelse: "30/60/90 dager med konfidens-bånd og AI." },
  "matrixcore/funksjoner-per-front": { kategori: "multifront", navn: "Funksjoner per front", beskrivelse: "Storefront-features per front." },
  "matrixcore/funksjoner": { kategori: "multifront", navn: "Funksjons-bryter 2.0", beskrivelse: "Enhetlig funksjons-toggle for storefront + admin." },
  "matrixcore/designer-oversikt": { kategori: "innhold", navn: "Designer-oversikt", beskrivelse: "Per-front design-fremdrift og manglende blokker." },
  "matrixcore/storefront-deploy": { kategori: "multifront", navn: "Storefront-deploy", beskrivelse: "Drift-konfig for storefront-deployment." },
  "matrixcore/design-slot-innhold": { kategori: "innhold", navn: "Design-slot-innhold", beskrivelse: "Per-front tittel/tekst/CTA i design-slots." },
  "matrixcore/valuta-sprak": { kategori: "multifront", navn: "Valuta og språk", beskrivelse: "Multi-valuta og multi-locale per front." },
  "matrixcore/backup": { kategori: "drift", navn: "Backup", beskrivelse: "Databasse-backup og restore." },
  "matrixcore/cache-stats": { kategori: "drift", navn: "Cache-statistikk", beskrivelse: "In-memory cache-treff og invalidering." },
  "matrixcore/kost-forbruk": { kategori: "drift", navn: "Kost og forbruk", beskrivelse: "Observability og cost-attribution per tenant." },
  "matrixcore/tenant-feil": { kategori: "drift", navn: "Tenant-feil", beskrivelse: "Aggregerte feil per tenant." },
  "matrixcore/perf-budsjett": { kategori: "drift", navn: "Performance-budsjett", beskrivelse: "Latency-budsjett og overskridelser." },
  "matrixcore/status-side": { kategori: "drift", navn: "Status-side", beskrivelse: "Uptime og hendelser per tenant — admin-intern visning." },
  "matrixcore/storefront-v1-failures": { kategori: "drift", navn: "Storefront v1-feil", beskrivelse: "Siste skrivefeil fra storefront-v1." },
  "matrixcore/innboks-makroer": { kategori: "helpdesk", navn: "Innboks-makroer", beskrivelse: "Bibliotek av hurtigsvar." },
  "matrixcore/kunnskapsbase": { kategori: "helpdesk", navn: "Kunnskapsbase", beskrivelse: "Felles kunnskaps-base for agent + Orb." },
  "matrixcore/gdpr": { kategori: "innstillinger", navn: "GDPR-saker", beskrivelse: "DSAR-kø og innsyns-saker." },
  "matrixcore/brandbook": { kategori: "innhold", navn: "Brandbook", beskrivelse: "Brand-system per front." },
  "matrixcore/ai-stemme": { kategori: "ai", navn: "AI-stemme", beskrivelse: "Stemme-profil for AI-generert tekst." },
  "matrixcore/annonse-dna": { kategori: "ai", navn: "Annonse-DNA", beskrivelse: "Felles DNA for annonse-kreativer." },
  "matrixcore/medlemskap": { kategori: "kunde", navn: "Medlemskap", beskrivelse: "Tiers, gated content og donor-modul." },

  // NETTBUTIKK
  "nettbutikk/puls": { kategori: "ehandel", navn: "Kommando-sentral", beskrivelse: "Salgs-puls med live-tall." },
  "nettbutikk/smart-inboks": { kategori: "helpdesk", navn: "Smart inboks", beskrivelse: "Signaler i kundeservice-innboksen." },
  "nettbutikk/ordre": { kategori: "ehandel", navn: "Ordre", beskrivelse: "Ordre-håndtering og bulk-handlinger." },
  "nettbutikk/tilbud": { kategori: "ehandel", navn: "Tilbud og salgs-utkast", beskrivelse: "Salgs-tilbud med MVA, frakt og signering." },
  "nettbutikk/pris-kalkulator": { kategori: "lonnsomhet", navn: "Pris-kalkulator", beskrivelse: "Beregn pris fra kost + margin." },
  "nettbutikk/pe-kost-komponenter": { kategori: "lonnsomhet", navn: "Kost-komponenter", beskrivelse: "Råvarer, emballasje og indirekte kost." },
  "nettbutikk/pe-frakt": { kategori: "lonnsomhet", navn: "Frakt-kost-matrise", beskrivelse: "Faktisk frakt-kost per region/vekt." },
  "nettbutikk/pe-psp": { kategori: "lonnsomhet", navn: "PSP-kost", beskrivelse: "Per-leverandør gebyr-matrise." },
  "nettbutikk/pe-regler": { kategori: "lonnsomhet", navn: "Pris-regler", beskrivelse: "Marginer og overstyrings-regler." },
  "nettbutikk/lonnsomhet-rapport": { kategori: "lonnsomhet", navn: "Lønnsomhets-rapport", beskrivelse: "Faktisk margin per ordre." },
  "nettbutikk/ltv-segmenter": { kategori: "lonnsomhet", navn: "LTV-segmenter", beskrivelse: "RFM- og LTV-baserte segmenter." },
  "nettbutikk/b2b": { kategori: "ehandel", navn: "B2B", beskrivelse: "Bedrifts-kontoer og kreditt-grenser." },
  "nettbutikk/marketplace": { kategori: "ehandel", navn: "Marketplace", beskrivelse: "Flere selgere på én front." },
  "nettbutikk/mva-land": { kategori: "okonomi", navn: "MVA per land", beskrivelse: "Land-spesifikke MVA-satser." },
  "nettbutikk/ref": { kategori: "ehandel", navn: "Refusjoner", beskrivelse: "Refusjons-saker og kreditnotaer." },
  "nettbutikk/svindel": { kategori: "checkout", navn: "Svindel-senter", beskrivelse: "Cross-front svindel-deteksjon og identitet-graf." },
  "nettbutikk/rabatt": { kategori: "marketing", navn: "Rabatter", beskrivelse: "Kampanje-koder og regler." },
  "nettbutikk/rabatt-batch": { kategori: "marketing", navn: "Rabatt-batch", beskrivelse: "Bulk-generering av unike koder." },
  "nettbutikk/rabatt-ltv": { kategori: "marketing", navn: "Rabatt LTV-rapport", beskrivelse: "Måler effekt på LTV." },
  "nettbutikk/gavekort": { kategori: "marketing", navn: "Gavekort", beskrivelse: "Salg og innløsning av gavekort." },
  "nettbutikk/gavekort-saldo": { kategori: "marketing", navn: "Gavekort-saldo", beskrivelse: "Multi-front saldo-administrasjon." },
  "nettbutikk/gavekort-paminnelser": { kategori: "marketing", navn: "Gavekort-påminnelser", beskrivelse: "Tekst og terskler for utløpende kort." },
  "nettbutikk/prod": { kategori: "produkt", navn: "Produkter", beskrivelse: "Katalog, varianter og publisering." },
  "nettbutikk/produkt-master": { kategori: "produkt", navn: "PIM master", beskrivelse: "Felles produkt-master." },
  "nettbutikk/produkt-bibliotek": { kategori: "produkt", navn: "DAM-bibliotek", beskrivelse: "Bilde-bibliotek med versjonering." },
  "nettbutikk/produkt-feeds": { kategori: "produkt", navn: "Produkt-feeds", beskrivelse: "Signerte eksport-feeds." },
  "nettbutikk/kanaler": { kategori: "kanaler", navn: "Salgskanaler", beskrivelse: "Multi-channel sales hub." },
  "nettbutikk/kanal": { kategori: "kanaler", navn: "Kanal-detalj", beskrivelse: "Konfigurasjon per kanal." },
  "nettbutikk/pos-terminaler": { kategori: "kanaler", navn: "POS-terminaler", beskrivelse: "Registrer fysiske terminaler." },
  "nettbutikk/pos-kasse": { kategori: "kanaler", navn: "POS-kasse", beskrivelse: "Kasse-grensesnitt." },
  "nettbutikk/pos-kiosk": { kategori: "kanaler", navn: "POS-kiosk", beskrivelse: "Selvbetjent kiosk-modus." },
  "nettbutikk/lager": { kategori: "produkt", navn: "Lager", beskrivelse: "Multi-warehouse beholdning." },
  "nettbutikk/innkjop": { kategori: "produkt", navn: "Innkjøps-ordrer", beskrivelse: "Bestilling mot leverandør med mottak." },
  "nettbutikk/pris-import": { kategori: "produkt", navn: "Pris-import", beskrivelse: "Excel-basert bulk-pris-import." },
  "nettbutikk/bundles": { kategori: "produkt", navn: "Bundles", beskrivelse: "Pakker og kit." },
  "nettbutikk/bundles/innsikt": { kategori: "produkt", navn: "Bundles-innsikt", beskrivelse: "Kannibaliserings- og funnel-rapport." },
  "nettbutikk/anm": { kategori: "produkt", navn: "Anmeldelser", beskrivelse: "UGC-godkjenning og stjerner." },
  "nettbutikk/sokeanalyse": { kategori: "innhold", navn: "Søke-analyse", beskrivelse: "Topp-spørringer, CTR og no-click." },
  "nettbutikk/sok-status": { kategori: "drift", navn: "Søke-indeks-status", beskrivelse: "Typesense-indeks pr. tenant." },
  "nettbutikk/kunder": { kategori: "kunde", navn: "Kunde-verksted", beskrivelse: "360°-profil og kunde-graf." },
  "nettbutikk/seg": { kategori: "kunde", navn: "Segment-bygger", beskrivelse: "Bygg segmenter med live-tellere." },
  "nettbutikk/abo": { kategori: "ehandel", navn: "Abonnement-motoren", beskrivelse: "Single-product abonnement." },
  "nettbutikk/abo-kampanjer": { kategori: "ehandel", navn: "Abo-kampanjer", beskrivelse: "Kampanjer for abonnenter." },
  "nettbutikk/abo-planer": { kategori: "ehandel", navn: "Abo-planer", beskrivelse: "Plan-editor for abonnementer." },
  "nettbutikk/abo-maler": { kategori: "ehandel", navn: "Abo-maler", beskrivelse: "Maler + multi-abo-rabatt-regler." },
  "nettbutikk/innboks": { kategori: "helpdesk", navn: "Kundeservice-innboks", beskrivelse: "Innboks for kundehenvendelser." },
  "nettbutikk/rma": { kategori: "ehandel", navn: "Retur (RMA)", beskrivelse: "Retur-saker og restock." },
  "nettbutikk/rma/inspeksjon": { kategori: "ehandel", navn: "Retur-inspeksjon", beskrivelse: "Tilstandskontroll og kreditering-gate." },
  "nettbutikk/rma/innsikt": { kategori: "ehandel", navn: "Returrate-innsikt", beskrivelse: "Returrate per type/årsak/front." },
  "nettbutikk/loyal": { kategori: "kunde", navn: "Lojalitetsprogram", beskrivelse: "Poeng, nivåer og belønninger." },
  "nettbutikk/rapport": { kategori: "ehandel", navn: "Nettbutikk-rapport", beskrivelse: "Dedikert salgs-rapport." },
  "nettbutikk/fakturaer": { kategori: "okonomi", navn: "Fakturaer", beskrivelse: "Faktura-livssyklus og KID." },
  "nettbutikk/regnskap": { kategori: "okonomi", navn: "Regnskap", beskrivelse: "Hovedbok og NS 4102." },
  "nettbutikk/review": { kategori: "okonomi", navn: "Review-kø", beskrivelse: "Manuell bank-matching." },
  "nettbutikk/regnskap-import": { kategori: "okonomi", navn: "Bank-import og matching", beskrivelse: "Importer bank-utdrag og match." },
  "nettbutikk/avstemming": { kategori: "okonomi", navn: "Avstemming", beskrivelse: "Finans-avstemming." },
  "nettbutikk/tvister": { kategori: "okonomi", navn: "Tvister", beskrivelse: "Charge-back- og disput-saker." },
  "nettbutikk/inkasso": { kategori: "okonomi", navn: "Inkasso", beskrivelse: "Inkasso-oversikt og status." },
  "nettbutikk/innst": { kategori: "checkout", navn: "Nettbutikk-innstillinger", beskrivelse: "Checkout/svindel/SMS-policy." },
  "nettbutikk/fraud-profiles": { kategori: "checkout", navn: "Fraud-profiler", beskrivelse: "Komposit fraud-profiles." },
  "nettbutikk/fraud-signatures": { kategori: "checkout", navn: "Fraud-signaturer", beskrivelse: "Signaturer for adferds-motoren." },
  "nettbutikk/bnpl": { kategori: "checkout", navn: "Delbetaling og senere", beskrivelse: "Klarna pay later/over time + Vipps Senere.", type: "Innebygd + integrasjon" },
  "nettbutikk/tomt-snart": { kategori: "produkt", navn: "Tomt snart", beskrivelse: "Varsel for lav beholdning." },
  "nettbutikk/rebestillings-invitasjoner": { kategori: "marketing", navn: "Re-bestillings-invitasjoner", beskrivelse: "Admin-oversikt + manuell utsending." },
  "nettbutikk/okonomi-detaljer": { kategori: "okonomi", navn: "Økonomi-detaljer", beskrivelse: "Konsolidert økonomi-rad." },
  "nettbutikk/booking-kalender": { kategori: "ehandel", navn: "Booking-kalender", beskrivelse: "Time- og kapasitets-kalender." },
  "nettbutikk/booking-tjenester": { kategori: "ehandel", navn: "Booking-tjenester", beskrivelse: "Tjeneste-katalog for booking." },
  "nettbutikk/booking-no-show": { kategori: "ehandel", navn: "Booking no-show", beskrivelse: "No-show-statistikk og policy." },
  "nettbutikk/events": { kategori: "ehandel", navn: "Events", beskrivelse: "Event-administrasjon." },
  "nettbutikk/event-scan": { kategori: "ehandel", navn: "Event-scan", beskrivelse: "Billett-skanning på event." },
  "nettbutikk/mobil-app": { kategori: "kanaler", navn: "Mobil-app", beskrivelse: "Backend for mobil-app (MVP-1)." },
  "nettbutikk/helpdesk-innboks": { kategori: "helpdesk", navn: "Helpdesk-innboks", beskrivelse: "Ticket-innboks med SLA." },
  "nettbutikk/helpdesk-makroer": { kategori: "helpdesk", navn: "Helpdesk-makroer", beskrivelse: "Hurtigsvar for agenter." },
  "nettbutikk/helpdesk-sla": { kategori: "helpdesk", navn: "Helpdesk-SLA", beskrivelse: "SLA-policies og brudd." },
  "nettbutikk/helpdesk-apningstider": { kategori: "helpdesk", navn: "Helpdesk-åpningstider", beskrivelse: "Bemanning og helligdager." },
  "nettbutikk/helpdesk-kb": { kategori: "helpdesk", navn: "Helpdesk-KB", beskrivelse: "Knowledge-base for Orb + agenter." },
  "nettbutikk/helpdesk-rapporter": { kategori: "helpdesk", navn: "Helpdesk-rapporter", beskrivelse: "Volum, løsnings-tid og CSAT." },
  "nettbutikk/helpdesk-eskaleringer": { kategori: "helpdesk", navn: "Helpdesk-eskaleringer", beskrivelse: "Eskalerings-regler." },

  // INNHOLD
  "innhold/studio": { kategori: "innhold", navn: "Innholds-studio", beskrivelse: "Sentralt innholds-arbeidsbord." },
  "innhold/art": { kategori: "innhold", navn: "Artikler", beskrivelse: "Artikkel-CMS med planlegging." },
  "innhold/sider": { kategori: "innhold", navn: "Sider", beskrivelse: "Statiske sider og landings." },
  "innhold/lp": { kategori: "innhold", navn: "Landings-bygger", beskrivelse: "A/B-test-klar landingsside-bygger." },
  "innhold/signifikans-terskler": { kategori: "innhold", navn: "Signifikans-terskler", beskrivelse: "A/B-test signifikans per front." },
  "innhold/lp-dag-retensjon": { kategori: "drift", navn: "LP dag-retensjon", beskrivelse: "Nattlig prune for LP-statistikk." },
  "innhold/storefront-events-retensjon": { kategori: "drift", navn: "Storefront-events-retensjon", beskrivelse: "Prune for produkt-events." },
  "innhold/ai-latency-retensjon": { kategori: "drift", navn: "AI-latency-retensjon", beskrivelse: "Prune for AI-suggestion-samples." },
  "innhold/video-cleanup-status": { kategori: "drift", navn: "Video-cleanup-status", beskrivelse: "Nattlig opprydding av video-uploads." },
  "innhold/upload-image-orphans-cleanup": { kategori: "drift", navn: "Bilde-orphans cleanup", beskrivelse: "Nattlig orphan-cleanup for opplastinger." },
  "innhold/studio-legacy-videos-cleanup": { kategori: "drift", navn: "Studio-legacy-opprydding", beskrivelse: "Nattlig rydding av gamle Studio-renders under videos/." },
  "innhold/tema": { kategori: "innhold", navn: "Tema-overrides", beskrivelse: "Tema og Hello-Front per front." },
  "innhold/blokker": { kategori: "innhold", navn: "Blokk-bibliotek", beskrivelse: "Gjenbrukbare blokker." },
  "innhold/blokk-galleri": { kategori: "innhold", navn: "Blokk-galleri", beskrivelse: "Sentralt galleri over preview-ruter." },
  "innhold/media": { kategori: "innhold", navn: "Mediebibliotek", beskrivelse: "Bilder, video og dokumenter." },
  "innhold/dam-lisens": { kategori: "innhold", navn: "DAM-lisenser", beskrivelse: "Lisens-type, innehaver, utløp og publiserings-blokk." },
  "innhold/auto": { kategori: "ai", navn: "Innholds-automatikk", beskrivelse: "Pipeline for AI-generert innhold." },
  "innhold/kvalitet": { kategori: "innhold", navn: "Kvalitets-dashboard", beskrivelse: "Novelty og widget-kvalitet." },
  "innhold/radar": { kategori: "innhold", navn: "SEO-radar", beskrivelse: "SEO-sjekker og varsler." },
  "innhold/alt-tekst": { kategori: "innhold", navn: "Alt-tekst-katalog", beskrivelse: "Bulk-rediger alt-tekster." },
  "innhold/kalender": { kategori: "innhold", navn: "Publiseringsplan", beskrivelse: "Innholds-kalender." },
  "innhold/abtest": { kategori: "innhold", navn: "A/B-test-oppsetter", beskrivelse: "Sett opp eksperimenter." },
  "innhold/rapport": { kategori: "innhold", navn: "Innholds-rapport", beskrivelse: "Innholds-ytelse." },
  "innhold/ai": { kategori: "ai", navn: "AI-assistent (innhold)", beskrivelse: "AI-generert innhold." },
  "innhold/editor": { kategori: "innhold", navn: "Artikkel-editor (fullskjerm)", beskrivelse: "Fullskjerm-modus." },
  "innhold/cmp": { kategori: "innhold", navn: "Cookie-banner", beskrivelse: "CMP-redaktør." },
  "innhold/sprak": { kategori: "innhold", navn: "Storefront-språk", beskrivelse: "i18n-strenger per front/locale." },

  // MARKED
  "marked/plass": { kategori: "marketing", navn: "Markeds-plassen", beskrivelse: "Kampanje-hub." },
  "marked/attr": { kategori: "marketing", navn: "Attribusjon", beskrivelse: "Touch-points og kanalt-attribusjon." },
  "marked/trafikk-konvertering": { kategori: "marketing", navn: "Trafikk-til-konvertering", beskrivelse: "SEO + LLM-trafikk vs. ordre." },
  "marked/ann": { kategori: "marketing", navn: "Annonser", beskrivelse: "Annonse-publisering Meta/Google/TikTok.", type: "Innebygd + integrasjon" },
  "marked/malg": { kategori: "marketing", navn: "Målgrupper", beskrivelse: "Custom audiences." },
  "marked/studio": { kategori: "ai", navn: "Ad creative studio", beskrivelse: "AI-generert annonse-kreativ." },
  "marked/studio-ko": { kategori: "ai", navn: "Studio render-kø", beskrivelse: "Video-render-jobber." },
  "marked/meldinger": { kategori: "marketing", navn: "Meldings-flyter", beskrivelse: "Cross-channel flows (e-post/SMS/push)." },
  "marked/epost-bygger": { kategori: "marketing", navn: "E-post-flow-bygger", beskrivelse: "Visuell flow-editor." },
  "marked/kryss": { kategori: "marketing", navn: "Cross-channel", beskrivelse: "Samlet cross-channel-utsendelser." },
  "marked/mal": { kategori: "marketing", navn: "Mal-bibliotek", beskrivelse: "Mal-bibliotek for kampanjer." },
  "marked/utboks": { kategori: "marketing", navn: "E-post-utboks", beskrivelse: "Queue/bounce/retry." },
  "marked/affiliates": { kategori: "marketing", navn: "Affiliates", beskrivelse: "Kommisjoner og utbetalinger." },
  "marked/live": { kategori: "kanaler", navn: "Live shopping", beskrivelse: "Live-shopping med ett-klikks-kjøp.", type: "Innebygd + integrasjon" },
  "marked/quiz-trakt": { kategori: "marketing", navn: "Quiz-trakt", beskrivelse: "Quiz-konverterings-trakt." },
  "marked/undersokelser": { kategori: "marketing", navn: "Undersøkelser", beskrivelse: "Undersøkelse-bygger (node-graf)." },
  "marked/und-status": { kategori: "marketing", navn: "Undersøkelse-status", beskrivelse: "Status for tilfredshets-undersøkelser." },
  "marked/godkjennings-ko": { kategori: "marketing", navn: "Godkjennings-kø", beskrivelse: "UGC-godkjenning og intervju." },
  "marked/tilfredshet": { kategori: "marketing", navn: "Tilfredshets-undersøkelse", beskrivelse: "NPS, snitt, fritekst-feed, CSV." },
  "marked/tilfredshets-rapport": { kategori: "marketing", navn: "Tilfredshets-rapport", beskrivelse: "Per-survey KPI/sentiment/A-B." },
  "marked/cdp-profiler": { kategori: "kunde", navn: "CDP-profiler", beskrivelse: "Unified profil-søk." },
  "marked/cdp-segmenter": { kategori: "kunde", navn: "CDP-segmenter", beskrivelse: "Live-tellere per segment." },
  "marked/cdp-destinasjoner": { kategori: "kunde", navn: "CDP-destinasjoner", beskrivelse: "Reverse-ETL til Meta/Google m.fl." },
  "marked/cdp-prediksjoner": { kategori: "kunde", navn: "CDP-prediksjoner", beskrivelse: "Modell-helse for prediksjoner." },
  "marked/cdp-eventstream": { kategori: "kunde", navn: "CDP-eventstream", beskrivelse: "Live event-tail." },
  "marked/cdp-identitet": { kategori: "kunde", navn: "CDP-identitet", beskrivelse: "Probabilistisk identity-merge-kø." },

  // KOBLINGER
  "koblinger/oversikt": { kategori: "integrasjoner", navn: "Koblinger-oversikt", beskrivelse: "Helse-status for alle koblinger." },
  "koblinger/butikker": { kategori: "integrasjoner", navn: "Butikker", beskrivelse: "WooCommerce-koblinger.", type: "Innebygd + integrasjon" },
  "koblinger/landings": { kategori: "integrasjoner", navn: "Landings-koblinger", beskrivelse: "Landings-kilder per front." },
  "koblinger/kanaler": { kategori: "integrasjoner", navn: "Kanal-koblinger", beskrivelse: "Salgskanaler og synk." },
  "koblinger/import": { kategori: "integrasjoner", navn: "Import-jobber", beskrivelse: "Engang- og periodisk import." },
  "koblinger/webhooks": { kategori: "integrasjoner", navn: "Webhooks", beskrivelse: "Innkommende webhooks." },
  "koblinger/apinokler": { kategori: "integrasjoner", navn: "API-nøkler", beskrivelse: "Forvalt API-nøkler per integrasjon." },
  "koblinger/synclog": { kategori: "integrasjoner", navn: "Synk-logg", beskrivelse: "Logg per synk-jobb." },
  "koblinger/tracking": { kategori: "integrasjoner", navn: "Sporings-snippets", beskrivelse: "Sporings-pixler per front." },
  "koblinger/feil": { kategori: "integrasjoner", navn: "Feilrapport", beskrivelse: "Aggregerte feil per kobling." },
  "koblinger/kilde": { kategori: "integrasjoner", navn: "Kilde-detalj", beskrivelse: "Per-kilde konfig og logg." },
  "koblinger/regnskap": { kategori: "okonomi", navn: "Regnskaps-konnektor", beskrivelse: "Tripletex og fallback-konnektorer.", type: "Innebygd + integrasjon" },
  "koblinger/betalinger": { kategori: "checkout", navn: "Betalinger", beskrivelse: "Stripe, Vipps, Klarna + webhook-replay.", type: "Innebygd + integrasjon" },
  "koblinger/tjenester": { kategori: "integrasjoner", navn: "Tjenester", beskrivelse: "SMS, e-post, AI, lagring." },
  "koblinger/ga4": { kategori: "integrasjoner", navn: "GA4-konfig", beskrivelse: "Google Analytics 4 OAuth + property.", type: "Innebygd + integrasjon" },
  "koblinger/engine-tenants": { kategori: "integrasjoner", navn: "Engine-tenants", beskrivelse: "Nøkkel-rotasjon, rate-limit, vekter." },
  "koblinger/integrasjoner": { kategori: "integrasjoner", navn: "Integrasjoner", beskrivelse: "Universelt connector-fundament." },
  "koblinger/tracking-veiviser": { kategori: "integrasjoner", navn: "Tracking-veiviser", beskrivelse: "Meta CAPI, GA4, VAPID, PostNord/Bring." },
  "koblinger/auto-pause-innsikt": { kategori: "multifront", navn: "Auto-pause-innsikt", beskrivelse: "Cross-front sync auto-pause-tuning." },
  "koblinger/auto-sync-hoppet-over": { kategori: "multifront", navn: "Auto-sync hoppet over", beskrivelse: "Kopier sync har hoppet over." },
};

const ALIAS_SKIP: Record<string, true> = {
  "nettbutikk/smart-inboks": true,
  "matrixcore/start": true,
  "koblinger/butikker": true,
  "koblinger/landings": true,
  "koblinger/kanaler": true,
  "koblinger/import": true,
  "koblinger/webhooks": true,
  "koblinger/apinokler": true,
  "koblinger/synclog": true,
  "koblinger/stripe": true,
  "koblinger/vipps": true,
  "koblinger/klarna": true,
  "koblinger/betalinger/replay": true,
  "koblinger/koblinger-helse-feil": true,
  "nettbutikk/okonomi-detaljer": true,
  "innhold/prod": true,
  "innhold/ko": true,
  "innhold/review": true,
  "marked/kamp": true,
  "marked/epost": true,
  "marked/sms": true,
  "marked/push": true,
  "marked/kalender": true,
  "marked/rapport": true,
  "marked/undersokelse-bygger": true,
};

const INTEGRASJONER_UTEN_RUTE: Modul[] = [
  { id: "int-anthropic", navn: "Anthropic Claude", beskrivelse: "AI-modell for tekst og analyse.", type: "Integrasjon", kategori: "ai", ekstern: "https://www.anthropic.com", tags: ["claude", "ai"] },
  { id: "int-openai", navn: "OpenAI (GPT-4o)", beskrivelse: "AI-modell for tekst, bilde og embeddings.", type: "Integrasjon", kategori: "ai", ekstern: "https://platform.openai.com", tags: ["gpt-4o", "ai"] },
  { id: "int-resend", navn: "Resend", beskrivelse: "Transaksjons-e-post med webhooks.", type: "Integrasjon", kategori: "marketing", ekstern: "https://resend.com", tags: ["e-post"] },
  { id: "int-twilio", navn: "Twilio", beskrivelse: "SMS-utsending og leverings-rapport (DLR).", type: "Integrasjon", kategori: "marketing", ekstern: "https://www.twilio.com", tags: ["sms"] },
  { id: "int-postnord", navn: "PostNord", beskrivelse: "Frakt-etiketter og pakke-sporing.", type: "Integrasjon", kategori: "frakt", ekstern: "https://developer.postnord.com", tags: ["3pl"] },
  { id: "int-bring", navn: "Bring", beskrivelse: "Frakt-etiketter og pakke-sporing.", type: "Integrasjon", kategori: "frakt", ekstern: "https://developer.bring.com", tags: ["3pl"] },
  { id: "int-stripe", navn: "Stripe", beskrivelse: "Kort-betaling og webhooks.", type: "Integrasjon", kategori: "checkout", ekstern: "https://stripe.com", tags: ["psp"] },
  { id: "int-vipps", navn: "Vipps", beskrivelse: "Vipps Checkout og recurring.", type: "Integrasjon", kategori: "checkout", ekstern: "https://developer.vippsmobilepay.com", tags: ["psp"] },
  { id: "int-klarna", navn: "Klarna", beskrivelse: "Pay now / pay later / pay over time.", type: "Integrasjon", kategori: "checkout", ekstern: "https://docs.klarna.com", tags: ["psp", "bnpl"] },
  { id: "int-tripletex", navn: "Tripletex", beskrivelse: "Regnskaps-system (faktura + hovedbok).", type: "Integrasjon", kategori: "okonomi", ekstern: "https://tripletex.no", tags: ["regnskap"] },
  { id: "int-meta", navn: "Meta (Facebook/Instagram)", beskrivelse: "Annonse-publisering og CAPI.", type: "Integrasjon", kategori: "marketing", ekstern: "https://business.facebook.com", tags: ["ads"] },
  { id: "int-google", navn: "Google Ads", beskrivelse: "Annonse-publisering og målgrupper.", type: "Integrasjon", kategori: "marketing", ekstern: "https://ads.google.com", tags: ["ads"] },
  { id: "int-tiktok", navn: "TikTok Ads", beskrivelse: "Annonse-publisering og pixel.", type: "Integrasjon", kategori: "marketing", ekstern: "https://ads.tiktok.com", tags: ["ads"] },
  { id: "int-ga4", navn: "Google Analytics 4", beskrivelse: "Trafikk-analyse og målgrupper.", type: "Integrasjon", kategori: "marketing", ekstern: "https://analytics.google.com", tags: ["analytics"] },
  { id: "int-bambuser", navn: "Bambuser", beskrivelse: "Live shopping-leverandør.", type: "Integrasjon", kategori: "kanaler", ekstern: "https://bambuser.com", tags: ["live"] },
  { id: "int-woocommerce", navn: "WooCommerce", beskrivelse: "Import av eksisterende WooCommerce-butikker.", type: "Integrasjon", kategori: "integrasjoner", ekstern: "https://woocommerce.com", tags: ["import"] },
  { id: "int-typesense", navn: "Typesense", beskrivelse: "Søke-indeks for storefront og admin.", type: "Integrasjon", kategori: "drift", ekstern: "https://typesense.org", tags: ["sok"] },
  { id: "int-objstore", navn: "Replit Object Storage", beskrivelse: "Lagring av bilder, eksporter og backup.", type: "Integrasjon", kategori: "drift", ekstern: "https://replit.com", tags: ["lagring"] },
  { id: "int-postgres", navn: "PostgreSQL", beskrivelse: "Hoved-database (Drizzle ORM).", type: "Integrasjon", kategori: "drift", ekstern: "https://www.postgresql.org", tags: ["database"] },
  { id: "int-avalara", navn: "Avalara / TaxJar", beskrivelse: "Skatte-engine for utland.", type: "Integrasjon", kategori: "okonomi", ekstern: "https://www.avalara.com", tags: ["skatt"] },
  { id: "int-mcp", navn: "Model Context Protocol (MCP)", beskrivelse: "Agentic-handel: ChatGPT/Copilot/Gemini.", type: "Integrasjon", kategori: "ai", ekstern: "https://modelcontextprotocol.io", tags: ["agentic"] },
];

const DEFAULT_KATEGORI: Record<HubSlug, string> = {
  matrixcore: "drift",
  nettbutikk: "ehandel",
  innhold: "innhold",
  marked: "marketing",
  koblinger: "integrasjoner",
};

function humanizeSlug(slug: string): string {
  return slug
    .split("/")
    .map((part) =>
      part
        .split("-")
        .map((w) => (w.length > 0 ? w[0].toUpperCase() + w.slice(1) : w))
        .join(" "),
    )
    .join(" / ");
}

export const ALLE_MODULER: Modul[] = (() => {
  const acc: Modul[] = [];
  const seenComponentPerHub = new Map<HubSlug, Set<string>>();
  HUB_SLUGS.forEach((hub) => seenComponentPerHub.set(hub, new Set()));

  HUB_SLUGS.forEach((hub) => {
    const def = HUB_ROUTES[hub];
    const seen = seenComponentPerHub.get(hub)!;
    Object.entries(def.pages).forEach(([slug, component]) => {
      const key = `${hub}/${slug}`;
      if (ALIAS_SKIP[key]) return;
      const meta = META[key] ?? {};
      if (meta.skip) return;
      if (seen.has(component)) return;
      seen.add(component);

      const kategori = meta.kategori && KATEGORI_IDS.has(meta.kategori) ? meta.kategori : DEFAULT_KATEGORI[hub];
      acc.push({
        id: key.replace(/\//g, "-"),
        navn: meta.navn ?? humanizeSlug(slug),
        beskrivelse: meta.beskrivelse ?? "Admin-flate i bygget.",
        type: meta.type ?? "Innebygd",
        rute: key,
        tags: meta.tags,
        kategori,
        ekstern: meta.ekstern,
      });
    });
  });

  INTEGRASJONER_UTEN_RUTE.forEach((m) => acc.push(m));
  return acc;
})();

// Task #2950 — Mapping fra A–O-modul-id til hub-route-modul-id-er som
// "tilhører" den. Brukes til å sette `backendLetter`-glyph på hub-route-
// kortene + til å åpne riktig A–O-dialog når brukeren klikker på glyph-en.
const BACKEND_TO_MODUL_IDS: Record<string, string[]> = {
  baas: ["matrixcore-utvikler"],
  "multi-channel": [
    "nettbutikk-kanaler",
    "nettbutikk-kanal",
    "nettbutikk-pos-terminaler",
    "nettbutikk-pos-kasse",
    "nettbutikk-pos-kiosk",
    "marked-live",
  ],
  "pim-dam": [
    "nettbutikk-produkt-master",
    "nettbutikk-produkt-bibliotek",
    "nettbutikk-produkt-feeds",
  ],
  b2b: ["nettbutikk-b2b"],
  "booking-events": [
    "nettbutikk-booking-kalender",
    "nettbutikk-booking-tjenester",
    "nettbutikk-booking-no-show",
    "nettbutikk-events",
    "nettbutikk-event-scan",
  ],
  membership: ["matrixcore-medlemskap", "nettbutikk-loyal"],
  "sok-anbefalinger": ["nettbutikk-sokeanalyse", "nettbutikk-sok-status"],
  cdp: [
    "marked-cdp-profiler",
    "marked-cdp-segmenter",
    "marked-cdp-destinasjoner",
    "marked-cdp-prediksjoner",
    "marked-cdp-eventstream",
    "marked-cdp-identitet",
  ],
  helpdesk: [
    "nettbutikk-helpdesk-innboks",
    "nettbutikk-helpdesk-makroer",
    "nettbutikk-helpdesk-sla",
    "nettbutikk-helpdesk-apningstider",
    "nettbutikk-helpdesk-kb",
    "nettbutikk-helpdesk-rapporter",
    "nettbutikk-helpdesk-eskaleringer",
    "matrixcore-innboks-makroer",
    "matrixcore-kunnskapsbase",
  ],
  compliance: ["matrixcore-gdpr", "innhold-cmp"],
  mobile: ["nettbutikk-mobil-app"],
  "tax-currency": [
    "matrixcore-skatte-rapporter",
    "matrixcore-skatt-konfig",
    "nettbutikk-mva-land",
  ],
  marketplace: ["nettbutikk-marketplace"],
  "app-marketplace": ["matrixcore-app-marketplace"],
  observability: [
    "matrixcore-status-incidenter",
    "matrixcore-perf-budsjett",
    "matrixcore-tenant-feil",
    "matrixcore-kost-forbruk",
    "matrixcore-status-side",
  ],
};

// Snu mappingen: hub-route-modul-id → backend-modul
const MODUL_TO_BACKEND = new Map<string, BackendModul>();
for (const backend of BACKEND_MODULER) {
  const ids = BACKEND_TO_MODUL_IDS[backend.id] ?? [];
  for (const modulId of ids) MODUL_TO_BACKEND.set(modulId, backend);
}

const ROUTE_COVERAGE = (() => {
  let totaltRouter = 0;
  let aliasSkjult = 0;
  HUB_SLUGS.forEach((hub) => {
    const def = HUB_ROUTES[hub];
    Object.keys(def.pages).forEach((slug) => {
      totaltRouter += 1;
      const key = `${hub}/${slug}`;
      if (ALIAS_SKIP[key] || META[key]?.skip) aliasSkjult += 1;
    });
  });
  return { totaltRouter, aliasSkjult };
})();

type TypeFilter = "alle" | "Innebygd" | "Integrasjon" | "Innebygd + integrasjon";

function statusFromBackend(s: BackendStatus): ModulStatus {
  return s;
}

function statusFromHealth(h: DerivedHealth): ModulStatus {
  if (h === "ok") return "Aktiv";
  if (h === "advarsel") return "Advarsel";
  return "Ukjent";
}

const STATUS_BADGE: Record<BackendStatus, { klass: string; label: string }> = {
  Levert: { klass: "border-emerald-500 text-emerald-700", label: "Levert" },
  Delvis: { klass: "border-amber-500 text-amber-700", label: "Delvis" },
  "Ikke startet": { klass: "border-zinc-400 text-zinc-500", label: "Ikke startet" },
};

// Task #2950 — Per-modul glyph. Bruker backend-bokstav når satt, ellers
// første bokstav i tittel.
function glyphFor(modul: Modul, backendLetter?: string): { text: string } {
  if (backendLetter) return { text: backendLetter };
  const first = modul.navn.trim().charAt(0).toUpperCase();
  return { text: first || "·" };
}

// ===========================================================================
// URL state: q, type, kat, aapne, vis, sort
// ===========================================================================

// NB: Den inline ModulKort-implementasjonen fra Task #2951 ble flyttet til
// `./ModulKort` (importert øverst) og er derfor fjernet her under rebasen.
// Den følgende blokken beholdes som dead-code kommentar for å bevare git-historikken.

type VisModus = "kort" | "liste";

// Task #2951 — Sortering for ModulListe-visning (kolonne + retning).
const SORT_KOLONNER: ListeSortKolonne[] = ["navn", "kategori", "type", "status", "sistKjort"];
const DEFAULT_SORT: ListeSort = { kolonne: "navn", retning: "asc" };

function parseFilters(search: string): {
  q: string;
  type: TypeFilter;
  kat: string;
  aapne: Set<string>;
  vis: VisModus;
  sort: ListeSort;
} {
  const sp = new URLSearchParams(search);
  const rawType = sp.get("type") ?? "alle";
  const type: TypeFilter = (["alle", "Innebygd", "Integrasjon", "Innebygd + integrasjon"] as TypeFilter[])
    .includes(rawType as TypeFilter)
    ? (rawType as TypeFilter)
    : "alle";
  const rawKat = sp.get("kat") ?? "alle";
  const kat = rawKat === "alle" || KATEGORI_BY_ID.has(rawKat) ? rawKat : "alle";
  const rawAapne = sp.get("aapne") ?? "";
  const aapne = new Set(
    rawAapne
      .split(",")
      .map((s) => s.trim())
      .filter((s) => KATEGORI_BY_ID.has(s)),
  );
  const vis: VisModus = sp.get("vis") === "liste" ? "liste" : "kort";
  const rawSort = sp.get("sort");
  let sort: ListeSort = DEFAULT_SORT;
  if (rawSort) {
    const [k, r] = rawSort.split(":");
    if (SORT_KOLONNER.includes(k as ListeSortKolonne)) {
      const retning: ListeSortRetning = r === "desc" ? "desc" : "asc";
      sort = { kolonne: k as ListeSortKolonne, retning };
    }
  }
  return { q: sp.get("q") ?? "", type, kat, aapne, vis, sort };
}

function serializeFilters(
  q: string,
  type: TypeFilter,
  kat: string,
  aapne: Set<string>,
  vis: VisModus,
  sort: ListeSort,
): string {
  const sp = new URLSearchParams();
  if (q.trim()) sp.set("q", q.trim());
  if (type !== "alle") sp.set("type", type);
  if (kat !== "alle") sp.set("kat", kat);
  if (aapne.size > 0) sp.set("aapne", Array.from(aapne).join(","));
  if (vis === "liste") sp.set("vis", "liste");
  if (sort.kolonne !== DEFAULT_SORT.kolonne || sort.retning !== DEFAULT_SORT.retning) {
    sp.set("sort", `${sort.kolonne}:${sort.retning}`);
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

const CHIPS_PER_ROW = 8;

// Task #2952 — Per-bruker favoritt-pinning. Lagres i localStorage som første
// runde; server-side persistens er en naturlig oppfølger.
// Task #2956 — Pinned er nå en ordnet liste (string[]) for å støtte
// drag-and-drop reorder. LS-formatet er fortsatt JSON-array, så eksisterende
// data fra v1 leses uten migrering.
// Task #2957 — Server-side persistens: favoritt-listen + rekkefølge lagres
// per bruker i `admin_user_prefs.moduler_pinned` slik at den følger
// brukeren mellom nettlesere og enheter. Klienten leser fra server ved
// oppstart og faller tilbake til localStorage offline / før innlogging,
// og skriver lokale endringer debounced til server uten å blokkere UI.
const PINNED_LS_KEY = "matrixcore.moduler.pinned.v1";
const PINNED_SAVE_DEBOUNCE_MS = 600;

function sanitizePinnedList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of input) {
    if (typeof v === "string" && v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function lesPinnedFraLocalStorage(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PINNED_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of parsed) {
      if (typeof v === "string" && !seen.has(v)) {
        seen.add(v);
        out.push(v);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function skrivPinnedTilLocalStorage(pinned: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PINNED_LS_KEY, JSON.stringify(pinned));
  } catch {
    // ignorer quota/private mode-feil
  }
}

// ===========================================================================
// Backend-oversikt drawer + A–O-dialog (uendret innhold)
// ===========================================================================

function BackendModulDialog({
  modul,
  open,
  onOpenChange,
}: {
  modul: BackendModul | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (!modul) return null;
  const status = STATUS_BADGE[modul.status];
  const kat = kategoriFor(modul.kategori);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl max-h-[85vh] overflow-y-auto"
        data-testid={`dialog-doku-${modul.id}`}
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span
              className="text-xs font-mono font-semibold px-2 py-0.5 rounded"
              style={{ background: `${kat.accent.hex}18`, color: kat.accent.hex }}
            >
              {modul.bokstav}
            </span>
            <DialogTitle className="text-base">{modul.navn}</DialogTitle>
            <Badge variant="outline" className={`text-[9px] uppercase ${status.klass}`}>
              {status.label}
            </Badge>
          </div>
          <DialogDescription className="text-xs pt-1">{modul.kortBeskrivelse}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <section>
            <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1">Status</h3>
            <p className="text-zinc-700">{modul.statusDetalj}</p>
          </section>

          {modul.leverteFeatures.length > 0 && (
            <section data-testid={`section-levert-${modul.id}`}>
              <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1">
                Levert ({modul.leverteFeatures.length})
              </h3>
              <ul className="list-disc pl-5 space-y-0.5 text-zinc-700">
                {modul.leverteFeatures.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </section>
          )}

          {modul.gjenstaar.length > 0 && (
            <section data-testid={`section-gjenstaar-${modul.id}`}>
              <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1">
                Gjenstår ({modul.gjenstaar.length})
              </h3>
              <ul className="list-disc pl-5 space-y-0.5 text-zinc-700">
                {modul.gjenstaar.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </section>
          )}

          <section data-testid={`section-oppsett-${modul.id}`}>
            <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1 flex items-center gap-1">
              <Wrench className="w-3 h-3" /> Slik tar du den i bruk
            </h3>
            <ol className="list-decimal pl-5 space-y-0.5 text-zinc-700">
              {modul.oppsettSteg.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>

          {modul.envVars.length > 0 && (
            <section data-testid={`section-env-${modul.id}`}>
              <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1">
                Env-vars / secrets
              </h3>
              <div className="flex flex-wrap gap-1">
                {modul.envVars.map((v) => (
                  <code
                    key={v}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono"
                  >
                    {v}
                  </code>
                ))}
              </div>
            </section>
          )}

          {modul.avhengigheter.length > 0 && (
            <section data-testid={`section-avhengigheter-${modul.id}`}>
              <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1">
                Avhengigheter (npm-pakker / eksterne tjenester)
              </h3>
              <ul className="list-disc pl-5 space-y-0.5 text-zinc-700">
                {modul.avhengigheter.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
            </section>
          )}

          {modul.avhengerAv && modul.avhengerAv.length > 0 && (
            <section>
              <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1">
                Bygger på andre moduler
              </h3>
              <div className="flex flex-wrap gap-1">
                {modul.avhengerAv.map((b) => (
                  <Badge key={b} variant="secondary" className="text-[10px] font-mono">
                    Kategori {b}
                  </Badge>
                ))}
              </div>
            </section>
          )}

          {(modul.dokuPath || modul.arkitekturDocs?.length) && (
            <section>
              <h3 className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mb-1">
                Detaljerte planer i repo
              </h3>
              <ul className="space-y-0.5">
                {modul.dokuPath && (
                  <li>
                    <code className="text-[10px] font-mono text-zinc-700">{modul.dokuPath}</code>
                  </li>
                )}
                {modul.arkitekturDocs?.map((d) => (
                  <li key={d}>
                    <code className="text-[10px] font-mono text-zinc-700">{d}</code>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ===========================================================================
// Hovedkomponent
// ===========================================================================

export default function Moduler() {
  const [, setLocation] = useLocation();
  const search = useSearch();
  const initial = useMemo(() => parseFilters(search), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Task #2963 — Vi husker om URL-en EKSPLISITT hadde `sort` / `vis` ved
  // første mount slik at en delbar lenke vinner over server-prefs på
  // åpning. Senere endringer fra en annen enhet hydrérer fortsatt over
  // lokal state (URL skrives da på nytt fra ny state).
  const urlExplicit = useMemo(() => {
    const sp = new URLSearchParams(search);
    return { sort: sp.has("sort"), vis: sp.has("vis") };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [query, setQuery] = useState(initial.q);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>(initial.type);
  const [kategoriFilter, setKategoriFilter] = useState<string>(initial.kat);
  const [aapne, setAapne] = useState<Set<string>>(initial.aapne);
  const [vis, setVis] = useState<VisModus>(initial.vis);
  // Task #2957 — Server-prefs henter pinnede moduler for innlogget bruker.
  // localStorage brukes som initial fallback (offline / før innlogging)
  // og som vedvarende kopi så favorittene fortsatt vises selv om
  // server-kallet feiler.
  const userPrefsQ = useAdminUserPrefs();
  const serverPinnedRaw = userPrefsQ.data?.modulerPinned;
  const [pinned, setPinned] = useState<string[]>(() => lesPinnedFraLocalStorage());
  // Når server-data har kommet inn første gang, hydrér lokal state med
  // server-rekkefølgen (også senere endringer fra en annen enhet).
  // Vi sammenligner med en stringified versjon for å unngå at en lik
  // refetch resetter mid-edit-state.
  const lastHydratedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!Array.isArray(serverPinnedRaw)) return;
    const next = sanitizePinnedList(serverPinnedRaw);
    const key = next.join("|");
    if (lastHydratedRef.current === key) return;
    lastHydratedRef.current = key;
    setPinned((prev) => (prev.join("|") === key ? prev : next));
  }, [serverPinnedRaw]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [valgtBackendModul, setValgtBackendModul] = useState<BackendModul | null>(null);
  const [backendOversikt, setBackendOversikt] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [listeSort, setListeSort] = useState<ListeSort>(initial.sort);
  const { byId: healthById, available: healthAvailable } = useModuleHealth();

  // Task #2951 — Hent server-favoritter via samme hook som kommando-paletten
  // bruker. `userFavorites` er en string[] med fulle admin-paths (f.eks.
  // `/admin/matrixcore/funksjoner`). Toggling går via samme REST-endepunkt
  // og invalideres her etter mutasjon. `userPrefsQ` er allerede deklarert
  // høyere oppe i komponenten (brukt av pinned-state), så vi gjenbruker den.
  const queryClient = useQueryClient();
  const userFavorites = userPrefsQ.data?.favorites ?? [];
  const favoriteSet = useMemo(() => new Set(userFavorites), [userFavorites]);
  const isFavorite = (path: string) => favoriteSet.has(path);
  const toggleFavoritePath = async (path: string) => {
    await toggleFavoriteRoute(path, isFavorite(path) ? "remove" : "add");
    queryClient.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
  };

  // Task #2951 — "Nylig brukt" lagres lokalt pr. nettleser. Vi leser kun ved
  // mount og holder lokal kopi i state, slik at stripen oppdateres med en
  // gang brukeren åpner en modul fra siden.
  const RECENT_KEY = "matrixcore:moduler:nylig";
  const RECENT_MAX = 5;
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const arr = raw ? (JSON.parse(raw) as unknown) : null;
      return Array.isArray(arr) ? (arr.filter((x) => typeof x === "string") as string[]) : [];
    } catch {
      return [];
    }
  });
  const pushRecent = (id: string) => {
    setRecentIds((prev) => {
      const next = [id, ...prev.filter((p) => p !== id)].slice(0, RECENT_MAX);
      try {
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  useEffect(() => {
    const next = serializeFilters(query, typeFilter, kategoriFilter, aapne, vis, listeSort);
    setLocation(`/admin/matrixcore/moduler${next}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, typeFilter, kategoriFilter, aapne, vis, listeSort]);

  // Task #2963 — Hydrér sortering + visnings-modus fra admin-user-prefs.
  // På første mount vinner en eksplisitt URL-verdi (delbar lenke); ved
  // senere endringer fra en annen enhet hydrérer vi alltid lokal state.
  // `lastHydrated*Ref` lagrer siste server-verdi vi behandlet slik at en
  // refetch som gir samme svar ikke resetter mid-edit-state.
  const serverListeSort = userPrefsQ.data?.modulerListeSort ?? null;
  const serverVisModus = userPrefsQ.data?.modulerVisModus ?? null;
  const lastHydratedSortRef = useRef<string | null | undefined>(undefined);
  const lastHydratedVisRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (userPrefsQ.isLoading) return;
    if (lastHydratedSortRef.current === serverListeSort) return;
    const wasFirst = lastHydratedSortRef.current === undefined;
    lastHydratedSortRef.current = serverListeSort;
    if (wasFirst && urlExplicit.sort) return;
    if (!serverListeSort) return;
    const [k, r] = serverListeSort.split(":");
    if (!SORT_KOLONNER.includes(k as ListeSortKolonne)) return;
    const retning: ListeSortRetning = r === "desc" ? "desc" : "asc";
    setListeSort((prev) =>
      prev.kolonne === k && prev.retning === retning
        ? prev
        : { kolonne: k as ListeSortKolonne, retning },
    );
  }, [serverListeSort, userPrefsQ.isLoading, urlExplicit.sort]);
  useEffect(() => {
    if (userPrefsQ.isLoading) return;
    if (lastHydratedVisRef.current === serverVisModus) return;
    const wasFirst = lastHydratedVisRef.current === undefined;
    lastHydratedVisRef.current = serverVisModus;
    if (wasFirst && urlExplicit.vis) return;
    if (serverVisModus !== "kort" && serverVisModus !== "liste") return;
    setVis((prev) => (prev === serverVisModus ? prev : serverVisModus));
  }, [serverVisModus, userPrefsQ.isLoading, urlExplicit.vis]);

  // Task #2963 — Debounced server-skriv ved endring av sortering / vis.
  // Vi sammenligner med siste verdi vi har sett fra serveren for å unngå
  // ekko-skriv av hydrerte verdier tilbake til server. URL-state holder
  // delbar-lenke-fallback uavhengig av dette.
  const VISNING_SAVE_DEBOUNCE_MS = 400;
  const lastSavedSortRef = useRef<string | null | undefined>(undefined);
  const lastSavedVisRef = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (userPrefsQ.isLoading) return;
    const sortStr = `${listeSort.kolonne}:${listeSort.retning}`;
    const baseline = lastSavedSortRef.current === undefined
      ? serverListeSort
      : lastSavedSortRef.current;
    if (baseline === sortStr) {
      lastSavedSortRef.current = sortStr;
      return;
    }
    const handle = window.setTimeout(() => {
      lastSavedSortRef.current = sortStr;
      void saveModulerListeVisning({ sort: sortStr }).then((ok) => {
        if (ok) {
          queryClient.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
        } else {
          lastSavedSortRef.current = undefined;
        }
      });
    }, VISNING_SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [listeSort, userPrefsQ.isLoading, serverListeSort]);
  useEffect(() => {
    if (userPrefsQ.isLoading) return;
    const baseline = lastSavedVisRef.current === undefined
      ? serverVisModus
      : lastSavedVisRef.current;
    if (baseline === vis) {
      lastSavedVisRef.current = vis;
      return;
    }
    const handle = window.setTimeout(() => {
      lastSavedVisRef.current = vis;
      void saveModulerListeVisning({ vis }).then((ok) => {
        if (ok) {
          queryClient.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
        } else {
          lastSavedVisRef.current = undefined;
        }
      });
    }, VISNING_SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [vis, userPrefsQ.isLoading, serverVisModus]);

  // Task #2957 — Skriv lokalt umiddelbart (offline-fallback) og debounce
  // server-skriv så pinne/unpinne/dra-mange ikke spammer backend. Vi
  // hopper over første render etter server-hydrering for å unngå et
  // unødvendig ekko-skriv av server-data tilbake til server.
  const lastSavedRef = useRef<string>(pinned.join("|"));
  useEffect(() => {
    skrivPinnedTilLocalStorage(pinned);
    const key = pinned.join("|");
    if (key === lastSavedRef.current) return;
    // Ikke skriv før vi har hørt fra serveren minst én gang (unngår å
    // overskrive en server-verdi vi ennå ikke vet om med en tom LS-
    // initialisering). `userPrefsQ.isLoading` er false både ved suksess
    // og feil, så vi sender også når server-kallet feilet — det er
    // forventet at neste mutasjon skal forsøke å persistere.
    if (userPrefsQ.isLoading) return;
    const handle = window.setTimeout(() => {
      lastSavedRef.current = key;
      void saveModulerPinned(pinned).then((ok) => {
        if (ok) {
          queryClient.invalidateQueries({ queryKey: ["/api/admin/user-prefs"] });
        } else {
          // Tillat ny retry ved neste endring.
          lastSavedRef.current = "";
        }
      });
    }, PINNED_SAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(handle);
  }, [pinned, userPrefsQ.isLoading]);

  const togglePin = (id: string) => {
    setPinned((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Task #2956 — Flytt favoritt opp/ned (tastatur-tilgjengelig alternativ til
  // drag-and-drop). delta=-1 = opp, delta=1 = ned. No-op hvis vi er ved kanten.
  const movePin = (id: string, delta: -1 | 1) => {
    setPinned((prev) => {
      const idx = prev.indexOf(id);
      if (idx < 0) return prev;
      const newIdx = idx + delta;
      if (newIdx < 0 || newIdx >= prev.length) return prev;
      const next = prev.slice();
      [next[idx], next[newIdx]] = [next[newIdx], next[idx]];
      return next;
    });
  };

  // Task #2956 — Flytt `fromId` til posisjonen til `toId` (brukes ved drop).
  // Ved nedover-drag må vi justere mål-indeksen med -1 etter splice-fjerning,
  // ellers havner elementet ETTER drop-målet i stedet for på dens posisjon.
  const reorderPin = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    setPinned((prev) => {
      const from = prev.indexOf(fromId);
      const to = prev.indexOf(toId);
      if (from < 0 || to < 0 || from === to) return prev;
      const next = prev.slice();
      const [moved] = next.splice(from, 1);
      const adjustedTo = from < to ? to - 1 : to;
      next.splice(adjustedTo, 0, moved);
      return next;
    });
  };

  const aapneBackendDoku = (m: BackendModul) => setValgtBackendModul(m);
  const aktiverBackendModul = (m: BackendModul) =>
    setLocation(`/admin/matrixcore/funksjoner?modul=${m.id}`);

  const aapneModulForBackend = (modulId: string) => {
    const b = MODUL_TO_BACKEND.get(modulId);
    if (b) setValgtBackendModul(b);
  };
  const aapneModul = (m: Modul) => {
    if (!m.rute) return;
    pushRecent(m.id);
    setLocation(`/admin/${m.rute}`);
  };

  const filtrerteModuler = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALLE_MODULER.filter((m) => {
      if (typeFilter !== "alle" && m.type !== typeFilter) return false;
      if (kategoriFilter !== "alle" && m.kategori !== kategoriFilter) return false;
      if (!q) return true;
      const haystack = [m.navn, m.beskrivelse, m.type, ...(m.tags ?? []), m.rute ?? "", m.ekstern ?? ""]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [query, typeFilter, kategoriFilter]);

  const grupperte = useMemo(() => {
    const map = new Map<string, Modul[]>();
    KATEGORIER.forEach((k) => map.set(k.id, []));
    filtrerteModuler.forEach((m) => {
      const arr = map.get(m.kategori);
      if (arr) arr.push(m);
      else map.set(m.kategori, [m]);
    });
    return KATEGORIER.map((k) => ({ kategori: k, moduler: map.get(k.id) ?? [] })).filter(
      (g) => g.moduler.length > 0,
    );
  }, [filtrerteModuler]);

  // Per-kategori tilstand basert på health (grønn/gul/grå). Brukes både i
  // kategori-navigator og i sammendrags-radene under progressive disclosure.
  // Inkluderer både hub-route-moduler (ALLE_MODULER) og de strategiske backend-
  // modulene A–O (BACKEND_MODULER) slik at health-endepunktets ID-er (baas,
  // cdp, mobile …) faktisk matches mot kategori-bøttene.
  const tilstandPerKategori = useMemo(() => {
    const out = new Map<string, { gronn: number; gul: number; graa: number; total: number }>();
    KATEGORIER.forEach((k) => out.set(k.id, { gronn: 0, gul: 0, graa: 0, total: 0 }));
    for (const m of ALLE_MODULER) {
      const bucket = out.get(m.kategori) ?? out.get(FALLBACK_KATEGORI.id)!;
      const health = deriveHealth(healthById.get(m.id));
      const st = healthAvailable ? statusFromHealth(health) : "Ukjent";
      if (st === "Aktiv") bucket.gronn += 1;
      else if (st === "Advarsel") bucket.gul += 1;
      else bucket.graa += 1;
      bucket.total += 1;
    }
    // Backend-moduler A–O har egne health-ID-er (baas, cdp, mobile …) som
    // health-endepunktet faktisk returnerer data for. Tell disse separat slik
    // at stripene reflekterer ekte kjøre-tilstand.
    for (const b of BACKEND_MODULER) {
      const entry = healthById.get(b.id);
      if (!entry) continue;
      const bucket = out.get(b.kategori) ?? out.get(FALLBACK_KATEGORI.id)!;
      const health = deriveHealth(entry);
      const st = healthAvailable ? statusFromHealth(health) : "Ukjent";
      if (st === "Aktiv") bucket.gronn += 1;
      else if (st === "Advarsel") bucket.gul += 1;
      else bucket.graa += 1;
      bucket.total += 1;
    }
    return out;
  }, [healthById, healthAvailable]);

  // Antall pr. kategori basert på søk + type-filter.
  const kategoriCounts = useMemo(() => {
    const q = query.trim().toLowerCase();
    const counts = new Map<string, number>();
    let totalt = 0;
    for (const m of ALLE_MODULER) {
      if (typeFilter !== "alle" && m.type !== typeFilter) continue;
      if (q) {
        const haystack = [m.navn, m.beskrivelse, m.type, ...(m.tags ?? []), m.rute ?? "", m.ekstern ?? ""]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) continue;
      }
      counts.set(m.kategori, (counts.get(m.kategori) ?? 0) + 1);
      totalt += 1;
    }
    return { counts, totalt };
  }, [query, typeFilter]);

  // Task #2951 — Map fra admin-rute (`/admin/<hub>/<slug>`) til Modul-objekt.
  const modulByPath = useMemo(() => {
    const m = new Map<string, Modul>();
    for (const mod of ALLE_MODULER) {
      if (mod.rute) m.set(`/admin/${mod.rute}`, mod);
    }
    return m;
  }, []);
  const modulById = useMemo(() => {
    const m = new Map<string, Modul>();
    for (const mod of ALLE_MODULER) m.set(mod.id, mod);
    return m;
  }, []);
  const recentModuler = useMemo(() => {
    const out: Modul[] = [];
    for (const id of recentIds) {
      const mod = modulById.get(id);
      if (mod) out.push(mod);
    }
    return out;
  }, [recentIds, modulById]);
  const kategoriByIdMap = useMemo(() => KATEGORI_BY_ID, []);

  // Trenger oppmerksomhet — moduler med lastError, envOk=false eller advarsel.
  const trengerOppmerksomhet = useMemo(() => {
    if (!healthAvailable) return [] as Modul[];
    const out: Modul[] = [];
    for (const m of ALLE_MODULER) {
      const e = healthById.get(m.id);
      if (!e) continue;
      const d = deriveHealth(e);
      if (d === "advarsel" || e.lastError || e.envOk === false) {
        out.push(m);
        if (out.length >= 8) break;
      }
    }
    return out;
  }, [healthById, healthAvailable]);

  // Task #2956 — Bevarer eksplisitt rekkefølge fra `pinned` (ikke alfabetisk),
  // slik at drag-and-drop / opp-ned-flytting reflekteres umiddelbart.
  const pinnedModuler = useMemo(() => {
    if (pinned.length === 0) return [] as Modul[];
    const byId = new Map(ALLE_MODULER.map((m) => [m.id, m]));
    const out: Modul[] = [];
    for (const id of pinned) {
      const m = byId.get(id);
      if (m) out.push(m);
    }
    return out;
  }, [pinned]);

  const pinnedSet = useMemo(() => new Set(pinned), [pinned]);

  const renderCtx: RenderCtx = {
    healthById,
    healthAvailable,
    setLocation,
    aapneModulForBackend,
    vis,
    pinned: pinnedSet,
    togglePin,
  };

  const toggleAapne = (id: string) => {
    setAapne((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const nullstillFilter = () => {
    setQuery("");
    setTypeFilter("alle");
    setKategoriFilter("alle");
    setAapne(new Set());
  };

  const ingenTreff = grupperte.length === 0;

  return (
    <NerveShell
      brand="matrixCORE"
      productName="Oversikt"
      pageTitle="Moduler"
      pageSubtitle="Full oversikt over moduler, funksjoner og verktøy i bygget"
      pageCrumbs={["matrixCORE", "Oversikt", "Moduler"]}
      activeHub="matrixcore"
      accent={accent}
      nav={matrixcoreNav("moduler")}
    >
      <div className="space-y-4">
        {/* Trenger oppmerksomhet-stripe */}
        {trengerOppmerksomhet.length > 0 && (
          <Card data-testid="needs-attention" className="border-amber-300/70 bg-amber-50/40 dark:bg-amber-950/10">
            <CardContent className="p-3 space-y-2">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="w-3.5 h-3.5" />
                Trenger oppmerksomhet ({trengerOppmerksomhet.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {trengerOppmerksomhet.map((m) => {
                  const e = healthById.get(m.id);
                  const tip = e?.lastError ?? (e?.envOk === false ? "Env-vars mangler" : "Advarsel");
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`needs-attention-chip-${m.id}`}
                      title={tip}
                      onClick={() => {
                        if (m.rute) setLocation(`/admin/${m.rute}`);
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] rounded-full border border-amber-300/70 bg-white/60 dark:bg-amber-950/30 px-2 py-1 hover:bg-white"
                    >
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                      <span className="font-medium">{m.navn}</span>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Task #2951 — "Nylig brukt" stripe. */}
        {recentModuler.length > 0 && (
          <Card data-testid="stripe-nylig">
            <CardContent className="p-3 space-y-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono">
                Nylig brukt ({recentModuler.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {recentModuler.map((m) => {
                  const kat = kategoriByIdMap.get(m.kategori) ?? FALLBACK_KATEGORI;
                  const KIcon = kat.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`stripe-nylig-${m.id}`}
                      onClick={() => aapneModul(m)}
                      className="inline-flex items-center gap-1.5 rounded border border-zinc-200/70 dark:border-zinc-800/60 hover:border-zinc-300 px-2 py-1 text-[11px]"
                    >
                      <KIcon className="w-3 h-3" style={{ color: kat.accent.hex }} />
                      <span className="truncate max-w-[160px]">{m.navn}</span>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Søk + type-filter + backend-oversikt + nullstill — luftig filter-rad
            (samme behandling som kategori-navigatoren under: ingen tung kort-ramme). */}
        <section
          aria-label="Søk og filtrer moduler"
          className="flex flex-col lg:flex-row gap-2 items-stretch lg:items-center border-b border-zinc-200/60 dark:border-zinc-800/50 pb-3"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
            <Input
              data-testid="input-search-moduler"
              placeholder="Søk modul, funksjon, tag …"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9 h-8 text-[12px] bg-white/70 dark:bg-zinc-900/30 border-zinc-200/70 dark:border-zinc-800/60"
            />
          </div>
          <div className="flex flex-wrap gap-1 items-center">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono mr-1 hidden md:inline">
              Type
            </span>
            <div
              className="inline-flex rounded-md border border-zinc-200/70 dark:border-zinc-800/60 overflow-hidden bg-white/40 dark:bg-zinc-900/30"
              role="group"
              aria-label="Type-filter"
            >
              {(
                [
                  ["alle", "Alle"],
                  ["Innebygd", "Innebygd"],
                  ["Integrasjon", "Integrasjon"],
                  ["Innebygd + integrasjon", "Hybrid"],
                ] as [TypeFilter, string][]
              ).map(([t, label], i) => (
                <button
                  key={t}
                  type="button"
                  data-testid={`filter-type-${t}`}
                  aria-pressed={typeFilter === t}
                  onClick={() => setTypeFilter(t)}
                  className={`px-2.5 py-1 text-[11px] transition-colors ${
                    i > 0 ? "border-l border-zinc-200/70 dark:border-zinc-800/60" : ""
                  } ${
                    typeFilter === t
                      ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="mx-1 h-5 w-px bg-zinc-200 dark:bg-zinc-800" aria-hidden />
            <Sheet open={backendOversikt} onOpenChange={setBackendOversikt}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  data-testid="btn-backend-oversikt"
                  className="h-7 px-2.5 rounded-md text-[11px] border border-zinc-200/70 dark:border-zinc-800/60 text-zinc-600 dark:text-zinc-300 hover:border-zinc-300 hover:bg-white/60 dark:hover:bg-zinc-900/40 inline-flex items-center gap-1.5"
                >
                  <Layers className="w-3.5 h-3.5" /> Backend A–O
                </button>
              </SheetTrigger>
                <SheetContent className="w-full sm:max-w-lg overflow-y-auto" data-testid="drawer-backend-oversikt">
                  <SheetHeader>
                    <SheetTitle>Strategiske backend-moduler (A–O)</SheetTitle>
                    <SheetDescription>
                      {BACKEND_MODUL_STATS.levert} levert · {BACKEND_MODUL_STATS.delvis} delvis ·{" "}
                      {BACKEND_MODUL_STATS.ikkeStartet} ikke startet · {BACKEND_MODUL_STATS.total} totalt
                    </SheetDescription>
                  </SheetHeader>
                  <div className="mt-4 space-y-2">
                    {BACKEND_MODULER.map((m) => {
                      const kat = kategoriFor(m.kategori);
                      return (
                        <ModulKort
                          key={m.id}
                          id={m.id}
                          testIdPrefix="backend"
                          accent={kat.accent}
                          leadGlyph={{ text: m.bokstav }}
                          navn={m.navn}
                          beskrivelse={m.kortBeskrivelse}
                          status={statusFromBackend(m.status)}
                          prereqIds={m.avhengerAv}
                          primary={{
                            label: "Aktiver",
                            onClick: () => {
                              setBackendOversikt(false);
                              aktiverBackendModul(m);
                            },
                            disabled: m.status === "Ikke startet",
                            testid: `btn-aktiver-${m.id}`,
                          }}
                          secondary={{
                            label: "Detaljer",
                            onClick: () => aapneBackendDoku(m),
                            testid: `btn-doku-${m.id}`,
                            icon: BookOpen,
                          }}
                          liveHealth={
                            <BackendLiveHealthRow
                              id={m.id}
                              entry={healthById.get(m.id)}
                              available={healthAvailable}
                              automationKinds={MODULE_RUNTIME_META[m.id]?.automationKinds}
                            />
                          }
                        />
                      );
                    })}
                  </div>
                </SheetContent>
              </Sheet>
            {(query.trim() !== "" || typeFilter !== "alle" || kategoriFilter !== "alle" || aapne.size > 0) && (
              <Button data-testid="button-nullstill-filter" variant="ghost" size="sm" onClick={nullstillFilter}>
                Nullstill filter
              </Button>
            )}
          </div>
        </section>

        {/* Kategori-navigator: lett filter-rad (ikke et tungt kort) — flisene
            er det visuelle fokuset, headeren er kun en stille label-stripe. */}
        <section
          data-testid="tilstand-stripe"
          aria-label="Kategori-navigator"
          className="space-y-3"
        >
          <div className="flex items-end justify-between gap-3 border-b border-zinc-200/60 dark:border-zinc-800/50 pb-2">
            <div className="min-w-0">
              <div className="text-[10px] uppercase tracking-[0.14em] font-medium text-zinc-500">
                Kategorier
              </div>
              <div className="text-[11px] text-zinc-500 mt-0.5">
                Velg én for å fokusere — eller la <span className="text-zinc-700 dark:text-zinc-300">Alle</span> stå og åpne kategoriene du vil se nærmere på.
                {!healthAvailable && (
                  <span className="text-amber-600 dark:text-amber-400"> Live helse-data ikke tilgjengelig.</span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400 font-mono hidden md:block">
                {kategoriCounts.totalt} moduler · {KATEGORIER.length} kategorier
              </div>
              <div
                className="inline-flex rounded-md border border-zinc-200/70 dark:border-zinc-800/60 overflow-hidden bg-white/40 dark:bg-zinc-900/30"
                role="group"
                aria-label="Visning"
                data-testid="toggle-vis"
              >
                <button
                  type="button"
                  data-testid="toggle-vis-kort"
                  aria-pressed={vis === "kort"}
                  onClick={() => setVis("kort")}
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] transition-colors ${
                    vis === "kort"
                      ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                  }`}
                  title="Kort-visning"
                >
                  <LayoutGrid className="w-3 h-3" />
                  <span className="hidden sm:inline">Kort</span>
                </button>
                <button
                  type="button"
                  data-testid="toggle-vis-liste"
                  aria-pressed={vis === "liste"}
                  onClick={() => setVis("liste")}
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] transition-colors border-l border-zinc-200/70 dark:border-zinc-800/60 ${
                    vis === "liste"
                      ? "bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
                      : "text-zinc-500 hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
                  }`}
                  title="Liste-visning"
                >
                  <ListIcon className="w-3 h-3" />
                  <span className="hidden sm:inline">Liste</span>
                </button>
              </div>
            </div>
          </div>

          <div
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2"
            data-testid="filter-kategori-grid"
          >
            <button
              type="button"
              data-testid="filter-kategori-alle"
              onClick={() => setKategoriFilter("alle")}
              className={`group relative text-left rounded-lg border px-2.5 py-2 transition-all ${
                kategoriFilter === "alle"
                  ? "border-zinc-400 bg-white shadow-sm dark:border-zinc-600 dark:bg-zinc-900/60"
                  : "border-zinc-200/60 bg-white/60 hover:border-zinc-300 hover:bg-white dark:border-zinc-800/50 dark:bg-zinc-900/20 dark:hover:bg-zinc-900/50"
              }`}
            >
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center justify-center w-5 h-5 rounded bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 text-[10px] font-semibold">
                  ★
                </span>
                <span className="text-[11px] font-medium tracking-tight">Alle</span>
                <span className="ml-auto text-[10px] font-mono text-zinc-500">{kategoriCounts.totalt}</span>
              </div>
              <div className="text-[10px] text-zinc-500 mt-1">Sammendrag pr. kategori</div>
            </button>
            {KATEGORIER.map((k) => {
              const t = tilstandPerKategori.get(k.id) ?? { gronn: 0, gul: 0, graa: 0, total: 0 };
              const tot = t.total || 1;
              const gPct = (t.gronn / tot) * 100;
              const yPct = (t.gul / tot) * 100;
              const aPct = (t.graa / tot) * 100;
              const n = kategoriCounts.counts.get(k.id) ?? 0;
              const KIcon = k.icon;
              const active = kategoriFilter === k.id;
              return (
                <button
                  key={k.id}
                  type="button"
                  data-testid={`filter-kategori-${k.id}`}
                  onClick={() => setKategoriFilter(active ? "alle" : k.id)}
                  disabled={n === 0}
                  className={`group relative text-left rounded-lg border px-2.5 py-2 transition-all ${
                    active
                      ? "border-zinc-400 bg-white shadow-sm dark:border-zinc-600 dark:bg-zinc-900/60"
                      : "border-zinc-200/60 bg-white/60 hover:border-zinc-300 hover:bg-white dark:border-zinc-800/50 dark:bg-zinc-900/20 dark:hover:bg-zinc-900/50"
                  } ${n === 0 ? "opacity-40" : ""}`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r"
                      style={{ background: k.accent.hex }}
                    />
                  )}
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-flex items-center justify-center w-5 h-5 rounded shrink-0"
                      style={{ background: `${k.accent.hex}1a`, color: k.accent.hex }}
                    >
                      <KIcon className="w-3 h-3" />
                    </span>
                    <span className="text-[11px] font-medium tracking-tight truncate">{k.navn}</span>
                    <span
                      className="ml-auto text-[10px] font-mono text-zinc-500"
                      data-testid={`stripe-kategori-${k.id}`}
                    >
                      {n}
                    </span>
                  </div>
                  <div className="h-[3px] w-full rounded-full overflow-hidden bg-zinc-200/60 dark:bg-zinc-800/70 flex mt-1.5">
                    {gPct > 0 && <div className="h-full bg-emerald-500" style={{ width: `${gPct}%` }} />}
                    {yPct > 0 && <div className="h-full bg-amber-500" style={{ width: `${yPct}%` }} />}
                    {aPct > 0 && <div className="h-full bg-zinc-300 dark:bg-zinc-700" style={{ width: `${aPct}%` }} />}
                  </div>
                </button>
              );
            })}
          </div>

          <div
            className="text-[10px] uppercase tracking-wider text-zinc-400 font-mono"
            data-testid="text-route-coverage"
          >
            Rute-dekning: {ROUTE_COVERAGE.totaltRouter - ROUTE_COVERAGE.aliasSkjult} canonical av{" "}
            {ROUTE_COVERAGE.totaltRouter} registrerte ruter ({ROUTE_COVERAGE.aliasSkjult} alias skjult) +{" "}
            {INTEGRASJONER_UTEN_RUTE.length} eksterne integrasjoner.
          </div>
        </section>

        <BackendModulDialog
          modul={valgtBackendModul}
          open={valgtBackendModul !== null}
          onOpenChange={(open) => {
            if (!open) setValgtBackendModul(null);
          }}
        />

        {ingenTreff && (
          <Card data-testid="empty-moduler">
            <CardContent className="p-8 text-center text-zinc-500 space-y-3">
              <div>Ingen moduler matcher søket eller filteret.</div>
              <Button
                data-testid="button-nullstill-filter-empty"
                variant="outline"
                size="sm"
                onClick={nullstillFilter}
              >
                Nullstill filter
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Task #2952 — Favoritter-stripe: pinnede moduler vises øverst,
            uavhengig av kategori-filter. Speiler valgt visnings-modus. */}
        {pinnedModuler.length > 0 && (
          <Card data-testid="favoritter-stripe" className="border-amber-300/70 bg-amber-50/30 dark:bg-amber-950/10">
            <CardContent className="p-3 space-y-2">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-amber-800 dark:text-amber-300">
                <Star className="w-3.5 h-3.5 fill-current" />
                Favoritter ({pinnedModuler.length})
              </div>
              <div
                className={
                  vis === "liste"
                    ? "flex flex-col gap-1.5"
                    : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2"
                }
                data-testid="favoritter-innhold"
              >
                {pinnedModuler.map((m, idx) => {
                  const draggesNa = dragId === m.id;
                  return (
                    <div
                      key={m.id}
                      draggable
                      onDragStart={(e) => {
                        setDragId(m.id);
                        e.dataTransfer.effectAllowed = "move";
                        try {
                          e.dataTransfer.setData("text/plain", m.id);
                        } catch {
                          // Safari kan kaste på setData i visse moduser — ignorer.
                        }
                      }}
                      onDragOver={(e) => {
                        if (!dragId || dragId === m.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromId = e.dataTransfer.getData("text/plain") || dragId;
                        if (fromId) reorderPin(fromId, m.id);
                        setDragId(null);
                      }}
                      onDragEnd={() => setDragId(null)}
                      data-testid={`favoritt-wrap-${m.id}`}
                      data-drag-active={draggesNa ? "true" : "false"}
                      className={`group/fav relative ${
                        draggesNa ? "opacity-50" : ""
                      } ${dragId && dragId !== m.id ? "outline-dashed outline-1 outline-amber-300/60 outline-offset-2 rounded-md" : ""}`}
                    >
                      <div className="absolute -top-2 right-2 z-10 flex items-center gap-0.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded shadow-sm px-1 py-0.5 opacity-0 group-hover/fav:opacity-100 focus-within:opacity-100 transition-opacity">
                        <span
                          className="cursor-grab text-zinc-400 px-0.5"
                          title="Dra for å endre rekkefølge"
                          aria-hidden="true"
                          data-testid={`favoritt-drag-handle-${m.id}`}
                        >
                          <GripVertical className="w-3 h-3" />
                        </span>
                        <button
                          type="button"
                          onClick={() => movePin(m.id, -1)}
                          disabled={idx === 0}
                          data-testid={`btn-favoritt-opp-${m.id}`}
                          aria-label={`Flytt ${m.navn} opp i favoritter`}
                          title="Flytt opp"
                          className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed p-0.5"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => movePin(m.id, 1)}
                          disabled={idx === pinnedModuler.length - 1}
                          data-testid={`btn-favoritt-ned-${m.id}`}
                          aria-label={`Flytt ${m.navn} ned i favoritter`}
                          title="Flytt ned"
                          className="text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 disabled:opacity-30 disabled:cursor-not-allowed p-0.5"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                      {renderModulKort(m, kategoriFor(m.kategori), renderCtx)}
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Task #2951 — Liste-modus erstatter grupperings-blokken med en
            sorterbar tabell. Pinnede/nylig stripes vises i begge modus. */}
        {!ingenTreff && vis === "liste" && (
          <ModulListe
            moduler={filtrerteModuler}
            kategoriById={kategoriByIdMap}
            healthById={healthById}
            healthAvailable={healthAvailable}
            sort={listeSort}
            setSort={setListeSort}
            isFavorite={isFavorite}
            onToggleFavorite={(p) => void toggleFavoritePath(p)}
            onOpen={aapneModul}
          />
        )}

        {/* Progressive disclosure: når "alle", vis hver kategori som sammendrags-rad
            som ekspanderer. Når en kategori er valgt, vis den i full grid. */}
        {vis !== "liste" && !ingenTreff && kategoriFilter === "alle" && (
          <div className="space-y-2">
            {grupperte.map(({ kategori, moduler }) => {
              const KIcon = kategori.icon;
              const t = tilstandPerKategori.get(kategori.id) ?? { gronn: 0, gul: 0, graa: 0, total: 0 };
              const tot = t.total || 1;
              const gPct = (t.gronn / tot) * 100;
              const yPct = (t.gul / tot) * 100;
              const aPct = (t.graa / tot) * 100;
              const open = aapne.has(kategori.id);
              const topp3 = moduler.slice(0, 3).map((m) => m.navn).join(" · ");
              return (
                <div
                  key={kategori.id}
                  data-testid={`kategori-row-${kategori.id}`}
                  className="rounded-md border border-zinc-200/70 dark:border-zinc-800/60 bg-white/70 dark:bg-zinc-900/40"
                >
                  <button
                    type="button"
                    onClick={() => toggleAapne(kategori.id)}
                    data-testid={`kategori-toggle-${kategori.id}`}
                    className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 rounded-md"
                  >
                    {open ? (
                      <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                    )}
                    <span
                      className="inline-flex items-center justify-center w-7 h-7 rounded shrink-0"
                      style={{ background: `${kategori.accent.hex}18`, color: kategori.accent.hex }}
                    >
                      <KIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold tracking-tight">{kategori.navn}</span>
                        <span className="text-[10px] font-mono text-zinc-500">
                          {moduler.length} {moduler.length === 1 ? "modul" : "moduler"}
                        </span>
                      </div>
                      {!open && (
                        <div className="text-[11px] text-zinc-500 truncate mt-0.5">{topp3}</div>
                      )}
                    </div>
                    <div className="hidden sm:flex flex-col gap-1 items-end shrink-0">
                      <div className="h-1 w-24 rounded-full overflow-hidden bg-zinc-200/70 dark:bg-zinc-800 flex">
                        {gPct > 0 && <div className="h-full bg-emerald-500" style={{ width: `${gPct}%` }} />}
                        {yPct > 0 && <div className="h-full bg-amber-500" style={{ width: `${yPct}%` }} />}
                        {aPct > 0 && <div className="h-full bg-zinc-300 dark:bg-zinc-700" style={{ width: `${aPct}%` }} />}
                      </div>
                    </div>
                  </button>
                  {open && (
                    <div
                      className={
                        vis === "liste"
                          ? "px-3 pb-3 flex flex-col gap-1.5"
                          : "px-3 pb-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2"
                      }
                    >
                      {moduler.map((m) => renderModulKort(m, kategori, renderCtx))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Når en enkelt kategori er filtrert, vis full kort-grid uten ekspander-state. */}
        {vis !== "liste" && !ingenTreff && kategoriFilter !== "alle" &&
          grupperte.map(({ kategori, moduler }) => {
            const KIcon = kategori.icon;
            return (
              <div key={kategori.id} data-testid={`kategori-${kategori.id}`}>
                <div className="flex items-end justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex items-center justify-center w-7 h-7 rounded"
                      style={{ background: `${kategori.accent.hex}18`, color: kategori.accent.hex }}
                    >
                      <KIcon className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-base font-semibold tracking-tight">{kategori.navn}</h2>
                      <p className="text-xs text-zinc-500 mt-0.5">{kategori.undertittel}</p>
                    </div>
                  </div>
                  <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono">
                    {moduler.length} {moduler.length === 1 ? "modul" : "moduler"}
                  </span>
                </div>
                <div
                  className={
                    vis === "liste"
                      ? "flex flex-col gap-1.5"
                      : "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2"
                  }
                >
                  {moduler.map((m) => renderModulKort(m, kategori, renderCtx))}
                </div>
              </div>
            );
          })}
      </div>
    </NerveShell>
  );
}

interface RenderCtx {
  healthById: Map<string, import("@/hooks/useModuleHealth").ModuleHealthEntry>;
  healthAvailable: boolean;
  setLocation: (path: string) => void;
  aapneModulForBackend: (modulId: string) => void;
  vis: VisModus;
  pinned: Set<string>;
  togglePin: (id: string) => void;
}

function renderModulKort(m: Modul, kategori: Kategori, ctx: RenderCtx): ReactNode {
  const backend = MODUL_TO_BACKEND.get(m.id);
  const backendLetter = backend?.bokstav;
  const health = deriveHealth(ctx.healthById.get(m.id));
  const st: ModulStatus | undefined = ctx.healthAvailable ? statusFromHealth(health) : undefined;
  const glyph = glyphFor(m, backendLetter);
  const primary = m.rute
    ? {
        label: "Åpne",
        onClick: () => ctx.setLocation(`/admin/${m.rute}`),
        testid: `btn-aapne-${m.id}`,
      }
    : undefined;
  const secondary = backend
    ? {
        label: "Detaljer",
        onClick: () => ctx.aapneModulForBackend(m.id),
        testid: `btn-doku-${m.id}`,
        icon: BookOpen,
      }
    : m.ekstern
    ? {
        label: "Leverandør",
        onClick: () => window.open(m.ekstern, "_blank", "noopener,noreferrer"),
        testid: `btn-ekstern-${m.id}`,
        icon: ExternalLink,
      }
    : undefined;
  const isPinned = ctx.pinned.has(m.id);
  const togglePin = () => ctx.togglePin(m.id);

  if (ctx.vis === "liste") {
    return (
      <ModulRad
        key={m.id}
        id={m.id}
        testIdPrefix="modul"
        accent={kategori.accent}
        leadGlyph={glyph}
        backendLetter={backendLetter}
        navn={m.navn}
        beskrivelse={m.beskrivelse}
        status={st}
        kategoriNavn={kategori.navn}
        primary={primary}
        secondary={secondary}
        pinned={isPinned}
        onTogglePin={togglePin}
      />
    );
  }

  return (
    <ModulKort
      key={m.id}
      id={m.id}
      testIdPrefix="modul"
      accent={kategori.accent}
      leadGlyph={glyph}
      backendLetter={backendLetter}
      navn={m.navn}
      beskrivelse={m.beskrivelse}
      status={st}
      typeLabel={m.type === "Innebygd + integrasjon" ? "Hybrid" : m.type}
      tags={m.tags}
      liveHealth={
        <BackendLiveHealthRow
          id={m.id}
          entry={ctx.healthById.get(m.id)}
          available={ctx.healthAvailable}
          automationKinds={MODULE_RUNTIME_META[m.id]?.automationKinds}
        />
      }
      primary={primary}
      secondary={secondary}
      pinned={isPinned}
      onTogglePin={togglePin}
    />
  );
}
