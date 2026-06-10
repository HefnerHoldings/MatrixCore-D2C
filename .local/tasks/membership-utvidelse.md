# Membership utvidelse (Kategori F)

## What & Why
Membership MVP-1 (#2442) leverte tier-system, innholds-gating og Stripe-flyt. Vipps-recurring er dekket av Task #2449. Det som gjenstår: community-broer (Discourse SSO, Discord/Slack rolle-sync), donor-management for non-profit (med norsk skatte-rapportering), og kurs-progresjon med sertifikater.

## Done looks like
- Medlemmer SSO-er inn i Discourse/Discord/Slack via OAuth, får riktig rolle basert på medlemskaps-tier.
- Når medlem oppgraderer/nedgraderer/sier opp: rolle synces innen 1 minutt.
- Donor-management: enkelt-donasjoner og månedlige donasjoner som egen produkt-type, donor-profil med total + historikk.
- Norsk skatte-rapportering: årlig XML-eksport for organisasjoner som vil rapportere donasjoner til Skatteetaten (gaver § 6-50).
- Kurs-progresjon: medlem ser fremdrift per modul i kurs (også for video/artikler bak gating), markerer ferdig.
- Sertifikat ved 100 % fullført: PDF med medlems-navn, kurs-navn, dato, signed verification-URL.

## Out of scope
- Bygge eget forum (vi integrerer mot Discourse).
- Live-streaming-plattform (referer til F membership content gating + Bambuser).
- Vipps-recurring (eget under #2449).

## Steps
1. **Datamodell** — `community_bridges` (tenant_id, type, oauth_config), `donations` (donor_id, amount_ore, type, recurring_subscription_id), `course_progress`, `certificates` i `shared/schema/membership.ts`.
2. **Discourse SSO** — Implementér Discourse SSO-protokoll (signed payload), admin-konfig av Discourse-URL + secret per tenant.
3. **Discord/Slack rolle-sync** — Bot/app per tenant, webhook fra membership-tier-endring trigger rolle-update via API.
4. **Donor-flyt** — Donasjon som checkout-type, recurring via Stripe subscription. Donor-profil-side i `/min-side`.
5. **Norsk skatte-rapportering** — Årlig job som genererer XML for tenants med non-profit-flagg, lagrer i admin "Skatte-rapporter".
6. **Kurs-progresjon** — Tracker per medlem-artikkel/video, prosent-fullført per modul, lagres på event-stream (CDP).
7. **Sertifikat-generering** — Puppeteer-PDF med tenant-branding, signed verification-URL via `certificates.id` for ekstern verifisering.
8. **Admin community-side** — Konfig av brokoblinger, donor-dashboard, kurs-progresjon-rapporter.

## Relevant files
- `server/services/membership/`
- `server/services/donations/`
- `server/services/email/`
- `shared/schema/membership.ts`
- `shared/schema/forum.ts`
- `client/src/pages/admin/_shell/`
- `client/src/pages/min-side/`
