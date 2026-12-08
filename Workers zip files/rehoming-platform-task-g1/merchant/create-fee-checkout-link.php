<?php
/**
 * TASK-G1 START
 * create-fee-checkout-link.php
 *
 * Merchant-facing endpoint: generates a Stripe Payment Link for a
 * listing's *existing* `adoption_fee` and stores the resulting URL back
 * onto the listing record as `fee_checkout_url`. pet-detail.html reads
 * this to show the "Pay Adoption Fee" button (see the TASK-G1 block in
 * pet-detail.html's populateSupportMerchantSection()).
 *
 * REVISION (self-review pass against ADMIN_DASHBOARD_PROJECT_SUMMARY.md
 * §5 update-pet.php): the first version of this file accepted a
 * `fee_amount` parameter and wrote it onto `adoption_fee` itself. That
 * was wrong — `adoption_fee` is the listing's one existing, canonical fee
 * field (already present on every pet, Pet-Center-posted or merchant-
 * posted, and already editable via update-pet.php's general edit flow;
 * it is not a new field this task introduces). Having this endpoint
 * ALSO write it would have created two independent paths that could set
 * two different numbers, so a merchant could change their fee on the
 * normal edit form while a Payment Link generated earlier still silently
 * charged the old amount — the fee shown on the page and the fee an
 * adopter actually gets charged could diverge with no warning to anyone.
 * This version only *reads* `adoption_fee`; it never writes it. It also
 * snapshots the amount/currency the link was generated for
 * (`fee_checkout_url_amount`, `fee_checkout_url_currency`) so the display
 * side can detect a stale link if the fee changes afterward and hide the
 * button rather than show a button that would charge the wrong amount —
 * see the matching check in pet-detail.html's populateSupportMerchantSection().
 *
 * Uses the Payment Links API's `price_data` parameter (added to the
 * Payment Links API in the "Basil" API version, 2025-07-30+) so the price
 * and the payment link are created in a single request instead of two.
 * Confirmed current as of this task via web search of docs.stripe.com.
 *
 * NOTE for reconciliation: this endpoint assumes A1's `currency_code`
 * contract (enum: USD/CAD/GBP/AUD) is present on the listing record. Until
 * A1's completion file exists, this endpoint falls back to USD if the
 * field is absent, and that fallback should be removed once A1's real
 * listing schema is merged.
 *
 * NOTE for CEO: the "nonprofit-rate eligibility" question from the task
 * spec is not resolved here — this endpoint always creates a standard
 * Stripe Payment Link. If a discounted/nonprofit Stripe account is
 * confirmed, the STRIPE_SECRET_KEY below should point at that account;
 * no code change is needed on this end either way.
 *
 * NOTE on auth (flagged, not resolved — no merchant account/session
 * system exists in this codebase yet; that's Task B1's contract):
 * every other pet-mutating endpoint in this codebase (update-pet.php,
 * delete-pet.php, get-pets.php — see ADMIN_DASHBOARD_PROJECT_SUMMARY.md
 * §4-7) requires a `token` field in the POST body and validates it
 * server-side before touching any file. This endpoint follows that same
 * shape — a `merchant_token` POST field, checked by validateMerchantToken()
 * — but that function is a placeholder returning a merchant ID with no
 * real verification, since no merchant token system has been built yet.
 * A second, equally unresolved gap this surfaced: there is also no
 * `merchant_id` field on the listing record itself yet to check the
 * token's owner actually *owns* this listing (A1/A2's listing schema
 * doesn't have one). Both are flagged in this task's completion file for
 * reconciliation once B1 (accounts) and A1/A2 (listing schema) exist —
 * this endpoint must not go live before that reconciliation happens, as
 * it would currently let any caller generate/overwrite the payment link
 * on *any* listing, including Pet Center's own non-merchant listings.
 */

header('Content-Type: application/json');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
    exit;
}

// Read from the environment (.env), matching this codebase's documented
// convention for secrets — ADMIN_DASHBOARD_PROJECT_SUMMARY.md's Security
// Features section states the admin token is "stored in .env file (never
// in code)" and never committed; STRIPE_SECRET_KEY follows that same
// pattern. The actual key must be set in the server's .env (or
// equivalent env-var injection) and never hardcoded here.
define('STRIPE_SECRET_KEY', getenv('STRIPE_SECRET_KEY') ?: '');

define('CURRENCY_SYMBOL_TO_LOWER', [
    'USD' => 'usd',
    'CAD' => 'cad',
    'GBP' => 'gbp',
    'AUD' => 'aud',
]);

/**
 * TODO(reconcile with B1/merchant session system): placeholder only.
 * Real version must verify the token server-side (e.g. against a
 * merchants table / session store) the same way update-pet.php validates
 * its admin token, and return null on failure rather than trusting the
 * caller-supplied ID.
 */
function validateMerchantToken($token) {
    if (empty($token)) {
        return null;
    }
    return $token; // placeholder: treats the token itself as the merchant ID
}

/**
 * Sanitizes a category or pet_id the same way the rest of this codebase
 * does for any value used to build a filesystem path (see
 * ADMIN_DASHBOARD_PROJECT_SUMMARY.md's chat-delete-thread.php description:
 * alphanumeric + hyphen only via preg_replace, since real IDs/categories
 * contain hyphens — e.g. "DOG-00001", "small-mammals"). A plain basename()
 * is NOT sufficient here: basename('..') returns '..' unchanged, so it
 * would not stop a crafted category of ".." reaching the filesystem path.
 */
function sanitizeIdentifier($value) {
    return preg_replace('/[^A-Za-z0-9\-]/', '', (string) $value);
}

/**
 * Loads a listing's JSON record from disk given its category + pet_id.
 * Mirrors the read path pet-detail.html itself uses
 * (/adoptions/pets/{category}/{pet_id}/pet.json). Applies the same
 * two-layer path-safety check documented elsewhere in this codebase:
 * (1) strip anything outside [A-Za-z0-9-] from both identifiers, then
 * (2) resolve the real path and confirm it's still inside the intended
 * base directory even after that resolution — a second, independent
 * guard in case of symlinks or an unexpected edge case in step 1.
 */
function loadListing($category, $petId) {
    $category = sanitizeIdentifier($category);
    $petId = sanitizeIdentifier($petId);
    if ($category === '' || $petId === '') {
        return null;
    }

    $baseDir = realpath(__DIR__ . '/adoptions/pets');
    if ($baseDir === false) {
        return null;
    }

    $path = __DIR__ . "/adoptions/pets/{$category}/{$petId}/pet.json";
    if (!file_exists($path)) {
        return null;
    }

    $realPath = realpath($path);
    if ($realPath === false || strpos($realPath, $baseDir) !== 0) {
        return null; // resolved path escaped the intended base directory
    }

    $json = json_decode(file_get_contents($path), true);
    return is_array($json) ? [$path, $json] : null;
}

/**
 * Calls Stripe's Payment Links API to create a one-off payment link for
 * the given amount, using price_data so no separate Product/Price object
 * needs to be pre-created (per the Basil API update referenced above).
 */
function createStripePaymentLink($amountDecimal, $currencyCode, $petName) {
    $currencyLower = CURRENCY_SYMBOL_TO_LOWER[$currencyCode] ?? 'usd';
    // Stripe expects the smallest currency unit (cents), not decimal dollars.
    $unitAmount = (int) round($amountDecimal * 100);

    $postFields = http_build_query([
        'line_items[0][price_data][currency]' => $currencyLower,
        'line_items[0][price_data][unit_amount]' => $unitAmount,
        'line_items[0][price_data][product_data][name]' => "Adoption fee — {$petName}",
        'line_items[0][quantity]' => 1,
    ]);

    $ch = curl_init('https://api.stripe.com/v1/payment_links');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => $postFields,
        CURLOPT_USERPWD => STRIPE_SECRET_KEY . ':',
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 15,
    ]);
    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlError = curl_error($ch);
    curl_close($ch);

    if ($curlError) {
        return ['error' => "Stripe request failed: {$curlError}"];
    }

    $decoded = json_decode($response, true);
    if ($httpCode !== 200 || !isset($decoded['url'])) {
        $message = $decoded['error']['message'] ?? 'Unknown Stripe error';
        return ['error' => "Stripe API error: {$message}"];
    }

    return ['url' => $decoded['url']];
}

// ── Main request handling ───────────────────────────────────────────────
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

if (empty($input['pet_id']) || empty($input['category'])) {
    http_response_code(400);
    echo json_encode(['success' => false, 'error' => 'pet_id and category are required']);
    exit;
}

$loaded = loadListing($input['category'], $input['pet_id']);
if (!$loaded) {
    http_response_code(404);
    echo json_encode(['success' => false, 'error' => 'Listing not found']);
    exit;
}
[$listingPath, $listing] = $loaded;

// TODO(reconcile with A1/A2): once the listing schema has a merchant_id
// field, check it here against $merchantId and return 403 on mismatch, so
// a merchant can only generate a payment link for their own listing.

$feeAmount = isset($listing['adoption_fee']) ? (float) $listing['adoption_fee'] : 0.0;
if ($feeAmount <= 0) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'error' => 'This listing does not have an adoption fee set yet. Set a fee on the listing before generating a payment link.',
    ]);
    exit;
}

// Falls back to USD until A1's currency_code contract is merged — see the
// reconciliation note in the file header above.
$currencyCode = $listing['currency_code'] ?? 'USD';
$petName = $listing['name'] ?? 'Pet';

if (empty(STRIPE_SECRET_KEY)) {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Stripe is not configured on this server']);
    exit;
}

$result = createStripePaymentLink($feeAmount, $currencyCode, $petName);
if (isset($result['error'])) {
    http_response_code(502);
    echo json_encode(['success' => false, 'error' => $result['error']]);
    exit;
}

// Persist the generated link plus a snapshot of the fee/currency it was
// generated for (never the fee itself — that field belongs to the normal
// listing edit flow, not this endpoint; see the file header for why).
$listing['fee_checkout_url'] = $result['url'];
$listing['fee_checkout_url_amount'] = $feeAmount;
$listing['fee_checkout_url_currency'] = $currencyCode;
$writeResult = file_put_contents($listingPath, json_encode($listing, JSON_PRETTY_PRINT));

if ($writeResult === false) {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'error' => 'Payment link was created but could not be saved to the listing. Contact support before sharing this link.',
    ]);
    exit;
}

echo json_encode([
    'success' => true,
    'fee_checkout_url' => $result['url'],
]);
// TASK-G1 END
