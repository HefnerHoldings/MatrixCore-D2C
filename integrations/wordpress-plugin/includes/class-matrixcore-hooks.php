<?php
/**
 * Offentlig PHP-hook-bibliotek for tema-utviklere.
 *
 * Eksponerer enkle, dokumenterte funksjoner som tema kan kalle for å
 * spørre MatrixCORE om segment, medlemskap og anbefalinger. Alle
 * funksjoner har kort-tids cache (default 60s) for å hindre at hver
 * sidevisning slår mot MatrixCORE-admin.
 *
 * Disse er thin wrappers — selve `MatrixCORE_Hooks`-klassen gjør
 * jobben, og fri-funksjonene under nederst i fila er stabile API-er.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Hooks {

    const CACHE_TTL = 60;

    public static function get_segment( $user_id = null ) {
        $user_id = $user_id ?: get_current_user_id();
        $key     = self::cache_key( 'segment', $user_id );
        $cached  = get_transient( $key );
        if ( false !== $cached ) {
            return $cached;
        }
        $client = self::client();
        if ( ! $client || ! $client->is_connected() ) {
            return null;
        }
        $resp = $client->request( 'GET', '/segments/me?user_id=' . rawurlencode( (string) $user_id ) );
        $segment = ( ! is_wp_error( $resp ) && isset( $resp['segment'] ) ) ? $resp['segment'] : null;
        set_transient( $key, $segment, self::CACHE_TTL );
        return $segment;
    }

    public static function get_recommendations( $context = array() ) {
        $context = is_array( $context ) ? $context : array();
        $key     = self::cache_key( 'recs', md5( wp_json_encode( $context ) ) );
        $cached  = get_transient( $key );
        if ( false !== $cached ) {
            return $cached;
        }
        $client = self::client();
        if ( ! $client || ! $client->is_connected() ) {
            return array();
        }
        $resp = $client->request( 'POST', '/recommendations', array(
            'context' => $context,
            'user_id' => get_current_user_id() ?: null,
        ) );
        $items = ( ! is_wp_error( $resp ) && isset( $resp['items'] ) && is_array( $resp['items'] ) ) ? $resp['items'] : array();
        set_transient( $key, $items, self::CACHE_TTL );
        return $items;
    }

    public static function check_membership( $user_id = null ) {
        $user_id = $user_id ?: get_current_user_id();
        if ( ! $user_id ) {
            return array( 'active' => false );
        }
        $key    = self::cache_key( 'membership', $user_id );
        $cached = get_transient( $key );
        if ( false !== $cached ) {
            return $cached;
        }
        $client = self::client();
        if ( ! $client || ! $client->is_connected() ) {
            return array(
                'active' => (bool) get_user_meta( $user_id, 'matrixcore_membership_active', true ),
                'tier'   => get_user_meta( $user_id, 'matrixcore_membership_tier', true ),
            );
        }
        $resp = $client->request( 'GET', '/memberships/' . rawurlencode( (string) $user_id ) );
        if ( is_wp_error( $resp ) ) {
            $status = array( 'active' => false );
        } else {
            $status = array(
                'active' => ! empty( $resp['active'] ),
                'tier'   => isset( $resp['tier'] ) ? (string) $resp['tier'] : null,
                'expires_at' => isset( $resp['expires_at'] ) ? (string) $resp['expires_at'] : null,
            );
        }
        set_transient( $key, $status, self::CACHE_TTL );
        return $status;
    }

    public static function feature_enabled( $feature ) {
        $plugin = MatrixCORE_Plugin::instance();
        return $plugin->features->is_enabled( $feature );
    }

    private static function cache_key( $kind, $bucket ) {
        return 'matrixcore_h_' . $kind . '_' . md5( (string) $bucket );
    }

    private static function client() {
        $plugin = MatrixCORE_Plugin::instance();
        return $plugin ? $plugin->client : null;
    }
}

if ( ! function_exists( 'matrixcore_get_segment' ) ) {
    /**
     * Returner segment-strengen for nåværende (eller spesifisert) bruker.
     */
    function matrixcore_get_segment( $user_id = null ) {
        return MatrixCORE_Hooks::get_segment( $user_id );
    }
}

if ( ! function_exists( 'matrixcore_get_recommendations' ) ) {
    /**
     * Returner produkt-anbefalinger for gitt kontekst (f.eks. ['surface' => 'product', 'sku' => 'ABC']).
     */
    function matrixcore_get_recommendations( $context = array() ) {
        return MatrixCORE_Hooks::get_recommendations( $context );
    }
}

if ( ! function_exists( 'matrixcore_check_membership' ) ) {
    /**
     * Returner medlemskaps-status for bruker som array (`active`, `tier`, `expires_at`).
     */
    function matrixcore_check_membership( $user_id = null ) {
        return MatrixCORE_Hooks::check_membership( $user_id );
    }
}

if ( ! function_exists( 'matrixcore_feature_enabled' ) ) {
    /**
     * Sjekk om en MatrixCORE-feature er aktiv for fronten.
     */
    function matrixcore_feature_enabled( $feature ) {
        return MatrixCORE_Hooks::feature_enabled( $feature );
    }
}
