# 27 — AI-helpdesk-agent

Task #3016. Utvider eksisterende helpdesk-modul med en agent som
selv leser inngående saker, slår opp i KB, kjører trygge verktøy og
lukker billetter — med menneskelig godkjenning for destruktive
handlinger.

## Komponenter

| Lag | Fil | Ansvar |
|---|---|---|
| Tool-registry | `server/services/agent-tools/registry.ts` | Sentralt verktøy-register med Zod-input, autorisasjon, audit. Gjenbrukes av Kaptein, Orb og helpdesk-agent. |
| Verktøy | `server/services/agent-tools/helpdesk-tools.ts` | `searchKnowledgeBase`, `getOrder`, `refundOrder`, `updateShippingAddress`, `pauseSubscription`, `resumeSubscription`, `issueGiftCard`, `escalateToHuman`. |
| Sentiment-gate | `server/services/helpdesk/sentiment-gate.ts` | Klassifiserer inngående melding. Sint/sårbar kunde → menneske, uansett. |
| Runner | `server/services/helpdesk/agent-runner.ts` | Lytter på `helpdeskEventBus`, kjører tool-loop, registrerer kjøring i `helpdesk_agent_runs`. |
| HITL-kø | `helpdesk_agent_actions_pending` | Destruktive verktøy parkeres her med 24 t expiry. |
| KB-gap | `helpdesk_kb_gaps` | Loggføres når KB-søk returnerer 0 treff. |
| Dashboard | `server/services/helpdesk/deflection-stats.ts` + `client/.../HelpdeskAgent.tsx` | Deflection-rate, kost per ticket, CSAT, KB-gap-liste. |
| Routes | `server/routes/helpdesk-agent.ts` | Admin-API for dashboard, HITL-kø, manuell trigger. |
| Eval-suite | `helpdesk-agent-evals/` | Regresjons-cases som kjøres ved prompt-/tool-endring. |

## Tool-katalog

| Verktøy | Destruktiv | Autorisasjons-grense |
|---|---|---|
| `searchKnowledgeBase` | nei | — |
| `getOrder` | nei | tenant-scoped read |
| `refundOrder` | ja (HITL) | `amountOre ≤ orderValue` |
| `updateShippingAddress` | ja (HITL) | tenant-scoped, ordre må finnes |
| `pauseSubscription` | ja (HITL) | sub må tilhøre tenant |
| `resumeSubscription` | ja (HITL) | sub må tilhøre tenant |
| `issueGiftCard` | ja (HITL) | maks 1 000 kr per kort |
| `escalateToHuman` | nei | setter ticket-status `awaiting_agent` |

Alle verktøy går gjennom `invokeAgentTool()`-fasaden som validerer
input (Zod), kjører `authorize()` og audit-logger `agent_tool.<key>`
i `audit_logs` med `actor = ai:helpdesk_agent` (eller reviewers
`user_id` ved HITL-godkjenning).

## Sekvens

```
ticket.message (customer) ──▶ runner.handleTicketEvent
   │
   ├─ feature_toggles `helpdesk_agent` på?  nei → returnér
   ├─ sentiment-gate                        sint → escalateToHuman + record
   ├─ LLM-loop (helpdesk_agent_decide, maks 4 steg)
   │     ├─ action=reply   → appendMessage(orb)
   │     ├─ action=use_tool, destruktiv → INSERT helpdesk_agent_actions_pending
   │     ├─ action=use_tool, ikke-destruktiv → invokeAgentTool
   │     └─ action=escalate → escalateToHuman
   └─ INSERT helpdesk_agent_runs (decision, tokens, costOre, deflected)
```

## Safe-mode

`HELPDESK_AGENT_SAFE_MODE=true` tvinger HITL på **alle** verktøy-kall,
også ikke-destruktive. Tenkt brukt globalt ved prompt-regresjon eller
mistanke om feil i tool-registry.

Per-tenant kill-switch: sett `helpdesk_agent`-toggle til `off` for
gjeldende tenant.

## HITL-flyt

1. Runner ser at LLM foreslo `refundOrder`. Verktøyet er `destructive`.
2. Input valideres + `authorize()` kjøres. Hvis OK, en rad opprettes i
   `helpdesk_agent_actions_pending` med `preview`, `input`, 24 t expiry.
3. Et internt notat legges på ticketen så menneskelig agent ser hva
   som venter.
4. Admin åpner HITL-køen (`/admin/nettbutikk/helpdesk-agent-hitl`):
   - **Godkjenn** → `invokeAgentTool()` kjører verktøyet, status →
     `executed`, audit-log med reviewer som actor.
   - **Avvis** → status `rejected`, runner kaller `escalateToHuman` så
     saken havner i menneske-køen.
5. Etter 24 t setter `expirePendingActions()` ubehandlede rader til
   `expired`.

## Dashboard og alarmer

`GET /api/admin/helpdesk-agent/dashboard?days=7` returnerer:

- `deflectionRate` (replied+action_executed / total)
- `averageCostOre`, `costPerDeflectedOre`, `totalCostOre`
- `averageLatencyMs`
- `csatAfterAgentAverage` (gjennomsnittlig CSAT på deflektede saker)
- `hitlPending`, `hitlApprovedLast7d`, `hitlRejectedLast7d`
- `topKbGaps` (de mest etterspurte spørsmålene uten KB-treff)

Alarmer trigges av eksisterende driftsko-pipeline når
`deflectionRate < terskel` eller `averageCostOre > budsjett`.

## KB-vedlikehold

KB lever i `helpdesk_kb_articles` (allerede etablert i Task #2466).
Når `searchKnowledgeBase` returnerer 0 treff, registreres spørsmålet i
`helpdesk_kb_gaps` med `occurrences`-teller. Dashboardet viser topp-10
gap så redaktør vet hva som bør skrives.

Anbefalt rytme:
- Ukentlig: gå gjennom topp-10 gap, opprett/rediger artikler.
- Ved hver større KB-endring: kjør `helpdesk-agent-evals` for å se at
  ingen regresjon på eksisterende saker.

## Konvensjoner

- **Multi-tenant**: alle queries scoper på `tenant_id`. Runner henter
  ticket via `tenantId`+`ticketId`, aldri på `ticketId` alene.
- **ØRE**: alle beløp i tools og dashboard er ØRE. Bruk
  `formatCurrency()` i UI.
- **Audit**: hver tool-kjøring logges. Reviewer-godkjente HITL-kall
  bruker `actorUserId` så vi vet hvem som autoriserte.
- **AI-budget**: `runTemplate` går allerede via `aiBudget`/`callAI`,
  så token-kost er per-tenant budsjettert.
- **Eval-suite**: nye prompt-versjoner eller tool-endringer kjøres mot
  `helpdesk-agent-evals/` før deploy.
