# Ditt Produkt / MatrixCORE — Systemkart og opprydningsplan

Funksjoner · Automatikk · Datamodell · Multi-front-koblinger · Vei til tom tilstand

---

## 1. Admin-hubs og funksjoner

Admin er delt i fem toppnivå-hubs (`/admin/:hub`). Kilde: `client/src/pages/admin/_routes.ts`.

### MatrixCORE — systemets hjerte
- Hjemskjerm + globalt søk
- Automatiseringer (visuell workflow-bygger)
- Team og roller, audit-tilgang
- Feature-flags pr front
- Multi-front-setup + storefront-deploy
- AI-prompt-redaktør
- Driftskø og aktivitetslogg
- Brandbook og plattform-fakturering

### Nettbutikk — operativ e-handelsdrift
- Ordre og ordre-pipeline
- Produkter, varianter, bundles
- Lager (multi-warehouse, innkjøpsordrer, overføringer)
- Kunder (Kunde360, segmenter)
- Abonnement (pause / skip / swap)
- Rabatter, gavekort, lojalitet
- Retur (RMA), avstemming, tvister
- Svindel-senter (fraud scoring)
- Økonomi (faktura, KID, NS 4102)

### Innhold og SEO — CMS + Autopilot
- Artikler (article-hub)
- Sider + blokk-galleri
- Landingsbygger (design-slot)
- Mediebibliotek + bildeoptimering
- SEO Radar + intern-lenking
- Autopilot (keyword → publisert)
- A/B-tester på innhold
- Anmeldelser (produkt + video)

### Markedsføring — vekst, kreativ og analyse
- Kampanjer (Meta / Google / TikTok)
- Ad Creative Studio + brandbook
- Meldingsflyter (e-post / SMS / push)
- Marketing automation (iPaaS)
- Affiliates / ads-partnere
- Tilfredshetsundersøkelser + UGC
- Quiz-trakt + lojalitet
- Studio render-kø (video)

### Koblinger — integrasjoner og tracking
- Webhooks + replay
- API-nøkler + secrets
- Tracking-veiviser (GA4, CAPI)
- Betalings-PSPs (Stripe / Vipps / Klarna)
- WooCommerce-import og sync
- Frakt (PostNord / Bring / Shipmondo)
- Regnskap (Tripletex, SIE4)
- AI-leverandører (Anthropic / OpenAI)

---

## 2. Automatikk (server/scheduler/)

### Quick — hvert 5. minutt
- Auto-publisering av artikler
- Abonnement-fornyelser
- Inbox-signals-tick (AI)
- Storefront-health-check
- Tracking auto-poll (frakt-status)

### Hourly — hver time
- Discount-LTV-aggregator
- Payout-sync, low-stock-rapport
- Product-cost-recalc
- Reroute-stale-warehouse-assignments
- Search A/B autostop

### Nightly — 06:00
- Daily-night-report
- LP-prune (gammel trafikkdata)
- Image-orphans cleanup
- Audit / aktivitet retention-prune

---

## 3. Eksterne integrasjoner

| Område | Leverandører |
|---|---|
| E-handel | WooCommerce |
| Betaling | Stripe, Vipps, Klarna, Kustom |
| Frakt | PostNord, Bring, Shipmondo |
| E-post / SMS | Resend, Twilio |
| CRM / ESP | Klaviyo, HubSpot |
| Tracking | Meta CAPI, GA4, GSC, TikTok CAPI |
| AI | Anthropic Claude, OpenAI GPT-4o |
| Regnskap | Tripletex, SIE4-eksport |
| Annet | DocuSign, Slack, Notion |

**Mønster:** adapter pr leverandør, idempotente webhooks, retry-kø, rate-limit-vakt.

---

## 4. Datamodell (`shared/schema/` — sannhetskilde)

### Kjerne / plattform
`users`, `fronts`, `sites`, `system_settings`, `feature_flags`, `audit_logs`, `admin_audit_log`, `automation_runs`

### E-handel
`orders`, `order_events`, `products`, `product_variants`, `product_images`, `warehouses`, `product_inventory`, `stock_per_warehouse`, `bundles`, `discount_codes`, `gift_cards`

### Kunder og abonnement
`front_users`, `customers`, `customer_notes`, `audience_segments`, `subscription_plans`, `subscriptions`, `invoices`, `payment_events`, `loyalty_programs`

### Innhold og marked
`articles`, `pages`, `media_assets`, `block_definitions`, `ab_tests`, `ad_campaigns`, `marketing_flows`, `surveys`, `reviews`

### Risiko og telemetri
`fraud_signals`, `return_fraud_signals`, `consent_log`, `storefront_health_probes`, `ai_audit_logs`, `connector_audit_log`, `tracking_events`

---

## 5. Multi-front: koble opp en ny side

Steg-for-steg (referanse: `docs/architecture/16-new-front-runbook.md`).

1. **Opprett front i admin** — `fronts`-rad: `slug`, `domain`, `host_aliases`
2. **DNS CNAME** — pek domenet til storefront-deploy
3. **Bygg storefront-bundle** — `dist/<slug>/` via Vite (slug-agnostisk binær)
4. **Deploy med env-overstyring** — `STOREFRONT_DIST_DIR` + `STOREFRONT_FRONT_SLUG` + `STOREFRONT_PUBLIC_URL`
5. **CORS i admin** — legg origin i `STOREFRONT_ALLOWED_ORIGINS`, restart admin
6. **Røyktest** — `/api/storefront/v1/{capabilities,theme,products}`

### Hva slags sider kan kobles på?

| Type | Hvordan | Eksempel |
|---|---|---|
| Storefront (egen Vite-app) | `/api/storefront/v1`, full e-handel | royal-tan, vita-pura |
| Blogg | `articles` + autopilot-pipeline | Egne ruter under samme front |
| Landingsside | LandingsBygger + design-slot-innhold | Kampanje-trakter |
| WooCommerce-front (legacy) | Import/sync via WooCommerce-adapter | Beholder WP/Woo som SoR |
| Eksterne sites (kun tracking) | Meta CAPI / GA4 / GSC | Ingen ordre-flyt, kun signaler |

---

## 6. Vei til tom tilstand + styrking

Plan i fem faser. Hver fase er en avgrensbar arbeidspakke som kan bli en prosjekt-task.

### FASE 1 — Kartlegg og frys
- Snapshot av prod-DB (rollback-punkt)
- List eksisterende fronts og sites
- Eksporter ordrer, kunder, produkter til CSV
- Verifiser at WooCommerce-sync er pauset
- Skru av schedulere som muterer ekstern data

### FASE 2 — Tøm transaksjonsdata
- TRUNCATE: `orders`, `order_events`, `invoices`
- TRUNCATE: `payment_events`, `fraud_signals`
- TRUNCATE: `subscriptions`, `subscription_events`
- TRUNCATE: `customer_notes`, `audience_segment_members`
- TRUNCATE: `front_users`, `customers`
- Behold `system_settings` og hele schemaet

### FASE 3 — Tøm katalog og innhold
- TRUNCATE: `products`, `product_variants`, `product_images`
- TRUNCATE: `stock_per_warehouse` (behold `warehouses`)
- TRUNCATE: `discount_codes`, `gift_cards`, `bundles`
- TRUNCATE: `articles`, `pages`, `media_assets`
- TRUNCATE: `ad_campaigns`, `marketing_flows`, `surveys`
- TRUNCATE: `reviews`, `ab_tests`

### FASE 4 — Tøm fronts og telemetri
- DELETE fra `fronts` (utenom én tom default)
- TRUNCATE: `storefront_health_probes`
- TRUNCATE: `tracking_events`, `page_views`, `conversions`
- TRUNCATE: `audit_logs` (etter eksport)
- TRUNCATE: `connector_audit_log`, `ai_audit_logs`
- Slett `dist/<slug>/`-bundles for gamle fronter

### FASE 5 — Styrking før gjen-oppkobling
- Kjør `security_scan` + `threat_modeling`
- E2E-tester pr admin-hub
- Audit-coverage på alle mutasjons-ruter
- Verifiser `CACHE_TRANSPORT=postgres-notify` i prod
- Bekreft webhook-secrets i prod
- Røyktest ny-front-runbook ende-til-ende
- Aktivér feature-flags pr front bevisst

---

## Anbefalt neste steg

Bryt fasene ned i prosjekt-tasks (én pr fase, med avhengigheter 1 → 2 → 3 → 4 → 5). FASE 5 kan kjøres delvis parallelt med FASE 4. Gjennomføringen krever Plan-modus for å opprette tasks som kan delegeres.
