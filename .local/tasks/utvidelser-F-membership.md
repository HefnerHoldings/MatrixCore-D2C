# Kategori F — Membership MVP-1

## What & Why
Tier-styring + innholds-gating er det viktigste for å kunne kjøre paid community/medlemssider på MatrixCORE. MVP-1 leverer tier-modellen, gating av Article Hub-innhold, og en enkel medlems-self-service. Forum (Discourse SSO) og donor-management kommer i V1/V1.1.

## Done looks like
- Tenant-admin kan opprette tiers i `/admin/medlemskap/tiers` (gratis, basic, premium, VIP) med pris (`_ore`), valuta og frekvens (månedlig/årlig).
- En kunde kan abonnere på en tier via storefront (`/medlemskap`) og betalingen går gjennom eksisterende subscription-pipeline.
- Article Hub-artikler og video-assets kan markeres med `required_membership_tier_id`; storefront-rendering returnerer paywall-snippet for ikke-medlemmer.
- En kunde-self-service-side (`/min-side/medlemskap`) viser aktiv tier, neste fornying, og lar oppgradere/nedgradere/kansellere.
- Tier-bytte midt i periode beregnes pro-rata mot eksisterende subscription-engine.
- Audit-spor for alle tier-bytter.

## Out of scope
- Forum / community-modul (Discourse SSO) — V1.
- Donor-management og Skatteetaten-XML — V1.1.
- Egen intern forum-fallback — V2.
- Familie-/gruppe-medlemskap — V2.
- Gavekort-medlemskap — V2.1.

## Steps
1. **Skjema** — `membership_tiers`, `membership_subscriptions`, `membership_psp_sync_log`, `membership_lifecycle_events`, alle med `tenant_id` + `_ore`-suffiks.
2. **Tier-engine** — `server/services/membership/tier-engine.ts` med `resolveEntitlements(customerId)`, `changeTier(customerId, newTierId)` (pro-rata), `cancelTier`.
3. **Innholds-gating** — Legg `required_membership_tier_id` på `articles` (og senere `videos`); bygg `decideContentAccess(customerId, contentId)`-helper.
4. **Subscription-integrasjon** — Reuse eksisterende subscription-pipeline (Stripe/Vipps); opprett membership-subscription via samme PSP-adaptere.
5. **Storefront** — `/medlemskap` (tier-galleri + checkout-knapp), paywall-component for gated artikler, `/min-side/medlemskap` (self-service).
6. **Admin-UI** — `/admin/medlemskap/tiers` (CRUD + pris), `/admin/medlemskap/medlemmer` (liste + filter), `/admin/medlemskap/lifecycle` (event-log).
7. **Lifecycle-jobs** — Scheduler som håndterer fornyings-forsøk, betaling-feilet → grace-period → downgrade-til-gratis.

Reuser eksisterende subscription-engine (vi har allerede single-product abo). Article Hub trenger bare nytt FK-felt. Cache-invalidering når tier-endringer via `postgres-notify`.

## Relevant files
- `docs/utvidelser/F-membership.md`
- `shared/schema/membership.ts`
