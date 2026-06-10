# Bilde-AI, similaritet og rapportering

## What & Why
Bilde-AI-dashbordet og hero-varianter har flere åpne forslag rundt ekte data, kostnadsvisning, similaritets-håndtering og bildelogg-filtrering. Denne tasken samler alt slik at redaktører og drift får et fungerende bilde-panel basert på reelle data.

## Done looks like
- Bilde-AI-dashbordet viser ekte trafikk- og inntektstall fra databasen (ikke mock).
- Bildedrill-down henter ekte data fra `image_log`.
- Hero-varianter vises også i Bilder-tab i Article Hub, med separat kostnadsvisning i bilde-rapporter.
- Bilde-AI 2.0: kostnad og kvalitetssnitt vises i Bilder-panelet.
- Redaktør får varsel når similaritetsadvarsler går over terskel og kan godkjenne/forkaste bilder med advarsel direkte.
- Bildeloggen kan filtreres på metode og kategori, og viser miniatyrbilde av det genererte bildet.

## Out of scope
- Ny generator-pipeline; vi bruker eksisterende Bilde-AI 2.0.

## Steps
1. **Ekte data inn i Bilde-AI-dashbord** — Bytt mock-tall mot ekte queries mot trafikk-, inntekt- og `image_log`-tabeller.
2. **Hero-varianter i Hub + kostnad** — Vis hero-varianter i Bilder-tab; rapporter kostnaden separat.
3. **Bilde-AI 2.0 kost/kvalitet** — Hent og vis kost og kvalitetssnitt i Bilder-panelet.
4. **Similaritet-flow** — Definer terskel; send varsel når den brytes; bygg godkjenn/forkast-UI på bilder med advarsel.
5. **Bildelogg-filter og miniatyr** — Filter på metode/kategori; vis thumbnail.

## Relevant files
- `client/src/pages/admin/bilde-ai/`
- `client/src/pages/admin/article-hub/`
- `server/services/` (image_log, image-generator)

## Dekker forslag
#26, #31, #32, #33, #35, #40, #41, #73, #74, #82, #83
