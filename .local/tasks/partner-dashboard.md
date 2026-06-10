# Samarbeidspartner KPI-dashboard

## What & Why
Når vi kjører kampanjer med samarbeidspartnere (f.eks. VG Native, influencere, byråer), trenger de tilgang til et eget dashboard som viser ytelsen fra deres trafikk. I dag finnes kun delbare kampanjerapporter (én kampanje om gangen via token-lenke) og en intern mobil-portal. Et partnerdashboard gir samarbeidspartnere live, løpende innsikt i sin egen trafikk uten å gi dem tilgang til intern admin.

Systemet har allerede all nødvendig datasporing — UTM-parametere lagres på sessions, ordrer og konverteringer. Det finnes også et portal-autentiseringssystem og en delbar rapport-side. Partnerdashboardet bygger på dette grunnlaget.

## Done looks like
- **Partnerinnlogging** på `/partner` — enkel login med e-post og passord
- **KPI-dashboard** med følgende metrikker filtrert kun på partnerens trafikk (basert på UTM-kilde):
  - Besøkende (unike og totale)
  - Sidevisninger
  - Konverteringer (antall kjøp)
  - Konverteringsrate
  - Inntekt generert (i NOK)
  - Gjennomsnittlig sider per økt
  - Gjennomsnittlig tid på siden
  - Bounce rate
  - Topp landingssider
  - Topp innholdssider (mest besøkte)
  - Daglig trend-graf (besøk + konverteringer over tid)
  - Konverteringstrakt (landing → produkt → bestilling → kjøp)
- **Periodefilter** — 7d, 30d, 90d, egendefinert
- **Kampanjeoversikt** — liste over kampanjer tilknyttet partneren med ytelse per kampanje
- **Responsivt design** — fungerer på mobil og desktop
- **Dark/gold tema** konsistent med Ditt Produkt-merkevaren
- **Admin-panel for partnere** — opprett partnere i admin med navn, e-post, passord, og UTM-kilder de skal se data for

## Out of scope
- Provisjonsberegning og utbetaling
- Partneren kan ikke redigere kampanjer eller innhold
- Sanntidsoppdatering via WebSocket (bruker polling)
- Nedlastbar PDF-rapport fra partnerdashboardet
- API-tilgang for partnere

## Tasks
1. **Partner-tabell og skjema** — Opprett `partners` tabell med id, name, email, passwordHash, utmSources (text array med UTM-kilder partneren har tilgang til), campaignIds (valgfri array med spesifikke kampanje-IDer), isActive, createdAt. Legg til insert/select-typer.

2. **Partner-autentisering** — Opprett egne auth-ruter: `POST /api/partner/login`, `POST /api/partner/logout`, `GET /api/partner/me`. Bruk separate session-nøkler (`partnerId`, `partnerUtmSources`) for å holde partner-sessions adskilt fra admin og portal. Bcrypt-passord med timing-safe sjekk.

3. **Partner analytics API** — Opprett dedikerte endepunkter som filtrerer all data på partnerens UTM-kilder:
   - `GET /api/partner/overview` — KPI-sammendrag (besøkende, sidevisninger, konverteringer, rate, inntekt, sider/økt, tid/side, bounce rate)
   - `GET /api/partner/daily-trends` — daglig tidsserie (besøk + konverteringer)
   - `GET /api/partner/funnel` — konverteringstrakt filtrert på partnerens trafikk
   - `GET /api/partner/top-pages` — mest besøkte sider fra partnerens trafikk
   - `GET /api/partner/campaigns` — kampanjer tilknyttet partneren med ytelsesdata
   Alle endepunkter krever partner-autentisering og filtrerer kun på partnerens UTM-kilder.

4. **Partner-dashboard frontend** — Opprett `/partner` rute med login-side og KPI-dashboard. Bruk Ditt Produkt dark/gold tema. Dashboard viser: KPI-stripe øverst (besøkende, konverteringer, rate, inntekt), trendgraf, trakt-visualisering, topp-sider tabell, kampanjeliste. Periodefilter (7d/30d/90d). Responsivt for mobil.

5. **Partner-administrasjon i admin** — Legg til "Partnere"-underseksjon i Markedsføring-seksjonen. Vis partnerliste med status, opprett/rediger partner med UTM-kilder og kampanjekoblinger. Mulighet for å deaktivere/aktivere partnere.

## Relevant files
- `server/routes/portal.ts` (eksisterende portal-mønster å følge)
- `server/routes/analytics.ts` (analytics queries å gjenbruke)
- `server/routes/ads.ts` (kampanje- og rapport-logikk)
- `client/src/pages/RapportPage.tsx` (eksisterende offentlig rapport-design)
- `shared/schema.ts`
- `server/auth.ts`
- `client/src/pages/admin/index.tsx:84-130`
