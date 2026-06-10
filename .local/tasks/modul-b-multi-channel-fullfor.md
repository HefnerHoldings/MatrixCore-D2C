# Modul B — Multi-channel fullføres

## What & Why
Kategori B har Bambuser, POS-PWA, TikTok ads og avvis-varsel levert. Gjenstående er full social commerce (TikTok Shop, Pinterest, Meta Shop), Etsy/Komplett-konnektorer og kiosk-modus. Trengs for "alle vertikaler"-løftet og åpner volum-kanaler.

## Done looks like
- Tenant kan publisere katalog til TikTok Shop, Pinterest og Meta Shop, ikke bare annonser, med live-sync av lager og pris.
- Etsy- og Komplett-konnektorer er aktiverbare under Salgskanaler med samme mønster som Amazon/Google.
- Kiosk-modus tilbyr selvbetjent terminal-flow (produkt-bla, betal-på-terminal, kvittering) bygget på samme POS-PWA-grunnlag.
- Modul-kortet viser "Levert" for B.

## Out of scope
- CommentSold-konkurrent til Bambuser (egen vurdering senere — Bambuser dekker behovet i dag).
- POS-funksjonalitet som ikke er kiosk-relatert (allerede levert i POS-PWA #2456).

## Steps
1. **TikTok Shop / Pinterest / Meta Shop social commerce** — Bygg adaptere som publiserer produkt-master til hver kanal, mottar ordre via webhook, mapper til intern ordre med `source_kind`. Gjenbruk feed-generator fra PIM (kategori C).
2. **Etsy- og Komplett-konnektorer** — Samme mønster som Amazon/Google: produkt-publisering, ordre-pull, lager-sync, avvis-varsel ved listing-feil.
3. **Kiosk-modus** — Ny route i POS-PWA for selvbetjent flyt med større touch-mål, ingen ansatt-login, terminal-betaling og kvittering. Aktiveres pr. front via feature-flag.
4. **Oppdater modul-katalogen** — Status "Levert" + lenker.

## Relevant files
- `server/services/channels/`
- `artifacts/storefront-royal-tan/` (POS-PWA-mønster)
- `docs/utvidelser/B-multi-channel-salg.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
