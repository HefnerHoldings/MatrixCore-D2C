<?php
/**
 * HTTP-klient mot MatrixCORE-admin.
 *
 * Eier:
 *  - lagring av access/refresh-tokens (kryptert) i `wp_options`
 *  - basisen for alle API-kall mot `/api/v1/*`
 *  - signaturverifisering av inbound webhooks
 *  - sync-failure-loggen som vises i Woo-admin
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Client {

    const OPT_BASE_URL          = 'matrixcore_base_url';
    const OPT_TENANT_ID         = 'matrixcore_tenant_id';
    const OPT_CLIENT_ID         = 'matrixcore_client_id';
    const OPT_CLIENT_SECRET     = 'matrixcore_client_secret_enc';
    const OPT_ACCESS_TOKEN      = 'matrixcore_access_token_enc';
    const OPT_REFRESH_TOKEN     = 'matrixcore_refresh_token_enc';
    const OPT_TOKEN_EXPIRES_AT  = 'matrixcore_token_expires_at';
    const OPT_WEBHOOK_SECRET    = 'matrixcore_webhook_secret_enc';
    const OPT_FEATURES          = 'matrixcore_features';
    const OPT_LAST_VERIFIED_AT  = 'matrixcore_last_verified_at';
    const OPT_CONNECTION_STATUS = 'matrixcore_connection_status';
    const OPT_SYNC_FAILURES     = 'matrixcore_sync_failures';

    const SIGNATURE_TOLERANCE_SEC = 300;
    const DEFAULT_BASE_URL        = 'https://admin.matrixcore.no';

    public function get_base_url() {
        $url = get_option( self::OPT_BASE_URL );
        return $url ? untrailingslashit( $url ) : self::DEFAULT_BASE_URL;
    }

    public function set_base_url( $url ) {
        update_option( self::OPT_BASE_URL, esc_url_raw( $url ), false );
    }

    public function get_tenant_id() {
        return (string) get_option( self::OPT_TENANT_ID, '' );
    }

    public function set_tenant_id( $tenant_id ) {
        update_option( self::OPT_TENANT_ID, sanitize_text_field( $tenant_id ), false );
    }

    public function get_client_id() {
        return (string) get_option( self::OPT_CLIENT_ID, '' );
    }

    public function set_client_credentials( $client_id, $client_secret ) {
        update_option( self::OPT_CLIENT_ID, sanitize_text_field( $client_id ), false );
        update_option( self::OPT_CLIENT_SECRET, MatrixCORE_Crypto::encrypt( $client_secret ), false );
    }

    public function get_client_secret() {
        $enc = get_option( self::OPT_CLIENT_SECRET, '' );
        return $enc ? MatrixCORE_Crypto::decrypt( $enc ) : '';
    }

    public function get_access_token() {
        $enc = get_option( self::OPT_ACCESS_TOKEN, '' );
        return $enc ? MatrixCORE_Crypto::decrypt( $enc ) : '';
    }

    public function get_refresh_token() {
        $enc = get_option( self::OPT_REFRESH_TOKEN, '' );
        return $enc ? MatrixCORE_Crypto::decrypt( $enc ) : '';
    }

    public function get_webhook_secret() {
        $enc = get_option( self::OPT_WEBHOOK_SECRET, '' );
        return $enc ? MatrixCORE_Crypto::decrypt( $enc ) : '';
    }

    public function set_webhook_secret( $secret ) {
        update_option( self::OPT_WEBHOOK_SECRET, MatrixCORE_Crypto::encrypt( $secret ), false );
    }

    public function store_tokens( $access_token, $refresh_token = '', $expires_in = 3600, $webhook_secret = '' ) {
        update_option( self::OPT_ACCESS_TOKEN, MatrixCORE_Crypto::encrypt( $access_token ), false );
        if ( $refresh_token ) {
            update_option( self::OPT_REFRESH_TOKEN, MatrixCORE_Crypto::encrypt( $refresh_token ), false );
        }
        update_option( self::OPT_TOKEN_EXPIRES_AT, time() + max( 60, (int) $expires_in ), false );
        if ( $webhook_secret ) {
            $this->set_webhook_secret( $webhook_secret );
        }
        $this->set_connection_status( 'connected' );
    }

    public function clear_tokens() {
        delete_option( self::OPT_ACCESS_TOKEN );
        delete_option( self::OPT_REFRESH_TOKEN );
        delete_option( self::OPT_TOKEN_EXPIRES_AT );
        $this->set_connection_status( 'disconnected' );
    }

    public function is_connected() {
        return '' !== $this->get_access_token() && '' !== $this->get_tenant_id();
    }

    public function get_connection_status() {
        return (string) get_option( self::OPT_CONNECTION_STATUS, 'disconnected' );
    }

    public function set_connection_status( $status ) {
        update_option( self::OPT_CONNECTION_STATUS, sanitize_text_field( $status ), false );
        if ( 'connected' === $status ) {
            update_option( self::OPT_LAST_VERIFIED_AT, time(), false );
        }
    }

    public function get_last_verified_at() {
        return (int) get_option( self::OPT_LAST_VERIFIED_AT, 0 );
    }

    /**
     * Utfør et autentisert kall mot MatrixCORE.
     *
     * Returnerer dekodet array ved suksess, eller WP_Error.
     */
    public function request( $method, $path, $body = null, $extra_headers = array() ) {
        $token = $this->get_access_token();
        if ( ! $token ) {
            return new WP_Error( 'matrixcore_not_connected', __( 'MatrixCORE er ikke tilkoblet.', 'matrixcore' ) );
        }
        $url     = $this->get_base_url() . '/api/v1' . $path;
        $headers = array_merge(
            array(
                'Authorization'    => 'Bearer ' . $token,
                'Accept'           => 'application/json',
                'Content-Type'     => 'application/json',
                'X-Matrixcore-Tenant' => $this->get_tenant_id(),
            ),
            $extra_headers
        );
        $args = array(
            'method'  => strtoupper( $method ),
            'headers' => $headers,
            'timeout' => 15,
        );
        if ( null !== $body ) {
            $args['body'] = wp_json_encode( $body );
        }
        $response = wp_remote_request( $url, $args );
        if ( is_wp_error( $response ) ) {
            $this->record_sync_failure( $method . ' ' . $path, $response->get_error_message() );
            return $response;
        }
        $code = wp_remote_retrieve_response_code( $response );
        $raw  = wp_remote_retrieve_body( $response );
        $data = json_decode( $raw, true );
        if ( $code < 200 || $code >= 300 ) {
            $msg = is_array( $data ) && isset( $data['message'] ) ? $data['message'] : 'HTTP ' . $code;
            $this->record_sync_failure( $method . ' ' . $path, $msg );
            return new WP_Error( 'matrixcore_http_' . $code, $msg, $data );
        }
        return is_array( $data ) ? $data : array();
    }

    public function verify_signature( $signature_header, $body ) {
        $secret = $this->get_webhook_secret();
        if ( ! $secret || ! $signature_header ) {
            return false;
        }
        $parts = array();
        foreach ( explode( ',', $signature_header ) as $piece ) {
            $kv = explode( '=', trim( $piece ), 2 );
            if ( 2 === count( $kv ) ) {
                $parts[ $kv[0] ] = $kv[1];
            }
        }
        if ( empty( $parts['t'] ) || empty( $parts['v1'] ) ) {
            return false;
        }
        $ts = (int) $parts['t'];
        if ( abs( time() - $ts ) > self::SIGNATURE_TOLERANCE_SEC ) {
            return false;
        }
        $expected = hash_hmac( 'sha256', $ts . '.' . $body, $secret );
        return hash_equals( $expected, $parts['v1'] );
    }

    public function record_sync_failure( $context, $message ) {
        $log = get_option( self::OPT_SYNC_FAILURES, array() );
        if ( ! is_array( $log ) ) {
            $log = array();
        }
        $log[] = array(
            'time'    => time(),
            'context' => (string) $context,
            'message' => (string) $message,
        );
        // Hold loggen kort — bare siste 20.
        if ( count( $log ) > 20 ) {
            $log = array_slice( $log, -20 );
        }
        update_option( self::OPT_SYNC_FAILURES, $log, false );
    }

    public function clear_sync_failures() {
        delete_option( self::OPT_SYNC_FAILURES );
    }

    public function get_sync_failures() {
        $log = get_option( self::OPT_SYNC_FAILURES, array() );
        return is_array( $log ) ? $log : array();
    }
}
