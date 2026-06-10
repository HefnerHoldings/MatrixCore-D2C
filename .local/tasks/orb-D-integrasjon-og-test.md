# Orb integrasjon, kobling og full e2e

## What & Why
Vi kobler den visuelle grunnmuren (#A), telemetri-bussen (#B) og persona-laget (#C) sammen i orkestreringen. Etter denne tasken vil orben faktisk reagere på det som skjer i admin: pulse ved nye ordrer, dreie raskere ved aktive AI-jobber, halo-flash i burgunder ved kritisk fraud-event, varmere tone om morgenen, og rolig velkommen-bølge etter pause. Notification-prikken erstattes av halo-pulsen.

## Done looks like
- OrbWidget henter `useOrbTelemetry()` og `useOrbPersona()`, sender stabile refs til canvas.
- Canvas konsumerer `pulseQueueRef`, `tempoRef`, `severityRef`, `personaTintRef`, `welcomeBackRef`, `initialsRef` — uten å trigge re-mount når verdier endres.
- Mapping fra event-type til visuell respons:
  - `order.created` → kort gull-puls utover.
  - `order.failed` → burgunder-puls + 3 sek halo-økning.
  - `job.started` → tempo opp mens jobb pågår, faller tilbake ved `job.completed`.
  - `fraud.flagged` (severity=high) → halo-flash + tilstand `alert` i 2 sek.
  - `sms.delivered` → liten innover-ring (gjenbruk `ringIn`).
  - `notification.new` → halo-puls i severity-farge, erstatter dagens røde prikk.
- Persona: idle-tinten skifter mykt med tid-på-dag. Velkommen-tilbake gir én bølge ved retur. Initialer fade-vises i kjernen 1–2 sek ved hover.
- Røde notification-prikken på orb-knappen er fjernet — halo-pulsen er nå signalet.
- E2E-test som åpner admin, trigger hvert event-type via test-fixtures, og verifiserer at orb-canvas-state-refs oppdateres som forventet (ikke piksel-perfekt, men state-nivå).
- `npm run check` grønt. Storefront-tester grønt. Server-tester grønt.

## Out of scope
- Innstillinger for å skru av enkelte event-typer (kan komme i en oppfølgings-task).
- Endringer i ad-hoc panel-UI utover å fjerne notifikasjons-prikken.

## Steps
1. **Refs i OrbWidget** — Lag refs for telemetri- og persona-data, oppdater dem i `useEffect` ved endring uten å trigge canvas-rebuild.
2. **Canvas-konsumering** — Utvid `OrbCanvas` til å lese de nye refs i draw-loopen. Implementer puls-kø-rendering (forsvinnende ringer fra senter), tempo-mapping til `speedM`, severity → halo-intensitet.
3. **Persona-rendering** — Bland persona-tint inn i `currentHsl[0]` i idle/dreaming. Velkommen-bølge som ett-skudds animasjon. Initialer som canvas-tekst i kjernen ved hover (med soft fade).
4. **Fjern notification-prikk** — Erstatt prikken på orb-knappen med halo-severity-puls fra denne tasken.
5. **E2E + manuell røyk-test** — Trigger hver event-type med test-fixtures, verifiser visuell respons. Kjør hele test-suiten.
6. **Dokumentasjon** — Legg til kort notat i `replit.md` Gotchas om at orb-events skal gå via `orbEventBus` (ikke direkte canvas-prop-endringer).

## Relevant files
- `client/src/components/admin/OrbWidget.tsx`
- `client/src/components/admin/OrbWidget-canvas.tsx`
- `client/src/components/admin/OrbWidget-panel.tsx`
- `client/src/components/admin/OrbWidget-types.ts`
- `replit.md`
