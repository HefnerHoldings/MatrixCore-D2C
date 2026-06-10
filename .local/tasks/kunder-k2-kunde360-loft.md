# Kunder K-2: Kunde360-løft (faner, merge, inline kommunikasjon)

## What & Why
Bygger ut Kunde360-drawer med de nye fanene og widgetene som K-1 nå har data til: Helse-tidslinje, Notater & oppgaver, Anbefalinger, inline e-post/SMS, lojalitets-widget, abo-fornyelse-countdown, "siste 5 saker"-widget, merge-knapp for duplikat-kandidater, og consent-tidslinje. Målet er at admin slipper å bytte modul for å gjøre 90 % av jobben fra én kunde.

## Done looks like
- Ny **Helse-fane**: viser `health_score`-tidslinje fra `customer_health_history` (linje-graf), churn-risk-trend, NPS-graf, og AI-forklaring "hvorfor scoren er X" basert på komponent-breakdown.
- Ny **Notater & oppgaver-fane**: fri-tekst-notater med pin/avpin, oppgaveliste med assignee/due-date/status, koblet til `customer_notes` og `customer_tasks` fra K-1. @nevn-syntaks foreslår admin-brukere.
- Ny **Anbefalinger-fane**: produkt-anbefalinger fra eksisterende AI, neste-beste-handling (winback / upsell / sjekk-inn), win-back-forslag når health < terskel.
- **Detaljer-fane utvidet**: lojalitets-balanse + tier-progress ("400 poeng til Gold"), abo-status med fornyelse-countdown, "siste 5 saker fra kundeservice"-widget (joiner `support_threads`).
- **Aktivitet-fane**: inline send e-post/SMS (gjenbruker Resend/Twilio + ferdige maler), logges automatisk i `communication_log`.
- **Sporing-fane**: "Slå sammen duplikat"-knapp ved siden av identity-graph-kandidater. Modal viser felt-for-felt diff og lar admin velge hvilken verdi som vinner. Bruker eksisterende kunde-merge-flow (eller utvider den).
- **Dokumenter & Vilkår-fane**: consent-historikk-tidslinje fra `consent_log`.
- Tag-chip-editor i topp av drawer, lagrer til `customers.tags`.

## Out of scope
- Endringer på hovedsiden (KundeVerkstedet) og segment-bygger — det er K-3.
- B2B-spesifikk variant — det er K-4.
- Customer Journey Map (visuell tidslinje med touchpoints) — K-4 strategisk.

## Steps
1. **Helse-fane** — Ny fane-komponent, line-chart over `customer_health_history`, breakdown-kort, AI-forklaring fra Orb.
2. **Notater & oppgaver-fane** — CRUD mot `/api/admin/customers/:id/notes` og `/tasks`, pin-toggle, @nevn med admin-bruker-autocomplete.
3. **Anbefalinger-fane** — Henter eksisterende produkt-anbefalinger pr kunde + neste-beste-handling-regler basert på health/churn/segment.
4. **Detaljer-fane-widgets** — Lojalitets-widget (balanse + tier-progress), abo-fornyelse-countdown, siste-5-saker-widget.
5. **Inline mail/SMS i Aktivitet** — Compose-skuff med mal-velger, send via eksisterende Resend/Twilio-tjenester, log til `communication_log`.
6. **Merge-flow i Sporing** — Knapp + diff-modal + backend-route som faktisk slår sammen to kunde-rader (flytter ordre, faktura, abo, communication_log; håndterer FK-er; soft-anonymiserer taperen).
7. **Consent-tidslinje** — Read-only liste fra `consent_log` med versjons-diff.
8. **Tag-chip-editor** — Topp-bar i drawer, lagrer til `customers.tags`, autocomplete fra eksisterende tags.

## Relevant files
- `client/src/pages/admin/_shell/Kunde360Drawer.tsx`
- `client/src/pages/admin/_shell/KundeserviceInnboks.tsx`
- `server/routes/` (admin customer routes)
- `server/services/identity-graph.ts`
- `server/services/communication-log.ts`
- `server/services/loyalty-service.ts`
- `server/email.ts`
- `shared/schema/orders.ts`
