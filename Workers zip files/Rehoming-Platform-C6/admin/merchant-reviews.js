/**
 * merchant-reviews.js  (TASK C6)
 *
 * Visitor-facing merchant reviews: thumbs-up / thumbs-down + optional written review, and the public list.
 * Self-contained (injects its own CSS, prefix "pcrv-"), loaded with a plain <script src="/admin/merchant-reviews.js">.
 *
 *   PCReviews.mountActions(el, {merchantId, merchantName, listingId})
 *       Renders the thumb buttons + "Write a review" button into el.
 *       Used by B6's <!-- MERCHANT-PROFILE: actions --> section and by pet-detail.html.
 *   PCReviews.mountReviews(el, {merchantId})
 *       Renders thumb counts + visible reviews (+ merchant reply under each) into el.
 *       Used by B6's <!-- MERCHANT-PROFILE: reviews --> section.
 *   PCReviews.refresh(merchantId)   re-fetch every mounted section for that merchant.
 *
 * Logged-out visitors see the controls; clicking calls window.showAuthPrompt() (Task A4).
 * All text is inserted with textContent / escaped, so review text can never inject markup.
 */
(function () {
  'use strict';
  if (window.PCReviews) { return; }

  var API = '/admin/review-api.php';
  var mounts = [];            // every mounted {kind, el, opts} so a submit refreshes them all
  var stateByMerchant = {};   // merchantId -> last API payload (counts, viewer, my_review)

  /* ---------- tiny helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Thumb SVG paths copied from testimonials.html so the icon matches the rest of the site.
  var SVG_UP = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 22h-4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h4v11zM7 11l4.5-8.5a1.5 1.5 0 0 1 2.7 1.3L12.5 9H19a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 17.6 21H7"/></svg>';
  var SVG_DOWN = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M17 2h4a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-4V2zM17 13l-4.5 8.5a1.5 1.5 0 0 1-2.7-1.3L11.5 15H5a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 6.4 3H17"/></svg>';
  var SVG_REPLY = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';
  var SVG_X = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="6" y1="6" x2="18" y2="18"/><line x1="18" y1="6" x2="6" y2="18"/></svg>';

  function timeAgo(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) { return ''; }
    var s = Math.max(0, Math.floor((Date.now() - t) / 1000));
    if (s < 60) { return 'Just now'; }
    var m = Math.floor(s / 60); if (m < 60) { return m + (m === 1 ? ' minute ago' : ' minutes ago'); }
    var h = Math.floor(m / 60); if (h < 24) { return h + (h === 1 ? ' hour ago' : ' hours ago'); }
    var d = Math.floor(h / 24); if (d < 30) { return d + (d === 1 ? ' day ago' : ' days ago'); }
    var mo = Math.floor(d / 30); if (mo < 12) { return mo + (mo === 1 ? ' month ago' : ' months ago'); }
    var y = Math.floor(mo / 12); return y + (y === 1 ? ' year ago' : ' years ago');
  }

  /* ---------- styles (injected once) ---------- */
  function injectCss() {
    if (document.getElementById('pcrv-css')) { return; }
    // Bitter is the design system's numeral font; load it only if the page does not already have it.
    if (!document.querySelector('link[href*="Bitter"]')) {
      var l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Bitter:wght@500;700&display=swap';
      document.head.appendChild(l);
    }
    var css = [
      '.pcrv-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-family:Sora,system-ui,sans-serif}',
      '.pcrv-thumb{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid #d9d2c3;background:#fff;color:#10214b;cursor:pointer;font:600 14px Sora,system-ui,sans-serif;transition:border-color .2s,background .2s}',
      '.pcrv-thumb svg{fill:none;stroke:currentColor;stroke-width:1.8}',
      '.pcrv-thumb:hover{border-color:#b89968}',
      '.pcrv-thumb.is-on{background:#10214b;border-color:#d7bd88;color:#d7bd88}',
      '.pcrv-thumb.is-on svg{fill:#d7bd88;stroke:#d7bd88}',
      '.pcrv-thumb[disabled]{opacity:.6;cursor:default}',
      '.pcrv-num{font-family:Bitter,Georgia,serif;font-weight:700}',
      '.pcrv-write{min-height:44px;padding:0 18px;border-radius:999px;border:1px solid #10214b;background:transparent;color:#10214b;cursor:pointer;font:600 14px Sora,system-ui,sans-serif}',
      '.pcrv-write:hover{background:#10214b;color:#fff}',
      /* reviews list */
      '.pcrv-list{font-family:Sora,system-ui,sans-serif;color:#10214b}',
      '.pcrv-summary{display:flex;gap:18px;align-items:center;margin-bottom:16px;font-size:15px}',
      '.pcrv-summary span{display:inline-flex;align-items:center;gap:6px}',
      '.pcrv-summary svg{fill:none;stroke:currentColor;stroke-width:1.8}',
      '.pcrv-card{border:1px solid #e6e0d2;border-radius:14px;padding:16px;margin-bottom:12px;background:#fff}',
      '.pcrv-head{display:flex;align-items:center;gap:10px;margin-bottom:8px}',
      '.pcrv-av{width:36px;height:36px;border-radius:50%;background:#10214b;color:#d7bd88;display:flex;align-items:center;justify-content:center;font:700 13px Sora,sans-serif;flex:none}',
      '.pcrv-who{flex:1;min-width:0}',
      '.pcrv-name{font-weight:600;font-size:14px}',
      '.pcrv-when{font-size:12px;color:#6b7390}',
      '.pcrv-badge{display:inline-flex;align-items:center;gap:4px;font-size:12px;font-weight:600;padding:3px 10px;border-radius:999px}',
      '.pcrv-badge svg{width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:2}',
      '.pcrv-badge.up{background:#e7f4ec;color:#1f7a43}',
      '.pcrv-badge.down{background:#fbe9e7;color:#b3362b}',
      '.pcrv-text{font-size:14px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}',
      '.pcrv-reply{margin:12px 0 0 18px;padding:10px 12px;border-left:3px solid #d7bd88;background:#faf7ef;border-radius:0 10px 10px 0}',
      '.pcrv-reply-h{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:#6b5a2e;margin-bottom:4px}',
      '.pcrv-empty{padding:22px;text-align:center;border:1px dashed #d9d2c3;border-radius:14px;color:#6b7390;font-size:14px}',
      '.pcrv-more{margin-top:6px;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid #10214b;background:transparent;color:#10214b;cursor:pointer;font:600 14px Sora,sans-serif}',
      /* bottom sheet (Section 30 spec: z 6000/6001, full width, drag from handle only) */
      '.pcrv-ov{position:fixed;inset:0;background:rgba(5,10,25,.6);z-index:6000;opacity:0;transition:opacity .25s}',
      '.pcrv-ov.on{opacity:1}',
      '.pcrv-sheet{position:fixed;left:0;right:0;bottom:0;width:100%;z-index:6001;background:#10214b;color:#fff;border-radius:20px 20px 0 0;max-height:92vh;overflow-y:auto;transform:translateY(100%);transition:transform .3s ease;font-family:Sora,system-ui,sans-serif;padding:0 20px 24px}',
      '.pcrv-sheet.on{transform:translateY(0)}',
      '.pcrv-hd{position:sticky;top:0;background:#10214b;padding:10px 0 12px;touch-action:none}',
      '.pcrv-handle{width:44px;height:5px;border-radius:3px;background:#d7bd88;opacity:.6;margin:0 auto 12px}',
      '.pcrv-hrow{display:flex;align-items:center;justify-content:space-between}',
      '.pcrv-title{font:600 20px "Cormorant Garamond",Georgia,serif;color:#d7bd88}',
      '.pcrv-close{width:44px;height:44px;border:0;background:transparent;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center}',
      '.pcrv-choose{display:flex;gap:10px;margin:8px 0 14px}',
      '.pcrv-choose .pcrv-thumb{flex:1;justify-content:center;background:transparent;border-color:#3a4a78;color:#fff}',
      '.pcrv-choose .pcrv-thumb.is-on{background:#d7bd88;color:#10214b;border-color:#d7bd88}',
      '.pcrv-choose .pcrv-thumb.is-on svg{fill:#10214b;stroke:#10214b}',
      '.pcrv-ta{width:100%;min-height:120px;resize:vertical;border-radius:12px;border:1px solid #3a4a78;background:#0b1836;color:#fff;padding:12px;font:400 16px Sora,sans-serif;box-sizing:border-box}',
      '.pcrv-ta:focus{outline:2px solid #d7bd88;outline-offset:1px}',
      '.pcrv-count{text-align:right;font-size:12px;color:#aab3d1;margin-top:4px}',
      '.pcrv-err{min-height:20px;font-size:13px;color:#ffb4a8;margin:6px 0}',
      '.pcrv-post{width:100%;min-height:48px;border-radius:12px;border:0;background:#ED7624;color:#fff;font:700 15px Sora,sans-serif;cursor:pointer}',
      '.pcrv-post[disabled]{opacity:.6;cursor:default}',
      /* toast (Section 18) */
      // pointer-events:none — the toast is purely informational and must never block clicks on
      // whatever sits underneath it (e.g. the review sheet's Post button, which also sits near the bottom).
      '.pcrv-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%) translateY(20px);background:#10214b;color:#fff;border:1px solid #d7bd88;padding:12px 18px;border-radius:12px;font:500 14px Sora,sans-serif;z-index:6100;opacity:0;pointer-events:none;transition:opacity .25s,transform .25s;max-width:90vw}',
      '.pcrv-toast.on{opacity:1;transform:translateX(-50%) translateY(0)}'
    ].join('\n');
    var st = document.createElement('style');
    st.id = 'pcrv-css';
    st.textContent = css;
    document.head.appendChild(st);
  }

  /* ---------- toast ---------- */
  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('pcrv-toast');
    if (!t) { t = document.createElement('div'); t.id = 'pcrv-toast'; t.className = 'pcrv-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg;
    requestAnimationFrame(function () { t.classList.add('on'); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('on'); }, 3500);
  }

  /* ---------- scroll lock (reuse the site's if present, else Section 30 fallback) ---------- */
  var lockedLocal = false, savedY = 0;
  function lock() {
    if (typeof window.pcLockBodyScroll === 'function') { window.pcLockBodyScroll(); return; }
    savedY = window.pageYOffset; lockedLocal = true;
    document.body.style.position = 'fixed'; document.body.style.top = '-' + savedY + 'px'; document.body.style.width = '100%';
  }
  function unlock() {
    if (typeof window.pcUnlockBodyScroll === 'function') { window.pcUnlockBodyScroll(); return; }
    if (!lockedLocal) { return; }
    lockedLocal = false;
    document.body.style.position = ''; document.body.style.top = ''; document.body.style.width = '';
    window.scrollTo(0, savedY);
  }

  /* ---------- network ---------- */
  function fetchList(merchantId, offset, limit) {
    var url = API + '?action=list&merchant_id=' + encodeURIComponent(merchantId) +
      '&limit=' + (limit || 10) + '&offset=' + (offset || 0) + '&_=' + Date.now();
    return fetch(url, { credentials: 'same-origin' }).then(function (r) { return r.json(); });
  }
  function postSubmit(merchantId, listingId, thumb, text) {
    var body = new URLSearchParams();
    body.set('action', 'submit'); body.set('merchant_id', merchantId); body.set('thumb', thumb);
    body.set('review_text', text || '');
    if (listingId) { body.set('listing_id', listingId); }
    return fetch(API, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'X-Requested-With': 'PCReviews', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    }).then(function (r) { return r.json().then(function (j) { j.__status = r.status; return j; }); });
  }

  /* ---------- auth gate ---------- */
  function requireLogin(msg) {
    var st = stateByMerchant[currentMerchant] || {};
    if (st.viewer && st.viewer.logged_in) { return true; }
    if (typeof window.showAuthPrompt === 'function') { window.showAuthPrompt(msg); }
    else { toast('Please log in to continue.'); } // fallback only if Task A4 is not on this page
    return false;
  }
  var currentMerchant = '';

  /* Map server errors to a friendly message. */
  function errMsg(j) {
    if (j && j.message) { return j.message; }
    var map = {
      visitors_only: 'Only visitor accounts can leave reviews.',
      auth_required: 'Please log in to continue.',
      merchant_not_found: 'This merchant could not be found.',
      storage_failed: 'Could not save your review. Please try again.'
    };
    return map[j && j.error] || 'Something went wrong. Please try again.';
  }

  /* ---------- review sheet ---------- */
  function openSheet(opts, startThumb) {
    var st = stateByMerchant[opts.merchantId] || {};
    var mine = st.my_review || { thumb: '', review_text: '' };
    var thumb = startThumb || mine.thumb || '';
    var ov = document.createElement('div'); ov.className = 'pcrv-ov';
    var sh = document.createElement('div'); sh.className = 'pcrv-sheet';
    sh.setAttribute('role', 'dialog'); sh.setAttribute('aria-modal', 'true'); sh.setAttribute('aria-label', 'Review merchant');
    sh.innerHTML =
      '<div class="pcrv-hd"><div class="pcrv-handle"></div><div class="pcrv-hrow"><div class="pcrv-title">' +
      (mine.thumb ? 'Update your review' : 'Review ' + esc(opts.merchantName || 'this merchant')) +
      '</div><button type="button" class="pcrv-close" aria-label="Close">' + SVG_X + '</button></div></div>' +
      '<div class="pcrv-choose"><button type="button" class="pcrv-thumb" data-t="up" aria-label="Thumbs up">' + SVG_UP + 'Recommend</button>' +
      '<button type="button" class="pcrv-thumb" data-t="down" aria-label="Thumbs down">' + SVG_DOWN + 'Not for me</button></div>' +
      '<textarea class="pcrv-ta" maxlength="1000" placeholder="Share your experience (optional, 10 to 1000 characters)"></textarea>' +
      '<div class="pcrv-count"><span class="pcrv-num">0</span> / 1000</div>' +
      '<div class="pcrv-err" role="alert"></div>' +
      '<button type="button" class="pcrv-post">' + (mine.thumb ? 'Update review' : 'Post review') + '</button>';
    document.body.appendChild(ov); document.body.appendChild(sh);
    lock();
    requestAnimationFrame(function () { ov.classList.add('on'); sh.classList.add('on'); });

    var ta = sh.querySelector('.pcrv-ta'), cnt = sh.querySelector('.pcrv-count span'),
        err = sh.querySelector('.pcrv-err'), post = sh.querySelector('.pcrv-post');
    ta.value = mine.review_text || ''; cnt.textContent = ta.value.length;
    function paint() {
      [].forEach.call(sh.querySelectorAll('.pcrv-choose .pcrv-thumb'), function (b) {
        b.classList.toggle('is-on', b.getAttribute('data-t') === thumb);
        b.setAttribute('aria-pressed', b.getAttribute('data-t') === thumb ? 'true' : 'false');
      });
    }
    paint();
    [].forEach.call(sh.querySelectorAll('.pcrv-choose .pcrv-thumb'), function (b) {
      b.addEventListener('click', function () { thumb = b.getAttribute('data-t'); err.textContent = ''; paint(); });
    });
    ta.addEventListener('input', function () { cnt.textContent = ta.value.length; err.textContent = ''; });

    function close() {
      ov.classList.remove('on'); sh.classList.remove('on'); unlock();
      setTimeout(function () { ov.remove(); sh.remove(); }, 300);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') { close(); } }
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', close);
    sh.querySelector('.pcrv-close').addEventListener('click', close);

    // Drag-to-close only from the handle/header zone (Section 30), never from the form body.
    (function () {
      var hd = sh.querySelector('.pcrv-hd'), y0 = null, dy = 0;
      hd.addEventListener('touchstart', function (e) { y0 = e.touches[0].clientY; dy = 0; sh.style.transition = 'none'; }, { passive: true });
      hd.addEventListener('touchmove', function (e) { if (y0 === null) { return; } dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transform = 'translateY(' + dy + 'px)'; }, { passive: true });
      hd.addEventListener('touchend', function () {
        sh.style.transition = ''; sh.style.transform = '';
        if (dy > 100) { close(); } y0 = null;
      });
    })();

    post.addEventListener('click', function () {
      var text = ta.value.trim();
      if (!thumb) { err.textContent = 'Please choose thumbs-up or thumbs-down.'; return; }
      if (text && (text.length < 10 || text.length > 1000)) { err.textContent = 'A written review must be between 10 and 1000 characters.'; return; }
      post.disabled = true;
      postSubmit(opts.merchantId, opts.listingId, thumb, text).then(function (j) {
        post.disabled = false;
        if (j && j.success) { close(); applyResult(opts.merchantId, j); toast(j.message || 'Thank you - your review has been saved.'); }
        else { err.textContent = errMsg(j); }
      }).catch(function () { post.disabled = false; err.textContent = 'Network problem. Please try again.'; });
    });
    setTimeout(function () { ta.focus(); }, 320);
  }

  /* After a successful submit: update cached state and refresh every mounted section for that merchant. */
  function applyResult(merchantId, j) {
    var st = stateByMerchant[merchantId] || (stateByMerchant[merchantId] = {});
    if (j.counts) { st.counts = j.counts; }
    if (j.my_review) { st.my_review = j.my_review; }
    refresh(merchantId);
  }

  /* ---------- actions section ---------- */
  function renderActions(m) {
    var st = stateByMerchant[m.opts.merchantId] || {};
    var c = st.counts || { up: 0, down: 0 };
    var my = st.my_review && st.my_review.thumb;
    m.el.innerHTML =
      '<div class="pcrv-actions">' +
      '<button type="button" class="pcrv-thumb' + (my === 'up' ? ' is-on' : '') + '" data-t="up" aria-label="Thumbs up for this merchant" aria-pressed="' + (my === 'up') + '">' + SVG_UP + '<span class="pcrv-num">' + c.up + '</span></button>' +
      '<button type="button" class="pcrv-thumb' + (my === 'down' ? ' is-on' : '') + '" data-t="down" aria-label="Thumbs down for this merchant" aria-pressed="' + (my === 'down') + '">' + SVG_DOWN + '<span class="pcrv-num">' + c.down + '</span></button>' +
      '<button type="button" class="pcrv-write">' + (my ? 'Edit your review' : 'Write a review') + '</button></div>';
    [].forEach.call(m.el.querySelectorAll('.pcrv-thumb'), function (b) {
      b.addEventListener('click', function () {
        currentMerchant = m.opts.merchantId;
        if (!requireLogin('Log in to review this merchant.')) { return; }
        var t = b.getAttribute('data-t'), mine = (stateByMerchant[m.opts.merchantId] || {}).my_review;
        // Quick thumb: submit immediately, keeping any text already written.
        b.disabled = true;
        postSubmit(m.opts.merchantId, m.opts.listingId, t, mine ? mine.review_text : '').then(function (j) {
          b.disabled = false;
          if (j && j.success) { applyResult(m.opts.merchantId, j); toast(j.message); }
          else { toast(errMsg(j)); }
        }).catch(function () { b.disabled = false; toast('Network problem. Please try again.'); });
      });
    });
    m.el.querySelector('.pcrv-write').addEventListener('click', function () {
      currentMerchant = m.opts.merchantId;
      if (!requireLogin('Log in to review this merchant.')) { return; }
      openSheet(m.opts, '');
    });
  }

  /* ---------- reviews section ---------- */
  function cardHtml(r) {
    var badge = r.thumb === 'down'
      ? '<span class="pcrv-badge down">' + SVG_DOWN + 'Not for me</span>'
      : '<span class="pcrv-badge up">' + SVG_UP + 'Recommends</span>';
    return '<div class="pcrv-card"><div class="pcrv-head"><div class="pcrv-av">' + esc(r.reviewer_initials) + '</div>' +
      '<div class="pcrv-who"><div class="pcrv-name">' + esc(r.reviewer_name) + '</div><div class="pcrv-when" data-ts="' + esc(r.created_at) + '">' + esc(timeAgo(r.created_at)) + '</div></div>' + badge + '</div>' +
      (r.review_text ? '<div class="pcrv-text">' + esc(r.review_text) + '</div>' : '') +
      (r.merchant_reply ? '<div class="pcrv-reply"><div class="pcrv-reply-h">' + SVG_REPLY + 'Reply from the merchant' +
        (r.merchant_reply_at ? ' &middot; ' + esc(timeAgo(r.merchant_reply_at)) : '') + '</div><div class="pcrv-text">' + esc(r.merchant_reply) + '</div></div>' : '') +
      '</div>';
  }
  function renderReviews(m, payload, append) {
    var c = payload.counts || { up: 0, down: 0 };
    if (!append) {
      m.el.innerHTML = '<div class="pcrv-list"><div class="pcrv-summary"><span>' + SVG_UP + '<b class="pcrv-num">' + c.up + '</b></span><span>' + SVG_DOWN + '<b class="pcrv-num">' + c.down + '</b></span></div>' +
        '<div class="pcrv-cards"></div><div class="pcrv-moreWrap"></div></div>';
    }
    var cards = m.el.querySelector('.pcrv-cards'), wrap = m.el.querySelector('.pcrv-moreWrap');
    if (!append && !payload.reviews.length) {
      cards.innerHTML = '<div class="pcrv-empty">No written reviews yet.</div>';
    } else {
      cards.insertAdjacentHTML('beforeend', payload.reviews.map(cardHtml).join(''));
    }
    m.offset = (m.offset || 0) + payload.reviews.length;
    wrap.innerHTML = payload.has_more ? '<button type="button" class="pcrv-more">Show more</button>' : '';
    var more = wrap.querySelector('.pcrv-more');
    if (more) {
      more.addEventListener('click', function () {
        more.disabled = true;
        fetchList(m.opts.merchantId, m.offset, 10).then(function (j) { if (j.success) { renderReviews(m, j, true); } });
      });
    }
  }

  /* ---------- load + refresh ---------- */
  function load(m) {
    return fetchList(m.opts.merchantId, 0, 10).then(function (j) {
      if (!j || !j.success) { return; }
      var st = stateByMerchant[m.opts.merchantId] || (stateByMerchant[m.opts.merchantId] = {});
      st.counts = j.counts; st.viewer = j.viewer; st.my_review = j.my_review;
      m.offset = 0;
      if (m.kind === 'actions') { renderActions(m); } else { renderReviews(m, j, false); }
    }).catch(function () { /* network failure: leave the section as it was */ });
  }
  function refresh(merchantId) {
    mounts.forEach(function (m) { if (m.opts.merchantId === merchantId) { load(m); } });
  }

  function mount(kind, el, opts) {
    if (!el || !opts || !opts.merchantId) { return; }
    injectCss();
    // Re-mounting the same element replaces the old registration.
    mounts = mounts.filter(function (m) { return m.el !== el; });
    var m = { kind: kind, el: el, opts: opts };
    mounts.push(m);
    // Show the controls immediately (logged-out visitors must always see them); counts fill in after the fetch.
    if (kind === 'actions') { renderActions(m); }
    load(m);
  }

  // Keep "time ago" labels live without a re-fetch.
  setInterval(function () {
    [].forEach.call(document.querySelectorAll('.pcrv-when[data-ts]'), function (n) { n.textContent = timeAgo(n.getAttribute('data-ts')); });
  }, 60000);

  window.PCReviews = {
    mountActions: function (el, opts) { mount('actions', el, opts); },
    mountReviews: function (el, opts) { mount('reviews', el, opts); },
    refresh: refresh
  };
})();
