<?php
/**
 * Outbound event-emitter.
 *
 * Hekt på Woo/WP-events og send dem til MatrixCORE via REST-klienten.
 * Bruker `wp_schedule_single_event` slik at vi ikke blokkerer respons-
 * tiden for sluttkundens checkout/registrering.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Event_Emitter {

    const CRON_HOOK = 'matrixcore_dispatch_event';

    /** @var MatrixCORE_Client */
    private $client;

    public function __construct( MatrixCORE_Client $client ) {
        $this->client = $client;
    }

    public function register() {
        add_action( 'woocommerce_new_order', array( $this, 'on_new_order' ), 10, 1 );
        add_action( 'woocommerce_thankyou', array( $this, 'on_thankyou' ), 10, 1 );
        add_action( 'woocommerce_order_status_changed', array( $this, 'on_order_status_changed' ), 10, 4 );
        add_action( 'user_register', array( $this, 'on_user_register' ), 10, 1 );
        add_action( 'wp', array( $this, 'on_page_view' ), 99 );
        add_action( self::CRON_HOOK, array( $this, 'dispatch' ), 10, 2 );
    }

    public function on_new_order( $order_id ) {
        $this->enqueue( 'order.created', $this->serialize_order( $order_id ) );
    }

    public function on_thankyou( $order_id ) {
        $this->enqueue( 'order.completed', $this->serialize_order( $order_id ) );
    }

    public function on_order_status_changed( $order_id, $from, $to, $order ) {
        $this->enqueue(
            'order.status_changed',
            array_merge(
                $this->serialize_order( $order_id ),
                array( 'from_status' => $from, 'to_status' => $to )
            )
        );
    }

    public function on_user_register( $user_id ) {
        $user = get_userdata( $user_id );
        if ( ! $user ) {
            return;
        }
        $this->enqueue( 'customer.registered', array(
            'user_id' => (int) $user_id,
            'email'   => $user->user_email,
            'login'   => $user->user_login,
            'roles'   => $user->roles,
        ) );
    }

    public function on_page_view() {
        if ( is_admin() || wp_doing_ajax() || wp_doing_cron() ) {
            return;
        }
        if ( ! is_singular() ) {
            return;
        }
        $obj = get_queried_object();
        if ( ! $obj || empty( $obj->ID ) ) {
            return;
        }
        $this->enqueue( 'page.view', array(
            'post_id'  => (int) $obj->ID,
            'post_type'=> isset( $obj->post_type ) ? $obj->post_type : '',
            'url'      => home_url( add_query_arg( null, null ) ),
            'user_id'  => get_current_user_id() ?: null,
        ) );
    }

    private function serialize_order( $order_id ) {
        if ( ! function_exists( 'wc_get_order' ) ) {
            return array( 'order_id' => (int) $order_id );
        }
        $order = wc_get_order( $order_id );
        if ( ! $order ) {
            return array( 'order_id' => (int) $order_id );
        }
        $lines = array();
        foreach ( $order->get_items() as $item ) {
            $product = $item->get_product();
            $lines[] = array(
                'sku'        => $product ? $product->get_sku() : '',
                'product_id' => $product ? $product->get_id() : 0,
                'name'       => $item->get_name(),
                'quantity'   => $item->get_quantity(),
                'total'      => $item->get_total(),
            );
        }
        return array(
            'order_id'   => $order->get_id(),
            'number'     => $order->get_order_number(),
            'status'     => $order->get_status(),
            'currency'   => $order->get_currency(),
            'total'      => $order->get_total(),
            'email'      => $order->get_billing_email(),
            'customer_id'=> $order->get_customer_id(),
            'lines'      => $lines,
            'created_at' => $order->get_date_created() ? $order->get_date_created()->date( DATE_ATOM ) : null,
        );
    }

    public function enqueue( $type, array $data ) {
        if ( ! $this->client->is_connected() ) {
            return;
        }
        wp_schedule_single_event( time() + 1, self::CRON_HOOK, array( $type, $data ) );
    }

    public function dispatch( $type, $data ) {
        if ( ! $this->client->is_connected() ) {
            return;
        }
        $payload = array(
            'type'        => $type,
            'site_url'    => home_url(),
            'occurred_at' => gmdate( 'c' ),
            'data'        => $data,
        );
        $this->client->request( 'POST', '/events', $payload, array(
            'Idempotency-Key' => wp_generate_uuid4(),
        ) );
    }
}
