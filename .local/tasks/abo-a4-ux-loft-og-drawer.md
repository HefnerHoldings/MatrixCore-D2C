# Abo UX-løft, MRR-bevegelse, churn-split og detalj-drawer

## What & Why
Abonnement-dashbordet viser MRR/ARR/churn-rate som flate tall, uten å skille voluntary fra involuntary churn (ledelsen tar feil beslutninger). Det finnes ingen MRR-bevegelses-graf (New / Expansion / Contraction / Churn-stacking), ingen kohortanalyse, ingen CLV-trend. Liste-fanen mangler bulk-handlinger (pause N abo, send retry-faktura, send vinn-tilbake). Tom-tilstand er flat — ny admin har ingen onboard-CTA. Det finnes ikke en abo-detalj-drawer på linje med Ordre-drawer, så admin må navigere til kunde-360 for å se historikk. Kampanje-resolveren har ingen A/B eller priority — første match vinner.

Saken løfter hele admin-UX uten å røre backend-grunnmuren (A1, A2, A3).

## Done looks like
- **MRR-bevegelses-chart**: stacked bar per måned (New / Expansion / Contraction / Churn). Backend aggregat-endepunkt + chart i `AbonnementsMotoren.tsx`.
- **Voluntary vs involuntary churn-split**: KPI-strip viser begge separat. Filterchip "Vis kun involuntary" på liste.
- **Kohortanalyse-tabell**: rader = start-måned, kolonner = retention M1, M3, M6, M12.
- **CLV-trend-widget**: linje-chart over CLV-snitt per måned (data finnes i `customers`-tabellen).
- **Abo-detalj-drawer**: ny komponent som speiler Ordre-drawer-mønsteret. Faner: Oversikt, Pris-historikk (les `plan_version_id`-kjeden fra A1), Hendelser (audit-tidslinje fra A3), Notater, Kommunikasjon. Prefetch på rad-hover.
- **Bulk-handlinger på liste**: rad-checkbox + flytende handlingsbar. Handlinger: Pause N dager, Avbryt med årsak, Send vinn-tilbake-tilbud, Eksporter utvalg.
- **Smart tom-tilstand**: hvis hele systemet er tomt, vis onboard-CTA (Opprett første plan, Importer fra Woo). Hvis filter-tomt, vis aktive filtre + "Nullstill".
- **Lagrede visninger**: navngitte filter-presets delt mellom admins (samme mønster som Ordre-T4).
- **A/B-test og priority i kampanje-resolver**: nye felt `priority` (int) og `weight` (int) på `subscription_campaigns`. Resolver velger høyest priority; deterministisk hash på `customer_id`/`anon_id` for split.
- **Abo-detalj fra Re-bestillings-invitasjoner**: vis konvertering pr. invitasjon-batch i Abo-fanen (ROI-måling som mangler i dag).
- **Hurtigtaster** (samme mønster som Ordre-T4): `j/k`, `enter`, `e`, `p` (pause), `/`.
- **ARIA-rydding** på custom-dropdowns (status-velger, kampanje-mappe).

## Out of scope
- Pris-/versjons-logikk (A1).
- Dunning-pipeline-widget (A2 — egen widget der).
- Backend-endringer ut over små aggregat-endepunkter og kampanje-priority-felt.

## Steps
1. **Aggregat-endepunkter** — `/api/admin/subscriptions/mrr-movement?months=12`, `/cohort-retention`, `/clv-trend`, `/churn-split`. Hold dem cache-bare med scheduler-fyllt cache (se SharedCache).
2. **MRR-bevegelses-chart** — Re-bruk `Bars`-komponenten som stacked, eller introduser ny `StackedBars`. Drill-ned-link til kunde-segment per bevegelse.
3. **Churn-split-KPI + filter** — Splitt `useChurnMetrics` til å returnere voluntary/involuntary separat. Filterchip på liste.
4. **Kohort-tabell** — Egen komponent + endepunkt. Heat-map-farger.
5. **CLV-trend** — Hent fra `customers.clv_value` aggregert per cohort-måned.
6. **Abo-detalj-drawer** — Ny komponent på linje med `OrdreDetaljDrawer.tsx`. Re-bruk audit-tidslinje fra Ordre-T5.
7. **Bulk-handlinger** — Rad-checkbox, flytende bar, bulk-progress-modal.
8. **Tom-tilstand** — `AboTomTilstand`-komponent som kjenner aktive filtre.
9. **Lagrede visninger** — Re-bruk samme `admin_saved_views`-tabell som Ordre-T4 (eller co-utvikle).
10. **Kampanje-priority + A/B** — Skjema-kolonner + UI for å sette `priority` og `weight`. Resolver-omskrivning.
11. **Re-bestillings-ROI-widget** — Aggregat: invitasjoner sendt vs. konverterte abo, per batch.
12. **Hurtigtaster + ARIA** — Global handler innenfor abo-siden; `?`-hjelpemodal.

## Relevant files
- `client/src/pages/admin/_shell/AbonnementsMotoren.tsx`
- `client/src/pages/admin/_shell/Abokampanjer.tsx`
- `client/src/hooks/useAdminApi.ts`
- `server/routes/subscriptions-admin.ts`
- `server/routes/subscription-campaigns.ts`
- `server/services/subscription-campaign-resolver.ts`
- `shared/schema/orders.ts:104-220`
