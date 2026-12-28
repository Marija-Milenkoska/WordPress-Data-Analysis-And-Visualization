<?php

/**
 * Plugin Name: DataScope WP
 * Description: Private typed datasets, CSV import and WordPress analytics foundation.
 * Version: 0.6.1
 * Requires at least: 6.8
 * Requires PHP: 8.2
 * License: GPL-2.0-or-later
 * Text Domain: datascope-wp
 * Domain Path: /languages
 */

namespace DataScope;

if (!defined('ABSPATH')) {
    exit;
}
define('DATASCOPE_FILE', __FILE__);
require_once __DIR__ . '/includes/Plugin.php';
require_once __DIR__ . '/includes/I18n.php';
require_once __DIR__ . '/includes/Contracts.php';
require_once __DIR__ . '/includes/Store.php';
register_activation_hook(__FILE__, [Plugin::class, 'activate']);
register_deactivation_hook(__FILE__, [Plugin::class, 'deactivate']);
add_action('plugins_loaded', [I18n::class, 'boot'], 9);
add_action('plugins_loaded', [Plugin::class, 'boot']);
