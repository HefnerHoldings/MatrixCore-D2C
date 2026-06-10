# PIM/DAM utvidelse (Kategori C)

## What & Why
PIM/DAM MVP-1 (#2439) leverte master-versjonering, kanal-mapping, AI-tagging, feed-generator og approval-workflow. Det som gjenstår: variantmatrise med bulk-redigering, AI-oversettelse av produkttekst for internasjonal sync, og rights-management for DAM-assets (lisens, utløp).

## Done looks like
- Variantmatrise-editor: admin velger akser (størrelse × farge × materiale), genereres alle SKU/EAN-rader på én gang, kan bulk-redigere pris/lager/bilde.
- AI-oversettelse: ett klikk oversetter produkt-tittel + beskrivelse + tags til EN/DE/SV/DA via GPT-4o, lagres som channel-projection.
- DAM-rights: hver asset har `license_type` (eier/CC/stockphoto/lisensiert), `license_expires_at`, `license_proof_url`. Varsel 30 dager før utløp, automatisk skjult fra publisering ved utløp.
- Variant-bulk-tester sikrer at SKU-konflikter fanges før save.
- Audit-logg på alle bulk-endringer + license-changes.

## Out of scope
- AI-foto-generering for produkt-varianter (egen leveranse under bilde-AI).
- Asset-versjonering (kun siste versjon i MVP).
- Inter-tenant asset-bibliotek (assets er tenant-scoped).

## Steps
1. **Variantmatrise-datamodell** — Utvider `product_variants` med `axis_values` (JSON), legg til `variant_axes`-tabell på produkt.
2. **Matrise-editor-UI** — Ny modal i admin produkt-side: aksevelger, genererer rader, inline-edit på pris/lager/bilde, bulk-paste fra Excel.
3. **SKU/EAN-validering** — Server-side unique-check pr. tenant, viser konflikter i UI før save.
4. **AI-oversettelses-tjeneste** — `server/services/pim/translate.ts` som batch-oversetter felter via GPT-4o, lagrer som `product_channel_projections.locale_data`.
5. **DAM rights-modell** — Utvider `dam_assets` med license-felter, ny tabell `dam_license_history`.
6. **Rights-overvåking** — Scheduler-job som ser etter assets med utløp innen 30 dager, sender varsel til admin, skjuler fra publisering ved utløp.
7. **Admin DAM-rights-side** — Ny fane i DAM: filter på license_type, snart-utløpende, sortering på utløpsdato.
8. **Multi-tenant + audit** — Alle nye tabeller scoped, bulk-actions audit-logget med diff (før/etter).

## Relevant files
- `server/services/pim/`
- `server/services/dam/`
- `shared/schema/pim.ts`
- `shared/schema/dam.ts`
- `client/src/pages/admin/_shell/`
