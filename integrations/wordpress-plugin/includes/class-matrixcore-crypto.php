<?php
/**
 * Liten kryptering-helper for å lagre OAuth-tokens i `wp_options`.
 *
 * Bruker AES-256-CBC + HMAC-SHA256 (encrypt-then-mac). Nøkkelmateriale
 * hentes fra WP `AUTH_KEY`/`SECURE_AUTH_KEY` (alltid satt på en
 * fornuftig WP-installasjon). Faller tilbake til et auto-generert
 * site-secret i `wp_options` hvis konstantene mangler.
 *
 * Dette er ikke "perfekt" enterprise-kryptering, men det betyr at en
 * lekket DB-dump alene ikke gir noen brukbare access-tokens.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Crypto {

    const OPT_FALLBACK_SECRET = 'matrixcore_fallback_secret';

    public static function encrypt( $plaintext ) {
        if ( ! is_string( $plaintext ) || '' === $plaintext ) {
            return '';
        }
        if ( ! function_exists( 'openssl_encrypt' ) ) {
            // Siste utvei: base64 (ikke kryptering — men markert som plain).
            return 'plain:' . base64_encode( $plaintext );
        }
        $key = self::derive_key();
        $iv  = openssl_random_pseudo_bytes( 16 );
        $ct  = openssl_encrypt( $plaintext, 'AES-256-CBC', $key, OPENSSL_RAW_DATA, $iv );
        if ( false === $ct ) {
            return 'plain:' . base64_encode( $plaintext );
        }
        $mac = hash_hmac( 'sha256', $iv . $ct, $key, true );
        return 'v1:' . base64_encode( $iv . $mac . $ct );
    }

    public static function decrypt( $payload ) {
        if ( ! is_string( $payload ) || '' === $payload ) {
            return '';
        }
        if ( strpos( $payload, 'plain:' ) === 0 ) {
            $decoded = base64_decode( substr( $payload, 6 ), true );
            return false === $decoded ? '' : $decoded;
        }
        if ( strpos( $payload, 'v1:' ) !== 0 || ! function_exists( 'openssl_decrypt' ) ) {
            return '';
        }
        $raw = base64_decode( substr( $payload, 3 ), true );
        if ( false === $raw || strlen( $raw ) < 16 + 32 + 1 ) {
            return '';
        }
        $iv  = substr( $raw, 0, 16 );
        $mac = substr( $raw, 16, 32 );
        $ct  = substr( $raw, 48 );
        $key = self::derive_key();
        $expected = hash_hmac( 'sha256', $iv . $ct, $key, true );
        if ( ! hash_equals( $expected, $mac ) ) {
            return '';
        }
        $pt = openssl_decrypt( $ct, 'AES-256-CBC', $key, OPENSSL_RAW_DATA, $iv );
        return false === $pt ? '' : $pt;
    }

    private static function derive_key() {
        $material = '';
        if ( defined( 'AUTH_KEY' ) ) {
            $material .= AUTH_KEY;
        }
        if ( defined( 'SECURE_AUTH_KEY' ) ) {
            $material .= SECURE_AUTH_KEY;
        }
        if ( '' === $material ) {
            $material = get_option( self::OPT_FALLBACK_SECRET );
            if ( ! $material ) {
                $material = bin2hex( random_bytes( 32 ) );
                update_option( self::OPT_FALLBACK_SECRET, $material, false );
            }
        }
        return hash( 'sha256', 'matrixcore|' . $material, true );
    }
}
