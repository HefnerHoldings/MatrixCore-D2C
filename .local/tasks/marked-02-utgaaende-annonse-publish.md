# Utgående annonse-publisering til Meta og Google

## What & Why

I dag henter vi inn spend, klikk og visninger fra Meta og Google, men admin har ingen vei UT igjen. Alle «Publiser»-knapper i Annonser og Studio er kosmetiske. Vi lukker asymmetrien ved å bygge en utgående publish-pipeline som tar en godkjent intern kreativ og publiserer den som en faktisk annonse i Meta Ads Manager (først) og Google Ads (deretter), via eksisterende plattform-koblinger.

## Done looks like

- En redaktør kan velge en godkjent kreativ og en eksisterende kampanje, klikke «Publiser til Meta» og se annonse-ID-en og status-strengen som returneres fra Meta i UI.
- Resultatet lagres med ekstern annonse-ID slik at neste read-side-sync (`processAdSync`) matcher spend tilbake til den interne kreativen.
- Feil fra Meta API (manglende tilgang, ugyldig bilde-format, brutt budsjett-grense) vises som forståelig norsk feilmelding i UI og logges strukturert på serveren.
- Samme flyt for Google Ads (kan leveres som steg 2; Meta først).
- Audit-logg viser hvem som publiserte, hvilken kreativ, til hvilken kampanje og når.

## Out of scope

- TikTok / Snapchat / LinkedIn (legges til senere etter samme mønster).
- Auto-publisering uten redaktør-bekreftelse.
- Endring av eksisterende read-side sync.

## Steps

1. **Adapter-mønster for utgående publisering** — bygg en generisk `AdPlatformPublisher`-interface og to konkrete implementasjoner (Meta Marketing API, Google Ads API) med samme metode-signatur.
2. **Publish-endepunkt** — nytt admin-endepunkt som tar kreativ-id + målkampanje + plattform, validerer plattform-kobling, kaller riktig publisher og lagrer ekstern-id på den interne kreativ-varianten.
3. **UI-knapp i Annonser** — synlig «Publiser»-handling per kreativ-rad med plattform-velger; viser inline status og lenke til ekstern Ads-Manager.
4. **Audit + idempotens** — hindre dobbel-publisering av samme kreativ til samme kampanje innen kort vindu, og logg alle forsøk i ny audit-tabell eller eksisterende audit-logger.

## Relevant files

- `server/routes/ads.ts`
- `server/services/ad-platforms/`
- `server/scheduler/marketing-jobs.ts:1-60`
- `shared/schema/marketing.ts`
- `client/src/pages/admin/_shell/Annonser.tsx`
- `client/src/hooks/useAdminApi.ts`
