# Cross-front-publisering for kampanjer og flows

## What & Why

Produkter kan publiseres på tvers av fronts (Ditt Produkt ↔ Ditt Selskap) via etablert cross-front-mønster, men kampanjer og meldings-flows må kopieres manuelt. Det dobler arbeidet for multi-front-organisasjonen. Vi gjenbruker eksisterende mønster og legger til kopi-handling for kampanjer og flows.

## Done looks like

- Kampanje-detaljsiden har en «Publiser til andre fronts»-handling som lar brukeren velge mål-fronts, kopierer kampanjen med alle landings-blocks og tilhørende flows, og knytter `sourceCampaignId` for sporbarhet.
- Samme handling tilgjengelig fra meldings-flyt-siden for en valgt flow.
- Kopierte objekter får tydelig markering om at de stammer fra en annen front, og endringer på kilden kan valgfritt synces (manuelt trigget).
- Cross-front-publish-dialogen gjenbruker burst-detektering og auto-pause-tuning som finnes for produkter.

## Out of scope

- Automatisk to-veis sync av endringer.
- Cross-front for ad-spend-rapporter (de er allerede front-uavhengige).

## Steps

1. **Backend kopi-tjeneste** — generisk «kopier kampanje til front X»-funksjon som dyp-kopierer kampanje + landing-blocks + tilknyttede flows og setter `source*Id` + ny eier-front.
2. **Backend kopi-tjeneste for flow** — samme mønster, kopierer flow-definisjon og knytter til mål-front.
3. **UI-dialog** — gjenbruk eksisterende cross-front-publish-dialog med ny kontekst (kampanje vs. flow), inkludert burst-deteksjon.
4. **Endepunkter** — POST-endepunkter for begge kopi-handlinger med audit-logging.

## Relevant files

- `server/routes/marketing-admin.ts`
- `server/routes/workflows.ts`
- `shared/schema/marketing.ts`
- `client/src/components/admin/CrossFrontPublishDialog.tsx`
- `client/src/pages/admin/_shell/KampanjeDetalj.tsx`
- `server/services/cross-front-auto-pause-tuning.ts`

## Avhengigheter

Avhenger av meldings-flow-konsolideringen for å peke på riktig flow-side i UI etter kopiering.
