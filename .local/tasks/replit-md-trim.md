# Trim av `replit.md` uten å miste kunnskap

## Bakgrunn

`replit.md` er nå 205 linjer / >8000 tokens og blir trunkert i agent-konteksten — det betyr at jeg som agent jobber med ufullstendig oversikt akkurat når jeg trenger den. Samtidig inneholder fila ekte, kritisk kunnskap (ØRE-konvensjon, `orders` mangler `updated_at`, fail-closed-policyer, multi-tenant-bootstrap-rekkefølge) som ALDRI må forsvinne.

`docs/architecture/gotchas-archive.md` finnes allerede (61 linjer) som dedikert plass for task-spesifikk historikk. Vi bygger videre på den — ingen nye filer.

## Mål

1. `replit.md` < 4000 tokens (≈ 100 linjer) — alltid synlig i kontekst-vinduet
2. Null tap av faktisk informasjon — alt som flyttes skal være søkbart i `gotchas-archive.md` med samme task-ref
3. Hver kritisk konvensjon er fortsatt i `replit.md` med min. en setning + peker
4. `replit.md` skal være lettlest for et menneske som setter opp prosjektet for første gang, ikke en historiebok

## Kategorisering av eksisterende innhold

Hver eksisterende seksjon klassifiseres i én av fire grupper:

### A. BEHOLD som-er (kjernen)
- Tittel + project-beskrivelse (linje 1-5)
- Run & Operate (linje 7-13)
- Stack (linje 28-35)
- Architecture decisions, 5 punkter (linje 59-65)
- User preferences (linje 84-87)
- Pointers (linje 189-204)

### B. TRIM (behold tema, kort ned innhold)
- **Environment variables** (linje 15-26): grupper i tabell uten å kommentere hver. Detaljer (fallback-rekkefølge, primær config-sted) flyttes til arkivet under "Env-vars med config-fallback".
- **Where things live** (linje 37-57): behold topp-nivå (`client/`, `server/`, `shared/`, `artifacts/`, `migrations/`). Drop fil-spesifikke pekere (`server/services/multi-tenant-bootstrap.ts` osv.) — disse er åpenbare ut fra navn eller dekkes av Pointers.
- **Product** (linje 67-82): kort ned 14 bullets til 4-5 grupper (E-handel, AI/innhold, Marketing, Drift). Full liste → docs/product-overview.md (ny fil) eller `docs/architecture/00-overview.md` om den allerede dekker det.
- **Drift** (linje 181-187): "Retention på telemetri-tabeller"-paragraffen er 1 stor blokk med 6 retention-policies. Flytt detaljene til arkivet, behold "Telemetri prunes nattlig — se archive for retention-default pr tabell".

### C. FLYTT i sin helhet til `gotchas-archive.md`
Disse er alle task-spesifikke implementasjons-notater som tilhører historisk arkiv. Hver flyttes med uendret tekst + opprinnelig task-ref:

| Seksjon | Linjer | Task-ref | Erstatningstekst i replit.md |
|---|---|---|---|
| Profit Engine Fase 2 | 103 | #2373 | "Margin-snapshot pr. ordre i `orders_actual_economics`. Se archive #2373." |
| Unified pricing-resolver | 102 | #2375 | "Unified pris-resolver bak `UNIFIED_PRICING_ENABLED`. Se archive #2375." |
| Tripletex-konnektor | 107 | #2376 | "Tripletex via session-token + idempotent `accounting_sync_log`. Se archive #2376." |
| Bambuser Live Shopping | 118 | #2379 | "Bambuser-adapter konfig pr. kanal — ingen globale env. Se archive #2379." |
| Orb-widget visuelle reaksjoner | 122-125 | — | "Visuelle Orb-reaksjoner går KUN via `orbEventBus.emit()`. Se archive 'Orb-widget'." |
| TikTok-publisher | 129 | #2378 | "TikTok-publisher i `tiktok-publisher.ts` — code 0 ≠ http 200. Se archive #2378." |
| Multi-tenant detalj-bullets 2-5 | 150-155 | #2294 | Behold bullet 1 (Hierarki) + bullet 6 (NB håndhevelse). Resten arkiveres. |
| Multi-front detalj-bullets 1+3 | 159, 161 | — | Behold bullet 2 (`STOREFRONT_ALLOWED_ORIGINS` fail-closed) + bullet 4 (default-front-fallback). |
| B2B kreditt-sjekk (hele blokken) | 164-172 | #2377 | "B2B kreditt-sjekk: aldri lagre nøkler i DB, fail-closed til `not_configured` i prod. Se archive #2377." |
| Konfigurerbare terskler | 174-179 | #2380 | "Fraud-terskel + frakt-vekt + Klaviyo-versjon i `system_settings`. Se archive #2380." |

### D. BEHOLD i `replit.md` som kritiske ALDRI-glem-konvensjoner

Disse er ikke task-historikk — de er aktive invarianter som hver agent-tur må kjenne:

- `orders` har INGEN `updated_at`
- Pris-felter er ØRE i DB (kort versjon: `_ore`-suffiks ⇒ ØRE; bruk `formatCurrency`)
- `npm run db:push -- --force` er kanonisk; ensure-only-objekter MÅ ligge i Drizzle (ellers droppes de)
- `ALLOW_DESTRUCTIVE_DB_PUSH=1` for kjent kosmetisk FK-rename + COALESCE-drift
- `CACHE_TRANSPORT=postgres-notify` i prod (ellers brytes payment event-bus)
- Twilio DLR fail-closed uten `TWILIO_AUTH_TOKEN`
- Vipps recurring krever `agreementId` i subscription-metadata
- Stripe: ikke pin `apiVersion`
- WooCommerce: env-vars er fallback, primær config i `sites`
- SSRF-vern; bypass-flagg for dev
- `ensureMultiTenantColumns()` MÅ kjøre FØR `ensureDefaultFront`
- `t("ns:key")` krever `useTranslation()` i scope; ikke i tester
- Test-DB-guard: `DATABASE_URL` må inneholde `test`/`ci`/`vitest`

## Mal for ny `replit.md`

```
# MatrixCORE
[2-3 setninger: hva er dette, hierarki, peker til multi-tenant-arkitektur]

## Run & Operate
[5 bullets — uendret]

## Environment variables
[gruppert tabell — Core / Storefront / Kommunikasjon / Frakt / Regnskap / Push / Ads / Admin]
[NB: detaljer om fallback-orden flyttet til archive]

## Stack
[6 bullets — uendret]

## Where things live
[6 topp-nivå dirs — uendret. Spesifikke filer fjernes.]

## Architecture decisions
[5 bullets — uendret]

## Product (oversikt)
[4-5 grupper, 1 linje hver. Full liste → 00-overview.md]

## User preferences
[2 bullets — uendret]

## Kritiske konvensjoner (ALDRI glem)
[Liste D over — ca 13 linjer]

## Pointers
[15 doc-pekere — uendret + nye for hver flyttet seksjon]

## Historiske gotchas
Se docs/architecture/gotchas-archive.md
```

Forventet størrelse: ≈ 90-100 linjer / ≈ 3500 tokens.

## Process

1. **T001**: Les hele `replit.md` + `gotchas-archive.md` på nytt for å sikre at klassifiseringen over fortsatt stemmer.
2. **T002**: Skriv ny `replit.md` etter mal over.
3. **T003**: Append til `gotchas-archive.md` i samme rekkefølge som de står i nåværende `replit.md`. Hver flyttet seksjon får:
   - Tydelig H2-overskrift med task-ref
   - Originalteksten 1:1 (ingen omskriving — vi taper informasjon hvis vi parafraserer)
   - Dato-stempel "Flyttet fra replit.md mai 2026"
4. **T004**: Verifiser ved grep at hver kritisk nøkkel fortsatt finnes i `replit.md`:
   ```
   ØRE | updated_at | CACHE_TRANSPORT | ALLOW_DESTRUCTIVE_DB_PUSH |
   ensureMultiTenantColumns | TWILIO_AUTH_TOKEN | agreementId |
   STOREFRONT_ALLOWED_ORIGINS | UNIFIED_PRICING_ENABLED |
   orbEventBus | sites-tabellen
   ```
5. **T005**: Verifiser at hver flyttet seksjon finnes i `gotchas-archive.md` ved grep på task-ref (`#2373`, `#2375`, `#2376`, `#2377`, `#2378`, `#2379`, `#2380`, `#2381`, `#2294`).
6. **T006**: Sett `replit.md` opp mot wc -l (forventet < 110) og estimert token-count.

## Acceptance

- [ ] `replit.md` < 110 linjer
- [ ] Ingen av disse strengene mangler i `replit.md`: `ØRE`, `updated_at`, `CACHE_TRANSPORT`, `ALLOW_DESTRUCTIVE_DB_PUSH`, `ensureMultiTenantColumns`, `TWILIO_AUTH_TOKEN`, `agreementId`, `STOREFRONT_ALLOWED_ORIGINS`, `orbEventBus`, `sites-tabellen`
- [ ] Hver task-ref (#2294, #2373, #2375, #2376, #2377, #2378, #2379, #2380, #2381) finnes i `gotchas-archive.md`
- [ ] Hver flyttet original-paragraf finnes ord-for-ord i arkivet (verifiser med diff på et utvalg)
- [ ] Pointers-seksjonen i `replit.md` viser fortsatt til alle relevante doks
- [ ] Bygg + dev-server starter rent etter endring (sanity)

## Risiko og motgift

- **Risiko**: Sletter ved et uhell en aktiv konvensjon ved trim.
  - **Motgift**: T004 grep-sjekk + T005 arkiv-sjekk i acceptance.
- **Risiko**: Et fremtidig task-spesifikt notat blir aldri lagt inn i arkiv-rutinen → vokser igjen.
  - **Motgift**: Legg til note i `replit.md` "Pointers"-seksjon: "Task-spesifikke notater hører hjemme i `gotchas-archive.md` — ikke i `replit.md`. Hold replit.md < 110 linjer."
- **Risiko**: Detaljene i environment variables-gruppen (fallback-rekkefølge per provider) er små men ekte — kan glemmes hvis bare navnet beholdes.
  - **Motgift**: Lag en kort "Env-vars med config-fallback"-tabell i arkivet som dokumenterer at WooCommerce, TikTok, Tripletex har primær config i DB-tabeller og hvilke tabeller.

## Out of scope

- Restrukturere `docs/architecture/`-filene
- Skrive ny `docs/product-overview.md` (om Product-listen viser seg å trenge mer plass enn 5 linjer kan dette gjøres i egen task)
- Endre noe av kode-konvensjonene som er beskrevet — kun dokumentasjons-flytting

## Avhengigheter

Ingen — ren dokumentasjon. Kan kjøres når som helst, gjerne mellom MVP-tasks for å frigjøre kontekst-budsjett.
