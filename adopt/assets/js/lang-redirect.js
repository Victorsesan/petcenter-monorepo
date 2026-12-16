/* ============================================================================
   PET CENTER — lang-redirect.js
   ----------------------------------------------------------------------------
   TASK-1 (reconstructed): mismatch-only language redirect.
   Referenced by every page's render-blocking <script src="/assets/js/
   lang-redirect.js"> tag (placed before any CSS/webfont link, so a visitor
   with a saved non-English preference is redirected before the English page
   ever paints) -- the file itself was missing from the integrated site,
   found while verifying Task 2, which depends on it. Rebuilt to match the
   documented Task-1 contract exactly:
     - Deliberately separate from Task 2's root .htaccess (Accept-Language,
       server-side, first-visit-only, cookie-gated). This script instead
       fires on every load, purely client-side, and ONLY when the page's own
       URL language segment doesn't match an already-saved preferences.lang
       -- it never runs on a genuine first visit with nothing saved yet,
       since there is nothing yet to mismatch against.
     - Synchronous by design (no DOMContentLoaded wait, no async/defer) so
       the redirect can happen before first paint; this is also why it must
       stay a tiny, dependency-free script loaded before anything else.
   ========================================================================== */
(function () {
  'use strict';

  var PREFS_KEY = 'preferences';
  // Single source of truth for "URL segment <-> preferences.lang value",
  // reused verbatim by i18n-core.js and accessibility-widget.js's
  // seedLangFromAutoDetect() rather than each re-deriving their own copy.
  var SEGMENT_TO_LANG = { es: 'es', pt: 'pt', fr: 'fr', ar: 'ar', zh: 'zh-Hans' };
  var LANG_TO_SEGMENT = { es: 'es', pt: 'pt', fr: 'fr', ar: 'ar', 'zh-Hans': 'zh' };

  function getUrlLangSegment() {
    var parts = window.location.pathname.split('/').filter(Boolean);
    return (parts.length && SEGMENT_TO_LANG.hasOwnProperty(parts[0])) ? parts[0] : '';
  }

  function getSavedLang() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return null; // nothing saved at all -- genuine first visit, never redirect
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed.lang === 'string') ? parsed.lang : null;
    } catch (e) {
      return null; // storage unavailable -- behave exactly like "nothing saved", never redirect
    }
  }

  function run() {
    var saved = getSavedLang();
    if (!saved) return; // no saved preference yet -- this is Task 2's (.htaccess) job, not this script's

    var urlSeg = getUrlLangSegment();
    var currentLang = urlSeg ? SEGMENT_TO_LANG[urlSeg] : 'en';
    if (currentLang === saved) return; // already on the right language -- nothing to do

    // Only redirect into a language this site actually has a folder for.
    // "en" has no folder segment of its own (the English root IS the
    // canonical page), so a saved "en" preference redirects to "/".
    var targetSeg = (saved === 'en') ? '' : LANG_TO_SEGMENT[saved];
    if (targetSeg === undefined) return; // unrecognized saved value -- don't guess, don't redirect

    var pathParts = window.location.pathname.split('/').filter(Boolean);
    if (urlSeg) pathParts.shift(); // drop the existing language segment, if any
    var rest = pathParts.join('/');
    var targetPath = '/' + (targetSeg ? targetSeg + '/' : '') + rest;
    if (rest === '' && targetSeg === '') targetPath = '/';

    if (targetPath === window.location.pathname) return; // would be a no-op redirect

    // Task 1's per-language scaffolding only currently covers the homepage
    // (see data-i18n-page usage sitewide) -- for any deeper page without a
    // translated counterpart yet, redirecting would 404. Restrict the
    // redirect to the site root/homepage only, the same scope Task 2's
    // .htaccess uses, until more pages are actually scaffolded per language.
    var isHomepage = (rest === '' || rest === 'index.html');
    if (!isHomepage) return;

    window.location.replace(targetPath + window.location.search + window.location.hash);
  }

  run();
})();
