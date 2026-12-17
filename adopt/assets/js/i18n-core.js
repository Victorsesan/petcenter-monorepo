/* ============================================================================
   PET CENTER — i18n-core.js
   ----------------------------------------------------------------------------
   TASK-1 (reconstructed): the sitewide runtime translation loader.
   This file was referenced by every page's <script src="/assets/js/i18n-core.js">
   tag (added when Task 1 was integrated) but the actual file was missing from
   the integrated site -- found while verifying Task 2, which depends on it.
   Rebuilt here to match the documented Task-1 contract exactly (see
   adoption-website-project-summary.md's project history / project memory):
     - Resolves the active language from: (1) the URL's own language-folder
       segment, (2) preferences.lang in localStorage, (3) English default.
     - Fetches assets/i18n/{lang}/common.json (always) plus
       assets/i18n/{lang}/{page}.json, where {page} comes from
       <body data-i18n-page="...">. If a page sets no data-i18n-page, only
       common.json is loaded (nothing else on the page needs translating).
     - Swaps text content for every element carrying data-i18n="namespace.key",
       and attribute values for every data-i18n-attr="attr:namespace.key[,attr:namespace.key...]".
     - A missing manifest file, a missing individual key, or a fetch failure
       (e.g. opened over file:// with no server) all fail silently and leave
       the English text already shipped in the HTML exactly as it is -- this
       script only overwrites content when it has a real, non-empty
       replacement string for a key.
   ========================================================================== */
(function () {
  'use strict';

  var PREFS_KEY = 'preferences';
  // Copied verbatim from lang-redirect.js's own map of the same name (see
  // that file) -- the one canonical "URL segment -> preferences.lang value"
  // source of truth for this project, including "zh" -> "zh-Hans" per Task 8.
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
    // 1) URL's own language-folder segment wins -- a visitor literally on
    //    /es/ should see Spanish regardless of what's saved.
    var seg = getUrlLangSegment();
    if (seg) return SEGMENT_TO_LANG[seg];
    // 2) Saved preference (set by the widget, or seeded from Task 2's
    //    Accept-Language auto-detect) -- only meaningful on the English
    //    root, since any other path segment was already handled above.
    var saved = getSavedLang();
    if (saved) return saved;
    // 3) English default -- the HTML's own shipped text is already English,
    //    so there is nothing to fetch or swap.
    return 'en';
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'default' }).then(function (res) {
      if (!res.ok) throw new Error('i18n manifest not found: ' + url);
      return res.json();
    });
  }

  // Resolves "namespace.key" (e.g. "common.pcHeader.1" or "index.home.1")
  // against the merged manifest list. Each manifest file on disk
  // (assets/i18n/{lang}/common.json, assets/i18n/{lang}/{page}.json) is a
  // FLAT object of bare key -> translated string, with NO namespace wrapper
  // baked into the JSON itself (keeping the JSON files identical in shape
  // to the namespace they belong to, same fix applied by the Task-1
  // extractor/stamper for this exact reason: never double-bake the
  // namespace prefix into stored content -- apply it once, here, at the
  // point of lookup). "namespaces" (parallel to "manifests") records which
  // namespace each fetched manifest corresponds to, so a key only ever
  // matches a manifest whose own namespace agrees with the key's prefix.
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
    // English: the HTML already IS the English content -- nothing to fetch,
    // nothing to swap. This also means a totally offline/file:// load of an
    // English page is unaffected by this script's presence at all.
    if (lang === 'en') return;

    var page = document.body ? document.body.getAttribute('data-i18n-page') : null;
    var base = '/assets/i18n/' + lang + '/';

    // namespaces[i] records which dotted-key prefix manifests[i] answers for
    // -- "common" is always loaded; the page's own namespace (e.g. "index")
    // is appended only when the page declares one via data-i18n-page.
    var namespaces = ['common'];
    var requests = [fetchJson(base + 'common.json').catch(function () { return {}; })];
    if (page) {
      namespaces.push(page);
      requests.push(fetchJson(base + page + '.json').catch(function () { return {}; }));
    }

    Promise.all(requests).then(function (manifests) {
      applyTranslations(manifests, namespaces);
    }).catch(function () {
      // Total failure (e.g. no network) -- leave the already-shipped English
      // text as-is, exactly like a missing individual key does.
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
