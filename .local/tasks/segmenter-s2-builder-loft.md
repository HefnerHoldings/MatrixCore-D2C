# Segmenter S-2: Builder-løft, nye regler og listeside-filter

## What & Why
Segment-builderen mangler regler for tags, NPS, health-score, B2B (orgnummer/companyName), produkt-/kategori-kjøp, kohorter, NOT-operator og segment-eksklusjon. Live-preview skanner full base og kan låse UI på store kundebaser. Listesiden mangler filtrering, verdi-kolonne, lookalike-knapp, drift-varsel og overlapps-matrise. Dette steget løfter både builder og listeside, og inkluderer den nødvendige K-1-datamodell-utvidelsen for tags/NPS/health-score/B2B-felter på `customers`.

## Done looks like
- Builderen støtter nye regler: tags include/exclude, NPS-score, health-score, B2B (orgnummer, companyName, customerType), kjøpt-produkt(er), kjøpt-kategori(er), predicted_next_order_within_days, cohort_registration_month, lifetime_loyalty_tier.
- NOT-operator og "er IKKE i segment Z" fungerer i nøstede klynger.
- Live-preview bytter automatisk til estimat-mode når basen overstiger en terskel og viser "≈ 4.200 (estimert)".
- "Test mot kunde"-debug: søk opp en kunde og se per-regel match-status med begrunnelse.
- Mal-bibliotek med minst: Førstegangskjøper, VIP-utsatt for churn, Win-back kandidat, B2B-prospekt.
- Front-scope-velger øverst i builderen (default: alle fronter brukeren har tilgang til).
- Listesiden: filter-bar (kanal-sync, plattform, status, segment-type, fritekst), kolonne for AOV-multiple vs base, kolonne for "Brukt i" (kampanjer/flows), lookalike-knapp per rad, sync-fail-badge med klikk for siste feilmelding, drift-flagg når størrelse endret > X% siste 24t, bulk-sync på valgte rader, og overlapps-heatmap.

## Out of scope
- Materialisering, scheduler, audit (kommer fra S-1).
- Drawer-sammenligning vs base, trigger-konfig-UI, CSV-import/eksport (S-3).
- Klaviyo/TikTok/Snap/Pinterest (S-4).

## Steps
1. **K-1-datamodell-utvidelse** — Legg til `tags TEXT[]`, `nps_score`, `health_score`, `org_number`, `company_name`, `customer_type`, `lifetime_loyalty_tier` på `customers` (idempotent, nullable). Sikre at eksisterende admin-flater ikke knekker.

2. **FIELD_MAP-utvidelse + nye operatorer** — Utvid `segment-service.ts` sin FIELD_MAP og parser med de nye feltene, NOT-operator, og segment-eksklusjon (subquery mot `audience_segment_members`). Inkluder produkt-/kategori-kjøp via join mot ordre-linjer, og cohort_registration_month via `customers.created_at`.

3. **Estimat-mode + test-mot-kunde** — Når base > terskel: bruk `TABLESAMPLE`/sample-strategi og ekstrapoler. Lag debug-endpoint som tar customerId + rules og returnerer per-regel pass/fail med verdi-snapshot.

4. **Builder-UI** — Nye regel-typer i `SegmentBygger.tsx`, NOT-toggle på klynger, segment-eksklusjons-velger, estimat-badge i preview-panel, "Test mot kunde"-drawer, mal-bibliotek-modal, front-scope-velger.

5. **Listeside-løft** — Filter-bar, AOV-multiple-kolonne (snitt-AOV i segment / snitt-AOV i base), "Brukt i"-kolonne (slå opp i marketing-orchestration-flows og campaigns), lookalike-knapp som kaller eksisterende backend, sync-fail-badge, drift-flagg basert på 24t snapshot av `member_count`, bulk-sync-velger.

6. **Overlapps-matrise** — Egen seksjon nederst på listesiden: heatmap der hver celle viser % overlap mellom to segmenter (basert på `audience_segment_members` for materialiserte, on-demand for live).

## Relevant files
- `client/src/pages/admin/_shell/Malgrupper.tsx`
- `client/src/pages/admin/_shell/SegmentBygger.tsx`
- `server/services/segment-service.ts`
- `shared/schema/system.ts:296`
- `shared/schema/customers.ts`
