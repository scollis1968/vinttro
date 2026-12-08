<?php
error_log('VINTTRO: functions.php is definitely loading!');
/**
 * VINTTRO Custom Theme Functions - REPAIRED
 */

// 1. LINK TO PARENT THEME
add_action( 'wp_enqueue_scripts', 'vinttro_child_enqueue_styles' );
function vinttro_child_enqueue_styles() {
    wp_enqueue_style( 'parent-style', get_template_directory_uri() . '/style.css' );
    wp_enqueue_style( 'child-style', get_stylesheet_uri(), array( 'parent-style' ), wp_get_theme()->get('Version') );
}

// 1.a CONDITIONAL CSS (Only load on relevant pages)
add_action( 'wp_enqueue_scripts', function() {
    $current_url = $_SERVER['REQUEST_URI'];

    // Load only if URL contains /exchange/ OR if we are on a single listing page
    if ( strpos($current_url, '/exchange') !== false || is_singular('auto-listing') ) {
        wp_enqueue_style( 
            'vinttro-auto-listings', 
            get_stylesheet_directory_uri() . '/auto-listings.css', 
            array(), 
            '1.0.1' // Increment this version number to clear browser cache when you update the CSS
        );
    }
}, 20 );

/**
 * Conditionally enqueue Theme My Login custom styles only when needed.
 */
function vinttro_enqueue_tml_styles() {
    
    // 1. Check if the current page contains the TML shortcode
    $has_tml_shortcode = false;
    if ( is_singular() ) {
        $post = get_post();
        if ( $post && has_shortcode( $post->post_content, 'theme-my-login' ) ) {
            $has_tml_shortcode = true;
        }
    }

    // 2. Check if the page matches your standard TML page slugs 
    // (Adjust these slugs if you renamed them in your TML settings)
    $is_tml_page = is_page( array( 'login', 'register', 'lostpassword', 'reset-password' ) );

    // 3. Check if the native TML action is actively firing
    $is_tml_action = false;
    if ( function_exists( 'tml_get_action' ) && tml_get_action() ) {
        $is_tml_action = true;
    }

    // If any of our safety checks pass, safely load the standalone stylesheet
    if ( $has_tml_shortcode || $is_tml_page || $is_tml_action ) {
        wp_enqueue_style(
            'vinttro-tml-custom-styles',
            get_stylesheet_directory_uri() . '/css/theme-my-login.css',
            array(),          // Dependencies (Leave empty unless you want it to load strictly after another file)
            '1.0.0',          // Version number (Change this to bust browser cache when making changes)
            'all'             // Media type
        );
    }
}
add_action( 'wp_enqueue_scripts', 'vinttro_enqueue_tml_styles' );

/**
 * Clean up the Theme My Login username input field text string.
 */
function vinttro_filter_tml_labels( $translated_text, $text, $domain ) {
    if ( 'Username or Email Address' === $text ) {
        $translated_text = 'Username';
    }
    return $translated_text;
}
add_filter( 'gettext', 'vinttro_filter_tml_labels', 20, 3 );


// 2. SUITECRM V8 API INTEGRATION
add_action('user_register', 'suitecrm_store_user_id_after_registration', 10, 1);
function suitecrm_store_user_id_after_registration($user_id) {
    set_transient("suitecrm_user_$user_id", $user_id, 60); 
}

// 3. COMPLIANZ ACCESSIBILITY FIX
add_filter('cmplz_banner_html', function($html) {
    $search = '/(<summary.*?>)(.*?)(<input.*?class="cmplz-consent-checkbox".*?>)(.*?)(<\/summary>)/s';
    $replace = '$1$2$5$3$4'; 
    return preg_replace($search, $replace, $html);
}, 10, 1);

// 4. LOGO OVERLAP FIX
add_action( 'wp_head', function() {
    ?>
    <style id="vinttro-logo-force-fix">
        .vinttro-logo, figure.vinttro-logo, .wp-block-image.vinttro-logo {
            position: relative !important;
            z-index: 99999 !important;
            display: block !important;
            margin: -40px auto 0 auto !important;
            text-align: center !important;
        }
        .vinttro-logo img {
            max-width: 160px !important;
            width: 160px !important;
            height: auto !important;
        }
    </style>
    <?php
}, 9999 );

// 5. AUTO LISTING - SEARCH & SORT FILTER (REPAIRED)
// This version ONLY filters the cars and DOES NOT break the page layout.
add_action( 'pre_get_posts', function( $query ) {
    // Never run in admin
    if ( is_admin() ) return;

    // Only target the auto-listing post type
    // We REMOVED is_main_query() because shortcodes run sub-queries
    if ( $query->get('post_type') === 'auto-listing' || $query->get('post_type') === 'listing' ) {
        
        $current_url = $_SERVER['REQUEST_URI'];
        $tax_query = $query->get('tax_query') ?: array();
        if ( ! is_array($tax_query) ) $tax_query = array();

        // 1. HARD-CODED TAXONOMY LOGIC (Based on URL Path)
        if ( strpos($current_url, '/exchange/cars') !== false ) {
            $tax_query[] = array(
                'taxonomy' => 'vehicle_type',
                'field'    => 'slug',
                'terms'    => 'car', // Double check this slug in Admin -> Auto Listings -> Vehicle Type
                'operator' => 'IN',
            );
        } elseif ( strpos($current_url, '/exchange/bikes') !== false ) {
            $tax_query[] = array(
                'taxonomy' => 'vehicle_type',
                'field'    => 'slug',
                'terms'    => 'motorbike', // Double check this slug in Admin -> Auto Listings -> Vehicle Type
                'operator' => 'IN',
            );
        } elseif ( strpos($current_url, '/exchange/daily') !== false ) {
            $tax_query[] = array(
                'taxonomy' => 'vehicle_type',
                'field'    => 'slug',
                'terms'    => 'daily', // Double check this slug in Admin -> Auto Listings -> Vehicle Type
                'operator' => 'IN',
            );
        } elseif ( strpos($current_url, '/exchange/watches') !== false ) {
            $tax_query[] = array(
                'taxonomy' => 'vehicle_type',
                'field'    => 'slug',
                'terms'    => 'watches', // Double check this slug in Admin -> Auto Listings -> Vehicle Type
                'operator' => 'IN',
            );
        }

        // Apply the tax_query if we added something
        if ( ! empty( $tax_query ) ) {
            $query->set( 'tax_query', $tax_query );
        }

        // 2. DYNAMIC FILTERS (Meta Query)
        $meta_query = $query->get('meta_query') ?: array();
        if ( ! is_array($meta_query) ) $meta_query = array('relation' => 'AND');

        if ( ! empty( $_GET['make'] ) ) {
            $meta_query[] = array('key' => '_al_listing_make_display', 'value' => sanitize_text_field( $_GET['make'] ), 'compare' => '=');
        }
        if ( ! empty( $_GET['model'] ) ) {
            $meta_query[] = array('key' => '_al_listing_model_name', 'value' => sanitize_text_field( $_GET['model'] ), 'compare' => '=');
        }
        if ( ! empty( $_GET['max_price'] ) ) {
            $meta_query[] = array('key' => '_al_listing_price', 'value' => intval( $_GET['max_price'] ), 'type' => 'numeric', 'compare' => '<=');
        }

        if ( count($meta_query) > 1 ) {
            $query->set( 'meta_query', $meta_query );
        }
    }
});

// ==========================================================
// 🔍 0. THE SNIFFER (Run this once to find the real names)
// ==========================================================
add_action( 'init', function() {
    if ( is_admin() || !isset($_GET['vinttro_debug']) ) return;
    
    error_log("--- VINTTRO CLASS SNIFFER START ---");
    $classes = get_declared_classes();
    foreach($classes as $class) {
        if ( stripos($class, 'Listing') !== false || stripos($class, 'ALS_') !== false ) {
            error_log("FOUND: " . $class);
        }
    }
    error_log("--- VINTTRO CLASS SNIFFER END ---");
}, 999 );

// ==========================================================
// 🚗 5a. AUTO LISTING - SHORTCODE ATTRIBUTE HIJACK
// ==========================================================
add_filter( 'shortcode_atts_auto_listings_search', 'vinttro_shortcode_hijack', 10, 3 );
add_filter( 'shortcode_atts_als', 'vinttro_shortcode_hijack', 10, 3 );

function vinttro_shortcode_hijack( $out, $pairs, $atts ) {
    $form_id = isset($atts['id']) ? $atts['id'] : '';
    
    // Log this - if this shows up, we have finally found the door!
    error_log("VINTTRO: Shortcode Hijack triggered for Form ID: " . $form_id);

    global $wpdb;
    
    // Map IDs to Vehicle Types
    $map = ['6619' => 'car', '6625' => 'motorbike'];
    if ( !isset($map[$form_id]) ) return $out;

    $type = $map[$form_id];

    // 1. We force the plugin to forget any "Search Data" for this specific request
    // This is the "Amnesia" move
    add_filter( 'pre_option_auto_listings_search_data', '__return_false' );
    add_filter( 'pre_transient_auto_listings_search_data', '__return_false' );

    // 2. We manually clear the HTML cache for this specific form ID right now
    $wpdb->query( $wpdb->prepare("DELETE FROM $wpdb->options WHERE option_name = %s", '_transient_auto_listings_sf_' . $form_id) );
    
    return $out;
}

// ==========================================================
// 🔄 10. THE "MANUAL SYNC" (CALLING THE ENGINE DIRECTLY)
// ==========================================================
add_action( 'wp', function() {
    if ( is_admin() || strpos($_SERVER['REQUEST_URI'], '/exchange/') === false ) return;

    // This is the exact code that runs when you hit the "Update" button
    // We run it every time the page is loaded to ensure the index is fresh
    if ( class_exists( 'AutoListings\Listing\SearchData' ) ) {
        $sd = new \AutoListings\Listing\SearchData();
        $sd->update_all_search_data();
        error_log("VINTTRO: Update Button logic triggered via SearchData class.");
    }
}, 1 );


// ==========================================================
// 6. UI FIXES (JavaScript)
// ==========================================================
add_action( 'wp_footer', function() {
    ?>
    <script>
    document.addEventListener("DOMContentLoaded", function() {
        // Clear Filters Logic
        const resetBtn = document.querySelector('.als-reset');
        if (resetBtn) {
            resetBtn.textContent = 'Clear filter';
            resetBtn.addEventListener('click', function(e) {
                e.preventDefault();
                const form = this.closest('form.als');
                if (!form) return;
                form.querySelectorAll('select').forEach(select => {
                    select.value = '';
                    if (select.sumo) { select.sumo.unSelectAll(); select.sumo.reload(); }
                });
                const submitBtn = form.querySelector('button[type="submit"]');
                if (submitBtn) { submitBtn.click(); } else { form.submit(); }
            });
        }
    });

    // Dependent Dropdown Fix
    jQuery(document).on('change', 'select[name="make"]', function() {
        var $model_select = jQuery('select[name="model"]');
        setTimeout(function() {
            if ($model_select[0] && $model_select[0].sumo) {
                $model_select.prop('disabled', false);
                $model_select[0].sumo.reload();
            }
        }, 150);
    });


    </script>
    <?php
}, 100 );

// 7. ENVIRONMENT GATEKEEPER
add_action( 'template_redirect', function() {
    $is_production = ( strpos( $_SERVER['HTTP_HOST'], 'uat.' ) === false );
    if ( ! $is_production || current_user_can('manage_options') ) return;
    $restricted_paths = ['/exchange', '/x-dashboard', '/sell-your-car'];
    $current_path = $_SERVER['REQUEST_URI'];
    if ( strpos($current_path, '/under-construction') !== false ) return;
    foreach ( $restricted_paths as $path ) {
        if ( strpos( $current_path, $path ) !== false ) {
            wp_safe_redirect( home_url( '/under-construction/' ) );
            exit;
        }
    }
});

// 9. REGISTER VEHICLE TYPE TAXONOMY
add_action( 'init', function() {
    register_taxonomy( 'vehicle_type', 'auto-listing', array(
        'label'        => __( 'Vehicle Type' ),
        'rewrite'      => array( 'slug' => 'vehicle-type' ),
        'hierarchical' => true, // Acts like a category (checkboxes)
        'show_ui'      => true,
        'show_in_rest' => true,
    ));
});

// ==========================================================
// 🚀 CUSTOM SEARCH FORM (Cars, Bikes, Daily, Watches)
// ==========================================================
add_shortcode( 'vinttro_search', function() {
    global $wpdb;

    // 1. Identify where we are based on URL
    $current_url = $_SERVER['REQUEST_URI'];
    
    if ( strpos($current_url, '/bikes') !== false ) {
        $target_type = 'motorbike';
        $placeholder = 'Bike';
        $prices      = [1000, 3000, 5000, 10000, 15000, 20000, 30000, 50000];
    } elseif ( strpos($current_url, '/daily') !== false ) {
        $target_type = 'daily'; // Ensure this matches your 'vehicle_type' slug in WP
        $placeholder = 'Daily Driver';
        $prices      = [5000, 10000, 20000, 30000, 40000, 50000, 75000, 100000];
    } elseif ( strpos($current_url, '/watches') !== false ) {
        $target_type = 'watches'; // Ensure this matches your 'vehicle_type' slug in WP
        $placeholder = 'Watch';
        $prices      = [500, 1000, 2500, 5000, 10000, 20000, 50000, 100000];
    } else {
        $target_type = 'car';
        $placeholder = 'Car';
        $prices      = [5000, 10000, 20000, 30000, 50000, 75000, 100000, 150000];
    }

    // 2. Fetch only the Makes that exist for this Specific Type
    $makes = $wpdb->get_col( $wpdb->prepare( "
        SELECT DISTINCT pm.meta_value FROM {$wpdb->postmeta} pm
        JOIN {$wpdb->posts} p ON p.ID = pm.post_id
        JOIN {$wpdb->term_relationships} tr ON p.ID = tr.object_id
        JOIN {$wpdb->term_taxonomy} tt ON tr.term_taxonomy_id = tt.term_taxonomy_id
        JOIN {$wpdb->terms} t ON tt.term_id = t.term_id
        WHERE pm.meta_key = '_al_listing_make_display' 
        AND t.slug = %s 
        AND tt.taxonomy = 'vehicle_type'
        AND p.post_status = 'publish'
        AND pm.meta_value != ''
        ORDER BY pm.meta_value ASC
    ", $target_type ) );

    // 3. Start building the HTML Form
    ob_start();
    ?>
    <form class="vinttro-custom-search als" method="GET" action="<?php echo esc_url( strtok($_SERVER["REQUEST_URI"], '?') ); ?>">
        
        <div class="als-field">
            <label class="als-field__label">Make</label>
            <select name="make" class="vinttro-select">
                <option value=""><?php echo "All $placeholder Makes"; ?></option>
                <?php foreach ( $makes as $make ) : ?>
                    <option value="<?php echo esc_attr($make); ?>" <?php selected( $_GET['make'] ?? '', $make ); ?>>
                        <?php echo esc_html($make); ?>
                    </option>
                <?php endforeach; ?>
            </select>
        </div>

        <div class="als-field">
            <label class="als-field__label">Max Price</label>
            <select name="max_price" class="vinttro-select">
                <option value="">Any Price</option>
                <?php 
                foreach ($prices as $p) {
                    printf('<option value="%d" %s>£%s</option>', 
                        $p, 
                        selected($_GET['max_price'] ?? '', $p, false), 
                        number_format($p)
                    );
                }
                ?>
            </select>
        </div>

        <div class="als-actions" style="margin-top:20px; display:flex; gap:10px;">
            <button type="submit" class="als-submit">Search</button>
            <a href="<?php echo esc_url( strtok($_SERVER["REQUEST_URI"], '?') ); ?>" class="als-reset" style="text-decoration:none; line-height:40px;">Clear</a>
        </div>

    </form>
    <?php
    return ob_get_clean();
});


// ==========================================================
// 🔄 VISP SYNC CRM SHORTCODE
// ==========================================================
add_shortcode( 'visp_sync_crm', function (): string {
    if ( ! is_user_logged_in() ) {
        return '<p>Please log in to access SyncCRM.</p>';
    }

    if ( ! function_exists( 'visp_render_sync_crm_page' ) ) {
        return '<p>SyncCRM renderer is unavailable.</p>';
    }

    ob_start();
    visp_render_sync_crm_page();
    return (string) ob_get_clean();
} );


// Include WebRTC infrastructure for /visp pages
if ( file_exists( get_stylesheet_directory() . '/inc/twilio-rtc.php' ) ) {
    require_once get_stylesheet_directory() . '/inc/twilio-rtc.php';
}


/**
 * Conditionally enqueue the account profile dropdown styles for logged-in members only.
 */
function vinttro_enqueue_account_menu_styles() {
    
    // Performance Guard: If the visitor is a guest, do not load this file
    if ( is_user_logged_in() ) {
        wp_enqueue_style(
            'vinttro-account-menu-styles',
            get_stylesheet_directory_uri() . '/css/vinttro-account-menu.css',
            array(),          // Dependencies
            '1.0.0',          // Version control number for cache busting
            'all'             // Media target spectrum
        );
    }
}
add_action( 'wp_enqueue_scripts', 'vinttro_enqueue_account_menu_styles' );


/**
 * Dynamic VINTTRO Pinned Header Profile Dropdown Array
 */
/**
 * Dynamic VINTTRO Pinned Header Profile Dropdown Array - Adaptive Integration Patches
 */
function vinttro_render_account_avatar_menu() {
    // Break early if the visitor is an unauthenticated guest
    if ( ! is_user_logged_in() ) {
        return;
    }

    $current_user = wp_get_current_user();
    $avatar_url   = get_avatar_url( $current_user->ID, array( 'size' => 45 ) );
    
    $settings_page_url = home_url( '/visp/dashboard/' ); 
    $account_logout_url = wp_logout_url( home_url() );   
    ?>
    
    <div id="vinttro-avatar-template-source" style="display:none;">
        <div class="vinttro-global-account-node">
            <button class="vinttro-avatar-trigger-btn" aria-label="Toggle Account Submenu" aria-expanded="false">
                <img src="<?php echo esc_url( $avatar_url ); ?>" alt="User Avatar" class="vinttro-avatar-img">
            </button>
            
            <div class="vinttro-account-dropdown" aria-hidden="true">
                <div class="vinttro-dropdown-identity-block">
                    <span class="vinttro-user-greeting">Welcome back,</span>
                    <span class="vinttro-user-name"><?php echo esc_html( $current_user->display_name ); ?></span>
                </div>
                
                <ul class="vinttro-dropdown-actions-list">
                    <li>
                        <a href="<?php echo esc_url( $settings_page_url ); ?>">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>
                            Profile Settings
                        </a>
                    </li>
                    <li class="vinttro-logout-item">
                        <a href="<?php echo esc_url( $account_logout_url ); ?>">
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path><polyline points="16 17 21 12 16 7"></polyline><line x1="21" y1="12" x2="9" y2="12"></line></svg>
                            Log Out
                        </a>
                    </li>
                </ul>
            </div>
        </div>
    </div>

    <script type="text/javascript">
    document.addEventListener('DOMContentLoaded', function() {
        // Find the native right menu item bar element container
        const targetContainer = document.querySelector('.mobmenur-container');
        const templateSource = document.getElementById('vinttro-avatar-template-source');
        
        if (!targetContainer || !templateSource) return;

        // Extract the avatar block node tree from footer storage and prepend it directly into the menu structure bar
        const avatarNode = templateSource.querySelector('.vinttro-global-account-node');
        targetContainer.prepend(avatarNode);

        // Bind layout events to our moved nodes
        const trigger = avatarNode.querySelector('.vinttro-avatar-trigger-btn');
        const dropdown = avatarNode.querySelector('.vinttro-account-dropdown');
        
        function toggleMenu(e) {
            e.stopPropagation();
            const isOpen = dropdown.classList.toggle('vinttro-menu-active');
            trigger.setAttribute('aria-expanded', isOpen);
            dropdown.setAttribute('aria-hidden', !isOpen);
        }

        function closeMenu() {
            dropdown.classList.remove('vinttro-menu-active');
            trigger.setAttribute('aria-expanded', 'false');
            dropdown.setAttribute('aria-hidden', 'true');
        }

        trigger.addEventListener('click', toggleMenu);
        
        document.addEventListener('click', function(e) {
            if (!dropdown.contains(e.target) && !trigger.contains(e.target)) {
                closeMenu();
            }
        });

        document.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') { closeMenu(); }
        });
    });
    </script>
    <?php
}
add_action( 'wp_footer', 'vinttro_render_account_avatar_menu' );

add_filter( 'wpcf7_spam', function( $spam ) {
    // Check if running on localhost or in development mode
    $host = $_SERVER['HTTP_HOST'] ?? '';
    $is_dev = ( function_exists( 'wp_get_environment_type' ) && wp_get_environment_type() === 'development' )
              || str_contains( $host, 'localhost' )
              || str_contains( $host, '127.0.0.1' );

    if ( $is_dev ) {
        return false; // Force 'not spam', overriding reCAPTCHA, WP Armour, and Akismet
    }

    return $spam; // Preserves full spam protection on UAT and Production
}, 999 );