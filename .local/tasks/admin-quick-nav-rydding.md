# Admin nav-rydding (quick wins)

## What & Why
Tre konkrete, raske rettelser i admin-shellen som fjerner døde lenker og gjør skjulte sider synlige. Alle er små endringer i `_shell.tsx` og `_routes.ts` og frigjør verktøy som allerede er ferdig kodet, men i dag praktisk talt usynlige fra admin.

## Done looks like
- Klikk på "Segmenter" i Nettbutikk → KUNDER åpner SegmentBygger/Malgrupper i stedet for 404.
- Superadmin ser "Network Admin" og "Plattform-fakturering" som synlige nav-items i MatrixCore (skjult for andre roller).
- "Brandbook" finnes som synlig nav-item under MatrixCore (eller ORG/Marked, valg tas av executor) og åpner BrandbookPage-komponenten.
- Ingen regresjon på eksisterende nav, ingen nye 404-er.

## Out of scope
- Ny samlet "Merkevare-kontekst"-seksjon (egen task — Brandbook/Kaptein/Creative DNA-samling).
- Andre nav-items med "agent"-prefiks (a-artikkel, k-marius osv.) — egen audit.
- Funksjonelle endringer i Brandbook, NetworkAdmin eller PlattformFakturering.

## Steps
1. **Fix død seg-lenke** — Legg `seg` inn i `HUB_ROUTES.nettbutikk.pages` med riktig komponent (verifiser at SegmentBygger eller Malgrupper er rett mål; sjekk at sidebar-tellere stemmer).
2. **Synliggjør NetworkAdmin og PlattformFakturering** — Legg dem inn i MatrixCore-nav under passende seksjon (SIKKERHET eller ORG), skjult bak superadmin-rolle-sjekk.
3. **Linke Brandbook fra admin-shell** — Legg `BrandbookPage` inn i `HUB_ROUTES` (foreslått: matrixcore eller marked) og legg til nav-item som peker dit.
4. **Verifiser** — Manuell klikkrunde gjennom hver ny lenke + screenshot av sidebar-en for å bekrefte synlighet.

## Relevant files
- `client/src/pages/admin/_shell/_shell.tsx`
- `client/src/pages/admin/_routes.ts`
- `client/src/pages/admin/_shell/SegmentBygger.tsx`
- `client/src/pages/admin/_shell/Malgrupper.tsx`
- `client/src/pages/admin/_shell/NetworkAdmin.tsx`
- `client/src/pages/admin/_shell/PlattformFakturering.tsx`
- `client/src/components/admin/BrandbookPage.tsx`
