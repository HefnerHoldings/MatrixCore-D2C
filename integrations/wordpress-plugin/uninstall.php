<?php
/**
 * Uninstall-håndterer for MatrixCORE-pluginet.
 *
 * Sletter alle plugin-options når brukeren avinstallerer (ikke bare
 * deaktiverer). Vi rører IKKE produkter, ordrer eller andre Woo-data.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
    exit;
}

$options = array(
    'matrixcore_base_url',
    'matrixcore_tenant_id',
    'matrixcore_client_id',
    'matrixcore_client_secret_enc',
    'matrixcore_access_token_enc',
    'matrixcore_refresh_token_enc',
    'matrixcore_token_expires_at',
    'matrixcore_webhook_secret_enc',
    'matrixcore_features',
    'matrixcore_last_verified_at',
    'matrixcore_connection_status',
    'matrixcore_sync_failures',
    'matrixcore_installed_at',
    'matrixcore_fallback_secret',
);
foreach ( $options as $opt ) {
    delete_option( $opt );
}
delete_transient( 'matrixcore_features_cache' );
