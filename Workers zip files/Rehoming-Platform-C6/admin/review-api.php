<?php
/**
 * review-api.php  (TASK C6)
 *
 * Public endpoint behind the visitor thumbs-up/down + written review feature.
 * Same /admin/ delivery pattern as chat-start.php, chat-poll.php etc. (public pages call it by absolute path).
 *
 *   GET  ?action=list&merchant_id=ID[&limit=10][&offset=0]
 *        Public (no login needed - reviews are visible to everyone, per the Visibility & Access Model).
 *        Returns thumb counts + the visible reviews, plus who is viewing and the viewer's own review.
 *        Reviews with visibility 'hidden' are never returned and never counted.
 *   POST action=submit  merchant_id, thumb (up|down), review_text (optional), listing_id (optional)
 *        Requires a logged-in VISITOR account, an existing enquiry thread with that merchant, and the
 *        header X-Requested-With: PCReviews. One review per (visitor, merchant); posting again CHANGES it.
 *
 * Writes a Review record per SHARED CONTRACTS (see review-store.php). Respects is_test_account (Task E5):
 * when the target merchant is a test account the visitor sees the normal success reply and NOTHING is stored.
 */

require_once __DIR__ . '/review-store.php';
require_once __DIR__ . '/review-integration.php';

// TASK-C6 START ------------------------------------------------------------------------------------

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? ($_POST['action'] ?? '');

/** Initials for the avatar circle ("Jane S." -> "JS"). */
function rv_initials($name) {
    $parts = preg_split('/[\s.]+/', trim($name), -1, PREG_SPLIT_NO_EMPTY);
    if (!$parts) { return '?'; }
    $a = strtoupper(mb_substr($parts[0], 0, 1));
    $b = count($parts) > 1 ? strtoupper(mb_substr(end($parts), 0, 1)) : '';
    return $a . $b;
}

/** Shape one review for the public page: NO reviewer_id, no email - only a derived display name. */
function rv_public_view($r, &$nameCache) {
    $rid = $r['reviewer_id'];
    if (!isset($nameCache[$rid])) {
        $nameCache[$rid] = rv_display_name(rv_get_account($rid));
    }
    $name = $nameCache[$rid];
    return [
        'review_id'         => $r['review_id'],
        'thumb'             => $r['thumb'],
        'review_text'       => $r['review_text'],
        'created_at'        => $r['created_at'],
        'reviewer_name'     => $name,
        'reviewer_initials' => rv_initials($name),
        'merchant_reply'    => $r['merchant_reply'],
        'merchant_reply_at' => $r['merchant_reply_at'],
    ];
}

// ---------------------------------------------------------------------------------------------------
// ACTION: list
// ---------------------------------------------------------------------------------------------------
if ($method === 'GET' && $action === 'list') {
    $merchantId = $_GET['merchant_id'] ?? '';
    if (!rv_valid_id($merchantId)) {
        rv_respond(['success' => false, 'error' => 'invalid_merchant'], 400);
    }
    $limit  = max(1, min(50, (int)($_GET['limit'] ?? 10)));
    $offset = max(0, (int)($_GET['offset'] ?? 0));

    $all = rv_store_read();
    $counts = rv_counts($all, $merchantId);

    // Visible reviews for this merchant that have something to show: written text, or a merchant reply.
    // (A thumb-only review still counts above, it just has no card to render.)
    $shown = array_values(array_filter($all, function ($r) use ($merchantId) {
        return $r['merchant_id'] === $merchantId
            && $r['visibility'] === 'visible'
            && ($r['review_text'] !== '' || $r['merchant_reply'] !== null);
    }));
    usort($shown, function ($a, $b) { return strcmp($b['created_at'], $a['created_at']); }); // newest first

    $page = array_slice($shown, $offset, $limit);
    $names = [];
    $out = array_map(function ($r) use (&$names) { return rv_public_view($r, $names); }, $page);

    // Who is looking, and have they already reviewed this merchant (lets the UI show their current thumb).
    $viewer = rv_current_account();
    $mine = null;
    if ($viewer) {
        foreach ($all as $r) {
            if ($r['merchant_id'] === $merchantId && $r['reviewer_id'] === (string)$viewer['account_id']) {
                $mine = ['thumb' => $r['thumb'], 'review_text' => $r['review_text']];
                break;
            }
        }
    }

    rv_respond([
        'success'  => true,
        'merchant_id' => $merchantId,
        'counts'   => $counts,
        'reviews'  => $out,
        'has_more' => ($offset + $limit) < count($shown),
        'viewer'   => $viewer ? ['logged_in' => true, 'account_type' => $viewer['account_type']] : ['logged_in' => false],
        'my_review' => $mine,
    ]);
}

// ---------------------------------------------------------------------------------------------------
// ACTION: submit
// ---------------------------------------------------------------------------------------------------
if ($method === 'POST' && $action === 'submit') {
    // CSRF guard: a custom header cannot be set by a cross-site <form>, and a cross-site fetch would need a
    // CORS preflight this endpoint never grants. Same-origin page code always sends it.
    if (($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') !== 'PCReviews') {
        rv_respond(['success' => false, 'error' => 'bad_request'], 400);
    }

    // 1) Login required (the page also calls showAuthPrompt(); this is the server-side enforcement).
    $account = rv_current_account();
    if (!$account) {
        rv_respond(['success' => false, 'error' => 'auth_required'], 401);
    }
    // 2) Spec: "a visitor can give a merchant a thumb" - visitor accounts only.
    if ($account['account_type'] !== 'visitor') {
        rv_respond(['success' => false, 'error' => 'visitors_only'], 403);
    }

    // 3) Validate input.
    $merchantId = (string)($_POST['merchant_id'] ?? '');
    $listingId  = (string)($_POST['listing_id'] ?? '');
    $thumb      = (string)($_POST['thumb'] ?? '');
    $text       = rv_clean_text($_POST['review_text'] ?? '');

    if (!rv_valid_id($merchantId)) {
        rv_respond(['success' => false, 'error' => 'invalid_merchant'], 400);
    }
    if ($listingId !== '' && !rv_valid_id($listingId)) {
        rv_respond(['success' => false, 'error' => 'invalid_listing'], 400);
    }
    if (!in_array($thumb, ['up', 'down'], true)) {
        rv_respond(['success' => false, 'error' => 'invalid_thumb', 'message' => 'Please choose thumbs-up or thumbs-down.'], 400);
    }
    // Written review is optional, but if present it must be 10 to 1000 characters.
    $len = mb_strlen($text);
    if ($text !== '' && ($len < RV_TEXT_MIN || $len > RV_TEXT_MAX)) {
        rv_respond(['success' => false, 'error' => 'invalid_text',
                    'message' => 'A written review must be between ' . RV_TEXT_MIN . ' and ' . RV_TEXT_MAX . ' characters.'], 400);
    }

    // 4) The merchant must exist and really be a merchant.
    $merchant = rv_get_account($merchantId);
    if (!$merchant || ($merchant['account_type'] ?? '') !== 'merchant') {
        rv_respond(['success' => false, 'error' => 'merchant_not_found'], 404);
    }
    if ((string)$account['account_id'] === $merchantId) {
        rv_respond(['success' => false, 'error' => 'self_review'], 403); // belt and braces; visitors-only already blocks this
    }

    // 5) Eligibility: only a visitor who has exchanged messages with this merchant may review (stops drive-by fakes).
    if (!rv_thread_exists($account['account_id'], $merchantId)) {
        rv_respond(['success' => false, 'error' => 'not_eligible',
                    'message' => "You can leave a review once you've exchanged messages with this merchant."], 403);
    }

    // 6) Test-account whitelist (Task E5 contract): show the normal success reply, record NOTHING.
    //    Checked last on purpose so a tester still experiences every real rule above.
    if (!empty($merchant['is_test_account'])) {
        rv_respond([
            'success'   => true,
            'message'   => 'Thank you - your review has been saved.',
            'my_review' => ['thumb' => $thumb, 'review_text' => $text], // echoed back, never stored
            'counts'    => rv_counts(rv_store_read(), $merchantId),
        ]);
    }

    // 7) Write: one review per (visitor, merchant). A second submission CHANGES the existing one.
    $reviewerId = (string)$account['account_id'];
    $updated = false;
    $ok = rv_store_mutate(function (&$reviews) use ($merchantId, $reviewerId, $listingId, $thumb, $text, &$updated) {
        foreach ($reviews as &$r) {
            if ($r['merchant_id'] === $merchantId && $r['reviewer_id'] === $reviewerId) {
                // Changeable later: update thumb + text. created_at, review_id, visibility, merchant_reply stay untouched
                // (visibility is admin-only; the reply belongs to the merchant).
                $r['thumb'] = $thumb;
                $r['review_text'] = $text;
                if ($r['listing_id'] === null && $listingId !== '') { $r['listing_id'] = $listingId; }
                $updated = true;
                return true;
            }
        }
        unset($r);
        // New review record, every contract field present.
        $reviews[] = [
            'review_id'         => rv_new_id($reviews),
            'merchant_id'       => $merchantId,
            'reviewer_id'       => $reviewerId,
            'listing_id'        => $listingId !== '' ? $listingId : null,
            'thumb'             => $thumb,
            'review_text'       => $text,
            'created_at'        => date('c'), // ISO 8601 with offset, like testimonials' postedAt
            'merchant_reply'    => null,
            'merchant_reply_at' => null,
            'visibility'        => 'visible',
            'is_seeded'         => false,
        ];
        return true;
    });
    if ($ok !== true) {
        rv_respond(['success' => false, 'error' => 'storage_failed', 'message' => 'Could not save your review. Please try again.'], 500);
    }

    rv_respond([
        'success'   => true,
        'message'   => $updated ? 'Your review has been updated.' : 'Thank you - your review has been saved.',
        'my_review' => ['thumb' => $thumb, 'review_text' => $text],
        'counts'    => rv_counts(rv_store_read(), $merchantId),
    ]);
}

// Anything else: unknown action or wrong method.
rv_respond(['success' => false, 'error' => 'unknown_action'], 400);

// TASK-C6 END --------------------------------------------------------------------------------------
