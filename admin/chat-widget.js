/**
 * chat-widget.js
 *
 * Single drop-in script for the P2P live chat widget (Tier 1 item 21).
 * Include with one <script> tag on any page; it injects its own CSS and
 * HTML, and works unmodified everywhere.
 *
 * This file owns:
 *  - The launcher panel (Section 1): explanatory text + "Chat by Email" /
 *    "Chat Live" buttons, with seamless AJAX swapping between the two —
 *    no page navigation, no reload.
 *  - "Chat by Email": renders its own self-contained copy of the Contact &
 *    Support form directly inside this panel and submits to the existing
 *    contact form upload/handler endpoints. It never loads /contact-us/.
 *  - "Chat Live": the full live chat experience (pre-chat gate, composer,
 *    polling, drafts, MediaRecorder voice, grouped multi-media send,
 *    persistence across navigation).
 *
 * Logs to window.dlog when present (the admin dashboard's global
 * debugger) and safely no-ops everywhere else — this script runs on
 * public pages where that debugger does not exist.
 */

(function () {
  'use strict';

  /* Avoid injecting a second set of floating widgets when this page is
     embedded by another site or application. */
  try {
    if (window.self !== window.top) {
      return;
    }
  } catch (e) {
    return;
  }

  // ============================================
  // CONFIG
  // ============================================
  const CONFIG = {
    apiBase: '/admin/',        // all chat PHP endpoints live in /admin/ alongside admin-dashboard.html
    pollIntervalFocused: 2500,   // 2-3s while tab focused and chat open
    // CHAT-ISSUES TASK-8A (Claude), issue 64
    pollIntervalClosed: 15000,   // panel closed: unread count only
    pollIntervalHidden: 60000,   // browser tab hidden
    maxMessageChars: 4000,       // CHAT-ISSUES TASK-8B (Claude): same as CHAT_MESSAGE_MAX_CHARS
    typingPingInterval: 3000,
    draftDebounceMs: 10000,      // Tier 1 item 14 — 10 second "stopped typing" debounce
    // editDeleteWindowMinutes removed — edit/delete is unlimited (no time restriction), per decision
    storageKeyChatId: 'pc_chat_active_id',
    storageKeyLastMsg: 'pc_chat_last_msg_id',
    /* TASK-1 START — session-token persistence key, same localStorage
       pattern as the other pc_chat_* keys above. */
    storageKeyToken: 'pc_chat_session_token',
    /* TASK-1 END */
    storageKeyDraftUuid: 'pc_chat_draft_uuid', // pre-thread temporary draft key, Section 4
  };
  // ============================================
  // AP4-TASK-3 START — Chat Language Preference
  // Mirrors chat-config.php's CHAT_SUPPORTED_LANGUAGES exactly (same keys,
  // same native-name values). Kept as a plain object here rather than
  // fetched from the server, matching how CHAT_REASONS' labels are already
  // hardcoded client-side in this file (see the pre-chat reason dropdown) —
  // one shared editable source of truth per side, not a network round trip
  // just to render a picker.
  // ============================================
  const SUPPORTED_LANGUAGES = {
    en: 'English',
    es: 'Español',
    fr: 'Français',
    de: 'Deutsch',
    pt: 'Português',
    it: 'Italiano',
    'zh-Hans': '中文（简体）',
    ja: '日本語',
    ko: '한국어',
    ar: 'العربية',
    hi: 'हिन्दी',
    vi: 'Tiếng Việt',
    tl: 'Filipino',
    ru: 'Русский',
  };
  const DEFAULT_LANGUAGE = 'en';
  const LANGUAGE_STORAGE_KEY = 'pc_chat_preferred_language'; // last explicit customer choice, this browser only

  // CHAT-ISSUES TASK-11 (Claude) START, issues 16, 26, 54.
  // One notice for the start screen and the options sheet. No translation is promised.
  const LANGUAGE_NOTICE = 'We always try our absolute best to provide ease of communications to our users of all nationalities, ' +
    'however on some occasions during peak hours we might have mostly English speaking customer care on standby.';
  let pcwLangSeq = 0;               // bumps on every pick, so older save or poll replies are ignored
  let pcwLangSaving = 0;            // saves still waiting for the server
  let pcwSyncLanguagePicker = null; // set by buildOptionsSheet()
  // CHAT-ISSUES TASK-11 (Claude) END

  // Resolves the language to pre-select in the picker, in priority order:
  //  1. This browser's own last explicit choice (LANGUAGE_STORAGE_KEY) — a
  //     returning customer's own prior pick always wins over re-detecting.
  //  2. The sitewide Settings Widget's saved preference, per the Shared Data
  //     Contract: JSON.parse(localStorage.getItem('preferences')).lang —
  //     guarded against a missing/malformed key so this never throws.
  //  3. The browser's own reported language (navigator.language), reduced to
  //     a supported code — 'zh-Hant'/'zh-TW'/bare 'zh' all resolve to
  //     'zh-Hans' since Traditional Chinese isn't separately offered.
  //  4. CHAT_DEFAULT_LANGUAGE (English) if nothing above matched.
  function resolveDefaultLanguage() {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored && SUPPORTED_LANGUAGES[stored]) return stored;

    try {
      const sitePrefs = JSON.parse(localStorage.getItem('preferences') || '{}');
      if (sitePrefs && sitePrefs.lang && SUPPORTED_LANGUAGES[sitePrefs.lang]) {
        return sitePrefs.lang;
      }
    } catch (e) {
      // malformed 'preferences' value — fall through to browser detection
    }

    const browserLang = (navigator.language || '').toLowerCase();
    if (browserLang.startsWith('zh')) return 'zh-Hans';
    const shortCode = browserLang.split('-')[0];
    if (SUPPORTED_LANGUAGES[shortCode]) return shortCode;

    return DEFAULT_LANGUAGE;
  }
  // AP4-TASK-3 END

  function dlog(msg, level) {
    if (typeof window.dlog === 'function') {
      window.dlog('Chat widget: ' + msg, level || 'info');
    }
  }

  // ============================================
  // STATE
  // ============================================
  const state = {
    panelOpen: false,
    mode: null,           // 'launcher' | 'email' | 'live'
    chatId: null,
    /* TASK-1 START — the session token issued by chat-start.php for
       state.chatId. Required by the backend (this task) on every
       subsequent read/write call for an existing thread — see
       includes/chat-auth.php. Set once by openLiveThread()/
       resumeStoredChat() and read automatically by apiGet()/apiPost()
       below, so individual call sites below don't each need to remember
       to attach it by hand. */
    sessionToken: null,
    /* TASK-1 END */
    fullName: null,
    email: null,
    status: null,          // waiting | active | done
    lastMessageId: 0,
    lastEventId: 0,
    pollTimer: null,
    pollInFlight: false,
    // CHAT-ISSUES TASK-8A (Claude): generation counters drop replies to outdated requests.
    pollGen: 0,
    peekTimer: null,
    peekGen: 0,
    peekSeen: false,
    peekDeadToken: null,   // a token the server has refused is not asked about again
    sending: false,        // CHAT-ISSUES TASK-8B (Claude): one new message at a time
    activeUploadCount: 0,  // drives the beforeunload warning (Tier 1 item 13)
    unreadCount: 0,        // drives the launcher button badge while panel is closed
    composer: {
      text: '',
      imageTokens: [],     // up to 10 image tokens
      audioToken: null,
      videoTokens: [],     // up to 5 video tokens
      uploadingCount: 0,   // count of active uploads (not boolean, multiple can upload simultaneously)
    },
    draftTimer: null,
    draftKey: null,        // real chatId once a thread exists, else the temp UUID
    preferredLanguage: null, // AP4-TASK-3 — set once the pre-chat gate resolves/submits it
  };

  // ============================================
  // SMALL UTILITIES
  // ============================================
  function uuid() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  // CHAT-ISSUES TASK-10E (Claude) START, issue 17: inline SVG icons; no icon font is loaded.
  // Later tasks: use pcwIcon(name) for an element or pcwIconHtml(name) inside an HTML string.
  // Font Awesome classes will NOT render; add the drawing to PCW_ICONS instead.
  // Drawings are from Lucide (ISC licence, lucide.dev).
  const PCW_ICONS = {
    'ellipsis-vertical': '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>',
    'times': '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    'bell': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    'universal-access': '<circle cx="12" cy="5" r="1"/><path d="m9 20 3-6 3 6"/><path d="m6 8 6 2 6-2"/><path d="M12 10v4"/>',
    'chevron-down': '<path d="m6 9 6 6 6-6"/>',
    'text-height': '<path d="M21 14h-5"/><path d="M16 16v-3.5a2.5 2.5 0 0 1 5 0V16"/><path d="M4.5 13h6"/><path d="m3 16 4.5-9 4.5 9"/>',
    'adjust': '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z"/>',
    'volume-up': '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
    'hand-pointer': '<path d="M22 14a8 8 0 0 1-8 8"/><path d="M18 11v-1a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V9a2 2 0 0 0-2-2a2 2 0 0 0-2 2v1"/><path d="M10 9.5V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v10"/><path d="M18 11a2 2 0 1 1 4 0v3a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
    'lock': '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    'rotate-left': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    'rotate-right': '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
    'hourglass': '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>',
    'bolt': '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    'language': '<path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/>',
    'envelope': '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    'comments': '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>',
    'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    'upload': '<path d="M12 13v8"/><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="m8 17 4-4 4 4"/>',
    'link': '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    'verified': '<path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/>',
    'pen': '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
    'trash': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    'spinner': '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
    'file': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    'copy': '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'image': '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
    'video': '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    'microphone': '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    'send': '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
    'warning': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    'face-tired': '<circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><path d="M7.5 8 10 9"/><path d="m14 9 2.5-1"/><path d="M9 10h.01"/><path d="M15 10h.01"/>',
    'face-frown': '<circle cx="12" cy="12" r="10"/><path d="M16 16s-1.5-2-4-2-4 2-4 2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
    'face-meh': '<circle cx="12" cy="12" r="10"/><line x1="8" x2="16" y1="15" y2="15"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
    'face-smile': '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
    'face-grin': '<circle cx="12" cy="12" r="10"/><path d="M18 13a6 6 0 0 1-6 5 6 6 0 0 1-6-5h12Z"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/>',
  };
  function pcwIconHtml(name, className, style) {
    return '<svg class="pcw-icon' + (className ? ' ' + className : '') + '"' + (style ? ' style="' + style + '"' : '') +
      ' viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2"' +
      ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (PCW_ICONS[name] || '') + '</svg>';
  }
  function pcwIcon(name, className, style) {
    const holder = document.createElement('span');
    holder.innerHTML = pcwIconHtml(name, className, style);
    return holder.firstChild;
  }
  // CHAT-ISSUES TASK-10E (Claude) END

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else node.setAttribute(k, attrs[k]);
      }
    }
    if (children) {
      (Array.isArray(children) ? children : [children]).forEach(c => {
        if (typeof c === 'string') node.appendChild(document.createTextNode(c));
        else if (c) node.appendChild(c);
      });
    }
    return node;
  }

  // CHAT-ISSUES TASK-3 (Claude), issue 48: every chat request goes through here, so a 401 for
  // the current session is noticed wherever it happens. Replies for an older token are ignored.
  async function pcwFetch(url, options) {
    const chatId = state.chatId;
    const token = state.sessionToken;
    const res = await fetch(url, options);
    // CHAT-ISSUES TASK-6B (Claude): 423 means the server has locked this chat.
    if (res.status === 423 && token) pcwOnChatLocked(chatId, token);
    if (res.status === 401 && token) {
      res.clone().json().then(body => {
        if (body && (body.code === 'SESSION_REQUIRED' || body.reason === 'auth_required')) {
          pcwOnSessionRejected(chatId, token);
        }
      }).catch(() => {});
    }
    return res;
  }

  async function apiGet(endpoint, params) {
    const merged = state.sessionToken ? Object.assign({ sessionToken: state.sessionToken }, params) : (params || {});
    const qs = new URLSearchParams(merged).toString();
    const res = await pcwFetch(CONFIG.apiBase + endpoint + (qs ? '?' + qs : ''));
    return res.json();
  }

  async function apiPost(endpoint, body) {
    const merged = state.sessionToken ? Object.assign({ sessionToken: state.sessionToken }, body) : (body || {});
    const res = await pcwFetch(CONFIG.apiBase + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(merged),
    });
    return res.json();
  }

  function initials(name) {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str == null ? '' : String(str);
    return div.innerHTML;
  }

  // ============================================
  // CSS — design tokens match contact-us.html exactly, no new identity invented
  // ============================================
  const STYLE = `
  .pcw-launcher-btn {
    position: fixed; bottom: 20px; inset-inline-end: 20px; z-index: 9998;
    width: 56px; height: 56px; border-radius: 50%;
    background: linear-gradient(135deg, #10214b, #1a2f5c);
    border: 3px solid #d7bd88; color: #fff; cursor: pointer;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 6px 20px rgba(16,33,75,0.35);
    touch-action: none;
    opacity: var(--pc-a11y-icon-opacity, 1);
  }
  body[data-pcw-vzone="top"] .pcw-launcher-btn { top: 84px; bottom: auto; }
  body[data-pcw-vzone="middle"] .pcw-launcher-btn { top: 50%; bottom: auto; margin-top: -30px; }
  body[data-pcw-hside="left"] .pcw-launcher-btn { left: 20px; right: auto; }
  /* Right-to-left pages: inset-inline-end means left there, so "right" needs its own physical rule. */
  [dir="rtl"] body[data-pcw-hside="right"] .pcw-launcher-btn { right: 20px; left: auto; }
  @media (min-width: 481px) {
    body[data-pcw-vzone="top"] .pcw-panel { top: 160px; bottom: auto; max-height: calc(100vh - 168px); }
    body[data-pcw-vzone="middle"] .pcw-panel { top: 50%; bottom: auto; transform: translateY(-50%); }
    body[data-pcw-hside="left"] .pcw-panel { left: 20px; right: auto; }
    [dir="rtl"] body[data-pcw-hside="right"] .pcw-panel { right: 20px; left: auto; }
  }
  .pcw-launcher-btn .pcw-badge {
    position: absolute; top: -4px; inset-inline-end: -4px; min-width: 20px; height: 20px;
    border-radius: 10px; background: #ED7624; color: #10214b; font-size: 12px;
    font-weight: 700; display: none; align-items: center; justify-content: center;
    padding: 0 5px; font-family: 'Sora', system-ui, sans-serif; border: 2px solid #fff;
  }
  .pcw-launcher-btn .pcw-badge.show { display: flex; }
  .pcw-launcher-btn .pcw-active-dot {
    position: absolute; bottom: 2px; inset-inline-end: 2px; width: 12px; height: 12px;
    border-radius: 50%; background: #10b981; border: 2px solid #fff; display: none;
  }
  .pcw-launcher-btn .pcw-active-dot.show { display: block; }

  .pcw-backdrop {
    position: fixed; inset: 0; background: rgba(16,33,75,0.35);
    opacity: 0; visibility: hidden; transition: opacity 0.3s ease;
    z-index: 9998;
  }
  .pcw-backdrop.show { opacity: 1; visibility: visible; }

  .pcw-powered-by img { display: inline-block !important; height: 14px; width: auto; vertical-align: -3px; margin: 0 0 0 5px; }
  .pcw-powered-by {
    flex-shrink: 0; text-align: center; padding: 6px 0 10px;
    font-size: 12px; color: #6b5f52; font-family: 'Sora', system-ui, sans-serif;
  }

  .pcw-sheet-backdrop {
    position: absolute; inset: 0; background: rgba(0,0,0,0.4);
    opacity: 0; visibility: hidden; transition: opacity 0.3s ease; z-index: 10001;
    border-radius: inherit;
  }
  .pcw-sheet-backdrop.show { opacity: 1; visibility: visible; }

  .pcw-options-sheet {
    position: absolute; inset-inline-start: 0; inset-inline-end: 0; bottom: 0;
    background: #121212; border-radius: 16px 16px 0 0; z-index: 10002;
    max-height: 82%; display: flex; flex-direction: column;
    transform: translateY(100%);
    transition: transform 0.35s cubic-bezier(.32,.72,0,1);
    box-shadow: 0 -8px 32px rgba(0,0,0,0.4);
  }
  .pcw-options-sheet.open { transform: translateY(0); }
  /* CHAT-ISSUES TASK-7B (Claude), issue 39: a closed sheet is not focusable or read out. */
  .pcw-options-sheet { visibility: hidden; transition: transform 0.35s cubic-bezier(.32,.72,0,1), visibility 0s linear 0.35s; }
  .pcw-options-sheet.open { visibility: visible; transition: transform 0.35s cubic-bezier(.32,.72,0,1), visibility 0s; }
  /* CHAT-ISSUES TASK-7A (Claude), issue 4: the handle and header always drag the sheet. */
  .pcw-options-sheet .pcw-sheet-handle, .pcw-options-sheet .pcw-sheet-header { touch-action: none; cursor: grab; user-select: none; -webkit-user-select: none; }
  .pcw-sheet-handle { width: 36px; height: 4px; background: rgba(255,255,255,0.25); border-radius: 4px; margin: 9px auto 0; flex-shrink: 0; }
  .pcw-sheet-header { display: flex; align-items: center; justify-content: space-between; padding: 12px 18px 6px; flex-shrink: 0; }
  .pcw-sheet-header h3 { font-family: 'Sora', system-ui, sans-serif; font-size: 16px; color: #fff; font-weight: 700; margin: 0; }
  .pcw-sheet-close { background: none; border: none; color: #fff; font-size: 20px; line-height: 1; cursor: pointer; padding: 4px 8px; opacity: 0.8; }
  .pcw-sheet-close:hover { opacity: 1; }
  .pcw-sheet-body { overflow-y: auto; overscroll-behavior: contain; padding: 6px 18px 18px; flex: 1; min-height: 0; }

  .pcw-option-row { display: flex; align-items: center; gap: 12px; padding: 13px 4px; border-bottom: 1px solid rgba(255,255,255,0.07); }
  /* CHAT-ISSUES TASK-7B (Claude): rows that act are real buttons. */
  button.pcw-option-row {
    width: 100%; margin: 0; background: none; border: 0; border-bottom: 1px solid rgba(255,255,255,0.07);
    font: inherit; color: inherit; text-align: start;
  }
  .pcw-sheet-body > .pcw-option-row:last-child { border-bottom: none; }
  .pcw-panel .pcw-option-row:focus-visible, .pcw-panel .pcw-dropdown-item:focus-visible { outline: 2px solid #ED7624; outline-offset: -2px; }
  .pcw-panel .pcw-toggle-switch:focus-visible, .pcw-panel .pcw-dropdown-trigger:focus-visible, .pcw-panel .pcw-sheet-close:focus-visible,
  .pcw-panel .pcw-a11y-icon-btn:focus-visible, .pcw-panel .pcw-lock-delay-chip:focus-visible,
  .pcw-panel .pcw-pin-actions button:focus-visible { outline: 2px solid #ED7624; outline-offset: 2px; }
  .pcw-option-clickable { cursor: pointer; }
  .pcw-option-clickable:hover { background: rgba(255,255,255,0.04); border-radius: 8px; }
  .pcw-option-icon {
    width: 34px; height: 34px; border-radius: 50%; background: rgba(237,118,36,0.15);
    color: #ED7624; display: flex; align-items: center; justify-content: center; font-size: 14px; flex-shrink: 0;
  }
  .pcw-option-label { flex: 1; color: #e5e5e5; font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; }
  .pcw-option-chevron { color: rgba(255,255,255,0.4); font-size: 12px; transition: transform 0.2s ease; }
  .pcw-option-row.open .pcw-option-chevron { transform: rotate(180deg); }

  .pcw-toggle-switch {
    width: 42px; height: 24px; border-radius: 999px; border: none; background: rgba(255,255,255,0.15);
    cursor: pointer; position: relative; flex-shrink: 0; transition: background 0.2s ease;
  }
  .pcw-toggle-switch::after {
    content: ''; position: absolute; top: 2px; inset-inline-start: 2px; width: 20px; height: 20px;
    border-radius: 50%; background: #fff; transition: transform 0.2s ease;
  }
  .pcw-toggle-switch.on { background: #ED7624; }
  .pcw-toggle-switch.on::after { transform: translateX(18px); }

  /* CHAT-ISSUES TASK-7A (Claude), issue 2: open panels take the height of their content.
     A closed panel is display:none, so nothing in it can be focused. */
  .pcw-accessibility-panel { display: none; gap: 10px; }
  .pcw-accessibility-panel.open { display: flex; margin-top: 10px; padding-bottom: 4px; animation: pcwFadeIn 0.2s ease; }
  .pcw-pin-panel { display: none; flex-direction: column; gap: 10px; }
  .pcw-pin-panel.open { display: flex; margin-top: 10px; padding-bottom: 6px; animation: pcwFadeIn 0.2s ease; }
  @keyframes pcwFadeIn { from { opacity: 0; } to { opacity: 1; } }
  .pcw-pin-panel input {
    width: 100%; box-sizing: border-box; padding: 9px 11px; border-radius: 8px;
    border: 1.5px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.04);
    color: #e5e5e5; font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; letter-spacing: 2px;
  }
  .pcw-pin-panel input:focus { outline: none; border-color: #ED7624; }
  .pcw-pin-panel input::placeholder { color: #b8ada0; } /* CHAT-ISSUES TASK-10C (Claude) */
  .pcw-pin-panel .pcw-pin-msg { font-size: 12px; color: #b8ada0; }
  .pcw-pin-panel .pcw-pin-msg.error { color: #ef4444; }
  .pcw-pin-panel .pcw-pin-msg.success { color: #4ade80; }
  .pcw-pin-panel .pcw-pin-actions { display: flex; gap: 8px; }
  .pcw-pin-panel .pcw-pin-actions button {
    flex: 1; padding: 8px 10px; border-radius: 8px; border: none; cursor: pointer;
    font-family: 'Sora', system-ui, sans-serif; font-size: 12.5px;
  }
  .pcw-pin-panel .pcw-pin-save { background: #ED7624; color: #10214b; }
  .pcw-pin-panel .pcw-pin-remove { background: rgba(239,68,68,0.15); color: #fca5a5; }

  .pcw-a11y-icon-btn {
    width: 40px; height: 40px; border-radius: 50%; border: 1.5px solid rgba(255,255,255,0.15);
    background: rgba(255,255,255,0.04); color: #d7bd88; cursor: pointer;
    display: flex; align-items: center; justify-content: center; font-size: 15px;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .pcw-a11y-icon-btn:hover { border-color: #ED7624; background: rgba(237,118,36,0.1); }
  .pcw-a11y-icon-btn.active { border-color: #ED7624; background: #ED7624; color: #10214b; }


  .pcw-panel.pcw-a11y-large-text .pcw-msg-bubble,
  .pcw-panel.pcw-a11y-large-text .pcw-composer-input,
  .pcw-panel.pcw-a11y-large-text .pcw-field label,
  .pcw-panel.pcw-a11y-large-text .pcw-field input,
  .pcw-panel.pcw-a11y-large-text .pcw-option-label,
  .pcw-panel.pcw-a11y-large-text .pcw-dropdown-item { font-size: 16px !important; line-height: 1.5 !important; }
  .pcw-panel.pcw-a11y-large-text h3 { font-size: 19px !important; }

  .pcw-panel.pcw-a11y-reduce-motion,
  .pcw-panel.pcw-a11y-reduce-motion * {
    animation: none !important; transition: none !important;
  }

  /* CHAT-ISSUES TASK-10E (Claude) */
  .pcw-icon { display: inline-block; vertical-align: -0.125em; flex-shrink: 0; }
  .pcw-face-icon.pcw-icon { display: block; margin-inline: auto; }
  .pcw-icon.pcw-spin { animation: pcwSpin 0.9s linear infinite; }

  /* Chat background */
  .pcw-code-back[hidden] { display: none !important; }
  .pcw-panel.pcw-has-wallpaper .pcw-messages {
    background: linear-gradient(var(--pcw-shade), var(--pcw-shade)), var(--pcw-wallpaper) center / cover no-repeat;
  }
  /* small labels keep names and times readable over any photo */
  .pcw-panel.pcw-has-wallpaper .pcw-msg-meta-row, .pcw-panel.pcw-has-wallpaper .pcw-msg-sender { width: fit-content; background: rgba(255,255,255,0.88); border-radius: 8px; padding: 0 6px; }
  .pcw-panel.pcw-has-wallpaper .pcw-msg-meta-row { color: #5b5348; }
  .pcw-panel.pcw-has-wallpaper .pcw-msg-meta-row.faded { padding: 0; }
  .pcw-panel.pcw-has-wallpaper .pcw-msg-row.user .pcw-msg-meta-row { margin-left: auto; }
  /* controls under a bubble get the same backing as names and times */
  .pcw-panel.pcw-has-wallpaper .pcw-msg-actions.show, .pcw-panel.pcw-has-wallpaper .pcw-tr:not(:empty) { width: fit-content; background: rgba(255,255,255,0.92); border-radius: 10px; padding: 0 6px; }
  .pcw-panel.pcw-has-wallpaper .pcw-msg-row.user .pcw-msg-actions.show, .pcw-panel.pcw-has-wallpaper .pcw-msg-row.user .pcw-tr { margin-left: auto; }
  .pcw-panel.pcw-has-wallpaper .pcw-msg-action-btn { color: #3f382f; }
  .pcw-panel.pcw-has-wallpaper .pcw-msg-more, .pcw-panel.pcw-has-wallpaper .pcw-ticket-closed { background: rgba(255,255,255,0.92); }
  .pcw-wall-shade { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #10214b; }
  .pcw-wall-shade span { display: flex; justify-content: space-between; font-weight: 600; }
  .pcw-wall-shade em { font-style: normal; font-weight: 400; color: #6b6b76; }
  .pcw-wall-shade input { width: 100%; margin: 0; height: 28px; accent-color: #ED7624; }
  .pcw-wall-shade input:disabled { opacity: 0.4; }
  .pcw-wall-tag { align-self: flex-start; background: rgba(255,255,255,0.9); color: #3f382f; font-size: 10.5px; border-radius: 8px; padding: 1px 7px; margin-top: -4px; }
  .pcw-wall-tag.mine { align-self: flex-end; }
  .pcw-wall-tag.name { margin: 0 0 -4px; color: #10214b; font-weight: 700; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-messages { background: #000 !important; }
  .pcw-wall-view { position: absolute; inset: 0; z-index: 50; display: none; flex-direction: column; background: #fff; font-family: 'Sora', system-ui, sans-serif; }
  .pcw-wall-view.open { display: flex; }
  .pcw-wall-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .pcw-wall-body > * { flex: none; }
  .pcw-wall-preview { min-height: 190px; border-radius: 12px; border: 1px solid #e3e3ea; background: #f7f7f9 center / cover no-repeat; display: flex; flex-direction: column; justify-content: center; gap: 8px; padding: 14px; }
  .pcw-wall-bubble { align-self: flex-start; background: #fff; color: #10214b; font-size: 12px; padding: 8px 12px; border-radius: 12px; box-shadow: 0 1px 4px rgba(16,33,75,0.18); }
  .pcw-wall-bubble.mine { align-self: flex-end; background: #10214b; color: #fff; }
  .pcw-wall-drop { border: 2px dashed #d7bd88; border-radius: 12px; padding: 14px; text-align: center; color: #10214b; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 13px; }
  .pcw-wall-drop span { font-size: 12px; color: #5f5f6b; }
  .pcw-wall-drop:hover, .pcw-wall-drop.dragover { border-color: #ED7624; background: #fff8f0; }
  .pcw-wall-input { display: none; }
  .pcw-wall-file { display: flex; align-items: center; gap: 10px; font-size: 12px; color: #10214b; }
  .pcw-wall-file:empty, .pcw-wall-msg:empty { display: none; }
  .pcw-wall-file img { width: 40px; height: 40px; object-fit: cover; border-radius: 8px; }
  .pcw-wall-file span { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pcw-wall-file button { width: 30px; height: 30px; border-radius: 50%; border: 0; background: #f1f1f4; color: #10214b; cursor: pointer; }
  .pcw-wall-msg { font-size: 12px; color: #9a3b00; }
  .pcw-wall-save, .pcw-wall-reset { border-radius: 10px; padding: 11px; font: 600 13px 'Sora', system-ui, sans-serif; cursor: pointer; }
  .pcw-wall-save { border: 0; background: #ED7624; color: #10214b; }
  .pcw-wall-reset { border: 1px solid #d9d9e0; background: #fff; color: #10214b; }
  .pcw-wall-save:disabled, .pcw-wall-reset:disabled { opacity: 0.45; cursor: default; }

  .pcw-panel {
    position: fixed; bottom: 92px; inset-inline-end: 20px; z-index: 9999;
    width: 380px; max-width: calc(100vw - 32px); height: 560px; max-height: calc(100vh - 120px);
    background: #fff; border-radius: 16px; box-shadow: 0 16px 48px rgba(16,33,75,0.28);
    display: none; flex-direction: column; overflow: hidden;
    font-family: 'Sora', system-ui, sans-serif; color: #2c2416;
    animation: pcwSlideUp 0.3s ease;
    opacity: calc(0.4375 + 0.5625 * var(--pc-a11y-bg-opacity, 1));
  }
  .pcw-panel.open { display: flex; }
  @keyframes pcwSlideUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }

  .pcw-blob-intro {
    position: absolute; inset: 0; z-index: 5; pointer-events: none;
    overflow: hidden; border-radius: inherit;
    opacity: 0; animation: pcwBlobFade 1.1s cubic-bezier(0.4,0,0.2,1) forwards;
  }
  .pcw-blob {
    position: absolute; width: 60%; padding-top: 60%;
    animation: pcwBlobMorph 1.1s cubic-bezier(0.4,0,0.2,1) forwards;
  }
  .pcw-blob-1 {
    top: -10%; inset-inline-start: -12%; background: radial-gradient(circle at 35% 35%, #1a2f5c, #10214b);
  }
  .pcw-blob-2 {
    bottom: -14%; inset-inline-end: -10%; width: 50%; padding-top: 50%;
    background: radial-gradient(circle at 40% 40%, #e2c99a, #d7bd88);
    animation-delay: 0.08s;
  }
  .pcw-blob-3 {
    top: 30%; inset-inline-end: 8%; width: 30%; padding-top: 30%;
    background: radial-gradient(circle at 45% 45%, #ff8a3d, #ED7624);
    animation-delay: 0.16s;
  }
  @keyframes pcwBlobFade {
    0%   { opacity: 0; }
    12%  { opacity: 0.9; }
    75%  { opacity: 0.55; }
    100% { opacity: 0; }
  }
  @keyframes pcwBlobMorph {
    0% {
      transform: scale(0.3) rotate(0deg);
      border-radius: 42% 58% 65% 35% / 45% 40% 60% 55%;
    }
    35% {
      transform: scale(1.05) rotate(35deg);
      border-radius: 58% 42% 38% 62% / 62% 55% 45% 38%;
    }
    70% {
      transform: scale(0.92) rotate(70deg);
      border-radius: 48% 52% 55% 45% / 40% 58% 42% 60%;
    }
    100% {
      transform: scale(1.3) rotate(110deg);
      border-radius: 50% 50% 50% 50% / 50% 50% 50% 50%;
    }
  }
  .pcw-header {
    background: linear-gradient(135deg, #10214b, #1a2f5c); color: #fff;
    padding: 16px 18px; display: flex; align-items: center; justify-content: space-between;
    flex-shrink: 0;
  }
  .pcw-header h3 { font-family: 'Cormorant Garamond', serif; font-weight: 700; font-size: 19px; margin: 0; color: #fff; }
  .pcw-header .pcw-sub { font-size: 12px; color: rgba(255,255,255,0.65); margin-top: 2px; }
  .pcw-header-btns { display: flex; gap: 8px; align-items: center; }
  .pcw-icon-btn {
    width: 32px; height: 32px; border-radius: 50%; border: none; cursor: pointer;
    background: rgba(255,255,255,0.12); color: #fff; display: flex; align-items: center; justify-content: center;
    font-size: 14px; transition: background 0.15s ease;
  }
  .pcw-icon-btn:hover { background: rgba(255,255,255,0.22); }

  .pcw-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 18px; }

  .pcw-launcher-intro { font-size: 13.5px; color: #4a4030; line-height: 1.6; margin-bottom: 18px; }
  .pcw-launcher-choices { display: flex; flex-direction: column; gap: 10px; }
  .pcw-choice-btn {
    display: flex; align-items: center; gap: 12px; padding: 14px 16px;
    border: 1.5px solid rgba(16,33,75,0.12); border-radius: 12px; background: #fdfcfa;
    cursor: pointer; text-align: start; transition: border-color 0.15s ease, background 0.15s ease;
    font-family: 'Sora', system-ui, sans-serif;
  }
  .pcw-choice-btn:hover { border-color: #ED7624; background: #fff8f2; }
  .pcw-choice-icon {
    width: 40px; height: 40px; border-radius: 10px; background: #10214b; color: #d7bd88;
    display: flex; align-items: center; justify-content: center; font-size: 17px; flex-shrink: 0;
  }
  .pcw-choice-title { font-weight: 600; font-size: 14px; color: #10214b; }
  .pcw-choice-desc { font-size: 12px; color: #6b5f52; margin-top: 2px; }

  .pcw-back-link {
    display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px;
    color: #6b5f52; cursor: pointer; margin-bottom: 14px; background: none; border: none; padding: 0;
    font-family: 'Sora', system-ui, sans-serif;
  }
  .pcw-back-link:hover { color: #a34a0c; }

  .pcw-field { margin-bottom: 14px; }
  .pcw-field label { display: block; font-size: 12.5px; font-weight: 600; color: #10214b; margin-bottom: 5px; }
  .pcw-field input, .pcw-field select, .pcw-field textarea {
    width: 100%; padding: 10px 12px; border: 1.5px solid rgba(16,33,75,0.14); border-radius: 8px;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; color: #2c2416; background: #fff;
  }
  .pcw-field input:focus, .pcw-field select:focus, .pcw-field textarea:focus {
    outline: none; border-color: #ED7624;
  }
  .pcw-field-hint { font-size: 12px; color: #6b5f52; margin-top: 4px; }

  /* CHAT-ISSUES TASK-2B (Claude): "Enter the code" and "Enter your PIN" screens. */
  .pcw-authgate { display: flex; flex-direction: column; gap: 10px; font-family: 'Sora', system-ui, sans-serif; }
  .pcw-panel .pcw-authgate .pcw-authgate-title { margin: 4px 0 0; font-size: 16px; font-weight: 600; color: #10214b; }
  .pcw-authgate-text { font-size: 12.5px; line-height: 1.5; color: #5c5146; overflow-wrap: anywhere; }
  .pcw-panel .pcw-authgate .pcw-authgate-input {
    width: 100%; box-sizing: border-box; padding: 12px; border-radius: 9px; font-size: 18px;
    letter-spacing: 4px; text-align: center; background: #fff; border: 1px solid rgba(16,33,75,0.35); color: #10214b;
  }
  .pcw-authgate .pcw-authgate-input::placeholder { letter-spacing: normal; font-size: 13px; }
  /* The lock overlay is dark, so it keeps light text. */
  .pcw-panel .pcw-locked-overlay .pcw-authgate .pcw-authgate-title { color: #f5f1ea; }
  /* CHAT-ISSUES TASK-10C (Claude): host heading styles cannot recolour the sign-in titles. */
  .pcw-panel .pcw-authgate h3.pcw-authgate-title { color: #10214b !important; }
  .pcw-panel .pcw-locked-overlay .pcw-authgate h3.pcw-authgate-title { color: #f5f1ea !important; }
  .pcw-panel.pcw-a11y-high-contrast h3.pcw-authgate-title { color: #fff !important; }
  .pcw-authgate .pcw-back-link { align-self: center; }
  .pcw-authgate-msg { font-size: 12px; margin-top: 6px; }
  .pcw-authgate-msg.error { color: #b91c1c; }

  .pcw-primary-btn {
    width: 100%; padding: 12px; border-radius: 9px; border: none; cursor: pointer;
    background: #ED7624; color: #10214b; font-weight: 600; font-size: 13.5px;
    font-family: 'Sora', system-ui, sans-serif; transition: background 0.15s ease;
  }
  .pcw-primary-btn:hover { background: #f28c42; }
  .pcw-primary-btn:disabled { background: #d7bd88; color: #10214b; cursor: not-allowed; }

  .pcw-error-msg { font-size: 12px; color: #b91c1c; margin-top: 8px; display: none; }
  .pcw-error-msg.show { display: block; }

  .pcw-chat-body { display: flex; flex-direction: column; height: 100%; padding: 0; }
  .pcw-messages { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 4px; }

  .pcw-chat-id-pill {
    align-self: center; font-size: 12px; color: #6b5f52; background: #f4f1ea;
    padding: 4px 10px; border-radius: 20px; margin-bottom: 10px;
  }

  .pcw-joined-banner {
    background: #fff8f2; border: 1px solid rgba(237,118,36,0.2); border-radius: 10px;
    padding: 10px 12px; margin-bottom: 12px; font-size: 12px;
  }
  .pcw-joined-banner .pcw-jb-line1 { font-weight: 600; color: #10214b; margin-bottom: 6px; }
  .pcw-joined-banner .pcw-jb-line2 { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .pcw-jb-person { display: flex; align-items: center; gap: 6px; }
  .pcw-jb-avatar {
    width: 22px; height: 22px; border-radius: 50%; object-fit: cover;
    background: #10214b; color: #d7bd88; font-size: 12px; font-weight: 700;
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .pcw-jb-link-icon { color: #7a5c20; font-size: 12px; }
  .pcw-jb-bluecheck { color: #1d9bf0; font-size: 12px; margin-inline-start: 2px; }
  .pcw-jb-position { color: #6b5f52; font-size: 12px; }

  .pcw-msg-row { display: flex; gap: 8px; max-width: 88%; margin-bottom: 2px; }
  .pcw-msg-row.user { align-self: flex-end; flex-direction: row-reverse; }
  .pcw-msg-row.admin, .pcw-msg-row.bot, .pcw-msg-row.system { align-self: flex-start; }
  .pcw-msg-avatar {
    width: 26px; height: 26px; border-radius: 50%; object-fit: cover; flex-shrink: 0;
    background: #10214b; color: #d7bd88; font-size: 12px; font-weight: 700;
    display: flex; align-items: center; justify-content: center;
  }
  .pcw-msg-bubble { border-radius: 14px; padding: 9px 13px; font-size: 13px; line-height: 1.5; }
  .pcw-msg-row.user .pcw-msg-bubble { background: #10214b; color: #fff; border-bottom-right-radius: 4px; }
  .pcw-msg-row.admin .pcw-msg-bubble, .pcw-msg-row.bot .pcw-msg-bubble { background: #f4f1ea; color: #2c2416; border-bottom-left-radius: 4px; }
  .pcw-msg-row.system .pcw-msg-bubble { background: #fff8f2; color: #6b5f52; font-style: italic; border: 1px dashed rgba(237,118,36,0.25); }
  .pcw-msg-meta-row {
    display: flex; align-items: center; gap: 6px; margin-top: 3px;
    font-size: 12px; color: #6b5f52; position: relative;
    transition: opacity 0.2s ease, transform 0.2s ease;
  }
  .pcw-msg-row.user .pcw-msg-meta-row { justify-content: flex-end; }
  .pcw-msg-meta-row.faded { opacity: 0; transform: translateY(-2px); pointer-events: none; position: absolute; }
  .pcw-msg-time { white-space: nowrap; }
  /* CHAT-ISSUES TASK-8C (Claude): a plain label; the original wording is no longer sent to customers. */
  .pcw-edited-tag { font-size: 12px; font-style: italic; color: #6b5f52; }
  /* WEBSITE-ISSUES TASK-27B (Claude, worker 27): under a translated bubble */
  .pcw-tr { display: flex; flex-wrap: wrap; align-items: center; gap: 0 8px; max-width: 100%; font-size: 12px; }
  .pcw-tr-note { color: #6b5f52; background: #fff; border-radius: 8px; padding: 4px 8px; }
  .pcw-tr-btn { font: inherit; font-weight: 600; color: #10214b; background: #fff; border: 1px solid rgba(16,33,75,0.18); border-radius: 999px; padding: 2px 10px; margin-top: 4px; cursor: pointer; }
  /* CHAT-ISSUES TASK-8B (Claude) */
  .pcw-outbox-row .pcw-msg-bubble > div:first-child { white-space: pre-wrap; overflow-wrap: anywhere; }
  .pcw-composer-note { display: none; margin: 0 0 6px; font-size: 12px; line-height: 1.4; color: #b91c1c; }
  .pcw-composer-note.show { display: block; }

  .pcw-msg-actions {
    display: flex; gap: 4px; margin-top: 3px; opacity: 0; max-height: 0; overflow: hidden;
    transition: opacity 0.2s ease, max-height 0.2s ease;
  }
  .pcw-msg-row.user .pcw-msg-actions { justify-content: flex-end; }
  .pcw-msg-actions.show { opacity: 1; max-height: 30px; }
  .pcw-msg-sender { font-size: 12px; font-weight: 600; color: #10214b; margin-bottom: 2px; }

  .pcw-msg-media img { max-width: 220px; border-radius: 10px; display: block; }
  .pcw-msg-media video { max-width: 220px; border-radius: 10px; display: block; }
  /* WEBSITE-ISSUES TASK-17B (Claude, worker 17), issues 3 and 26: player, button and transcript are
     stacked. The unused custom-player rules were removed: their "button" rule also restyled
     "View Transcript" into a 28px circle. */
  .pcw-audio-bar { display: flex; flex-direction: column; align-items: stretch; gap: 4px; width: 220px; max-width: 100%; min-width: 0; }
  .pcw-audio-bar audio { display: block; width: 100%; min-width: 0; height: 44px; }
  .pcw-audio-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .pcw-media-missing { font-size: 12px; font-style: italic; opacity: 0.85; padding: 4px 2px; }

  .pcw-transcript-btn {
    border: none; background: none; cursor: pointer; font-size: 12px; color: #10214b;
    text-decoration: underline; text-underline-offset: 2px; padding: 2px 0;
    display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;
  }
  .pcw-transcript-btn:hover { color: #a34a0c; }
  .pcw-transcript-btn.transcribed { color: #0b63a0; }

  .pcw-transcript-panel {
    background: #f8f6f2; border: 1px solid #e8e0d4; border-radius: 8px;
    padding: 10px 12px; margin-top: 6px; font-size: 12px; line-height: 1.5;
    color: #2c2416; position: relative;
  }
  /* WEBSITE-ISSUES TASK-18B (Claude, worker 18): messages under a voice bubble */
  .pcw-transcript-panel { max-width: 220px; }
  .pcw-transcript-panel__text { overflow-wrap: anywhere; }
  .pcw-transcript-panel__actions { flex-wrap: wrap; }
  .pcw-transcript-panel__btn[hidden], .pcw-transcript-error[hidden] { display: none; }
  .pcw-transcript-error { margin-top: 6px; max-width: 220px; font-size: 12px; line-height: 1.4; color: #b91c1c; background: #fff; border-radius: 8px; padding: 6px 8px; }
  .pcw-transcript-panel__header {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 6px; font-size: 12px; color: #6b5f52;
  }
  .pcw-transcript-panel__lang { font-weight: 600; color: #10214b; }
  .pcw-transcript-panel__text {
    white-space: pre-wrap; word-break: break-word;
    background: #fff; border: 1px solid #e8e0d4; border-radius: 6px;
    padding: 8px 10px; min-height: 40px;
  }
  .pcw-transcript-panel__actions { display: flex; gap: 6px; margin-top: 6px; }
  .pcw-transcript-panel__btn {
    border: none; background: #10214b; color: #fff; font-size: 12px;
    border-radius: 4px; padding: 4px 8px; cursor: pointer;
    display: inline-flex; align-items: center; gap: 4px;
  }
  .pcw-transcript-panel__btn:hover { background: #ED7624; color: #10214b; }
  .pcw-transcript-panel__btn.secondary { background: #6b5f52; }
  .pcw-transcript-panel__btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .pcw-transcript-loading {
    display: inline-flex; align-items: center; gap: 6px; color: #6b5f52; font-size: 12px;
  }
  .pcw-transcript-loading__spinner {
    width: 14px; height: 14px; border: 2px solid #e8e0d4; border-top-color: #ED7624;
    border-radius: 50%; animation: pcwSpin 0.8s linear infinite;
  }
  @keyframes pcwSpin { to { transform: rotate(360deg); } }

  /* WEBSITE-ISSUES TASK-21 (Claude, worker 21), issue 8: these styles were lost in an earlier deploy
     (commit a053d55), which left the "typing" dots with no size, so they could not be seen. */
  .pcw-typing-dots { display: flex; flex-shrink: 0; gap: 3px; padding: 9px 13px; align-self: flex-start; }
  .pcw-typing-dots span { width: 6px; height: 6px; border-radius: 50%; background: #a89c8a; animation: pcwTypingBounce 1.2s infinite ease-in-out; }
  .pcw-typing-dots span:nth-child(2) { animation-delay: 0.15s; }
  .pcw-typing-dots span:nth-child(3) { animation-delay: 0.3s; }
  @keyframes pcwTypingBounce { 0%, 60%, 100% { transform: translateY(0); opacity: 0.5; } 30% { transform: translateY(-4px); opacity: 1; } }
  /* WEBSITE-ISSUES TASK-17A/17B START (Claude, worker 17) */
  .pcw-messages { overflow-x: hidden; }
  .pcw-msg-col { min-width: 0; max-width: 100%; }
  .pcw-msg-bubble, .pcw-msg-sender, .pcw-joined-banner { overflow-wrap: anywhere; }
  .pcw-msg-row.pcw-has-media { max-width: 96%; }
  .pcw-has-media .pcw-msg-bubble:not(.pcw-msg-deleted-tombstone) { padding: 8px; max-width: 100%; }
  /* The tap strip under (or, for audio, beside) media: the only place that shows Delete. */
  .pcw-media-strip {
    display: flex; flex: 1; align-items: center; justify-content: flex-end; width: 100%; min-width: 44px; min-height: 44px;
    border: none; background: none; color: inherit; opacity: 0.7; cursor: pointer; padding: 0 6px; font-size: 16px;
  }
  .pcw-media-strip:hover, .pcw-media-strip:focus-visible { opacity: 1; }
  .pcw-msg-row.user .pcw-transcript-btn { color: #fff; }
  .pcw-msg-row.user .pcw-transcript-btn.transcribed { color: #8fd0ff; }
  .pcw-transcript-panel { overflow-wrap: anywhere; min-width: 0; }
  .pcw-transcript-panel__header, .pcw-transcript-panel__actions { flex-wrap: wrap; gap: 6px; }
  /* WEBSITE-ISSUES TASK-17A/17B END */

  .pcw-typing-dots--recording { gap: 7px; padding: 8px 13px; }
  .pcw-typing-dots--recording .pcw-icon { color: #a34a0c; font-size: 12px; animation: pcwTypingBounce 1.2s infinite ease-in-out; }
  .pcw-typing-dots--recording span { width: auto; height: auto; border-radius: 0; background: none; animation: none; font-size: 12px; color: #6b5f52; font-style: italic; }
  .pcw-bot-processing { margin: 2px 0; }
  /* TASK-8 END */

  .pcw-no-answer-notice {
    text-align: center; font-size: 12px; color: #6b5f52; background: #f9f7f4;
    padding: 8px 12px; border-radius: 8px; margin: 8px 0;
  }

  .pcw-history-divider {
    display: flex; align-items: center; gap: 10px; margin: 10px 0; cursor: pointer;
  }
  .pcw-history-divider hr { flex: 1; border: none; border-top: 1px solid rgba(16,33,75,0.12); }
  .pcw-history-divider span { font-size: 12px; color: #6b5f52; white-space: nowrap; display: flex; align-items: center; gap: 5px; }
  .pcw-history-divider:hover span { color: #a34a0c; }

  .pcw-composer { flex-shrink: 0; border-top: 1px solid rgba(16,33,75,0.08); padding: 10px 12px; background: #fff; }
  .pcw-attach-row { display: flex; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
  .pcw-attach-chip {
    display: flex; align-items: center; gap: 6px; background: #f4f1ea; border-radius: 8px;
    padding: 5px 9px; font-size: 12px; color: #4a4030;
  }
  .pcw-attach-chip .pcw-chip-status { color: #6b5f52; }
  .pcw-attach-chip.uploading .pcw-chip-status { color: #a34a0c; }
  .pcw-attach-chip.ready .pcw-chip-status { color: #047857; }
  .pcw-attach-chip.failed .pcw-chip-status { color: #b91c1c; }
  .pcw-attach-chip button { border: none; background: none; cursor: pointer; color: #6b5f52; font-size: 12px; }

  .pcw-composer-row { display: flex; align-items: flex-end; gap: 8px; }
  .pcw-composer-tools { display: flex; gap: 4px; }
  .pcw-tool-btn {
    width: 34px; height: 34px; border-radius: 50%; border: none; background: none; cursor: pointer;
    color: #10214b; font-size: 15px; display: flex; align-items: center; justify-content: center;
    transition: background 0.15s ease;
  }
  .pcw-tool-btn:hover { background: #f4f1ea; }
  .pcw-tool-btn.recording { background: #ef4444; color: #fff; }
  .pcw-composer-input {
    flex: 1; resize: none; border: 1.5px solid rgba(16,33,75,0.14); border-radius: 18px;
    padding: 8px 14px; font-family: 'Sora', system-ui, sans-serif; font-size: 13px; max-height: 90px;
  }
  .pcw-composer-input:focus { outline: none; border-color: #ED7624; }
  .pcw-send-btn {
    width: 36px; height: 36px; border-radius: 50%; border: none; background: #ED7624; color: #10214b;
    cursor: pointer; flex-shrink: 0; display: flex; align-items: center; justify-content: center; font-size: 14px;
  }
  .pcw-send-btn:disabled { background: #d7bd88; cursor: not-allowed; }

  .pcw-recording-bar {
    display: none; align-items: center; gap: 10px; padding: 8px 4px; font-size: 13px; color: #10214b;
  }
  .pcw-recording-bar.active { display: flex; }
  .pcw-recording-dot { width: 9px; height: 9px; border-radius: 50%; background: #ef4444; animation: pcwPulse 1s infinite; }
  @keyframes pcwPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
  .pcw-recording-time { font-variant-numeric: tabular-nums; font-weight: 600; }

  .pcw-voice-preview {
    display: none; align-items: center; gap: 10px; padding: 8px 10px; background: #f4f1ea;
    border-radius: 10px; margin-bottom: 8px;
  }
  .pcw-voice-preview.active { display: flex; }

  .pcw-msg-bubble.pcw-msg-failed { background: #fef2f2; border: 1px solid rgba(239,68,68,0.3); }
  /* CHAT-ISSUES TASK-8B (Claude): without this the customer bubble's navy wins over the failed style. */
  .pcw-msg-row.user .pcw-msg-bubble.pcw-msg-failed { background: #fef2f2; color: #2c2416; max-width: 100%; }
  .pcw-msg-failed .pcw-msg-fail-row { flex-wrap: wrap; font-size: 12px; color: #b91c1c; }
  .pcw-retry-btn:disabled { opacity: 0.6; cursor: default; }
  .pcw-retry-btn.pcw-discard-btn { background: none; color: #b91c1c; border: 1px solid #b91c1c; }
  .pcw-msg-fail-row { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 12px; color: #b91c1c; }
  .pcw-retry-btn {
    border: none; background: #b91c1c; color: #fff; border-radius: 6px; padding: 3px 8px;
    font-size: 12px; cursor: pointer; display: flex; align-items: center; gap: 4px; margin-inline-start: auto;
  }
  .pcw-retry-btn:hover { background: #991b1b; }

  .pcw-msg-action-btn {
    border: none; background: none; color: #6b5f52; cursor: pointer; font-size: 12px;
    display: flex; align-items: center; gap: 3px; padding: 2px 4px;
  }
  .pcw-msg-action-btn:hover { color: #a34a0c; }
  .pcw-edit-input {
    width: 100%; border: 1.5px solid #ED7624; border-radius: 8px; padding: 6px 9px;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13px; resize: none;
  }

  .pcw-msg-bubble.pcw-msg-deleted-tombstone { background: #f4f1ea; color: #6b5f52; font-style: italic; font-size: 12px; }

  .pcw-download-chip {
    display: inline-flex; align-items: center; gap: 8px; text-decoration: none;
    background: rgba(255,255,255,0.15); border: 1px solid rgba(255,255,255,0.25);
    border-radius: 8px; padding: 7px 10px; font-size: 12px; color: inherit;
    max-width: 220px; transition: background 0.15s ease;
  }
  .pcw-msg-row.user .pcw-download-chip { background: rgba(255,255,255,0.1); color: #fff; }
  .pcw-msg-row.admin .pcw-download-chip, .pcw-msg-row.bot .pcw-download-chip, .pcw-msg-row.system .pcw-download-chip { background: rgba(16,33,75,0.06); color: #10214b; }
  .pcw-download-chip:hover { background: rgba(237,118,36,0.15); }
  .pcw-download-name { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 140px; }
  .pcw-download-arrow { color: #ED7624; flex-shrink: 0; }

  .pcw-attach-thumb {
    width: 36px; height: 36px; object-fit: cover; border-radius: 6px;
    border: 1px solid rgba(16,33,75,0.1); flex-shrink: 0;
  }

  .pcw-ticket-closed {
    background: #f0fdf4; border: 1px solid rgba(16,185,129,0.2); border-radius: 12px;
    padding: 12px 14px; margin: 10px 0; font-size: 13px;
  }
  .pcw-ticket-closed-notice { display: flex; align-items: center; margin-bottom: 10px; font-weight: 600; color: #10214b; }
  .pcw-rating-prompt { background: #fff; border: 1.5px solid rgba(16,33,75,0.1); border-radius: 10px; padding: 12px 14px; }
  .pcw-rating-prompt-title { font-size: 13px; font-weight: 600; color: #10214b; margin-bottom: 10px; }
  .pcw-rating-btn-row { display: flex; gap: 8px; }
  .pcw-rating-dismiss-btn {
    flex: 1; padding: 8px; border: 1.5px solid rgba(16,33,75,0.14); border-radius: 9px;
    background: none; cursor: pointer; font-family: 'Sora', system-ui, sans-serif; font-size: 13px; color: #6b5f52;
  }
  .pcw-rating-form {
    background: #fff; border: 1.5px solid rgba(16,33,75,0.1); border-radius: 12px;
    padding: 16px 14px; margin-top: 10px; position: relative;
  }
  .pcw-rating-form-close {
    position: absolute; top: 10px; inset-inline-end: 10px; width: 26px; height: 26px; border-radius: 50%;
    border: none; background: #f4f1ea; cursor: pointer; color: #6b5f52; font-size: 12px;
    display: flex; align-items: center; justify-content: center;
  }
  .pcw-rating-form-title { font-size: 13.5px; font-weight: 700; color: #10214b; margin-bottom: 14px; }
  .pcw-rating-faces { display: flex; gap: 4px; justify-content: space-between; margin-bottom: 12px; }
  .pcw-rating-face {
    flex: 1; border: 1.5px solid rgba(16,33,75,0.1); border-radius: 10px; padding: 8px 2px;
    background: #fdfcfa; cursor: pointer; text-align: center; font-family: 'Sora', system-ui, sans-serif;
    transition: all 0.15s ease;
  }
  .pcw-rating-face:hover, .pcw-rating-face.selected { border-color: #ED7624; background: #fff8f2; }
  .pcw-face-icon { display: block; font-size: 26px; margin-bottom: 4px; color: #10214b; }
  .pcw-rating-face.selected .pcw-face-icon { color: #ED7624; }
  .pcw-face-label { display: block; font-size: 12px; color: #6b5f52; }
  .pcw-rating-textarea {
    width: 100%; border: 1.5px solid rgba(16,33,75,0.14); border-radius: 8px; padding: 9px 12px;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13px; resize: none; height: 80px; box-sizing: border-box;
  }
  .pcw-rating-textarea:focus { outline: none; border-color: #ED7624; }

  .pcw-dropdown { position: relative; width: 100%; }
  .pcw-dropdown-trigger {
    width: 100%; display: flex; align-items: center; justify-content: space-between;
    padding: 10px 14px; border: 1.5px solid rgba(16,33,75,0.18); border-radius: 10px;
    background: #fff; cursor: pointer; font-family: 'Sora', system-ui, sans-serif;
    font-size: 13px; color: #6b5f52; text-align: start; transition: border-color 0.2s ease;
  }
  .pcw-dropdown-trigger.has-value { color: #10214b; }
  .pcw-dropdown-trigger:hover, .pcw-dropdown-trigger.open { border-color: #ED7624; }
  .pcw-dropdown-trigger.pcw-field-error { border-color: #ef4444; }
  .pcw-dropdown-chevron {
    font-size: 12px; color: #6b5f52; transition: transform 0.2s ease; flex-shrink: 0;
  }
  .pcw-dropdown-trigger.open .pcw-dropdown-chevron { transform: rotate(180deg); }
  /* CHAT-ISSUES TASK-7A (Claude), issue 2: the list sits in the page flow, so no surrounding
     panel can clip it, and it has its own scroll. */
  .pcw-dropdown-list {
    display: none; background: #1e2d4e; border-radius: 12px; box-shadow: 0 8px 32px rgba(16,33,75,0.35);
    max-height: 280px; max-height: min(280px, 36vh); max-height: min(280px, 36dvh);
    overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
  }
  .pcw-dropdown-list.open { display: block; margin-top: 6px; animation: pcwFadeIn 0.2s ease; }
  .pcw-dropdown-item {
    display: flex; align-items: center; justify-content: space-between;
    padding: 14px 18px; cursor: pointer; color: #e8ddd0; font-size: 14px;
    border-bottom: 1px solid rgba(255,255,255,0.07); transition: background 0.15s ease;
    /* CHAT-ISSUES TASK-7B (Claude): items are buttons. */
    width: 100%; margin: 0; background: none; border-width: 0 0 1px; font-family: inherit; line-height: 1.4; text-align: start;
  }
  .pcw-dropdown-item:last-child { border-bottom: none; }
  .pcw-dropdown-item:hover { background: rgba(255,255,255,0.07); }
  .pcw-dropdown-item.selected { color: #fff; background: rgba(237,118,36,0.15); }
  .pcw-dropdown-item-label { flex: 1; }
  .pcw-dropdown-item-radio {
    width: 20px; height: 20px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.35);
    flex-shrink: 0; transition: border-color 0.15s ease, background 0.15s ease;
    display: flex; align-items: center; justify-content: center;
  }
  .pcw-dropdown-item.selected .pcw-dropdown-item-radio {
    border-color: #ED7624; background: #ED7624;
    box-shadow: 0 0 0 3px rgba(237,118,36,0.25);
  }
  .pcw-dropdown-item.selected .pcw-dropdown-item-radio::after {
    content: ''; width: 7px; height: 7px; border-radius: 50%; background: #fff;
  }

  .pcw-email-body { position: relative; overflow: hidden !important; height: auto !important; min-height: 0; flex: 1 1 0; }
  .pcw-email-body > .pcw-back-link { flex: 0 0 auto; }
  .pcw-email-scroll {
    flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden;
    -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
    background: #f9f7f4;
  }
  .pcw-email-root {
    width: 100%; min-height: 100%; background: #f9f7f4; color: #2c2416;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13px; line-height: 1.65;
  }
  .pcw-email-root * { box-sizing: border-box; margin: 0; padding: 0; }
  .pcw-email-root .contact-wrap { padding: 16px; }
  .pcw-email-root .hero {
    background: linear-gradient(135deg, #10214b 0%, #1a2f5c 100%);
    border-radius: 12px; padding: 28px 28px; color: #fff; margin-bottom: 24px;
    position: relative; overflow: hidden;
  }
  .pcw-email-root .hero::before {
    content: ''; position: absolute; inset-inline-end: -60px; top: -60px;
    width: 280px; height: 280px; border-radius: 50%;
    background: radial-gradient(circle, rgba(215,189,136,0.1) 0%, transparent 65%);
    pointer-events: none;
  }
  .pcw-email-root .hero h1 {
    font-family: 'Cormorant Garamond', serif; font-size: 32px; font-weight: 700;
    line-height: 1.15; margin: 0 0 6px; position: relative; z-index: 1; color: #fff;
  }
  .pcw-email-root .hero p {
    font-size: 14px; line-height: 1.6; color: rgba(255,255,255,0.85);
    margin: 0; position: relative; z-index: 1;
  }

  .pcw-email-root .form-wrapper {
    background: #fff; border-radius: 12px; border: 1px solid rgba(16,33,75,0.12);
    padding: 18px; margin-bottom: 24px;
  }
  .pcw-email-root .form-wrapper h2 {
    font-family: 'Cormorant Garamond', serif; font-size: 24px; font-weight: 700;
    line-height: 1.2; margin: 0 0 18px; padding: 0 0 12px;
    border-bottom: 2px solid #d7bd88;
  }
  .pcw-email-root .form-grid {
    display: grid; grid-template-columns: 1fr; gap: 16px; margin-bottom: 16px;
  }
  .pcw-email-root .field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .pcw-email-root .field.full { grid-column: 1 / -1; }
  .pcw-email-root .field label {
    font-size: 12px; font-weight: 600; text-transform: uppercase;
    letter-spacing: 0.04em; color: #10214b;
  }
  .pcw-email-root .field input,
  .pcw-email-root .field textarea,
  .pcw-email-root .field select {
    width: 100%; min-width: 0; background: #fff;
    border: 1.5px solid rgba(16,33,75,0.12); border-radius: 9px;
    padding: 10px 13px; font-size: 13.5px; color: #2c2416;
    font-family: inherit; line-height: 1.45; transition: all 0.25s ease;
  }
  .pcw-email-root .field input:focus,
  .pcw-email-root .field textarea:focus,
  .pcw-email-root .field select:focus {
    outline: none; border-color: #d7bd88; background: #fafaf8;
    box-shadow: 0 0 0 3px rgba(215,189,136,0.15);
  }
  .pcw-email-root .field textarea { resize: vertical; min-height: 110px; }
  .pcw-email-root .field input::placeholder,
  .pcw-email-root .field textarea::placeholder { color: #6b5f52; }
  .pcw-email-root .dept-select {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
    gap: 8px; grid-column: 1 / -1;
  }
  .pcw-email-root .dept-option input { position: absolute; opacity: 0; pointer-events: none; }
  .pcw-email-root .dept-option label {
    display: block; padding: 9px 10px; background: #fff;
    border: 1.5px solid rgba(16,33,75,0.12); border-radius: 8px;
    cursor: pointer; font-size: 12px; font-weight: 600; text-align: center;
    transition: all 0.2s ease; text-transform: none; letter-spacing: 0;
  }
  .pcw-email-root .dept-option input:focus-visible + label {
    outline: 2px solid #ED7624; outline-offset: 2px;
  }
  .pcw-email-root .dept-option input:checked + label {
    border-color: #d7bd88;
    background: linear-gradient(135deg, rgba(215,189,136,0.15) 0%, rgba(215,189,136,0.08) 100%);
    color: #10214b; font-weight: 700;
  }
  .pcw-email-root .file-drop {
    padding: 20px; border-radius: 9px; border: 2px dashed #d7bd88;
    background: rgba(215,189,136,0.08); cursor: pointer; text-align: center;
    font-size: 12px; line-height: 1.55; color: #6b5f52; transition: all 0.25s ease;
  }
  .pcw-email-root .file-drop:hover,
  .pcw-email-root .file-drop.dragover {
    border-color: #10214b; background: rgba(16,33,75,0.06); color: #2c2416;
  }
  .pcw-email-root .file-drop:focus-visible { outline: 2px solid #ED7624; outline-offset: 3px; }
  .pcw-email-root .uploaded-list { margin-top: 10px; display: flex; flex-direction: column; gap: 8px; }
  .pcw-email-root .uploaded-item {
    display: flex; align-items: center; gap: 10px; padding: 9px;
    background: #fff; border-radius: 8px; border: 1px solid rgba(16,33,75,0.12);
    animation: pcwEmailSlideUp 0.3s ease;
  }
  @keyframes pcwEmailSlideUp {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .pcw-email-root .uploaded-item img {
    width: 48px; height: 48px; flex: 0 0 48px; object-fit: cover;
    border-radius: 6px; border: 1px solid rgba(16,33,75,0.12);
  }
  .pcw-email-root .uploaded-item-meta { flex: 1; min-width: 0; }
  .pcw-email-root .uploaded-item-meta strong {
    display: block; font-size: 12px; color: #2c2416; font-weight: 600;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .pcw-email-root .uploaded-item-meta .small { font-size: 12px; color: #6b5f52; }
  .pcw-email-root .uploaded-item-btns { display: flex; flex-direction: column; gap: 4px; }
  .pcw-email-root .small-btn {
    background: #fff; border: 1px solid rgba(16,33,75,0.12); border-radius: 5px;
    padding: 4px 8px; font-size: 12px; font-weight: 600; color: #10214b;
    cursor: pointer; font-family: inherit; transition: all 0.2s ease;
  }
  .pcw-email-root .small-btn:hover { border-color: #d7bd88; background: rgba(215,189,136,0.08); }
  .pcw-email-root .small-btn.danger:hover {
    background: rgba(239,68,68,0.1); border-color: #ef4444; color: #b91c1c;
  }
  .pcw-email-root .submit-btn {
    background: linear-gradient(135deg, #10214b 0%, #1a2f5c 100%); color: #fff;
    border: none; border-radius: 10px; padding: 13px 24px; font-size: 15px;
    font-weight: 700; cursor: pointer; font-family: inherit; transition: all 0.25s ease;
    box-shadow: 0 6px 20px rgba(16,33,75,0.25); width: 100%;
  }
  .pcw-email-root .submit-btn:hover:not(:disabled) {
    transform: translateY(-2px); box-shadow: 0 10px 30px rgba(16,33,75,0.35);
  }
  .pcw-email-root .submit-btn:disabled { opacity: 0.6; cursor: not-allowed; }
  .pcw-email-root .status-msg {
    padding: 12px 14px; border-radius: 8px; margin-bottom: 16px;
    font-size: 13px; display: none;
  }
  .pcw-email-root .status-msg.show { display: block; animation: pcwEmailSlideUp 0.3s ease; }
  .pcw-email-root .status-msg.success { background: #ecfdf5; border: 1px solid #d1fae5; color: #065f46; }
  .pcw-email-root .status-msg.error { background: #fef2f2; border: 1px solid #fee2e2; color: #7f1d1d; }
  .pcw-email-root .status-msg.info { background: #f0f9ff; border: 1px solid #bfdbfe; color: #0c2340; }
  .pcw-email-root .response-times {
    background: rgba(16,33,75,0.07); border-radius: 12px;
    padding: 20px; margin-bottom: 24px;
  }
  .pcw-email-root .response-times h3 {
    font-family: 'Cormorant Garamond', serif; font-size: 18px; line-height: 1.2;
    margin: 0 0 14px;
  }
  .pcw-email-root .response-times .grid {
    display: grid; grid-template-columns: 1fr 1fr; gap: 14px; font-size: 13px;
  }

  .pcw-email-preview-modal {
    display: none; position: absolute; inset: 0; z-index: 10005;
    align-items: center; justify-content: center; padding: 14px;
    background: rgba(16,33,75,0.55); backdrop-filter: blur(5px);
    border-radius: inherit;
  }
  .pcw-email-preview-modal.show { display: flex; }
  .pcw-email-modal-box {
    width: 100%; max-width: 560px; max-height: 100%; overflow: auto;
    background: rgba(255,255,255,0.98); border: 1.5px solid rgba(215,189,136,0.3);
    border-radius: 12px; padding: 16px; box-shadow: 0 20px 60px rgba(16,33,75,0.2);
  }
  .pcw-email-modal-box img {
    display: block; width: 100%; max-height: 55vh; object-fit: contain;
    border-radius: 8px; margin: 0 0 12px;
  }
  .pcw-email-modal-close {
    width: 100%; background: #10214b; color: #fff; border: none; border-radius: 8px;
    padding: 10px 14px; font-family: inherit; font-size: 13px; font-weight: 600; cursor: pointer;
  }

  @media (max-width: 480px) {
    .pcw-panel {
      bottom: 14px; inset-inline-end: 14px; inset-inline-start: 14px; width: auto; max-width: calc(100vw - 28px);
      height: 78vh; height: 78dvh; max-height: calc(100vh - 100px);
      border-radius: 16px;
    }
    .pcw-launcher-btn { bottom: 16px; inset-inline-end: 16px; }
    body[data-pcw-hside="left"] .pcw-launcher-btn { left: 16px; right: auto; }
    [dir="rtl"] body[data-pcw-hside="right"] .pcw-launcher-btn { right: 16px; left: auto; }
  }

  .pcw-lock-desc {
    font-family: 'Sora', system-ui, sans-serif; font-size: 12px; color: rgba(255,255,255,0.62);
    margin-top: 2px;
  }
  /* CHAT-ISSUES TASK-6B (Claude), issue 18: the panel takes the height of its content. */
  .pcw-lock-delay-panel { display: none; }
  .pcw-lock-delay-panel.open { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; padding-bottom: 4px; }
  .pcw-lock-delay-chip {
    font-family: 'Sora', system-ui, sans-serif; font-size: 12px; font-weight: 600;
    padding: 6px 12px; border-radius: 999px; border: 1.5px solid rgba(255,255,255,0.15);
    background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.75); cursor: pointer;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .pcw-lock-delay-chip:hover { border-color: #ED7624; background: rgba(237,118,36,0.1); }
  .pcw-lock-delay-chip.selected { border-color: #ED7624; background: #ED7624; color: #10214b; }
  .pcw-locked-overlay {
    position: absolute; inset: 0; background: rgba(18,18,18,0.96); z-index: 10003;
    display: flex; flex-direction: column; align-items: center; gap: 14px;
    justify-content: center; justify-content: safe center; overflow-y: auto; padding: 16px 0; box-sizing: border-box;
    opacity: 0; visibility: hidden; pointer-events: none;
    transition: opacity 0.3s cubic-bezier(0.4,0,0.2,1), visibility 0.3s cubic-bezier(0.4,0,0.2,1);
    border-radius: inherit;
  }
  .pcw-locked-overlay.show { opacity: 1; visibility: visible; pointer-events: auto; }
  .pcw-locked-overlay h4 { font-family: 'Sora', system-ui, sans-serif; font-size: 15px; color: #fff; margin: 0; font-weight: 700; }
  .pcw-locked-overlay p { font-family: 'Sora', system-ui, sans-serif; font-size: 12.5px; color: rgba(255,255,255,0.7); margin: 0; text-align: center; padding: 0 24px; }
  .pcw-locked-overlay .pcw-unlock-btn {
    font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; font-weight: 600;
    background: #ED7624; color: #10214b; border: none; border-radius: 999px; padding: 10px 24px; cursor: pointer;
  }
  .pcw-locked-overlay .pcw-locked-gate { width: 100%; max-width: 260px; padding: 0 16px; box-sizing: border-box; }
  .pcw-locked-overlay .pcw-field label { color: #e5e5e5; }
  .pcw-locked-overlay .pcw-authgate-msg { color: rgba(255,255,255,0.7); }
  .pcw-locked-overlay .pcw-authgate-msg.error { color: #ef4444; }
  .pcw-locked-overlay .pcw-locked-close {
    position: absolute; top: 12px; inset-inline-end: 12px; width: 32px; height: 32px; border-radius: 50%;
    border: none; background: rgba(255,255,255,0.1); color: #fff; cursor: pointer;
  }
  /* CHAT-ISSUES TASK-6B (Claude): nothing of a locked chat stays visible underneath. */
  .pcw-locked-hidden { visibility: hidden; }
  .pcw-locked-overlay .pcw-pin-forgot { color: #e5e5e5; }
  /* TASK (Swipe-to-Hide) START -- all screen sizes. Collapsing slides the
     launcher off the edge it sits on and shows a small edge tab instead.
     data-side is set by syncChatEdgeSide(). */
  .pcw-edge-tab { display: none; }
  @media all {
    .pcw-launcher-btn.pcw-collapsed {
      pointer-events: none; opacity: 0; visibility: hidden;
      transition: transform 0.25s ease, opacity 0.25s ease, visibility 0s linear 0.25s;
    }
    .pcw-launcher-btn.pcw-restoring { transition: transform 0.25s ease, opacity 0.25s ease; }
    .pcw-launcher-btn.pcw-collapsed[data-side="right"] { transform: translateX(90px); }
    .pcw-launcher-btn.pcw-collapsed[data-side="left"] { transform: translateX(-90px); }

    .pcw-edge-tab {
      position: fixed; z-index: 9997; bottom: 20px;
      flex-direction: column; gap: 8px; direction: ltr;
      box-sizing: border-box; width: 20px; margin: 0; padding: 10px 0 8px;
      background: linear-gradient(135deg, #10214b, #1a2f5c);
      border: 2px solid #d7bd88; color: #fff; cursor: pointer;
      font-family: 'Sora', system-ui, sans-serif; font-size: 12px; font-weight: 700;
      letter-spacing: 0.04em; line-height: 1;
      box-shadow: 0 6px 20px rgba(16,33,75,0.35);
      touch-action: none; -webkit-tap-highlight-color: transparent;
      opacity: 0; transition: transform 0.25s ease, opacity 0.25s ease;
    }
    /* wider touch target than the visible 34px pill */
    .pcw-edge-tab::before { content: ''; position: absolute; top: 0; bottom: 0; left: -8px; right: -8px; }
    .pcw-edge-tab.show { display: flex; }
    .pcw-edge-tab[data-side="right"] {
      right: 0; align-items: flex-end; border-right: none; border-radius: 8px 0 0 8px; transform: translateX(100%);
    }
    .pcw-edge-tab[data-side="left"] {
      left: 0; align-items: flex-start; border-left: none; border-radius: 0 8px 8px 0; transform: translateX(-100%);
    }
    .pcw-edge-tab.in { opacity: var(--pc-a11y-icon-opacity, 1); }
    .pcw-edge-tab[data-side].in { transform: translateX(0); }
    .pcw-edge-tab .pcw-edge-tab-label { writing-mode: vertical-rl; white-space: nowrap; }
    .pcw-edge-tab .pcw-edge-tab-dot {
      width: 6px; height: 6px; border-radius: 50%; background: #10b981;
      animation: pcwEdgeTabPulse 2.2s ease-in-out infinite;
    }
    body[data-pcw-vzone="top"] .pcw-edge-tab { top: 84px; bottom: auto; }
    body[data-pcw-vzone="middle"] .pcw-edge-tab { top: calc(50% - 44px); bottom: auto; }
    /* CHAT-ISSUES TASK-8A (Claude), issue 5: unread count on the collapsed tab. */
    .pcw-edge-tab-count {
      display: none; position: absolute; top: -14px; min-width: 20px; height: 20px; box-sizing: border-box;
      padding: 0 3px; border-radius: 10px; background: #dc2626; color: #fff; border: 1px solid #fff;
      font-size: 12px; font-weight: 700; letter-spacing: 0; line-height: 18px; text-align: center;
    }
    .pcw-edge-tab[data-side="right"] .pcw-edge-tab-count { right: 0; }
    .pcw-edge-tab[data-side="left"] .pcw-edge-tab-count { left: 0; }
    .pcw-edge-tab.has-unread .pcw-edge-tab-count { display: block; }
    .pcw-edge-tab.has-unread.in { opacity: 1; }
  }
  /* short screens (landscape phones): keep top tabs clear of middle ones */
  @media (max-height: 560px) {
    body[data-pcw-vzone="top"] .pcw-edge-tab { top: 8px; }
  }
  @media (prefers-reduced-motion: reduce) {
    .pcw-edge-tab, .pcw-launcher-btn.pcw-collapsed, .pcw-launcher-btn.pcw-restoring { transition: none; }
    .pcw-edge-tab .pcw-edge-tab-dot { animation: none; }
  }
  @keyframes pcwEdgeTabPulse {
    0%, 100% { opacity: 0.55; transform: scale(1); }
    50% { opacity: 1; transform: scale(1.3); }
  }
  html[data-pc-widget-page="pet-detail"] .pcw-launcher-btn { opacity: 1; }
  html[data-a11y-large-targets] body button.pcw-edge-tab { min-width: 0 !important; padding: 10px 0 8px !important; }
  html[data-a11y-large-targets] .pcw-edge-tab::before { left: -24px; right: -24px; }
  /* TASK (Swipe-to-Hide) END */

  /* CHAT-ISSUES TASK-10A (Claude), issues 12, 59: the host page's heading rules cannot recolour
     the titles, and the email form stays inside its card. */
  .pcw-panel .pcw-header h3, .pcw-panel .pcw-sheet-header h3 {
    color: #fff !important; -webkit-text-fill-color: #fff; background: none; text-shadow: none;
    text-transform: none; letter-spacing: normal; line-height: 1.25; padding: 0; margin: 0;
  }
  .pcw-header > div:first-child { min-width: 0; }
  .pcw-header h3 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pcw-header .pcw-sub { overflow-wrap: anywhere; }
  .pcw-email-root .intro { margin: 0 0 12px; font-size: 13px; }
  .pcw-email-root .contact-wrap { padding: 12px; }
  .pcw-email-root .form-wrapper { padding: 14px; }
  .pcw-email-root .form-grid { grid-template-columns: minmax(0, 1fr); }
  .pcw-email-root .field input, .pcw-email-root .field textarea, .pcw-email-root .field select { max-width: 100%; display: block; }
  .pcw-email-root .response-times .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); overflow-wrap: anywhere; }
  .pcw-email-root { overflow-wrap: break-word; }
  .pcw-email-root .field input[type="file"][hidden] { display: none; }
  .pcw-email-root .dept-option { position: relative; min-width: 0; }
  .pcw-email-root .dept-option input { width: 1px; height: 1px; min-height: 0; left: 0; top: 0; }

  /* CHAT-ISSUES TASK-10B (Claude), issues 53, 58, 63: nothing runs past the panel. */
  .pcw-messages { overflow-x: hidden; min-height: 0; }
  .pcw-messages > * { flex-shrink: 0; max-width: 100%; box-sizing: border-box; }
  .pcw-msg-row { min-width: 0; }
  .pcw-msg-row.user { max-width: 100%; padding-inline-start: 4%; box-sizing: border-box; }
  .pcw-msg-col { min-width: 0; }
  .pcw-msg-bubble, .pcw-msg-sender, .pcw-original-reveal-text, .pcw-joined-banner, .pcw-ticket-closed,
  .pcw-chat-id-pill, .pcw-no-answer-notice, .pcw-authgate, .pcw-attach-chip { overflow-wrap: anywhere; word-break: break-word; }
  .pcw-msg-bubble > span { white-space: pre-wrap; }
  .pcw-msg-bubble img, .pcw-msg-bubble video { max-width: min(220px, 100%) !important; }
  .pcw-audio-bar { min-width: 0; width: 220px; max-width: 100%; }
  .pcw-ticket-closed-notice { flex-wrap: wrap; row-gap: 4px; }
  .pcw-new-chat-btn { margin-bottom: 10px; }
  .pcw-composer-input { min-width: 0; line-height: 20px; box-sizing: border-box; overflow-y: hidden; max-height: none; }
  .pcw-msg-more {
    flex: 0 0 44px; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: none;
    color: #6b5f52; font-size: 16px; cursor: pointer; display: flex; align-items: center; justify-content: center; align-self: flex-start;
  }
  .pcw-msg-more:hover, .pcw-msg-more[aria-expanded="true"] { background: #f4f1ea; color: #10214b; }
  .pcw-msg-actions { visibility: hidden; }
  .pcw-msg-actions.show { visibility: visible; max-height: 48px; }

  /* CHAT-ISSUES TASK-10D (Claude), issue 60: touch targets of at least 44px. */
  .pcw-panel .pcw-icon-btn, .pcw-panel .pcw-tool-btn, .pcw-panel .pcw-send-btn, .pcw-panel .pcw-a11y-icon-btn,
  .pcw-panel .pcw-rating-form-close, .pcw-panel .pcw-locked-close { width: 44px; height: 44px; flex-shrink: 0; }
  .pcw-panel .pcw-sheet-close { min-width: 44px; min-height: 44px; }
  .pcw-header { padding: 12px 14px; gap: 6px; }
  .pcw-header-btns { gap: 4px; flex-shrink: 0; }
  .pcw-sheet-header { padding: 4px 8px 4px 18px; }
  .pcw-panel .pcw-toggle-switch, .pcw-panel .pcw-toggle-switch.on { width: 44px; height: 44px; background: transparent; border-radius: 10px; }
  .pcw-panel .pcw-toggle-switch::before {
    content: ''; position: absolute; top: 10px; left: 1px; width: 42px; height: 24px; border-radius: 999px;
    background: rgba(255,255,255,0.15); transition: background 0.2s ease;
  }
  .pcw-panel .pcw-toggle-switch.on::before { background: #ED7624; }
  .pcw-panel .pcw-toggle-switch::after { top: 12px; left: 3px; right: auto; }
  .pcw-panel .pcw-back-link, .pcw-panel .pcw-msg-action-btn, .pcw-panel .pcw-edited-tag-btn, .pcw-panel .pcw-transcript-btn, .pcw-panel .pcw-tr-btn,
  .pcw-panel .pcw-transcript-panel__btn, .pcw-panel .pcw-retry-btn, .pcw-panel .pcw-lock-delay-chip,
  .pcw-panel .pcw-pin-actions button, .pcw-panel .pcw-rating-dismiss-btn, .pcw-panel .pcw-primary-btn,
  .pcw-panel .pcw-unlock-btn, .pcw-panel .pcw-dropdown-trigger, .pcw-panel .pcw-dropdown-item,
  .pcw-panel .pcw-download-chip, .pcw-panel .pcw-history-divider,
  .pcw-panel .pcw-email-root .small-btn, .pcw-panel .pcw-email-root .dept-option label,
  .pcw-panel .pcw-email-root .submit-btn, .pcw-panel .pcw-email-modal-close,
  .pcw-panel .pcw-field input, .pcw-panel .pcw-field select, .pcw-panel .pcw-pin-panel input,
  .pcw-panel .pcw-authgate-input, .pcw-panel .pcw-composer-input, .pcw-panel .pcw-email-root .field input { min-height: 44px; box-sizing: border-box; }
  .pcw-panel .pcw-msg-action-btn, .pcw-panel .pcw-edited-tag-btn, .pcw-panel .pcw-back-link { min-width: 44px; justify-content: center; }
  .pcw-panel .pcw-email-root .dept-option label { display: flex; align-items: center; justify-content: center; }
  .pcw-attach-chip { padding-block: 0; min-height: 44px; }
  .pcw-panel .pcw-wall-file button { width: 44px; height: 44px; flex-shrink: 0; }
  .pcw-panel .pcw-wall-save, .pcw-panel .pcw-wall-reset, .pcw-panel .pcw-wall-drop { min-height: 44px; }
  .pcw-attach-chip button { min-width: 44px; min-height: 44px; }
  .pcw-rating-faces { flex-wrap: wrap; }
  .pcw-rating-face { flex: 1 1 52px; min-width: 52px; min-height: 56px; }
  .pcw-rating-form-title { padding-inline-end: 44px; min-height: 28px; }
  .pcw-edge-tab[data-side="right"]::before { left: -24px; right: 0; }
  .pcw-edge-tab[data-side="left"]::before { right: -24px; left: 0; }
  /* The floating panel is narrow at every screen size, so the message box gets its own line.
     Only a wide full-screen panel (landscape) keeps one row. */
  .pcw-panel:not(.pcw-fullscreen) .pcw-composer-row { flex-wrap: wrap; row-gap: 4px; }
  .pcw-panel:not(.pcw-fullscreen) .pcw-composer-input { order: -1; flex: 1 0 100%; }
  .pcw-panel:not(.pcw-fullscreen) .pcw-composer-row > .pcw-send-btn { margin-inline-start: auto; }
  @media (max-width: 420px) {
    .pcw-composer-row { flex-wrap: wrap; row-gap: 4px; }
    .pcw-panel .pcw-composer-input { order: -1; flex: 1 0 100%; }
    .pcw-composer-row > .pcw-send-btn { margin-inline-start: auto; }
  }

  /* CHAT-ISSUES TASK-10D (Claude), issue 56: set by pcwFitPanel() below 500px of visible height. */
  .pcw-panel.pcw-fullscreen {
    top: var(--pcw-vv-top, 0px) !important; bottom: auto !important; left: 0 !important; right: 0 !important;
    width: auto !important; max-width: none !important; height: var(--pcw-vv-height, 100%) !important; max-height: none !important;
    border-radius: 0; transform: none !important;
    padding: 0 env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
  }
  .pcw-fullscreen .pcw-header { padding: 4px 10px; }
  .pcw-fullscreen .pcw-header h3 { font-size: 17px; }
  .pcw-fullscreen .pcw-header .pcw-sub { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 0; }
  .pcw-fullscreen .pcw-powered-by { display: none; }
  .pcw-fullscreen .pcw-messages { padding: 8px 12px; }
  .pcw-fullscreen .pcw-composer { padding: 6px 10px; }
  .pcw-fullscreen .pcw-attach-row, .pcw-fullscreen .pcw-voice-preview { margin-bottom: 4px; max-height: 52px; overflow-y: auto; }
  .pcw-fullscreen .pcw-options-sheet { max-height: 100%; border-radius: 0; }

  /* CHAT-ISSUES TASK-10C (Claude), issue 52: high contrast covers everything in the panel:
     black surfaces, white text, yellow edges; filled controls are yellow with black text. */
  .pcw-panel.pcw-a11y-high-contrast { background: #000 !important; color: #fff !important; opacity: 1; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-header { background: #000 !important; border-bottom: 2px solid #ffdd00; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-header *,
  .pcw-panel.pcw-a11y-high-contrast .pcw-powered-by,
  .pcw-panel.pcw-a11y-high-contrast > .pcw-body,
  .pcw-panel.pcw-a11y-high-contrast > .pcw-body *,
  .pcw-panel.pcw-a11y-high-contrast > .pcw-wall-view,
  .pcw-panel.pcw-a11y-high-contrast > .pcw-wall-view * {
    background-color: #000 !important; background-image: none !important; color: #fff !important;
    -webkit-text-fill-color: #fff !important; border-color: #ffdd00 !important;
  }
  .pcw-panel.pcw-a11y-high-contrast > .pcw-body .pcw-msg-bubble { border: 2px solid #ffdd00; }
  .pcw-panel.pcw-a11y-high-contrast > .pcw-body :is(.pcw-msg-row.user .pcw-msg-bubble, .pcw-msg-row.user .pcw-msg-bubble *,
    .pcw-primary-btn, .pcw-send-btn, .pcw-retry-btn, .submit-btn, .pcw-rating-face.selected, .pcw-rating-face.selected *,
    .pcw-tool-btn.recording, .pcw-tool-btn.recording *, .pcw-audio-bar > button, .pcw-dropdown-item.selected, .pcw-dropdown-item.selected *,
    input:checked + label) {
    background-color: #ffdd00 !important; color: #000 !important; -webkit-text-fill-color: #000 !important;
  }
  .pcw-panel.pcw-a11y-high-contrast > .pcw-body :is(.pcw-recording-dot, .pcw-audio-fill, .pcw-typing-dots span:empty) { background-color: #ffdd00 !important; }
  .pcw-panel.pcw-a11y-high-contrast > .pcw-body ::placeholder { color: #ddd !important; -webkit-text-fill-color: #ddd !important; opacity: 1; }
  .pcw-panel.pcw-a11y-high-contrast > .pcw-body :is(button, input, textarea, .file-drop) { border: 1px solid #ffdd00; }

    /* WEBSITE-ISSUES TASK-26A/26B (Claude, worker 26) START: notification bell and panel */
  .pcw-panel .pcw-bell-btn { position: relative; font-size: 17px; }
  .pcw-panel .pcw-bell-btn[hidden], .pcw-bell-count[hidden] { display: none; }
  .pcw-bell-count { position: absolute; top: 2px; inset-inline-end: 2px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; box-sizing: border-box; background: #ED7624; color: #10214b; font: 700 12px/18px 'Sora', system-ui, sans-serif; text-align: center; }
  .pcw-bell-view { position: absolute; inset: 0; z-index: 50; display: none; flex-direction: column; background: #fff; color: #10214b; font-family: 'Sora', system-ui, sans-serif; }
  .pcw-bell-view.open { display: flex; }
  .pcw-bell-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 4px 16px 18px; }
  .pcw-panel .pcw-bell-body h4 { font: 700 14px 'Sora', system-ui, sans-serif; color: #10214b; margin: 14px 0 8px; }
  .pcw-bell-recs, .pcw-bell-tips { list-style: none; margin: 0; padding: 0; }
  .pcw-bell-recs li + li { margin-top: 8px; }
  .pcw-bell-rec { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 10px 12px; border: 1px solid #d7bd88; border-radius: 12px; background: #fff8f0; color: #10214b; font: 500 13px/1.45 'Sora', system-ui, sans-serif; text-align: start; cursor: pointer; }
  .pcw-bell-rec:hover { border-color: #ED7624; }
  .pcw-bell-rec:focus-visible { outline: 2px solid #10214b; outline-offset: 2px; }
  .pcw-bell-rec-icon { display: flex; flex-shrink: 0; font-size: 18px; }
  .pcw-bell-rec-text { flex: 1; min-width: 0; }
  .pcw-bell-rec-go { flex-shrink: 0; transform: rotate(-90deg); }
  [dir="rtl"] .pcw-bell-rec-go { transform: rotate(90deg); }
  .pcw-bell-status { font-size: 12.5px; line-height: 1.5; color: #4a4a55; margin-top: 8px; }
  .pcw-bell-status:empty { display: none; }
  .pcw-bell-tips li { font-size: 13px; line-height: 1.5; padding: 9px 0; border-bottom: 1px solid #ececf1; }
  .pcw-bell-tips li:last-child { border-bottom: none; }
  .pcw-panel.pcw-a11y-large-text .pcw-bell-rec,
  .pcw-panel.pcw-a11y-large-text .pcw-bell-tips li,
  .pcw-panel.pcw-a11y-large-text .pcw-bell-status { font-size: 16px; }
  .pcw-panel.pcw-a11y-high-contrast > .pcw-bell-view,
  .pcw-panel.pcw-a11y-high-contrast > .pcw-bell-view * { background-color: #000 !important; color: #fff !important; border-color: #ffdd00 !important; }
  .pcw-panel.pcw-a11y-high-contrast > .pcw-bell-view .pcw-bell-count { background-color: #ffdd00 !important; color: #000 !important; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-header .pcw-bell-count { background: #ffdd00 !important; color: #000 !important; }
  .pcw-fullscreen .pcw-bell-body { padding-top: 0; }
  /* Narrow phones: the header has one more button, so the name and chat ID keep their room. */
  @media (max-width: 360px) {
    .pcw-panel .pcw-header { padding-inline: 10px 6px; }
    .pcw-panel .pcw-header-btns { gap: 0; }
  }
  /* WEBSITE-ISSUES TASK-26A/26B (Claude, worker 26) END */

  /* WEBSITE-ISSUES TASK-21 (Claude, worker 21) START */
  /* Issue 17: the panel's close button keeps its round shape whatever the host page styles.
     44px is the touch target from CHAT-ISSUES TASK-10D. Panel transparency is not set here,
     so the see-through setting works as before. */
  .pcw-panel .pcw-header .pcw-header-btns button.pcw-header-close,
  .pcw-panel button.pcw-icon-btn.pcw-wall-close, .pcw-panel button.pcw-icon-btn.pcw-bell-close {
    -webkit-appearance: none !important; appearance: none !important; box-sizing: border-box !important;
    display: flex !important; align-items: center !important; justify-content: center !important; flex: 0 0 auto !important;
    width: 44px !important; height: 44px !important; min-width: 44px !important; min-height: 44px !important;
    max-width: 44px !important; max-height: 44px !important;
    margin: 0 !important; padding: 0 !important; border: 0 !important; border-radius: 50% !important;
    background: rgba(255,255,255,0.12) !important; color: #fff !important; box-shadow: none !important;
    font-size: 14px !important; line-height: 1 !important; text-shadow: none !important; transform: none !important;
  }
  .pcw-panel .pcw-header .pcw-header-btns button.pcw-header-close:hover,
  .pcw-panel button.pcw-icon-btn.pcw-wall-close:hover, .pcw-panel button.pcw-icon-btn.pcw-bell-close:hover { background: rgba(255,255,255,0.22) !important; }
  .pcw-panel .pcw-header .pcw-header-btns button.pcw-header-close:focus-visible,
  .pcw-panel button.pcw-icon-btn.pcw-wall-close:focus-visible, .pcw-panel button.pcw-icon-btn.pcw-bell-close:focus-visible { outline: 2px solid #ED7624 !important; outline-offset: 2px !important; }
  .pcw-panel .pcw-header .pcw-header-btns button.pcw-header-close .pcw-icon,
  .pcw-panel button.pcw-icon-btn.pcw-wall-close .pcw-icon, .pcw-panel button.pcw-icon-btn.pcw-bell-close .pcw-icon {
    width: 14px !important; height: 14px !important; margin: 0 !important; padding: 0 !important;
  }

  /* High contrast (CHAT-ISSUES TASK-10C) keeps black buttons here, like the other header buttons. */
  .pcw-panel.pcw-a11y-high-contrast .pcw-header .pcw-header-btns button.pcw-header-close,
  .pcw-panel.pcw-a11y-high-contrast button.pcw-icon-btn.pcw-wall-close,
  .pcw-panel.pcw-a11y-high-contrast button.pcw-icon-btn.pcw-bell-close { background: #000 !important; }

  /* Issue 21: errors and questions are shown inside the chat instead of browser pop-ups. */
  .pcw-inline-error {
    box-sizing: border-box; display: flex; align-items: flex-start; gap: 6px; margin: 6px 0 0; padding: 6px 8px;
    max-width: 260px; border-radius: 8px; border: 1px solid #fecaca; background: #fef2f2; color: #991b1b;
    font-family: 'Sora', system-ui, sans-serif; font-size: 12px; line-height: 1.4; text-align: start;
    overflow-wrap: anywhere;
  }
  .pcw-sheet-body .pcw-inline-error { max-width: none; margin: 6px 0 8px; }
  .pcw-panel .pcw-inline-error button {
    flex: 0 0 auto; margin: 0; margin-inline-start: auto; padding: 0 2px; border: 0; background: none;
    color: inherit; font-size: 15px; line-height: 1; cursor: pointer;
    min-width: 44px; min-height: 44px; margin-block: -6px; margin-inline-end: -8px;
  }
  .pcw-confirm {
    position: absolute; inset: 0; z-index: 10002; display: flex; align-items: center; justify-content: center;
    padding: 20px; box-sizing: border-box; background: rgba(12,24,48,0.55); font-family: 'Sora', system-ui, sans-serif;
  }
  .pcw-confirm-box {
    box-sizing: border-box; width: 100%; max-width: 300px; max-height: 100%; overflow-y: auto; padding: 18px;
    border-radius: 14px; background: #fdfcfa; box-shadow: 0 12px 32px rgba(0,0,0,0.3);
  }
  .pcw-confirm-text { margin: 0 0 16px; color: #10214b; font-size: 13.5px; line-height: 1.55; }
  .pcw-confirm-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
  .pcw-panel .pcw-confirm-actions button {
    margin: 0; min-height: 44px; padding: 9px 16px; border-radius: 9px; border: 1.5px solid #10214b; cursor: pointer;
    font-family: inherit; font-size: 13px; font-weight: 600; line-height: 1.2; text-transform: none;
  }
  .pcw-panel .pcw-confirm-actions button.pcw-confirm-cancel { background: transparent; color: #10214b; }
  .pcw-panel .pcw-confirm-actions button.pcw-confirm-ok { background: #10214b; color: #fff; }
  .pcw-panel .pcw-confirm-actions button:focus-visible { outline: 2px solid #ED7624; outline-offset: 2px; }
  .pcw-panel.pcw-a11y-large-text .pcw-confirm-text,
  .pcw-panel.pcw-a11y-large-text .pcw-confirm-actions button,
  .pcw-panel.pcw-a11y-large-text .pcw-inline-error { font-size: 16px !important; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-confirm-box { background: #000; border: 2px solid #ffdd00; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-confirm-text { color: #fff; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-confirm-actions button.pcw-confirm-cancel { border-color: #ffdd00; color: #fff; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-confirm-actions button.pcw-confirm-ok { border-color: #ffdd00; background: #ffdd00; color: #000; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-inline-error { background: #000; border-color: #ffdd00; color: #ffdd00; }
  /* WEBSITE-ISSUES TASK-21 END */
`;

  function injectStyle() {
    if (document.getElementById('pcw-style')) return;
    const styleEl = document.createElement('style');
    styleEl.id = 'pcw-style';
    styleEl.textContent = STYLE;
    document.head.appendChild(styleEl);
    if (!document.querySelector('link[href*="Cormorant"]')) {
      const fonts = document.createElement('link');
      fonts.rel = 'stylesheet';
      fonts.href = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Sora:wght@300;400;500;600;700&display=swap';
      document.head.appendChild(fonts);
    }
  }

  // ============================================
  // WEBSITE-ISSUES TASK-26A and TASK-26B (Claude, worker 26) START: notification bell, issue 32.
  // PIN and lock state come from the server; the language choice is this browser's saved pick.
  // An unknown state (not loaded, or the request failed) is never shown or counted.
  // ============================================
  let bellBtn, bellCountEl, bellViewEl, bellRecsEl, bellStatusEl, bellTipsEl;
  const pcwBellState = { chatId: null, hasPin: null, lockOn: null, failed: false };
  let pcwBellSeq = 0;

  const PCW_RECOMMENDATIONS = [
    { key: 'pin', icon: 'lock', text: 'Set up a PIN so nobody else using this browser can read your chat.',
      due: () => pcwBellState.hasPin === false },
    { key: 'lock', icon: 'hourglass', text: 'Turn on conversation lock to hide the chat after you close it.',
      due: () => pcwBellState.hasPin === true && pcwBellState.lockOn === false },
    { key: 'language', icon: 'language', text: 'Choose your language for translated messages.',
      due: () => !pcwLanguageChosen() },
  ];

  // TASK-26B: each tip was tried against the current widget; `when` hides it where it does not apply.
  // Pictures, videos and voice messages cannot be deleted yet (Task 17A), so editing says "text".
  const pcwCanRecord = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const PCW_TIPS = [
    { text: () => (pcwCanRecord() ? 'You can send voice messages, pictures and videos.' : 'You can send pictures and videos.') },
    { text: 'Tap one of your own text messages to edit or delete it.' },
    // No View Transcript tip yet: on phones the button is squeezed beside the player (issue 3).
    // Add 'Tap View Transcript on a voice message to read it as text.' once Task 17B is done.
    { text: 'Download transcript, under Options, saves a copy of this chat.' },
    { text: 'Accessibility, under Options, gives you larger text and high contrast.' },
    { text: 'Change background, under Options, puts your own picture behind the chat.' },
    { text: 'You can turn the chat sounds off under Options.' },
    { text: 'On a shared device, use End chat session under Options to sign out.' },
    { text: 'Swipe the chat button toward the edge of the screen to hide it. Tap the Chat tab to bring it back.', when: () => !PET_DETAIL },
    // WEBSITE-ISSUES TASK-26B follow-up (Claude): three more features, each tested.
    { text: 'Drag the chat button to move it to another part of the screen.', when: () => !PET_DETAIL },
    { text: 'Text you have typed but not sent is kept if you close the chat.' },
    { text: 'The accessibility button on this website changes text size, contrast and colours.',
      when: () => !!document.getElementById('pcA11yTrigger') },
  ];

  function pcwLanguageChosen() {
    return !!SUPPORTED_LANGUAGES[localStorage.getItem(LANGUAGE_STORAGE_KEY)];
  }

  // A first pick that the server refused is not a choice.
  function pcwForgetLanguageChoice(hadChoice) {
    if (!hadChoice) localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  }

  // The bell belongs to an open, unlocked chat only.
  function pcwBellAvailable() {
    return state.mode === 'live' && !!state.chatId && !lockedOverlayEl && !!messagesEl && messagesEl.isConnected;
  }

  function pcwBuildBellButton() {
    bellCountEl = el('span', { class: 'pcw-bell-count', 'aria-hidden': 'true', hidden: '' });
    bellBtn = el('button', { class: 'pcw-icon-btn pcw-bell-btn', type: 'button', title: 'Notifications',
      'aria-label': 'Notifications', hidden: '' }, [pcwIcon('bell'), bellCountEl]);
    bellBtn.addEventListener('click', pcwOpenBellView);
    return bellBtn;
  }

  function pcwBuildBellView() {
    const back = el('button', { class: 'pcw-icon-btn pcw-bell-back', type: 'button', title: 'Back', 'aria-label': 'Back to chat' }, pcwIcon('arrow-left'));
    const close = el('button', { class: 'pcw-icon-btn pcw-bell-close', type: 'button', title: 'Close', 'aria-label': 'Close chat' }, pcwIcon('times'));
    back.addEventListener('click', () => pcwCloseBellView(true));
    close.addEventListener('click', closePanel);
    bellRecsEl = el('ul', { class: 'pcw-bell-recs' });
    bellStatusEl = el('div', { class: 'pcw-bell-status', role: 'status', dir: 'auto' });
    bellTipsEl = el('ul', { class: 'pcw-bell-tips' });
    bellViewEl = el('div', { class: 'pcw-bell-view', role: 'region', 'aria-label': 'Notifications' }, [
      el('div', { class: 'pcw-header' }, [
        el('div', {}, [el('h3', {}, 'Notifications')]),
        el('div', { class: 'pcw-header-btns' }, [back, close]),
      ]),
      el('div', { class: 'pcw-bell-body' }, [
        el('h4', {}, 'Recommendations'), bellRecsEl, bellStatusEl,
        el('h4', {}, 'Tips'), bellTipsEl,
      ]),
    ]);
    panelEl.appendChild(bellViewEl);

    // The chat view is replaced or covered in many places, so those changes are watched in one.
    const watch = new MutationObserver(pcwBellSync);
    watch.observe(bodyEl, { childList: true });
    watch.observe(panelEl, { childList: true }); // lock screen added or removed
    window.addEventListener('focus', pcwBellRefresh);
    window.addEventListener('storage', (e) => {
      if (e.key === LANGUAGE_STORAGE_KEY || e.key === LOCK_PREF_KEY) pcwBellRefresh();
    });
  }

  function pcwBellSync() {
    const available = pcwBellAvailable();
    bellBtn.hidden = !available;
    if (pcwBellState.chatId !== state.chatId) {
      Object.assign(pcwBellState, { chatId: state.chatId, hasPin: null, lockOn: null, failed: false });
    }
    if (!available) { pcwCloseBellView(false); return; }
    pcwBellRender();
    pcwBellRefresh();
  }

  async function pcwBellRefresh() {
    if (!bellBtn || !state.panelOpen || !pcwBellAvailable() || state.tokenRotating) return;
    const chatId = state.chatId;
    const seq = ++pcwBellSeq;
    let pin = null, lock = null;
    try {
      [pin, lock] = await Promise.all([
        apiPost('chat-pin-manage.php', { action: 'status', chatId }),
        apiPost('chat-lock.php', { action: 'get_preference', principalId: chatId }),
      ]);
    } catch (err) {
      dlog('notification state load failed: ' + err.message, 'error');
    }
    if (seq !== pcwBellSeq || state.chatId !== chatId) return; // a newer check, or another chat
    pcwBellState.hasPin = pin && pin.success && pin.authTier ? pin.authTier === 'pin' : null;
    pcwBellState.lockOn = lock && lock.success && lock.prefs ? !!lock.prefs.enabled : null;
    pcwBellState.failed = pcwBellState.hasPin === null || pcwBellState.lockOn === null;
    pcwBellRender();
  }

  function pcwBellSetPin(hasPin) {
    if (pcwBellState.chatId !== state.chatId) return;
    pcwBellSeq++; // an older check must not overwrite this newer answer
    pcwBellState.hasPin = hasPin;
    if (!hasPin) pcwBellState.lockOn = false; // the server switches the lock off with the PIN
    pcwBellRender();
    pcwBellRefresh();
  }

  function pcwBellRender() {
    if (!bellBtn) return;
    const due = PCW_RECOMMENDATIONS.filter((rec) => rec.due());
    bellCountEl.textContent = String(due.length);
    bellCountEl.hidden = due.length === 0;
    bellBtn.setAttribute('aria-label', 'Notifications' + (due.length
      ? ', ' + due.length + (due.length === 1 ? ' recommendation' : ' recommendations') : ''));
    if (!bellViewEl.classList.contains('open')) return;

    // Rows are kept when nothing changed, so a background check does not drop keyboard focus.
    const keys = due.map((rec) => rec.key).join();
    if (bellRecsEl.dataset.keys !== keys) {
      const hadFocus = bellRecsEl.contains(document.activeElement);
      bellRecsEl.dataset.keys = keys;
      bellRecsEl.innerHTML = '';
      due.forEach((rec) => {
        const row = el('button', { type: 'button', class: 'pcw-bell-rec', 'data-key': rec.key }, [
          el('span', { class: 'pcw-bell-rec-icon', 'aria-hidden': 'true' }, pcwIcon(rec.icon)),
          el('span', { class: 'pcw-bell-rec-text', dir: 'auto' }, rec.text), // dir: WEBSITE-ISSUES TASK-26A follow-up
          pcwIcon('chevron-down', 'pcw-bell-rec-go'),
        ]);
        row.addEventListener('click', () => pcwOpenRecommendation(rec.key));
        bellRecsEl.appendChild(el('li', {}, row));
      });
      if (hadFocus) bellViewEl.querySelector('.pcw-bell-back').focus({ preventScroll: true });
    }

    const checking = pcwBellState.hasPin === null || pcwBellState.lockOn === null;
    const status = pcwBellState.failed ? 'Could not check your PIN and lock settings. Go back and open this again to retry.'
      : checking ? 'Checking your settings...'
      : due.length ? '' : 'You are all set. Nothing to do here.';
    if (bellStatusEl.textContent !== status) bellStatusEl.textContent = status;
  }

  function pcwOpenBellView() {
    if (!pcwBellAvailable()) return;
    pcwReleaseMicrophone(false); // a recording is not left running behind the panel
    bellTipsEl.innerHTML = '';
    PCW_TIPS.filter((tip) => !tip.when || tip.when()).forEach((tip) => {
      // dir=auto keeps the punctuation in place on right-to-left pages (TASK-26B follow-up).
      bellTipsEl.appendChild(el('li', { dir: 'auto' }, typeof tip.text === 'function' ? tip.text() : tip.text));
    });
    pcwBellState.failed = false;
    bellViewEl.classList.add('open');
    pcwBellCover(true);
    bellViewEl.querySelector('.pcw-bell-body').scrollTop = 0;
    pcwBellRender();
    pcwBellRefresh();
    bellViewEl.querySelector('.pcw-bell-back').focus({ preventScroll: true });
  }

  function pcwCloseBellView(returnFocus) {
    if (!bellViewEl || !bellViewEl.classList.contains('open')) return;
    bellViewEl.classList.remove('open');
    pcwBellCover(false);
    if (returnFocus && !bellBtn.hidden) bellBtn.focus({ preventScroll: true });
  }

  // The chat behind the panel takes no focus or screen reader attention while covered.
  function pcwBellCover(covered) {
    [headerSubEl.closest('.pcw-header'), bodyEl, panelEl.querySelector('.pcw-powered-by')]
      .forEach((node) => { if (node) node.inert = covered; });
  }

  function pcwOpenRecommendation(key) {
    pcwCloseBellView(true); // closing the options sheet then returns focus to the bell
    openOptionsSheet();
    pcwShowSetting(key);
  }
  // WEBSITE-ISSUES TASK-26A and TASK-26B (Claude, worker 26) END

  // ============================================
  // DOM SCAFFOLD
  // ============================================
  let launcherBtn, badgeEl, activeDotEl, panelEl, headerTitleEl, headerSubEl, bodyEl, backdropEl, edgeTabEl;

  function buildScaffold() {
    launcherBtn = el('button', { class: 'pcw-launcher-btn', type: 'button', title: 'Chat with us' }, [
      el('span', { 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>' }),
      (badgeEl = el('span', { class: 'pcw-badge' })),
      (activeDotEl = el('span', { class: 'pcw-active-dot' })),
    ]);

    // TASK (Swipe-to-Hide): the collapsed-state edge tab. Reuses the same
    // chat-bubble icon as launcherBtn above so the two are visually tied
    // together, plus a text label and a small pulsing dot (see CSS) as a
    // restrained "this is deliberately collapsed, not gone" indicator.
    edgeTabEl = el('button', { class: 'pcw-edge-tab', type: 'button', title: 'Show chat' }, [
      el('span', { 'aria-hidden': 'true', style: 'display:flex;', html: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>' }),
      el('span', { class: 'pcw-edge-tab-label' }, 'Chat'),
      el('span', { class: 'pcw-edge-tab-dot', 'aria-hidden': 'true' }),
      el('span', { class: 'pcw-edge-tab-count', 'aria-hidden': 'true' }), // CHAT-ISSUES TASK-8A (Claude)
    ]);

    headerTitleEl = el('h3', {}, 'Pet Center');
    headerSubEl = el('div', { class: 'pcw-sub' }, 'How can we help?');

    backdropEl = el('div', { class: 'pcw-backdrop' });
    backdropEl.addEventListener('click', (e) => { if (e.target === backdropEl) closePanel(); });

    const optionsBtn = el('button', { class: 'pcw-icon-btn', type: 'button', title: 'Options', 'aria-haspopup': 'dialog' }, pcwIcon('ellipsis-vertical'));
    optionsBtn.addEventListener('click', openOptionsSheet);

    panelEl = el('div', { class: 'pcw-panel' }, [
      el('div', { class: 'pcw-header' }, [
        el('div', {}, [headerTitleEl, headerSubEl]),
        el('div', { class: 'pcw-header-btns' }, [
          pcwBuildBellButton(), // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
          optionsBtn,
          el('button', { class: 'pcw-icon-btn pcw-header-close', type: 'button', title: 'Close', 'aria-label': 'Close chat' }), // CHAT-ISSUES TASK-10D (Claude)
        ]),
      ]),
      (bodyEl = el('div', { class: 'pcw-body' })),
      buildPoweredByFooter(),
    ]);

    const closeBtn = panelEl.querySelector('.pcw-header-close');
    closeBtn.innerHTML = `${pcwIconHtml('times')}`;
    closeBtn.addEventListener('click', closePanel);

    launcherBtn.addEventListener('click', togglePanel);

    document.body.appendChild(backdropEl);
    document.body.appendChild(launcherBtn);
    document.body.appendChild(panelEl);
    document.body.appendChild(edgeTabEl);
    buildOptionsSheet();
    pcwBuildBellView(); // WEBSITE-ISSUES TASK-26A/26B (Claude, worker 26)
    pcwApplyWallpaper();
    // CHAT-ISSUES TASK-7A/7B (Claude): one listener each for all dropdowns and keys.
    document.addEventListener('click', (e) => pcwCloseDropdowns(e.target), true);
    document.addEventListener('keydown', pcwOnKeydown, true);
  }

  // CHAT-ISSUES TASK-10D (Claude), issue 56: full screen when less than 500px of height is
  // visible. visualViewport is used because an on-screen keyboard does not change CSS media
  // queries in most phone browsers. Multiplying by scale ignores pinch zoom.
  function pcwFitPanel() {
    const vv = window.visualViewport;
    const height = vv ? vv.height * vv.scale : window.innerHeight;
    const small = height < 500;
    const changed = panelEl.classList.contains('pcw-fullscreen') !== small;
    panelEl.classList.toggle('pcw-fullscreen', small);
    panelEl.style.setProperty('--pcw-vv-top', (small && vv && vv.scale === 1 ? vv.offsetTop : 0) + 'px');
    panelEl.style.setProperty('--pcw-vv-height', small && vv && vv.scale === 1 ? vv.height + 'px' : '100%');
    if (changed || small) {
      if (messagesEl && messagesEl.isConnected && isScrolledToBottom()) messagesEl.scrollTop = messagesEl.scrollHeight;
      const active = document.activeElement;
      if (small && active && panelEl.contains(active) && active.matches('input, textarea')) active.scrollIntoView({ block: 'nearest' });
    }
  }
  function pcwWireFitPanel() {
    window.addEventListener('resize', pcwFitPanel);
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', pcwFitPanel);
      window.visualViewport.addEventListener('scroll', pcwFitPanel);
    }
    pcwFitPanel();
  }

  function buildPoweredByFooter() {
    return el('div', { class: 'pcw-powered-by' }, ['Powered by ', el('img', { src: '/assets/images/logo-petcenter-icon.png', alt: 'Pet Center' })]);
  }

  function togglePanel() {
    if (state.panelOpen) closePanel();
    else openPanel();
  }

  let _pcwScrollLockY = 0;
  let _pcwScrollLockCount = 0;
  function pcwLockBodyScroll() {
    _pcwScrollLockCount++;
    if (_pcwScrollLockCount > 1) return;
    _pcwScrollLockY = window.scrollY || window.pageYOffset || 0;
    document.body.style.overflowAnchor = 'none';
    document.body.style.position = 'fixed';
    document.body.style.top = (-_pcwScrollLockY) + 'px';
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
  }
  function pcwUnlockBodyScroll() {
    if (_pcwScrollLockCount <= 0) return;
    _pcwScrollLockCount--;
    if (_pcwScrollLockCount > 0) return;
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    document.body.style.width = '';
    // Restore in the same task, so the page is never painted at the top, and
    // with smooth scrolling off: the site sets html { scroll-behavior: smooth },
    // which would animate this from the top down to the saved position.
    const root = document.documentElement;
    const prevBehavior = root.style.scrollBehavior;
    root.style.scrollBehavior = 'auto';
    window.scrollTo(0, _pcwScrollLockY);
    root.style.scrollBehavior = prevBehavior;
    requestAnimationFrame(function () {
      if (_pcwScrollLockCount === 0) document.body.style.overflowAnchor = '';
    });
  }

  // CHAT-ISSUES TASK-7A (Claude) START: sheet dragging (issue 4).
  let pcwResetSheetDrag = () => {};
  function pcwEnableDragToClose(sheetEl, handleEl, onClose, headerEl) {
    const DEAD_ZONE = 10;
    const NO_DRAG = '.pcw-dropdown, .pcw-dropdown-list, input, textarea, select';
    const scroller = sheetEl.querySelector('.pcw-sheet-body');
    let drag = null;

    function reset() {
      if (!drag) return;
      drag = null;
      sheetEl.style.transition = '';
      sheetEl.style.transform = '';
    }
    // The handle and header always drag. Content drags only if it was at the very top.
    function start(x, y, target) {
      reset();
      if (!sheetEl.classList.contains('open') || target.closest(NO_DRAG)) return;
      const onGrip = handleEl.contains(target) || headerEl.contains(target);
      if (!onGrip && scroller.scrollTop > 0) return;
      drag = { x, y, dy: 0, active: false };
    }
    function move(x, y, e) {
      if (!drag) return;
      const dx = x - drag.x, dy = y - drag.y;
      drag.dy = dy;
      if (!drag.active) {
        if (Math.abs(dx) < DEAD_ZONE && Math.abs(dy) < DEAD_ZONE) {
          if (dy > 0 && dy > Math.abs(dx) && e.cancelable) e.preventDefault();
          return;
        }
        if (dy <= 0 || dy < Math.abs(dx) * 1.5) { drag = null; return; } // not clearly downward
        drag.active = true;
        sheetEl.style.transition = 'none';
      }
      if (e.cancelable) e.preventDefault(); // the sheet moves, nothing scrolls with it
      sheetEl.style.transform = 'translateY(' + Math.max(0, dy - DEAD_ZONE) + 'px)';
    }
    function end() {
      if (!drag) return;
      const close = drag.active && drag.dy > (sheetEl.offsetHeight || 1) * 0.25;
      reset();
      if (close) onClose();
    }

    sheetEl.addEventListener('touchstart', (e) => {
      if (e.touches.length > 1) { reset(); return; }
      start(e.touches[0].clientX, e.touches[0].clientY, e.target);
      // Touch events stay with their first target, even if a redraw removes it.
      e.target.addEventListener('touchend', end, { once: true });
      e.target.addEventListener('touchcancel', reset, { once: true });
    }, { passive: true });
    sheetEl.addEventListener('touchmove', (e) => move(e.touches[0].clientX, e.touches[0].clientY, e), { passive: false });
    sheetEl.addEventListener('touchend', end);
    sheetEl.addEventListener('touchcancel', reset);
    [handleEl, headerEl].forEach((grip) => grip.addEventListener('mousedown', (e) => {
      if (e.button === 0 && !e.target.closest('button')) start(e.clientX, e.clientY, e.target);
    }));
    document.addEventListener('mousemove', (e) => { if (drag && e.buttons === 0) reset(); else move(e.clientX, e.clientY, e); });
    document.addEventListener('mouseup', end);
    window.addEventListener('blur', reset);
    pcwResetSheetDrag = reset;
  }
  // CHAT-ISSUES TASK-7A (Claude) END

  // CHAT-ISSUES TASK-7A/7B (Claude) START: dropdowns, labels and keyboard use (issues 2, 39, 40).
  let pcwIdSeq = 0;
  function pcwId(name) { return 'pcw-' + name + '-' + (++pcwIdSeq); }

  // Scrolls only the given container. scrollIntoView() would also shift the chat panel.
  function pcwRevealInScroller(node, scroller) {
    if (!node || !scroller) return;
    const n = node.getBoundingClientRect(), s = scroller.getBoundingClientRect();
    if (n.bottom > s.bottom) scroller.scrollTop += Math.min(n.bottom - s.bottom, n.top - s.top);
    else if (n.top < s.top) scroller.scrollTop -= s.top - n.top;
  }

  function pcwSetDropdown(wrap, open) {
    const trigger = wrap.querySelector('.pcw-dropdown-trigger');
    const list = wrap.querySelector('.pcw-dropdown-list');
    list.classList.toggle('open', open);
    trigger.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) return;
    // On short screens the list is also capped to the visible area, so all of it can be reached.
    const scroller = wrap.closest('.pcw-sheet-body, .pcw-body');
    list.style.maxHeight = '';
    if (list.offsetHeight > scroller.clientHeight - 12) list.style.maxHeight = (scroller.clientHeight - 12) + 'px';
    pcwRevealInScroller(wrap, scroller);
    pcwRevealInScroller(list, scroller);
  }

  function pcwCloseDropdowns(exceptNode) {
    if (!panelEl) return;
    panelEl.querySelectorAll('.pcw-dropdown-list.open').forEach((list) => {
      if (!exceptNode || !list.parentNode.contains(exceptNode)) pcwSetDropdown(list.parentNode, false);
    });
  }

  function pcwMarkSelected(list, value) {
    list.querySelectorAll('.pcw-dropdown-item').forEach((item) => {
      item.classList.toggle('selected', item.dataset.value === value);
      item.setAttribute('aria-pressed', String(item.dataset.value === value));
    });
  }

  // One behaviour for every dropdown. labelEl is the visible label, or null with a name.
  function pcwWireDropdown(wrap, labelEl, name) {
    const trigger = wrap.querySelector('.pcw-dropdown-trigger');
    const list = wrap.querySelector('.pcw-dropdown-list');
    const value = trigger.querySelector('.pcw-dropdown-label');
    trigger.id = pcwId('dropdown');
    value.id = pcwId('value');
    list.id = pcwId('list');
    list.setAttribute('role', 'group');
    trigger.setAttribute('aria-controls', list.id);
    trigger.setAttribute('aria-expanded', 'false');
    trigger.querySelector('.pcw-icon').setAttribute('aria-hidden', 'true');
    if (labelEl) {
      labelEl.id = pcwId('label');
      pcwLinkLabel(labelEl, trigger);
      trigger.setAttribute('aria-labelledby', labelEl.id + ' ' + value.id);
      list.setAttribute('aria-labelledby', labelEl.id);
    } else {
      const hidden = el('span', { id: pcwId('label'), hidden: '' }, name);
      wrap.appendChild(hidden);
      trigger.setAttribute('aria-labelledby', hidden.id + ' ' + value.id);
      list.setAttribute('aria-label', name);
    }
    trigger.addEventListener('click', () => pcwSetDropdown(wrap, !list.classList.contains('open')));
    // Choosing with the keyboard returns focus to the trigger, as the list is about to close.
    list.addEventListener('click', () => {
      if (list.contains(document.activeElement)) trigger.focus({ preventScroll: true });
    }, true);
    wrap.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      setTimeout(() => {
        if (wrap.contains(document.activeElement)) return;
        pcwSetDropdown(wrap, false);
        pcwRevealInScroller(document.activeElement, wrap.closest('.pcw-sheet-body, .pcw-body'));
      }, 0);
    });
  }

  // Tapping a label focuses its field. A dropdown is focused but not opened.
  function pcwLinkLabel(labelEl, field) {
    if (!field.id) field.id = pcwId('field');
    labelEl.setAttribute('for', field.id);
    if (field.tagName === 'BUTTON') {
      labelEl.addEventListener('click', (e) => { e.preventDefault(); field.focus(); });
    }
  }

  // WEBSITE-ISSUES TASK-21 (Claude, worker 21) START, issue 21: no browser pop-ups.
  // An error is placed directly after (or, with before = true, above) the thing that failed.
  function pcwClearError(anchor, before) {
    const node = anchor && (before ? anchor.previousElementSibling : anchor.nextElementSibling);
    if (node && node.classList.contains('pcw-inline-error')) node.remove();
  }

  function pcwShowError(anchor, text, before) {
    if (!anchor || !anchor.parentNode) return;
    pcwClearError(anchor, before);
    const dismiss = el('button', { type: 'button', title: 'Dismiss', 'aria-label': 'Dismiss message' }, '\u00d7');
    const note = el('div', { class: 'pcw-inline-error', role: 'alert' }, [el('span', { dir: 'auto' }, text), dismiss]);
    dismiss.addEventListener('click', (e) => { e.stopPropagation(); note.remove(); });
    anchor.parentNode.insertBefore(note, before ? anchor : anchor.nextSibling);
    const scroller = note.closest('.pcw-messages, .pcw-sheet-body, .pcw-body');
    pcwRevealInScroller(note, scroller);
  }

  // The error for one message sits under its bubble, above the time.
  function pcwShowRowError(row, text) {
    if (row) pcwShowError(row.querySelector('.pcw-msg-meta-row'), text, true);
  }

  // A yes/no question inside the chat panel. Resolves true only when the action button is tapped.
  let pcwConfirmClose = null;

  function pcwCancelConfirm() {
    if (pcwConfirmClose) pcwConfirmClose(false);
  }

  function pcwConfirm(text, okLabel) {
    if (pcwConfirmClose) return Promise.resolve(false); // one question at a time
    return new Promise((resolve) => {
      const returnFocus = document.activeElement;
      const textEl = el('p', { class: 'pcw-confirm-text', id: pcwId('confirm'), dir: 'auto' }, text);
      const cancel = el('button', { type: 'button', class: 'pcw-confirm-cancel' }, 'Cancel');
      const ok = el('button', { type: 'button', class: 'pcw-confirm-ok' }, okLabel);
      const overlay = el('div', { class: 'pcw-confirm' }, el('div', { class: 'pcw-confirm-box', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': textEl.id }, [
        textEl,
        el('div', { class: 'pcw-confirm-actions' }, [cancel, ok]),
      ]));
      pcwConfirmClose = (answer) => {
        pcwConfirmClose = null;
        overlay.remove();
        if (returnFocus && returnFocus.isConnected && returnFocus !== document.body) returnFocus.focus({ preventScroll: true });
        resolve(answer);
      };
      // Taps stay inside the question, so nothing behind it reacts to them.
      overlay.addEventListener('click', (e) => e.stopPropagation());
      cancel.addEventListener('click', () => pcwConfirmClose && pcwConfirmClose(false));
      ok.addEventListener('click', () => pcwConfirmClose && pcwConfirmClose(true));
      panelEl.appendChild(overlay);
      cancel.focus({ preventScroll: true });
    });
  }

  // Escape answers Cancel; Tab stays on the two buttons.
  function pcwConfirmKeydown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      pcwCancelConfirm();
    } else if (e.key === 'Tab') {
      const buttons = Array.from(panelEl.querySelectorAll('.pcw-confirm-actions button'));
      const next = buttons[(buttons.indexOf(document.activeElement) + 1) % buttons.length];
      e.preventDefault();
      next.focus();
    }
  }
  // WEBSITE-ISSUES TASK-21 END

  // Escape closes the open dropdown, then the sheet. Tab stays inside the open sheet.
  function pcwOnKeydown(e) {
    if (!state.panelOpen) return;
    if (pcwConfirmClose) { pcwConfirmKeydown(e); return; } // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
    // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
    if (e.key === 'Escape' && bellViewEl && bellViewEl.classList.contains('open')) {
      e.preventDefault(); e.stopPropagation(); pcwCloseBellView(true); return;
    }
    if (e.key === 'Escape' && wallViewEl && wallViewEl.classList.contains('open')) {
      e.preventDefault(); e.stopPropagation(); pcwCloseWallpaperView(); return;
    }
    const sheetOpen = optionsSheetEl && optionsSheetEl.classList.contains('open');
    if (e.key === 'Escape') {
      const list = panelEl.querySelector('.pcw-dropdown-list.open');
      if (!list && !sheetOpen) return;
      e.preventDefault();
      e.stopPropagation();
      if (!list) { closeOptionsSheet(); return; }
      const wrap = list.parentNode;
      pcwSetDropdown(wrap, false);
      wrap.querySelector('.pcw-dropdown-trigger').focus();
    } else if (e.key === 'Tab' && sheetOpen) {
      const items = Array.from(optionsSheetEl.querySelectorAll('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])'))
        .filter((node) => !node.disabled && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden');
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      const outside = !optionsSheetEl.contains(document.activeElement);
      if (e.shiftKey && (outside || document.activeElement === first)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (outside || document.activeElement === last)) { e.preventDefault(); first.focus(); }
    }
  }
  // CHAT-ISSUES TASK-7A/7B (Claude) END

  let optionsSheetEl, optionsBackdropEl;
  let pcwShowSetting = null; // WEBSITE-ISSUES TASK-26A (Claude, worker 26): set by buildOptionsSheet()
  let pcwResetPinSection = null; // CHAT-ISSUES TASK-5B (Claude): set by buildOptionsSheet()
  const SOUND_PREF_KEY = 'pc_chat_sound_enabled';

  let _pcwAudioCtx = null;
  function pcwGetAudioCtx() {
    if (!_pcwAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      _pcwAudioCtx = new Ctx();
    }
    if (_pcwAudioCtx.state === 'suspended') _pcwAudioCtx.resume();
    return _pcwAudioCtx;
  }

  function pcwSoundsEnabled() {
    return localStorage.getItem(SOUND_PREF_KEY) !== '0';
  }

  function pcwPlayTone(freq, durationMs, type = 'sine', volume = 0.08) {
    if (!pcwSoundsEnabled()) return;
    const ctx = pcwGetAudioCtx();
    if (!ctx) return;
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.value = volume;
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durationMs / 1000);
    } catch (e) { /* non-critical */ }
  }

  function pcwPlaySendSound() { pcwPlayTone(880, 90, 'sine', 0.07); }
  function pcwPlayReceiveSound() {
    pcwPlayTone(660, 110, 'sine', 0.07);
    setTimeout(() => pcwPlayTone(880, 110, 'sine', 0.07), 90);
  }
  function pcwPlayDeleteSound() { pcwPlayTone(220, 140, 'triangle', 0.06); }
  function pcwPlayRecordStartSound() { pcwPlayTone(520, 70, 'square', 0.05); }
  function pcwPlayRecordStopSound() { pcwPlayTone(340, 70, 'square', 0.05); }

  // CHAT-ISSUES TASK-4 (Claude): the password panel, remembered-device list and their helpers were removed.

  // CHAT-ISSUES TASK-6B (Claude): module level, so the lock functions below can reach them.
  let lockToggleEl, lockImmediateToggleEl, lockDelayPanel, lockDescEl, lockChipsRow;

  // ── Chat background: stays on this device, never uploaded ──────────────
  const WALLPAPER_KEY = 'pc_chat_wallpaper';
  const SHADE_KEY = 'pc_chat_wallpaper_shade'; // -60 (darker) to 80 (lighter)
  function pcwReadShade() {
    try {
      const v = localStorage.getItem(SHADE_KEY);
      const n = v === null || v === '' ? 30 : Number(v);
      return Number.isFinite(n) ? Math.max(-60, Math.min(80, n)) : 30;
    } catch (e) { return 30; }
  }
  function pcwShadeColor(n) { return n >= 0 ? 'rgba(255,255,255,' + n / 100 + ')' : 'rgba(0,0,0,' + -n / 100 + ')'; }
  function pcwShadeText(n) { return n === 0 ? 'Original' : (n > 0 ? 'Lighter ' : 'Darker ') + Math.abs(n) + '%'; }
  const WALLPAPER_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  const WALLPAPER_MAX_BYTES = 5 * 1024 * 1024;
  const WALLPAPER_ICON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
  let wallViewEl = null, wallPending = null;

  function pcwReadWallpaper() {
    try {
      const v = localStorage.getItem(WALLPAPER_KEY) || '';
      return /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(v) ? v : '';
    } catch (e) { return ''; }
  }
  function pcwApplyWallpaper() {
    const data = pcwReadWallpaper();
    panelEl.classList.toggle('pcw-has-wallpaper', !!data);
    panelEl.style.setProperty('--pcw-shade', pcwShadeColor(pcwReadShade()));
    if (data) panelEl.style.setProperty('--pcw-wallpaper', 'url("' + data + '")');
    else panelEl.style.removeProperty('--pcw-wallpaper');
  }
  // Shrinks the photo so it fits in browser storage.
  function pcwShrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        let quality = 0.82, data = canvas.toDataURL('image/jpeg', quality);
        while (data.length > 900000 && quality > 0.4) { quality -= 0.12; data = canvas.toDataURL('image/jpeg', quality); }
        resolve(data);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
      img.src = url;
    });
  }
  function pcwBuildWallpaperView() {
    const icon = (name) => pcwIcon(name); // CHAT-ISSUES TASK-10E (Claude)
    const back = el('button', { class: 'pcw-icon-btn pcw-wall-back', type: 'button', title: 'Back', 'aria-label': 'Back to chat' }, icon('arrow-left'));
    const close = el('button', { class: 'pcw-icon-btn pcw-wall-close', type: 'button', title: 'Close', 'aria-label': 'Close chat' }, icon('times'));
    const preview = el('div', { class: 'pcw-wall-preview' }, [
      el('span', { class: 'pcw-wall-tag name' }, 'Pet Center'),
      el('span', { class: 'pcw-wall-bubble' }, 'Hello, how can we help?'),
      el('span', { class: 'pcw-wall-tag' }, '10:24 AM'),
      el('span', { class: 'pcw-wall-bubble mine' }, 'I would like to adopt'),
      el('span', { class: 'pcw-wall-tag mine' }, 'Edit   Delete'),
    ]);
    const slider = el('input', { type: 'range', min: '-60', max: '80', step: '5', 'aria-label': 'Background brightness' });
    const shadeText = el('em', {});
    const shade = el('label', { class: 'pcw-wall-shade' }, [el('span', {}, ['Brightness', shadeText]), slider]);
    const input = el('input', { type: 'file', accept: WALLPAPER_TYPES.join(','), class: 'pcw-wall-input', tabindex: '-1' });
    const drop = el('div', { class: 'pcw-wall-drop', role: 'button', tabindex: '0' });
    drop.innerHTML = WALLPAPER_ICON + '<strong>Choose a photo</strong><span>or drag it here. JPG, PNG or WEBP, up to 5MB</span>';
    const file = el('div', { class: 'pcw-wall-file' });
    const msg = el('div', { class: 'pcw-wall-msg', role: 'status' });
    const save = el('button', { type: 'button', class: 'pcw-wall-save' }, 'Set background');
    const reset = el('button', { type: 'button', class: 'pcw-wall-reset' }, 'Use default background');
    const view = el('div', { class: 'pcw-wall-view', role: 'region', 'aria-label': 'Chat background' }, [
      el('div', { class: 'pcw-header pcw-wall-header' }, [
        el('div', {}, [el('h3', {}, 'Chat background'), el('div', { class: 'pcw-sub' }, 'Saved on this device only')]),
        el('div', { class: 'pcw-header-btns' }, [back, close]),
      ]),
      el('div', { class: 'pcw-wall-body' }, [preview, shade, drop, input, file, msg, save, reset]),
    ]);
    const show = () => {
      const data = wallPending ? wallPending.data : pcwReadWallpaper();
      const level = Number(slider.value), tint = pcwShadeColor(level);
      preview.style.backgroundImage = data ? 'linear-gradient(' + tint + ',' + tint + '), url("' + data + '")' : 'none';
      slider.disabled = !data;
      shadeText.textContent = data ? pcwShadeText(level) : 'Choose a photo first';
      slider.setAttribute('aria-valuetext', pcwShadeText(level));
      save.disabled = !wallPending && !(data && level !== pcwReadShade());
      save.textContent = wallPending || !data ? 'Set background' : 'Save brightness';
      reset.disabled = !pcwReadWallpaper();
      file.innerHTML = '';
      if (!wallPending) return;
      const remove = el('button', { type: 'button', 'aria-label': 'Remove chosen photo' }, icon('times'));
      remove.addEventListener('click', () => { wallPending = null; msg.textContent = ''; show(); });
      file.append(el('img', { src: wallPending.data, alt: '' }), el('span', {}, wallPending.name), remove);
    };
    const take = async (files) => {
      const f = files && files[0];
      if (!f) return;
      msg.textContent = '';
      if (!WALLPAPER_TYPES.includes(f.type)) { msg.textContent = 'Please choose a JPG, PNG or WEBP photo.'; return; }
      if (f.size > WALLPAPER_MAX_BYTES) { msg.textContent = 'That photo is over 5MB.'; return; }
      try { wallPending = { name: f.name, data: await pcwShrinkImage(f) }; }
      catch (e) { msg.textContent = 'That file could not be read as a photo.'; return; }
      show();
    };
    drop.addEventListener('click', () => input.click());
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    ['dragenter', 'dragover'].forEach((ev) => view.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('dragover'); }));
    ['dragleave', 'drop', 'dragend'].forEach((ev) => view.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('dragover'); }));
    view.addEventListener('drop', (e) => take(e.dataTransfer && e.dataTransfer.files));
    input.addEventListener('change', () => { take(input.files).then(() => { input.value = ''; }); });
    save.addEventListener('click', () => {
      try {
        if (wallPending) localStorage.setItem(WALLPAPER_KEY, wallPending.data);
        localStorage.setItem(SHADE_KEY, slider.value);
      }
      catch (e) { msg.textContent = 'Your browser has no room to save this photo. Try a smaller one.'; return; }
      pcwApplyWallpaper();
      pcwCloseWallpaperView();
    });
    reset.addEventListener('click', () => {
      try { localStorage.removeItem(WALLPAPER_KEY); localStorage.removeItem(SHADE_KEY); } catch (e) { /* ignore */ }
      slider.value = '30';
      wallPending = null;
      pcwApplyWallpaper();
      msg.textContent = 'Default background restored.';
      show();
    });
    back.addEventListener('click', pcwCloseWallpaperView);
    close.addEventListener('click', closePanel);
    slider.addEventListener('input', show);
    view.pcwShow = () => { msg.textContent = ''; slider.value = String(pcwReadShade()); show(); };
    panelEl.appendChild(view);
    return view;
  }
  function pcwOpenWallpaperView() {
    if (!wallViewEl) wallViewEl = pcwBuildWallpaperView();
    wallPending = null;
    wallViewEl.pcwShow();
    wallViewEl.classList.add('open');
    Array.from(panelEl.children).forEach((c) => { if (c !== wallViewEl) c.inert = true; });
    wallViewEl.querySelector('.pcw-wall-back').focus({ preventScroll: true });
  }
  function pcwCloseWallpaperView() {
    if (!wallViewEl || !wallViewEl.classList.contains('open')) return;
    wallViewEl.classList.remove('open');
    Array.from(panelEl.children).forEach((c) => { c.inert = false; });
    wallPending = null;
    const menu = panelEl.querySelector('.pcw-header-btns button[title="Options"]');
    if (menu && state.panelOpen) menu.focus({ preventScroll: true });
  }

  function buildOptionsSheet() {
    optionsBackdropEl = el('div', { class: 'pcw-sheet-backdrop' });
    const handle = el('div', { class: 'pcw-sheet-handle' });
    const closeBtn = el('button', { class: 'pcw-sheet-close', type: 'button', title: 'Close', 'aria-label': 'Close options' }, '\u00d7');

    const soundEnabled = localStorage.getItem(SOUND_PREF_KEY) !== '0';
    // CHAT-ISSUES TASK-7B (Claude): switches have a name and a state.
    const soundToggle = el('button', { type: 'button', class: 'pcw-toggle-switch' + (soundEnabled ? ' on' : ''),
      role: 'switch', 'aria-label': 'Play the sounds', 'aria-checked': String(soundEnabled) });
    soundToggle.addEventListener('click', () => {
      soundToggle.classList.toggle('on');
      const nowOn = soundToggle.classList.contains('on');
      soundToggle.setAttribute('aria-checked', String(nowOn));
      localStorage.setItem(SOUND_PREF_KEY, nowOn ? '1' : '0');
    });

    const soundRow = el('div', { class: 'pcw-option-row' }, [
      el('div', { class: 'pcw-option-icon' }, pcwIcon('bell')),
      el('div', { class: 'pcw-option-label' }, 'Play the sounds'),
      soundToggle,
    ]);

    const transcriptRow = el('button', { type: 'button', class: 'pcw-option-row pcw-option-clickable' }, [
      el('span', { class: 'pcw-option-icon', 'aria-hidden': 'true' }, pcwIcon('download')),
      el('span', { class: 'pcw-option-label' }, 'Download transcript'),
    ]);
    transcriptRow.addEventListener('click', downloadTranscript);

    const accessibilityRow = el('button', { type: 'button', class: 'pcw-option-row pcw-option-clickable', 'aria-expanded': 'false' }, [
      el('span', { class: 'pcw-option-icon', 'aria-hidden': 'true' }, pcwIcon('universal-access')),
      el('span', { class: 'pcw-option-label' }, 'Accessibility'),
      pcwIcon('chevron-down', 'pcw-option-chevron'),
    ]);
    const accessibilityPanel = el('div', { class: 'pcw-accessibility-panel' });

    const A11Y_OPTIONS = [
      { key: 'largeText',  icon: 'text-height',  title: 'Larger text',         panelClass: 'pcw-a11y-large-text' },
      { key: 'contrast',   icon: 'adjust',        title: 'High contrast',       panelClass: 'pcw-a11y-high-contrast' },
      { key: 'srHints',    icon: 'volume-up',     title: 'Screen reader hints', panelClass: null },
      { key: 'reduceMotion', icon: 'hand-pointer', title: 'Reduce motion',      panelClass: 'pcw-a11y-reduce-motion' },
    ];
    const A11Y_PREF_KEY = 'pc_chat_a11y_prefs';

    function loadA11yPrefs() {
      try { return JSON.parse(localStorage.getItem(A11Y_PREF_KEY)) || {}; }
      catch (e) { return {}; }
    }
    function saveA11yPrefs(prefs) {
      localStorage.setItem(A11Y_PREF_KEY, JSON.stringify(prefs));
    }
    function applyA11yPref(opt, isOn) {
      if (opt.panelClass) {
        panelEl.classList.toggle(opt.panelClass, isOn);
      }
      if (opt.key === 'srHints') {
        if (bodyEl) bodyEl.setAttribute('aria-live', isOn ? 'polite' : 'off');
      }
    }

    const a11yPrefs = loadA11yPrefs();
    const a11yButtons = {};
    A11Y_OPTIONS.forEach(opt => {
      const isOn = !!a11yPrefs[opt.key];
      applyA11yPref(opt, isOn);
      const btn = el('button', { type: 'button', class: 'pcw-a11y-icon-btn' + (isOn ? ' active' : ''), title: opt.title, 'aria-label': opt.title, 'aria-pressed': isOn ? 'true' : 'false' }, pcwIcon(opt.icon));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const nowOn = !btn.classList.contains('active');
        btn.classList.toggle('active', nowOn);
        btn.setAttribute('aria-pressed', nowOn ? 'true' : 'false');
        applyA11yPref(opt, nowOn);
        const prefs = loadA11yPrefs();
        prefs[opt.key] = nowOn;
        saveA11yPrefs(prefs);
        dlog('accessibility: ' + opt.key + ' = ' + nowOn);
      });
      a11yButtons[opt.key] = btn;
      accessibilityPanel.appendChild(btn);
    });

    accessibilityRow.addEventListener('click', () => {
      const isOpen = accessibilityPanel.classList.toggle('open');
      accessibilityRow.classList.toggle('open', isOpen);
      accessibilityRow.setAttribute('aria-expanded', String(isOpen));
    });

    const pinRow = el('button', { type: 'button', class: 'pcw-option-row pcw-option-clickable', 'aria-expanded': 'false' }, [
      el('span', { class: 'pcw-option-icon', 'aria-hidden': 'true' }, pcwIcon('lock')),
      el('span', { class: 'pcw-option-label' }, 'PIN Protection'),
      pcwIcon('chevron-down', 'pcw-option-chevron'),
    ]);
    const pinPanel = el('div', { class: 'pcw-pin-panel' });

    // CHAT-ISSUES TASK-5B (Claude) START: every PIN request names the chat (issue 1). Set, change
    // and remove revoke all tokens on the server, so the new one in the reply is stored.
    async function pcwPinRequest(action, extra) {
      const chatId = state.chatId;
      const rotates = action !== 'status';
      // While set, pcwOnSessionRejected() ignores a 401 caused by the token being replaced.
      if (rotates) state.tokenRotating = true;
      try {
        const json = await apiPost('chat-pin-manage.php', Object.assign({ action, chatId }, extra));
        if (json.success && json.sessionToken && state.chatId === chatId) {
          state.sessionToken = json.sessionToken;
          localStorage.setItem(CONFIG.storageKeyChatId, chatId);
          localStorage.setItem(CONFIG.storageKeyToken, json.sessionToken);
        }
        return json;
      } finally {
        if (rotates) state.tokenRotating = false;
      }
    }

    async function loadPinStatus(successText) {
      const chatId = state.chatId;
      try {
        const json = await pcwPinRequest('status');
        if (state.chatId !== chatId) return;
        if (json.success && json.authTier) { renderPinPanel(json.authTier, successText); return; }
        showPinLoadError(json.error);
      } catch (err) {
        dlog('pin status load failed: ' + err.message, 'error');
        showPinLoadError();
      }
    }

    function showPinLoadError(text) {
      pinPanel.innerHTML = '';
      pinPanel.appendChild(el('div', { class: 'pcw-pin-msg error' }, text || 'Could not load PIN settings. Please try again.'));
      lockSection.style.display = 'none';
    }

    // One PIN change at a time; the panel is redrawn from the server's answer.
    let pinBusy = false;
    async function submitPinChange(action, extra, msgEl, successText, failText) {
      if (pinBusy) return;
      pinBusy = true;
      try {
        const json = await pcwPinRequest(action, extra);
        if (json.success) {
          // The lock needs a PIN, so removing the PIN also switches the local lock setting off.
          if (action === 'remove') {
            const off = Object.assign(loadLocalLockPrefs(), { enabled: false });
            saveLocalLockPrefs(off);
            pcwRenderLockSettings(off);
          }
          await loadPinStatus(successText);
          // CHAT-ISSUES TASK-7B (Claude): the redraw removed the focused button.
          if (optionsSheetEl.classList.contains('open') && !optionsSheetEl.contains(document.activeElement)) pinRow.focus({ preventScroll: true });
        } else {
          msgEl.textContent = json.error || failText;
          msgEl.className = 'pcw-pin-msg error';
        }
      } catch (err) {
        msgEl.textContent = 'Network error.';
        msgEl.className = 'pcw-pin-msg error';
      } finally {
        pinBusy = false;
      }
    }
    // CHAT-ISSUES TASK-5B (Claude) END

    function renderPinPanel(authTier, successText) {
      pinPanel.innerHTML = '';
      // CHAT-ISSUES TASK-7B (Claude): PIN fields are named, Enter submits, results are read out.
      queueMicrotask(() => {
        pinPanel.querySelectorAll('input').forEach((input) => {
          input.setAttribute('aria-label', input.placeholder);
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') pinPanel.querySelector('.pcw-pin-save').click(); });
        });
        pinPanel.querySelector('.pcw-pin-msg').setAttribute('role', 'status');
      });
      // CHAT-ISSUES TASK-5B (Claude): the lock and its timing are offered once a PIN exists.
      lockSection.style.display = authTier === 'pin' ? '' : 'none';
      pcwBellSetPin(authTier === 'pin'); // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
      if (authTier === 'pin') pcwLockSyncFromServer(); // CHAT-ISSUES TASK-6B (Claude)
      if (authTier === 'none') {
        const newPinInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'New 6-digit PIN', class: 'pcw-pin-new' });
        const confirmPinInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'Confirm PIN', class: 'pcw-pin-confirm' });
        const msgEl = el('div', { class: 'pcw-pin-msg' });
        const actions = el('div', { class: 'pcw-pin-actions' }, [
          el('button', { type: 'button', class: 'pcw-pin-save' }, 'Set PIN'),
          el('button', { type: 'button', class: 'pcw-pin-remove', style: 'display:none;' }, 'Remove PIN'),
        ]);
        actions.querySelector('.pcw-pin-save').addEventListener('click', async () => {
          const pin = newPinInput.value.trim();
          const confirm = confirmPinInput.value.trim();
          if (!/^\d{6}$/.test(pin)) { msgEl.textContent = 'PIN must be exactly 6 digits.'; msgEl.className = 'pcw-pin-msg error'; return; }
          if (pin !== confirm) { msgEl.textContent = 'PINs do not match.'; msgEl.className = 'pcw-pin-msg error'; return; }
          await submitPinChange('set', { newPin: pin }, msgEl, 'PIN set successfully.', 'Failed to set PIN.');
        });
        pinPanel.append(newPinInput, confirmPinInput, msgEl, actions);
        if (successText) { msgEl.textContent = successText; msgEl.className = 'pcw-pin-msg success'; }
      } else if (authTier === 'pin') {
        const currPinInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'Current PIN', class: 'pcw-pin-current' });
        const newPinInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'New 6-digit PIN', class: 'pcw-pin-new' });
        const confirmPinInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'Confirm PIN', class: 'pcw-pin-confirm' });
        const msgEl = el('div', { class: 'pcw-pin-msg' });
        const actions = el('div', { class: 'pcw-pin-actions' }, [
          el('button', { type: 'button', class: 'pcw-pin-save' }, 'Change PIN'),
          el('button', { type: 'button', class: 'pcw-pin-remove' }, 'Remove PIN'),
        ]);
        actions.querySelector('.pcw-pin-save').addEventListener('click', async () => {
          const curr = currPinInput.value.trim();
          const pin = newPinInput.value.trim();
          const confirm = confirmPinInput.value.trim();
          if (!/^\d{6}$/.test(curr) || !/^\d{6}$/.test(pin)) { msgEl.textContent = 'PIN must be exactly 6 digits.'; msgEl.className = 'pcw-pin-msg error'; return; }
          if (pin !== confirm) { msgEl.textContent = 'PINs do not match.'; msgEl.className = 'pcw-pin-msg error'; return; }
          await submitPinChange('change', { currentPin: curr, newPin: pin }, msgEl, 'PIN changed successfully.', 'Failed to change PIN.');
        });
        actions.querySelector('.pcw-pin-remove').addEventListener('click', async () => {
          const curr = currPinInput.value.trim();
          if (!/^\d{6}$/.test(curr)) { msgEl.textContent = 'Enter your current PIN to remove it.'; msgEl.className = 'pcw-pin-msg error'; return; }
          // WEBSITE-ISSUES TASK-21 (Claude, worker 21), issue 21: asked inside the chat.
          if (!(await pcwConfirm('Remove PIN protection from this chat? Signing in will then need only the emailed code.', 'Remove PIN'))) return;
          await submitPinChange('remove', { currentPin: curr }, msgEl, 'PIN removed.', 'Failed to remove PIN.');
        });
        pinPanel.append(currPinInput, newPinInput, confirmPinInput, msgEl, actions);
        if (successText) { msgEl.textContent = successText; msgEl.className = 'pcw-pin-msg success'; }
      }
    }

    pinRow.addEventListener('click', () => {
      const isOpen = pinPanel.classList.toggle('open');
      pinRow.classList.toggle('open', isOpen);
      pinRow.setAttribute('aria-expanded', String(isOpen));
      if (isOpen) loadPinStatus();
    });

    const endSessionRow = el('button', { type: 'button', class: 'pcw-option-row pcw-option-clickable' }, [
      el('span', { class: 'pcw-option-icon', style: 'background:rgba(239,68,68,0.15);color:#ef4444;', 'aria-hidden': 'true' }, pcwIcon('rotate-left')),
      el('span', { class: 'pcw-option-label' }, 'End chat session'),
    ]);
    endSessionRow.addEventListener('click', endChatSession);

    // CHAT-ISSUES TASK-6B (Claude) START: each control saves the setting on the server, which is
    // what enforces the lock. The rows are redrawn from what was saved.
    lockToggleEl = el('button', { type: 'button', class: 'pcw-toggle-switch', role: 'switch', 'aria-label': 'Lock this conversation' });
    lockDescEl = el('div', { class: 'pcw-lock-desc', id: pcwId('lockdesc'), role: 'status' }, LOCK_DESC_DEFAULT);
    lockToggleEl.setAttribute('aria-describedby', lockDescEl.id);
    lockToggleEl.addEventListener('click', () => pcwChangeLockPrefs({ enabled: !loadLocalLockPrefs().enabled }));

    const lockRow = el('div', { class: 'pcw-option-row' }, [
      el('div', { class: 'pcw-option-icon' }, pcwIcon('hourglass')),
      el('div', {}, [
        el('div', { class: 'pcw-option-label' }, 'Lock this conversation'),
        lockDescEl,
      ]),
      lockToggleEl,
    ]);

    lockDelayPanel = el('div', { class: 'pcw-lock-delay-panel' });
    lockImmediateToggleEl = el('button', { type: 'button', class: 'pcw-toggle-switch', role: 'switch', 'aria-label': 'Lock immediately' });
    const immediateRow = el('div', { class: 'pcw-option-row', style: 'border-bottom:none;padding:6px 0 4px;' }, [
      el('div', { class: 'pcw-option-icon', style: 'width:28px;height:28px;font-size:12px;' }, pcwIcon('bolt')),
      el('div', {}, [
        el('div', { class: 'pcw-option-label', style: 'font-size:12.5px;' }, 'Lock immediately'),
        el('div', { class: 'pcw-lock-desc' }, 'No delay — locks the instant the chat is closed.'),
      ]),
      lockImmediateToggleEl,
    ]);
    lockImmediateToggleEl.addEventListener('click', () =>
      pcwChangeLockPrefs({ mode: loadLocalLockPrefs().mode === 'immediate' ? 'delay' : 'immediate' }));

    lockChipsRow = el('div', { class: 'pcw-lock-delay-chips', style: 'display:flex;gap:8px;flex-wrap:wrap;padding:2px 4px 4px;' });
    LOCK_DELAY_OPTIONS_SECONDS.forEach((secs) => {
      const chip = el('button', { type: 'button', class: 'pcw-lock-delay-chip', 'data-secs': String(secs) }, Math.round(secs / 60) + ' min');
      chip.addEventListener('click', () => pcwChangeLockPrefs({ delaySeconds: secs, mode: 'delay' }));
      lockChipsRow.appendChild(chip);
    });

    lockDelayPanel.append(immediateRow, lockChipsRow);
    pcwRenderLockSettings(loadLocalLockPrefs());
    // CHAT-ISSUES TASK-6B (Claude) END

    const languageRow = el('button', { type: 'button', class: 'pcw-option-row pcw-option-clickable', 'aria-expanded': 'false' }, [
      el('span', { class: 'pcw-option-icon', 'aria-hidden': 'true' }, pcwIcon('language')),
      el('span', { class: 'pcw-option-label' }, 'Chat language'),
      pcwIcon('chevron-down', 'pcw-option-chevron'),
    ]);
    const languagePanel = el('div', { class: 'pcw-accessibility-panel ap4-lang-panel', style: 'flex-direction:column;align-items:stretch;gap:10px;' });

    let optionsSelectedLanguage = resolveDefaultLanguage();
    const optLangDropdownWrap = el('div', { class: 'pcw-dropdown' });
    const optLangDropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger has-value' }, [
      el('span', { class: 'pcw-dropdown-label' }, SUPPORTED_LANGUAGES[optionsSelectedLanguage] || SUPPORTED_LANGUAGES[DEFAULT_LANGUAGE]),
      pcwIcon('chevron-down', 'pcw-dropdown-chevron'),
    ]);
    const optLangDropdownList = el('div', { class: 'pcw-dropdown-list' });
    const langSavedMsg = el('div', { class: 'pcw-field-hint', role: 'status', style: 'display:none;color:#10b981;' }, 'Language updated.');
    const langErrorMsg = el('div', { class: 'pcw-field-hint', role: 'alert', style: 'display:none;color:#ef4444;' }, 'Could not update language. Please try again.');

    Object.keys(SUPPORTED_LANGUAGES).forEach(code => {
      const nativeName = SUPPORTED_LANGUAGES[code];
      const item = el('button', {
        type: 'button',
        class: 'pcw-dropdown-item' + (code === optionsSelectedLanguage ? ' selected' : ''),
        'aria-pressed': String(code === optionsSelectedLanguage),
        lang: code,
        'data-value': code,
      }, [
        el('span', { class: 'pcw-dropdown-item-label' }, nativeName),
        el('span', { class: 'pcw-dropdown-item-radio' }),
      ]);
      // CHAT-ISSUES TASK-11 (Claude) START: a failed save puts the saved language back.
      item.addEventListener('click', async () => {
        const chatId = state.chatId;
        const previous = (chatId && state.preferredLanguage) || optionsSelectedLanguage; // last saved value
        const seq = ++pcwLangSeq;
        const hadChoice = pcwLanguageChosen(); // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
        localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
        showOptionsLanguage(code);
        pcwSetDropdown(optLangDropdownWrap, false);
        langSavedMsg.style.display = 'none';
        langErrorMsg.style.display = 'none';
        if (!chatId) {
          langSavedMsg.style.display = 'block';
          return;
        }
        let failure = null;
        pcwLangSaving++;
        try {
          const json = await apiPost('chat-update-language.php', { chatId, preferredLanguage: code });
          if (!json.success) failure = json.error || 'unknown';
        } catch (e) {
          failure = e.message;
        }
        pcwLangSaving--;
        if (state.chatId && state.chatId !== chatId) return; // another chat is open now
        if (failure === null) {
          state.preferredLanguage = code;
          pcwQueueTranslations(); // WEBSITE-ISSUES TASK-27B (Claude, worker 27): redraw in the new language
        }
        else if (seq === pcwLangSeq) pcwForgetLanguageChoice(hadChoice); // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
        pcwBellRender(); // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
        if (seq !== pcwLangSeq) return; // a newer pick owns the screen
        if (failure === null) {
          langSavedMsg.style.display = 'block';
          dlog('chat language updated to ' + code);
        } else {
          if (hadChoice) localStorage.setItem(LANGUAGE_STORAGE_KEY, previous); // TASK-26A: see above
          showOptionsLanguage(previous);
          langErrorMsg.style.display = 'block';
          dlog('chat language update failed: ' + failure, 'error');
        }
      });
      // CHAT-ISSUES TASK-11 (Claude) END
      optLangDropdownList.appendChild(item);
    });

    optLangDropdownWrap.appendChild(optLangDropdownTrigger);
    optLangDropdownWrap.appendChild(optLangDropdownList);
    pcwWireDropdown(optLangDropdownWrap, null, 'Chat language'); // CHAT-ISSUES TASK-7A/7B (Claude)

    const langNotice = el('div', { class: 'pcw-field-hint' }, LANGUAGE_NOTICE); // CHAT-ISSUES TASK-11 (Claude)

    // CHAT-ISSUES TASK-11 (Claude) START: the sheet is built once, so the picker is
    // refreshed each time it opens and when the server reports the chat's language.
    function showOptionsLanguage(code) {
      optionsSelectedLanguage = code;
      optLangDropdownTrigger.querySelector('.pcw-dropdown-label').textContent = SUPPORTED_LANGUAGES[code];
      pcwMarkSelected(optLangDropdownList, code);
    }
    pcwSyncLanguagePicker = (clearMessages) => {
      if (clearMessages) {
        langSavedMsg.style.display = 'none';
        langErrorMsg.style.display = 'none';
      }
      if (pcwLangSaving) return; // the pick being saved stays on screen
      const saved = state.chatId && SUPPORTED_LANGUAGES[state.preferredLanguage] ? state.preferredLanguage : null;
      showOptionsLanguage(saved || resolveDefaultLanguage());
    };
    // CHAT-ISSUES TASK-11 (Claude) END

    languagePanel.appendChild(optLangDropdownWrap);
    languagePanel.appendChild(langSavedMsg);
    languagePanel.appendChild(langErrorMsg);
    languagePanel.appendChild(langNotice);

    languageRow.addEventListener('click', () => {
      const isOpen = languagePanel.classList.toggle('open');
      languageRow.classList.toggle('open', isOpen);
      languageRow.setAttribute('aria-expanded', String(isOpen));
      if (!isOpen) pcwSetDropdown(optLangDropdownWrap, false);
    });

    // CHAT-ISSUES TASK-5B (Claude) START: one PIN section, shown only while a chat is open.
    // The lock rows sit inside it and appear only while it is expanded and a PIN is set.
    const lockSection = el('div', { class: 'pcw-lock-section', style: 'display:none;' }, [lockRow, lockDelayPanel]);
    const pinBody = el('div', { class: 'pcw-pin-body', style: 'display:none;' }, [pinPanel, lockSection]);
    const pinSection = el('div', { class: 'pcw-pin-section' }, [pinRow, pinBody]);
    pinRow.addEventListener('click', () => {
      pinBody.style.display = pinRow.classList.contains('open') ? '' : 'none';
      // Bring the opened section to the top of the sheet, after its opening animation.
      if (pinRow.classList.contains('open')) setTimeout(() => {
        const scroller = pinSection.parentNode;
        scroller.scrollTo({ top: scroller.scrollTop + pinSection.getBoundingClientRect().top - scroller.getBoundingClientRect().top, behavior: 'smooth' });
      }, 350);
    });
    pcwResetPinSection = () => {
      pinSection.style.display = state.mode === 'live' && state.chatId ? '' : 'none';
      pinRow.classList.remove('open');
      pinRow.setAttribute('aria-expanded', 'false');
      pinPanel.classList.remove('open');
      pinPanel.innerHTML = '';
      pinBody.style.display = 'none';
      lockSection.style.display = 'none';
    };
    // CHAT-ISSUES TASK-5B (Claude) END

    const wallpaperIcon = el('div', { class: 'pcw-option-icon' });
    wallpaperIcon.innerHTML = WALLPAPER_ICON;
    const wallpaperRow = el('button', { type: 'button', class: 'pcw-option-row pcw-option-clickable pcw-wallpaper-row' }, [
      wallpaperIcon, el('div', { class: 'pcw-option-label' }, 'Change background'),
    ]);
    wallpaperRow.addEventListener('click', () => { closeOptionsSheet(); pcwOpenWallpaperView(); });

    const body = el('div', { class: 'pcw-sheet-body' }, [
      soundRow, transcriptRow, wallpaperRow, accessibilityRow, accessibilityPanel,
      pinSection,
      languageRow, languagePanel,
      endSessionRow,
    ]);

    // WEBSITE-ISSUES TASK-26A (Claude, worker 26) START: a recommendation opens its exact setting.
    // The PIN and lock controls appear only after the server answers, so they are waited for.
    pcwShowSetting = (key) => {
      const row = key === 'language' ? languageRow : pinRow;
      if (!row.classList.contains('open')) row.click();
      const find = {
        language: () => optLangDropdownTrigger,
        pin: () => pinPanel.querySelector('.pcw-pin-new'),
        lock: () => (lockSection.style.display !== 'none' ? lockToggleEl : null),
      }[key];
      let tries = 0;
      const reveal = () => {
        if (!optionsSheetEl.classList.contains('open') || !row.classList.contains('open')) return;
        const target = find();
        if (!target) { if (++tries < 50) setTimeout(reveal, 100); return; }
        const top = key === 'language' ? languageRow : key === 'lock' ? lockRow : pinRow;
        body.scrollTop += top.getBoundingClientRect().top - body.getBoundingClientRect().top;
        target.focus({ preventScroll: true });
      };
      setTimeout(reveal, 450); // after the opening animation and the PIN section's own scroll
    };
    // WEBSITE-ISSUES TASK-26A (Claude, worker 26) END

    optionsSheetEl = el('div', { class: 'pcw-options-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Chat options' }, [
      handle,
      el('div', { class: 'pcw-sheet-header' }, [el('h3', {}, 'Options'), closeBtn]),
      body,
    ]);

    closeBtn.addEventListener('click', closeOptionsSheet);
    optionsBackdropEl.addEventListener('click', (e) => { if (e.target === optionsBackdropEl) closeOptionsSheet(); });
    pcwEnableDragToClose(optionsSheetEl, handle, closeOptionsSheet, optionsSheetEl.querySelector('.pcw-sheet-header'));

    panelEl.appendChild(optionsBackdropEl);
    panelEl.appendChild(optionsSheetEl);
  }

  let pcwSheetReturnFocus = null; // CHAT-ISSUES TASK-7B (Claude)

  function openOptionsSheet() {
    if (optionsSheetEl.classList.contains('open')) return;
    pcwResetPinSection(); // CHAT-ISSUES TASK-5B (Claude): PIN rows only with an open chat
    optionsSheetEl.querySelectorAll('.pcw-inline-error').forEach(node => node.remove()); // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
    pcwSyncLanguagePicker(true); // CHAT-ISSUES TASK-11 (Claude)
    pcwCloseDropdowns();
    pcwSheetReturnFocus = document.activeElement;
    optionsSheetEl.classList.add('open');
    optionsBackdropEl.classList.add('show');
    pcwLockBodyScroll();
    optionsSheetEl.querySelector('.pcw-sheet-close').focus({ preventScroll: true });
  }
  function closeOptionsSheet() {
    if (!optionsSheetEl.classList.contains('open')) return; // keeps the scroll lock count right
    pcwResetSheetDrag();
    pcwCloseDropdowns();
    const hadFocus = optionsSheetEl.contains(document.activeElement) || document.activeElement === document.body;
    optionsSheetEl.classList.remove('open');
    optionsBackdropEl.classList.remove('show');
    pcwUnlockBodyScroll();
    if (hadFocus && pcwSheetReturnFocus && pcwSheetReturnFocus.isConnected) pcwSheetReturnFocus.focus({ preventScroll: true });
    pcwBellRefresh(); // WEBSITE-ISSUES TASK-26A (Claude, worker 26): a setting may have changed
  }

  const LOCK_PREF_KEY = 'pc_chat_lock_prefs';
  const LOCK_DELAY_OPTIONS_SECONDS = [60, 300, 900];

  function loadLocalLockPrefs() {
    try { return JSON.parse(localStorage.getItem(LOCK_PREF_KEY)) || { enabled: false, mode: 'delay', delaySeconds: 300 }; }
    catch (e) { return { enabled: false, mode: 'delay', delaySeconds: 300 }; }
  }
  function saveLocalLockPrefs(prefs) {
    localStorage.setItem(LOCK_PREF_KEY, JSON.stringify(prefs));
  }

  const LOCK_DESC_DEFAULT = 'Requires your PIN to reopen this chat after it\'s closed.';
  let lockNoticeTimer = null;

  function pcwLockShowNotice(text) {
    if (!lockDescEl) return;
    lockDescEl.textContent = text;
    lockDescEl.style.color = '#d97706';
    if (lockNoticeTimer) clearTimeout(lockNoticeTimer);
    lockNoticeTimer = setTimeout(() => {
      lockDescEl.textContent = LOCK_DESC_DEFAULT;
      lockDescEl.style.color = '';
    }, 6000);
  }

  // CHAT-ISSUES TASK-6B (Claude) START: lock settings and lock screen (issues 7, 18).
  function pcwRenderLockSettings(prefs) {
    if (!lockDelayPanel) return;
    const immediate = prefs.mode === 'immediate';
    lockToggleEl.classList.toggle('on', !!prefs.enabled);
    lockImmediateToggleEl.classList.toggle('on', immediate);
    lockToggleEl.setAttribute('aria-checked', String(!!prefs.enabled));
    lockImmediateToggleEl.setAttribute('aria-checked', String(immediate));
    lockDelayPanel.classList.toggle('open', !!prefs.enabled);
    lockChipsRow.querySelectorAll('.pcw-lock-delay-chip').forEach((chip) => {
      const selected = !immediate && Number(chip.getAttribute('data-secs')) === prefs.delaySeconds;
      chip.classList.toggle('selected', selected);
      chip.setAttribute('aria-pressed', String(selected)); // CHAT-ISSUES TASK-7B (Claude)
    });
  }

  // Saves run one after another, so the last tap is the one that stays on the server.
  let lockSaveChain = Promise.resolve(), lockSavesPending = 0;
  function pcwChangeLockPrefs(change) {
    const chatId = state.chatId;
    if (!chatId) return;
    const prefs = Object.assign(loadLocalLockPrefs(), change);
    saveLocalLockPrefs(prefs);
    pcwRenderLockSettings(prefs);
    lockSavesPending++;
    lockSaveChain = lockSaveChain.then(async () => {
      let error = null;
      try {
        const json = await apiPost('chat-lock.php', { action: 'set_preference', principalId: chatId, prefs });
        if (!json.success) error = json.error || 'Could not save the lock setting.';
      } catch (err) {
        error = 'Network error. The lock setting was not saved.';
      }
      lockSavesPending--;
      if (error && state.chatId === chatId) {
        pcwLockShowNotice(error);
        await pcwLockSyncFromServer(); // show what the server really has
      }
      if (lockSavesPending === 0) pcwBellRefresh(); // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
    });
  }

  async function pcwLockSyncFromServer() {
    const chatId = state.chatId;
    if (!chatId) return;
    try {
      const json = await apiPost('chat-lock.php', { action: 'get_preference', principalId: chatId });
      if (!json || !json.prefs || state.chatId !== chatId || lockSavesPending > 0) return;
      saveLocalLockPrefs(json.prefs);
      pcwRenderLockSettings(json.prefs);
    } catch (err) {
      dlog('lock prefs load failed: ' + err.message, 'error');
    }
  }

  // Tells the server the panel closed, which starts the lock delay. keepalive lets the request
  // finish when the page itself is being left.
  function pcwNotifyPanelClosed(after) {
    if (!state.chatId || !state.sessionToken || lockedOverlayEl) return;
    const body = JSON.stringify({ action: 'panel_closed', principalId: state.chatId, sessionToken: state.sessionToken });
    const send = () => fetch(CONFIG.apiBase + 'chat-lock.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch((err) => dlog('panel_closed failed: ' + err.message, 'error'));
    if (after) after.then(send); else send();
  }

  function pcwLockOnPanelClosed() {
    // A draft still waiting to be saved goes first: once locked, the server refuses it.
    let draftSaved = null;
    if (state.draftTimer && state.mode === 'live') {
      clearTimeout(state.draftTimer);
      state.draftTimer = null;
      draftSaved = saveDraft();
    }
    pcwNotifyPanelClosed(draftSaved);
    const prefs = loadLocalLockPrefs();
    // Immediate mode: put the lock screen up now, so reopening never shows the chat first.
    if (prefs.enabled && prefs.mode === 'immediate' && state.mode === 'live' && state.chatId) pcwShowLockedOverlay();
  }

  // The server locks first if the delay has passed, and only otherwise stops the clock.
  async function pcwLockCheckOnPanelOpen() {
    const chatId = state.chatId || localStorage.getItem(CONFIG.storageKeyChatId);
    if (!chatId || !state.sessionToken) return;
    try {
      const json = await apiPost('chat-lock.php', { action: 'panel_opened', principalId: chatId });
      // A stored chat that is still loading is handled by resumeStoredChat().
      if (json.locked && state.mode === 'live' && state.chatId === chatId) pcwShowLockedOverlay();
    } catch (err) {
      dlog('lock check failed: ' + err.message, 'error');
    }
  }

  // Leaving or reloading the page with the panel open also counts as closing it.
  window.addEventListener('pagehide', () => {
    if (state.panelOpen && state.mode === 'live') pcwNotifyPanelClosed();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted && state.panelOpen && state.mode === 'live') pcwLockCheckOnPanelOpen();
  });

  let lockedOverlayEl = null;

  function pcwOnChatLocked(chatId, token) {
    if (state.tokenRotating) return;
    if (state.mode !== 'live' || state.chatId !== chatId || state.sessionToken !== token) return;
    pcwShowLockedOverlay();
  }

  // Everything behind the lock screen is hidden and cannot be reached by keyboard.
  function pcwSetChatHidden(hidden) {
    bodyEl.classList.toggle('pcw-locked-hidden', hidden);
    Array.from(panelEl.children).forEach((child) => {
      if (child !== lockedOverlayEl) child.inert = hidden;
    });
  }

  function pcwRemoveLockedOverlay() {
    if (!lockedOverlayEl) return;
    pcwSetChatHidden(false);
    lockedOverlayEl.remove();
    lockedOverlayEl = null;
  }

  function pcwShowLockedOverlay() {
    pcwCancelConfirm(); // WEBSITE-ISSUES TASK-21 (Claude, worker 21): never ask over a locked chat
    if (lockedOverlayEl || !state.chatId) return;
    stopPolling();
    pcwReleaseMicrophone(false);
    if (optionsSheetEl && optionsSheetEl.classList.contains('open')) closeOptionsSheet();
    const closeBtn = el('button', { class: 'pcw-locked-close', type: 'button', title: 'Close', 'aria-label': 'Close lock screen' }, '\u00d7');
    const gate = pcwRenderAuthGate({
      principalId: state.chatId,
      onVerifySuccess: (pin, json) => pcwFinishUnlock(json.sessionToken),
    });
    const forgotBtn = el('button', { type: 'button', class: 'pcw-back-link pcw-pin-forgot' }, 'Forgot PIN?');
    forgotBtn.addEventListener('click', () => pcwForgotPinFromLock(gate, forgotBtn));
    gate.appendChild(forgotBtn);
    lockedOverlayEl = el('div', { class: 'pcw-locked-overlay' }, [
      closeBtn,
      el('h4', {}, 'This conversation is locked'),
      el('p', {}, 'Enter your PIN to unlock and continue.'),
      el('div', { class: 'pcw-locked-gate' }, gate),
    ]);
    closeBtn.addEventListener('click', pcwCloseLockScreen);
    panelEl.insertBefore(lockedOverlayEl, panelEl.firstChild);
    pcwSetChatHidden(true);
    requestAnimationFrame(() => { if (lockedOverlayEl) lockedOverlayEl.classList.add('show'); });
    dlog('chat locked');
  }

  // Removes the chat from view and leaves the header in its signed-out state.
  function pcwClearChatView() {
    const back = panelEl.querySelector('.pcw-header-back');
    if (back) back.remove();
    bodyEl.classList.remove('pcw-chat-body');
    bodyEl.innerHTML = '';
    messagesEl = null;
    composerInputEl = null;
  }

  // The X: back to the start menu. The chat stays stored, and reopening it shows the lock again.
  function pcwCloseLockScreen() {
    pcwRemoveLockedOverlay();
    stopPolling();
    pcwClearChatView();
    state.mode = null;
    renderLauncher();
  }

  function pcwOpenUnlockedChat(token) {
    openLiveThread(state.chatId, state.fullName, state.email, state.status, false, false, token);
  }

  // After a correct PIN. An existing chat view is kept, so typed text and attachments survive.
  function pcwFinishUnlock(token) {
    state.sessionToken = token;
    localStorage.setItem(CONFIG.storageKeyChatId, state.chatId);
    localStorage.setItem(CONFIG.storageKeyToken, token);
    pcwRemoveLockedOverlay();
    if (messagesEl && messagesEl.isConnected) {
      const pill = messagesEl.querySelector('.pcw-chat-id-pill');
      messagesEl.innerHTML = '';
      if (pill) messagesEl.appendChild(pill);
      pcwResetCursors();
      pcwRenderOutbox(); // CHAT-ISSUES TASK-8B (Claude)
      loadDraft(); // fills the box only if it is empty (reopening the panel rebuilds it)
      startPolling();
    } else {
      pcwOpenUnlockedChat(token);
    }
  }

  // A stored chat that the server reports as locked (after a reload, or after the X).
  function pcwShowLockedChat(chatId) {
    pcwCloseWallpaperView();
    state.mode = 'live';
    state.chatId = chatId;
    state.sessionToken = state.sessionToken || localStorage.getItem(CONFIG.storageKeyToken);
    state.fullName = localStorage.getItem('pc_chat_name') || '';
    state.email = localStorage.getItem('pc_chat_email') || '';
    pcwClearChatView();
    state.adminName = null;
    pcwSetLiveHeader(); // CHAT-ISSUES TASK-10B (Claude)
    pcwShowLockedOverlay();
  }

  // "Forgot PIN?": emailed code, then a new PIN (chat-pin-reset.php).
  async function pcwForgotPinFromLock(gate, button) {
    const chatId = state.chatId;
    const payload = { email: state.email || localStorage.getItem('pc_chat_email') || '', chatId, fullName: state.fullName || '' };
    const msg = gate.querySelector('.pcw-authgate-msg');
    const show = (text, isError) => {
      msg.textContent = text;
      msg.className = 'pcw-authgate-msg' + (isError ? ' error' : '');
    };
    button.disabled = true;
    show('Sending...');
    let error = 'Network error. Please try again.';
    try {
      if (!payload.email) {
        pcwRemoveLockedOverlay();
        pcwClearChatView();
        renderPreChatGate(payload, 'Sign in, then choose "Forgot PIN?" on the PIN screen.');
        return;
      }
      const json = await apiPost('chat-pin-reset.php', { action: 'request', email: payload.email, chatId });
      if (!gate.isConnected) return;
      if (json.success && json.codeRequired) {
        pcwRemoveLockedOverlay();
        pcwClearChatView();
        renderCodeScreen(payload, json.requestId, { lock: true });
        return;
      }
      error = json.error || 'We could not send the code.';
    } catch (err) {
      dlog('pin reset request failed: ' + err.message, 'error');
    }
    show(error, true);
    button.disabled = false;
  }
  // CHAT-ISSUES TASK-6B (Claude) END

  async function downloadTranscript(e) {
    const rowEl = e && e.currentTarget; // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
    pcwClearError(rowEl);
    if (!state.chatId) {
      pcwShowError(rowEl, 'Start a chat first to download a transcript.');
      return;
    }
    try {
      const json = await apiGet('chat-history.php', { chatId: state.chatId, mode: 'full' });
      if (!json.success) { pcwShowError(rowEl, 'Could not load transcript.'); return; }
      const lines = [`Chat Transcript — ${state.chatId}`, '='.repeat(40), ''];
      (json.messages || []).forEach(m => {
        const who = m.from_type === 'user' ? (state.fullName || 'You')
                  : m.from_type === 'admin' ? (m.admin_name || 'Admin')
                  : 'System';
        const time = m.created_at || '';
        let content = m.body || '';
        if (m.msg_type === 'image') content = '[Image attachment]';
        else if (m.msg_type === 'video') content = '[Video attachment]';
        else if (m.msg_type === 'audio') content = '[Voice message]';
        lines.push(`[${time}] ${who}: ${content}`);
      });
      const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = state.chatId + '.txt';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      dlog('transcript downloaded: ' + state.chatId);
    } catch (err) {
      pcwShowError(rowEl, 'Failed to download transcript.');
      dlog('transcript download error: ' + err.message, 'error');
    }
  }

  // CHAT-ISSUES TASK-3 (Claude) START: logout and expired sessions (issues 32, 48)
  // Revokes one token on the server. If the request cannot be sent, it is retried when the
  // browser is back online; the token is kept in memory only.
  function pcwRevokeSession(chatId, token) {
    fetch(CONFIG.apiBase + 'chat-logout.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId, sessionToken: token }),
      keepalive: true,
    }).then(res => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
    }).catch(err => {
      dlog('logout not confirmed: ' + err.message, 'error');
      window.addEventListener('online', () => pcwRevokeSession(chatId, token), { once: true });
    });
  }

  // Forgets the open chat in this tab. Stored data is left alone only when another tab has
  // already signed in again (different token) and this is not an explicit End chat session.
  function pcwClearChatSession(endedByCustomer) {
    pcwCancelConfirm(); // WEBSITE-ISSUES TASK-21 (Claude, worker 21): the chat it asked about is gone
    pcwReleaseMicrophone(true);
    stopPolling();
    if (state.draftTimer) { clearTimeout(state.draftTimer); state.draftTimer = null; }

    const storedToken = localStorage.getItem(CONFIG.storageKeyToken);
    if (endedByCustomer || !storedToken || storedToken === state.sessionToken) {
      const chatId = state.chatId || localStorage.getItem(CONFIG.storageKeyChatId);
      if (chatId) localStorage.removeItem('pc_ticket_closed_' + chatId);
      if (chatId && endedByCustomer) localStorage.removeItem(pcwReviewHandledKey(chatId)); // TASK-20 (Claude, worker 20)
      [CONFIG.storageKeyChatId, CONFIG.storageKeyLastMsg, CONFIG.storageKeyToken,
        CONFIG.storageKeyDraftUuid, 'pc_chat_name', 'pc_chat_email'].forEach(k => localStorage.removeItem(k));
      if (endedByCustomer) localStorage.removeItem(LOCK_PREF_KEY);
    }

    Object.assign(state, {
      sessionToken: null, chatId: null, fullName: null, email: null, status: null,
      lastMessageId: 0, lastEventId: 0, draftKey: null, unreadCount: 0, pollHasRunOnce: false,
      preferredLanguage: null, // CHAT-ISSUES TASK-11 (Claude)
    });
    Object.assign(state.composer, { text: '', imageTokens: [], audioToken: null, videoTokens: [], uploadingCount: 0 });
    state.activeUploadCount = 0;

    state.sending = false;
    showUnreadBadge(0);
    updateLauncherButtonState();
    activeDotEl.style.background = '';
    if (optionsSheetEl && optionsSheetEl.classList.contains('open')) closeOptionsSheet();
    pcwRemoveLockedOverlay(); // CHAT-ISSUES TASK-6B (Claude)
    pcwClearChatView();
  }

  function pcwShowSessionEnded(known) {
    pcwClearChatSession(false);
    state.mode = 'session-ended';
    headerTitleEl.textContent = 'Chat Live';
    headerSubEl.textContent = 'Signed out';
    pcwLeaveChatLayout(); // CHAT-ISSUES TASK-10A (Claude)
    const signIn = el('button', { type: 'button', class: 'pcw-primary-btn pcw-signin-again' }, 'Sign in again');
    signIn.addEventListener('click', () => renderPreChatGate(known));
    bodyEl.appendChild(el('div', { class: 'pcw-authgate pcw-session-ended', role: 'alert' }, [
      el('h3', { class: 'pcw-authgate-title' }, 'Your session ended'),
      el('div', { class: 'pcw-authgate-text' }, 'Sign in again to reopen your chat.'),
      signIn,
    ]));
    dlog('session ended by the server');
  }

  function pcwOnSessionRejected(chatId, token) {
    // tokenRotating: CHAT-ISSUES TASK-5B (Claude)
    if (state.tokenRotating || state.mode !== 'live' || state.chatId !== chatId || state.sessionToken !== token) return;
    // CHAT-ISSUES TASK-6B (Claude): a locked chat answers 423, so a 401 always means signed out.
    pcwShowSessionEnded({ fullName: state.fullName || '', email: state.email || '', chatId });
  }

  async function endChatSession() {
    // WEBSITE-ISSUES TASK-21 (Claude, worker 21), issue 21: asked inside the chat.
    if (!(await pcwConfirm('End this chat session? Your conversation history stays safe with us — you can always find it again with your email or chat ID.', 'End session'))) return;
    // Both the token in this tab and the stored one (they differ if another tab signed in again).
    const sessions = new Map();
    if (state.sessionToken) sessions.set(state.sessionToken, state.chatId);
    const storedToken = localStorage.getItem(CONFIG.storageKeyToken);
    if (storedToken) sessions.set(storedToken, localStorage.getItem(CONFIG.storageKeyChatId));
    sessions.forEach((chatId, token) => pcwRevokeSession(chatId || '', token));
    pcwDropOutbox(Array.from(sessions.values()).concat(state.chatId)); // CHAT-ISSUES TASK-8B (Claude)
    pcwClearChatSession(true);
    pcwDropUnsent(); // CHAT-ISSUES TASK-6B (Claude): only once the customer has confirmed
    state.mode = null;
    renderLauncher();
    dlog('chat session ended by customer');
  }
  // CHAT-ISSUES TASK-3 (Claude) END

  function openPanel() {
    // TASK (Swipe-to-Hide): opening from elsewhere on the page restores a hidden launcher.
    if (!PET_DETAIL && readFlag(CHAT_COLLAPSE_KEY)) expandChatWidget();
    const wasOpen = state.panelOpen;
    state.panelOpen = true;
    panelEl.classList.add('open');
    if (backdropEl) backdropEl.classList.add('show');
    if (!wasOpen) pcwLockBodyScroll(); // one lock per open panel
    dlog('panel opened');
    pcwStopPeek(); // CHAT-ISSUES TASK-8A (Claude): the open chat polls for itself
    state.unreadCount = 0;
    showUnreadBadge(0);
    if (state.mode === 'live' && state.chatId) {
      if (!lockedOverlayEl) rebuildLiveView(); // CHAT-ISSUES TASK-6B (Claude): keep the lock screen
      pcwLockCheckOnPanelOpen();
      return;
    }
    const storedChatId = localStorage.getItem(CONFIG.storageKeyChatId);
    // CHAT-ISSUES TASK-6B (Claude): closing the panel to read the emailed code keeps the reset screen.
    const resettingPin = !!bodyEl.querySelector('.pcw-reset-screen');
    // CHAT-ISSUES TASK-10B (Claude): same for a new chat that is waiting for its emailed code.
    if (storedChatId && state.mode !== 'live' && !resettingPin && !state.newChatPending) {
      resumeStoredChat(storedChatId);
    } else if (!state.mode) {
      renderLauncher();
    }
    pcwLockCheckOnPanelOpen();
  }

  // CHAT-ISSUES TASK-10B (Claude), issue 62: the admin's name once one has joined.
  function pcwSetLiveHeader() {
    headerTitleEl.textContent = state.adminName || 'Pet Center';
    headerSubEl.textContent = state.chatId;
  }

  function rebuildLiveView() {
    pcwSetLiveBack(); // also restores Back after unlocking
    state.adminName = null; // the events replayed below set it again
    pcwSetLiveHeader();
    bodyEl.innerHTML = '';
    bodyEl.classList.add('pcw-chat-body');
    messagesEl = el('div', { class: 'pcw-messages' });
    messagesEl.appendChild(el('div', { class: 'pcw-chat-id-pill' }, state.chatId));
    bodyEl.appendChild(messagesEl);
    bodyEl.appendChild(buildComposer());
    // CHAT-ISSUES TASK-8A (Claude): reload the thread and restart the poll loop, which stops on close.
    pcwResetCursors();
    pcwRenderOutbox(); // CHAT-ISSUES TASK-8B (Claude)
    startPolling();
  }

  function closePanel() {
    pcwCancelConfirm(); // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
    pcwCloseBellView(false); // WEBSITE-ISSUES TASK-26A (Claude, worker 26)
    pcwCloseWallpaperView();
    pcwReleaseMicrophone(false); // CHAT-ISSUES TASK-3 (Claude), issue 46
    closeOptionsSheet(); // CHAT-ISSUES TASK-7A (Claude): no sheet or scroll lock left behind
    const wasOpen = state.panelOpen;
    state.panelOpen = false;
    panelEl.classList.remove('open');
    if (backdropEl) backdropEl.classList.remove('show');
    if (wasOpen) pcwUnlockBodyScroll();
    pcwLockOnPanelClosed();
    stopPolling(); // CHAT-ISSUES TASK-8A (Claude): a closed panel only checks the unread count
    state.peekSeen = false;
    pcwSchedulePeek();
    dlog('panel closed');
  }

  function updateLauncherButtonState() {
    const hasStoredChat = !!localStorage.getItem(CONFIG.storageKeyChatId);
    activeDotEl.classList.toggle('show', hasStoredChat);
  }

  // CHAT-ISSUES TASK-8A (Claude), issue 5: the count is shown on the button and on the collapsed tab.
  function showUnreadBadge(count) {
    const label = count > 9 ? '9+' : String(count);
    const note = count > 0 ? ', ' + count + (count === 1 ? ' new reply' : ' new replies') : '';
    if (count > 0) {
      badgeEl.textContent = label;
      edgeTabEl.querySelector('.pcw-edge-tab-count').textContent = label;
    }
    badgeEl.classList.toggle('show', count > 0);
    edgeTabEl.classList.toggle('has-unread', count > 0);
    edgeTabEl.setAttribute('aria-label', 'Show chat' + note);
    launcherBtn.setAttribute('aria-label', 'Chat with us' + note);
  }

  // CHAT-ISSUES TASK-10A (Claude), issue 13: every screen that is not a chat or the email
  // form starts here, so the zero padding and the back arrow of those views never carry over.
  function pcwLeaveChatLayout() {
    if (typeof emailFormCleanup === 'function') {
      emailFormCleanup();
      emailFormCleanup = null;
    }
    bodyEl.classList.remove('pcw-chat-body', 'pcw-email-body');
    bodyEl.style.padding = '';
    bodyEl.style.overflow = '';
    const back = panelEl.querySelector('.pcw-header-back');
    if (back) back.remove();
  }

  function renderLauncher() {
    pcwReleaseMicrophone(true); // CHAT-ISSUES TASK-3 (Claude), issue 46
    state.mode = 'launcher';
    state.newChatPending = false; // CHAT-ISSUES TASK-10B (Claude)
    headerTitleEl.textContent = 'Pet Center';
    headerSubEl.textContent = 'How can we help?';
    pcwLeaveChatLayout();
    bodyEl.innerHTML = '';
    bodyEl.appendChild(el('div', { class: 'pcw-launcher-intro' },
      // WEBSITE-ISSUES TASK-21 (Claude, worker 21), issue 9: plainer wording.
      'Choose how you\'d like to reach us. Chat by Email sends us a message and we\'ll reply by email. ' +
      'Chat Live connects you with one of our customer care team in real time. ' +
      'You\'ll get a chat ID so you can pick up right where you left off.'
    ));

    const choices = el('div', { class: 'pcw-launcher-choices' });

    const emailChoice = el('button', { class: 'pcw-choice-btn', type: 'button' }, [
      el('div', { class: 'pcw-choice-icon' }, pcwIcon('envelope')),
      el('div', {}, [
        el('div', { class: 'pcw-choice-title' }, 'Chat by Email'),
        el('div', { class: 'pcw-choice-desc' }, 'Send a message, get a reply by email'),
      ]),
    ]);
    emailChoice.addEventListener('click', renderEmailForm);

    const liveChoice = el('button', { class: 'pcw-choice-btn', type: 'button' }, [
      el('div', { class: 'pcw-choice-icon' }, pcwIcon('comments')),
      el('div', {}, [
        el('div', { class: 'pcw-choice-title' }, 'Chat Live'),
        el('div', { class: 'pcw-choice-desc' }, 'Talk live with our customer care team'),
      ]),
    ]);
    liveChoice.addEventListener('click', () => renderPreChatGate()); // CHAT-ISSUES TASK-2B (Claude): no event as prefill

    choices.appendChild(emailChoice);
    choices.appendChild(liveChoice);
    bodyEl.appendChild(choices);
    dlog('launcher rendered');
  }

  // One Back button, in the header. Pass nothing to remove it.
  function pcwSetHeaderBack(onBack, title) {
    const old = panelEl.querySelector('.pcw-header-back');
    if (old) old.remove();
    if (!onBack) return;
    const back = el('button', { class: 'pcw-icon-btn pcw-header-back', type: 'button', title: title || 'Back', 'aria-label': title || 'Back' },
      pcwIcon('arrow-left'));
    back.addEventListener('click', onBack);
    const btns = panelEl.querySelector('.pcw-header-btns');
    if (btns) btns.insertBefore(back, btns.firstChild);
  }

  function pcwSetLiveBack() {
    pcwSetHeaderBack(async () => {
      // WEBSITE-ISSUES TASK-21 (Claude, worker 21), issue 21: asked inside the chat.
      if (await pcwConfirm('Go back to the start? Your current chat will still be saved under your chat ID — you can return to it anytime.', 'Go back')) {
        stopPolling();
        state.mode = null;
        renderLauncher();
      }
    }, 'Back to options / Start different chat');
  }

  let emailFormCleanup = null;

  function renderEmailForm() {
    state.mode = 'email';
    headerTitleEl.textContent = 'Send a Message';
    headerSubEl.textContent = "We'll reply by email";
    if (typeof emailFormCleanup === 'function') {
      emailFormCleanup();
      emailFormCleanup = null;
    }
    bodyEl.innerHTML = '';
    bodyEl.style.padding = '0';
    bodyEl.style.overflow = 'hidden';
    bodyEl.classList.add('pcw-chat-body', 'pcw-email-body');
    pcwSetHeaderBack(renderLauncher);

    const scroll = el('div', { class: 'pcw-email-scroll' });
    scroll.innerHTML = `
      <div class="pcw-email-root">
        <div class="contact-wrap">
          <p class="intro">Send us a message with photos if they help. We respond within 24 hours on business days.</p>
          <div class="form-wrapper">
            <div class="status-msg" data-email-status role="status" aria-live="polite"></div>
            <form class="pcw-email-form" method="POST" enctype="multipart/form-data">
              <div class="form-grid">
                <div class="field">
                  <label for="pcwEmailFullName">Full Name *</label>
                  <input type="text" id="pcwEmailFullName" name="fullName" required placeholder="Your full name" autocomplete="name">
                </div>
                <div class="field">
                  <label for="pcwEmailEmail">Email Address *</label>
                  <input type="email" id="pcwEmailEmail" name="email" required placeholder="your@email.com" autocomplete="email">
                </div>
              </div>
              <div class="form-grid">
                <div class="field">
                  <label for="pcwEmailPhone">Phone Number <span style="font-size:12px;color:#6b5f52;">(optional)</span></label>
                  <input type="tel" id="pcwEmailPhone" name="phone" placeholder="+1 (555) 000-0000" autocomplete="tel">
                </div>
                <div class="field">
                  <label for="pcwEmailSubject">Subject *</label>
                  <input type="text" id="pcwEmailSubject" name="subject" required placeholder="How can we help?">
                </div>
              </div>
              <div class="field full" style="margin-bottom:16px;">
                <label id="pcwEmailDeptLabel">Department *</label>
                <div class="dept-select" role="radiogroup" aria-labelledby="pcwEmailDeptLabel" aria-required="true">
                  <div class="dept-option"><input type="radio" id="pcwEmailDeptSupport" name="department" value="support" required><label for="pcwEmailDeptSupport">Support</label></div>
                  <div class="dept-option"><input type="radio" id="pcwEmailDeptSales" name="department" value="sales"><label for="pcwEmailDeptSales">Sales</label></div>
                  <div class="dept-option"><input type="radio" id="pcwEmailDeptAdoption" name="department" value="adoption"><label for="pcwEmailDeptAdoption">Adoption</label></div>
                  <div class="dept-option"><input type="radio" id="pcwEmailDeptShipping" name="department" value="shipping"><label for="pcwEmailDeptShipping">Shipping</label></div>
                  <div class="dept-option"><input type="radio" id="pcwEmailDeptHealth" name="department" value="health-claim"><label for="pcwEmailDeptHealth">Health Claim</label></div>
                  <div class="dept-option"><input type="radio" id="pcwEmailDeptOther" name="department" value="other"><label for="pcwEmailDeptOther">Other</label></div>
                </div>
              </div>
              <div class="field full" style="margin-bottom:16px;">
                <label for="pcwEmailMessage">Message *</label>
                <textarea id="pcwEmailMessage" name="message" required placeholder="Please describe your issue or question..."></textarea>
              </div>
              <div class="field full" style="margin-bottom:20px;">
                <label for="pcwEmailDropZone">Attach Images <span style="font-size:12px;color:#6b5f52;">(optional, max 10 images)</span></label>
                <div class="file-drop" id="pcwEmailDropZone" data-email-drop tabindex="0" role="button" aria-label="Choose or drop up to 10 JPG or PNG images, maximum 5MB each">
                  ${pcwIconHtml('upload', '', 'font-size:20px;margin-bottom:8px;display:block;color:#7a5c20;')}
                  Click or drag up to 10 images here (JPG, PNG only, max 5MB each)
                </div>
                <input type="file" data-email-file-input accept=".jpg,.jpeg,.png,image/jpeg,image/png" multiple hidden>
                <div class="uploaded-list" data-email-uploaded-list></div>
              </div>
              <button type="submit" class="submit-btn">Send Message</button>
            </form>
          </div>
          <div class="response-times">
            <h3>Response Times</h3>
            <div class="grid">
              <div><strong>General Inquiries</strong><br>Within 24 business hours</div>
              <div><strong>Health Claims</strong><br>Within 48 business hours</div>
              <div><strong>Shipping Issues</strong><br>Within 24 business hours</div>
              <div><strong>Business Hours</strong><br>Monday–Friday, 9am–6pm ET</div>
            </div>
          </div>
        </div>
      </div>`;

    bodyEl.appendChild(scroll);

    // CHAT-ISSUES TASK-7B (Claude), issue 40: these two labels name a group and a custom control,
    // which a "for" attribute does not focus.
    scroll.querySelector('#pcwEmailDeptLabel').addEventListener('click', () =>
      (scroll.querySelector('input[name="department"]:checked') || scroll.querySelector('input[name="department"]')).focus());
    scroll.querySelector('label[for="pcwEmailDropZone"]').addEventListener('click', () =>
      scroll.querySelector('#pcwEmailDropZone').focus());

    const previewModal = el('div', { class: 'pcw-email-preview-modal', 'data-email-preview-modal': '' });
    const previewBox = el('div', { class: 'pcw-email-modal-box' });
    const previewContent = el('div', { 'data-email-preview-content': '' });
    const previewClose = el('button', { type: 'button', class: 'pcw-email-modal-close' }, 'Close Preview');
    previewBox.appendChild(previewContent);
    previewBox.appendChild(previewClose);
    previewModal.appendChild(previewBox);
    bodyEl.appendChild(previewModal);

    const form = scroll.querySelector('.pcw-email-form');
    const status = scroll.querySelector('[data-email-status]');
    const dropZone = scroll.querySelector('[data-email-drop]');
    const fileInput = scroll.querySelector('[data-email-file-input]');
    const uploadedList = scroll.querySelector('[data-email-uploaded-list]');
    const submitBtn = form.querySelector('.submit-btn');
    const MAX_FILES = 10;
    const MAX_BYTES = 5 * 1024 * 1024;
    const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];
    const uploadItems = [];
    let disposed = false;

    function showEmailStatus(message, type) {
      status.textContent = message;
      status.className = 'status-msg show ' + (type || 'info');
    }
    function clearEmailStatus() {
      status.textContent = '';
      status.className = 'status-msg';
    }
    function renderEmailUploadList() {
      uploadedList.innerHTML = '';
      uploadItems.forEach((item) => {
        const row = el('div', { class: 'uploaded-item' });
        const thumb = el('img', { src: item.url, alt: item.name });
        const meta = el('div', { class: 'uploaded-item-meta' });
        const name = el('strong', {}, item.name);
        const stateText = item.uploaded
          ? ' [DONE]'
          : item.uploading
            ? ' uploading…'
            : item.uploadError
              ? ' [ERROR]'
              : '';
        const statusLine = el('div', { class: 'small' }, [
          ((item.size / 1024).toFixed(0) + ' KB'),
          el('span', { style: item.uploaded ? 'color:#15803d;font-size:12px;' : item.uploadError ? 'color:#b91c1c;font-size:12px;' : 'color:#4b5563;font-size:12px;' }, stateText),
        ]);
        meta.appendChild(name);
        meta.appendChild(statusLine);
        const buttons = el('div', { class: 'uploaded-item-btns' });
        const previewBtn = el('button', { type: 'button', class: 'small-btn' }, 'Preview');
        previewBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          previewContent.innerHTML = '';
          previewContent.appendChild(el('img', { src: item.url, alt: item.name }));
          previewModal.classList.add('show');
        });
        const removeBtn = el('button', { type: 'button', class: 'small-btn danger' }, 'Remove');
        removeBtn.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          const index = uploadItems.indexOf(item);
          if (index !== -1) uploadItems.splice(index, 1);
          URL.revokeObjectURL(item.url);
          renderEmailUploadList();
        });
        buttons.appendChild(previewBtn);
        buttons.appendChild(removeBtn);
        row.appendChild(thumb);
        row.appendChild(meta);
        row.appendChild(buttons);
        uploadedList.appendChild(row);
      });
    }

    async function preUploadEmailFile(item) {
      item.uploading = true;
      item.uploaded = false;
      item.token = null;
      renderEmailUploadList();
      try {
        const fd = new FormData();
        fd.append('file', item.file, item.name);
        fd.append('field', 'contact_images');
        const response = await fetch('/contact-us/upload-temp.php', { method: 'POST', body: fd });
        const result = await response.json();
        if (disposed || !uploadItems.includes(item)) return;
        if (result && result.token) {
          item.token = result.token;
          item.uploaded = true;
          item.uploadError = null;
        } else {
          item.uploadError = (result && result.message) || 'Upload failed';
        }
      } catch (error) {
        if (disposed || !uploadItems.includes(item)) return;
        item.uploadError = 'Network error';
      }
      item.uploading = false;
      renderEmailUploadList();
    }

    function handleEmailFiles(files) {
      for (const file of files) {
        if (uploadItems.length >= MAX_FILES) {
          showEmailStatus('Maximum ' + MAX_FILES + ' images allowed.', 'error');
          break;
        }
        if (file.size > MAX_BYTES) {
          showEmailStatus('"' + file.name + '" is too large. Max 5MB.', 'error');
          continue;
        }
        if (!ALLOWED_TYPES.includes(file.type)) {
          showEmailStatus('"' + file.name + '" not allowed. Use JPG or PNG.', 'error');
          continue;
        }
        const item = {
          file,
          url: URL.createObjectURL(file),
          name: file.name,
          size: file.size,
          type: file.type,
          uploading: false,
          uploaded: false,
          token: null,
          uploadError: null,
        };
        uploadItems.push(item);
        renderEmailUploadList();
        preUploadEmailFile(item);
      }
    }

    function closePreview() {
      previewModal.classList.remove('show');
      previewContent.innerHTML = '';
    }

    dropZone.addEventListener('click', () => fileInput.click());
    dropZone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        fileInput.click();
      }
    });
    ['dragenter', 'dragover'].forEach((eventName) => {
      dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropZone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop', 'dragend'].forEach((eventName) => {
      dropZone.addEventListener(eventName, (event) => {
        event.preventDefault();
        dropZone.classList.remove('dragover');
      });
    });
    dropZone.addEventListener('drop', (event) => {
      handleEmailFiles(Array.from((event.dataTransfer && event.dataTransfer.files) || []));
    });
    fileInput.addEventListener('change', () => {
      handleEmailFiles(Array.from(fileInput.files || []));
      fileInput.value = '';
    });
    previewClose.addEventListener('click', closePreview);
    previewModal.addEventListener('click', (event) => {
      if (event.target === previewModal) closePreview();
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearEmailStatus();
      if (!form.querySelector('input[name="department"]:checked')) {
        showEmailStatus('Please select a department.', 'error');
        return;
      }
      if (uploadItems.some((item) => item.uploading)) {
        showEmailStatus('Please wait — files are still uploading…', 'info');
        return;
      }
      if (uploadItems.some((item) => item.uploadError || !item.token)) {
        showEmailStatus('Some files failed to upload. Please remove and re-add them.', 'error');
        return;
      }
      const formData = new FormData(form);
      uploadItems.forEach((item, index) => {
        if (item.token) formData.append('image_token_' + index, item.token);
      });
      submitBtn.disabled = true;
      submitBtn.textContent = 'Sending...';
      try {
        const response = await fetch('/contact-us/contact-handler.php', {
          method: 'POST',
          body: formData,
        });
        const result = await response.json();
        if (result && result.success) {
          showEmailStatus("Message sent successfully! We'll respond within 24 hours.", 'success');
          form.reset();
          uploadItems.forEach((item) => URL.revokeObjectURL(item.url));
          uploadItems.length = 0;
          renderEmailUploadList();
          // Scroll only the form: scrollIntoView() also shifts the chat panel itself.
          scroll.scrollTo({ top: scroll.scrollTop + status.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 16, behavior: 'smooth' });
        } else {
          showEmailStatus((result && result.message) || 'Failed to send message.', 'error');
        }
      } catch (error) {
        showEmailStatus('Network error. Please try again.', 'error');
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Send Message';
      }
    });

    emailFormCleanup = function () {
      disposed = true;
      closePreview();
      uploadItems.forEach((item) => URL.revokeObjectURL(item.url));
      uploadItems.length = 0;
    };
    dlog('independent Chat by Email form rendered');
  }

  const REASONS = [
    { value: 'adoption', label: 'Adoption inquiry' },
    { value: 'shipping', label: 'Shipping question' },
    { value: 'health', label: 'Health / medical' },
    { value: 'general', label: 'General / other' },
  ];

  // CHAT-ISSUES TASK-2B (Claude): prefill/notice let "Back" and an expired session reuse
  // this one form; it replaces the old duplicate renderPreChatGateWithError().
  function renderPreChatGate(prefill, notice) {
    state.mode = 'pre-chat';
    headerTitleEl.textContent = 'Chat Live';
    headerSubEl.textContent = 'A few details to get started';
    pcwLeaveChatLayout(); // CHAT-ISSUES TASK-10A (Claude)
    bodyEl.innerHTML = '';
    pcwSetHeaderBack(renderLauncher);

    const form = el('form', {});
    const nameField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Your name'),
      el('input', { type: 'text', name: 'fullName', required: 'required', maxlength: '80' } /* CHAT-ISSUES TASK-2C (Claude) */),
    ]);
    const emailField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Email'),
      el('input', { type: 'email', name: 'email', required: 'required' }),
    ]);
    const phoneField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Phone number (optional)'),
      el('input', { type: 'tel', name: 'phone', maxlength: '30', placeholder: 'e.g. (555) 123-4567' }),
    ]);

    let selectedReason = '';
    const reasonInput = el('input', { type: 'hidden', name: 'reason' });
    const dropdownWrap = el('div', { class: 'pcw-dropdown' });
    const dropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger' }, [
      el('span', { class: 'pcw-dropdown-label' }, 'Select a reason...'),
      pcwIcon('chevron-down', 'pcw-dropdown-chevron'),
    ]);
    const dropdownList = el('div', { class: 'pcw-dropdown-list' });

    REASONS.forEach(r => {
      const item = el('button', { type: 'button', class: 'pcw-dropdown-item', 'aria-pressed': 'false', 'data-value': r.value }, [
        el('span', { class: 'pcw-dropdown-item-label' }, r.label),
        el('span', { class: 'pcw-dropdown-item-radio' }),
      ]);
      item.addEventListener('click', () => {
        selectedReason = r.value;
        reasonInput.value = r.value;
        dropdownTrigger.querySelector('.pcw-dropdown-label').textContent = r.label;
        dropdownTrigger.classList.add('has-value');
        pcwMarkSelected(dropdownList, r.value);
        pcwSetDropdown(dropdownWrap, false);
      });
      dropdownList.appendChild(item);
    });

    dropdownWrap.appendChild(reasonInput);
    dropdownWrap.appendChild(dropdownTrigger);
    dropdownWrap.appendChild(dropdownList);

    const reasonField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Reason for contacting us'),
      dropdownWrap,
    ]);

    const chatIdField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Already have a chat ID? (optional)'),
      el('input', { type: 'text', name: 'chatId', placeholder: 'e.g. PC-7F3A1B2C' }),
      el('div', { class: 'pcw-field-hint' }, "Leave blank if you're not sure — we'll also check by your email."),
    ]);

    let selectedLanguage = (prefill && prefill.preferredLanguage) || resolveDefaultLanguage();
    const languageInput = el('input', { type: 'hidden', name: 'preferredLanguage', value: selectedLanguage });
    const langDropdownWrap = el('div', { class: 'pcw-dropdown' });
    const langDropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger has-value' }, [
      el('span', { class: 'pcw-dropdown-label' }, SUPPORTED_LANGUAGES[selectedLanguage] || SUPPORTED_LANGUAGES[DEFAULT_LANGUAGE]),
      pcwIcon('chevron-down', 'pcw-dropdown-chevron'),
    ]);
    const langDropdownList = el('div', { class: 'pcw-dropdown-list' });

    Object.keys(SUPPORTED_LANGUAGES).forEach(code => {
      const nativeName = SUPPORTED_LANGUAGES[code];
      const item = el('button', {
        type: 'button',
        class: 'pcw-dropdown-item' + (code === selectedLanguage ? ' selected' : ''),
        'aria-pressed': String(code === selectedLanguage),
        lang: code,
        'data-value': code,
      }, [
        el('span', { class: 'pcw-dropdown-item-label' }, nativeName),
        el('span', { class: 'pcw-dropdown-item-radio' }),
      ]);
      item.addEventListener('click', () => {
        selectedLanguage = code;
        languageInput.value = code;
        localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
        langDropdownTrigger.querySelector('.pcw-dropdown-label').textContent = nativeName;
        pcwMarkSelected(langDropdownList, code);
        pcwSetDropdown(langDropdownWrap, false);
      });
      langDropdownList.appendChild(item);
    });

    langDropdownWrap.appendChild(languageInput);
    langDropdownWrap.appendChild(langDropdownTrigger);
    langDropdownWrap.appendChild(langDropdownList);

    const languageField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Preferred language'),
      langDropdownWrap,
      // CHAT-ISSUES TASK-11 (Claude)
      el('div', { class: 'pcw-field-hint' },
        'You can change your language anytime from the chat options panel, and doing so will also update what our team sees on their end. ' +
        LANGUAGE_NOTICE
      ),
    ]);

    const errorMsg = el('div', { class: 'pcw-error-msg' });
    const submitBtn = el('button', { type: 'submit', class: 'pcw-primary-btn' }, 'Start Chat');

    form.appendChild(nameField);
    form.appendChild(emailField);
    form.appendChild(phoneField);
    form.appendChild(reasonField);
    form.appendChild(chatIdField);
    if (prefill && prefill.newChat) chatIdField.hidden = true; // CHAT-ISSUES TASK-10B (Claude)

    form.appendChild(languageField);
    form.appendChild(errorMsg);
    form.appendChild(submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorMsg.classList.remove('show');
      if (!selectedReason) {
        errorMsg.textContent = 'Please select a reason for contacting us.';
        errorMsg.classList.add('show');
        dropdownTrigger.classList.add('pcw-field-error');
        return;
      }
      dropdownTrigger.classList.remove('pcw-field-error');

      submitBtn.disabled = true;
      submitBtn.textContent = 'Starting...';

      const fd = new FormData(form);
      const payload = {
        fullName: fd.get('fullName').trim(),
        email: fd.get('email').trim(),
        phone: fd.get('phone').trim(),
        reason: selectedReason,
        chatId: fd.get('chatId').trim(),
        preferredLanguage: selectedLanguage,
        newChat: !!(prefill && prefill.newChat), // CHAT-ISSUES TASK-10B (Claude)
      };

      dlog('submitting pre-chat gate: ' + payload.email);

      try {
        // CHAT-ISSUES TASK-2B (Claude): the form only requests an emailed code.
        const json = await apiPost('chat-start.php', payload);
        if (!form.isConnected) return; // visitor left this screen while waiting
        if (json.success && json.codeRequired) {
          renderCodeScreen(payload, json.requestId);
        } else {
          errorMsg.textContent = json.error || 'Something went wrong. Please try again.';
          errorMsg.classList.add('show');
          submitBtn.disabled = false;
          submitBtn.textContent = 'Start Chat';
        }
      } catch (err) {
        errorMsg.textContent = 'Network error. Please try again.';
        errorMsg.classList.add('show');
        submitBtn.disabled = false;
        submitBtn.textContent = 'Start Chat';
        dlog('pre-chat gate network error: ' + err.message, 'error');
      }
    });

    bodyEl.appendChild(form);

    // CHAT-ISSUES TASK-7B (Claude), issue 40: every label is linked to its field.
    [nameField, emailField, phoneField, chatIdField].forEach((field) =>
      pcwLinkLabel(field.querySelector('label'), field.querySelector('input')));
    pcwWireDropdown(dropdownWrap, reasonField.querySelector('label'));
    pcwWireDropdown(langDropdownWrap, languageField.querySelector('label'));
    const chatIdHint = chatIdField.querySelector('.pcw-field-hint');
    chatIdHint.id = pcwId('hint');
    chatIdField.querySelector('input').setAttribute('aria-describedby', chatIdHint.id);
    errorMsg.setAttribute('role', 'alert');

    // CHAT-ISSUES TASK-2B (Claude): refill what the visitor already typed.
    if (prefill) {
      ['fullName', 'email', 'phone', 'chatId'].forEach(n => {
        form.querySelector('input[name="' + n + '"]').value = prefill[n] || '';
      });
      const reasonItem = dropdownList.querySelector('.pcw-dropdown-item[data-value="' + prefill.reason + '"]');
      if (reasonItem) reasonItem.click();
    }
    if (notice) {
      errorMsg.textContent = notice;
      errorMsg.classList.add('show');
    }
  }

  // ============================================
  // CHAT-ISSUES TASK-2B (Claude) START: code and PIN screens (issue 11)
  // Nothing shown before the code is accepted depends on whether the email has a chat.
  // ============================================
  function showSignInScreen(title, node) {
    state.mode = 'pre-chat';
    headerTitleEl.textContent = 'Chat Live';
    headerSubEl.textContent = title;
    pcwLeaveChatLayout(); // CHAT-ISSUES TASK-10A (Claude)
    bodyEl.innerHTML = '';
    bodyEl.appendChild(node);
    // These screens build their own Back link; show it as the header arrow instead.
    const inner = node.querySelector('.pcw-code-back');
    if (inner) inner.hidden = true;
    pcwSetHeaderBack(inner ? () => inner.click() : null);
  }

  function finishSignIn(payload, json) {
    state.preferredLanguage = json.preferredLanguage || payload.preferredLanguage;
    state.sessionToken = null; // never carry an older chat's token into this one
    openLiveThread(json.chatId, json.fullName, json.email, json.status, undefined, true, json.sessionToken);
  }

  // CHAT-ISSUES TASK-5B (Claude): reset (optional) reuses this screen for the Forgot PIN code.
  function renderCodeScreen(payload, firstRequestId, reset) {
    let requestId = firstRequestId;
    let busy = false;
    const msg = el('div', { class: 'pcw-authgate-msg', role: 'status' });
    const say = (text, isError) => {
      msg.textContent = text;
      msg.className = 'pcw-authgate-msg' + (isError ? ' error' : '');
    };
    const input = el('input', {
      type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code',
      placeholder: '6-digit code', 'aria-label': '6-digit code', class: 'pcw-authgate-input',
    });
    // Accepts pasted codes with spaces or dashes.
    input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 6); });
    const verifyBtn = el('button', { type: 'button', class: 'pcw-primary-btn pcw-code-verify' }, 'Verify');
    const resendBtn = el('button', { type: 'button', class: 'pcw-back-link pcw-code-resend' }, 'Resend code');
    const backBtn = el('button', { type: 'button', class: 'pcw-back-link pcw-code-back' }, 'Back');
    const wrapper = el('div', { class: 'pcw-authgate pcw-code-screen' + (reset && reset.lock ? ' pcw-reset-screen' : '') }, [
      el('h3', { class: 'pcw-authgate-title' }, 'Enter the code'),
      el('div', { class: 'pcw-authgate-text' }, 'We emailed a 6-digit code to ' + payload.email + '. It expires in 10 minutes.'),
      input, msg, verifyBtn, resendBtn, backBtn,
    ]);
    const setBusy = (on, label) => {
      busy = on;
      verifyBtn.disabled = on;
      resendBtn.disabled = on;
      verifyBtn.textContent = on && label ? label : 'Verify';
    };

    async function verify() {
      if (busy) return;
      const code = input.value.trim();
      if (!/^\d{6}$/.test(code)) { say('Enter the 6-digit code.', true); return; }
      setBusy(true, 'Verifying...');
      say('');
      try {
        const json = reset
          ? await apiPost('chat-pin-reset.php', { action: 'verify', requestId, code })
          : await apiPost('chat-verify-code.php', { requestId, code });
        if (!wrapper.isConnected) return;
        if (reset && json.success) { renderNewPinScreen(payload, reset.signInRequestId, requestId, reset.lock); return; }
        if (json.authRequired) { renderSignInPin(payload, requestId); return; }
        if (json.success) { finishSignIn(payload, json); return; }
        input.value = '';
        say(json.error || 'Verification failed. Please try again.', true);
      } catch (err) {
        say('Network error. Please try again.', true);
      }
      setBusy(false);
    }

    async function resend() {
      if (busy) return;
      setBusy(true);
      say('Sending...');
      try {
        const json = reset
          ? await apiPost('chat-pin-reset.php', { action: 'request', email: payload.email, chatId: payload.chatId })
          : await apiPost('chat-start.php', payload);
        if (!wrapper.isConnected) return;
        if (json.success && json.codeRequired) {
          requestId = json.requestId;
          input.value = '';
          say('A new code was sent. Use the newest one.');
        } else {
          say(json.error || 'We could not send the code.', true);
        }
      } catch (err) {
        say('Network error. Please try again.', true);
      }
      setBusy(false);
    }

    verifyBtn.addEventListener('click', verify);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') verify(); });
    resendBtn.addEventListener('click', resend);
    backBtn.addEventListener('click', () => {
      if (reset && reset.lock) pcwShowLockedChat(payload.chatId); // CHAT-ISSUES TASK-6B (Claude)
      else if (reset) renderSignInPin(payload, reset.signInRequestId);
      else renderPreChatGate(payload);
    });
    showSignInScreen('Check your email', wrapper);
    input.focus();
  }

  // Shown only after the code was accepted and the server asked for the chat's PIN.
  // CHAT-ISSUES TASK-4 (Claude): the password variant of this screen was removed.
  function renderSignInPin(payload, requestId) {
    const gate = pcwRenderAuthGate({
      requestId,
      onVerifySuccess: (secret, json) => finishSignIn(payload, json),
      onVerifyFail: (errMsg) => renderPreChatGate(payload, errMsg), // code no longer valid
    });
    const backBtn = el('button', { type: 'button', class: 'pcw-back-link pcw-code-back' }, 'Back');
    backBtn.addEventListener('click', () => renderPreChatGate(payload));
    // CHAT-ISSUES TASK-5B (Claude) START: Forgot PIN (issues 1, 10). If the code cannot be sent
    // the visitor stays here and the old PIN still works.
    const forgotBtn = el('button', { type: 'button', class: 'pcw-back-link pcw-pin-forgot' }, 'Forgot PIN?');
    forgotBtn.addEventListener('click', async () => {
      const msg = gate.querySelector('.pcw-authgate-msg');
      forgotBtn.disabled = true;
      msg.textContent = 'Sending...';
      msg.className = 'pcw-authgate-msg';
      let error = 'Network error. Please try again.';
      try {
        const json = await apiPost('chat-pin-reset.php', { action: 'request', email: payload.email, chatId: payload.chatId });
        if (!gate.isConnected) return;
        if (json.success && json.codeRequired) {
          renderCodeScreen(payload, json.requestId, { signInRequestId: requestId });
          return;
        }
        error = json.error || 'We could not send the code.';
      } catch (err) {
        dlog('pin reset request failed: ' + err.message, 'error');
      }
      msg.textContent = error;
      msg.className = 'pcw-authgate-msg error';
      forgotBtn.disabled = false;
    });
    gate.appendChild(forgotBtn);
    // CHAT-ISSUES TASK-5B (Claude) END
    gate.appendChild(backBtn);
    showSignInScreen('This chat has a PIN', gate);
    gate.querySelector('input').focus();
  }
  // CHAT-ISSUES TASK-2B (Claude) END

  // CHAT-ISSUES TASK-5B (Claude) START: choose a new PIN after the reset code was accepted, then
  // finish the sign-in that was waiting for the PIN.
  function renderNewPinScreen(payload, signInRequestId, resetRequestId, fromLock) {
    const pinInput = (label) => el('input', {
      type: 'password', inputmode: 'numeric', maxlength: '6', autocomplete: 'new-password',
      placeholder: label, 'aria-label': label, class: 'pcw-authgate-input',
    });
    const newInput = pinInput('New 6-digit PIN');
    const confirmInput = pinInput('Confirm new PIN');
    const msg = el('div', { class: 'pcw-authgate-msg', role: 'status' });
    const saveBtn = el('button', { type: 'button', class: 'pcw-primary-btn pcw-newpin-save' }, 'Save new PIN');
    const backBtn = el('button', { type: 'button', class: 'pcw-back-link pcw-code-back' }, 'Back');
    const wrapper = el('div', { class: 'pcw-authgate pcw-newpin-screen' + (fromLock ? ' pcw-reset-screen' : '') }, [
      el('h3', { class: 'pcw-authgate-title' }, 'Choose a new PIN'),
      newInput, confirmInput, msg, saveBtn, backBtn,
    ]);
    const fail = (text) => {
      msg.textContent = text;
      msg.className = 'pcw-authgate-msg error';
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save new PIN';
    };

    async function save() {
      if (saveBtn.disabled) return;
      const newPin = newInput.value.trim();
      if (!/^\d{6}$/.test(newPin)) { fail('PIN must be exactly 6 digits.'); return; }
      if (newPin !== confirmInput.value.trim()) { fail('PINs do not match.'); return; }
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
      let saved = false;
      try {
        const json = await apiPost('chat-pin-reset.php', { action: 'save', requestId: resetRequestId, newPin, unlock: !!fromLock });
        if (!wrapper.isConnected) return;
        if (json.code === 'CODE_EXPIRED' || json.code === 'NO_PIN') { renderPreChatGate(payload, json.error); return; }
        if (!json.success) { fail(json.error || 'Could not save the new PIN.'); return; }
        saved = true;
        // CHAT-ISSUES TASK-6B (Claude): from the lock screen the server signs this browser back in.
        if (fromLock) {
          if (json.sessionToken) {
            state.mode = 'live';
            state.chatId = payload.chatId;
            state.fullName = payload.fullName;
            state.email = payload.email;
            localStorage.setItem(CONFIG.storageKeyToken, json.sessionToken);
            pcwOpenUnlockedChat(json.sessionToken);
          } else {
            renderPreChatGate(payload, 'Your PIN was changed. Sign in with the new PIN.');
          }
          return;
        }
        const signIn = await apiPost('chat-verify-code.php', { requestId: signInRequestId, pin: newPin });
        if (!wrapper.isConnected) return;
        if (signIn.success && !signIn.authRequired) { finishSignIn(payload, signIn); return; }
      } catch (err) {
        if (!saved) { fail('Network error. Please try again.'); return; }
      }
      renderPreChatGate(payload, 'Your PIN was changed. Sign in with the new PIN.');
    }

    saveBtn.addEventListener('click', save);
    [newInput, confirmInput].forEach(i => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); }));
    backBtn.addEventListener('click', () => {
      if (fromLock) pcwShowLockedChat(payload.chatId); // CHAT-ISSUES TASK-6B (Claude)
      else renderSignInPin(payload, signInRequestId);
    });
    showSignInScreen('Reset your PIN', wrapper);
    newInput.focus();
  }
  // CHAT-ISSUES TASK-5B (Claude) END

  // requestId is set during sign-in; principalId is used by the lock overlay.
  function pcwRenderAuthGate({ principalId, requestId, onVerifySuccess, onVerifyFail }) {
    const wrapper = el('div', { class: 'pcw-authgate' });
    const title = el('h3', { class: 'pcw-authgate-title' }, 'Enter your PIN');
    const msg = el('div', { class: 'pcw-authgate-msg', role: 'status' });
    const input = el('input', {
      type: 'password',
      inputmode: 'numeric',
      maxlength: '6',
      placeholder: '6-digit PIN',
      'aria-label': '6-digit PIN',
      class: 'pcw-authgate-input',
    });
    const submitBtn = el('button', { type: 'button', class: 'pcw-primary-btn pcw-authgate-submit' }, 'Verify PIN');

    let submitted = false;
    // A wrong PIN or a failed request stays on this screen so the visitor can try again.
    function retry(text) {
      msg.textContent = text;
      msg.className = 'pcw-authgate-msg error';
      input.value = '';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Verify PIN';
      submitted = false;
      input.focus();
    }
    const waitText = (json) => (json.throttled && json.delaySeconds ? ' Wait ' + json.delaySeconds + ' seconds.' : '');
    async function doSubmit() {
      if (submitted) return;
      submitted = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verifying...';
      const secret = input.value.trim();
      if (!/^\d{6}$/.test(secret)) { retry('PIN must be exactly 6 digits.'); return; }
      try {
        if (requestId) {
          // CHAT-ISSUES TASK-2B (Claude): sign-in sends the verified request id, not the form.
          const json = await apiPost('chat-verify-code.php', { requestId, pin: secret });
          if (json.success && !json.authRequired) onVerifySuccess(secret, json);
          else if (json.code === 'CODE_EXPIRED') onVerifyFail(json.error);
          else retry((json.error || 'Verification failed. Please try again.') + waitText(json));
          return;
        }
        // CHAT-ISSUES TASK-6B (Claude), issue 7: the lock screen uses the unlock endpoint.
        const token = state.sessionToken;
        state.tokenRotating = true; // unlock replaces the token
        try {
          const json = await apiPost('chat-lock.php', { action: 'unlock', principalId, secret });
          if (json.success && json.sessionToken) onVerifySuccess(secret, json);
          else if (json.reason === 'auth_required') { state.tokenRotating = false; pcwOnSessionRejected(principalId, token); }
          else if (json.throttled) retry('Too many attempts.' + waitText(json));
          else retry(json.error || (json.reason === 'invalid_secret' ? 'Incorrect PIN. Please try again.' : 'Unlock failed. Please try again.'));
        } finally {
          state.tokenRotating = false;
        }
      } catch (err) {
        dlog('PIN check failed: ' + err.message, 'error');
        retry('Network error. Please try again.');
      }
    }
    submitBtn.addEventListener('click', doSubmit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubmit(); });
    wrapper.append(title, msg, input, submitBtn);
    input.focus();
    return wrapper;
  }

  function resumeStoredChat(storedChatId) {
    dlog('resuming stored chat: ' + storedChatId);
    state.sessionToken = localStorage.getItem(CONFIG.storageKeyToken) || null;
    apiGet('chat-poll.php', { chatId: storedChatId, lastMessageId: 0, lastEventId: 0 }).then(json => {
      if (json.success) {
        const storedName = localStorage.getItem('pc_chat_name') || '';
        const storedEmail = localStorage.getItem('pc_chat_email') || '';
        openLiveThread(storedChatId, storedName, storedEmail, json.status, false);
      } else {
        // CHAT-ISSUES TASK-3 (Claude), issue 48: an ended session shows the notice and a
        // Sign in again button (TASK-2B's prefilled form). Other errors keep the stored chat.
        if (json.code === 'CHAT_LOCKED') { pcwShowLockedChat(storedChatId); return; } // CHAT-ISSUES TASK-6B (Claude)
        if (json.code !== 'SESSION_REQUIRED') { renderLauncher(); return; }
        pcwShowSessionEnded({
          fullName: localStorage.getItem('pc_chat_name') || '',
          email: localStorage.getItem('pc_chat_email') || '',
          chatId: storedChatId,
        });
      }
    }).catch(() => renderLauncher());
  }

  let messagesEl, composerInputEl, sendBtnEl, attachRowEl, recordingBarEl, recordingTimeEl, voicePreviewEl, micBtnEl;
  let mediaRecorder = null, recordedChunks = [], recordingStartTime = null, recordingTimer = null;
  let recordedBlob = null, recordedMime = '';

  function triggerBlobIntro() {
    const overlay = el('div', { class: 'pcw-blob-intro' }, [
      el('div', { class: 'pcw-blob pcw-blob-1' }),
      el('div', { class: 'pcw-blob pcw-blob-2' }),
      el('div', { class: 'pcw-blob pcw-blob-3' }),
    ]);
    const cleanup = () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    overlay.addEventListener('animationend', cleanup);
    panelEl.appendChild(overlay);
    setTimeout(cleanup, 1400);
  }

  function openLiveThread(chatId, fullName, email, status, skipRestore, playIntroAnimation, sessionToken) {
    state.mode = 'live';
    state.chatId = chatId;
    if (sessionToken) state.sessionToken = sessionToken;
    state.fullName = fullName;
    state.email = email;
    state.status = status;
    state.lastMessageId = skipRestore ? (parseInt(localStorage.getItem(CONFIG.storageKeyLastMsg), 10) || 0) : 0;
    state.lastEventId = 0;
    state.draftKey = chatId;
    state.pollHasRunOnce = false;
    state.adminName = null; // CHAT-ISSUES TASK-10B (Claude)
    state.newChatPending = false;
    pcwSetLiveHeader();

    localStorage.setItem(CONFIG.storageKeyChatId, chatId);
    if (fullName) localStorage.setItem('pc_chat_name', fullName);
    if (email) localStorage.setItem('pc_chat_email', email);
    if (state.sessionToken) localStorage.setItem(CONFIG.storageKeyToken, state.sessionToken);

    pcwSetLiveBack();

    bodyEl.innerHTML = '';
    bodyEl.classList.add('pcw-chat-body');

    messagesEl = el('div', { class: 'pcw-messages' });
    const idPill = el('div', { class: 'pcw-chat-id-pill' }, chatId);
    messagesEl.appendChild(idPill);
    bodyEl.appendChild(messagesEl);

    bodyEl.appendChild(buildComposer());

    dlog('live thread opened: ' + chatId);

    if (playIntroAnimation) triggerBlobIntro();

    pcwRenderOutbox(); // CHAT-ISSUES TASK-8B (Claude)
    loadDraft();
    // CHAT-ISSUES TASK-3 (Claude): the local lock setting is cleared on logout, so reload it here.
    pcwLockSyncFromServer(); // CHAT-ISSUES TASK-6B (Claude)
    startPolling();
  }

  function avatarNode(name, photoUrl, isUser) {
    if (photoUrl) {
      const src = photoUrl.startsWith('/') || photoUrl.startsWith('http') ? photoUrl : '/admin/' + photoUrl;
      return el('img', { class: 'pcw-msg-avatar', src: src, alt: name || '' });
    }
    const node = el('div', { class: 'pcw-msg-avatar' }, initials(name));
    return node;
  }

  function renderJoinedBanner(adminName, adminPhoto, adminPosition, blueCheck) {
    const banner = el('div', { class: 'pcw-joined-banner' });
    banner.appendChild(el('div', { class: 'pcw-jb-line1' }, `${adminName} joined the chat`));
    const line2 = el('div', { class: 'pcw-jb-line2' });
    const userPerson = el('div', { class: 'pcw-jb-person' }, [
      avatarNode(state.fullName, null, true),
      el('span', {}, state.fullName || 'You'),
    ]);
    const linkIcon = pcwIcon('link', 'pcw-jb-link-icon');
    const adminPerson = el('div', { class: 'pcw-jb-person' }, [
      avatarNode(adminName, adminPhoto, false),
      el('span', {}, [
        adminName,
        blueCheck ? pcwIcon('verified', 'pcw-jb-bluecheck') : null,
      ]),
      el('span', { class: 'pcw-jb-position' }, `· ${adminPosition}`),
    ]);
    line2.appendChild(userPerson);
    line2.appendChild(linkIcon);
    line2.appendChild(adminPerson);
    banner.appendChild(line2);
    return banner;
  }

  function appendBotMessageWithDelay(msg) {
    const placeholder = el('div', { class: 'pcw-typing-dots pcw-bot-processing' }, [el('span'), el('span'), el('span')]);
    const wasBottom = isScrolledToBottom();
    messagesEl.appendChild(placeholder);
    if (wasBottom) messagesEl.scrollTop = messagesEl.scrollHeight;

    const delay = 700 + Math.random() * 700;
    setTimeout(() => {
      if (!placeholder.isConnected) return;
      const stillBottom = isScrolledToBottom();
      const row = renderMessage(msg);
      placeholder.replaceWith(row);
      if (stillBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
      pcwPlayReceiveSound();
      // WEBSITE-ISSUES TASK-27B (Claude, worker 27): a translation already drawn is left as it is; otherwise
      // translation waits until the typing effect has finished.
      if (msg.msg_type === 'text' && !row.querySelector('.pcw-tr')) {
        const textEl = row.querySelector('.pcw-msg-bubble > span');
        row.dataset.typing = '1';
        delete row.dataset.translation;
        typewriterReveal(textEl, msg.body || '', () => {
          if (stillBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
          if (textEl.textContent.length >= (msg.body || '').length) {
            delete row.dataset.typing;
            pcwQueueTranslations();
          }
        });
        if (!msg.body) delete row.dataset.typing;
      }
    }, delay);
  }

  function typewriterReveal(textEl, fullText, onTick) {
    if (!textEl || !fullText) return;
    textEl.textContent = '';
    let shown = 0;
    const charsPerTick = Math.max(1, Math.ceil(fullText.length / 40));
    const tick = () => {
      shown = Math.min(fullText.length, shown + charsPerTick);
      textEl.textContent = fullText.slice(0, shown);
      if (onTick) onTick();
      if (shown < fullText.length) setTimeout(tick, 16);
    };
    tick();
  }

  // CHAT-ISSUES TASK-9A (Claude) START, issue 29: media links last one hour.
  async function pcwFreshMediaUrl(msg) {
    try {
      const json = await apiGet('chat-history.php', { chatId: state.chatId, mode: 'media', messageId: msg.id });
      if (json.success && json.mediaUrl) return (msg.media_url = json.mediaUrl);
    } catch (e) { dlog('media link renewal failed: ' + e.message, 'error'); }
    return null;
  }

  function pcwRenewOnError(node, msg) {
    let lastTry = 0;
    node.addEventListener('error', async () => {
      if (Date.now() - lastTry < 30000) return; // a file that is really gone must not loop
      lastTry = Date.now();
      const at = node.currentTime || 0;
      const url = await pcwFreshMediaUrl(msg);
      if (!url) return;
      node.src = url;
      if (at) node.addEventListener('loadedmetadata', () => { node.currentTime = at; }, { once: true });
    });
  }

  // WEBSITE-ISSUES TASK-17B START (Claude, worker 17), issue 18: a recording that cannot be played says so
  // instead of staying a grey 0:00 player. An expired link is renewed; a dropped connection changes nothing.
  function pcwWatchRecording(audioEl, msg) {
    let renewedAt = 0;
    const unavailable = () => {
      const bar = audioEl.closest('.pcw-audio-bar');
      if (bar) bar.parentNode.querySelectorAll('.pcw-transcript-btn, .pcw-transcript-panel, .pcw-transcript-error').forEach(node => node.remove());
      audioEl.replaceWith(el('div', { class: 'pcw-media-missing' }, 'Recording unavailable'));
    };
    const renew = async () => {
      const at = audioEl.currentTime || 0;
      const url = await pcwFreshMediaUrl(msg);
      if (!url) return false;
      audioEl.src = url;
      if (at) audioEl.addEventListener('loadedmetadata', () => { audioEl.currentTime = at; }, { once: true });
      return true;
    };
    audioEl.addEventListener('error', async () => {
      const code = audioEl.error ? audioEl.error.code : 0;
      const url = audioEl.getAttribute('src');
      if (!url) { if (!(await renew())) unavailable(); return; }
      let status;
      try { status = (await fetch(url, { method: 'HEAD', cache: 'no-store' })).status; }
      catch (e) { return; } // offline
      if (status === 404) unavailable();
      else if (status === 403 && Date.now() - renewedAt > 30000) { renewedAt = Date.now(); await renew(); }
      else if ((status === 200 || status === 206) && (code === 3 || code === 4)) unavailable(); // damaged or unsupported file
    });
  }
  // WEBSITE-ISSUES TASK-17B END

  async function pcwOpenMedia(msg) {
    const tab = window.open('', '_blank'); // opened during the tap, so it is not blocked as a popup
    const url = (await pcwFreshMediaUrl(msg)) || msg.media_url;
    if (tab && url) tab.location.replace(url);
    else if (tab) tab.close();
  }
  // CHAT-ISSUES TASK-9A (Claude) END

  function renderMessage(msg) {
    const knownTypes = ['user', 'admin', 'system', 'bot'];
    if (!knownTypes.includes(msg.from_type)) {
      dlog('unexpected from_type "' + msg.from_type + '" on message ' + msg.id + ' — check that chat-migrate.php has been run', 'error');
      msg.from_type = 'admin';
    }

    const row = el('div', { class: 'pcw-msg-row ' + msg.from_type });
    row.dataset.msgId = msg.id; // CHAT-ISSUES TASK-8C (Claude)
    row.dataset.signature = pcwRowSignature(msg);

    if (msg.from_type === 'system') {
      row.appendChild(el('div', { class: 'pcw-msg-bubble' }, msg.body));
      return row;
    }

    const isUser = msg.from_type === 'user';
    const avatar = isUser
      ? avatarNode(state.fullName, null, true)
      : avatarNode(msg.admin_name, msg.admin_photo, false);
    row.appendChild(avatar);

    const col = el('div', { class: 'pcw-msg-col' }); // CHAT-ISSUES TASK-10B (Claude)
    if (!isUser && msg.admin_name) {
      const senderRow = el('div', { class: 'pcw-msg-sender' });
      senderRow.appendChild(document.createTextNode(msg.admin_name));
      if (msg.admin_blue_check) {
        senderRow.appendChild(pcwIcon('verified', 'pcw-jb-bluecheck', 'margin-inline-start:4px;font-size:12px;'));
      }
      col.appendChild(senderRow);
    }

    const bubble = el('div', { class: 'pcw-msg-bubble' });
    const bodyTextEl = el('span', {});
    if (msg.msg_type === 'text') {
      bodyTextEl.textContent = msg.body;
      bubble.appendChild(bodyTextEl);
    } else if (msg.msg_type === 'image') {
      // CHAT-ISSUES TASK-9A (Claude): signed link from the server, renewed when it has expired.
      const img = el('img', { src: msg.media_url || '', style: 'max-width:min(220px,100%);border-radius:8px;display:block;cursor:pointer;' });
      pcwRenewOnError(img, msg);
      img.addEventListener('click', () => pcwOpenMedia(msg));
      bubble.appendChild(img);
    } else if (msg.msg_type === 'video') {
      const vid = el('video', { src: msg.media_url || '', controls: 'controls', preload: 'metadata', style: 'max-width:min(220px,100%);border-radius:8px;display:block;' });
      pcwRenewOnError(vid, msg); // CHAT-ISSUES TASK-9A (Claude)
      bubble.appendChild(vid);
    } else if (msg.msg_type === 'audio') {
      bubble.appendChild(buildAudioBar(msg.media_url || '', msg)); // CHAT-ISSUES TASK-9A (Claude)
    }

    // WEBSITE-ISSUES TASK-17A (Claude, worker 17), issue 4: the customer's own media gets a tap strip.
    // Tapping the media itself still plays or opens it.
    let strip = null;
    if (['image', 'video', 'audio'].includes(msg.msg_type)) {
      row.classList.add('pcw-has-media');
      if (isUser && !msg.deleted_at) {
        strip = el('button', { type: 'button', class: 'pcw-media-strip', title: 'Message options', 'aria-label': 'Message options', 'aria-expanded': 'false' },
          pcwIcon('ellipsis-vertical', '', 'transform:rotate(90deg);'));
        (bubble.querySelector('.pcw-audio-row') || bubble).appendChild(strip);
      }
    }
    col.appendChild(bubble);

    const metaRow = el('div', { class: 'pcw-msg-meta-row' });
    const timeEl = el('span', { class: 'pcw-msg-time' }, formatTime(msg.created_at));
    metaRow.appendChild(timeEl);

    // CHAT-ISSUES TASK-8C (Claude), issue 23: "Edited" label only; the original is never sent.
    if (msg.msg_type === 'text' && msg.edited_at) {
      metaRow.appendChild(el('span', { class: 'pcw-edited-tag' }, 'Edited'));
    }
    col.appendChild(metaRow);

    if (isUser && (msg.msg_type === 'text' || strip) && !msg.deleted_at) { // WEBSITE-ISSUES TASK-17A (Claude, worker 17)
      const actions = el('div', { class: 'pcw-msg-actions' });
      const editBtn = el('button', { type: 'button', class: 'pcw-msg-action-btn' }, [pcwIcon('pen'), ' Edit']);
      const deleteBtn = el('button', { type: 'button', class: 'pcw-msg-action-btn' }, [pcwIcon('trash'), ' Delete']);
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleActionsVisible(false);
        startInlineEdit(msg, bubble, bodyTextEl, metaRow);
      });
      deleteBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteOwnMessage(msg, row); });
      if (!strip) actions.appendChild(editBtn); // WEBSITE-ISSUES TASK-17A (Claude, worker 17): media has Delete only
      actions.appendChild(deleteBtn);
      col.appendChild(actions);

      // CHAT-ISSUES TASK-10B (Claude), issue 63: a visible button opens Edit and Delete, and
      // they stay open until it is used again, another place is tapped or Escape is pressed.
      // WEBSITE-ISSUES TASK-17A (Claude, worker 17): on media the tap strip is the options button.
      const moreBtn = strip || el('button', { type: 'button', class: 'pcw-msg-more', title: 'Message options',
        'aria-label': 'Message options', 'aria-expanded': 'false' }, pcwIcon('ellipsis-vertical'));

      function toggleActionsVisible(show) {
        moreBtn.setAttribute('aria-expanded', String(show));
        actions.classList.toggle('show', show);
        metaRow.classList.toggle('faded', show);
      }

      const toggle = (e) => {
        e.stopPropagation();
        if (bubble.querySelector('.pcw-edit-input')) return; // editing now
        const willShow = !actions.classList.contains('show');
        toggleActionsVisible(willShow);
        if (!willShow) return;
        const close = (ev) => {
          if (ev.type === 'keydown' ? ev.key !== 'Escape' : row.contains(ev.target)) return;
          document.removeEventListener('click', close, true);
          document.removeEventListener('keydown', close, true);
          toggleActionsVisible(false);
        };
        document.addEventListener('click', close, true);
        document.addEventListener('keydown', close, true);
      };
      moreBtn.addEventListener('click', toggle);
      if (!strip) { // text: the bubble opens them too, with the button beside it
        bubble.style.cursor = 'pointer';
        bubble.addEventListener('click', toggle);
        row.appendChild(moreBtn);
      }

      bubble._pcwHideActions = () => toggleActionsVisible(false);
    }

    row.appendChild(col);
    // WEBSITE-ISSUES TASK-27B (Claude, worker 27), issue 33: incoming typed messages are translated.
    if (!isUser && msg.msg_type === 'text' && !msg.deleted_at && msg.id) {
      row.dataset.translatable = '1';
      row._pcwSource = msg.body || '';
      pcwShowTranslation(row); // a saved result is drawn at once, with no flash of the original
      pcwQueueTranslations();
    }
    return row;
  }

  // ============================================
  // WEBSITE-ISSUES TASK-27B START (Claude, worker 27), issue 33: translated bubbles. The server
  // (chat-translate.php) uses the chat language and saves each result, so this only asks and draws.
  // ============================================
  const pcwTranslations = new Map(); // chat, message, language and source text -> server result
  let pcwTranslateTimer = null;
  let pcwTranslateBusy = false;

  function pcwTranslationKey(row) {
    return JSON.stringify([state.chatId, row.dataset.msgId, state.preferredLanguage || DEFAULT_LANGUAGE, row._pcwSource]);
  }

  function pcwShowTranslation(row) {
    const textEl = row.querySelector('.pcw-msg-bubble > span');
    if (!textEl || row.dataset.typing) return;
    const key = pcwTranslationKey(row);
    const result = pcwTranslations.get(key);
    const shownKey = result ? key + (result.error || '') : '';
    if ((row.dataset.translation || '') === shownKey) return;

    const old = row.querySelector('.pcw-tr');
    if (old) { old.remove(); textEl.textContent = row._pcwSource; }
    textEl.removeAttribute('dir');
    delete row.dataset.translation;
    if (!result) return;
    row.dataset.translation = shownKey;
    if (!result.translated && !result.error) return;

    const box = el('div', { class: 'pcw-tr' });
    if (result.error) {
      // The original stays, with the reason and a button to try again.
      box.appendChild(el('span', { class: 'pcw-tr-note', role: 'status' }, result.error));
      const retry = el('button', { type: 'button', class: 'pcw-tr-btn' }, 'Translate');
      retry.addEventListener('click', (e) => {
        e.stopPropagation();
        // Every waiting message is retried together, in one request.
        pcwTranslations.forEach((value, k) => { if (value.error) pcwTranslations.delete(k); });
        messagesEl.querySelectorAll('.pcw-msg-row[data-translatable]').forEach(pcwShowTranslation);
        pcwQueueTranslations();
      });
      box.appendChild(retry);
    } else {
      textEl.textContent = result.text;
      textEl.setAttribute('dir', 'auto');
      const toggle = el('button', { type: 'button', class: 'pcw-tr-btn', 'aria-pressed': 'false' }, 'Show original');
      toggle.addEventListener('click', (e) => {
        e.stopPropagation();
        const original = toggle.getAttribute('aria-pressed') !== 'true';
        toggle.setAttribute('aria-pressed', String(original));
        toggle.textContent = original ? 'Show translation' : 'Show original';
        textEl.textContent = original ? row._pcwSource : result.text;
      });
      box.appendChild(toggle);
    }
    row.querySelector('.pcw-msg-bubble').after(box);
  }

  function pcwQueueTranslations() {
    clearTimeout(pcwTranslateTimer);
    pcwTranslateTimer = setTimeout(pcwTranslateRows, 60); // gathers a whole poll into one request
  }

  async function pcwTranslateRows() {
    if (!messagesEl || !state.chatId || state.mode !== 'live') return;
    const rows = Array.from(messagesEl.querySelectorAll('.pcw-msg-row[data-translatable]'));
    const atBottom = isScrolledToBottom();
    rows.forEach(pcwShowTranslation);
    if (atBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
    if (pcwTranslateBusy) return; // runs again when the request in flight returns

    const wanted = rows.filter(row => !row.dataset.typing && !pcwTranslations.has(pcwTranslationKey(row))).slice(-30);
    if (!wanted.length) return;
    const chatId = state.chatId;
    const language = state.preferredLanguage || DEFAULT_LANGUAGE;
    const keys = new Map(wanted.map(row => [Number(row.dataset.msgId), pcwTranslationKey(row)]));
    let again = false;
    pcwTranslateBusy = true;
    try {
      const json = await apiPost('chat-translate.php', { chatId, messageIds: Array.from(keys.keys()) });
      // A locked or ended chat is not a translation failure: nothing is remembered, so it runs again later.
      if (!json.success && (json.code || json.reason || json.locked)) { pcwTranslateBusy = false; return; }
      if (!json.success) throw new Error(json.error || 'failed');
      // A language change still being saved: the next poll asks again.
      if (json.targetLanguage === language) {
        const results = new Map(json.results.map(r => [Number(r.messageId), r]));
        keys.forEach((key, id) => {
          const result = results.get(id) || { translated: false };
          if (!result.more) pcwTranslations.set(key, result);
        });
        again = true;
      }
    } catch (err) {
      dlog('translation failed: ' + err.message, 'error');
      keys.forEach(key => pcwTranslations.set(key, { error: 'Translation is not available right now.' }));
      again = true;
    }
    pcwTranslateBusy = false;
    if (again || chatId !== state.chatId) pcwQueueTranslations();
  }
  // WEBSITE-ISSUES TASK-27B END

  function startInlineEdit(msg, bubble, bodyTextEl, metaRow) {
    const textarea = el('textarea', { class: 'pcw-edit-input', rows: '2' });
    textarea.value = msg.body;
    const textAtOpen = msg.body.trim(); // WEBSITE-ISSUES TASK-16B (Claude, worker 16)
    bubble.innerHTML = '';
    bubble.appendChild(textarea);
    textarea.focus();

    // WEBSITE-ISSUES TASK-16B (Claude, worker 16): the same message edited elsewhere while this editor
    // is open. Update the text behind the editor and leave what is being typed alone.
    const editedRow = bubble.closest('.pcw-msg-row');
    if (editedRow) editedRow._pcwRemoteEdit = (latest) => {
      msg.body = latest.body;
      msg.edited_at = latest.edited_at;
      bodyTextEl.textContent = latest.body;
      editedRow.dataset.signature = pcwRowSignature(msg);
      if (!metaRow.querySelector('.pcw-edited-tag')) metaRow.appendChild(el('span', { class: 'pcw-edited-tag' }, 'Edited'));
    };

    const restoreNormalView = () => {
      bubble.innerHTML = '';
      bubble.appendChild(bodyTextEl);
      if (bubble._pcwHideActions) bubble._pcwHideActions();
    };

    // WEBSITE-ISSUES TASK-16B follow-up (Claude, worker 16): closing the editor removes the focused textarea,
    // which fires blur. Without this flag that blur saved text the user had cancelled with Escape.
    let closed = false;
    const finishEdit = async (save) => {
      if (closed) return;
      if (textarea.dataset.cancelled) return; // WEBSITE-ISSUES TASK-16B (Claude, worker 16): deleted while open
      if (!save) {
        closed = true;
        restoreNormalView();
        return;
      }
      const newBody = textarea.value.trim();
      // WEBSITE-ISSUES TASK-16B (Claude, worker 16): untouched text is never saved over a newer edit.
      if (!newBody || newBody === msg.body || newBody === textAtOpen) {
        closed = true;
        restoreNormalView();
        return;
      }
      // CHAT-ISSUES TASK-8B (Claude), issue 42: keep the editor open and say why.
      if (Array.from(newBody).length > CONFIG.maxMessageChars) {
        pcwShowNote(pcwTooLongText(newBody));
        return;
      }
      pcwShowNote('');
      pcwClearError(metaRow, true); // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
      closed = true; // one request per editor, even if focus is lost while it is in flight
      try {
        const json = await apiPost('chat-message-edit.php', { chatId: state.chatId, messageId: msg.id, body: newBody });
        if (json.success) {
          bodyTextEl.textContent = newBody;
          msg.body = newBody;
          msg.edited_at = new Date().toISOString();
          restoreNormalView();
          const row = bubble.closest('.pcw-msg-row');
          if (row) row.dataset.signature = pcwRowSignature(msg);
          if (!metaRow.querySelector('.pcw-edited-tag')) metaRow.appendChild(el('span', { class: 'pcw-edited-tag' }, 'Edited'));
          dlog('message edited: ' + msg.id);
        } else {
          restoreNormalView();
          pcwShowRowError(bubble.closest('.pcw-msg-row'), 'Could not edit message: ' + (json.error || 'unknown error'));
        }
      } catch (err) {
        restoreNormalView();
        pcwShowRowError(bubble.closest('.pcw-msg-row'), 'Network error — could not edit message.');
      }
    };

    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishEdit(true); }
      if (e.key === 'Escape') { finishEdit(false); }
    });
    textarea.addEventListener('blur', () => finishEdit(true));
  }

  // WEBSITE-ISSUES TASK-18B START (Claude, worker 18), issue 2: the server transcribes and translates
  // into the customer's chat language. Results and errors sit under the voice bar, with no pop-ups.
  async function handleTranscriptClick(btn, msg, chatId) {
    const idle = `${pcwIconHtml('file')} View Transcript`;
    pcwClearTranscript(btn);
    btn.disabled = true;
    btn.innerHTML = `${pcwIconHtml('spinner', 'pcw-spin')} Transcribing...`;
    try {
      const r = await apiPost('chat-transcript.php', { chatId: chatId, messageId: msg.id });
      if (!r.success) pcwTranscriptError(btn, r.error || 'Could not load the transcript.');
      else {
        btn.classList.add('transcribed');
        showTranscriptPanel(btn, r, msg, chatId);
      }
    } catch (e) {
      dlog('Transcript load failed: ' + e.message, 'error');
      pcwTranscriptError(btn, 'Could not load the transcript. Check your connection and try again.');
    }
    btn.innerHTML = idle;
    btn.disabled = false;
  }

  // Panels and errors go after the audio bar, not inside its single row.
  function pcwTranscriptHost(btn) {
    const bar = btn.closest('.pcw-audio-bar');
    return bar ? bar.parentNode : btn.parentNode;
  }

  function pcwClearTranscript(btn) {
    pcwTranscriptHost(btn).querySelectorAll('.pcw-transcript-panel, .pcw-transcript-error').forEach(n => n.remove());
  }

  function pcwTranscriptError(btn, text) {
    pcwTranscriptHost(btn).appendChild(el('div', { class: 'pcw-transcript-error', role: 'alert' }, text));
  }

  function showTranscriptPanel(btn, result, msg, chatId) {
    const transcript = result.transcript;
    const panel = document.createElement('div');
    panel.className = 'pcw-transcript-panel';
    panel.innerHTML = `
      <div class="pcw-transcript-panel__header">
        <span>Transcript</span>
        <span class="pcw-transcript-panel__lang">Language: ${escapeHtml(String(result.language).toUpperCase())}</span>
      </div>
      <div class="pcw-transcript-panel__text" dir="auto">${escapeHtml(transcript)}</div>
      <div class="pcw-transcript-error" role="alert" hidden></div>
      <div class="pcw-transcript-panel__actions">
        <button type="button" class="pcw-transcript-panel__btn" data-action="translate" hidden>
          ${pcwIconHtml('language')} Translate
        </button>
        <button type="button" class="pcw-transcript-panel__btn" data-action="copy">
          ${pcwIconHtml('copy')} Copy
        </button>
        <button type="button" class="pcw-transcript-panel__btn secondary" data-action="close">
          ${pcwIconHtml('times')} Close
        </button>
      </div>
    `;

    // A translation that hit the free limit: the original is shown, with a button to try again.
    if (result.notice) {
      const note = panel.querySelector('.pcw-transcript-error');
      note.textContent = result.notice;
      note.hidden = false;
      const retry = panel.querySelector('[data-action="translate"]');
      retry.hidden = false;
      retry.addEventListener('click', () => handleTranscriptClick(btn, msg, chatId));
    }

    panel.querySelector('[data-action="copy"]').addEventListener('click', () => {
      navigator.clipboard.writeText(transcript).then(() => {
        const copyBtn = panel.querySelector('[data-action="copy"]');
        const originalText = copyBtn.innerHTML;
        copyBtn.innerHTML = `${pcwIconHtml('check')} Copied!`;
        copyBtn.disabled = true;
        setTimeout(() => {
          copyBtn.innerHTML = originalText;
          copyBtn.disabled = false;
        }, 1500);
      });
    });
    panel.querySelector('[data-action="close"]').addEventListener('click', () => {
      panel.remove();
    });

    pcwTranscriptHost(btn).appendChild(panel);
  }
  // WEBSITE-ISSUES TASK-18B END

  async function deleteOwnMessage(msg, row) {
    // WEBSITE-ISSUES TASK-21 (Claude, worker 21), issue 21: asked inside the chat.
    pcwClearError(row.querySelector('.pcw-msg-meta-row'), true);
    if (!(await pcwConfirm('Delete this message?', 'Delete'))) return;
    // Polling continues while the question is open, so the bubble may have been redrawn or removed.
    row = (messagesEl && messagesEl.querySelector('.pcw-msg-row[data-msg-id="' + Number(msg.id) + '"]')) || row;
    if (row.querySelector('.pcw-msg-deleted-tombstone')) return;
    try {
      const json = await apiPost('chat-message-delete.php', { chatId: state.chatId, messageId: msg.id });
      if (json.success) {
        pcwPlayDeleteSound();
        pcwMarkRowDeleted(row);
        dlog('message deleted: ' + msg.id);
      } else {
        pcwShowRowError(row, 'Could not delete message: ' + (json.error || 'unknown error'));
      }
    } catch (err) {
      pcwShowRowError(row, 'Network error — could not delete message.');
    }
  }

  function buildAudioBar(src, msg) {
    const wrap = el('div', { class: 'pcw-audio-bar' });
    const audioEl = document.createElement('audio');
    audioEl.src = src;
    audioEl.controls = true;
    if (msg && msg.id) pcwWatchRecording(audioEl, msg); // CHAT-ISSUES TASK-9A (Claude), WEBSITE-ISSUES TASK-17B
    wrap.appendChild(audioEl);
    const controls = el('div', { class: 'pcw-audio-row' }); // WEBSITE-ISSUES TASK-17B (Claude, worker 17)
    wrap.appendChild(controls);

    if (msg && msg.id) {
      const transcriptBtn = el('button', {
        type: 'button',
        class: 'pcw-transcript-btn' + (msg.transcript ? ' transcribed' : ''),
        'data-message-id': msg.id,
        'data-media-path': src,
        'data-has-transcript': msg.transcript ? '1' : '0'
      }, [
        pcwIcon('file'),
        ' View Transcript'
      ]);
      transcriptBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        handleTranscriptClick(transcriptBtn, msg, state.chatId);
      });
      controls.appendChild(transcriptBtn);
    }

    return wrap;
  }

  function buildDownloadChip(mediaPath, type, iconClass) {
    const absPath = mediaPath ? '/admin/' + mediaPath : '#';
    const filename = mediaPath ? mediaPath.split('/').pop() : (type === 'image' ? 'image' : 'video');
    const chip = el('a', {
      href: absPath,
      download: filename,
      class: 'pcw-download-chip',
      target: '_blank',
    }, [
      pcwIcon(iconClass),
      el('span', { class: 'pcw-download-name' }, filename),
      pcwIcon('download', 'pcw-download-arrow'),
    ]);
    return chip;
  }

  function formatTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr.replace(' ', 'T'));
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  // CHAT-ISSUES TASK-8A (Claude) START, issues 5, 30, 31, 64.
  // Panel open: full polls (the loop below). Panel closed, also after a page load: a light "peek"
  // that returns only the unread count and never marks anything seen.
  document.addEventListener('visibilitychange', () => {
    dlog('tab visibility changed, hidden=' + document.hidden);
    if (!state.panelOpen) {
      if (document.hidden) pcwSchedulePeek(); else pcwPeek();
    } else if (state.mode === 'live' && !state.pollStopped) {
      // Back in view: fetch at once (this also marks replies seen). Hidden: slow down.
      if (document.hidden) scheduleNextPoll(); else pollOnce();
    }
  });

  function pcwResetCursors() {
    state.lastMessageId = 0;
    state.lastEventId = 0;
    state.pollHasRunOnce = false;
  }

  function startPolling() {
    stopPolling();
    state.pollStopped = false;
    pollOnce();
  }

  function stopPolling() {
    state.pollStopped = true; // CHAT-ISSUES TASK-3 (Claude): a poll in flight must not reschedule
    state.pollGen++;
    state.pollInFlight = false;
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function pollOnce() {
    if (!state.chatId || state.mode !== 'live' || !state.panelOpen || state.pollInFlight) {
      scheduleNextPoll();
      return;
    }
    state.pollInFlight = true;
    const chatId = state.chatId, token = state.sessionToken; // CHAT-ISSUES TASK-3 (Claude)
    const gen = state.pollGen;
    const langSeq = pcwLangSeq; // CHAT-ISSUES TASK-11 (Claude)
    try {
      const params = {
        chatId: state.chatId,
        lastMessageId: state.lastMessageId,
        lastEventId: state.lastEventId,
      };
      if (document.hidden) params.noread = 1;
      const json = await apiGet('chat-poll.php', params);
      // CHAT-ISSUES TASK-3 (Claude): drop replies for an ended or replaced session. A 401 is
      // handled in pcwFetch (which also covers the lock case).
      if (gen !== state.pollGen) return;
      if (json.success && state.chatId === chatId && state.sessionToken === token) {
        // CHAT-ISSUES TASK-11 (Claude) START: the server's value is the saved one (reload,
        // another device). Skipped if a pick was made while this poll was in flight.
        const serverLang = json.preferred_chat_language;
        if (langSeq === pcwLangSeq && !pcwLangSaving && SUPPORTED_LANGUAGES[serverLang] &&
            serverLang !== state.preferredLanguage) {
          state.preferredLanguage = serverLang;
          if (pcwSyncLanguagePicker) pcwSyncLanguagePicker(false);
          pcwQueueTranslations(); // WEBSITE-ISSUES TASK-27B (Claude, worker 27)
        }
        // CHAT-ISSUES TASK-11 (Claude) END
        handlePollResult(json);
      }
    } catch (err) {
      dlog('poll failed: ' + err.message, 'error');
    }
    if (gen !== state.pollGen) return;
    state.pollInFlight = false;
    scheduleNextPoll();
  }

  function scheduleNextPoll() {
    if (state.mode !== 'live' || state.pollStopped || !state.panelOpen) return;
    clearTimeout(state.pollTimer); // CHAT-ISSUES TASK-3 (Claude): never two poll loops
    const interval = document.hidden ? CONFIG.pollIntervalHidden : CONFIG.pollIntervalFocused;
    state.pollTimer = setTimeout(pollOnce, interval);
  }

  function pcwStopPeek() {
    state.peekGen++;
    clearTimeout(state.peekTimer);
  }

  function pcwSchedulePeek() {
    clearTimeout(state.peekTimer);
    if (state.panelOpen) return;
    state.peekTimer = setTimeout(pcwPeek, document.hidden ? CONFIG.pollIntervalHidden : CONFIG.pollIntervalClosed);
  }

  async function pcwPeek() {
    pcwStopPeek();
    if (state.panelOpen) return;
    const gen = state.peekGen;
    const chatId = localStorage.getItem(CONFIG.storageKeyChatId);
    const token = localStorage.getItem(CONFIG.storageKeyToken);
    if (!chatId || !token || token === state.peekDeadToken || state.tokenRotating) {
      if (!chatId || !token) pcwSetUnread(0);
      pcwSchedulePeek();
      return;
    }
    try {
      // Plain fetch: a stored token that differs from this tab's must not end this tab's session.
      const res = await fetch(CONFIG.apiBase + 'chat-poll.php?' + new URLSearchParams({ chatId, sessionToken: token, peek: 1 }));
      const json = await res.json();
      if (gen !== state.peekGen || localStorage.getItem(CONFIG.storageKeyToken) !== token) {
        if (gen === state.peekGen) pcwSchedulePeek();
        return;
      }
      if (res.status === 401) {
        state.peekDeadToken = token;
        pcwSetUnread(0);
        pcwOnSessionRejected(chatId, token); // shows "Your session ended" if this chat is loaded
      } else if (json.success) {
        pcwSetUnread(json.unread);
        const active = json.status === 'active';
        activeDotEl.classList.add('show'); // a stored chat keeps its dot (see updateLauncherButtonState)
        activeDotEl.style.background = active ? '#10b981' : '';
        // As before this task: a lock that engages while the panel is closed covers the chat.
        if (json.locked && state.mode === 'live' && state.chatId === chatId) pcwShowLockedOverlay();
      }
    } catch (err) {
      dlog('unread check failed: ' + err.message, 'error');
    }
    if (gen === state.peekGen) pcwSchedulePeek();
  }

  // The sound plays only when the count rises after the first check.
  function pcwSetUnread(count) {
    count = Number(count) || 0;
    if (state.peekSeen && count > state.unreadCount) pcwPlayReceiveSound();
    state.peekSeen = true;
    state.unreadCount = count;
    showUnreadBadge(count);
  }
  // CHAT-ISSUES TASK-8A (Claude) END

  // CHAT-ISSUES TASK-8C (Claude), issue 24: apply an edit or deletion to the open chat.
  function pcwRowSignature(msg) {
    return JSON.stringify([msg.body, msg.media_path, msg.transcript || '', !!msg.edited_at]);
  }

  // WEBSITE-ISSUES TASK-16B START (Claude, worker 16), issue 1: message_edited and message_deleted
  // events from chat-poll.php. Only the changed bubble is touched; the composer is not.
  function pcwApplyMessageEvent(evt, preferredLang) {
    if (!messagesEl) return;
    const row = messagesEl.querySelector('.pcw-msg-row[data-msg-id="' + Number(evt.message_id) + '"]');
    // A deleted row stays deleted, even if an older edit event arrives after it.
    if (!row || row.querySelector('.pcw-msg-deleted-tombstone')) return;
    if (evt.event_type === 'message_deleted') {
      pcwKeepScroll(row, () => pcwMarkRowDeleted(row));
      return;
    }
    const msg = evt.message;
    if (!msg) return;
    msg.preferred_chat_language = preferredLang;
    if (row.querySelector('.pcw-edit-input')) {
      if (row._pcwRemoteEdit) row._pcwRemoteEdit(msg);
      return;
    }
    if (row.dataset.signature === pcwRowSignature(msg)) return; // already shown
    pcwKeepScroll(row, () => row.replaceWith(renderMessage(msg)));
  }

  // Keeps the reader's place when a bubble changes height: at the bottom stays at the bottom,
  // otherwise the first other row in view stays where it is.
  function pcwKeepScroll(row, change) {
    const box = messagesEl;
    const atBottom = isScrolledToBottom();
    const top = box.getBoundingClientRect().top;
    const anchor = Array.from(box.children).find(node => node !== row && node.getBoundingClientRect().top >= top);
    const before = anchor ? anchor.getBoundingClientRect().top : 0;
    box.style.overflowAnchor = 'none'; // the browser must not adjust a second time
    change();
    if (atBottom) box.scrollTop = box.scrollHeight;
    else if (anchor) box.scrollTop += anchor.getBoundingClientRect().top - before;
    void box.offsetHeight;
    box.style.overflowAnchor = '';
  }
  // WEBSITE-ISSUES TASK-16B END

  // Removes the content and every control of a deleted message.
  function pcwMarkRowDeleted(row) {
    // WEBSITE-ISSUES TASK-16B (Claude, worker 16): removing a focused editor fires blur; do not save.
    const editor = row.querySelector('.pcw-edit-input');
    if (editor) editor.dataset.cancelled = '1';
    const bubble = row.querySelector('.pcw-msg-bubble');
    if (bubble) bubble.outerHTML = '<div class="pcw-msg-bubble pcw-msg-deleted-tombstone">This message was deleted</div>';
    row.querySelectorAll('.pcw-msg-actions, .pcw-msg-meta-row, .pcw-msg-more, .pcw-tr').forEach(node => node.remove());
  }

  function handlePollResult(json) {
    let scrolledToBottom = isScrolledToBottom();

    const botInfo = json.botProfile || null;
    if (botInfo && json.messages) {
      json.messages.forEach(m => {
        if (m.from_type === 'bot') {
          m.admin_name = botInfo.name;
          m.admin_photo = botInfo.photoUrl;
        }
      });
    }

    const preferredLang = json.preferred_chat_language || 'en';
    if (json.messages) {
      json.messages.forEach(m => {
        m.preferred_chat_language = preferredLang;
      });
    }

    // WEBSITE-ISSUES TASK-16B (Claude, worker 16): edit and delete events change existing bubbles, so
    // they are applied after new messages are drawn and take no place in the timeline.
    const isMessageEvent = e => e.event_type === 'message_edited' || e.event_type === 'message_deleted';
    const messageEvents = (json.events || []).filter(isMessageEvent);
    const events = (json.events || []).filter(e => !isMessageEvent(e)).map(e => ({ ...e, _kind: 'event', _time: new Date((e.created_at || '').replace(' ', 'T')).getTime() || 0 }));
    const messages = (json.messages || []).map(m => ({ ...m, _kind: 'message', _time: new Date((m.created_at || '').replace(' ', 'T')).getTime() || 0 }));
    const merged = [...events, ...messages].sort((a, b) => {
      if (a._time !== b._time) return a._time - b._time;
      return 0;
    });

    // WEBSITE-ISSUES TASK-20 (Claude, worker 20): read before the loop sets it.
    const isHistoryReplay = !state.pollHasRunOnce;
    let closedInThisReply = false;

    merged.forEach(item => {
      if (item._kind === 'event') {
        const evt = item;
        state.lastEventId = Math.max(state.lastEventId, evt.id);
        // CHAT-ISSUES TASK-10B (Claude), issue 62
        if (state.mode === 'live' && (evt.event_type === 'admin_joined' || evt.event_type === 'admin_left_done')) {
          state.adminName = evt.event_type === 'admin_joined' ? evt.admin_name : null;
          pcwSetLiveHeader();
        }
        if (!messagesEl) return;
        const existingBanner = messagesEl.querySelector('.pcw-joined-banner');
        if (evt.event_type === 'admin_joined') {
          const newBanner = renderJoinedBanner(evt.admin_name, evt.admin_photo, evt.admin_position, evt.admin_blue_check);
          if (existingBanner) {
            existingBanner.replaceWith(newBanner);
          } else {
            messagesEl.appendChild(newBanner);
          }
          activeDotEl.classList.add('show');
          activeDotEl.style.background = '#10b981';
        } else if (evt.event_type === 'admin_left_done') {
          if (existingBanner) existingBanner.remove();
          activeDotEl.classList.remove('show');
        } else if (evt.event_type === 'ticket_closed') {
          // WEBSITE-ISSUES TASK-20 (Claude, worker 20), issue 6: the newest prompt goes at the
          // bottom and replaces any older one.
          messagesEl.querySelectorAll('.pcw-ticket-closed').forEach(node => node.remove());
          messagesEl.appendChild(buildTicketClosedCard(evt));
          closedInThisReply = true;
          activeDotEl.classList.remove('show');
        }
      } else {
        const msg = item;
        const isGenuinelyNew = msg.id > state.lastMessageId;
        state.lastMessageId = Math.max(state.lastMessageId, msg.id);

        const isDelayedBotReveal = !!(messagesEl && state.panelOpen) &&
          msg.from_type === 'bot' && isGenuinelyNew && state.pollHasRunOnce;

        // CHAT-ISSUES TASK-8B (Claude): the server has this message, so its failed bubble goes.
        if (msg.from_type === 'user' && msg.group_id) pcwRemoveFromOutbox(msg.group_id);

        if (messagesEl && state.panelOpen) {
          const shown = messagesEl.querySelector('.pcw-msg-row[data-msg-id="' + Number(msg.id) + '"]');
          if (shown) {
            shown.replaceWith(renderMessage(msg)); // never draw one message twice
          } else if (isDelayedBotReveal) {
            appendBotMessageWithDelay(msg);
          } else {
            messagesEl.appendChild(renderMessage(msg));
          }
        }

        if (isGenuinelyNew && (msg.from_type === 'admin' || msg.from_type === 'bot') && state.pollHasRunOnce && !isDelayedBotReveal) {
          pcwPlayReceiveSound();
        }
      }
    });
    state.pollHasRunOnce = true;
    pcwQueueTranslations(); // WEBSITE-ISSUES TASK-27B (Claude, worker 27): picks up anything still waiting

    // WEBSITE-ISSUES TASK-16B (Claude, worker 16), issue 1
    messageEvents.forEach(evt => {
      state.lastEventId = Math.max(state.lastEventId, evt.id);
      pcwApplyMessageEvent(evt, preferredLang);
    });
    // WEBSITE-ISSUES TASK-20 (Claude, worker 20)
    pcwSettleTicketClosedPrompt(json.status, isHistoryReplay, closedInThisReply);
    // CHAT-ISSUES TASK-8B (Claude): unsent messages stay below the conversation.
    if (messagesEl && merged.length) messagesEl.querySelectorAll('.pcw-outbox-row').forEach(row => messagesEl.appendChild(row));

    if (json.messages && json.messages.length) {
      localStorage.setItem(CONFIG.storageKeyLastMsg, String(state.lastMessageId));
    }

    state.status = json.status;
    if (state.status === 'active') {
      activeDotEl.classList.add('show');
      activeDotEl.style.background = '#10b981';
    } else {
      activeDotEl.classList.remove('show');
    }

    let typingEl = messagesEl ? messagesEl.querySelector('.pcw-typing-dots:not(.pcw-bot-processing)') : null;
    const wantsRecordingUI = !!json.adminRecording;
    const wantsTypingUI = !!json.adminTyping || wantsRecordingUI;
    if (wantsTypingUI) {
      const isRecordingUI = typingEl ? typingEl.classList.contains('pcw-typing-dots--recording') : null;
      if (!typingEl || isRecordingUI !== wantsRecordingUI) {
        const replacement = wantsRecordingUI
          ? el('div', { class: 'pcw-typing-dots pcw-typing-dots--recording' }, [
              pcwIcon('microphone'),
              el('span', {}, 'Recording a voice message...'),
            ])
          : el('div', { class: 'pcw-typing-dots' }, [el('span'), el('span'), el('span')]);
        if (typingEl) typingEl.replaceWith(replacement);
        else if (messagesEl) messagesEl.appendChild(replacement);
        typingEl = replacement;
      }
    } else if (typingEl) {
      typingEl.remove();
    }

    if (scrolledToBottom && messagesEl) {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }

  // CHAT-ISSUES TASK-10B (Claude), issue 57: a new chat goes through the normal sign-in (form,
  // emailed code); newChat tells the server not to resume the latest chat for this email.
  // The stored session is kept, so leaving the form returns to the closed chat.
  function pcwStartNewChat() {
    const known = {
      fullName: state.fullName || localStorage.getItem('pc_chat_name') || '',
      email: state.email || localStorage.getItem('pc_chat_email') || '',
      preferredLanguage: state.preferredLanguage || undefined,
      newChat: true,
    };
    pcwNotifyPanelClosed(); // starts the lock delay of the chat being left
    pcwReleaseMicrophone(true);
    stopPolling();
    if (state.draftTimer) { clearTimeout(state.draftTimer); state.draftTimer = null; }
    pcwDropUnsent();
    Object.assign(state, {
      sessionToken: null, chatId: null, status: null, adminName: null,
      draftKey: null, sending: false,
    });
    pcwResetCursors(); // TASK-8A's helper
    Object.assign(state.composer, { text: '', imageTokens: [], audioToken: null, videoTokens: [], uploadingCount: 0 });
    state.activeUploadCount = 0;
    activeDotEl.classList.remove('show');
    pcwClearChatView();
    state.newChatPending = true;
    renderPreChatGate(known);
  }

  // WEBSITE-ISSUES TASK-20 START (Claude, worker 20), issue 6.
  // Once the chat is open again (a sent message, or a return from the start screen, TASK-19A) the
  // prompt is out of date, including one replayed from history. A closure that arrives in a later
  // reply is kept even if that reply's status was read just before the closing was saved. While the
  // chat stays closed the prompt stays last: a message saved in the same second as the closing
  // sorts after it, because times are stored to the second.
  function pcwSettleTicketClosedPrompt(status, isHistoryReplay, closedInThisReply) {
    const card = messagesEl ? messagesEl.querySelector('.pcw-ticket-closed') : null;
    if (!card) return;
    if (status !== 'done') {
      if (isHistoryReplay || !closedInThisReply) card.remove();
      return;
    }
    for (let node = card.nextElementSibling; node; node = node.nextElementSibling) {
      if (node.matches('.pcw-msg-row:not(.pcw-outbox-row), .pcw-bot-processing')) {
        messagesEl.appendChild(card);
        return;
      }
    }
  }

  // The latest closure this browser has already dismissed or reviewed.
  function pcwReviewHandledKey(chatId) {
    return 'pc_review_handled_' + chatId;
  }

  function pcwMarkReviewHandled(closureId) {
    if (!state.chatId) return;
    const key = pcwReviewHandledKey(state.chatId);
    const last = Number(localStorage.getItem(key)) || 0;
    localStorage.setItem(key, String(Math.max(last, Number(closureId) || 0)));
    localStorage.removeItem('pc_ticket_closed_' + state.chatId);
  }
  // WEBSITE-ISSUES TASK-20 END

  function dismissStaleTicketClosedPrompt() {
    if (messagesEl) {
      const stale = messagesEl.querySelector('.pcw-ticket-closed');
      if (stale) stale.remove();
    }
    if (state.chatId) localStorage.removeItem('pc_ticket_closed_' + state.chatId);
  }

  function buildTicketClosedCard(evt) {
    // WEBSITE-ISSUES TASK-20 (Claude, worker 20): no second prompt for a closure already handled.
    const handled = !!state.chatId
      && Number(evt.id) <= (Number(localStorage.getItem(pcwReviewHandledKey(state.chatId))) || 0);
    if (state.chatId && !handled) {
      localStorage.setItem('pc_ticket_closed_' + state.chatId, '1');
    }

    const wrap = el('div', { class: 'pcw-ticket-closed' });

    const closedNotice = el('div', { class: 'pcw-ticket-closed-notice' }, [
      pcwIcon('circle-check', '', 'color:#10b981;margin-inline-end:7px;'),
      el('strong', {}, 'Ticket Closed'),
      el('span', { style: 'color:#6b5f52;font-size:12px;margin-inline-start:6px;' },
        'This conversation has been marked resolved. Send a message to reopen it, or start a new one.'),
    ]);
    wrap.appendChild(closedNotice);
    // CHAT-ISSUES TASK-10B (Claude), issue 57
    const newChatBtn = el('button', { type: 'button', class: 'pcw-primary-btn pcw-new-chat-btn' }, 'Start new chat');
    newChatBtn.addEventListener('click', pcwStartNewChat);
    wrap.appendChild(newChatBtn);
    if (handled) return wrap; // WEBSITE-ISSUES TASK-20 (Claude, worker 20)

    const adminName = evt.admin_name || 'our team';
    const ratingPrompt = el('div', { class: 'pcw-rating-prompt' });
    ratingPrompt.appendChild(el('div', { class: 'pcw-rating-prompt-title' },
      `How was your experience with ${adminName}?`));

    const btnRow = el('div', { class: 'pcw-rating-btn-row' });
    const dismissBtn = el('button', { type: 'button', class: 'pcw-rating-dismiss-btn' }, 'Dismiss');
    const rateBtn = el('button', { type: 'button', class: 'pcw-primary-btn', style: 'width:auto;padding:8px 18px;font-size:13px;' }, 'Rate');

    dismissBtn.addEventListener('click', () => {
      ratingPrompt.remove();
      pcwMarkReviewHandled(evt.id); // WEBSITE-ISSUES TASK-20 (Claude, worker 20)
    });
    rateBtn.addEventListener('click', () => { ratingPrompt.remove(); wrap.appendChild(buildRatingForm(evt)); });

    btnRow.appendChild(dismissBtn);
    btnRow.appendChild(rateBtn);
    ratingPrompt.appendChild(btnRow);
    wrap.appendChild(ratingPrompt);
    return wrap;
  }

  function buildRatingForm(evt) {
    const form = el('div', { class: 'pcw-rating-form' });

    const closeBtn = el('button', { type: 'button', class: 'pcw-rating-form-close', title: 'Close' },
      pcwIcon('times'));
    closeBtn.addEventListener('click', () => form.remove());
    form.appendChild(closeBtn);
    form.appendChild(el('div', { class: 'pcw-rating-form-title' }, 'Share your experience'));

    const faces = [
      { score: 1, icon: 'face-tired',    label: 'Bad' },
      { score: 2, icon: 'face-frown',     label: 'Poor' },
      { score: 3, icon: 'face-meh',       label: 'Okay' },
      { score: 4, icon: 'face-smile',     label: 'Good' },
      { score: 5, icon: 'face-grin', label: 'Perfect' },
    ];

    let selectedRating = 0;
    const faceRow = el('div', { class: 'pcw-rating-faces' });
    const faceBtns = faces.map(f => {
      const btn = el('button', { type: 'button', class: 'pcw-rating-face', 'data-score': f.score });
      btn.appendChild(pcwIcon(f.icon, 'pcw-face-icon'));
      btn.appendChild(el('span', { class: 'pcw-face-label' }, f.label));
      btn.addEventListener('click', () => {
        selectedRating = f.score;
        faceBtns.forEach(b => b.classList.toggle('selected', b === btn));
      });
      faceRow.appendChild(btn);
      return btn;
    });
    form.appendChild(faceRow);

    const textarea = el('textarea', { class: 'pcw-rating-textarea', maxlength: '500', placeholder: 'Share your experience...' });
    form.appendChild(textarea);

    const errMsg = el('div', { style: 'color:#b91c1c;font-size:12px;margin-top:6px;display:none;' });
    const submitBtn = el('button', { type: 'button', class: 'pcw-primary-btn', style: 'margin-top:10px;' }, 'Submit Review');

    submitBtn.addEventListener('click', async () => {
      if (!selectedRating) {
        errMsg.textContent = 'Please select a rating.';
        errMsg.style.display = 'block';
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting...';
      try {
        const res = await pcwFetch(CONFIG.apiBase + 'chat-rate.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'submit',
            chatId: state.chatId,
            email: state.email,
            rating: selectedRating,
            comment: textarea.value.trim(),
            sessionToken: state.sessionToken,
            closureId: evt.id, // WEBSITE-ISSUES TASK-20 (Claude, worker 20): which closing this rates
          }),
        });
        const json = await res.json();
        if (json.success) {
          form.innerHTML = `<div style="text-align:center;padding:16px;color:#047857;">${pcwIconHtml('circle-check', '', 'font-size:28px;display:block;margin-bottom:8px;')}<strong>Thank you for your feedback!</strong></div>`;
          setTimeout(() => form.remove(), 3000);
          pcwMarkReviewHandled(evt.id); // WEBSITE-ISSUES TASK-20 (Claude, worker 20)
        } else if (json.code === 'ALREADY_RATED' || json.code === 'STALE_CLOSURE') {
          // CHAT-ISSUES TASK-9B (Claude), issue 55: no retry button for a second rating.
          form.innerHTML = '';
          form.appendChild(closeBtn);
          form.appendChild(el('div', { class: 'pcw-rating-form-title', style: 'margin:0;padding-inline-end:28px;' }, json.error));
          pcwMarkReviewHandled(evt.id); // WEBSITE-ISSUES TASK-20 (Claude, worker 20)
        } else {
          errMsg.textContent = json.error || 'Submission failed.';
          errMsg.style.display = 'block';
          submitBtn.disabled = false;
          submitBtn.textContent = 'Submit Review';
        }
      } catch (e) {
        errMsg.textContent = 'Network error. Please try again.';
        errMsg.style.display = 'block';
        submitBtn.disabled = false;
        submitBtn.textContent = 'Submit Review';
      }
    });

    form.appendChild(submitBtn);
    form.appendChild(errMsg);
    return form;
  }

  function isScrolledToBottom() {
    if (!messagesEl) return true;
    return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 60;
  }

  function buildComposer() {
    const composer = el('div', { class: 'pcw-composer' });

    attachRowEl = el('div', { class: 'pcw-attach-row' });
    voicePreviewEl = el('div', { class: 'pcw-voice-preview' });
    recordingBarEl = el('div', { class: 'pcw-recording-bar' }, [
      el('span', { class: 'pcw-recording-dot' }),
      (recordingTimeEl = el('span', { class: 'pcw-recording-time' }, '0:00 / 10:00')),
      el('span', {}, 'Recording...'),
    ]);

    composerInputEl = el('textarea', { class: 'pcw-composer-input', rows: '1', placeholder: 'Type a message...' });
    composerInputEl.addEventListener('input', onComposerInput);
    composerInputEl.value = pcwUnsentText() || ''; // CHAT-ISSUES TASK-6B (Claude)

    const imageBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Attach images (max 10)' }, pcwIcon('image'));
    const imageInput = el('input', { type: 'file', accept: 'image/jpeg,image/png', multiple: 'multiple', style: 'display:none' });
    imageInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      const remaining = 10 - state.composer.imageTokens.length;
      files.slice(0, remaining).forEach(f => handleAttach('image', f));
      if (files.length > remaining) pcwShowNote(`You can attach up to 10 images. ${files.length - remaining} file(s) were skipped.`); // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
      imageInput.value = '';
    });
    imageBtn.addEventListener('click', () => imageInput.click());

    const videoBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Attach videos (max 5)' }, pcwIcon('video'));
    const videoInput = el('input', { type: 'file', accept: 'video/*', multiple: 'multiple', style: 'display:none' });
    videoInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      const remaining = 5 - state.composer.videoTokens.length;
      files.slice(0, remaining).forEach(f => handleAttach('video', f));
      if (files.length > remaining) pcwShowNote(`You can attach up to 5 videos. ${files.length - remaining} file(s) were skipped.`); // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
      videoInput.value = '';
    });
    videoBtn.addEventListener('click', () => videoInput.click());

    micBtnEl = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Record voice message' }, pcwIcon('microphone'));
    micBtnEl.addEventListener('click', toggleRecording);

    sendBtnEl = el('button', { type: 'button', class: 'pcw-send-btn', title: 'Send' }, pcwIcon('send'));
    sendBtnEl.addEventListener('click', sendComposedMessage);

    const row = el('div', { class: 'pcw-composer-row' }, [
      el('div', { class: 'pcw-composer-tools' }, [imageBtn, videoBtn, micBtnEl]),
      composerInputEl,
      sendBtnEl,
    ]);

    composer.appendChild(attachRowEl);
    composer.appendChild(voicePreviewEl);
    composer.appendChild(recordingBarEl);
    composer.appendChild(el('div', { class: 'pcw-composer-note', role: 'alert' })); // CHAT-ISSUES TASK-8B (Claude)
    composer.appendChild(row);
    composer.appendChild(imageInput);
    composer.appendChild(videoInput);

    requestAnimationFrame(pcwGrowComposer); // CHAT-ISSUES TASK-10B (Claude): restored text
    if (recordedBlob) showVoicePreview(); // CHAT-ISSUES TASK-3 (Claude): recording stopped by Close
    updateSendButtonState();
    return composer;
  }

  function updateSendButtonState() {
    const busy = state.composer.uploadingCount > 0 || state.sending; // CHAT-ISSUES TASK-8B (Claude)
    sendBtnEl.disabled = busy;
    if (sendBtnEl) sendBtnEl.style.opacity = busy ? '0.5' : '1';
  }

  async function handleAttach(kind, file) {
    const chip = el('div', { class: 'pcw-attach-chip uploading' }, [
      pcwIcon(kind === 'image' ? 'image' : 'video'),
      el('span', {}, file.name.length > 18 ? file.name.slice(0, 15) + '...' : file.name),
      el('span', { class: 'pcw-chip-status' }, 'Uploading...'),
    ]);

    if (kind === 'image') {
      const thumb = document.createElement('img');
      thumb.className = 'pcw-attach-thumb';
      const objUrl = URL.createObjectURL(file);
      thumb.src = objUrl;
      thumb.onload = () => URL.revokeObjectURL(objUrl);
      chip.insertBefore(thumb, chip.firstChild);
    }

    const removeBtn = el('button', { type: 'button' }, pcwIcon('times'));
    chip.appendChild(removeBtn);
    attachRowEl.appendChild(chip);

    state.composer.uploadingCount++;
    state.activeUploadCount++;
    updateSendButtonState();
    dlog(`attaching ${kind}: ${file.name}`);

    let tokenSlot = null;
    const uploadChatId = state.chatId; // CHAT-ISSUES TASK-3 (Claude)

    removeBtn.addEventListener('click', () => {
      chip.remove();
      if (tokenSlot !== null) {
        const arr = kind === 'image' ? state.composer.imageTokens : state.composer.videoTokens;
        const idx = arr.indexOf(tokenSlot);
        if (idx > -1) arr.splice(idx, 1);
      }
      if (chip.classList.contains('uploading')) {
        state.composer.uploadingCount = Math.max(0, state.composer.uploadingCount - 1);
        state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
        updateSendButtonState();
      }
    });

    try {
      if (kind === 'video') {
        const token = await uploadVideoChunked(file, (pct) => {
          chip.querySelector('.pcw-chip-status').textContent = Math.round(pct) + '%';
        });
        state.composer.uploadingCount = Math.max(0, state.composer.uploadingCount - 1);
        state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
        if (state.chatId !== uploadChatId) return; // CHAT-ISSUES TASK-3 (Claude)
        if (token) {
          tokenSlot = token;
          chip.dataset.token = token; // CHAT-ISSUES TASK-8B (Claude)
          state.composer.videoTokens.push(token);
          chip.classList.remove('uploading'); chip.classList.add('ready');
          chip.querySelector('.pcw-chip-status').textContent = 'Ready';
        } else {
          chip.classList.remove('uploading'); chip.classList.add('failed');
          chip.querySelector('.pcw-chip-status').textContent = 'Upload failed';
        }
        updateSendButtonState();
      } else {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('kind', kind);
        if (state.chatId) fd.append('chatId', state.chatId);
        if (state.sessionToken) fd.append('sessionToken', state.sessionToken);
        const res = await pcwFetch(CONFIG.apiBase + 'chat-upload-temp.php', { method: 'POST', body: fd });
        const json = await res.json();
        state.composer.uploadingCount = Math.max(0, state.composer.uploadingCount - 1);
        state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
        if (state.chatId !== uploadChatId) return; // CHAT-ISSUES TASK-3 (Claude)
        if (json.success) {
          tokenSlot = json.token;
          chip.dataset.token = json.token; // CHAT-ISSUES TASK-8B (Claude)
          if (kind === 'image') state.composer.imageTokens.push(json.token);
          else state.composer.audioToken = json.token;
          chip.classList.remove('uploading'); chip.classList.add('ready');
          chip.querySelector('.pcw-chip-status').textContent = 'Ready';
        } else {
          chip.classList.remove('uploading'); chip.classList.add('failed');
          chip.querySelector('.pcw-chip-status').textContent = json.error || 'Failed';
          dlog(`${kind} attach failed: ` + json.error, 'error');
        }
        updateSendButtonState();
      }
    } catch (err) {
      state.composer.uploadingCount = Math.max(0, state.composer.uploadingCount - 1);
      state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
      chip.classList.remove('uploading'); chip.classList.add('failed');
      chip.querySelector('.pcw-chip-status').textContent = 'Failed';
      updateSendButtonState();
      dlog(`${kind} attach error: ` + err.message, 'error');
    }
  }

  async function uploadVideoChunked(file, onProgress) {
    const CHUNK_SIZE = 512 * 1024;
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    const uploadId = 'chat_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    const sessionId = uploadId;

    dlog(`Video chunked upload: ${file.name} (${(file.size/1024/1024).toFixed(1)}MB) ${totalChunks} chunks`);

    for (let i = 0; i < totalChunks; i++) {
      const start = i * CHUNK_SIZE;
      const end = Math.min(start + CHUNK_SIZE, file.size);
      const chunk = file.slice(start, end);

      const fd = new FormData();
      fd.append('action', 'upload');
      fd.append('uploadId', uploadId);
      fd.append('sessionId', sessionId);
      fd.append('chunkIndex', i);
      fd.append('totalChunks', totalChunks);
      fd.append('fileName', file.name);
      fd.append('fileSize', file.size);
      fd.append('chunk', chunk, 'chunk_' + i);
      if (state.chatId) fd.append('chatId', state.chatId);
      if (state.sessionToken) fd.append('sessionToken', state.sessionToken);

      try {
        const res = await pcwFetch(CONFIG.apiBase + 'chat-upload-video-chunk.php', { method: 'POST', body: fd });
        const json = await res.json();
        if (!json.success) {
          dlog('Chunk ' + i + ' failed: ' + json.error, 'error');
          return null;
        }
        if (onProgress) onProgress(((i + 1) / totalChunks) * 90);
      } catch (err) {
        dlog('Chunk ' + i + ' network error: ' + err.message, 'error');
        return null;
      }
    }

    try {
      const fd = new FormData();
      fd.append('action', 'finalize');
      fd.append('uploadId', uploadId);
      fd.append('sessionId', sessionId);
      fd.append('totalChunks', totalChunks);
      fd.append('fileName', file.name);
      if (state.chatId) fd.append('chatId', state.chatId);
      if (state.sessionToken) fd.append('sessionToken', state.sessionToken);
      const res = await pcwFetch(CONFIG.apiBase + 'chat-upload-video-chunk.php', { method: 'POST', body: fd });
      const json = await res.json();
      if (json.success) {
        if (onProgress) onProgress(100);
        dlog('Video chunked upload complete, token=' + json.token);
        return json.token;
      } else {
        dlog('Video finalize failed: ' + json.error, 'error');
        return null;
      }
    } catch (err) {
      dlog('Video finalize network error: ' + err.message, 'error');
      return null;
    }
  }

  // CHAT-ISSUES TASK-3 (Claude), issue 46: micRequest changes on every release, so a stream
  // granted after the panel was closed is stopped at once.
  let micRequest = 0, micPending = false;
  function pcwReleaseMicrophone(discard) {
    micRequest++;
    micPending = false;
    if (discard && mediaRecorder) {
      mediaRecorder.onstop = null;
      mediaRecorder.ondataavailable = null;
    }
    stopRecording();
    if (discard) {
      mediaRecorder = null;
      recordedChunks = [];
      recordedBlob = null;
      if (voicePreviewEl) {
        voicePreviewEl.classList.remove('active');
        voicePreviewEl.innerHTML = '';
      }
    }
  }

  async function toggleRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      stopRecording();
      return;
    }
    if (micPending) return; // a second tap must not open a second stream
    micPending = true;
    const request = ++micRequest;
    pcwShowNote(''); // WEBSITE-ISSUES TASK-21 (Claude, worker 21): an earlier microphone message is stale
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (request !== micRequest) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      micPending = false;
      recordedChunks = [];
      const preferredMime = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'video/webm',
      ].find(m => {
        try { return MediaRecorder.isTypeSupported(m); } catch(e) { return false; }
      }) || '';
      recordedMime = preferredMime;
      mediaRecorder = new MediaRecorder(stream, preferredMime ? { mimeType: preferredMime } : {});
      mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) recordedChunks.push(e.data); };
      mediaRecorder.onstop = onRecordingStopped;
      mediaRecorder.start();
      recordingStartTime = Date.now();
      micBtnEl.classList.add('recording');
      recordingBarEl.classList.add('active');
      pcwPlayRecordStartSound();
      dlog('voice recording started');
      startRecordingPing();

      recordingTimer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
        const mins = Math.floor(elapsed / 60), secs = elapsed % 60;
        recordingTimeEl.textContent = `${mins}:${String(secs).padStart(2, '0')} / 10:00`;
        if (elapsed >= 600) {
          stopRecording();
        }
      }, 500);
    } catch (err) {
      if (request !== micRequest) return;
      micPending = false;
      dlog('microphone access failed: ' + err.message, 'error');
      pcwShowNote("Couldn't access your microphone. Please check your browser permissions."); // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
    }
  }

  function stopRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      mediaRecorder.stream.getTracks().forEach(t => t.stop());
      pcwPlayRecordStopSound();
    }
    clearInterval(recordingTimer);
    stopRecordingPing();
    if (micBtnEl) micBtnEl.classList.remove('recording');
    if (recordingBarEl) recordingBarEl.classList.remove('active');
  }

  function onRecordingStopped() {
    recordedBlob = new Blob(recordedChunks, { type: recordedMime || 'audio/webm' });
    dlog('voice recording stopped, size=' + recordedBlob.size);
    showVoicePreview();
  }

  // CHAT-ISSUES TASK-3 (Claude): also used when the chat view is rebuilt on reopen.
  function showVoicePreview() {
    voicePreviewEl.innerHTML = '';
    voicePreviewEl.classList.add('active');
    const url = URL.createObjectURL(recordedBlob);

    const audioEl = document.createElement('audio');
    audioEl.src = url;
    audioEl.controls = true;
    audioEl.style.cssText = 'flex:1;min-width:0;height:44px;';

    const reRecordBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Re-record' }, pcwIcon('rotate-left'));
    reRecordBtn.addEventListener('click', () => {
      URL.revokeObjectURL(url);
      voicePreviewEl.classList.remove('active');
      voicePreviewEl.innerHTML = '';
      recordedBlob = null;
      toggleRecording();
    });
    const discardBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Discard' }, pcwIcon('trash'));
    discardBtn.addEventListener('click', () => {
      URL.revokeObjectURL(url);
      voicePreviewEl.classList.remove('active');
      voicePreviewEl.innerHTML = '';
      recordedBlob = null;
    });

    voicePreviewEl.appendChild(audioEl);
    voicePreviewEl.appendChild(reRecordBtn);
    voicePreviewEl.appendChild(discardBtn);
  }

  // CHAT-ISSUES TASK-8B (Claude) START, issues 42, 47.
  // A message that fails to send is moved out of the composer into its "Not sent" bubble. That is
  // its only copy; Retry reuses its idempotency key, so the server saves it at most once.
  async function sendComposedMessage() {
    const c = state.composer;
    if (state.sending) return;
    const text = composerInputEl.value.trim();
    const sentBlob = recordedBlob;
    if (!text && !c.imageTokens.length && !c.audioToken && !c.videoTokens.length && !sentBlob) return;
    if (c.uploadingCount > 0) return;
    // Too long: nothing is sent and the text stays where it is.
    if (Array.from(text).length > CONFIG.maxMessageChars) {
      pcwShowNote(pcwTooLongText(text));
      return;
    }
    pcwShowNote('');
    if (state.status === 'done') dismissStaleTicketClosedPrompt();

    const chatId = state.chatId;
    state.sending = true;
    updateSendButtonState();
    try {
      let audioToken = c.audioToken;
      if (sentBlob && !audioToken) {
        try {
          const fd = new FormData();
          const voiceExt = recordedMime.includes('mp4') ? 'mp4' : recordedMime.includes('ogg') ? 'ogg' : 'webm';
          fd.append('file', sentBlob, 'voice-message.' + voiceExt);
          fd.append('kind', 'audio');
          if (state.chatId) fd.append('chatId', state.chatId);
          if (state.sessionToken) fd.append('sessionToken', state.sessionToken);
          const res = await pcwFetch(CONFIG.apiBase + 'chat-upload-temp.php', { method: 'POST', body: fd });
          if (res.status === 401) return; // CHAT-ISSUES TASK-3 (Claude)
          const json = await res.json();
          if (!json.success) {
            pcwShowNote('Voice message upload failed: ' + (json.error || 'unknown error')); // WEBSITE-ISSUES TASK-21 (Claude, worker 21)
            return;
          }
          audioToken = json.token;
        } catch (err) {
          pcwShowNote('Voice message upload failed. Please try again.');
          return;
        }
      }

      const payload = {
        chatId,
        text,
        imageTokens: [...c.imageTokens],
        audioToken: audioToken || '',
        videoTokens: [...c.videoTokens],
        idempotencyKey: uuid(),
      };
      const error = await pcwPostMessage(payload);
      if (error !== null) pcwOutbox.push({ payload, error });
      pcwClearSent(payload, sentBlob, error === null);
      pcwSaveOutbox();
      pcwRenderOutbox();
    } finally {
      state.sending = false;
      if (sendBtnEl) updateSendButtonState();
    }
  }

  // Returns null when the server has the message, otherwise the reason it was not sent.
  async function pcwPostMessage(payload) {
    dlog('sending composed message');
    try {
      const json = await apiPost('chat-send.php', payload);
      if (!json.success) return json.error || 'unknown error';
      pcwPlaySendSound();
      pollOnce();
      return null;
    } catch (err) {
      dlog('send failed: ' + err.message, 'error');
      return 'Network error';
    }
  }

  // Takes what was just sent (or moved to a failed bubble) out of the composer. Anything typed or
  // attached while the request was running stays.
  function pcwClearSent(payload, sentBlob, delivered) {
    // Signed out meanwhile: the composer is gone, and the kept copy must not come back twice.
    if (state.chatId !== payload.chatId) {
      if (pcwUnsentChat() === payload.chatId) pcwDropUnsent();
      return;
    }
    if (composerInputEl) {
      const now = composerInputEl.value.trim();
      if (payload.text && now.startsWith(payload.text)) composerInputEl.value = now.slice(payload.text.length).trim();
      pcwGrowComposer(); // CHAT-ISSUES TASK-10B (Claude)
      pcwKeepUnsent(); // an empty value also stops an older server draft from refilling the box
      if (state.draftTimer) { clearTimeout(state.draftTimer); state.draftTimer = null; }
      if (!composerInputEl.value && delivered) clearDraft();
      else saveDraft();
    }
    const sent = new Set(payload.imageTokens.concat(payload.videoTokens, payload.audioToken || []));
    state.composer.imageTokens = state.composer.imageTokens.filter(t => !sent.has(t));
    state.composer.videoTokens = state.composer.videoTokens.filter(t => !sent.has(t));
    if (sent.has(state.composer.audioToken)) state.composer.audioToken = null;
    if (attachRowEl) {
      attachRowEl.querySelectorAll('.pcw-attach-chip').forEach(chip => {
        if (sent.has(chip.dataset.token) || chip.classList.contains('failed')) chip.remove();
      });
    }
    if (sentBlob && recordedBlob === sentBlob) {
      recordedBlob = null;
      if (voicePreviewEl) {
        voicePreviewEl.classList.remove('active');
        voicePreviewEl.innerHTML = '';
      }
    }
  }

  function pcwTooLongText(text) {
    const max = CONFIG.maxMessageChars.toLocaleString('en-US');
    return 'Messages are limited to ' + max + ' characters. This one is ' +
      Array.from(text).length.toLocaleString('en-US') + '. Please shorten it or send it in parts.';
  }

  function pcwShowNote(text) {
    const note = panelEl.querySelector('.pcw-composer-note');
    if (!note) return;
    note.textContent = text;
    note.classList.toggle('show', !!text);
  }

  // Failed messages are kept for this tab, so they survive closing the panel and reloading.
  const PCW_OUTBOX_KEY = 'pc_chat_outbox';
  let pcwOutbox = (function () {
    try {
      const kept = JSON.parse(sessionStorage.getItem(PCW_OUTBOX_KEY));
      return Array.isArray(kept) ? kept.filter(e => e && e.payload) : [];
    } catch (e) { return []; }
  })();

  function pcwSaveOutbox() {
    try {
      sessionStorage.setItem(PCW_OUTBOX_KEY, JSON.stringify(pcwOutbox.map(e => ({ payload: e.payload, error: e.error }))));
    } catch (e) { /* storage unavailable: kept in memory only */ }
  }

  function pcwRemoveFromOutbox(key) {
    const before = pcwOutbox.length;
    pcwOutbox = pcwOutbox.filter(e => e.payload.idempotencyKey !== key);
    if (pcwOutbox.length === before) return;
    pcwSaveOutbox();
    pcwRenderOutbox();
  }

  function pcwDropOutbox(chatIds) {
    pcwOutbox = pcwOutbox.filter(e => !chatIds.includes(e.payload.chatId));
    pcwSaveOutbox();
  }

  function pcwRenderOutbox() {
    if (!messagesEl) return;
    const atBottom = isScrolledToBottom();
    messagesEl.querySelectorAll('.pcw-outbox-row').forEach(row => row.remove());
    pcwOutbox.filter(e => e.payload.chatId === state.chatId).forEach(entry => messagesEl.appendChild(pcwFailedBubble(entry)));
    if (atBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function pcwFailedBubble(entry) {
    const payload = entry.payload;
    const row = el('div', { class: 'pcw-msg-row user pcw-outbox-row' });
    const bubble = el('div', { class: 'pcw-msg-bubble pcw-msg-failed' });
    bubble.appendChild(el('div', {}, payload.text || '(attachment)'));
    const failRow = el('div', { class: 'pcw-msg-fail-row', role: 'status' });
    failRow.appendChild(pcwIcon('warning')); // CHAT-ISSUES TASK-10E (Claude)
    failRow.appendChild(el('span', {}, entry.sending ? 'Sending...' : 'Not sent \u2014 ' + entry.error));
    const retryBtn = el('button', { type: 'button', class: 'pcw-retry-btn' }, [pcwIcon('rotate-right'), ' Retry']);
    const removeBtn = el('button', { type: 'button', class: 'pcw-retry-btn pcw-discard-btn' }, 'Remove');
    retryBtn.disabled = removeBtn.disabled = !!entry.sending;
    retryBtn.addEventListener('click', async () => {
      if (entry.sending) return;
      entry.sending = true;
      pcwRenderOutbox();
      const error = await pcwPostMessage(payload);
      entry.sending = false;
      if (error === null) {
        pcwRemoveFromOutbox(payload.idempotencyKey);
      } else {
        entry.error = error;
        pcwSaveOutbox();
        pcwRenderOutbox();
      }
    });
    removeBtn.addEventListener('click', () => pcwRemoveFromOutbox(payload.idempotencyKey));
    failRow.appendChild(retryBtn);
    failRow.appendChild(removeBtn);
    bubble.appendChild(failRow);
    row.appendChild(bubble);
    return row;
  }
  // CHAT-ISSUES TASK-8B (Claude) END

  // ============================================
  // DRAFTS (Tier 1 item 14 — 10s debounce, pre-thread temp key handoff)
  // ============================================
  // CHAT-ISSUES TASK-6B (Claude): unsent text is kept in this tab as it is typed,
  // so reopening the panel (which rebuilds the box) or reloading does not lose it.
  const PCW_UNSENT_KEY = 'pc_chat_unsent';
  function pcwKeepUnsent() {
    try { sessionStorage.setItem(PCW_UNSENT_KEY, JSON.stringify({ chatId: state.chatId, text: composerInputEl.value })); } catch (e) { /* ignore */ }
  }
  // null means nothing is kept for this chat; '' means the user emptied the box.
  function pcwUnsentText() {
    try {
      const kept = JSON.parse(sessionStorage.getItem(PCW_UNSENT_KEY));
      return kept && kept.chatId === state.chatId ? kept.text : null;
    } catch (e) { return null; }
  }
  function pcwUnsentChat() {
    try { return JSON.parse(sessionStorage.getItem(PCW_UNSENT_KEY)).chatId; } catch (e) { return null; }
  }
  function pcwDropUnsent() {
    try { sessionStorage.removeItem(PCW_UNSENT_KEY); } catch (e) { /* ignore */ }
  }

  // CHAT-ISSUES TASK-10B (Claude), issue 58: the box grows with its text, up to 5 lines.
  function pcwGrowComposer() {
    const box = composerInputEl;
    if (!box || !box.isConnected) return;
    box.style.height = 'auto';
    const css = getComputedStyle(box);
    const line = parseFloat(css.lineHeight) || 20;
    const padding = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
    const border = parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
    const max = line * 5 + padding + border;
    const wanted = box.scrollHeight + border;
    box.style.height = Math.min(wanted, max) + 'px';
    box.style.overflowY = wanted > max + 1 ? 'auto' : 'hidden';
  }

  function onComposerInput() {
    pcwGrowComposer();
    pcwKeepUnsent();
    // CHAT-ISSUES TASK-8B (Claude), issue 42: warn while typing, before Send is tapped.
    const value = composerInputEl.value.trim();
    pcwShowNote(Array.from(value).length > CONFIG.maxMessageChars ? pcwTooLongText(value) : '');
    if (state.draftTimer) clearTimeout(state.draftTimer);
    state.draftTimer = setTimeout(() => { state.draftTimer = null; saveDraft(); }, CONFIG.draftDebounceMs);
    // TASK-8 START (8b — outgoing typing ping)
    pingTyping(); // throttled "user is typing" ping, see pingTyping() below
    // TASK-8 END (8b — outgoing typing ping)
  }

  // TASK-8 START (8b — live typing + recording pings, user → admin side)
  // ============================================
  // TASK 8b: LIVE TYPING / RECORDING PINGS (user → admin side)
  //
  // chat-typing.php and the read side of this (chat-poll.php's
  // adminTyping / this file's own adminRecording handling above) already
  // existed and were already correct — the bug was that nothing on
  // either side of the widget was actually CALLING chat-typing.php to
  // create a ping in the first place. This is that missing call.
  //
  // Throttled to CONFIG.typingPingInterval (3s) so every keystroke
  // doesn't hit the network — chat-typing.php's 6-second server-side
  // expiry comfortably outlives that gap, so the indicator stays live
  // without flickering between pings.
  // ============================================
  let lastTypingPingAt = 0;
  function pingTyping() {
    if (!state.chatId || state.mode !== 'live') return;
    const now = Date.now();
    if (now - lastTypingPingAt < CONFIG.typingPingInterval) return;
    lastTypingPingAt = now;
    apiPost('chat-typing.php', { chatId: state.chatId, who: 'user' }).catch(() => {});
  }

  let recordingPingTimer = null;
  function pingRecording() {
    if (!state.chatId || state.mode !== 'live') return;
    apiPost('chat-typing.php', { chatId: state.chatId, who: 'user_recording' }).catch(() => {});
  }
  function startRecordingPing() {
    stopRecordingPing();
    pingRecording(); // immediate first ping, don't wait a full interval
    recordingPingTimer = setInterval(pingRecording, CONFIG.typingPingInterval);
  }
  function stopRecordingPing() {
    if (recordingPingTimer) { clearInterval(recordingPingTimer); recordingPingTimer = null; }
  }
  // TASK-8 END (8b — live typing + recording pings, user → admin side)

  function getDraftKey() {
    if (state.draftKey) return state.draftKey;
    let temp = localStorage.getItem(CONFIG.storageKeyDraftUuid);
    if (!temp) {
      temp = uuid();
      localStorage.setItem(CONFIG.storageKeyDraftUuid, temp);
    }
    return temp;
  }

  async function saveDraft() {
    const body = composerInputEl ? composerInputEl.value.trim() : '';
    const key = getDraftKey();
    try {
      await apiPost('chat-draft.php', { action: 'save', draftKey: key, body });
      dlog('draft saved');
    } catch (err) {
      dlog('draft save failed: ' + err.message, 'error');
    }
  }

  async function loadDraft() {
    const key = getDraftKey();
    try {
      const json = await apiGet('chat-draft.php', { action: 'get', draftKey: key });
      // CHAT-ISSUES TASK-6B (Claude): text kept in this tab is newer than the saved draft.
      if (json.success && json.draft && composerInputEl && !composerInputEl.value && pcwUnsentText() === null) {
        composerInputEl.value = json.draft;
        pcwGrowComposer(); // CHAT-ISSUES TASK-10B (Claude)
      }
    } catch (err) {
      dlog('draft load failed: ' + err.message, 'error');
    }
  }

  async function clearDraft() {
    const key = getDraftKey();
    try {
      await apiPost('chat-draft.php', { action: 'clear', draftKey: key });
      localStorage.removeItem(CONFIG.storageKeyDraftUuid);
    } catch (err) { /* non-critical, ignore */ }
  }

  // ============================================
  // WIDGET POSITIONING (drag launcher to a zone; synced with the settings widget)
  // ============================================
  const WIDGET_POS_KEY = 'pc_widget_positions';
  function readChatPosition() {
    try {
      const raw = localStorage.getItem(WIDGET_POS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed.chat || 'bottom-right';
    } catch (e) { return 'bottom-right'; }
  }
  function applyChatPosition() {
    const parts = (PET_DETAIL ? 'bottom-right' : readChatPosition()).split('-');
    document.body.setAttribute('data-pcw-vzone', parts[0]);
    document.body.setAttribute('data-pcw-hside', parts[1]);
  }
  function writeChatPosition(next) {
    try {
      const raw = localStorage.getItem(WIDGET_POS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      const current = parsed.chat || 'bottom-right';
      if (next === current) return;
      const updated = { a11y: parsed.a11y || 'bottom-left', chat: next };
      // Same swap rule as the settings widget's moveWidgetTo(): if the
      // settings widget already occupies the target zone, it takes this
      // widget's old spot rather than the two ever sharing one zone.
      if (updated.a11y === next) updated.a11y = current;
      localStorage.setItem(WIDGET_POS_KEY, JSON.stringify(updated));
      applyChatPosition();
      window.dispatchEvent(new CustomEvent('pc:widget-positions-change', { detail: updated }));
    } catch (e) { /* ignore */ }
  }
  // TASK (Dark Mode / Color Filter Audit): this widget now drags exactly
  // like the settings widget, per explicit instruction that the drag fix
  // applies to both. `touch-action: none` on the launcher button (added
  // to its CSS above) and handling `pointercancel` here are the two
  // pieces that were missing from the settings widget's first version --
  // without `touch-action: none`, a touch drag gets reinterpreted as a
  // page scroll after a few pixels of movement, the browser fires
  // pointercancel, and no more pointermove events arrive -- exactly the
  // "can't be dragged continuously" symptom reported. Built correctly
  // here from the start rather than copying the original bug.
  function wireChatDragToReposition() {
    let dragging = false, moved = false, startX = 0, startY = 0, justDragged = false;
    function reset() {
      dragging = false;
      launcherBtn.style.left = ''; launcherBtn.style.top = ''; launcherBtn.style.right = ''; launcherBtn.style.bottom = ''; launcherBtn.style.marginTop = '';
      launcherBtn.classList.remove('pcw-dragging');
    }
    function onPointerDown(e) {
      if (PET_DETAIL) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragging = true; moved = false; startX = e.clientX; startY = e.clientY;
      // TASK (Swipe-to-Hide): a touch drag emits no click, so clear a stale
      // flag here or it would swallow the next real tap.
      justDragged = false;
      launcherBtn.classList.add('pcw-dragging');
      try { launcherBtn.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    function onPointerMove(e) {
      if (!dragging) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (!moved && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) moved = true;
      if (!moved) return;
      launcherBtn.style.left = (e.clientX - 28) + 'px';
      launcherBtn.style.top = (e.clientY - 28) + 'px';
      launcherBtn.style.right = 'auto'; launcherBtn.style.bottom = 'auto'; launcherBtn.style.marginTop = '0';
    }
    function onPointerUp(e) {
      if (!dragging) return;
      const wasMoved = moved;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      reset();
      if (!wasMoved) return;
      justDragged = true;

      // TASK (Swipe-to-Hide): a release that moved mostly sideways, toward
      // the edge the launcher already sits on, is a collapse. Such a motion
      // could not reposition anything anyway. Everything else falls through
      // to the unchanged reposition logic. 22px is about 35% of the 62px
      // launcher; only ~50px separates its centre from the screen edge.
      if (Math.abs(dx) >= CHAT_COLLAPSE_DISTANCE && Math.abs(dx) > Math.abs(dy) * 1.5
          && (chatEdgeSide() === 'right' ? dx > 0 : dx < 0)) {
        collapseChatWidget();
        return;
      }

      const vh = window.innerHeight, vw = window.innerWidth;
      const vzone = e.clientY < vh / 3 ? 'top' : (e.clientY > (vh * 2) / 3 ? 'bottom' : 'middle');
      const hside = e.clientX < vw / 2 ? 'left' : 'right';
      writeChatPosition(vzone + '-' + hside);
    }
    // Registered alongside pointerup, not instead of it: a cancelled
    // gesture (browser hands off to panning/scrolling, a second finger
    // arrives, palm rejection) fires pointercancel with NO pointerup at
    // all -- without this, `dragging` would stay stuck true and the next
    // real drag attempt would start from a broken state.
    function onPointerCancel() { reset(); }
    launcherBtn.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    launcherBtn.addEventListener('click', (e) => {
      if (justDragged) { justDragged = false; e.stopImmediatePropagation(); e.preventDefault(); }
    }, true);
  }

  function wireChatPositionSync() {
    applyChatPosition();
    wireChatDragToReposition();
    // Cross-tab: 'storage' only fires in OTHER tabs than the one that wrote it.
    window.addEventListener('storage', (e) => { if (e.key === WIDGET_POS_KEY) applyChatPosition(); });
    // Same-tab: dispatched by accessibility-widget.js's moveWidgetTo() when
    // both widgets are loaded on the same page (e.g. admin-dashboard.html).
    window.addEventListener('pc:widget-positions-change', applyChatPosition);
  }
  // TASK (Widget Positioning) END ====================================

  // TASK (Swipe-to-Hide) START ========================================
  // Per-widget collapse/expand. The only link to the accessibility widget
  // is its "Hide widgets" setting, which writes this widget's key and then
  // fires pc:hide-widgets-change. Keys must match accessibility-widget.js.
  const CHAT_COLLAPSE_KEY = 'pc_chat_widget_collapsed';
  const A11Y_COLLAPSE_KEY = 'pc_a11y_widget_collapsed';
  const WIDGETS_HIDDEN_KEY = 'pc_widgets_hidden';
  const CHAT_COLLAPSE_DISTANCE = 22;
  // The pet detail page docks the chat button in its bottom bar: it is never
  // hidden, moved or faded there.
  const PET_DETAIL = document.documentElement.getAttribute('data-pc-widget-page') === 'pet-detail';
  let chatRestoreTimer = null;

  function readFlag(key) {
    // Hidden is the default: only an explicit '0' means shown.
    try { return localStorage.getItem(key) !== '0'; } catch (e) { return false; }
  }
  function writeFlag(key, val) {
    try { localStorage.setItem(key, val ? '1' : '0'); } catch (e) { /* ignore */ }
  }
  function chatEdgeSide() {
    return document.body.getAttribute('data-pcw-hside') || 'right';
  }
  function syncChatEdgeSide() {
    const side = chatEdgeSide();
    launcherBtn.setAttribute('data-side', side);
    edgeTabEl.setAttribute('data-side', side);
  }
  function renderChatCollapsed(collapsed) {
    clearTimeout(chatRestoreTimer);
    syncChatEdgeSide();
    if (collapsed) {
      if (state.panelOpen) closePanel();
      launcherBtn.classList.remove('pcw-restoring');
      launcherBtn.classList.add('pcw-collapsed');
      edgeTabEl.classList.add('show');
      void edgeTabEl.offsetWidth; // reflow, so the slide-in animates
      edgeTabEl.classList.add('in');
    } else if (launcherBtn.classList.contains('pcw-collapsed')) {
      launcherBtn.classList.add('pcw-restoring');
      launcherBtn.classList.remove('pcw-collapsed');
      edgeTabEl.classList.remove('in');
      chatRestoreTimer = setTimeout(() => {
        launcherBtn.classList.remove('pcw-restoring');
        edgeTabEl.classList.remove('show');
      }, 260);
    }
  }
  function collapseChatWidget() {
    writeFlag(CHAT_COLLAPSE_KEY, true);
    renderChatCollapsed(true);
    dlog('chat widget collapsed to edge tab');
  }
  function expandChatWidget() {
    writeFlag(CHAT_COLLAPSE_KEY, false);
    // "Hide widgets" switches itself off once both widgets are back.
    if (!readFlag(A11Y_COLLAPSE_KEY)) writeFlag(WIDGETS_HIDDEN_KEY, false);
    renderChatCollapsed(false);
    dlog('chat widget expanded from edge tab');
  }
  function applyChatCollapsedState() {
    renderChatCollapsed(readFlag(CHAT_COLLAPSE_KEY));
  }
  function wireChatCollapse() {
    if (PET_DETAIL) return;
    // Dragging the tab up or down moves the widget while it stays hidden.
    let tabDragging = false, tabMoved = false, tabStartX = 0, tabStartY = 0;
    const dropTab = () => { tabDragging = false; edgeTabEl.style.top = edgeTabEl.style.bottom = edgeTabEl.style.marginTop = ''; };
    // Tap (or Enter/Space) always expands.
    edgeTabEl.addEventListener('click', (e) => {
      if (tabMoved && e.detail !== 0) { tabMoved = false; return; } // end of a mouse drag
      expandChatWidget();
      if (e.detail === 0) launcherBtn.focus(); // keyboard: keep focus on the widget
    });
    edgeTabEl.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      tabDragging = true; tabMoved = false; tabStartX = e.clientX; tabStartY = e.clientY;
      try { edgeTabEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    edgeTabEl.addEventListener('pointermove', (e) => {
      if (!tabDragging) return;
      const dy = e.clientY - tabStartY;
      if (!tabMoved && Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(e.clientX - tabStartX)) tabMoved = true;
      if (!tabMoved) return;
      const h = edgeTabEl.offsetHeight;
      edgeTabEl.style.top = Math.max(0, Math.min(window.innerHeight - h, e.clientY - h / 2)) + 'px';
      edgeTabEl.style.bottom = 'auto'; edgeTabEl.style.marginTop = '0';
    });
    edgeTabEl.addEventListener('pointerup', (e) => {
      if (!tabDragging) return;
      dropTab();
      if (tabMoved) {
        const vh = window.innerHeight;
        const vzone = e.clientY < vh / 3 ? 'top' : (e.clientY > (vh * 2) / 3 ? 'bottom' : 'middle');
        writeChatPosition(vzone + '-' + chatEdgeSide());
        return;
      }
      // A sideways swipe toward the screen centre expands.
      const dx = e.clientX - tabStartX;
      if (edgeTabEl.getAttribute('data-side') === 'right' ? dx < -20 : dx > 20) expandChatWidget();
      // A finger tap right after a drag can arrive without a click event.
      else if (e.pointerType === 'touch' && Math.abs(dx) < 10 && Math.abs(e.clientY - tabStartY) < 10) expandChatWidget();
    });
    edgeTabEl.addEventListener('pointercancel', dropTab);

    window.addEventListener('pc:hide-widgets-change', applyChatCollapsedState);
    // The widget may move (other widget's swap) while collapsed.
    window.addEventListener('pc:widget-positions-change', syncChatEdgeSide);
    window.addEventListener('storage', (e) => {
      if (e.key === CHAT_COLLAPSE_KEY) applyChatCollapsedState();
      if (e.key === WIDGET_POS_KEY) syncChatEdgeSide();
    });
    applyChatCollapsedState();
  }
  // TASK (Swipe-to-Hide) END ==========================================

  function init() {
    injectStyle();
    buildScaffold();
    updateLauncherButtonState();
    wireChatPositionSync();
    wireChatCollapse(); // TASK (Swipe-to-Hide): after position sync, which it reads
    pcwWireFitPanel(); // CHAT-ISSUES TASK-10D (Claude)
    pcwPeek(); // CHAT-ISSUES TASK-8A (Claude), issue 30: replies are checked after every page load
    dlog('widget initialized');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Expose a minimal public surface in case other scripts on the page need it
  window.PCChatWidget = { open: openPanel, close: closePanel };

})();
