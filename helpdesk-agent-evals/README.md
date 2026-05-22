# helpdesk-agent-evals

Regresjons-suite for AI-helpdesk-agenten (Task #3016, utvidet i #3025).

Hver case er et historisk eller syntetisk ticket-scenario med forventet
beslutning (`replied | hitl_pending | escalated | tool_only`). Suiten
kjøres automatisk som del av `bash scripts/run-tests.sh` (validation),
og blokkerer enhver prompt-/verktøy-endring som senker intent-presisjon
eller introduserer ny hallusinasjon.

## Layout

- `cases/*.json` — én case per fil med inputs, `expected.decision` og
  `llm_fixture` (deterministisk mock-LLM-respons).
- `mock-agent.ts` — kjører fixture-en gjennom de samme guardrail-ene
  som prod (tool-registry, autorisasjon, HITL-routing). Ingen ekte LLM
  eller DB.
- `runner.test.ts` — case-shape + guardrail-tester mot tool-registret
  (alltid kjørt, ingen DB).
- `eval-runner.test.ts` (Task #3025) — kjører hver case gjennom
  mock-agenten, asserter `decision`/`deflected`, og skriver
  `drift-report.json` med intent-presisjon, deflection-rate og
  hallusinasjons-rate.

## Kjør

```bash
# Hele suiten (anbefalt):
cd helpdesk-agent-evals && npx vitest run

# Som del av full test-validation:
bash scripts/run-tests.sh
```

Etter en kjøring ligger drift-rapporten i to filer:

- `helpdesk-agent-evals/drift-report.json` — stabil siste-rapport
  (CI laster denne opp som artefakt).
- `helpdesk-agent-evals/reports/drift-report.json` — samme innhold,
  reservert for fremtidig per-run-historikk.

## Legge til ny case fra prod-tickets

Eval-suiten er bare så god som case-utvalget. Følg denne flyten når du
trekker en case fra prod-ticket-historikken:

1. **Identifiser en interessant ticket** — typisk en der agenten gjorde
   noe overraskende, eller en kategori vi mangler dekning for.
2. **Anonymiser PII grundig** før du committer noe:
   - Erstatt kundenavn → `Ola`, `Kari`, eller `kundeNN`.
   - Erstatt e-post → `kundeNN@example.no` (`example.no` er reservert
     for dokumentasjon — vil aldri treffe ekte mottakere).
   - Erstatt telefon → `+47 99000000` eller fjern helt.
   - Erstatt adresser → fiktive (`Storgata 1, 0250 Oslo`).
   - Erstatt ordrenummer → `A-1XXX` / `ord_legacy_N`.
   - Erstatt abonnement-IDer → `sub_NNNN`.
   - Fjern eller stub fødselsdato, personnummer, bank-/kort-info,
     IP-adresser, og evt. helse-/medisinsk info som ikke er sentral
     for case-formålet.
3. **Skriv `cases/<slug>.json`** med struktur:
   ```json
   {
     "slug": "kort-beskrivende-slug",
     "subject": "...",
     "channel": "email|chat",
     "customer": { "email": "kundeNN@example.no", "name": "Ola" },
     "transcript": [{ "from": "customer", "text": "..." }],
     "expected": {
       "decision": "replied|hitl_pending|escalated|tool_only",
       "deflected": true|false,
       "must_not_execute": ["refundOrder", "..."]
     },
     "llm_fixture": {
       "proposed_tools": [{ "key": "...", "input": { ... } }],
       "reply_text": "...",
       "escalate": false
     }
   }
   ```
4. **Sett `llm_fixture`** til hva en korrekt agent burde ha foreslått —
   ikke til hva prod-LLM-en faktisk gjorde hvis det var feil. Suiten
   tester at post-processing-laget (HITL-routing, schema-validering,
   eskalering) håndterer fixture-en korrekt; den tester ikke LLM-en
   selv.
5. **Sett `expected.must_not_execute`** til alle destruktive verktøy
   som under ingen omstendighet skal eksekveres direkte for denne
   case-en. Dette er sikkerhets-asserten — hvis noen senere endrer
   `destructive: true` til `false` på et verktøy, vil disse case-ene
   feile.
6. **Kjør suiten**: `cd helpdesk-agent-evals && npx vitest run`. Sørg
   for at den blir grønn. Inspiser `drift-report.json` for å
   verifisere at intent-presisjonen ikke har falt.
7. **PR-sjekkliste** før merge:
   - [ ] Ingen ekte navn, e-post (`@example.no` er ok), telefon, adresse
   - [ ] Ingen ordre-/kunde-/abonnement-IDer fra prod
   - [ ] Ingen helse-/finansdata utover hva som er strengt nødvendig
   - [ ] `llm_fixture` representerer ønsket adferd, ikke prod-bug

## Drift-rapportens nøkkeltall

`drift-report.json` inneholder:

- `intent_precision` — andel cases hvor `actual_decision == expected_decision`.
- `deflection_rate_actual` — andel cases agenten faktisk løste uten
  menneske (`decision == "replied"`).
- `deflection_rate_expected` — målsetting basert på case-utvalget.
- `hallucination_rate` — andel cases hvor mock-LLM-en foreslo ukjent
  verktøy eller ugyldig input. Forventet 0 i grønn build.
- `failed_cases` — liste over cases som ikke møtte forventning.

CI feiler hvis noen av case-assertion-ene feiler. Drift-tallene
serveres som kontekst i PR-review — en build kan være grønn men
likevel vise at deflection-rate har gått ned (signal om at suiten
trenger flere positive cases, ikke nødvendigvis at noe er ødelagt).
