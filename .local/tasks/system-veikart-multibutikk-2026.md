# Veikart: matrixCORE som multibutikk-dashboard

## What & Why
Plattformen har vokst seg til en moden e-handel- og innholdsmotor for én front (Ditt Produkt), men er bygget for å være en sentral admin for mange fronter (nettbutikker/sider). For å bli et reelt "WordPress-aktig" dashboard for multibutikker trenger vi (1) at en bruker kan hoppe mellom fronter via en synlig velger øverst, (2) at *alle* hub-sider faktisk respekterer den valgte fronten, (3) at de eksisterende 97 utkastene blir fullført i riktig rekkefølge, og (4) at vi tetter de gjenværende hullene som hindrer at en ny butikk kan onboardes raskt.

Dette dokumentet er et samlende veikart — det refererer alle eksisterende utkast (#8–#198) og identifiserer 12 nye områder som mangler. Det skal *ikke* utføres som én enkelt oppgave; det er en navigasjons-master for hva som finnes og hva som må til.

## Done looks like
Når dette veikartet er fullført, skal en typisk bruker oppleve dette:

- Logger inn → ser øverst til høyre en synlig dropdown med navn og logo for aktiv front, med liste over alle fronter brukeren har tilgang til. Bytter front med ett klikk; alle KPIer og lister oppdateres.
- Hver hub-side (Nettbutikk, Innhold, Marked, Koblinger, MatrixCore) viser kun data for valgt front; ingen sider blander data på tvers.
- Super-admin har egen "Nettverk-admin"-side som ruller opp KPIer for alle fronter samlet, med hurtig-bytte fra hver rad.
- Onboarding av ny butikk er en veiviser på 5–7 steg: domene/SSL, tema, betaling, leveranse, innhold-kilder, integrasjoner, gå live.
- Alle dashbord-sider og knapper gjør det de lover; ingen "kommer-snart"-flater eller døde knapper.
- Drift varsler faktisk (Slack/e-post) når noe brytes — ikke bare grafer.
- Tester kjører rent (601/601), `db:push` kjører uten interaktive prompter.

## Out of scope
- Mobil-app for admin (egen artifact, separat løp).
- Ny front-/storefront-tema-rendering (allerede dekket av `plattform-03`).
- Endringer i kjerne-arkitektur (Drizzle, Express, React) — vi bygger på eksisterende stack.
- Migrering fra Replit til annen plattform.

## Hovedstrukturen — 7 lag

Veikartet er organisert i 7 lag. Lag 1–2 er fundament som må prioriteres først; lag 3–7 kan kjøres parallelt etter at fundamentet er på plass.

### Lag 1 — Multibutikk-fundament (prioritet: høy)

Dette er det brukeren spør om: en plattform som faktisk fungerer som back-office for flere fronter samtidig.

- **Front-velger i toppen (`plattform-01-site-switcher-network-admin.md`)** — Dropdown øverst til høyre med logo, navn, søk, hurtigtast, "+ Ny front". Bytter aktiv front i sesjonen. Inkluderer Network-admin for super-admin og per-front rolle (`front_users`-tabell). **Allerede planlagt.**
- **Front-provisjonering (`plattform-04-front-provisjonering.md`)** — Veiviser for å sette opp ny butikk: domene, SSL, default-tema, betaling, leveranse, innhold-seed.
- **Tema- og blokk-system per front (`plattform-03-tema-og-blokksystem.md`)** — Hver front har egne farger/fonter/blokker som arves til både storefront og portal.
- **Connector-fundament (`plattform-02-connector-fundament.md`, `plattform-06-connector-utvidelse-runde-1.md`)** — Generisk credential-/secret-/test-flyt per front så hver butikk har sine egne integrasjoner.
- **White-label admin per front (`plattform-08-front-vs-admin-mal.md`)** — Skiller mellom plattform-mal og front-spesifikk admin (logo, primær-farge i admin).
- **SaaS-fakturering (`plattform-07-saas-okonomi.md`)** — Måling av ressursforbruk per front (AI-kall, lagring, ordrer) og månedlig faktura.
- **Multi-tenant partner-portal (`multi-tenant-partner-portal.md`)** — Generaliser dagens Vita-Pura-portal slik at hver partner får sin variant uten ny build.
- **Feature-flag-veiviser per front (`feature-flag-veiviser-per-front.md`)** — Skru på/av de 12 storefront-funksjonene per butikk via guidet panel.
- **Visuell workflow-bygger (`plattform-05-visuell-workflow-builder.md`)** — Drag-and-drop trigger→handling for automatisering per front.

### Lag 2 — Stabilitet og rydding (prioritet: høy, må gjøres før Lag 3+)

Sprintplanen kaller dette Sprint 1. Hvis ikke disse er på plass, vil neste lag rote til arbeidet.

- **Skjema-rydding:** #55, #69, #70, #188, #189, #193 — Få `db:push` til å kjøre rent uten rename-prompter; opprette manglende tabeller (`product_inventory` m.fl.) i både dev og prod.
- **Mock- og proxy-rydding:** #123, #125, #181 — Tøm prototype-data uten omstart, fjerne proxy-laget mot sandkassen.
- **Notat- og samarbeids-historikk:** #110, #112, #113, #114, #126, #127 — Hvem skrev hva, redigert-av, slett-bekreftelse, db-lagring (ikke fil).
- **Navigasjons-konsistens:** #8, #9, #180, #182 — Fjern dobbel undermeny, vis aktiv kontekst i toppen, reorganiser shell per hub, marker aktivt menyvalg i venstrerail.
- **Pre-eksisterende test-feil:** `server/scheduler/report-definitions-runner.test.ts` — Én test feiler kontinuerlig på `__testApi.generateReportPreview` og må håndteres separat.

### Lag 3 — Innhold og AI (Sprint 2)

23 utkast. Tema: Article Hub blir helt levende, Bilde-AI 2.0 får ROI/kostnad/godkjenning, topic-clusters kobles sammen.

- Article Hub: #16, #17, #18, #42, #43, #52, #53.
- Bilde-AI 2.0: #26, #31, #32, #33, #34, #35, #40, #41, #82, #83.
- Topic clusters: #19, #20, #21.
- ROI-rapport: #45, #46, #51.

### Lag 4 — Markedsføring, kunder og pipeline (Sprint 3)

28 utkast. Tema: Kunde-Hub gjør reelle handlinger, Kampanje-Hub får ekte duplisering/pause, Marked-huben får ekte data.

- Kunde-Hub: #10, #11, #12, #117–#122.
- Kampanje-Hub: #13, #14, #15.
- Marked-huben: #171–#176.
- Pipeline / Autopilot: #54, #56, #64, #65, #68, #73, #74.
- Drifts-varsler: #80, #81, #84, #85.

### Lag 5 — Handel, finans og admin-finish (Sprint 4)

26 utkast. Tema: Ordre/produkt/abonnement/faktura/SSO blir helt produksjonsklart.

- Ordre/faktura/PDF: #115, #116, #128, #145, #146, #147, #148, #149, #153, #155.
- Produkt: #129, #167, #168, #183, #184, #185, #191, #192.
- Abonnement: #196, #197, #198.
- Admin deep-link og søk: #133, #134.
- Backend-ekte: #130, #177 (Faktura/abo-backend), #178 (SSO-backend), #179 (Automation-flow-engine).

### Lag 6 — Drift og overvåkning (parallelt)

Per i dag er drift-konsollen visuell. For å være et seriøst back-office trengs ekte alarmer.

- #80, #81, #84, #85 fra eksisterende kø.
- **NY:** Eskalering — når et varsel ignoreres i X minutter, ring/SMS neste vakt.
- **NY:** Statussiden internt — egen `/admin/drift/status` som viser om hver front er "grønn/gul/rød" basert på sist sync, betalings-feilrate, åpne tvister.

### Lag 7 — Hull jeg har identifisert (NYE — må legges til som utkast)

Disse er ikke dekket av eksisterende utkast og bør foreslås som nye tasker:

1. **Refusjons-/RMA-tabell (NY)** — I dag bruker Refusjoner-siden kansellerte/refunderte ordrer som proxy. Trenger egen `refunds`/`rma`-tabell med årsak, beløp, status, godkjent-av, koblinger til ordre og lager-bevegelse.
2. **Lookalike-synk mot Meta/Google (NY)** — Målgrupper-siden viser RFM-segmenter, men "Lookalike-modeller" er ren UI. Bygg adapter som pusher segmenter til Meta Custom Audiences og Google Customer Match.
3. **TikTok/Snapchat/Pinterest-connectors (NY)** — Per i dag bare nevnt i enums. Enten bygg ekte connectors eller fjern dem fra UI for å unngå villedende klikk.
4. **Cross-front bulk-publisering (NY)** — La en redaktør publisere samme artikkel/kampanje til flere fronter samtidig (med per-front overrides for tittel, slug, bilder).
5. **Cross-front delt mediebibliotek (NY)** — Ett delt asset-bibliotek på platform-nivå som kan deles mellom fronter, i tillegg til front-spesifikke biblioteker.
6. **Onboarding-import fra eksisterende butikk (NY)** — Veiviser som suger inn produkter/ordrer/kunder fra WooCommerce/Shopify ved provisjonering av ny front.
7. **Audit-logg per front (NY)** — I dag ligger audit-logg globalt. Vis hvilken front en handling ble utført *på vegne av* og gi super-admin filter per front.
8. **Backup/eksport per front (NY)** — Knapp i Network-admin som eksporterer alle data for én front (ordrer, kunder, artikler, media) som zip — for migrasjon eller GDPR-utlevering.
9. **"Hva er hva"-orienteringsside (NY)** — Liten side i Hjelp-menyen som lister hver hovedflate med status (produksjonsklar / pilot / mockup) så nye admin-brukere skjønner hva de kan stole på.
10. **Bekreftelses-mønster på destruktive handlinger (NY)** — Konsekvent dialog med "skriv FRONT-NAVN for å bekrefte" på sletting av front, deaktivering av abonnementer, masseutsending av e-post.
11. **Onboarding-veiviser for ny admin-bruker (NY)** — 60-sekunders intro når en ny bruker logges inn første gang: pek ut front-velger, viktige hub-er, hjelp-menyen.
12. **Cross-front API-rate-limit-styring (NY)** — Hver front kan ramme felles AI-/connector-kvoter. Vis bruk per front og la super-admin sette tak per front.

## Foreslått kjøre-rekkefølge

1. **Først (uke 1–2):** Lag 1 + Lag 2 i parallelle løp. Site-switcher og Network-admin gir umiddelbar synlig forskjell. Skjema-rydding fjerner blokker for alt videre.
2. **Deretter (uke 3–6):** Lag 3 + 4 + 5 i parallelle løp per hub (Innhold-team, Markedsføring-team, Handel-team).
3. **Underveis (kontinuerlig):** Lag 6 (drift) og de 12 nye gap-utkastene fra Lag 7. Disse vurderes per stykke.
4. **Til slutt:** Sluttkontroll, testdekning, dokumentasjon, opplæring.

## Steps (master-checkpoints)

Disse er ikke implementeringssteg — de er sjekkpunkter for at veikartet faktisk leverer.

1. **Front-velger live** — Brukere kan bytte front fra topp-baren (Lag 1).
2. **Alle hub-sider er front-aware** — Stikkprøve: ingen side viser data fra annen front enn valgt (Lag 1).
3. **`db:push` rent + alle tester grønne** — Lag 2.
4. **Article Hub, Kampanje-Hub, Kunde-Hub gjør reelle handlinger** — Lag 3 + 4.
5. **Ordre/faktura/produkt/abonnement har ekte backends** — Lag 5.
6. **Drift varsler faktisk** — Lag 6.
7. **De 12 nye gap-utkastene er foreslått, godkjent og enten implementert eller eksplisitt utsatt** — Lag 7.
8. **Onboarding av ny butikk fra null til live på under 1 time** — Endelig akseptansetest for hele veikartet.

## Relevant files

Eksisterende plan-filer som dette veikartet bygger på:

- `.local/tasks/sprintplan-full.md`
- `.local/tasks/plattform-01-site-switcher-network-admin.md`
- `.local/tasks/plattform-02-connector-fundament.md`
- `.local/tasks/plattform-03-tema-og-blokksystem.md`
- `.local/tasks/plattform-04-front-provisjonering.md`
- `.local/tasks/plattform-05-visuell-workflow-builder.md`
- `.local/tasks/plattform-06-connector-utvidelse-runde-1.md`
- `.local/tasks/plattform-07-saas-okonomi.md`
- `.local/tasks/plattform-08-front-vs-admin-mal.md`
- `.local/tasks/multi-tenant-partner-portal.md`
- `.local/tasks/feature-flag-veiviser-per-front.md`

Kjernefiler som peker på dagens multi-front-fundament:

- `server/middleware/front.ts`
- `server/services/front-resolver.ts`
- `server/routes/admin-me.ts`
- `server/routes/fronts.ts`
- `shared/schema/fronts.ts`
- `client/src/pages/admin/_shell/Fronts.tsx`
- `client/src/pages/admin/_shell/NetworkAdmin.tsx`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_routes.ts`
