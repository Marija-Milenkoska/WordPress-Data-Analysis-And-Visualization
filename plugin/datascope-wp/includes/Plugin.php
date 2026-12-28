<?php

namespace DataScope;

final class Plugin
{
    public const SCHEMA = '3';
    public static function supported()
    {
        return version_compare(PHP_VERSION, '8.2', '>=') && version_compare(get_bloginfo('version'), '6.8', '>=');
    }
    public static function activate($network_wide = false)
    {
        if ($network_wide || is_multisite()) {
            wp_die(esc_html__('DataScope 0.1 supports single-site WordPress only.', 'datascope-wp'));
        }
        if (!self::supported()) {
            wp_die(esc_html__('DataScope requires WordPress 6.8+ and PHP 8.2+.', 'datascope-wp'));
        }
        self::migrate();
    }
    public static function migrate()
    {
        global $wpdb;
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        $table = $wpdb->prefix . 'datascope_prototypes';
        $collate = $wpdb->get_charset_collate();
        dbDelta("CREATE TABLE $table (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            owner_id bigint(20) unsigned NOT NULL,
            payload longtext NOT NULL,
            updated_at datetime NOT NULL,
            PRIMARY KEY  (id),
            UNIQUE KEY owner_id (owner_id)
        ) $collate;");
        if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
            wp_die(esc_html__('DataScope table creation failed. Check database permissions.', 'datascope-wp'));
        }
        Store::migrate();
        update_option('datascope_schema_version', self::SCHEMA, false);
        add_option('datascope_delete_on_uninstall', false, '', false);
    }
    public static function deactivate()
    {
        // Deliberately retain all data. Uninstall is a separate, explicit action.
    }
    public static function boot()
    {
        add_action('init', function () {
            load_plugin_textdomain('datascope-wp', false, dirname(plugin_basename(DATASCOPE_FILE)) . '/languages');
        });
        if (!self::supported() || is_multisite()) {
            add_action('admin_notices', function () {
                echo '<div class="notice notice-error"><p>' . esc_html__('DataScope requires single-site WordPress 6.8+ and PHP 8.2+.', 'datascope-wp') . '</p></div>';
            });
            return;
        }
        if (get_option('datascope_schema_version') !== self::SCHEMA) {
            self::migrate();
        }
        add_action('admin_menu', function () {
            add_menu_page('DataScope', 'DataScope', 'datascope_use', 'datascope', [self::class, 'page'], 'dashicons-chart-bar', 26);
        });
        add_action('admin_enqueue_scripts', [self::class, 'assets']);
        add_filter('script_loader_tag', function ($tag, $handle) {
            return in_array($handle, ['datascope-app','datascope-viewer'], true) ? str_replace('<script ', '<script type="module" ', $tag) : $tag;
        }, 10, 2);
        add_action('rest_api_init', [self::class, 'routes']);
        add_action('rest_api_init', [Store::class, 'routes']);
        add_shortcode('datascope_dashboard', [Store::class, 'shortcode']);
        add_action('template_redirect', function () {
            if (is_singular() && has_shortcode(get_post_field('post_content', get_queried_object_id()), 'datascope_dashboard')) {
                Store::private_page();
            }
        });
        add_action('admin_post_datascope_settings', [self::class, 'settings']);
        add_action('delete_user', [Store::class, 'delete_user_data'], 10, 1);
    }
    public static function assets($hook)
    {
        if ($hook !== 'toplevel_page_datascope') {
            return;
        }
        self::enqueue('frontend/main.tsx', 'datascope-app');
    }
    public static function enqueue($source, $handle)
    {
        load_plugin_textdomain('datascope-wp', false, dirname(plugin_basename(DATASCOPE_FILE)) . '/languages');
        $path = dirname(DATASCOPE_FILE) . '/build/.vite/manifest.json';
        if (!is_readable($path)) {
            return;
        }
        $manifest = json_decode(file_get_contents($path), true);
        $entry = $manifest[$source] ?? null;
        if (!$entry || !isset($entry['file'])) {
            return;
        }
        $base = plugins_url('build/', DATASCOPE_FILE);
        // Vite hashes already bust caches. A ?ver suffix gives the entry a
        // different module identity from lazy chunks importing that same URL.
        if (wp_script_is($handle, 'enqueued')) {
            return;
        }
        wp_enqueue_script($handle, $base . $entry['file'], [], null, true);
        // Shared chunks can own CSS after multi-entry code splitting.
        $seen = [];
        $styles = function ($key) use (&$styles, &$seen, $manifest, $base, $handle) {
            if (isset($seen[$key])) {
                return;
            } $seen[$key] = true;
            $item = $manifest[$key] ?? [];
            foreach (($item['imports'] ?? []) as $dependency) {
                $styles($dependency);
            }
            foreach (($item['css'] ?? []) as $css) {
                wp_enqueue_style($handle . '-' . md5($css), $base . $css, [], null);
            }
        };
        $styles($source);
        $config = ['api' => rest_url('datascope/v1/prototype'), 'root' => rest_url('datascope/v1/'), 'nonce' => wp_create_nonce('wp_rest'), 'nonceUrl' => admin_url('admin-ajax.php?action=rest-nonce'), 'localeData' => (object) []];
        $catalog = dirname(DATASCOPE_FILE) . '/languages/messages.json';
        $messages = [];
        foreach (is_readable($catalog) ? json_decode(file_get_contents($catalog), true) : [] as $message) {
            $translated = __($message, 'datascope-wp');
            if ($translated !== $message) {
                $messages[$message] = $translated;
            }
        }
        $config['messages'] = (object)$messages;
        $config['language'] = I18n::language();
        wp_add_inline_script($handle, 'window.DataScopeWP=' . wp_json_encode($config) . ';', 'before');
    }
    public static function page()
    {
        if (!current_user_can('datascope_use')) {
            return;
        }
        if (!is_readable(dirname(DATASCOPE_FILE) . '/build/.vite/manifest.json')) {
            echo '<div class="notice notice-error"><p>' . esc_html__('Build assets missing. Run npm run build and reinstall the plugin ZIP.', 'datascope-wp') . '</p></div>';
        }
        echo I18n::selector();
        echo '<div id="datascope-root" lang="' . esc_attr(I18n::language()) . '"></div>';
        if (!current_user_can('manage_options')) {
            return;
        }
        echo '<details style="margin:24px"><summary>' . esc_html__('Plugin data settings', 'datascope-wp') . '</summary><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '">';
        wp_nonce_field('datascope_settings');
        echo '<input type="hidden" name="action" value="datascope_settings"><p><label><input type="checkbox" name="delete_data" value="1" ' . checked(get_option('datascope_delete_on_uninstall'), true, false) . '> ' . esc_html__('Delete DataScope data when uninstalling the plugin (deactivation retains data).', 'datascope-wp') . '</label></p>';
        echo '<p><label>' . esc_html__('Dataset quota (1–200):', 'datascope-wp') . ' <input type="number" min="1" max="200" name="quota_count" value="' . esc_attr(get_option('datascope_quota_count', 20)) . '"></label></p>';
        echo '<p><label>' . esc_html__('Storage quota MiB (1–500):', 'datascope-wp') . ' <input type="number" min="1" max="500" name="quota_mib" value="' . esc_attr((int)get_option('datascope_quota_bytes', 52428800) / 1048576) . '"></label></p>';
        echo '<p>' . esc_html__('Access: enter an existing WordPress user ID. Leave blank to keep access unchanged.', 'datascope-wp') . '</p><p><label>' . esc_html__('User ID:', 'datascope-wp') . ' <input type="number" min="1" name="access_user"></label> <label>' . esc_html__('Access action', 'datascope-wp') . ' <select name="access_action"><option value="grant">' . esc_html__('Grant DataScope use', 'datascope-wp') . '</option><option value="revoke">' . esc_html__('Revoke DataScope use', 'datascope-wp') . '</option></select></label></p>';
        submit_button(__('Save settings', 'datascope-wp'));
        echo '</form></details>';
    }
    public static function settings()
    {
        if (!current_user_can('manage_options')) {
            wp_die(__('Forbidden', 'datascope-wp'), '', ['response' => 403]);
        }
        check_admin_referer('datascope_settings');
        $count = filter_var($_POST['quota_count'] ?? 20, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1,'max_range' => 200]]);
        $mib = filter_var($_POST['quota_mib'] ?? 50, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1,'max_range' => 500]]);
        if ($count === false || $mib === false) {
            wp_die(__('Invalid quota.', 'datascope-wp'));
        }
        if (!empty($_POST['access_user'])) {
            $user = get_userdata(absint($_POST['access_user']));
            if (!$user || in_array('administrator', $user->roles, true)) {
                wp_die(__('Choose an existing non-administrator user.', 'datascope-wp'));
            }
            if (($_POST['access_action'] ?? '') === 'grant') {
                $user->add_cap('datascope_use');
            } elseif (($_POST['access_action'] ?? '') === 'revoke') {
                $user->remove_cap('datascope_use');
            } else {
                wp_die(__('Invalid access action.', 'datascope-wp'));
            }
        }
        update_option('datascope_quota_count', $count, false);
        update_option('datascope_quota_bytes', $mib * 1048576, false);
        update_option('datascope_delete_on_uninstall', isset($_POST['delete_data']) && $_POST['delete_data'] === '1', false);
        wp_safe_redirect(admin_url('admin.php?page=datascope'));
        exit;
    }
    public static function permission()
    {
        return current_user_can('manage_options');
    }
    public static function routes()
    {
        register_rest_route('datascope/v1', '/prototype', [
            ['methods' => 'GET', 'callback' => [self::class, 'read'], 'permission_callback' => [self::class, 'permission']],
            ['methods' => 'POST', 'callback' => [self::class, 'save'], 'permission_callback' => [self::class, 'permission']],
        ]);
    }
    public static function read()
    {
        global $wpdb;
        $data = $wpdb->get_var($wpdb->prepare("SELECT payload FROM {$wpdb->prefix}datascope_prototypes WHERE owner_id = %d", get_current_user_id()));
        $response = new \WP_REST_Response($data ? json_decode($data, true) : null);
        $response->header('Cache-Control', 'private, no-store');
        return $response;
    }
    public static function save($request)
    {
        return Store::locked(fn() => self::save_result($request));
    }
    private static function save_result($request)
    {
        global $wpdb;
        if (!Store::writable_account()) {
            return Store::error('account_deleted', 'Account is being removed.', 403);
        }
        if (strlen($request->get_body()) > 65536) {
            return new \WP_Error('too_large', __('Prototype limit: 64 KiB.', 'datascope-wp'), ['status' => 413]);
        }
        $data = $request->get_json_params();
        if (!is_array($data) || !isset($data['column'], $data['sum'], $data['count']) || !is_string($data['column']) || strlen($data['column']) > 200 || !is_numeric($data['sum']) || !is_finite((float) $data['sum']) || !is_int($data['count']) || $data['count'] < 1 || $data['count'] > 1000) {
            return new \WP_Error('invalid_result', __('Expected column, finite sum and count 1–1000.', 'datascope-wp'), ['status' => 400]);
        }
        // T02 stores a small client-computed result, not raw data or a trusted financial fact.
        $clean = ['column' => sanitize_text_field($data['column']), 'sum' => (float) $data['sum'], 'count' => $data['count']];
        $ok = $wpdb->replace($wpdb->prefix . 'datascope_prototypes', ['owner_id' => get_current_user_id(), 'payload' => wp_json_encode($clean), 'updated_at' => current_time('mysql', true)], ['%d', '%s', '%s']);
        if ($ok === false) {
            return new \WP_Error('save_failed', __('Could not save. Please retry.', 'datascope-wp'), ['status' => 500]);
        }
        $response = new \WP_REST_Response($clean, 200);
        $response->header('Cache-Control', 'private, no-store');
        return $response;
    }
}
