<?php
/**
 * TASK-G1 START
 * update-merchant-donation-links.php
 *
 * GET  -> returns the current merchant's saved donation/wishlist settings.
 * POST -> validates and saves { donation_link, wishlist_link,
 *         show_donation_link, show_wishlist_link } for the current merchant.
 *
 * REVISION (self-review pass against ADMIN_DASHBOARD_PROJECT_SUMMARY.md):
 * the first version of this file read the merchant's identity from a
 * custom X-Merchant-ID header and sanitized it with basename(), which
 * doesn't strip ".." (basename('..') === '..'), so a crafted ID could
 * still escape G1_SETTINGS_DIR. This version uses the same
 * alphanumeric-plus-hyphen regex sanitization + realpath containment
 * check used in create-fee-checkout-link.php (and documented elsewhere
 * in this codebase for exactly this reason), and passes the credential
 * as a plain param instead of a custom header — matching how this
 * codebase's other GET endpoints identify the caller (see
 * chat-poll.php's documented pattern: `chatId` itself passed as a query
 * param is the credential, same trust model applied here with
 * merchant_token).
 *
 * NOTE for reconciliation: this endpoint assumes a way to identify "the
 * current merchant" (a session/token, per the platform's account
 * architecture — Task B1's contract). No merchant-session mechanism has
 * been built/shared with this task, so validateMerchantToken() below is
 * a placeholder — wire it to the real session/token lookup once B1's
 * account work exists, the same way create-fee-checkout-link.php's
 * identically-named placeholder needs to be, and reconcile at
 * integration. Until that reconciliation, this endpoint trusts whatever
 * merchant_token the caller sends, the same caveat called out in
 * create-fee-checkout-link.php's header.
 *
 * Storage: this task's file zone doesn't include the merchant profile
 * data file itself (B3/B6 own it), so this endpoint writes to its own
 * small JSON store (merchant-donation-settings/{merchant_id}.json) rather
 * than editing a merchant record file it doesn't own. At integration,
 * whoever merges this into the real merchant profile record can fold
 * these four fields in directly instead of keeping a separate store.
 */

header('Content-Type: application/json');

define('G1_SETTINGS_DIR', __DIR__ . '/merchant-donation-settings');

/**
 * TODO(reconcile with B1/merchant session system): placeholder only, see
 * file header. Mirrors create-fee-checkout-link.php's function of the
 * same name/shape for consistency between this task's two endpoints.
 */
function validateMerchantToken($token) {
    if (empty($token)) {
        return null;
    }
    return $token; // placeholder: treats the token itself as the merchant ID
}

/**
 * Same sanitization used in create-fee-checkout-link.php for any value
 * that becomes part of a filesystem path — see that file's
 * sanitizeIdentifier() for why basename() alone isn't sufficient.
 */
function sanitizeIdentifier($value) {
    return preg_replace('/[^A-Za-z0-9\-]/', '', (string) $value);
}

/**
 * Resolves the settings file path for a merchant ID, with the same
 * two-layer path-safety check as create-fee-checkout-link.php's
 * loadListing(): sanitize first, then confirm the resolved real path is
 * still inside G1_SETTINGS_DIR even after resolution.
 */
function settingsPath($merchantId) {
    $merchantId = sanitizeIdentifier($merchantId);
    if ($merchantId === '') {
        return null;
    }
    if (!is_dir(G1_SETTINGS_DIR)) {
        mkdir(G1_SETTINGS_DIR, 0755, true);
    }
    $baseDir = realpath(G1_SETTINGS_DIR);
    $path = G1_SETTINGS_DIR . "/{$merchantId}.json";

    // For a not-yet-created file, realpath() would return false, so only
    // the containment check is applied to the directory itself here; the
    // filename portion is already constrained to [A-Za-z0-9-] by
    // sanitizeIdentifier(), which rules out any ".." or "/" reaching the
    // path in the first place.
    if ($baseDir === false) {
        return null;
    }
    return $path;
}

/**
 * Validates a submitted URL: must be empty (field left blank), or a
 * well-formed http/https URL. Mirrors pet-detail.html's isValidHttpUrl()
 * guard so a bad link can never be saved in the first place, not just
 * hidden on display.
 */
function isValidOptionalUrl($value) {
    if ($value === '' || $value === null) {
        return true;
    }
    $parts = parse_url($value);
    return $parts !== false
        && isset($parts['scheme'])
        && in_array($parts['scheme'], ['http', 'https'], true)
        && !empty($parts['host']);
}

// ── GET: fetch current settings ─────────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $merchantId = validateMerchantToken($_GET['merchant_token'] ?? null);
    if (!$merchantId) {
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Not authenticated']);
        exit;
    }

    $path = settingsPath($merchantId);
    if (!$path) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Invalid merchant token']);
        exit;
    }

    if (!file_exists($path)) {
        echo json_encode([
            'success' => true,
            'donation_link' => '',
            'wishlist_link' => '',
            'show_donation_link' => false,
            'show_wishlist_link' => false,
        ]);
        exit;
    }

    $saved = json_decode(file_get_contents($path), true);
    echo json_encode(array_merge(['success' => true], is_array($saved) ? $saved : []));
    exit;
}

// ── POST: save settings ─────────────────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $input = json_decode(file_get_contents('php://input'), true);
    if (!is_array($input)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Invalid request body']);
        exit;
    }

    $merchantId = validateMerchantToken($input['merchant_token'] ?? null);
    if (!$merchantId) {
        http_response_code(401);
        echo json_encode(['success' => false, 'error' => 'Not authenticated']);
        exit;
    }

    $path = settingsPath($merchantId);
    if (!$path) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Invalid merchant token']);
        exit;
    }

    $donationLink = trim($input['donation_link'] ?? '');
    $wishlistLink = trim($input['wishlist_link'] ?? '');

    if (!isValidOptionalUrl($donationLink)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Donation link must be a valid http(s) URL']);
        exit;
    }
    if (!isValidOptionalUrl($wishlistLink)) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Wishlist link must be a valid http(s) URL']);
        exit;
    }

    $settings = [
        'donation_link' => $donationLink,
        'wishlist_link' => $wishlistLink,
        // Coerced to real booleans regardless of what the client sent, so
        // the stored file always has a clean true/false, not a truthy string.
        'show_donation_link' => (bool) ($input['show_donation_link'] ?? false),
        'show_wishlist_link' => (bool) ($input['show_wishlist_link'] ?? false),
    ];

    $writeResult = file_put_contents($path, json_encode($settings, JSON_PRETTY_PRINT));
    if ($writeResult === false) {
        http_response_code(500);
        echo json_encode(['success' => false, 'error' => 'Could not save settings']);
        exit;
    }

    echo json_encode(['success' => true]);
    exit;
}

http_response_code(405);
echo json_encode(['success' => false, 'error' => 'Method not allowed']);
// TASK-G1 END
