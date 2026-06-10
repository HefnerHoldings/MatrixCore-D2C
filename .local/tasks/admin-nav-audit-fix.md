# Admin Nav-Audit: Fiks alle koblinger

## What & Why
Admin-skallet (`/admin` med 5 V-faner + sub-sider via `/admin/p/:component`) har akkumulert 7 nav-id-kollisjoner, 4 manglende verktøy-koblinger, 12+ orphan-sider, og 4 fragmenterings-problemer. Dette er en samlet oppryddings-jobb som gjør at alle hub-menyer åpner riktig side, alle eksisterende verktøy er nåbare fra den siden de hører til, og at like arbeidsflyter er samlet på ett sted i stedet for spredd på flere ruter.

Bakgrunn: navBridge bruker ett globalt id→destinasjon-namespace. Når Innholds-studio definerer `studio` (seg selv), `prod` (produkt-tekster), `ko` (generering-kø), `review` (innholds-review), `auto` (innholds-automatikk) i sin meny, og Markedsplassen definerer `studio` (Ad-creative-studio) og `kalender` (Markedsføringskalender), så peker globalt navn-mapping til feil komponent når brukeren klikker.

## Done looks like
- Ingen meny-klikk i noen hub åpner feil side. Spesielt:
  - Marked → "Ad-creative-studio" åpner `AdCreativeStudio` (ikke V5 Innholds-studio).
  - Innhold → "Produkt-tekster" åpner sin egen tekst-side (ikke Nettbutikks Produkter).
  - Innhold → "Generering-kø" åpner sin egen kø (ikke KoblingerHub).
  - Innhold → "Til review" åpner innholds-review (ikke produkt-anmeldelser).
  - Innhold → "Innholds-automatikk" åpner `InnholdsAutomatikk.tsx` (ikke system-`Automatiseringer`).
  - MatrixCore → "Global søk" åpner `GlobalSok.tsx` (i dag silent no-op).
  - Marked → "Markedsføringskalender" åpner enten egen marked-kalender ELLER `Publiseringsplan` med tydelig markering om at den er delt — beslutning tas under arbeidet.
- Alle eksisterende detalj-drawers og verktøy-modaler kan åpnes fra siden de hører til:
  - `MarkedsPlassen`-tabellrader åpner `KampanjeDetaljDrawer`.
  - `MarkedsPlassen` har "+ Ny A/B-test"-knapp som åpner `AbTestOppsetter`.
  - `Malgrupper` har "+ Nytt segment"-knapp som åpner `SegmentBygger`.
  - `Rabatter` har "+ Ny rabatt"-knapp som åpner `RabattSkaper`.
- Alle eksisterende komponenter er nåbare fra et nav-element:
  - MatrixCore venstremeny får ny seksjon "ORGANISASJON & SIKKERHET" med `OrgProfil`, `DomenerLokaler`, `SsoKonfig`, `AiPolicies`, `AuditLogg`, `FakturaAbo` (`TeamRoller` og `Innstillinger` er allerede der).
  - `KoblingerHub` får interne faner for `ApiNokler`, `Webhooks`, `SyncLogg` (i tillegg til hovedlisten over kilder).
  - `MatrixCoreStartV2` slettes (duplikat av `MatrixCorePanel`).
  - `SegmentDetalj`-page slettes — drawer + modal i `Malgrupper` dekker bruksmønsteret.
- Cross-hub-fragmentering ryddet:
  - "Segmenter" i Nettbutikk-meny åpner et drawer "Kundesegmenter" i samme hub i stedet for å hoppe ut til Markeds-domenet.
  - `KampanjeWizard` har én entry-point: header-knapp i `MarkedsPlassen` + cmd+k. `kamp` nav-id åpner samme inline-flow (ikke sub-page-rute).

## Out of scope
- Bygging av nye komponenter som ikke allerede eksisterer (`sms`-flows og `aff`-affiliater forblir umappet inntil egne komponenter lages).
- Re-design av sider — kun nav, koblinger og fjerning av duplikater.
- Endring av V1-V5-fanenes overordnede struktur (5 toppfaner forblir).
- Hub-strip vs V-tab-modellen — beholdes som i dag (V-tabs = favoritt-views, hub-strip = full hub-navigasjon).

## Steps
1. **Refaktorér NAV_ID_MAP til hierarkisk per hub** — Endre struktur slik at hver hub (v1/v2/v3/v4/v5/matrixcore/koblinger) har sitt eget id→destinasjon-map. `useAdminNavSelect` må vite hvilken hub brukeren står i for å velge riktig map. Behold globale snarveier (`start`, `varsler`, `hub-*`) som fellesmap.
2. **Fiks alle 7 nav-id-kollisjoner** — Med hierarkisk map: `studio` i marked → `AdCreativeStudio`; `prod` i innhold → ny "Produkt-tekster"-rute (gjenbruk `Produkter` med innholds-flag, eller dediker side); `ko` i innhold → ny generering-kø-rute (foreløpig `Artikler` med kø-filter); `review` i innhold → ny innholds-review-rute; `auto` i innhold → `InnholdsAutomatikk`; `global-sok` i matrixcore → `GlobalSok`. Avklar `kalender`-delingen.
3. **Wire 4 manglende verktøy** — Legg til state + JSX i `MarkedsPlassen` for å åpne `KampanjeDetaljDrawer` ved klikk på kampanje-rad og en "+ Ny A/B-test"-knapp som åpner `AbTestOppsetter`. Legg til "+ Nytt segment"-knapp i `Malgrupper` som åpner `SegmentBygger`. Legg til "+ Ny rabatt"-knapp i `Rabatter` som åpner `RabattSkaper`.
4. **Plassér orphan-sider i riktig hub-meny** — Utvid `MatrixCorePanel` venstremeny med ny "ORGANISASJON & SIKKERHET"-seksjon som peker til `OrgProfil`, `DomenerLokaler`, `SsoKonfig`, `AiPolicies`, `AuditLogg`, `FakturaAbo`. Legg disse id-ene inn i matrixcore-mapet i navBridge. Bygg om `KoblingerHub` slik at den har interne faner (Kilder / Webhooks / API-nøkler / Sync-logg) som rendrer respektive komponenter inline.
5. **Slett duplikater** — Fjern `MatrixCoreStartV2.tsx` (duplikat av `MatrixCorePanel`). Fjern `SegmentDetalj.tsx` (drawer + modal i `Malgrupper` dekker behovet). Sjekk at ingen referanser gjenstår.
6. **Konsolidér cross-hub-fragmentering** — I `nettbutikkNav` bytt "Segmenter"-item slik at `seg`-id åpner et nytt drawer `KundesegmenterDrawer` (gjenbruker `MalgruppeSegmentDetaljDrawer`-mønsteret) i samme hub i stedet for å hoppe til Marked. Konsolidér `KampanjeWizard` til ett entry-point: fjern `kamp` fra NAV_ID_MAP eller la den åpne wizard-overlay i MarkedsPlassen i stedet for sub-page.
7. **Verifisér og oppdatér** — Kjør gjennom alle 5 V-faner + MatrixCorePanel + KoblingerHub manuelt; klikk hvert nav-element og bekreft at riktig side/drawer åpnes. Oppdatér `replit.md` med ny navBridge-struktur og hierarkisk id-konvensjon.

## Relevant files
- `client/src/pages/admin/navBridge.ts`
- `client/src/pages/admin/index.tsx`
- `client/src/pages/admin/Page.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/_shell.tsx:4-160`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MatrixCorePanel.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MarkedsPlassen.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/InnholdsStudio.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/EcomKommandoSentral.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KundeVerkstedet.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AbonnementsMotoren.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Malgrupper.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Rabatter.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/KoblingerHub.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AdCreativeStudio.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/InnholdsAutomatikk.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/GlobalSok.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/MatrixCoreStartV2.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SegmentDetalj.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/OrgProfil.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/DomenerLokaler.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SsoKonfig.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AiPolicies.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/AuditLogg.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/FakturaAbo.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/ApiNokler.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/Webhooks.tsx`
- `artifacts/mockup-sandbox/src/components/mockups/admin-nerve-variants/SyncLogg.tsx`
- `replit.md`
