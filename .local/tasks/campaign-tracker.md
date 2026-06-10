# Kampanjeanalyseverktøy — MatrixCORE

## What & Why

Bygger et komplett kampanjestyring- og analyseverktøy i admin-panelet som lar Ditt Produkt:
- Laste opp annonsemateriell (bilde, overskrift, tekst) per plattform og variant
- Auto-generere korrekte UTM-URLer per plattform (VG Native, Facebook, Google, TikTok)
- Sette kampanjemål (måltype: klikk/konv./CPA + målverdi)
- Hente 1×1 impression-piksel-URL per variant (for VG, Adform, GA, GTM)
- Se live A/B-resultater per kreativ-variant (utm_id × utm_content) med klikk, imp., konv., CPA
- Dele en offentlig live rapport-lenke med byrå/VG via magic link (ingen innlogging)

Dette er basert på eksisterende VG Native Ads-kampanje der utm_id = bildekode og utm_content = tekstkode.

## Done looks like

1. **Kampanjeliste** under `/admin/kampanjer → Kampanjeanalyse`-fanen viser alle kampanjer med status, plattform og live KPI-summary.

2. **Opprett kampanje** åpner en wizard:
   - Steg 1: Navn, plattform (VG / Facebook / Google / TikTok / Egendefinert), periode, budsjett
   - Steg 2: Kampanjemål (Klikk / Konverteringer / Omsetning / CPA) + målverdi
   - Steg 3: Last opp annonsevarianter — for hvert variant: bilde (thumbnail vises), overskrift, tekst, utm_id og utm_content. UTM-URL genereres automatisk basert på plattformmal.

3. **Kampanje-detaljside** viser:
   - Kreativ-galleri: hvert variant som et kort med faktisk bilde (thumbnail), overskrift, UTM-URL (kopiérbar), og impression-piksel-kode (kopiérbar `<img>` tag)
   - A/B-resultattabell: kolonnene utm_id (kreativ) × utm_content (tekst) → impressions / klikk / CTR / ordrer / omsetning / CPA. Vinnende variant fremhevet.
   - Fremdriftsbar mot kampanjemålet (f.eks. "38/50 konverteringer")
   - "Generer delelenke"-knapp → viser en URL på formen `betakaroten.plus/rapport/TOKEN`

4. **Impression-piksel** — for hvert variant finnes `GET /api/pixel/:variantId.gif`. Returnerer 1×1 transparent GIF. Logger til `impression_events`-tabell. Kan legges i VGs "Impression tracking pixel"-felt, Adform, Google Tag Manager.

5. **Offentlig delbar rapport** på `/rapport/:TOKEN` (ingen innlogging):
   - Kampanjenavn, periode, plattform, status
   - Samlede KPIer: totale impressions, klikk, konv., omsetning, CTR, CPA
   - Variant-breakdown-tabell (utm_id × utm_content)
   - Enkel tidsgraf: klikk per dag siste 30 dager
   - Ingen interne priser, ingen admin-data — kun kampanjeresultater
   - Oppdateres hvert 5. minutt (server-side caching)

6. **Plattform-UTM-maler** genererer riktig URL automatisk:
   - VG Native: `utm_source=vg&utm_medium=native&utm_id=[kreativ]&utm_content=[tekst]`
   - Facebook: `utm_source=facebook&utm_medium=paid_social&utm_id=[ad_set]&utm_content=[creative]`
   - Google: `utm_source=google&utm_medium=cpc&utm_id=[creative_id]&utm_content=[keyword]`
   - TikTok: `utm_source=tiktok&utm_medium=paid_social`
   - Custom: fri redigering

## Out of scope

- Direkte API-integrasjon med VG/Adform for automatisk import av eksponering/klikk (dette er manuell registrering)
- Fakturaoppfølging og fakturering av kampanjer
- Video-annonsevarianter (kun statiske bilder i denne omgangen)
- E-post-varsler ved kampanjemål nådd

## Tasks

1. **Schema og datamigrasjon** — Legg til manglende felt i `adCampaigns` (`platform`, `utmSource`, `utmMedium`, `shareToken`, `goalType`, `goalValue`). Legg til `utmId`, `utmSource`, `utmMedium` på `adCreativeVariants`. Legg til `utmId` i `sessions`-tabellen. Opprett ny `impressionEvents`-tabell for rådata fra piksel-logger. Kjør `npm run db:push` for å synkronisere.

2. **Impression-piksel og UTM-fangst på server** — Ny offentlig rute `GET /api/pixel/:variantId.gif` som returnerer 1×1 transparent GIF og logger `impressionEvents`-rad. Oppdater `server/routes/tracking.ts` til å fange `utm_id` fra URL og lagre til sessions og orders.

3. **Kampanje-API: plattformmal og deling** — Oppdater `server/routes/ads.ts`: legg til plattformmal-logikk i UTM-generator (VG/Facebook/Google/TikTok/Custom). Legg til `POST /api/admin/ads/campaigns/:id/generate-share-token` som setter `shareToken`. Legg til `GET /api/rapport/:token` som offentlig analytics-endepunkt (ingen auth) og returnerer aggregert kampanjedata + variant-breakdown basert på sessions/orders koblet via utm_content og utm_id.

4. **Admin UI — Kampanjeanalyse-fane** — Ny komponent `CampaignAnalysisTab.tsx` registrert i `KampanjerTab` som egen sub-seksjon. Inneholder: kampanjeliste med status/plattform/KPIer, Opprett-knapp, kampanje-detaljside. Bruk eksisterende admin-stiler (stone-palette, flat KPI-cards, ingen rounded-xl/shadows).

5. **Kampanje-detaljside og kreativ-galleri** — Bygger kampanje-detaljvisning med kreativt galleri (bildevisning + tekst + UTM + kopierbar piksel-tag per variant), A/B-resultattabell (utm_id × utm_content), fremdriftsbar mot mål, delelenke-generator. All UI innenfor `CampaignAnalysisTab.tsx`.

6. **Offentlig rapport-side** — Ny rute `/rapport/:token` registrert i `App.tsx` med ny komponent `RapportPage.tsx`. Viser kampanjeresultater uten innlogging: KPI-panel, variant-breakdown, enkel tidsgraf. Bruker offentlig `/api/rapport/:token`-endepunktet.

## Relevant files

- `shared/schema.ts:1773-1869`
- `server/routes/ads.ts`
- `server/routes/tracking.ts`
- `client/src/components/admin/KampanjerTab.tsx`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/AdsManagerTab.tsx`
- `client/src/App.tsx`
- `client/src/hooks/useUtmCapture.ts`
