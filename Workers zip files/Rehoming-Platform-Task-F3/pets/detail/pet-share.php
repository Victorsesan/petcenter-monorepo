<?php
/**
 * TASK-F3 START
 * pet-share.php
 *
 * Server-side Open Graph preview endpoint for shared pet listings.
 *
 * ── Why this file exists ──
 * pet-detail.html is a static HTML file whose pet data is loaded
 * client-side via fetch() after the page loads (see its "Load Pet
 * Details" script). Social-media link-preview crawlers (Facebook,
 * LinkedIn, X/Twitter, WhatsApp, iMessage, Discord, etc.) do not
 * execute JavaScript — they only read whatever is already present in
 * the raw HTML <head> of the very first response. So Open Graph tags
 * set after a client-side fetch are invisible to them, and a single
 * static pet-detail.html couldn't carry different OG tags per pet
 * anyway, since one file serves every pet via ?pet_id=.
 *
 * The fix used here is a small PHP endpoint that reads the pet's real
 * data server-side and outputs real, per-pet OG/Twitter meta tags in
 * the raw HTML response, then sends a human visitor on to the real
 * pet-detail page. This is a well-established pattern for static /
 * client-rendered pages on a PHP-capable host (confirmed via web
 * search against current guidance before building this — e.g. the
 * identical "Angular app + PHP backend needs index.php to inject OG
 * tags from a JSON file" pattern) rather than something improvised.
 * No paid prerendering service needed, consistent with this project's
 * free/open-source-tooling requirement.
 *
 * ── Deployed location/URL (corrected in second verification round) ──
 * Deploys as a plain-filename PHP file sitting directly inside
 * pets/detail/, the same folder pet-detail.html itself deploys into as
 * index.html — i.e. pets/detail/pet-share.php, giving the public URL
 * .../pets/detail/pet-share.php?pet_id=X&category=Y. This mirrors the
 * exact placement convention already used by apply/adoption-
 * application.php (sits as a plain filename next to apply/index.html)
 * and needs-extra-love-check.php (sits as a plain filename in
 * adoptions/scripts/) — PHP backend files are never wrapped in their
 * own folder+index.php; the project's folder/index convention (Rule 5)
 * is explicitly scoped to HTML pages only. An earlier draft of this
 * file mistakenly invented a pets/share/index.php wrapper for it;
 * corrected here after re-reading Section 1's actual folder tree.
 *
 * ── What sharePet() in pet-detail.html now points at ──
 * The existing sharePet() function (Web Share API + clipboard
 * fallback) already worked correctly before this task — it just
 * shared window.location.href, i.e. the plain pets/detail/ URL, which
 * carries no per-pet OG tags. This task changes that one url value to
 * point here instead, so whatever gets shared/copied is a link that
 * actually previews. Nothing else about sharePet() needed to change —
 * per Rule 7, the feature was not rebuilt from scratch.
 *
 * ── Data source ──
 * Reads the exact same /adoptions/pets/<category>/<PET_ID>/pet.json
 * file pet-detail.html itself fetches client-side, and the same
 * folder-per-pet structure Task A2's needs-extra-love-check.php
 * already walks — no new data shape introduced.
 */

// ── Adjustable settings (Directive: no hardcoded magic numbers/paths buried in logic) ──
define('SITE_BASE_URL', 'https://adopt.petcenterco.com');      // used to build absolute og:image / og:url values — crawlers require absolute URLs, not relative paths
define('PETS_ROOT_DIR', __DIR__ . '/../../adoptions/pets');     // deployed at pets/detail/pet-share.php — up twice reaches the adopt/ site root, then into adoptions/pets (the DATA folder, distinct from the pets/ PAGE folder this file itself lives in — see Section 1's folder tree)
define('REAL_DETAIL_PAGE_PATH', '/pets/detail/');                // where a human visitor actually lands — this file's own sibling index.html, per the folder-path deploy convention (Rule 5)
define('DEFAULT_SHARE_IMAGE', SITE_BASE_URL . '/assets/pet-center-share-default.jpg'); // site-wide fallback — swap for the platform's actual default social image if this path differs; flagged in completion file

$petId    = isset($_GET['pet_id']) ? $_GET['pet_id'] : null;
$category = isset($_GET['category']) ? $_GET['category'] : null;

/**
 * Only allows the same safe character set a real pet_id/category would
 * use. Prevents path traversal (e.g. "../../../etc/passwd") from being
 * built into a filesystem path below — never trust query params when
 * they feed into file paths.
 */
function is_safe_path_segment($value) {
    return is_string($value) && $value !== '' && preg_match('/^[a-zA-Z0-9_\-]+$/', $value) === 1;
}

/**
 * Every value below can come from pet.json (data, not trusted markup),
 * so it must be escaped before being printed into an HTML attribute.
 */
function esc($value) {
    return htmlspecialchars((string)$value, ENT_QUOTES, 'UTF-8');
}

$pet = null;
if (is_safe_path_segment($petId) && is_safe_path_segment($category)) {
    $petFile = PETS_ROOT_DIR . '/' . $category . '/' . $petId . '/pet.json';
    if (is_file($petFile)) {
        $raw = file_get_contents($petFile);
        $decoded = json_decode($raw, true);
        if (is_array($decoded)) $pet = $decoded;
    }
}

// Build the real page URL every visitor (and og:url) should ultimately point to,
// even if the pet lookup above failed — the link should still go somewhere sane.
$realPageUrl = SITE_BASE_URL . REAL_DETAIL_PAGE_PATH . '?pet_id=' . urlencode((string)$petId) . '&category=' . urlencode((string)$category);

// Fall back to generic site-wide values if the pet wasn't found (bad/stale link,
// pet since removed, etc.) rather than erroring — a broken share link should
// still preview as *something* recognizable, not a blank or broken card.
$ogTitle       = $pet && !empty($pet['name']) ? ($pet['name'] . ' - Pet Center') : 'Pet Center — Find Your New Best Friend';
$ogDescription = $pet && !empty($pet['description_short'])
    ? $pet['description_short']
    : 'Browse adoptable pets at Pet Center.';
$ogImage       = $pet && !empty($pet['single_image_url'])
    ? (strpos($pet['single_image_url'], 'http') === 0 ? $pet['single_image_url'] : SITE_BASE_URL . $pet['single_image_url'])
    : DEFAULT_SHARE_IMAGE;
?><!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title><?php echo esc($ogTitle); ?></title>

<!-- Open Graph tags — what Facebook/LinkedIn/Discord/iMessage/WhatsApp previews actually read -->
<meta property="og:type" content="website">
<meta property="og:title" content="<?php echo esc($ogTitle); ?>">
<meta property="og:description" content="<?php echo esc($ogDescription); ?>">
<meta property="og:image" content="<?php echo esc($ogImage); ?>">
<meta property="og:url" content="<?php echo esc($realPageUrl); ?>">
<meta property="og:site_name" content="Pet Center">

<!-- Twitter Card tags — X doesn't always fall back to Open Graph cleanly, so these are set explicitly too -->
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="<?php echo esc($ogTitle); ?>">
<meta name="twitter:description" content="<?php echo esc($ogDescription); ?>">
<meta name="twitter:image" content="<?php echo esc($ogImage); ?>">

<!-- Sends a real (human) visitor on to the actual listing page. A
     0-second meta refresh is used deliberately instead of a PHP
     header() redirect: it still lets this response's raw HTML — and
     therefore its OG tags above — be captured by any crawler, while an
     instant HTTP redirect risks some crawlers only ever reading the
     redirect target's response (which has no per-pet OG tags) instead
     of this one. Browsers apply the refresh immediately, so a human
     visitor sees no meaningful delay. -->
<meta http-equiv="refresh" content="0; url=<?php echo esc($realPageUrl); ?>">
<link rel="canonical" href="<?php echo esc($realPageUrl); ?>">
</head>
<body>
<!-- Minimal visible fallback for the rare client with both JS and meta-refresh disabled.
     Styled with the brand Orange accent (#ED7624) on the one clickable element — per the
     design system's Section 1 mandatory rule, Orange must appear on every page/surface,
     with zero exception, even a near-invisible transitional one like this. -->
<p style="font-family:Sora,Arial,sans-serif;color:#2c2416;">Redirecting to
  <a href="<?php echo esc($realPageUrl); ?>" style="color:#ED7624;font-weight:600;"><?php echo esc($ogTitle); ?></a>&hellip;
</p>
</body>
</html>
<?php
// TASK-F3 END
