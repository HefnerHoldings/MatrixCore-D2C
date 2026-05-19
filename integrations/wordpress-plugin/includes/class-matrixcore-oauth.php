<?php
/**
 * OAuth-onboarding mot MatrixCORE (authorization_code + PKCE).
 *
 * Flyt:
 *  1. Tenant trykker "Koble til MatrixCORE" på settings-siden.
 *  2. `start()` lager state + PKCE-verifier, lagrer i transient,
 *     og redirect-er til MatrixCORE-admin sin /oauth/authorize.
 *  3. MatrixCORE redirect-er tilbake til `?matrixcore_oauth=callback`.
 *  4. `handle_callback()` bytter code mot tokens via /oauth/token,
 *     lagrer tokens kryptert og verifiserer tilkoblingen.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_OAuth {

    const TRANSIENT_STATE = 'matrixcore_oauth_state_';
    const CALLBACK_QUERY  = 'matrixcore_oauth';

    /** @var MatrixCORE_Client */
    private $client;

    public function __construct( MatrixCORE_Client $client ) {
        $this->client = $client;
    }

    public function register() {
        add_action( 'admin_init', array( $this, 'maybe_handle_callback' ) );
        add_action( 'admin_post_matrixcore_oauth_start', array( $this, 'handle_start' ) );
        add_action( 'admin_post_matrixcore_oauth_disconnect', array( $this, 'handle_disconnect' ) );
        add_action( 'admin_post_matrixcore_verify_connection', array( $this, 'handle_verify' ) );
    }

    public function handle_start() {
        if ( ! current_user_can( 'manage_woocommerce' ) ) {
            wp_die( esc_html__( 'Ikke tillatt.', 'matrixcore' ) );
        }
        check_admin_referer( 'matrixcore_oauth_start' );

        if ( ! $this->client->get_client_id() ) {
            wp_safe_redirect( add_query_arg( 'matrixcore_error', 'missing_client_id', admin_url( 'admin.php?page=matrixcore' ) ) );
            exit;
        }

        $state    = wp_generate_password( 32, false, false );
        $verifier = $this->generate_pkce_verifier();
        $challenge = $this->pkce_challenge( $verifier );

        set_transient(
            self::TRANSIENT_STATE . $state,
            array(
                'verifier' => $verifier,
                'user_id'  => get_current_user_id(),
            ),
            600
        );

        $params = array(
            'response_type'         => 'code',
            'client_id'             => $this->client->get_client_id(),
            'redirect_uri'          => $this->get_redirect_uri(),
            'scope'                 => 'products:read products:write orders:read customers:read inventory:write webhooks:read webhooks:write',
            'state'                 => $state,
            'code_challenge'        => $challenge,
            'code_challenge_method' => 'S256',
            'site_url'              => home_url(),
        );
        $url = $this->client->get_base_url() . '/oauth/authorize?' . http_build_query( $params );
        wp_redirect( $url );
        exit;
    }

    public function maybe_handle_callback() {
        if ( ! isset( $_GET[ self::CALLBACK_QUERY ] ) || 'callback' !== $_GET[ self::CALLBACK_QUERY ] ) {
            return;
        }
        if ( ! current_user_can( 'manage_woocommerce' ) ) {
            wp_die( esc_html__( 'Ikke tillatt.', 'matrixcore' ) );
        }
        $state = isset( $_GET['state'] ) ? sanitize_text_field( wp_unslash( $_GET['state'] ) ) : '';
        $code  = isset( $_GET['code'] ) ? sanitize_text_field( wp_unslash( $_GET['code'] ) ) : '';
        $err   = isset( $_GET['error'] ) ? sanitize_text_field( wp_unslash( $_GET['error'] ) ) : '';

        if ( $err ) {
            wp_safe_redirect( add_query_arg( 'matrixcore_error', $err, admin_url( 'admin.php?page=matrixcore' ) ) );
            exit;
        }
        if ( ! $state || ! $code ) {
            wp_safe_redirect( add_query_arg( 'matrixcore_error', 'missing_code', admin_url( 'admin.php?page=matrixcore' ) ) );
            exit;
        }
        $stored = get_transient( self::TRANSIENT_STATE . $state );
        delete_transient( self::TRANSIENT_STATE . $state );
        if ( ! is_array( $stored ) || empty( $stored['verifier'] ) ) {
            wp_safe_redirect( add_query_arg( 'matrixcore_error', 'invalid_state', admin_url( 'admin.php?page=matrixcore' ) ) );
            exit;
        }

        $resp = wp_remote_post(
            $this->client->get_base_url() . '/oauth/token',
            array(
                'timeout' => 15,
                'headers' => array(
                    'Accept'       => 'application/json',
                    'Content-Type' => 'application/x-www-form-urlencoded',
                ),
                'body'    => array(
                    'grant_type'    => 'authorization_code',
                    'code'          => $code,
                    'redirect_uri'  => $this->get_redirect_uri(),
                    'client_id'     => $this->client->get_client_id(),
                    'client_secret' => $this->client->get_client_secret(),
                    'code_verifier' => $stored['verifier'],
                ),
            )
        );
        if ( is_wp_error( $resp ) ) {
            wp_safe_redirect( add_query_arg( 'matrixcore_error', 'token_exchange_failed', admin_url( 'admin.php?page=matrixcore' ) ) );
            exit;
        }
        $data = json_decode( wp_remote_retrieve_body( $resp ), true );
        if ( empty( $data['access_token'] ) ) {
            wp_safe_redirect( add_query_arg( 'matrixcore_error', 'no_access_token', admin_url( 'admin.php?page=matrixcore' ) ) );
            exit;
        }
        if ( ! empty( $data['tenant_id'] ) ) {
            $this->client->set_tenant_id( $data['tenant_id'] );
        }
        $this->client->store_tokens(
            $data['access_token'],
            isset( $data['refresh_token'] ) ? $data['refresh_token'] : '',
            isset( $data['expires_in'] ) ? (int) $data['expires_in'] : 3600,
            isset( $data['webhook_secret'] ) ? $data['webhook_secret'] : ''
        );

        // Verifiser tilkoblingen umiddelbart.
        $this->verify_connection();

        wp_safe_redirect( add_query_arg( 'matrixcore_connected', '1', admin_url( 'admin.php?page=matrixcore' ) ) );
        exit;
    }

    public function handle_disconnect() {
        if ( ! current_user_can( 'manage_woocommerce' ) ) {
            wp_die( esc_html__( 'Ikke tillatt.', 'matrixcore' ) );
        }
        check_admin_referer( 'matrixcore_oauth_disconnect' );
        $this->client->clear_tokens();
        wp_safe_redirect( admin_url( 'admin.php?page=matrixcore' ) );
        exit;
    }

    public function handle_verify() {
        if ( ! current_user_can( 'manage_woocommerce' ) ) {
            wp_die( esc_html__( 'Ikke tillatt.', 'matrixcore' ) );
        }
        check_admin_referer( 'matrixcore_verify_connection' );
        $ok = $this->verify_connection();
        $arg = $ok ? array( 'matrixcore_verified' => '1' ) : array( 'matrixcore_error' => 'verify_failed' );
        wp_safe_redirect( add_query_arg( $arg, admin_url( 'admin.php?page=matrixcore' ) ) );
        exit;
    }

    public function verify_connection() {
        $result = $this->client->request( 'GET', '/me' );
        if ( is_wp_error( $result ) ) {
            $this->client->set_connection_status( 'error' );
            return false;
        }
        $this->client->set_connection_status( 'connected' );
        return true;
    }

    public function get_redirect_uri() {
        return add_query_arg( self::CALLBACK_QUERY, 'callback', admin_url( 'admin.php' ) );
    }

    private function generate_pkce_verifier() {
        return rtrim( strtr( base64_encode( random_bytes( 32 ) ), '+/', '-_' ), '=' );
    }

    private function pkce_challenge( $verifier ) {
        return rtrim( strtr( base64_encode( hash( 'sha256', $verifier, true ) ), '+/', '-_' ), '=' );
    }
}
