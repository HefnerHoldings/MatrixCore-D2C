<?php
/**
 * Plugin Name: MatrixCore Gateway for WooCommerce
 * Plugin URI: https://matrixcore.no
 * Description: Dyp to-veis AI integrasjon mellom MatrixCore Operativsystem og WooCommerce.
 * Version: 1.0.0
 * Author: MatrixCore
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit; // Exit if accessed directly.
}

class MatrixCore_Woo_Gateway {

    public function __construct() {
        add_action( 'rest_api_init', array( $this, 'register_rest_routes' ) );
    }

    public function register_rest_routes() {
        register_rest_route( 'matrixcore/v1', '/seo/product/(?P<id>\d+)', array(
            'methods'  => 'POST',
            'callback' => array( $this, 'update_product_seo' ),
            'permission_callback' => array( $this, 'check_permissions' ),
        ) );
    }

    public function check_permissions() {
        // I produksjon vil vi sjekke MatrixCore API keys eller 
        // verifisere WooCommerce Consumer Secret.
        // For POC: krever bare at brukeren kan redigere produkter (App Password).
        return current_user_can( 'edit_products' );
    }

    public function update_product_seo( $request ) {
        $product_id = $request['id'];
        $seo_title = $request->get_param( 'seo_title' );
        $seo_desc = $request->get_param( 'seo_meta_description' );

        $product = wc_get_product( $product_id );
        if ( ! $product ) {
            return new WP_Error( 'no_product', 'Produkt ikke funnet', array( 'status' => 404 ) );
        }

        // Støtte for Yoast SEO
        if ( defined( 'WPSEO_VERSION' ) ) {
            if ( ! empty( $seo_title ) ) {
                update_post_meta( $product_id, '_yoast_wpseo_title', $seo_title );
            }
            if ( ! empty( $seo_desc ) ) {
                update_post_meta( $product_id, '_yoast_wpseo_metadesc', $seo_desc );
            }
        }

        // Støtte for RankMath
        if ( class_exists( 'RankMath' ) ) {
            if ( ! empty( $seo_title ) ) {
                update_post_meta( $product_id, 'rank_math_title', $seo_title );
            }
            if ( ! empty( $seo_desc ) ) {
                update_post_meta( $product_id, 'rank_math_description', $seo_desc );
            }
        }

        return rest_ensure_response( array(
            'ok' => true,
            'message' => 'SEO oppdatert av MatrixCore AI',
            'product_id' => $product_id
        ) );
    }
}

new MatrixCore_Woo_Gateway();
