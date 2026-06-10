# Modul N — App marketplace + extensions (parkert — krever policy-review)

## What & Why
Kategori N er **eksplisitt parkert** i mai 2026 (beslutning #3) fordi sikkerhetsmodell for tredjeparts-kode er for stor en innsats før kjerne-produktet er bredt nok. Brukeren har bedt om at alle 15 moduler skal være funksjonelle, så denne tasken aktiverer kategorien med fokus på den sikkerhets-tunge utvidbarhets-modellen.

## Done looks like
- Tredjeparts-utvikler kan publisere extension som kjøres i isolert sandbox (V8 isolates / Deno) uten å kompromittere plattformen.
- Tenant kan installere app fra katalog, sette opp betaling, og appen får tilgang til spesifikke scopes mot tenantens data.
- App-utvikler får inntekter via revenue share (plattformen tar % av app-salg).
- App kan rendre i admin via webhook-baserte UI-extension-points.
- Theme-marketplace lar tenanter kjøpe storefront-templates.
- Modul-kortet viser "Levert" for N.

## Out of scope
- Native app-extensions (kun web-baserte sandbox-extensions).

## Steps
1. **Policy-review** — Skriv risiko-vurdering for tredjeparts-kode (sandbox-escape, data-eksfiltrering, ytelse-svartelisting) og få sign-off før implementasjon starter.
2. **Sandbox-runtime** — V8 isolates eller Deno-isolerte workers som kjører extension-kode med tids-/minne-grenser og scope-begrenset API-tilgang.
3. **Extension-API** — Eksponere subsett av public BaaS via scope-tokens som extension får ved installasjon (avhenger av OAuth fra A).
4. **App-katalog + betaling** — Katalog-UI, Stripe Connect for utbetaling til app-utviklere, revenue share-beregning.
5. **UI-extension-points** — Webhook-baserte slots i admin (f.eks. "ordre-detalj-tab", "produkt-side-widget") som rendres via iframe eller signed-postMessage.
6. **Theme-marketplace** — Tenant kan kjøpe og installere storefront-templates fra katalog, version-håndtering.
7. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `docs/utvidelsesmuligheter-backend.md:191-198`
- `docs/utvidelsesmuligheter-backend.md:277` (parkerings-beslutning)
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
