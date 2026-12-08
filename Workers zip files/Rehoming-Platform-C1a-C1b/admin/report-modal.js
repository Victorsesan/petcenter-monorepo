/* =============================================================================
   TASK-C1a — report-modal-v1.js  (deploy as /admin/report-modal.js)
   -----------------------------------------------------------------------------
   Shared Report modal for pet-detail.html and Task B6's merchant profile page
   (`<!-- MERCHANT-PROFILE: actions -->` section). One file, loaded by a single
   <script src="/admin/report-modal.js"></script> tag — same delivery pattern as
   /admin/chat-widget.js (Rule 7).

   PUBLIC API
     PCReport.open(opts)              open the modal programmatically
     PCReport.attach(buttonEl, getOpts)  wire a button; getOpts() is called at click time
   opts = {
     targetType : 'listing' | 'merchant',   // Report record contract: target_type
     targetId   : string,                   // listing ID or merchant ID
     merchantId : string,                   // owning merchant (used for test-account check)
     targetLabel: string,                   // display name, e.g. "Kira" or the merchant name
     isTestAccount: boolean                 // merchant.is_test_account (client hint only;
                                            // the server re-checks — see report-submit.php)
   }

   EXTERNAL CONTRACTS THIS FILE BUILDS AGAINST (stubs allowed, never re-implemented)
     - showAuthPrompt(contextMessage)  Task A4's shared component. NOT built here.
       If it is not defined yet we log a warning and do nothing else.
     - window.PC_ACCOUNT  { id, country, region }  the signed-in account as exposed
       by whoever owns the account system (out of scope). `id` falsy = logged out.
       `country` is the reporter's STATED country: 'US' | 'CA' | 'GB' | 'AU'.
       `region` is the AU state / CA province code when known.
     - Report record contract (SHARED CONTRACTS, owned by C1b) — field names exact.
   NO EMOJI anywhere: icons are inline SVG only (Rule 2).
   ============================================================================= */
(function () {
  'use strict';

  /* ---------------------------------------------------------------------------
     CONFIG — endpoint is overridable so test harnesses can point elsewhere.
     --------------------------------------------------------------------------- */
  var CONFIG = { submitUrl: '/admin/report-submit.php' };

  /* Category list for the platform-issue form (exact labels from the task doc). */
  var CATEGORIES = [
    { value: 'fake_or_misleading_listing', label: 'Fake or misleading listing' },
    { value: 'suspected_scam',             label: 'Suspected scam' },
    { value: 'inappropriate_behavior',     label: 'Inappropriate behavior' },
    { value: 'other',                      label: 'Other' }
  ];

  var MIN_DESC = 20;      // task doc: description minimum 20 characters
  var MAX_DESC = 2000;    // our own upper bound (server enforces the same)

  /* ---------------------------------------------------------------------------
     HOTLINE DATA — the country-specific part. Every entry was checked against
     the organisation's own published page (see completion file for sources).
     Shape: { org, phone (display), tel (dial string) | null, note, hours }
     --------------------------------------------------------------------------- */
  var COUNTRIES = [
    { value: 'US', label: 'United States' },
    { value: 'CA', label: 'Canada' },
    { value: 'GB', label: 'United Kingdom' },
    { value: 'AU', label: 'Australia' }
  ];

  /* Australia: RSPCA by state/territory (NT has no RSPCA inspectorate — NT Government). */
  var AU_STATES = {
    ACT: { stateName: 'Australian Capital Territory', org: 'RSPCA ACT',                 phone: '02 6287 8116',      tel: '0262878116' },
    NSW: { stateName: 'New South Wales',              org: 'RSPCA New South Wales',      phone: '1300 278 358',      tel: '1300278358', note: 'Also known as 1300 CRUELTY.' },
    NT:  { stateName: 'Northern Territory',           org: 'Northern Territory Government', phone: '1300 720 386',   tel: '1300720386' },
    QLD: { stateName: 'Queensland',                   org: 'RSPCA Queensland',           phone: '1300 264 625',      tel: '1300264625' },
    SA:  { stateName: 'South Australia',              org: 'RSPCA South Australia',      phone: '1300 477 722',      tel: '1300477722' },
    TAS: { stateName: 'Tasmania',                     org: 'RSPCA Tasmania',             phone: '1300 139 947',      tel: '1300139947' },
    VIC: { stateName: 'Victoria',                     org: 'RSPCA Victoria',             phone: '03 9224 2222',      tel: '0392242222' },
    WA:  { stateName: 'Western Australia',            org: 'RSPCA Western Australia',    phone: '1300 278 358',      tel: '1300278358', note: 'Also known as 1300 CRUELTY.' }
  };

  /* Canada: only provinces whose current reporting line we verified. Every other
     province falls through to the generic "local SPCA / Humane Society" entry. */
  var CA_PROVINCES = {
    BC: { stateName: 'British Columbia', org: 'BC SPCA Animal Helpline',                  phone: '1-855-622-7722', tel: '18556227722', hours: 'Daily 8:00 a.m. to 6:00 p.m., closed statutory holidays' },
    ON: { stateName: 'Ontario',          org: 'Ontario Provincial Animal Welfare Services (PAWS)', phone: '1-833-926-4625', tel: '18339264625', hours: '' },
    AB: { stateName: 'Alberta',          org: 'Alberta SPCA Animal Distress Line',        phone: '1-800-455-9003', tel: '18004559003', hours: '',
          note: 'In Edmonton, call 311 or 780-442-5311. In Calgary, call the Calgary Humane Society at 403-205-4455.' }
  };

  /* Options for the second dropdown shown only when a country needs a region. */
  function regionOptions(country) {
    var src = country === 'AU' ? AU_STATES : (country === 'CA' ? CA_PROVINCES : null);
    if (!src) return null;
    var list = Object.keys(src).map(function (k) { return { value: k, label: src[k].stateName }; });
    if (country === 'CA') list.push({ value: 'OTHER', label: 'Another province or territory' });
    return list;
  }

  /* Resolve the hotline card content for a country (+ region). Returns an object the
     renderer turns into DOM. This is the ONLY place country logic lives, so the
     UK-vs-US difference can be verified in one spot. */
  function resolveHotline(country, region) {
    if (country === 'GB') {
      return { heading: 'United Kingdom', org: 'RSPCA National Cruelty Line', phone: '0300 1234 999', tel: '03001234999',
               hours: 'Every day, 8:00 a.m. to 6:00 p.m.',
               extra: 'The RSPCA covers England and Wales. In Scotland, contact the Scottish SPCA instead, on 03000 999 999 (daily, 9:00 a.m. to 5:00 p.m.).' };
    }
    if (country === 'AU') {
      var st = AU_STATES[region];
      if (!st) return null; // region still needed
      var auExtra = 'If an animal is in immediate danger, call 000.' + (st.note ? ' ' + st.note : '');
      return { heading: 'Australia — ' + st.stateName, org: st.org, phone: st.phone, tel: st.tel, hours: '',
               extra: auExtra };
    }
    if (country === 'CA') {
      var pv = CA_PROVINCES[region];
      if (region && pv) {
        var caExtra = 'If an animal\u2019s life is in immediate danger, call 911.' + (pv.note ? ' ' + pv.note : '');
        return { heading: 'Canada — ' + pv.stateName, org: pv.org, phone: pv.phone, tel: pv.tel, hours: pv.hours,
                 extra: caExtra };
      }
      if (!region) return null; // region still needed
      return { heading: 'Canada', org: 'Your local SPCA or Humane Society', phone: null, tel: null, hours: '',
               extra: 'Search for the SPCA or Humane Society that serves your area, or use animalprotection.ca to find who handles cruelty reports in your province. If an animal\u2019s life is in immediate danger, call 911.' };
    }
    if (country === 'US') {
      return { heading: 'United States', org: 'Your local Animal Care Services or animal control', phone: null, tel: null, hours: '',
               extra: 'Call your city or county Animal Care Services (animal control). If an animal is in immediate danger, call 911.' };
    }
    return null;
  }

  /* ---------------------------------------------------------------------------
     STYLES — injected once. Colors/type from the Navy/Gold/Orange palette.
     Prefixed `pcr-` so nothing on the host page can collide.

     Modal shell follows DESIGN SYSTEM SECTION 5 exactly (confirmed against the
     doc, not the earlier admin-dashboard.html-cloned approximation this file
     shipped with):
       - overlay rgba(0,0,0,0.65), solid, no backdrop-filter, no open/close
         animation (instant show/hide)
       - .pcr-box: #fff, 12px radius, max-width 600px, max-height 85vh/85dvh,
         overflow:hidden, flex column — 88vh/88dvh at <=600px, tighter padding
         at <=400px, exactly per the Section 5 media queries
       - Choose / Platform / Welfare steps use Section 5's "use B/C" two-zone
         layout: a sticky, never-scrolling .pcr-top header (title + text
         "Close" button) and a separately-scrolling .pcr-scroll body — so the
         Close button is always reachable even when the welfare hotline card
         or a long description pushes content past the viewport.
       - The Done step uses Section 5's "use A" success-modal variant instead
         (centered icon/heading, its own overflow-y:auto — never inherits
         .pcr-box's overflow:hidden, which the doc calls out as a real
         regression risk).
     --------------------------------------------------------------------------- */
  var CSS = [
    '.pcr-overlay{position:fixed;inset:0;background:rgba(0,0,0,0.65);display:flex;align-items:center;justify-content:center;z-index:9999;padding:16px;font-family:Sora,"DM Sans",system-ui,sans-serif;}',
    '.pcr-box{background:#fff;border-radius:12px;padding:0;max-width:600px;width:100%;max-height:85vh;max-height:85dvh;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,0.3);display:flex;flex-direction:column;color:#2c2416;}',
    '@media (max-width:600px){.pcr-overlay{padding:12px;}.pcr-box{max-height:88vh;max-height:88dvh;max-width:100%;}}',
    '@media (max-width:400px){.pcr-overlay{padding:8px;}}',
    /* Sticky header (uses B/C — Choose, Platform, Welfare steps) */
    '.pcr-top{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(16,33,75,0.10);flex-shrink:0;background:#fff;}',
    '.pcr-top__title{font-family:"Cormorant Garamond",serif;font-size:1.2rem;color:#ED7624;margin:0;line-height:1.25;}',
    '.pcr-close{padding:6px 12px;min-height:36px;background:#f0ede8;border:1px solid rgba(16,33,75,0.10);border-radius:6px;cursor:pointer;font-size:13px;font-family:Sora,"DM Sans",sans-serif;font-weight:500;color:#2c2416;transition:all .2s;flex-shrink:0;}',
    '.pcr-close:hover{background:rgba(16,33,75,0.10);color:#10214b;}',
    '.pcr-scroll{flex:1;overflow-y:auto;padding:20px 20px 24px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;}',
    '.pcr-sub{color:#7a6d5f;font-size:14px;margin:0 0 20px;line-height:1.5;}',
    '.pcr-choice{display:flex;align-items:flex-start;gap:14px;width:100%;text-align:left;padding:16px;margin-bottom:12px;background:#fff;border:1.5px solid rgba(16,33,75,0.12);border-radius:12px;cursor:pointer;min-height:44px;font:inherit;color:#10214b;transition:all .2s cubic-bezier(.4,0,.2,1);}',
    '.pcr-choice:hover,.pcr-choice:focus-visible{border-color:#d7bd88;box-shadow:0 0 0 3px rgba(215,189,136,0.15);outline:none;}',
    '.pcr-choice__icon{flex:0 0 auto;width:36px;height:36px;border-radius:10px;background:rgba(215,189,136,0.18);color:#10214b;display:flex;align-items:center;justify-content:center;}',
    '.pcr-choice__text{font-size:14.5px;font-weight:600;line-height:1.4;}',
    '.pcr-label{display:block;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#10214b;margin:0 0 6px;}',
    '.pcr-field{margin-bottom:16px;}',
    '.pcr-textarea{width:100%;min-height:110px;resize:vertical;box-sizing:border-box;padding:11px 14px;border:1.5px solid rgba(16,33,75,0.12);border-radius:9px;font:inherit;font-size:14px;color:#2c2416;background:#fff;}',
    '.pcr-textarea:focus{outline:none;border-color:#d7bd88;box-shadow:0 0 0 3px rgba(215,189,136,0.15);}',
    '.pcr-count{font-size:12px;color:#8b7d6b;margin-top:4px;}',
    '.pcr-count.pcr-bad{color:#c0392b;}',
    '.pcr-err{color:#c0392b;font-size:13px;margin:0 0 12px;min-height:0;}',
    '.pcr-row{display:flex;gap:10px;flex-wrap:wrap;}',
    '.pcr-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 22px;border-radius:10px;font:inherit;font-size:14px;font-weight:600;cursor:pointer;border:1.5px solid transparent;transition:all .2s cubic-bezier(.4,0,.2,1);}',
    '.pcr-btn--primary{background:#10214b;color:#fff;flex:1;}',
    '.pcr-btn--primary:hover{background:#1a3070;}',
    '.pcr-btn--primary:disabled{opacity:.55;cursor:not-allowed;}',
    '.pcr-btn--ghost{background:transparent;color:#10214b;border-color:rgba(16,33,75,0.18);}',
    '.pcr-btn--ghost:hover{background:rgba(16,33,75,0.05);}',
    /* Hotline card */
    '.pcr-hot{background:#f9f7f2;border:1.5px solid rgba(215,189,136,0.55);border-radius:12px;padding:18px;margin-bottom:14px;}',
    '.pcr-hot__head{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#8b7d6b;margin:0 0 6px;}',
    '.pcr-hot__org{font-family:"Cormorant Garamond",serif;font-size:21px;color:#10214b;margin:0 0 8px;line-height:1.25;}',
    '.pcr-hot__phone{display:inline-flex;align-items:center;gap:8px;font-size:22px;font-weight:700;color:#ED7624;text-decoration:none;min-height:44px;}',
    '.pcr-hot__phone:hover{text-decoration:underline;}',
    '.pcr-hot__meta{font-size:13px;color:#7a6d5f;line-height:1.5;margin:4px 0 0;}',
    '.pcr-note{font-size:14px;color:#10214b;line-height:1.55;margin:0 0 18px;}',
    /* Success modal (use A) — its own overflow-y:auto; never inherits .pcr-box's overflow:hidden. */
    '.pcr-success{text-align:center;padding:24px;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;}',
    '.pcr-ok{width:64px;height:64px;background:rgba(13,124,74,0.12);border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto 20px;color:#0d7c4a;}',
    '.pcr-center{text-align:center;}',
    /* Section 24 locked dropdown shell (trigger + "message bubble" panel) */
    '.pcr-dd{position:relative;}',
    '.pcr-dd__trigger{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;padding:11px 14px;min-height:44px;background:#fff;border:1.5px solid rgba(16,33,75,0.12);border-radius:9px;cursor:pointer;user-select:none;font:inherit;font-size:14px;color:#2c2416;text-align:left;transition:all .2s cubic-bezier(.4,0,.2,1);}',
    '.pcr-dd__trigger:hover,.pcr-dd__trigger.active{border-color:#d7bd88;box-shadow:0 0 0 3px rgba(215,189,136,0.15);}',
    '.pcr-dd__trigger.placeholder .pcr-dd__val{color:#a89c8a;}',
    '.pcr-dd__chev{flex:0 0 auto;transition:transform .2s cubic-bezier(.4,0,.2,1);}',
    '.pcr-dd__trigger.active .pcr-dd__chev{transform:rotate(180deg);}',
    /* panel is portaled to <body> and positioned with fixed coords (Section 24 bug-avoidance) */
    '.pcr-dd__panel{position:fixed;margin-top:6px;background:#fff;border:1.5px solid rgba(16,33,75,0.10);border-radius:14px 0 14px 14px;box-shadow:0 12px 32px rgba(16,33,75,0.18),0 2px 8px rgba(16,33,75,0.08);overflow:hidden;z-index:10001;opacity:0;visibility:hidden;transform:translateY(-8px) scale(0.98);transform-origin:top left;transition:opacity .2s ease,transform .2s cubic-bezier(.4,0,.2,1),visibility .2s;pointer-events:none;font-family:Sora,"DM Sans",system-ui,sans-serif;}',
    '.pcr-dd__panel.open{opacity:1;visibility:visible;transform:translateY(0) scale(1);pointer-events:auto;}',
    '.pcr-dd__panel.flip{transform-origin:bottom left;}',
    '.pcr-dd__scroll{max-height:225px;overflow-y:auto;padding:6px 0;}',
    '.pcr-dd__row{display:flex;align-items:center;gap:10px;padding:11px 16px;min-height:44px;box-sizing:border-box;border-left:3px solid transparent;border-bottom:1px solid rgba(16,33,75,0.06);cursor:pointer;font-size:14px;color:#2c2416;transition:background .15s ease,border-color .15s ease;}',
    '.pcr-dd__row:last-child{border-bottom:none;}',
    '.pcr-dd__row:hover,.pcr-dd__row.kb{background:rgba(16,33,75,0.05);}',
    '.pcr-dd__row.selected{background:rgba(215,189,136,0.12);border-left-color:#d7bd88;font-weight:600;}',
    /* Report launcher button used on host pages */
    '.pcr-launch{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 14px;background:transparent;border:1.5px solid rgba(16,33,75,0.14);border-radius:10px;color:#7a6d5f;font:inherit;font-size:13px;font-weight:600;cursor:pointer;transition:all .2s cubic-bezier(.4,0,.2,1);}',
    '.pcr-launch:hover{color:#c0392b;border-color:rgba(192,57,43,0.4);background:rgba(192,57,43,0.04);}'
  ].join('\n');

  function injectStyles() {
    if (document.getElementById('pcr-styles')) return;   // idempotent
    var s = document.createElement('style');
    s.id = 'pcr-styles';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  /* ---------------------------------------------------------------------------
     SMALL DOM HELPERS
     --------------------------------------------------------------------------- */
  /* el(tag, attrs, children) — builds nodes with textContent only (no innerHTML,
     so nothing user-supplied can ever inject markup). */
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'class') n.className = attrs[k];
      else if (k === 'text') n.textContent = attrs[k];
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }

  /* Inline SVG icons (Rule 2: icons only, never emoji). Parsed from trusted constants. */
  var ICONS = {
    flag:  '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>',
    shield:'<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    paw:   '<circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/>',
    x:     '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
    check: '<polyline points="20 6 9 17 4 12"/>',
    chev:  '<polyline points="6 9 12 15 18 9"/>'
  };
  function icon(name, size) {
    var s = size || 20;
    var span = document.createElement('span');
    span.style.display = 'inline-flex';
    span.innerHTML = '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
    return span;
  }

  /* ---------------------------------------------------------------------------
     DROPDOWN — the design system's Section 24 locked shell ("message bubble"
     panel: 14px radius with sharp top-right notch, layered shadow, fade+scale+
     slide over 0.2s, gold left accent on selected row, 5-row / 225px cap).
     Required behaviours implemented: portal to <body> + position:fixed, flip
     upward when no room below, clamp to viewport horizontally, reposition on
     scroll/resize, close on outside click / Escape / trigger leaving view, only
     one panel open at a time, aria-expanded on the trigger, arrow-key + Enter/
     Space keyboard support, 44px rows.
     Returns { el, getValue, setValue }.
     --------------------------------------------------------------------------- */
  var openDropdown = null;   // the single currently-open dropdown (closes the others)

  function createDropdown(opts) {
    var value = opts.value || '';
    var kbIndex = -1;

    var trigger = el('button', { type: 'button', class: 'pcr-dd__trigger placeholder', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': opts.ariaLabel || opts.placeholder });
    var valSpan = el('span', { class: 'pcr-dd__val', text: opts.placeholder });
    var chev = icon('chev', 16); chev.className = 'pcr-dd__chev';
    trigger.appendChild(valSpan); trigger.appendChild(chev);

    var panel = el('div', { class: 'pcr-dd__panel', role: 'listbox' });
    var scroll = el('div', { class: 'pcr-dd__scroll' });
    panel.appendChild(scroll);
    var rows = opts.options.map(function (o) {
      var row = el('div', { class: 'pcr-dd__row', role: 'option', 'data-value': o.value, text: o.label });
      row.addEventListener('click', function (e) { e.stopPropagation(); choose(o.value); close(); trigger.focus(); });
      scroll.appendChild(row);
      return row;
    });

    var wrap = el('div', { class: 'pcr-dd' }, [trigger]);

    /* Apply a value: update trigger text, selected row, notify caller. */
    function choose(v, silent) {
      value = v;
      var match = opts.options.filter(function (o) { return o.value === v; })[0];
      valSpan.textContent = match ? match.label : opts.placeholder;
      trigger.classList.toggle('placeholder', !match);
      rows.forEach(function (r) { r.classList.toggle('selected', r.getAttribute('data-value') === v); });
      if (!silent && opts.onChange) opts.onChange(v);
    }

    /* Position the fixed panel under the trigger, flipping/clamping as needed. */
    function position() {
      var r = trigger.getBoundingClientRect();
      // Close if the trigger has scrolled completely out of view (Section 24).
      if (r.bottom < 0 || r.top > window.innerHeight) { close(); return; }
      var ph = Math.min(225, rows.length * 44) + 12;         // 5-row cap + padding
      var width = Math.max(r.width, 200);
      var left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);   // clamp horizontally
      var below = window.innerHeight - r.bottom;
      var flip = below < ph + 14 && r.top > below;           // flip upward when short on room
      panel.classList.toggle('flip', flip);
      panel.style.left = left + 'px';
      panel.style.width = width + 'px';
      panel.style.top = flip ? Math.max(8, r.top - ph - 6) + 'px' : (r.bottom) + 'px';
    }

    function open() {
      if (openDropdown && openDropdown !== api) openDropdown.close();   // one open at a time
      document.body.appendChild(panel);                                  // portal
      position();
      requestAnimationFrame(function () { panel.classList.add('open'); });
      trigger.classList.add('active');
      trigger.setAttribute('aria-expanded', 'true');
      openDropdown = api;
      kbIndex = rows.map(function (r) { return r.getAttribute('data-value'); }).indexOf(value);
      window.addEventListener('scroll', position, true);
      window.addEventListener('resize', position);
    }
    function close() {
      panel.classList.remove('open');
      trigger.classList.remove('active');
      trigger.setAttribute('aria-expanded', 'false');
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
      rows.forEach(function (r) { r.classList.remove('kb'); });
      if (openDropdown === api) openDropdown = null;
      setTimeout(function () { if (!panel.classList.contains('open') && panel.parentNode) panel.parentNode.removeChild(panel); }, 220);
    }
    function moveKb(delta) {
      kbIndex = (kbIndex + delta + rows.length) % rows.length;
      rows.forEach(function (r, i) { r.classList.toggle('kb', i === kbIndex); });
      rows[kbIndex].scrollIntoView({ block: 'nearest' });
    }

    trigger.addEventListener('click', function (e) { e.stopPropagation(); panel.classList.contains('open') ? close() : open(); });
    trigger.addEventListener('keydown', function (e) {
      var isOpen = panel.classList.contains('open');
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!isOpen) open(); moveKb(e.key === 'ArrowDown' ? 1 : -1); }
      else if ((e.key === 'Enter' || e.key === ' ') && isOpen && kbIndex >= 0) { e.preventDefault(); choose(rows[kbIndex].getAttribute('data-value')); close(); }
    });

    var api = { el: wrap, close: close, getValue: function () { return value; }, setValue: function (v) { choose(v, true); } };
    if (value) choose(value, true);
    return api;
  }

  /* One global listener closes an open dropdown on outside click / Escape. */
  document.addEventListener('click', function () { if (openDropdown) openDropdown.close(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openDropdown) { openDropdown.close(); e.stopPropagation(); }
  }, true);

  /* ---------------------------------------------------------------------------
     NETWORK — one POST to report-submit.php. Never throws; resolves {ok, error}.
     --------------------------------------------------------------------------- */
  function submitRecord(payload) {
    return fetch(CONFIG.submitUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok && j && j.success, error: (j && j.error) || null }; });
    }).catch(function () { return { ok: false, error: 'network' }; });
  }

  /* ---------------------------------------------------------------------------
     LOGIN STATE — generic account-status check (Standing Rule: never name the
     account pages). PC_ACCOUNT is exposed by the account system's owner.
     --------------------------------------------------------------------------- */
  function account() { return window.PC_ACCOUNT || null; }
  function isLoggedIn() { var a = account(); return !!(a && a.id); }

  /* ---------------------------------------------------------------------------
     THE MODAL
     --------------------------------------------------------------------------- */
  var current = null;   // { overlay, box, opts, lastFocus }

  function closeModal() {
    if (!current) return;
    if (openDropdown) openDropdown.close();
    document.removeEventListener('keydown', current.onKey, true);
    document.body.style.overflow = current.prevOverflow;
    if (current.overlay.parentNode) current.overlay.parentNode.removeChild(current.overlay);
    if (current.lastFocus && current.lastFocus.focus) current.lastFocus.focus();
    current = null;
  }

  /* Replace the box content with Section 5's "use B/C" two-zone layout: a
     sticky, never-scrolling header (title + text "Close" button) and a
     separately-scrolling body. Used by every step except the success step
     (Done), which uses the "use A" variant below via setStepSuccess().
     After render, focus moves to the first focusable element so keyboard and
     screen-reader users land inside the new step rather than on stale focus,
     and a focus trap (wired in open()) keeps Tab cycling within the modal. */
  function setStep(titleText, nodes) {
    var box = current.box;
    box.className = 'pcr-box';
    while (box.firstChild) box.removeChild(box.firstChild);

    var top = el('div', { class: 'pcr-top' }, [
      el('div', { class: 'pcr-top__title', id: 'pcrTitle', text: titleText }),
      el('button', { type: 'button', class: 'pcr-close', 'aria-label': 'Close', onclick: closeModal }, ['Close'])
    ]);
    var scroll = el('div', { class: 'pcr-scroll' });
    nodes.forEach(function (n) { scroll.appendChild(n); });

    box.appendChild(top);
    box.appendChild(scroll);
    scroll.scrollTop = 0;
    focusFirst(box);
  }

  /* Replace the box content with Section 5's "use A" success-modal variant:
     centered icon/heading, its own overflow-y:auto (never .pcr-box's
     overflow:hidden — see the CSS comment on .pcr-success for why). */
  function setStepSuccess(nodes) {
    var box = current.box;
    box.className = 'pcr-box pcr-success';
    while (box.firstChild) box.removeChild(box.firstChild);
    nodes.forEach(function (n) { box.appendChild(n); });
    box.scrollTop = 0;
    focusFirst(box);
  }

  /* Move focus inside the box: the first natural interactive element,
     falling back to the box itself (tabindex -1) so Escape/Tab still work
     from a predictable place. Keeps the open() call from leaving focus on
     whatever page element triggered it. */
  function focusFirst(box) {
    var f = box.querySelector('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (f && f.focus) { f.focus(); return; }
    if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
    box.focus();
  }

  /* STEP 1 — "What's this about?" */
  function stepChoose() {
    var o = current.opts;
    setStep('What\u2019s this about?', [
      el('p', { class: 'pcr-sub', text: o.targetLabel ? 'Reporting: ' + o.targetLabel : 'Choose the option that fits best.' }),
      el('button', { type: 'button', class: 'pcr-choice', onclick: stepPlatform }, [
        el('span', { class: 'pcr-choice__icon' }, [icon('shield', 20)]),
        el('span', { class: 'pcr-choice__text', text: 'Platform issue (fake listing, scam, inappropriate behavior)' })
      ]),
      el('button', { type: 'button', class: 'pcr-choice', onclick: stepWelfare }, [
        el('span', { class: 'pcr-choice__icon' }, [icon('paw', 20)]),
        el('span', { class: 'pcr-choice__text', text: 'I\u2019m concerned about this animal\u2019s welfare' })
      ])
    ]);
  }

  /* STEP 2a — platform issue form (category dropdown + description >= 20 chars) */
  function stepPlatform() {
    var errEl = el('p', { class: 'pcr-err', role: 'alert' });
    var countEl = el('div', { class: 'pcr-count' });
    var ta = el('textarea', { class: 'pcr-textarea', id: 'pcrDesc', maxlength: String(MAX_DESC), placeholder: 'Tell us what happened. Please include specific details.' });
    var dd = createDropdown({ options: CATEGORIES, placeholder: 'Select a category', ariaLabel: 'Report category' });
    var submit = el('button', { type: 'button', class: 'pcr-btn pcr-btn--primary', text: 'Submit report' });

    /* Live character counter; turns red until the 20-char minimum is met. */
    function updateCount() {
      var n = ta.value.trim().length;
      countEl.textContent = n < MIN_DESC ? (n + ' / ' + MIN_DESC + ' characters minimum') : (n + ' characters');
      countEl.classList.toggle('pcr-bad', n < MIN_DESC);
    }
    ta.addEventListener('input', updateCount);
    updateCount();

    submit.addEventListener('click', function () {
      errEl.textContent = '';
      var category = dd.getValue();
      var desc = ta.value.trim();
      if (!category) { errEl.textContent = 'Please choose a category.'; return; }
      if (desc.length < MIN_DESC) { errEl.textContent = 'Please describe the issue in at least ' + MIN_DESC + ' characters.'; return; }
      submit.disabled = true; submit.textContent = 'Submitting...';
      sendRecord({ report_type: 'platform', category: category, description: desc }).then(function (res) {
        if (!res.ok) { submit.disabled = false; submit.textContent = 'Submit report'; errEl.textContent = 'We couldn\u2019t submit your report. Please try again.'; return; }
        stepDone('Report received', 'Thank you. Our team will review your report. If action is needed we will take it.');
      });
    });

    setStep('Report a platform issue', [
      el('p', { class: 'pcr-sub', text: 'Your report goes to our review team. The person you report is never told who filed it.' }),
      el('div', { class: 'pcr-field' }, [el('label', { class: 'pcr-label', text: 'Category' }), dd.el]),
      el('div', { class: 'pcr-field' }, [el('label', { class: 'pcr-label', for: 'pcrDesc', text: 'Description' }), ta, countEl]),
      errEl,
      el('div', { class: 'pcr-row' }, [submit, el('button', { type: 'button', class: 'pcr-btn pcr-btn--ghost', text: 'Back', onclick: stepChoose })])
    ]);
  }

  /* STEP 2b — welfare: NO form. Show the hotline for the reporter's stated
     country immediately, and write the record-only entry. If the account has no
     stated country/region we show a small inline picker (not a form) so the
     hotline is still correct — see completion file question about this. */
  function stepWelfare() {
    var a = account() || {};
    var country = a.country || '';
    var region = a.region || '';

    var holder = el('div');      // re-rendered when country/region changes

    function render() {
      while (holder.firstChild) holder.removeChild(holder.firstChild);

      /* Inline pickers only when the stated country/region is missing. */
      if (!a.country) {
        var ddC = createDropdown({ options: COUNTRIES, placeholder: 'Select your country', value: country, ariaLabel: 'Your country',
                                   onChange: function (v) { country = v; region = ''; render(); } });
        holder.appendChild(el('div', { class: 'pcr-field' }, [el('label', { class: 'pcr-label', text: 'Your country' }), ddC.el]));
      }
      var regs = regionOptions(country);
      if (regs && !(a.country && a.region)) {
        var ddR = createDropdown({ options: regs, placeholder: country === 'AU' ? 'Select your state or territory' : 'Select your province', value: region,
                                   ariaLabel: 'Your region', onChange: function (v) { region = v; render(); } });
        holder.appendChild(el('div', { class: 'pcr-field' }, [el('label', { class: 'pcr-label', text: country === 'AU' ? 'State or territory' : 'Province' }), ddR.el]));
      }

      var hot = resolveHotline(country, region);
      if (!hot) return;    // still waiting on a country/region choice

      /* Hotline card */
      var card = el('div', { class: 'pcr-hot', 'data-country': country, 'data-testid': 'hotline-card' }, [
        el('p', { class: 'pcr-hot__head', text: hot.heading }),
        el('p', { class: 'pcr-hot__org', text: hot.org })
      ]);
      if (hot.phone) {
        card.appendChild(el('a', { class: 'pcr-hot__phone', href: 'tel:' + hot.tel }, [icon('phone', 20), document.createTextNode(hot.phone)]));
      }
      if (hot.hours) card.appendChild(el('p', { class: 'pcr-hot__meta', text: hot.hours }));
      if (hot.extra) card.appendChild(el('p', { class: 'pcr-hot__meta', text: hot.extra }));
      holder.appendChild(card);
      holder.appendChild(el('p', { class: 'pcr-note', text: 'For urgent concerns, contact them directly \u2014 we\u2019ve also logged this report for our records.' }));

      /* Record-only write, deduped against current.loggedHeadings (lives on the
         modal session, not this call's closure) so navigating Back to "What's
         this about?" and choosing Welfare again for the SAME heading does not
         write a second record. A different heading (the visitor picked a
         different country/region) is still logged, since that is genuinely
         new information for the reviewer. */
      if (current.loggedHeadings.indexOf(hot.heading) === -1) {
        current.loggedHeadings.push(hot.heading);
        sendRecord({ report_type: 'welfare', category: 'welfare_concern', country: country, region: region,
                     description: 'Animal welfare concern; hotline shown for ' + hot.heading + '.' });
      }
    }

    setStep('Animal welfare concern', [
      el('p', { class: 'pcr-sub', text: 'These organisations can respond to animals in distress.' }),
      holder,
      el('div', { class: 'pcr-row' }, [
        el('button', { type: 'button', class: 'pcr-btn pcr-btn--primary', text: 'Done', onclick: closeModal }),
        el('button', { type: 'button', class: 'pcr-btn pcr-btn--ghost', text: 'Back', onclick: stepChoose })
      ])
    ]);
    render();
  }

  /* STEP 3 — confirmation (Section 5 "use A" success-modal variant) */
  function stepDone(title, message) {
    setStepSuccess([
      el('div', { class: 'pcr-ok' }, [icon('check', 28)]),
      el('h2', { id: 'pcrTitle', text: title, style: "font-family:'Cormorant Garamond',serif;font-size:24px;color:#10214b;margin-bottom:8px;" }),
      el('p', { class: 'pcr-sub pcr-center', text: message }),
      el('div', { class: 'pcr-row' }, [el('button', { type: 'button', class: 'pcr-btn pcr-btn--primary', text: 'Close', onclick: closeModal })])
    ]);
  }

  /* Build the Report record payload (contract fields) and send it. If the target
     merchant is a test account we show success but write NOTHING (SHARED CONTRACTS:
     is_test_account). The server re-checks, so this is an optimisation, not the gate. */
  function sendRecord(extra) {
    var o = current.opts;
    if (o.isTestAccount) return Promise.resolve({ ok: true, skipped: true });
    var payload = {
      source: 'user_report',
      report_type: extra.report_type,
      target_type: o.targetType,
      target_id: o.targetId,
      merchant_id: o.merchantId || null,
      category: extra.category,
      description: extra.description
    };
    if (extra.country) { payload.country = extra.country; payload.region = extra.region || ''; }
    return submitRecord(payload);
  }

  /* ---------------------------------------------------------------------------
     PUBLIC: open()
     ACCESS GATE: a logged-out visitor sees the control; clicking calls
     showAuthPrompt() (Task A4) instead of opening the modal.
     --------------------------------------------------------------------------- */
  function open(opts) {
    if (!isLoggedIn()) {
      if (typeof window.showAuthPrompt === 'function') {
        window.showAuthPrompt('Sign up or log in to report this listing');
      } else {
        console.warn('[report-modal] showAuthPrompt() (Task A4) is not loaded yet.');
      }
      return;
    }
    if (current) return;
    /* No target yet (pet data still loading) — ignore the click rather than open a modal that can't file a valid record. */
    if (!opts || !opts.targetId) return;
    injectStyles();

    var overlay = el('div', { class: 'pcr-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'pcrTitle' });
    var box = el('div', { class: 'pcr-box' });
    overlay.appendChild(box);
    /* Click on the dark backdrop (not the box) closes the modal. */
    overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) closeModal(); });

    current = {
      overlay: overlay, box: box, opts: opts || {},
      lastFocus: document.activeElement,           // restored on close (focus management)
      prevOverflow: document.body.style.overflow,
      loggedHeadings: []                            // welfare-record dedupe across Back/re-entry
    };
    /* Escape closes (when no dropdown panel is open — a dropdown's own Escape
       handler takes that keypress first). Tab/Shift+Tab are trapped inside
       the box so focus can never leave the modal while it is open. */
    current.onKey = function (e) {
      if (e.key === 'Escape' && !openDropdown) { closeModal(); return; }
      if (e.key === 'Tab') trapTab(e);
    };
    document.addEventListener('keydown', current.onKey, true);

    document.body.style.overflow = 'hidden';
    document.body.appendChild(overlay);
    stepChoose();
  }

  /* Focus trap: keep Tab/Shift+Tab cycling within current.box's focusable
     elements instead of escaping to the page behind the overlay. */
  function trapTab(e) {
    if (!current) return;
    var focusables = current.box.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
    if (!focusables.length) return;
    var first = focusables[0];
    var last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* PUBLIC: attach() — wires a host-page button. getOpts is read at click time so
     it always sees the freshly-loaded pet/merchant data. */
  function attach(btn, getOpts) {
    if (!btn) return;
    injectStyles();
    btn.addEventListener('click', function (e) { e.preventDefault(); open(typeof getOpts === 'function' ? getOpts() : getOpts); });
  }

  window.PCReport = { open: open, attach: attach, config: CONFIG, _resolveHotline: resolveHotline };
})();
