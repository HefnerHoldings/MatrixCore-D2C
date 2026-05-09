// Task #638 — Innholds-katalog for `EmptyState`-komponenten.
//
// Én oppslags-tabell for hver admin-rute (komponent-navn) som kan vise en
// tom-tilstand. Hver oppføring fanger:
//   - hva siden er (én setning)
//   - hva den brukes til (3–4 punkter)
//   - hvordan komme i gang (3–4 steg)
//   - hvor i admin-strukturen den hører hjemme (brødsmule)
//   - et lite ikon/illustrasjon
//
// Tekstene er bokmål og brukes som-er. Endringer her er helt trygge —
// `EmptyState`-komponenten er rene presentasjons-data.

import type { EmptyStateContent } from "@/components/admin/EmptyState";

/**
 * Nøkkel = komponent-navn fra `client/src/pages/admin/_routes.ts`. Et oppslag
 * som mangler returnerer en generisk fallback (se `getEmptyState`).
 */
export const ADMIN_EMPTY_STATES: Record<string, EmptyStateContent> = {
  // ---------- INNHOLD ----------
  Artikler: {
    title: "Artikler",
    oneLineWhat:
      "Her holder du alt redaksjonelt innhold samlet — utkast, kø, publiserte og arkiverte artikler.",
    useCases: [
      { title: "Publiser nye artikler", body: "manuelt eller fra Autopilot." },
      { title: "Følg SEO- og LLM-score", body: "per artikkel og over tid." },
      { title: "Re-bruk artikler", body: "som grunnlag for kampanje-sider." },
      { title: "Arkivér gamle saker", body: "uten å miste historikk." },
    ],
    setupSteps: [
      { label: "Trykk «Ny artikkel» og velg en mal eller start blank." },
      { label: "Skriv inn tittel, brødtekst og legg til bilder." },
      { label: "Sjekk SEO/LLM-score i sidepanelet og publiser." },
      { label: "Bruk Autopilot for å la AI foreslå artikler i bulk." },
    ],
    adminPath: "matrixCORE → Innhold → Artikler",
    illustration: "✎",
  },
  Sider: {
    title: "Sider",
    oneLineWhat:
      "Statiske sider på fronten — om-oss, vilkår, FAQ — med samme editor som artikler.",
    useCases: [
      { title: "Om-oss og vilkår", body: "som lever utenfor blogg-feeden." },
      { title: "Hjelpeartikler" },
      { title: "Forhånds-publiserte landings-fragmenter" },
    ],
    setupSteps: [
      { label: "Trykk «Ny side» og velg en mal." },
      { label: "Sett URL-slug under SEO-fanen." },
      { label: "Publiser når du er ferdig." },
    ],
    adminPath: "matrixCORE → Innhold → Sider",
    illustration: "▤",
  },
  LandingsBygger: {
    title: "Landings-bygger",
    oneLineWhat:
      "Visuell bygger for kampanje-sider med blokk-bibliotek og A/B-test.",
    useCases: [
      { title: "Bygg kampanje-side på minutter" },
      { title: "Test to varianter mot hverandre" },
      { title: "Gjenbruk blokker fra biblioteket" },
    ],
    setupSteps: [
      { label: "Trykk «Ny landings-side» og velg en mal." },
      { label: "Dra inn blokker fra Blokk-biblioteket." },
      { label: "Lagre og koble til en kampanje." },
    ],
    adminPath: "matrixCORE → Innhold → Landings-bygger",
    illustration: "◧",
  },
  InnholdsAutomatikk: {
    title: "Innholds-automatikk",
    oneLineWhat:
      "Autopilot for hele produksjonsløpet: fra søkeord-research til publisert artikkel.",
    useCases: [
      { title: "Generer 10 artikler i uka uten å skrive selv" },
      { title: "Pipeline-eksperimenter med automatisk tilbakerulling" },
      { title: "Kanban-styring av artikler i flyt" },
    ],
    setupSteps: [
      { label: "Sett opp en innholds-plan med målgruppe og tema." },
      { label: "Aktivér ukentlig autopilot i innstillinger." },
      { label: "Følg med i Kanban-tavlen og godkjenn forslag." },
    ],
    adminPath: "matrixCORE → Innhold → Autopilot",
    illustration: "↻",
  },
  Mediebibliotek: {
    title: "Mediebibliotek",
    oneLineWhat:
      "Sentral mediebank for bilder og video — AI-analyserer, merker og gjenbruker.",
    useCases: [
      { title: "Last opp og kategorisér bilder" },
      { title: "Søk etter motiv og fargepalett" },
      { title: "Del biblioteket med partnere" },
    ],
    setupSteps: [
      { label: "Last opp eksisterende bilder via dra-og-slipp." },
      { label: "La AI auto-analysere bilder for tagger." },
      { label: "Bruk samlinger for å gruppere etter kampanje." },
    ],
    adminPath: "matrixCORE → Innhold → Mediebibliotek",
    illustration: "▥",
  },
  SeoRadar: {
    title: "SEO-radar",
    oneLineWhat:
      "Overvåker rangering, kannibalisering og helse på artiklene dine.",
    useCases: [
      { title: "Følg posisjon og synlighet på nøkkelord" },
      { title: "Få varsel om kannibalisering" },
      { title: "Se hvilke artikler som trenger oppdatering" },
    ],
    setupSteps: [
      { label: "Koble til Google Search Console under Koblinger." },
      { label: "Importer søkeord-listen din." },
      { label: "Aktivér ukentlig rapport." },
    ],
    adminPath: "matrixCORE → Innhold → SEO-radar",
    illustration: "◎",
  },
  Publiseringsplan: {
    title: "Publiseringsplan",
    oneLineWhat:
      "Kalender-visning av artikler, kampanjer og e-post-utsendelser.",
    useCases: [
      { title: "Planlegg innhold uker fram" },
      { title: "Se konflikter mellom kanaler" },
      { title: "Dra og slipp for å flytte publisering" },
    ],
    setupSteps: [
      { label: "Velg uke- eller måneds-visning." },
      { label: "Trykk «Ny oppføring» eller dra fra utkast-listen." },
      { label: "Lagre — endringen synker tilbake til kilde-systemet." },
    ],
    adminPath: "matrixCORE → Innhold → Kalender",
    illustration: "◷",
  },
  AbTestOppsetter: {
    title: "A/B-test-oppsetter",
    oneLineWhat:
      "Kjør hypotese-tester på landings-sider, e-post og kampanjer.",
    useCases: [
      { title: "Test to varianter samtidig" },
      { title: "Se vinner-variant med statistisk signifikans" },
      { title: "Promoter vinneren automatisk" },
    ],
    setupSteps: [
      { label: "Velg side eller kampanje du vil teste." },
      { label: "Sett opp variant A og B + suksess-kriterium." },
      { label: "Start testen og overvåk i sanntid." },
    ],
    adminPath: "matrixCORE → Innhold → A/B-test",
    illustration: "⇆",
  },
  Tema: {
    title: "Tema",
    oneLineWhat:
      "Per-front design-system med farger, typografi og blokk-overstyringer.",
    useCases: [
      { title: "Bytte primærfarge og logo" },
      { title: "Sette egen typografi" },
      { title: "Overstyre default-blokker" },
    ],
    setupSteps: [
      { label: "Velg fronten du vil endre." },
      { label: "Juster farger, fonter og logo." },
      { label: "Lagre — endringer synes umiddelbart på fronten." },
    ],
    adminPath: "matrixCORE → Innhold → Tema",
    illustration: "◑",
  },
  BlokkBibliotek: {
    title: "Blokk-bibliotek",
    oneLineWhat:
      "Gjenbrukbare innholds-blokker for landings-sider og artikler.",
    useCases: [
      { title: "Lag blokker én gang, bruk dem mange steder" },
      { title: "Versjonér og rull tilbake" },
      { title: "Del med flere fronter" },
    ],
    setupSteps: [
      { label: "Trykk «Ny blokk» og velg type." },
      { label: "Sett standard innhold og styling." },
      { label: "Bruk blokken fra Landings-bygger eller artikkel-editor." },
    ],
    adminPath: "matrixCORE → Innhold → Blokker",
    illustration: "▦",
  },
  CookieBannerEditor: {
    title: "Cookie-banner",
    oneLineWhat:
      "Rediger samtykke-banner og kategorier — synlig på alle fronter.",
    useCases: [
      { title: "Tilpass tekst og knappe-etiketter" },
      { title: "Slå av/på kategorier" },
      { title: "Forhåndsvis hvordan banneret vises" },
    ],
    setupSteps: [
      { label: "Velg posisjon (bunn, topp eller modal)." },
      { label: "Skriv tekst for hver kategori." },
      { label: "Lagre og verifiser i kasse-flyten." },
    ],
    adminPath: "matrixCORE → Innhold → Cookie-banner",
    illustration: "◫",
  },

  // ---------- NETTBUTIKK ----------
  Produkter: {
    title: "Produkter",
    oneLineWhat:
      "Hele katalogen — produkter, varianter, lager og pris-historikk.",
    useCases: [
      { title: "Legg til nye produkter manuelt eller via import" },
      { title: "Hold lager og pris i synk med WooCommerce" },
      { title: "Sett opp bundle-pakker og kit" },
    ],
    setupSteps: [
      { label: "Trykk «Nytt produkt» eller importér fra Excel." },
      { label: "Sett pris, lager og bilde." },
      { label: "Knytt produktet til en kategori og publiser." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Produkter",
    illustration: "□",
  },
  Tilbud: {
    title: "Tilbud / Drafts",
    oneLineWhat:
      "Salgs-tilbud og utkast med betalingslenke — kunder kan akseptere uten innlogging.",
    useCases: [
      { title: "Send tilbud til B2B-kunder", body: "med org.nr og MVA-snapshot." },
      { title: "Generer betalingslenke", body: "Stripe / Vipps / Klarna eller manuell faktura." },
      { title: "Konverter aksepterte tilbud til ordre", body: "med automatisk faktura-utstedelse." },
      { title: "Følg sendt → sett → akseptert", body: "i én tabell med status-pil." },
    ],
    setupSteps: [
      { label: "Trykk «Opprett tilbud» og fyll ut kunde, linjer, MVA og betaling." },
      { label: "Send tilbudet — du får en offentlig lenke å dele med kunden." },
      { label: "Når kunden aksepterer (eller du markerer det), trykk «Til ordre»." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Tilbud",
    illustration: "▤",
  },
  Ordre: {
    title: "Ordre",
    oneLineWhat:
      "Alle ordre samlet — pending, betalte, kansellerte og refunderte.",
    useCases: [
      { title: "Følg ordre-flyten i sanntid" },
      { title: "Kjør refusjoner og kanselleringer" },
      { title: "Se attribusjon per ordre" },
    ],
    setupSteps: [
      { label: "Trykk på en ordre for full detalj-visning." },
      { label: "Bruk filtre for status, beløp eller kunde." },
      { label: "Eksportér utvalg til CSV ved behov." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Ordre",
    illustration: "≡",
  },
  KundeVerkstedet: {
    title: "Kunde-verksted",
    oneLineWhat:
      "Sentral 360°-visning av hver kunde med ordrehistorikk, sporing og AI-anbefalinger.",
    useCases: [
      { title: "Slå sammen duplikater" },
      { title: "Send personlig e-post fra Kunde-Hub" },
      { title: "Se RFM/CLV-analyse" },
    ],
    setupSteps: [
      { label: "Trykk på en kunde for å åpne hub-en." },
      { label: "Bruk verktøy-sidepanelet for handlinger." },
      { label: "Sett tag-er for å gruppere kunder." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Kunder",
    illustration: "◉",
  },
  Anmeldelser: {
    title: "Anmeldelser",
    oneLineWhat:
      "Modererer kunde-anmeldelser fra fronten og partner-portaler.",
    useCases: [
      { title: "Godkjenn eller avvis nye anmeldelser" },
      { title: "Svar offentlig fra admin" },
      { title: "Eksportér til markedsføring" },
    ],
    setupSteps: [
      { label: "Aktivér review-funksjonen for fronten under Funksjoner." },
      { label: "Sett moderasjons-regler i innstillingene." },
      { label: "Behandle nye saker fra køen." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Anmeldelser",
    illustration: "★",
  },
  AbonnementsMotoren: {
    title: "Abonnements-motoren",
    oneLineWhat:
      "Aktive abonnement, fornyelser, pause-håndtering og churn.",
    useCases: [
      { title: "Følg abonnenter og MRR" },
      { title: "Endre frekvens eller pause på vegne av kunde" },
      { title: "Se churn-risiko-modell" },
    ],
    setupSteps: [
      { label: "Sett opp en abonnement-plan." },
      { label: "Knytt produktet til planen." },
      { label: "Følg dashbordet for fornyelser og pause." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Abonnement",
    illustration: "↻",
  },
  Lager: {
    title: "Lager",
    oneLineWhat: "Lagerstatus per produkt og lokasjon.",
    useCases: [
      { title: "Få varsel ved lavt lager" },
      { title: "Bestill påfyll fra leverandør" },
      { title: "Manuell justering med begrunnelse" },
    ],
    setupSteps: [
      { label: "Sett re-orderingspunkt per produkt." },
      { label: "Importér startverdier fra leverandør." },
      { label: "Aktivér daglig snapshot." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Lager",
    illustration: "▢",
  },
  Innkjopsordrer: {
    title: "Innkjøps-ordrer",
    oneLineWhat: "Bestilling og oppfølging mot leverandør.",
    useCases: [
      { title: "Lage og sende PO" },
      { title: "Følge med på leveranse" },
      { title: "Matche fakturaer mot mottak" },
    ],
    setupSteps: [
      { label: "Legg til en leverandør." },
      { label: "Lag en ny innkjøps-ordre." },
      { label: "Registrér mottak når varene kommer." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Innkjøp",
    illustration: "▤",
  },
  Refusjoner: {
    title: "Refusjoner",
    oneLineWhat: "Returnerte og refunderte ordre på ett sted.",
    useCases: [
      { title: "Behandle refusjons-saker" },
      { title: "Se grunner og trender" },
      { title: "Eksportér regnskap-bilag" },
    ],
    setupSteps: [
      { label: "Sett refusjons-policy i innstillinger." },
      { label: "Behandle nye saker fra køen." },
      { label: "Følg total refusjons-andel i dashbord." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Refusjoner",
    illustration: "↶",
  },
  Returbehandling: {
    title: "Retur-behandling",
    oneLineWhat: "Behandle RMA-saker fra kunde-portalen.",
    useCases: [
      { title: "Generer fraktlapper" },
      { title: "Følg sak-livssyklus" },
      { title: "Knytt til ordre og refusjon" },
    ],
    setupSteps: [
      { label: "Konfigurér PostNord/Bring under Koblinger." },
      { label: "Sett retur-frist og policy." },
      { label: "Behandle saker etter hvert som de kommer inn." },
    ],
    adminPath: "matrixCORE → Nettbutikk → RMA",
    illustration: "↺",
  },
  Rabatter: {
    title: "Rabatter",
    oneLineWhat: "Rabatt-koder og automatiske kampanje-tilbud.",
    useCases: [
      { title: "Generere unike koder" },
      { title: "Sette regler (kjøp X, få Y)" },
      { title: "Følge bruk og effekt" },
    ],
    setupSteps: [
      { label: "Trykk «Ny rabatt» og velg type." },
      { label: "Sett betingelser og varighet." },
      { label: "Aktivér og del koden." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Rabatter",
    illustration: "%",
  },
  Gavekort: {
    title: "Gavekort",
    oneLineWhat: "Salg, innløsning og saldo for gavekort.",
    useCases: [
      { title: "Salg av gavekort fra kasse" },
      { title: "Manuell utstedelse" },
      { title: "Spore innløsning og saldo" },
    ],
    setupSteps: [
      { label: "Sett standard verdier og gyldighet." },
      { label: "Lag et gavekort manuelt for å teste." },
      { label: "Send kunde via e-post." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Gavekort",
    illustration: "✦",
  },
  Bundles: {
    title: "Bundles",
    oneLineWhat: "Sett-pakker av flere produkter med kombinert pris.",
    useCases: [
      { title: "Lag «kjøp 2 få 3»-pakker" },
      { title: "Tilby starter-bokser" },
      { title: "Spore pakke-salg separat" },
    ],
    setupSteps: [
      { label: "Velg produktene som inngår." },
      { label: "Sett pakke-pris og synlighet." },
      { label: "Publiser og koble til en kampanje." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Bundles",
    illustration: "▣",
  },

  // ---------- MARKEDSFØRING ----------
  Annonser: {
    title: "Annonser",
    oneLineWhat:
      "Aktive ad-sett, kreative varianter og siste ytelse på tvers av kanaler.",
    useCases: [
      { title: "Se ROAS per kreativ" },
      { title: "Stoppe svakt ytende annonser" },
      { title: "Få AI-anbefalinger om optimalisering" },
    ],
    setupSteps: [
      { label: "Koble til Meta og Google under Koblinger." },
      { label: "Synk historiske kampanjer." },
      { label: "Bruk Studio for å lage nye varianter." },
    ],
    adminPath: "matrixCORE → Marked → Annonser",
    illustration: "◊",
  },
  EpostFlows: {
    title: "E-post-flows",
    oneLineWhat: "Automatiserte e-post-sekvenser med trigger-regler.",
    useCases: [
      { title: "Velkomst-flow for nye kunder" },
      { title: "Vinn-tilbake-flow ved churn-risiko" },
      { title: "Trinn-vis nurture etter første kjøp" },
    ],
    setupSteps: [
      { label: "Trykk «Ny flow» og velg trigger." },
      { label: "Bygg trinn med E-post-bygger." },
      { label: "Aktivér og overvåk leveranse." },
    ],
    adminPath: "matrixCORE → Marked → E-post-flows",
    illustration: "✉",
  },
  SmsFlows: {
    title: "SMS-flows",
    oneLineWhat: "Automatiserte SMS-sekvenser via Twilio.",
    useCases: [
      { title: "Påminnelse ved abandoned cart" },
      { title: "Bekreftelse ved utsendelse" },
      { title: "Re-engasjement etter inaktivitet" },
    ],
    setupSteps: [
      { label: "Sjekk at Twilio er koblet under Koblinger." },
      { label: "Lag en flow med trigger og meldinger." },
      { label: "Test mot eget nummer før aktivering." },
    ],
    adminPath: "matrixCORE → Marked → SMS-flows",
    illustration: "≡",
  },
  PushFlows: {
    title: "Push-varsler",
    oneLineWhat: "Web push og mobil-push for re-engasjement.",
    useCases: [
      { title: "Sende push ved nye kampanjer" },
      { title: "Vinn-tilbake etter inaktivitet" },
      { title: "Cross-channel utsendelser" },
    ],
    setupSteps: [
      { label: "Aktivér push-permission på fronten." },
      { label: "Sett opp en push-flow og malen for varselet." },
      { label: "Test ved å trigge fra demo-data." },
    ],
    adminPath: "matrixCORE → Marked → Push",
    illustration: "◔",
  },
  CrossChannel: {
    title: "Cross-channel",
    oneLineWhat:
      "Send samme melding via e-post + SMS + push fra ett oppsett.",
    useCases: [
      { title: "Synkronisert produktlansering" },
      { title: "Time-shift mellom kanaler" },
      { title: "Følg leveranse per kanal" },
    ],
    setupSteps: [
      { label: "Velg målgruppe og kanaler." },
      { label: "Skriv én melding — vi konverterer per kanal." },
      { label: "Planlegg utsendelse." },
    ],
    adminPath: "matrixCORE → Marked → Kryss-kanal",
    illustration: "⇄",
  },
  AdCreativeStudio: {
    title: "Ad Creative Studio",
    oneLineWhat:
      "5-stegs AI-drevet produksjon av annonse-bilder og -video.",
    useCases: [
      { title: "Generere bilder med produkt-overlay" },
      { title: "Lage 6 sek video-snutter" },
      { title: "Kvalitetssjekk via Quality Gate" },
    ],
    setupSteps: [
      { label: "Velg vinkel og persona." },
      { label: "La motorene generere kandidat-varianter." },
      { label: "Godkjenn og send til kampanje." },
    ],
    adminPath: "matrixCORE → Marked → Studio",
    illustration: "◈",
  },
  Malgrupper: {
    title: "Målgrupper",
    oneLineWhat:
      "Definer og synkronisér målgrupper mot Meta, Google og e-post-systemer.",
    useCases: [
      { title: "Bygg lookalike fra topp-CLV-kunder" },
      { title: "Eksklusjons-lister for re-targeting" },
      { title: "Segment for nurture-kampanje" },
    ],
    setupSteps: [
      { label: "Lag en målgruppe i Segment-bygger." },
      { label: "Velg ad-konto for synk." },
      { label: "Aktivér automatisk re-synk." },
    ],
    adminPath: "matrixCORE → Marked → Målgrupper",
    illustration: "◧",
  },
  Affiliates: {
    title: "Affiliates",
    oneLineWhat:
      "Affiliate-administrasjon, kommisjoner og utbetalinger.",
    useCases: [
      { title: "Registrere nye affiliates" },
      { title: "Spore klikk og konvertering per partner" },
      { title: "Generere månedlige utbetalinger" },
    ],
    setupSteps: [
      { label: "Aktivér affiliate-systemet under Koblinger." },
      { label: "Inviter første partner." },
      { label: "Sjekk dashbordet for klikk og salg." },
    ],
    adminPath: "matrixCORE → Marked → Affiliates",
    illustration: "◇",
  },
  EpostOutbox: {
    title: "E-post-utboks",
    oneLineWhat: "Live-kø for utgående e-post med leveranse-status.",
    useCases: [
      { title: "Følge leveranse per melding" },
      { title: "Re-prøve ved bounce" },
      { title: "Granskning av spam-trender" },
    ],
    setupSteps: [
      { label: "Sjekk at Resend er koblet under Koblinger." },
      { label: "Verifisér avsender-domene." },
      { label: "Følg utboksen i sanntid." },
    ],
    adminPath: "matrixCORE → Marked → Utboks",
    illustration: "≡",
  },
  EpostMalerSide: {
    title: "E-post-maler",
    oneLineWhat:
      "Sentralt bibliotek av transaksjons- og kampanje-maler.",
    useCases: [
      { title: "Holde malene konsistente" },
      { title: "Overstyre per front" },
      { title: "Forhåndsvis før utsending" },
    ],
    setupSteps: [
      { label: "Velg malen du vil endre." },
      { label: "Tilpass merke-tekst og logo." },
      { label: "Lagre — endringer brukes ved neste utsending." },
    ],
    adminPath: "matrixCORE → MatrixCore → E-post-maler",
    illustration: "▤",
  },

  // ---------- KOBLINGER ----------
  KoblingerHub: {
    title: "Koblinger",
    oneLineWhat:
      "Sentral oversikt over alle eksterne tjenester — status, helse og oppkobling.",
    useCases: [
      { title: "Sjekke at Meta, Google og WooCommerce snakker sammen" },
      { title: "Rotere nøkler" },
      { title: "Få varsel ved feilende synk" },
    ],
    setupSteps: [
      { label: "Trykk på en kobling for å sette nøkler." },
      { label: "Kjør «Test kobling» for å verifisere." },
      { label: "Aktivér helse-overvåkning." },
    ],
    adminPath: "matrixCORE → Koblinger → Oversikt",
    illustration: "◇",
  },
  Integrasjoner: {
    title: "Integrasjoner",
    oneLineWhat:
      "Universelt connector-fundament med webhook-mottak og felt-mapping.",
    useCases: [
      { title: "Bygg ny kobling uten kode" },
      { title: "Eksperimenter med mapping" },
      { title: "Replay webhook-events" },
    ],
    setupSteps: [
      { label: "Velg ferdig-bygd connector eller lag egen." },
      { label: "Sett mapping-regler i editoren." },
      { label: "Aktivér og test mot sandbox." },
    ],
    adminPath: "matrixCORE → Koblinger → Integrasjoner",
    illustration: "⌘",
  },
  Webhooks: {
    title: "Webhooks",
    oneLineWhat: "Inn- og utgående webhooks med replay og signatur-sjekk.",
    useCases: [
      { title: "Se hver hendelse som er sendt eller mottatt" },
      { title: "Re-spille en feilende hendelse" },
      { title: "Verifisere signatur for innkommende calls" },
    ],
    setupSteps: [
      { label: "Lag en endpoint og kopiér secret." },
      { label: "Velg events du vil abonnere på." },
      { label: "Test ved å trigge fra eksternt system." },
    ],
    adminPath: "matrixCORE → Koblinger → Webhooks",
    illustration: "↻",
  },
  ApiNokler: {
    title: "API-nøkler",
    oneLineWhat: "Generér og administrér API-tilgang for partnere og scripts.",
    useCases: [
      { title: "Lage nøkkel per integrasjon" },
      { title: "Begrense scope" },
      { title: "Rotere nøkler" },
    ],
    setupSteps: [
      { label: "Trykk «Ny nøkkel» og velg scope." },
      { label: "Kopiér nøkkelen — den vises kun én gang." },
      { label: "Følg bruk i nøkkel-tabellen." },
    ],
    adminPath: "matrixCORE → Koblinger → API-nøkler",
    illustration: "◔",
  },
  RegnskapsKonnektor: {
    title: "Regnskaps-konnektor",
    oneLineWhat: "Synker ordre, fakturaer og kunder til regnskaps-system.",
    useCases: [
      { title: "Daglig automatisk overføring" },
      { title: "Manuell re-synk ved feil" },
      { title: "Avstemming av fakturaer" },
    ],
    setupSteps: [
      { label: "Velg regnskaps-system og legg til API-nøkkel." },
      { label: "Marker hvilke kontoer som skal brukes." },
      { label: "Aktivér daglig synk." },
    ],
    adminPath: "matrixCORE → Koblinger → Regnskap",
    illustration: "$",
  },
  StripeBetalinger: {
    title: "Betalinger",
    oneLineWhat: "Betalings-leverandør-oppsett og live-transaksjoner.",
    useCases: [
      { title: "Test live betalinger" },
      { title: "Replay webhook-hendelser" },
      { title: "Følg suksess-rate per leverandør" },
    ],
    setupSteps: [
      { label: "Legg inn API-nøkler for leverandøren." },
      { label: "Test med en sandbox-ordre." },
      { label: "Aktivér leverandøren i Innstillinger." },
    ],
    adminPath: "matrixCORE → Koblinger → Betalinger",
    illustration: "$",
  },

  // ---------- MATRIXCORE ----------
  RapportBygger: {
    title: "Rapport-bygger",
    oneLineWhat:
      "Bygg egne rapporter med naturlig språk eller drag-og-slipp.",
    useCases: [
      { title: "Lag tilpassede dashbord" },
      { title: "Planlegg leveranse på e-post" },
      { title: "Eksportér til CSV eller PDF" },
    ],
    setupSteps: [
      { label: "Trykk «Ny rapport» og velg datakilde." },
      { label: "Beskriv rapporten på norsk." },
      { label: "Lagre og planlegg leveranse." },
    ],
    adminPath: "matrixCORE → MatrixCore → Rapport-bygger",
    illustration: "≡",
  },
  Automatiseringer: {
    title: "Automatiseringer",
    oneLineWhat:
      "Regel-baserte automatiseringer på tvers av admin-modulene.",
    useCases: [
      { title: "Send e-post når en VIP-kunde bestiller" },
      { title: "Pause kampanje ved lav ROAS" },
      { title: "Tag-ing av nye kunder per kanal" },
    ],
    setupSteps: [
      { label: "Velg trigger og handling." },
      { label: "Sett betingelser." },
      { label: "Aktivér og overvåk i kjøringer." },
    ],
    adminPath: "matrixCORE → MatrixCore → Automatiseringer",
    illustration: "↻",
  },
  Workflows: {
    title: "Workflows",
    oneLineWhat: "Visuell workflow-bygger for komplekse forretningsprosesser.",
    useCases: [
      { title: "Onboarding-flyt for nye kunder" },
      { title: "Multi-step godkjennings-prosess" },
      { title: "Cross-system iPaaS-flyter" },
    ],
    setupSteps: [
      { label: "Trykk «Ny workflow» i bygger-en." },
      { label: "Dra inn trigger, handlinger og betingelser." },
      { label: "Test og publiser." },
    ],
    adminPath: "matrixCORE → MatrixCore → Workflows",
    illustration: "⌘",
  },
  AiPolicies: {
    title: "AI-policies",
    oneLineWhat:
      "Sett rammeverk for hva AI får skrive, generere og publisere.",
    useCases: [
      { title: "Forby visse begreper" },
      { title: "Krev menneskelig review for visse handlinger" },
      { title: "Sett tone-of-voice-grenser" },
    ],
    setupSteps: [
      { label: "Lag en ny policy og beskriv reglene." },
      { label: "Knytt policy til en modul (artikler, ad-creatives, e-post)." },
      { label: "Aktivér." },
    ],
    adminPath: "matrixCORE → MatrixCore → AI-policies",
    illustration: "◇",
  },
  AuditLogg: {
    title: "Audit-logg",
    oneLineWhat: "Komplett historikk over admin-handlinger og system-events.",
    useCases: [
      { title: "Etterforske endringer" },
      { title: "Compliance-rapportering" },
      { title: "Granske sletting" },
    ],
    setupSteps: [
      { label: "Bruk filtre for bruker, modul eller tidsrom." },
      { label: "Eksportér uthent for revisor." },
    ],
    adminPath: "matrixCORE → MatrixCore → Audit-logg",
    illustration: "▤",
  },
  TeamRoller: {
    title: "Team & roller",
    oneLineWhat: "Inviter brukere og styr tilgang per rolle og front.",
    useCases: [
      { title: "Inviter nye admin-brukere" },
      { title: "Sett rolle og front-tilgang" },
      { title: "Deaktivér eldre kontoer" },
    ],
    setupSteps: [
      { label: "Trykk «Inviter medlem»." },
      { label: "Velg rolle og front." },
      { label: "Send invitasjon." },
    ],
    adminPath: "matrixCORE → MatrixCore → Team",
    illustration: "◐",
  },
  Fronts: {
    title: "Fronter",
    oneLineWhat:
      "Alle storefront-fronter med branding, domener og betalings-konfig.",
    useCases: [
      { title: "Lag ny front fra mal" },
      { title: "Bytt default-front" },
      { title: "Pek nytt domene" },
    ],
    setupSteps: [
      { label: "Trykk «+ Ny front»." },
      { label: "Gå gjennom 6-stegs wizarden." },
      { label: "Aktivér fronten når den er klar." },
    ],
    adminPath: "matrixCORE → MatrixCore → Fronter",
    illustration: "◧",
  },
  FunksjonerPerFront: {
    title: "Funksjoner per front",
    oneLineWhat:
      "Skru av/på storefront-features per front uten ny deploy.",
    useCases: [
      { title: "Pilot en ny feature på én front først" },
      { title: "Slå av portal hvis fronten ikke har det" },
      { title: "Custom override-melding ved av-feature" },
    ],
    setupSteps: [
      { label: "Velg fronten øverst i venstre kolonne." },
      { label: "Skru av/på funksjoner." },
      { label: "Lagre — endringer trer i kraft umiddelbart." },
    ],
    adminPath: "matrixCORE → MatrixCore → Funksjoner per front",
    illustration: "⊞",
  },
  Backup: {
    title: "Backup",
    oneLineWhat: "Database-backup og restore-punkter.",
    useCases: [
      { title: "Lag manuell backup før risiko-endring" },
      { title: "Last ned eksport" },
      { title: "Sjekk siste auto-backup" },
    ],
    setupSteps: [
      { label: "Aktivér daglig auto-backup i innstillinger." },
      { label: "Lag manuell backup før migrasjon." },
      { label: "Last ned ved behov." },
    ],
    adminPath: "matrixCORE → MatrixCore → Backup",
    illustration: "▤",
  },
  GdprSaker: {
    title: "GDPR-saker",
    oneLineWhat:
      "DSAR-kø — eksport- og slette-forespørsler med 30-dagers SLA.",
    useCases: [
      { title: "Behandle innsyns-forespørsel" },
      { title: "Slette personopplysninger" },
      { title: "Levere CSV-eksport til kunde" },
    ],
    setupSteps: [
      { label: "Følg ny sak fra køen." },
      { label: "Generer eksport eller utfør sletting." },
      { label: "Marker saken som ferdig." },
    ],
    adminPath: "matrixCORE → MatrixCore → GDPR-saker",
    illustration: "!",
  },
  FeatureFlags: {
    title: "Feature flags",
    oneLineWhat: "Drift-konsoll for gradvis utrulling og kill-switch.",
    useCases: [
      { title: "Rull ut feature på 5 % av trafikk" },
      { title: "Skru av feature umiddelbart ved feil" },
      { title: "Segment-baserte regler" },
    ],
    setupSteps: [
      { label: "Lag en ny flag med default-verdi." },
      { label: "Sett rollout-prosent eller segment." },
      { label: "Overvåk effekten." },
    ],
    adminPath: "matrixCORE → MatrixCore → Feature flags",
    illustration: "◐",
  },
  Jobber: {
    title: "Jobber",
    oneLineWhat: "Bakgrunnsjobber, status og retry.",
    useCases: [
      { title: "Følg lange jobber" },
      { title: "Retry en feilende jobb" },
      { title: "Avbryt fastlåst jobb" },
    ],
    setupSteps: [
      { label: "Sjekk «aktive» jobber for å se hva som kjører." },
      { label: "Bruk «retry» eller «cancel» ved behov." },
    ],
    adminPath: "matrixCORE → MatrixCore → Jobber",
    illustration: "↻",
  },
  Temaer: {
    title: "Temaer",
    oneLineWhat:
      "Alle storefront-fronter med tema-status, kontrakt-sjekk og «Lag kopi».",
    useCases: [
      { title: "Verifisere at en front fortsatt snakker kontrakten" },
      { title: "Lage en ny front-kopi fra Hello-Front-malen" },
      { title: "Tømme demo-data fra Hello-Front" },
    ],
    setupSteps: [
      { label: "Sjekk kontrakt-statusen for hver front." },
      { label: "Trykk «Lag kopi» for å lansere create-front-flowen." },
      { label: "Tøm demo-data når fronten er klar for ekte innhold." },
    ],
    adminPath: "matrixCORE → MatrixCore → Temaer",
    illustration: "◐",
  },
  Aktivitet: {
    title: "Aktivitet",
    oneLineWhat: "Sanntids-feed over alt som skjer i admin — pålogginger, redigeringer, jobber, varsler.",
    useCases: [
      { title: "Følge med på hva agenter og brukere gjør" },
      { title: "Spore opp hvem som endret en innstilling" },
      { title: "Se siste system-hendelser i ett blikk" },
    ],
    setupSteps: [
      { label: "Filtrér på type, bruker eller modul." },
      { label: "Klikk en hendelse for full detalj." },
    ],
    adminPath: "matrixCORE → MatrixCore → Aktivitet",
    illustration: "◔",
  },
  Driftsko: {
    title: "Driftskø",
    oneLineWhat: "Operativ kø av jobber og handlinger som agentene/Kaptein har lagt opp for deg.",
    useCases: [
      { title: "Godkjenne forslag fra agentene" },
      { title: "Forkaste eller utsette handlinger" },
      { title: "Følge progresjon på pågående jobber" },
    ],
    setupSteps: [
      { label: "Bruk filter for å velge prioritet eller modul." },
      { label: "Trykk «godkjenn» eller «avvis» per rad." },
    ],
    adminPath: "matrixCORE → MatrixCore → Driftskø",
    illustration: "≡",
  },
  Feilrapport: {
    title: "Feilrapport",
    oneLineWhat: "Samler alle ufanga unntak fra server og front så ingenting forsvinner i loggen.",
    useCases: [
      { title: "Se hyppigste feil siste døgn" },
      { title: "Spore opp en spesifikk stack-trace" },
      { title: "Markere en feil som behandlet" },
    ],
    setupSteps: [
      { label: "Sortér på «sist sett» eller «antall»." },
      { label: "Klikk en rad for full kontekst." },
    ],
    adminPath: "matrixCORE → MatrixCore → Feilrapport",
    illustration: "!",
  },
  Ga4Konfig: {
    title: "GA4-konfig",
    oneLineWhat: "Måle-id, konvertering og hendelses-mapping mot Google Analytics 4.",
    useCases: [
      { title: "Sette opp ny GA4-property" },
      { title: "Bekrefte at events sendes inn" },
      { title: "Mappe interne event-navn til GA4" },
    ],
    setupSteps: [
      { label: "Lim inn G-XXXXXXX måle-id." },
      { label: "Velg events som skal regnes som konverteringer." },
      { label: "Test med live-feed-knappen." },
    ],
    adminPath: "matrixCORE → Marked → GA4-konfig",
    illustration: "◧",
  },
  Innstillinger: {
    title: "Innstillinger",
    oneLineWhat: "Generelle organisasjons- og preferanse-innstillinger for hele matrixCORE.",
    useCases: [
      { title: "Endre språk og tidssoner" },
      { title: "Justere standard-roller for nye brukere" },
      { title: "Skru av/på modul-flagg" },
    ],
    setupSteps: [
      { label: "Velg seksjon i venstre meny." },
      { label: "Endring lagres automatisk når du forlater feltet." },
    ],
    adminPath: "matrixCORE → MatrixCore → Innstillinger",
    illustration: "◎",
  },
  MatrixCorePanel: {
    title: "Start",
    oneLineWhat: "Hovedoversikt over alt som skjer på tvers av fronter, agenter og operatører.",
    useCases: [
      { title: "Pulse-toppen — siste døgn i ett blikk" },
      { title: "Driftskø + AI-handlinger samlet" },
      { title: "Snarvei til alle hub-er" },
    ],
    setupSteps: [
      { label: "Velg en hub i toppstrip-en." },
      { label: "Eller åpne Aktivitet for full feed." },
    ],
    adminPath: "matrixCORE → Start",
    illustration: "◉",
  },
  NetworkAdmin: {
    title: "Nettverks-admin",
    oneLineWhat: "Domener, DNS, SSL-status og nettverks-helse for alle fronter.",
    useCases: [
      { title: "Re-utstede sertifikater" },
      { title: "Verifisere DNS for ny front" },
      { title: "Overvåke uptime per domene" },
    ],
    setupSteps: [
      { label: "Velg en front for å se nettverks-status." },
      { label: "Trykk «sjekk nå» for ad-hoc verifisering." },
    ],
    adminPath: "matrixCORE → MatrixCore → Nettverks-admin",
    illustration: "⌬",
  },
  PlattformFakturering: {
    title: "Plattform-fakturering",
    oneLineWhat: "Fakturaer mot tenant-er som bruker matrixCORE — egenfaktura mot underkunder.",
    useCases: [
      { title: "Generere månedsfakturaer" },
      { title: "Justere abonnement per tenant" },
      { title: "Eksportere til regnskap" },
    ],
    setupSteps: [
      { label: "Sjekk åpne måneder i tabellen." },
      { label: "Trykk «generér» for periode-fakturaer." },
    ],
    adminPath: "matrixCORE → MatrixCore → Plattform-fakturering",
    illustration: "₪",
  },
  Prislister: {
    title: "Prislister (B2B)",
    oneLineWhat:
      "Egne priser per kunde eller organisasjonsnummer — for B2B-avtaler, salongspris og volumrabatter.",
    useCases: [
      { title: "Forhandlede B2B-priser per kunde" },
      { title: "Salongs-/grossist-prislister" },
      { title: "Tildele samme prisliste til alle kunder under et org.nr" },
      { title: "Bulk-importere lange prislister fra CSV" },
    ],
    setupSteps: [
      { label: "Opprett en ny prisliste (navn + valuta + B2B/B2C)." },
      { label: "Legg til linjer manuelt eller importer CSV-fil." },
      { label: "Knytt prislisten til kunde via søk eller til org.nr." },
    ],
    adminPath: "matrixCORE → Salg → Prislister (B2B)",
    illustration: "₪",
  },
  PrisImport: {
    title: "Prisimport",
    oneLineWhat: "Bulk-oppdatering av priser fra CSV/Excel — med diff og forhåndsvisning.",
    useCases: [
      { title: "Sesong-justering av hele kataloger" },
      { title: "Konverteringsrate-revisjoner" },
      { title: "Migrere prislister mellom front-er" },
    ],
    setupSteps: [
      { label: "Last opp CSV med kolonnene SKU, pris, valuta." },
      { label: "Se diff og bekreft." },
    ],
    adminPath: "matrixCORE → Nettbutikk → Prisimport",
    illustration: "↥",
  },
  RegnskapsRapport: {
    title: "Regnskaps-rapport",
    oneLineWhat: "Periodiserte rapporter for omsetning, MVA og kostnader klar til regnskapsfører.",
    useCases: [
      { title: "Måned-, kvartal- og års-rapporter" },
      { title: "Eksport til Visma/PowerOffice/Tripletex" },
      { title: "Sammenligne perioder" },
    ],
    setupSteps: [
      { label: "Velg periode og format." },
      { label: "Last ned eller send direkte til konnektor." },
    ],
    adminPath: "matrixCORE → MatrixCore → Regnskaps-rapport",
    illustration: "▤",
  },
  Setup: {
    title: "Førstegangs-oppsett",
    oneLineWhat: "Veiviseren som tar deg fra blank installasjon til fungerende front i fem steg.",
    useCases: [
      { title: "Knytte til domene og betalinger" },
      { title: "Importere produkter" },
      { title: "Velge tema og branding" },
    ],
    setupSteps: [
      { label: "Følg stegene i orden." },
      { label: "Du kan hoppe over et steg og komme tilbake." },
    ],
    adminPath: "matrixCORE → Setup",
    illustration: "◐",
  },
  StatusIncidenter: {
    title: "Status & hendelser",
    oneLineWhat: "Status-side for plattformen + logg over driftshendelser og varsel-historikk.",
    useCases: [
      { title: "Vise om plattformen kjører normalt" },
      { title: "Annonsere planlagt vedlikehold" },
      { title: "Spore tidligere incidents" },
    ],
    setupSteps: [
      { label: "Trykk «ny incident» for å varsle brukere." },
      { label: "Marker som løst når feilen er borte." },
    ],
    adminPath: "matrixCORE → MatrixCore → Status & hendelser",
    illustration: "◇",
  },
  Varsler: {
    title: "Varsler",
    oneLineWhat: "Innboks for system-varsler, abonnement-er og notifikasjon-preferanser.",
    useCases: [
      { title: "Filtrere varsler etter type" },
      { title: "Skru på/av kanaler (e-post, SMS, in-app)" },
      { title: "Markere som lest i bulk" },
    ],
    setupSteps: [
      { label: "Konfigurer kanaler i sidepanelet." },
      { label: "Vis kun ulest fra topp-filteret." },
    ],
    adminPath: "matrixCORE → MatrixCore → Varsler",
    illustration: "◮",
  },
  WebhookReplay: {
    title: "Webhook-replay",
    oneLineWhat: "Spille av webhook-events på nytt mot interne handler-e — for debug og recovery.",
    useCases: [
      { title: "Re-trigge en mistet event" },
      { title: "Teste handler-endringer mot historisk data" },
      { title: "Verifisere idempotens" },
    ],
    setupSteps: [
      { label: "Filtrér på connector og periode." },
      { label: "Velg events og trykk «spill av»." },
    ],
    adminPath: "matrixCORE → Koblinger → Webhook-replay",
    illustration: "↻",
  },
  WorkflowKjoringer: {
    title: "Workflow-kjøringer",
    oneLineWhat: "Historikk over hver kjøring av en workflow — status, varighet, node-resultat.",
    useCases: [
      { title: "Debugge en feilet kjøring" },
      { title: "Sammenligne to kjøringer" },
      { title: "Verifisere at retry fungerte" },
    ],
    setupSteps: [
      { label: "Velg en workflow eller la oversikten stå." },
      { label: "Klikk en rad for full node-graf." },
    ],
    adminPath: "matrixCORE → Koblinger → Workflow-kjøringer",
    illustration: "↻",
  },
  DomenerLokaler: {
    title: "Domener & lokaler",
    oneLineWhat: "Egne domener, språk-lokaler og SSL-håndtering for hver front.",
    useCases: [
      { title: "Legge til kunde-domene" },
      { title: "Skru på engelsk eller svensk lokale" },
      { title: "Re-utstede SSL ved behov" },
    ],
    setupSteps: [
      { label: "Trykk «nytt domene» og lim inn DNS-instruks." },
      { label: "Vent på automatisk verifisering (~5 min)." },
    ],
    adminPath: "matrixCORE → MatrixCore → Domener & lokaler",
    illustration: "⌬",
  },
};

/**
 * Slå opp tom-tilstand-innhold for en gitt admin-rute. Returnerer en generisk
 * fallback hvis nøkkelen ikke finnes — det er bedre å vise NOEN forklaring
 * enn å la siden stå helt tom.
 */
export function getEmptyState(componentName: string): EmptyStateContent {
  const found = ADMIN_EMPTY_STATES[componentName];
  if (found) return found;
  return {
    title: componentName,
    oneLineWhat:
      "Denne flaten er klar — innhold vises så snart du har data å se på.",
    useCases: [
      { title: "Komme i gang", body: "ved å bruke handlingene øverst på siden." },
    ],
    setupSteps: [
      { label: "Følg eventuelle hint i sidepanelet til høyre." },
      { label: "Spør Kaptein-AI ved behov." },
    ],
    adminPath: "matrixCORE",
  };
}
