<?php
/**
 * Feature-toggle-bro.
 *
 * Holder en kort-cachet kopi av hvilke MatrixCORE-features som er
 * aktive for fronten (B2B-priser, kampanjer, Orb-anbefalinger,
 * membership-gate). Brukes både av plugin-en internt og av
 * tema-utviklere via `matrixcore_feature_enabled()` (i hook-biblioteket).
 *
 * Cache:
 *  - Transient `matrixcore_features_cache` med 5 min TTL.
 *  - Webhook `features.updated` invaliderer øyeblikkelig.
 *
 * Påvirker også Woo-rendering: skjuler pris/legg-i-handlekurv hvis
 * `membership_gate` er på og kunden mangler aktivt medlemskap, og
 * bytter regulær-pris med B2B-pris hvis `b2b_prices` er på og kunden
 * er markert som B2B.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Features {

    const TRANSIENT       = 'matrixcore_features_cache';
    const CACHE_TTL       = 300;

    /** @var MatrixCORE_Client */
    private $client;

    public function __construct( MatrixCORE_Client $client ) {
        $this->client = $client;
    }

    public function register() {
        add_action( 'matrixcore_features_updated', array( $this, 'invalidate' ) );

        // Membership-gate: skjul pris og add-to-cart hvis aktiv og kunde mangler tilgang.
        add_filter( 'woocommerce_get_price_html', array( $this, 'maybe_hide_price' ), 10, 2 );
        add_filter( 'woocommerce_is_purchasable', array( $this, 'maybe_block_purchase' ), 10, 2 );

        // B2B-pris: bytt regulær med B2B-pris hvis bruker er B2B-kunde.
        add_filter( 'woocommerce_product_get_price', array( $this, 'maybe_apply_b2b_price' ), 10, 2 );
        add_filter( 'woocommerce_product_get_regular_price', array( $this, 'maybe_apply_b2b_price' ), 10, 2 );
    }

    public function is_enabled( $feature ) {
        $features = $this->get_features();
        return ! empty( $features[ $feature ] );
    }

    public function get_features() {
        $cached = get_transient( self::TRANSIENT );
        if ( false !== $cached ) {
            return is_array( $cached ) ? $cached : array();
        }
        $stored = get_option( MatrixCORE_Client::OPT_FEATURES, array() );
        $features = is_array( $stored ) ? $stored : array();

        if ( $this->client->is_connected() ) {
            $remote = $this->client->request( 'GET', '/features' );
            if ( ! is_wp_error( $remote ) && isset( $remote['features'] ) && is_array( $remote['features'] ) ) {
                $features = $remote['features'];
                update_option( MatrixCORE_Client::OPT_FEATURES, $features, false );
            }
        }
        set_transient( self::TRANSIENT, $features, self::CACHE_TTL );
        return $features;
    }

    public function invalidate() {
        delete_transient( self::TRANSIENT );
    }

    public function maybe_hide_price( $price_html, $product ) {
        if ( ! $this->is_enabled( 'membership_gate' ) ) {
            return $price_html;
        }
        if ( $this->current_user_has_membership() ) {
            return $price_html;
        }
        return '<span class="matrixcore-locked">' . esc_html__( 'Logg inn for å se pris', 'matrixcore' ) . '</span>';
    }

    public function maybe_block_purchase( $purchasable, $product ) {
        if ( ! $this->is_enabled( 'membership_gate' ) ) {
            return $purchasable;
        }
        return $this->current_user_has_membership() ? $purchasable : false;
    }

    public function maybe_apply_b2b_price( $price, $product ) {
        if ( ! $this->is_enabled( 'b2b_prices' ) ) {
            return $price;
        }
        $user_id = get_current_user_id();
        if ( ! $user_id ) {
            return $price;
        }
        if ( ! get_user_meta( $user_id, 'matrixcore_is_b2b', true ) ) {
            return $price;
        }
        $b2b = get_post_meta( $product->get_id(), '_matrixcore_b2b_price', true );
        if ( $b2b !== '' && is_numeric( $b2b ) ) {
            return (string) $b2b;
        }
        return $price;
    }

    private function current_user_has_membership() {
        $user_id = get_current_user_id();
        if ( ! $user_id ) {
            return false;
        }
        return (bool) get_user_meta( $user_id, 'matrixcore_membership_active', true );
    }
}
