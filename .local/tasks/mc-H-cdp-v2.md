# CDP V2 — Reverse ETL + Predictions

## What & Why
Bygger på CDP MVP og legger til Reverse ETL (push-segment til Meta/Google/Klaviyo) og predictive scoring (churn/CLV/neste kjøp/best kanal/best tid). Dette gjør CDP fra en kunde-database til en aktiv driver av automasjon og annonsering.

## Done looks like
- Tenanter kan koble Meta Custom Audiences, Google Customer Match, TikTok Custom Audiences, Klaviyo, Mailchimp, Brevo som destinasjoner
- Segmenter syncer automatisk med konfigurerbar frekvens (real-time, hver time, daglig)
- Hash-PII (SHA-256 av e-post/telefon) før sending til ad-platforms
- Suppression-lister (kunder som har sagt opp) eksluderes automatisk
- Audit + sync-historikk pr (segment, destinasjon)
- Predictive modeller for churn-sannsynlighet, CLV, neste kjøp, best kanal, best send-tidspunkt
- Modell-overvåking (accuracy, drift) i admin
- Personalization-API: `/api/v1/customers/:id/predict?model=churn`

## Out of scope
- ClickHouse-migrasjon (fortsatt på Postgres)
- Probabilistisk identity-merging (kommer som opt-in)
- Custom-modell-trening (kun forhåndsdefinerte)

## Steps
1. **Schema + destinasjons-rammeverk** — Opprett `cdp_destinations`, `cdp_destination_syncs`, `predictions`. Felles `DestinationAdapter`-grensesnitt.
2. **Meta + Google Customer Match** — Adaptere som hasher PII (SHA-256), bygger audience-payload, kaller Marketing API. Sync-trigger + retry.
3. **TikTok + Klaviyo + Mailchimp + Brevo** — Adaptere for resterende destinasjoner. Felles error-håndtering + admin-UI for kobling.
4. **Suppression + audit + admin-UI** — Suppression-lister respektert pr destinasjon. Sync-historikk + manuell trigger. Audit-eksport.
5. **Predictive modeller** — Churn (logistic regression), CLV (gamma-gamma), neste kjøp (sannsynlighet pr produkt), best kanal (multi-armed bandit), best send-tid (per-kunde optimal). Trent på tenant-data via TensorFlow.js eller Python-microservice. Daglig batch-scoring + cache.
6. **Modell-overvåking + personalization-API** — Admin-overvåking av accuracy + drift pr modell. `/api/v1/customers/:id/predict`-endpoint. A/B-testbar best-tid + best-kanal.

## Relevant files
- `docs/utvidelser/H-cdp.md`
- `server/services/cdp/`
- `shared/schema/`
- `client/src/pages/admin/innsikt/`
