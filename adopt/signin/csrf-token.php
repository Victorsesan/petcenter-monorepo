<?php
require_once __DIR__ . '/../admin/includes/security-headers.php'; // WEBSITE-ISSUES TASK-28A (Claude, worker 28): security headers
/**
 * Rehoming Platform — Account System — CSRF Token Issuer
 *
 * This site's pages are static .html files with no PHP execution wired
 * into them (confirmed in the root .htaccess's own Task-2 notes) -- so
 * signup/index.html and signin/index.html cannot embed <?php ?> to print
 * a token directly into the page the way a PHP-rendered page could.
 * Instead, both pages fetch() this endpoint on load and put the returned
 * token into their hidden csrf_token field before the user can submit.
 */

error_reporting(E_ALL);
require_once __DIR__ . '/account-config.php';

header('Content-Type: application/json');
accountRespond(['success' => true, 'csrf_token' => accountCsrfToken()]);
