# Kreativt Verksted — Kampanje- og Partner-kobling + Eksport

## What & Why
Koble Kreativt Verksted til det eksisterende kampanjesystemet slik at godkjente kreativ-varianter automatisk lagres som ad_creative_variants med UTM-tracking, konverteringssporing og plattformmockups. Partnere skal automatisk se ytelsen til kreativ laget for deres kampanjer i partner-dashboardet. ZIP-eksport av alle godkjente assets.

## Done looks like
- **Lagre til kampanje:** Når en variant godkjennes i steg 5, kan brukeren velge eksisterende kampanje eller opprette ny. Varianten lagres som `ad_creative` + `ad_creative_variant` med automatisk UTM-parametere, tracking-URL og pikselsporingskode — identisk med eksisterende kampanjesystem.
- **Partner-synlighet:** Hvis kampanjen har UTM-kilder som matcher en partner, ser partneren automatisk ytelsesdata for den nye varianten i sitt partner-dashboard (ingen ekstra kode nødvendig — partner-systemet filtrerer allerede på UTM).
- **Eksport-funksjoner:**
  - ZIP-nedlasting med alle godkjente bilder og videoer, organisert i mapper per plattform (meta/, vg/, google/, snapchat/, tiktok/)
  - Tekstfil med all annonsetekst per plattform inkludert i ZIP
  - Kopierbar tekst per plattform med "Kopier for Facebook/VG/Google"-knapper
  - Tracking-URLer inkludert i eksportpakken
- **Kampanjeoversikt-integrasjon:** Kreativ laget i Verkstedet vises i kampanjedetalj-visningen med markering "Laget i Kreativt Verksted" og lenke tilbake til prosjektet
- **Prosjektoversikt:** Liste over alle creative_projects med status, antall assets, og kobling til kampanjer

## Out of scope
- Endringer i partner-dashboardet (fungerer automatisk via UTM-filtrering)
- Endringer i kampanjesystemets grunnlogikk
- Provisjonsberegning for partnere

## Tasks
1. **Lagre-til-kampanje-flyt** — POST `/api/admin/studio/save-to-campaign` som tar prosjektId, valgte varianter, og kampanjeId. Oppretter ad_creative + ad_creative_variant per godkjent variant med alle tekst-felter, bilde/video-URLer, og automatisk genererte UTM-parametere via eksisterende `buildUtmUrl`-funksjon. Kobler creative_asset til variant.

2. **ZIP-eksport** — Installer `archiver`. POST `/api/admin/studio/export-zip` som tar prosjektId og valgte varianter. Pakker alle godkjente assets i mapper per plattform, inkluderer copy.txt med all annonsetekst og tracking-URLer, returnerer ZIP som nedlastbar fil.

3. **Prosjektoversikt-side** — GET `/api/admin/studio/projects` med liste over alle prosjekter (navn, status, antall assets, opprettet). GET `/api/admin/studio/projects/:id` med full detalj inkludert alle assets og koblede kampanjer. Vis i "Kreativt Verksted"-fanen som standard når ingen produksjon pågår.

4. **Kampanjekryss-referanse** — Vis kreativ fra Kreativt Verksted i kampanjedetalj-visningen (AdsManagerTab) med "Kreativt Verksted"-merke og lenke tilbake til prosjektet. Legg til `studioProjectId`-referanse i ad_creative-tabellen.

## Relevant files
- `server/routes/ads.ts`
- `client/src/components/admin/AdsManagerTab.tsx`
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `server/routes/partner.ts`
- `shared/schema.ts:1784-1890`
