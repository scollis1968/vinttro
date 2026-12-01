<?php
if (!defined('ABSPATH')) exit;

class Vinttro_Shortcodes {

    private const SCRIPT_HANDLE = 'vinttro-app-js';
    private const STYLE_HANDLE  = 'vinttro-app-css';

    public function __construct() {
        add_shortcode('vinttro_client_screen', [$this, 'render_client_dashboard']);
        add_shortcode('vinttro_event_list',    [$this, 'render_event_list']);

        add_action('wp_enqueue_scripts', [$this, 'register_assets']);
        add_filter('script_loader_tag',  [$this, 'add_module_type'], 10, 3);
    }

    public function add_module_type($tag, $handle, $src) {
        if (self::SCRIPT_HANDLE === $handle) {
            return sprintf(
                '<script type="module" src="%s" id="%s-js"></script>' . "\n",
                esc_url($src),
                esc_attr($handle)
            );
        }
        return $tag;
    }

    private function resolve_api_base(): ?string {
        if (defined('VINTTRO_API_BASE') && VINTTRO_API_BASE) {
            return untrailingslashit(esc_url_raw(VINTTRO_API_BASE));
        }

        if (defined('VINTTRO_NODE_URL') && VINTTRO_NODE_URL) {
            $node = untrailingslashit(esc_url_raw(VINTTRO_NODE_URL));
            return preg_replace('#/api$#', '', $node) . '/api';
        }

        error_log('[Vinttro_Shortcodes] Missing VINTTRO_API_BASE / VINTTRO_NODE_URL in wp-config.php.');
        return null;
    }

    public function register_assets() {
        $js_path  = VINTTRO_PATH . 'build/dashboard.js';
        $css_path = VINTTRO_PATH . 'build/dashboard.css';

        wp_register_script(
            self::SCRIPT_HANDLE,
            VINTTRO_URL . 'build/dashboard.js',
            [],
            file_exists($js_path) ? filemtime($js_path) : '2.0.0',
            true
        );

        wp_register_style(
            self::STYLE_HANDLE,
            VINTTRO_URL . 'build/dashboard.css',
            [],
            file_exists($css_path) ? filemtime($css_path) : '2.0.0'
        );

        $api_base = $this->resolve_api_base();

        // Merge into window.vinttroConfig so properties from other CTI hooks are preserved
        $config = [
            'apiBase' => $api_base,
            'nonce'   => wp_create_nonce('wp_rest'),
        ];

        $json_config = wp_json_encode($config);
        if ($json_config) {
            $inline = sprintf(
                'window.vinttroConfig = Object.assign({}, window.vinttroConfig, %s); window.vinttroDashboardConfig = Object.assign({}, window.vinttroDashboardConfig, window.vinttroConfig);',
                $json_config
            );
            wp_add_inline_script(self::SCRIPT_HANDLE, $inline, 'before');
        }
    }

    private function enqueue_app_assets() {
        wp_enqueue_script(self::SCRIPT_HANDLE);
        wp_enqueue_style(self::STYLE_HANDLE);
    }

    public function render_client_dashboard($atts) {
        $params = shortcode_atts([
            'client_id' => isset($_GET['client_id']) ? sanitize_text_field($_GET['client_id']) : 'C-10492',
        ], $atts);

        $this->enqueue_app_assets();

        return sprintf(
            '<div id="vinttro-client-dashboard" data-client-id="%s"><div style="padding: 24px; text-align: center; color: #64748b;">Loading Client Record...</div></div>',
            esc_attr($params['client_id'])
        );
    }

    public function render_event_list($atts) {
        $params = shortcode_atts([
            'account_id' => isset($_GET['account_id']) ? sanitize_text_field($_GET['account_id']) : '',
        ], $atts);

        $this->enqueue_app_assets();

        return sprintf(
            '<div id="vinttro-event-list" data-account-id="%s"><div style="padding: 24px; text-align: center; color: #64748b;">Loading Events...</div></div>',
            esc_attr($params['account_id'])
        );
    }
}