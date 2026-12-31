<?php
/**
 * includes/security-headers.php
 *
 * WEBSITE-ISSUES TASK-28A (Claude, worker 28), issue 35: the one shared place for the browser
 * security headers. Every PHP file requires this first, so error replies carry them too.
 * The frame rule stops other sites showing these pages inside a frame. It deliberately sets no
 * script or style rules, which would break the pages that use inline code.
 * Static HTML pages get the same frame rule from the root .htaccess.
 */
if (!headers_sent()) {
    header("Content-Security-Policy: frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
    header('X-Frame-Options: SAMEORIGIN');
    header('X-Content-Type-Options: nosniff');
}
