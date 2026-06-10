# Rabatt R-1: Datamodell + kritiske bug-fix

## What & Why
Fundamentet for hele rabatt-systemet er sprukket: `maxUsesPerCustomer` håndheves aldri, kategori-scope feiler stille i checkout-pipeline, øre-beløp vises rått i feilmeldinger, og refunderte ordre frigjør ikke koder. Dette må ryddes før vi bygger nye features oppå.

## Done looks like
- Kategori-baserte rabattkoder fungerer i kassen (ikke bare i estimat)
- En kunde kan ikke bruke samme engangs-kode flere ganger
- Feilmeldingen "Krever minst kr X" viser rett tall (ikke 9900 når det egentlig er 99)
- Refundert/kansellert ordre dekrementerer telleren slik at koden kan brukes igjen
- Samme kode på to fronter er teknisk umulig
- Admin kan se nøyaktig hvilke ordrer som har brukt hver kode (med refund-status)

## Out of scope
- Nye rabatt-typer (BOGO, trapp, bundle) — egen task
- UI-forbedringer som ikke er knyttet til bug-fix — egen task
- Batch-generering av koder — egen task

## Steps
1. **Ny tabell `discount_code_uses`** — En rad per innløsning med FK til ordre+kunde, status (`active`/`refunded`/`cancelled`), beløp i øre. Backfill fra eksisterende `orders.discount_code` slik at historikk bevares.
2. **Refund-aware telleverk** — Når en ordre kanselleres/refunderes, marker tilhørende rad i `discount_code_uses` og dekrement `usesCount` atomisk. Hekt deg på eksisterende refund/cancel-event i ordre-pipelinen.
3. **Håndhev `maxUsesPerCustomer`** — Tell aktive innløsninger for samme kunde (id, ellers e-post/telefon-fallback for gjest) før både estimat og commit. Returner ny feilkode `BRUKT_MAKS_PER_KUNDE`.
4. **Fiks kategori-scope i pipeline** — Join `product_categories`-mapping inn i checkout-pipeline-validering så `scope=categories` ikke fail-closer når estimat sa OK.
5. **Øre→kr i alle feilmeldinger** — Bruk samme formaterings-helper som resten av admin (`formatCurrency`/`formatOreAsKr`) i `apply`-endepunktet.
6. **Unik index `(code, frontId)`** — Migrasjon som tillater samme kode på ulike fronter, men forbyr duplikat innen samme front. Inkluder NULL-håndtering (global = `__global__`-token i index-uttrykk).
7. **Flytt `discount_codes`-skjema** fra `shared/schema/system.ts` til ny `shared/schema/discounts.ts` for konvensjons-ryddighet. Behold re-export så ingen import-stier brekker.
8. **Tester** — Vitest dekker: refund frigjør kode, maxUsesPerCustomer blokkerer 2. forsøk, kategori-scope godkjenner+blokkerer rett produkt, race-condition mellom to parallelle commits.

## Constraints
- All schema-endring via `bash scripts/db-push-noninteractive.sh` (ikke manuell SQL).
- Behold `incrementDiscountCodeUsesAtomic`-mønsteret — utvid, ikke erstatt.
- Migrasjon må være idempotent (re-run trygt).
- Ingen breaking changes på `/api/discount-codes/apply`-respons-format; nye felter er additive.

## Relevant files
- `shared/schema/system.ts:1227-1262`
- `shared/schema/orders.ts:660-720`
- `server/routes/admin-discount-codes.ts`
- `server/routes/admin-discount-codes.test.ts`
- `server/services/checkout-pipeline.ts:645-696`
- `server/storage/system.ts:1190-1215`
- `server/routes/checkout.ts:89-160`
- `server/routes/orders.ts`
