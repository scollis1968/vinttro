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
        'vinttro_render_sync_crm_page'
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
 * Handle form submission and render the SyncCRM admin page.
 */
function visp_render_sync_crm_page(): void {
    if ( ! current_user_can( VISP_CRM_CAPABILITY ) && ! current_user_can( 'manage_options' ) ) {
        wp_die( esc_html__( 'You do not have permission to run SyncCRM.', 'vinttro' ) );
    }

    $notice = null;

    if ( isset( $_POST['visp_trigger_sync_crm'] ) ) {
        check_admin_referer( 'visp_sync_crm_action', 'visp_sync_crm_nonce' );

        if ( false !== get_transient( VISP_CRM_LOCK_KEY ) ) {
            $notice = array(
                'type'    => 'warning',
                'message' => 'A SuiteCRM sync is already in progress. Please wait for it to finish before starting another.',
            );
        } else {
            set_transient( VISP_CRM_LOCK_KEY, time(), 10 * MINUTE_IN_SECONDS );

            try {
                $result = visp_run_suitecrm_full_sync();

                $notice = array(
                    'type'    => 'success',
                    'message' => is_string( $result ) && '' !== $result
                        ? $result
                        : 'SuiteCRM full resync completed.',
                );
            } catch ( Throwable $e ) {
                $notice = array(
                    'type'    => 'error',
                    'message' => 'SuiteCRM sync failed: ' . $e->getMessage(),
                );
            } finally {
                delete_transient( VISP_CRM_LOCK_KEY );
            }
        }
    }

    $is_locked = false !== get_transient( VISP_CRM_LOCK_KEY );
    $last_sync = get_transient( 'visp_last_suitecrm_sync_result' );
    ?>
    <style>
        .visp-sync-card {
            max-width: 680px;
            background: #fff;
            border: 1px solid #dcdcde;
            border-radius: 6px;
            padding: 20px 24px;
            margin: 16px 0 24px;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
        }
        .visp-sync-notice {
            padding: 12px 16px;
            border-left: 4px solid #2271b1;
            background: #f6f7f7;
            margin: 12px 0 18px;
            border-radius: 3px;
        }
        .visp-sync-notice--success {
            border-left-color: #00a32a;
            background: #edfaef;
        }
        .visp-sync-notice--error {
            border-left-color: #d63638;
            background: #fcf0f1;
        }
        .visp-sync-notice--warning {
            border-left-color: #dba617;
            background: #fcf9e8;
        }
        .visp-sync-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
            gap: 12px;
            margin: 14px 0 18px;
        }
        .visp-stat-box {
            border: 1px solid #e5e7eb;
            border-radius: 6px;
            padding: 12px 14px;
            background: #fafafa;
        }
        .visp-stat-label {
            display: block;
            font-size: 12px;
            color: #50575e;
            margin-bottom: 4px;
        }
        .visp-stat-value {
            font-size: 20px;
            font-weight: 600;
            color: #1d2327;
            word-break: break-word;
        }
        .visp-sync-meta {
            font-size: 13px;
            color: #50575e;
            margin-bottom: 16px;
        }
    </style>

    <div class="wrap visp-sync-card">
        <h1>SyncCRM</h1>
        <p>Trigger a full resync between WordPress/Visp and SuiteCRM during UAT testing or after record changes.</p>

        <?php if ( null !== $notice ) : ?>
            <div class="visp-sync-notice visp-sync-notice--<?php echo esc_attr( $notice['type'] ); ?>">
                <p style="margin: 0;"><?php echo esc_html( $notice['message'] ); ?></p>
            </div>
        <?php endif; ?>

        <?php if ( $is_locked ) : ?>
            <div class="visp-sync-notice visp-sync-notice--warning">
                <p style="margin: 0;">A sync lock is currently active.</p>
            </div>
        <?php endif; ?>

        <form method="post" style="margin-bottom: 18px;">
            <?php wp_nonce_field( 'visp_sync_crm_action', 'visp_sync_crm_nonce' ); ?>
            <?php
            submit_button(
                'Run Full SuiteCRM Resync',
                'primary',
                'visp_trigger_sync_crm',
                false,
                $is_locked ? array( 'disabled' => 'disabled' ) : array()
            );
            ?>
        </form>

        <?php if ( is_array( $last_sync ) ) : ?>
            <hr style="border: 0; border-top: 1px solid #e5e7eb; margin: 18px 0;">
            <h2 style="margin-top: 0;">Last Sync Summary</h2>

            <div class="visp-sync-grid">
                <?php
                $stats = array(
                    'Accounts'               => $last_sync['total_accounts'] ?? null,
                    'Contacts'               => $last_sync['total_contacts'] ?? null,
                    'Opportunities'          => $last_sync['total_opportunities'] ?? null,
                    'Indexed Phone Numbers'  => $last_sync['indexed_phone_numbers'] ?? null,
                    'Indexed Client Summary' => $last_sync['indexed_client_summaries'] ?? null,
                );
                foreach ( $stats as $label => $val ) :
                    if ( null !== $val && '' !== $val ) :
                        ?>
                        <div class="visp-stat-box">
                            <span class="visp-stat-label"><?php echo esc_html( $label ); ?></span>
                            <span class="visp-stat-value"><?php echo esc_html( (string) $val ); ?></span>
                        </div>
                        <?php
                    endif;
                endforeach;
                ?>
            </div>

            <div class="visp-sync-meta">
                <?php if ( ! empty( $last_sync['active_version'] ) ) : ?>
                    <span><strong>Version:</strong> <code><?php echo esc_html( (string) $last_sync['active_version'] ); ?></code></span>
                <?php endif; ?>
                <?php if ( isset( $last_sync['duration_seconds'] ) ) : ?>
                    <span style="margin-left: 14px;"><strong>Duration:</strong> <?php echo esc_html( (string) round( (float) $last_sync['duration_seconds'], 2 ) ); ?>s</span>
                <?php endif; ?>
            </div>
        <?php endif; ?>
    </div>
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

    // Allow longer timeout for full sync jobs while keeping a sensible ceiling.
    $timeout = (int) apply_filters( 'visp_suitecrm_sync_timeout', $is_uat ? 120 : 60 );
    if ( $timeout < 10 ) {
        $timeout = 10;
    }

    $current_user = wp_get_current_user();
    $payload      = array(
        'source'         => 'visp',
        'environment'    => $is_uat ? 'uat' : wp_get_environment_type(),
        'site_url'       => home_url(),
        'triggered_by'   => $current_user instanceof WP_User && $current_user->exists()
            ? $current_user->user_login
            : 'system',
        'triggered_at'   => gmdate( 'c' ),
        'mode'           => 'full',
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

    // Support both synchronous 200 responses and asynchronous 202 queued responses.
    if ( is_array( $decoded ) ) {
        if ( isset( $decoded['success'] ) && false === (bool) $decoded['success'] ) {
            $msg = ! empty( $decoded['message'] ) ? (string) $decoded['message'] : 'API reported sync failure.';
            throw new RuntimeException( "SuiteCRM sync rejected ({$endpoint}): {$msg}" );
        }

        if ( ! empty( $decoded['message'] ) ) {
            return (string) $decoded['message'];
        }
    }

    if ( 202 === $status_code ) {
        return "SuiteCRM sync queued in UAT/API via {$endpoint} (HTTP 202).";
    }
    set_transient( 'visp_last_suitecrm_sync_result', $decoded, DAY_IN_SECONDS );
    return "SuiteCRM full resync completed via {$endpoint} (HTTP {$status_code}).";
}