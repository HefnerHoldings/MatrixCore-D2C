# Master-implementasjonsplan: alle gjenstående utkast i ett sammenhengende kjør

## What & Why
Plattform-fundamentet for multibutikk er allerede bygget og mergeted: site-switcher i topp-bar (#480), nettverks-admin, tema-/blokk-system (#482), front-provisjonering (#483), connector-fundament (#481), SaaS-økonomi (#486), partner-portal (#703), skille front fra admin-plattform (#487) og Hello-Front-mal (#638). Det som fortsatt ligger som utkast er rundt 100 oppgaver som gjør hver hub-side reelt brukbar (innhold, marked, ordre, lager, abo, drift), tetter de siste hullene i flerbutikk-laget (per-front-data-tilgang, white-label, refusjons-tabell, cross-front bulk, onboarding-import) og lukker SaaS-økonomi-løpet (forbruks-grafer, fakturering i bakgrunnen, automatisk testing).

Denne planen ordner alle gjenstående utkast i 12 bølger som kan kjøres sammenhengende. Hver bølge har en klart definert "ferdig"-tilstand, ingen bølge starter før forelder-bølgen er ferdig, og innen hver bølge kan oppgavene tas i parallelle løp. Målet er at en hvilken som helst bruker — utvikler, redaktør eller butikk-eier — etter siste bølge skal kunne navigere alle hub-sider uten å støte på "kommer snart"-flater, døde knapper, mock-data eller blokker som hindrer ny butikk i å onboardes.

## Done looks like
- `db:push` kjører rent uten interaktive prompter; alle 601 tester går grønt; den ene pre-eksisterende test-feilen i `report-definitions-runner` er enten fikset eller eksplisitt skippet med begrunnelse.
- Alle hub-sider (Innhold, Marked, Kunder, Ordre, Lager, Produkter, Abonnementer, Drift) viser ekte data fra database for valgt front; ingen mock-flater igjen.
- Alle knapper og lenker i admin gjør det de lover: dupliser, pause, send, eksporter, godkjenn, varsle, deep-link.
- Refusjoner har egen tabell, lookalike-segmenter pushes til Meta/Google, cross-front bulk-publisering virker, onboarding-import drar inn produkter/ordrer fra WooCommerce og Shopify.
- Drift varsler faktisk på Slack/e-post med historikk og drill-down i feilede synker.
- SaaS-økonomi er komplett: 12-måneders forbruksgraf, månedlig fakturering kjører i bakgrunnen, rate-limit og kvoter er testet automatisk.
- Hver admin-handling logges per front; super-admin kan filtrere audit-logg per butikk.
- Onboarding av en helt ny butikk fra null til live tar under 1 time via wizard + import.

## Out of scope
- Ny arkitektur eller stack-bytte (Drizzle/Express/React beholdes).
- Tema-marketplace, embedded-iPaaS for sluttkunder, mobil native-app — disse ligger som senere bolker.
- Stripe-checkout for plattform-fakturering (manuell faktura via Resend holder for nå).
- Ekte hvit-merket admin-domene per kunde (admin.kunde.no) — DNS/ACME-arbeid ligger separat.

## Avhengighets-prinsipp
Hver bølge listes med eksplisitte avhengigheter. Innen en bølge er alle oppgaver uavhengige og kan kjøres parallelt av flere agenter eller én utvikler i fritt valgt rekkefølge. Mellom bølgene er det harde gater: bølge N+1 starter ikke før alle harde-gates i bølge N er grønne.

---

## Bølge 0 — Skjema- og oppstarts-rydding (HARD GATE for alt videre)
**Mål:** Få utviklings- og prod-miljø til å starte rent uten interaktive prompter, fjerne skjema-drift som blokkerer `db:push`, opprette manglende tabeller. Hvis ikke dette er på plass vil bølge 5 (handel) og bølge 9 (cross-front) bli sittende fast.

**Oppgaver (kan tas parallelt, men alle MÅ være ferdige før bølge 1):**
- #55 Rydd opp utdatert databaseskjema (manglende tabeller og kolonne)
- #69 Fjern resterende kolonne-rename-prompt for `admarket_sync_log`
- #70 Fjern resterende skjema-drift som blokkerer ren oppstart og db:push
- #188 Fiks manglende `product_inventory`-tabell som blokkerer lager-varsler
- #189 Synkroniser drizzle-migrasjonsloggen så nye tabeller faktisk blir kjørt
- #193 Opprett `product_inventory`-tabellen i utviklings-DB-en
- #181 Fjern proxy-laget mot sandkasse-mock-API-et
- #123 Tøm prototype-data uten å starte serveren på nytt
- #125 Simuler treghet og feil i mock API-en for å teste lasteknapper

**Hard gate:** `npm run db:push` fra fersk klone svarer "No changes detected" uten interaktive prompter; `npm test` returnerer 600/601 (én pre-eks. feil i `report-definitions-runner` er kjent).

---

## Bølge 1 — Admin-shell, navigasjon og notater
**Mål:** Konsistent navigasjon i alle hub-er, notat-systemet er produksjonsklart med historikk og rolle-bevissthet, hub-data overlever omstart.

**Avhengig av:** Bølge 0.

**Oppgaver (parallelle):**
- #8 Fjern dobbel undermeny inni Markedsføring → Kreativ, Partnere og Ytelse
- #9 Vis aktive konteksten i toppen av Markedsføring/Innsikt
- #180 Reorganiser admin-shellen i tydeligere mapper per hub
- #182 Vis menyvalg i venstre-rail aktivt for hver hub-side
- #110 Vis hvem som redigerte og når i notat-historikken
- #112 Vis hvem som har skrevet hvert notat og når det ble lagret på serveren
- #114 Flytt hub-lagringen fra fil til database så den overlever omstart i produksjon
- #126 La admin se hvem som har redigert et notat sist
- #127 Bekreftelsesdialog før admin sletter andres notater
- #118 Vis aktivitets-teller som badge på fanen i andre hub-er
- #119 Eksporter aktivitets-tidslinjen til CSV for revisjon

**Hard gate:** Hver av de 5 hub-ene viser aktivt menyvalg, hub-data forsvinner ikke ved omstart, og alle notat-handlinger logger forfatter + tid.

---

## Bølge 2 — Multibutikk-data-sikring (NYE + #503, #493)
**Mål:** Sikre at alle admin-data-endepunkter kun viser data for aktiv front, og at white-label-laget faktisk virker per front. Dette er den siste rest-jobben på flerbutikk-laget før vi bygger nye features på toppen.

**Avhengig av:** Bølge 0 (skjema må være rent).

**Oppgaver (parallelle):**
- #493 Sikre at alle admin-data-endepunkter kun viser data for aktiv front
- #503 Bruk hvit-merket logo og farge på admin-panelet for hver front
- #473 Skriv automatiske tester for orchestration-endepunktene
- NY: Audit-logg per front (legg til `front_id` på alle audit-logg-rader, vis filter i AuditLogg-siden)
- NY: Cross-front API-rate-limit-styring (per-front-tak, super-admin kan justere; bygger på #486 SaaS-økonomi)
- NY: Bekreftelses-mønster på destruktive handlinger ("skriv front-navn for å bekrefte" — sletting av front, mass-utsending, deaktivering av abo)

**Hard gate:** Stikkprøve på 10 tilfeldige `/api/admin/*`-endepunkter viser at de filtrerer på `req.session.frontId` eller eksplisitt er super-admin-flagget. Audit-logg har front-filter.

---

## Bølge 3 — Innhold og Article Hub
**Mål:** Article Hub er helt levende: kvalitetsanalyser overlever omstart, redaktør kan generere bilder/kilder/lenker direkte fra fanene, samtidig redigering er trygt, blueprint-flyt har inline preview og seksjon-omskriving.

**Avhengig av:** Bølge 0, 1.

**Oppgaver (parallelle):**
- #16 Lagre kvalitetsanalyser slik at de overlever oppdatering
- #17 Generer Bilder, Kilder og Lenker direkte fra Hub-fanene
- #18 Beskytt redigeringer ved samtidig bruk av Hub og Studio
- #42 Forhåndsvis disposisjonen rett under den genererte artikkelen
- #43 La redaktøren be AI omskrive bare én seksjon i disposisjonen
- #52 Smart widget-anbefalinger i artikler
- #53 Make AI-generated articles read more human to bypass detectors
- #19 Auto-suggest cluster assignments for existing articles
- #20 Generate pillar articles automatically from a cluster
- #21 Visual cluster map showing pillar–spoke relationships

---

## Bølge 4 — Bilde-AI 2.0, ROI og bildelogg
**Mål:** Bilde-AI 2.0 viser kostnad og kvalitetssnitt, kan overstyres per artikkel, dashbordet bruker ekte trafikk- og inntektstall. Hero-varianter har egen kostnadslinje. Bildelogg er filtrerbar med miniatyrer. Redaktør kan godkjenne/forkaste similaritets-advarsler.

**Avhengig av:** Bølge 0 (skjema), 3 (Article Hub-fanene må være stabile).

**Oppgaver (parallelle):**
- #26 Send varsel når similaritetsadvarsler går over terskel
- #31 Vis hero-varianter også i Bilder-tab i Article Hub
- #32 Vis kostnaden for hero-varianter separat i bilde-rapporter
- #33 Vis kostnad og kvalitetssnitt for Bilde-AI 2.0 i Bilder-panelet
- #34 La pilot-redaktører overstyre Bilde-AI 2.0 per artikkel
- #35 Hent ekte trafikk- og inntektstall fra databasen til Bilde-AI-dashbordet
- #40 Koble bildedrill-down til ekte `image_log`-data
- #41 La redaktør godkjenne eller forkaste bilder med similaritetsadvarsel
- #45 Husk valgt tidsrom mellom besøk på dashbordet
- #46 Eksporter den valgte ROI-perioden til CSV
- #82 La brukeren filtrere bildeloggen på metode og kategori
- #83 Vis miniatyrbilde av det genererte bildet i bildeloggen

---

## Bølge 5 — Kunder, Kampanjer og Marked-huben
**Mål:** Kunde-Hub gjør reelle handlinger (SMS, e-post-preview, sletting-bekreftelse). Kampanje-Hub kan duplisere/pause kampanjer. Marked-huben har ekte data, kalender, SMS-flow, kampanje-wizard.

**Avhengig av:** Bølge 0, 1.

**Oppgaver (parallelle):**
- #10 Send personlige SMS-meldinger fra Kunde-Hub
- #11 Forhåndsvis e-post-maler i Kunde-Hub før utsending
- #12 Bekreft før permanent sletting ved sammenslåing av kunder
- #13 Show linked campaigns directly inside each article
- #14 Make Kampanje-Hub actions actually duplicate and pause campaigns
- #15 Use a real Sankey layout library so the flow chart scales
- #171 Vis ekte tilkoblings-detaljer for hver butikk-kobling (KildeDetalj)
- #172 Backend-tabell for tracking-pixels og snippets
- #173 Vis ekte leveranse-historikk når admin åpner en webhook
- #174 Koble Marked-hubens kampanje-wizard til ekte oppretting
- #175 Bygg Markedsføringskalender-siden i Marked-huben
- #176 Aktiver ekte SMS-flow-data i Marked-huben

---

## Bølge 6 — Pipeline, automatisering og sanntids-overlay
**Mål:** Pipeline viser planlagte kjøringer, varsler og prøver på nytt ved feil. Aktivitets-tidslinjen tar imot kommentarer. Overlay-systemet håndterer sanntid skånsomt.

**Avhengig av:** Bølge 0, 1.

**Oppgaver (parallelle):**
- #54 Vis aksepterte kjørings-forslag på Autopilot Oversikt
- #56 Kjør forbedrings-motoren automatisk etter hver kjøring
- #64 Vis planlagte kjøringer i pipeline-oversikten
- #65 Send varsel og prøv på nytt når en planlagt kjøring feiler
- #68 La pipeline-tavlen åpne wizarden også fra kø- og kalendervisningen
- #73 Vis 'estimat mangler' tydelig når kun faktisk kostnad finnes
- #74 Backfill estimerte kostnader for historiske kjøringer
- #113 Oppdater notater og utkast i sanntid når kollegaer endrer dem
- #117 La supportere kommentere direkte i aktivitets-tidslinjen
- #120 Show a subtle banner when overlays receive live updates from another tab
- #121 Warn the article editor when a colleague has edited the same article
- #122 Pause polling for overlays the user has scrolled past or covered

---

## Bølge 7 — Drift, varsler og overvåking (én delt varsel-tjeneste)
**Mål:** Etabler én delt varsel-tjeneste (Slack + e-post) som brukes av flere bølger nedstrøms. Drift varsles på terskel-brudd, viser historikk, og kan drilles ned til feilede synker.

**Avhengig av:** Bølge 0.

**Oppgaver (parallelle, men varsel-tjenesten først):**
- #80 Varsle drift på Slack/e-post når terskel brytes (denne *først* — leverer felles varsel-modul)
- #81 Vis historikk over driftsalarmer i dashbordet
- #84 Varsle driftsansvarlig automatisk når sync-feilraten stiger
- #85 La driftsansvarlig drille seg ned i feilede synker fra trendgrafen

---

## Bølge 8 — Backend-grunnmurer for handel og admin
**Mål:** Bygg de tre store ekte backendene som flere senere bølger lener seg på: billing/abo, SSO og automation-flow-engine. Disse er forutsetninger for bølge 10 og 11.

**Avhengig av:** Bølge 0.

**Oppgaver (parallelle):**
- #177 Build a real billing/subscriptions backend so the Faktura & abo page shows live data
- #178 Build a real SSO configuration backend so the SSO page shows live data
- #179 Build a real automation flow engine so the Automatiseringsbygger can save and run flows

**Hard gate:** Faktura/abo-siden viser ekte abonnementer og betalinger. SSO-siden lar admin koble Okta/AzureAD. Automatiseringsbyggeren lagrer og kjører ekte flows (uten dette blokkeres #196/#197).

---

## Bølge 9 — Ordre, faktura og lager
**Mål:** Faktura sendes på e-post med ekte data, ekte QR og sist-sendt-status. Ordre-listen viser riktig kunde og adresse, ordre-detaljer viser ekte produktmiks, WooCommerce-SKUer auto-knyttes. Lager-siden lar admin sette terskel per produkt og sender Orb-varsel.

**Avhengig av:** Bølge 0 (skjema), 7 (varsel-tjenesten brukes for lager-varsel #168).

**Oppgaver (parallelle):**
- #145 Send fakturaen direkte på e-post fra knappen i mockup'en
- #146 Bytt grå sjakkbrett-QR i kvitteringen med en ekte QR-kode
- #147 Hent ekte fakturadata inn i PDF-malen i stedet for hardkoda eksempel
- #153 Vis sist-sendt-status på fakturasiden med ett-klikks ny-utsending
- #155 Husk brukerens valg av «Hopp over feil og fortsett» mellom utsendinger
- #148 Vis riktig kunde og leveringsadresse for hver ordre i Ordre-listen
- #149 Lag en delt mock-datamodul slik at ordre/faktura ikke ligger inne i drawer-filene
- #183 Vis ekte produktmiks per ordre i ordre-detaljer
- #184 Knytt nye WooCommerce-SKUer til lokale produkter automatisk
- #185 Knapp i admin for å starte engangs-backfill av produktlinjer
- #167 La administratorer endre lagerterskel per produkt fra Lager-siden
- #168 Send Orb-varsel når lager går tomt eller er på vei tom
- #191 Vis ekte produktbilder på produktdetalj-siden
- #192 Aktiver fanene Varianter, Lager, Anmeldelser og Ytelse på produktdetalj

---

## Bølge 10 — Abonnement og kundebetjening
**Mål:** Ekte betaling på fornying, kundene kan selvbetjene abo, faser/planer er fullt redigerbare i admin.

**Avhengig av:** Bølge 8 (#177 billing-backend må være på plass).

**Oppgaver (parallelle):**
- #196 Take real payments on subscription renewals
- #197 Let customers self-manage their subscription
- #198 Make 'Phases' and 'Plans' tabs in the admin fully editable
- #370 Vis ekte abonnementspris og neste-faktura på betalingssiden

---

## Bølge 11 — Admin deep-link, søk og rikere drawers
**Mål:** Hele admin er deep-linkable, drawers henter ekte data, cmd+K virker overalt og er hub-bevisst.

**Avhengig av:** Bølge 0, 1, 9 (ordre/produkt-data må være ekte før drawers vises på ekte data).

**Oppgaver (parallelle):**
- #115 Make remaining admin lists deep-linkable too
- #116 Flesh out the new admin detail panels with richer content
- #128 Open the right row when arriving on Ordre, Kunder, and other list admin pages from a link
- #129 Show real per-record details on the full Produkt and Kampanje admin pages
- #130 Hook the drawer demo data up to real APIs
- #133 Make admin command palette aware of which hub you're in
- #134 Wire missing global search action so cmd+K shortcut works everywhere

---

## Bølge 12 — Cross-front utvidelser, refusjoner og finish
**Mål:** Lukker de siste hullene i flerbutikk-laget: refusjoner får egen tabell, cross-front bulk-publisering virker, onboarding-import drar inn data fra eksisterende butikker, lookalike-segmenter pushes til Meta/Google, SaaS-økonomi er komplett.

**Avhengig av:** Bølge 0, 2, 3 (Article Hub for cross-front-publisering), 8 (billing-backend for plattform-fakturering).

**Oppgaver (parallelle):**
- #739 Refusjons-/RMA-tabell med årsak, status og lagerbevegelse (NY)
- #740 Publiser samme artikkel eller kampanje til flere butikker samtidig (NY)
- #741 Onboarding-import fra eksisterende WooCommerce- eller Shopify-butikk (NY)
- #524 Vis 12-måneders forbruksgraf på front-detaljer
- #525 Send plattform-fakturaer fra rå-kjøring i bakgrunnen
- #526 Test rate-limit, kvote-varsler og overstigning automatisk
- #306 Lag admin-side for å rotere fraud-motorens API-nøkler
- NY: Lookalike-synk mot Meta Custom Audiences og Google Customer Match (Målgrupper-siden)
- NY: TikTok/Snapchat/Pinterest connectors — enten bygg ekte eller fjern fra UI
- NY: Cross-front delt mediebibliotek på platform-nivå
- NY: Backup/eksport per front (zip med ordrer, kunder, artikler, media)
- NY: "Hva er hva"-orienteringsside som lister hver flate med status
- NY: Onboarding-veiviser for ny admin-bruker (60-sek intro)

**Hard gate (slutt-akseptanse):** Onboarding av en helt ny butikk fra null til "kan ta imot ordre" tar under 1 time via wizard + import.

---

## Sluttkontroll (etter bølge 12)
- Alle 100+ oppgaver er enten merget eller eksplisitt CANCELLED med begrunnelse.
- `npm test` rapporterer enten 601/601 grønt eller 600/601 med kjent skip-grunn for `report-definitions-runner`.
- Stikkprøve: en super-admin kan i ett kvarter (a) provisjonere ny butikk, (b) bytte til den via topp-bar-velger, (c) importere produkter fra Shopify, (d) publisere en artikkel cross-front til 3 butikker, (e) se forbruks-graf og betalbar faktura for ny butikk.
- replit.md er oppdatert med slutt-arkitektur og hva som faktisk er implementert.

## Praktisk kjøring
- **Som ett team sekvensielt:** Følg bølge-rekkefølgen. Hver bølge tar 1–3 dager med ett team.
- **Med flere parallelle agenter:** Bølge 0 kjører først alene. Deretter kan bølge 1, 2, 7, 8 startes parallelt. Bølge 3, 5, 6 starter når 1 er klar. Bølge 4 venter på 3. Bølge 9 venter på 7. Bølge 10 venter på 8. Bølge 11 venter på 9. Bølge 12 venter på 2 + 8.
- **Per oppgave:** Bruk eksisterende plan-fil hvis den finnes (sprintplan-full.md har Sprint 1–4 detaljer). NY-merkede oppgaver i bølge 2, 7 og 12 trenger egne plan-filer før de kan promoteres til utkast — det gjøres rett før hver bølge starter, ikke nå.

## Risiko og merknader
- **Skjema-rydding (Bølge 0) er kritisk** — alle senere bølger antar at `db:push` virker rent.
- **Varsel-tjenesten (Bølge 7, oppgave #80)** brukes av Bølge 9 (#168 lager-varsel) — ikke skip rekkefølgen.
- **Billing-backend (Bølge 8, #177)** blokkerer Bølge 10 — start tidlig.
- **Bølge 12 inneholder 6 NY-oppgaver** som ikke har plan-fil ennå — disse må få plan-fil og promoteres til utkast i en egen Plan-mode-runde rett før Bølge 12.
- **Pre-eks. test-feil i `report-definitions-runner`** — ikke blokker sluttkontroll på denne; håndter separat.

## Relevant files
- `.local/tasks/sprintplan-full.md` (detaljerte oppgave-beskrivelser per Sprint 1–4)
- `.local/tasks/system-veikart-multibutikk-2026.md` (overordnet veikart)
- `.local/tasks/plattform-01..08-*.md` (alle MERGED, beholdes som referanse)
- `.local/tasks/feature-flag-veiviser-per-front.md`
- `.local/tasks/multi-tenant-partner-portal.md`
- `replit.md`
