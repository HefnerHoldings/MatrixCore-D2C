# Full sporbar e-post- og meldingslogg

## What & Why
Systemet sender 8 e-posttyper (Resend) og 1 SMS (Twilio) uten noen form for logging til database. Alt logges kun til console, som forsvinner ved restart. Vi trenger en komplett, sporbar logg med kopi av hver melding — hvem, når, hva, og om det lyktes.

## Done looks like
- Ny `communication_log` tabell i databasen som fanger alle utgående meldinger (e-post og SMS)
- Hver loggoppføring inneholder: mottaker, avsender, emne, full HTML-kopi av innholdet, type/kategori, status (sendt/feilet), feilmelding ved feil, tidspunkt, og referanse til relatert entitet (ordre-ID, artikkel-ID osv.)
- Sentralisert wrapper rundt Resend-klienten som logger automatisk — alle 8 e-postfunksjoner bruker denne uten at kallstedene trenger endring
- SMS via Twilio logges med samme mønster
- Admin-side i admin-panelet: tabell med søk/filter over alle sendte meldinger, med mulighet til å åpne og se fullstendig kopi av innholdet
- KPI-kort øverst: totalt sendt, feilrate, sendt siste 24t, sendt siste 7d
- Filter på: type (ordrebekreftelse, svindelvarsel, forlatt kurv, etc.), status (sendt/feilet), dato, mottaker-søk
- API-endepunkt for å hente logg med paginering og filtrering

## Out of scope
- Resend webhook-mottak for leveringsstatus (open/click/bounce) — fremtidig arbeid
- Nyhetsbrev-utsendelse (eksisterer ikke ennå, subscriber-export kun)
- E-post-maler i React (mockups finnes allerede i sandbox)

## Tasks
1. **Database-skjema** — Opprett `communication_log` tabell med kolonner: id, channel (email/sms), type (fraud_alert, order_pending, abandoned_cart, review_request, article_review, content_plan, portal_alert, ad_sync_error, abandoned_cart_sms), recipientAddress, recipientName, senderAddress, subject, htmlContent, textContent, status (sent/failed), errorMessage, relatedEntityType, relatedEntityId, metadata (jsonb), createdAt. Kjør migrering.

2. **Logging-wrapper i email.ts** — Lag en intern `logAndSend()` funksjon som wrapper `client.emails.send()`, automatisk logger til `communication_log` før og etter sending (status sent/failed). Oppdater alle 8 eksisterende send-funksjoner til å bruke wrapperen. Tilsvarende for SMS i sms.ts.

3. **API-endepunkter** — `GET /api/admin/communication-log` med paginering, filtrering (channel, type, status, dateFrom/dateTo, search på mottaker/emne), og `GET /api/admin/communication-log/:id` for enkeltoppslag med full HTML-kopi.

4. **Admin UI — Kommunikasjonslogg-side** — Ny side under admin med KPI-kort (totalt sendt, feilrate, siste 24t, siste 7d), filtrert tabell med alle meldinger, og modal/drawer for å vise full kopi av en melding (rendered HTML preview). Følg admin-designregler (stone-palette, flat, ingen rounded-xl/shadows).

5. **Navigasjon** — Legg til «Kommunikasjonslogg» i admin-navigasjonen under passende kategori, med riktig routing.

## Relevant files
- `server/email.ts`
- `server/sms.ts`
- `server/order-background-processor.ts`
- `server/abandoned-cart-scheduler.ts`
- `server/scheduler/ecommerce-jobs.ts`
- `server/scheduler/marketing-jobs.ts`
- `server/routes/content-review.ts`
- `server/scheduler/content-generation.ts`
- `shared/schema/system.ts`
- `server/storage.ts`
- `server/routes.ts`
- `client/src/pages/admin/index.tsx`
