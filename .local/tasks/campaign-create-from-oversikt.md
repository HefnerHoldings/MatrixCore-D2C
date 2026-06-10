# Legg til kampanjer fra Annonsestudio Oversikt

## What & Why
Annonsestudio Oversikt-visningen er en blindvei — det er ingen måte å opprette kampanjer eller varianter fra den. Brukeren må navigere til en helt annen fane (Kampanjeanalyse) for å opprette kampanjer. Dessuten trenger paste-importeren i CampaignWizard å forstå det nye dokumentformatet der headline og URL med UTM-parametere er separert med blank linje (ikke label:verdi-par).

Vedlagt dokument viser reelt importformat:
```
Start nå: Rask sommerfarge, sterkere hår og negler
https://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=split&utm_content=start

Raskt dyp farge med 20mg betakaroten + vitaminer
https://betakaroten.plus/?utm_source=vg&utm_medium=native&utm_campaign=april&utm_id=lab&utm_content=20mg
```

## Done looks like
- "Ny kampanje"-knapp vises i Annonsestudio Oversikt-headeren og i tom-tilstand
- Klikk åpner et inline-skjema med: kampanjenavn, plattform, og et "Lim inn varianter"-felt
- Paste-importeren forstår formatet: to linjer per variant (overskrift + URL) adskilt med blank linje, og trekker automatisk ut utm_source, utm_medium, utm_campaign, utm_id og utm_content fra URL-en
- Feltene utm_source, utm_medium og utm_campaign auto-fylles fra den pastede URL-en og kan redigeres
- Lagring oppretter kampanjen og alle varianter via eksisterende POST /api/admin/ads/campaigns og POST /api/admin/ads/variants endepunkter
- Etter lagring refreshes kampanjelisten og den nye kampanjen vises med alle varianter
- Hvert kampanjekort i Oversikt har en "Legg til variant"-knapp i den ekspanderte varianttabellen

## Out of scope
- Redigering av eksisterende kampanjenavn/innstillinger etter oppretting
- Budget og dato-felter (kan legges til i CampaignWizard-flyten som finnes fra før)
- Bildeopplasting per variant i dette skjemaet (imageUrl kan legges inn manuelt eller via Studio-flyten)

## Tasks
1. **Ny kampanje-modal i StudioOverview** — Legg til "Ny kampanje"-knapp i headeren til StudioOverview. Ved klikk vises et inline-panel (ikke full modal) med felter for kampanjenavn, plattform og "Lim inn varianter"-tekstboks. Knapp i tom-tilstand peker til samme panel.

2. **URL-basert UTM-parser** — Utvid `parseVariantsFromText` (eller lag en ny funksjon) som forstår formatet "headline på linje 1, URL på linje 2, tom linje mellom varianter". Parseren skal trekke ut utm_source, utm_medium, utm_campaign, utm_id og utm_content fra URL-en, og pre-fylle kampanjefelter fra første variant sin URL.

3. **Lagring til API** — Koble "Lagre kampanje"-knappen til POST /api/admin/ads/campaigns etterfulgt av POST /api/admin/ads/variants for hver parsert variant. Vis spinner under lagring og feilmelding om noe feiler. Refresh kampanjelisten etter vellykket lagring.

4. **"Legg til variant"-knapp per kampanje** — I den ekspanderte varianttabellen per kampanjerad i Oversikt, legg til en knapp som åpner et minimalt inline-skjema for å lime inn én ny variant (headline + URL) og lagre den direkte til eksisterende kampanje.

## Relevant files
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `client/src/components/admin/CampaignAnalysisTab.tsx:151-400`
- `server/routes/ads.ts`
- `shared/schema.ts`
