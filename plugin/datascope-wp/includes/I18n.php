<?php

namespace DataScope;

final class I18n
{
    public static function boot()
    {
        add_filter('gettext_datascope-wp', [self::class, 'translate'], 10, 3);
        add_action('admin_post_datascope_language', [self::class, 'save']);
    }
    public static function language()
    {
        // Preserve the existing interface until the user explicitly chooses English.
        return get_user_meta(get_current_user_id(), 'datascope_language', true) === 'en' ? 'en' : 'mk';
    }
    public static function messages()
    {
        static $catalogs = [];
        $language = self::language();
        if (!isset($catalogs[$language])) {
            $path = dirname(DATASCOPE_FILE) . '/languages/' . $language . '.json';
            $catalogs[$language] = is_readable($path) ? json_decode(file_get_contents($path), true) : [];
        }
        return $catalogs[$language] ?? [];
    }
    public static function translate($translated, $text, $domain)
    {
        return self::messages()[$text] ?? $translated;
    }
    public static function selector()
    {
        if (!current_user_can('datascope_use')) {
            return '';
        }
        $id = wp_unique_id('datascope-language-');
        return '<form class="datascope-language" lang="' . esc_attr(self::language()) . '" method="post" action="' . esc_url(admin_url('admin-post.php')) . '" style="margin:16px 0;display:flex;gap:12px;align-items:center;flex-wrap:wrap">'
            . '<input type="hidden" name="action" value="datascope_language">'
            . wp_nonce_field('datascope_language', '_wpnonce', true, false)
            . '<label for="' . esc_attr($id) . '">Language / Јазик</label> '
            . '<select id="' . esc_attr($id) . '" name="language">'
            . '<option value="mk" lang="mk" ' . selected(self::language(), 'mk', false) . '>Македонски</option>'
            . '<option value="en" lang="en" ' . selected(self::language(), 'en', false) . '>English</option></select> '
            . '<button type="submit">' . esc_html__('Apply language', 'datascope-wp') . '</button>'
            . '<span>' . esc_html__('Save your work before changing language. The page will reload.', 'datascope-wp') . '</span></form>';
    }
    public static function save()
    {
        if (!current_user_can('datascope_use')) {
            wp_die(esc_html__('Forbidden', 'datascope-wp'), '', ['response' => 403]);
        }
        check_admin_referer('datascope_language');
        $language = $_POST['language'] ?? '';
        if (!is_string($language) || !in_array($language, ['mk', 'en'], true)) {
            wp_die(esc_html__('Unsupported interface language.', 'datascope-wp'), '', ['response' => 400]);
        }
        update_user_meta(get_current_user_id(), 'datascope_language', $language);
        wp_safe_redirect(wp_get_referer() ?: admin_url('admin.php?page=datascope'));
        exit;
    }
}
