// Modul-katalog — full oversikt over alle moduler og funksjoner i bygget.
// Auto-genereres fra `HUB_ROUTES` slik at hver eneste admin-rute kommer med
// uten manuelt vedlikehold. Et lite META-lag overstyrer navn/beskrivelse/
// kategori/tags der vi vil ha det penere; resten faller tilbake til en
// humanisert slug + standard-kategori for huben. Eksterne integrasjoner uten
// admin-flate (Resend, Twilio, Stripe, OpenAI osv.) legges på toppen.

import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ACCENTS, NerveShell, matrixcoreNav } from "../shared/_shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { ExternalLink, ArrowRight, Search, BookOpen, Power, Wrench } from "lucide-react";
import { HUB_ROUTES, HUB_SLUGS, type HubSlug } from "../../_routes";
import {
  BACKEND_MODULER,
  BACKEND_MODUL_STATS,
  type BackendModul,
  type BackendStatus,
} from "./backendModulesCatalog";

const accent = ACCENTS.violet;

type ModulType = "Innebygd" | "Integrasjon" | "Innebygd + integrasjon";

interface Modul {
  id: string;
  navn: string;
  beskrivelse: string;
  type: ModulType;
  rute?: string;
  ekstern?: string;
  tags?: string[];
  kategori: string;
}

interface Kategori {
  id: string;
  navn: string;
  undertittel: string;
}

// Kategori-definisjoner — rekkefølgen styrer visningsrekkefølgen på siden.
const KATEGORIER: Kategori[] = [
  { id: "ehandel", navn: "E-handel og ordre", undertittel: "Salgs-flyt fra ordre til retur" },
  { id: "produkt", navn: "Produkt, lager og innkjøp", undertittel: "PIM, DAM, lager og leverandør-flyt" },
  { id: "lonnsomhet", navn: "Pris og lønnsomhet", undertittel: "Lønnsomhets-motor i fire faser" },
  { id: "kunde", navn: "Kunde og lojalitet", undertittel: "360°-profil, lojalitet og selvbetjening" },
  { id: "marketing", navn: "Marketing og kanaler", undertittel: "Kampanjer, flows og attribusjon" },
  { id: "innhold", navn: "Innhold og SEO", undertittel: "Studio, blokker, kvalitet og publisering" },
  { id: "ai", navn: "AI og automatisering", undertittel: "Claude, GPT-4o, Orb og workflows" },
  { id: "okonomi", navn: "Økonomi og regnskap", undertittel: "Faktura, MVA, regnskap og inkasso" },
  { id: "frakt", navn: "Frakt og 3PL", undertittel: "Plukk, pakk, transportør og sporing" },
  { id: "checkout", navn: "Checkout og betaling", undertittel: "Bot-vern, svindel, BNPL og PSPs" },
  { id: "multifront", navn: "Multi-tenant og fronter", undertittel: "Tenant, org, brand og front" },
  { id: "kanaler", navn: "Salgskanaler og POS", undertittel: "Multi-channel, kiosk og live-shopping" },
  { id: "integrasjoner", navn: "Integrasjoner og koblinger", undertittel: "Connectors, webhooks, sporing og nøkler" },
  { id: "helpdesk", navn: "Kundeservice og helpdesk", undertittel: "Innboks, SLA, makroer og knowledge-base" },
  { id: "drift", navn: "Drift og observability", undertittel: "Jobber, cache, backup og incidenter" },
  { id: "innstillinger", navn: "Innstillinger og tilgang", undertittel: "Team, SSO, GDPR og policies" },
];

const KATEGORI_IDS = new Set(KATEGORIER.map((k) => k.id));

// META — overstyrer kategori/navn/beskrivelse/type/tags/ekstern per
// `hub/slug`. Det som ikke ligger her får humanisert slug + default-kategori.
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

// Aliaser: slugs som peker til samme komponent som en annen slug. Hoppes over
// så vi ikke får duplikater (eks. `nettbutikk/stripe` og `nettbutikk/vipps`
// som begge gir Betalinger). Beholder canonical-slugen i META.
const ALIAS_SKIP: Record<string, true> = {
  "nettbutikk/smart-inboks": true, // → KundeserviceInnboks (canonical: innboks)
  "matrixcore/start": true, // → HjemskjermRouter (samme som hub-start)
  "koblinger/butikker": true, // → KoblingerHub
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
  "nettbutikk/okonomi-detaljer": true, // → Avstemming alias
  "innhold/prod": true, // → Artikler alias
  "innhold/ko": true,
  "innhold/review": true,
  "marked/kamp": true, // → MarkedsPlassen alias
  "marked/epost": true, // → MeldingsFlyter alias
  "marked/sms": true,
  "marked/push": true,
  "marked/kalender": true, // → Publiseringsplan (Innhold-canonical)
  "marked/rapport": true, // → RapportBygger (matrixcore-canonical)
  "marked/undersokelse-bygger": true, // → UndersokelseBygger alias
};

// Eksterne integrasjoner uten egen admin-rute. Vises sammen med innebygde
// moduler så bildet blir komplett.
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

// Default-kategori per hub for ruter som ikke har META.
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

// Bygg full modul-liste fra HUB_ROUTES + META + integrasjoner. Memoiseres
// utenfor komponenten siden HUB_ROUTES er statisk på client-siden. Eksporteres
// for at unit-tester kan validere at hver `rute` peker til en gyldig (hub,
// slug) i HUB_ROUTES.
export const ALLE_MODULER: Modul[] = (() => {
  const acc: Modul[] = [];
  // Dedupe innen hub på komponent-navn (første slug vinner som canonical).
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
      if (seen.has(component)) return; // alias for canonical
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

// Rute-dekning: hvor mange registrerte HUB_ROUTES-slugs er skjult som alias
// eller `skip`. Eksponeres i UI for transparens slik at totalsummen i
// stats-kortene kan reconcile-es mot router-tabellen.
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

const STATUS_BADGE: Record<BackendStatus, { label: string; klass: string }> = {
  Levert: { label: "Levert", klass: "bg-emerald-500/15 text-emerald-700 border-emerald-500/30" },
  Delvis: { label: "Delvis", klass: "bg-amber-500/15 text-amber-700 border-amber-500/30" },
  "Ikke startet": { label: "Ikke startet", klass: "bg-zinc-500/15 text-zinc-600 border-zinc-500/30" },
};

function BackendModulKort({
  modul,
  onAktiver,
  onAapneDoku,
}: {
  modul: BackendModul;
  onAktiver: (m: BackendModul) => void;
  onAapneDoku: (m: BackendModul) => void;
}) {
  const status = STATUS_BADGE[modul.status];
  return (
    <div
      data-testid={`card-backend-${modul.id}`}
      className="flex flex-col gap-2 rounded-md border border-zinc-200/70 bg-white/60 dark:bg-zinc-900/30 dark:border-zinc-800/60 px-3 py-2.5 hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-700 dark:text-violet-300 shrink-0"
            data-testid={`text-bokstav-${modul.id}`}
          >
            {modul.bokstav}
          </span>
          <span className="text-[13px] font-medium tracking-tight truncate">{modul.navn}</span>
        </div>
        <Badge
          variant="outline"
          className={`text-[9px] uppercase tracking-wider shrink-0 ${status.klass}`}
          data-testid={`status-${modul.id}`}
        >
          {status.label}
        </Badge>
      </div>
      <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-snug line-clamp-2">
        {modul.kortBeskrivelse}
      </p>
      <div className="flex flex-wrap gap-1.5 mt-auto pt-0.5">
        <Button
          data-testid={`btn-aktiver-${modul.id}`}
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-[11px]"
          onClick={() => onAktiver(modul)}
          disabled={modul.status === "Ikke startet"}
          title={
            modul.status === "Ikke startet"
              ? "Modulen er ikke implementert ennå"
              : modul.statusDetalj
          }
        >
          <Power className="w-3 h-3 mr-1" /> Aktiver
        </Button>
        <Button
          data-testid={`btn-doku-${modul.id}`}
          size="sm"
          variant="ghost"
          className="h-7 px-2 text-[11px]"
          onClick={() => onAapneDoku(modul)}
        >
          <BookOpen className="w-3 h-3 mr-1" /> Detaljer
        </Button>
      </div>
    </div>
  );
}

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
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl max-h-[85vh] overflow-y-auto"
        data-testid={`dialog-doku-${modul.id}`}
      >
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-violet-500/10 text-violet-700">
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
                  <code key={v} className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono">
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

export default function Moduler() {
  const [, setLocation] = useLocation();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("alle");
  const [kategoriFilter, setKategoriFilter] = useState<string>("alle");
  const [valgtBackendModul, setValgtBackendModul] = useState<BackendModul | null>(null);

  const aapneBackendDoku = (m: BackendModul) => setValgtBackendModul(m);
  const aktiverBackendModul = (m: BackendModul) =>
    setLocation(`/admin/matrixcore/funksjoner?modul=${m.id}`);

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
    return KATEGORIER.map((k) => ({ kategori: k, moduler: map.get(k.id) ?? [] })).filter((g) => g.moduler.length > 0);
  }, [filtrerteModuler]);

  // Antall pr. kategori basert på søk + type-filter (men ikke kategori-filteret
  // selv), slik at chip-tallene viser hvor mye som ligger bak hvert valg.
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

  const stats = useMemo(() => {
    const totalt = ALLE_MODULER.length;
    const innebygd = ALLE_MODULER.filter((m) => m.type === "Innebygd").length;
    const integrasjon = ALLE_MODULER.filter((m) => m.type === "Integrasjon").length;
    const hybrid = ALLE_MODULER.filter((m) => m.type === "Innebygd + integrasjon").length;
    return { totalt, innebygd, integrasjon, hybrid, kategorier: KATEGORIER.length };
  }, []);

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
      <div className="space-y-6">
        <section data-testid="seksjon-backend-moduler" className="space-y-3">
          <div className="flex items-end justify-between">
            <div>
              <h2 className="text-base font-semibold tracking-tight">Strategiske backend-moduler (A–O)</h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                Plattform-kategoriene fra <code className="font-mono">docs/utvidelsesmuligheter-backend.md</code>.
                Hver modul har aktiverings-snarvei til Funksjons-bryteren og full dev-doku med oppsett, env-vars og avhengigheter.
              </p>
            </div>
            <div className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500 font-mono">
              <span className="text-emerald-700" data-testid="stat-backend-levert">{BACKEND_MODUL_STATS.levert} levert</span>
              <span>·</span>
              <span className="text-amber-700" data-testid="stat-backend-delvis">{BACKEND_MODUL_STATS.delvis} delvis</span>
              <span>·</span>
              <span className="text-zinc-500" data-testid="stat-backend-ikke-startet">{BACKEND_MODUL_STATS.ikkeStartet} ikke startet</span>
              <span>·</span>
              <span data-testid="stat-backend-total">{BACKEND_MODUL_STATS.total} totalt</span>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
            {BACKEND_MODULER.map((m) => (
              <BackendModulKort
                key={m.id}
                modul={m}
                onAktiver={aktiverBackendModul}
                onAapneDoku={aapneBackendDoku}
              />
            ))}
          </div>
        </section>

        <BackendModulDialog
          modul={valgtBackendModul}
          open={valgtBackendModul !== null}
          onOpenChange={(open) => {
            if (!open) setValgtBackendModul(null);
          }}
        />

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3" data-testid="stats-moduler">
          {[
            { label: "Moduler totalt", value: stats.totalt, testid: "stat-totalt" },
            { label: "Innebygd", value: stats.innebygd, testid: "stat-innebygd" },
            { label: "Integrasjon", value: stats.integrasjon, testid: "stat-integrasjon" },
            { label: "Innebygd + integrasjon", value: stats.hybrid, testid: "stat-hybrid" },
            { label: "Kategorier", value: stats.kategorier, testid: "stat-kategorier" },
          ].map((s) => (
            <Card key={s.testid} data-testid={s.testid}>
              <CardContent className="p-4">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono">{s.label}</div>
                <div className="text-2xl font-semibold mt-1" style={{ color: accent.hex }}>
                  {s.value}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <Input
                  data-testid="input-search-moduler"
                  placeholder="Søk etter modul, funksjon, tag eller leverandør"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(["alle", "Innebygd", "Integrasjon", "Innebygd + integrasjon"] as TypeFilter[]).map((t) => (
                  <Button
                    key={t}
                    data-testid={`filter-type-${t}`}
                    variant={typeFilter === t ? "default" : "outline"}
                    size="sm"
                    onClick={() => setTypeFilter(t)}
                  >
                    {t === "alle" ? "Alle" : t}
                  </Button>
                ))}
                {(query.trim() !== "" || typeFilter !== "alle" || kategoriFilter !== "alle") && (
                  <Button
                    data-testid="button-nullstill-filter"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setQuery("");
                      setTypeFilter("alle");
                      setKategoriFilter("alle");
                    }}
                  >
                    Nullstill filter
                  </Button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button
                data-testid="filter-kategori-alle"
                size="sm"
                variant={kategoriFilter === "alle" ? "default" : "outline"}
                onClick={() => setKategoriFilter("alle")}
              >
                Alle kategorier ({kategoriCounts.totalt})
              </Button>
              {KATEGORIER.map((k) => {
                const n = kategoriCounts.counts.get(k.id) ?? 0;
                return (
                  <Button
                    key={k.id}
                    data-testid={`filter-kategori-${k.id}`}
                    size="sm"
                    variant={kategoriFilter === k.id ? "default" : "outline"}
                    onClick={() => setKategoriFilter(k.id)}
                    disabled={n === 0}
                    className={n === 0 ? "opacity-40" : undefined}
                  >
                    {k.navn} ({n})
                  </Button>
                );
              })}
            </div>
            <div
              className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono pt-1"
              data-testid="text-route-coverage"
            >
              Rute-dekning: {ROUTE_COVERAGE.totaltRouter - ROUTE_COVERAGE.aliasSkjult} canonical av {ROUTE_COVERAGE.totaltRouter} registrerte ruter ({ROUTE_COVERAGE.aliasSkjult} alias skjult) + {INTEGRASJONER_UTEN_RUTE.length} eksterne integrasjoner.
            </div>
          </CardContent>
        </Card>

        {grupperte.length === 0 && (
          <Card data-testid="empty-moduler">
            <CardContent className="p-8 text-center text-zinc-500 space-y-3">
              <div>Ingen moduler matcher søket eller filteret.</div>
              <Button
                data-testid="button-nullstill-filter-empty"
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setTypeFilter("alle");
                  setKategoriFilter("alle");
                }}
              >
                Nullstill filter
              </Button>
            </CardContent>
          </Card>
        )}

        {grupperte.map(({ kategori, moduler }) => (
          <div key={kategori.id} data-testid={`kategori-${kategori.id}`}>
            <div className="flex items-end justify-between mb-3">
              <div>
                <h2 className="text-base font-semibold tracking-tight">{kategori.navn}</h2>
                <p className="text-xs text-zinc-500 mt-0.5">{kategori.undertittel}</p>
              </div>
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono">
                {moduler.length} {moduler.length === 1 ? "modul" : "moduler"}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {moduler.map((m) => (
                <Card key={m.id} data-testid={`card-modul-${m.id}`} className="flex flex-col">
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <CardTitle className="text-sm tracking-tight">{m.navn}</CardTitle>
                      <Badge variant="secondary" className="text-[9px] uppercase tracking-wider shrink-0">
                        {m.type === "Innebygd + integrasjon" ? "Hybrid" : m.type}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex-1 flex flex-col gap-3">
                    <p className="text-xs text-zinc-600 leading-relaxed">{m.beskrivelse}</p>
                    {m.tags && m.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {m.tags.map((t) => (
                          <Badge key={t} variant="outline" className="text-[9px] font-mono">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2 mt-auto pt-1">
                      {m.rute && (
                        <Button
                          data-testid={`btn-aapne-${m.id}`}
                          size="sm"
                          variant="outline"
                          onClick={() => setLocation(`/admin/${m.rute}`)}
                        >
                          Åpne <ArrowRight className="w-3 h-3 ml-1" />
                        </Button>
                      )}
                      {m.ekstern && (
                        <Button
                          data-testid={`btn-ekstern-${m.id}`}
                          size="sm"
                          variant="ghost"
                          onClick={() => window.open(m.ekstern, "_blank", "noopener,noreferrer")}
                        >
                          Leverandør <ExternalLink className="w-3 h-3 ml-1" />
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ))}
      </div>
    </NerveShell>
  );
}
