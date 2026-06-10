# Modul I — Helpdesk fullføres

## What & Why
Helpdesk MVP-1 (#2445) + KB (#2466) + CSAT-pakke (#2465/#2472/#2479/#2480/#2471/#2473) er levert. Gjenstående er live-chat-widget på storefront-fronter (utover admin-innboks), macros + svarmaler-bibliotek, eskalerings-regler på SLA-brudd, og integrasjon mot Instagram/Facebook DM.

## Done looks like
- Storefront-besøkende ser live-chat-widget; Orb svarer først, ulest melding routes til menneske med varsel.
- Agent kan sette inn svarmaler/macros med shortcut, redigere bibliotek pr. tenant.
- SLA-brudd eskaleres automatisk til neste nivå (agent → leder → admin) etter konfigurert tid.
- Innboksen mottar og besvarer DM-er fra Instagram og Facebook som vanlige tickets.
- Modul-kortet viser "Levert" for I.

## Out of scope
- Telefon-integrasjon (Twilio voice — eget løft).
- WhatsApp Business (separat lisens-modell).

## Steps
1. **Live-chat-widget på storefront** — Lett komponent i storefront-templates som åpner chat med Orb-førstelinje, escalerer til menneske via samme handoff som dagens admin-innboks.
2. **Macros + svarmaler-bibliotek** — Per-tenant bibliotek av maler med shortcut, søk og variabler (kundens navn, ordre-nr).
3. **Eskalerings-regler på SLA-brudd** — Konfigurerbar regel-motor (innen X min uten svar → varsle Y) med audit-logg.
4. **Instagram + Facebook DM-integrasjon** — Inbound-webhook fra Meta Graph API → ticket; reply skrives tilbake via samme API.
5. **Oppdater modul-katalogen** — Status "Levert".

## Relevant files
- `server/services/helpdesk/`
- `artifacts/storefront-royal-tan/src/` (widget-integrasjon)
- `docs/utvidelser/I-helpdesk.md`
- `client/src/pages/admin/_shell/matrixcore/backendModulesCatalog.ts`
