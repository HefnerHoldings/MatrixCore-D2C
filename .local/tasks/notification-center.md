# Varslingssentral

## What & Why
Systemhendelser som svindel-flagg, mislykkede ordrer, nådde mål, og pipeline-feil samles ikke ett sted. En varslingssentral gir brukeren ett samlested for alle viktige hendelser, med badge-teller og historikk.

## Done looks like
- Et bjelle-ikon i admin-headeren viser antall uleste varsler som en rød badge
- Klikk åpner en dropdown/panel med siste 50 varsler, sortert etter tid
- Hvert varsel har: ikon (type), tittel, kort beskrivelse, tidsstempel, og lest/ulest-status
- Varseltyper: svindel-flagg, WooCommerce-feil, ordrer som trenger godkjenning, artikler klare for review, mål nådd/bak skjema, pipeline-stopp
- Klikk på et varsel navigerer til relevant seksjon og markerer som lest
- "Marker alle som lest"-knapp i header
- Varsler genereres automatisk fra eksisterende systemhendelser (action-items, system-health)
- Admin design-regler overholdes

## Out of scope
- Push-varsler (browser notifications)
- Lydvarsler
- Varslingsinnstillinger per bruker (alle ser alle)
- E-postvarsler for admin-hendelser

## Tasks
1. **Varseltabell i databasen** — Opprett `admin_notifications` tabell med id, type, title, message, link, isRead, createdAt. Legg til i schema.ts med insert/select-typer.
2. **Varsel-API** — `GET /api/admin/notifications` (siste 50, uleste først), `POST /api/admin/notifications/:id/read`, `POST /api/admin/notifications/read-all`. Legg til `GET /api/admin/notifications/unread-count` for badge.
3. **Automatisk varselgenerering** — Koble til eksisterende hendelser: fraud hold → varsel, woo_failed → varsel, artikkel klar for review → varsel, mål nådd → varsel. Legg inn i ordreflyt, scheduler, og pipeline.
4. **Varslingssentral UI** — Bjelle-ikon i admin-header med badge, dropdown-panel med varsel-liste, klikk-navigasjon, og "marker alle som lest"-knapp.

## Relevant files
- `client/src/pages/admin/index.tsx:470-500`
- `server/routes/orders.ts:284-307`
- `server/routes/intelligence.ts`
- `server/scheduler/ecommerce-jobs.ts`
- `shared/schema.ts`
