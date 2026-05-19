<?php
/**
 * Hovedklasse for MatrixCORE-pluginet.
 *
 * Eier bootstrap: aktiver/deaktiver, oppstart av subsystemer (settings,
 * OAuth, webhook-receiver, event-emitter, feature-bridge).
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Plugin {

    /** @var MatrixCORE_Plugin|null */
    private static $instance = null;

    /** @var MatrixCORE_Settings */
    public $settings;

    /** @var MatrixCORE_OAuth */
    public $oauth;

    /** @var MatrixCORE_Client */
    public $client;

    /** @var MatrixCORE_Webhook_Receiver */
    public $webhook_receiver;

    /** @var MatrixCORE_Event_Emitter */
    public $event_emitter;

    /** @var MatrixCORE_Features */
    public $features;

    public static function instance() {
        if ( null === self::$instance ) {
            self::$instance = new self();
            self::$instance->boot();
        }
        return self::$instance;
    }

    private function boot() {
        load_plugin_textdomain( 'matrixcore', false, dirname( MATRIXCORE_PLUGIN_BASENAME ) . '/languages' );

        $this->client            = new MatrixCORE_Client();
        $this->oauth             = new MatrixCORE_OAuth( $this->client );
        $this->settings          = new MatrixCORE_Settings( $this->oauth, $this->client );
        $this->webhook_receiver  = new MatrixCORE_Webhook_Receiver( $this->client );
        $this->event_emitter     = new MatrixCORE_Event_Emitter( $this->client );
        $this->features          = new MatrixCORE_Features( $this->client );

        $this->settings->register();
        $this->oauth->register();
        $this->webhook_receiver->register();
        $this->event_emitter->register();
        $this->features->register();

        add_action( 'admin_notices', array( $this, 'maybe_render_sync_failure_notice' ) );
        add_filter( 'plugin_action_links_' . MATRIXCORE_PLUGIN_BASENAME, array( $this, 'plugin_action_links' ) );
    }

    public static function activate() {
        if ( ! get_option( 'matrixcore_installed_at' ) ) {
            update_option( 'matrixcore_installed_at', time(), false );
        }
        // Forsikre oss om at rewrite-regler for REST-rutene er flushet.
        flush_rewrite_rules( false );
    }

    public static function deactivate() {
        flush_rewrite_rules( false );
    }

    public function plugin_action_links( $links ) {
        $url    = admin_url( 'admin.php?page=matrixcore' );
        $custom = array(
            '<a href="' . esc_url( $url ) . '">' . esc_html__( 'Innstillinger', 'matrixcore' ) . '</a>',
        );
        return array_merge( $custom, $links );
    }

    public function maybe_render_sync_failure_notice() {
        if ( ! current_user_can( 'manage_woocommerce' ) ) {
            return;
        }
        $failures = get_option( 'matrixcore_sync_failures', array() );
        if ( empty( $failures ) || ! is_array( $failures ) ) {
            return;
        }
        $latest = end( $failures );
        printf(
            '<div class="notice notice-error is-dismissible"><p><strong>%1$s</strong> %2$s</p></div>',
            esc_html__( 'MatrixCORE-sync feilet:', 'matrixcore' ),
            esc_html( $latest['message'] ?? __( 'Ukjent feil', 'matrixcore' ) )
        );
    }
}
