# Strukturrefaktorering og Kodeopprydding

## What & Why
Prosjektet har vokst gjennom 50+ oppgaver og har nå mange "god-filer" (3000+ linjer) som gjør vedlikehold vanskelig og øker risikoen for feil. Denne oppgaven rydder opp i filstruktur, fjerner død kode, og gjør prosjektet mer vedlikeholdbart.

## Done looks like
- Ingen filer over 800 linjer (alle store filer er delt opp i logiske moduler)
- Klar ansvarsdeling mellom filer
- Ingen død kode, ubrukte imports eller duplisert logikk
- Konsistent navngivning og mappestruktur
- Alle funksjoner fortsatt virker etter oppdeling
- Build passerer og appen kjører uten regresjoner

## Out of scope
- Nye features
- Database-skjemaendringer
- Endring av API-kontrakter
- Endring av UI-design eller brukeropplevelse

## Tasks
1. **Del opp server/storage.ts (3190 linjer)** — Splitt DatabaseStorage-klassen i domenespesifikke moduler: article-storage, order-storage, customer-storage, ads-storage, content-storage, analytics-storage. Behold IStorage-interface i hovedfilen og re-eksporter fra moduler.

2. **Del opp shared/schema.ts (3031 linjer)** — Splitt i domenemoduler: core-schema (orders, customers), content-schema (articles, pages), marketing-schema (ads, campaigns, experiments), analytics-schema (page_views, conversions), portal-schema. Behold barrel-eksport fra schema.ts.

3. **Del opp store admin-komponenter** — Splitt AdCreativeStudioTab (2404), OrbWidget (1980), DashboardTab (1878), OrdersTab (1814) i mindre filer. Bryt ut sub-komponenter, hooks og hjelpefunksjoner. Mål: ingen komponent over 600 linjer.

4. **Del opp store server-ruter** — Splitt routes/ads.ts (2048), routes/intelligence.ts (2025), routes/analytics.ts (1805). Flytt forretningslogikk til services-lag. Ruter skal bare håndtere request/response.

5. **Fjern død kode** — Identifiser og fjern ubrukte imports, ubrukte variabler, kommentert-ut kode, og filer i docs/matrixcore-package og portal-app som dupliserer aktiv kode. Fjern eventuell unreachable code.

6. **Standardiser feilhåndtering** — Lag en felles error-handler for API-ruter. Standardiser feilresponser (konsistent format med statusCode, error, message). Erstatt inkonsistente try-catch-blokker med felles mønster.

7. **Rydd opp i type-system** — Erstatt `as any` og `as unknown as` casts med riktige typer der det er mulig. Legg til manglende .$type<>() på jsonb-kolonner. Sørg for konsistente ID-typer (string vs number).

8. **Verifiser helhet etter refaktorering** — Kjør build, verifiser at alle ruter fungerer, at admin-panel laster korrekt, at public-sider fungerer, og at ingen regresjoner er introdusert.

## Relevant files
- `server/storage.ts`
- `shared/schema.ts`
- `client/src/components/admin/AdCreativeStudioTab.tsx`
- `client/src/components/admin/OrbWidget.tsx`
- `client/src/components/admin/DashboardTab.tsx`
- `client/src/components/admin/OrdersTab.tsx`
- `client/src/components/admin/InnholdTab.tsx`
- `client/src/components/admin/ContentPlanTab.tsx`
- `client/src/components/admin/ProductionWizard.tsx`
- `server/routes/ads.ts`
- `server/routes/intelligence.ts`
- `server/routes/analytics.ts`
- `server/anthropic.ts`
- `server/orb-tools.ts`
- `server/routes/content.ts`
