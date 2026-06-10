# Modul C — PIM + DAM fullføres

## What & Why
PIM/DAM MVP-1 (#2439) er levert med master-versjonering, kanal-mapping, AI-tagging og approval-workflow. Gjenstående er variantmatrise (størrelse × farge × materiale med per-variant SKU/EAN), AI-oversettelse på tvers av språk og dypere DAM-rights-håndtering (lisens, utløp). Forutsetning for at G og B kan tilby fullt produkt-sortiment.

## Done looks like
- Bulk-redigerer kan endre SKU, EAN, pris og lager for hele variant-matrisen i ett grep, ikke variant for variant.
- Produkttekst og attributter oversettes automatisk til ønskede språk med AI, med post-edit-godkjenning.
- DAM-bilder kan tagges med lisens-type, utløpsdato og kilde; systemet varsler 30 dager før utløp og blokkerer publisering etter.
- Modul-kortet viser "Levert" for C.

## Out of scope
- Ny PIM-import-pipeline (eksisterende WooCommerce/CSV-import dekker).
- Endring av approval-workflow.

## Steps
1. **Variantmatrise med bulk-redigering** — UI-grid for alle varianter pr. produkt, med inline-redigering av SKU, EAN, pris, lager. Validering for unike SKU/EAN pr. tenant.
2. **AI-oversettelse av produkttekst** — Per-språk-projeksjoner av navn/beskrivelse/attributter generert via OpenAI/Anthropic, lagret som egne rader så manuell post-edit ikke overskrives ved re-generering.
3. **DAM-rights-håndtering** — Nye felter på media-assets (lisens-type, utløp, kilde, fotograf). Scheduler-jobb varsler 30 dager før utløp og blokkerer publisering etter.
4. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `shared/schema/` (produkt + media)
- `server/services/pim/`
- `docs/utvidelser/C-pim-dam.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
