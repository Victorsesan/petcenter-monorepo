/* ============================================================================
   PET CENTER — i18n-core.js
   TASK-1 (reconstructed): sitewide runtime translation loader.
   ========================================================================== */
(function () {
  'use strict';

  var PREFS_KEY = 'preferences';
  var SEGMENT_TO_LANG = { es: 'es', pt: 'pt', fr: 'fr', ar: 'ar', zh: 'zh-Hans' };
  var LANG_TO_SEGMENT = { es: 'es', pt: 'pt', fr: 'fr', ar: 'ar', 'zh-Hans': 'zh', en: 'en' };

  function getUrlLangSegment() {
    var parts = window.location.pathname.split('/').filter(Boolean);
    return (parts.length && SEGMENT_TO_LANG.hasOwnProperty(parts[0])) ? parts[0] : '';
  }

  function getSavedLang() {
    try {
      var raw = localStorage.getItem(PREFS_KEY);
      if (!raw) return '';
      var parsed = JSON.parse(raw);
      return (parsed && typeof parsed.lang === 'string') ? parsed.lang : '';
    } catch (e) { return ''; }
  }

  function resolveActiveLang() {
    var seg = getUrlLangSegment();
    if (seg) return SEGMENT_TO_LANG[seg];
    var saved = getSavedLang();
    if (saved) return saved;
    return 'en';
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'default' }).then(function (res) {
      if (!res.ok) throw new Error('i18n manifest not found: ' + url);
      return res.json();
    });
  }

  function lookup(manifests, namespaces, dottedKey) {
    var firstDot = dottedKey.indexOf('.');
    if (firstDot === -1) return undefined;
    var ns = dottedKey.slice(0, firstDot);
    var key = dottedKey.slice(firstDot + 1);
    for (var i = 0; i < manifests.length; i++) {
      if (namespaces[i] !== ns) continue;
      var m = manifests[i];
      if (m && Object.prototype.hasOwnProperty.call(m, key)) {
        var val = m[key];
        if (typeof val === 'string' && val.length) return val;
      }
    }
    return undefined;
  }

  function applyTranslations(manifests, namespaces) {
    var textEls = document.querySelectorAll('[data-i18n]');
    for (var i = 0; i < textEls.length; i++) {
      var el = textEls[i];
      var val = lookup(manifests, namespaces, el.getAttribute('data-i18n'));
      if (val !== undefined) el.textContent = val;
    }

    var attrEls = document.querySelectorAll('[data-i18n-attr]');
    for (var j = 0; j < attrEls.length; j++) {
      var el2 = attrEls[j];
      var pairs = el2.getAttribute('data-i18n-attr').split(',');
      for (var k = 0; k < pairs.length; k++) {
        var pair = pairs[k].trim();
        if (!pair) continue;
        var sep = pair.indexOf(':');
        if (sep === -1) continue;
        var attrName = pair.slice(0, sep).trim();
        var dottedKey = pair.slice(sep + 1).trim();
        var val2 = lookup(manifests, namespaces, dottedKey);
        if (val2 !== undefined) el2.setAttribute(attrName, val2);
      }
    }
  }

  function init() {
    var lang = resolveActiveLang();
    if (lang === 'en') return;

    var page = document.body ? document.body.getAttribute('data-i18n-page') : null;
    var base = '/assets/i18n/' + lang + '/';

    var namespaces = ['common'];
    var requests = [fetchJson(base + 'common.json').catch(function () { return {}; })];
    if (page) {
      namespaces.push(page);
      requests.push(fetchJson(base + page + '.json').catch(function () { return {}; }));
    }

    Promise.all(requests).then(function (manifests) {
      applyTranslations(manifests, namespaces);
    }).catch(function () {
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
