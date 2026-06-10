# Varsler med dyplinking og handlingsflyt

## What & Why
Varsler i NotificationBell leder i dag bare til generelle oversiktssider (f.eks. bibliotek-listen, svindel-fanen). Brukeren må selv lete opp den spesifikke artikkelen, ordren eller feilen varselet handler om. Dette skal forbedres slik at hvert varsel leder direkte til det relevante innholdet, med tydelige handlingsknapper.

## Done looks like
- Klikk på et artikkel-review-varsel åpner ContentReviewPage for den spesifikke artikkelen
- Klikk på et svindel-flagg-varsel åpner salg-seksjonen med den aktuelle ordren fremhevet/filtrert
- Klikk på et WooCommerce-feil-varsel navigerer til drift-seksjonen med relevant ordre-ID synlig
- Klikk på et pipeline-stopp-varsel åpner autopilot-seksjonen
- Hvert varsel i dropdown-panelet viser en tydelig handlingsknapp (f.eks. «Gjennomgå», «Se ordre», «Se detaljer») i tillegg til meldingsteksten
- Varsler av typen article_review viser kort kontekstinfo (f.eks. kategori) når tilgjengelig i meldingen

## Out of scope
- Gruppering av like varsler (kan gjøres senere)
- Flerbruker-status (vise om noen andre har håndtert varselet)
- Endring av Orb-varsler (kun admin_notifications)
- Nye varseltyper

## Tasks
1. **Oppdater backend notification-opprettelse** — Inkluder entity-ID i `link`-feltet ved opprettelse av varsler. Artikkel-review: legg til articleId som query-param. Svindel-flagg: legg til ordreId. WooCommerce-feil: legg til ordreId. Bruk eksisterende `link`-felt med utvidede query-params (f.eks. `/admin/innhold?sub=bibliotek&articleId=xxx`).

2. **Oppdater handleNavigate i admin index** — Utvid `handleNavigate` til å parse og håndtere entity-spesifikke query-params. For `articleId`: sett `reviewArticleId` og bytt til `content-review`-fanen. For `orderId`: pass filter med ordre-ID til SalgSeksjon.

3. **Oppdater handleNotificationClick i NotificationBell** — Parse utvidede query-params fra link-feltet og send dem videre til `onNavigate` som filter-objekt, ikke bare tab-streng.

4. **Forbedre varsel-UI i NotificationBell** — Legg til en kontekstuell handlingsknapp per varseltype (Gjennomgå/Se ordre/Se detaljer). Bruk `TYPE_CONFIG` til å definere handlingstekst per type. Vis knappen inline i varsel-raden.

## Relevant files
- `client/src/components/admin/NotificationBell.tsx`
- `client/src/pages/admin/index.tsx:366-430,562,677,700-760`
- `server/notifications.ts`
- `server/scheduler/content-jobs.ts:633-642,1017-1026`
- `server/routes/orders.ts:305-345`
- `server/scheduler/index.ts:87-98`
- `server/google-indexing-api.ts:103-165`
- `server/services/intelligence-service.ts:49-58`
