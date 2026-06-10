# Utvidet fleksibilitet for abonnenter (swap og skip)

## What & Why
Skip-API-et finnes i admin men er ikke synlig for kunden i portalen. Swap (bytte plan/produkt midt i periode) eksisterer ikke i koden — bare status-endringer. Begge er dokumentert i bransjen som økninger på 25 % i fornyings-sannsynlighet (Recurly 2025).

Mange kanselleringer skjer fordi kunden ønsker å bytte produkt eller hoppe over én levering — ikke fordi de vil ut. Gi dem disse alternativene synlig og selv-betjent.

## Done looks like
- Kunde-portalen viser "Hopp over neste levering"-knapp ved siden av neste fornyings-dato. Klikk → bekrefter ny dato, fornyings-syklus skipps én gang.
- Kunde-portalen viser "Bytt plan/produkt"-knapp. Velger kunde annet produkt: pro-rata-utregning vises, bekreftelse → bytte tar effekt fra neste fornying (eller umiddelbart hvis kunden vil ha resten av kreditten brukt).
- Admin har samme operasjoner i abonnement-drawer: "Bytt produkt for kunde" med samme pro-rata-visning.
- Audit-logg fanger swap- og skip-handlinger med før/etter-tilstand.

## Out of scope
- Lojalitets-poeng (egen task).
- Win-back-flow for kanselerte (egen task).
- Pause-knapp i oppsigelse (i quick-wins-pakken).

## Steps
1. **Skip i kunde-portal** — Eksponer eksisterende `skip-next`-API i kunde-portalens "min side". Knapp + bekreftelse + visning av ny fornyings-dato.
2. **Swap-API for abonnement** — Ny endepunkt + handler i `subscriptions-admin.ts` som tar nytt produkt-id, regner pro-rata mot gjenstående tid, oppdaterer abo-radens produkt-felt, registrerer audit-logg.
3. **Swap i admin-drawer** — Knapp i abonnement-drawer som åpner produktvelger, viser pro-rata-konsekvens, lar admin velge "umiddelbart" eller "fra neste fornying".
4. **Swap i kunde-portal** — Samme funksjon, kunde-vendt: forenklet produktvelger fra samme abo-plan-familie, tydelig pris-konsekvens, bekreftelse.
5. **Audit + e-post-bekreftelse** — Hver swap/skip → linje i audit-logg + bekreftelses-e-post via eksisterende e-post-mal-system.

## Relevant files
- `server/routes/subscriptions-admin.ts:138-150`
- `server/routes/customer-portal.ts`
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
- `client/src/pages/admin/_shell/ChurnRisikoDetaljDrawer.tsx`
- `shared/schema/` (abonnement-modeller — verifiser hvilken fil)
