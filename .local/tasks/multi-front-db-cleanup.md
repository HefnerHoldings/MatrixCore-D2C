# Rydd fronts og feature-flags i DB

## What & Why
`fronts`-tabellen og `front_feature_flags` har historisk støy: 3 dødløpne SSL-test-fronter, default-fronten har tom `domain`, og feature-flag-tabellen har 5000+ rader hvor 4 keys er repetert per front (synes å være seedet på alle fronter, inkludert testdata). Dette gjør resolver-treff uklare og admin-UI vanskelig å lese. Vi rydder uten å endre kode-flow.

## Done looks like
- Kun reelle fronter står i `fronts`-tabellen (test-fronter slettet eller markert `is_active=false`)
- Default-fronten har eksplisitt `domain` satt (eller en dokumentert tom-er-OK-status), og admin-UI viser tydelig hvilken front som er fallback
- `front_feature_flags` inneholder kun rader hvor verdien faktisk avviker fra `STOREFRONT_FEATURE_CATALOG`-default — alt annet er slettet (defaults arves automatisk)
- En enkel admin-rapport (eksisterende skjerm eller ny seksjon) lister "fronter uten domene", "fronter med ssl_status=failed", og antall eksplisitte flag-overstyringer per front
- Slett-flyt for fronter har bekreftelse + sjekk for FK-referanser (orders, subscriptions osv.) — ingen orphan-data

## Out of scope
- Endring av selve resolver-logikken
- Migrering av prod-data (kjøres manuelt etter merge)
- Nye feature-keys

## Steps
1. **Rydd test-fronter** — slett eller deaktiver SSL-test-fronter via en idempotent migrasjons-script som kun rører rader med slug-prefix `ssl-test-` eller `t856-`.
2. **Default-front-domene** — legg til validering ved create/update så `is_default=true`-fronter enten har `domain`/`hostAliases` eller eksplisitt aksepterer "katch-all-modus" via et nytt `is_catch_all`-felt eller jsonb-flag.
3. **Feature-flag-rensing** — script som sletter rader hvor `is_enabled` matcher catalog-default for samme key. Legg til en admin-knapp "Rydd unødvendige overstyringer" som kjører den samme jobben.
4. **Admin-helse-widget** — utvid eksisterende Multi-front-side med en helse-blokk som viser fronter uten domene, fronter med `ssl_status=failed`, og antall eksplisitte flag-overstyringer per front.
5. **Sletteflyt** — POST /api/admin/fronts/:id/delete sjekker FK-referanser (orders, subscriptions, customers, campaigns, marketing_flows, surveys osv.) og returnerer en blokk-liste i stedet for å slette stille.

## Relevant files
- `shared/schema/fronts.ts:378-443`
- `server/services/front-resolver.ts`
- `server/routes/storefront-v1.ts`
- `server/storage/fronts.ts`
- `docs/architecture/14-front-vs-admin.md`
