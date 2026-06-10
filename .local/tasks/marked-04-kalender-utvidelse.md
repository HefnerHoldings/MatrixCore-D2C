# Markedsføringskalender med faktisk markedsføring

## What & Why

Sidebar-oppføringen «Markedsføringskalender» åpner i dag en innholds-publiseringsplan som kun viser artikler/sider. Annonse-flighter, planlagte e-post-blasts, SMS-blast, live-shopping-events og pågående eksperiment-vinduer er usynlige. Vi utvider kalenderen så den faktisk viser markedsførings-aktivitet på tvers av kanaler, med farge-koding og filter per type.

## Done looks like

- Kalenderen viser fem nye event-typer i tillegg til innhold: annonse-flighter (kampanje-start/slutt), planlagte meldings-sendinger, live-events, eksperiment-vinduer og store kampanje-perioder.
- Bruker kan filtrere på type via chips øverst.
- Klikk på et event åpner relevant detalj-side eller drawer.
- Forsinket-flagget gjelder også for nye typer (f.eks. annonse-flight som skulle startet men ikke har fått status «aktiv»).

## Out of scope

- Drag-and-drop reskedulering i kalenderen.
- Eksport til iCal/Google Calendar.

## Steps

1. **Aggregat-endepunkt** — nytt admin-endepunkt som returnerer alle markedsføring-events i et dato-vindu med samme shape (id, type, tittel, start, slutt, status, lenke).
2. **Utvid kalender-siden** — bytt ut kun-innhold-spørringen med aggregat, legg til type-filter-chips og farge-koding per type.
3. **Forsinket-deteksjon per type** — definer hva «forsinket» betyr for hver event-type og marker tydelig.

## Relevant files

- `client/src/pages/admin/_shell/Publiseringsplan.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/marketing-center.ts`
- `shared/schema/marketing.ts`
