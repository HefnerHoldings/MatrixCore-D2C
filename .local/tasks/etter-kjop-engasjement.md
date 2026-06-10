# Etter-kjøp-engasjement: bekreftelses-e-post, anmeldelses-incentiv og win-back

## What & Why
Tre relaterte e-post-flows som bygger videre på samme infrastruktur (eksisterende e-post-flow-bygger):

1. **Bekreftelses-e-post med upsell + henvisning** — i dag bare "takk for kjøpet". Bør også gi henvisnings-tilbud ("inviter en venn, få 100 kr rabatt") og pent valgte tillegsprodukter.
2. **Anmeldelses-incentiv etter 4 uker** — automatisk e-post med konkret beløp: **100 kr i kreditt for skreven anmeldelse, 500 kr for videoanmeldelse**.
3. **Win-back-flow for kanselerte abonnenter** — tre kontakt-punkter over 60 dager: påminnelse om verdi, sosial proof / nytt produkt, til slutt et tilbud.

Recurly: pause-funksjonen alene har generert 200 millioner USD i re-aktivert omsetning hos kunder som bruker dette kombinert med win-back. Henvisnings-e-post gir typisk 5-15 % nye ordrer.

## Done looks like
- Hver fullført ordre trigger automatisk en bekreftelses-e-post med (a) ordre-detaljer, (b) henvisnings-knapp med personlig kode, (c) 1-2 anbefalte tilleggsprodukter.
- Fire uker etter levering trigges en anmeldelses-e-post med to klare valg: "Skriv anmeldelse — 100 kr kreditt" eller "Spill inn videoanmeldelse — 500 kr kreditt". Innsendt + godkjent anmeldelse → automatisk kreditt registrert på kundens konto.
- Når abonnement går til `cancelled`, starter en 3-stegs win-back-flow: dag 7 (påminnelse), dag 21 (ny vinkling/produkt), dag 45 (rabatt-tilbud, dynamisk basert på kundens livstidsverdi).
- Alle tre er konfigurerbare i admin-flow-byggeren — ikke hardkodet.
- Kreditt-utbetaling for anmeldelser registreres som intern transaksjon, brukes ved neste kjøp (ikke abo-fornying).

## Out of scope
- Generelt lojalitets-poeng-system (egen task — kreditt-utbetalinger her bygger eventuelt på samme konto når den er klar, men kan starte som flat rabatt-kode).
- Selve anmeldelses-modereringen (eksisterer allerede).
- Swap/skip-funksjoner (egen task).

## Steps
1. **Henvisnings-modul** — Ny modell for henvisnings-koder per kunde, "inviter en venn"-side, sporing når invitert kunde gjennomfører første kjøp, automatisk kreditt til begge.
2. **Bekreftelses-e-post oppdatert** — Eksisterende takk-e-post utvides med henvisnings-CTA + 1-2 anbefalte produkter (samme anbefalings-motor som same-order-add i quick-wins-pakken).
3. **Anmeldelses-incentiv-flow** — Ny e-post-flow trigget 4 uker etter ordre-levering. To CTAer: skreven (100 kr) eller video (500 kr). Innsendt + AI-modert + godkjent → kreditt registrert.
4. **Win-back-flow** — Ny flow trigget på `subscription_cancelled`-event. Tre steg med dynamisk innhold basert på kundens segment (lengde, kategori, livstidsverdi).
5. **Kreditt-konto** — Enkel intern saldo per kunde, kan kun trekkes på kjøp (ikke abonnement-fornying), vises på "min side" og i kassen.

## Relevant files
- `server/routes/email-templates.ts`
- `server/routes/orders.ts`
- `server/routes/customer-portal.ts`
- `server/routes/reviews.ts`
- `client/src/pages/admin/_shell/EpostFlowBygger.tsx`
- `client/src/pages/admin/_shell/EpostFlows.tsx`
- `shared/schema/` (vurder ny tabell for henvisninger og kreditt-saldo)
