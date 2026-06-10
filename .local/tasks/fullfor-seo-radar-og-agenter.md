# Fullfør SeoRadar og Prosjekt-agenter

## What & Why
Analysen flagget to admin-flater som "PARTIAL":
- **SeoRadar** (innhold-hub) — UI eksisterer, men noen kort er
  delvis-data eller mangler refresh-flow.
- **Prosjekter / Agenter** (prosjekter-hub) — autonome agenter er listet,
  men admin-handlinger (pause/restart/se logg) er ikke ferdige.

## Done looks like
- SeoRadar viser konsistente tall på alle kort, har tydelig "siste
  oppdatert"-tidspunkt og en manual refresh-knapp som faktisk treffer
  bakgrunnsjobben.
- Prosjekt-agenter-siden lar admin pause/aktivere en agent, se siste 50
  hendelser fra agentens logg, og ser tydelig om agenten er sunn (siste
  heartbeat innenfor SLA) eller har stoppet.

## Out of scope
- Bygge nye SEO-signaler eller agent-typer.

## Steps
1. **SeoRadar refresh** — Kople refresh-knapp til eksisterende
   scheduler-jobb; vis siste-oppdatert; rydd opp i kort som mangler
   data-kilde.
2. **Agent-handlinger** — Pause/aktiver pr. agent (skriver til
   `agents.status`), logg-paneel som viser siste 50 events.
3. **Helse-indikator** — Grønn/gul/rød-prikk basert på siste heartbeat
   vs. forventet kadence.

## Relevant files
- `client/src/pages/admin/_shell/innhold/SeoRadar.tsx`
- `client/src/pages/admin/_shell/prosjekter/Agenter.tsx`
- `server/routes/content-intelligence.ts`
- `server/routes/admin-projects.ts`
