# Admin-dokumentasjon — Oversikt

Dette er den sentrale dokumentasjonen for hvordan admin-systemet fungerer.

## Hvorfor denne dokumentasjonen finnes

Tidligere har samme ord (f.eks. "konvertering", "ordre", "omsetning") betydd forskjellige ting i forskjellige deler av admin. Det har skapt forvirring i rapportering og beslutningstaking. Denne dokumentasjonen er sannhetskilden for:

- Hva hvert begrep betyr
- Hvordan tall regnes ut
- Når data registreres og hvor det havner
- Hvilken attribusjonsmodell som brukes hvor

## Innhold

| # | Fil | Hva den dekker |
|---|---|---|
| 01 | [Begreper](./01-begreper.md) | Sentral ordliste — start her |
| 02 | [Datamodell](./02-data-modell.md) | Tabeller, felter, relasjoner |
| 03 | [Livssyklus](./03-livssyklus.md) | Fra annonseklikk til firet konvertering |
| 04 | [Attribusjon](./04-attribusjon.md) | First-touch / last-touch / hybrid |
| 05 | [Rapportering](./05-rapportering.md) | Hva betyr hvert tall i admin |
| 06 | [Status-pipeline](./06-status-pipeline.md) | Ordrestatuser og overganger |
| 07 | [Tracking og events](./07-tracking-og-events.md) | Touchpoints, funnel, conversions |
| 08 | [Forbedringsplan](./08-forbedringsplan.md) | Quick wins + langsiktige endringer |

## Navigasjon (admin-sidebar)

Admin er konsolidert til **6 hovedseksjoner**. Hver seksjon har grupperte underseksjoner:

### 1. Dashboard
Forsiden med KPI-er og snarveier.

### 2. Salg
- Oversikt, Ordreliste, Kunder, UTM & Attribusjon, Svindel

### 3. Innhold
- **Artikler:** Bibliotek, Kalender, SEO, Sider
- **Autopilot:** Pipeline, Søkeord & Planer, Innstillinger & AI-minne, Resultater
- **Vurderinger:** Autopilot Review, Anmeldelser

### 4. Markedsføring
- **Kampanjer:** Oversikt, Kampanjer, Kampanjesider, Nyhetsbrev, AB-Testing, Målgrupper
- **Kreativ:** Kreativt Verksted, Research, Produktprofiler, Brandbook, Galleri, Kreativ DNA, Playbook, Strategibriefs
- **Partnere & Annonser:** Partner Oversikt, Partnere & Kampanjer, Sporingsrapporter, AI Analyse, Forespørsler
- **Ytelse:** Demografi, Ytelsesmatrise, Creative Fatigue, Landingssider, Targeting, AI Rapporter

### 5. Innsikt
- **Trafikk:** Trafikk, Besøkere, Sporing
- **Innhold & SEO:** Innholdsytelse, SEO Rapport, LLM Rapport, AI-synlighet
- **Rapporter:** Rapporter

### 6. System
- **Drift & Innstillinger:** Drift, Innstillinger
- **Brukere & Kommunikasjon:** Portal, Kommunikasjonslogg, E-postmaler
- **Verktøy:** URL Builder, Begreper

### Endringer fra forrige struktur
- Selvstendige toppfaner som tidligere fantes (`Autopilot`, `Kreativ Intelligens`, `Ads-Partners`, `Ytelsesanalyse`, `Anmeldelser`, `Analyse`) er nå undergrupper i de 6 hovedseksjonene.
- **Autopilot Review** og **Anmeldelser** er flyttet inn under Innhold → Vurderinger.
- **Kreativ Intelligens**, **Ads-Partners** og **Ytelsesanalyse** er flettet inn under Markedsføring som egne grupper (Kreativ, Partnere & Annonser, Ytelse).
- **Analyse** er omdøpt til **Innsikt** (inkluderer rapporter, trafikk, AI-synlighet og innholdsytelse).
- **URL Builder** er deduplisert og finnes kun under System → Verktøy. Tidligere lenker (f.eks. fra Markedsføring og Kreativ Intelligens) er fjernet.
- Alle eldre URL-aliaser (`/admin/autopilot`, `/admin/anmeldelser`, `/admin/ytelsesanalyse`, `/admin/analyse`, `/admin/ads-partners`, …) blir omdirigert til riktig ny seksjon og underseksjon, slik at gamle bokmerker fortsatt fungerer.

## Målgruppe

- **Ikke-tekniske admin-brukere:** Les 01, 05, 06.
- **Marketing/CRO:** Les 03, 04, 05, 07.
- **Utviklere:** Les alle, spesielt 02 og 03.

## Versjonering

Dette dokumentet oppdateres parallelt med kodebasen. Hver gang en kategori endres, skal tilhørende fil oppdateres samtidig — gjerne i samme PR/commit.
