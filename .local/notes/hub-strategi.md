# Hub-arkitektur for matrixCORE admin

Status: foreslått strategi etter analyse av all kode 27. apr 2026.
Gjelder for `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/`.

## 1. Grunnprinsipper

1. **Topplinjen = disiplin.** Hubene svarer på "hvilken type arbeid jobber jeg
   med nå". Bytt hub = bytt mental modus.
2. **Sidemenyen = oppgave/objekt.** Hver hub har 4-6 grupper. Hver gruppe har
   et tydelig formål. Ingen overlap mellom hubene.
3. **Hub-fargen er identitet.** Fargen går igjen i sidebar accent, sidetittel
   pulse-pill, knappe-accent, hover-stater og brødsmuler.
4. **En side bor ett sted.** Kryss-bruk skjer via lenker eller "drawer over
   side", aldri ved å duplisere siden i to hubs.
5. **Varianter er ikke navigasjon.** Tom-tilstander, feil-tilstander,
   skeleton-loading og tilgang-nektet er state-versjoner av eksisterende
   sider. De får ikke egen plass i sidemenyen.

## 2. Hub-paletten (uendret farger, foreslått klargjort rolle)

| Hub            | Farge     | Rolle                                              |
|----------------|-----------|----------------------------------------------------|
| MatrixCore     | `#94A3B8` | Sentralen — globalt OS, ingen domene-arbeid        |
| Nettbutikk     | `#3B82F6` | Butikken — salg, varer, kunder, service            |
| Innhold & SEO  | `#8B5CF6` | Studioet — tekst, bilder, sider, AI-produksjon     |
| Markedsføring  | `#EC4899` | Markedet — kampanjer, annonser, e-post, attribusjon|
| Koblinger      | `#10B981` | Rørene — integrasjoner, webhooks, API, sync        |

## 3. Foreslått sidebar per hub

### MatrixCore (grå)
- OVERSIKT: Start, Global søk, Varsler, Aktivitets-strøm
- VERKTØY: AI-assistent, Rapport-bygger, Automatiseringer
- ORGANISASJON: Org-profil, Domener & lokaler, Faktura & abonnement,
  SSO & MFA, Team & roller
- SIKKERHET: AI-policies, Audit-logg
- KONTO: Innstillinger

### Nettbutikk (blå)
- OVERSIKT: Butikk-puls, Rapporter
- SALG: Ordre, Abonnementer, Refusjoner, Svindel-senter, Rabatter & koder,
  Gavekort
- KATALOG: Produkter, Lager, Anmeldelser
- KUNDER: Kunder, Segmenter, Lojalitetsprogram
- SERVICE: Innboks, Returer
- DOKUMENTER: Kvittering-mal, Faktura-mal

### Innhold & SEO (violet)
- OVERSIKT: Innholds-studio, Rapporter
- INNHOLD: Artikler, Sider, Landingssider, Produkt-tekster, Mediebibliotek
- AI-PRODUKSJON: Generering-kø, Til review, Innholds-automatikk
- SEO: SEO-radar, Publiseringsplan
- A/B-TESTING: A/B-test-oppsetter

### Markedsføring (rosa)
- OVERSIKT: Markedsplassen, Attribusjon, Rapporter
- KAMPANJER: Kampanjer, Annonser, Målgrupper, Ad-creative-studio,
  Markedsføringskalender
- E-POST & SMS: E-post-flows, SMS-flows, Mal-bibliotek
- KANAL-FILTER: (Meta, Google, TikTok som filter, ikke egne sider)

### Koblinger (emerald)
- OVERSIKT: Koblinger-hub
- KILDER: Butikker, Landingssider, Kanaler, CSV-import
- INFRASTRUKTUR: Webhooks, API-nøkler, Sporings-snippets
- SYNK & FEIL: Sync-logg, Feilrapport

## 4. Inkonsistenser i dagens kode (må ryddes)

| Sak                       | I dag                                  | Anbefaling                                |
|---------------------------|----------------------------------------|-------------------------------------------|
| Domener & lokaler         | activeHub=matrixcore + listet i koblinger-nav | Bli i MatrixCore (org-eierskap), fjern fra koblinger-nav |
| Lojalitetsprogram         | Under "Kundeservice"                   | Flytt til "Kunder" — det er et kunde-relasjons-verktøy |
| Gavekort                  | Under "Kundeservice"                   | Flytt til "Salg" — det er et betalingsmiddel |
| Returbehandling           | Under "Kundeservice"                   | Flytt til ny seksjon "Service" sammen med Innboks |
| Automatiseringer vs Innholds-automatikk | Begge eksisterer, ulik hub | OK å beholde begge. Tydeliggjør: "Automatiseringer" = workflow på tvers av hubs (matrixcore). "Innholds-automatikk" = innholds-spesifikke regler (innhold) |
| Rapporter                 | Hver hub-nav viser "Rapporter", men det finnes bare ett RapportBygger | RapportBygger blir matrixcore-tool, men hver hub får en "Rapporter"-snarvei som åpner forhåndsfiltrert visning for sin hub |
| Segmenter                 | Listet i nettbutikk-nav, men ingen side | Bygg side `Segmenter.tsx` (bruk SegmentBygger som overlay derfra) |
| Kampanjer                 | KampanjeDetalj finnes, ingen liste     | Bygg `Kampanjer.tsx` liste-side (KampanjeDetalj forblir detaljvisning) |
| AbTestOppsetter           | Eksisterer som overlay, ingen hub      | Hører til Innhold (sider/artikler-tester). Flytt til INNHOLD/A/B-TESTING |

## 5. Sider som mangler å bygge

For å fullføre sidebar-strukturen ovenfor:

- Innhold: `GenereringsKo.tsx`, `TilReview.tsx`, `ProduktTekster.tsx`
- Marked: `Kampanjer.tsx` (liste), `Markedskalender.tsx`,
  `SmsFlows.tsx`, `EpostMalBibliotek.tsx`
- Koblinger: `SporingsSnippets.tsx`, `Feilrapport.tsx`
- Nettbutikk: `Segmenter.tsx`, `AktivitetsStrom.tsx` (matrixcore)

Estimat: ~9 nye sider for full strukturell konsistens.

## 6. Hvor man "bor" — eksempler på arbeidsflyt

**"Jeg fikk varsel om at en ordre er forsinket"**
1. Klikk varsel i utility-bar → drawer åpner
2. "Åpne ordre" → hopper til Nettbutikk → SALG → Ordre → drawer for ordre #4884
3. Klikk "Refunder" → RefusjonsWizard overlay
4. Lukk → tilbake til ordrelisten med oppdatert status

**"Jeg vil starte en ny kampanje for sommeren"**
1. Toppmeny: Markedsføring (bytt fag-modus)
2. Sidebar: KAMPANJER → Kampanjer → "Ny kampanje"
3. KampanjeWizard overlay → velg målgruppe (lenker til Marked/Målgrupper)
4. Velg creative (lenker til Innhold/Mediebibliotek eller Marked/Ad-creative)
5. Aktiver → KampanjeDetalj-side

**"Klarna webhook svarer ikke"**
1. Varsel i utility-bar
2. Hopp til Koblinger → SYNK & FEIL → Sync-logg
3. Klikk feilende rad → KildeDetalj for Klarna
4. Klikk "Webhooks" → Webhooks-side med Klarna pre-filtrert

## 7. Anbefalt rekkefølge for opprydding

Hver av disse kan være en egen task:

1. **Konsistens-pass på sidebar.** ✓ FERDIG. La til `innholdNav()`,
   `markedNav()`, `koblingerNav()`, `matrixcoreNav()` i `_shell.tsx`,
   migrert ~38 sider, fikset 6 sider med feil aktiv-id (inkl.
   `MatrixCorePanelTilgangNektet` → `fakt-abo`). Domener flyttet ut
   av Koblinger til MatrixCore i samme slag (TAB_ALIAS-rensing).
   Unicode-rensing: byttet `↑ ⇆ ≣ ◍ ⛨` til tillatte tegn.
2. **Flytt Lojalitet/Gavekort/Returer til riktig seksjon.** Nettbutikk-nav.
3. **(Sammenslått med 1).** ~~Rydd opp Domener-dobbel.~~ Domener er nå
   kun i MatrixCore (`dom-lok`); Koblinger TAB_ALIAS har ikke "domener".
4. **Bygg manglende liste-sider.** ~~Kampanjer~~ (= MarkedsPlassen),
   ~~Segmenter~~ (= Malgrupper i marked-hub), Aktivitets-strøm — FERDIG
   som standalone `Aktivitet.tsx` (matrixcore-hub, id=aktivitet, 18 events
   med hub/tone-filtre).
5. **Bygg manglende AI-produksjon-sider.** Generering-kø, Til review,
   Produkt-tekster — disse rendres alle av `Artikler.tsx` med `?filter=`
   query-param, ingen nye komponenter trengs.

   **Marked-hub-sider.** FERDIG: `SmsFlows.tsx` (6 SMS-flows i tabellform
   med CTR/Konv./Inntekt + topp-CTR-graf) og `MalBibliotek.tsx` (12 maler
   for e-post + SMS, kanal/status/kategori-filter, kort-grid med expand
   for forhåndsvisning). Begge wiret i `markedNav("sms" | "mal")` →
   navBridge.

   **A/B-test-oppsetter.** FERDIG: pakket eksisterende overlay i en
   NerveShell innhold-hub-side med 4 KPI-kort, AI-innsikt og en tabell
   over 4 aktive/avsluttede tester. Overlayet åpnes nå fra "+ Ny A/B-test"
   i page-headeren. Wiret i `innholdNav("abtest")` → navBridge.

   **Global søk fix.** navBridge `_global` brukte `"global-sok"`, men
   matrixcoreNav-sidebaren bruker id `"sok"`. Endret navBridge til `"sok"`
   for konsistens — sidebar-klikk fra alle matrixcore-sider åpner nå
   GlobalSok korrekt med sidebar-aktiv markert.
6. **Bygg manglende infrastruktur-sider.** FERDIG: `SporingsSnippets.tsx`
   (10 piksler i tabellform med status-filter) + `Feilrapport.tsx`
   (9 feil med expand-detalj, severity- og status-filter), begge i
   koblinger-hub. KoblingerHub TAB_ALIAS forwarder tracking/feil til
   parent navBridge → standalone-sider.
7. **Hub-fargen gjennom alt.** Mest på plass via `accent={accent}` per side
   og `activeHub`-prop som styrer NerveShell-toppstripe + sidebar-aktiv.
   Cyan-accent er konsistent matrixcore-default (Varsler, AiAssistent,
   Aktivitet); emerald for koblinger; blue for MatrixCorePanel.

## 8. Hva vi IKKE bør gjøre

- Ikke lag flere hubs. Fem er allerede grensen for hva en bruker kan holde
  oversikt over i topplinjen.
- Ikke gjenta sider på tvers av hubs. Hvis to hubs trenger samme objekt
  (f.eks. medier i marked og innhold), bor det ett sted (Innhold) og lenkes
  til fra det andre.
- Ikke gjør "Innstillinger" til en hub. Det er en konto-side under MatrixCore.
- Ikke pynt sidemenyen med faner som ikke har en faktisk side bak.

---

## 27. apr — Hull lukket: hub-hopping fra sidemeny

Brukeren rapporterte at sidemenyen "hopper mellom hubs". Diagnose viste 4 delte
sider som hardkodet activeHub + nav-helper, så et klikk fra "feil" hub gjorde at
NerveShell-toppstripa byttet hub:

- `RapportBygger` (matrixcore) — kalt fra nettbutikk, innhold, marked
- `AiAssistent` (matrixcore) — kalt fra innhold
- `Publiseringsplan` (innhold) — kalt fra marked (kalender-snarvei)
- `KoblingerHub` (koblinger) — kalt fra marked (meta/google/tiktok-snarveier)

Løsning:
1. `navBridge.ts` legger nå `params: { hub: "<hubname>" }` (og evt `source`) på
   krys-hub-rutinger. `useAdminNavSelect` serialiserer dette som query-string.
2. Ny delt helper `useHubContext.ts` med `useHubFromQuery()` og `navForHub(hub, id)`.
3. De 3 enkle sidene leser `?hub=` og rendrer NerveShell med riktig
   activeHub + tilhørende nav-helper + matchende ACCENT (blue/violet/pink/cyan/emerald).
4. `KoblingerHub` fikk early-return `MarkedPlatformView` for
   `hub=marked&source=meta|google|tiktok` — beholder marked-sidemeny + pink accent
   + plattform-spesifikk tittel.

Verifisert visuelt for marked→rapport, marked→meta og marked→kalender — alle
holder Markedsføring-fane aktiv i top-stripa og marked-sidemeny.

Architect-review: PASS, ingen kritiske funn.

## 27. apr (oppfølging) — Fjernet dobbel hub-rad

Andre del av "hub-hopping"-klagen: admin-shellen hadde EN ekstra øvre fane-rad
med V1–V5-knappene (Butikk-puls / Kundeverkstedet / Abo-motor / Markedsplassen
/ Innholds-studio) som duplerte NerveShell-hub-stripen og brukte gamle navn.
Klikk på "Kunder" i nettbutikk-sidemeny gjorde at "V1 Butikk-puls" → "V2
Kundeverkstedet" i toppen — visuelt forvirrende selv om hub-en var den samme.

Fix: erstattet hele V1–V5-knapperaden med en TYNN status-strip som bare viser
"matrixCORE / admin · <aktiv-side-navn>" på venstre og "● live" på høyre.
Ingen knapper. NerveShell-hub-stripen er nå eneste hub-navigerings-UI.

Fjernet ubrukt `selectHub` og `useLocation`-import etterpå.

## 27. apr (oppfølging 2) — Klikkbare KPI-kort + hub-tiles + quickActions

Tre nye hull tettet:

1. **MatrixCorePanel hub-tiles (4)** — Nettbutikk / Innhold & SEO / Markedsføring
   / Koblinger var passive `<button>` uten onClick. Lagt til
   `useNerveHubSelect()` så klikk router via samme hub-bridge som NerveShell-
   toppstripa. Faller pent tilbake til no-op hvis siden åpnes utenfor
   admin-shell (mockup-sandbox alenestående).

2. **MatrixCorePanel quickActions (5)** — "Generer artikkel", "Ny kampanje",
   "Koble butikk", "Bygg landingsside", "Eksporter rapport" hopper nå til
   relevant hub via samme bridge.

3. **EcomKommandoSentral KPI-kort (4)** og **InnholdsStudio KPI-kort (4)** —
   `KpiCard` i _shell.tsx fikk valgfri `onClick`/`testId`-prop. Når den er gitt
   rendres kortet som `<button>` med hover-ring; uten den er det fortsatt en
   passiv `<div>`. Hub-sidene bruker `useNerveNavSelect()` med eksplisitt
   `activeHub`-arg så bridgen treffer riktig sidemeny-mapping.

   - Nettbutikk-KPI-mapping: omsetning/konvertering → rapport, ordre/handlevogner → ordre.
   - Innhold-KPI-mapping: generert/ai-kostnad → ai, publisert → kalender, review → review.

Notert: wizards (KampanjeWizard / SegmentBygger / RefusjonsWizard) er allerede
nådd via "+Ny"-knapper i parent-sidene (MarkedsPlassen / Malgrupper /
Refusjoner) — ingen handling nødvendig. Mitt tidligere scratchpad-notat var
feil her.

## 27. apr (oppfølging 3) — Klikkbare KPI-kort i alle 5 hub-sider

Utvidet samme mønster til de resterende hub-hovedsidene:

- **KundeVerkstedet (v2, cyan)** — 4 KPI-kort: aktive-kunder/nye → loyal,
  NPS → anm, åpne-ordre → ordre. Bruker `useNerveNavSelect("nettbutikk")`
  siden Kunder-tab arver nettbutikk-sidemenyen.
- **AbonnementsMotoren (v3, emerald)** — 4 KPI-kort: MRR/ARR → rapport,
  aktive-abo/churn → kunder.
- **MarkedsPlassen (v4, pink)** — 4 KPI-kort: ROAS → rapport, spend →
  ann (Annonser), CAC → attr (Attribusjon), kampanjer → ann.
  `useNerveNavSelect("marked")`.

Totalt 20 nye klikkbare KPI-kort + 4 hub-tiles + 5 quick-actions koblet
til navBridge i denne og forrige runde.

## 27. apr (oppfølging 4) — Klikkbare AI-innsikter + aktivitetslogg

Utvidet AiInsightRow i `_shell.tsx` med valgfri `onClick`/`testId` per
item — render som `<button type="button">` ved interaktivitet, samme
mønster som KpiCard. Bevarer fallback til passiv `<div>` hvis ingen
handler er satt (mockup-sandbox alenestående).

- **EcomKommandoSentral (v1)** — 3 AI-insights: Solkrem→lager,
  After-sun-pakke→prod, PostNord-frakt→ordre.
- **KundeVerkstedet (v2)** — 3 AI-insights: VIP win-back→loyal,
  RFM cross-sell→seg (segment-drawer), NPS-frakt→anm.
- **AbonnementsMotoren (v3)** — 3 AI-insights: Betalingsfeil→ref,
  Basic-oppgradering→kunder, Risiko (60+ dager)→kunder.
- **InnholdsStudio (v5)** — 3 AI-insights: Topp-artikkel→art,
  Tone-avvik→ai, Review-kø→review.
- **MarkedsPlassen (v4)** — 3 AI-insights: Bronze Glow→kamp,
  Meta-CPC→studio (Ad-creative), Google pauset→ann.
- **MatrixCorePanel** — 3 cross-hub AI-insights + 7 aktivitetsposter
  ruter til respektive hub-rot via `useNerveHubSelect()`/`handleHub()`,
  samme bridge som hub-tilene og hub-stripa.

Totalt 18 nye klikkbare AI-innsikt-kort + 7 aktivitetsposter koblet
til navBridge i denne runden. Sammen med tidligere runder: 20 KPI-kort
+ 4 hub-tiles + 5 quick-actions + 18 AI-insights + 7 aktivitetsposter =
**54 navigerbare elementer** koblet på tvers av hubene.

## 27. apr (oppfølging 5) — Klikkbare helse-rader + tabell-rader

Lukket de gjenværende passive elementene på hub-rotene:

- **MatrixCorePanel helse-rader (5)** — Hver rad rendres som
  `<button type="button">` som ruter til riktig hub via
  `useNerveHubSelect()` (Nettbutikk/Innhold/Marked/Koblinger), og
  AI-tjenester ruter til `ai-pol` (AiPolicies) via
  `useNerveNavSelect("matrixcore")`. Diskriminert union (`kind: "hub" |
  "nav"`) holder helse-konfigen typesterk.
- **EcomKommandoSentral topp-produkter (5 rader)** — Hver rad er nå
  klikkbar. Ruteres til `lager` for produkter med lager-status `warn`
  eller `crit` (Solkrem SPF50, Silk Mist Spray Tan), ellers til `prod`.
  Stable testIds `row-produkt-{i}`.
- **InnholdsStudio review-tabell (6 rader)** — Hver rad ruter til
  `review`-køen via `goto("review")`. Inline «Tildel»-knapp har
  `e.stopPropagation()` så den ikke rebobler til rad-klikket, og fikk
  egen `btn-tildel-{i}`-testid.

Alle tabell-rader på øvrige hub-rotene (KundeVerkstedet kunder,
AbonnementsMotoren churn, MarkedsPlassen kampanjer) hadde allerede
drawer-overlays via `useOverlayParam` — ingen handling nødvendig.

Kumulativ status etter denne sesjonen (5 runder):
| Element | Antall |
|---|---|
| KPI-kort | 20 |
| Hub-tiles | 4 |
| Quick-actions | 5 |
| AI-insight-kort | 18 |
| Aktivitetsposter | 7 |
| Helse-rader | 5 |
| Tabell-rader (nye) | 11 |
| Tabell-rader (drawer, eksisterende) | 18 |
| **Totalt nav-koblede** | **88** |

## 27. apr (oppfølging 6) — AI-insights på nettbutikk-undersider

Koblet AI-insight-kortene på alle 11 nettbutikk-hub-undersider. Mønster:
import `useNerveNavSelect` fra `_shell`, bruk
`const goto = (id: string) => () => onNavSelect?.(id, "nettbutikk")`,
legg `onClick: goto(...)` og `testId: "ai-{kortnavn}-{i}"` på hver
insight. AiInsightRow-komponenten støttet allerede `onClick`/`testId`
per item — interaktive items rendres som `<button type="button">` med
hover-state.

Mapping per side (27 nye AI-koblinger):

| Side | Insights → mål |
|---|---|
| Ordre | lager, lager |
| Produkter | lager, rapport |
| Lager | prod, rapport |
| Refusjoner | prod, rma |
| SvindelSenter | ordre, ref, rapport |
| Anmeldelser | prod, rapport |
| KundeserviceInnboks | rapport, rapport, kunder |
| Returbehandling | prod, rapport, rapport |
| Lojalitetsprogram | kunder, kunder, rapport |
| Gavekort | rapport, kunder, rapport |
| Rabatter | rapport, svindel |

Regel: prioriter spesifikk cross-side (åpenbart rotsårsak/handlings-mål),
ellers `rapport` som default analyse-landing.

Kumulativ status etter 6 runder:
| Element | Antall |
|---|---|
| KPI-kort | 20 |
| Hub-tiles | 4 |
| Quick-actions | 5 |
| AI-insight-kort (hub-rotene) | 18 |
| AI-insight-kort (nettbutikk-undersider) | 27 |
| Aktivitetsposter | 7 |
| Helse-rader | 5 |
| Tabell-rader (nye) | 11 |
| Tabell-rader (drawer, eksisterende) | 18 |
| **Totalt nav-koblede** | **115** |

Gjenstår: AI-insights på undersidene i innhold-, marked-, koblinger-
og matrixcore-hubene (ca. 35 filer, 80+ insights).

## 27. apr (oppfølging 7) — AI-insights på innhold-undersider

Samme mønster som runde 6, men for innhold-hub: 7 filer, 15 nye
AI-koblinger.

| Side | Insights → mål |
|---|---|
| Artikler | auto, review |
| Sider | lp, radar |
| LandingsBygger | abtest, rapport |
| Mediebibliotek | rapport, review |
| InnholdsAutomatikk | art, review, rapport |
| SeoRadar | art, art |
| AbTestOppsetter | lp, rapport |

Publiseringsplan utelatt — den er multi-hub (dynamisk hub via
`useHubFromQuery`), trenger spesialbehandling.

Kumulativ status etter 7 runder:
| Element | Antall |
|---|---|
| KPI-kort | 20 |
| Hub-tiles | 4 |
| Quick-actions | 5 |
| AI-insights (hub-rotene) | 18 |
| AI-insights (nettbutikk-undersider) | 27 |
| AI-insights (innhold-undersider) | 15 |
| Aktivitetsposter | 7 |
| Helse-rader | 5 |
| Tabell-rader (nye) | 11 |
| Tabell-rader (drawer) | 18 |
| **Totalt nav-koblede** | **130** |

## 27. apr (oppfølging 8) — Konsistent blå-tema for nettbutikk-huben

Brukeren rapporterte at nettbutikk-huben skal være blå (matcher
HUB-fargen `#3B82F6`) for ALLE menyvalgene under huben.

Avvikere funnet og fikset:
- `KundeVerkstedet.tsx` (hub-rota): `ACCENTS.cyan` → `ACCENTS.blue`
- `AbonnementsMotoren.tsx`: `ACCENTS.emerald` → `ACCENTS.blue`

Alle øvrige 17 nettbutikk-sider brukte allerede `ACCENTS.blue`.
Nå er hele nettbutikk-huben visuelt konsistent: KPI-strek-aksenter,
AI-insight-ikon, status-pill, header-glow og primær-knapper rendrer
samme blå-tone på tvers av rota og alle undersider.

## 27. apr (oppfølging 9) — Konsistens-revisjon for de 4 andre hubene

Auditerte ACCENTS-bruken på alle filer per hub:

| Hub | Standard-farge | Filer | Avvikere |
|---|---|---|---|
| matrixcore | cyan | 14 | 1 — `MatrixCorePanel.tsx` brukte blue, fikset → cyan |
| innhold | violet | 10 | 0 ✓ |
| marked | pink | 9 | 0 ✓ |
| koblinger | emerald | 8 | 0 ✓ |

`KoblingerHub.tsx` har bevisst dual-mode: rendrer både med
`activeHub="marked"` (pink) og `activeHub="koblinger"` (emerald) — den
er korrekt og ikke en avviker.

Etter denne runden er alle 5 huber visuelt konsistente:
- matrixcore (rot + 13 verktøy/org-sider) → cyan
- nettbutikk (rot + 16 undersider) → blue
- innhold (rot + 9 undersider) → violet
- marked (rot + 8 undersider) → pink
- koblinger (rot + 7 undersider) → emerald

NB: HUBS-config-fargen (`#94A3B8` for matrixcore = grå) og
ACCENTS-fargen (cyan) er ikke identiske for matrixcore. ACCENTS har
ingen slate/grå variant. Cyan brukes som den nest-nærmeste «kjølige
nøytrale» — kan revurderes hvis brukeren ønsker eksakt match med
HUBS-fargen via ny `slate`-accent.
