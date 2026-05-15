# 17 — Admin E2E-testing via test-bot-kontoen

> Task #2275. Hvordan kjøre Playwright-baserte e2e-tester (via testing-skillen)
> mot admin-flatene uten å hardkode innloggings-passord eller falle på
> `/admin/innlogging`-formet.

## Hvorfor

`AdminAuthGate` slipper kun gjennom hvis `/api/admin/session` svarer
`isAdmin: true`. I dev har vi auto-login der `ADMIN_USERNAME` finnes, men
testing-subagenten kjører i en separat browser-context som ikke deler
sesjons-cookien — og uten passord ender den opp på login-formet hvor den
forsøker å gjette credentials og feiler ("Feil brukernavn eller passord").

Løsningen er en dedikert **test-bot-konto** som testing-skillen kan logge
inn som via et autentisert bypass-endepunkt — uten passord, men med
secret-header.

## Bypass-endepunktet

`POST /api/admin/test-login`

| Felt | Verdi |
| --- | --- |
| Aktivert i | `NODE_ENV ∈ {"development","test"}` ELLER `ENABLE_TEST_BOT_LOGIN=1` |
| Auth-header | `x-test-bot-secret: <TEST_BOT_SECRET>` (default `local-dev` aksepteres KUN i ren `development`/`test`; ellers MÅ `TEST_BOT_SECRET` settes — uten den svarer endepunktet 503) |
| Effekt | Seeder `test-bot@royaltan.test` (`role=superadmin`) hvis den mangler, regenererer sesjons-IDen og setter `isAdmin=true`. |
| Prod-respons | `404 Not Found` (endepunktet er usynlig). |

Implementasjon: `server/auth.ts` → `adminTestLogin`. Routes:
`server/routes.ts` → `app.post("/api/admin/test-login", adminTestLogin)`.

> **NB:** I prod-look-alike-miljøer (staging/CI) hvor flagget skrus på, MÅ
> `TEST_BOT_SECRET` settes eksplisitt — fall-back-secreten `local-dev` finnes
> kun for lokal dev hvor angripere uansett ikke har nettverkstilgang.

## Test-plan-mal (testing-skillen)

```text
1. [New Context] Create a new browser context.
2. [API] POST /api/admin/test-login med headeren
   `x-test-bot-secret: local-dev` (eller verdien av `TEST_BOT_SECRET` i
   miljøet) og tom JSON-body. Forvent 200 og `success: true`.
3. [Browser] Navigate til /admin/<sti-til-panelet>.
4. [Verify] Bekreft at <sti-til-panelet>-shellet rendrer (data-testid på
   container-noden, f.eks. `container-storefront-deploy`).
5. [Browser] Klikk-/skriv-/scroll-handlinger som verifiserer panelets
   funksjonalitet.
6. [Verify] Påstander pr. data-testid.
```

Browser-konteksten arver cookien fra `[API]`-kallet, så `/admin`-navigasjonen
treffer som autentisert superadmin.

## Eksempel — `/admin/matrixcore/storefront-deploy`

`StorefrontDeployPanel` viser 7 sub-paneler i fast rekkefølge. Hver er
pakket inn i en wrapper-div med stable test-id (Task #2275):

| # | Test-ID | Komponent |
| --- | --- | --- |
| 1 | `panel-probe` | `ProbePanel` |
| 2 | `panel-legacy-forwards` | `LegacyForwardsPanel` |
| 3 | `panel-legacy-forwards-retention` | `LegacyForwardsRetentionPanel` |
| 4 | `panel-health-settings` | `HealthSettingsPanel` |
| 5 | `panel-escalation` | `EscalationPanel` |
| 6 | `panel-config` | `ConfigPanel` |
| 7 | `panel-timeline` | `TimelinePanel` |

`TimelinePanel` har chip-filtre med stabile test-IDer:
`chip-filter-all`, `chip-filter-restart`, `chip-filter-config`,
`chip-filter-test`, `chip-filter-health`. Den aktive chip-en får
`aria-pressed="true"`-styling, og listen filtreres til kun rader med
`row-timeline-*` for valgt kind.

Røyk-test-plan:

```text
1. [New Context] Create a new browser context.
2. [API] POST /api/admin/test-login (header `x-test-bot-secret: local-dev`,
   body `{}`). Forvent 200 og `success: true`.
3. [Browser] Navigate til /admin/matrixcore/storefront-deploy.
4. [Verify]
   - container-storefront-deploy er synlig
   - panel-probe, panel-legacy-forwards, panel-legacy-forwards-retention,
     panel-health-settings, panel-escalation, panel-config, panel-timeline
     er alle rendret
   - container-timeline-filters viser 5 chips
5. [Browser] Klikk chip-filter-restart.
6. [Verify] Bekreft at chip-filter-restart har aktiv-styling og at
   table-timeline (om events finnes) kun inneholder restart-rader.
7. [Browser] Klikk chip-filter-all.
8. [Verify] Bekreft at chip-filter-all er aktiv igjen.
```

## Hub-coverage

Task #2278 — hver admin-hub har en `data-testid="container-hub-<slug>"`-rot
inne i NerveShell, og en røyk-test som logger inn via test-bot, navigerer
til `/admin/<sti>` og bekrefter at hub-shellet rendrer + en kjerne-handling
fungerer.

| Hub | URL | Container-test-ID | Komponent | Røyk-test verifiserer |
| --- | --- | --- | --- | --- |
| MatrixCore (hjemskjerm) | `/admin/matrixcore` | `container-hub-matrixcore` | `HjemskjermRouter` | shell rendrer + sidebar-nav til "Aktivitet" |
| Nettbutikk | `/admin/nettbutikk` | `container-hub-nettbutikk` | `EcomKommandoSentral` | shell rendrer + KPI-overskrifter (`text-page-title`) |
| Innhold | `/admin/innhold` | `container-hub-innhold` | `InnholdsStudio` | shell rendrer + "Generer innhold"-knapp finnes (`btn-new`) |
| Markedsføring | `/admin/marked` | `container-hub-marked` | `MarkedsPlassen` | shell rendrer + KPI-rad (`kpi-roas`) |
| Koblinger | `/admin/koblinger` | `container-hub-koblinger` | `KoblingerHub` | shell rendrer + tab-bar bytter aktiv slug |
| Kunde-verksted | `/admin/nettbutikk/kunder` | `container-hub-kunde` | `KundeVerkstedet` | shell rendrer + KPI `kpi-aktive-kunder` synlig |
| Innstillinger | `/admin/matrixcore/innst` | `container-hub-innstillinger` | `Innstillinger` | shell rendrer + lagre-knapp (`btn-save-settings`) finnes |
| Storefront-deploy | `/admin/matrixcore/storefront-deploy` | `container-storefront-deploy` | `StorefrontDeployPanel` | se eksempel over (Task #2275) |

Hver røyk-test følger samme tre-stegs-mønster: `[API] POST /api/admin/test-login`
→ `[Browser] Navigate /admin/<sti>` → `[Verify] container-hub-<slug>` synlig +
en kjerne-test-id (knapp/KPI/tab) til stede.

## Bruk samme oppskrift på andre admin-flater

Følg samme tre steg for nye paneler:

1. Legg en stabil `data-testid` på panelets rot-container.
2. Kjør `[API] POST /api/admin/test-login` først i test-planen.
3. Naviger direkte til `/admin/<sti>` — `AdminAuthGate` slipper deg
   gjennom siden test-bot-sesjons-cookien er satt.

Test-bot-kontoen er en superadmin uten `frontId`, så den kan se og endre
alle fronter. Bruk en egen test-DB (se `gotchas` → "Test-DB-guard") hvis
testene gjør destruktive operasjoner.
