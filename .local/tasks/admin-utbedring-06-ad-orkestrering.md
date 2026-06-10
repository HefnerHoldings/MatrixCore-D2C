# Ad-orkestrering: launch, flow-builder, push

## What & Why
Vi har creative-produksjon, attribusjon og ROAS-tracking i admin, men selve kampanje-opprettelsen og budsjett-justeringen i Meta/Google/TikTok må fortsatt gjøres i deres ad managers. Vi mangler også en visuell flow-builder for epost/SMS (Klaviyo-paritet) og support for web/mobil push-varsler. Denne bolken gir admin en samlet marketing-orkestrering: launch og budsjett mot ad-plattformer, dra-og-slipp-flows på alle kanaler, og push som ny kanal.

## Done looks like
- Marked → Kampanjer har "Publiser til Meta/Google/TikTok"-knapp som faktisk oppretter kampanje + ad-set + ad via API
- Budsjett-slider i admin-kampanje skriver tilbake til ad-plattformen i sann tid
- Marked → Flow-builder lar deg dra-og-slippe triggers, vente-blokker, betingelser og send-blokker (epost/SMS/push) på samme lerret
- Ny kanal "Push" finnes i flow-builder med web push (service worker) og mobil push (om PWA-installert)
- Marked → Cross-channel lar deg sende én melding som distribueres på epost+SMS+push samtidig basert på kundens prefererte kanal

## Out of scope
- Bid-strategi-AI (overlat til ad-plattformenes egne algoritmer i første versjon)
- Native mobil-app push (kun web push og PWA-push)
- Tilkobling mot Snapchat/Pinterest/LinkedIn ads (de tre store først)

## Steps
1. **Meta Marketing API-integrasjon** — OAuth, opprett/oppdater/pause kampanje, ad-set og ad. Map vår kampanje-modell til Metas hierarki. Synk status hver 30. minutt.
2. **Google Ads API-integrasjon** — Tilsvarende for Search/Display, med automatisk konvertering av vårt creative-format til Googles assets.
3. **TikTok Ads API-integrasjon** — Tilsvarende, med spesielt fokus på video-creatives fra ad-creative-studio.
4. **Visual flow-builder** — Lerret med dra-og-slipp av blokker (start-trigger, betingelse, vent, send, splitt, slutt), lagring som versjonert JSON, kjørt av eksisterende automation-engine.
5. **Web push og PWA push** — Service worker + push-subscription-flyt på fronten, samtykke-prompt i flow-builder, sending via standard push-API.
6. **Cross-channel send** — Wizard som tar en melding og en målgruppe, og fanner ut til kundens prefererte kanal (push hvis abonnert, ellers epost, ellers SMS).

## Relevant files
- `server/services/automation/suggestions.ts`
- `server/services/campaign-pack-service.ts`
- `server/services/segment-service.ts`
- `server/services/email/dispatcher.ts`
- `server/email.ts`
- `shared/schema/marketing.ts`
- `shared/schema/system.ts`
- `client/src/pages/admin/_routes.ts`
