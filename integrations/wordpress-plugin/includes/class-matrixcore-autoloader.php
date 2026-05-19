<?php
/**
 * PSR-ish autoloader for MatrixCORE plugin-klasser.
 *
 * Klasse `MatrixCORE_Foo_Bar` mappes til `includes/class-matrixcore-foo-bar.php`.
 *
 * @package MatrixCORE
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class MatrixCORE_Autoloader {

    public static function register() {
        spl_autoload_register( array( __CLASS__, 'load' ) );
    }

    public static function load( $class ) {
        if ( strpos( $class, 'MatrixCORE_' ) !== 0 ) {
            return;
        }
        $file = strtolower( str_replace( '_', '-', $class ) );
        $path = MATRIXCORE_PLUGIN_DIR . 'includes/class-' . $file . '.php';
        if ( file_exists( $path ) ) {
            require_once $path;
        }
    }
}
