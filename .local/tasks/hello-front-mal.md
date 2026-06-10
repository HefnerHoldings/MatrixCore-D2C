# "Hello Front" — selv-dokumenterende admin-mal og trygg tema-kopi

## What & Why

Plattformen har alle byggesteinene for å lage en ny front (storefront-template, SDK, `/api/storefront/v1/*`-kontrakt, FrontProvisioningWizard, feature-flagg per front), men en ny bruker eller en AI-agent som åpner admin første gang møter ~50 sider — mange av dem tomme — uten å forstå hva sidene gjør, hva som må kobles opp, eller hvor i admin-strukturen hver funksjon hører hjemme.

WordPress løser dette med "Hello World": et default-tema med ett ferdig innlegg som demonstrerer alt, og som er trivielt å kopiere/bytte ut uten å knekke wp-admin.

Vi bygger samme prinsipp for matrixCORE:

1. **En ferdig "Default-front" demo** med ett av alt — produkt, kategori, artikkel, kampanje, automasjon, kunde, ordre, e-post-mal, SMS-flyt, rapport-definisjon — slik at admin har innhold å vise i hver flate fra første minutt.
2. **Standardisert tom-state-komponent** brukt på alle admin-flater. Den viser samme fire ting overalt: hva sidens funksjon er, hva den kan brukes til, hvordan koble opp steg-for-steg, og hvor den hører hjemme i admin-hierarkiet.
3. **Tema-kopiering uten risiko**: en `create-front`-CLI som kopierer storefront-template, registrerer den som front i admin, setter env-variabler, og kjører en kontrakt-smoke-test. Failer smoke-testen rulles alt tilbake.
4. **Agent-vennlig dokumentasjon**: én markdown-fil (`THEMES.md`) som task-agenter leser før de bygger en ny front, med ekspliste "ikke rør dette / dette er trygt"-soner og runtime-kontrakt-sjekken som blokkerer brytende endringer.

## Done looks like

- Ved første oppstart finnes en aktiv "Hello Front" (slug: `hello-front`, default=true) med komplett demo-data: 3 produkter, 1 kategori, 2 artikler, 1 kampanje, 1 SMS-flow, 1 innholds-pipeline, 1 rapport-definisjon, 1 e-post-mal, 2 demo-kunder, 1 demo-ordre.
- En ny `<EmptyState>`-komponent i `client/src/components/admin/EmptyState.tsx` som tar `{ title, oneLineWhat, useCases[], setupSteps[], adminPath, illustration }` og er brukt på minst alle 30 admin-sider som i dag har en tom-state. Hver side bytter sin nåværende ad-hoc tom-state ut.
- Når brukeren sletter eller skjuler demo-data per modul, viser sidene den nye `EmptyState` med korrekt innhold. Det er én lookup-tabell `client/src/lib/admin-empty-states.ts` som mapper hver admin-rute til sitt tom-state-innhold (lett å utvide).
- En liten "Demo-banner" på Hello Front (storefront) sier "Dette er matrixCORE Hello Front. Slik lager du din egen → [4-stegs guide]". Banner er skjulbar per session og kan slås av i admin.
- En ny CLI-kommando `npm run create-front -- --slug=<slug> --name=<name>` som:
  - Kopierer `artifacts/storefront-template/` til `artifacts/storefront-<slug>/`
  - Bytter `VITE_FRONT_SLUG` i `.env`
  - Kaller `POST /api/admin/fronts` med standard branding
  - Kjører kontrakt-smoke-test mot den nye fronten
  - Rapporterer "klar" eller ruller tilbake hvis smoke-test feiler
- En kontrakt-smoke-test (`scripts/contract-smoke.ts`) som kaller alle `/api/storefront/v1/*`-endepunkter for én front og verifiserer Zod-typene. Kjører ved create-front og som del av `scripts/run-tests.sh`.
- En ny `THEMES.md` i repo-roten med konkrete "Slik lager du et nytt tema"-instruksjoner for agenter. Inneholder en eksplisitt "ikke endre dette uten å oppdatere kontrakten"-liste.
- En ny `client/src/pages/admin/_shell/Temaer.tsx`-side (matrixCore-nav) som lister alle fronter med tema-status, "Lag kopi"-knapp som starter create-front-flowen via UI, og en "Sjekk kontrakt"-knapp per front som kjører smoke-testen og viser resultat.
- Bokmål, ingen sjargong, ingen emoji.

## Out of scope

- Visuell tema-editor med drag-drop (kun farger/logo/typografi via `/theme`-endepunkt fra før).
- Migrering av Ditt Produkt-fronten til den nye malen — Ditt Produkt beholdes som den er.
- Marketplace for tredjeparts-temaer.
- Alt arbeid som hører til Auto-fundament (#636) og SEO/LLM-laget (#637) — denne oppgaven dekker fronten + admin-dokumentasjon, ikke automasjons-runtime.
- Auto-generering av tom-state-tekstene via LLM — alle tekstene skrives av mennesker i denne leveransen for full kontroll.

## Steps

1. **Hello Front seed** — Ny seed-script `server/seed/hello-front.ts` som idempotent oppretter "Hello Front" + demo-data hvis det ikke finnes. Kjøres på første server-oppstart hvis ingen front er markert default. Demo-radene merkes med `meta.demo = true` slik at brukeren kan slette dem samlet via "Tøm demo-data"-knapp på Temaer-siden.

2. **EmptyState-komponent + innholds-tabell** — Bygg felles `EmptyState`-komponent. Skriv `admin-empty-states.ts` med innhold for alle 30+ admin-sider. Hver oppføring: `oneLineWhat` (én setning), `useCases` (3-4 punkter), `setupSteps` (3-4 steg med eventuelle navigerings-lenker), `adminPath` (brødsmule som "matrixCORE → Innhold → Artikler"), `illustration` (ikon eller liten illustrasjon).

3. **Bytte ut tom-states på admin-sider** — Erstatt eksisterende ad-hoc tom-states på minst de 30 viktigste admin-sidene (Artikler, Kampanjer, Produkter, Bestillinger, SMS-flyter, Innholds-automatikk, Rapport-bygger, AI-policy, etc.) med den nye `EmptyState`-komponenten + innhold fra lookup-tabellen.

4. **Create-front CLI** — `scripts/create-front.ts` som kopierer template, oppretter front via API, kjører smoke-test, ruller tilbake ved feil. Tilkobles `npm run create-front`. Logg-output forteller agenter eksakt hvert steg som skjer.

5. **Kontrakt-smoke-test** — `scripts/contract-smoke.ts` itererer over alle `/api/storefront/v1/*`-endepunkter for en gitt front og validerer responsen mot Zod-typene i `shared/contracts/storefront-v1.ts`. Kjøres av create-front + som ny test i `scripts/run-tests.sh` mot Hello Front.

6. **Temaer-admin-side** — Ny side `client/src/pages/admin/_shell/Temaer.tsx` under matrixCore-navet. Lister alle fronter med navn, slug, kontrakt-status (grønn/rød), siste smoke-test-tidspunkt. Knapper: "Lag kopi" (åpner create-front-modal som kaller CLI via background job), "Sjekk kontrakt" (kjører smoke-test on-demand), "Tøm demo-data" (kun for demo-merkede fronter).

7. **THEMES.md for agenter** — Ny fil i repo-root (henvist fra `replit.md`) med:
   - Hva en front er (kontrakt, ikke kode-kobling)
   - "Slik lager du et nytt tema"-oppskrift som speiler create-front
   - "Trygge soner" (alt i `artifacts/storefront-<slug>/src/`) vs "Farlige soner" (kontrakten i `shared/contracts/`, SDK-en, admin)
   - Hva som blokkeres av smoke-testen og hvorfor
   - Eksempel på en endring som er trygg vs en som ikke er det

8. **Demo-banner på storefront-template** — Liten dismissible banner i `artifacts/storefront-template/src/components/HelloFrontBanner.tsx` som vises når `VITE_FRONT_SLUG === "hello-front"`. Lenke til admin-tema-siden. Skjules permanent når demo-data tømmes.

9. **Restore-loop-vakt** — Hvis admin starter uten noen aktiv front (f.eks. brukeren slettet alt) re-seedes Hello Front automatisk slik at admin aldri viser blank-skjerm. Dette er Hello-Worlds "default"-oppførsel.

## Relevant files

- `shared/schema/fronts.ts:93-150`
- `shared/contracts/storefront-v1.ts`
- `server/routes/fronts.ts`
- `server/services/front-provisioning.ts`
- `server/storage/fronts.ts`
- `packages/storefront-sdk/`
- `artifacts/storefront-template/`
- `artifacts/storefront-template/README.md`
- `docs/architecture/14-front-vs-admin.md`
- `client/src/pages/admin/_shell/FrontProvisioningWizard.tsx`
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_routes.ts`
- `scripts/run-tests.sh`
- `replit.md`
