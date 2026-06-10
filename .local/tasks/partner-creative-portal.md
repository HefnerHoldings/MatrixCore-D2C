# Partner Creative Portal — Assets og selvbetjening

## What & Why
I dag kan ads-partnere se kampanjedata og ytelsestall, men de har ingen tilgang til de faktiske kreative assets (bilder, videoer, kopitekst) som er generert for kampanjene sine. Alt deles manuelt via e-post eller chat. En partner creative portal gir partnere selvbetjening: nedlasting av godkjente assets, forespørsel om nye varianter, og SEO-data relevant for kampanjene de annonserer for.

## Done looks like
- Ny "Kreativt materiale"-fane i partner-portalen med:
  - Godkjente bilder for kampanjen i alle tilgjengelige formater (1:1, 9:16, 16:9, VG, Google)
  - Nedlastknapp per bilde og "Last ned alle"-knapp (zip)
  - Godkjente videoer med forhåndsvisning og nedlasting
  - Kopitekst per plattform med kopier-knapper
  - UTM-lenker og tracking-piksler ferdig generert for partneren
- Ny "Be om varianter"-funksjon:
  - Partner beskriver hva de trenger ("ny vinkel for sommerkampanje")
  - Forespørselen sendes som admin-varsel
  - Admin godkjenner/avviser og genererer eventuelt nye assets
  - Partneren ser status: "Forespurt → Under arbeid → Klar"
- Asset-godkjenning fra admin-side:
  - Admin velger hvilke assets som skal deles med partner (ikke alt deles automatisk)
  - Toggle per variant: "Synlig for partner"
- SEO-kontekst for partnere:
  - Vis keyword-rangering for artikler som kampanjene annonserer for
  - Vis om artikkelen er indeksert og rangerer organisk

## Out of scope
- Partner-redigering av assets (kun nedlasting og forespørsel)
- Direkte chat mellom partner og admin (bruk forespørsels-systemet)
- Automatisk asset-deling (admin må godkjenne)

## Tasks
1. **Asset-synlighet på varianter** — Legg til `partnerVisible` boolean-felt på ad_creative_variants. Admin-UI i kampanjeoversikten får en toggle for å markere varianter som synlige for partner.

2. **Partner kreativt-API** — Nye partner-endepunkter: hent godkjente assets (bilder, videoer, kopitekst) for sine kampanjer. Filtrer på partnerVisible=true. Inkluder alle eksportformater og tracking-metadata.

3. **Partner kreativt-UI** — Ny fane i PartnerPortal med asset-galleri, forhåndsvisning, kopier-knapper for tekst, og nedlast-knapper per asset og per plattform.

4. **Asset-nedlasting (zip)** — Backend-endpoint som genererer zip med alle godkjente assets for en partner-kampanje, organisert per plattform. Inkluder copy-sheet.txt med kopitekst og UTM-lenker.

5. **Variant-forespørsel** — Partner kan sende forespørsel om nye varianter. Lagres i en forespørsels-kø. Admin får varsel, kan generere assets og godkjenne. Partner ser status-oppdatering.

## Relevant files
- `server/routes/partner.ts`
- `client/src/pages/partner/PartnerPortal.tsx`
- `client/src/components/admin/AdsPartnersSeksjon.tsx`
- `client/src/components/admin/AdsPartnersSeksjon-sections.tsx`
- `shared/schema/marketing.ts`
- `server/services/ads-creative-service.ts`
