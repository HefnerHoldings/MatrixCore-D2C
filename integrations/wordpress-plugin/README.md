# MatrixCORE WP-plugin v0.1

Offisiell WordPress/WooCommerce-plugin som kobler en sluttkundes egen
side til MatrixCORE som kontroll-plan. Dette er primær-leveransen for
"gate"-modellen — MatrixCORE styrer produkter, priser, lager, segment,
features og medlemskap, mens butikken fortsatt hostes på kundens egen
WordPress.

## Hva v0.1 dekker

- Plugin-skjelett med activate/deactivate, autoloader, settings-side
- OAuth 2.0 onboarding (authorization-code + PKCE), én knapp
- Kryptert lagring av tokens i `wp_options` (AES-256-CBC + HMAC, nøkkel
  utledet fra `AUTH_KEY`/`SECURE_AUTH_KEY`)
- Inbound webhook-mottaker på `/wp-json/matrixcore/v1/webhook` med
  HMAC-verifisering (`X-Matrixcore-Signature: t=…,v1=…`)
- Outbound event-emitter for `woocommerce_new_order`,
  `woocommerce_thankyou`, `woocommerce_order_status_changed`,
  `user_register`, og side-visninger
- PHP-hook-bibliotek:
  - `matrixcore_get_segment( $user_id = null )`
  - `matrixcore_get_recommendations( $context = [] )`
  - `matrixcore_check_membership( $user_id = null )`
  - `matrixcore_feature_enabled( $feature )`
- Feature-toggle-bro: skjul pris og add-to-cart hvis `membership_gate`
  er på, bytt regulær-pris med B2B-pris hvis `b2b_prices` er på.
- Helsesjekk på `/wp-json/matrixcore/v1/health`
- Sync-feil vises som dismissible admin-notice + i settings-siden.
- Build-script som lager `matrixcore-<versjon>.zip` + `.sha256`.

## Ut av scope (v0.1)

- Full overtagelse av checkout (kommer i Edge-gate A5)
- Komplette WP-temaer / Gutenberg-blokker (v0.2)
- Distribusjon på WordPress.org plugin-repo (etter v0.1-stabilisering)

## Installasjon

1. Bygg .zip-en med build-scriptet (se under).
2. Last opp via WP-admin → Plugins → Last opp.
3. Aktiver plugin-en.
4. Gå til "MatrixCORE" i admin-menyen.
5. Lim inn OAuth client-ID + client-secret fra MatrixCORE-admin.
6. Trykk "Koble til MatrixCORE" og fullfør OAuth-flyten.

## Mappe-struktur

```
integrations/wordpress-plugin/
  matrixcore.php                              # Plugin-header + bootstrap
  uninstall.php                               # Sletter alle plugin-options
  readme.txt                                  # WP-formatert readme
  README.md                                   # Denne fila
  includes/
    class-matrixcore-autoloader.php           # PSR-ish klasse-autoloader
    class-matrixcore-plugin.php               # Bootstrap-singleton
    class-matrixcore-crypto.php               # AES-256-CBC + HMAC helper
    class-matrixcore-client.php               # HTTP-klient + tokens + signaturer
    class-matrixcore-oauth.php                # OAuth-flyt (auth-code + PKCE)
    class-matrixcore-settings.php             # Settings-side i WP-admin
    class-matrixcore-webhook-receiver.php     # REST-rute /matrixcore/v1/webhook
    class-matrixcore-event-emitter.php        # Woo-hooks → /events
    class-matrixcore-features.php             # Feature-toggle-cache + Woo-filters
    class-matrixcore-hooks.php                # Tema-vendte PHP-funksjoner
  scripts/
    build.sh                                  # Pakke + signert release (sha256)
```

## Bygge release

```bash
bash integrations/wordpress-plugin/scripts/build.sh
# Output:
#   integrations/wordpress-plugin/dist/matrixcore-0.1.0.zip
#   integrations/wordpress-plugin/dist/matrixcore-0.1.0.zip.sha256
```

Endre versjons-nummer ved å oppdatere `Version:`-headeren i
`matrixcore.php` samt `MATRIXCORE_PLUGIN_VERSION`-konstanten.

## Endepunkter som forventes på MatrixCORE-admin

Plugin-en snakker mot disse `/api/v1`-rutene på MatrixCORE-admin:

| Metode | Path                          | Brukes til                              |
|--------|-------------------------------|------------------------------------------|
| GET    | `/me`                         | Verifiser tilkobling etter OAuth        |
| GET    | `/features`                   | Hent aktive features (5 min cache)      |
| POST   | `/events`                     | Outbound Woo/WP-events                  |
| GET    | `/segments/me?user_id=…`      | Kunde-segment (60s cache)               |
| POST   | `/recommendations`            | Anbefalinger for kontekst (60s cache)   |
| GET    | `/memberships/:user_id`       | Medlemskaps-status (60s cache)          |

OAuth-endepunktene er `/oauth/authorize` og `/oauth/token` (server-side
fra A4 i `docs/utvidelser/A-baas.md`). Webhook-signering bruker samme
format som resten av BaaS-laget: `X-Matrixcore-Signature: t=<unix>,v1=<hex>`
med HMAC-SHA256 over `${t}.${body}` og 5 min toleranse.
