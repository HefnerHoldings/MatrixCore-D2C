# Avalara/TaxJar + EU OSS + storefront-valuta (L)

## What & Why
Norsk MVA via Tripletex er solid. Adapter-skjelett for Avalara/TaxJar finnes, men er ikke integrert i storefront-v1. EU OSS, multi-MVA pr. land, tolldeklarasjon og valuta-konvertering på storefront-laget mangler.

## Done looks like
- Tenant kan velge tax-provider (Tripletex / Avalara / TaxJar / manuell)
- Skatt beregnes pr. ordre basert på lever-til, kunde-type (B2C/B2B), produkt-kategori
- EU OSS-rapport: aggregerer salg pr. EU-land for kvartalsvis innrapportering
- Multi-MVA-satser pr. land + produkt-kategori, vedlikeholdes pr. tenant
- Tolldeklarasjon CN22/CN23 genereres automatisk for ordre utenfor EU
- Storefront viser pris i lokal valuta basert på besøkers locale, konvertert via ECB-daglige rater
- Valuta-roundtrip: ordre lagres i base-valuta, presenteres i lokal

## Out of scope
- Full real-time tax-filing (kun rapport-eksport)
- Dynamisk currency hedging

## Steps
1. **Tax-provider-grensesnitt** — Felles interface, eksisterende Tripletex-adapter migreres bak det, Avalara/TaxJar fullføres.
2. **Tax-calc i checkout-pipeline** — Hekt på sekvensiell pipeline etter pris-resolver, før pågående svindel-sjekk.
3. **EU OSS-rapport** — Daglig roll-up pr. land, kvartalsvis CSV-eksport som matcher Skatteetaten/skv.
4. **MVA-sats-vedlikehold** — UI for tenant til å redigere satser pr. land/kategori, validering mot offentlig API der mulig.
5. **CN22/CN23-generator** — PDF + JSON for fraktselskap, hekt på shipping-tjenesten.
6. **Currency-konvertering** — ECB-rate-cache (daglig), helper `convertOre(amount, from, to)`, fronts har default-presentasjons-valuta.
7. **Storefront-pris-presentasjon** — `/api/storefront/v1`-respons inkluderer pris i base + lokal, frontend velger basert på locale.

## Relevant files
- `server/services/tax/`
- `server/services/accounting/`
- `server/services/checkout/`
- `shared/schema/`
- `artifacts/storefront-template/`
