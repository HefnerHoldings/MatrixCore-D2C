# Multi-front-runbook og dokumentasjon

## What & Why
Dagens dokumentasjon i `docs/architecture/14-front-vs-admin.md` beskriver kontrakten godt, men det finnes ingen samlet "ny-front-runbook" som drift kan følge ende-til-ende. `replit.md` har heller ingen pekere til multi-front-flowen. Vi samler operasjonell kunnskap ett sted og oppdaterer replit.md så fremtidige agent-økter ikke trenger å re-utlede dette.

## Done looks like
- Ny fil `docs/architecture/16-new-front-runbook.md` som dekker hele flyten i sjekkliste-form: opprett front i admin → DNS → SSL → bygg storefront → Replit-deploy → CORS-allowlist → røyk-test → rollback-plan
- Alle env-variabler (`STOREFRONT_*`, `VITE_*`, `DNS_*`, `ACME_*`, `STOREFRONT_ALLOWED_ORIGINS`) er listet med default, hvor den settes, og konsekvens hvis den mangler
- `replit.md` har ny "Multi-front"-seksjon med pekere til runbook + 14-front-vs-admin
- En kort feilsøkings-tabell: "fronten viser default-front i stedet for min" → host-mapping; "checkout får CORS-feil" → STOREFRONT_ALLOWED_ORIGINS osv.
- Et eksempel-domene (storefront-demo-merke) gjennomgås konkret med faktiske curl-kommandoer

## Out of scope
- Kode-endringer (kun dokumentasjon)
- Oversetting til engelsk

## Steps
1. **Skriv runbook-fil** — `docs/architecture/16-new-front-runbook.md` med sjekkliste, env-tabell og feilsøking.
2. **Oppdater replit.md** — legg til "Multi-front"-pekere under Pointers + ny "Ny front"-undersksjon i Gotchas hvis noe må huskes.
3. **Cross-link** — oppdater `00-overview.md`, `01-multi-front.md` og `14-front-vs-admin.md` med lenker til runbooken.
4. **Eksempel-curl** — verifiser at de listede curl-kommandoene faktisk virker mot `storefront-demo-merke`-fronten i denne instansen.

## Relevant files
- `docs/architecture/00-overview.md`
- `docs/architecture/01-multi-front.md`
- `docs/architecture/14-front-vs-admin.md`
- `replit.md`
