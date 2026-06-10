# Admin-shell, drawers, navigasjon og mock-infra

## What & Why
Admin-shellen har flere navigasjons-skavanker, drawers med mock-data, manglende deep-linking og en uorganisert filstruktur. Denne tasken rydder opp i selve admin-grensesnittet og mock-infrastrukturen som driver prototypene.

## Done looks like
- Dobbel undermeny under Markedsføring → Kreativ/Partnere/Ytelse er fjernet.
- Aktiv kontekst (org/brand/front) vises tydelig i toppen av Markedsføring og Innsikt.
- Venstre-rail markerer aktivt menyvalg per hub-side.
- Ordre, Kunder og resterende admin-lister er deep-linkable; å åpne en lenke åpner riktig rad/drawer.
- Drawers er fylt med rikere innhold og koblet til ekte API-er (ikke drawer-lokal mock).
- Delt mock-datamodul finnes (ordre/faktura ligger ikke i drawer-filer); proxy-laget mot sandkasse-mock-API-et er fjernet.
- Admin-shell-filer er reorganisert i tydeligere mapper per hub.
- Subtile bannere viser når overlays får live-oppdateringer fra annen tab.
- Cmd+K command palette er hub-bevisst og global søke-action virker overalt.
- Prototype-data kan tømmes uten å starte serveren på nytt; mock-API-en kan simulere treghet/feil.

## Out of scope
- Ny design-revisjon av admin-tema.

## Steps
1. **Navigasjons-rydding** — Fjern dobbel undermeny; aktiv-state i venstre-rail; vis aktiv kontekst i topp.
2. **Deep-linking + drawers** — URL-state for valgte rader; rikere drawer-innhold; koble drawer-demodata til ekte API-er.
3. **Mock-modul + proxy-fjerning** — Trekk ordre/faktura-mock ut til delt modul; fjern sandbox-proxy; legg til knapp/endepunkt for å tømme prototypedata; støtt simulerte forsinkelser/feil.
4. **Mappestruktur** — Reorganiser `client/src/pages/admin/_shell/` og hub-mapper.
5. **Live-update-banner** — Banner i overlays når data oppdateres fra annen tab.
6. **Command palette + global søk** — Hub-aware kommandoer; wire missing global search action til Cmd+K.

## Relevant files
- `client/src/pages/admin/_shell/`
- `client/src/pages/admin/`
- `server/routes/` (mock/sandbox-API)

## Dekker forslag
#8, #9, #115, #116, #120, #121, #123, #125, #128, #130, #133, #134, #149, #180, #181, #182
