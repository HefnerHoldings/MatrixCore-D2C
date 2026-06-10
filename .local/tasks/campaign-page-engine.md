# Kampanjeside-motor — Dynamisk LP-generering

## What & Why
Bygg motor som automatisk genererer tre typer kampanjesider fra Creative Intelligence-pipeline: Conversion Landing Pages, Native Advertorials, og Editorial Reviews. Sidene skal være dynamisk generert (ikke hardkodede React-komponenter), servert via dynamisk ruting, og komplett med UTM-tracking, SEO-metadata, og message-match validering mot tilhørende annonser. Må fungere fra både Admin og Partner Portal.

## Done looks like
- 3 sidetyper med egne maler: Conversion LP (kort, CTA-fokusert), Native Advertorial (avismatchende stil à la VGArtikelPage), Editorial Review (dag-for-dag test, score, sammenligning)
- Generering via AI: input er angle + copy + produktprofil + galleri-assets → output er komplett sideinnhold
- Dynamisk ruting: /lp/{slug} server ferdig renderede sider uten kodeendringer
- Admin UI: "Ny kampanjeside" wizard med valg av type, vinkling, og forhåndsvisning
- Message-match scoring: AI evaluerer om LP-innhold matcher annonseteksten (mål: >80%)
- Automatisk UTM-lenke-generering for tilhørende annonser
- A/B-testing mellom LP-varianter for samme kampanje
- Partner Portal: partnere kan se (og evt. bestille) kampanjesider for sine kampanjer
- Konverteringselement-sjekk: verifiser at alle LPer har hero, USP-seksjon, sosial proof, CTA, og mobiloptimalisering

## Out of scope
- Egen WYSIWYG-editor for LPer (bruker AI-generering med forhåndsvisning/godkjenning)
- Hosting av LPer på eksterne domener

## Tasks

1. **Kampanjeside-datamodell** — Ny tabell `campaign_pages` med felt for type (conversion_lp/native_advertorial/editorial_review), innhold (JSON-struktur med seksjoner), tilknyttet kampanje/brief, status (draft/review/published/archived), UTM-slug, SEO-metadata, message-match-score, og A/B-variant-referanse.

2. **Sidemal-system** — Definer 3 sidetyper med seksjonsstrukturer: (a) Conversion LP: hero+USP+testimonials+CTA+urgency, (b) Native Advertorial: magazine-header+byline+ingress+artikkelkropp+faktaboks+subtle-CTA, (c) Editorial Review: testperiode-journal+score-panel+sammenligning+konklusjon+CTA.

3. **AI-genereringsmotor for kampanjesider** — Motor som tar angle, copy, produktprofil, brandbook, og galleribider som input. Genererer komplett sideinnhold i JSON-format per maltype. Bruker Compliance Engine for å verifisere påstander.

4. **Dynamisk rendering og ruting** — React-komponenter som renderer kampanjesider fra JSON-data. Registrer /lp/:slug som dynamisk rute som henter sidedata fra API. Server-side metadata for SEO.

5. **Message-match validering** — AI-modul som sammenligner LP-innhold med tilhørende annonsetekst og scorer budskapsamsvar (0-100). Viser score i admin. Foreslår justeringer ved lav score.

6. **Admin UI — Kampanjeside-wizard** — Multi-step wizard: (1) velg type og kampanje, (2) velg vinkling og tone, (3) forhåndsvisning av generert side, (4) rediger/godkjenn, (5) publiser med automatisk UTM-oppsett. Vises under Markedsføring-seksjonen.

7. **Partner Portal — Kampanjesider** — Partnere ser kampanjesider tilknyttet sine kampanjer med forhåndsvisning og ytelsesdata. Kan be om nye sider via bestillingsflyt.

## Relevant files
- `client/src/pages/landing/VGArtikelPage.tsx`
- `client/src/pages/landing/SolklarPage.tsx`
- `client/src/App.tsx`
- `server/routes/creative-intelligence.ts`
- `server/engines/orchestrator.ts`
- `server/engines/copy-engine.ts`
- `server/engines/angle-engine.ts`
- `server/engines/compliance-engine.ts`
- `shared/schema/intelligence.ts`
- `shared/schema/marketing.ts`
- `server/services/ads-service.ts`
- `client/src/pages/partner/PartnerPortal.tsx`
