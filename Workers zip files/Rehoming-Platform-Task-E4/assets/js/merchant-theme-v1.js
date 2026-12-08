/* TASK-E4 START ----------------------------------------------------------
   merchant-theme-v1.js -- theme controller + toggle button for the merchant dashboard.
   Load with <script src="/assets/js/merchant-theme-v1.js" defer></script>. The blocking inline
   head script (given in Task-E4-Completion.md) handles first paint; this file handles everything after.
   Stored preference: localStorage "theme" = light | dark | system (missing = system).
   ------------------------------------------------------------------------ */
(function () {
  'use strict';
  var KEY = 'theme';                       // localStorage key (generic name, per E4 spec)
  var ORDER = ['light', 'dark', 'system']; // the three-state cycle
  var LABEL = { light: 'Light', dark: 'Dark', system: 'System' };
  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  // Read the stored preference; anything unexpected falls back to 'system'.
  function getPref() {
    try { var v = localStorage.getItem(KEY); return ORDER.indexOf(v) > -1 ? v : 'system'; }
    catch (e) { return 'system'; }
  }
  // Turn a preference into the concrete theme ('light' | 'dark').
  function resolve(pref) {
    if (pref === 'system') return (mq && mq.matches) ? 'dark' : 'light';
    return pref;
  }
  // Apply the resolved theme as a root class and refresh any toggle buttons.
  function apply(pref, animate) {
    var theme = resolve(pref);
    if (animate && !(reduce && reduce.matches)) {   // reduced-motion: swap instantly
      root.classList.add('theme-transition');
      window.setTimeout(function () { root.classList.remove('theme-transition'); }, 350);
    }
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
    syncButtons(pref, theme);
  }
  // Persist and apply a preference.
  function setPref(pref) {
    if (ORDER.indexOf(pref) < 0) return;
    try { localStorage.setItem(KEY, pref); } catch (e) { /* storage blocked: applies this tab only */ }
    apply(pref, true);
  }
  // Light -> Dark -> System -> Light
  function cycle() { setPref(ORDER[(ORDER.indexOf(getPref()) + 1) % ORDER.length]); }

  // Keep every toggle's icon, label, and tooltip in step with the preference.
  function syncButtons(pref, theme) {
    var next = ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length];
    var text = 'Theme: ' + LABEL[pref] + (pref === 'system' ? ' (' + LABEL[theme] + ')' : '') +
               '. Switch to ' + LABEL[next] + '.';
    var btns = document.querySelectorAll('.pc-theme-toggle');
    for (var i = 0; i < btns.length; i++) {
      btns[i].setAttribute('data-pref', pref);
      btns[i].setAttribute('aria-label', text);
      btns[i].setAttribute('title', text);
    }
  }

  // Build the toggle button (inline SVG icons: sun, moon, monitor; no emoji).
  function buildButton() {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pc-theme-toggle dash-icon-util-btn';  // reuses the clone's icon-button look
    var a = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
    b.innerHTML =
      '<svg class="pc-theme-icon-light" ' + a + '><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>' +
      '<svg class="pc-theme-icon-dark" ' + a + '><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>' +
      '<svg class="pc-theme-icon-system" ' + a + '><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';
    b.addEventListener('click', cycle);
    return b;
  }

  // Mount: explicit [data-theme-toggle-mount] first; else the clone's .dash-icon-utils row.
  function mount() {
    if (document.querySelector('.pc-theme-toggle')) return;      // already present
    var host = document.querySelector('[data-theme-toggle-mount]') ||
               document.querySelector('.dash-icon-utils');
    if (!host) { if (window.console) console.warn('[TASK-E4] no mount point for theme toggle'); return; }
    host.insertBefore(buildButton(), host.firstChild);
    syncButtons(getPref(), resolve(getPref()));
  }

  // While on 'system', follow live OS changes.
  if (mq) {
    var onOs = function () { if (getPref() === 'system') apply('system', true); };
    if (mq.addEventListener) mq.addEventListener('change', onOs); else if (mq.addListener) mq.addListener(onOs);
  }
  // Cross-tab sync: another tab changed the preference.
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(getPref(), true); });

  function init() { apply(getPref(), false); mount(); }  // no animation on first apply
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.PCTheme = { get: getPref, set: setPref, cycle: cycle, resolved: function () { return resolve(getPref()); } };
})();
/* TASK-E4 END ------------------------------------------------------------ */
