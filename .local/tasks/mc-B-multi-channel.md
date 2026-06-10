# Multi-channel salg

## What & Why
Selg samme katalog på Google Shopping, Meta Shop, Amazon, eBay og fysiske butikker. Tenanter administrerer produkter, lager og priser ett sted; kanalene synkroniseres automatisk. Avhenger av rent PIM/DAM (kategori C).

## Done looks like
- Admin kan koble Google Merchant Center og publisere feed pr tenant
- Meta Commerce-konnektor synker katalog til Instagram/Facebook Shop
- Amazon SP-API-konnektor: produkter ut, ordre inn, lager-sync hver 5. min
- eBay og Etsy konnektorer (gjenbruker Amazon-pattern)
- TikTok Shop og Pinterest synkronisering
- POS-kasseapp som PWA: barcode-scan, Stripe Terminal, kvitterings-printer, skift-håndtering
- Kiosk-modus (full-screen, touch, auto-reset, quick-pay)
- Live shopping: egen widget + Bambuser-bro

## Out of scope
- Komplett Komplett Marketplace-integrasjon (V3)
- Sertifisert hardware-liste for POS (V2)
- Multi-currency-strategy (egen modul)

## Steps
1. **Channel-rammeverk + Google Merchant** — Opprett `channels`, `product_channel_assignments`, `channel_inventory_levels`, `channel_orders`, `channel_sync_jobs`. Felles `ChannelAdapter`-grensesnitt. Google Shopping XML feed-generator + admin-konfigurasjon.
2. **Meta Commerce + Pinterest** — Meta Catalog CSV + Marketing API. Pinterest Catalog API. Sync-cron + ordre-pull.
3. **Amazon SP-API** — Listing-publisering, ordre-pull, lager-sync hver 5. min. Kategori-mapping (norsk → Browse Node). Pilotering med én tenant først.
4. **eBay + Etsy + TikTok Shop** — Gjenbruk Amazon-pattern. eBay Sell API, Etsy v3, TikTok Business Shop API.
5. **POS-kasseapp (PWA)** — `pos_terminals`, `pos_shifts`, `pos_transactions`. PWA med kamera-barcode + Bluetooth-skanner. Stripe Terminal SDK. Kvitterings-printer-integrasjon (Star/Epson/Zebra). Skift-håndtering.
6. **Kiosk-modus + live shopping** — Kiosk-template (full-screen, touch, auto-reset, Vipps QR + Apple/Google Pay). Live shopping: egen widget med video + produkt-pin + kjøp-i-stream. Bambuser-bro for tenanter som vil bruke etablert verktøy.

## Relevant files
- `docs/utvidelser/B-multi-channel-salg.md`
- `shared/schema/`
- `server/services/`
- `server/scheduler/`
- `client/src/pages/admin/salg/`
