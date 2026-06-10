# Test-coverage Storefront-deploy

## What & Why
Storefront-deploy-panelet har null automatisert testdekning i dag — tilstanden ble bekreftet ved at det ikke finnes `__tests__/StorefrontDeploy*.test.tsx`. Ettersom panelet styrer prod-restart og live-helse-kjede via knappetrykk, og UI-en er under refaktoring (komponent-splitt + i18n + ny tidslinje + rollback), trenger vi regresjonstester før neste runde forbedringer.

## Done looks like
- Snapshot-/render-tester for hvert nytt under-panel (RestartBanner, ProbePanel, HealthSettingsPanel, EscalationPanel, ConfigPanel, TimelinePanel, LegacyForwardsPanel) verifiserer at hovedstier rendrer uten kræsj.
- Integrasjonstest for restart-flyten: trigger `restartMutation`, verifiser at audit-rad havner i tidslinjen og at probe-status pollet på nytt.
- Integrasjonstest for rollback-knappen: klikk rull-tilbake på en konfig-rad, verifiser at konfigen reverseres.
- E2E-test (Playwright via testing-skill) som logger inn som admin, navigerer til siden via sidebar (krever at storefront-deploy-bridge-fix fortsatt virker), endrer konfig, restarter og verifiserer banner-tilbakestilling.
- Eksisterende test-suite (`bash scripts/run-tests.sh`) går fortsatt grønn med de nye testene.

## Out of scope
- Tester for legacy-forward-persisteringen — dekkes i sin egen task.
- Tester for backend-routes som ikke er endret av UI-task'en.

## Steps
1. **Render-tester** — En `*.test.tsx` per under-panel under `client/src/pages/admin/_shell/storefront-deploy/__tests__/`. Mock React Query-respons via `QueryClientProvider` + `MemoryRouter`.
2. **Restart-flyt-test** — Mock `apiRequest` for `/restart` og `/probe`, klikk knapp, assert state-overgang.
3. **Rollback-test** — Mock audit-respons med en konfig-endring, klikk "Rull tilbake", verifiser at PUT-mutation kalles med snapshot-payloaden.
4. **E2E-test** — Bruk testing-skillen (`runTest`) til å skrive en Playwright-sekvens som klikker via sidebar og verifiserer landingssiden.
5. **Sidebar-bridge-regresjon** — Legg til en sjekk i `navBridge.dead-shortcuts.test.tsx` som FAILER hvis storefront-deploy/designer-oversikt/design-slot-innhold-entries fjernes fra HUB_NAV_MAPS.matrixcore (regresjonsvern for bug-fixen som nettopp ble gjort).

## Relevant files
- `client/src/pages/admin/_shell/StorefrontDeploy.tsx`
- `client/src/pages/admin/__tests__/navBridge.dead-shortcuts.test.tsx`
- `client/src/pages/admin/navBridge.ts`
- `scripts/run-tests.sh`
- `.local/skills/testing/SKILL.md`
