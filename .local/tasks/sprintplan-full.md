# Full sprintplan – 4 uker, 97 utkast

Plan over alle åpne utkast (PROPOSED) per 1. mai 2026, fordelt på 4 sprinter à 1 uke.
Dette er et planleggingsdokument – det opprettes ingen nye prosjekt-oppgaver av dette.

## Prinsipper for fordelingen
- **Sprint 1** rydder grunnen: skjema-drift, manglende tabeller, mock-rydding, navigasjon og notat-historikk – alt som ellers blokkerer eller forstyrrer videre arbeid.
- **Sprint 2** er innholds- og bilde-løpet: Article Hub, blueprint-disposisjon, Bilde-AI 2.0, hero-varianter, ROI-rapport og topic clusters.
- **Sprint 3** er markedsføring, kampanjer og kunder: Kampanje-Hub, Kunde-Hub, Marked-huben, automatisering/pipeline og drift­varsler.
- **Sprint 4** er handel og admin-finish: ordre, faktura, lager, produkt, abonnement, SSO og deep-link i admin.
- Tasks med dependency er plassert i samme eller senere sprint enn forelder. Ingen task ligger før sin egen forelder er forventet ferdig.

## Sammendrag

| Sprint | Tema | Antall | Refs |
|---|---|---|---|
| 1 | Stabilitet, skjema-rydding, navigasjon, notater | 20 | #8, #9, #55, #69, #70, #110, #112, #114, #118, #119, #123, #125, #126, #127, #180, #181, #182, #188, #189, #193 |
| 2 | Innhold, blueprint, Bilde-AI, ROI, clusters | 23 | #16, #17, #18, #19, #20, #21, #26, #31, #32, #33, #34, #35, #40, #41, #42, #43, #45, #46, #51, #52, #53, #82, #83 |
| 3 | Markedsføring, kampanjer, kunder, pipeline, drift | 28 | #10, #11, #12, #13, #14, #15, #54, #56, #64, #65, #68, #73, #74, #80, #81, #84, #85, #113, #117, #120, #121, #122, #171, #172, #173, #174, #175, #176 |
| 4 | Ordre, faktura, lager, produkt, abo, admin deep-link | 26 | #115, #116, #128, #129, #130, #133, #134, #145, #146, #147, #148, #149, #153, #155, #167, #168, #177, #178, #179, #183, #184, #185, #191, #192, #196, #197 |
| **Sum** | | **97** | |

---

## Sprint 1 (uke 1) – Stabilitet, skjema-rydding, navigasjon, notater

**Mål:** Få utviklings- og prod-miljø til å starte rent uten interaktive prompter, fjerne skjema-drift som blokkerer `db:push`, gjøre admin-navigasjonen konsistent og sikre notat-historikk før vi bygger mer på toppen.

**Done når:**
- `db:push` kjører rent, manglende tabeller (bl.a. `product_inventory`) finnes i dev og prod.
- Admin-shellen viser aktiv hub i venstrerail og er reorganisert per hub.
- Mock/sandbox-laget kan tømmes uten omstart, og proxy-laget mot sandkassen er fjernet.
- Notater har historikk, redigert-av og slett-bekreftelse, og hub-lagringen ligger i database.
- Markedsføring/Innsikt viser hvilken kontekst brukeren står i, og dobbel undermeny er borte.

**Skjema og infrastruktur (6)**
- #55 Rydd opp utdatert databaseskjema (manglende tabeller og kolonne)
- #69 Fjern resterende kolonne-rename-prompt for `admarket_sync_log`
- #70 Fjern resterende skjema-drift som blokkerer ren oppstart og db:push
- #188 Fiks manglende `product_inventory`-tabell som blokkerer lager-varsler
- #189 Synkroniser drizzle-migrasjonsloggen så nye tabeller faktisk blir kjørt
- #193 Opprett `product_inventory`-tabellen i utviklings-DB-en

**Mock og sandbox-rydding (3)**
- #123 Tøm prototype-data uten å starte serveren på nytt
- #125 Simuler treghet og feil i mock API-en for å teste lasteknapper
- #181 Fjern proxy-laget mot sandkasse-mock-API-et

**Admin-navigasjon (4)**
- #8 Fjern dobbel undermeny inni Markedsføring → Kreativ, Partnere og Ytelse
- #9 Vis aktive konteksten i toppen av Markedsføring/Innsikt
- #180 Reorganiser admin-shellen i tydeligere mapper per hub
- #182 Vis menyvalg i venstrerail aktivt for hver hub-side

**Notater og hub-lagring (5)**
- #110 Vis hvem som redigerte og når i notat-historikken
- #112 Vis hvem som har skrevet hvert notat og når det ble lagret på serveren
- #114 Flytt hub-lagringen fra fil til database så den overlever omstart
- #126 La admin se hvem som har redigert et notat sist
- #127 Bekreftelsesdialog før admin sletter andres notater

**Aktivitets-tidslinje (2)**
- #118 Vis aktivitets-teller som badge på fanen i andre hub-er
- #119 Eksporter aktivitets-tidslinjen til CSV for revisjon

---

## Sprint 2 (uke 2) – Innhold, blueprint, Bilde-AI, ROI, clusters

**Mål:** Få Article Hub stabilt med kvalitetslagring og samtidig-redigering, gi Bilde-AI 2.0 ekte data, hero-varianter og redaktør-overstyring, og kople ROI-tall til virkelige kilder. Lukke topic-cluster-løpet.

**Done når:**
- Kvalitetsanalyser overlever omstart, og redaktører kan generere bilder/kilder/lenker direkte fra hub-fanene uten å gå til Studio.
- Disposisjons-forhåndsvisning og delvis re-skriving av seksjoner virker i blueprint.
- Bilde-AI 2.0 viser kostnad og kvalitetssnitt, kan overstyres per artikkel, og dashbordet bruker ekte trafikk- og inntektstall.
- Hero-varianter vises i Bilder-tab og rapporteres med egen kostnadslinje.
- Topic clusters har auto-forslag, pillar-generering og visuelt kart.
- Bildelogg kan filtreres og viser miniatyrer; redaktør kan godkjenne/forkaste similaritets-advarsler.

**Article Hub og blueprint (5)**
- #16 Lagre kvalitetsanalyser slik at de overlever oppdatering
- #17 Generer Bilder, Kilder og Lenker direkte fra Hub-fanene
- #18 Beskytt redigeringer ved samtidig bruk av Hub og Studio
- #42 Forhåndsvis disposisjonen rett under den genererte artikkelen
- #43 La redaktøren be AI omskrive bare én seksjon i disposisjonen

**Bilde-AI 2.0 og hero-varianter (7)**
- #26 Send varsel når similaritetsadvarsler går over terskel
- #31 Vis hero-varianter også i Bilder-tab i Article Hub
- #32 Vis kostnaden for hero-varianter separat i bilde-rapporter
- #33 Vis kostnad og kvalitetssnitt for Bilde-AI 2.0 i Bilder-panelet
- #34 La pilot-redaktører overstyre Bilde-AI 2.0 per artikkel
- #40 Koble bildedrill-down til ekte `image_log`-data
- #41 La redaktør godkjenne eller forkaste bilder med similaritetsadvarsel

**ROI og dashbord (3)**
- #35 Hent ekte trafikk- og inntektstall fra databasen til Bilde-AI-dashbordet
- #45 Husk valgt tidsrom mellom besøk på dashbordet
- #46 Eksporter den valgte ROI-perioden til CSV

**Bildelogg (2)**
- #82 La brukeren filtrere bildeloggen på metode og kategori
- #83 Vis miniatyrbilde av det genererte bildet i bildeloggen

**Topic clusters (3)**
- #19 Auto-suggest cluster assignments for existing articles
- #20 Generate pillar articles automatically from a cluster
- #21 Visual cluster map showing pillar–spoke relationships

**Kvalitet og AI-tekst (3)**
- #51 Nyhets-sjekk for prompts og artikler (embeddings + auto-regen)
- #52 Smart widget-anbefalinger i artikler
- #53 Make AI-generated articles read more human to bypass detectors

---

## Sprint 3 (uke 3) – Markedsføring, kampanjer, kunder, pipeline, drift

**Mål:** Få Kampanje-Hub, Kunde-Hub og Marked-huben til å gjøre ekte handlinger (ikke bare vise mock), gi pipeline-tavlen reelle kjøringer og varsler, og levere drifts­varsler ut på Slack/e-post med historikk.

**Done når:**
- Kampanje-Hub kan duplisere/pause kampanjer, viser linkede artikler og bruker en skikkelig Sankey-graf.
- Kunde-Hub sender ekte SMS, forhåndsviser e-post-maler og krever bekreftelse før sletting ved sammenslåing.
- Marked-hubens kampanje-wizard oppretter på ekte, kalenderen finnes, og SMS-flow viser ekte data.
- Pipeline viser planlagte kjøringer, varsler og prøver på nytt ved feil, og wizarden åpnes også fra kø/kalender.
- Drift varsles på Slack/e-post når terskel brytes, med historikk i dashbordet, og kan drilles ned i feilede synker.
- Aktivitets-tidslinjen tar imot kommentarer, og overlay-systemet håndterer sanntids-oppdateringer skånsomt.

**Kampanje-Hub (3)**
- #13 Show linked campaigns directly inside each article
- #14 Make Kampanje-Hub actions actually duplicate and pause campaigns
- #15 Use a real Sankey layout library so the flow chart scales

**Kunde-Hub (3)**
- #10 Send personlige SMS-meldinger fra Kunde-Hub
- #11 Forhåndsvis e-post-maler i Kunde-Hub før utsending
- #12 Bekreft før permanent sletting ved sammenslåing av kunder

**Marked-huben (6)**
- #171 Vis ekte tilkoblings-detaljer for hver butikk-kobling (KildeDetalj)
- #172 Backend-tabell for tracking-pixels og snippets
- #173 Vis ekte leveranse-historikk når admin åpner en webhook
- #174 Koble Marked-hubens kampanje-wizard til ekte oppretting
- #175 Bygg Markedsføringskalender-siden i Marked-huben
- #176 Aktiver ekte SMS-flow-data i Marked-huben

**Pipeline og automatisering (7)**
- #54 Vis aksepterte kjørings-forslag på Autopilot Oversikt
- #56 Kjør forbedrings-motoren automatisk etter hver kjøring
- #64 Vis planlagte kjøringer i pipeline-oversikten
- #65 Send varsel og prøv på nytt når en planlagt kjøring feiler
- #68 La pipeline-tavlen åpne wizarden også fra kø- og kalendervisningen
- #73 Vis 'estimat mangler' tydelig når kun faktisk kostnad finnes
- #74 Backfill estimerte kostnader for historiske kjøringer

**Drifts-varsler og overvåking (4)**
- #80 Varsle drift på Slack/e-post når terskel brytes
- #81 Vis historikk over driftsalarmer i dashbordet
- #84 Varsle driftsansvarlig automatisk når sync-feilraten stiger
- #85 La driftsansvarlig drille seg ned i feilede synker fra trendgrafen

**Aktivitet og sanntids-overlay (4)**
- #113 Oppdater notater og utkast i sanntid når kollegaer endrer dem
- #117 La supportere kommentere direkte i aktivitets-tidslinjen
- #120 Show a subtle banner when overlays receive live updates from another tab
- #121 Warn the article editor when a colleague has edited the same article
- #122 Pause polling for overlays the user has scrolled past or covered

---

## Sprint 4 (uke 4) – Ordre, faktura, lager, produkt, abo, admin deep-link

**Mål:** Lukke handelssløyfa: ordre med ekte produktlinjer og adresser, faktura som sendes på e-post med ekte data og QR, lagervarsler, produktdetaljer med ekte fanene, abonnement med betaling og selvbetjening, og deep-link i hele admin.

**Done når:**
- Faktura sendes på e-post med ekte data, ekte QR og sist-sendt-status.
- Ordre-listen viser riktig kunde og leveringsadresse, ordre-detaljer viser ekte produktmiks, og WooCommerce-SKUer auto-knyttes.
- Lager-siden lar admin sette terskel per produkt og sender Orb-varsel ved tom lager.
- Produktdetalj viser ekte bilder og har Varianter, Lager, Anmeldelser og Ytelse-fanene aktive.
- Abonnement har ekte betaling, selvbetjening, billing-backend og SSO-konfig på ekte data, og automatiseringsbyggeren kan lagre/kjøre flows.
- Admin er deep-linkable: ordre/kunder/produkter/kampanjer åpner riktig rad fra lenke, drawer-data går mot ekte API, og cmd+K virker overalt og er hub-bevisst.

**Faktura (5)**
- #145 Send fakturaen direkte på e-post fra knappen i mockup'en
- #146 Bytt grå sjakkbrett-QR i kvitteringen med en ekte QR-kode
- #147 Hent ekte fakturadata inn i PDF-malen i stedet for hardkoda eksempel
- #153 Vis sist-sendt-status på fakturasiden med ett-klikks ny-utsending
- #155 Husk brukerens valg av «Hopp over feil og fortsett» mellom utsendinger

**Ordre (5)**
- #148 Vis riktig kunde og leveringsadresse for hver ordre i Ordre-listen
- #149 Lag en delt mock-datamodul slik at ordre/faktura ikke ligger inne i drawer-filene
- #183 Vis ekte produktmiks per ordre i ordre-detaljer
- #184 Knytt nye WooCommerce-SKUer til lokale produkter automatisk
- #185 Knapp i admin for å starte engangs-backfill av produktlinjer

**Lager og produkt (4)**
- #167 La administratorer endre lagerterskel per produkt fra Lager-siden
- #168 Send Orb-varsel når lager går tomt eller er på vei tom
- #191 Vis ekte produktbilder på produktdetalj-siden
- #192 Aktiver fanene Varianter, Lager, Anmeldelser og Ytelse på produktdetalj

**Abonnement, billing, SSO, automatisering (5)**
- #177 Build a real billing/subscriptions backend for Faktura & abo
- #178 Build a real SSO configuration backend
- #179 Build a real automation flow engine for Automatiseringsbygger
- #196 Take real payments on subscription renewals
- #197 Let customers self-manage their subscription

**Admin deep-link og kommandopalett (7)**
- #115 Make remaining admin lists deep-linkable too
- #116 Flesh out the new admin detail panels with richer content
- #128 Open the right row when arriving on Ordre, Kunder, and other list admin pages from a link
- #129 Show real per-record details on the full Produkt and Kampanje admin pages
- #130 Hook the drawer demo data up to real APIs
- #133 Make admin command palette aware of which hub you're in
- #134 Wire missing global search action so cmd+K shortcut works everywhere

---

## Risiko og merknader

- **Sprint 3 og 4 er tunge** (28 og 26 oppgaver). Hvis kapasitet er ett team som jobber sekvensielt, vurder å splitte hver sprint i to halvuker eller trekke 4–6 oppgaver inn i en ekstra «buffer-sprint».
- **Avhengigheter holder:** alle utkasts foreldre er enten allerede MERGED eller plassert i samme/tidligere sprint. Det er ingen kryss-sprint-avhengigheter som blokkerer rekkefølgen innad i en sprint.
- **Skjema-rydding må gjøres før** lager-, produkt- og abonnement-arbeidet i Sprint 4 – derfor ligger #188/#189/#193/#55 i Sprint 1.
- **Varselskanaler (Slack/e-post)** brukes i flere oppgaver i Sprint 3 (#80, #84) og Sprint 1 (#168 i Sprint 4 også). Sett opp én delt varslings-tjeneste tidlig i Sprint 3.
- **Ekte data-koblinger** (image_log, ROI, WooCommerce, billing) bør verifiseres mot prod-skjema når de starter, så vi ikke gjenåpner skjema-drift i sluttfasen.
