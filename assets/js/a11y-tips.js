/* Accessibility panel: notification bell with tips. Loaded by accessibility-widget.js. */
(function () {
  if (window.__pcA11yTips) return; window.__pcA11yTips = true;
  var SEEN = 'pc_a11y_tips_seen';
  var TIPS = [
    ['Hide the buttons', 'Swipe or drag a button to the edge', ['Swipe the accessibility or chat button toward the edge it sits on. With a mouse, drag it there.', 'It tucks into a thin side tab. Tap the tab, or swipe it inward, to bring the button back.']],
    ['Move the buttons', 'Top, middle or bottom', ['Drag a button, or its hidden tab, up or down and let go at the height you want. A hidden tab stays hidden while you move it.', 'If the two buttons meet, they swap places. You can also pick a spot under More Settings, Widget Position.']],
    ['Hide both at once', 'One switch for both widgets', ['Open More Settings and turn on Hide widgets. Both buttons move into their side tabs straight away.']],
    ['Transparency', 'Make buttons or panels see-through', ['Under More Settings, Widget Icon Opacity fades the buttons and tabs. Widget Background Opacity fades the panels.']],
    ['Dark Mode', 'A low-light theme', ['Use the Dark Mode switch near the top of this panel. Photos keep their normal colours.']],
    ['Language', 'Read the site your way', ['Open Language and choose from the list.']],
    ['Profiles', 'Ready-made settings', ['Open Profiles and pick the one that fits you. It changes several settings in one tap.']],
    ['Text size and spacing', 'Bigger, airier text', ['Open Visual Adjustments. Use the plus and minus buttons for Font Size, and tap Text Spacing to step through the levels.']],
    ['Contrast and saturation', 'Tune the colours', ['In Visual Adjustments, tap Contrast or Saturation to step through the levels. Saturation starts on High.', 'Invert Colors flips the colours.']],
    ['Colour and vision', 'Colour themes for your sight', ['Open Color & Vision and choose your vision type. The site takes on that colour theme and photos stay as they are. Grayscale turns the whole screen grey.', 'Tap the same option again to switch it off.']],
    ['Reading helpers', 'Fonts, links and images', ['In Visual Adjustments you can turn on Dyslexia Friendly Font, Fast Reading, Highlight Links or Hide Images.']],
    ['Focus and cursor', 'Stay on the line you are reading', ['Open Navigation & Motor. Focus Reading dims everything except a window around your place; set Dim Level and Focus Window Height. Big Cursor makes the pointer easier to see.']],
    ['Start over', 'Back to the default settings', ['Tap Reset All Accessibility Settings at the bottom of this panel.']]
  ];
  var svg = function (d) { return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  var BELL = svg('M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0');
  var CSS = '.pc-a11y-hbtns{display:flex;gap:8px;align-items:center;}'
    + '.pc-a11y-panel button.pc-a11y-hbtn{position:relative;width:44px;height:44px;min-width:44px;min-height:44px;padding:0;border:0;border-radius:50%;background:rgba(255,255,255,.12);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;flex:none;}'
    + '.pc-a11y-panel button.pc-a11y-hbtn:hover{background:rgba(255,255,255,.22);}'
    + '.pc-a11y-hbtn .dot{position:absolute;top:9px;right:9px;width:8px;height:8px;border-radius:50%;background:#ED7624;}'
    + '.pc-a11y-tips{position:absolute;inset:0;z-index:30;display:none;flex-direction:column;background:#10214b;color:#fff;border-radius:inherit;overflow:hidden;font-family:Sora,sans-serif;text-align:start;}'
    + '.pc-a11y-tips.open{display:flex;}'
    + '.pc-a11y-tips__head{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid rgba(255,255,255,.12);font-weight:700;font-size:15px;}'
    + '.pc-a11y-tips__head span{flex:1;}'
    + '.pc-a11y-tips__body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:12px 16px;font-size:13px;line-height:1.6;}'
    + '.pc-a11y-panel .pc-a11y-tips__body p{color:#fff !important;margin:0 0 12px;}'
    + '.pc-a11y-panel button.pc-a11y-tip{display:block;width:100%;text-align:start;margin:0 0 8px;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#fff;cursor:pointer;font:600 13px Sora,sans-serif;}'
    + '.pc-a11y-tip small{display:block;font-weight:400;font-size:11.5px;color:#d7bd88;}';
  function init() {
    var panel = document.getElementById('pcA11yPanel'), close = document.getElementById('pcA11yClose');
    if (!panel || !close) return;
    var style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    function button(label, html, cls) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'pc-a11y-hbtn ' + (cls || '');
      b.setAttribute('aria-label', label); b.title = label; b.innerHTML = html; return b;
    }
    var seen = false; try { seen = localStorage.getItem(SEEN) === '1'; } catch (e) { /* ignore */ }
    var bell = button('Tips and hints', BELL + (seen ? '' : '<span class="dot"></span>'), 'pc-a11y-bell');
    var group = document.createElement('div'); group.className = 'pc-a11y-hbtns';
    close.parentNode.insertBefore(group, close); group.appendChild(bell); group.appendChild(close);
    close.className += ' pc-a11y-hbtn'; close.innerHTML = svg('M18 6 6 18M6 6l12 12');
    var view = document.createElement('div'); view.className = 'pc-a11y-tips'; view.setAttribute('role', 'region'); view.setAttribute('aria-label', 'Tips and hints');
    view.innerHTML = '<div class="pc-a11y-tips__head"><span></span></div><div class="pc-a11y-tips__body"></div>';
    var head = view.firstChild, title = head.firstChild, body = view.lastChild, current = -1;
    var back = button('Back', svg('M19 12H5M12 19l-7-7 7-7'), 'pc-a11y-tips-back');
    var shut = button('Close accessibility panel', svg('M18 6 6 18M6 6l12 12'), 'pc-a11y-tips-close');
    head.insertBefore(back, title); head.appendChild(shut);
    panel.appendChild(view);
    function list(focusIndex) {
      current = -1; title.textContent = 'Tips and hints'; body.innerHTML = '';
      TIPS.forEach(function (t, i) {
        var item = document.createElement('button'); item.type = 'button'; item.className = 'pc-a11y-tip';
        item.textContent = t[0];
        var sub = document.createElement('small'); sub.textContent = t[1]; item.appendChild(sub);
        item.addEventListener('click', function (e) { e.stopPropagation(); detail(i); });
        body.appendChild(item);
      });
      if (focusIndex >= 0) body.children[focusIndex].focus(); else body.scrollTop = 0;
    }
    function detail(i) {
      current = i; title.textContent = TIPS[i][0]; body.innerHTML = '';
      TIPS[i][2].forEach(function (text) { var p = document.createElement('p'); p.textContent = text; body.appendChild(p); });
      body.scrollTop = 0; back.focus();
    }
    function hide() { view.classList.remove('open'); }
    bell.addEventListener('click', function (e) {
      e.stopPropagation(); list(-1); view.classList.add('open'); back.focus();
      var dot = bell.querySelector('.dot'); if (dot) dot.remove();
      try { localStorage.setItem(SEEN, '1'); } catch (err) { /* ignore */ }
    });
    view.addEventListener('click', function (e) { e.stopPropagation(); });
    back.addEventListener('click', function () { if (current >= 0) list(current); else { hide(); bell.focus(); } });
    shut.addEventListener('click', function () { hide(); close.click(); });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || !view.classList.contains('open')) return;
      e.preventDefault(); e.stopImmediatePropagation(); back.click();
    }, true);
    new MutationObserver(function () { if (!panel.classList.contains('open')) hide(); }).observe(panel, { attributes: true, attributeFilter: ['class'] });
  }
  init();
})();
