# Pris-formatering opprydding

## What & Why
`orders.order_value` og alle aggregater er lagret som **øre** i DB. Bare Ordre-siden bruker `formatOreAsKr` korrekt — Returbehandling, Kunde360Drawer, GlobalSok, KundeVerkstedet, HjemskjermRouter, MatrixCorePanel, _PulseToppen, RapportBygger, MarkedsPlassen, TrafikkKonvertering og Attribusjon viser fortsatt tall som er 100x for høye via `formatNok`. Dette gir feilrapporter til ledelsen og misvisende dashbord. I tillegg har OrdreDetaljDrawer demo-data med hardkodet `"kr "`-prefiks som leaker hvis fetch feiler. Vi sentraliserer formatering og rydder alle stedene i én sak.

## Done looks like
- Ny `formatCurrency(amountInOre, currency)` i `useAdminApi.ts` (eller egen modul) som bruker `Intl.NumberFormat("nb-NO", { style: "currency", currency })`.
- Alle 11 admin-sider viser korrekte beløp i kroner.
- `formatNok` er enten fjernet eller eksplisitt re-merket som "kun for verdier allerede i kroner" med JSDoc-advarsel.
- ESLint/lint-regel som blokkerer nye `formatNok`-kall i komponenter som leser felter merket som "øre i DB".
- Demo-data med hardkodet `"kr "` i `OrdreDetaljDrawer.tsx` (l. 90–115) er fjernet eller erstattet med ekte feilstatus + retry.
- Multi-valuta: hvis ordren har `currency='SEK'` vises "199,00 kr" som "199,00 kr" (NOK), "199,00 SEK" som "199,00 kr" (svensk format) — bruker Intl, ikke hardkodet prefiks.

## Out of scope
- Endringer i selve DB-skjemaet eller import-pipelines (de er allerede korrekte).
- Multi-valuta-konvertering (vi viser bare i lagret valuta).

## Steps
1. **Sentral helper** — Skriv `formatCurrency(amountInOre: number, currency: string = "NOK"): string` i en delt modul. Inkluder `formatNumberWithCurrency` for displays uten valuta-symbol.
2. **`replit.md`-gotcha-listen** — Gå gjennom hver av de 11 sidene og bytt `formatNok(x)` → `formatCurrency(x, currency)` der feltet er øre. Verifiser ved å sammenligne med Ordre.tsx-bruken.
3. **Currency-felt-flyt** — Sørg for at `currency` følger med i alle relevante API-respons (KPI-aggregater må returnere per-currency-buckets eller `displayCurrency`).
4. **Demo-data fjerning** — Fjern mock-blokken i `OrdreDetaljDrawer.tsx` (linjer 90–115). Erstatt med tom-state + retry hvis fetch feiler.
5. **Lint-regel** — Egendefinert regel (eller eslint-plugin-local) som flagger import av `formatNok` i nye filer; `formatNok` markeres `@deprecated` med JSDoc.
6. **Snapshot-test** — Unit-test som sender 19900 (øre) gjennom `formatCurrency` og verifiserer "199,00 kr" / "199,00 SEK" / "1,99 €".

## Relevant files
- `client/src/hooks/useAdminApi.ts`
- `client/src/pages/admin/_shell/Returbehandling.tsx`
- `client/src/pages/admin/_shell/Kunde360Drawer.tsx`
- `client/src/pages/admin/_shell/GlobalSok.tsx`
- `client/src/pages/admin/_shell/KundeVerkstedet.tsx`
- `client/src/pages/admin/_shell/HjemskjermRouter.tsx`
- `client/src/pages/admin/_shell/MatrixCorePanel.tsx`
- `client/src/pages/admin/_shell/_PulseToppen.tsx`
- `client/src/pages/admin/_shell/RapportBygger.tsx`
- `client/src/pages/admin/_shell/MarkedsPlassen.tsx`
- `client/src/pages/admin/_shell/TrafikkKonvertering.tsx`
- `client/src/pages/admin/_shell/Attribusjon.tsx`
- `client/src/pages/admin/_shell/OrdreDetaljDrawer.tsx`
