# Sidetyper + post-checkout-upsell

## What & Why
Generaliserer fronter fra faste typer til capability-mix og bygger post-checkout-upsell-engine som fungerer på tvers av PSPer (Faktura, Stripe, Vipps, Klarna). Lar oss bygge landingssider, multi-produkt-skjema-sider, nettbutikker og generelle nettsider på samme fundament — og maksimere ordre-verdi via cross-brand oppsalg etter første kjøp.

## Done looks like
- En front kan ha valgfri kombinasjon av capabilities (`pages`, `blog`, `product_form_order`, `cart`, `catalog`, `checkout_full`, `subscriptions`, `post_checkout_upsell`, `account_portal`, `reviews`, `tracking_only`)
- Admin har capability-bryterne pr front; preset-typer fyller dem inn
- Storefront-templates respekterer capabilities (skjuler kurv hvis ikke `cart`, viser skjema hvis `product_form_order`)
- `PostCheckoutUpsellAdapter`-grensesnitt med adaptere for alle PSPer
- Faktura-checkout legger oppsalg på samme åpne faktura med konfigurerbar utsteder-forsinkelse
- Stripe lagrer PaymentMethod og gjør off-session charge ved oppsalg-aksept
- Vipps bruker Recurring agreement for off-session, ny checkout som fallback
- Klarna utvider authorized ordre med `update_order_lines` før capture
- Oppsalg-kø respekterer `front_brand_assortment` (cross-brand oppsalg innen samme org)

## Out of scope
- Cross-org oppsalg (krever wholesale-avtale, egen modul)
- Avbestilte-oppsalg-recovery-mail (V2)

## Steps
1. **Capabilities-schema** — Opprett `front_capabilities` (front_id, capability, config_jsonb). Migrer eksisterende fronter med riktige capabilities. Admin-UI for capability-bryterne pr front.
2. **Preset-typer + storefront-respekt** — Implementer presets (`landing_single`, `landing_multi`, `webshop`, `website`, `blog_only`, `tracking_only`). Storefront-templates skjuler/viser komponenter basert på capabilities. Manifest-validering bruker preset.
3. **Checkout-session state-maskin** — Opprett `checkout_sessions`, `upsell_offers`, `psp_adapter_state`. Felles state-maskin (pending → authorized → captured → extended).
4. **PSP-adaptere** — Implementer `PostCheckoutUpsellAdapter` for Faktura (samme faktura), Stripe (off-session), Vipps (Recurring agreement), Klarna (extend authorized).
5. **Storefront upsell-skjerm** — Felles post-checkout-suksess-skjerm med dynamisk oppsalg-kø. 1-klikks aksept med PSP-spesifikk in-place flyt (charge / modal / redirect). Cross-brand oppsalg basert på `front_brand_assortment` + scoring.

## Relevant files
- `docs/sidetyper-og-checkout-mekanikk.md`
- `server/services/checkout-pipeline/`
- `artifacts/storefront-template/`
- `artifacts/storefront-royal-tan/`
- `shared/schema/`
