# Komplett svindel- og tracking-firewall-administrasjon

## What & Why

Ditt Produkt har allerede komponentene for å hindre at svindel-ordre forurenser tracking-data hos Meta / Google / TikTok / GA4 — men de er bare halvveis sammenkoblet, og admin har ingen reell kontroll over dem:

- `TrackingDispatcher.fire()` finnes (`server/services/tracking-dispatcher.ts`) som sentral guard for ALLE purchase-pixel/CAPI-events, men **har null kallere i koden**. Pipeline setter `tracking_gate_status`, men purchase-events sendes uansett ikke gjennom dispatcheren — så gate-en er i praksis åpen.
- `pending_tracking_queue` + `discarded_tracking_log` + `flushApprovedTracking()`-cron eksisterer, men det finnes ingen admin-UI for køen, ingen filtrering, ingen audit-visning.
- `gateStatusForScore()` bruker hardkodede terskler (61 = pending_review, 91 = rejected). Admin kan ikke justere uten kode-deploy.
- `composite_fraud_score`-formelen er skjev: anomaly-vekten er 10 %, men `anomalyScore` er konstant 0 — så scorer er systematisk for lave (10 % død vekt).
- `SvindelSenter.tsx` har hardkodede regel-toggles uten `onClick`, døde Tillat/Avvis-knapper, og ingen kobling til pending-tracking-køen.
- Ingen admin-side viser hvilke kanaler (Meta CAPI / Google EC / TikTok / GA4) som er gated, hvor mange events som er holdt tilbake/forkastet siste 7d, eller hvilke ordre som ble reversert.

Resultatet: ad-plattformene kan i dag motta purchase-events fra fraud-ordre, optimaliseringsalgoritmene deres trener på falske konverteringer, ROAS blir misvisende, og admin har ingen kontroll. Dette tasket bygger den komplette, sammenkoblede løsningen.

## Done looks like

**Garantert dispatcher-coverage**
- Hver eneste purchase-pixel/CAPI-call i kodebasen går gjennom `TrackingDispatcher.fire()`. En lint-/test-regel feiler hvis noen prøver å kalle Meta/Google/TikTok-SDK-er direkte med en `orderId`.
- Test bekrefter at `score=70`-ordre ikke fyrer Meta CAPI før admin godkjenner; `score=95`-ordre fyrer aldri uansett.

**Admin-side: Tracking-firewall (ny seksjon i Svindel-senter)**
- Liste over events i `pending_tracking_queue` med kolonner: ordre, score, kanal (meta/google/tiktok/ga4), event-kind, alder, gate-grunn.
- Per-rad: Godkjenn / Avvis / Vis ordre. Bulk-velg + "Godkjenn N valgte" / "Avvis N valgte".
- Filtre: kanal, score-bånd (61–75 / 76–90 / 91+), alder (<1t / <24t / >24t), front (multi-front).
- "Forkastede events siste 7d" — egen fane som leser `discarded_tracking_log` (audit, ingen handling).
- Auto-discard etter X dager (konfigurerbart) for events som blir hengende i kø.

**Konfigurerbare terskler og regler**
- `system_settings.fraud_thresholds` — admin kan endre `review_band_min` (default 61) og `final_block_score` (default 91) per front via UI; endringer logges.
- `system_settings.fraud_rules` — én rad per regel (IP-blokkering, 3DS-terskel, adresse-match, brute-force, høy-risiko-land-liste). UI viser toggles som faktisk lagres og leses av pipeline.
- `system_settings.tracking_firewall_channels` — liste over kanaler som er underlagt firewall (default alle), per front.

**Kobling til ML-treneren**
- Når admin trykker "Tillat" på en `fraud_held`-ordre, opprettes en `behavioral_label` med `label = safe`, `source = admin_override`. Når admin trykker "Avvis", `label = fraud`. Trener plukker det opp ved neste batch.

**Anomali-vekt fix**
- Enten implementer enkel z-score-anomali (dwell-tid + IP-velocity vs. front-baseline 30d), ELLER normaliser vektene til `{ rules: 0.45, supervised: 0.40, signatures: 0.15, anomaly: 0 }` til ekte anomali er på plass. Velg det som er raskest å levere stabilt.

**Audit & observability**
- `fraud_decisions`-tabell: hver Tillat/Avvis/Eskaler-handling logges (orderId, adminId, action, oldStatus, newStatus, reason, scoreAtTime, timestamp).
- KPI-kort på Svindel-senter: "Events i kø", "Forkastet 7d", "Falsk-positiv rate 30d" (admin-overrides / total fraud_held).
- Sparkline (eksisterende `Sparkline` i `_shell.tsx`) for daglig blokkert-volum.

**Wiring av eksisterende døde knapper i Svindel-senter**
- Tillat / Avvis / Bestrid på risiko-kø-radene kaller `POST /api/admin/orders/:id/fraud-decision` (ny endpoint som flipper `tracking_gate_status` via `approveOrderTracking`/`rejectOrderTracking` + skriver `fraud_decisions` + oppretter `behavioral_label`).
- Eksporter rapport → CSV-eksport av risiko-kø + decisions siste N dager.
- Ny svindel-regel → dialog som skriver til `system_settings.fraud_rules`.

## Out of scope

- Identity-graph-visualisering (egen drawer) — løftes til separat task.
- Cross-front fraud-deteksjon (chip "også sett på front X") — separat task.
- AI-genererte insights i `AiInsightRow` (gpt-4o-mini-cache) — separat task.
- Burst-varsler via Resend/Twilio — separat task.
- Per-PSP-toggles per front (Vipps/Klarna front-spesifikt) — separat task.
- Churn-risiko-drawer (egen kontekst, ikke fraud) — separat task.

## Steps

1. **Audit dispatcher-coverage og tett hull** — Søk gjennom hele `server/` for direkte purchase-pixel/CAPI-kall (`fbq purchase`, `sendFacebookEvent`, `uploadEnhancedConversion`, `sendTikTokEvent`, GA4 measurement protocol). Rut alle gjennom `TrackingDispatcher.fire()`. Skriv en vitest-regel som feiler hvis nye direkte kall introduseres.

2. **Konfigurerbare fraud-terskler og -regler i database** — Bygg `system_settings.fraud_thresholds` og `system_settings.fraud_rules` (per front). Migrer hardkodede tall fra `checkout-pipeline.ts` (`FINAL_BLOCK_SCORE`, `REVIEW_BAND_MIN`) og fra `gateStatusForScore` til lookup. Eksponer GET/PATCH-endepunkter for admin.

3. **Anomali-vekt fix** — Velg én av to: (a) implementer minimal z-score-anomali basert på 30-dagers front-baseline, eller (b) normaliser composite-vektene til 100 % uten anomali. Lever det enklest stabile valget. Test bekrefter at `composite_fraud_score`-distribusjonen ikke skjevvris.

4. **Fraud-decisions audit-tabell + endpoint** — Ny tabell `fraud_decisions`. Ny endpoint `POST /api/admin/orders/:id/fraud-decision` som tar `{ action: "approve" | "reject" | "escalate", reason?: string }`, kaller riktig dispatcher-funksjon, oppdaterer `orders.status`, skriver `fraud_decisions`, og oppretter `behavioral_label` når `action ∈ {approve, reject}`.

5. **Tracking-firewall admin-UI** — Ny seksjon i `SvindelSenter.tsx`: liste over `pending_tracking_queue` med filtre (kanal, score-bånd, alder, front), bulk-aksjoner, og separat "Forkastede"-fane. Bruker eksisterende `approveOrderTracking`/`rejectOrderTracking`. Inkluderer auto-discard-konfig.

6. **Wire eksisterende UI-elementer i Svindel-senter** — Erstatt hardkodede toggle-lister med data fra `fraud_rules`-endepunktet. Wire Tillat/Avvis/Bestrid på risiko-kø-radene til `/fraud-decision`. Wire "Eksporter rapport" til CSV. Wire "Ny svindel-regel" til dialog som skriver til `fraud_rules`. Wire toggle-`onClick` så regel-endringer faktisk lagres.

7. **KPI-kort, sparkline og falsk-positiv-rate** — Legg til "Events i kø", "Forkastet 7d", "Falsk-positiv rate 30d" som KPI-er øverst. Sparkline for daglig blokkert-volum siste 30d. Beregnes fra `fraud_decisions` + `pending_tracking_queue` + `discarded_tracking_log`.

8. **i18n + tester** — Alle nye tekster i `nb.json` og `en.json` under `_shell.fraud.*`. Vitest dekker: dispatcher rutes, gate-thresholds leses fra DB, decision-endpoint oppdaterer alle 3 tabeller atomisk, bulk-approve handler N events, anomali-vekt-fix er stabil. Subsumerer (og erstatter) Task #236 — denne planen dekker hele approve/reject-flyten samt resten.

## Constraints

- **Pris-felter er ØRE i DB** — bruk `formatOreAsKr()`, ikke `formatNok()`, for alle order-value-visninger (per `replit.md` Gotcha).
- **Admin-i18n bruker dot-syntaks**, ikke `ns:key` (per Task #1757). Nye nøkler under `_shell.fraud.*`.
- **DB-skjema-endringer** må gjøres via Drizzle + `npm run db:push -- --force`. `orders` har ikke `updatedAt`-kolonne.
- **Test-DB-guard** i `scripts/run-tests.sh` — integrasjonstester må ikke skrive til dev-DB.
- **NerveShell-scope** — alle admin-CSS skal være innenfor `.admin-nerve-scope`; ikke lekk til luxury-storefront-temaet.

## Relevant files

- `server/services/tracking-dispatcher.ts`
- `server/routes/checkout.ts:411-425`
- `server/routes/tracking.ts`
- `server/routes/ad-tracking.ts`
- `server/routes/admin-tracking-config.ts`
- `server/routes/conversion-config.ts`
- `server/services/checkout-pipeline.ts`
- `server/services/behavior-engine/index.ts:94`
- `server/services/behavior-engine/composite.ts:23`
- `shared/schema/checkout.ts:381-422`
- `shared/schema/orders.ts`
- `client/src/pages/admin/_shell/SvindelSenter.tsx`
- `client/src/pages/admin/_shell/FraudProfiles.tsx`
- `client/src/pages/admin/_shell/FraudSignatures.tsx`
- `client/src/hooks/useAdminApi.ts`
- `client/src/i18n/locales/nb.json`
- `client/src/i18n/locales/en.json`
