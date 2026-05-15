# F. Membership + paid community

## Mål + verdi
Åpner virksomheter hvor produktet er **tilgang** istedenfor en fysisk vare: content creators, bransjeforeninger, online-skoler, paywall-aviser, fitness-apper, fanklubber, donor-programmer. Vi har allerede abo-mekanikk for fysiske produkter — denne kategorien gjenbruker mye, men legger på innholds-gating, tier-systemer og community-funksjoner.

## Funksjoner

### F1. Medlemskaps-tier
- Definerbare tier (gratis, basic, premium, VIP).
- Pris pr tier (mnd/år/livstid), gratis-tier valgfri.
- Trial-perioder pr tier.
- Pause/skip/swap (gjenbruker abo-engine vi har).
- Tier-oppgradering med pro-rata-faktura.

### F2. Innholds-gating
- Pr innholds-element (artikkel, video, downloadable, kursmodul) velger admin minimum tier.
- Frontend-SDK sjekker tier og rendrer enten innholdet eller paywall-variant.
- Smooth paywall ("les første halvdel gratis, oppgrader for resten").
- Tidssperre ("publisert kl 12:00 for premium, kl 12:00 dagen etter for basic").
- Geo-fence (visse innhold kun for visse land).

### F3. Forum / community
**Valg pr tenant:**
- **Innebygget**: light-weight tråd-basert forum (kategori → tråd → innlegg, med likes, mentions, moderasjon).
- **Discourse-integrasjon**: SSO + automatisk gruppe-tildeling basert på tier.
- **Discord-integrasjon**: bot som tildeler/fjerner Discord-roller basert på tier.
- **Slack-integrasjon**: invitasjons-pipeline + workspace-tilgang.

### F4. Donor-management
For ideelle organisasjoner og veldedige formål:
- Engangs-donasjon, månedlig, årlig.
- Skattefradrag-kvittering (norsk: Skatteetaten-formel).
- Fundraising-kampanjer med mål + framdrift.
- Donor-anonymitet (offentlig, anonym, bare navn).
- Faddere / sponsoring-program.

### F5. Innholds-bibliotek (knyttet til DAM)
- Strukturert hierarki (kurs → kapittel → leksjon).
- Progresjons-tracking (medlem har sett 60% av kurset).
- Gjennomførings-bevis / sertifikater (PDF med navn).
- Quizer / kunnskaps-test (auto-rettet eller manuell).

### F6. Live-events for medlemmer
- Webinar-bookinger (gjenbruker E. Booking).
- Tier-eksklusiv tilgang (bare premium kan booke).
- Recording lagret bak gating etterpå.

## Verktøy + tredjeparts-tjenester
- Eksisterende abo-engine (utvides for innholds-tilgang istedenfor fysisk levering)
- **Mux Video** eller **Cloudflare Stream** for video-streaming med signerte URLer
- **Discourse** open-source (selvhostet eller integrasjon mot Discourse SaaS)
- **Discord API** for rolle-administrasjon
- **Stripe Subscriptions** + **Vipps Recurring** (har) for månedlig fakturering
- **`@react-pdf/renderer`** for sertifikat- og kvitterings-PDF
- Eksisterende DAM-system (kategori C) for innholds-lagring

## Backend vi setter opp selv
- `server/services/membership/` — kjerne:
  - `tiers.ts` — tier-definisjoner + tilganger
  - `entitlements.ts` — pr-bruker resolver (hvilken tier nå?)
  - `gating.ts` — innholds-tilgangs-sjekk
  - `progression.ts` — tracking + sertifikater
- `server/services/forum/` — innebygget forum-tjenester (hvis vi bygger selv)
- `server/services/donations/` — donor-spesifikk logikk
- `server/services/community-bridge/` — Discord/Slack/Discourse-bridges
- `server/scheduler/membership-jobs.ts` — fornyelser, expiration, sertifikater

## Datamodell-skisse

```ts
// shared/schema/membership.ts
membership_tiers (id, tenant_id, name, slug, price_ore, billing_interval, trial_days, status, sort_order)
tier_features (tier_id, feature_key, value)  -- pluggbare features pr tier

memberships (id, tenant_id, customer_id, tier_id, status, started_at, current_period_end, cancelled_at, subscription_ref)
tier_changes (id, membership_id, from_tier_id, to_tier_id, changed_at, prorated_amount_ore)

content_items (id, tenant_id, type, slug, title, body_jsonb, asset_id, min_tier_id, published_at, geo_restrictions[])
content_progress (customer_id, content_id, progress_pct, completed_at)
content_certificates (id, customer_id, content_id, issued_at, certificate_url)

// shared/schema/forum.ts (hvis innebygget)
forum_categories (id, tenant_id, name, slug, min_tier_id)
forum_threads (id, category_id, author_customer_id, title, status, created_at, last_post_at)
forum_posts (id, thread_id, author_customer_id, body_md, parent_post_id, created_at)
forum_likes (post_id, customer_id)

// shared/schema/donations.ts
donation_campaigns (id, tenant_id, name, goal_ore, raised_ore, starts_at, ends_at, status)
donations (id, tenant_id, customer_id, campaign_id, amount_ore, frequency, anonymous, tax_receipt_id, created_at)
tax_receipts (id, customer_id, year, total_amount_ore, pdf_url, sent_at)

// shared/schema/community-bridge.ts
community_links (id, customer_id, provider, external_id, linked_at)
```

## Public API-endepunkter
- `GET /api/v1/membership-tiers`
- `POST /api/v1/memberships` — opprett (krever PaymentMethod)
- `POST /api/v1/memberships/:id/change-tier`
- `POST /api/v1/memberships/:id/cancel`
- `GET /api/v1/customers/:id/entitlements` — hva har kunden tilgang til
- `GET /api/v1/content/:slug` — returnerer innhold eller paywall
- `POST /api/v1/content/:id/progress`
- `POST /api/v1/donations`
- `GET /api/v1/donations/tax-receipts/:year`

## UI-overflater i admin
- **Medlemskap-hub** (under `/admin/medlemskap`):
  - Tier-konfigurator (priser, features, gating-regler)
  - Aktive medlemmer (liste, filter på tier, churn-risiko)
  - Tier-flytting og refunderinger
- **Innhold med gating** (under `/admin/innhold`, utvidet):
  - Min-tier-velger pr artikkel/kurs/video
  - Smooth-paywall-konfigurasjon
- **Community** (under `/admin/community`):
  - Forum-moderasjon (rapporterte poster, ban-håndtering)
  - Discord/Slack-bro-status
- **Donor** (under `/admin/donor`):
  - Kampanjer, framdrift, donorer
  - Skattefradrag-kvittering-kjøring (årlig batch)

## Avhengigheter
- **A. BaaS** — entitlement-resolver eksponert som API for fronter.
- **C. PIM/DAM** — innhold lever i DAM, gating styres i membership.
- Eksisterende abo-engine + PSP-integrasjoner.
- Auth-system må kunne vise paywall til ikke-pålogget bruker.

## Milepæler

| Steg | Innhold | Estimat |
|---|---|---|
| **MVP-1** | Tier-modell + Stripe-abo-binding + entitlement-resolver | 2 uker |
| **MVP-2** | Innholds-gating med paywall-variant pr storefront | 1.5 uker |
| **V1** | Tier-endring (pro-rata), pause, kansellering | 1.5 uker |
| **V1.1** | Innholds-progresjon + sertifikater | 1.5 uker |
| **V2** | Innebygget forum (eller Discourse-bro hvis valgt) | 3 uker |
| **V2.1** | Discord/Slack-rolle-bridge | 1 uke |
| **V3** | Donor-flyt + skattefradrag-kvittering (norsk skatt) | 2 uker |

## Risiko + åpne valg
1. **Forum bygge selv vs integrere** — innebygget gir tett kontroll men er mye arbeid. Discourse-bro er pragmatisk.
2. **Video-leverandør** — Mux er enklest, Cloudflare Stream er billigere ved skala.
3. **Cookie/session-lekkasje** — gating må være server-side, ikke bare frontend.
4. **Geo-fence-grunnlag** — IP-basert (geoip-lite, har) eller selvrapportert? Anbefaler IP + manual-override.
5. **Skattefradrag-format** — Skatteetaten har spesifikt XML-format for innrapportering. Trenger juridisk gjennomgang.
