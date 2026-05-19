# N. App marketplace + extensions

> Task #2764 — kategori N i `docs/utvidelsesmuligheter-backend.md`.
> Sikkerhets-policy: `docs/architecture/22-app-marketplace-policy.md`.

## Mål

Gjøre MatrixCORE utvidbar via tredjeparts-apper uten å kompromittere kjerne-plattformen. Tenanter installerer apper fra en katalog, gir dem spesifikke scopes mot tenant-data, og betaler app-utviklere via Stripe Connect med revenue-share til plattformen.

## Status (mai 2026)

**Sign-off klart, runtime gjenstår.** Policyen er signert ut av
sikkerhet, juridisk og finans 19. mai 2026 (Task #2791), og
`APP_MARKETPLACE_ENABLED=true` er satt i Secrets. Datalag og admin-skall
er live. Sandbox-runtime, Stripe Connect-utbetaling, iframe-extension-
points og theme-bundle-signering er nå unblocket og starter som steg 2–6
i Task #2764.

### Levert

- Sikkerhets-policy (`docs/architecture/22-app-marketplace-policy.md`).
- Datamodell: `marketplace_apps`, `marketplace_app_versions`, `marketplace_app_installations`, `marketplace_app_scope_grants`, `marketplace_app_ui_extensions`, `marketplace_theme_bundles`, `marketplace_app_payouts`.
- Admin-flate `/admin/matrixcore/app-marketplace` med katalog, installasjons-liste, scope-oversikt og theme-marketplace-fane.
- Feature-flag `APP_MARKETPLACE_ENABLED` (default OFF) som gater "Installer" og runtime-kall.
- Audit-spor: hver installasjon/scope-grant skrives til `audit_log`.

### Gjenstår (krever policy-sign-off)

1. Sandbox-runtime (V8 isolates eller Deno-workers) — CPU/minne-grenser, scope-API.
2. Extension-API mot public BaaS via scope-tokens (avhenger av OAuth fra A).
3. Stripe Connect-utbetaling og revenue-share-beregning (avhenger av Marketplace M-stack).
4. UI-extension-points med signert `postMessage` til admin-iframe.
5. Theme-marketplace bundle-signering og statisk analyse.

## Datamodell-oversikt

```
marketplace_apps (utvikler-eid)
 └── marketplace_app_versions (semver, manifest, bundle_hash)
       └── marketplace_app_installations (tenant + version)
             ├── marketplace_app_scope_grants (scope, granted_at, revoked_at)
             └── marketplace_app_payouts (period, gross_ore, platform_fee_ore, vendor_payout_ore)

marketplace_app_ui_extensions (slot, version, iframe_url, postmessage_pubkey)
marketplace_theme_bundles (utvikler, theme_slug, version, bundle_url, status)
```

Pris-felter er ØRE (jf. `replit.md`).

## Oppsett

Inntil policyen er signert ut:

1. Åpne `/admin/matrixcore/app-marketplace` for å se katalogen og test-installere apper (knappen er disabled uten flagg).
2. Les `docs/architecture/22-app-marketplace-policy.md` og fyll inn sign-off-listen.
3. Sett `APP_MARKETPLACE_ENABLED=true` i Secrets når sign-off er klar.
