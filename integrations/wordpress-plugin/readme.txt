=== MatrixCORE for WooCommerce ===
Contributors: hefnerholdings
Tags: matrixcore, woocommerce, headless, b2b, membership
Requires at least: 6.0
Tested up to: 6.6
Requires PHP: 7.4
Stable tag: 0.1.0
License: Proprietary

Kobler WooCommerce-butikken til MatrixCORE som kontroll-plan.

== Description ==

MatrixCORE for WooCommerce gjør MatrixCORE-plattformen til kontroll-plan
for din eksisterende WP/Woo-side. Plugin-en:

* Kobler tenant via OAuth 2.0 (authorization-code + PKCE), én knapp.
* Tar imot signerte webhook-events fra MatrixCORE (produkter, priser,
  lager, feature-toggles).
* Sender utvalgte WP/Woo-events tilbake (ordre opprettet, ordre full-
  ført, kunde-registrering, side-visning).
* Eksponerer PHP-hooks som tema kan kalle for segment, anbefalinger,
  medlemskap og feature-flags.
* Aktiverer features pr. side fra MatrixCORE-admin: B2B-priser,
  kampanjer, Orb-anbefalinger, membership-gate.

Full overtagelse av checkout (Edge-gate) er IKKE en del av v0.1.

== Installation ==

1. Last opp `matrixcore.zip` via WP-admin → Plugins → Last opp.
2. Aktiver pluginet.
3. Gå til "MatrixCORE" i admin-menyen.
4. Lim inn OAuth client-ID og client-secret fra MatrixCORE-admin.
5. Trykk "Koble til MatrixCORE" og fullfør OAuth-flyten.

== Changelog ==

= 0.1.0 =
* Første versjon: OAuth-onboarding, inbound webhooks, outbound events,
  PHP-hook-bibliotek, feature-toggle-bro.
