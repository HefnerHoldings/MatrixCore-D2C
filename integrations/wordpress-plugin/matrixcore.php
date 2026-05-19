<?php
/**
 * Plugin Name:       MatrixCORE for WooCommerce
 * Plugin URI:        https://matrixcore.no/wordpress
 * Description:       Kobler WooCommerce-butikken til MatrixCORE som kontroll-plan. Synker produkter, priser, lager og kunder, og eksponerer PHP-hooks for tema-utviklere.
 * Version:           0.1.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Hefner Holdings
 * Author URI:        https://hefnerholdings.com
 * License:           Proprietary
 * Text Domain:       matrixcore
 * Domain Path:       /languages
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

define( 'MATRIXCORE_PLUGIN_VERSION', '0.1.0' );
define( 'MATRIXCORE_PLUGIN_FILE', __FILE__ );
define( 'MATRIXCORE_PLUGIN_DIR', plugin_dir_path( __FILE__ ) );
define( 'MATRIXCORE_PLUGIN_URL', plugin_dir_url( __FILE__ ) );
define( 'MATRIXCORE_PLUGIN_BASENAME', plugin_basename( __FILE__ ) );

require_once MATRIXCORE_PLUGIN_DIR . 'includes/class-matrixcore-autoloader.php';
MatrixCORE_Autoloader::register();

// Sørg for at de globale hook-funksjonene (matrixcore_get_segment, …)
// alltid er tilgjengelige for tema, selv før klassen først refereres.
require_once MATRIXCORE_PLUGIN_DIR . 'includes/class-matrixcore-hooks.php';

register_activation_hook( __FILE__, array( 'MatrixCORE_Plugin', 'activate' ) );
register_deactivation_hook( __FILE__, array( 'MatrixCORE_Plugin', 'deactivate' ) );

add_action( 'plugins_loaded', array( 'MatrixCORE_Plugin', 'instance' ) );
