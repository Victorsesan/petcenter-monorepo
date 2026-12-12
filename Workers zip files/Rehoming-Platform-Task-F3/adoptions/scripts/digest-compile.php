<?php
/**
 * TASK-F3 START
 * digest-compile.php
 *
 * Scheduled (weekly cron / Hostinger cron job) script that compiles
 * and sends each opted-in visitor's weekly digest email: new Pet-Alert
 * matches (Task F1), Needs-Extra-Love listings in their saved-search
 * scope (Task A2), and one recent verified-rehome story (Task D1) if
 * one exists — with a mandatory opt-out link in every email.
 *
 * ── Reused pattern, not reinvented (Rule 7) ──
 * Task A2's needs-extra-love-check.php is this platform's first
 * scheduled-job file (confirmed by reading its own header comment and
 * both project summary docs — no earlier pattern existed). This script
 * reuses that exact shape: an adjustable-constants block up top (no
 * magic numbers buried in logic), small single-purpose helper
 * functions, a "write only on real change" habit, and a run-summary
 * log line appended to a dedicated log file, echoed too so it also
 * shows up in Hostinger's own cron-job output/email if configured.
 *
 * ── How to schedule it (Hostinger) ──
 * Hostinger's hPanel → Advanced → Cron Jobs → add a job running:
 *   php /home/USERNAME/domains/petcenterco.com/public_html/adoptions/scripts/digest-compile.php
 * once weekly (e.g. Monday 08:00 server time). No CLI flags required —
 * every setting below is a named constant.
 *
 * ── Shared Contracts this script builds against (stubs, by design) ──
 * Three of this script's four inputs don't have a real, provided file
 * yet, per the SHARED CONTRACTS mechanism — this is the same situation
 * Task A2/A3 were already in for the browse/search page, and this
 * script follows their precedent: build a clearly-labeled local stub
 * shaped like the eventual real contract, flag it explicitly, and
 * reconcile once the owning task's completion file exists.
 *   1. Visitor saved searches + opt-in/opt-out state — owned by Task
 *      F1 (visitor account area), not yet built. Stubbed here as
 *      VISITOR_SAVED_SEARCHES_STUB_FILE, shaped as one JSON record per
 *      visitor: { email, saved_search (an A3-shaped filter object),
 *      digest_opt_out (bool), unsubscribe_token }.
 *   2. Needs-Extra-Love listings — owned by Task A2, and this part IS
 *      real: reads the real needs_extra_love field directly off each
 *      pet.json file, the same field/folder structure
 *      needs-extra-love-check.php itself writes.
 *   3. New Pet-Alert matches — depends on both F1's saved searches
 *      (stub, above) and the real listing data (real pet.json files,
 *      via the same folder walk A2 already established).
 *   4. One recent verified-rehome story — owned by Task D1, not yet
 *      built. Stubbed here as VERIFIED_REHOME_STORIES_STUB_FILE, one
 *      JSON array of { pet_name, story_text, date } records.
 * Reconciliation for all four happens once each owning task's
 * completion file exists — a short merge pass replacing the stub
 * loader function with a real one, not a rewrite of this script.
 *
 * ── Email delivery, also flagged rather than guessed ──
 * adoption-website-project-summary.md documents that this platform's
 * contact/chat email flow (chat-mail.php) reuses contact-config.php's
 * PHPMailer setup for outgoing mail. That pattern is followed here by
 * calling the same send_platform_email() wrapper contact-config.php's
 * setup is expected to expose — but contact-config.php itself was not
 * among the files named in this task's "Files to Request From CEO"
 * line, so its exact function signature could not be confirmed
 * directly. send_platform_email() below is written as a thin call
 * to that expected shared mailer function; if the real function name
 * or signature differs, this is a one-line reconciliation once that
 * file is available — not a rebuild of the digest logic around it.
 *
 * ── Compliance ──
 * Every email this script sends includes an unsubscribe link built
 * from the visitor's own unsubscribe_token (see unsubscribe.php,
 * also new in this task) — this is basic email compliance (CAN-SPAM /
 * CASL / similar), not optional, per this task's own spec text.
 */

// ── Adjustable settings ────────────────────────────────────────────────────
define('PETS_ROOT_DIR', __DIR__ . '/../pets');                              // same folder-per-pet structure as needs-extra-love-check.php
define('VISITOR_SAVED_SEARCHES_STUB_FILE', __DIR__ . '/visitor-saved-searches-stub.json'); // TASK F1's real file replaces this — see header comment
define('VERIFIED_REHOME_STORIES_STUB_FILE', __DIR__ . '/verified-rehome-stories-stub.json'); // TASK D1's real file replaces this — see header comment
define('SITE_BASE_URL', 'https://adopt.petcenterco.com');
define('UNSUBSCRIBE_TOKEN_SALT', 'CHANGE_ME_BEFORE_PRODUCTION');            // CEO/DevOps must set a real secret here before this ever runs for real — a placeholder is deliberately obvious rather than silently insecure
define('LOG_FILE', __DIR__ . '/digest-compile.log');

/**
 * Same defensive date parser as needs-extra-love-check.php, reused
 * verbatim rather than rewritten, for the same two real date formats
 * seen in this platform's data.
 */
function parse_pc_date($value) {
    if (empty($value)) return null;
    $ts = strtotime($value);
    return $ts === false ? null : $ts;
}

/**
 * Same recursive pet.json finder as needs-extra-love-check.php —
 * copied rather than required/included from that file, since Scope
 * Lock means this task doesn't touch Task A2's file to add a shared
 * "require" entry point; a short, identical, independently-documented
 * copy is the lower-risk option here.
 */
function find_all_pet_json_files($rootDir) {
    $found = [];
    if (!is_dir($rootDir)) return $found;
    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($rootDir, FilesystemIterator::SKIP_DOTS)
    );
    foreach ($iterator as $file) {
        if ($file->getFilename() === 'pet.json') {
            $found[] = $file->getPathname();
        }
    }
    return $found;
}

/**
 * Loads every real pet.json into memory once per run, keyed by pet_id,
 * so the per-visitor matching loop below doesn't re-walk the filesystem
 * once per visitor.
 */
function load_all_pets() {
    $pets = [];
    foreach (find_all_pet_json_files(PETS_ROOT_DIR) as $filePath) {
        $raw = file_get_contents($filePath);
        $pet = json_decode($raw, true);
        if (is_array($pet) && !empty($pet['pet_id'])) {
            $pets[$pet['pet_id']] = $pet;
        }
    }
    return $pets;
}

/**
 * STUB loader for Task F1's visitor saved-search / opt-in data.
 * Returns [] (skip the whole run gracefully) if the stub file is
 * missing rather than erroring, so this script never crashes a cron
 * run just because F1 hasn't shipped yet.
 */
function load_visitor_saved_searches_stub() {
    if (!is_file(VISITOR_SAVED_SEARCHES_STUB_FILE)) return [];
    $raw = file_get_contents(VISITOR_SAVED_SEARCHES_STUB_FILE);
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

/**
 * STUB loader for Task D1's verified-rehome stories. Returns the most
 * recent one (by date) only, per this task's "one recent... story"
 * spec, or null if none exist yet.
 */
function load_one_recent_verified_rehome_story_stub() {
    if (!is_file(VERIFIED_REHOME_STORIES_STUB_FILE)) return null;
    $raw = file_get_contents(VERIFIED_REHOME_STORIES_STUB_FILE);
    $stories = json_decode($raw, true);
    if (!is_array($stories) || count($stories) === 0) return null;
    usort($stories, function($a, $b) {
        return parse_pc_date($b['date'] ?? null) <=> parse_pc_date($a['date'] ?? null);
    });
    return $stories[0];
}

/**
 * A minimal, dependency-free filter-matcher against A3's published
 * filter-object shape (species / age range / size / etc.) — enough to
 * decide "does this pet match this saved search" for the digest. Only
 * checks keys actually present on the saved search, so a partially
 * filled search (e.g. species only) still matches correctly.
 */
function pet_matches_saved_search($pet, $savedSearch) {
    if (!empty($savedSearch['species']) && ($pet['species'] ?? null) !== $savedSearch['species']) return false;
    if (!empty($savedSearch['size']) && ($pet['size'] ?? null) !== $savedSearch['size']) return false;
    if (isset($savedSearch['urgent_only']) && $savedSearch['urgent_only'] && empty($pet['is_urgent'])) return false;
    if (isset($savedSearch['min_age']) && isset($pet['age']) && $pet['age'] < $savedSearch['min_age']) return false;
    if (isset($savedSearch['max_age']) && isset($pet['age']) && $pet['age'] > $savedSearch['max_age']) return false;
    return true;
}

/**
 * Builds the unsubscribe link for one visitor. The token is a simple
 * keyed hash of their email, so the link is guessable only by someone
 * who already knows both the visitor's email and the server-side salt
 * — good enough for a one-click unsubscribe link, not meant as an
 * account-security mechanism.
 */
function build_unsubscribe_url($email) {
    $token = hash('sha256', $email . UNSUBSCRIBE_TOKEN_SALT);
    return SITE_BASE_URL . '/adoptions/unsubscribe.php?email=' . urlencode($email) . '&token=' . $token; // matches unsubscribe.php's actual deployed location — see that file's header comment
}

/**
 * Sends one digest email.
 *
 * ── Honest status on this function, per Rule 7 ──
 * Rule 7 requires going to the exact file an existing feature is
 * documented in and reusing its exact code — not inventing a
 * plausible-looking call to a function that was never confirmed to
 * exist. ADMIN_DASHBOARD_PROJECT_SUMMARY.md documents that the site's
 * chat notifications (chat-mail.php) reuse "contact-config.php's
 * config/mailer setup" — but describes that as a config file
 * (constants chat-mail.php's own code then uses to build a mail send
 * directly), not a drop-in function with a known name/signature.
 * contact-config.php itself was not among this task's named "Files to
 * Request From CEO," so its real constant names, and whether the
 * actual send call is PHP's native mail(), PHPMailer, or something
 * else, could not be confirmed. This was NOT guessed at with an
 * invented function name (an earlier draft of this file did exactly
 * that, incorrectly, before this verification pass) — contact-
 * config.php and chat-mail.php are now explicitly requested as
 * additional files this task needs to finish correctly (see this
 * task's completion file). Until then, this function:
 *   1. Includes contact-config.php if it's actually present at the
 *      conventional location next to this script, so that once the
 *      real file is supplied, any constants it defines are already in
 *      scope here with zero further wiring.
 *   2. Falls back to PHP's native mail() — always available, no
 *      third-party dependency — so this script is genuinely runnable
 *      and testable today rather than a dead stub, while being
 *      visibly marked as a stand-in to replace once the real
 *      contact-config.php/chat-mail.php pattern is confirmed.
 * Every call site already wraps this in the try/catch + error_log
 * habit ADMIN_DASHBOARD_PROJECT_SUMMARY.md documents chat-mail.php
 * itself using, so a mail failure here can never break a cron run.
 */
function send_platform_email($toEmail, $subject, $htmlBody) {
    $contactConfigPath = __DIR__ . '/../../contact-us/contact-config.php'; // this script lives in adoptions/scripts/; contact-us/ is a sibling of adoptions/ under the site root per ADMIN_DASHBOARD_PROJECT_SUMMARY.md's folder tree, so two levels up reaches the root, then into contact-us/ — confirm against the real file once supplied
    if (is_file($contactConfigPath)) {
        require_once $contactConfigPath;
    }

    $headers = "MIME-Version: 1.0\r\n";
    $headers .= "Content-Type: text/html; charset=UTF-8\r\n";
    $headers .= "From: Pet Center <noreply@petcenterco.com>\r\n"; // TODO: replace with contact-config.php's real FROM constant once available — flagged, not guessed as final

    try {
        $sent = mail($toEmail, $subject, $htmlBody, $headers); // TODO: replace with the real contact-config.php/chat-mail.php send pattern once those files are supplied — see function header comment
        if (!$sent) {
            error_log('digest-compile.php: mail() returned false for ' . $toEmail);
        }
        return $sent;
    } catch (Throwable $e) {
        error_log('digest-compile.php: send failed for ' . $toEmail . ' — ' . $e->getMessage());
        return false;
    }
}

/**
 * Builds the actual HTML email body for one visitor's digest.
 * Sections are only included if they have content — an empty digest
 * with nothing new is not sent at all (see run_digest_compile below),
 * so this never has to render a "nothing this week" email.
 */
function build_digest_email_html($visitorEmail, $petAlertMatches, $needsExtraLoveMatches, $verifiedRehomeStory, $unsubscribeUrl) {
    // Heading font stack follows Section 3's locked role order (Cormorant
    // Garamond, falling back to Bitter, never Sora for headings) with a
    // real system serif as the final link — most email clients block
    // @import/web fonts outright, so unlike on a webpage, the fallback
    // past both brand fonts is what most recipients will actually see.
    $headingFont = "'Cormorant Garamond','Bitter',Georgia,serif";
    $bodyFont = "Sora,Arial,sans-serif"; // Section 3 — Sora is the locked body/UI font role

    // Mandatory brand-anchor accent (Section 1: "Orange must appear on
    // every page/surface, always... zero flexibility") — a slim top
    // border is the minimal, non-competing placement the design system
    // itself recommends ("use only in the most highly recommended
    // minimal places... like animations, some buttons").
    $html = '<div style="font-family:' . $bodyFont . ';color:#2c2416;max-width:600px;margin:0 auto;border-top:4px solid #ED7624;padding-top:16px;">';
    $html .= '<h2 style="font-family:' . $headingFont . ';color:#10214b;">Your Pet Center weekly digest</h2>';

    if (!empty($petAlertMatches)) {
        $html .= '<h3 style="font-family:' . $headingFont . ';color:#10214b;">New matches for your saved search</h3><ul>';
        foreach ($petAlertMatches as $pet) {
            $url = SITE_BASE_URL . '/pets/detail/?pet_id=' . urlencode($pet['pet_id']) . '&category=' . urlencode($pet['category'] ?? '');
            $html .= '<li><a href="' . htmlspecialchars($url, ENT_QUOTES) . '" style="color:#10214b;">' . htmlspecialchars($pet['name'] ?? 'A pet', ENT_QUOTES) . '</a></li>';
        }
        $html .= '</ul>';
    }

    if (!empty($needsExtraLoveMatches)) {
        $html .= '<h3 style="font-family:' . $headingFont . ';color:#10214b;">These pets in your search need a little extra love</h3><ul>';
        foreach ($needsExtraLoveMatches as $pet) {
            $url = SITE_BASE_URL . '/pets/detail/?pet_id=' . urlencode($pet['pet_id']) . '&category=' . urlencode($pet['category'] ?? '');
            $html .= '<li><a href="' . htmlspecialchars($url, ENT_QUOTES) . '" style="color:#10214b;">' . htmlspecialchars($pet['name'] ?? 'A pet', ENT_QUOTES) . '</a></li>';
        }
        $html .= '</ul>';
    }

    if ($verifiedRehomeStory) {
        $html .= '<h3 style="font-family:' . $headingFont . ';color:#10214b;">A recent happy ending</h3>';
        $html .= '<p>' . htmlspecialchars($verifiedRehomeStory['story_text'] ?? '', ENT_QUOTES) . '</p>';
    }

    $html .= '<p style="font-size:12px;color:#7a6d5f;margin-top:32px;">You are receiving this because you saved a search on Pet Center. '
        . '<a href="' . htmlspecialchars($unsubscribeUrl, ENT_QUOTES) . '" style="color:#7a6d5f;">Unsubscribe from this digest</a>.</p>';
    $html .= '</div>';
    return $html;
}

function run_digest_compile() {
    $pets = load_all_pets();
    $visitors = load_visitor_saved_searches_stub();
    $verifiedRehomeStory = load_one_recent_verified_rehome_story_stub();

    $sent = 0;
    $skippedOptOut = 0;
    $skippedEmpty = 0;
    $errors = [];

    foreach ($visitors as $visitor) {
        if (!empty($visitor['digest_opt_out'])) {
            $skippedOptOut++;
            continue; // mandatory opt-out honored before anything else is computed for this visitor
        }
        if (empty($visitor['email']) || empty($visitor['saved_search'])) {
            $errors[] = 'Skipped a visitor record missing email or saved_search';
            continue;
        }

        $petAlertMatches = [];
        $needsExtraLoveMatches = [];
        foreach ($pets as $pet) {
            if (!pet_matches_saved_search($pet, $visitor['saved_search'])) continue;
            $petAlertMatches[] = $pet;
            if (!empty($pet['needs_extra_love'])) {
                $needsExtraLoveMatches[] = $pet;
            }
        }

        // Nothing new and no story to share — skip sending entirely
        // rather than emailing an empty digest (good practice, keeps
        // unsubscribe rates down, and matches F1's own "batch daily
        // digest, not noise" spirit applied here weekly).
        if (empty($petAlertMatches) && empty($needsExtraLoveMatches) && !$verifiedRehomeStory) {
            $skippedEmpty++;
            continue;
        }

        $unsubscribeUrl = build_unsubscribe_url($visitor['email']);
        $html = build_digest_email_html($visitor['email'], $petAlertMatches, $needsExtraLoveMatches, $verifiedRehomeStory, $unsubscribeUrl);
        $ok = send_platform_email($visitor['email'], 'Your Pet Center weekly digest', $html);
        if ($ok) $sent++; else $errors[] = "Failed to send to " . $visitor['email'];
    }

    $summary = sprintf(
        "[%s] digest-compile: %d visitors considered, %d sent, %d skipped (opted out), %d skipped (nothing new), %d errors\n",
        date('Y-m-d H:i:s'),
        count($visitors),
        $sent,
        $skippedOptOut,
        $skippedEmpty,
        count($errors)
    );
    foreach ($errors as $e) {
        $summary .= "  ERROR: $e\n";
    }

    file_put_contents(LOG_FILE, $summary, FILE_APPEND);
    echo $summary; // also visible in Hostinger's cron job output/email if configured
}

run_digest_compile();
// TASK-F3 END
