# Avbrand admin og bytt FakturaAbo-mock med ekte plattform-billing

## What & Why
Admin og delte server-komponenter har fortsatt Ditt Produkt-spesifikk hardkoding (e-post/SMS-maler, scheduler-avsendere, seed-skript) som blokkerer reell multi-front-bruk: en ny front som Ditt Selskap får automatisk Ditt Produkt-tekster i transaksjonelle meldinger. I tillegg er hele MatrixCORE-abonnement-fakturaen (`FakturaAbo` + `FakturaDetaljDrawer` + `FakturaPdfMal`) en mock som hardkoder beløp, perioder og betalingsstatus — det finnes ingen ekte plattform-billing-infrastruktur (SaaS-fakturering av tenant-bruk). Denne tasken rydder begge: gjør delte komponenter front/tenant-aware og bygger ekte plattform-billing slik at admin-fakturaene reflekterer faktisk forbruk.

## Done looks like
- E-post- og SMS-maler henter avsender-navn og lenker fra fronts/companyProfile i stedet for å hardkode "Ditt Produkt" / "royaltan.no". Render-laget setter inn riktig front-brand basert på ordre/kundes front.
- Scheduler-jobber (`connector-weekly-report`, `report-definitions-runner`, `subscription-price-change-notice`, `survey-offer-reminder-dispatcher`) leser avsender og signatur fra front/company-profile.
- En ny tabell `platform_invoices` (+ `platform_invoice_lines`, `platform_usage_periods`) lagrer ekte plattform-fakturaer per tenant med periode, basis-plan, AI-overforbruk, MVA, KID, status, forfall.
- En månedlig scheduler-jobb (`platformBillingMonthly`) genererer ny faktura ved månedsslutt: aggregerer `aiTokenLedger` + connector-events + storage-bruk fra forrige måned, regner ut total i øre, oppretter rad og varsler `invoice_recipients`.
- `FakturaAbo`-skjermen henter fakturaer fra `/api/admin/platform/invoices` i stedet for `fakturaer`-array. Drawer + PDF-mockup leser ekte beløp, linjer (basis-plan + AI-overforbruk-linje når relevant), periode og status.
- `MockDataDisclaimer` fjernes fra FakturaAbo når ekte data er på plass.
- Test-suiten (`bash scripts/run-tests.sh`) er grønn, typecheck ren, og en ny front (f.eks. test-front "demo") får e-post med "demo"-merkenavn i tester.

## Out of scope
- Ekte PSP-trekk av plattform-fakturaer (Stripe-charge for MatrixCORE-abonnement) — kun generering og varsling i denne tasken; betaling kan markeres manuelt eller wires senere.
- Reskontro-integrasjon med eksisterende `accounting`-tabeller (plattform-billing kjører som egen domene, ikke butikk-faktura).
- Rebranding av `seedRoyalTanCampaign.ts` (engangs-seed for én spesifikk kampanje — beholdes som-er).
- Utenlandsk MVA / EU-OSS for plattform-faktura.

## Steps
1. **Front-aware e-post/SMS-maler** — Erstatt hardkodet "Ditt Produkt" og `royaltan.no`-URL-er i mal-default-filene med token-erstatning (`{{brandName}}`, `{{brandUrl}}`). Render-laget slår opp front fra ordre/kunde og injiserer verdiene fra `fronts.name` + `fronts.domain` (eller knyttet `company_profiles`). Default-fallback hvis front mangler.
2. **Scheduler avsender fra front** — Bytt hardkodet `"Ditt Produkt <noreply@betakaroten.plus>"` og signaturer i scheduler-jobbene med oppslag mot front/company-profile. Scheduler-jobber som kjører per-front bruker frontens egne verdier; jobber som kjører globalt bruker plattform-default fra system-settings.
3. **Plattform-billing-skjema** — Ny Drizzle-schema-fil `shared/schema/platform-billing.ts` med `platform_invoices`, `platform_invoice_lines`, `platform_usage_periods`. Eksporter via `shared/schema.ts`. Kjør `npm run db:push -- --force`.
4. **Usage-aggregator** — Ny service `server/services/platform-billing.ts` som aggregerer forrige måneds AI-tokens, connector-events og storage per tenant, beregner overforbruk over plan-tak, returnerer struktur klar for faktura-generering.
5. **Månedlig faktura-jobb** — Ny scheduler-jobb `platform-billing-monthly.ts` som første dag i måneden: kaller usage-aggregator, oppretter `platform_invoices`-rad + linjer (basis-plan + overforbruk), genererer KID, varsler `invoice_recipients`. Idempotent (samme periode+tenant ⇒ samme faktura).
6. **API-endpoints** — `/api/admin/platform/invoices` (liste + detalj med linjer + hendelser), `/api/admin/platform/invoices/:id/mark-paid`, `/api/admin/platform/invoices/:id/pdf` (server-side PDF basert på samme mal som mockupen). Krever superadmin.
7. **Bytt FakturaAbo til ekte data** — `FakturaAbo.tsx` henter via ny `usePlatformInvoices()`-hook, fjerner `fakturaer`-array-import. `FakturaDetaljDrawer.tsx` får faktura via prop/route-param, dropper `fakturaerByNr`-konstant. `FakturaPdfMal.tsx` leser linjer fra API i stedet for `fakturaLinjerFor()`. Behold `useFakturaParts()` for avsender/mottaker. Fjern `MockDataDisclaimer`.
8. **Test + smoke** — Vitest-dekning på usage-aggregator (overforbruk, ingen forbruk, multi-tenant), månedlig jobb (idempotens), API-endpoints (auth, shape). E2E: opprett dummy-tenant med kjent forbruk, kjør jobben, verifiser at faktura dukker opp i FakturaAbo med riktig sum. Verifiser at e-post sendt til ordre på en ny test-front bruker test-frontens brand-navn, ikke "Ditt Produkt".

## Relevant files
- `server/email-templates-defaults.ts`
- `server/sms-templates-defaults.ts`
- `server/email.ts`
- `server/sms.ts`
- `server/scheduler/connector-weekly-report.ts:340`
- `server/scheduler/report-definitions-runner.ts:52`
- `server/scheduler/subscription-price-change-notice.ts:140`
- `server/scheduler/survey-offer-reminder-dispatcher.ts:109`
- `shared/schema/fronts.ts:684-711`
- `shared/schema.ts`
- `client/src/pages/admin/_shell/FakturaAbo.tsx`
- `client/src/pages/admin/_shell/FakturaDetaljDrawer.tsx`
- `client/src/pages/admin/_shell/FakturaPdfMal.tsx`
- `client/src/hooks/useAdminApi.ts:7311`
- `server/routes/fronts.ts:743`
- `server/services/ai-prompts-store.ts`
- `server/scheduler`
