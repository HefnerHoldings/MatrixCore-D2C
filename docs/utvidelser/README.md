# Utvidelses-kategorier — full plan

Denne mappen inneholder en plan per strategisk utvidelses-kategori (A–I) fra `docs/utvidelsesmuligheter-backend.md`. Hver fil er en konkret implementasjons-plan med datamodell, kode-arkitektur, API-skisser, sprint-0-tasks og milepæler — ikke bare konsept-skisser.

## Filer

| # | Kategori | Fil | Linjer |
|---|---|---|---|
| A | Backend-as-a-Service | [`A-baas.md`](./A-baas.md) | 597 |
| B | Multi-channel salg | [`B-multi-channel-salg.md`](./B-multi-channel-salg.md) | 622 |
| C | PIM + DAM | [`C-pim-dam.md`](./C-pim-dam.md) | 462 |
| D | B2B-funksjonalitet | [`D-b2b.md`](./D-b2b.md) | 667 |
| E | Booking, events, tjenester | [`E-booking-events.md`](./E-booking-events.md) | 134 |
| F | Membership + paid community | [`F-membership.md`](./F-membership.md) | 536 |
| G | Søk + anbefalinger | [`G-sok-anbefalinger.md`](./G-sok-anbefalinger.md) | 467 |
| H | Customer Data Platform | [`H-cdp.md`](./H-cdp.md) | 584 |
| I | Helpdesk + live chat | [`I-helpdesk.md`](./I-helpdesk.md) | 586 |

(E er foreløpig på konsept-nivå — ikke prioritert i denne planleggingsrunden.)

## Avhengigheter mellom kategoriene

```
Multi-tenant fundament (tenants → orgs → brands → fronter)
        │
        ├─► A. BaaS  ──────────────────────► alle andre bruker dette API-laget
        │                                    (nøkler, scopes, rate-limit, webhooks, audit)
        │
        ├─► C. PIM/DAM ───────► B. Multi-channel salg (avhenger av rene produkt-data)
        │                  └─► G. Søk (indekserer fra PIM)
        │
        ├─► H. CDP ────────────► B. Multi-channel salg (audience-push)
        │                  ├─► F. Membership (brukes til personalisering)
        │                  ├─► G. Søk (personalisert ranking)
        │                  └─► I. Helpdesk (kunde-kontekst i ticket-sidebar)
        │
        ├─► D. B2B ─── (uavhengig modul, lever sammen med eksisterende e-handel)
        ├─► E. Booking ── (uavhengig vertikal-modul)
        ├─► F. Membership ── (egen vertikal, deler customer-graph)
        └─► I. Helpdesk ── (bruker A for inbound webhooks, H for kunde-kontekst,
                            Article Hub som kunnskapsbase, Orb-realtime for chat)
```

**Rekkefølge anbefalt:**

1. **A. BaaS** — fundament alle andre bygger på
2. **C. PIM/DAM** — uten ren produkt-master kan vi ikke gjøre B. Multi-channel
3. **H. CDP** — formaliserer kunde-laget vi alt har; lavt-hengende frukt
4. **G. Søk + anbefalinger** — synlig kundeverdi raskt, henter mye fra C + H
5. **D. B2B** — utvider eksisterende e-handel uten ny vertikal-risiko
6. **B. Multi-channel salg** — sterk avkastning, men avhenger av A + C
7. **I. Helpdesk** — best etter A + H, gir umiddelbar drift-verdi
8. **E. Booking** — egen vertikal, kan parallelliseres med F
9. **F. Membership** — egen vertikal, kan parallelliseres med E

## Leveranse-prinsipper på tvers

- **Multi-tenant by default**: hver tabell har `tenant_id`, hver permission-sjekk respekterer roller fra `shared/permissions.ts` og `docs/multi-tenant-arkitektur.md`.
- **Public API-først**: hver feature får først en BaaS-endpoint (kategori A), deretter admin-UI som klient mot egen API.
- **Audit-spor**: alle muterende kall logges i `audit_logs` med `tenant_id`, `acting_as_user_id`.
- **Idempotens**: alle muterende endepunkter krever `Idempotency-Key` (mønster: `accounting_sync_log` fra Tripletex #2376).
- **Ensure-only-objekter SKAL ligge i Drizzle-skjema** (destruktiv-drift-guard, #2381) — ingen `ensure*`-funksjoner som lager tabeller utenfor skjemaet.
- **ØRE-konvensjon**: pris-felter med `_ore`-suffiks lagres som heltall-øre. `formatCurrency(amountInOre, currency)`.
- **Webhooks utgående**: hver feature definerer sine event-typer som tenanter kan abonnere på.
- **Feature-flags per tenant**: ingen feature er på for alle automatisk; kjøres ut gradvis.
- **Pluggbar adapter-pattern**: kanaler, regnskap, kreditt, audience-destinasjoner og inbound-helpdesk-kanaler bruker alle samme grensesnitt-mønster.
- **Norsk hverdagsspråk** i admin-UI; tekniske termer kun i utvikler-API-doc.

## Hvordan lese hver fil

Hver kategori-fil følger samme 12-seksjons-struktur:

1. **Status pr. mai 2026** — hva som er levert, hva som gjenstår (oppdatert per task)
2. **Mål + verdi** — hvorfor vi bygger dette
3. **Funksjoner** — kategorien brutt ned i nummererte features (X1, X2, …)
4. **Datamodell** — Drizzle TS-skisser med tabell-/kolonne-navn, FK, indexes, `_ore`-suffiks, `tenant_id` på alt
5. **Kode-arkitektur** — eksakte filstier under `server/services/`, `server/routes/`, `client/src/`, `shared/schema/` + TS-funksjons-signaturer for kjerne-funksjoner + adapter-grensesnitt
6. **API-endepunkter** — markdown-tabeller for både public (`/api/storefront/v1/…`, `/api/public/v1/…`) og admin (`/api/admin/…`) med Zod-aktig request/response
7. **UI-overflater** — eksakte route-paths under `/admin/…`, komponent-filstier
8. **Avhengigheter** — kryss-kategori + tekniske eksterne (npm, integrasjoner)
9. **Sprint 0 — første konkrete tasks** — 5–8 tasks à 1–3 dager med tittel, beskrivelse, akseptanse-kriterier og filstier (klare for å legges direkte inn som project tasks)
10. **Milepæler** — MVP → V1 → V2 → V3 i tabell med ukes-estimat
11. **Risiko + åpne valg** — minst 5 punkter med tiltak/fallback
12. **Performance/skaleringsbudsjett** — latens-mål (P50/P95), throughput, lagrings-vekst-prognose
