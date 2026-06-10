# AI-helpdesk-agent som løser saker

## What & Why
Vi har helpdesk-skjemaet, Orb Realtime (voice), pm-agent/signals/helpdesk og en CSAT-loop, men vi mangler det som Intercom Fin, Gorgias Auto og Decagon vinner på: en agent som faktisk leser kunnskapsbasen, identifiserer hva kunden vil, utfører handlingen (refunder, oppdater leveringsadresse, snu en abonnements-pause) og lukker billetten — målt på *deflection-rate*, ikke samtale-volum.

For et DTC-merke er dette den største driftskostnads-besparelsen i 2026: 50 %+ av tickets kan løses uten menneske hvis agenten har trygge verktøy, leser KB, og har en HITL-kø for destruktive handlinger.

Vi skal bygge dette som en utvidelse av eksisterende helpdesk-modul — ikke en ny agent — slik at Kaptein, Orb og PM-agent fortsatt deler samme tool-registry og observability.

## Done looks like
- Når en ny ticket kommer inn (e-post, chat, sosial DM) leser agenten ticketens innhold + kunde-profilen + ordre-historikken og foreslår enten et svar, en handling, eller eskalering.
- Agenten har et tydelig tool-registry med verktøy: `searchKnowledgeBase`, `getOrder`, `refundOrder`, `updateShippingAddress`, `pauseSubscription`, `resumeSubscription`, `issueGiftCard`, `escalateToHuman` — hvert verktøy med tydelig schema, autorisasjons-sjekk og audit-log.
- Destruktive verktøy (refund, gift-card > X kr, address-change på sendt pakke) går i en HITL-kø der en menneskelig agent godkjenner med ett klikk; ikke-destruktive verktøy kjører direkte.
- Admin ser deflection-rate per uke (tickets løst uten menneske / totale tickets), gjennomsnittlig response-tid, kunde-tilfredshet etter agent-håndterte saker, og kost per ticket (token-bruk × pris).
- SLA-policy-engine: admin definerer SLA per kanal/segment ("VIP-kunder svar < 30 min, alle < 4 t"); brudd trigger varsel og auto-eskalering.
- Sentiment-deteksjon på inngående melding ruter sinte kunder direkte til menneske (ikke agent), uavhengig av deflection-mål.
- Agenten leser fra en strukturert KB som admin vedlikeholder (versjonert, søkbar, gruppert per språk/front); når agenten ikke finner svar logges "KB-gap" så admin ser hva som mangler.
- Alle agent-handlinger ligger i audit_logs med tool, input, output, actor=`ai:helpdesk-agent`, og kobling til ticketen.

## Out of scope
- Ny channel-integrasjon (vi bruker eksisterende e-post + chat + sosial DM-webhooks).
- Stemme-agent (Orb Realtime fortsetter som separat agent — men deler tool-registry).
- Multilingual translation av KB-artikler — egen task.
- ML-trening av eget intent-classification-modell — vi bruker Claude/GPT-4o.
- Migrasjon av eksisterende manuelle macroer — fortsetter parallelt inntil agenten dekker case-volum.

## Steps
1. **Tool-registry og autorisasjonsgrense** — Sentralt `agent_tools/`-modul med Zod-skjema per verktøy, autorisasjons-sjekk (agent kan ikke refundere mer enn ordrebeløp, ikke endre allerede-sendt-pakke uten HITL), audit-logging via eksisterende `audit_logs`. Gjenbrukes av Kaptein, Orb og helpdesk-agenten.
2. **Knowledge-base-modul** — Ny `kb_articles`-tabell (tittel, kropp, språk, front-scope, tags, versjon, embedding for søk), admin-UI for redigering, og en `searchKnowledgeBase(query, lang, frontId)`-tool som returnerer topp-N treff med score. Bruk pgvector hvis tilgjengelig, ellers Typesense-mønsteret fra eksisterende søk.
3. **Helpdesk-agent runner** — Tjeneste som lytter på nye tickets via eksisterende ticket-event-buss, henter kontekst (kunde-profil, ordrer, KB-treff), kjører Claude/GPT-4o-loop med tool-registry, og enten svarer, utfører handling eller eskalerer. Bak `HELPDESK_AGENT_ENABLED`-flag, default av per tenant.
4. **HITL-kø for destruktive handlinger** — Ny `agent_actions_pending`-tabell og admin-UI som lister forslåtte destruktive handlinger med kontekst, godkjenn/avvis-knapp, og time-to-expire (auto-avvis etter 24 t). Godkjent → kjør verktøy + lukk ticket. Avvist → eskalering til menneske.
5. **SLA-policy-engine** — Admin-UI for å definere SLA-regler per kanal/segment; bakgrunns-job som scanner åpne tickets, varsler ved brudd og auto-eskalerer. Wir inn i Driftsko-konsoll for sentral observability.
6. **Sentiment-gate og safe-mode** — Sentiment-klassifisering på inngående melding via OpenAI moderation + en liten Claude-prompt; sinte/sårbare meldinger ruter direkte til menneske selv om agenten ville hatt en handling. Kill-switch per tenant ("pause AI-svar") + globalt "safe-mode" som tvinger HITL på alle handlinger.
7. **Deflection-dashboard og kost-observability** — Ukentlig dashboard i admin med deflection-rate, CSAT etter agent-håndtering, gjennomsnittlig løse-tid, token-kost per ticket, KB-gap-liste (queries hvor agenten ikke fant svar). Alarmer hvis deflection-rate faller under terskel eller kost per ticket går over budsjett.
8. **Eval-suite** — Et `helpdesk-agent-evals/`-katalog med 30-50 historiske tickets som "regresjons-test" — kjøres ved hver prompt-/tool-endring så vi ser kvalitets-drift før deploy.
9. **Dokumentasjon** — `docs/architecture/27-helpdesk-agent.md` med tool-katalog, autorisasjons-matrise, HITL-flyt, KB-vedlikeholds-runbook og hvordan deflection måles.

## Relevante arkitektur-konvensjoner
- Tool-registry må gjenbrukes — ikke parallell registry for ulike agenter.
- All AI-bruk går via `ai-budget`-vakt så token-kost er budsjettert per tenant.
- HITL-kø respekterer RLS — agent ser aldri tickets fra annen tenant.
- KB er front-scopet (en KB-artikkel kan være global, brand-spesifikk eller front-spesifikk).

## Relevant files
- `shared/schema/helpdesk.ts`
- `shared/schema/ai-prompts.ts`
- `server/routes/helpdesk-admin.ts`
- `server/routes/helpdesk-extensions.ts`
- `server/routes/webhooks-helpdesk.ts`
- `server/routes/webhooks-social-dm.ts`
- `server/routes/storefront-chat.ts`
- `server/routes/storefront-chat-widget.ts`
- `server/services/pm-agent/signals/helpdesk.ts`
- `server/services/customer-ai-insights.ts`
- `server/services/ai-budget.ts`
- `server/services/ai-prompts-store.ts`
- `server/services/survey-ai-assistant.ts`
- `server/services/notifications/driftsko-alerts.ts`
- `docs/architecture/09b-customer-360-and-review.md`
