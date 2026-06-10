# Scheduler — smartere oppgavefordeling

## What & Why
Quick tasks kjører hvert 5. minutt, men mange av dem (dropout-analyse, modellretrening, audience-sync, ad-data-påminnelser) har interne tidsguards som bare lar dem kjøre én gang per dag eller uke. De kalles 288 ganger om dagen for å kjøre 1 gang. Selv om `Promise.allSettled` nå kjører dem parallelt, genererer de unødvendig overhead.

## Done looks like
- Daglige oppgaver (dropout-analyse, audience-sync, ad-data-påminnelser) kjøres én gang per dag via full pipeline, ikke hvert 5. minutt
- Ukentlige oppgaver (modellretrening, hypothesis-loop-closing) kjøres kun én gang per uke
- Quick tasks (5 min) inneholder kun ekte high-frequency oppgaver: publisering, Orb watcher, abandoned carts, conversion retry, review requests
- Scheduler-logging viser tydelig hvilke oppgaver som faktisk kjørte vs. ble hoppet over

## Out of scope
- Ekstern cron-infrastruktur — beholder intern scheduler
- Endring av selve oppgavelogikken

## Tasks
1. **Kategoriser oppgaver** — Del opp nåværende `runQuickTasks` i tre nivåer: high-frequency (5 min), hourly, og daily/weekly.
2. **Flytt daglige oppgaver** — Flytt dropout-analyse, audience-sync, ad-data-påminnelser, og experiment-check til en daglig kjøring i `runScheduler` med tidspunkt-guards.
3. **Flytt ukentlige oppgaver** — Flytt modellretrening og hypothesis-loop-closing til en ukentlig blokk.
4. **Forbedret logging** — Logg kun oppgaver som faktisk kjører, ikke de som hoppes over.

## Relevant files
- `server/scheduler/index.ts:169-207`
- `server/scheduler/ecommerce-jobs.ts`
- `server/scheduler/content-pipeline.ts`
- `server/scheduler/marketing-jobs.ts`
