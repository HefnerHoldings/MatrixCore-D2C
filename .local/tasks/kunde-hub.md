# Kunde-Hub

## What & Why
Kundedataen i systemet er rik — `OrderDetailDialog` viser hele kundereisen med touchpoints, sider, varighet og attribusjon — men det er per ordre, ikke per kunde. Brukeren mangler en helhetlig kunde-side som samler kundens ordre-historikk, livstidsverdi (LTV), RFM-segment, kommunikasjonshistorikk, og AI-anbefalinger til personlig oppfølging.

Lever en Kunde-Hub-side per kunde som gir alt om én person på ett sted, med direkte handlinger (send tilbud, gjenaktiver, marker som svindel-mistenkt) og AI-genererte anbefalinger.

## Done looks like
- `/admin/salg/kunder/[id]` ruter til en helhetlig Kunde-Hub-side
- Hub-headeren viser: navn, e-post, telefon, RFM-segment, LTV, antall ordre, første og siste kjøpsdato
- Tabs: Profil · Ordre-historikk · Touchpoint-tidslinje · Kommunikasjonslogg · AI-anbefalinger
- Touchpoint-tidslinjen er cross-session — viser alle besøk/ordrer over tid for samme kunde, ikke bare per ordre
- Kommunikasjonslogg viser e-poster sendt til kunden (fra `communication_logs`-tabellen)
- AI-anbefalinger gir konkret handling: "Send personlig rabattkode (har handlet 3 ganger, ikke siden mai)", "Gjenaktiver med produkt X (kjøpte tilsvarende i fjor)", "Marker som høy-risiko (3 chargebacks)"
- Verktøy-sidepanel: Send e-post, eksporter kundedata, slå sammen duplikat-kunder, manuell RFM-justering
- Kunde-listen i CustomersTab ruter til den nye Hub-en når en kunde klikkes
- Fra en Ordre-Hub-side kan brukeren klikke seg til kundens Hub direkte

## Out of scope
- Automatisert e-post-utsendelse (kun manuell trigging fra hub)
- GDPR-sletting / dataeksport-eksport-flyt (egen task hvis nødvendig)
- Endring av RFM-engine eller customer-intelligence beregninger
- Loyalty-program eller poeng-system

## Steps
1. **Kunde-Hub-rute og layout** — Opprett `/admin/salg/kunder/[id]` med header, tabs og verktøy-sidepanel.
2. **Profil-tab** — Vis grunnleggende kundedata: navn, kontaktinfo, adresser, RFM, LTV, segment-tilhørighet.
3. **Ordre-historikk-tab** — Tabell med alle ordre, status, beløp, attribusjon, link til ordre-detalj.
4. **Touchpoint-tidslinje-tab** — Sammenslå touchpoints på tvers av kundens sessions/ordrer, vis kronologisk med ikoner per type (besøk, klikk, kjøp, e-post).
5. **Kommunikasjonslogg-tab** — Vis e-poster sendt til kunden fra `communication_logs`, med status (sent/opened/clicked).
6. **AI-anbefalinger-tab** — Endpoint som tar kundens data og returnerer personaliserte handlinger via Claude/OpenAI; UI som lister anbefalingene med "Utfør"-knapp.
7. **Verktøy-sidepanel** — Send manuell e-post (mal-velger fra epostmaler), eksporter kundedata-CSV, slå sammen duplikat-kunder.
8. **Re-rut Kunde-listen** — `CustomersTab.tsx` ruter til den nye Hub-en når en kunde klikkes.
9. **Cross-link** — Fra Ordre-Hub legg til "Se kunde-profil"-link som ruter hit.

## Relevant files
- `client/src/components/admin/CustomersTab.tsx`
- `client/src/components/admin/OrdersTab.tsx`
- `client/src/components/admin/OrdersTab-detail.tsx`
- `client/src/components/admin/SalgSeksjon.tsx`
- `client/src/pages/admin/index.tsx`
- `server/customer-intelligence.ts`
- `server/rfm-engine.ts`
- `server/routes/communication-log.ts`
- `shared/schema/orders.ts`
- `shared/schema/core.ts`
