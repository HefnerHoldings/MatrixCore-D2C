# Rydd opp Koblinger-sidemeny

## What & Why
Koblinger-huben har 4 separate menyvalg for betalinger (Stripe, Vipps, Klarna, Webhook-replay) som hører naturlig sammen som faner under én Betalinger-side. I tillegg har vi to menyvalg som høres veldig like ut — "Tjenester" og "Integrasjoner" — som må verifiseres for overlapp.

## Done looks like
- "Stripe", "Vipps", "Klarna" og "Webhook-replay" er faner under én "Betalinger"-side i stedet for 4 sidemeny-valg.
- "Tjenester" og "Integrasjoner" er enten slått sammen til én side (om overlapp), eller hver av dem har fått en tydeligere undertittel som forklarer forskjellen (om de faktisk er ulike).
- Alle gamle ruter fungerer fortsatt (redirect til ny fane-rute).
- Infrastruktur-seksjonen er kortere og mer oversiktlig.

## Out of scope
- Endringer i funksjonaliteten på betalings-sidene — kun navigasjon og innpakning.
- Andre huber.
- Endre noe på "Synk & feil"-seksjonen.

## Steps
1. **Verifiser Tjenester vs Integrasjoner** — sammenlign hva de to sidene gjør. Hvis vesentlig overlapp, slå sammen. Hvis distinkt, dokumenter forskjellen i menyteksten.
2. **Bygg Betalinger-side** — én side med 4 faner (Stripe / Vipps / Klarna / Webhook-replay). Bruk fane-wrapper fra MatrixCore-rydde-oppgaven (avhengighet).
3. **Oppdater nav-config** — fjern de 4 betalings-menyvalgene + evt. duplikat fra steg 1, legg inn nytt "Betalinger"-menyvalg.
4. **Verifiser** — alle eksisterende lenker (inkludert webhook-konfigurasjon i Stripe/Vipps/Klarna-dashboard og dypelenker fra varsler) fungerer fortsatt.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/navBridge.ts`
