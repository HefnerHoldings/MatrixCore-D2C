# Lager, butikk-koblinger, tracking og webhooks

## What & Why
Lager-varsler, butikk-koblings-detaljer, tracking-pixels og webhook-leveranse-historikk er enten stub eller mangler backend. Denne tasken kobler integrasjons-flatene til ekte data og legger på proaktive lager-varsler.

## Done looks like
- Orb-varsel sendes når lager går tomt eller er på vei tom.
- KildeDetalj viser ekte tilkoblings-detaljer for hver butikk-kobling.
- Tracking-pixels og snippets har en backend-tabell og kan administreres.
- Webhook-detaljer viser ekte leveranse-historikk (forsøk, status, payload).
- Admin har en knapp for å starte engangs-backfill av produktlinjer.

## Out of scope
- Ny ekstern PIM/3PL-integrasjon.

## Steps
1. **Lager-varsel via Orb** — Trigger `orbEventBus`-event ved lav/tom lagerbeholdning.
2. **KildeDetalj** — Vis ekte connection-data (sist-sync, status, scope).
3. **Tracking-pixel-backend** — Tabell + CRUD-endepunkter; bind UI mot dem.
4. **Webhook-leveranse-historikk** — Logg leveranser; vis i webhook-detalj.
5. **Backfill-knapp** — Admin-trigger for engangs-backfill av produktlinjer med fremdrift-rapport.

## Relevant files
- `server/services/inventory*`, `server/services/webhooks*`
- `client/src/pages/admin/integrasjoner/`
- `client/src/lib/orbEventBus.ts`

## Dekker forslag
#168, #171, #172, #173, #185
