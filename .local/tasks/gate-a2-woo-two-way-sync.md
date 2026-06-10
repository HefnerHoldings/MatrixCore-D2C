# Two-way WooCommerce-sync (push fra MatrixCORE til Woo)

## What & Why
I dag er WooCommerce-integrasjonen ren konsument: vi mottar ordre og leser produkter, men kan ikke gjøre MatrixCORE til master for PIM, lager og pris på kundens Woo-side. For at vi skal kunne brukes som "gate" der admin styrer alt fra MatrixCORE og Woo bare presenterer, må vi pushe endringer den andre veien.

## Done looks like
- Endring på produkt-master i MatrixCORE → propageres til kundens Woo-produkt (navn, beskrivelse, pris, bilder, kategorier)
- Lager-trekk fra ordre i hvilken som helst kanal → oppdaterer Woo-lager
- Pris-endringer fra unified pricing → oppdaterer Woo-pris (med diff-deteksjon for å unngå overskriving av lokale Woo-overrides)
- Konflikt-håndtering: hvis Woo har endret produktet utenfor MatrixCORE, viser admin en diff og lar bruker velge "behold ekstern" eller "overskriv"
- Bulk-resync-knapp i admin for å re-synkronisere én eller alle produkter

## Out of scope
- Sync av ordre den andre veien (Woo eier ordre der de er opprettet)
- Sync av kunder den andre veien (vi har identity-graph)
- Sync av kategorier som først-klasses entitet (kun som taxonomy på produkt)

## Steps
1. **Outbound Woo-klient** — Utvid `server/woocommerce.ts` med PUT/POST-støtte (produkt, lager, pris) med rate-limit og retry.
2. **Sync-jobber** — Scheduler-jobb for delta-push (produkt, lager, pris) som plukker opp endringer siden sist sync via en `last_pushed_at`-kolonne per produkt-site-par.
3. **Konflikt-deteksjon** — Sammenlign Woo-ETag/checksum mot vår siste push før vi overskriver. Logg diff og pause sync ved konflikt.
4. **Admin-UI** — Sync-status pr. side (sist push, antall ventende, antall konflikter), bulk-resync, diff-viewer for konflikter.
5. **Featureflag pr. site** — Tenant velger "Master = MatrixCORE" eller "Master = Woo" pr. site. Default beholder dagens konsument-modell.
6. **Tester** — E2E mot mock-Woo-API for create/update/conflict-flyter.

## Relevant files
- `server/woocommerce.ts`
- `server/woo-webhook.ts`
- `server/services/woocommerce/credentials.ts`
- `server/services/store-import/`
- `server/routes/woo-connection.ts`
- `shared/schema/system.ts`
- `client/src/components/admin/WooCommerceTab.tsx`
