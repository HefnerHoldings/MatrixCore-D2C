# Utvidelses-kategorier — full plan

Denne mappen inneholder en plan per strategisk utvidelses-kategori (A–H) fra `docs/utvidelsesmuligheter-backend.md`. Hver fil beskriver funksjonene, verktøyene/tjenestene vi skal sette opp, data-modell-skisser, integrasjons-punkter og leveranse-milepæler.

## Filer

| # | Kategori | Fil |
|---|---|---|
| A | Backend-as-a-Service | [`A-baas.md`](./A-baas.md) |
| B | Multi-channel salg | [`B-multi-channel-salg.md`](./B-multi-channel-salg.md) |
| C | PIM + DAM | [`C-pim-dam.md`](./C-pim-dam.md) |
| D | B2B-funksjonalitet | [`D-b2b.md`](./D-b2b.md) |
| E | Booking, events, tjenester | [`E-booking-events.md`](./E-booking-events.md) |
| F | Membership + paid community | [`F-membership.md`](./F-membership.md) |
| G | Søk + anbefalinger | [`G-sok-anbefalinger.md`](./G-sok-anbefalinger.md) |
| H | Customer Data Platform | [`H-cdp.md`](./H-cdp.md) |

## Avhengigheter mellom kategoriene

```
Multi-tenant fundament (tenants → orgs → brands → fronter)
        │
        ├─► A. BaaS  ──────────────────────► alle andre bruker dette API-laget
        │
        ├─► C. PIM/DAM ───────► B. Multi-channel salg (avhenger av rene produkt-data)
        │                  └─► G. Søk (indekserer fra PIM)
        │
        ├─► H. CDP ────────────► B. Multi-channel salg (audience-push)
        │                  └─► F. Membership (brukes til personalisering)
        │
        ├─► D. B2B ─── (uavhengig modul, lever sammen med eksisterende e-handel)
        ├─► E. Booking ── (uavhengig vertikal-modul)
        └─► F. Membership ── (egen vertikal-modul, deler customer-graph)
```

**Rekkefølge anbefalt:**

1. **A. BaaS** — fundament alle andre bygger på
2. **C. PIM/DAM** — uten ren produkt-master kan vi ikke gjøre B. Multi-channel
3. **H. CDP** — formaliserer kunde-laget vi alt har; lavt-hengende frukt
4. **G. Søk + anbefalinger** — synlig kundeverdi raskt
5. **D. B2B** — utvider eksisterende e-handel uten ny vertikal-risiko
6. **B. Multi-channel salg** — sterk avkastning, men avhenger av A + C
7. **E. Booking** — egen vertikal, kan parallelliseres med B
8. **F. Membership** — egen vertikal, kan parallelliseres med E

## Leveranse-prinsipper på tvers

- **Multi-tenant by default**: hver tabell har `tenant_id`, hver permission-sjekk respekterer roller fra `docs/multi-tenant-arkitektur.md`.
- **Public API-først**: hver feature får først en BaaS-endpoint (kategori A), deretter admin-UI som klient mot egen API.
- **Audit-spor**: alle muterende kall logges i `audit_logs` med `tenant_id`, `acting_as_user_id`.
- **Idempotency**: alle skapende endepunkter krever `Idempotency-Key`.
- **Webhooks utgående**: hver feature definerer sine event-typer som tenanter kan abonnere på.
- **Feature-flags per tenant**: ingen feature er på for alle automatisk; kjøres ut gradvis.
- **Norsk hverdag-språk** i admin-UI; tekniske termer kun i utvikler-API-doc.

## Hvordan lese hver fil

Hver kategori-fil følger samme struktur:

1. **Mål + verdi** — hvorfor vi bygger dette, hvilke kunder det åpner for
2. **Funksjoner** — bryter kategorien ned i konkrete features
3. **Verktøy + tredjeparts-tjenester** — hva vi installerer/integrerer mot
4. **Backend vi setter opp selv** — egne tjenester/moduler i `server/services/`
5. **Datamodell-skisse** — nye tabeller (Drizzle)
6. **Public API-endepunkter** — hva tenanter får tilgang til
7. **UI-overflater i admin** — hva som dukker opp i NerveShell
8. **Avhengigheter** — hva må være på plass først
9. **Milepæler** — leveranse i 3–5 steg fra MVP til ferdig
10. **Risiko + åpne valg** — hva som kan gå galt eller må avklares
