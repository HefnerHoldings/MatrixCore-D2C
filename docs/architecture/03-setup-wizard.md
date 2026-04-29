# Setup-wizard

10-stegs sjekkliste under `/admin/matrixcore/setup`. Definert i
`SETUP_STEPS` i `shared/schema/fronts.ts`. Status lagres i
`system_settings.setup_progress` (jsonb) som
`{ stepId: { done, skipped, completedAt, data } }`.

## Stegene

1. **company** — Standard firma-info (org.nr, MVA, adresse). Påkrevd.
2. **invoice** — Faktura-default (forfall, KID, purreregler). Påkrevd.
3. **accounting** — Regnskaps-eksport (Tripletex/Fiken/Visma). Valgfri.
4. **email** — E-post-avsender (Resend-domene). Påkrevd.
5. **sms** — SMS-avsender. Valgfri.
6. **credit** — Kreditt-/betalings-regler (default-metoder). Valgfri.
7. **fraud** — Svindel-policy (terskler, manuell review). Valgfri.
8. **tracking** — GA4 / Google Ads / Meta Pixel. Valgfri.
9. **platform** — Plattform-modus (`woo_only` / `hybrid` / `standalone`). Påkrevd.
10. **front** — Opprett første front. Påkrevd.

## API

- `GET /api/setup/health` — sjekkliste-status (offentlig, brukes av banneret).
- `GET /api/admin/setup/progress` — råverdier fra `setup_progress`.
- `POST /api/admin/setup/step/:id` body `{ done?, skipped?, data? }` — oppdater steg.
- `GET /api/admin/system-settings` / `PATCH /api/admin/system-settings` — bulk-redigering.

## Auto-deteksjon

Setup-helsen kombinerer manuell `done`-flagging med automatisk inferens:

- `company` ferdig hvis `company_profiles` har minst én rad.
- `email` ferdig hvis `email_sender_profiles` har minst én rad.
- `platform` ferdig hvis `platform_mode` er satt.
- `front` ferdig hvis det finnes en default-front.

Det betyr at om en admin har gjort jobben uten å trykke "marker ferdig",
blir steget likevel grønt.

## SetupBanner

Inline komponent i `_shell.tsx`. Henter `/api/setup/health` ved mount og
hver 5. minutt. Viser gul banner over `<main>` hvis
`requiredOutstanding > 0`. Lukkes per session via `sessionStorage`.
