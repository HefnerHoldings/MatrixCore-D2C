# Innholds-studio — primær-CTAs + komponent-splitt

## What & Why
`InnholdsStudio.tsx` (1601 linjer) har to døde header-knapper — `btn-prompts` ("◎ Prompt-bibliotek") og `btn-new` ("+ Generer innhold"). Filen er også for stor for HMR og test. Hekt opp CTAs og splitt opp i logiske sub-komponenter.

## Done looks like
- "+ Generer innhold" åpner en modal som kan starte en pipeline-kjøring (gjenbruker `useTriggerAutopilot` eller egen create-route)
- "◎ Prompt-bibliotek" åpner en drawer som lister AI-prompts fra `ai-prompts-store`
- `InnholdsStudio.tsx` er splittet i 5–6 sub-filer under `_shell/innholds-studio/` (Next24Timeline, AiTodayStripe, AutoPublishPill, ReviewTable, TopicGapsCard, KpiStrip)
- Hovedfilen krymper til < 400 linjer
- Eksisterende `data-testid`-er beholdes uforandret
- Alle tester grønne

## Out of scope
- Endre forretningslogikk for SSE / drag-reschedule / undo-toast
- Backend-endringer (egen oppgave)

## Steps
1. **Splitt komponenter** — Flytt Next24Timeline, AiTodayStripe, AutoPublishPill, ReviewTable, TopicGapsCard, KpiStrip til egne filer, behold all eksisterende oppførsel.
2. **Generer-innhold-modal** — Bygg en NerveShell-konsistent modal som lar admin velge type (artikkel/LP/bilde) og trigge generering.
3. **Prompt-bibliotek-drawer** — Drawer som leser fra eksisterende prompts-API, viser navn/kategori/kopier-knapp.
4. **Wire CTAs** — `btn-new` → modal, `btn-prompts` → drawer.
5. **Snapshot-test** — Sjekk at hovedsidens data-testid-tre er uendret.

## Relevant files
- `client/src/pages/admin/_shell/InnholdsStudio.tsx`
- `server/services/ai-prompts-store.ts`
- `client/src/hooks/useAdminApi.ts`
