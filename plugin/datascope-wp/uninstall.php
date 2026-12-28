<?php

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}
if (get_option('datascope_delete_on_uninstall')) {
    global $wpdb;
    // Only this plugin's fixed, prefixed table. User input never enters the identifier.
    $wpdb->query("DROP TABLE IF EXISTS {$wpdb->prefix}datascope_prototypes");
    $wpdb->query("DROP TABLE IF EXISTS {$wpdb->prefix}datascope_dashboards");
    $wpdb->query("DROP TABLE IF EXISTS {$wpdb->prefix}datascope_datasets");
    delete_option('datascope_quota_count');
    delete_option('datascope_quota_bytes');
    delete_option('datascope_write_lock');
    foreach (wp_roles()->roles as $role_name => $role) {
        $wp_role = get_role($role_name);
        $wp_role->remove_cap('datascope_use');
        $wp_role->remove_cap('datascope_manage_all');
    }
    $page = 1;
    do {
        $ids = get_users(['fields' => 'ID','number' => 100,'paged' => $page++]);
        foreach ($ids as $id) {
            delete_user_meta($id, 'datascope_language');
            $user = new WP_User($id);
            $user->remove_cap('datascope_use');
            $user->remove_cap('datascope_manage_all');
        }
    } while (count($ids) === 100);
    delete_option('datascope_schema_version');
    delete_option('datascope_delete_on_uninstall');
}
