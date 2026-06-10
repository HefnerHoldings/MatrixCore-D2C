# Kundeportal for selvbetjent abonnement

## What & Why
Gi sluttkunden en enkel portal hvor hun selv kan administrere abonnementet
sitt: se kommende leveringer, endre leveringsdato, hoppe over en
leveranse, pause, endre adresse og si opp. I dag finnes det kun en intern
partner-/admin-portal i `portal-app/`; denne oppgaven legger på et eget
kunde-rettet portal-segment som snakker med den interne abonnement-motoren
(oppgave #190) og bruker telefonnummer som hovedidentifikator (samme som
checkout).

## Done looks like
- Kunden kan logge inn med telefonnummer + engangskode på SMS (magic-code).
  Ingen passord. Sesjonen varer rimelig lenge (cookie).
- Etter innlogging ser kunden:
  - Aktivt abonnement (plan-navn, neste leveringsdato, antall enheter per
    leveranse, frekvens, gjeldende pris og hvilken lojalitetsrabatt som er
    aktiv).
  - Tidligere ordre-historikk (med parent + fornyelser tydelig markert).
  - Leveringsadresse.
- Kunden kan utføre disse handlingene selv, og resultatet vises umiddelbart:
  - **Endre neste leveringsdato** (innen et tillatt vindu, f.eks. minst
    2 dager fram, maks 90 dager).
  - **Hopp over neste leveranse.**
  - **Pause** abonnementet i et valgt antall uker, eller på ubestemt tid
    med "fortsett når jeg kommer tilbake".
  - **Endre leveringsadresse** (oppdaterer både abonnementet og kundens
    standard-adresse).
  - **Si opp** abonnementet, med valg mellom "avslutt etter neste
    leveranse" og "avslutt umiddelbart". Viser en kort
    oppsigelses-bekreftelse + en valgfri grunn-velger (for analyse).
- Alle handlingene logger til `subscription_events` (fra oppgave #190) med
  `actor='customer'`, slik at admin kan se historikken.
- Kunden får e-post/SMS-bekreftelse når en handling utføres (gjenbruk
  eksisterende mal-system).

## Out of scope
- Bytte av plan eller produkt (kun admin i v1).
- Lagring av betalingskort / endring av betalingsmåte.
- Innlogging via passord eller sosial-pålogging.
- Refusjoner og retur-håndtering (eksisterende flyt fortsetter uendret).

## Steps
1. **Auth-flyt (telefon + engangskode).** Nytt sett ruter under
   `/api/customer-portal/auth/`: `request-code` (sjekker at telefonen
   tilhører en kunde, sender 6-sifret kode via Twilio), `verify-code`
   (validerer, oppretter sesjon). Bruk `express-session` med eget cookie-
   navn for å ikke krasje med admin-/partner-sesjonen. Rate-limit på
   request-code per telefon og per IP.

2. **Customer session middleware.** `requireCustomerSession`-middleware
   som lar bare innlogget kunde se og endre sine egne abonnement. Alle
   subscription-handlinger må sjekke at `subscription.customerId` matcher
   sesjonens `customerId`.

3. **Portal-API.** Nye ruter under `server/routes/customer-portal.ts`:
   - `GET /me` — kunde + aktivt abonnement + neste leveringsdato +
     pris-breakdown.
   - `GET /orders` — paginert ordre-historikk med parent/renewal-tag.
   - `POST /subscription/skip-next`
   - `POST /subscription/pause` (med `until?` eller `indefinite`)
   - `POST /subscription/resume`
   - `POST /subscription/change-next-date` (validér vindu)
   - `POST /subscription/cancel` (`atPeriodEnd|immediate`, valgfri
     `reason`)
   - `POST /me/address` — oppdater leveringsadresse (oppdaterer både
     abonnement og `customers`-rad).
   Alle skriv-ruter validerer med Zod og bruker handlinger fra
   abonnement-motoren (oppgave #190), ikke direkte DB-skriving.

4. **Front-end portal.** Nytt kunde-portal-segment. Hold koden frittstående
   slik at den ikke blander seg med admin og partner-portal:
   - Eget rute-tre under `/min-side/*` i `client/src/App.tsx` (eller en
     dedikert mini-app under `portal-app/` hvis det passer arkitekturen
     bedre — velg én i implementasjonen).
   - Sider: Innlogging (telefon → kode), Oversikt (abonnement +
     leveringer), Ordrehistorikk, Adresse, Avslutt-flyt.
   - Bruk `data-testid` på alle interaktive elementer.
   - Mobilvennlig som førsteprioritet.

5. **Bekreftelses-meldinger.** Etter hver handling: send mal-basert e-post
   (gjenbruk `email-templates`) og valgfritt SMS via Twilio. Maler for:
   "Neste leveranse flyttet", "Hoppet over neste leveranse", "Abonnement
   pauset", "Abonnement gjenstartet", "Abonnement sagt opp".

6. **Lenke fra ordre-bekreftelse.** På takkesiden etter førstegangskjøp og
   i bekreftelses-e-post/SMS: legg til "Logg inn på Min side"-lenke som
   pre-fyller telefonnummeret slik at kunden kun trenger koden.

7. **Audit + admin-synlighet.** Kontroller at alle kunde-utløste
   handlinger dukker opp i admin-detaljsiden for abonnementet (fra
   oppgave #190) med tydelig markering av at de kom fra kunden selv,
   og inkluderer eventuell oppgitt grunn ved oppsigelse.

8. **Sikkerhet.** Maks 5 kode-forespørsler per telefon per time. Maks 5
   verifiserings-forsøk per kode. Koder utløper etter 10 min. Logg alle
   påloggings-forsøk (ip, telefon, suksess/feil) for sporbarhet, men
   uten å lagre selve koden i klartekst etter verifisering.

## Relevant files
- `server/routes/portal.ts`
- `portal-app/src`
- `server/routes/orders.ts`
- `shared/schema/orders.ts:6-90,119-218`
- `server/routes/notifications.ts`
- `server/routes/email-templates.ts`
- `client/src/App.tsx`
- `client/src/pages/bestill.tsx`
