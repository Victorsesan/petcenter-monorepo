/**
 * merchant-chat.js
 *
 * TASK-C5 START
 *
 * Client for the merchant<->visitor messaging system. Drop-in script:
 *   <script src="/merchant-chat/merchant-chat.js"></script>
 * It injects its own CSS and DOM and exposes ONE global, window.PCMerchantChat.
 *
 * CLONE SOURCE: chat-widget.js (the admin support-chat's customer widget).
 * Cloned as-is: the design tokens and bubble/composer/attach-chip/failed-bubble
 * CSS values, the el() DOM helper, the 2.5s focused / 15s blurred poll cadence,
 * the retry-on-failed-send bubble with an idempotency key, and the
 * stage-image-then-send token flow.
 * Deliberately NOT cloned (out of this task's scope): video, voice recording,
 * multi-attachment sending, edit/delete, typing/recording pings, drafts,
 * ticket-closed rating card, the launcher/pre-chat gate, drag-to-reposition,
 * and the PIN lock (a different project's feature).
 *
 * CSS prefix is `pcmc-` (not the widget's `pcw-`) so both can live on one page
 * without either one's styles touching the other.
 *
 * PUBLIC API (window.PCMerchantChat)
 *   configure({apiBase})             where the merchant-chat-*.php files are served from
 *   openCompose({merchantId, merchantName, petId, petName, petSpecies})
 *                                    visitor's "Message this merchant" panel (with first-enquiry auto-draft)
 *   closeCompose()
 *   mountInbox(containerEl)          thread list + conversation view for either account type (Task E1b / visitor account area)
 *   getUnreadCount()                 Promise<number>, for a nav badge
 *   onBeforeSend(fn)                 extension point for Task C3: fn(payload) may mutate the payload,
 *                                    or return {error:'text'} / false to block the send
 *   endSession()                     revoke this browser's token (logout)
 *
 * LOGGED-OUT HANDLING: if the server answers "login required", this calls the
 * shared window.showAuthPrompt(contextMessage) from Task A4 when it exists.
 * It never builds its own sign-up prompt.
 */
(function () {
  'use strict';

  // ============================================
  // CONFIG
  // ============================================
  const CONFIG = {
    apiBase: '/merchant-chat/',   // folder the merchant-chat-*.php endpoints are deployed in (override with configure())
    pollIntervalFocused: 2500,    // same cadence as chat-widget.js
    pollIntervalBlurred: 15000,
    inboxPollInterval: 15000,     // thread list refresh
    maxImageBytes: 8 * 1024 * 1024, // mirrors MERCHANT_CHAT_IMAGE_MAX_BYTES on the server
    storageKeyToken: 'pc_mchat_token',
    panelZIndex: 10001,           // above the admin widget's panel (9999) and launcher (9998), the highest z-index on the site
  };

  // ============================================
  // SMALL UTILITIES
  // ============================================
  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
    });
  }

  // DOM helper, same shape as chat-widget.js's el(). Text is always set with
  // text nodes / textContent, never innerHTML, so message content can't inject markup.
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        if (k === 'class') node.className = attrs[k];
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (children !== undefined && children !== null) {
      (Array.isArray(children) ? children : [children]).forEach(c => {
        if (typeof c === 'string') node.appendChild(document.createTextNode(c));
        else if (c) node.appendChild(c);
      });
    }
    return node;
  }
  function icon(cls) { return el('i', { class: cls, 'aria-hidden': 'true' }); }

  function initials(name) {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  // MySQL DATETIME strings are stored in UTC by the server (merchantChatNow()).
  function parseServerTime(s) { return s ? new Date(String(s).replace(' ', 'T') + 'Z') : null; }
  function formatTime(s) {
    const d = parseServerTime(s);
    return d && !isNaN(d) ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  }
  function formatListTime(s) {
    const d = parseServerTime(s);
    if (!d || isNaN(d)) return '';
    const now = new Date();
    return d.toDateString() === now.toDateString()
      ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  let tabFocused = !document.hidden;
  document.addEventListener('visibilitychange', () => { tabFocused = !document.hidden; });

  // ============================================
  // SESSION + API (one account-level token for the whole inbox)
  // ============================================
  const session = { token: null, principal: null, pending: null };
  try { session.token = sessionStorage.getItem(CONFIG.storageKeyToken) || null; } catch (e) { /* storage blocked: token just lives in memory */ }

  function saveToken(t) {
    session.token = t;
    try { if (t) sessionStorage.setItem(CONFIG.storageKeyToken, t); else sessionStorage.removeItem(CONFIG.storageKeyToken); } catch (e) { /* ignore */ }
  }

  // The shared Task A4 prompt. This file never builds its own.
  function promptLogin(message) {
    if (typeof window.showAuthPrompt === 'function') window.showAuthPrompt(message);
    else if (window.console) console.warn('PCMerchantChat: login required, and window.showAuthPrompt (Task A4) is not loaded on this page.');
  }

  // Starts (or reuses) a session. De-duplicated so several callers share one request.
  function ensureSession() {
    if (session.token && session.principal) return Promise.resolve(session);
    if (session.pending) return session.pending;
    session.pending = (async () => {
      const headers = { 'Content-Type': 'application/json' };
      if (session.token) headers['X-Merchant-Chat-Token'] = session.token;
      const res = await fetch(CONFIG.apiBase + 'merchant-chat-session.php', { method: 'POST', headers, body: JSON.stringify({ action: 'begin' }) });
      const json = await res.json();
      if (!json.success) {
        saveToken(null);
        const err = new Error(json.error || 'Could not start a session');
        err.code = json.code || 'session';
        throw err;
      }
      saveToken(json.sessionToken);
      session.principal = json.principal;
      return session;
    })();
    session.pending.then(() => { session.pending = null; }, () => { session.pending = null; });
    return session.pending;
  }

  // One call path for every request: attaches the token header, and on a 401
  // starts a fresh session once and retries (e.g. an idle-expired token).
  async function api(endpoint, opts, isRetry) {
    opts = opts || {};
    await ensureSession();
    let url = CONFIG.apiBase + endpoint;
    if (opts.params) url += '?' + new URLSearchParams(opts.params).toString();
    const init = { method: opts.method || 'GET', headers: { 'X-Merchant-Chat-Token': session.token } };
    if (opts.json) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.json); }
    if (opts.form) init.body = opts.form;
    const res = await fetch(url, init);
    if (opts.raw) return res;
    const json = await res.json();
    if (res.status === 401 && json.code === 'auth' && !isRetry) {
      saveToken(null); session.principal = null;
      return api(endpoint, opts, true);
    }
    json._status = res.status;
    return json;
  }

  // The browser can't put a header on <img src>, so images are fetched with the
  // token header and shown as blob URLs. Cached per URL for the page's lifetime.
  const blobCache = {};
  async function loadImageBlob(mediaUrl) {
    if (blobCache[mediaUrl]) return blobCache[mediaUrl];
    const res = await api(mediaUrl, { raw: true });
    if (!res.ok) throw new Error('image ' + res.status);
    blobCache[mediaUrl] = URL.createObjectURL(await res.blob());
    return blobCache[mediaUrl];
  }

  // ============================================
  // CSS (values cloned from chat-widget.js's STYLE block)
  // ============================================
  const STYLE = `
  .pcmc-panel {
    position: fixed; bottom: 20px; right: 20px; z-index: ${CONFIG.panelZIndex};
    width: 380px; max-width: calc(100vw - 32px); height: 560px; max-height: calc(100vh - 40px);
    background: #fff; border-radius: 16px; box-shadow: 0 16px 48px rgba(16,33,75,0.28);
    display: flex; flex-direction: column; overflow: hidden;
    font-family: 'Sora', system-ui, sans-serif; color: #2c2416;
    animation: pcmcSlideUp 0.3s ease;
  }
  @keyframes pcmcSlideUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
  .pcmc-root { display: flex; flex-direction: column; height: 100%; min-height: 0; background: #fff;
    font-family: 'Sora', system-ui, sans-serif; color: #2c2416; }

  .pcmc-header {
    background: linear-gradient(135deg, #10214b, #1a2f5c); color: #fff;
    padding: 14px 16px; display: flex; align-items: center; gap: 10px; flex-shrink: 0;
  }
  .pcmc-header-text { flex: 1; min-width: 0; }
  .pcmc-header h3 { font-family: 'Cormorant Garamond', serif; font-weight: 700; font-size: 19px; margin: 0;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pcmc-header .pcmc-sub { font-size: 12px; color: rgba(255,255,255,0.65); margin-top: 2px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pcmc-icon-btn {
    width: 32px; height: 32px; border-radius: 50%; border: none; cursor: pointer; flex-shrink: 0;
    background: rgba(255,255,255,0.12); color: #fff; display: flex; align-items: center; justify-content: center;
    font-size: 14px; transition: background 0.15s ease;
  }
  .pcmc-icon-btn:hover { background: rgba(255,255,255,0.22); }

  .pcmc-messages { flex: 1; min-height: 0; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 4px; background: #fff; }
  .pcmc-hint { align-self: center; font-size: 11.5px; color: #7a6d5f; background: #f4f1ea; padding: 6px 12px; border-radius: 20px; margin-bottom: 8px; text-align: center; }
  .pcmc-notice { align-self: stretch; font-size: 12px; color: #7a6d5f; background: #fff8f2; border: 1px dashed rgba(237,118,36,0.25);
    border-radius: 10px; padding: 9px 12px; margin: 6px 0; text-align: center; }

  .pcmc-msg-row { display: flex; gap: 8px; max-width: 88%; margin-bottom: 2px; }
  .pcmc-msg-row.own { align-self: flex-end; flex-direction: row-reverse; }
  .pcmc-msg-row.other { align-self: flex-start; }
  .pcmc-msg-avatar {
    width: 26px; height: 26px; border-radius: 50%; flex-shrink: 0;
    background: #10214b; color: #d7bd88; font-size: 10px; font-weight: 700;
    display: flex; align-items: center; justify-content: center;
  }
  .pcmc-msg-col { min-width: 0; }
  .pcmc-msg-sender { font-size: 10.5px; font-weight: 600; color: #10214b; margin-bottom: 2px; }
  .pcmc-auto-tag { font-weight: 500; color: #7a6d5f; margin-left: 4px; }
  .pcmc-msg-bubble { border-radius: 14px; padding: 9px 13px; font-size: 13px; line-height: 1.5; word-wrap: break-word; overflow-wrap: anywhere; white-space: pre-wrap; }
  .pcmc-msg-row.own .pcmc-msg-bubble { background: #10214b; color: #fff; border-bottom-right-radius: 4px; }
  .pcmc-msg-row.other .pcmc-msg-bubble { background: #f4f1ea; color: #2c2416; border-bottom-left-radius: 4px; }
  .pcmc-msg-img { max-width: 220px; max-height: 260px; border-radius: 8px; display: block; cursor: pointer; background: rgba(16,33,75,0.06); min-height: 60px; min-width: 90px; }
  .pcmc-msg-img + .pcmc-msg-text { margin-top: 6px; display: block; }
  .pcmc-msg-meta { display: flex; align-items: center; gap: 6px; margin-top: 3px; font-size: 10px; color: #a89c8a; }
  .pcmc-msg-row.own .pcmc-msg-meta { justify-content: flex-end; }

  .pcmc-msg-bubble.pcmc-failed { background: #fef2f2 !important; color: #2c2416 !important; border: 1px solid rgba(239,68,68,0.3); }
  .pcmc-fail-row { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: #ef4444; white-space: normal; }
  .pcmc-retry-btn { border: none; background: #ef4444; color: #fff; border-radius: 6px; padding: 3px 8px; font-size: 10.5px; cursor: pointer;
    display: flex; align-items: center; gap: 4px; margin-left: auto; font-family: inherit; }
  .pcmc-retry-btn:hover { background: #dc2626; }

  .pcmc-composer { flex-shrink: 0; border-top: 1px solid rgba(16,33,75,0.08); padding: 10px 12px; background: #fff; }
  .pcmc-attach-row { display: flex; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
  .pcmc-attach-row:empty { display: none; }
  .pcmc-attach-chip { display: flex; align-items: center; gap: 6px; background: #f4f1ea; border-radius: 8px; padding: 5px 9px; font-size: 11px; color: #4a4030; }
  .pcmc-attach-chip .pcmc-chip-status { color: #7a6d5f; }
  .pcmc-attach-chip.uploading .pcmc-chip-status { color: #ED7624; }
  .pcmc-attach-chip.ready .pcmc-chip-status { color: #10b981; }
  .pcmc-attach-chip.failed .pcmc-chip-status { color: #ef4444; }
  .pcmc-attach-chip button { border: none; background: none; cursor: pointer; color: #a89c8a; font-size: 11px; }
  .pcmc-attach-thumb { width: 36px; height: 36px; object-fit: cover; border-radius: 6px; border: 1px solid rgba(16,33,75,0.1); flex-shrink: 0; }
  .pcmc-composer-input {
    display: block; width: 100%; box-sizing: border-box; resize: none; border: 1.5px solid rgba(16,33,75,0.14); border-radius: 14px;
    padding: 9px 14px; font-family: 'Sora', system-ui, sans-serif; font-size: 13px; line-height: 1.45; min-height: 38px; max-height: 120px;
  }
  .pcmc-composer-input:focus { outline: none; border-color: #ED7624; }
  .pcmc-composer-input:disabled { background: #f4f1ea; cursor: not-allowed; }
  /* Reserved insertion point for Task C3's gift-adoption checkbox (see buildComposer) */
  .pcmc-gift-slot { margin-top: 8px; }
  .pcmc-gift-slot:empty { display: none; }
  .pcmc-composer-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; }
  .pcmc-tool-btn { width: 34px; height: 34px; border-radius: 50%; border: none; background: none; cursor: pointer; color: #10214b; font-size: 15px;
    display: flex; align-items: center; justify-content: center; transition: background 0.15s ease; }
  .pcmc-tool-btn:hover { background: #f4f1ea; }
  .pcmc-tool-btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .pcmc-send-btn { width: 36px; height: 36px; border-radius: 50%; border: none; background: #ED7624; color: #fff; cursor: pointer; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center; font-size: 14px; }
  .pcmc-send-btn:disabled { background: #d7bd88; cursor: not-allowed; }
  .pcmc-error { font-size: 12px; color: #ef4444; margin-top: 6px; display: none; }
  .pcmc-error.show { display: block; }

  /* Inbox list */
  .pcmc-list { flex: 1; min-height: 0; overflow-y: auto; padding: 10px; display: flex; flex-direction: column; gap: 8px; background: #f9f7f2; }
  .pcmc-thread-card { display: flex; align-items: center; gap: 10px; padding: 11px 12px; border: 1.5px solid rgba(16,33,75,0.1); border-radius: 12px;
    background: #fff; cursor: pointer; text-align: left; width: 100%; font-family: inherit; transition: border-color 0.15s ease, background 0.15s ease; }
  .pcmc-thread-card:hover { border-color: #ED7624; }
  .pcmc-thread-card.unread { border-left: 3px solid #ED7624; background: #fff8f2; }
  .pcmc-thread-main { flex: 1; min-width: 0; }
  .pcmc-thread-name { font-weight: 600; font-size: 13px; color: #10214b; display: flex; justify-content: space-between; gap: 8px; }
  .pcmc-thread-time { font-weight: 400; font-size: 10.5px; color: #a89c8a; flex-shrink: 0; }
  .pcmc-thread-pet { font-size: 11px; color: #ED7624; margin-top: 1px; }
  .pcmc-thread-preview { font-size: 11.5px; color: #888; margin-top: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pcmc-unread-dot { width: 9px; height: 9px; border-radius: 50%; background: #ED7624; flex-shrink: 0; }
  .pcmc-closed-tag { font-size: 10px; color: #7a6d5f; background: #f4f1ea; border-radius: 10px; padding: 1px 7px; margin-left: 6px; }
  .pcmc-empty { margin: auto; text-align: center; color: #7a6d5f; font-size: 13px; padding: 24px; max-width: 260px; }
  .pcmc-empty i { font-size: 30px; color: #d7bd88; display: block; margin-bottom: 10px; }

  @media (max-width: 480px) {
    .pcmc-panel { inset: 0; width: 100%; max-width: 100%; height: 100%; max-height: 100%; border-radius: 0; }
  }
  @media (prefers-reduced-motion: reduce) { .pcmc-panel { animation: none; } }
  `;

  function injectStyle() {
    if (document.getElementById('pcmc-style')) return;
    const s = document.createElement('style');
    s.id = 'pcmc-style';
    s.textContent = STYLE;
    document.head.appendChild(s);
    // Same icon set the admin widget self-injects (Font Awesome 6.4.2), only if the page doesn't already have it.
    if (!document.querySelector('link[href*="font-awesome"], link[href*="fontawesome"]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.2/css/all.min.css';
      document.head.appendChild(l);
    }
  }

  // ============================================
  // EXTENSION POINT FOR TASK C3
  // ============================================
  const beforeSendHooks = [];

  // ============================================
  // CONVERSATION VIEW (shared by the compose panel and the inbox)
  // opts: { threadId|null, merchantId, petContext, title, subtitle, onBack, onClose, showAutoDraft }
  // Returns { root, destroy }.
  // ============================================
  function createConversation(opts) {
    const conv = {
      threadId: opts.threadId || null,
      lastMessageId: 0,
      status: 'active',
      pollTimer: null,
      pollInFlight: false,
      destroyed: false,
      pendingImageToken: null,
      uploading: false,
      names: { merchant: null, visitor: null },
    };

    const root = el('div', { class: 'pcmc-root' });

    // ── header ──
    const titleEl = el('h3', null, opts.title || 'Conversation');
    const subEl = el('div', { class: 'pcmc-sub' }, opts.subtitle || '');
    const header = el('div', { class: 'pcmc-header' });
    if (opts.onBack) {
      const back = el('button', { type: 'button', class: 'pcmc-icon-btn', title: 'Back to conversations', 'aria-label': 'Back to conversations' }, icon('fas fa-arrow-left'));
      back.addEventListener('click', opts.onBack);
      header.appendChild(back);
    }
    header.appendChild(el('div', { class: 'pcmc-header-text' }, [titleEl, subEl]));
    if (opts.onClose) {
      const close = el('button', { type: 'button', class: 'pcmc-icon-btn', title: 'Close', 'aria-label': 'Close' }, icon('fas fa-xmark'));
      close.addEventListener('click', opts.onClose);
      header.appendChild(close);
    }
    root.appendChild(header);

    // ── messages ──
    const messagesEl = el('div', { class: 'pcmc-messages', role: 'log', 'aria-live': 'polite' });
    root.appendChild(messagesEl);

    // ── composer ──
    const attachRowEl = el('div', { class: 'pcmc-attach-row' });
    const inputEl = el('textarea', { class: 'pcmc-composer-input', rows: '2', placeholder: 'Type a message...', 'aria-label': 'Message' });
    inputEl.addEventListener('input', autoGrow);

    // TASK-C5 START: named insertion point for Task C3's gift-adoption checkbox.
    // It sits immediately below the message field and above the send button,
    // and stays empty (display:none) until Task C3 writes into it.
    const giftSlot = el('div', { class: 'pcmc-gift-slot', 'data-merchant-contact': 'gift-check' });
    giftSlot.appendChild(document.createComment(' MERCHANT-CONTACT: gift-check '));
    // TASK-C5 END

    const imageInput = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', style: 'display:none' });
    const imageBtn = el('button', { type: 'button', class: 'pcmc-tool-btn', title: 'Attach an image', 'aria-label': 'Attach an image' }, icon('fas fa-image'));
    imageBtn.addEventListener('click', () => imageInput.click());
    imageInput.addEventListener('change', () => { const f = imageInput.files && imageInput.files[0]; imageInput.value = ''; if (f) attachImage(f); });
    const sendBtn = el('button', { type: 'button', class: 'pcmc-send-btn', title: 'Send', 'aria-label': 'Send message' }, icon('fas fa-paper-plane'));
    sendBtn.addEventListener('click', () => sendComposed());
    const errorEl = el('div', { class: 'pcmc-error', role: 'alert' });

    const composer = el('div', { class: 'pcmc-composer' }, [
      attachRowEl,
      inputEl,
      giftSlot,
      el('div', { class: 'pcmc-composer-row' }, [imageBtn, sendBtn]),
      errorEl,
      imageInput,
    ]);
    root.appendChild(composer);

    function autoGrow() { inputEl.style.height = 'auto'; inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px'; }
    function showError(msg) { errorEl.textContent = msg || ''; errorEl.classList.toggle('show', !!msg); }
    function updateSendState() { sendBtn.disabled = conv.uploading || conv.status !== 'active'; imageBtn.disabled = conv.status !== 'active'; }
    function isNearBottom() { return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 60; }
    function scrollToBottom() { messagesEl.scrollTop = messagesEl.scrollHeight; }

    // A closed thread (set by Task E2) keeps its history readable but takes no new messages.
    function applyStatus(status) {
      if (status === conv.status && composer.dataset.statusApplied) return;
      conv.status = status;
      composer.dataset.statusApplied = '1';
      const closed = status !== 'active';
      inputEl.disabled = closed;
      if (closed && !messagesEl.querySelector('.pcmc-closed-notice')) {
        messagesEl.appendChild(el('div', { class: 'pcmc-notice pcmc-closed-notice' }, 'This conversation is closed.'));
      }
      updateSendState();
    }

    // ── message rendering ──
    function renderMessage(msg) {
      const myType = session.principal ? session.principal.type : 'visitor';
      // Merchant-side messages include the merchant's own auto-replies (from_type 'bot').
      const own = myType === 'visitor' ? msg.from_type === 'visitor' : (msg.from_type === 'merchant' || msg.from_type === 'bot');
      const row = el('div', { class: 'pcmc-msg-row ' + (own ? 'own' : 'other') });
      row.dataset.messageId = msg.id;

      const senderName = msg.from_type === 'visitor' ? conv.names.visitor : conv.names.merchant;
      row.appendChild(el('div', { class: 'pcmc-msg-avatar', 'aria-hidden': 'true' }, initials(senderName)));

      const col = el('div', { class: 'pcmc-msg-col' });
      if (!own && senderName) {
        const sender = el('div', { class: 'pcmc-msg-sender' }, senderName);
        if (msg.from_type === 'bot') sender.appendChild(el('span', { class: 'pcmc-auto-tag' }, 'Auto-reply'));
        col.appendChild(sender);
      }
      const bubble = el('div', { class: 'pcmc-msg-bubble' });
      if (msg.msg_type === 'image' && msg.media_url) {
        const img = el('img', { class: 'pcmc-msg-img', alt: 'Attached image' });
        loadImageBlob(msg.media_url).then(url => {
          img.src = url;
          img.addEventListener('click', () => window.open(url, '_blank', 'noopener'));
          if (isNearBottomAfterImage) scrollToBottom();
        }).catch(() => { img.alt = 'Image unavailable'; });
        bubble.appendChild(img);
      }
      if (msg.body) bubble.appendChild(el('span', { class: 'pcmc-msg-text' }, msg.body));
      col.appendChild(bubble);
      col.appendChild(el('div', { class: 'pcmc-msg-meta' }, formatTime(msg.created_at)));
      row.appendChild(col);
      return row;
    }
    let isNearBottomAfterImage = true;

    // ── polling (cloned cadence from chat-widget.js) ──
    function stopPolling() { if (conv.pollTimer) { clearTimeout(conv.pollTimer); conv.pollTimer = null; } }
    function scheduleNextPoll() {
      if (conv.destroyed || !conv.threadId) return;
      conv.pollTimer = setTimeout(pollOnce, tabFocused ? CONFIG.pollIntervalFocused : CONFIG.pollIntervalBlurred);
    }
    async function pollOnce() {
      stopPolling();
      if (conv.destroyed || !conv.threadId || conv.pollInFlight) { scheduleNextPoll(); return; }
      conv.pollInFlight = true;
      try {
        const json = await api('merchant-chat-poll.php', { params: { threadId: conv.threadId, lastMessageId: conv.lastMessageId } });
        if (conv.destroyed) return;
        if (json.success) {
          conv.names.merchant = json.merchantName || conv.names.merchant;
          conv.names.visitor = json.visitorName || conv.names.visitor;
          handlePoll(json);
        } else if (json._status === 403 || json._status === 404) {
          showError('You no longer have access to this conversation.');
          conv.pollInFlight = false;
          return; // stop polling for good
        }
      } catch (e) { /* transient network error: try again on the next tick */ }
      conv.pollInFlight = false;
      scheduleNextPoll();
    }
    function handlePoll(json) {
      const stick = isNearBottom();
      isNearBottomAfterImage = stick;
      (json.messages || []).forEach(m => {
        if (messagesEl.querySelector('[data-message-id="' + m.id + '"]')) return; // never render a message twice
        const closedNotice = messagesEl.querySelector('.pcmc-closed-notice');
        const node = renderMessage(m);
        if (closedNotice) messagesEl.insertBefore(node, closedNotice); else messagesEl.appendChild(node);
        conv.lastMessageId = Math.max(conv.lastMessageId, m.id);
      });
      applyStatus(json.status);
      if (stick) scrollToBottom();
    }

    // ── attach one image: stage immediately, show a chip, block Send until ready ──
    async function attachImage(file) {
      showError('');
      if (file.size > CONFIG.maxImageBytes) { showError('That image is too large (max ' + Math.round(CONFIG.maxImageBytes / 1048576) + 'MB).'); return; }
      // ONE image per message: attaching again replaces the previous one.
      attachRowEl.innerHTML = '';
      conv.pendingImageToken = null;

      const status = el('span', { class: 'pcmc-chip-status' }, 'Uploading...');
      const thumb = el('img', { class: 'pcmc-attach-thumb', alt: '' });
      const objUrl = URL.createObjectURL(file);
      thumb.src = objUrl;
      thumb.onload = () => URL.revokeObjectURL(objUrl);
      const removeBtn = el('button', { type: 'button', 'aria-label': 'Remove image' }, icon('fas fa-xmark'));
      const chip = el('div', { class: 'pcmc-attach-chip uploading' }, [thumb, el('span', null, file.name.length > 18 ? file.name.slice(0, 15) + '...' : file.name), status, removeBtn]);
      attachRowEl.appendChild(chip);

      let removed = false;
      removeBtn.addEventListener('click', () => {
        removed = true;
        chip.remove();
        conv.pendingImageToken = null;
        if (conv.uploading) { conv.uploading = false; updateSendState(); }
      });

      conv.uploading = true;
      updateSendState();
      try {
        const fd = new FormData();
        fd.append('file', file);
        const json = await api('merchant-chat-upload-image.php', { method: 'POST', form: fd });
        if (removed) return;
        conv.uploading = false;
        if (json.success) {
          conv.pendingImageToken = json.token;
          chip.classList.replace('uploading', 'ready');
          status.textContent = 'Ready';
        } else {
          chip.classList.replace('uploading', 'failed');
          status.textContent = json.error || 'Failed';
        }
      } catch (e) {
        if (removed) return;
        conv.uploading = false;
        chip.classList.replace('uploading', 'failed');
        status.textContent = 'Failed';
      }
      updateSendState();
    }

    // ── send (with retry-on-failure, cloned from chat-widget.js) ──
    async function sendComposed(retryPayload) {
      const isRetry = !!(retryPayload && typeof retryPayload === 'object' && !(retryPayload instanceof Event) && retryPayload.idempotencyKey);
      let payload;
      if (isRetry) {
        payload = retryPayload;
      } else {
        const text = inputEl.value.trim();
        if (!text && !conv.pendingImageToken) return;
        if (conv.uploading || conv.status !== 'active') return;
        payload = { text, imageToken: conv.pendingImageToken || '', idempotencyKey: uuid() };
        if (conv.threadId) payload.threadId = conv.threadId;
        else if (opts.merchantId) {
          payload.merchantId = opts.merchantId;
          const pc = opts.petContext || {};
          payload.petId = pc.petId || ''; payload.petName = pc.petName || ''; payload.petSpecies = pc.petSpecies || '';
        }
        // Task C3 (and any other extension) can adjust or veto the send here.
        for (const hook of beforeSendHooks) {
          const r = hook(payload, { threadId: conv.threadId, isFirstMessage: !conv.threadId });
          if (r === false) return;
          if (r && r.error) { showError(r.error); return; }
        }
      }
      showError('');
      sendBtn.disabled = true;
      try {
        const json = await api('merchant-chat-send.php', { method: 'POST', json: payload });
        if (json.success) {
          if (!isRetry) {
            inputEl.value = ''; autoGrow();
            attachRowEl.innerHTML = '';
            conv.pendingImageToken = null;
          }
          document.querySelectorAll('[data-failed-key="' + payload.idempotencyKey + '"]').forEach(n => n.remove());
          if (!conv.threadId && json.threadId) {
            conv.threadId = json.threadId; // the thread now exists; polling begins
            if (opts.onThreadCreated) opts.onThreadCreated(json.threadId);
          }
          pollOnce();
        } else if (json.code === 'closed') {
          applyStatus('closed');
        } else if (json.code === 'login') {
          promptLogin('Sign up or log in to message this merchant');
        } else {
          showFailedBubble(payload, json.error || 'Could not send');
        }
      } catch (e) {
        showFailedBubble(payload, 'Network error');
      }
      updateSendState();
    }

    function showFailedBubble(payload, errorText) {
      document.querySelectorAll('[data-failed-key="' + payload.idempotencyKey + '"]').forEach(n => n.remove());
      const row = el('div', { class: 'pcmc-msg-row own' });
      row.dataset.failedKey = payload.idempotencyKey;
      const bubble = el('div', { class: 'pcmc-msg-bubble pcmc-failed' });
      bubble.appendChild(el('div', null, payload.text || '(image)'));
      const retry = el('button', { type: 'button', class: 'pcmc-retry-btn' }, [icon('fas fa-rotate-right'), ' Retry']);
      retry.addEventListener('click', () => { row.remove(); sendComposed(payload); });
      bubble.appendChild(el('div', { class: 'pcmc-fail-row' }, [icon('fas fa-triangle-exclamation'), el('span', null, 'Not sent: ' + errorText), retry]));
      row.appendChild(el('div', { class: 'pcmc-msg-col' }, bubble));
      messagesEl.appendChild(row);
      scrollToBottom();
    }

    // ── startup ──
    updateSendState();
    (async function init() {
      try {
        if (!conv.threadId && opts.merchantId) {
          // Compose mode: ask the server for an existing thread and the first-enquiry auto-draft.
          const pc = opts.petContext || {};
          const json = await api('merchant-chat-start.php', { method: 'POST', json: { merchantId: opts.merchantId, petId: pc.petId || '', petName: pc.petName || '', petSpecies: pc.petSpecies || '' } });
          if (conv.destroyed) return;
          if (json.success) {
            if (json.threadId) {
              conv.threadId = json.threadId; // an existing conversation with this merchant: show its history
            } else if (json.autoDraft) {
              // The draft goes into the message box, visibly, and is only sent when the visitor presses Send.
              inputEl.value = json.autoDraft; autoGrow();
              messagesEl.appendChild(el('div', { class: 'pcmc-hint' }, 'Pre-filled from this listing. Edit it before sending.'));
            }
          } else if (json._status === 404) {
            showError('This merchant could not be found.');
          } else {
            showError(json.error || 'Could not open the conversation.');
          }
        }
      } catch (e) {
        if (e.code === 'login') { promptLogin('Sign up or log in to message this merchant'); showError('Please log in to send a message.'); }
        else showError('Could not connect. Please try again.');
      }
      if (conv.threadId) pollOnce();
      inputEl.focus({ preventScroll: true });
    })();

    return {
      root,
      destroy() { conv.destroyed = true; stopPolling(); },
    };
  }

  // ============================================
  // COMPOSE PANEL (visitor's "Message this merchant")
  // ============================================
  let composePanel = null;

  function closeCompose() {
    if (!composePanel) return;
    composePanel.conv.destroy();
    composePanel.node.remove();
    composePanel = null;
  }

  function openCompose(o) {
    o = o || {};
    injectStyle();
    closeCompose();
    const pet = [o.petName, o.petSpecies].filter(Boolean).join(', ');
    const conv = createConversation({
      threadId: null,
      merchantId: Number(o.merchantId) || 0,
      petContext: { petId: o.petId || '', petName: o.petName || '', petSpecies: o.petSpecies || '' },
      title: o.merchantName || 'Message this merchant',
      subtitle: pet ? 'About ' + pet : '',
      onClose: closeCompose,
    });
    const node = el('div', { class: 'pcmc-panel', role: 'dialog', 'aria-label': 'Message this merchant' }, conv.root);
    document.body.appendChild(node);
    composePanel = { node, conv };
    // Escape closes the panel.
    node.addEventListener('keydown', e => { if (e.key === 'Escape') closeCompose(); });
  }

  // ============================================
  // INBOX (thread list + conversation), for visitors and merchants
  // ============================================
  function mountInbox(container) {
    injectStyle();
    container.innerHTML = '';
    const state = { timer: null, activeConv: null, destroyed: false };
    const root = el('div', { class: 'pcmc-root' });
    container.appendChild(root);

    function stop() { if (state.timer) { clearTimeout(state.timer); state.timer = null; } }

    function renderList(json) {
      root.innerHTML = '';
      root.appendChild(el('div', { class: 'pcmc-header' }, el('div', { class: 'pcmc-header-text' }, [
        el('h3', null, 'Messages'),
        el('div', { class: 'pcmc-sub' }, json.unreadCount ? json.unreadCount + ' unread' : 'All caught up'),
      ])));
      const list = el('div', { class: 'pcmc-list' });
      if (!json.threads.length) {
        list.appendChild(el('div', { class: 'pcmc-empty' }, [icon('fas fa-paw'), 'No conversations yet. When someone messages about a listing, it will show up here.']));
      }
      json.threads.forEach(t => {
        const name = el('div', { class: 'pcmc-thread-name' }, [
          el('span', null, t.counterpart.name || (t.counterpart.type === 'merchant' ? 'Merchant' : 'Visitor')),
          el('span', { class: 'pcmc-thread-time' }, formatListTime(t.lastActivityAt)),
        ]);
        if (t.status !== 'active') name.firstChild.appendChild(el('span', { class: 'pcmc-closed-tag' }, 'Closed'));
        const main = el('div', { class: 'pcmc-thread-main' }, [name]);
        if (t.pet) main.appendChild(el('div', { class: 'pcmc-thread-pet' }, [t.pet.name, t.pet.species].filter(Boolean).join(', ') || ('Listing ' + t.pet.id)));
        main.appendChild(el('div', { class: 'pcmc-thread-preview' }, t.preview || ''));
        const card = el('button', { type: 'button', class: 'pcmc-thread-card' + (t.unread ? ' unread' : '') }, [main]);
        if (t.unread) card.appendChild(el('span', { class: 'pcmc-unread-dot', title: 'Unread', 'aria-label': 'Unread' }));
        card.addEventListener('click', () => openThread(t));
        list.appendChild(card);
      });
      root.appendChild(list);
    }

    async function refresh() {
      stop();
      if (state.destroyed || state.activeConv) return;
      try {
        const json = await api('merchant-chat-threads.php');
        if (state.destroyed || state.activeConv) return;
        if (json.success) renderList(json);
        else root.appendChild(el('div', { class: 'pcmc-notice' }, json.error || 'Could not load messages.'));
      } catch (e) {
        if (e.code === 'login') { promptLogin('Sign up or log in to see your messages'); root.innerHTML = ''; root.appendChild(el('div', { class: 'pcmc-empty' }, [icon('fas fa-lock'), 'Please log in to see your messages.'])); return; }
      }
      state.timer = setTimeout(refresh, CONFIG.inboxPollInterval);
    }

    function openThread(t) {
      stop();
      const pet = t.pet ? [t.pet.name, t.pet.species].filter(Boolean).join(', ') : '';
      const conv = createConversation({
        threadId: t.threadId,
        title: t.counterpart.name || 'Conversation',
        subtitle: pet ? 'About ' + pet : '',
        onBack: () => { conv.destroy(); state.activeConv = null; refresh(); },
      });
      state.activeConv = conv;
      root.innerHTML = '';
      root.appendChild(conv.root);
    }

    refresh();
    return { destroy() { state.destroyed = true; stop(); if (state.activeConv) state.activeConv.destroy(); } };
  }

  // ============================================
  // PUBLIC API
  // ============================================
  window.PCMerchantChat = {
    configure(o) { if (o && typeof o.apiBase === 'string') CONFIG.apiBase = o.apiBase.endsWith('/') ? o.apiBase : o.apiBase + '/'; },
    openCompose,
    closeCompose,
    mountInbox,
    onBeforeSend(fn) { if (typeof fn === 'function') beforeSendHooks.push(fn); },
    async getUnreadCount() { try { const j = await api('merchant-chat-threads.php', { params: { limit: 1 } }); return j.success ? j.unreadCount : 0; } catch (e) { return 0; } },
    async endSession() {
      try { await fetch(CONFIG.apiBase + 'merchant-chat-session.php', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Merchant-Chat-Token': session.token || '' }, body: JSON.stringify({ action: 'end' }) }); } catch (e) { /* ignore */ }
      saveToken(null); session.principal = null;
    },
  };

  /* TASK-C5 END */
})();
