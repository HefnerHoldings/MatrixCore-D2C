# Salgskanaler — Amazon + TikTok Shop + Etsy (B)

## What & Why
Modul B har Bambuser, TikTok Marketing API (annonser), Google/Meta-feeder. Det som gjenstår er ekte salgs-konnektorer for Amazon (Nordics), TikTok Shop (commerce, ikke bare annonser), og Etsy.

## Done looks like
- Tenant kan koble Amazon Seller Central, TikTok Shop og Etsy som kanaler pr. brand
- Produkt-master pushes til hver kanal i deres format (mapping fra C3)
- Ordre fra kanalene mottas via kanal-webhook → blir ekte ordre i MatrixCORE med `source_platform`-merking
- Lager synkroniseres begge veier (vi er master, dytter til kanaler ved endring; tar imot reservasjoner ved salg)
- Avvis-varsler ved produkt-rejection fra kanal (allerede levert mønster #2455)
- Per-kanal-rapport: salg, retur, gebyrer, payouts

## Out of scope
- Sponset annonse-budgivning på kanal (vi har det for TikTok via ads-modul)
- Auto-svar på kunde-meldinger fra kanaler (kommer via helpdesk-DM-adapter-utvidelse)

## Steps
1. **Amazon SP-API-adapter** — OAuth + LWA-autentisering, produkt-listing, ordre-mottak, lager-sync. Norden-marketplaces (SE først).
2. **TikTok Shop API-adapter** — Open Platform OAuth, product upload, order webhook, fulfillment-status.
3. **Etsy v3 API-adapter** — OAuth, listing-create, receipt-webhook, transaction-sync.
4. **Kanal-fellesnevner** — Refaktor eksisterende `channels`-modul til felles interface (push_product, sync_inventory, receive_order, handle_rejection).
5. **Admin-kanal-tilkobling-UI** — Wizard pr. kanal, OAuth-knapp, status-side med leveranse-historikk.
6. **Per-kanal-rapport** — Salgs/retur/gebyr-dashboard i Analytics-modulen.
7. **Sync-test-suite** — Mock-server-tester for hver adapter.

## Relevant files
- `server/services/channels/`
- `shared/schema/`
- `docs/utvidelser/B-multi-channel.md`
