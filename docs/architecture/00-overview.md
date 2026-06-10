# Arkitektur — oversikt

Denne mappen dokumenterer multi-front-arkitekturen som ble lagt opp i
Task #222. Målet er å forklare *hvorfor* ting er slik, ikke bare *hva* —
slik at fremtidige endringer kan gjøres uten å bryte fundamentet.

## Forretnings-kontekst

Ditt Produkt / MatrixCore er bygd opp som **én bakside som tjener mange
fronter**. En "front" er en kunde-vendt forretningsenhet — en nettbutikk,
en landingsside, et partner-merke, en B2B-portal. Hver front kan ha sitt
eget domene, branding, firma-ID, MVA-nummer, tracking-piksler, e-post-
avsender og betalingsmetoder, men de deler samme:

- Kunderegister (cross-front fraud-graf)
- Ordreserver (med `frontId` per ordre)
- Innholdsmotor og AI-pipeline
- Admin-grensesnitt (Matrixcore-hub)
- Drift, overvåking og rapportering

## Dokument-kart

| Fil                                      | Tema |
| ---------------------------------------- | ---- |
| `00-overview.md` (denne)                 | Hvorfor og hvordan på høyt nivå |
| `01-multi-front.md`                      | Multi-front-modell, resolver, branding |
| `02-data-model.md`                       | Tabeller, relasjoner, indekser |
| `03-setup-wizard.md`                     | 10-stegs onboarding |
| `04-front-resolver.md`                   | Per-request-resolution + cache |
| `05-payment-architecture.md`             | Betalingsmetoder + invoices + events |
| `06-email-pipeline.md`                   | Email outbox + sender-profiler |
| `07-tracking-isolation.md`               | Per-front Meta/Google/GA4 |
| `08-fraud-cross-front.md`                | Hvorfor `customers` *ikke* har `frontId` |
| `09-platform-modes.md`                   | woo_only / hybrid / standalone |
| `10-migration-strategy.md`               | Backward compat + default-front backfill |
| `11-testing-and-rollout.md`              | Hvordan rulle ut nye fronter trygt |
| `14-front-vs-admin.md`                   | Kontrakt + decoupled storefront-deploy |
| `16-new-front-runbook.md`                | **Drift-runbook**: ende-til-ende sjekkliste for ny front |

## Sentrale prinsipper

1. **All per-front-konfig ligger i databasen.** Ingen `if (front === "x")`
   i komponenter eller routes. Branching gjøres via DB-oppslag i front-
   resolveren.
2. **`customers`-tabellen får ALDRI `frontId`.** Kunder er globale på
   tvers av fronter. Dette er en forretningsregel for cross-front fraud-
   deteksjon (samme person prøver svindel på flere merker).
3. **Backward compat via default-front-backfill.** Eksisterende rader
   uten `frontId` får automatisk default-front-id ved oppstart.
4. **Setup-wizard er idempotent.** Kan kjøres på nytt når som helst.
   Status lagres i `system_settings.setup_progress` (jsonb).
5. **Plattform-modus styrer adferd.** `woo_only` (legacy), `hybrid`
   (overgang), `standalone` (full Matrixcore).

Se `01-multi-front.md` for resten av begrunnelsene.
