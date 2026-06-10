# Bytt syv mock-sider mot ekte data

## What & Why
Syv admin-sider er per i dag rene kosmetiske mockups som rendrer
hardkodede arrays istedenfor å hente fra DB. Dette er sider med navn
som tilsier full funksjonalitet, men brukeren får aldri ekte verdi:
`Lojalitetsprogram`, `InnholdsAutomatikk`, `SmsFlows`, `RapportBygger`,
`Gavekort`, `RabattSkaper`, `KildeDetalj`. Hver side krever et nytt
backend-endepunkt og koblet UI.

## Done looks like
- Hver av de syv sidene har eget `/api/admin/...`-endepunkt med
  faktisk DB-modell i `shared/schema.ts`
- Sidene viser tom-tilstand med "Opprett din første ..."-CTA når det
  ikke finnes data, ikke fake eksempel-data
- Listevisninger paginerer (25 per side) og støtter søk
- Detalj-drawer-flow fungerer for opprett/rediger/slett der det gir
  mening (lojalitetsbelønning, gavekort, rabatt, automatikk-pipeline)
- Mockup-tagger som "(modul ikke aktiv)" og "(mockup)" er fjernet
- Sider som krever ekstern integrasjon (SmsFlows krever Twilio)
  viser klar oppsett-veiviser hvis tjenesten ikke er koblet til

## Out of scope
- Avansert workflow-bygger for InnholdsAutomatikk (kun CRUD på
  pipelines, ikke visuell drag-and-drop)
- Triggering av SMS-flows mot Twilio (kun konfigurasjon, sending er
  separat task)
- Eksport av rapporter til PDF (kun lagring av rapportdefinisjoner)

## Steps
1. **Datamodell først** — Definer Drizzle-tabeller i `shared/schema.ts`:
   `loyalty_programs`, `loyalty_rewards`, `loyalty_member_balances`,
   `content_pipelines`, `sms_flows`, `sms_flow_steps`,
   `report_definitions`, `gift_card_designs`, `discount_definitions`,
   `source_health_checks`. Hver med Zod insert-schema.
2. **CRUD-endepunkter per modul** — `GET/POST/PUT/DELETE`
   `/api/admin/loyalty/*`, `/content-automation/*`, `/marketing/sms/*`,
   `/reports/*`, `/gift-cards/config`, `/discounts`, `/sources/:id/health`.
   Beskytt med `requireAdmin`. Filtrer på `frontId`.
3. **Kobl frontend-sider mot endepunkter** — Bytt hardkodede arrays
   med `useQuery`. Tom-state-komponenter med CTA istedenfor
   eksempel-data.
4. **Detalj-drawers for opprett/rediger** — Wire opp
   `GavekortDetaljDrawer`, `KampanjeDetaljDrawer` og lignende der de
   finnes. For sider uten drawer: bygg enkel modal.
5. **Oppsett-veiviser for integrerte tjenester** — `SmsFlows` sjekker
   Twilio-status fra `/api/admin/services` og viser onboarding-banner
   hvis ikke tilkoblet.
6. **Fjern alle "mockup"-tagger** — Søk i hver av de syv sidene etter
   "(mockup)", "(modul ikke aktiv)", "(planlagt)" og fjern.

## Relevant files
- `client/src/pages/admin/_shell/Lojalitetsprogram.tsx:42,121`
- `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx:56,59,118-119`
- `client/src/pages/admin/_shell/SmsFlows.tsx:64,67`
- `client/src/pages/admin/_shell/RapportBygger.tsx:30,31`
- `client/src/pages/admin/_shell/Gavekort.tsx:7,14,68-70`
- `client/src/pages/admin/_shell/RabattSkaper.tsx:3,10`
- `client/src/pages/admin/_shell/KildeDetalj.tsx:6,32`
- `shared/schema.ts`
- `server/storage.ts`
- `server/routes.ts`
