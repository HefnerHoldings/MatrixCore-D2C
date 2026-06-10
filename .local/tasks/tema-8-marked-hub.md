# Marked-hub, kampanjer og kalender

## What & Why
Marked-huben har flere wizards og visualiseringer som er stubbet eller manuelle. Sankey-flowen skalerer ikke, kampanje-wizarden oppretter ikke ekte kampanjer, kalender-siden mangler, SMS-flow-data er mock, abo-tilbudet vises ikke automatisk på landingssider, og Kampanje-Hub-handlinger duplisering/pause er kosmetiske.

## Done looks like
- Sankey-flowen bruker et ekte layout-bibliotek og skalerer til store datasett.
- Kampanje-Hub-knappene "Dupliser" og "Pause" gjør faktisk det de sier.
- Kampanje-wizarden i Marked-huben oppretter ekte kampanjer i DB.
- Markedsføringskalender-siden i Marked-huben er bygget og viser planlagte aktiviteter.
- SMS-flow i Marked-huben bruker ekte data.
- Abo-tilbud (pris/syklus/CTA) vises automatisk på landingssidene.
- Abo-kampanje split vises i Kampanje-Hub UI.

## Out of scope
- Ny ad-partner-integrasjon (egne tasks finnes).

## Steps
1. **Sankey-bibliotek** — Bytt egen-laget layout med f.eks. d3-sankey/visx.
2. **Ekte duplisering/pause** — Wire knappene mot kampanje-API.
3. **Wizard → ekte kampanje** — Opprette-endepunkt + validering; lagre kampanjen.
4. **Kalender-side** — Ny side i Marked-hub med kampanje-planlegging.
5. **SMS-flow ekte data** — Erstatte mock med API-data.
6. **Abo-tilbud auto-vis** — Hent aktive tilbud og rendre på landingssider; vis split i Kampanje-Hub.

## Relevant files
- `client/src/pages/admin/marked/`
- `server/routes/admin-campaigns*.ts`
- Storefront landingsside-templates

## Dekker forslag
#14, #15, #174, #175, #176, #202, #203
