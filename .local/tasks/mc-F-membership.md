# Membership + paid community

## What & Why
Åpner virksomheter hvor produktet er tilgang istedenfor en fysisk vare: content creators, bransjeforeninger, online-skoler, paywall-aviser, donor-programmer. Bygger på vår eksisterende abo-engine men legger på innholds-gating, tier-systemer, progresjon, sertifikater og community-bridges.

## Done looks like
- Admin definerer tier (gratis, basic, premium, VIP) med priser, trial, features
- Kunder kan abonnere, bytte tier (pro-rata), pause, kansellere
- Innholds-elementer (artikkel, video, kurs) kan gates til min-tier; storefront viser paywall ellers
- Smooth paywall ("les første halvdel") og tidssperre støttes
- Innholds-progresjon trackes; sertifikat-PDF genereres ved fullføring
- Community-bridge mot Discord/Slack tildeler/fjerner roller basert på tier
- Donor-modul håndterer engangs-/månedlig donasjon med skattefradrag-kvittering (norsk format)

## Out of scope
- Innebygget forum (vurderes etter at Discord/Slack-bro er bevist)
- Quiz/test-motor (V3)

## Steps
1. **Schema + tier + entitlements** — Opprett `membership_tiers`, `tier_features`, `memberships`, `tier_changes`, `content_items`, `content_progress`, `content_certificates`. Bygg entitlement-resolver pr kunde.
2. **Stripe/Vipps abo-binding** — Utvid eksisterende abo-engine med membership-modus. Tier-kjøp via Stripe Subscription eller Vipps Recurring. Tier-bytte med pro-rata.
3. **Innholds-gating + paywall** — Server-side tilgangs-sjekk på alle innholds-API. Storefront-SDK rendrer paywall-variant ved blokkering. Smooth paywall-konfigurasjon. Tidssperre + geo-fence.
4. **Progresjon + sertifikater** — Track progress pr (kunde, content). Auto-utstedelse av PDF-sertifikat ved fullføring. Admin-rapport på progresjon.
5. **Community-bridges** — Discord-bot for rolle-tildeling. Slack-invitasjons-pipeline. Lagring av community_links pr kunde.
6. **Donor-modul** — `donation_campaigns`, `donations`, `tax_receipts`. Engangs-/månedlig-donasjon-flyt. Kampanje-mål-tracking. Årlig batch-utstedelse av skattefradrag-kvittering (norsk Skatteetaten-format).

## Relevant files
- `docs/utvidelser/F-membership.md`
- `server/services/` (eksisterende abo-engine)
- `shared/schema/`
- `client/src/pages/admin/`
