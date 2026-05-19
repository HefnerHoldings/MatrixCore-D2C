<?php
/**
 * Innstillings-side for MatrixCORE under WP-admin → "MatrixCORE".
 *
 * Viser:
 *  - tilkoblings-status og siste verifisering
 *  - skjema for base-URL, client-id og client-secret
 *  - "Koble til MatrixCORE"-knapp (OAuth-flow)
 *  - "Verifiser tilkobling"-knapp
 *  - "Koble fra"-knapp
 *  - feilmeldings-logg fra sync (vises også som admin-notice)
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Settings {

    const MENU_SLUG = 'matrixcore';

    /** @var MatrixCORE_OAuth */
    private $oauth;

    /** @var MatrixCORE_Client */
    private $client;

    public function __construct( MatrixCORE_OAuth $oauth, MatrixCORE_Client $client ) {
        $this->oauth  = $oauth;
        $this->client = $client;
    }

    public function register() {
        add_action( 'admin_menu', array( $this, 'register_menu' ) );
        add_action( 'admin_init', array( $this, 'register_settings' ) );
    }

    public function register_menu() {
        add_menu_page(
            __( 'MatrixCORE', 'matrixcore' ),
            __( 'MatrixCORE', 'matrixcore' ),
            'manage_woocommerce',
            self::MENU_SLUG,
            array( $this, 'render_page' ),
            'dashicons-networking',
            58
        );
    }

    public function register_settings() {
        register_setting(
            'matrixcore_settings',
            MatrixCORE_Client::OPT_BASE_URL,
            array(
                'type'              => 'string',
                'sanitize_callback' => 'esc_url_raw',
                'default'           => MatrixCORE_Client::DEFAULT_BASE_URL,
            )
        );
        register_setting(
            'matrixcore_settings',
            MatrixCORE_Client::OPT_CLIENT_ID,
            array(
                'type'              => 'string',
                'sanitize_callback' => 'sanitize_text_field',
            )
        );
        register_setting(
            'matrixcore_settings',
            'matrixcore_client_secret_input',
            array(
                'type'              => 'string',
                'sanitize_callback' => array( $this, 'sanitize_client_secret' ),
            )
        );
    }

    public function sanitize_client_secret( $value ) {
        $value = is_string( $value ) ? trim( $value ) : '';
        if ( '' === $value ) {
            // Behold eksisterende secret hvis feltet er tomt.
            return '';
        }
        $client_id = (string) get_option( MatrixCORE_Client::OPT_CLIENT_ID, '' );
        $this->client->set_client_credentials( $client_id, $value );
        return '';
    }

    public function render_page() {
        if ( ! current_user_can( 'manage_woocommerce' ) ) {
            wp_die( esc_html__( 'Ikke tillatt.', 'matrixcore' ) );
        }
        $connected = $this->client->is_connected();
        $status    = $this->client->get_connection_status();
        $last      = $this->client->get_last_verified_at();
        $base_url  = $this->client->get_base_url();
        $client_id = $this->client->get_client_id();
        $has_secret = '' !== $this->client->get_client_secret();
        $failures  = $this->client->get_sync_failures();
        $err       = isset( $_GET['matrixcore_error'] ) ? sanitize_text_field( wp_unslash( $_GET['matrixcore_error'] ) ) : '';
        $ok_connect = ! empty( $_GET['matrixcore_connected'] );
        $ok_verify  = ! empty( $_GET['matrixcore_verified'] );
        ?>
        <div class="wrap matrixcore-wrap">
            <h1><?php esc_html_e( 'MatrixCORE', 'matrixcore' ); ?></h1>

            <?php if ( $ok_connect ) : ?>
                <div class="notice notice-success"><p><?php esc_html_e( 'Koblet til MatrixCORE.', 'matrixcore' ); ?></p></div>
            <?php endif; ?>
            <?php if ( $ok_verify ) : ?>
                <div class="notice notice-success"><p><?php esc_html_e( 'Tilkoblingen er verifisert.', 'matrixcore' ); ?></p></div>
            <?php endif; ?>
            <?php if ( $err ) : ?>
                <div class="notice notice-error"><p><?php
                    /* translators: %s: feilkode fra OAuth-flow */
                    printf( esc_html__( 'Feil under tilkobling: %s', 'matrixcore' ), esc_html( $err ) );
                ?></p></div>
            <?php endif; ?>

            <div class="card" style="max-width:760px;padding:20px;">
                <h2><?php esc_html_e( 'Status', 'matrixcore' ); ?></h2>
                <p>
                    <strong><?php esc_html_e( 'Tilkoblings-status:', 'matrixcore' ); ?></strong>
                    <span class="matrixcore-status matrixcore-status-<?php echo esc_attr( $status ); ?>">
                        <?php echo esc_html( $this->status_label( $status ) ); ?>
                    </span>
                </p>
                <?php if ( $last ) : ?>
                    <p>
                        <strong><?php esc_html_e( 'Sist verifisert:', 'matrixcore' ); ?></strong>
                        <?php echo esc_html( human_time_diff( $last, time() ) . ' ' . __( 'siden', 'matrixcore' ) ); ?>
                    </p>
                <?php endif; ?>
                <?php if ( $connected ) : ?>
                    <p>
                        <strong><?php esc_html_e( 'Tenant-ID:', 'matrixcore' ); ?></strong>
                        <code><?php echo esc_html( $this->client->get_tenant_id() ); ?></code>
                    </p>
                <?php endif; ?>
                <?php if ( $connected ) : ?>
                    <form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" style="display:inline;">
                        <?php wp_nonce_field( 'matrixcore_verify_connection' ); ?>
                        <input type="hidden" name="action" value="matrixcore_verify_connection" />
                        <button type="submit" class="button"><?php esc_html_e( 'Verifiser tilkobling', 'matrixcore' ); ?></button>
                    </form>
                    <form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" style="display:inline;margin-left:8px;">
                        <?php wp_nonce_field( 'matrixcore_oauth_disconnect' ); ?>
                        <input type="hidden" name="action" value="matrixcore_oauth_disconnect" />
                        <button type="submit" class="button button-link-delete"><?php esc_html_e( 'Koble fra', 'matrixcore' ); ?></button>
                    </form>
                <?php else : ?>
                    <form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" style="display:inline;">
                        <?php wp_nonce_field( 'matrixcore_oauth_start' ); ?>
                        <input type="hidden" name="action" value="matrixcore_oauth_start" />
                        <button type="submit" class="button button-primary" <?php disabled( ! $client_id || ! $has_secret ); ?>>
                            <?php esc_html_e( 'Koble til MatrixCORE', 'matrixcore' ); ?>
                        </button>
                        <?php if ( ! $client_id || ! $has_secret ) : ?>
                            <span style="color:#a00;margin-left:8px;">
                                <?php esc_html_e( 'Fyll inn client-id og client-secret først.', 'matrixcore' ); ?>
                            </span>
                        <?php endif; ?>
                    </form>
                <?php endif; ?>
            </div>

            <div class="card" style="max-width:760px;padding:20px;margin-top:20px;">
                <h2><?php esc_html_e( 'Tilkoblings-innstillinger', 'matrixcore' ); ?></h2>
                <form method="post" action="options.php">
                    <?php settings_fields( 'matrixcore_settings' ); ?>
                    <table class="form-table">
                        <tr>
                            <th scope="row"><label for="matrixcore_base_url"><?php esc_html_e( 'MatrixCORE base-URL', 'matrixcore' ); ?></label></th>
                            <td>
                                <input type="url" id="matrixcore_base_url" name="<?php echo esc_attr( MatrixCORE_Client::OPT_BASE_URL ); ?>"
                                    value="<?php echo esc_attr( $base_url ); ?>" class="regular-text" />
                                <p class="description"><?php esc_html_e( 'F.eks. https://admin.matrixcore.no', 'matrixcore' ); ?></p>
                            </td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="matrixcore_client_id"><?php esc_html_e( 'OAuth client-ID', 'matrixcore' ); ?></label></th>
                            <td>
                                <input type="text" id="matrixcore_client_id" name="<?php echo esc_attr( MatrixCORE_Client::OPT_CLIENT_ID ); ?>"
                                    value="<?php echo esc_attr( $client_id ); ?>" class="regular-text" />
                            </td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="matrixcore_client_secret_input"><?php esc_html_e( 'OAuth client-secret', 'matrixcore' ); ?></label></th>
                            <td>
                                <input type="password" id="matrixcore_client_secret_input" name="matrixcore_client_secret_input"
                                    value="" class="regular-text" autocomplete="new-password"
                                    placeholder="<?php echo $has_secret ? esc_attr__( 'Lagret — la stå tomt for å beholde', 'matrixcore' ) : ''; ?>" />
                                <p class="description"><?php esc_html_e( 'Lagres kryptert i wp_options.', 'matrixcore' ); ?></p>
                            </td>
                        </tr>
                    </table>
                    <?php submit_button( __( 'Lagre innstillinger', 'matrixcore' ) ); ?>
                </form>
            </div>

            <?php if ( ! empty( $failures ) ) : ?>
                <div class="card" style="max-width:760px;padding:20px;margin-top:20px;">
                    <h2><?php esc_html_e( 'Sist-feilede synkroniseringer', 'matrixcore' ); ?></h2>
                    <table class="widefat striped">
                        <thead>
                            <tr>
                                <th><?php esc_html_e( 'Når', 'matrixcore' ); ?></th>
                                <th><?php esc_html_e( 'Kontekst', 'matrixcore' ); ?></th>
                                <th><?php esc_html_e( 'Melding', 'matrixcore' ); ?></th>
                            </tr>
                        </thead>
                        <tbody>
                        <?php foreach ( array_reverse( $failures ) as $row ) : ?>
                            <tr>
                                <td><?php echo esc_html( gmdate( 'Y-m-d H:i:s', (int) $row['time'] ) ); ?></td>
                                <td><code><?php echo esc_html( $row['context'] ); ?></code></td>
                                <td><?php echo esc_html( $row['message'] ); ?></td>
                            </tr>
                        <?php endforeach; ?>
                        </tbody>
                    </table>
                </div>
            <?php endif; ?>
        </div>
        <?php
    }

    private function status_label( $status ) {
        switch ( $status ) {
            case 'connected':
                return __( 'Tilkoblet', 'matrixcore' );
            case 'error':
                return __( 'Feil', 'matrixcore' );
            default:
                return __( 'Ikke tilkoblet', 'matrixcore' );
        }
    }
}
