# Marketing-engagement-data inn

## What & Why
Vi sender mye epost, SMS og betaler for trafikk, men måler bare delvis hva som faktisk skjer hos mottaker. Resend gir oss leveringsstatus, men ikke åpning og klikk. Twilio logger "sent" uten å hente leveringsbekreftelse (DLR). GSC-rangeringer hentes ikke. GA4-tall vises bare i Google sitt grensesnitt. Meta-pixel kjører klient-side uten server-side dedup. Denne bolken trekker engagement-data inn slik at admin viser ekte open/click-rates per epost-flow, SMS-leveringsbekreftelse per nummer, søkeord/CTR per artikkel, og full attribusjons-loop til ad-plattformer.

## Done looks like
- Marked → Utboks viser per epost: levert, åpnet, klikket, bouncet, klaget — per kampanje og per flow
- Marked → SMS-flows viser per SMS: leveringsbekreftet, mislykket, bouncet — per nummer
- Innhold → SEO-radar viser søkeord, posisjon, klikk, visninger og CTR per artikkel/landingsside fra GSC, oppdatert daglig
- MatrixCore → Rapport-bygger har GA4-data tilgjengelig som dimensjon (sesjoner, kanal, mål)
- Meta-konverteringer dedupes server-side med stabil event-id slik at Meta får match-kvalitet over 8/10
- Ingen daglige innlogginger i Resend, Twilio, GSC, GA4 eller Meta Events Manager er nødvendige

## Out of scope
- Betalt sponsing av epost-mottakere (ikke relevant)
- A/B-testing av epost-emnelinjer i admin (egen senere bolk)
- Endringer i Meta-pixel klient-side (server-side er tillegg, ikke erstatning)

## Steps
1. **Resend events-pull** — Webhook for delivered/opened/clicked/bounced/complained pluss daglig backup-pull via Resend Events API. Lagre i ny `email_events`-tabell knyttet til `email_outbox`.
2. **Twilio DLR-mottak** — StatusCallback-endepunkt som oppdaterer `sms_log` med `delivered_at`, `failed_reason`, `dlr_status`.
3. **GSC search analytics-pull** — Daglig jobb mot Search Console Search Analytics API per dag/side/spørring. Lagre i ny `gsc_metrics`-tabell og koble mot `articles.url`.
4. **GA4 Data API server-side** — Daglig pull av sesjoner, kanal-grupper, mål-konverteringer. Lagre i `ga4_metrics`-tabell tilgjengelig for rapport-bygger.
5. **Meta Conversions API server-side** — For hvert order_completed-event send tilsvarende CAPI-event med samme `event_id` som pixel for dedup.
6. **Eksponer i admin-flatene** — Utvid Utboks, SMS-flows, SEO-radar og Rapport-bygger til å vise og filtrere på de nye datapunktene.

## Relevant files
- `server/email.ts`
- `server/services/email/dispatcher.ts`
- `server/routes/webhooks-resend.ts`
- `server/routes/email-templates.ts`
- `server/services/notifications/driftsko-alerts.ts`
- `server/seo-audit.ts`
- `server/sitemap.ts`
- `shared/schema/marketing.ts`
- `shared/schema/system.ts`
- `client/src/pages/admin/_routes.ts`
