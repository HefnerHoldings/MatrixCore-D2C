# Lojalitets-poeng: tjen på kjøp, anmeldelser og henvisninger — trekk fra kun på kjøp

## What & Why
LoyaltyLion-data: typisk 15 kroner igjen per krone investert i lojalitets-program for butikker med 300+ ordrer/måned. Halverer ofte behovet for paid acquisition på gjenkjøps-segmentet.

Vi starter enkelt og bygger på eksisterende anmeldelse-, henvisnings- og ordre-systemer. Viktig forretnings-regel fra bruker: **poeng kan kun trekkes fra på engangskjøp, ikke på abonnement-fornyinger.** Dette beskytter abo-omsetningen og kanaliserer poeng-bruk mot mer-salg.

## Done looks like
- Hver kunde har en synlig poeng-saldo på "min side" og i kassen.
- Tjent: 1 poeng per krone brukt på fullført ordre. 50 poeng for godkjent skreven anmeldelse. 200 poeng for godkjent videoanmeldelse. 500 poeng for vellykket henvisning. 100 poeng = 10 kr rabatt (1:10-forhold).
- Brukt: ved kasse på engangskjøp kan kunden velge "Bruk X poeng = Y kr rabatt". Glide-bryter viser hvor mye poeng vs kontant. Maks-trekk konfigurerbart per front (f.eks. maks 50 % av ordreverdien).
- **Sperret:** poeng kan ikke brukes på abonnement-fornying — knappen vises ikke på fornying-grenseflater.
- Admin har poeng-historikk per kunde, kan justere manuelt med begrunnelse, og setter regler i konfig.
- Audit-logg på alle poeng-bevegelser (tjent, brukt, manuelt justert).
- Utløp: poeng utløper etter 24 måneder uten aktivitet (konfigurerbart).

## Out of scope
- VIP-tier-system (kan komme senere).
- Poeng-multipler på spesifikke produkter / kampanjer (kan komme i fase 2).
- Integrasjon mot eksterne lojalitetsplattformer (Smile, LoyaltyLion) — vi bygger eget enkelt.
- Bruk på abonnement-fornying — eksplisitt sperret.

## Steps
1. **Poeng-saldo-modell** — Ny tabell for poeng-transaksjoner (kundeId, type, antall, ordreId/anmeldelseId/henvisningId, timestamp, balanse-etter). Beregnet saldo via sum.
2. **Tjeneregler** — Hooks i ordre-fullføring, anmeldelse-godkjenning, henvisning-konvertering som registrerer poeng-transaksjon.
3. **Kasse-trekk for engangskjøp** — Glide-bryter i kasse-UI, validering at ordren ikke er en abo-fornying, fratrekk på ordrebeløpet.
4. **Sperre på abo-fornying** — Eksplisitt sjekk i abo-fornyings-flyten: poeng-trekk-felt utelates fra UI og avvises hvis det skulle komme via API.
5. **Min side + admin-panel** — Kunde-portal viser saldo + historikk. Admin-drawer per kunde viser samme + manuell justerings-knapp.
6. **Utløp-jobb** — Daglig scheduled job som flagger inaktive kontoer ≥24 måneder, registrerer "utløp"-transaksjon som nuller saldoen.

## Relevant files
- `server/routes/orders.ts`
- `server/routes/reviews.ts`
- `server/routes/customer-portal.ts`
- `server/scheduler/` (utløps-jobb hører hjemme her)
- `artifacts/storefront-template/src/pages/Checkout.tsx`
- `client/src/pages/admin/_shell/` (ny side: Poeng-administrasjon)
- `shared/schema/` (ny tabell for poeng-transaksjoner)
