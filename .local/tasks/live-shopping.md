# Live-shopping med ett-klikks-kjøp

## What & Why
Bygg en lett MVP for live-shopping på storefront: en planlagt eller pågående video-stream med produkt-overlegg som kunden kan kjøpe med ett klikk. Vi har ikke video-infrastruktur i dag (kun audio via Orb og server-side video-rendering), så MVP-en bruker tredjeparts HLS/Mux-style URL (eller embed-pek til YouTube Live / Vimeo) og fokuserer på shopping-laget oppå streamen. Sjekkout-pipelinen støtter allerede `one-click`-checkout-type per front; vi kobler "Kjøp nå"-overleggsknappen mot eksisterende `submitCheckout` med en Vipps/Apple Pay-første flyt.

## Done looks like
- Ikke-teknisk admin kan på en ny **"Live-shopping"**-side opprette en sending: tittel, planlagt start/slutt, video-URL (HLS eller embed), liste over uthevede produkter med tidsstempler, og rabatt-kode aktiv kun under streamen.
- Storefront viser en `/live/:slug`-side med video-spiller, chat-felt (kun visning av admin-pinnede meldinger i MVP), og produkt-overlegg som auto-bytter basert på timeline-cues admin har satt.
- "Kjøp nå"-knapp på overlegget åpner en kompakt one-click-checkout: kunden velger Vipps eller Apple Pay, bekrefter, og ser kvittering som overlay uten å forlate streamen.
- Lager dekrementeres atomisk; rabatt-koden valideres via eksisterende discount-code-flyt.
- Etter sending genereres en oppsummering: visninger, top-produkter, omsetning, samtidige seere (om støttet av kilden).
- Funksjonen er gated bak feature-toggle `live_shopping` (default off) og setup-key for at front har minst én Vipps- eller Apple Pay-PSP konfigurert.

## Out of scope
- Egen WebRTC-stream-server eller multi-host-studio.
- Sanntids-chat med moderering (vi viser kun admin-pinnede meldinger).
- Replay-system med klikkbare produkter i replay (kun enkel video-URL etter sending).
- Mobil-app push-varsler om sending-start.

## Steps
1. **Schema:** `live_shows` (frontId, slug, title, startsAt, endsAt, videoUrl, embedKind, status), `live_show_products` (showId, productId, cueAtSeconds, discountCode), `live_show_events` (showId, kind, payload, ts).
2. **Admin-side** under Marked-hubben: opprett/rediger sending, drag-til-tidspunkt på produktene, forhåndsvisning av storefront-side, "Pin melding"-knapp.
3. **Storefront-side** `/live/:slug`: ResponsiveVideoPlayer som støtter HLS via `hls.js` og embed-iframe (YouTube/Vimeo) som fallback; produkt-overleggspanel som viser "nå-aktivt" produkt basert på player.currentTime.
4. **One-click-overlay**: kompakt modal som hopper over adresse-skjema for kjente kunder, krever bare Vipps/Apple Pay-bekreftelse; for nye kunder krever minimums-felter (e-post, telefon).
5. **Server-endepunkt** `/api/storefront/v1/live/:slug` som returnerer publik show-konfig + produkt-snippets, og `POST /live/:slug/event` for visnings-sporing (fra fronten, beacon).
6. **Sending-oppsummering** beregnes fra `live_show_events` + ordre-tabell og vises på admin-siden etter `endsAt`.
7. **Feature-toggle og setup-checks** registrert i katalogene.
8. **Tester:** show-CRUD-authz (front-isolasjon), one-click-checkout end-to-end mock, lager-dekrementering ved samtidige kjøp, oppsummering-aggregering, gating uten Vipps/Apple Pay-konfig.

## Relevant files
- `server/services/checkout-pipeline.ts`
- `server/routes/storefront-v1.ts`
- `server/routes/payments.ts`
- `server/services/payments/registry.ts`
- `shared/schema/admin-modules.ts`
- `shared/schema/fronts.ts`
- `shared/feature-catalogs/admin-pages.ts`
- `shared/feature-catalogs/admin-modules.ts`
- `artifacts/storefront-template/src/pages/Checkout.tsx`
- `artifacts/storefront-template/src/lib/sdk.ts`
- `client/src/pages/admin/_routes.ts`
