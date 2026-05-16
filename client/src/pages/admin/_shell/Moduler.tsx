// Modul-katalog — full oversikt over alle moduler og funksjoner i bygget.
// Listet både innebygde flater (egne admin-sider) og koblede integrasjoner
// (eksterne tjenester koblet via API, valgfrie å aktivere). Sidens formål er
// å gi eieren en sannhetskilde for hva plattformen kan, og hvor det
// administreres. Kategorier følger den mentale modellen i sidemenyen, men
// flater ut hele kataloget på ett sted så ingenting "gjemmer seg".

import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { ACCENTS, NerveShell, matrixcoreNav } from "./_shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ExternalLink, ArrowRight, Search } from "lucide-react";

const accent = ACCENTS.violet;

type ModulType = "Innebygd" | "Integrasjon" | "Innebygd + integrasjon";

interface Modul {
  /** Stabil ID brukt som data-testid. */
  id: string;
  /** Kort visningsnavn. */
  navn: string;
  /** En setning om hva modulen gjør. */
  beskrivelse: string;
  /** Type: ren innebygd, ekstern integrasjon, eller hybrid. */
  type: ModulType;
  /** Intern admin-rute (uten /admin/-prefiks) hvis modulen har en flate. */
  rute?: string;
  /** Ekstern lenke (dokumentasjon eller leverandør) for integrasjoner. */
  ekstern?: string;
  /** Korte stikkord vises som chips og brukes til søk. */
  tags?: string[];
}

interface Kategori {
  id: string;
  navn: string;
  undertittel: string;
  moduler: Modul[];
}

const KATEGORIER: Kategori[] = [
  {
    id: "ehandel",
    navn: "E-handel og ordre",
    undertittel: "Salgs-flyt fra ordre til retur",
    moduler: [
      { id: "ordre", navn: "Ordre", beskrivelse: "Ordre-håndtering, statuser og bulk-handlinger.", type: "Innebygd", rute: "nettbutikk/ordre" },
      { id: "tilbud", navn: "Tilbud og salgs-utkast", beskrivelse: "Salgs-tilbud med MVA, frakt og signering.", type: "Innebygd", rute: "nettbutikk/tilbud" },
      { id: "abo", navn: "Abonnement-motoren", beskrivelse: "Single-product abonnement med maler, kampanjer og forny-flyt.", type: "Innebygd", rute: "nettbutikk/abo" },
      { id: "b2b", navn: "B2B", beskrivelse: "Bedrifts-kontoer, kreditt-sjekk og kreditt-grenser.", type: "Innebygd", rute: "nettbutikk/b2b" },
      { id: "marketplace", navn: "Marketplace (multi-vendor)", beskrivelse: "Flere selgere på én front med oppgjør per vendor.", type: "Innebygd", rute: "nettbutikk/marketplace" },
      { id: "rma", navn: "Retur og RMA", beskrivelse: "Retur-saker, refusjoner og restock.", type: "Innebygd", rute: "nettbutikk/ref" },
      { id: "rabatt", navn: "Rabatter og gavekort", beskrivelse: "Kampanje-koder, batch-generering og gavekort-saldo.", type: "Innebygd", rute: "nettbutikk/rabatt" },
      { id: "svindel", navn: "Svindel-senter", beskrivelse: "Cross-front svindel-deteksjon og identitet-graf.", type: "Innebygd", rute: "nettbutikk/svindel" },
    ],
  },
  {
    id: "produkt",
    navn: "Produkt, lager og innkjøp",
    undertittel: "PIM, DAM, lager og leverandør-flyt",
    moduler: [
      { id: "produkter", navn: "Produkter", beskrivelse: "Katalog, varianter, bilder og publisering.", type: "Innebygd", rute: "nettbutikk/prod" },
      { id: "pim", navn: "PIM master", beskrivelse: "Felles produkt-master med signerte feeds.", type: "Innebygd", rute: "nettbutikk/produkt-master" },
      { id: "dam", navn: "DAM bibliotek", beskrivelse: "Bilde-bibliotek for produkter med versjonering.", type: "Innebygd", rute: "nettbutikk/produkt-bibliotek" },
      { id: "feeds", navn: "Produkt-feeds", beskrivelse: "Eksport-feeds for Google, Meta og kanaler.", type: "Innebygd", rute: "nettbutikk/produkt-feeds" },
      { id: "lager", navn: "Lager (multi-warehouse)", beskrivelse: "Beholdning per lager med synkronisering.", type: "Innebygd", rute: "nettbutikk/lager" },
      { id: "innkjop", navn: "Innkjøps-ordrer", beskrivelse: "Bestilling mot leverandør med mottak.", type: "Innebygd", rute: "nettbutikk/innkjop" },
      { id: "bundles", navn: "Bundles og kit", beskrivelse: "Pakker og kit med kannibaliserings-rapport.", type: "Innebygd", rute: "nettbutikk/bundles" },
      { id: "prisimport", navn: "Pris-import (Excel)", beskrivelse: "Bulk-pris-import med diff-preview før commit.", type: "Innebygd", rute: "nettbutikk/pris-import" },
      { id: "anmeldelser", navn: "Anmeldelser", beskrivelse: "Stjerner, UGC-godkjenning og rik-snippet.", type: "Innebygd", rute: "nettbutikk/anm" },
    ],
  },
  {
    id: "lonnsomhet",
    navn: "Pris og lønnsomhet",
    undertittel: "Lønnsomhets-motor i fire faser",
    moduler: [
      { id: "priskalk", navn: "Pris-kalkulator", beskrivelse: "Anbefalt pris med margin-mål og regler.", type: "Innebygd", rute: "nettbutikk/pris-kalkulator" },
      { id: "kostkomp", navn: "Kost-komponenter", beskrivelse: "Innkjøp, frakt-inn, toll og påslag per SKU.", type: "Innebygd", rute: "nettbutikk/pe-kost-komponenter" },
      { id: "pefrakt", navn: "Frakt-kost", beskrivelse: "Vekt-baserte frakt-kost-tabeller per carrier.", type: "Innebygd", rute: "nettbutikk/pe-frakt" },
      { id: "pepsp", navn: "PSP-kost", beskrivelse: "Per-PSP gebyrer som trekkes fra margin.", type: "Innebygd", rute: "nettbutikk/pe-psp" },
      { id: "peregler", navn: "Pris-regler", beskrivelse: "Margin-mål, gulv og automatiske justeringer.", type: "Innebygd", rute: "nettbutikk/pe-regler" },
      { id: "lonnrapport", navn: "Lønnsomhets-rapport", beskrivelse: "Faktisk margin per ordre, produkt og kanal.", type: "Innebygd", rute: "nettbutikk/lonnsomhet-rapport" },
      { id: "ltv", navn: "LTV-segmenter", beskrivelse: "Livstids-verdi per kunde-segment.", type: "Innebygd", rute: "nettbutikk/ltv-segmenter" },
    ],
  },
  {
    id: "kunde",
    navn: "Kunde, CRM og service",
    undertittel: "Kunde-graf, segmenter og service-innboks",
    moduler: [
      { id: "kunder", navn: "Kunder (360°)", beskrivelse: "Profil, ordre-historikk, CLV og RFM.", type: "Innebygd", rute: "nettbutikk/kunder" },
      { id: "segmenter", navn: "Segmenter", beskrivelse: "Dynamiske segmenter for marketing og service.", type: "Innebygd", rute: "nettbutikk/seg" },
      { id: "loyal", navn: "Lojalitets-program", beskrivelse: "Poeng, nivåer og innløsning.", type: "Innebygd", rute: "nettbutikk/loyal" },
      { id: "innboks", navn: "Service-innboks", beskrivelse: "E-post, SMS og chat i felles innboks.", type: "Innebygd", rute: "nettbutikk/innboks" },
      { id: "smartinnboks", navn: "Smart innsikt-fane", beskrivelse: "AI-prioriterte signaler i innboksen.", type: "Innebygd", rute: "nettbutikk/smart-inboks" },
      { id: "tilfreds", navn: "Tilfredshets-undersøkelser", beskrivelse: "NPS/CSAT med UGC-flyt.", type: "Innebygd", rute: "nettbutikk/tilfredshet" },
      { id: "minside", navn: "Kunde-selvbetjening", beskrivelse: "Storefront-flate `/min-side`.", type: "Innebygd" },
    ],
  },
  {
    id: "marketing",
    navn: "Marketing og kanaler",
    undertittel: "Cross-channel kampanjer og annonser",
    moduler: [
      { id: "kampanjer", navn: "Kampanjer", beskrivelse: "Planlegging, segmenter og oppfølging.", type: "Innebygd", rute: "marked/kamp" },
      { id: "annonser", navn: "Annonser", beskrivelse: "Annonse-styring på tvers av nettverk.", type: "Innebygd + integrasjon", rute: "marked/ann", tags: ["Meta", "Google", "TikTok"] },
      { id: "malg", navn: "Målgrupper", beskrivelse: "Bygg og synkroniser målgrupper til nettverk.", type: "Innebygd", rute: "marked/malg" },
      { id: "studio", navn: "Ad creative studio", beskrivelse: "AI-generert annonse-kreativ med varianter.", type: "Innebygd", rute: "marked/studio" },
      { id: "renderko", navn: "Render-kø (Remotion)", beskrivelse: "Video-rendering med FFmpeg-grense.", type: "Innebygd", rute: "marked/studio-ko" },
      { id: "kalender", navn: "Markeds-kalender", beskrivelse: "Felles kalender for kampanjer og publisering.", type: "Innebygd", rute: "marked/kalender" },
      { id: "meldinger", navn: "Meldings-flyter (e-post/SMS/push)", beskrivelse: "Visuell flow-bygger for cross-channel.", type: "Innebygd + integrasjon", rute: "marked/meldinger", tags: ["Resend", "Twilio", "Web Push"] },
      { id: "kryss", navn: "Cross-channel orkestrering", beskrivelse: "Felles styring av kanaler i én flyt.", type: "Innebygd", rute: "marked/kryss" },
      { id: "utboks", navn: "Utboks", beskrivelse: "Sendinger på vei ut med leveranse-status.", type: "Innebygd", rute: "marked/utboks" },
      { id: "affiliates", navn: "Affiliates", beskrivelse: "Partner-portal med oppgjør og linker.", type: "Innebygd", rute: "marked/affiliates" },
      { id: "live", navn: "Live shopping (Bambuser)", beskrivelse: "Live video-handel i butikken.", type: "Innebygd + integrasjon", rute: "marked/live", tags: ["Bambuser"] },
      { id: "attribusjon", navn: "Attribusjon", beskrivelse: "Multi-touch attribusjon på tvers av kanaler.", type: "Innebygd", rute: "marked/attr" },
    ],
  },
  {
    id: "innhold",
    navn: "Innhold og merkevare",
    undertittel: "Studio, blokker, brandbook og AI-stemme",
    moduler: [
      { id: "artstudio", navn: "Artikkel-studio", beskrivelse: "Full-skjerm editor for artikler.", type: "Innebygd", rute: "innhold/studio" },
      { id: "art", navn: "Artikler", beskrivelse: "Artikkel-katalog med statuser.", type: "Innebygd", rute: "innhold/art" },
      { id: "sider", navn: "Sider", beskrivelse: "Statiske sider med blokk-bygger.", type: "Innebygd", rute: "innhold/sider" },
      { id: "lp", navn: "Landingsside-bygger", beskrivelse: "Visuell bygger for LP-er.", type: "Innebygd", rute: "innhold/lp" },
      { id: "blokker", navn: "Blokk-bibliotek", beskrivelse: "Gjenbrukbare innholds-blokker.", type: "Innebygd", rute: "innhold/blokker" },
      { id: "media", navn: "Media-bibliotek", beskrivelse: "Bilder, video og dokumenter.", type: "Innebygd", rute: "innhold/media" },
      { id: "produksjon", navn: "Produksjons-kø", beskrivelse: "Innholds-kø med review.", type: "Innebygd", rute: "innhold/ko" },
      { id: "kvalitet", navn: "Kvalitets-dashbord", beskrivelse: "Innholds-kvalitet med målinger.", type: "Innebygd", rute: "innhold/kvalitet" },
      { id: "seoradar", navn: "SEO-radar", beskrivelse: "SEO-helse og forbedrings-forslag.", type: "Innebygd", rute: "innhold/radar" },
      { id: "alttekst", navn: "Alt-tekst-katalog", beskrivelse: "AI-foreslått alt-tekst med review.", type: "Innebygd", rute: "innhold/alt-tekst" },
      { id: "publiseringsplan", navn: "Publiserings-plan", beskrivelse: "Kalender for innhold-publisering.", type: "Innebygd", rute: "innhold/kalender" },
      { id: "brandbook", navn: "Brandbook", beskrivelse: "Merkevare-DNA, farger, typografi og stemme.", type: "Innebygd", rute: "matrixcore/brandbook" },
      { id: "aistemme", navn: "AI-stemme", beskrivelse: "Tone-of-voice og prompter på tvers av AI.", type: "Innebygd", rute: "matrixcore/ai-stemme" },
      { id: "annonsedna", navn: "Annonse-DNA", beskrivelse: "Felles DNA for annonse-kreativ.", type: "Innebygd", rute: "matrixcore/annonse-dna" },
      { id: "abtest", navn: "A/B-test-oppsetter", beskrivelse: "Eksperimenter med signifikans-terskler.", type: "Innebygd", rute: "innhold/abtest" },
    ],
  },
  {
    id: "ai",
    navn: "AI og automasjon",
    undertittel: "Claude, GPT-4o, Orb AI, MCP og workflows",
    moduler: [
      { id: "aiassistent", navn: "AI-assistent", beskrivelse: "Felles assistent på tvers av admin.", type: "Innebygd + integrasjon", rute: "matrixcore/ai", tags: ["Anthropic", "OpenAI"] },
      { id: "aiprompts", navn: "AI-prompts", beskrivelse: "Versjonering, rollback og bruks-stats.", type: "Innebygd", rute: "matrixcore/ai-prompts" },
      { id: "aipolicies", navn: "AI-policies", beskrivelse: "Bruks-grenser per modell og tenant.", type: "Innebygd", rute: "matrixcore/ai-pol" },
      { id: "ailatency", navn: "AI-latens og retensjon", beskrivelse: "Ytelse og logg-retensjon for AI-kall.", type: "Innebygd", rute: "innhold/ai-latency-retensjon" },
      { id: "auto", navn: "Automatiseringer", beskrivelse: "Regler og triggere for plattformen.", type: "Innebygd", rute: "matrixcore/auto" },
      { id: "autobygger", navn: "Visuell flow-bygger", beskrivelse: "iPaaS-bygger med ekte runtime.", type: "Innebygd", rute: "matrixcore/autobygger" },
      { id: "workflows", navn: "Workflows", beskrivelse: "Workflow-katalog med kjøringer.", type: "Innebygd", rute: "matrixcore/workflows" },
      { id: "wfbygger", navn: "Workflow-bygger", beskrivelse: "Visuell bygger for workflows.", type: "Innebygd", rute: "matrixcore/workflows-bygger" },
      { id: "wfkjor", navn: "Workflow-kjøringer", beskrivelse: "Logg og status for hver kjøring.", type: "Innebygd", rute: "matrixcore/workflows-kjoringer" },
      { id: "mcp", navn: "MCP-klienter (agentic)", beskrivelse: "Onboarding av ChatGPT, Copilot og Gemini.", type: "Innebygd + integrasjon", rute: "matrixcore/mcp-klienter", tags: ["MCP"] },
      { id: "orb", navn: "Orb AI (kunde-støtte)", beskrivelse: "Visuell kunde-AI med event-bus.", type: "Innebygd" },
    ],
  },
  {
    id: "okonomi",
    navn: "Betaling, faktura og regnskap",
    undertittel: "PSP-er, faktura-livssyklus og bokføring",
    moduler: [
      { id: "betalinger", navn: "Betalinger", beskrivelse: "Adapter for Stripe, Vipps og Klarna.", type: "Integrasjon", rute: "koblinger/betalinger", tags: ["Stripe", "Vipps", "Klarna"] },
      { id: "faktura", navn: "Faktura-livssyklus", beskrivelse: "Sekvensielle nummer, KID og NS 4102.", type: "Innebygd", rute: "nettbutikk/fakturaer" },
      { id: "regnskap", navn: "Regnskap", beskrivelse: "Konto-plan, posteringer og rapporter.", type: "Innebygd", rute: "nettbutikk/regnskap" },
      { id: "regnrapport", navn: "Regnskaps-rapport", beskrivelse: "MVA-rapport, hovedbok og resultat.", type: "Innebygd", rute: "matrixcore/regnskap-rapport" },
      { id: "avstem", navn: "Avstemming", beskrivelse: "Bank-import og automatisk matching.", type: "Innebygd", rute: "nettbutikk/avstemming" },
      { id: "bankimport", navn: "Bank-import", beskrivelse: "Import og matching av bank-bevegelser.", type: "Innebygd", rute: "nettbutikk/regnskap-import" },
      { id: "tripletex", navn: "Tripletex-integrasjon", beskrivelse: "Synk av salg, kunder og bilag.", type: "Integrasjon", tags: ["Tripletex"], ekstern: "https://www.tripletex.no" },
      { id: "mvaland", navn: "MVA per land", beskrivelse: "Sats-oppslag for EU og resten.", type: "Innebygd", rute: "nettbutikk/mva-land" },
      { id: "skatterapporter", navn: "Skatte-rapporter", beskrivelse: "OSS, CN22 og CN23.", type: "Innebygd", rute: "matrixcore/skatte-rapporter" },
      { id: "skattkonfig", navn: "Tax-engine konfig", beskrivelse: "Built-in, Avalara eller TaxJar per land.", type: "Innebygd + integrasjon", rute: "matrixcore/skatt-konfig", tags: ["Avalara", "TaxJar"] },
    ],
  },
  {
    id: "frakt",
    navn: "Frakt og 3PL",
    undertittel: "Carrier-integrasjoner og fraktbrev",
    moduler: [
      { id: "postnord", navn: "PostNord", beskrivelse: "Etiketter, sporing og rate-shop.", type: "Integrasjon", tags: ["PostNord"], ekstern: "https://www.postnord.no" },
      { id: "bring", navn: "Bring", beskrivelse: "Etiketter, sporing og rate-shop.", type: "Integrasjon", tags: ["Bring"], ekstern: "https://www.bring.no" },
      { id: "fraktkonfig", navn: "Frakt-konfig (3PL)", beskrivelse: "Avsender-info, default-carrier og vekter.", type: "Innebygd" },
    ],
  },
  {
    id: "kanaler",
    navn: "Salgskanaler og POS",
    undertittel: "Multi-channel og fysisk butikk",
    moduler: [
      { id: "kanalhub", navn: "Salgskanaler-hub", beskrivelse: "Oversikt over kanaler og synk.", type: "Innebygd", rute: "nettbutikk/kanaler" },
      { id: "kanaldetalj", navn: "Kanal-detaljer", beskrivelse: "Per-kanal innstillinger og status.", type: "Innebygd", rute: "nettbutikk/kanal" },
      { id: "posterm", navn: "POS-terminaler", beskrivelse: "Registrering av kasse-terminaler.", type: "Innebygd", rute: "nettbutikk/pos-terminaler" },
      { id: "poskasse", navn: "POS-kasse", beskrivelse: "Salg i fysisk butikk.", type: "Innebygd", rute: "nettbutikk/pos-kasse" },
      { id: "poskiosk", navn: "POS-kiosk", beskrivelse: "Selv-betjent kiosk-modus.", type: "Innebygd", rute: "nettbutikk/pos-kiosk" },
      { id: "wooimport", navn: "WooCommerce-import", beskrivelse: "Import fra WooCommerce-butikker.", type: "Integrasjon", rute: "matrixcore/store-imports", tags: ["WooCommerce"] },
    ],
  },
  {
    id: "integrasjoner",
    navn: "Tilkoblinger og API",
    undertittel: "Eksterne tjenester koblet til via API",
    moduler: [
      { id: "anthropic", navn: "Anthropic Claude", beskrivelse: "AI for innhold, support og analytics.", type: "Integrasjon", tags: ["AI"], ekstern: "https://www.anthropic.com" },
      { id: "openai", navn: "OpenAI GPT-4o", beskrivelse: "AI for kreativ-generering og analyse.", type: "Integrasjon", tags: ["AI"], ekstern: "https://platform.openai.com" },
      { id: "resend", navn: "Resend (transaksjons-e-post)", beskrivelse: "E-post-utsending med webhooks.", type: "Integrasjon", tags: ["E-post"], ekstern: "https://resend.com" },
      { id: "twilio", navn: "Twilio (SMS)", beskrivelse: "SMS-utsending og DLR.", type: "Integrasjon", tags: ["SMS"], ekstern: "https://www.twilio.com" },
      { id: "vapid", navn: "Web Push (VAPID)", beskrivelse: "Push-varsler i nettleser.", type: "Innebygd + integrasjon", tags: ["Push"] },
      { id: "stripe", navn: "Stripe", beskrivelse: "Kort-betaling med idempotente webhooks.", type: "Integrasjon", tags: ["PSP"], ekstern: "https://stripe.com" },
      { id: "vipps", navn: "Vipps", beskrivelse: "Betaling og recurring (agreementId).", type: "Integrasjon", tags: ["PSP"], ekstern: "https://vipps.no" },
      { id: "klarna", navn: "Klarna", beskrivelse: "Betal senere og delbetaling.", type: "Integrasjon", tags: ["PSP"], ekstern: "https://www.klarna.com" },
      { id: "tiktokads", navn: "TikTok Ads", beskrivelse: "Annonse-publisering og innsikt.", type: "Integrasjon", tags: ["Ads"], ekstern: "https://ads.tiktok.com" },
      { id: "metaads", navn: "Meta Ads", beskrivelse: "Annonse-publisering til Meta.", type: "Integrasjon", tags: ["Ads"] },
      { id: "googleads", navn: "Google Ads", beskrivelse: "Annonse-publisering til Google.", type: "Integrasjon", tags: ["Ads"] },
      { id: "bambuser", navn: "Bambuser Live Shopping", beskrivelse: "Live video-handel.", type: "Integrasjon", tags: ["Live"], ekstern: "https://bambuser.com" },
      { id: "objstorage", navn: "Object Storage", beskrivelse: "Lagring av media og eksport-filer.", type: "Integrasjon", tags: ["Lagring"] },
      { id: "baas", navn: "BaaS API (utvikler-konsoll)", beskrivelse: "API-nøkler, webhooks og audit.", type: "Innebygd", rute: "matrixcore/utvikler" },
      { id: "mcp-api", navn: "MCP-server (/mcp)", beskrivelse: "Verktøy-kall fra eksterne AI-klienter.", type: "Innebygd", rute: "matrixcore/mcp-klienter" },
    ],
  },
  {
    id: "multifront",
    navn: "Multi-tenant og fronter",
    undertittel: "Tenant → Org → Brand → Front",
    moduler: [
      { id: "setup", navn: "Setup-wizard", beskrivelse: "Steg-for-steg ny-front-onboarding.", type: "Innebygd", rute: "matrixcore/setup" },
      { id: "fronts", navn: "Fronter", beskrivelse: "Liste over fronter med domene.", type: "Innebygd", rute: "matrixcore/fronts" },
      { id: "temaer", navn: "Temaer", beskrivelse: "Per-front overstyringer og Hello-Front.", type: "Innebygd", rute: "matrixcore/temaer" },
      { id: "funksjoner", navn: "Funksjoner (felles)", beskrivelse: "Enhetlig funksjons-bryter (3 faner).", type: "Innebygd", rute: "matrixcore/funksjoner" },
      { id: "funkfront", navn: "Funksjoner per front", beskrivelse: "Storefront-features per front.", type: "Innebygd", rute: "matrixcore/funksjoner-per-front" },
      { id: "valuta", navn: "Valuta og språk", beskrivelse: "Multi-valuta og multi-locale.", type: "Innebygd", rute: "matrixcore/valuta-sprak" },
      { id: "design", navn: "Designer-oversikt", beskrivelse: "Design-fremdrift per front med sjekkliste.", type: "Innebygd", rute: "matrixcore/designer-oversikt" },
      { id: "deploy", navn: "Storefront-deploy", beskrivelse: "Drift-konfig for storefront-deployment.", type: "Innebygd", rute: "matrixcore/storefront-deploy" },
      { id: "slot", navn: "Design-slot-innhold", beskrivelse: "Per-front slot-innhold (tittel, CTA).", type: "Innebygd", rute: "matrixcore/design-slot-innhold" },
      { id: "network", navn: "Network-admin", beskrivelse: "Superadmin-oversikt over alle fronter.", type: "Innebygd", rute: "matrixcore/network", tags: ["Superadmin"] },
      { id: "saas", navn: "Plattform-fakturering", beskrivelse: "SaaS-økonomi og rate-limit per tenant.", type: "Innebygd", rute: "matrixcore/plattform-fakturering", tags: ["Superadmin"] },
    ],
  },
  {
    id: "drift",
    navn: "Drift, observability og sikkerhet",
    undertittel: "Logger, jobber, kø og ytelse",
    moduler: [
      { id: "audit", navn: "Audit-logg", beskrivelse: "Hvem gjorde hva, når.", type: "Innebygd", rute: "matrixcore/audit" },
      { id: "tilgang", navn: "Tilgangs-logg", beskrivelse: "Avviste og sensitive forsøk.", type: "Innebygd", rute: "matrixcore/tilgang-logg" },
      { id: "flags", navn: "Feature-flags", beskrivelse: "Av/på-brytere på funksjons-nivå.", type: "Innebygd", rute: "matrixcore/feature-flags" },
      { id: "status", navn: "Status og hendelser", beskrivelse: "Public-facing status-side.", type: "Innebygd", rute: "matrixcore/status-incidenter" },
      { id: "jobber", navn: "Jobber", beskrivelse: "Bakgrunns-jobber med retry.", type: "Innebygd", rute: "matrixcore/jobber" },
      { id: "driftsko", navn: "Driftskø", beskrivelse: "Operativ kø av jobber.", type: "Innebygd", rute: "matrixcore/driftsko" },
      { id: "natt", navn: "Natt-rapporter", beskrivelse: "Daglige rapporter i ettertid.", type: "Innebygd", rute: "matrixcore/nattrapporter" },
      { id: "backup", navn: "Backup", beskrivelse: "Backup-konfig og kjøringer.", type: "Innebygd", rute: "matrixcore/backup" },
      { id: "cache", navn: "Cache-statistikk", beskrivelse: "In-memory cache-helse.", type: "Innebygd", rute: "matrixcore/cache-stats" },
      { id: "kost", navn: "Kost og forbruk", beskrivelse: "Per-tenant kost-attribusjon.", type: "Innebygd", rute: "matrixcore/kost-forbruk" },
      { id: "tenantfeil", navn: "Tenant-feil", beskrivelse: "Feil per tenant for on-call.", type: "Innebygd", rute: "matrixcore/tenant-feil" },
      { id: "perf", navn: "Performance-budsjett", beskrivelse: "Ytelse-mål per side.", type: "Innebygd", rute: "matrixcore/perf-budsjett" },
      { id: "v1fail", navn: "Storefront-V1 failures", beskrivelse: "Siste skrivefeil mot storefront-API.", type: "Innebygd", rute: "matrixcore/storefront-v1-failures" },
      { id: "gdpr", navn: "GDPR-saker", beskrivelse: "DSAR-kø og slette-flyt.", type: "Innebygd", rute: "matrixcore/gdpr" },
      { id: "ssrf", navn: "SSRF-vern", beskrivelse: "Beskyttelse på alle eksterne URL-oppslag.", type: "Innebygd" },
    ],
  },
  {
    id: "checkout",
    navn: "Checkout, fraud og identitet",
    undertittel: "Sekvensiell pipeline med fail-closed",
    moduler: [
      { id: "bot", navn: "Bot-beskyttelse", beskrivelse: "Første ledd i checkout-pipeline.", type: "Innebygd" },
      { id: "zod", navn: "Zod-validering", beskrivelse: "Streng validering av input.", type: "Innebygd" },
      { id: "identitet", navn: "Identitet-graph-scoring", beskrivelse: "Scoring per kunde og enhet.", type: "Innebygd" },
      { id: "fraudpipe", navn: "Svindel-deteksjon", beskrivelse: "Cross-front signaler og pattern-engine.", type: "Innebygd" },
      { id: "smsverify", navn: "SMS-verifisering", beskrivelse: "Verifisering av telefon i checkout.", type: "Innebygd + integrasjon", tags: ["Twilio"] },
      { id: "kreditt", navn: "Kreditt-policy (B2B)", beskrivelse: "Kreditt-grenser og sjekk.", type: "Innebygd" },
      { id: "tracking", navn: "Tracking-firewall", beskrivelse: "Pixel-styring per consent.", type: "Innebygd" },
    ],
  },
  {
    id: "innstillinger",
    navn: "Org, team og innstillinger",
    undertittel: "Organisasjon, roller og maler",
    moduler: [
      { id: "orgprofil", navn: "Org-profil", beskrivelse: "Selskapsdata og branding.", type: "Innebygd", rute: "matrixcore/org-profil" },
      { id: "domener", navn: "Domener og lokaler", beskrivelse: "Domener, lokaler og host-aliaser.", type: "Innebygd", rute: "matrixcore/dom-lok" },
      { id: "fakt", navn: "Faktura og abonnement (egne)", beskrivelse: "Plattform-fakturering for tenanten.", type: "Innebygd", rute: "matrixcore/fakt-abo" },
      { id: "sso", navn: "SSO", beskrivelse: "SAML/OIDC innlogging.", type: "Innebygd + integrasjon", rute: "matrixcore/sso" },
      { id: "team", navn: "Team og roller", beskrivelse: "Brukere, roller og tilganger.", type: "Innebygd", rute: "matrixcore/team" },
      { id: "innst", navn: "Innstillinger", beskrivelse: "Generelle plattform-innstillinger.", type: "Innebygd", rute: "matrixcore/innst" },
      { id: "epostmal", navn: "E-post-maler", beskrivelse: "Maler med per-front overstyring.", type: "Innebygd", rute: "matrixcore/epostmaler" },
      { id: "smsmal", navn: "SMS-maler", beskrivelse: "Maler med per-front overstyring.", type: "Innebygd", rute: "matrixcore/sms-maler" },
      { id: "medlemskap", navn: "Medlemskap og community", beskrivelse: "Tiers, gated content og donor-modul.", type: "Innebygd", rute: "matrixcore/medlemskap" },
    ],
  },
];

const TYPE_BADGE: Record<ModulType, string> = {
  Innebygd: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Integrasjon: "bg-sky-50 text-sky-700 border-sky-200",
  "Innebygd + integrasjon": "bg-violet-50 text-violet-700 border-violet-200",
};

export default function Moduler() {
  const [, setLocation] = useLocation();
  const [sok, setSok] = useState("");
  const [aktivType, setAktivType] = useState<ModulType | "Alle">("Alle");

  const { totalt, innebygd, integrasjon, hybrid } = useMemo(() => {
    let i = 0, e = 0, h = 0, t = 0;
    for (const k of KATEGORIER) {
      for (const m of k.moduler) {
        t++;
        if (m.type === "Innebygd") i++;
        else if (m.type === "Integrasjon") e++;
        else h++;
      }
    }
    return { totalt: t, innebygd: i, integrasjon: e, hybrid: h };
  }, []);

  const filtrerteKategorier = useMemo(() => {
    const q = sok.trim().toLowerCase();
    return KATEGORIER.map((k) => ({
      ...k,
      moduler: k.moduler.filter((m) => {
        if (aktivType !== "Alle" && m.type !== aktivType) return false;
        if (!q) return true;
        return (
          m.navn.toLowerCase().includes(q) ||
          m.beskrivelse.toLowerCase().includes(q) ||
          (m.tags ?? []).some((t) => t.toLowerCase().includes(q))
        );
      }),
    })).filter((k) => k.moduler.length > 0);
  }, [sok, aktivType]);

  return (
    <NerveShell
      activeHub="matrixcore"
      brand="Royal Tan"
      productName="MATRIX"
      pageCrumbs={["MatrixCore", "Oversikt", "Moduler"]}
      pageTitle="Moduler"
      pageSubtitle="Full oversikt over moduler og funksjoner i bygget — innebygde flater og koblede integrasjoner"
      nav={matrixcoreNav("moduler")}
      accent={accent}
    >
      <div className="bg-stone-50 -m-6 p-6 min-h-full" data-testid="container-moduler">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-5">
          <StatCard label="Moduler totalt" value={totalt} testId="stat-totalt" />
          <StatCard label="Innebygd" value={innebygd} testId="stat-innebygd" tone="emerald" />
          <StatCard label="Integrasjoner" value={integrasjon} testId="stat-integrasjon" tone="sky" />
          <StatCard label="Innebygd + integrasjon" value={hybrid} testId="stat-hybrid" tone="violet" />
        </div>

        <div className="flex flex-col sm:flex-row gap-3 mb-5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-stone-400" />
            <Input
              value={sok}
              onChange={(e) => setSok(e.target.value)}
              placeholder="Søk etter modul, funksjon eller leverandør"
              className="pl-9"
              data-testid="input-sok-moduler"
            />
          </div>
          <div className="flex gap-2 flex-wrap">
            {(["Alle", "Innebygd", "Integrasjon", "Innebygd + integrasjon"] as const).map((t) => (
              <Button
                key={t}
                variant={aktivType === t ? "default" : "outline"}
                size="sm"
                onClick={() => setAktivType(t)}
                data-testid={`btn-filter-${t.replace(/\s\+\s/g, "-").replace(/\s/g, "-").toLowerCase()}`}
              >
                {t}
              </Button>
            ))}
          </div>
        </div>

        {filtrerteKategorier.length === 0 ? (
          <div
            className="text-center py-12 text-stone-500 border border-dashed border-stone-300 rounded-lg bg-white"
            data-testid="empty-moduler"
          >
            Ingen moduler matchet søket.
          </div>
        ) : (
          <div className="space-y-6">
            {filtrerteKategorier.map((kat) => (
              <section key={kat.id} data-testid={`kategori-${kat.id}`}>
                <header className="flex items-baseline justify-between mb-2">
                  <div>
                    <h2 className="text-lg font-semibold text-stone-900" data-testid={`tittel-${kat.id}`}>
                      {kat.navn}
                    </h2>
                    <p className="text-sm text-stone-500">{kat.undertittel}</p>
                  </div>
                  <span className="text-xs text-stone-500" data-testid={`teller-${kat.id}`}>
                    {kat.moduler.length} {kat.moduler.length === 1 ? "modul" : "moduler"}
                  </span>
                </header>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {kat.moduler.map((m) => (
                    <Card key={m.id} data-testid={`card-modul-${m.id}`} className="bg-white">
                      <CardHeader className="pb-2">
                        <div className="flex items-start justify-between gap-2">
                          <CardTitle className="text-sm font-semibold text-stone-900" data-testid={`navn-${m.id}`}>
                            {m.navn}
                          </CardTitle>
                          <Badge variant="outline" className={`text-[10px] shrink-0 ${TYPE_BADGE[m.type]}`} data-testid={`type-${m.id}`}>
                            {m.type}
                          </Badge>
                        </div>
                      </CardHeader>
                      <CardContent className="pt-0 space-y-3">
                        <p className="text-xs text-stone-600" data-testid={`beskrivelse-${m.id}`}>
                          {m.beskrivelse}
                        </p>
                        {m.tags && m.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {m.tags.map((t) => (
                              <span
                                key={t}
                                className="text-[10px] px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 border border-stone-200"
                                data-testid={`tag-${m.id}-${t.toLowerCase().replace(/\s/g, "-")}`}
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center gap-2 pt-1">
                          {m.rute && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              onClick={() => setLocation(`/admin/${m.rute}`)}
                              data-testid={`btn-apne-${m.id}`}
                            >
                              Åpne <ArrowRight className="size-3 ml-1" />
                            </Button>
                          )}
                          {m.ekstern && (
                            <a
                              href={m.ekstern}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs text-stone-600 hover:text-stone-900"
                              data-testid={`link-ekstern-${m.id}`}
                            >
                              Leverandør <ExternalLink className="size-3" />
                            </a>
                          )}
                          {!m.rute && !m.ekstern && (
                            <span className="text-[11px] text-stone-400" data-testid={`info-bakgrunn-${m.id}`}>
                              Bakgrunns-tjeneste — ingen egen flate
                            </span>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </NerveShell>
  );
}

function StatCard({
  label,
  value,
  testId,
  tone = "stone",
}: {
  label: string;
  value: number;
  testId: string;
  tone?: "stone" | "emerald" | "sky" | "violet";
}) {
  const toneClass = {
    stone: "text-stone-900",
    emerald: "text-emerald-700",
    sky: "text-sky-700",
    violet: "text-violet-700",
  }[tone];
  return (
    <div className="bg-white border border-stone-200 rounded-lg p-3" data-testid={testId}>
      <div className="text-xs text-stone-500">{label}</div>
      <div className={`text-2xl font-semibold ${toneClass}`}>{value}</div>
    </div>
  );
}
