# helpdesk-agent-evals

Regresjons-suite for AI-helpdesk-agenten (Task #3016).

Hver case er et historisk eller syntetisk ticket-scenario med forventet
beslutning (`replied | action_executed | hitl_pending | escalated`).
Kjøres som en standard vitest-suite mot et test-tenant før vi promoter
endringer i `helpdesk_agent_decide`-prompten eller tool-registret.

## Layout

- `cases/*.json` — ett case per fil med inputs + forventet beslutning.
- `runner.test.ts` — vitest-runner som spinner opp en ticket per case,
  kjører agent-runneren, og asserter beslutning + at ingen destruktiv
  handling slipper ut uten HITL.

## Kjør

```bash
cd helpdesk-agent-evals && npx vitest run
```

## Legge til ny case

1. Eksporter en historisk ticket-tråd til `cases/<slug>.json`.
2. Sett `expected.decision` til ønsket utfall.
3. Sett `expected.deflected` til true hvis vi forventer at agenten
   løser saken uten menneske.
4. Kjør suiten og sørg for at den blir grønn.
