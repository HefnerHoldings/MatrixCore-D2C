# Ordre-liste UX-løft

## What & Why
Ordre-listen mangler bulk-handlinger (admin må åpne 50 drawere for å pakke 50 ordre), risiko-signalet `composite_fraud_score` er gjemt bak en valgfri kolonne, tracking-firewall-status (`tracking_gate_status`) er kun synlig i SvindelSenter, tom-tilstanden er kosmetisk og viser hardkodede eksempler i stedet for aktive filtre, kolonne-velgeren har ingen "tilbakestill", og det finnes ingen lagrede filter-presets eller hurtigtaster for daglig drift. Denne saken løfter selve liste-siden uten å røre drawer eller backend.

## Done looks like
- Rad-checkbox + flytende handlingsbar over tabellen som dukker opp ved seleksjon. Handlinger: Generer etiketter (bulk), Marker sendt, Eksporter utvalg som CSV, Bulk-refunder.
- Høyrisiko-rader (`composite_fraud_score >= 70`) får alltid synlig rød/gul venstre-kant + tooltip — uavhengig av kolonne-valg. Filterchip "Kun mistenkelige" øverst.
- Lite ikon i status-pillen når `tracking_gate_status` er `blocked` eller `queued`, med tooltip og dyplink til SvindelSenter.
- Tom-tilstanden viser hvilke filtre som er aktive + "Nullstill filtre"-knapp; hvis hele systemet er tomt, vis onboard-CTA.
- "Tilbakestill kolonner"-knapp i kolonne-velgeren.
- Lagrede visninger (navngitte filter-presets) delt mellom alle admins. Lagres i `system_settings` eller egen `admin_saved_views`-tabell.
- Hurtigtaster: `j/k` neste/forrige rad, `enter` åpne drawer, `e` eksporter utvalg, `s` marker sendt, `/` fokuser søk.
- SLA-timer per ordre (countdown på "skal pakkes innen") basert på SLA-konfig per front, vist som liten badge i status-cellen.
- Status-pill "warn" får tekstfarge mørk nok til å passere AA-kontrast.

## Out of scope
- Drawer-endringer (egen sak).
- CSV-eksport-streaming (ligger i backend-saken; bruk eksisterende endpoint mens den lages).
- Backend audit-log (egen sak).

## Steps
1. **Rad-seleksjon + handlingsbar** — Legg til checkbox-kolonne, "marker alle synlige", flytende bar med bulk-handlinger som kaller eksisterende endepunkter i loop (med konkurranse-cap). Bulk-progress-modal.
2. **Synlig fraud-flagg** — Venstre-kant-styling og filterchip; les `composite_fraud_score` direkte fra liste-payload.
3. **Tracking-gate-pill** — Lite ikon i status-cellen, tooltip + dyplink. Krever at liste-payload eksponerer feltet (allerede i schema).
4. **Smart tom-tilstand** — Refaktorer `OrdreTomTilstand.tsx` til å ta `activeFilters` som prop og rendre dem som chip-er + "Nullstill"-knapp.
5. **Kolonne-velger** — Legg til "Tilbakestill", `aria-haspopup`, `aria-expanded`, og `role="menuitemcheckbox"` på rader.
6. **Lagrede visninger** — Liten dropdown i toolbar for å lagre/laste/slette navngitte filter-presets. Backend-route for CRUD (kan være liten add-on i `system_settings`).
7. **Hurtigtaster** — Global keyboard handler innenfor Ordre-siden. Diskoverbar via `?`-hjelpemodal.
8. **SLA-timer** — Hent SLA-konfig per front, beregn `dueAt = createdAt + SLA`, vis countdown-badge med farge-kode.
9. **Kontrast-rydding** — Bytt status-pill-tekstfarger til amber-900 / rose-900 osv. Verifiser med kontrast-checker.

## Relevant files
- `client/src/pages/admin/_shell/Ordre.tsx`
- `client/src/pages/admin/_shell/OrdreTomTilstand.tsx`
- `client/src/hooks/useAdminApi.ts`
- `shared/schema/orders.ts`
