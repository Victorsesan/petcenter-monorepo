<?php
/* ============================================================
 * TASK-F1 START — Pet Alerts daily digest (scheduled check)
 * ------------------------------------------------------------
 * HOW TO RUN: daily via Hostinger cron (per Task A2's "daily cron or
 * equivalent on Hostinger"), e.g.  php /path/to/pet-alerts-cron.php
 * Browser/web access is refused unless the request carries the secret
 * key defined as PET_ALERTS_CRON_KEY in config.php (see guard below).
 *
 * CRON PATTERN NOTE: neither project summary documents an existing
 * cron/scheduled-job file, and none was supplied, so this is a
 * standalone CLI-style entry point. If A2/B3/C2 land a shared runner,
 * call runDailyPetAlertsCheck() from it instead of scheduling this file.
 *
 * EMAIL: modeled exactly on the platform's documented pattern in
 * adoption-application.php (plain mail(), same From / Reply-To /
 * Content-type headers, same logo path, same table-layout HTML and
 * footer links, per adoption-website-project-summary.md Section 6.2),
 * wrapped in try/catch + error_log like chat-mail.php so a mail failure
 * can never break the run. No separate mailer library is introduced.
 *
 * DATA SOURCES (follows the platform's existing JSON-folder pattern):
 *   Listings  : {site root}/adoptions/pets/{category}/{pet_id}/pet.json
 *   Saved searches: {site root}/adoptions/pet-alerts/{visitor folder}.json
 *               shape: {"email":"x@y.com","alerts":[{name, species[], ...}]}
 *               (folder name = same sanitize_folder() rule as
 *               adoption-application.php). WRITING these files is the
 *               account backend's job -- see completion file, Open Item 1.
 * ============================================================ */

ini_set('display_errors', 0);
ini_set('log_errors', 1);

// Optional overrides, same optional-config pattern as adoption-application.php.
if (file_exists(__DIR__ . '/config.php')) { require_once __DIR__ . '/config.php'; }

// Site root: this script is expected in a folder that is a SIBLING of
// /adoptions/ (same layout as /apply/), so step up one level -- the same
// dirname(__DIR__) rule adoption-application.php documents.
$PA_ROOT      = defined('PET_ALERTS_SITE_ROOT') ? PET_ALERTS_SITE_ROOT : dirname(__DIR__);
$PA_PETS_DIR  = $PA_ROOT . '/adoptions/pets/';
$PA_ALERT_DIR = $PA_ROOT . '/adoptions/pet-alerts/';
$PA_STATE     = $PA_ALERT_DIR . '_last_run.txt';
$PA_LOG       = defined('LOG_FILE') ? dirname(LOG_FILE) . '/pet_alerts.log' : __DIR__ . '/pet_alerts.log';
$PA_HOST      = defined('PET_ALERTS_HOST') ? PET_ALERTS_HOST : 'adopt.petcenterco.com';
// Where "manage your alerts" points. The real account-area path is not
// confirmed, so default to the site root (never a broken link); set the
// real path via PET_ALERTS_MANAGE_URL in config.php. See Open Item 2.
$PA_MANAGE    = defined('PET_ALERTS_MANAGE_URL') ? PET_ALERTS_MANAGE_URL : "https://{$PA_HOST}/";

const STATUS_ACTIVE = 'active'; // canonical enum value owned by Task D1

/** Same rule as adoption-application.php sanitize_folder(). */
function pa_sanitize_folder($email) {
    $e = strtolower(trim($email));
    $e = str_replace(['@', '.'], '__', $e);
    return preg_replace('/[^a-z0-9_]/', '_', $e);
}

/**
 * Saved searches may arrive camelCase (written by pet-alerts-widget.js)
 * or snake_case. Normalize to the snake_case this file reads -- without
 * this, age/kids/distance/etc. filters from the widget were silently ignored.
 */
function pa_normalize_search(array $s) {
    $map = ['ageMin'=>'age_min','ageMax'=>'age_max','distanceRadius'=>'distance_radius',
            'goodWithKids'=>'good_with_kids','goodWithOtherPets'=>'good_with_other_pets',
            'urgentOnly'=>'urgent_only','verifiedOnly'=>'verified_only','listingType'=>'listing_type'];
    foreach ($map as $from => $to) {
        if (array_key_exists($from, $s) && !array_key_exists($to, $s)) $s[$to] = $s[$from];
    }
    return $s;
}

/** Reads every visitor file; returns a flat list of searches carrying visitor_email. */
function pa_load_saved_searches($dir) {
    $out = [];
    foreach (glob(rtrim($dir, '/') . '/*.json') ?: [] as $file) {
        if (basename($file)[0] === '_') continue; // skip state files
        $data = json_decode((string)file_get_contents($file), true);
        if (!is_array($data) || empty($data['email']) || !filter_var($data['email'], FILTER_VALIDATE_EMAIL)) continue;
        foreach ((array)($data['alerts'] ?? []) as $a) {
            if (!is_array($a) || empty($a['name'])) continue;
            $a = pa_normalize_search($a);
            $a['visitor_email'] = $data['email'];
            $out[] = $a;
        }
    }
    return $out;
}

/**
 * Reads pet.json files published since the last run. Maps the EXISTING
 * adoption-site field names onto the names the filters use. Mappings that
 * are guesses until A1/A2's real schema exists are marked RECONCILE.
 */
function pa_load_new_listings($petsDir, $sinceTs) {
    $out = [];
    foreach (glob(rtrim($petsDir, '/') . '/*/*/pet.json') ?: [] as $file) {
        $p = json_decode((string)file_get_contents($file), true);
        if (!is_array($p) || empty($p['pet_id'])) continue;
        $published = strtotime($p['published_date'] ?? ($p['created_at'] ?? '')) ?: 0;
        if ($published <= $sinceTs) continue; // not new since last run

        // RECONCILE: legacy status is "Available"/"Adopted"; the new canonical
        // enum is lowercase. Map legacy "Available" -> active so this works today.
        $status = $p['status'] ?? '';
        if (strcasecmp($status, 'Available') === 0) $status = STATUS_ACTIVE;

        $others = array_filter([$p['compatible_dogs'] ?? '', $p['compatible_cats'] ?? '', $p['compatible_other_pets'] ?? ''], fn($v) => $v === 'yes');
        $p['status']               = $status;
        $p['good_with_kids']       = $p['good_with_kids'] ?? ($p['compatible_kids'] ?? 'unknown');          // RECONCILE with A1/A3 sub-field
        $p['good_with_other_pets'] = $p['good_with_other_pets'] ?? ($others ? 'yes' : 'unknown');            // RECONCILE with A1/A3 sub-field
        $out[] = $p;
    }
    return $out;
}

/** Entry point: groups by visitor so each gets exactly ONE digest per run. */
function runDailyPetAlertsCheck(array $savedSearches, array $newListings, callable $sendDigestEmail) {
    $byVisitor = [];
    foreach ($savedSearches as $s) $byVisitor[$s['visitor_email']][] = $s;

    foreach ($byVisitor as $email => $searches) {
        $digest = [];
        foreach ($searches as $s) {
            $m = findMatchingListings($s, $newListings);
            if ($m) $digest[$s['name']] = $m;
        }
        if ($digest) $sendDigestEmail($email, $digest); // no empty digests
    }
}

/** Filters listings against one saved search (A3's full filter list). */
function findMatchingListings(array $search, array $listings) {
    $lc = fn($v) => strtolower(trim((string)$v)); // legacy data is capitalised ("Medium", "Bird"); filters are not
    $matches = [];
    foreach ($listings as $l) {
        if (($l['status'] ?? null) !== STATUS_ACTIVE) continue; // only active listings ever alert

        if (!empty($search['species']) && !in_array($lc($l['species'] ?? ''), array_map($lc, $search['species']), true)) continue;
        $age = isset($l['age_years']) && is_numeric($l['age_years']) ? (float)$l['age_years'] : null;
        if (isset($search['age_min']) && $age !== null && $age < $search['age_min']) continue;
        if (isset($search['age_max']) && $age !== null && $age > $search['age_max']) continue;
        if (!empty($search['size']) && !in_array($lc($l['size'] ?? ''), array_map($lc, $search['size']), true)) continue;
        if (!empty($search['distance_radius']) && isset($l['distance_from_visitor']) && $l['distance_from_visitor'] > $search['distance_radius']) continue; // distance precomputed upstream
        if (!empty($search['good_with_kids']) && ($l['good_with_kids'] ?? null) !== 'yes') continue;        // structured sub-field, never free-text temperament
        if (!empty($search['good_with_other_pets']) && ($l['good_with_other_pets'] ?? null) !== 'yes') continue;
        if (!empty($search['urgent_only']) && empty($l['is_urgent'])) continue;
        if (!empty($search['listing_type']) && ($l['listing_type'] ?? null) !== $search['listing_type']) continue;
        // RECONCILE: B2 owns verification_status on the MERCHANT; the listing-level joined field name is a guess.
        if (!empty($search['verified_only']) && ($l['merchant_verification_status'] ?? null) !== 'verified') continue;

        $matches[] = $l;
    }
    return $matches;
}

/** Sends one digest, using the platform's documented mail() pattern. Returns bool. */
function sendPetAlertDigestEmail($to, array $matchesBySearch) {
    global $PA_HOST, $PA_MANAGE;
    try {
        $logo = "https://{$PA_HOST}/assets/images/logo-petcenter.png"; // same asset path as every other email
        $esc  = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');

        $blocks = '';
        foreach ($matchesBySearch as $searchName => $pets) {
            $blocks .= '<h3 style="margin:24px 0 10px;font-size:16px;font-weight:700;">' . $esc($searchName) . ' &mdash; ' . count($pets) . ' new</h3>';
            foreach ($pets as $p) {
                $url  = "https://{$PA_HOST}/pets/detail/?pet_id=" . rawurlencode($p['pet_id']); // clean folder path, per Rule 5
                $meta = trim(($p['breed'] ?? '') . (!empty($p['location']) ? ' · ' . $p['location'] : ''), ' ·');
                $blocks .= '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f9fafb;border-radius:12px;border:1px solid #f1f5f9;margin-bottom:10px;"><tr>'
                        .  '<td style="padding:14px 18px;"><a href="' . $esc($url) . '" style="font-size:15px;font-weight:700;color:#1a1a1a;text-decoration:none;">' . $esc($p['name'] ?? 'View listing') . '</a>'
                        .  ($meta !== '' ? '<p style="margin:4px 0 0;font-size:13px;color:#4b5563;">' . $esc($meta) . '</p>' : '')
                        .  '</td></tr></table>';
            }
        }

        $html = '<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#ffffff;font-family:Arial,sans-serif;color:#1a1a1a;">'
              . '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="padding:40px 20px;"><tr><td align="center">'
              . '<table width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">'
              . '<tr><td align="center" style="padding-bottom:30px;"><img src="' . $esc($logo) . '" alt="PetCenter" style="width:140px;height:auto;"></td></tr>'
              . '<tr><td align="center"><h1 style="margin:0;font-size:26px;font-weight:700;">New Pet Alert Matches</h1>'
              . '<p style="margin:10px 0 0;font-size:16px;color:#4b5563;">Here is what was listed since yesterday for your saved searches.</p></td></tr>'
              . '<tr><td style="padding-top:10px;">' . $blocks . '</td></tr>'
              . '<tr><td align="center" style="padding:30px 0;"><a href="' . $esc($PA_MANAGE) . '" style="display:inline-block;background:#ED7624;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;padding:12px 28px;border-radius:8px;">Manage Your Pet Alerts</a></td></tr>'
              . '<tr><td style="background:#f8fafc;border-radius:12px;padding:30px 20px;text-align:center;">'
              . '<p style="margin:0 0 15px;font-size:12px;color:#64748b;line-height:1.6;"><strong>Pet Center</strong><br>'
              . '<a href="https://docs.petcenterco.com/privacy-policy/" style="color:#1a1a1a;text-decoration:none;">Privacy Policy</a> | '
              . '<a href="https://docs.petcenterco.com/returns-refunds/" style="color:#1a1a1a;text-decoration:none;">Returns &amp; Refunds</a> | '
              . '<a href="https://docs.petcenterco.com/contact-us" style="color:#1a1a1a;text-decoration:none;">Contact</a></p>'
              . '<p style="margin:0;font-size:11px;color:#94a3b8;">Sent to ' . $esc($to) . ' because you saved a Pet Alert. You can delete any alert from your account at any time to stop these emails.</p>'
              . '</td></tr></table></td></tr></table></body></html>';

        // Same headers as adoption-application.php's applicant email.
        $headers  = "MIME-Version: 1.0\r\n";
        $headers .= "Content-type: text/html; charset=UTF-8\r\n";
        $headers .= "From: Pet Center <noreply@petcenterco.com>\r\n";
        $headers .= "Reply-To: adopt@petcenterco.com\r\n";

        return (bool)@mail($to, 'New matches for your Pet Alerts — Pet Center', $html, $headers);
    } catch (Throwable $e) {
        error_log('pet-alerts-cron sendPetAlertDigestEmail: ' . $e->getMessage()); // never break the run
        return false;
    }
}

// ── Run guard: CLI (cron) always allowed; web only with the secret key ──────
if (PHP_SAPI !== 'cli') {
    $key = defined('PET_ALERTS_CRON_KEY') ? PET_ALERTS_CRON_KEY : null;
    if (!$key || !hash_equals($key, (string)($_GET['key'] ?? ''))) { http_response_code(403); exit('Forbidden'); }
}

if (!is_dir($PA_ALERT_DIR)) @mkdir($PA_ALERT_DIR, 0755, true);
$since = is_file($PA_STATE) ? (int)trim((string)file_get_contents($PA_STATE)) : (time() - 86400); // first run: last 24h
$now   = time();

$sent = 0;
runDailyPetAlertsCheck(
    pa_load_saved_searches($PA_ALERT_DIR),
    pa_load_new_listings($PA_PETS_DIR, $since),
    function ($email, $digest) use (&$sent, $PA_LOG) {
        $ok = sendPetAlertDigestEmail($email, $digest);
        if ($ok) $sent++;
        @file_put_contents($PA_LOG, date('c') . " | {$email} | " . ($ok ? 'sent' : 'FAILED') . PHP_EOL, FILE_APPEND | LOCK_EX);
    }
);

@file_put_contents($PA_STATE, (string)$now, LOCK_EX); // advance the window only after the run completes
if (PHP_SAPI === 'cli') echo "Pet Alerts: {$sent} digest(s) sent.\n";

/* TASK-F1 END */
