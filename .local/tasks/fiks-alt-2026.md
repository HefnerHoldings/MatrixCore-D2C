# Fiks alt: konkret feilretting basert på faktisk feil-data

## What & Why
Master-implementasjonsplanen (#742) handler om å bygge ferdig features. Denne planen handler om noe annet — den lister alle konkrete ting som faktisk er ødelagt eller vakler i koden i dag, basert på ekte data fra test-loggen, mockup-sandbox-runtime, browser-konsollen og 22 åpne fix-tasker som allerede står i køen. Dette er en "rydd opp gjeldsen før vi bygger mer"-plan.

Brukerverdien er konkret: utvikler får kjørt tester rent, mockup-sandbox slutter å krasje, drift-konsollen blir sannferdig, og admin-navigasjonen ryker ikke uventet.

## Done looks like
- `npm test` returnerer 601/601 grønt (i dag 600/601 med kjent feil i `report-definitions-runner.test.ts:218`).
- Mockup-sandbox åpner uten runtime-feil i konsollen (i dag 3 ulike `Cannot read properties of undefined`-krasj).
- Vite-import-feil for 4 manglende `admin-nerve-variants-copy-*`-filer er fjernet eller filene er gjenopprettet.
- `npm run db:push -- --force` kjører uten interaktive rename-prompter.
- Drift-konsollen varsler reelt på Slack/e-post når noe brytes (i dag bare grafer).
- Alle 22 eksisterende "fjern/fiks/rydd"-tasker i køen er enten merget eller eksplisitt CANCELLED med begrunnelse.

## Out of scope
- Nye features eller hub-er (de står i master-planen #742).
- Refaktorering uten konkret feil bak seg.
- Migrering til ny stack.
- Vite-HMR-WebSocket-konflikten (`/ws` vs `/@vite/client`) — vurderes for seg, ikke kritisk for sluttbruker.

---

## Bølge A — AKUTT (blokkerer test og dev-loop)

Dette er ekte krasj som skjer nå. Må fikses først.

### A1. Mockup-sandbox runtime-feil (3 stk, NYE — ikke i kø)
Defensiv null-sjekk på undefined-felter som krasjer hele preview-en:

- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SyncLogg.tsx:16` — `status.toLowerCase()` kaster når `status` er undefined. Fix: `(status ?? "").toLowerCase()`.
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Varsler.tsx:42` — samme mønster på `source.toLowerCase()`. Fix: `(source ?? "").toLowerCase()`.
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AdCreativeStudio.tsx:262` — `(v.roas ?? 0).toFixed(1)` kaster fordi `v.roas` er strengen `"–"` eller annet ikke-tall. Fix: `(typeof v.roas === "number" ? v.roas : 0).toFixed(1)`.

### A2. Vite-import-feil for 4 manglende mockup-filer (NY — ikke i kø)
Sandbox-genereringen lister filer som ikke finnes:

- `admin-nerve-variants-copy-6efx0pQK/AbonnementsMotoren.tsx` — referert i `src/.generated/mockup-components.ts:5`, finnes ikke i mappen.
- `admin-nerve-variants-copy-cW_YysZN/MatrixCorePanel.tsx` — referert linje 511, finnes ikke.
- `admin-nerve-variants-copy-I7tA68X4/...` — sjekk om mappen har samme problem.
- `admin-nerve-variants-copy-xRAqf0ox/...` — samme sjekk.

Fix: enten gjenopprett filene fra base-mappen `admin-nerve-variants/`, eller (bedre) re-kjør generator-skriptet som bygger `mockup-components.ts` slik at den kun lister filer som faktisk finnes.

### A3. Test-failure (#652 i kø)
- #652 Fiks rapport-runner som krasjer for ordre-rapporter
- Konkret: `server/scheduler/report-definitions-runner.test.ts:218` — testen sier "skal kaste på ukjent datakilde 'seo'" men `generateReportPreview` returnerer i stedet for å kaste. Funksjonen i `report-definitions-runner.ts` må kaste tydelig feil med `Ukjent datakilde`-melding når `dataSource` ikke er i `REPORT_DATA_SOURCES`.

### A4. Skjema-drift som blokkerer ren oppstart (HARD GATE)
Disse 6 må gjøres parallelt før Bølge B starter:

- #55 Rydd opp utdatert databaseskjema (manglende tabeller og kolonne)
- #69 Fjern resterende kolonne-rename-prompt for `admarket_sync_log`
- #70 Fjern resterende skjema-drift som blokkerer ren oppstart og db:push
- #188 Fiks manglende `product_inventory`-tabell som blokkerer lager-varsler
- #189 Synkroniser drizzle-migrasjonsloggen så nye tabeller faktisk blir kjørt
- #193 Opprett `product_inventory`-tabellen i utviklings-DB-en

**Hard gate:** `npm test` viser 601/601 grønt og `npm run db:push -- --force` skriver `No changes detected` uten prompter.

---

## Bølge B — Mock og proxy-rydding

Mocks og proxy-lag som forstyrrer reell utvikling.

- #181 Fjern proxy-laget mot sandkasse-mock-API-et
- #149 Lag en delt mock-datamodul slik at ordre/faktura ikke ligger inne i drawer-filene
- #125 Simuler treghet og feil i mock API-en for å teste lasteknapper
- #570 Fjern de gamle public-API-stiene som bare Ditt Produkt bruker

---

## Bølge C — Navigasjon og admin-shell-rydding

Småfeil som irriterer hver dag.

- #8 Fjern dobbel undermeny inni Markedsføring → Kreativ, Partnere og Ytelse
- #714 Rydd opp i ubrukte sidebar-snarveier i navigasjons-broa
- #349 Rydd orphan drawer-parametere når man bytter admin-side
- #155 Husk brukerens valg av «Hopp over feil og fortsett» mellom utsendinger

---

## Bølge D — Drift-konsoll: gjør den sannferdig

I dag er drift-konsollen visuell og varsler ikke noen. Dette er den største løgnen i admin: indikator-dotene viser "alt grønt" uten å være koblet til noe ekte. Etabler én delt varsel-tjeneste først, så bygges alt annet på den.

- **#80 Varsle drift på Slack/e-post når terskel brytes** (FØRST — leverer felles varsel-modul)
- #434 Grupper gjentatte feil fra samme jobb til ett varsel (bygger på #80)
- #531 Vis mapping-helsealarmer i drift-dashboard
- #533 Vis SSL-status og kø-detaljer i drift-dashboardet
- #544 Lag drift-side som lister alle ute-av-synk-mappinger på ett sted
- #498 Test integrasjonene mot ekte sandboxes for å fange feil i feltnavn
- #501 La admin redigere rå payload før retry når webhook-formatet er feil
- #575 La drift bytte admin-URL fra UI uten å SSH-e inn

---

## Bølge E — Brukervennlighet og småfeil

Småfeil som ikke er kritiske men irriterer.

- #711 Vis tydelig feilmelding når partner havner på feil portal-tenant

---

## Sluttkontroll
- `npm test` → 601/601 grønt.
- Mockup-sandbox åpner uten runtime-feil i konsoll.
- `npm run db:push -- --force` → `No changes detected` uten prompter.
- Drift-konsollen kan utløse en testvarsling som faktisk lander i Slack og e-post.
- Stikkprøve på 5 admin-sider: ingen 404, ingen 500, ingen tomme drawers fra orphan-params.

## Avhengigheter mellom bølgene
- Bølge A er hard gate for alt — uten denne kan vi ikke kjøre tester rent.
- Bølge B kan kjøre parallelt med A etter at A4 (skjema) er ferdig.
- Bølge C er uavhengig og kan plukkes når som helst.
- Bølge D's #80 må før resten av D, men hele D kan kjøre parallelt med B og C.
- Bølge E er valgfri / lavest prioritet.

## Praktisk kjøring
Hvis man kjører sekvensielt: A → B+C+D parallelt → E. Estimat: A 1 dag, B+C+D ~4 dager, E ~0,5 dag.

## Risiko og merknader
- **Mockup-sandbox-feilene (A1, A2)** er kosmetiske for sluttbrukeren (sandbox er bare for design-iterasjon), men blokkerer designer-arbeid. Trekk dem inn i A fordi de er trivielle.
- **#652 (rapport-runner)** er den eneste reelle test-feilen — alle andre 600 tester går grønt. Etter at den er fikset er vi klare for sluttkontroll.
- **#80 (varsel-tjenesten)** brukes av flere senere tasker (#168 lager-varsel, #84/#85 sync-varsel) i master-planen. Ikke utsett.

## Relevant files
- `.local/tasks/master-implementasjonsplan-2026.md` (komplementær — features-planen)
- `.local/tasks/sprintplan-full.md`
- `server/scheduler/report-definitions-runner.test.ts:218`
- `server/scheduler/report-definitions-runner.ts`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SyncLogg.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Varsler.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AdCreativeStudio.tsx`
- `artifacts/mockup-sandbox/src/.generated/mockup-components.ts`
