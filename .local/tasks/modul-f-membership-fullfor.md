# Modul F — Membership fullføres

## What & Why
Membership MVP-1 (#2442) leverte tiers, content-gating og Stripe-flyt. Gjenstående er forum/community-integrasjon, donor-management for non-profit, gifting/transfer av medlemskap, og Vipps-recurring fullført (#2449). Åpner content creators og bransjeforeninger.

## Done looks like
- Medlem-tier kan kobles til Discourse- eller Discord-forum med SSO-handshake.
- Non-profit-tenant kan håndtere donorer (engangs + faste, skatte-kvittering, kampanje-mål).
- Eksisterende medlem kan gi medlemskap i gave til annen e-post, eller overføre eget medlemskap.
- Vipps recurring fungerer med agreementId for medlemskaps-abonnement.
- Modul-kortet viser "Levert" for F.

## Out of scope
- Bygge eget forum (vi integrerer mot Discourse/Discord).
- Avansert kampanje-side for non-profit (basic donor-mgmt er nok i MVP).

## Steps
1. **Forum / community SSO** — Discourse SSO og Discord OAuth-integrasjon som mapper medlems-tier til forum-grupper.
2. **Donor-management** — Donor-type på customer, engangs/faste donasjoner, skatte-kvittering-PDF, kampanje-mål med progresjons-bar på storefront.
3. **Gifting / transfer** — Egen flyt for å kjøpe medlemskap til annen e-post (mottaker aktiverer via link) og overføre eget aktivt medlemskap.
4. **Vipps recurring fullført** — Lukk #2449: agreementId i subscription-metadata, charge-flyt, oppsigelse-håndtering.
5. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `shared/schema/membership.ts`
- `server/services/payment/vipps-adapter.ts`
- `docs/utvidelser/F-membership.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
