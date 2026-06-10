# Artikkel → Kampanje automatisering

## What & Why
Når en ny artikkel publiseres av Autopilot eller manuelt, skjer det ingenting på annonsesiden. Admin må manuelt oppdage den nye artikkelen, gå til annonsestudioet, og lage annonser fra bunnen av. En automatisk kobling foreslår annonservinkler og kopitekst basert på artikkelinnholdet, og setter opp et kampanjeutkast klart for gjennomgang — uten at admin trenger å starte fra null.

## Done looks like
- Når en artikkel settes til "published", genererer systemet automatisk i bakgrunnen:
  - 2-3 annonservinkler basert på artikkelens keyword, tittel, excerpt og innhold
  - Kopitekst for Facebook og VG Native (de to mest brukte kanalene)
  - Et "kampanjeutkast" lagres med status "draft" og kobles til artikkelen
- Admin-varsel via notification-systemet: "Ny artikkel publisert — kampanjeutkast er klart for gjennomgang"
- Kampanjeutkastet vises i KampanjerDashboard med "Foreslått"-badge
- Admin kan godkjenne, redigere eller forkaste utkastet
- Ved godkjenning kan admin legge til bilder (manuelt eller via generering) og aktivere kampanjen
- Konfigurasjonsvalg i System-innstillinger: slå av/på automatisk kampanjeforslag, velge standardplattformer

## Out of scope
- Automatisk bildegenerering (admin velger bilde manuelt eller genererer via studio)
- Automatisk publisering til annonseplattformer
- Kampanjeutkast for andre innholdstyper enn artikler

## Tasks
1. **Artikkel-publiserings-hook** — Legg til en post-publish trigger som kalles når en artikkel settes til "published". Hooken sjekker innstillinger og starter bakgrunns-generering av kampanjeutkast.

2. **AI kampanjeforslag-generator** — Ny service som tar artikkeldata (tittel, keyword, excerpt, innhold) og genererer 2-3 annonservinkler + kopitekst for Facebook og VG Native via eksisterende generateAdAngles og generateAdCopy. Lagrer som kampanje med status "draft" koblet til articleId.

3. **Admin-varsel og dashboard-visning** — Send notification ved nytt kampanjeutkast. Vis foreslåtte kampanjer med "Foreslått"-badge i KampanjerDashboard. Legg til godkjenn/rediger/forkast-knapper.

4. **Konfigurasjonsinnstilling** — Legg til innstilling i System → Innstillinger for å aktivere/deaktivere automatiske kampanjeforslag og velge standardplattformer.

## Relevant files
- `server/routes/content-articles.ts`
- `server/anthropic/ad-generation.ts`
- `server/services/ads-creative-service.ts`
- `server/routes/ads.ts`
- `server/notifications.ts`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `shared/schema/marketing.ts`
