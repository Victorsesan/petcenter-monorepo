/* WEBSITE-ISSUES TASK-23A/23C (Claude, worker 23)
 * 1. window.PCForms: sends a public form through the Contact Us handler. Success is
 *    reported only after the server confirms; on failure the typed text is kept.
 * 2. Any <select data-pc-select> is shown as the Design System Section 24
 *    "Message Bubble" dropdown. The native select stays in the form and holds the
 *    value, so required checks, FormData, change events and reset() keep working.
 */
(function () {
  'use strict';

  var ENDPOINT = '/contact-us/contact-handler.php';
  var GENERIC_ERROR = 'We could not send your message. What you typed is still here, so please try again.';

  var css = ''
    + '.pcs{position:relative;}'
    + '.pcs select.pcs-native{position:absolute;opacity:0;pointer-events:none;width:1px;height:1px;left:0;bottom:0;padding:0;border:0;min-height:0;}'
    + '.pcs-trigger{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:44px;padding:11px 14px;background:#fff;border:1.5px solid rgba(16,33,75,0.12);border-radius:9px;cursor:pointer;font-family:Sora,sans-serif;font-size:14px;color:#10214b;text-align:start;transition:all .2s cubic-bezier(.4,0,.2,1);}'
    + '.pcs-trigger.is-placeholder .pcs-label{color:#776B75;}'
    + '.pcs-trigger:hover,.pcs-trigger:focus-visible,.pcs-trigger.active{border-color:#d7bd88;box-shadow:0 0 0 3px rgba(215,189,136,0.15);outline:none;}'
    + '.pcs-trigger svg{flex-shrink:0;transition:transform .2s cubic-bezier(.4,0,.2,1);color:#776B75;}'
    + '.pcs-trigger.active svg{transform:rotate(180deg);}'
    + '.pcs-trigger[aria-invalid="true"],.has-error .pcs-trigger{border-color:#ef4444;}'
    + '.pcs-panel{position:fixed;box-sizing:border-box;background:#fff;border:1.5px solid rgba(16,33,75,0.10);border-radius:14px 0 14px 14px;box-shadow:0 12px 32px rgba(16,33,75,0.18),0 2px 8px rgba(16,33,75,0.08);overflow:hidden;z-index:2000;opacity:0;visibility:hidden;transform:translateY(-8px) scale(.98);transform-origin:top left;transition:opacity .2s ease,transform .2s cubic-bezier(.4,0,.2,1),visibility .2s;pointer-events:none;}'
    + '[dir="rtl"] .pcs-panel{border-radius:0 14px 14px 14px;transform-origin:top right;}'
    + '.pcs-panel.open{opacity:1;visibility:visible;transform:none;pointer-events:auto;}'
    /* Five rows at most, then the list scrolls (Section 24 governing rule). */
    + '.pcs-scroll{max-height:225px;overflow-y:auto;margin:0;padding:0;list-style:none;}'
    + '.pcs-row{box-sizing:border-box;height:45px;display:flex;align-items:center;padding:0 16px;border-inline-start:3px solid transparent;border-bottom:1px solid rgba(16,33,75,0.06);cursor:pointer;font-family:Sora,sans-serif;font-size:14px;color:#10214b;}'
    + '.pcs-row:last-child{border-bottom:0;}'
    + '.pcs-row:hover,.pcs-row.is-focus{background:rgba(16,33,75,0.05);}'
    + '.pcs-row[aria-selected="true"]{background:rgba(215,189,136,0.12);border-inline-start-color:#d7bd88;font-weight:600;}'
    + '.pc-form-error{display:none;margin-top:20px;padding:14px 18px;border-radius:9px;background:#fdecec;color:#a11b1b;font-family:Sora,sans-serif;font-size:13.5px;font-weight:600;}'
    + '.pc-form-error.show{display:block;}';

  var style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  var openOne = null;
  var uid = 0;

  function enhance(select) {
    if (select.getAttribute('data-pc-enhanced')) return;
    select.setAttribute('data-pc-enhanced', '1');
    var id = 'pcs' + (++uid);
    var labelEl = (select.id && document.querySelector('label[for="' + select.id + '"]'))
      || (select.parentNode && select.parentNode.querySelector('label'));

    var wrap = document.createElement('div');
    wrap.className = 'pcs';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.classList.add('pcs-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    var trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'pcs-trigger';
    trigger.id = id + '-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', id + '-list');
    trigger.innerHTML = '<span class="pcs-label"></span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>';
    wrap.appendChild(trigger);

    var panel = document.createElement('div');
    panel.className = 'pcs-panel';
    var list = document.createElement('ul');
    list.className = 'pcs-scroll';
    list.id = id + '-list';
    list.setAttribute('role', 'listbox');
    panel.appendChild(list);
    document.body.appendChild(panel); // on body so no parent can clip it

    if (labelEl) {
      if (!labelEl.id) labelEl.id = id + '-name';
      trigger.setAttribute('aria-labelledby', labelEl.id);
      list.setAttribute('aria-labelledby', labelEl.id);
      labelEl.addEventListener('click', function (e) { e.preventDefault(); trigger.focus(); });
    }

    var rows = [];
    Array.prototype.forEach.call(select.options, function (opt, i) {
      if (opt.value === '') return; // the placeholder is not a choice
      var li = document.createElement('li');
      li.className = 'pcs-row';
      li.id = id + '-opt' + i;
      li.setAttribute('role', 'option');
      li.textContent = opt.textContent;
      li.addEventListener('mousedown', function (e) { e.preventDefault(); });
      li.addEventListener('click', function () { choose(i); close(); trigger.focus(); });
      list.appendChild(li);
      rows.push({ li: li, index: i });
    });

    var focus = -1;
    var seen = false;
    var typed = '';
    var typedTimer = null;

    function sync() {
      var opt = select.options[select.selectedIndex];
      trigger.querySelector('.pcs-label').textContent = opt ? opt.textContent : '';
      trigger.classList.toggle('is-placeholder', !opt || opt.value === '');
      rows.forEach(function (r) { r.li.setAttribute('aria-selected', String(r.index === select.selectedIndex)); });
      if (select.value) trigger.removeAttribute('aria-invalid');
    }
    function choose(i) {
      if (select.selectedIndex === i) return;
      select.selectedIndex = i;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function setFocus(n) {
      focus = Math.max(0, Math.min(rows.length - 1, n));
      rows.forEach(function (r, k) { r.li.classList.toggle('is-focus', k === focus); });
      trigger.setAttribute('aria-activedescendant', rows[focus].li.id);
      var li = rows[focus].li;
      if (li.offsetTop < list.scrollTop) list.scrollTop = li.offsetTop;
      else if (li.offsetTop + li.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = li.offsetTop + li.offsetHeight - list.clientHeight;
      }
    }
    function position() {
      var r = trigger.getBoundingClientRect();
      // Close once the trigger is scrolled out of view, but not while a smooth
      // scroll is still bringing a newly focused trigger into view.
      var off = r.bottom < 0 || r.top > window.innerHeight;
      if (off && seen) { close(); return; }
      if (!off) seen = true;
      var w = Math.min(r.width, window.innerWidth - 16);
      panel.style.width = w + 'px';
      panel.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
      var h = panel.offsetHeight;
      var below = window.innerHeight - r.bottom;
      panel.style.top = (below < h + 16 && r.top > h + 16 ? r.top - h - 6 : r.bottom + 6) + 'px';
    }
    function open() {
      if (openOne && openOne !== api) openOne.close();
      openOne = api;
      seen = false;
      panel.classList.add('open');
      trigger.classList.add('active');
      trigger.setAttribute('aria-expanded', 'true');
      position();
      var current = 0;
      rows.forEach(function (r, k) { if (r.index === select.selectedIndex) current = k; });
      setFocus(current);
    }
    function close() {
      panel.classList.remove('open');
      trigger.classList.remove('active');
      trigger.setAttribute('aria-expanded', 'false');
      trigger.removeAttribute('aria-activedescendant');
      if (openOne === api) openOne = null;
    }
    var api = { close: close, position: position, wrap: wrap, panel: panel };

    trigger.addEventListener('click', function () { if (openOne === api) close(); else open(); });
    trigger.addEventListener('blur', close);
    trigger.addEventListener('keydown', function (e) {
      var isOpen = openOne === api;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) open(); else setFocus(focus + (e.key === 'ArrowDown' ? 1 : -1));
      } else if (isOpen && (e.key === 'Home' || e.key === 'End')) {
        e.preventDefault();
        setFocus(e.key === 'Home' ? 0 : rows.length - 1);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (!isOpen) open(); else { choose(rows[focus].index); close(); }
      } else if (isOpen && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.key.length === 1) {
        typed += e.key.toLowerCase();
        clearTimeout(typedTimer);
        typedTimer = setTimeout(function () { typed = ''; }, 600);
        for (var k = 0; k < rows.length; k++) {
          if (rows[k].li.textContent.toLowerCase().indexOf(typed) === 0) {
            if (isOpen) setFocus(k); else choose(rows[k].index);
            break;
          }
        }
      }
    });

    select.addEventListener('change', sync);
    select.addEventListener('invalid', function () {
      trigger.setAttribute('aria-invalid', 'true');
      var first = select.form && select.form.querySelector('input:invalid,select:invalid,textarea:invalid');
      if (first === select) trigger.focus();
    });
    if (select.form) select.form.addEventListener('reset', function () {
      setTimeout(function () { sync(); trigger.removeAttribute('aria-invalid'); }, 0);
    });
    sync();
  }

  document.addEventListener('click', function (e) {
    if (openOne && !openOne.wrap.contains(e.target) && !openOne.panel.contains(e.target)) openOne.close();
  });
  window.addEventListener('scroll', function () { if (openOne) openOne.position(); }, { passive: true, capture: true });
  window.addEventListener('resize', function () { if (openOne) openOne.position(); });

  /* Resolves with the server's reply only when it confirms the message was sent. */
  function send(fields) {
    var body = new FormData();
    Object.keys(fields).forEach(function (k) { body.append(k, fields[k]); });
    return fetch(ENDPOINT, { method: 'POST', body: body }).then(function (res) {
      return res.json().then(function (data) {
        if (res.ok && data && data.success === true) return data;
        // Only validation messages (400) are written for visitors.
        throw new Error(res.status === 400 && data && data.message ? data.message : GENERIC_ERROR);
      }, function () { throw new Error(GENERIC_ERROR); });
    }, function () { throw new Error(GENERIC_ERROR); });
  }

  /* options: form, button, success, sentText, collect() -> handler fields */
  function wire(options) {
    var form = options.form, button = options.button, success = options.success;
    var error = document.createElement('div');
    error.className = 'pc-form-error';
    error.setAttribute('role', 'alert');
    success.parentNode.insertBefore(error, success.nextSibling);
    success.setAttribute('role', 'status');
    var busy = false;

    // A field holding only spaces counts as empty.
    form.addEventListener('input', function (e) { if (e.target.setCustomValidity) e.target.setCustomValidity(''); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (busy) return;
      Array.prototype.forEach.call(form.elements, function (el) {
        if (el.required && el.value && !el.value.trim()) el.setCustomValidity('Please fill out this field.');
      });
      if (!form.checkValidity()) { form.reportValidity(); return; }
      busy = true;
      var label = button.textContent;
      button.disabled = true;
      button.textContent = 'Sending...';
      success.classList.remove('show');
      error.classList.remove('show');
      var fields = options.collect();
      var sentValues = snapshot(form);
      send(fields).then(function (data) {
        success.querySelector('span').textContent = options.sentText
          + (data.submission_id ? ' Your reference is ' + data.submission_id + '.' : '');
        success.classList.add('show');
        // Do not wipe anything the visitor typed while the message was on its way.
        if (snapshot(form) === sentValues) form.reset();
      }).catch(function (err) {
        error.textContent = err.message;
        error.classList.add('show');
      }).then(function () {
        busy = false;
        button.disabled = false;
        button.textContent = label;
      });
    });
  }

  function snapshot(form) {
    return Array.prototype.map.call(form.elements, function (el) {
      return (el.type === 'checkbox' || el.type === 'radio') ? String(el.checked) : el.value;
    }).join('\u0001');
  }

  function init() { Array.prototype.forEach.call(document.querySelectorAll('select[data-pc-select]'), enhance); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.PCForms = { send: send, wire: wire, enhance: enhance };
})();
