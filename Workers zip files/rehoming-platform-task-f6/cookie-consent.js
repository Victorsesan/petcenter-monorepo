/* TASK-F6 START */
/*
 * PetCenter — Site-wide Cookie Consent Banner (Task F6)
 * -------------------------------------------------------------
 * Self-contained, dependency-free script. Loaded via a single
 * <script src="/cookie-consent.js"></script> tag on every public
 * page (mirrors the existing shared-script pattern already used
 * by blogs-data.js on the blog pages).
 *
 * Behavior (per task spec):
 *  - Shows a dismissible bottom banner on a visitor's first visit.
 *  - Message: "We use essential cookies to run this site, and
 *    optional cookies for analytics. Accept / Reject non-essential"
 *  - Stores the visitor's choice so the banner never reappears
 *    once a choice has been made.
 *  - Essential/session/login cookies are never touched or gated
 *    by this script — it only records a preference flag for
 *    OPTIONAL (e.g. analytics) cookies/scripts to check before
 *    they load. This file does not set, block, or delete any
 *    other cookie itself.
 *
 * Design system notes (PETCENTER_DESIGN_SYSTEM_v1.0.md):
 *  - Colors: Navy #10214b (primary/button), Gold #d7bd88 (accent/
 *    secondary button border), Surface #ffffff, Border rgba(16,33,75,0.12).
 *  - Font: 'Sora' (already loaded via Google Fonts on every page
 *    this script ships on) with the same system-font fallback
 *    stack used elsewhere on the site.
 *  - No emoji anywhere — the banner's icon is an inline SVG,
 *    matching the stroke-based icon style already used in the
 *    site header/hamburger (stroke="currentColor").
 *  - z-index: the design system's documented hierarchy only
 *    covers Modal (9999), Dropdown (999), and the Bottom Sheet
 *    system (1400/1500) — it does not document a value for a
 *    persistent banner. FLAGGED ASSUMPTION (see completion file):
 *    this script uses 1000 (just above Dropdown, safely below
 *    Bottom Sheet and Modal) until Design confirms a real value.
 */
(function () {
  'use strict';

  // Key used for both the localStorage entry and the cookie fallback.
  var CONSENT_KEY = 'pc_cookie_consent';
  // How long the fallback cookie should last (1 year, in days).
  var COOKIE_DAYS = 365;

  /**
   * Reads the visitor's stored consent choice, if any.
   * Tries localStorage first (works everywhere modern), falls back
   * to a plain cookie read for browsers/modes where localStorage
   * is unavailable (e.g. some private-browsing configurations).
   * Returns 'accepted', 'rejected', or null if no choice was made yet.
   */
  function getStoredConsent() {
    try {
      var fromStorage = window.localStorage.getItem(CONSENT_KEY);
      if (fromStorage) return fromStorage;
    } catch (e) {
      // localStorage blocked/unavailable — fall through to cookie check.
    }
    var match = document.cookie.match(new RegExp('(?:^|; )' + CONSENT_KEY + '=([^;]*)'));
    return match ? decodeURIComponent(match[1]) : null;
  }

  /**
   * Persists the visitor's consent choice using both localStorage
   * and a cookie, so the preference survives even if one storage
   * mechanism is cleared or unavailable on a later visit.
   */
  function storeConsent(value) {
    try {
      window.localStorage.setItem(CONSENT_KEY, value);
    } catch (e) {
      // Ignore — the cookie fallback below still records the choice.
    }
    var expires = new Date();
    expires.setTime(expires.getTime() + COOKIE_DAYS * 24 * 60 * 60 * 1000);
    document.cookie = CONSENT_KEY + '=' + encodeURIComponent(value) +
      '; expires=' + expires.toUTCString() + '; path=/; SameSite=Lax';
  }

  /**
   * Injects the banner's scoped CSS once. Class names are prefixed
   * (pc-cc-*) and the container is scoped by ID so this never
   * collides with a given page's own styles, whether or not that
   * page already defines the site's .pc-btn button classes.
   */
  function injectStyles() {
    var style = document.createElement('style');
    style.id = 'pc-cookie-consent-styles';
    style.textContent =
      '#pc-cookie-consent{' +
        'position:fixed;left:0;right:0;bottom:0;z-index:1000;' + /* see FLAGGED ASSUMPTION above */
        'display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:16px;' +
        'padding:18px 24px;background:#ffffff;' +
        'border-top:1px solid rgba(16,33,75,0.12);' +
        'box-shadow:0 -8px 30px rgba(16,33,75,0.18);' +
        'font-family:\'Sora\',-apple-system,BlinkMacSystemFont,sans-serif;' +
        'animation:pcCcSlideUp .35s ease-out;' +
      '}' +
      '@keyframes pcCcSlideUp{from{transform:translateY(100%);}to{transform:translateY(0);}}' +
      '.pc-cc-icon{flex-shrink:0;color:#10214b;}' +
      '.pc-cc-text{flex:1 1 320px;margin:0;font-size:14px;line-height:1.5;color:#2c2416;max-width:640px;}' +
      '.pc-cc-actions{display:flex;gap:10px;flex-shrink:0;}' +
      '.pc-cc-btn{' +
        'display:inline-flex;align-items:center;justify-content:center;' +
        'padding:11px 22px;border-radius:8px;font-family:\'Sora\',sans-serif;' +
        'font-size:13px;font-weight:600;letter-spacing:.02em;cursor:pointer;' +
        'border:none;white-space:nowrap;min-height:40px;transition:all .2s ease;' +
      '}' +
      '.pc-cc-btn--accept{background:linear-gradient(135deg,#10214b,#1a2f5c);color:#fff;' +
        'box-shadow:0 4px 14px rgba(16,33,75,0.25);}' +
      '.pc-cc-btn--accept:hover{transform:translateY(-1px);box-shadow:0 6px 20px rgba(16,33,75,0.32);}' +
      '.pc-cc-btn--reject{background:transparent;color:#10214b;box-shadow:inset 0 0 0 1.5px #d7bd88;}' +
      '.pc-cc-btn--reject:hover{background:rgba(215,189,136,0.12);}' +
      '@media (max-width:560px){#pc-cookie-consent{justify-content:flex-start;padding:16px;}' +
        '.pc-cc-actions{width:100%;}.pc-cc-btn{flex:1;}}';
    document.head.appendChild(style);
  }

  /**
   * Builds and inserts the banner markup, then wires up the
   * Accept / Reject click handlers.
   */
  function showBanner() {
    injectStyles();

    var banner = document.createElement('div');
    banner.id = 'pc-cookie-consent';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Cookie consent');

    // Inline SVG icon (no emoji, per project-wide Rule 2) — matches
    // the stroke-based icon style already used in the site header.
    var iconSvg =
      '<svg class="pc-cc-icon" width="28" height="28" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="9"/>' +
      '<circle cx="9" cy="9.5" r="1" fill="currentColor" stroke="none"/>' +
      '<circle cx="14.5" cy="12" r="1" fill="currentColor" stroke="none"/>' +
      '<circle cx="10" cy="15" r="1" fill="currentColor" stroke="none"/>' +
      '</svg>';

    banner.innerHTML =
      iconSvg +
      '<p class="pc-cc-text">We use essential cookies to run this site, and optional cookies for analytics.</p>' +
      '<div class="pc-cc-actions">' +
        '<button type="button" class="pc-cc-btn pc-cc-btn--reject" id="pc-cc-reject">Reject non-essential</button>' +
        '<button type="button" class="pc-cc-btn pc-cc-btn--accept" id="pc-cc-accept">Accept</button>' +
      '</div>';

    document.body.appendChild(banner);

    // Shared handler: stores the choice, removes the banner, and
    // notifies any listening script (e.g. a future analytics loader)
    // of the visitor's decision via a custom DOM event.
    function handleChoice(value) {
      storeConsent(value);
      banner.remove();
      document.dispatchEvent(new CustomEvent('petcenter:cookieConsent', { detail: { status: value } }));
    }

    document.getElementById('pc-cc-accept').addEventListener('click', function () {
      handleChoice('accepted');
    });
    document.getElementById('pc-cc-reject').addEventListener('click', function () {
      handleChoice('rejected');
    });
  }

  /**
   * Entry point: only show the banner if the visitor hasn't already
   * made a choice on a previous visit.
   */
  function init() {
    if (!getStoredConsent()) {
      showBanner();
    }
  }

  // Run once the DOM is ready (script is loaded at the end of <body>,
  // but this guard keeps the script safe if it's ever moved to <head>).
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
/* TASK-F6 END */
