# Pause og gjenoppta abonnement

## What & Why
Kunder som vurderer kansellering burde få muligheten til å pause i stedet. FastSpring har dette som first-class funksjon (1–10 cycles, auto-resume). MatrixCORE har ingen `paused`-status og ingen resume-logikk. Pause reduserer cancel-rate og gir kunden tid uten å miste abonnementet.

## Done looks like
- Ny `paused` verdi i `MEMBERSHIP_STATUSES` i `shared/schema/membership.ts`.
- Nytt `resumeAt`-felt (timestamp) på abonnement-tabellen.
- Admin kan pause/resume et abonnement fra subscription-detalj-siden, med felt for antall billing-sykler (1–10) eller fast dato.
- Kunden kan pause og resume via `/min-side` sin abonnement-oversikt.
- Scheduler-jobb sjekker daglig for abonnement med `paused`-status der `resumeAt` er passert, setter status tilbake til `active` og kjører fornyings-flyten.
- Dunning-scheduleren hopper over abonnement med `paused`-status.
- `subscription.paused` og `subscription.resumed` finnes som interne hendelsestyper i `subscription_dunning_notifications`-tabellen for audit-spor.
- Dersom kunden forsøker å kansellere et aktivt abonnement, viser selvbetjenings-flyten "Vil du heller pause?" som første alternativ (soft cancel-flow).

## Out of scope
- Eksternfacing webhook-events til tredjeparts-systemer (ventes til Subscription Event Ledger er på plass).
- Pause-konfigurasjon per plan (global on/off er tilstrekkelig i første omgang).

## Steps
1. **Schema** — legg til `paused` i statuslisten og `resumeAt`-kolonnen på abonnement-tabellen; kjør db:push.
2. **Scheduler-jobb** — ny jobb i `server/scheduler/` som henter `paused`-abonnement med forfalt `resumeAt` og kaller `resumeSubscription()`; bypass dunning for `paused`-status.
3. **Backend API** — endepunkter `POST /api/admin/subscriptions/:id/pause` og `/resume` med validering av sykler/dato; tilsvarende for kundeportalen `POST /api/customer/subscriptions/:id/pause`.
4. **Admin UI** — Pause/Resume-knapper med modal (velg sykler eller dato) på subscription-detalj-siden.
5. **Kundeportal** — Pause-alternativ i avmeldingsflyten på `/min-side`; vis "Pauset til [dato]"-badge på aktive pauser.

## Relevant files
- `shared/schema/membership.ts`
- `server/services/subscription-actions.ts`
- `server/services/subscription-dunning.ts`
- `server/scheduler/index.ts`
- `client/src/pages/min-side/`
