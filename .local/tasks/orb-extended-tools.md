# Orb AI — Utvidet Systemstyring

## What & Why
Utvide Orbs verktøysett fra ~18 til ~40 verktøy slik at den kan styre hele admin-panelet via samtale. I dag dekker Orb dashboard, innhold, svindel og noen innstillinger. Den mangler kontroll over kampanjer, kreativt verksted, partnere, ordredetaljer, nyhetsbrev, mediebibliotek, og detaljert analyse. Alle nye verktøy følger eksisterende mønster med confirm-action for destruktive handlinger.

## Done looks like
- Orb kan styre **alle** admin-seksjoner via tale eller tekst:
  - **Kampanjer:** "Vis kampanjene mine" → lister kampanjer med ytelse. "Opprett en ny kampanje for sommer 2026" → confirm-action for opprettelse. "Hvordan presterer VG Native-kampanjen?" → henter ROAS, CPA, konverteringer.
  - **Kreativt Verksted:** "Start en ny annonseproduksjon for Meta" → navigerer til verkstedet med forhåndsfylt brief. "Vis prosjektene mine" → lister creative projects med status. "Generer vinkler for sommerkampanjen" → trigger vinkelgenerering.
  - **Ordrer:** "Vis ordre 1234" → henter ordredetaljer. "Hvem kjøpte i dag?" → lister dagens ordrer. "Endre status på ordre 5678 til sendt" → confirm-action.
  - **Partnere:** "Vis partnerlisten" → lister partnere med status. "Opprett partner for VG Native med UTM-kilde vg" → confirm-action. "Hvordan presterer partner X?" → henter partner-KPIer.
  - **Nyhetsbrev:** "Vis sendte nyhetsbrev" → lister utsendelser. "Planlegg nyhetsbrev for neste uke" → navigerer til nyhetsbrev-fanen.
  - **Mediebibliotek:** "Søk etter strandbilder" → søker i mediebiblioteket. "Generer et produktbilde med strand-bakgrunn" → trigger bildeproduksjon.
  - **Analyse:** "Gi meg trafikkrapport for siste 7 dager" → henter besøksdata. "Vis konverteringstrakten" → henter trakt-data. "Hvilke sider konverterer best?" → henter sideytelse.
  - **System:** "Vis systemstatus" → eksisterende helserapport. "Kjør WooCommerce-synk" → trigger synk med bekreftelse.
- Alle nye verktøy fungerer i både tekst-chat og Realtime voice-modus
- Destruktive handlinger (opprett, endre, slette) krever bekreftelse via confirm-action
- Navigasjonsverktøyet utvidet til alle subseksjoner (ikke bare hovedfaner)

## Out of scope
- Voice-to-voice (egen oppgave)
- Animasjon og drag (egen oppgave)
- UI-fremheving (egen oppgave)

## Tasks
1. **Kampanjeverktøy** — Legg til 4 verktøy: `list_campaigns` (henter kampanjer med ytelsesdata), `get_campaign_details` (kampanje + varianter med ROAS/CPA), `create_campaign` (confirm-action, oppretter kampanje), `update_campaign_status` (confirm-action, pause/aktiver). Bruk eksisterende storage-metoder.

2. **Kreativt Verksted-verktøy** — Legg til 3 verktøy: `list_studio_projects` (lister creative projects med status/assets), `start_studio_production` (navigerer til kreativt verksted med brief-data), `generate_studio_angles` (trigger vinkelgenerering for et prosjekt). Koble til creative-studio ruter.

3. **Ordre- og kundeverktøy** — Legg til 4 verktøy: `search_orders` (søk på ordreID, kundenavn, e-post, dato), `get_order_details` (full ordreinfo med produkter, betaling, UTM), `update_order_status` (confirm-action), `get_todays_orders` (oppsummering av dagens salg).

4. **Partner- og nyhetsbrevverktøy** — Legg til 3 verktøy: `list_partners` (partnere med status og UTM-kilder), `get_partner_performance` (KPIer filtrert på partnerens UTM), `list_newsletters` (sendte/planlagte nyhetsbrev).

5. **Analyse- og medieverktøy** — Legg til 4 verktøy: `get_traffic_report` (besøk, sidevisninger, bounce rate for periode), `get_conversion_funnel` (trakt fra landing til kjøp), `get_top_pages` (beste sider etter besøk/konvertering), `search_media_library` (søk i mediebiblioteket etter bilder/videoer).

6. **Utvidet navigasjon** — Utvid navigate_to til å støtte alle subseksjoner: `ordreliste`, `kunder`, `utm`, `svindel`, `bibliotek`, `kalender`, `produksjon`, `seo`, `sider`, `kreativt-verksted`, `ab-testing`, `malgrupper`, `nyhetsbrev`, `partnere`, `trafikk`, `innholdsytelse`, `besokere`, `sporing`, `anmeldelser`, `drift`, `innstillinger`, `portal`. Legg til `filter`-parameter for forhåndsfiltrering.

## Relevant files
- `server/orb-tools.ts`
- `server/command-tools.ts`
- `server/routes/orb.ts`
- `server/routes/ads.ts`
- `server/routes/orders.ts`
- `server/routes/partner.ts`
- `server/routes/creative-studio.ts`
- `server/storage.ts`
