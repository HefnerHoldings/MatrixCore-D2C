# Drift-varsling og overvåking

## What & Why
Driftsansvarlig trenger proaktive varsler og drilldown når noe feiler — i dag må de jakte i logger. Denne tasken bygger varsel- og historikk-flyten for drift-alarmer.

## Done looks like
- Slack/e-post-varsel sendes når en drift-terskel brytes.
- Dashbordet viser historikk over driftsalarmer (når, hva, status, kvittering).
- Driftsansvarlig varsles automatisk når sync-feilraten stiger.
- Drift kan drille seg ned i feilede synker direkte fra trendgrafen.

## Out of scope
- Nye eksterne overvåkings-systemer (PagerDuty osv.).

## Steps
1. **Alarm-kanaler** — Resend/e-post + Slack-webhook med konfigurerbar terskel og rate-limit.
2. **Alarm-historikk** — Tabell + UI som logger hver alarm, hvem som bekreftet, og resultat.
3. **Sync-feilrate-monitor** — Beregn rate, trigger alarm ved overskridelse.
4. **Drilldown fra graf** — Klikkbar trendgraf som åpner liste over feilede synker i perioden.

## Relevant files
- `server/scheduler/`
- `client/src/pages/admin/drift/`

## Dekker forslag
#80, #81, #84, #85
