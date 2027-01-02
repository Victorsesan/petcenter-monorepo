/* Colour & Vision options as site themes: brand colours are swapped, photos are never filtered.
   Loaded by accessibility-widget.js; follows <html data-vision="...">. */
(function () {
  if (window.__pcVisionTheme) return; window.__pcVisionTheme = true;
  // dark, dark2, button, decor, tint, page, text, muted, line
  var T = {
    protanopia:    ['#4a414a', '#776B75', '#80660d', '#D4AF37', '#f7f0d6', '#F0EDE9', '#2b252b', '#655c64', '#d6d0cc'],
    deuteranopia:  ['#6C4332', '#85553f', '#a2552f', '#e09a7a', '#f7e3da', '#F3DFD8', '#321e16', '#6b5046', '#dbbfb4'],
    tritanopia:    ['#16248a', '#2338C4', '#2338C4', '#F2C227', '#fdf3d2', '#f6f7fd', '#121a4d', '#4d5378', '#cfd4f0'],
    protanomaly:   ['#381932', '#57294e', '#85602c', '#D4AF7A', '#f8ead9', '#FFF3E6', '#27101f', '#6b5263', '#e3cfc0'],
    deuteranomaly: ['#191B47', '#2c2f6b', '#2b7166', '#6fc0b3', '#dcefe9', '#fbe9dc', '#15163a', '#4f5173', '#e0c3b1']
  };
  var MAP = { '16,33,75': 'navy', '26,47,92': 'navy2', '237,118,36': 'orange', '215,189,136': 'gold', '184,153,104': 'orange',
    '254,240,230': 'tint', '42,64,128': 'navy2', '26,48,112': 'navy2', '217,105,25': 'orange', '249,247,244': 'bg', '44,36,22': 'text', '61,40,23': 'text', '122,109,95': 'muted', '208,195,186': 'line' };
  var KEYS = ['navy', 'navy2', 'orange', 'gold', 'tint', 'bg', 'text', 'muted', 'line'];
  var done = new WeakSet(), html = document.documentElement;
  function rgb(hex) { var n = parseInt(hex.slice(1), 16); return (n >> 16) + ', ' + (n >> 8 & 255) + ', ' + (n & 255); }
  function swap(value) {
    return value.replace(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/g, function (m, r, g, b, a) {
      var k = MAP[r + ',' + g + ',' + b];
      if (!k) return m;
      var fall = r + ', ' + g + ', ' + b;
      return 'rgba(var(--pcv-' + k + ', ' + fall + '), ' + (a === undefined ? 1 : a) + ')';
    });
  }
  function rewrite(style) {
    for (var i = style.length - 1; i >= 0; i--) {
      var p = style[i], v = style.getPropertyValue(p);
      if (v.indexOf('rgb') < 0 || v.indexOf('--pcv-') >= 0) continue;
      var n = swap(v);
      if (n !== v) style.setProperty(p, n, style.getPropertyPriority(p));
    }
  }
  function walk(rules) {
    Array.prototype.forEach.call(rules, function (r) {
      if (r.cssRules) walk(r.cssRules);
      // the chat and accessibility widgets keep their own colours
      if (!r.style || done.has(r) || /pcw-|pc-a11y|pcA11y/.test(r.selectorText || '')) return;
      done.add(r); rewrite(r.style);
    });
  }
  function recolour() {
    Array.prototype.forEach.call(document.styleSheets, function (s) {
      var node = s.ownerNode;
      if (node && node.id === 'pcVisionVars') return;
      if (node && node.tagName === 'STYLE' && /^\s*\.(pcw-|pc-a11y)/.test(node.textContent)) return;
      try { walk(s.cssRules); } catch (e) { /* another origin */ }
    });
    document.querySelectorAll('[style]').forEach(function (el) {
      if (!el.closest('[class*="pcw-"], .pc-a11y-widget, #pcA11yEdgeTab')) rewrite(el.style);
    });
  }
  function vars(c) {
    var o = {}; KEYS.forEach(function (k, i) { o[k] = c[i]; }); return o;
  }
  function css() {
    var out = '';
    Object.keys(T).forEach(function (name) {
      var c = vars(T[name]), sel = 'html[data-vision="' + name + '"]';
      var pcv = function (keys) { return keys.map(function (k) { return '--pcv-' + k + ':' + rgb(c[k]) + ';'; }).join(''); };
      // accents apply in both modes; page and text colours only in light mode (dark mode keeps its own)
      out += sel + '{' + pcv(['orange', 'gold']) + '--orange:' + c.orange + ';--gold:' + c.gold + ';--gold-dark:' + c.orange + ';}';
      var light = sel + '[data-theme="light"]';
      out += light + '{' + pcv(['navy', 'navy2', 'tint', 'bg', 'text', 'muted', 'line'])
        + '--navy:' + c.navy + ';--navy-ink:' + c.navy + ';--navy-border:' + c.navy + ';--navy-light:' + c.navy2 + ';--orange-light:' + c.tint
        + ';--bg:' + c.bg + ';--background:' + c.bg + ';--paper:' + c.bg + ';--cream:' + c.bg + ';--text:' + c.text + ';--chocolate:' + c.text
        + ';--muted:' + c.muted + ';--warm-gray:' + c.line + ';}';
      out += light + ' body,' + light + ' #pcA11yPageWrap{background-color:' + c.bg + ' !important;color:' + c.text + ';}';
      // widgets: original tokens
      out += sel + ' :is([class^="pcw-"],[class*=" pcw-"],.pc-a11y-widget,#pcA11yEdgeTab){'
        + KEYS.map(function (k) { return '--pcv-' + k + ':initial;'; }).join('')
        + '--navy:#10214b;--navy-ink:#10214b;--navy-light:#1a2f5c;--orange:#ED7624;--gold:#d7bd88;--gold-dark:#b89968;--bg:#f9f7f4;--text:#2c2416;--muted:#7a6d5f;--chocolate:#3d2817;--warm-gray:#d0c3ba;--orange-light:#fef0e6;}';
    });
    return out;
  }
  var style = document.createElement('style'); style.id = 'pcVisionVars'; style.textContent = css();
  document.head.appendChild(style);
  function apply() { if (T[html.getAttribute('data-vision')]) recolour(); }
  new MutationObserver(apply).observe(html, { attributes: true, attributeFilter: ['data-vision', 'data-theme'] });
  window.addEventListener('load', apply);
  setTimeout(apply, 1500); // late stylesheets and rendered content
  apply();
})();
