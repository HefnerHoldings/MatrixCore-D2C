# Interne abonnementer — detalj-drawer med alle endepunkt-handlinger

## Mål
Når kundeservice klikker på et abonnement i listen (fra abo-admin-01), skal det åpnes en drawer som viser ALT om abonnementet og lar saksbehandleren utføre alle støttede operasjoner.

## Scope
Bygg `AbonnementDetaljDrawer` som åpnes via URL-param (`?abo=<id>`) — samme mønster som `OrdreDetaljDrawer`.

### Innhold i drawer
1. **Header**: kundenavn, plan-navn, status-chip, MRR.
2. **Status-kort**: aktiv siden, neste fornying, periode-slutt, paused-until, cancel-at-period-end, antall fornyelser totalt.
3. **Plan-info**: navn, frekvens, gjeldende fase (av `subscription_plan_phases`), gjeldende lojalitetsnivå.
4. **Pris-kort**: grunnpris, gjeldende rabatt fra fase, `next_price_override` (hvis satt) — med "Sett engangspris"-knapp.
5. **Hendelseslogg**: scrollbar liste over `subscription_events` (nyeste først, med ikon + farge per `event_type`).
6. **Ordrer**: siste 20 ordrer fra abonnementet med beløp, dato, status.

### Handlings-knapper
- Pause (modal: velg "ubestemt" eller "frem til dato")
- Gjenoppta (kun synlig hvis pauset)
- Hopp over neste fornying (med bekreftelse)
- Si opp (modal: "umiddelbart" / "ved periodeslutt")
- Bytt plan (dropdown med alle aktive planer + bekreftelse)
- Endre neste-fornying-dato (datepicker)
- Sett engangspris (number input i øre)

Alle handlinger viser toast og oppdaterer drawer + listen via cache-invalidering.

## Hooks (legg til i `useAdminApi.ts`)
- `useInternalSubscription(id)` (henter `{ subscription, plan, events, orders }`)
- `useChangeSubscriptionPlan` (`{ newPlanId }`)
- `useSetNextBilling` (`{ date }`)
- `useOverrideNextPrice` (`{ amount }`)

## Akseptanse
- URL `/admin/nettbutikk/abo?abo=<id>` åpner drawer.
- Alle 8 handlingene treffer ekte endepunkter.
- Hendelseslogg oppdateres etter handling (ny rad i `subscription_events`).
- Lukke drawer fjerner URL-param.
- Tilbakeknapp i nettleser lukker drawer (samme mønster som order-drawer).

## Avhenger av
- abo-admin-01 (felles hooks, navigasjon fra liste)

## Filer som berøres
- `client/src/components/admin/AbonnementDetaljDrawer.tsx` (ny)
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx` (åpne fra liste)
- `client/src/hooks/useAdminApi.ts`
