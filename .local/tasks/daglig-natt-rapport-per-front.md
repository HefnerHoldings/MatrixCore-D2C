# Daglig "natt-rapport" per front

## What & Why
Mye verdifull data finnes allerede i `automation_runs`, `schedule_runs`, `aiPulse` og kvalitets-aggregeringene, men admin må logge inn og klikke seg gjennom flere flater for å se hva som skjedde i natt. Vi gjenbruker samme e-post-motor som novelty-varselet for å sende én daglig oppsummering per front, og lar partnere abonnere på sin egen versjon med én bryter.

## Done looks like
- En ny daglig jobb i scheduler-en kjører kl. 06:00 Oslo og bygger én rapport per aktiv front.
- Rapporten inneholder: nye auto-publiserte artikler (med score), ad-studio-render-jobber (ok/feil), flow-kjøringer (totalt + feilet), topp 3 hypoteser fra autopilot-en, røde varsler (kvalitet, lager, betaling, fraud).
- Sendes til admin-e-post per front; partnere kan abonnere via en ny bryter i portal-bruker-administrasjonen og får sin egen versjon med kun det de har modul-tilgang til.
- En kopi lagres i `automation_runs` slik at admin kan se historikk og åpne rapporten i admin uten e-post.
- Rapporten viser ærlig "ingenting å rapportere" hvis perioden var rolig — ingen falske positive sammendrag.

## Out of scope
- Ukentlig eller månedlig rapport — kun daglig.
- Push/SMS-versjon — kun e-post.
- Konfigurerbar terskel per felt — bruker eksisterende terskler i `pipeline_settings`.

## Steps
1. Bygg en aggregator som samler de 5 datakildene per front for siste 24t.
2. Legg jobben inn i `runDailyTasks` med samme cooldown-mønster som novelty-quality-alerts.
3. Render rapport som HTML-e-post med samme stil som eksisterende admin-mailer; lagre kopi som automation-run-rad.
4. Legg en av/på-bryter for hver portal-bruker i admin-flaten for portal-brukere.

## Relevant files
- `server/scheduler/index.ts:316-389`
- `server/scheduler/novelty-quality-alerts.ts`
- `server/email.ts`
- `server/routes/portal.ts:470-700`
- `client/src/pages/admin/_shell/InnholdsAutomatikk.tsx`
