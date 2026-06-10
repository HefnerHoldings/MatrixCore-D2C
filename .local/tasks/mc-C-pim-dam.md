# PIM + DAM

## What & Why
Sentralt produkt-master (PIM) + asset-bibliotek (DAM) som sannhetskilde. Forutsetning for at multi-channel-salg (B) og søk (G) skal fungere uten datakaos. Inkluderer variant-matrise, versjonering, AI-tagging, multi-language-felter og approval-workflow.

## Done looks like
- Hvert produkt har én master-rad med versjons-historikk og kan publiseres via approval-flyt
- Variant-matrise (størrelse × farge × ...) støtter unike SKU/EAN/lager pr variant
- DAM lar admin laste opp bilder/video, AI tagger og genererer alt-text + thumbnails automatisk
- Bilder kan tildeles produkter eller spesifikke varianter; smart-cropping bevarer fokus
- Multi-language felter (`name`, `description`) med AI-oversettelse via knapp
- Channel-mapping definerbar pr (kategori → kanal) med required-field-validator
- Public feed-endepunkter for Google Shopping XML og Meta Catalog CSV genereres pr tenant

## Out of scope
- Konkrete kanal-konnektorer (Amazon, eBay, etc.) — kommer i Multi-channel salg
- 3D-modeller (kan utvides senere)
- Klaviyo/custom Liquid-templates (V3)

## Steps
1. **PIM-schema + versjonering** — Opprett `product_versions`, `product_attribute_schemas`, `product_variants`, `product_translations`, `product_channel_overrides`. Migrer eksisterende `products` med `brand_id` og `current_version_id`.
2. **Variant-matrise UI** — Admin-editor for variant-akser (definer akser → auto-generer kombinasjoner → bulk-redigering). Per-variant SKU/EAN/lager/pris.
3. **DAM-grunnlag** — `assets` + `asset_variants` + `product_assets` + `variant_assets` + `asset_collections`. Opplastings-pipeline med Sharp-variant-generering. Object storage for fil-lagring. Asset-bibliotek-UI med søk + filter.
4. **AI-tagging + alt-text + smart-crop** — GPT-4o vision for objekt-tagging og alt-text-generering. Smart-crop ved nedskalering. Bakgrunns-fjernings-knapp via eksisterende skill.
5. **Approval-workflow + i18n + channel-mapping** — State-maskin (draft → review → approved → published) med diff-visning. Multi-language felter + AI-oversettelse. Channel-mapping-fane per produkt med required-field-validator.
6. **Feed-generator + public URL** — Generator for Google Shopping XML + Meta Catalog CSV. Signert public URL pr tenant. "Bygg på nytt"-knapp + cron for periodisk re-build.

## Relevant files
- `docs/utvidelser/C-pim-dam.md`
- `shared/schema/`
- `server/services/`
- `client/src/pages/admin/produkter/`
- `.local/skills/remove-image-background/`
