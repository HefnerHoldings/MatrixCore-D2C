# AI-copilot i admin: forslå handlinger med utfør-knapp

## What & Why
Microsoft Copilot, Shopify Sidekick og Klaviyo Octane definerer 2026-standarden: AI-agenter som ikke bare svarer men utfører innenfor definerte rammer. Vinnerne i bransjen er de som hopper fra "assistent som foreslår" til "agent som handler".

MatrixCore-motoren har grunnlaget — den må få lov til å foreslå konkrete handlinger med "Utfør"-knapp. Hver utført handling skal være reversibel og fullt logget.

## Done looks like
- En "Anbefalte handlinger"-widget på admin-startsiden viser 3-5 forslag, hvert med kontekst og konsekvens-forklaring i klar tekst.
- Eksempler på forslag:
  - "5 produkter har under 10 stk på lager. Sett opp restock-varsel?"
  - "3 abonnenter har feilet betaling 2 ganger. Send vinn-tilbake-tilbud (mal X)?"
  - "Annonse-kampanje Y har 0,8 % CTR (under terskel). Pause kampanjen?"
  - "Anmeldelses-køen har 12 ventende. Auto-godkjenn de med 5 stjerner og uten flagg?"
- Hvert forslag har "Utfør", "Endre", "Avvis"-knapper. Utført handling logges i audit med "AI-foreslått, godkjent av X" og kan reverseres innen 24 timer.
- Whitelist over hvilke handlinger AI-en kan foreslå, og hvilke som krever menneskelig godkjenning. Konfigurerbart per rolle.
- Eksplisitte sperrer: AI kan aldri (a) endre priser, (b) sende e-post til mer enn 100 kunder, (c) endre betalings-konfig, (d) kjøre i prod-DB uten godkjenning. Disse begrensningene er hardkodet, ikke konfigurerbare.

## Out of scope
- Generell chat-grensesnitt (kan komme senere — fokus her er handling-forslag).
- Helt autonom modus uten menneskelig godkjenning.
- Trening på kunde-spesifikk data utover det som allerede er i MatrixCore-konteksten.

## Steps
1. **Forslags-motor** — Backend-tjeneste som regelmessig (eller ved trigger-event) kjører gjennom kjente "kandidat"-situasjoner og produserer strukturerte forslag {type, kontekst, foreslått-handling, konsekvens-tekst}.
2. **Whitelist + grenseverdier** — Konfigurasjon over hvilke handlings-typer som er tilgjengelige, terskler, og hvilke roller som kan utføre uten ekstra godkjenning.
3. **Anbefalte handlinger-widget** — Ny widget på admin-startside, viser top 5 etter score, klikkbare med tre-knapps-rad.
4. **Utfør-handler** — Felles eksekusjons-rute som validerer mot whitelist, kaller riktig backend-handling, logger med "AI-foreslått"-flagg, returnerer reverserings-token.
5. **Reversering** — 24-timers vindu for å angre AI-foreslåtte handlinger via audit-logg-grensesnittet.

## Relevant files
- `server/kaptein-context.ts` (MatrixCore-grunnlag)
- `server/routes/kaptein.ts`
- `server/scheduler/`
- `client/src/pages/admin/_shell/_shell.tsx` (dashboard-integrasjon)
- `client/src/pages/admin/_shell/AuditLogg.tsx`
