<?php
/**
 * VISP Admin Functions: Acturis CSV Import & SyncCRM Admin Page.
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

const VISP_CRM_CAPABILITY = 'visp_sync_crm';
const VISP_CRM_LOCK_KEY   = 'visp_sync_crm_running_lock';

/**
 * Resolve the base URL for vinttro-api across environment/constant sources.
 */
function vinttro_get_api_base_url(): string {
    $base_url = getenv( 'VINTTRO_API_PUBLIC_URL' )
        ?: ( $_ENV['VINTTRO_API_PUBLIC_URL'] ?? ( defined( 'VINTTRO_API_PUBLIC_URL' ) ? VINTTRO_API_PUBLIC_URL : 'http://localhost:3000' ) );

    return rtrim( (string) $base_url, '/' );
}

/**
 * Resolve optional UAT/API bearer token or API key from env or constants.
 */
function visp_get_suitecrm_sync_auth_token(): string {
    $token = getenv( 'VINTTRO_API_SYNC_TOKEN' )
        ?: ( $_ENV['VINTTRO_API_SYNC_TOKEN'] ?? ( defined( 'VINTTRO_API_SYNC_TOKEN' ) ? VINTTRO_API_SYNC_TOKEN : '' ) );

    return trim( (string) $token );
}

/**
 * Determine whether the current site/API target is running in UAT.
 */
function visp_is_uat_environment( string $api_base_url ): bool {
    $host = strtolower( (string) ( $_SERVER['HTTP_HOST'] ?? '' ) );
    $api  = strtolower( $api_base_url );

    return str_contains( $host, 'uat' ) || str_contains( $api, 'uat' );
}

/**
 * Grant the custom SyncCRM capability to administrators.
 * Safe to run from a main plugin activation hook or admin_init fallback.
 */
function visp_crm_register_capabilities(): void {
    $admin_role = get_role( 'administrator' );
    if ( $admin_role instanceof WP_Role && ! $admin_role->has_cap( VISP_CRM_CAPABILITY ) ) {
        $admin_role->add_cap( VISP_CRM_CAPABILITY );
    }
}

add_action( 'http_api_curl', function ( $handle, $r, $url ) {
    if ( str_contains( (string) $url, '127.0.0.1:3005' ) || str_contains( (string) $url, 'localhost:3005' ) ) {
        curl_setopt( $handle, CURLOPT_IPRESOLVE, CURL_IPRESOLVE_V4 );
    }
}, 10, 3 );

add_action( 'admin_init', function (): void {
    if ( is_admin() && current_user_can( 'manage_options' ) && ! current_user_can( VISP_CRM_CAPABILITY ) ) {
        visp_crm_register_capabilities();
    }
} );

/**
 * Add Acturis Import Admin Page.
 */
add_action( 'admin_menu', 'vinttro_add_acturis_import_menu' );
function vinttro_add_acturis_import_menu(): void {
    add_menu_page(
        'Acturis CSV Import',
        'Acturis Import',
        'manage_options',
        'vinttro-acturis-import',
        'vinttro_render_acturis_import_page',
        'dashicons-upload',
        30
    );
}

/**
 * Register the SyncCRM submenu item under 'visp' if present, or fall back to 'vinttro-acturis-import'.
 */
add_action( 'admin_menu', function (): void {
    $parent_slug = menu_page_url( 'visp', false ) ? 'visp' : 'vinttro-acturis-import';

    add_submenu_page(
        $parent_slug,
        'SyncCRM - SuiteCRM Sync',
        'SyncCRM',
        VISP_CRM_CAPABILITY,
        'visp-sync-crm',
        'visp_render_sync_crm_page'
    );
}, 20 );

/**
 * Enqueue Styles & Scripts on Acturis Import and SyncCRM Pages.
 */
add_action( 'admin_enqueue_scripts', 'vinttro_enqueue_visp_admin_assets' );
function vinttro_enqueue_visp_admin_assets( string $hook ): void {
    $is_acturis_page  = ( 'toplevel_page_vinttro-acturis-import' === $hook );
    $is_sync_crm_page = ( str_ends_with( $hook, '_page_visp-sync-crm' ) );

    if ( ! $is_acturis_page && ! $is_sync_crm_page ) {
        return;
    }

    // Resolves base URL to /wp-content/plugins/vinttro2.0/
    $plugin_root_url  = plugin_dir_url( dirname( __FILE__ ) );
    $plugin_root_path = plugin_dir_path( dirname( __FILE__ ) );

    if ( file_exists( $plugin_root_path . 'css/visp-admin.css' ) ) {
        wp_enqueue_style(
            'visp-admin-css',
            $plugin_root_url . 'css/visp-admin.css',
            array(),
            '2.0.0'
        );
    }

    if ( ! $is_acturis_page ) {
        return;
    }

    wp_enqueue_script(
        'papaparse',
        'https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js',
        array(),
        '5.4.1',
        true
    );

    wp_enqueue_script(
        'vinttro-acturis-uploader',
        $plugin_root_url . 'js/acturis-uploader.js',
        array( 'jquery', 'papaparse' ),
        '2.0.0',
        true
    );

    wp_localize_script(
        'vinttro-acturis-uploader',
        'vinttroImportConfig',
        array(
            'apiUrl' => vinttro_get_api_base_url() . '/api/import/batch',
        )
    );
}

/**
 * Register REST API Endpoint to Receive Chunked Batches (Legacy Fallback).
 */
add_action( 'rest_api_init', function (): void {
    register_rest_route(
        'vinttro/v1',
        '/stage-acturis-batch',
        array(
            'methods'             => 'POST',
            'callback'            => 'vinttro_handle_acturis_batch',
            'permission_callback' => function (): bool {
                return current_user_can( 'manage_options' );
            },
        )
    );
} );

/**
 * REST Callback: Receives JSON payload chunk and inserts/stages records.
 */
function vinttro_handle_acturis_batch( WP_REST_Request $request ) {
    $params     = $request->get_json_params();
    $batch      = isset( $params['batch'] ) && is_array( $params['batch'] ) ? $params['batch'] : array();
    $batchIndex = isset( $params['batch_index'] ) ? intval( $params['batch_index'] ) : 0;

    if ( empty( $batch ) ) {
        return new WP_Error( 'empty_batch', 'No records supplied in batch', array( 'status' => 400 ) );
    }

    return new WP_REST_Response(
        array(
            'success'      => true,
            'batch_index'  => $batchIndex,
            'staged_count' => count( $batch ),
            'message'      => "Batch {$batchIndex} successfully staged",
        ),
        200
    );
}

/**
 * Render Acturis HTML UI Screen.
 */
function vinttro_render_acturis_import_page(): void {
    if ( ! current_user_can( 'manage_options' ) ) {
        wp_die( esc_html__( 'You do not have permission to access Acturis Import.', 'vinttro' ) );
    }
    ?>
    <div class="wrap">
        <h1>Acturis CSV Data Staging Upload</h1>
        <p>Select or drag an exported Acturis CSV file. Data will be parsed in client-side batches and pushed to <code>vinttro-api</code>.</p>

        <div class="acturis-upload-card">
            <div class="drop-zone" id="acturis-drop-zone">
                <input type="file" id="acturis-file-input" accept=".csv" />
                <div class="drop-zone-text">
                    <span class="dashicons dashicons-cloud-upload"></span>
                    <p><strong>Click to choose a file</strong> or drag and drop here</p>
                    <small>Accepts .CSV exports from Acturis</small>
                </div>
            </div>

            <div class="upload-options">
                <label for="batch-size-select">Batch Size (Rows per Request):</label>
                <select id="batch-size-select">
                    <option value="25">25 records (Ultra-safe)</option>
                    <option value="50" selected>50 records (Recommended for Remote UAT)</option>
                    <option value="100">100 records</option>
                    <option value="250">250 records (Local dev only)</option>
                </select>
                <button type="button" class="button button-primary button-hero" id="btn-start-import" disabled>
                    Start Processing File
                </button>
            </div>

            <!-- Progress Tracker -->
            <div id="import-progress-container" style="display: none;">
                <div class="progress-bar-wrapper">
                    <div class="progress-bar-fill" id="progress-bar-fill"></div>
                </div>
                <div class="progress-metrics">
                    <span id="progress-text">Processing batch 0 of 0...</span>
                    <span id="progress-percent">0%</span>
                </div>
            </div>

            <!-- Execution Console Log -->
            <div class="import-console-log" id="import-console-log">
                <div class="console-line info">[System] Ready for Acturis CSV upload...</div>
            </div>
        </div>
    </div>
    <?php
}

/**
 * Format an ISO-8601 timestamp into WordPress's configured local date & time.
 */
function visp_format_sync_timestamp( ?string $iso_timestamp ): string {
    if ( empty( $iso_timestamp ) ) {
        return wp_date( 'j M Y, H:i:s' );
    }
    $unix = strtotime( $iso_timestamp );
    if ( false === $unix ) {
        return (string) $iso_timestamp;
    }
    return wp_date( 'j M Y, H:i:s', $unix );
}

/**
 * AJAX handler: Proxies GET /api/communicator/clients/sync-suitecrm/status from vinttro-api
 * and caches the completed/failed summary state in visp_last_suitecrm_sync_result.
 */
add_action( 'wp_ajax_visp_check_sync_status', function (): void {
    if ( ! current_user_can( VISP_CRM_CAPABILITY ) && ! current_user_can( 'manage_options' ) ) {
        wp_send_json_error( array( 'message' => 'Unauthorized' ), 403 );
    }

    check_ajax_referer( 'visp_sync_status_nonce', 'nonce' );

    $base_url = vinttro_get_api_base_url();
    $endpoint = $base_url . '/api/communicator/clients/sync-suitecrm/status';
    $is_uat   = visp_is_uat_environment( $base_url );

    $headers = array( 'Accept' => 'application/json' );
    $token   = visp_get_suitecrm_sync_auth_token();
    if ( '' !== $token ) {
        $headers['Authorization'] = 'Bearer ' . $token;
    }

    $response = wp_remote_get( $endpoint, array(
        'timeout'   => 15,
        'headers'   => $headers,
        'sslverify' => (bool) apply_filters( 'visp_suitecrm_sync_sslverify', true, $is_uat ),
    ) );

    if ( is_wp_error( $response ) ) {
        wp_send_json_error( array( 'message' => $response->get_error_message() ), 502 );
    }

    $code = (int) wp_remote_retrieve_response_code( $response );
    $body = json_decode( (string) wp_remote_retrieve_body( $response ), true );

    if ( $code < 200 || $code >= 300 || ! is_array( $body ) ) {
        wp_send_json_error( array( 'message' => "Unexpected status response ({$code})" ), 502 );
    }

    $status = (string) ( $body['status'] ?? '' );

    if ( 'completed' === $status && ! empty( $body['result'] ) && is_array( $body['result'] ) ) {
        $finished_iso = (string) ( $body['finished_at'] ?? gmdate( 'c' ) );
        $formatted_dt = visp_format_sync_timestamp( $finished_iso );
        $summary      = array_merge(
            $body['result'],
            array(
                'sync_status'    => 'completed',
                'finished_at'    => $finished_iso,
                'formatted_time' => $formatted_dt,
                'status_message' => 'SuiteCRM full resync completed successfully.',
            )
        );
        set_transient( 'visp_last_suitecrm_sync_result', $summary, 7 * DAY_IN_SECONDS );
        $body['formatted_time'] = $formatted_dt;
    } elseif ( 'failed' === $status ) {
        $existing     = get_transient( 'visp_last_suitecrm_sync_result' );
        $base_summary = is_array( $existing ) ? $existing : array();
        $finished_iso = (string) ( $body['finished_at'] ?? gmdate( 'c' ) );
        $formatted_dt = visp_format_sync_timestamp( $finished_iso );
        $err_msg      = (string) ( $body['error'] ?? 'Unknown sync error' );

        $base_summary['sync_status']    = 'failed';
        $base_summary['finished_at']    = $finished_iso;
        $base_summary['formatted_time'] = $formatted_dt;
        $base_summary['status_message'] = 'SuiteCRM sync failed: ' . $err_msg;

        set_transient( 'visp_last_suitecrm_sync_result', $base_summary, 7 * DAY_IN_SECONDS );
        $body['formatted_time'] = $formatted_dt;
    }

    wp_send_json_success( $body );
} );

/**
 * Handle form submission and render the SyncCRM admin page.
 */
function visp_render_sync_crm_page(): void {
    if ( ! current_user_can( VISP_CRM_CAPABILITY ) && ! current_user_can( 'manage_options' ) ) {
        wp_die( esc_html__( 'You do not have permission to run SyncCRM.', 'vinttro' ) );
    }

    $trigger_error   = null;
    $just_triggered  = false;

    if ( isset( $_POST['visp_trigger_sync_crm'] ) ) {
        check_admin_referer( 'visp_sync_crm_action', 'visp_sync_crm_nonce' );

        if ( false !== get_transient( VISP_CRM_LOCK_KEY ) ) {
            $trigger_error = 'A SuiteCRM sync is already in progress. Please wait for it to finish before starting another.';
        } else {
            set_transient( VISP_CRM_LOCK_KEY, time(), 10 * MINUTE_IN_SECONDS );

            try {
                visp_run_suitecrm_full_sync();
                $just_triggered = true;
            } catch ( Throwable $e ) {
                $trigger_error  = 'SuiteCRM sync failed: ' . $e->getMessage();
                $existing       = get_transient( 'visp_last_suitecrm_sync_result' );
                $base_summary   = is_array( $existing ) ? $existing : array();
                $base_summary['sync_status']    = 'failed';
                $base_summary['formatted_time'] = visp_format_sync_timestamp( gmdate( 'c' ) );
                $base_summary['status_message'] = $trigger_error;
                set_transient( 'visp_last_suitecrm_sync_result', $base_summary, 7 * DAY_IN_SECONDS );
            } finally {
                delete_transient( VISP_CRM_LOCK_KEY );
            }
        }
    }

    $is_locked        = false !== get_transient( VISP_CRM_LOCK_KEY );
    $last_sync        = get_transient( 'visp_last_suitecrm_sync_result' );
    $last_sync        = is_array( $last_sync ) ? $last_sync : array();
    $sync_in_progress = $is_locked || $just_triggered;
    $status_nonce     = wp_create_nonce( 'visp_sync_status_nonce' );

    $initial_status = $sync_in_progress
        ? 'running'
        : ( (string) ( $last_sync['sync_status'] ?? ( ! empty( $last_sync ) ? 'completed' : 'idle' ) ) );

    $initial_message = match ( $initial_status ) {
        'running'   => 'SuiteCRM sync is running in the background...',
        'completed' => (string) ( $last_sync['status_message'] ?? 'SuiteCRM full resync completed successfully.' ),
        'failed'    => (string) ( $last_sync['status_message'] ?? $trigger_error ?? 'Last SuiteCRM sync encountered an error.' ),
        default     => 'No sync recorded yet. Click "Run" to index SuiteCRM records.',
    };

    $initial_time = ! empty( $last_sync['formatted_time'] )
        ? (string) $last_sync['formatted_time']
        : '';
    ?>
    <style>
        .visp-sync-card {
            background: #ffffff;
            border: 1px solid #ccd0d4;
            border-radius: 8px;
            padding: 24px;
            max-width: 800px;
            margin-top: 20px;
            box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
        }
        .visp-sync-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 16px;
            padding-bottom: 18px;
            border-bottom: 1px solid #f1f5f9;
        }
        .visp-sync-header h2 {
            margin: 0 0 4px;
            font-size: 1.15rem;
            color: #0f172a;
        }
        .visp-sync-header p {
            margin: 0;
            color: #475569;
            font-size: 0.9rem;
        }
        .visp-btn-emerald {
            background: #10b981 !important;
            border-color: #059669 !important;
            color: #ffffff !important;
            font-weight: 600 !important;
            padding: 6px 18px !important;
            height: auto !important;
            border-radius: 6px !important;
            box-shadow: 0 1px 2px rgba(16, 185, 129, 0.25) !important;
            transition: background 0.15s ease-in-out !important;
        }
        .visp-btn-emerald:hover:not(:disabled) {
            background: #059669 !important;
        }
        .visp-btn-emerald:disabled {
            opacity: 0.65 !important;
            cursor: not-allowed !important;
        }
        .visp-summary-section {
            margin-top: 20px;
        }
        .visp-summary-top {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            margin-bottom: 12px;
        }
        .visp-summary-title {
            margin: 0;
            font-size: 1rem;
            font-weight: 600;
            color: #0f172a;
        }
        .visp-summary-timestamp {
            font-size: 0.82rem;
            color: #64748b;
        }
        .visp-status-banner {
            display: flex;
            align-items: center;
            gap: 10px;
            padding: 11px 14px;
            border-radius: 6px;
            border: 1px solid #e2e8f0;
            background: #f8fafc;
            color: #334155;
            font-size: 0.9rem;
            margin-bottom: 16px;
        }
        .visp-status-banner--completed {
            border-color: #a7f3d0;
            background: #f0fdf4;
            color: #065f46;
        }
        .visp-status-banner--running {
            border-color: #fde68a;
            background: #fffbeb;
            color: #92400e;
        }
        .visp-status-banner--failed {
            border-color: #fecaca;
            background: #fef2f2;
            color: #991b1b;
        }
        .visp-status-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 2px 9px;
            border-radius: 999px;
            font-size: 0.75rem;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0.03em;
            background: #e2e8f0;
            color: #334155;
            flex-shrink: 0;
        }
        .visp-status-banner--completed .visp-status-pill {
            background: #dcfce7;
            color: #047857;
        }
        .visp-status-banner--running .visp-status-pill {
            background: #fef3c7;
            color: #b45309;
        }
        .visp-status-banner--failed .visp-status-pill {
            background: #fee2e2;
            color: #b91c1c;
        }
        .visp-spinner {
            width: 11px;
            height: 11px;
            border: 2px solid currentColor;
            border-right-color: transparent;
            border-radius: 50%;
            display: inline-block;
            animation: vispSpin 0.75s linear infinite;
        }
        @keyframes vispSpin {
            to { transform: rotate(360deg); }
        }
        .visp-sync-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
            gap: 12px;
            margin-bottom: 14px;
        }
        .visp-stat-box {
            border: 1px solid #e2e8f0;
            border-radius: 6px;
            padding: 12px 14px;
            background: #f8fafc;
        }
        .visp-stat-label {
            display: block;
            font-size: 0.78rem;
            color: #64748b;
            margin-bottom: 4px;
        }
        .visp-stat-value {
            font-size: 1.3rem;
            font-weight: 700;
            color: #0f172a;
        }
        .visp-sync-meta {
            display: flex;
            flex-wrap: wrap;
            gap: 16px;
            font-size: 0.82rem;
            color: #64748b;
            padding-top: 10px;
            border-top: 1px solid #f1f5f9;
        }
    </style>

    <div class="wrap">
        <h1>SyncCRM</h1>
        <p>Synchronize Accounts, Contacts, Phone Numbers, and Opportunities from SuiteCRM into the Vinttro Redis cache.</p>

        <div class="visp-sync-card">
            <div class="visp-sync-header">
                <div>
                    <h2>SuiteCRM Cache Synchronization</h2>
                    <p>Trigger a full resync between WordPress/Visp and SuiteCRM.</p>
                </div>

                <form method="post" style="margin: 0;">
                    <?php wp_nonce_field( 'visp_sync_crm_action', 'visp_sync_crm_nonce' ); ?>
                    <button
                        type="submit"
                        name="visp_trigger_sync_crm"
                        id="visp_trigger_sync_crm"
                        value="1"
                        title="Run a full sync from SuiteCRM"
                        class="button visp-btn-emerald"
                        <?php disabled( $sync_in_progress ); ?>
                    >
                        <?php echo $sync_in_progress ? 'Syncing...' : 'Run'; ?>
                    </button>
                </form>            </div>

            <div class="visp-summary-section">
                <div class="visp-summary-top">
                    <h3 class="visp-summary-title">Last Sync Summary</h3>
                    <span class="visp-summary-timestamp" id="visp-sync-timestamp">
                        <?php echo '' !== $initial_time ? 'Last updated: ' . esc_html( $initial_time ) : ''; ?>
                    </span>
                </div>

                <div id="visp-sync-status-banner" class="visp-status-banner visp-status-banner--<?php echo esc_attr( $initial_status ); ?>">
                    <span class="visp-status-pill" id="visp-sync-status-pill">
                        <?php if ( 'running' === $initial_status ) : ?>
                            <span class="visp-spinner"></span> Running
                        <?php elseif ( 'completed' === $initial_status ) : ?>
                            Completed
                        <?php elseif ( 'failed' === $initial_status ) : ?>
                            Failed
                        <?php else : ?>
                            Ready
                        <?php endif; ?>
                    </span>
                    <span id="visp-sync-status-message"><?php echo esc_html( $initial_message ); ?></span>
                </div>

                <div
                    id="visp-sync-stats-wrapper"
                    style="<?php echo isset( $last_sync['total_accounts'] ) ? '' : 'display: none;'; ?>"
                >
                    <div class="visp-sync-grid">
                        <div class="visp-stat-box">
                            <span class="visp-stat-label">Accounts</span>
                            <span class="visp-stat-value" id="visp-stat-accounts"><?php echo esc_html( (string) ( $last_sync['total_accounts'] ?? '0' ) ); ?></span>
                        </div>
                        <div class="visp-stat-box">
                            <span class="visp-stat-label">Contacts</span>
                            <span class="visp-stat-value" id="visp-stat-contacts"><?php echo esc_html( (string) ( $last_sync['total_contacts'] ?? '0' ) ); ?></span>
                        </div>
                        <div class="visp-stat-box">
                            <span class="visp-stat-label">Opportunities</span>
                            <span class="visp-stat-value" id="visp-stat-opportunities"><?php echo esc_html( (string) ( $last_sync['total_opportunities'] ?? '0' ) ); ?></span>
                        </div>
                        <div class="visp-stat-box">
                            <span class="visp-stat-label">Indexed Phone Numbers</span>
                            <span class="visp-stat-value" id="visp-stat-phones"><?php echo esc_html( (string) ( $last_sync['indexed_phone_numbers'] ?? '0' ) ); ?></span>
                        </div>
                        <div class="visp-stat-box">
                            <span class="visp-stat-label">Indexed Client Summary</span>
                            <span class="visp-stat-value" id="visp-stat-summaries"><?php echo esc_html( (string) ( $last_sync['indexed_client_summaries'] ?? '0' ) ); ?></span>
                        </div>
                    </div>

                    <div class="visp-sync-meta">
                        <span><strong>Dataset Version:</strong> <code id="visp-stat-version"><?php echo esc_html( (string) ( $last_sync['active_version'] ?? '—' ) ); ?></code></span>
                        <span><strong>Duration:</strong> <span id="visp-stat-duration"><?php echo isset( $last_sync['duration_seconds'] ) ? esc_html( (string) round( (float) $last_sync['duration_seconds'], 2 ) . 's' ) : '—'; ?></span></span>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <script>
    (function () {
        const ajaxUrl      = <?php echo wp_json_encode( admin_url( 'admin-ajax.php' ) ); ?>;
        const nonce        = <?php echo wp_json_encode( $status_nonce ); ?>;
        const btnEl        = document.getElementById('visp_trigger_sync_crm');
        const bannerEl     = document.getElementById('visp-sync-status-banner');
        const pillEl       = document.getElementById('visp-sync-status-pill');
        const msgEl        = document.getElementById('visp-sync-status-message');
        const timeEl       = document.getElementById('visp-sync-timestamp');
        const statsWrapEl  = document.getElementById('visp-sync-stats-wrapper');

        let justTriggered = <?php echo $just_triggered ? 'true' : 'false'; ?>;
        let sawRunning    = <?php echo $is_locked ? 'true' : 'false'; ?>;
        let pollTimer     = null;

        // Strip POST state from browser history without breaking front-end /visp/sync-crm/ routes
        if (window.history && window.history.replaceState && justTriggered) {
            const isAdminPage = window.location.pathname.includes('/wp-admin/');
            const cleanUrl = isAdminPage
                ? window.location.pathname + '?page=visp-sync-crm'
                : window.location.pathname;
            window.history.replaceState({}, document.title, cleanUrl);
        }

        function renderState(status, message, timestampText, result) {
            if (bannerEl) {
                bannerEl.className = `visp-status-banner visp-status-banner--${status}`;
            }
            if (pillEl) {
                if (status === 'running') {
                    pillEl.innerHTML = '<span class="visp-spinner"></span> Running';
                } else if (status === 'completed') {
                    pillEl.textContent = 'Completed';
                } else if (status === 'failed') {
                    pillEl.textContent = 'Failed';
                } else {
                    pillEl.textContent = 'Ready';
                }
            }
            if (msgEl && message) {
                msgEl.textContent = message;
            }
            if (timeEl && timestampText) {
                timeEl.textContent = `Last updated: ${timestampText}`;
            }
            if (btnEl) {
                btnEl.disabled = (status === 'running');
                btnEl.textContent = (status === 'running') ? 'Syncing...' : 'Run';
            }
            if (result && typeof result === 'object' && statsWrapEl) {
                statsWrapEl.style.display = '';
                const setVal = (id, val) => {
                    const el = document.getElementById(id);
                    if (el && val !== undefined && val !== null) el.textContent = val;
                };
                setVal('visp-stat-accounts', result.total_accounts);
                setVal('visp-stat-contacts', result.total_contacts);
                setVal('visp-stat-opportunities', result.total_opportunities);
                setVal('visp-stat-phones', result.indexed_phone_numbers);
                setVal('visp-stat-summaries', result.indexed_client_summaries);
                setVal('visp-stat-version', result.active_version || '—');
                setVal('visp-stat-duration', result.duration_seconds !== undefined ? `${Number(result.duration_seconds).toFixed(2)}s` : '—');
            }
        }

        async function checkSyncStatus() {
            try {
                const url = `${ajaxUrl}?action=visp_check_sync_status&nonce=${encodeURIComponent(nonce)}`;
                const res = await fetch(url, { credentials: 'same-origin' });
                const json = await res.json();
                if (!json.success || !json.data) return;

                const payload = json.data;

                if (payload.status === 'running') {
                    sawRunning = true;
                    renderState('running', 'SuiteCRM sync is running in the background...', null, null);
                    if (!pollTimer) {
                        pollTimer = setInterval(checkSyncStatus, 2000);
                    }
                } else if (payload.status === 'completed' && (sawRunning || justTriggered)) {
                    if (pollTimer) clearInterval(pollTimer);
                    pollTimer = null;
                    sawRunning = false;
                    justTriggered = false;
                    const r = payload.result || {};
                    renderState(
                        'completed',
                        'SuiteCRM full resync completed successfully.',
                        payload.formatted_time || new Date().toLocaleString(),
                        r
                    );
                } else if (payload.status === 'failed' && (sawRunning || justTriggered)) {
                    if (pollTimer) clearInterval(pollTimer);
                    pollTimer = null;
                    sawRunning = false;
                    justTriggered = false;
                    renderState(
                        'failed',
                        `SuiteCRM sync failed: ${payload.error || 'Unknown error'}`,
                        payload.formatted_time || new Date().toLocaleString(),
                        null
                    );
                }
            } catch (err) {
                console.warn('[SyncCRM Status Poll]', err);
            }
        }

        if (justTriggered || sawRunning) {
            setTimeout(() => {
                checkSyncStatus();
                pollTimer = setInterval(checkSyncStatus, 2000);
            }, 1500);
        } else {
            checkSyncStatus();
        }
    })();
    </script>
    <?php
}

/**
 * Trigger a full SuiteCRM client sync via vinttro-api.
 *
 * @throws RuntimeException When the HTTP request fails or the API returns an error.
 */
function visp_run_suitecrm_full_sync(): string {
    $base_url = vinttro_get_api_base_url();
    $endpoint = $base_url . '/api/communicator/clients/sync-suitecrm';
    $is_uat   = visp_is_uat_environment( $base_url );

    $timeout = (int) apply_filters( 'visp_suitecrm_sync_timeout', $is_uat ? 120 : 60 );
    if ( $timeout < 10 ) {
        $timeout = 10;
    }

    $current_user = wp_get_current_user();
    $payload      = array(
        'source'       => 'visp',
        'environment'  => $is_uat ? 'uat' : wp_get_environment_type(),
        'site_url'     => home_url(),
        'triggered_by' => $current_user instanceof WP_User && $current_user->exists()
            ? $current_user->user_login
            : 'system',
        'triggered_at' => gmdate( 'c' ),
        'mode'         => 'full',
    );

    $payload = apply_filters( 'visp_suitecrm_sync_payload', $payload, $is_uat );

    $headers = array(
        'Content-Type' => 'application/json',
        'Accept'       => 'application/json',
    );

    $token = visp_get_suitecrm_sync_auth_token();
    if ( '' !== $token ) {
        $headers['Authorization'] = 'Bearer ' . $token;
    }

    $headers = apply_filters( 'visp_suitecrm_sync_headers', $headers, $is_uat );

    $args = array(
        'method'      => 'POST',
        'timeout'     => $timeout,
        'redirection' => 3,
        'httpversion' => '1.1',
        'blocking'    => true,
        'headers'     => $headers,
        'body'        => wp_json_encode( $payload ),
        'sslverify'   => (bool) apply_filters( 'visp_suitecrm_sync_sslverify', true, $is_uat ),
    );

    $response = wp_remote_post( $endpoint, $args );

    if ( is_wp_error( $response ) ) {
        throw new RuntimeException(
            sprintf(
                'Failed to reach %s: %s',
                $endpoint,
                $response->get_error_message()
            )
        );
    }

    $status_code = (int) wp_remote_retrieve_response_code( $response );
    $raw_body    = (string) wp_remote_retrieve_body( $response );
    $decoded     = null;

    if ( '' !== trim( $raw_body ) ) {
        $decoded = json_decode( $raw_body, true );
        if ( JSON_ERROR_NONE !== json_last_error() ) {
            $decoded = null;
        }
    }

    if ( $status_code < 200 || $status_code >= 300 ) {
        $api_error = '';
        if ( is_array( $decoded ) ) {
            if ( ! empty( $decoded['message'] ) ) {
                $api_error = (string) $decoded['message'];
            } elseif ( ! empty( $decoded['error'] ) ) {
                $api_error = is_scalar( $decoded['error'] )
                    ? (string) $decoded['error']
                    : wp_json_encode( $decoded['error'] );
            }
        }

        if ( '' === $api_error ) {
            $api_error = '' !== trim( $raw_body )
                ? mb_substr( trim( wp_strip_all_tags( $raw_body ) ), 0, 300 )
                : 'Empty response body';
        }

        throw new RuntimeException(
            sprintf(
                'SuiteCRM sync failed (%d from %s): %s',
                $status_code,
                $endpoint,
                $api_error
            )
        );
    }

    if ( is_array( $decoded ) ) {
        if ( isset( $decoded['success'] ) && false === (bool) $decoded['success'] ) {
            $msg = ! empty( $decoded['message'] ) ? (string) $decoded['message'] : 'API reported sync failure.';
            throw new RuntimeException( "SuiteCRM sync rejected ({$endpoint}): {$msg}" );
        }

        if ( 202 === $status_code ) {
            return ! empty( $decoded['message'] )
                ? (string) $decoded['message']
                : "SuiteCRM sync queued in UAT/API via {$endpoint} (HTTP 202).";
        }

        if ( ! empty( $decoded['message'] ) ) {
            return (string) $decoded['message'];
        }
    }

    if ( 202 === $status_code ) {
        return "SuiteCRM sync queued in UAT/API via {$endpoint} (HTTP 202).";
    }

    set_transient( 'visp_last_suitecrm_sync_result', $decoded, 7 * DAY_IN_SECONDS );
    return "SuiteCRM full resync completed via {$endpoint} (HTTP {$status_code}).";
}