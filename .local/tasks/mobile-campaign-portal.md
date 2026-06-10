# Mobil admin-portal med modulbasert tilgang

## What & Why
Bygg en mobil-optimalisert webportal (PWA) på `/app/` som gir tilgang til utvalgte deler av MatrixCORE fra mobilen. Admin oppretter brukere og velger nøyaktig hvilke moduler de får se — f.eks. én bruker ser kun Kampanjer og Salg, en annen ser Artikler og Svindel.

Portalen gjenbruker eksisterende backend-API-er men har eget mobilt design: mørkt tema, touch-vennlig, bunn-navigasjon.

## Done looks like

### Moduler i portalen
- **Kampanjer** — Kampanjeliste med KPI-er (visninger, klikk, CTR, spend, konverteringer, ROAS), opprette kampanjer, generere UTM-lenker, kopiere pikseltagger, VG Native-data, A/B-testing oversikt, målgrupper
- **Artikler** — Artikkeloversikt med status, godkjenningsflyt (godkjenn/avvis fra mobil), forhåndsvisning
- **Salg** — Salgsoversikt med antall ordrer, omsetning, konverteringsrate, enkel rapport-visning
- **Svindel** — Svindeloversikt: ordre med høy fraud-score, flaggede bestillinger, mulighet til å markere som gjennomgått
- **Varsler** — Konfigurer KPI-varsler per kampanje med selvvalgt KPI (CTR, CPA, ROAS, spend, klikk, salg), terskel, operator (over/under), og alarmnivå (info/advarsel/kritisk). Varselhistorikk med lest/ulest.

### Brukerstyring
- Admin oppretter portalbrukere i MatrixCORE med e-post og passord
- Per bruker velger admin hvilke moduler (kampanjer, artikler, salg, svindel, varsler) de har tilgang til
- For kampanjemodulen kan man i tillegg begrense til spesifikke kampanjer
- Bruker ser kun sine tildelte moduler i bunn-navigasjonen

### Teknisk
- E-postvarsler sendes via Resend ved utløste alarmer
- PWA-installerbar med manifest og ikoner
- Portalen lever som egne ruter i eksisterende app, separert fra admin-panelet

## Out of scope
- Native app (App Store / Google Play)
- Sanntids push-notifikasjoner via WebSocket (bruker polling + e-post)
- Redigering av annonsekreativt innhold fra mobil
- Nyhetsbrev-redigering

## Tasks
1. **Databaseskjema** — Nye tabeller: `portal_users` (e-post, passord-hash, navn, aktiv, siste innlogging), `portal_user_modules` (bruker-ID + modulnavn + kampanje-ID for kampanjemodulen), `portal_alerts` (bruker-ID, kampanje-ID, KPI-type, operator, terskel, alarmnivå, aktiv), `alert_events` (trigget varsel + faktisk verdi + tidspunkt + lest-status).

2. **Backend API-er** — Portal-autentisering (login/logout/session) med modulbasert tilgangssjekk. CRUD for portalbrukere (admin-only). CRUD for varselkonfigurasjon. Kampanjeliste filtrert til brukerens kampanjetilgang. Artikkelgodkjenning fra portal. Salgsrapport-endepunkt. Svindeloversikt-endepunkt. Scheduler-jobb som evaluerer KPI-terskler og sender e-post via Resend.

3. **Mobilportal frontend** — Sider under `/app/`: innlogging, dynamisk bunn-navigasjon basert på brukerens moduler, kampanjeoversikt med KPI-kort og UTM-generator, artikkeloversikt med godkjenn/avvis, salgsdashboard med nøkkeltall, svindeloversikt med fraud-score og markering, varselinnstillinger og -historikk. Mørkt tema, touch-optimalisert.

4. **Brukeradministrasjon i MatrixCORE** — Panel i System-seksjonen for å opprette portalbrukere, velge moduler per bruker (avkrysning), tildele kampanjer, og se/administrere varselinnstillinger.

5. **PWA-konfigurasjon** — Web app manifest, service worker, og app-ikoner for installasjon fra mobil-nettleseren.

## Relevant files
- `shared/schema.ts`
- `server/auth.ts`
- `server/routes/ads.ts`
- `server/routes/admin.ts`
- `server/storage.ts`
- `server/email.ts`
- `server/scheduler/marketing-jobs.ts`
- `client/src/App.tsx`
- `client/src/pages/admin/index.tsx`
- `client/src/components/admin/KampanjerDashboard.tsx`
- `client/src/components/admin/CampaignAnalysisTab.tsx`
- `client/src/components/admin/FraudTab.tsx`
- `client/src/components/admin/OrdreTab.tsx`
- `client/src/components/admin/ContentPlanTab.tsx`
- `client/index.html`
