<?php
/**
 * Inbound webhook-mottaker for MatrixCORE.
 *
 * Registrerer REST-rute `/wp-json/matrixcore/v1/webhook` som MatrixCORE
 * sender produkt/pris/lager-oppdateringer til. Verifiserer HMAC, og
 * delegerer videre til Woo-PHP-APIer.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Webhook_Receiver {

    const NAMESPACE_REST = 'matrixcore/v1';

    /** @var MatrixCORE_Client */
    private $client;

    public function __construct( MatrixCORE_Client $client ) {
        $this->client = $client;
    }

    public function register() {
        add_action( 'rest_api_init', array( $this, 'register_routes' ) );
    }

    public function register_routes() {
        register_rest_route(
            self::NAMESPACE_REST,
            '/webhook',
            array(
                'methods'             => 'POST',
                'callback'            => array( $this, 'handle' ),
                'permission_callback' => '__return_true',
            )
        );
        register_rest_route(
            self::NAMESPACE_REST,
            '/health',
            array(
                'methods'             => 'GET',
                'callback'            => array( $this, 'handle_health' ),
                'permission_callback' => '__return_true',
            )
        );
    }

    public function handle_health() {
        return new WP_REST_Response(
            array(
                'ok'             => true,
                'plugin_version' => MATRIXCORE_PLUGIN_VERSION,
                'connected'      => $this->client->is_connected(),
                'tenant_id'      => $this->client->is_connected() ? $this->client->get_tenant_id() : null,
            ),
            200
        );
    }

    public function handle( WP_REST_Request $request ) {
        $signature = $request->get_header( 'x_matrixcore_signature' );
        if ( ! $signature ) {
            $signature = $request->get_header( 'x-matrixcore-signature' );
        }
        $body = $request->get_body();
        if ( ! $this->client->verify_signature( $signature, $body ) ) {
            return new WP_REST_Response( array( 'error' => 'invalid_signature' ), 401 );
        }
        $payload = json_decode( $body, true );
        if ( ! is_array( $payload ) || empty( $payload['type'] ) ) {
            return new WP_REST_Response( array( 'error' => 'invalid_payload' ), 400 );
        }

        $type = (string) $payload['type'];
        $data = isset( $payload['data'] ) && is_array( $payload['data'] ) ? $payload['data'] : array();

        try {
            switch ( $type ) {
                case 'product.upserted':
                case 'product.updated':
                    $result = $this->apply_product_upsert( $data );
                    break;
                case 'product.deleted':
                    $result = $this->apply_product_delete( $data );
                    break;
                case 'price.updated':
                    $result = $this->apply_price_update( $data );
                    break;
                case 'inventory.updated':
                    $result = $this->apply_inventory_update( $data );
                    break;
                case 'features.updated':
                    $result = $this->apply_features_update( $data );
                    break;
                case 'webhook.test':
                    $result = array( 'echo' => $data );
                    break;
                default:
                    return new WP_REST_Response( array( 'error' => 'unknown_event', 'type' => $type ), 422 );
            }
        } catch ( Exception $e ) {
            $this->client->record_sync_failure( 'inbound:' . $type, $e->getMessage() );
            return new WP_REST_Response( array( 'error' => 'handler_failed', 'message' => $e->getMessage() ), 500 );
        }

        return new WP_REST_Response( array( 'ok' => true, 'result' => $result ), 200 );
    }

    private function get_product_id_by_sku( $sku ) {
        if ( ! function_exists( 'wc_get_product_id_by_sku' ) || ! $sku ) {
            return 0;
        }
        return (int) wc_get_product_id_by_sku( $sku );
    }

    private function apply_product_upsert( array $data ) {
        if ( ! function_exists( 'wc_get_product' ) ) {
            throw new Exception( 'WooCommerce er ikke aktiv.' );
        }
        $sku = isset( $data['sku'] ) ? (string) $data['sku'] : '';
        if ( '' === $sku ) {
            throw new Exception( 'Mangler sku.' );
        }
        $product_id = $this->get_product_id_by_sku( $sku );
        $product    = $product_id ? wc_get_product( $product_id ) : new WC_Product_Simple();

        if ( isset( $data['name'] ) ) {
            $product->set_name( (string) $data['name'] );
        }
        if ( isset( $data['description'] ) ) {
            $product->set_description( (string) $data['description'] );
        }
        if ( isset( $data['short_description'] ) ) {
            $product->set_short_description( (string) $data['short_description'] );
        }
        if ( ! $product_id ) {
            $product->set_sku( $sku );
            $product->set_status( 'publish' );
        }
        if ( isset( $data['price_ore'] ) ) {
            $kr = number_format( ( (int) $data['price_ore'] ) / 100, 2, '.', '' );
            $product->set_regular_price( $kr );
        } elseif ( isset( $data['price'] ) ) {
            $product->set_regular_price( (string) $data['price'] );
        }
        if ( isset( $data['stock_quantity'] ) ) {
            $product->set_manage_stock( true );
            $product->set_stock_quantity( (int) $data['stock_quantity'] );
            $product->set_stock_status( ( (int) $data['stock_quantity'] ) > 0 ? 'instock' : 'outofstock' );
        }
        $id = $product->save();
        return array( 'product_id' => $id, 'sku' => $sku );
    }

    private function apply_product_delete( array $data ) {
        $sku        = isset( $data['sku'] ) ? (string) $data['sku'] : '';
        $product_id = $this->get_product_id_by_sku( $sku );
        if ( ! $product_id ) {
            return array( 'skipped' => true );
        }
        wp_trash_post( $product_id );
        return array( 'trashed' => $product_id );
    }

    private function apply_price_update( array $data ) {
        $sku        = isset( $data['sku'] ) ? (string) $data['sku'] : '';
        $product_id = $this->get_product_id_by_sku( $sku );
        if ( ! $product_id ) {
            throw new Exception( 'Produkt ikke funnet for sku ' . $sku );
        }
        $product = wc_get_product( $product_id );
        if ( isset( $data['price_ore'] ) ) {
            $kr = number_format( ( (int) $data['price_ore'] ) / 100, 2, '.', '' );
            $product->set_regular_price( $kr );
        } elseif ( isset( $data['price'] ) ) {
            $product->set_regular_price( (string) $data['price'] );
        }
        if ( isset( $data['sale_price_ore'] ) ) {
            $kr = number_format( ( (int) $data['sale_price_ore'] ) / 100, 2, '.', '' );
            $product->set_sale_price( $kr );
        }
        $product->save();
        return array( 'product_id' => $product_id );
    }

    private function apply_inventory_update( array $data ) {
        $sku        = isset( $data['sku'] ) ? (string) $data['sku'] : '';
        $product_id = $this->get_product_id_by_sku( $sku );
        if ( ! $product_id ) {
            throw new Exception( 'Produkt ikke funnet for sku ' . $sku );
        }
        $product = wc_get_product( $product_id );
        $product->set_manage_stock( true );
        $qty = isset( $data['stock_quantity'] ) ? (int) $data['stock_quantity'] : 0;
        $product->set_stock_quantity( $qty );
        $product->set_stock_status( $qty > 0 ? 'instock' : 'outofstock' );
        $product->save();
        return array( 'product_id' => $product_id, 'stock' => $qty );
    }

    private function apply_features_update( array $data ) {
        if ( ! isset( $data['features'] ) || ! is_array( $data['features'] ) ) {
            throw new Exception( 'Mangler features.' );
        }
        update_option( MatrixCORE_Client::OPT_FEATURES, $data['features'], false );
        return array( 'features' => array_keys( $data['features'] ) );
    }
}
