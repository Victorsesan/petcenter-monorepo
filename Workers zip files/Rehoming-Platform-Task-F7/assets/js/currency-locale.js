/* ==========================================================================
   TASK-F7 START
   currency-locale.js
   Rehoming Platform — Currency & Locale Routing (Task F7)

   Two responsibilities, kept in one small file because they share the same
   underlying data (a listing's currency_code + the visitor's locale):

     1. PCLocale.formatCurrency()   — currency-code-aware amount display
     2. PCLocale.route.*            — /en-us/, /en-ca/, /fr-ca/, /en-gb/,
                                       /en-au/ URL prefix helpers for new
                                       rehoming-platform pages

   Everything lives under a single global "PCLocale" object rather than
   loose global functions, since this file is meant to be dropped into many
   different future rehoming-platform pages (browse listing, listing detail,
   merchant profile, etc.) built by different tasks — a namespaced object
   avoids collisions with each page's own globals.

   SHARED CONTRACT THIS FILE BUILDS AGAINST (published day one, owned by
   Task A1 — see Rehoming-Platform-Task-Assignments.md, "SHARED CONTRACTS"):
     currency_code: enum "USD" | "CAD" | "GBP" | "AUD"
   A1's real listing file did not exist yet at the time this task was
   built, so every listing object this file touches is treated as an
   object that merely HAS a currency_code field matching this enum — no
   assumption is made about any other field on that object.
   ========================================================================== */

(function (global) {
  'use strict';

  /* ------------------------------------------------------------------
   * 1. CURRENCY DISPLAY
   * ------------------------------------------------------------------
   * Numbers are formatted with the base locale "en-US" for ALL four
   * currencies — not each currency's "home" locale (en-CA, en-GB, en-AU).
   * This is a deliberate reuse of the digit-grouping/decimal convention
   * already locked on the existing adoption site: pet-detail.html's fee
   * display and sticky mini bar both format with toLocaleString('en-US')
   * (see adoption-website-project-summary.md, Section 13.7). Reusing that
   * same base locale keeps every fee/amount on the platform reading the
   * same way, per Warning & Instructions Rule 7 (don't invent a second
   * formatting convention when one is already established).
   *
   * Keeping the base locale fixed also has a practical benefit: en-US's
   * currency symbol rules are what disambiguate the three dollar-based
   * currencies from each other. Formatting CAD/AUD amounts at their own
   * home locale (en-CA, en-AU) prints a bare "$" — indistinguishable from
   * USD or from each other to a visitor browsing listings from more than
   * one country. Formatting all four at en-US instead yields:
   *   USD -> $1,234.50     CAD -> CA$1,234.50
   *   GBP -> £1,234.50     AUD -> A$1,234.50
   * which stays unambiguous no matter which country's page the amount is
   * shown on. Verified against Node's Intl.NumberFormat before committing
   * to this approach (Rule 11 — verify behavior, don't assume it).
   */

  // The exact four-value enum from A1's shared contract. Do not add a
  // fifth currency here without a corresponding change to A1's real
  // contract — this list exists ONLY to mirror that contract, not to
  // extend it unilaterally.
  var SUPPORTED_CURRENCIES = ['USD', 'CAD', 'GBP', 'AUD'];

  // Base locale every amount is formatted against, per the reasoning above.
  var CURRENCY_BASE_LOCALE = 'en-US';

  /**
   * Format a numeric (or numeric-string) amount as a currency string.
   * Falls back to USD with a console warning if an unrecognized currency
   * code is passed in, rather than throwing — a malformed/missing
   * currency_code on a listing should never take down the page it's
   * rendered on.
   *
   * @param {number|string} amount        e.g. 650.99 or "650.99"
   * @param {string} currencyCode         one of SUPPORTED_CURRENCIES
   * @returns {string}                    e.g. "CA$650.99"
   */
  function formatCurrency(amount, currencyCode) {
    var numericAmount = typeof amount === 'string' ? parseFloat(amount) : amount;
    if (typeof numericAmount !== 'number' || isNaN(numericAmount)) {
      numericAmount = 0; // boundary case: missing/invalid amount displays as zero, never breaks the page
    }

    var code = String(currencyCode || '').toUpperCase();
    if (SUPPORTED_CURRENCIES.indexOf(code) === -1) {
      // Boundary case, split into two outcomes that look identical from
      // the caller's side (both fall back to USD) but mean very different
      // things in the console:
      //   - currencyCode was present but not one of the four supported
      //     values -> a genuine data anomaly, worth a warning.
      //   - currencyCode was absent entirely (undefined/null/'') -> the
      //     expected, common case for every listing that predates this
      //     field (currency_code was only added to the schema by Task
      //     A1; the existing catalog is almost entirely pre-A1 pets).
      //     Warning on every one of those would spam the console on
      //     nearly every page load for a condition that isn't a bug at
      //     all, so this case stays silent.
      if (currencyCode && global.console && global.console.warn) {
        global.console.warn('[PCLocale] Unsupported currency_code "' + currencyCode + '" — falling back to USD. Valid values: ' + SUPPORTED_CURRENCIES.join(', '));
      }
      code = 'USD';
    }

    try {
      return new Intl.NumberFormat(CURRENCY_BASE_LOCALE, {
        style: 'currency',
        currency: code
      }).format(numericAmount);
    } catch (err) {
      // Boundary case: Intl.NumberFormat unsupported/throws in a very old
      // browser. Degrade to a plain, still-disambiguated string rather
      // than letting the exception bubble up into the caller's render.
      return code + ' ' + numericAmount.toFixed(2);
    }
  }

  /**
   * Build the small pill-chip markup used to show a listing's price.
   * Styled as a neutral informational chip (Navy text on Cream/Warm-Gray
   * background from Section 2 of PETCENTER_DESIGN_SYSTEM_v1_0.md) — this
   * is deliberately NOT styled with the Section 18 status-badge colors
   * (green/amber/blue/red/gray), since a price is not a lifecycle status
   * and reusing those colors here would break the "a color always means
   * the same thing" rule the design system documents in Section 18.
   *
   * A small globe icon (Feather Icons "globe" — verified against the
   * official feathericons.com source, matching this project's icon
   * sourcing rule) appears next to non-USD amounts only, as a quiet visual
   * flag that this listing's price is in a different currency than the
   * disambiguated symbol alone might be skimmed past.
   *
   * @param {number|string} amount
   * @param {string} currencyCode
   * @returns {string} HTML string
   */
  function renderCurrencyChip(amount, currencyCode) {
    var code = String(currencyCode || 'USD').toUpperCase();
    var display = formatCurrency(amount, code);
    var isNonUsd = code !== 'USD';

    // Feather "globe" icon, inline SVG per Section 11 (No Emojis Rule) —
    // path data verified against feathericons.com, not hand-drawn.
    var globeIcon = '<svg class="pc-currency-chip__icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="10"></circle>' +
      '<line x1="2" y1="12" x2="22" y2="12"></line>' +
      '<path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path>' +
      '</svg>';

    return '<span class="pc-currency-chip' + (isNonUsd ? ' pc-currency-chip--intl' : '') + '">' +
      (isNonUsd ? globeIcon : '') +
      '<span class="pc-currency-chip__amount">' + display + '</span>' +
      '</span>';
  }

  /* ------------------------------------------------------------------
   * 2. LOCALE / URL ROUTING
   * ------------------------------------------------------------------
   * Finalized routing decision from Rehoming-Platform-Task-Assignments.md
   * (Task F7): /en-us/, /en-ca/, /fr-ca/, /en-gb/, /en-au/ prefix pattern,
   * for this project's OWN NEW pages only. This mirrors the platform's
   * existing folder-path deployment convention documented in
   * adoption-website-project-summary.md (every page is a folder containing
   * an index.html, e.g. pet-detail.html -> /pets/detail/) — here the
   * locale segment is simply the outermost folder in that same pattern,
   * e.g. a future "browse rehoming listings" page would deploy as
   * /en-ca/listings/browse/index.html.
   *
   * This module does NOT provide translation — a separate project
   * elsewhere on the platform owns actual translated content/mechanism
   * per the task spec. This module only computes/reads the URL prefix and
   * remembers the visitor's choice.
   */

  var DEFAULT_LOCALE = 'en-us';

  // The five finalized locales. currencyDefault is only a sensible
  // starting point for pre-filling a currency filter on a page that
  // hasn't loaded any real listings yet — it is NOT authoritative over a
  // listing's own currency_code field (that field always wins; see A1's
  // contract above).
  var SUPPORTED_LOCALES = [
    { code: 'en-us', language: 'en', region: 'US', label: 'English (United States)', currencyDefault: 'USD' },
    { code: 'en-ca', language: 'en', region: 'CA', label: 'English (Canada)', currencyDefault: 'CAD' },
    { code: 'fr-ca', language: 'fr', region: 'CA', label: 'Français (Canada)', currencyDefault: 'CAD' },
    { code: 'en-gb', language: 'en', region: 'GB', label: 'English (United Kingdom)', currencyDefault: 'GBP' },
    { code: 'en-au', language: 'en', region: 'AU', label: 'English (Australia)', currencyDefault: 'AUD' }
  ];

  function isSupportedLocale(code) {
    var lower = String(code || '').toLowerCase();
    for (var i = 0; i < SUPPORTED_LOCALES.length; i++) {
      if (SUPPORTED_LOCALES[i].code === lower) return true;
    }
    return false;
  }

  function getLocaleConfig(code) {
    var lower = String(code || '').toLowerCase();
    for (var i = 0; i < SUPPORTED_LOCALES.length; i++) {
      if (SUPPORTED_LOCALES[i].code === lower) return SUPPORTED_LOCALES[i];
    }
    return null;
  }

  /**
   * Read the locale prefix off a rehoming-platform pathname, e.g.
   * "/en-ca/listings/browse/" -> "en-ca". Returns DEFAULT_LOCALE if the
   * first path segment isn't one of the five supported locale codes —
   * this keeps the function safe to call against any path on the site,
   * including existing adoption pages that were never given a locale
   * prefix (they are out of this task's scope; see Bugs Found Outside
   * Task Scope in Task-F7-Completion.md for why they're untouched).
   *
   * @param {string} pathname  e.g. window.location.pathname
   * @returns {string}
   */
  function getLocaleFromPath(pathname) {
    if (!pathname) return DEFAULT_LOCALE;
    var segments = pathname.split('/').filter(function (s) { return s.length > 0; });
    if (segments.length === 0) return DEFAULT_LOCALE;
    var first = segments[0].toLowerCase();
    return isSupportedLocale(first) ? first : DEFAULT_LOCALE;
  }

  /**
   * Build a locale-prefixed path for a new rehoming-platform page.
   * localizePath('en-ca', '/listings/browse/') -> '/en-ca/listings/browse/'
   * Falls back to DEFAULT_LOCALE if an unsupported code is passed in,
   * same boundary-safety approach as formatCurrency() above.
   *
   * @param {string} localeCode
   * @param {string} pagePath   must start with '/'
   * @returns {string}
   */
  function localizePath(localeCode, pagePath) {
    var code = isSupportedLocale(localeCode) ? String(localeCode).toLowerCase() : DEFAULT_LOCALE;
    var cleanPath = String(pagePath || '/');
    if (cleanPath.charAt(0) !== '/') cleanPath = '/' + cleanPath;
    return '/' + code + cleanPath;
  }

  /**
   * Client-side locale detection, in priority order:
   *   1. a previously-stored explicit choice (localStorage key below)
   *   2. the browser's navigator.language(s), matched against the five
   *      supported codes
   *   3. DEFAULT_LOCALE
   * Wrapped in try/catch since localStorage can throw in some sandboxed/
   * private-browsing contexts — detection must never break the page.
   *
   * @returns {string}
   */
  var STORAGE_KEY = 'pc_locale';

  function detectPreferredLocale() {
    try {
      var stored = global.localStorage ? global.localStorage.getItem(STORAGE_KEY) : null;
      if (stored && isSupportedLocale(stored)) return stored.toLowerCase();
    } catch (err) {
      // localStorage unavailable — fall through to navigator detection.
    }

    var navLangs = [];
    if (global.navigator) {
      if (Array.isArray(global.navigator.languages)) navLangs = global.navigator.languages;
      else if (global.navigator.language) navLangs = [global.navigator.language];
    }

    for (var i = 0; i < navLangs.length; i++) {
      var lower = String(navLangs[i]).toLowerCase();
      if (isSupportedLocale(lower)) return lower;
      // Loose match on language-only (e.g. browser reports "en" or "fr")
      // against the region-bearing codes above, first match wins.
      for (var j = 0; j < SUPPORTED_LOCALES.length; j++) {
        if (SUPPORTED_LOCALES[j].language === lower) return SUPPORTED_LOCALES[j].code;
      }
    }

    return DEFAULT_LOCALE;
  }

  /**
   * Persist an explicit locale choice (e.g. from a future locale switcher
   * UI a page adds) so detectPreferredLocale() honors it on the next
   * visit. Silently no-ops if localStorage is unavailable.
   *
   * @param {string} localeCode
   */
  function setPreferredLocale(localeCode) {
    if (!isSupportedLocale(localeCode)) return;
    try {
      if (global.localStorage) {
        global.localStorage.setItem(STORAGE_KEY, String(localeCode).toLowerCase());
      }
    } catch (err) {
      // Ignore — persistence is a nice-to-have, not required for the
      // current page load to function correctly.
    }
  }

  /* ------------------------------------------------------------------
   * Public API
   * ------------------------------------------------------------------ */
  global.PCLocale = {
    // currency
    SUPPORTED_CURRENCIES: SUPPORTED_CURRENCIES,
    formatCurrency: formatCurrency,
    renderCurrencyChip: renderCurrencyChip,
    // locale routing
    SUPPORTED_LOCALES: SUPPORTED_LOCALES,
    DEFAULT_LOCALE: DEFAULT_LOCALE,
    isSupportedLocale: isSupportedLocale,
    getLocaleConfig: getLocaleConfig,
    getLocaleFromPath: getLocaleFromPath,
    localizePath: localizePath,
    detectPreferredLocale: detectPreferredLocale,
    setPreferredLocale: setPreferredLocale
  };
})(typeof window !== 'undefined' ? window : this);
/* TASK-F7 END ========================================================== */
