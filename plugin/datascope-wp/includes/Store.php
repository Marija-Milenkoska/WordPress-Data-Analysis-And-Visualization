<?php

namespace DataScope;

final class Store
{
    public const MAX_BYTES = 10485760;
    // Account deletion always removes private analytics; WordPress post reassignment
    // does not imply consent to transfer these datasets to another account.
    public static function delete_user_data($user_id)
    {
        global $wpdb;
        $user_id = absint($user_id);
        if (!$user_id) {
            return;
        }
        $result = self::locked(function () use ($wpdb, $user_id) {
            update_user_meta($user_id, 'datascope_deleting', true);
            foreach (['dashboards', 'datasets', 'prototypes'] as $kind) {
                if ($wpdb->delete($wpdb->prefix . 'datascope_' . $kind, ['owner_id' => $user_id], ['%d']) === false) {
                    return self::error('cleanup_failed', 'DataScope account cleanup failed. Retry before deleting the account.', 500);
                }
            }
            return true;
        });
        if (is_wp_error($result)) {
            wp_die(esc_html($result->get_error_message()));
        }
    }
    public static function migrate()
    {
        global $wpdb;
        $collate = $wpdb->get_charset_collate();
        foreach (['datasets','dashboards'] as $kind) {
            $table = $wpdb->prefix . 'datascope_' . $kind;
            dbDelta("CREATE TABLE $table (
                id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
                owner_id bigint(20) unsigned NOT NULL,
                title varchar(200) NOT NULL,
                revision bigint(20) unsigned NOT NULL DEFAULT 1,
                dataset_id bigint(20) unsigned NOT NULL DEFAULT 0,
                payload longtext NOT NULL,
                byte_size bigint(20) unsigned NOT NULL,
                created_at datetime NOT NULL,
                updated_at datetime NOT NULL,
                create_key varchar(80) DEFAULT NULL,
                request_hash varchar(64) DEFAULT NULL,
                PRIMARY KEY  (id),
                UNIQUE KEY owner_request (owner_id,create_key),
                KEY owner_id (owner_id),
                KEY dataset_id (dataset_id)
            ) $collate;");
            if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', $wpdb->esc_like($table))) !== $table) {
                wp_die('DataScope migration failed. Check database permissions.');
            }
        }
        $admin = get_role('administrator');
        if ($admin) {
            $admin->add_cap('datascope_use');
            $admin->add_cap('datascope_manage_all');
        }
        add_option('datascope_quota_count', 20, '', false);
        add_option('datascope_quota_bytes', 52428800, '', false);
    }
    public static function error($code, $message, $status = 400, $fields = [])
    {
        return new \WP_Error($code, __($message, 'datascope-wp'), ['status' => $status,'fields' => $fields]);
    }
    public static function permission($request)
    {
        if (!is_user_logged_in()) {
            return self::error('not_logged_in', 'Најави се во WordPress.', 401);
        }
        if (!current_user_can('datascope_use')) {
            return self::error('forbidden', 'Немаш DataScope пристап. Контактирај администратор.', 403);
        }
        if (!wp_verify_nonce($request->get_header('X-WP-Nonce'), 'wp_rest')) {
            return self::error('invalid_nonce', 'Сесијата е истечена. Освежи ја страницата.', 403);
        }
        return true;
    }
    public static function routes()
    {
        foreach (['datasets','dashboards'] as $kind) {
            register_rest_route('datascope/v1', "/$kind", [
                ['methods' => 'GET','callback' => fn($r)=>self::listing($kind, $r),'permission_callback' => [self::class,'permission']],
                ['methods' => 'POST','callback' => fn($r)=>self::mutate($kind, $r),'permission_callback' => [self::class,'permission']],
            ]);
            register_rest_route('datascope/v1', "/$kind/(?P<id>[1-9][0-9]*)", [
                ['methods' => 'GET','callback' => fn($r)=>self::get($kind, (int)$r['id']),'permission_callback' => [self::class,'permission']],
                ['methods' => 'PUT,DELETE','callback' => fn($r)=>self::mutate($kind, $r),'permission_callback' => [self::class,'permission']],
            ]);
        }
        add_filter('rest_post_dispatch', function ($response, $server, $request) {
            if (str_starts_with($request->get_route(), '/datascope/v1/')) {
                $response = rest_ensure_response($response);
                $response->header('Cache-Control', 'private, no-store, max-age=0');
                $response->header('Vary', 'Cookie, X-WP-Nonce');
            }
            return $response;
        }, 10, 3);
    }
    private static function table($kind)
    {
        global $wpdb;
        return $wpdb->prefix . 'datascope_' . $kind;
    }
    public static function row($kind, $id)
    {
        global $wpdb;
        return $wpdb->get_row($wpdb->prepare('SELECT * FROM ' . self::table($kind) . ' WHERE id = %d', $id));
    }
    public static function allowed($row)
    {
        return $row && current_user_can('datascope_use') && ((int)$row->owner_id === get_current_user_id() || current_user_can('datascope_manage_all'));
    }
    private static function meta($r)
    {
        return ['id' => (int)$r->id,'ownerId' => (int)$r->owner_id,'title' => $r->title,'revision' => (int)$r->revision,'datasetId' => (int)$r->dataset_id,'bytes' => (int)$r->byte_size,'createdAt' => $r->created_at,'updatedAt' => $r->updated_at];
    }
    public static function get($kind, $id)
    {
        $row = self::row($kind, $id);
        if (!self::allowed($row)) {
            return self::error('not_found', 'Записот не е достапен.', 404);
        }
        if ($kind === 'dashboards' && !self::allowed(self::row('datasets', $row->dataset_id))) {
            return self::error('not_found', 'Dataset не е достапен.', 404);
        }
        return new \WP_REST_Response(array_merge(self::meta($row), ['data' => json_decode($row->payload)]));
    }
    public static function listing($kind, $r)
    {
        global $wpdb;
        $page = filter_var($r->get_param('page') ?? 1, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1,'max_range' => 100000]]);
        $size = filter_var($r->get_param('per_page') ?? 10, FILTER_VALIDATE_INT, ['options' => ['min_range' => 1,'max_range' => 50]]);
        if ($page === false || $size === false) {
            return self::error('invalid_page', 'page ≥1; per_page 1–50.');
        }
        $scope = $r->get_param('scope') ?? 'mine';
        if (!in_array($scope, ['mine','all'], true) || ($scope === 'all' && !current_user_can('datascope_manage_all'))) {
            return self::error('forbidden', 'Недозволен scope.', 403);
        }
        $where = $scope === 'all' ? '1=1' : $wpdb->prepare('owner_id = %d', get_current_user_id());
        $search = $r->get_param('search') ?? '';
        if (!is_string($search) || strlen($search) > 800) {
            return self::error('invalid_search', 'Невалидно пребарување.');
        }
        if ($search !== '') {
            $where .= $wpdb->prepare(' AND title LIKE %s', '%' . $wpdb->esc_like($search) . '%');
        }
        $sort = $r->get_param('sort') ?? 'newest';
        $orders = ['newest' => 'id DESC','oldest' => 'id ASC','title' => 'title ASC, id ASC','updated' => 'updated_at DESC, id DESC'];
        if (!is_string($sort) || !isset($orders[$sort])) {
            return self::error('invalid_sort', 'Невалидно сортирање.');
        }
        $table = self::table($kind);
        $total = (int)$wpdb->get_var("SELECT COUNT(*) FROM $table WHERE $where");
        $rows = $wpdb->get_results($wpdb->prepare("SELECT id,owner_id,title,revision,dataset_id,byte_size,created_at,updated_at FROM $table WHERE $where ORDER BY {$orders[$sort]} LIMIT %d OFFSET %d", $size, ($page - 1) * $size));
        return new \WP_REST_Response(['items' => array_map([self::class,'meta'], $rows),'total' => $total,'page' => $page,'perPage' => $size]);
    }
    public static function mutate($kind, $r)
    {
        global $wpdb;
        if (strlen($r->get_body()) > self::MAX_BYTES) {
            return self::error('too_large', 'Максимален JSON payload: 10 MiB.', 413);
        }
        $body = json_decode($r->get_body());
        if (json_last_error() !== JSON_ERROR_NONE || !is_object($body)) {
            return self::error('invalid_json', 'Испрати валиден JSON object.');
        }
        return self::locked(fn() => self::write($kind, $r, $body));
    }
    public static function writable_account()
    {
        return get_userdata(get_current_user_id()) && !get_user_meta(get_current_user_id(), 'datascope_deleting', true);
    }
    public static function locked($callback)
    {
        global $wpdb;
        // Atomic INSERT on the unique options key serializes quota checks and cross-table writes.
        // A crashed request's lease expires after five minutes; normal requests are short/bounded.
        $lock = 'datascope_write_lock';
        $old = get_option($lock);
        if (is_array($old) && ($old['time'] ?? 0) < time() - 300) {
            $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name=%s AND option_value=%s", $lock, maybe_serialize($old)));
            wp_cache_delete($lock, 'options');
        }
        $token = ['time' => time(),'token' => wp_generate_uuid4()];
        if (!add_option($lock, $token, '', false)) {
            return self::error('busy', 'Во тек е друга промена. Обиди се повторно.', 409);
        }
        try {
            return $callback();
        } finally {
            $wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name=%s AND option_value=%s", $lock, maybe_serialize($token)));
            wp_cache_delete($lock, 'options');
        }
    }
    private static function write($kind, $r, $body)
    {
        global $wpdb;
        if (!self::writable_account()) {
            return self::error('account_deleted', 'Account is being removed.', 403);
        }
        $method = $r->get_method();
        $id = (int)$r['id'];
        $table = self::table($kind);
        $row = $id ? self::row($kind, $id) : null;
        $createKey = $method === 'POST' ? $r->get_header('X-DataScope-Request') : null;
        if ($createKey) {
            if (!preg_match('/^[a-zA-Z0-9_-]{20,80}$/D', $createKey)) {
                return self::error('invalid_request_key', 'Невалиден request key.');
            }
            $existing = $wpdb->get_row($wpdb->prepare("SELECT id,request_hash FROM $table WHERE owner_id=%d AND create_key=%s", get_current_user_id(), $createKey));
            if ($existing) {
                return hash_equals($existing->request_hash, hash('sha256', $r->get_body())) ? self::get($kind, (int)$existing->id) : self::error('request_key_conflict', 'Request key веќе е употребен за друга содржина.', 409);
            }
        }
        if ($id && !self::allowed($row)) {
            return self::error('not_found', 'Записот не е достапен.', 404);
        }
        if ($id && (!isset($body->revision) || !is_int($body->revision) || $body->revision !== (int)$row->revision)) {
            return self::error('conflict', 'Записот е променет. Прочитај ја новата верзија пред зачувување.', 409);
        }
        if ($method === 'DELETE') {
            if (count((array)$body) !== 1) {
                return self::error('invalid_fields', 'DELETE прифаќа само revision.');
            }
            if ($kind === 'datasets') {
                $deps = $wpdb->get_results($wpdb->prepare('SELECT id,title FROM ' . self::table('dashboards') . ' WHERE dataset_id=%d ORDER BY id LIMIT 50', $id));
                if ($deps) {
                    return new \WP_Error('in_use', __('Прво отстрани ги зависните dashboards.', 'datascope-wp'), ['status' => 409,'dependencies' => $deps]);
                }
            }
            if ($wpdb->delete($table, ['id' => $id,'revision' => $body->revision], ['%d','%d']) !== 1) {
                return self::error('write_failed', 'Бришењето не успеа. Повтори.', 500);
            }
            return new \WP_REST_Response(['deleted' => true,'id' => $id]);
        }
        if ($id && $kind === 'datasets') {
            if (array_diff(array_keys((array)$body), ['revision','title']) || !isset($body->title) || !is_string($body->title) || trim($body->title) === '' || preg_match_all('/./us', $body->title) > 200) {
                return self::error('immutable_dataset', 'Dataset rows и типови се непроменлива снимка. PUT дозволува само title и revision.');
            }
            $data = json_decode($row->payload);
            $data->title = $body->title;
        } else {
            $data = clone $body;
            if ($id) {
                unset($data->revision);
            }
        }
        $datasetId = 0;
        $dataset = null;
        if ($kind === 'dashboards') {
            if (!isset($data->datasetId) || !is_int($data->datasetId)) {
                return self::error('invalid_dataset', 'Потребен е datasetId.');
            }
            $datasetRow = self::row('datasets', $data->datasetId);
            if (!self::allowed($datasetRow)) {
                return self::error('not_found', 'Dataset не е достапен.', 404);
            }
            // Keep dashboard and data under the same owner, even for a manager editing another user's record.
            if ((int)$datasetRow->owner_id !== (int)($row->owner_id ?? get_current_user_id())) {
                return self::error('owner_mismatch', 'Dashboard и dataset мора да имаат ист сопственик.', 403);
            }
            if (($data->datasetRevision ?? 0) !== 1) {
                return self::error('conflict', 'Непозната dataset snapshot revision.', 409);
            }
            $dataset = json_decode($datasetRow->payload);
            $datasetId = (int)$datasetRow->id;
        }
        $errors = Contracts::validate($kind === 'datasets' ? 'Dataset' : 'DashboardConfig', $data, $dataset);
        if ($errors) {
            return self::error('validation_failed', 'Провери ги означените полиња.', 422, $errors);
        }
        $payload = wp_json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($payload === false || strlen($payload) > self::MAX_BYTES) {
            return self::error('too_large', 'Нормализираните податоци се над 10 MiB.', 413);
        }
        $owner = (int)($row->owner_id ?? get_current_user_id());
        $count = (int)$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $table WHERE owner_id=%d", $owner));
        $limit = $kind === 'datasets' ? (int)get_option('datascope_quota_count', 20) : 50;
        if (!$id && $count >= $limit) {
            return self::error('quota_exceeded', 'Надминат број зачувани записи.', 413);
        }
        if ($kind === 'datasets') {
            $bytes = (int)$wpdb->get_var($wpdb->prepare("SELECT COALESCE(SUM(byte_size),0) FROM $table WHERE owner_id=%d", $owner));
            if ($bytes - ($row->byte_size ?? 0) + strlen($payload) > (int)get_option('datascope_quota_bytes', 52428800)) {
                return self::error('quota_exceeded', 'Надмината квота за зачувани податоци.', 413);
            }
        }
        $fields = ['owner_id' => $owner,'title' => $data->title,'revision' => $id ? (int)$row->revision + 1 : 1,'dataset_id' => $datasetId,'payload' => $payload,'byte_size' => strlen($payload),'updated_at' => current_time('mysql', true)];
        // Avoid WordPress logging the SQL (and private payload) on database errors.
        $previous_suppression = $wpdb->suppress_errors(true);
        try {
            if ($id) {
                $ok = $wpdb->update($table, $fields, ['id' => $id,'revision' => $body->revision]);
            } else {
                $fields['created_at'] = $fields['updated_at'];
                if ($createKey) {
                    $fields['create_key'] = $createKey;
                    $fields['request_hash'] = hash('sha256', $r->get_body());
                }$ok = $wpdb->insert($table, $fields);
                $id = (int)$wpdb->insert_id;
            }
        } finally {
            $wpdb->suppress_errors($previous_suppression);
        }
        if ($ok === false || $ok === 0) {
            return self::error('write_failed', 'Промената не успеа. Повтори.', 500);
        }
        $response = self::get($kind, $id);
        $response->set_status($method === 'POST' ? 201 : 200);
        return $response;
    }
    public static function private_page()
    {
        if (!defined('DONOTCACHEPAGE')) {
            define('DONOTCACHEPAGE', true);
        }
        nocache_headers();
        if (!headers_sent()) {
            header('Cache-Control: private, no-store, max-age=0');
            header('Vary: Cookie', false);
        }
    }
    public static function shortcode($attributes)
    {
        self::private_page();
        $id = absint($attributes['id'] ?? 0);
        $row = self::row('dashboards', $id);
        if (!is_user_logged_in()) {
            return '<p class="datascope-access">' . esc_html__('DataScope: потребна е најава.', 'datascope-wp') . ' <a href="' . esc_url(wp_login_url(get_permalink())) . '">' . esc_html__('Најави се', 'datascope-wp') . '</a></p>';
        }
        if (!self::allowed($row) || !self::allowed(self::row('datasets', $row->dataset_id))) {
            return '<p class="datascope-access">' . esc_html__('DataScope: записот не е достапен. Потребна е дозвола.', 'datascope-wp') . '</p>';
        }
        Plugin::enqueue('frontend/embed.tsx', 'datascope-viewer');
        // Never inline rows, widget configuration or private titles into page HTML.
        return I18n::selector() . '<div class="datascope-viewer" lang="' . esc_attr(I18n::language()) . '" data-dashboard-id="' . esc_attr($id) . '"><p role="status">' . esc_html__('Се вчитува приватниот dashboard…', 'datascope-wp') . '</p><noscript>' . esc_html__('Потребен е JavaScript за интерактивниот приказ.', 'datascope-wp') . '</noscript></div>';
    }
}
