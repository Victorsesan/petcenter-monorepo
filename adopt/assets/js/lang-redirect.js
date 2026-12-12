/* ============================================================================
   PET CENTER — lang-redirect.js
   ----------------------------------------------------------------------------
   TASK-1 (reconstructed): mismatch-only language redirect.
   ========================================================================== */
(function () {
  'use strict';

  var PREFS_KEY = 'preferences';
  var SEGMENT_TO_LANG = { es: 'es', pt: 'pt', fr: 'fr', ar: 'ar', zh: 'zh-Hans' };
  var LANG_TO_SEGMENT = { es: 'es', pt: 'pt', fr: 'fr', ar: 'ar', 'zh-Hans': 'zh' };

  function getUrlLangSegment() {
    var parts = window.location.pathname.split('/').filter(Boolean);
    return (parts.length && SEGMENT_TO_LANG.hasOwnProperty(parts[0])) ? parts[0] : '';
  }

  function getSavedLang() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed.lang === 'string') ? parsed.lang : null;
    } catch (e) {
      return null;
    }
  }

  function run() {
    var saved = getSavedLang();
    if (!saved) return;

    var urlSeg = getUrlLangSegment();
    var currentLang = urlSeg ? SEGMENT_TO_LANG[urlSeg] : 'en';
    if (currentLang === saved) return;

    var targetSeg = (saved === 'en') ? '' : LANG_TO_SEGMENT[saved];
    if (targetSeg === undefined) return;

    var pathParts = window.location.pathname.split('/').filter(Boolean);
    if (urlSeg) pathParts.shift();
    var rest = pathParts.join('/');
    var targetPath = '/' + (targetSeg ? targetSeg + '/' : '') + rest;
    if (rest === '' && targetSeg === '') targetPath = '/';

    if (targetPath === window.location.pathname) return;

    var isHomepage = (rest === '' || rest === 'index.html');
    if (!isHomepage) return;

    window.location.replace(targetPath + window.location.search + window.location.hash);
  }

  run();
})();
