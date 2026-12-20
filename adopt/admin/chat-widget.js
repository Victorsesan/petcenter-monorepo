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
 *  - "Chat by Email": fetches contact-us.html's form markup via AJAX and
 *    injects it into the same panel. contact-handler.php itself is
 *    completely untouched; only how the form gets on-screen changes.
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

  // ============================================
  // CONFIG
  // ============================================
  const CONFIG = {
    apiBase: '/admin/',        // all chat PHP endpoints live in /admin/ alongside admin-dashboard.html
    pollIntervalFocused: 2500,   // 2-3s while tab focused and chat open
    pollIntervalBlurred: 15000,  // backs off when tab hidden/blurred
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
    contactFormUrl: '/contact-us/contact-us.html', // absolute path — contact-us.html lives at /contact-us/ not site root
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
  // ============================================
  // COMMON ICON SVGS (inline, no Font Awesome dependency)
  // ============================================
  const arrowLeftSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"19\" y1=\"12\" x2=\"5\" y2=\"12\"></line><polyline points=\"12 19 5 12 12 5\"></polyline></svg>";
  const bellSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9\"></path><path d=\"M13.73 21a2 2 0 0 1-3.46 0\"></path></svg>";
  const boltSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polygon points=\"13 2 3 14 12 14 11 22 21 10 12 10 13 2\"></polygon></svg>";
  const checkSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"20 6 9 17 4 12\"></polyline></svg>";
  const chevronDownSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"6 9 12 15 18 9\"></polyline></svg>";
  const circleCheckSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M22 11.08V12a10 10 0 1 1-5.93-9.14\"></path><polyline points=\"22 4 12 14.01 9 11.01\"></polyline></svg>";
  const commentDotsSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z\"></path></svg>";
  const commentsSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z\"></path></svg>";
  const copySvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"9\" y=\"9\" width=\"13\" height=\"13\" rx=\"2\" ry=\"2\"></rect><path d=\"M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1\"></path></svg>";
  const downloadSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4\"></path><polyline points=\"7 10 12 15 17 10\"></polyline><line x1=\"12\" y1=\"15\" x2=\"12\" y2=\"3\"></line></svg>";
  const ellipsisVerticalSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"1\"></circle><circle cx=\"12\" cy=\"5\" r=\"1\"></circle><circle cx=\"12\" cy=\"19\" r=\"1\"></circle></svg>";
  const envelopeSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z\"></path><polyline points=\"22,6 12,13 2,6\"></polyline></svg>";
  const eyeSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z\"></path><circle cx=\"12\" cy=\"12\" r=\"3\"></circle></svg>";
  const eyeSlashSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z\"></path><circle cx=\"12\" cy=\"12\" r=\"3\"></circle><line x1=\"1\" y1=\"1\" x2=\"23\" y2=\"23\"></line></svg>";
  const faceFrownSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M15.5 17a4.5 4.5 0 0 0-7 0\"></path><line x1=\"9\" y1=\"9\" x2=\"9.01\" y2=\"9\"></line><line x1=\"15\" y1=\"9\" x2=\"15.01\" y2=\"9\"></line></svg>";
  const faceGrinBeamSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M8 14s1.5 2 4 2 4-2 4-2\"></path><line x1=\"9\" y1=\"9\" x2=\"9.01\" y2=\"9\"></line><line x1=\"15\" y1=\"9\" x2=\"15.01\" y2=\"9\"></line><path d=\"M7 10c0-1.1.9-2 2-2s2 .9 2 2\"></path></svg>";
  const faceMehSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><line x1=\"8\" y1=\"15\" x2=\"16\" y2=\"15\"></line><line x1=\"9\" y1=\"9\" x2=\"9.01\" y2=\"9\"></line><line x1=\"15\" y1=\"9\" x2=\"15.01\" y2=\"9\"></line></svg>";
  const faceSmileSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M8 14s1.5 2 4 2 4-2 4-2\"></path><line x1=\"9\" y1=\"9\" x2=\"9.01\" y2=\"9\"></line><line x1=\"15\" y1=\"9\" x2=\"15.01\" y2=\"9\"></line></svg>";
  const faceTiredSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M17 18a5 5 0 0 0-10 0\"></path><line x1=\"9\" y1=\"9\" x2=\"9.01\" y2=\"9\"></line><line x1=\"15\" y1=\"9\" x2=\"15.01\" y2=\"9\"></line></svg>";
  const fileAltSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z\"></path><polyline points=\"14 2 14 8 20 8\"></polyline><line x1=\"16\" y1=\"13\" x2=\"8\" y2=\"13\"></line><line x1=\"16\" y1=\"17\" x2=\"8\" y2=\"17\"></line><polyline points=\"10 9 9 9 8 9\"></polyline></svg>";
  const hourglassHalfSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 2l6 6\"></path><path d=\"M6 10l6-6\"></path><path d=\"M12 18l6-6\"></path><path d=\"M12 14l6 6\"></path></svg>";
  const imageSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\" ry=\"2\"></rect><circle cx=\"8.5\" cy=\"8.5\" r=\"1.5\"></circle><polyline points=\"21 15 16 10 5 21\"></polyline></svg>";
  const languageSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 12h16\"></path><path d=\"M4 8h6\"></path><path d=\"M4 16h10\"></path></svg>";
  const linkSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-1.41-6.54 5 5 0 0 0-7.07-1.41l-2.37 2.37a1 1 0 0 0 0 1.41z\"></path><path d=\"M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 1.41 6.54 5 5 0 0 0 7.07 1.41l2.37-2.37a1 1 0 0 0 0-1.41z\"></path></svg>";
  const lockSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"11\" width=\"18\" height=\"11\" rx=\"2\" ry=\"2\"></rect><path d=\"M7 11V7a5 5 0 0 1 10 0v4\"></path></svg>";
  const microphoneSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z\"></path><path d=\"M19 10v2a7 7 0 0 1-14 0v-2\"></path><line x1=\"12\" y1=\"19\" x2=\"12\" y2=\"23\"></line><line x1=\"8\" y1=\"23\" x2=\"16\" y2=\"23\"></line></svg>";
  const paperPlaneSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"22 12 18 12 15 21 9 3 6 12 2 12\"></polyline></svg>";
  const penSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7\"></path><path d=\"M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z\"></path></svg>";
  const rotateLeftSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M1 4v6h6\"></path><path d=\"M15 4v6h-6\"></path><path d=\"M7 4h9a5 5 0 0 1 5 5v3\"></path><path d=\"M17 14h-9a5 5 0 0 1-5-5v-3\"></path></svg>";
  const rotateRightSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M23 4v6h-6\"></path><path d=\"M9 4v6h6\"></path><path d=\"M17 4h-9a5 5 0 0 0-5 5v3\"></path><path d=\"M7 14h9a5 5 0 0 0 5-5v-3\"></path></svg>";
  const spinnerSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"pcw-spin\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M12 2a10 10 0 0 1 10 10\"></path></svg>";
  const timesSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><line x1=\"18\" y1=\"6\" x2=\"6\" y2=\"18\"></line><line x1=\"6\" y1=\"6\" x2=\"18\" y2=\"18\"></line></svg>";
  const trashSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polyline points=\"3 6 5 6 21 6\"></polyline><path d=\"M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2\"></path><line x1=\"10\" y1=\"11\" x2=\"10\" y2=\"17\"></line><line x1=\"14\" y1=\"11\" x2=\"14\" y2=\"17\"></line></svg>";
  const triangleExclamationSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z\"></path><line x1=\"12\" y1=\"9\" x2=\"12\" y2=\"13\"></line><line x1=\"12\" y1=\"17\" x2=\"12.01\" y2=\"17\"></line></svg>";
  const universalAccessSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\"></circle><path d=\"M12 6v6l4 2\"></path></svg>";
  const videoSvg = "<svg viewBox=\"0 0 24 24\" width=\"1em\" height=\"1em\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><polygon points=\"23 7 16 12 23 17 23 7\"></polygon><polyline points=\"1 5 1 4 1 10 23 10 23 7 1 7\"></polyline></svg>";
  // Dynamic SVG resolver for accessibility widget options (icon name -> SVG string)
  function a11yIconSvg(iconName) {
    const map = {
      'fa-text-height': textHeightSvg,
      'fa-adjust': adjustSvg,
      'fa-volume-up': volumeUpSvg,
      'fa-hand-pointer': handPointerSvg,
    };
    return map[iconName] || '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/></svg>';
  };
  const faceSvgMap = {
    'far fa-face-tired':    faceTiredSvg,
    'far fa-face-frown':    faceFrownSvg,
    'far fa-face-meh':      faceMehSvg,
    'far fa-face-smile':    faceSmileSvg,
    'far fa-face-grin-beam': faceGrinBeamSvg,
  };




  const DEFAULT_LANGUAGE = 'en';
  const LANGUAGE_STORAGE_KEY = 'pc_chat_preferred_language'; // last explicit customer choice, this browser only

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
    // fallback for older browsers
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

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

  async function apiGet(endpoint, params) {
    /* TASK-1 START — attach the session token to every GET call
       automatically, one place, rather than every call site below having
       to remember to add it by hand. Sent as a plain sessionToken query
       param, matching how chat-poll.php/chat-history.php/chat-draft.php
       read it server-side. Omitted entirely (not sent as the string
       "null") when there's no token yet — e.g. chat-start.php itself
       needs none, and the very first chat-poll.php call after a fresh
       chat-start.php response already has state.sessionToken set by then
       (see openLiveThread()), so this only stays empty pre-thread. */
    const merged = state.sessionToken ? Object.assign({ sessionToken: state.sessionToken }, params) : (params || {});
    const qs = new URLSearchParams(merged).toString();
    /* TASK-1 END */
    const res = await fetch(CONFIG.apiBase + endpoint + (qs ? '?' + qs : ''));
    return res.json();
  }

  async function apiPost(endpoint, body) {
    /* TASK-1 START — same reasoning as apiGet() above, for JSON-body POST
       calls. */
    const merged = state.sessionToken ? Object.assign({ sessionToken: state.sessionToken }, body) : (body || {});
    /* TASK-1 END */
    const res = await fetch(CONFIG.apiBase + endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(merged),
    });
    return res.json();
  }

  // TASK-1b START — read-aloud playback (Admin-Project #2 Task 1b).
  // Uses the browser's native SpeechSynthesis API rather than a cloud TTS
  // service, per this task's instructions: it's been standard across all
  // major browsers since 2018, runs fully offline once the page has
  // loaded, has no character cap, and needs no account or API key — no
  // cloud fallback is used here since a usable on-device voice is the
  // common case for the languages this widget deals with. Applies to
  // whatever text is currently on-screen (a plain message or a
  // transcript), same function either way.
  function pcwSpeak(text) {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel(); // stop any speech already in progress first
    const utterance = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
  }

  // Small reusable speaker-icon button that reads the given text aloud on
  // click. Built once per call site rather than shared/cloned, since each
  // needs its own closure over its own message's text.
  function buildReadAloudButton(getText) {
    const btn = el('button', { type: 'button', class: 'pcw-readaloud-btn', title: 'Read aloud' }, [
      el('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', html:
        '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/>' }),
    ]);
    btn.addEventListener('click', () => pcwSpeak(getText()));
    return btn;
  }
  // TASK-1b END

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
    /* TASK (Dark Mode / Color Filter Audit): size matched byte-for-byte to
       .pc-a11y-trigger (56px + 3px border = same 62px outer circle on both
       widgets, measured from the actual settings-widget CSS rather than
       eyeballed) -- was 60px + 2px border (64px outer) before, visibly
       larger than the settings widget as reported. Hover transform/shadow
       animation also dropped, matching the no-animation instruction
       applied consistently to both widgets' base triggers, not just the
       one it was stated for. */
  }
  /* TASK (Widget Positioning) START: position-sync with the settings
     widget only -- see wireChatPositionSync() near the end of this file.
     Scope Lock: this is the one thing this task asked to be touched in
     this file; nothing else about the chat widget's own features changes.
     Desktop-only (the existing @media (max-width:480px) block below
     already gives the panel a dedicated, working full-width mobile
     layout -- left untouched here beyond the one hside line added to it,
     so as not to regress an already-shipped mobile behavior that isn't
     part of this task). */
  body[data-pcw-vzone="top"] .pcw-launcher-btn { top: 84px; bottom: auto; }
  body[data-pcw-vzone="middle"] .pcw-launcher-btn { top: 50%; bottom: auto; margin-top: -30px; }
  body[data-pcw-hside="left"] .pcw-launcher-btn { left: 20px; right: auto; }
  @media (min-width: 481px) {
    body[data-pcw-vzone="top"] .pcw-panel { top: 160px; bottom: auto; }
    body[data-pcw-vzone="middle"] .pcw-panel { top: 50%; bottom: auto; transform: translateY(-50%); }
    body[data-pcw-hside="left"] .pcw-panel { left: 20px; right: auto; }
  }
  /* TASK (Widget Positioning) END */
  .pcw-launcher-btn .pcw-badge {
    position: absolute; top: -4px; inset-inline-end: -4px; min-width: 20px; height: 20px;
    border-radius: 10px; background: #ED7624; color: #fff; font-size: 11px;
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

  .pcw-powered-by {
    flex-shrink: 0; text-align: center; padding: 6px 0 10px;
    font-size: 10.5px; color: #b0a69a; font-family: 'Sora', system-ui, sans-serif;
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
  .pcw-sheet-handle { width: 36px; height: 4px; background: rgba(255,255,255,0.25); border-radius: 4px; margin: 9px auto 0; flex-shrink: 0; }
  .pcw-sheet-header { display: flex; align-items: center; justify-content: space-between; padding: 12px 18px 6px; flex-shrink: 0; }
  .pcw-sheet-header h3 { font-family: 'Sora', system-ui, sans-serif; font-size: 16px; color: #fff; font-weight: 700; margin: 0; }
  .pcw-sheet-close { background: none; border: none; color: #fff; font-size: 20px; line-height: 1; cursor: pointer; padding: 4px 8px; opacity: 0.8; }
  .pcw-sheet-close:hover { opacity: 1; }
  .pcw-sheet-body { overflow-y: auto; padding: 6px 18px 18px; flex: 1; }

  .pcw-option-row { display: flex; align-items: center; gap: 12px; padding: 13px 4px; border-bottom: 1px solid rgba(255,255,255,0.07); }
  .pcw-option-row:last-of-type { border-bottom: none; }
  .pcw-option-clickable { cursor: pointer; }
  .pcw-option-clickable:hover { background: rgba(255,255,255,0.04); border-radius: 8px; }
  .pcw-option-icon {
    width: 34px; height: 34px; border-radius: 50%; background: rgba(237,118,36,0.15);
    color: #ED7624; display: flex; align-items: center; justify-content: center; font-size: 14px; flex-shrink: 0;
  }
  .pcw-option-label { flex: 1; color: #e5e5e5; font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; }
  .pcw-option-chevron { color: rgba(255,255,255,0.4); font-size: 11px; transition: transform 0.2s ease; }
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

  .pcw-accessibility-panel {
    max-height: 0; opacity: 0; overflow: hidden; display: flex; gap: 10px;
    transition: max-height 0.3s ease, opacity 0.25s ease, margin 0.3s ease;
  }
  .pcw-accessibility-panel.open { max-height: 70px; opacity: 1; margin-top: 10px; padding-bottom: 4px; }
  /* AP4-TASK-3 START — the language re-picker reuses .pcw-accessibility-panel's
     collapse/expand mechanics (same base class) but needs far more vertical
     room than the accessibility icon row (a dropdown plus the required
     notice paragraph). ap4-lang-panel is an ADDITIONAL class alongside
     .pcw-accessibility-panel, not a replacement, so its own open-state
     height lives here rather than widening the shared .open rule and
     affecting the unrelated accessibility panel. */
  .pcw-accessibility-panel.ap4-lang-panel.open { max-height: 260px; }
  /* AP4-TASK-3 END */
  /* TASK-3 START — PIN Protection section of the options panel.
     Own self-contained block, own class names, appended after the
     accessibility section per the options-panel section contract — never
     interleaved with another feature's markup. */
  .pcw-pin-panel {
    max-height: 0; opacity: 0; overflow: hidden; display: flex; flex-direction: column; gap: 10px;
    transition: max-height 0.3s ease, opacity 0.25s ease, margin 0.3s ease;
  }
  .pcw-pin-panel.open { max-height: 220px; opacity: 1; margin-top: 10px; padding-bottom: 6px; }
  .pcw-pin-panel input {
    width: 100%; box-sizing: border-box; padding: 9px 11px; border-radius: 8px;
    border: 1.5px solid rgba(255,255,255,0.15); background: rgba(255,255,255,0.04);
    color: #e5e5e5; font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; letter-spacing: 2px;
  }
  .pcw-pin-panel input:focus { outline: none; border-color: #ED7624; }
  .pcw-pin-panel .pcw-pin-msg { font-size: 11.5px; color: #7a6d5f; }
  .pcw-pin-panel .pcw-pin-msg.error { color: #ef4444; }
  .pcw-pin-panel .pcw-pin-msg.success { color: #4ade80; }
  .pcw-pin-panel .pcw-pin-actions { display: flex; gap: 8px; }
  .pcw-pin-panel .pcw-pin-actions button {
    flex: 1; padding: 8px 10px; border-radius: 8px; border: none; cursor: pointer;
    font-family: 'Sora', system-ui, sans-serif; font-size: 12.5px;
  }
  .pcw-pin-panel .pcw-pin-save { background: #ED7624; color: #fff; }
  .pcw-pin-panel .pcw-pin-remove { background: rgba(239,68,68,0.15); color: #ef4444; }
  /* TASK-3 END */
  .pcw-a11y-icon-btn {
    width: 40px; height: 40px; border-radius: 50%; border: 1.5px solid rgba(255,255,255,0.15);
    background: rgba(255,255,255,0.04); color: #d7bd88; cursor: pointer;
    display: flex; align-items: center; justify-content: center; font-size: 15px;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .pcw-a11y-icon-btn:hover { border-color: #ED7624; background: rgba(237,118,36,0.1); }
  .pcw-a11y-icon-btn.active { border-color: #ED7624; background: #ED7624; color: #fff; }

  /* TASK-5A START
     Password panel — reuses pcw-option-row/-icon/-label/-chevron and the
     accessibility panel's expand pattern (max-height/opacity transition)
     exactly, rather than inventing a second visual language for one more
     settings row. New classes below are only for what those don't
     already cover: the password input itself, the strength meter, and
     the per-device list rows (Task 5b). */
  .pcw-password-panel {
    max-height: 0; opacity: 0; overflow: hidden;
    transition: max-height 0.3s ease, opacity 0.25s ease, margin 0.3s ease;
  }
  .pcw-password-panel.open { max-height: 420px; opacity: 1; margin-top: 10px; padding-bottom: 4px; }
  .pcw-pw-input-row { position: relative; display: flex; align-items: center; margin-bottom: 8px; }
  .pcw-pw-input {
    flex: 1; background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.15);
    border-radius: 8px; padding: 9px 36px 9px 10px; color: #e5e5e5;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13px;
  }
  .pcw-pw-input:focus { outline: none; border-color: #ED7624; }
  .pcw-pw-visibility-btn {
    position: absolute; inset-inline-end: 6px; background: none; border: none; color: rgba(255,255,255,0.5);
    cursor: pointer; display: flex; padding: 4px;
  }
  .pcw-pw-strength-track { height: 5px; border-radius: 3px; background: rgba(255,255,255,0.12); overflow: hidden; margin-bottom: 4px; }
  .pcw-pw-strength-fill { height: 100%; width: 0%; border-radius: 3px; transition: width 0.25s ease, background-color 0.25s ease; }
  .pcw-pw-strength-fill.score-0, .pcw-pw-strength-fill.score-1 { background: #ef4444; }
  .pcw-pw-strength-fill.score-2 { background: #ED7624; }
  .pcw-pw-strength-fill.score-3 { background: #d7bd88; }
  .pcw-pw-strength-fill.score-4 { background: #10b981; }
  .pcw-pw-strength-fill.score-0 { width: 5%; } .pcw-pw-strength-fill.score-1 { width: 25%; }
  .pcw-pw-strength-fill.score-2 { width: 50%; } .pcw-pw-strength-fill.score-3 { width: 75%; } .pcw-pw-strength-fill.score-4 { width: 100%; }
  .pcw-pw-strength-label { font-family: 'Sora', system-ui, sans-serif; font-size: 11px; color: rgba(255,255,255,0.5); margin-bottom: 10px; display: block; }
  .pcw-pw-remember-row { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
  .pcw-pw-remember-row label { font-family: 'Sora', system-ui, sans-serif; font-size: 12.5px; color: #e5e5e5; cursor: pointer; }
  .pcw-pw-submit-btn {
    width: 100%; background: #ED7624; color: #fff; border: none; border-radius: 8px; padding: 9px;
    font-family: 'Sora', system-ui, sans-serif; font-weight: 700; font-size: 13px; cursor: pointer;
  }
  .pcw-pw-submit-btn:disabled { opacity: 0.6; cursor: not-allowed; }
  .pcw-pw-error { color: #f87171; font-family: 'Sora', system-ui, sans-serif; font-size: 11.5px; margin-top: 6px; min-height: 14px; }
  .pcw-pw-revoke-all-btn {
    width: 100%; background: none; border: 1px solid rgba(239,68,68,0.5); color: #f87171; border-radius: 8px;
    padding: 8px; font-family: 'Sora', system-ui, sans-serif; font-size: 12px; font-weight: 700; cursor: pointer; margin-top: 12px;
  }
  /* TASK-5B START — per-device list, nested inside the same password panel */
  .pcw-device-list-toggle {
    width: 100%; display: flex; align-items: center; justify-content: space-between; background: none; border: none;
    padding: 10px 0 4px; font-family: 'Sora', system-ui, sans-serif; font-size: 12px; font-weight: 700; color: #e5e5e5; cursor: pointer;
  }
  .pcw-device-list-body { max-height: 0; opacity: 0; overflow: hidden; transition: max-height 0.3s ease, opacity 0.25s ease; }
  .pcw-device-list-body.open { max-height: 240px; opacity: 1; overflow-y: auto; }
  .pcw-device-item {
    display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0;
    border-bottom: 1px solid rgba(255,255,255,0.07);
  }
  .pcw-device-item:last-child { border-bottom: none; }
  .pcw-device-item-label { font-family: 'Sora', system-ui, sans-serif; font-size: 12.5px; color: #e5e5e5; }
  .pcw-device-item-meta { font-family: 'Sora', system-ui, sans-serif; font-size: 10.5px; color: rgba(255,255,255,0.45); }
  .pcw-device-item-forget {
    background: none; border: 1px solid rgba(255,255,255,0.2); color: #e5e5e5; border-radius: 6px; padding: 4px 8px;
    font-family: 'Sora', system-ui, sans-serif; font-size: 10.5px; cursor: pointer; white-space: nowrap;
  }
  .pcw-device-empty { font-family: 'Sora', system-ui, sans-serif; font-size: 11.5px; color: rgba(255,255,255,0.45); padding: 8px 0; }
  /* TASK-5B END */
  /* TASK-5A END */

  /* ── Accessibility effects — every rule below is scoped under .pcw-panel
     so nothing ever touches the host page outside the widget's own DOM ── */
  .pcw-panel.pcw-a11y-large-text .pcw-msg-bubble,
  .pcw-panel.pcw-a11y-large-text .pcw-composer-input,
  .pcw-panel.pcw-a11y-large-text .pcw-field label,
  .pcw-panel.pcw-a11y-large-text .pcw-field input,
  .pcw-panel.pcw-a11y-large-text .pcw-option-label,
  .pcw-panel.pcw-a11y-large-text .pcw-dropdown-item { font-size: 16px !important; line-height: 1.5 !important; }
  .pcw-panel.pcw-a11y-large-text h3 { font-size: 19px !important; }

  .pcw-panel.pcw-a11y-high-contrast { background: #000 !important; color: #fff !important; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-msg-row.admin .pcw-msg-bubble,
  .pcw-panel.pcw-a11y-high-contrast .pcw-msg-row.bot .pcw-msg-bubble,
  .pcw-panel.pcw-a11y-high-contrast .pcw-msg-row.system .pcw-msg-bubble {
    background: #000 !important; color: #fff !important; border: 2px solid #ffdd00 !important;
  }
  .pcw-panel.pcw-a11y-high-contrast .pcw-msg-row.user .pcw-msg-bubble {
    background: #ffdd00 !important; color: #000 !important; border: 2px solid #ffdd00 !important;
  }
  .pcw-panel.pcw-a11y-high-contrast .pcw-header { background: #000 !important; border-bottom: 2px solid #ffdd00; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-composer,
  .pcw-panel.pcw-a11y-high-contrast .pcw-body { background: #000 !important; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-composer-input { background: #000 !important; color: #fff !important; border: 2px solid #ffdd00 !important; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-send-btn { background: #ffdd00 !important; color: #000 !important; }
  .pcw-panel.pcw-a11y-high-contrast .pcw-powered-by { color: #888 !important; }

  .pcw-panel.pcw-a11y-reduce-motion,
  .pcw-panel.pcw-a11y-reduce-motion * {
    animation: none !important; transition: none !important;
  }

  .pcw-panel {
    position: fixed; bottom: 92px; inset-inline-end: 20px; z-index: 9999;
    width: 380px; max-width: calc(100vw - 32px); height: 560px; max-height: calc(100vh - 120px);
    background: #fff; border-radius: 16px; box-shadow: 0 16px 48px rgba(16,33,75,0.28);
    display: none; flex-direction: column; overflow: hidden;
    font-family: 'Sora', system-ui, sans-serif; color: #2c2416;
    animation: pcwSlideUp 0.3s ease;
  }
  .pcw-panel.open { display: flex; }
  @keyframes pcwSlideUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }

  /* TASK-9 START */
  /* ── TASK-9c: "lovely amoeba" panel-open entrance animation ──────────
     Purely decorative, one-time, plays only when a customer's pre-chat
     gate submission opens the live thread (never on session resume).
     Absolutely positioned overlay inside .pcw-panel (which is already
     position:fixed and overflow:hidden, so the blobs get clipped to the
     panel's rounded corners for free). pointer-events:none the whole
     time so it never blocks the composer/messages that render
     underneath it in the same instant — see triggerBlobIntro() in JS,
     which appends this then removes it after one cycle. Uses the
     Section 8 universal timing curve (cubic-bezier(0.4,0,0.2,1)) and
     the three core brand colors (Navy/Gold/Orange — Orange's presence
     here also satisfies the Section 2 "Orange must appear on every
     surface" rule for this transient surface). No single documented
     Section 4 loading style covers an organic blob shape, so this is a
     new, minimal addition built from the same brand-color/timing rules
     rather than reusing an unrelated loading spinner. */
  .pcw-blob-intro {
    position: absolute; inset: 0; z-index: 5; pointer-events: none;
    overflow: hidden; border-radius: inherit;
    opacity: 0; animation: pcwBlobFade 1.1s cubic-bezier(0.4,0,0.2,1) forwards;
  }
  .pcw-blob {
    position: absolute; width: 60%; padding-top: 60%; /* square, sized by width */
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
  /* TASK-9 END */

  .pcw-header {
    background: linear-gradient(135deg, #10214b, #1a2f5c); color: #fff;
    padding: 16px 18px; display: flex; align-items: center; justify-content: space-between;
    flex-shrink: 0;
  }
  .pcw-header h3 { font-family: 'Cormorant Garamond', serif; font-weight: 700; font-size: 19px; margin: 0; }
  .pcw-header .pcw-sub { font-size: 12px; color: rgba(255,255,255,0.65); margin-top: 2px; }
  .pcw-header-btns { display: flex; gap: 8px; align-items: center; }
  .pcw-icon-btn {
    width: 32px; height: 32px; border-radius: 50%; border: none; cursor: pointer;
    background: rgba(255,255,255,0.12); color: #fff; display: flex; align-items: center; justify-content: center;
    font-size: 14px; transition: background 0.15s ease;
  }
  .pcw-icon-btn:hover { background: rgba(255,255,255,0.22); }

  .pcw-body { flex: 1; overflow-y: auto; padding: 18px; }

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
  .pcw-choice-desc { font-size: 12px; color: #7a6d5f; margin-top: 2px; }

  .pcw-back-link {
    display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px;
    color: #7a6d5f; cursor: pointer; margin-bottom: 14px; background: none; border: none; padding: 0;
    font-family: 'Sora', system-ui, sans-serif;
  }
  .pcw-back-link:hover { color: #ED7624; }

  .pcw-field { margin-bottom: 14px; }
  .pcw-field label { display: block; font-size: 12.5px; font-weight: 600; color: #10214b; margin-bottom: 5px; }
  .pcw-field input, .pcw-field select, .pcw-field textarea {
    width: 100%; padding: 10px 12px; border: 1.5px solid rgba(16,33,75,0.14); border-radius: 8px;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; color: #2c2416; background: #fff;
  }
  .pcw-field input:focus, .pcw-field select:focus, .pcw-field textarea:focus {
    outline: none; border-color: #ED7624;
  }
  .pcw-field-hint { font-size: 11px; color: #7a6d5f; margin-top: 4px; }
  /* TASK-3 START — pre-chat gate PIN section (own block, not interleaved
     with the existing field styles above/below it). */
  .pcw-prechat-pin-toggle {
    display: flex; align-items: center; gap: 6px; cursor: pointer; color: #d7bd88;
    font-family: 'Sora', system-ui, sans-serif; font-size: 12.5px; padding: 4px 0; margin-top: 2px;
  }
  .pcw-prechat-pin-toggle i { font-size: 10px; transition: transform 0.2s ease; }
  .pcw-prechat-pin-toggle.open i { transform: rotate(180deg); }
  .pcw-prechat-pin-panel {
    max-height: 0; opacity: 0; overflow: hidden; display: flex; flex-direction: column; gap: 8px;
    transition: max-height 0.3s ease, opacity 0.25s ease, margin 0.3s ease;
  }
  .pcw-prechat-pin-panel.open { max-height: 160px; opacity: 1; margin-top: 6px; }
  .pcw-prechat-pin-warning {
    display: none; margin-top: 8px; padding: 10px 12px; border-radius: 8px;
    background: rgba(239,68,68,0.08); border: 1px solid rgba(239,68,68,0.25);
    font-family: 'Sora', system-ui, sans-serif; font-size: 12px; color: #e5b8b8;
  }
  .pcw-prechat-pin-warning.show { display: block; }
  .pcw-prechat-pin-warning .pcw-pin-warning-actions { display: flex; gap: 8px; margin-top: 8px; }
  .pcw-prechat-pin-warning button {
    flex: 1; padding: 7px 8px; border-radius: 7px; border: none; cursor: pointer; font-size: 12px;
    font-family: 'Sora', system-ui, sans-serif;
  }
  .pcw-pin-warning-setup { background: #ED7624; color: #fff; }
  .pcw-pin-warning-skip { background: rgba(255,255,255,0.08); color: #e5e5e5; }
  .pcw-authgate-msg { font-size: 12px; margin-top: 6px; }
  .pcw-authgate-msg.error { color: #ef4444; }
  /* TASK-3 END */

  .pcw-primary-btn {
    width: 100%; padding: 12px; border-radius: 9px; border: none; cursor: pointer;
    background: #ED7624; color: #fff; font-weight: 600; font-size: 13.5px;
    font-family: 'Sora', system-ui, sans-serif; transition: background 0.15s ease;
  }
  .pcw-primary-btn:hover { background: #d4651a; }
  .pcw-primary-btn:disabled { background: #d7bd88; cursor: not-allowed; }

  .pcw-error-msg { font-size: 12px; color: #ef4444; margin-top: 8px; display: none; }
  .pcw-error-msg.show { display: block; }

  /* ── Live chat view ─────────────────────────────────────────────── */
  .pcw-chat-body { display: flex; flex-direction: column; height: 100%; padding: 0; }
  .pcw-messages { flex: 1; overflow-y: auto; padding: 16px; display: flex; flex-direction: column; gap: 4px; }

  .pcw-chat-id-pill {
    align-self: center; font-size: 10.5px; color: #7a6d5f; background: #f4f1ea;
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
    background: #10214b; color: #d7bd88; font-size: 9px; font-weight: 700;
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .pcw-jb-link-icon { color: #d7bd88; font-size: 11px; }
  .pcw-jb-bluecheck { color: #1d9bf0; font-size: 11px; margin-inline-start: 2px; }
  .pcw-jb-position { color: #7a6d5f; font-size: 11px; }

  .pcw-msg-row { display: flex; gap: 8px; max-width: 88%; margin-bottom: 2px; }
  .pcw-msg-row.user { align-self: flex-end; flex-direction: row-reverse; }
  .pcw-msg-row.admin, .pcw-msg-row.bot, .pcw-msg-row.system { align-self: flex-start; }
  .pcw-msg-avatar {
    width: 26px; height: 26px; border-radius: 50%; object-fit: cover; flex-shrink: 0;
    background: #10214b; color: #d7bd88; font-size: 10px; font-weight: 700;
    display: flex; align-items: center; justify-content: center;
  }
  .pcw-msg-bubble { border-radius: 14px; padding: 9px 13px; font-size: 13px; line-height: 1.5; }
  .pcw-msg-row.user .pcw-msg-bubble { background: #10214b; color: #fff; border-bottom-right-radius: 4px; }
  .pcw-msg-row.admin .pcw-msg-bubble, .pcw-msg-row.bot .pcw-msg-bubble { background: #f4f1ea; color: #2c2416; border-bottom-left-radius: 4px; }
  .pcw-msg-row.system .pcw-msg-bubble { background: #fff8f2; color: #7a6d5f; font-style: italic; border: 1px dashed rgba(237,118,36,0.25); }
  .pcw-msg-meta-row {
    display: flex; align-items: center; gap: 6px; margin-top: 3px;
    font-size: 10px; color: #a89c8a; position: relative;
    transition: opacity 0.2s ease, transform 0.2s ease;
  }
  .pcw-msg-row.user .pcw-msg-meta-row { justify-content: flex-end; }
  .pcw-msg-meta-row.faded { opacity: 0; transform: translateY(-2px); pointer-events: none; position: absolute; }
  .pcw-msg-time { white-space: nowrap; }
  .pcw-edited-tag-btn {
    border: none; background: none; cursor: pointer; font-size: 10px; font-style: italic;
    color: #a89c8a; padding: 0; text-decoration: underline; text-underline-offset: 2px;
    transition: color 0.15s ease;
  }
  .pcw-edited-tag-btn:hover, .pcw-edited-tag-btn.active { color: #ED7624; }
  .pcw-original-reveal {
    max-height: 0; overflow: hidden; opacity: 0; transition: max-height 0.25s ease, opacity 0.2s ease, margin 0.25s ease;
    background: rgba(16,33,75,0.05); border-radius: 8px; margin-top: 0;
  }
  .pcw-original-reveal.show { max-height: 200px; opacity: 1; margin-top: 6px; padding: 8px 10px; }
  .pcw-original-reveal-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #a89c8a; margin-bottom: 3px; }
  .pcw-original-reveal-text { font-size: 12px; color: #4a4030; font-style: italic; line-height: 1.4; }

  .pcw-msg-actions {
    display: flex; gap: 4px; margin-top: 3px; opacity: 0; max-height: 0; overflow: hidden;
    transition: opacity 0.2s ease, max-height 0.2s ease;
  }
  .pcw-msg-row.user .pcw-msg-actions { justify-content: flex-end; }
  .pcw-msg-actions.show { opacity: 1; max-height: 30px; }
  .pcw-msg-sender { font-size: 10.5px; font-weight: 600; color: #10214b; margin-bottom: 2px; }

  .pcw-msg-media img { max-width: 220px; border-radius: 10px; display: block; }
  .pcw-msg-media video { max-width: 220px; border-radius: 10px; display: block; }
  .pcw-audio-bar {
    display: flex; align-items: center; gap: 8px; min-width: 180px; flex-wrap: wrap;
  }
  .pcw-audio-bar button { width: 28px; height: 28px; border-radius: 50%; border: none; background: #ED7624; color: #fff; cursor: pointer; flex-shrink: 0; }
  .pcw-audio-bar .pcw-audio-track { flex: 1; height: 4px; background: rgba(0,0,0,0.12); border-radius: 2px; position: relative; }
  .pcw-audio-bar .pcw-audio-fill { position: absolute; inset-inline-start: 0; top: 0; height: 100%; background: #ED7624; border-radius: 2px; width: 0%; }

  /* TASK-admin234-1a START — Voice message transcription UI */
  .pcw-transcript-btn {
    border: none; background: none; cursor: pointer; font-size: 10px; color: #10214b;
    text-decoration: underline; text-underline-offset: 2px; padding: 2px 0;
    display: inline-flex; align-items: center; gap: 4px; margin-inline-start: auto;
  }
  .pcw-transcript-btn:hover { color: #ED7624; }
  .pcw-transcript-btn.transcribed { color: #1d9bf0; }

  .pcw-transcript-panel {
    background: #f8f6f2; border: 1px solid #e8e0d4; border-radius: 8px;
    padding: 10px 12px; margin-top: 6px; font-size: 12px; line-height: 1.5;
    color: #2c2416; position: relative;
  }
  .pcw-transcript-panel__header {
    display: flex; align-items: center; justify-content: space-between;
    margin-bottom: 6px; font-size: 10px; color: #a89c8a;
  }
  .pcw-transcript-panel__lang { font-weight: 600; color: #10214b; }
  .pcw-transcript-panel__text {
    white-space: pre-wrap; word-break: break-word;
    background: #fff; border: 1px solid #e8e0d4; border-radius: 6px;
    padding: 8px 10px; min-height: 40px;
  }
  .pcw-transcript-panel__actions { display: flex; gap: 6px; margin-top: 6px; }
  .pcw-transcript-panel__btn {
    border: none; background: #10214b; color: #fff; font-size: 10px;
    border-radius: 4px; padding: 4px 8px; cursor: pointer;
    display: inline-flex; align-items: center; gap: 4px;
  }
  .pcw-transcript-panel__btn:hover { background: #ED7624; }
  .pcw-transcript-panel__btn.secondary { background: #a89c8a; }
  .pcw-transcript-panel__btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .pcw-transcript-loading {
    display: inline-flex; align-items: center; gap: 6px; color: #a89c8a; font-size: 11px;
  }
  .pcw-transcript-loading__spinner {
    width: 14px; height: 14px; border: 2px solid #e8e0d4; border-top-color: #ED7624;
    border-radius: 50%; animation: pcwSpin 0.8s linear infinite;
  }
  @keyframes pcwSpin { to { transform: rotate(360deg); } }
  /* TASK-admin234-1a END */

  /* TASK-1a START — transcript control CSS (Admin-Project #2 Task 1a).
     Mirrors the admin dashboard's .cad-transcript-* rules under this
     widget's own .pcw- namespace. Low-confidence tag uses this project's
     established warning convention (#fff8e6 bg, #92400e text,
     #f59e0b left border) for cross-page consistency. */
  .pcw-transcript-wrap { margin-top: 6px; }
  .pcw-transcript-btn {
    display: inline-flex; align-items: center; gap: 5px;
    background: transparent; border: 1px solid rgba(16,33,75,0.2); color: #10214b;
    border-radius: 999px; padding: 4px 10px; font-size: 11px; font-weight: 600;
    cursor: pointer; font-family: inherit;
  }
  .pcw-transcript-btn:hover { background: rgba(16,33,75,0.06); }
  .pcw-transcript-btn svg { width: 12px; height: 12px; flex-shrink: 0; }
  .pcw-transcript-box {
    margin-top: 6px; background: #f4f1ea; border-radius: 8px; padding: 8px 10px;
    font-size: 12.5px; line-height: 1.5; color: #2c2416; user-select: text;
  }
  .pcw-transcript-lang {
    font-size: 10.5px; color: #7a6d5f; margin-top: 4px; font-style: italic;
  }
  /* TASK-1a REVISED (design-system compliance pass) — color/shape/icon
     corrected against PETCENTER_DESIGN_SYSTEM_v1.0.md, Section 18 (Status
     & Feedback Systems), now that the doc has been supplied (it was
     flagged as never-provided in this task's "Bugs Found Outside Task
     Scope" section — this closes that out). The prior version matched
     admin-dashboard.html's existing-but-undocumented .pc-alert--warning /
     .pc-warning-box convention (#fff8e6 background, #92400e text,
     #f59e0b left-border), which turns out not to be this project's actual
     documented system. Section 18's real, mandatory Warning convention
     (the PENDING status-badge color and the WARNING toast color are the
     same pair): color #f59e0b on a ~10% opacity tint of that same color
     (rgba(245,158,11,0.1)), pill-shaped (border-radius:999px, matching
     .status-badge), Sora font — not a solid cream fill with a dark-amber
     left border, which isn't part of either documented component. Section
     2's Warning Amber entry also requires an SVG warning icon paired with
     the text rather than color alone (never a bare color swatch); the
     icon markup is added at the call site below, using Section 11's own
     "INFO/ALERT ICON (Warning Box)" SVG via currentColor so it inherits
     this exact color. Kept visually distinct from the red used for an
     outright transcription failure below (different functional color,
     Error Red vs Warning Amber, per Section 2). */
  .pcw-transcript-lowconf-tag {
    display: inline-flex; align-items: center; gap: 6px; font-family: 'Sora', sans-serif;
    font-size: 11px; font-weight: 600; color: #f59e0b; background: rgba(245,158,11,0.1);
    border-radius: 999px; padding: 4px 10px; margin-top: 6px;
  }
  .pcw-transcript-lowconf-tag svg { width: 13px; height: 13px; flex-shrink: 0; }
  .pcw-transcript-copy {
    display: inline-flex; align-items: center; gap: 4px; margin-top: 5px;
    background: transparent; border: none; color: #ED7624; font-size: 11px;
    font-weight: 600; cursor: pointer; padding: 0; font-family: inherit;
  }
  .pcw-transcript-copy svg { width: 11px; height: 11px; }
  .pcw-transcript-error { color: #c0392b; font-style: italic; }
  /* TASK-1a END */

  /* TASK-1b START — read-aloud button, shared look for both a plain text
     bubble and a transcript box (Admin-Project #2 Task 1b). */
  .pcw-readaloud-btn {
    display: inline-flex; align-items: center; justify-content: center;
    width: 20px; height: 20px; border-radius: 50%; border: none;
    background: transparent; color: #7a6d5f; cursor: pointer; padding: 0;
    flex-shrink: 0; vertical-align: middle;
  }
  .pcw-readaloud-btn:hover { background: rgba(0,0,0,0.06); color: #10214b; }
  .pcw-readaloud-btn svg { width: 13px; height: 13px; }
  /* TASK-1b END */

  .pcw-typing-dots { display: flex; gap: 3px; padding: 9px 13px; align-self: flex-start; }
  .pcw-typing-dots span { width: 6px; height: 6px; border-radius: 50%; background: #a89c8a; animation: pcwTypingBounce 1.2s infinite ease-in-out; }
  .pcw-typing-dots span:nth-child(2) { animation-delay: 0.15s; }
  .pcw-typing-dots span:nth-child(3) { animation-delay: 0.3s; }
  @keyframes pcwTypingBounce { 0%, 60%, 100% { transform: translateY(0); opacity: 0.5; } 30% { transform: translateY(-4px); opacity: 1; } }

  /* TASK-8 START — 8b: voice-recording-in-progress variant of the typing
     indicator (mic icon + italic label instead of the three bouncing
     dots), and 8a: a tag class so the bot "processing" placeholder can
     reuse the same dots visually while still being distinguishable in
     JS from the real admin-typing indicator (see the :not() selector
     in handlePollResult()). */
  .pcw-typing-dots--recording { gap: 7px; padding: 8px 13px; }
  .pcw-typing-dots--recording i { color: #ED7624; font-size: 12px; animation: pcwTypingBounce 1.2s infinite ease-in-out; }
  .pcw-typing-dots--recording span { width: auto; height: auto; border-radius: 0; background: none; animation: none; font-size: 11.5px; color: #a89c8a; font-style: italic; }
  .pcw-bot-processing { margin: 2px 0; }
  /* TASK-8 END */

  .pcw-no-answer-notice {
    text-align: center; font-size: 11.5px; color: #7a6d5f; background: #f9f7f4;
    padding: 8px 12px; border-radius: 8px; margin: 8px 0;
  }

  .pcw-history-divider {
    display: flex; align-items: center; gap: 10px; margin: 10px 0; cursor: pointer;
  }
  .pcw-history-divider hr { flex: 1; border: none; border-top: 1px solid rgba(16,33,75,0.12); }
  .pcw-history-divider span { font-size: 11px; color: #7a6d5f; white-space: nowrap; display: flex; align-items: center; gap: 5px; }
  .pcw-history-divider:hover span { color: #ED7624; }

  /* ── Composer ───────────────────────────────────────────────────── */
  .pcw-composer { flex-shrink: 0; border-top: 1px solid rgba(16,33,75,0.08); padding: 10px 12px; background: #fff; }
  .pcw-attach-row { display: flex; gap: 8px; margin-bottom: 8px; flex-wrap: wrap; }
  .pcw-attach-chip {
    display: flex; align-items: center; gap: 6px; background: #f4f1ea; border-radius: 8px;
    padding: 5px 9px; font-size: 11px; color: #4a4030;
  }
  .pcw-attach-chip .pcw-chip-status { color: #7a6d5f; }
  .pcw-attach-chip.uploading .pcw-chip-status { color: #ED7624; }
  .pcw-attach-chip.ready .pcw-chip-status { color: #10b981; }
  .pcw-attach-chip.failed .pcw-chip-status { color: #ef4444; }
  .pcw-attach-chip button { border: none; background: none; cursor: pointer; color: #a89c8a; font-size: 11px; }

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
    width: 36px; height: 36px; border-radius: 50%; border: none; background: #ED7624; color: #fff;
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
  .pcw-msg-fail-row { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: #ef4444; }
  .pcw-retry-btn {
    border: none; background: #ef4444; color: #fff; border-radius: 6px; padding: 3px 8px;
    font-size: 10.5px; cursor: pointer; display: flex; align-items: center; gap: 4px; margin-inline-start: auto;
  }
  .pcw-retry-btn:hover { background: #dc2626; }

  .pcw-msg-action-btn {
    border: none; background: none; color: #a89c8a; cursor: pointer; font-size: 10px;
    display: flex; align-items: center; gap: 3px; padding: 2px 4px;
  }
  .pcw-msg-action-btn:hover { color: #ED7624; }
  .pcw-edit-input {
    width: 100%; border: 1.5px solid #ED7624; border-radius: 8px; padding: 6px 9px;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13px; resize: none;
  }

  .pcw-msg-bubble.pcw-msg-deleted-tombstone { background: #f4f1ea; color: #a89c8a; font-style: italic; font-size: 12px; }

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
    background: none; cursor: pointer; font-family: 'Sora', system-ui, sans-serif; font-size: 13px; color: #7a6d5f;
  }
  .pcw-rating-form {
    background: #fff; border: 1.5px solid rgba(16,33,75,0.1); border-radius: 12px;
    padding: 16px 14px; margin-top: 10px; position: relative;
  }
  .pcw-rating-form-close {
    position: absolute; top: 10px; inset-inline-end: 10px; width: 26px; height: 26px; border-radius: 50%;
    border: none; background: #f4f1ea; cursor: pointer; color: #7a6d5f; font-size: 12px;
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
  .pcw-face-label { display: block; font-size: 9.5px; color: #7a6d5f; }
  .pcw-rating-textarea {
    width: 100%; border: 1.5px solid rgba(16,33,75,0.14); border-radius: 8px; padding: 9px 12px;
    font-family: 'Sora', system-ui, sans-serif; font-size: 13px; resize: none; height: 80px; box-sizing: border-box;
  }
  .pcw-rating-textarea:focus { outline: none; border-color: #ED7624; }

  /* ── Custom reason dropdown (follows CUSTOM_DROPDOWN_DESIGN_DOCUMENTATION) ── */
  .pcw-dropdown { position: relative; width: 100%; }
  .pcw-dropdown-trigger {
    width: 100%; display: flex; align-items: center; justify-content: space-between;
    padding: 10px 14px; border: 1.5px solid rgba(16,33,75,0.18); border-radius: 10px;
    background: #fff; cursor: pointer; font-family: 'Sora', system-ui, sans-serif;
    font-size: 13px; color: #a89c8a; text-align: start; transition: border-color 0.2s ease;
  }
  .pcw-dropdown-trigger.has-value { color: #10214b; }
  .pcw-dropdown-trigger:hover, .pcw-dropdown-trigger.open { border-color: #ED7624; }
  .pcw-dropdown-trigger.pcw-field-error { border-color: #ef4444; }
  .pcw-dropdown-chevron {
    font-size: 11px; color: #a89c8a; transition: transform 0.2s ease; flex-shrink: 0;
  }
  .pcw-dropdown-trigger.open .pcw-dropdown-chevron { transform: rotate(180deg); }
  .pcw-dropdown-list {
    position: absolute; top: calc(100% + 6px); inset-inline-start: 0; inset-inline-end: 0; z-index: 9999;
    background: #1e2d4e; border-radius: 12px;
    box-shadow: 0 8px 32px rgba(16,33,75,0.35); overflow: hidden;
    max-height: 0; opacity: 0; pointer-events: none;
    transition: max-height 0.25s ease, opacity 0.2s ease;
  }
  .pcw-dropdown-list.open { max-height: 320px; opacity: 1; pointer-events: auto; }
  .pcw-dropdown-item {
    display: flex; align-items: center; justify-content: space-between;
    padding: 14px 18px; cursor: pointer; color: #e8ddd0; font-size: 14px;
    border-bottom: 1px solid rgba(255,255,255,0.07); transition: background 0.15s ease;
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

  @media (max-width: 480px) {
    .pcw-panel {
      bottom: 14px; inset-inline-end: 14px; inset-inline-start: 14px; width: auto; max-width: calc(100vw - 28px);
      height: 78vh; height: 78dvh; max-height: calc(100vh - 100px);
      border-radius: 16px;
    }
    .pcw-launcher-btn { bottom: 16px; inset-inline-end: 16px; }
    /* TASK (Widget Positioning): the panel is already edge-to-edge
       (inset-inline-start:14px;inset-inline-end:14px) on mobile, so hside only needs to move the
       launcher button itself -- the panel's own left/right don't need an
       hside variant here. */
    body[data-pcw-hside="left"] .pcw-launcher-btn { left: 16px; right: auto; }
  }

  /* TASK-4 START — Lock Toggle: only genuinely new rules live here.
     The toggle itself reuses .pcw-toggle-switch / .pcw-option-row /
     .pcw-option-icon as-is (see buildLockRow()) rather than introducing a
     second toggle component with different colors — matching what's
     already shipped in this exact sheet beats a spec-sheet's abstract
     toggle pattern when the two conflict on a component that already
     exists here. See Task-4-Completion.md, Contract Deviations. */
  .pcw-lock-desc {
    font-family: 'Sora', system-ui, sans-serif; font-size: 11.5px; color: rgba(255,255,255,0.45);
    margin-top: 2px;
  }
  .pcw-lock-delay-panel {
    max-height: 0; opacity: 0; overflow: hidden; display: flex; gap: 8px; flex-wrap: wrap;
    transition: max-height 0.3s ease, opacity 0.25s ease, margin 0.3s ease;
  }
  .pcw-lock-delay-panel.open { max-height: 70px; opacity: 1; margin-top: 10px; padding-bottom: 4px; }
  .pcw-lock-delay-chip {
    font-family: 'Sora', system-ui, sans-serif; font-size: 12px; font-weight: 600;
    padding: 6px 12px; border-radius: 999px; border: 1.5px solid rgba(255,255,255,0.15);
    background: rgba(255,255,255,0.04); color: rgba(255,255,255,0.75); cursor: pointer;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .pcw-lock-delay-chip:hover { border-color: #ED7624; background: rgba(237,118,36,0.1); }
  .pcw-lock-delay-chip.selected { border-color: #ED7624; background: #ED7624; color: #fff; }
  .pcw-lock-countdown {
    font-family: 'Sora', system-ui, sans-serif; font-size: 11.5px; color: #d7bd88; margin-top: 8px;
  }

  /* Locked overlay — fade ONLY (Design System Section 8: fadeIn, 0.3s,
     cubic-bezier(0.4,0,0.2,1)) — never a slide, never instant, per the
     Task 4 spec. */
  .pcw-locked-overlay {
    position: absolute; inset: 0; background: rgba(18,18,18,0.96); z-index: 10003;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px;
    opacity: 0; visibility: hidden; pointer-events: none;
    transition: opacity 0.3s cubic-bezier(0.4,0,0.2,1), visibility 0.3s cubic-bezier(0.4,0,0.2,1);
    border-radius: inherit;
  }
  .pcw-locked-overlay.show { opacity: 1; visibility: visible; pointer-events: auto; }
  .pcw-locked-overlay h4 { font-family: 'Sora', system-ui, sans-serif; font-size: 15px; color: #fff; margin: 0; font-weight: 700; }
  .pcw-locked-overlay p { font-family: 'Sora', system-ui, sans-serif; font-size: 12.5px; color: rgba(255,255,255,0.55); margin: 0; text-align: center; padding: 0 24px; }
  .pcw-locked-overlay .pcw-unlock-btn {
    font-family: 'Sora', system-ui, sans-serif; font-size: 13.5px; font-weight: 600;
    background: #ED7624; color: #fff; border: none; border-radius: 999px; padding: 10px 24px; cursor: pointer;
  }
  /* TASK-4 FIX: AuthGate fields were dark-on-dark inside the overlay; give
     the gate a bounded width, a legible label, and the overlay a close button. */
  .pcw-locked-overlay .pcw-locked-gate { width: 100%; max-width: 260px; padding: 0 16px; box-sizing: border-box; }
  .pcw-locked-overlay .pcw-field label { color: #e5e5e5; }
  .pcw-locked-overlay .pcw-authgate-msg { color: rgba(255,255,255,0.7); }
  .pcw-locked-overlay .pcw-authgate-msg.error { color: #ef4444; }
  .pcw-locked-overlay .pcw-locked-close {
    position: absolute; top: 12px; inset-inline-end: 12px; width: 32px; height: 32px; border-radius: 50%;
    border: none; background: rgba(255,255,255,0.1); color: #fff; cursor: pointer;
  }
  .pcw-locked-overlay .pcw-unlock-err { font-family: 'Sora', system-ui, sans-serif; font-size: 11.5px; color: #ef4444; }
  /* TASK-4 END — Lock Toggle CSS */
  `;

  function injectStyle() {
    if (document.getElementById('pcw-style')) return;
    const styleEl = document.createElement('style');
    styleEl.id = 'pcw-style';
    styleEl.textContent = STYLE;
    document.head.appendChild(styleEl);
    // Ensure the same fonts/icon library the rest of the site uses are present
    if (!document.querySelector('link[href*="font-awesome"]')) {
      const fa = document.createElement('link');
      fa.rel = 'stylesheet';
      fa.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.2/css/all.min.css';
      document.head.appendChild(fa);
    }
    if (!document.querySelector('link[href*="Cormorant"]')) {
      const fonts = document.createElement('link');
      fonts.rel = 'stylesheet';
      fonts.href = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=Sora:wght@300;400;500;600;700&display=swap';
      document.head.appendChild(fonts);
    }
  }

  // ============================================
  // DOM SCAFFOLD
  // ============================================
  let launcherBtn, badgeEl, activeDotEl, panelEl, headerTitleEl, headerSubEl, bodyEl, backdropEl;

  function buildScaffold() {
    // TASK (Dark Mode / Color Filter Audit): was `<i class="fas fa-comment-dots">`
    // (Font Awesome) -- an external icon-font dependency this project
    // doesn't otherwise rely on (the settings widget's icons are all
    // inline SVG), and if Font Awesome's stylesheet doesn't happen to be
    // loaded on a given page this renders as an empty box rather than a
    // chat icon. Replaced with an inline SVG at the same 24x24 size the
    // settings widget's own trigger icon uses, so the two are visually
    // consistent and neither depends on a page happening to load the
    // right external font.
    launcherBtn = el('button', { class: 'pcw-launcher-btn', type: 'button', title: 'Chat with us' }, [
      el('span', { 'aria-hidden': 'true', html: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"></path></svg>' }),
      (badgeEl = el('span', { class: 'pcw-badge' })),
      (activeDotEl = el('span', { class: 'pcw-active-dot' })),
    ]);

    headerTitleEl = el('h3', {}, 'Pet Center');
    headerSubEl = el('div', { class: 'pcw-sub' }, 'How can we help?');

    backdropEl = el('div', { class: 'pcw-backdrop' });
    backdropEl.addEventListener('click', (e) => { if (e.target === backdropEl) closePanel(); });

    const optionsBtn = el('button', { class: 'pcw-icon-btn', type: 'button', title: 'Options' }, el('span', { 'aria-hidden': 'true', html: ellipsisVerticalSvg }));
    optionsBtn.addEventListener('click', openOptionsSheet);

    panelEl = el('div', { class: 'pcw-panel' }, [
      el('div', { class: 'pcw-header' }, [
        el('div', {}, [headerTitleEl, headerSubEl]),
        el('div', { class: 'pcw-header-btns' }, [
          optionsBtn,
          el('button', { class: 'pcw-icon-btn pcw-header-close', type: 'button', title: 'Close' }),
        ]),
      ]),
      (bodyEl = el('div', { class: 'pcw-body' })),
      buildPoweredByFooter(),
    ]);

    const closeBtn = panelEl.querySelector('.pcw-header-close');
    closeBtn.innerHTML = timesSvg;
    closeBtn.addEventListener('click', closePanel);

    launcherBtn.addEventListener('click', togglePanel);

    document.body.appendChild(backdropEl);
    document.body.appendChild(launcherBtn);
    document.body.appendChild(panelEl);
    buildOptionsSheet();
  }

  function buildPoweredByFooter() {
    return el('div', { class: 'pcw-powered-by' }, 'Powered by Petcenterco LLC');
  }

  function togglePanel() {
    if (state.panelOpen) closePanel();
    else openPanel();
  }

  // ── Scroll lock (per Reusable-Bottom-Sheet-Component-Spec — do not
  //    substitute plain overflow:hidden, it doesn't lock scroll position and
  //    can visibly reflow behind the widget on iOS Safari / Chrome Android) ──
  let _pcwScrollLockY = 0;
  let _pcwScrollLockCount = 0;
  function pcwLockBodyScroll() {
    _pcwScrollLockCount++;
    if (_pcwScrollLockCount > 1) return;
    _pcwScrollLockY = window.scrollY || window.pageYOffset || 0;
    // TASK (Chat Widget Scroll Fix): confirmed via research (MDN's own
    // CSS Scroll Anchoring docs, plus multiple independent write-ups on
    // this exact position:fixed body-lock technique) that taking <body>
    // out of normal flow like this is a documented trigger for the
    // browser's scroll-anchoring feature to pick a NEW anchor element and
    // "helpfully" keep adjusting scroll position around it as layout
    // settles back to normal on unlock -- which lands wherever that
    // anchor's heuristic puts it, not necessarily back where the user
    // was. That matches the reported symptom precisely: it never happens
    // if the page was already at the top (nothing for an anchor to
    // "correct"), and when it does fire, it's not a stale-position bug
    // (which would at least be consistent with SOME prior state) but a
    // browser heuristic landing roughly mid-page. Disabling anchoring for
    // the duration of the lock removes the browser's incentive to touch
    // scroll position on its own at all -- the explicit scrollTo below
    // becomes the only thing moving it.
    document.body.style.overflowAnchor = 'none';
    document.body.style.position = 'fixed';
    document.body.style.top = (-_pcwScrollLockY) + 'px';
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
  }
  function pcwUnlockBodyScroll() {
    // TASK (Chat Widget Scroll Fix): this guard used to decrement FIRST
    // and check `> 0` after -- so a second, redundant call arriving after
    // the count had already reached 0 would compute Math.max(0, -1) = 0,
    // see `0 > 0` as false, and fall through to re-run the restore logic
    // a second time, using the SAME stale `_pcwScrollLockY` captured at
    // the original lock. If the user had scrolled around freely in the
    // meantime (the page is fully unlocked and scrollable at that point),
    // that stray second call would yank them back to wherever they were
    // when the chat was first opened -- matching exactly what was
    // reported ("stops the page at a certain position... closes it, it
    // will just scroll the page to a certain position"). Checking before
    // decrementing makes a call that arrives after the count is already 0
    // a true no-op.
    if (_pcwScrollLockCount <= 0) return;
    _pcwScrollLockCount--;
    if (_pcwScrollLockCount > 0) return;
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    document.body.style.width = '';
    // TASK (Chat Widget Scroll Fix): a style change doesn't force the
    // browser to finish layout before the next line of JS runs -- calling
    // scrollTo() immediately risks doing so against a transient, not-yet-
    // settled layout (the CSS-Tricks writeup on this exact technique flags
    // this ordering issue specifically). One rAF is enough to guarantee a
    // layout/paint has happened since the style change above.
    requestAnimationFrame(function () {
      window.scrollTo(0, _pcwScrollLockY);
      document.body.style.overflowAnchor = '';
    });
  }

  function pcwEnableDragToClose(sheetEl, handleEl, onClose) {
    let startY = 0, currentY = 0, dragging = false, sheetHeight = 0;
    function pointerDown(e) {
      dragging = true;
      startY = (e.touches ? e.touches[0].clientY : e.clientY);
      currentY = startY;
      sheetHeight = sheetEl.offsetHeight || 1;
      sheetEl.style.transition = 'none';
    }
    function pointerMove(e) {
      if (!dragging) return;
      currentY = (e.touches ? e.touches[0].clientY : e.clientY);
      const delta = Math.max(0, currentY - startY);
      sheetEl.style.transform = 'translateY(' + delta + 'px)';
    }
    function pointerUp() {
      if (!dragging) return;
      dragging = false;
      sheetEl.style.transition = '';
      const delta = Math.max(0, currentY - startY);
      if (delta > sheetHeight * 0.25) {
        sheetEl.style.transform = '';
        onClose();
      } else {
        sheetEl.style.transform = '';
      }
    }
    [handleEl, sheetEl].forEach((elm) => {
      if (!elm) return;
      elm.addEventListener('touchstart', pointerDown, { passive: true });
      elm.addEventListener('mousedown', (e) => { if (elm === handleEl) pointerDown(e); });
    });
    document.addEventListener('touchmove', pointerMove, { passive: true });
    document.addEventListener('mousemove', pointerMove);
    document.addEventListener('touchend', pointerUp);
    document.addEventListener('mouseup', pointerUp);
  }

  // ── Options bottom sheet (3-dot menu) ─────────────────────────────────
  let optionsSheetEl, optionsBackdropEl;
  const SOUND_PREF_KEY = 'pc_chat_sound_enabled';

  // ── Sound engine — synthesized tones via Web Audio API, no external audio
  //    files to host or load. Respects the "Play the sounds" toggle. ──
  let _pcwAudioCtx = null;
  function pcwGetAudioCtx() {
    if (!_pcwAudioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      _pcwAudioCtx = new Ctx();
    }
    // Browsers suspend AudioContext until a real user gesture resumes it —
    // every sound trigger in this widget happens as a direct result of a
    // click/tap/keypress, so resume() here is safe and near-instant.
    if (_pcwAudioCtx.state === 'suspended') _pcwAudioCtx.resume();
    return _pcwAudioCtx;
  }

  function pcwSoundsEnabled() {
    return localStorage.getItem(SOUND_PREF_KEY) !== '0'; // default ON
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
    } catch (e) { /* non-critical — never let a sound failure break a real action */ }
  }

  function pcwPlaySendSound() { pcwPlayTone(880, 90, 'sine', 0.07); }
  function pcwPlayReceiveSound() {
    // Two-note "ding-dong" so incoming messages are audibly distinct from
    // the single-note outgoing send sound.
    pcwPlayTone(660, 110, 'sine', 0.07);
    setTimeout(() => pcwPlayTone(880, 110, 'sine', 0.07), 90);
  }
  function pcwPlayDeleteSound() { pcwPlayTone(220, 140, 'triangle', 0.06); }
  function pcwPlayRecordStartSound() { pcwPlayTone(520, 70, 'square', 0.05); }
  function pcwPlayRecordStopSound() { pcwPlayTone(340, 70, 'square', 0.05); }


  // TASK-5A START (Password System Core)
  // ============================================
  // TASK 5a/5b: PASSWORD PANEL (per-chat password + remember-device)
  //
  // Endpoint names/actions match Task 5a/5b's own chat-password-auth.php
  // (set/strength/verify/revokeAllDevices/listDevices/revokeDevice),
  // called the same way every other endpoint in this file is called —
  // through this closure's own apiGet()/apiPost() (bare endpoint name,
  // CONFIG.apiBase prepended internally), keyed on state.chatId like
  // every other feature here. No sessionToken field exists anywhere in
  // this file's state or any apiPost/apiGet call — a prior draft of
  // this panel invented one before this file had actually been read;
  // that assumption is dropped here in favor of the real, observed
  // calling convention.
  //
  // A per-chat password only makes sense once a real chatId exists —
  // this row is built and shown the same as any other options-sheet
  // row, but its actions no-op with an inline message if state.chatId
  // is still null (e.g. options opened from the launcher before a
  // thread exists), rather than silently failing against an endpoint
  // call with an empty chatId.
  // ============================================
  // ------------------------------------------------------------------
  // Device model hint (standard User-Agent Client Hints JS API).
  // Chrome's User-Agent reduction freezes the Android model in the UA
  // string to "K", so the documented way to get a human-readable model
  // is navigator.userAgentData.getHighEntropyValues(['model']) (MDN /
  // Chrome / Microsoft guidance). Only called when the customer has
  // ticked "Remember this device" - never on page load, never in the
  // background - and used only to label that device in their own device
  // list. Resolves to null on browsers without the API (Firefox, Safari)
  // or if the browser declines to share it, in which case the server
  // falls back to its coarse "Browser on OS" label.
  // ------------------------------------------------------------------
  async function getDeviceModelHint() {
    try {
      if (navigator.userAgentData && typeof navigator.userAgentData.getHighEntropyValues === 'function') {
        const v = await navigator.userAgentData.getHighEntropyValues(['model']);
        return (v && typeof v.model === 'string' && v.model.trim()) ? v.model.trim() : null;
      }
    } catch (err) { /* browser declined - fall back silently */ }
    return null;
  }

  // ------------------------------------------------------------------
  // Hook for Task 3's AuthGate (not built yet): resolves true only if
  // this browser holds a valid, unexpired remember-device cookie for
  // this chat. AuthGate should call this BEFORE rendering its password
  // prompt and skip the prompt only on a true result. Fails CLOSED: any
  // error, missing chatId or non-success response resolves false, so a
  // failure here can only ever result in the customer being asked for
  // their password, never in a prompt being wrongly skipped.
  // ------------------------------------------------------------------
  async function checkRememberedDevice(chatId) {
    if (!chatId) return false;
    try {
      const json = await apiGet('chat-password-auth.php', { action: 'checkRememberedDevice', chatId: chatId });
      return !!(json && json.success && json.remembered === true);
    } catch (err) {
      dlog('remembered-device check failed: ' + err.message, 'error');
      return false;
    }
  }

  function buildPasswordPanel() {
    const panel = el('div', { class: 'pcw-password-panel' });

    const inputRow = el('div', { class: 'pcw-pw-input-row' });
    const input = el('input', { type: 'password', class: 'pcw-pw-input', placeholder: 'At least 12 characters', autocomplete: 'new-password' });
    const visBtn = el('button', { type: 'button', class: 'pcw-pw-visibility-btn', title: 'Show password' }, el('span', { 'aria-hidden': 'true', html: eyeSvg }));
    visBtn.addEventListener('click', () => {
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      visBtn.querySelector('span').innerHTML = showing ? eyeOpenSvg : eyeSlashSvg;
    });
    inputRow.appendChild(input);
    inputRow.appendChild(visBtn);

    const strengthTrack = el('div', { class: 'pcw-pw-strength-track' }, el('div', { class: 'pcw-pw-strength-fill' }));
    const strengthFill = strengthTrack.firstChild;
    const strengthLabel = el('span', { class: 'pcw-pw-strength-label' }, '\u00a0');

    let strengthDebounce = null;
    input.addEventListener('input', () => {
      clearTimeout(strengthDebounce);
      strengthDebounce = setTimeout(async () => {
        const val = input.value;
        if (!val) {
          strengthFill.className = 'pcw-pw-strength-fill';
          strengthLabel.textContent = '\u00a0';
          return;
        }
        try {
          const json = await apiPost('chat-password-auth.php?action=strength', { password: val });
          if (json.success) {
            strengthFill.className = 'pcw-pw-strength-fill score-' + json.strength.score;
            strengthLabel.textContent = json.strength.label;
          }
        } catch (err) { /* informational only — never blocks typing */ }
      }, 250);
    });

    // No id/for pairing here — found during a careful re-verification
    // pass that this was the ONLY hardcoded DOM id anywhere in this
    // entire file; every other control is wired via direct element
    // references instead, which also avoids a real collision risk if
    // PCChatWidget is ever instantiated more than once on the same
    // page (two instances would otherwise both emit the same id, and
    // a label's `for` would then bind to whichever came first in the
    // DOM). Clicking the label now toggles the checkbox directly.
    const rememberRow = el('div', { class: 'pcw-pw-remember-row' });
    const rememberCheckbox = el('input', { type: 'checkbox' });
    const rememberLabel = el('label', {}, 'Remember this device for 30 days');
    rememberLabel.style.cursor = 'pointer';
    rememberLabel.addEventListener('click', () => {
      rememberCheckbox.checked = !rememberCheckbox.checked;
    });
    rememberRow.appendChild(rememberCheckbox);
    rememberRow.appendChild(rememberLabel);

    const errorEl = el('p', { class: 'pcw-pw-error' });
    const submitBtn = el('button', { type: 'button', class: 'pcw-pw-submit-btn' }, 'Save Password');
    submitBtn.addEventListener('click', async () => {
      errorEl.textContent = '';
      if (!state.chatId) {
        errorEl.textContent = 'Start a chat first, then you can set a password on it.';
        return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';
      try {
        const setBody = {
          chatId: state.chatId,
          password: input.value,
          rememberDevice: rememberCheckbox.checked,
        };
        if (rememberCheckbox.checked) {
          const model = await getDeviceModelHint();
          if (model) setBody.deviceModel = model;
        }
        const json = await apiPost('chat-password-auth.php?action=set', setBody);
        if (!json.success) {
          errorEl.textContent = json.error || 'Could not save password.';
        } else {
          input.value = '';
          strengthFill.className = 'pcw-pw-strength-fill';
          strengthLabel.textContent = '\u00a0';
          if (deviceListLoaded) { deviceListLoaded = false; loadDeviceList(); }
          dlog('chat password set for ' + state.chatId);
        }
      } catch (err) {
        errorEl.textContent = 'Network error. Please try again.';
        dlog('password set failed: ' + err.message, 'error');
      }
      submitBtn.disabled = false;
      submitBtn.textContent = 'Save Password';
    });

    const revokeAllBtn = el('button', { type: 'button', class: 'pcw-pw-revoke-all-btn' }, 'Revoke All Remembered Devices');
    revokeAllBtn.addEventListener('click', async () => {
      if (!state.chatId) return;
      if (!window.confirm('Revoke access from every remembered device? You will need your password again on all of them.')) return;
      revokeAllBtn.disabled = true;
      try {
        const json = await apiPost('chat-password-auth.php?action=revokeAllDevices', { chatId: state.chatId });
        if (!json.success) {
          errorEl.textContent = json.error || 'Could not revoke devices.';
        } else if (deviceListLoaded) {
          deviceListLoaded = false;
          loadDeviceList();
        }
      } catch (err) {
        errorEl.textContent = 'Network error. Please try again.';
      }
      revokeAllBtn.disabled = false;
    });

    // TASK-5B START (Per-Device Management, additive)
    const deviceToggle = el('button', { type: 'button', class: 'pcw-device-list-toggle' }, [
      el('span', {}, 'Manage individual devices'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg }),
    ]);
    const deviceBody = el('div', { class: 'pcw-device-list-body' });
    const deviceEmpty = el('p', { class: 'pcw-device-empty' }, 'No remembered devices.');
    deviceEmpty.style.display = 'none';
    const deviceItemsEl = el('div', {});
    deviceBody.appendChild(deviceEmpty);
    deviceBody.appendChild(deviceItemsEl);

    let deviceListLoaded = false;
    deviceToggle.addEventListener('click', () => {
      const isOpen = deviceBody.classList.toggle('open');
      deviceToggle.querySelector('i').style.transform = isOpen ? 'rotate(180deg)' : '';
      if (isOpen && !deviceListLoaded) loadDeviceList();
    });

    async function loadDeviceList() {
      if (!state.chatId) return;
      try {
        const json = await apiGet('chat-password-auth.php', { action: 'listDevices', chatId: state.chatId });
        if (!json.success) return;
        deviceListLoaded = true;
        renderDeviceList(json.devices || []);
      } catch (err) { dlog('device list load failed: ' + err.message, 'error'); }
    }

    function renderDeviceList(devices) {
      deviceItemsEl.innerHTML = '';
      deviceEmpty.style.display = devices.length ? 'none' : 'block';
      devices.forEach(device => {
        const forgetBtn = el('button', { type: 'button', class: 'pcw-device-item-forget' }, 'Forget');
        const item = el('div', { class: 'pcw-device-item' }, [
          el('div', {}, [
            el('div', { class: 'pcw-device-item-label' }, device.label || 'Unknown device'),
            el('div', { class: 'pcw-device-item-meta' }, 'Last used ' + formatRelativeTime(device.last_used_at)),
          ]),
          forgetBtn,
        ]);
        forgetBtn.addEventListener('click', async () => {
          forgetBtn.disabled = true;
          forgetBtn.textContent = '...';
          try {
            const json = await apiPost('chat-password-auth.php?action=revokeDevice', { chatId: state.chatId, deviceId: device.id });
            if (json.success) {
              item.remove();
              deviceEmpty.style.display = deviceItemsEl.children.length ? 'none' : 'block';
            } else {
              forgetBtn.disabled = false;
              forgetBtn.textContent = 'Forget';
            }
          } catch (err) {
            forgetBtn.disabled = false;
            forgetBtn.textContent = 'Forget';
          }
        });
        deviceItemsEl.appendChild(item);
      });
    }

    function formatRelativeTime(dateString) {
      const then = new Date((dateString || '').replace(' ', 'T'));
      if (isNaN(then.getTime())) return dateString || 'recently';
      const diffMins = Math.floor((Date.now() - then.getTime()) / 60000);
      if (diffMins < 1) return 'just now';
      if (diffMins < 60) return diffMins + 'm ago';
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return diffHours + 'h ago';
      const diffDays = Math.floor(diffHours / 24);
      if (diffDays < 30) return diffDays + 'd ago';
      return then.toLocaleDateString();
    }
    // TASK-5B END (Per-Device Management)

    panel.appendChild(inputRow);
    panel.appendChild(strengthTrack);
    panel.appendChild(strengthLabel);
    panel.appendChild(rememberRow);
    panel.appendChild(submitBtn);
    panel.appendChild(errorEl);
    panel.appendChild(revokeAllBtn);
    panel.appendChild(deviceToggle);
    panel.appendChild(deviceBody);
    return panel;
  }
  // TASK-5A END (Password System Core)

  function buildOptionsSheet() {
    optionsBackdropEl = el('div', { class: 'pcw-sheet-backdrop' });
    const handle = el('div', { class: 'pcw-sheet-handle' });
    const closeBtn = el('button', { class: 'pcw-sheet-close', type: 'button', title: 'Close' }, '\u00d7');

    const soundEnabled = localStorage.getItem(SOUND_PREF_KEY) !== '0'; // default ON
    const soundToggle = el('button', { type: 'button', class: 'pcw-toggle-switch' + (soundEnabled ? ' on' : '') });
    soundToggle.addEventListener('click', () => {
      soundToggle.classList.toggle('on');
      const nowOn = soundToggle.classList.contains('on');
      localStorage.setItem(SOUND_PREF_KEY, nowOn ? '1' : '0');
    });

    const soundRow = el('div', { class: 'pcw-option-row' }, [
      el('div', { class: 'pcw-option-icon' }, el('span', { 'aria-hidden': 'true', html: bellSvg })),
      el('div', { class: 'pcw-option-label' }, 'Play the sounds'),
      soundToggle,
    ]);

    const transcriptRow = el('div', { class: 'pcw-option-row pcw-option-clickable' }, [
      el('div', { class: 'pcw-option-icon' }, el('span', { 'aria-hidden': 'true', html: downloadSvg })),
      el('div', { class: 'pcw-option-label' }, 'Download transcript'),
    ]);
    transcriptRow.addEventListener('click', downloadTranscript);

    const accessibilityRow = el('div', { class: 'pcw-option-row pcw-option-clickable' }, [
      el('div', { class: 'pcw-option-icon' }, el('span', { 'aria-hidden': 'true', html: universalAccessSvg })),
      el('div', { class: 'pcw-option-label' }, 'Accessibility'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-option-chevron' }),
    ]);
    const accessibilityPanel = el('div', { class: 'pcw-accessibility-panel' });

    // Each toggle applies a class to panelEl ONLY — never document.body or
    // any element outside the widget. These are genuinely scoped display
    // preferences for the chat UI itself, not page-wide accessibility
    // settings (which would require touching the host site's own markup,
    // something a third-party widget script has no business doing).
    const A11Y_OPTIONS = [
      { key: 'largeText',  icon: 'fa-text-height',  title: 'Larger text',         panelClass: 'pcw-a11y-large-text' },
      { key: 'contrast',   icon: 'fa-adjust',        title: 'High contrast',       panelClass: 'pcw-a11y-high-contrast' },
      { key: 'srHints',    icon: 'fa-volume-up',     title: 'Screen reader hints', panelClass: null }, // handled specially — sets aria-live, not a visual class
      { key: 'reduceMotion', icon: 'fa-hand-pointer', title: 'Reduce motion',      panelClass: 'pcw-a11y-reduce-motion' },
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
      applyA11yPref(opt, isOn); // apply saved state immediately on build, not just on click
      const btn = el('button', { type: 'button', class: 'pcw-a11y-icon-btn' + (isOn ? ' active' : ''), title: opt.title, 'aria-pressed': isOn ? 'true' : 'false' }, el('span', { 'aria-hidden': 'true', html: a11yIconSvg(opt.icon) }));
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
    });

    // TASK-3 START — PIN Protection section in options panel
    const pinRow = el('div', { class: 'pcw-option-row pcw-option-clickable' }, [
      el('div', { class: 'pcw-option-icon' }, el('span', { 'aria-hidden': 'true', html: lockSvg })),
      el('div', { class: 'pcw-option-label' }, 'PIN Protection'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-option-chevron' }),
    ]);
    const pinPanel = el('div', { class: 'pcw-pin-panel' });

    // Load current PIN status for this thread to show "Set PIN" vs "Change/Remove PIN"
    async function loadPinStatus() {
      try {
        const json = await apiPost('chat-pin-manage.php', { action: 'status' });
        if (json.success && json.authTier) {
          renderPinPanel(json.authTier);
        }
      } catch (err) {
        dlog('pin status load failed: ' + err.message, 'error');
      }
    }

    function renderPinPanel(authTier) {
      pinPanel.innerHTML = '';
      if (authTier === 'none') {
        // No PIN set — show "Set PIN" form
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
          try {
            const json = await apiPost('chat-pin-manage.php', { action: 'set', newPin: pin });
            if (json.success) {
              msgEl.textContent = 'PIN set successfully.'; msgEl.className = 'pcw-pin-msg success';
              loadPinStatus(); // re-render to show change/remove
            } else {
              msgEl.textContent = json.error || 'Failed to set PIN.'; msgEl.className = 'pcw-pin-msg error';
            }
          } catch (err) { msgEl.textContent = 'Network error.'; msgEl.className = 'pcw-pin-msg error'; }
        });
        pinPanel.append(newPinInput, confirmPinInput, msgEl, actions);
      } else if (authTier === 'pin') {
        // PIN exists — show "Change/Remove PIN" form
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
          try {
            const json = await apiPost('chat-pin-manage.php', { action: 'change', currentPin: curr, newPin: pin });
            if (json.success) {
              msgEl.textContent = 'PIN changed successfully.'; msgEl.className = 'pcw-pin-msg success';
              loadPinStatus();
            } else {
              msgEl.textContent = json.error || 'Failed to change PIN.'; msgEl.className = 'pcw-pin-msg error';
            }
          } catch (err) { msgEl.textContent = 'Network error.'; msgEl.className = 'pcw-pin-msg error'; }
        });
        actions.querySelector('.pcw-pin-remove').addEventListener('click', async () => {
          const curr = currPinInput.value.trim();
          if (!/^\d{6}$/.test(curr)) { msgEl.textContent = 'Enter your current PIN to remove it.'; msgEl.className = 'pcw-pin-msg error'; return; }
          if (!confirm('Remove PIN protection from this chat? Anyone with your email or chat ID will be able to reopen it.')) return;
          try {
            const json = await apiPost('chat-pin-manage.php', { action: 'remove', currentPin: curr });
            if (json.success) {
              msgEl.textContent = 'PIN removed.'; msgEl.className = 'pcw-pin-msg success';
              loadPinStatus();
            } else {
              msgEl.textContent = json.error || 'Failed to remove PIN.'; msgEl.className = 'pcw-pin-msg error';
            }
          } catch (err) { msgEl.textContent = 'Network error.'; msgEl.className = 'pcw-pin-msg error'; }
        });
        pinPanel.append(currPinInput, newPinInput, confirmPinInput, msgEl, actions);
      }
    }

    pinRow.addEventListener('click', () => {
      const isOpen = pinPanel.classList.toggle('open');
      pinRow.classList.toggle('open', isOpen);
      if (isOpen) loadPinStatus();
    });
    // TASK-3 END

    const endSessionRow = el('div', { class: 'pcw-option-row pcw-option-clickable' }, [
      el('div', { class: 'pcw-option-icon', style: 'background:rgba(239,68,68,0.15);color:#ef4444;' }, el('span', { 'aria-hidden': 'true', html: rotateLeftSvg })),
      el('div', { class: 'pcw-option-label' }, 'End chat session'),
    ]);
    endSessionRow.addEventListener('click', endChatSession);

    // TASK-4 START (Lock Toggle — options-panel section, appended after
    // Task 3's PIN-setup section per the options-panel section contract.
    // NOTE (updated by Task 3 during merge): Task 3's section is now
    // merged in directly above this row, exactly where Task 4's own
    // comment anticipated it would land — Task 4's row build itself is
    // unchanged, only this comment was corrected for accuracy.)
    const lockRow = buildLockRow();
    const lockDelayPanel = buildLockDelayPanel();
    // TASK-4 END (Lock Toggle — row build)

    // TASK-5A START (Password System Core) — reuses the exact
    // pcw-option-row + expand-panel pattern accessibilityRow/
    // accessibilityPanel establishes just above, rather than a second
    // visual language for one more settings row.
    // MERGE POSITION (open item from the task contract, which only orders
    // Task 3 before Task 4 and says nothing about Task 5a): recommended
    // order in the body array below is  ...existing rows, Task 3 PIN,
    // Task 4 Lock Toggle, THIS password row/panel, endSessionRow (always
    // last, it is not a feature section). Password is the strongest auth
    // tier, so it reads naturally after PIN and Lock. Whoever merges
    // Task 3/4 should confirm or override this.
    const passwordRow = el('div', { class: 'pcw-option-row pcw-option-clickable' }, [
      el('div', { class: 'pcw-option-icon' }, el('span', { 'aria-hidden': 'true', html: lockSvg })),
      el('div', { class: 'pcw-option-label' }, 'Password Protection'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-option-chevron' }),
    ]);
    const passwordPanel = buildPasswordPanel();
    passwordRow.addEventListener('click', () => {
      const isOpen = passwordPanel.classList.toggle('open');
      passwordRow.classList.toggle('open', isOpen);
    });
    // TASK-5A END (Password System Core)

    // AP4-TASK-3 START — Chat Language Preference re-picker.
    // Own self-contained section (own row + own expandable sub-panel),
    // appended after Task 4's Lock Toggle section, per the shared
    // options-panel structural contract: each feature gets its own
    // heading/anchor block and settings row, appended, never interleaved
    // with PIN's or Lock's. Nothing above this line in buildOptionsSheet()
    // was touched or reordered.
    // This changes an ALREADY-OPEN thread's stored language — it calls
    // chat-update-language.php, a new small endpoint, since chat-start.php
    // only ever runs from the pre-chat gate before a thread/session exists.
    const languageRow = el('div', { class: 'pcw-option-row pcw-option-clickable' }, [
      el('div', { class: 'pcw-option-icon' }, el('span', { 'aria-hidden': 'true', html: languageSvg })),
      el('div', { class: 'pcw-option-label' }, 'Chat language'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-option-chevron' }),
    ]);
    const languagePanel = el('div', { class: 'pcw-accessibility-panel ap4-lang-panel', style: 'flex-direction:column;align-items:stretch;gap:10px;' });

    let optionsSelectedLanguage = state.preferredLanguage || resolveDefaultLanguage();
    const optLangDropdownWrap = el('div', { class: 'pcw-dropdown' });
    const optLangDropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger has-value' }, [
      el('span', { class: 'pcw-dropdown-label' }, SUPPORTED_LANGUAGES[optionsSelectedLanguage] || SUPPORTED_LANGUAGES[DEFAULT_LANGUAGE]),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-dropdown-chevron' }),
    ]);
    const optLangDropdownList = el('div', { class: 'pcw-dropdown-list' });
    const langSavedMsg = el('div', { class: 'pcw-field-hint', style: 'display:none;color:#10b981;' }, 'Language updated.');
    const langErrorMsg = el('div', { class: 'pcw-field-hint', style: 'display:none;color:#ef4444;' }, 'Could not update language. Please try again.');

    Object.keys(SUPPORTED_LANGUAGES).forEach(code => {
      const nativeName = SUPPORTED_LANGUAGES[code];
      const item = el('div', {
        class: 'pcw-dropdown-item' + (code === optionsSelectedLanguage ? ' selected' : ''),
        'data-value': code,
      }, [
        el('span', { class: 'pcw-dropdown-item-label' }, nativeName),
        el('span', { class: 'pcw-dropdown-item-radio' }),
      ]);
      item.addEventListener('click', async () => {
        optionsSelectedLanguage = code;
        localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
        optLangDropdownTrigger.querySelector('.pcw-dropdown-label').textContent = nativeName;
        optLangDropdownList.querySelectorAll('.pcw-dropdown-item').forEach(i => {
          i.classList.toggle('selected', i.dataset.value === code);
        });
        closeOptLangDropdown();
        langSavedMsg.style.display = 'none';
        langErrorMsg.style.display = 'none';

        // Persist immediately to the DB against this thread — language must
        // survive as a permanent record, not just live in this browser.
        // apiPost() (see its own TASK-1 comment above) auto-attaches
        // state.sessionToken to this call — no manual token handling needed
        // here, same as pinManageCall() above relies on the same mechanism.
        if (state.chatId) {
          try {
            const json = await apiPost('chat-update-language.php', { chatId: state.chatId, preferredLanguage: code });
            if (json.success) {
              state.preferredLanguage = code;
              langSavedMsg.style.display = 'block';
              dlog('chat language updated to ' + code);
            } else {
              langErrorMsg.style.display = 'block';
              dlog('chat language update failed: ' + (json.error || 'unknown'), 'error');
            }
          } catch (e) {
            langErrorMsg.style.display = 'block';
            dlog('chat language update network error: ' + e.message, 'error');
          }
        } else {
          // No thread open yet (options panel reachable before pre-chat gate
          // in some entry points) — nothing to persist to yet; the pre-chat
          // gate will pick up this same LANGUAGE_STORAGE_KEY value next.
          langSavedMsg.style.display = 'block';
        }
      });
      optLangDropdownList.appendChild(item);
    });

    let optLangDropdownOpen = false;
    function openOptLangDropdown() {
      optLangDropdownOpen = true;
      optLangDropdownList.classList.add('open');
      optLangDropdownTrigger.classList.add('open');
    }
    function closeOptLangDropdown() {
      optLangDropdownOpen = false;
      optLangDropdownList.classList.remove('open');
      optLangDropdownTrigger.classList.remove('open');
    }
    optLangDropdownTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      optLangDropdownOpen ? closeOptLangDropdown() : openOptLangDropdown();
    });
    document.addEventListener('click', closeOptLangDropdown);

    optLangDropdownWrap.appendChild(optLangDropdownTrigger);
    optLangDropdownWrap.appendChild(optLangDropdownList);

    // Notice text — directly under the picker, exact verbatim wording
    // required by the task, never rewritten or paraphrased.
    const langNotice = el('div', { class: 'pcw-field-hint' },
      'We always try our absolute best to provide ease of communications to our user\'s of all nationality, ' +
      'however on some occasions during peak hours we might have mostly English speaking customer care on standby ' +
      'whom might be able to chat with your selected language only through text(via our auto-translate) and not verbally.'
    );

    languagePanel.appendChild(optLangDropdownWrap);
    languagePanel.appendChild(langSavedMsg);
    languagePanel.appendChild(langErrorMsg);
    languagePanel.appendChild(langNotice);

    languageRow.addEventListener('click', () => {
      const isOpen = languagePanel.classList.toggle('open');
      languageRow.classList.toggle('open', isOpen);
    });
    // AP4-TASK-3 END

    const body = el('div', { class: 'pcw-sheet-body' }, [
      soundRow, transcriptRow, accessibilityRow, accessibilityPanel,
      pinRow, pinPanel, // TASK-3 — PIN Protection section
      lockRow, lockDelayPanel, // TASK-4 — Lock Toggle section
      passwordRow, passwordPanel, // TASK-5A — Password Protection section
      languageRow, languagePanel, // AP4-TASK-3 — Chat Language Preference section
      endSessionRow,
    ]);

    optionsSheetEl = el('div', { class: 'pcw-options-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Chat options' }, [
      handle,
      el('div', { class: 'pcw-sheet-header' }, [el('h3', {}, 'Options'), closeBtn]),
      body,
    ]);

    closeBtn.addEventListener('click', closeOptionsSheet);
    optionsBackdropEl.addEventListener('click', (e) => { if (e.target === optionsBackdropEl) closeOptionsSheet(); });
    pcwEnableDragToClose(optionsSheetEl, handle, closeOptionsSheet);

    panelEl.appendChild(optionsBackdropEl);
    panelEl.appendChild(optionsSheetEl);
  }

  function openOptionsSheet() {
    optionsSheetEl.classList.add('open');
    optionsBackdropEl.classList.add('show');
    pcwLockBodyScroll();
  }
  function closeOptionsSheet() {
    optionsSheetEl.classList.remove('open');
    optionsBackdropEl.classList.remove('show');
    pcwUnlockBodyScroll();
  }

  // ============================================
  // TASK-4 START — LOCK TOGGLE (Live Chat Security & Session Overhaul, Task 4)
  //
  // While a chat is open, the customer can opt to have this conversation
  // require their PIN again after the widget is closed. Two independent
  // settings live in this section: a delay (how long after close before
  // it locks) and a separate "lock immediately" switch with no delay.
  //
  // Identity: this file has no persistent "principal"/account concept —
  // only a per-thread state.chatId. Task 3's real PIN/AuthGate contract
  // was described (in Admin-Project-1-Worker-Task-Assignments.md) as
  // keying on a principalId; absent that file, state.chatId is used here
  // as the principal for this feature, matching this row's own "Lock
  // THIS CONVERSATION" wording (it's a per-thread lock, not an account-
  // wide one). Swap for Task 3's real principal concept at integration
  // if it turns out to differ.
  //
  // Contract calls: all requests go through this file's own apiGet()/
  // apiPost() (CONFIG.apiBase + endpoint) — the same helpers every other
  // feature in this widget already uses. This file has no session-token
  // field to attach (see Task-4-Completion.md, Contract Deviations, for
  // why that's a deliberate departure from the Worker-Sync-Notice).
  //
  // Fade-only transition (Design System Section 8, fadeIn 0.3s
  // cubic-bezier(0.4,0,0.2,1)) is used for the locked overlay only — see
  // .pcw-locked-overlay in STYLE. Everything else in this section reuses
  // .pcw-toggle-switch / .pcw-option-row exactly as shipped elsewhere in
  // this sheet, intentionally NOT introducing the Design System's Navy
  // toggle-switch pattern (see completion file for why).
  // ============================================

  const LOCK_PREF_KEY = 'pc_chat_lock_prefs'; // local mirror of server prefs, for instant UI on reopen before the server round-trip resolves
  const LOCK_DELAY_OPTIONS_SECONDS = [60, 300, 900]; // 1 / 5 / 15 min

  function loadLocalLockPrefs() {
    try { return JSON.parse(localStorage.getItem(LOCK_PREF_KEY)) || { enabled: false, mode: 'delay', delaySeconds: 300 }; }
    catch (e) { return { enabled: false, mode: 'delay', delaySeconds: 300 }; }
  }
  function saveLocalLockPrefs(prefs) {
    localStorage.setItem(LOCK_PREF_KEY, JSON.stringify(prefs));
  }

  let lockToggleEl, lockImmediateToggleEl, lockCountdownEl, lockDelayPanelRef, lockDescEl;
  const LOCK_DESC_DEFAULT = 'Requires your PIN to reopen this chat after it\'s closed.';
  let lockNoticeTimer = null;

  // TASK-4 FIX: show a short message in the lock row's description line
  // (amber), then restore the normal text after a few seconds.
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

  function buildLockRow() {
    const prefs = loadLocalLockPrefs();

    lockToggleEl = el('button', { type: 'button', class: 'pcw-toggle-switch' + (prefs.enabled ? ' on' : '') });
    // TASK-4 FIX: keep a reference to the description line so a server
    // refusal (e.g. "set a PIN first") can be shown right where the customer
    // is looking, then restored to the normal text.
    lockDescEl = el('div', { class: 'pcw-lock-desc' }, LOCK_DESC_DEFAULT);
    lockToggleEl.addEventListener('click', async () => {
      // TASK-4 FIX: the server keys the preference on the thread id, so
      // before a chat exists there is nothing to attach it to. The old code
      // flipped the switch anyway and only mirrored it into localStorage,
      // leaving a lock the server never knew about. Refuse up front instead.
      if (!state.chatId) {
        pcwLockShowNotice('Start a chat first, then you can lock it.');
        return;
      }
      lockToggleEl.classList.toggle('on');
      const nowOn = lockToggleEl.classList.contains('on');
      const before = loadLocalLockPrefs();
      const p = Object.assign({}, before, { enabled: nowOn });
      saveLocalLockPrefs(p);
      pcwSyncLockDelayPanelVisibility();
      dlog('lock toggle: enabled = ' + nowOn);
      // Wait for the server's verdict; it refuses to enable a lock when no
      // PIN exists (that would lock the customer out of their own chat).
      const json = await persistLockPrefs(p);
      if (json && json.success === false) {
        saveLocalLockPrefs(before); // roll the local mirror back
        lockToggleEl.classList.toggle('on', before.enabled); // roll the switch back
        pcwSyncLockDelayPanelVisibility();
        pcwLockShowNotice(json.error || 'Could not change the lock setting. Please try again.');
      }
    });

    return el('div', { class: 'pcw-option-row' }, [
      // Distinct icon: Task 3's PIN row already uses fa-lock right above this row
      el('div', { class: 'pcw-option-icon' }, el('span', { 'aria-hidden': 'true', html: hourglassHalfSvg })),
      el('div', {}, [
        el('div', { class: 'pcw-option-label' }, 'Lock this conversation'),
        lockDescEl,
      ]),
      lockToggleEl,
    ]);
  }

  function buildLockDelayPanel() {
    const prefs = loadLocalLockPrefs();
    lockDelayPanelRef = el('div', { class: 'pcw-lock-delay-panel' + (prefs.enabled ? ' open' : '') });

    // "Lock immediately" is its own row inside this panel, mutually
    // exclusive with the delay chips beneath it (task spec: "a separate
    // immediate/aggressive option", not a 0-second entry in the delay list)
    lockImmediateToggleEl = el('button', { type: 'button', class: 'pcw-toggle-switch' + (prefs.mode === 'immediate' ? ' on' : '') });
    const immediateRow = el('div', { class: 'pcw-option-row', style: 'border-bottom:none;padding:6px 4px;' }, [
      el('div', { class: 'pcw-option-icon', style: 'width:28px;height:28px;font-size:12px;' }, el('span', { 'aria-hidden': 'true', html: boltSvg })),
      el('div', {}, [
        el('div', { class: 'pcw-option-label', style: 'font-size:12.5px;' }, 'Lock immediately'),
        el('div', { class: 'pcw-lock-desc' }, 'No delay \u2014 locks the instant the chat is closed.'),
      ]),
      lockImmediateToggleEl,
    ]);

    const chipsRow = el('div', { class: 'pcw-lock-delay-chips', style: 'display:flex;gap:8px;flex-wrap:wrap;padding:2px 4px 4px;' });
    LOCK_DELAY_OPTIONS_SECONDS.forEach((secs) => {
      const chip = el('button', {
        type: 'button',
        class: 'pcw-lock-delay-chip' + (prefs.delaySeconds === secs && prefs.mode !== 'immediate' ? ' selected' : ''),
      }, secs < 60 ? secs + 's' : Math.round(secs / 60) + ' min');
      chip.addEventListener('click', () => {
        chipsRow.querySelectorAll('.pcw-lock-delay-chip').forEach((c) => c.classList.remove('selected'));
        chip.classList.add('selected');
        const p = loadLocalLockPrefs();
        p.delaySeconds = secs;
        p.mode = 'delay';
        saveLocalLockPrefs(p);
        persistLockPrefs(p);
      });
      chipsRow.appendChild(chip);
    });

    lockCountdownEl = el('div', { class: 'pcw-lock-countdown' });

    lockImmediateToggleEl.addEventListener('click', async () => {
      if (!state.chatId) { pcwLockShowNotice('Start a chat first.'); return; }
      lockImmediateToggleEl.classList.toggle('on');
      const nowImmediate = lockImmediateToggleEl.classList.contains('on');
      const p = loadLocalLockPrefs();
      p.mode = nowImmediate ? 'immediate' : 'delay';
      saveLocalLockPrefs(p);
      // Update chip selection visual
      chipsRow.querySelectorAll('.pcw-lock-delay-chip').forEach((c) => c.classList.remove('selected'));
      if (!nowImmediate) {
        const idx = LOCK_DELAY_OPTIONS_SECONDS.indexOf(p.delaySeconds);
        if (idx >= 0) chipsRow.children[idx].classList.add('selected');
      }
      await persistLockPrefs(p);
    });

    lockDelayPanelRef.append(immediateRow, chipsRow, lockCountdownEl);
    return lockDelayPanelRef;
  }

  function pcwSyncLockDelayPanelVisibility() {
    if (!lockDelayPanelRef) return;
    const prefs = loadLocalLockPrefs();
    if (prefs.enabled) lockDelayPanelRef.classList.add('open');
    else lockDelayPanelRef.classList.remove('open');
  }

  async function persistLockPrefs(prefs) {
    if (!state.chatId) return { success: false, error: 'No active chat.' };
    return await apiPost('chat-lock.php', { action: 'set_preference', principalId: state.chatId, prefs });
  }

  async function loadServerLockPrefs() {
    if (!state.chatId) return null;
    try {
      const json = await apiPost('chat-lock.php', { action: 'get_preference', principalId: state.chatId });
      return (json && json.prefs) || null;
    } catch (err) {
      dlog('lock prefs load failed: ' + err.message, 'error');
      return null;
    }
  }

  async function pcwLockSyncFromServer() {
    const serverPrefs = await loadServerLockPrefs();
    if (!serverPrefs) return;
    saveLocalLockPrefs(serverPrefs);
    if (!lockToggleEl || !lockImmediateToggleEl || !lockDelayPanelRef) return;
    lockToggleEl.classList.toggle('on', serverPrefs.enabled);
    lockImmediateToggleEl.classList.toggle('on', serverPrefs.mode === 'immediate');
    pcwSyncLockDelayPanelVisibility();
    const chipsRow = lockDelayPanelRef.querySelector('.pcw-lock-delay-chips');
    if (chipsRow) {
      chipsRow.style.display = serverPrefs.mode === 'immediate' ? 'none' : 'flex';
      chipsRow.querySelectorAll('.pcw-lock-delay-chip').forEach((chip, i) => {
        chip.classList.toggle('selected', LOCK_DELAY_OPTIONS_SECONDS[i] === serverPrefs.delaySeconds && serverPrefs.mode !== 'immediate');
      });
    }
  }

  async function pcwLockBackgroundCheck() {
    if (state.panelOpen) return;
    const prefs = loadLocalLockPrefs();
    if (!prefs.enabled || prefs.mode === 'immediate' || !state.chatId) return;
    try {
      await apiPost('chat-lock.php', { action: 'check_lock', principalId: state.chatId });
    } catch (err) {
      dlog('lock background check failed: ' + err.message, 'error');
    }
  }

  function pcwLockOnPanelClosed() {
    const prefs = loadLocalLockPrefs();
    if (!prefs.enabled || !state.chatId) return;
    apiPost('chat-lock.php', { action: 'panel_closed', principalId: state.chatId }).catch(() => {});
    if (prefs.mode === 'immediate' || !lockCountdownEl) return;
    let remaining = prefs.delaySeconds;
    lockCountdownEl.style.display = 'block';
    lockCountdownEl.textContent = 'Locking in ' + remaining + 's';
    if (window._pcwLockCountdownTimer) clearInterval(window._pcwLockCountdownTimer);
    window._pcwLockCountdownTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(window._pcwLockCountdownTimer);
        lockCountdownEl.style.display = 'none';
        return;
      }
      lockCountdownEl.textContent = 'Locking in ' + remaining + 's';
    }, 1000);
  }

  async function pcwLockCheckOnPanelOpen(chatIdOverride) {
    const principalId = chatIdOverride || state.chatId || localStorage.getItem(CONFIG.storageKeyChatId);
    const prefs = loadLocalLockPrefs();
    if (!prefs.enabled || !principalId) return;
    let locked = false;
    try {
      const json = await apiPost('chat-lock.php', { action: 'check_lock', principalId });
      locked = !!(json && json.locked);
    } catch (err) {
      dlog('lock check failed: ' + err.message, 'error');
    }
    /* TASK-4 SYNC FIX — don't fire panel_opened when locked: locking already
       invalidated every token, so this token-gated call can only 401, and
       clearing the idle clock is meaningless while the lock stands. When not
       locked it resets the idle clock for this open session (check_lock has
       already read panel_closed_at by now — the race the completion doc
       fixed by sequencing these two calls). */
    if (!locked) apiPost('chat-lock.php', { action: 'panel_opened', principalId }).catch(() => {});
    if (locked) pcwShowLockedOverlay(principalId);
  }

  let lockPollCheckBusy = false;
  async function pcwLockOnPollRejected() {
    if (!state.panelOpen || !state.chatId || lockPollCheckBusy) return;
    if (lockedOverlayEl && lockedOverlayEl.classList.contains('show')) return;
    if (!loadLocalLockPrefs().enabled) return;
    lockPollCheckBusy = true;
    try {
      const json = await apiPost('chat-lock.php', { action: 'check_lock', principalId: state.chatId });
      if (json && json.locked) pcwShowLockedOverlay();
    } catch (err) {
      dlog('lock poll-reject check failed: ' + err.message, 'error');
    }
    lockPollCheckBusy = false;
  }

  // ============================================
  // TASK-4 START — Locked overlay + idle clock + background poll integration
  // ============================================
  let lockedOverlayEl;

  function pcwShowLockedOverlay(principalIdOverride) {
    if (lockedOverlayEl) return; // already showing (built with this thread's principal — the overlay blocks any in-panel thread switch)
    /* TASK-4 SYNC FIX — thread the principal through from the check that
       found the lock. pcwLockCheckOnPanelOpen() may resolve the chatId from
       localStorage while resumeStoredChat() is still async, so state.chatId
       can be null here; the old code read state.chatId directly and built a
       gate (and unlock call) against a null principal on that path. */
    const lockedPrincipalId = principalIdOverride || state.chatId;
    // Build the overlay DOM (fade-in via CSS class)
    lockedOverlayEl = el('div', { class: 'pcw-locked-overlay' }, [
      el('button', { class: 'pcw-locked-close', type: 'button', title: 'Close (returns to launcher)' }, '\u00d7'),
      el('h4', {}, 'This conversation is locked'),
      el('p', {}, 'Enter your PIN to unlock and continue.'),
      el('div', { class: 'pcw-locked-gate' }, pcwRenderAuthGate({
        tier: 'pin',
        principalId: lockedPrincipalId,
        /* TASK-4 SYNC FIX — completion-doc design (Task-4 Block 3 + Task-3
           §B2): the gate verifies against chat-lock.php's `unlock` action,
           which clears the server `locked` flag and reissues a fresh token
           (locking invalidated the old one). The previous code passed no
           `verify`, so the gate first posted the PIN to chat-start.php
           (issuing a resume token) and only then did pcwDoUnlock() post it
           AGAIN to chat-lock.php — a double verification whose first leg
           also dead-ended the button on a wrong PIN (see pcwRenderAuthGate).
           onVerifySuccess below is pcwUpdateSessionToken(json.sessionToken)
           from the Task-3 doc, inlined the same way openLiveThread() does. */
        verify: (pin) => apiPost('chat-lock.php', { action: 'unlock', principalId: lockedPrincipalId, secret: pin }),
        onVerifySuccess: (pin, json) => {
          if (json && json.sessionToken) {
            state.sessionToken = json.sessionToken;
            localStorage.setItem(CONFIG.storageKeyToken, json.sessionToken);
          }
          pcwHideLockedOverlay(); // fade out — CSS .show transition, Task 4 fade requirement
          // Reconcile the local lock-pref mirror with the server (token is
          // fresh now, so the token-gated get_preference will pass).
          apiPost('chat-lock.php', { action: 'get_preference', principalId: lockedPrincipalId })
            .then(prefsJson => {
              if (prefsJson && prefsJson.success) saveLocalLockPrefs(prefsJson.prefs);
              pcwSyncLockDelayPanelVisibility();
            })
            .catch(() => {});
        },
        onVerifyFail: (errMsg, throttled, delaySeconds) => {
          // Show error in the overlay's gate area (gate button is re-enabled by pcwRenderAuthGate, so retry works)
          const errEl = lockedOverlayEl.querySelector('.pcw-unlock-err');
          if (errEl) errEl.textContent = errMsg;
          if (throttled && delaySeconds) {
            const mins = Math.ceil(delaySeconds / 60);
            if (errEl) errEl.textContent += ' Please wait ' + mins + ' minute' + (mins > 1 ? 's' : '') + ' before trying again.';
          }
        },
      })),
      el('div', { class: 'pcw-unlock-err' }),
    ]);
    lockedOverlayEl.querySelector('.pcw-locked-close').addEventListener('click', () => {
      /* TASK-4 SYNC FIX — close the panel (completion-doc behavior). The old
         handler called stopPolling()+renderLauncher(), but renderLauncher()
         only clears bodyEl — this overlay is a panelEl child, so it stayed
         visible on top of the launcher with the panel still open: trapped.
         closePanel() hides the whole panel; reopening re-runs the lock
         check and this same overlay (still .show) greets the customer. */
      closePanel();
    });
    // Mount at the top of the panel (above messages/composer)
    panelEl.insertBefore(lockedOverlayEl, panelEl.firstChild);
    // Force reflow then add .show for CSS fade-in
    requestAnimationFrame(() => lockedOverlayEl.classList.add('show'));
  }

  function pcwHideLockedOverlay() {
    if (!lockedOverlayEl) return;
    lockedOverlayEl.classList.remove('show');
    // Wait for fade-out transition to finish before removing from DOM
    setTimeout(() => {
      if (lockedOverlayEl && lockedOverlayEl.parentNode) lockedOverlayEl.parentNode.removeChild(lockedOverlayEl);
      lockedOverlayEl = null;
    }, 300); // matches CSS transition duration
  }

  /* TASK-4 SYNC FIX — pcwDoUnlock() removed: its unlock call + token persist
     + overlay hide now live in pcwShowLockedOverlay()'s gate `verify` /
     onVerifySuccess (single chat-lock.php verification; see there). Keeping
     both paths meant the PIN was verified twice (chat-start.php, then
     chat-lock.php) for every unlock. */

  // INTEGRATOR FIX (Task 4 sync): Removed duplicate wrapper/timer implementation.
  // The completion-document approach (hooks in openPanel/closePanel/openLiveThread/pollOnce
  // calling pcwLockCheckOnPanelOpen/pcwLockOnPanelClosed/pcwLockSyncFromServer/
  // pcwLockBackgroundCheck/pcwLockOnPollRejected) is now the single source of truth.
  // The previous wrapper (`openLiveThread`/`stopPolling` monkey-patches) and setInterval
  // timer (`pcwStartLockIdleChecker`) caused duplicate API calls (panel_closed fired twice,
  // lock checked twice on open, background check ran on both timer AND poll).
  // TASK-4 END — Locked overlay + idle clock + background poll integration
  // TASK-4 END — LOCK TOGGLE (Live Chat Security & Session Overhaul, Task 4)

  // ── Download transcript as .txt ─────────────────────────────────────
  async function downloadTranscript() {
    if (!state.chatId) {
      alert('Start a chat first to download a transcript.');
      return;
    }
    try {
      const json = await apiGet('chat-history.php', { chatId: state.chatId, mode: 'full' });
      if (!json.success) { alert('Could not load transcript.'); return; }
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
      alert('Failed to download transcript.');
      dlog('transcript download error: ' + err.message, 'error');
    }
  }

  // ── End chat session: clears the customer's local session pointer only.
  //    The actual thread and its full history remain on the server and are
  //    still fully visible to admins — this just lets the customer
  //    deliberately "start over" from their own side without needing to
  //    clear their browser storage manually. ──
  function endChatSession() {
    if (!confirm('End this chat session? Your conversation history stays safe with us — you can always find it again with your email or chat ID.')) return;

    localStorage.removeItem(CONFIG.storageKeyChatId);
    localStorage.removeItem(CONFIG.storageKeyLastMsg);
    localStorage.removeItem('pc_chat_name');
    localStorage.removeItem('pc_chat_email');
    /* TASK-1 START */
    localStorage.removeItem(CONFIG.storageKeyToken);
    state.sessionToken = null;
    /* TASK-1 END */
    localStorage.removeItem(CONFIG.storageKeyDraftUuid);
    if (state.chatId) localStorage.removeItem('pc_ticket_closed_' + state.chatId);

    stopPolling();
    state.mode = null;
    state.chatId = null;
    state.fullName = null;
    state.email = null;

    closeOptionsSheet();
    renderLauncher();
    dlog('chat session ended by customer');
  }

  function openPanel() {
    state.panelOpen = true;
    panelEl.classList.add('open');
    if (backdropEl) backdropEl.classList.add('show');
    pcwLockBodyScroll();
    dlog('panel opened');

    state.unreadCount = 0;
    showUnreadBadge(0);
    if (state.chatId) saveUnreadCount(0);

    if (state.mode === 'live' && state.chatId) {
      // Session was kept alive by background polling while the panel was
      // closed — rebuild the message view from scratch so anything that
      // arrived while closed (and was never appended to messagesEl) is
      // actually shown, rather than silently missing.
      rebuildLiveView();
      pcwLockCheckOnPanelOpen(); // TASK-4 — server-authoritative lock check, may show the overlay on top of the rebuilt view
      return;
    }

    // Resume an existing session if one exists (Tier 1 item 22), otherwise show the launcher
    const storedChatId = localStorage.getItem(CONFIG.storageKeyChatId);
    if (storedChatId && state.mode !== 'live') {
      resumeStoredChat(storedChatId); // TASK-4 FIX: now returns Promise; lock check runs inside after openLiveThread
    } else if (!state.mode) {
      renderLauncher();
      pcwLockCheckOnPanelOpen(); // TASK-4 — launcher path (no stored chat)
    }
  }

  function rebuildLiveView() {
    headerTitleEl.textContent = state.fullName || 'Live Chat';
    headerSubEl.textContent = state.chatId;

    bodyEl.innerHTML = '';
    bodyEl.classList.add('pcw-chat-body');

    messagesEl = el('div', { class: 'pcw-messages' });
    messagesEl.appendChild(el('div', { class: 'pcw-chat-id-pill' }, state.chatId));
    bodyEl.appendChild(messagesEl);
    bodyEl.appendChild(buildComposer());

    // Fetch the full message history fresh (from 0) so nothing that arrived
    // while the panel was closed is missed — lastMessageId/lastEventId are
    // reset for this one fetch only, then poll resumes incrementally from
    // whatever the response returns.
    apiGet('chat-poll.php', { chatId: state.chatId, lastMessageId: 0, lastEventId: 0 }).then(json => {
      if (json.success) {
        state.lastMessageId = 0;
        state.lastEventId = 0;
        state.pollHasRunOnce = false;
        handlePollResult(json);
      }
    });
  }

  function closePanel() {
    state.panelOpen = false;
    panelEl.classList.remove('open');
    if (backdropEl) backdropEl.classList.remove('show');
    pcwUnlockBodyScroll();
    pcwLockOnPanelClosed(); // TASK-4 — tells the server to start its own idle clock
    if (state.mode !== 'live') {
      // No active chat session to keep tabs on — fully stop.
      stopPolling();
    }
    // If a live session IS active, polling continues in the background at
    // the slower blurred interval (scheduleNextPoll handles this), so the
    // unread badge can still pick up new messages while collapsed.
    dlog('panel closed');
  }

  function updateLauncherButtonState() {
    const hasStoredChat = !!localStorage.getItem(CONFIG.storageKeyChatId);
    activeDotEl.classList.toggle('show', hasStoredChat);
  }

  function showUnreadBadge(count) {
    if (count > 0) {
      badgeEl.textContent = count > 9 ? '9+' : String(count);
      badgeEl.classList.add('show');
    } else {
      badgeEl.classList.remove('show');
    }
  }

  // ============================================
  // LAUNCHER PANEL (Section 1 — confirmed exact flow)
  // ============================================
  function renderLauncher() {
    state.mode = 'launcher';
    headerTitleEl.textContent = 'Pet Center';
    headerSubEl.textContent = 'How can we help?';

    bodyEl.innerHTML = '';
    bodyEl.appendChild(el('div', { class: 'pcw-launcher-intro' },
      'Choose how you\'d like to reach us. ' +
      '"Chat by Email" sends a one-time message and we\'ll reply by email. ' +
      '"Chat Live" opens a real conversation saved under a chat ID, so you can pick up right where you left off any time.'
    ));

    const choices = el('div', { class: 'pcw-launcher-choices' });

    const emailChoice = el('button', { class: 'pcw-choice-btn', type: 'button' }, [
      el('div', { class: 'pcw-choice-icon' }, el('span', { 'aria-hidden': 'true', html: envelopeSvg })),
      el('div', {}, [
        el('div', { class: 'pcw-choice-title' }, 'Chat by Email'),
        el('div', { class: 'pcw-choice-desc' }, 'Send a message, get a reply by email'),
      ]),
    ]);
    emailChoice.addEventListener('click', renderEmailForm);

    const liveChoice = el('button', { class: 'pcw-choice-btn', type: 'button' }, [
      el('div', { class: 'pcw-choice-icon' }, el('span', { 'aria-hidden': 'true', html: commentsSvg })),
      el('div', {}, [
        el('div', { class: 'pcw-choice-title' }, 'Chat Live'),
        el('div', { class: 'pcw-choice-desc' }, 'Real-time conversation, saved to your chat ID'),
      ]),
    ]);
    liveChoice.addEventListener('click', renderPreChatGate);

    choices.appendChild(emailChoice);
    choices.appendChild(liveChoice);
    bodyEl.appendChild(choices);

    dlog('launcher rendered');
  }

  function renderBackToLauncher() {
    const back = el('button', { class: 'pcw-back-link', type: 'button' }, [
      el('span', { 'aria-hidden': 'true', html: arrowLeftSvg }), ' Back',
    ]);
    back.addEventListener('click', renderLauncher);
    return back;
  }

  // ============================================
  // "CHAT BY EMAIL" — AJAX-loads the existing static form, untouched backend
  // ============================================
  async function renderEmailForm() {
    state.mode = 'email';
    headerTitleEl.textContent = 'Send a Message';
    headerSubEl.textContent = "We'll reply by email";

    bodyEl.innerHTML = '';
    bodyEl.appendChild(renderBackToLauncher());

    // Use an iframe — the contact-us page has its own CSS, scripts, and
    // backend paths (/contact-us/contact-handler.php etc.) that only work
    // correctly when the page loads as a full document, not when its HTML
    // is injected via innerHTML (which strips scripts and loses CSS context).
    // This is identical to the proven original contact popup implementation.
    //
    // The wrapper scrolls (overflow-y:auto) and the iframe fills 100% of
    // whatever height the wrapper actually has — this is what lets the
    // contact form's own (longer) content keep scrolling all the way to
    // its end within the widget's own height, instead of being cut off at
    // a fixed pixel height that only happened to fit the live-chat view.
    const iframeWrap = el('div', { style: 'flex:1;overflow-y:auto;border-radius:0 0 16px 16px;-webkit-overflow-scrolling:touch;' });
    const iframe = el('iframe', {
      src: '/contact-us/',
      title: 'Contact Us',
      style: 'width:100%;border:none;display:block;height:100%;min-height:100%;',
    });
    iframeWrap.appendChild(iframe);
    bodyEl.appendChild(iframeWrap);
    bodyEl.style.padding = '0';
    dlog('contact-us loaded in iframe');
  }

  // ============================================
  // REASON LIST — mirrors CHAT_REASONS in chat-config.php exactly
  // ============================================
  const REASONS = [
    { value: 'adoption', label: 'Adoption inquiry' },
    { value: 'shipping', label: 'Shipping question' },
    { value: 'health', label: 'Health / medical' },
    { value: 'general', label: 'General / other' },
  ];

  // ============================================
  // PRE-CHAT GATE (Tier 1 items 1 & 2 — single form, no branching step)
  // ============================================
  function renderPreChatGate() {
    state.mode = 'pre-chat';
    headerTitleEl.textContent = 'Chat Live';
    headerSubEl.textContent = 'A few details to get started';

    bodyEl.innerHTML = '';
    bodyEl.appendChild(renderBackToLauncher());

    const form = el('form', {});
    const nameField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Your name'),
      el('input', { type: 'text', name: 'fullName', required: 'required', maxlength: '255' }),
    ]);
    const emailField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Email'),
      emailInput,
    ]);
    // TASK-9 START
    // TASK-9b: phone number field, optional, added to the pre-chat gate.
    // Follows the exact same .pcw-field / label+input pattern as
    // nameField/emailField above for visual and markup consistency —
    // no new styling introduced, just a third field of the same shape.
    const phoneField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Phone number (optional)'),
      el('input', { type: 'tel', name: 'phone', maxlength: '30', placeholder: 'e.g. (555) 123-4567' }),
    ]);
    // TASK-9 END
    // ── Custom dropdown for reason — follows the CUSTOM_DROPDOWN_DESIGN_DOCUMENTATION
    // pattern: hidden input holds the value, custom div-based UI renders on top.
    // The native <select> in screenshot 2 uses a dark full-screen Android sheet —
    // our custom version gives the same radio-circle look but stays within the widget.
    let selectedReason = '';
    const reasonInput = el('input', { type: 'hidden', name: 'reason' });
    const dropdownWrap = el('div', { class: 'pcw-dropdown' });
    const dropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger' }, [
      el('span', { class: 'pcw-dropdown-label' }, 'Select a reason...'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-dropdown-chevron' }),
    ]);
    const dropdownList = el('div', { class: 'pcw-dropdown-list' });

    REASONS.forEach(r => {
      const item = el('div', { class: 'pcw-dropdown-item', 'data-value': r.value }, [
        el('span', { class: 'pcw-dropdown-item-label' }, r.label),
        el('span', { class: 'pcw-dropdown-item-radio' }),
      ]);
      item.addEventListener('click', () => {
        selectedReason = r.value;
        reasonInput.value = r.value;
        dropdownTrigger.querySelector('.pcw-dropdown-label').textContent = r.label;
        dropdownTrigger.classList.add('has-value');
        dropdownList.querySelectorAll('.pcw-dropdown-item').forEach(i => {
          i.classList.toggle('selected', i.dataset.value === r.value);
        });
        closeDropdown();
      });
      dropdownList.appendChild(item);
    });

    let dropdownOpen = false;
    function openDropdown() {
      dropdownOpen = true;
      dropdownList.classList.add('open');
      dropdownTrigger.classList.add('open');
    }
    function closeDropdown() {
      dropdownOpen = false;
      dropdownList.classList.remove('open');
      dropdownTrigger.classList.remove('open');
    }
    dropdownTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      dropdownOpen ? closeDropdown() : openDropdown();
    });
    // Close on outside click
    document.addEventListener('click', closeDropdown);

    dropdownWrap.appendChild(reasonInput);
    dropdownWrap.appendChild(dropdownTrigger);
    dropdownWrap.appendChild(dropdownList);

    const reasonField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Reason for contacting us'),
      dropdownWrap,
    ]);
    const chatIdInput = el('input', { type: 'text', name: 'chatId', placeholder: 'e.g. PC-7F3A1B2C' });
    const emailInput = el('input', { type: 'email', name: 'email', required: 'required' });
    const chatIdField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Already have a chat ID? (optional)'),
      chatIdInput,
      el('div', { class: 'pcw-field-hint' }, "Leave blank if you're not sure — we'll also check by your email."),
      // TASK-6 START — forgot-password trigger: posts { chatId, email } to
      // chat-password-reset-request.php, which always returns the identical
      // generic success shape regardless of match (anti-enumeration — see
      // admin/chat-password-reset-request.php). Endpoint contract verified
      // live; wiring the UI trigger here completes Task 6's customer-facing
      // recovery path.
      el('div', { class: 'pcw-field-hint pcw-forgot-password-hint' }, [
        el('a', { href: '#', class: 'pcw-forgot-password-link' }, 'Forgot your password?'),
      ]),
    ]);
    // TASK-6 END

    // TASK-3 START — pre-chat PIN section (own field, collapsed by default so
    // the already-packed form isn't overwhelmed; expands to set/confirm a new
    // PIN, or to re-enter an existing one on resume).
    const pinToggle = el('div', { class: 'pcw-prechat-pin-toggle' }, [
      el('span', {}, 'Set up or enter a PIN'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg }),
    ]);
    const pinInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: '6-digit PIN', name: 'pcwPin' });
    const pinConfirmInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'Confirm PIN', name: 'pcwPinConfirm' });
    const pinPanel = el('div', { class: 'pcw-prechat-pin-panel' }, [
      el('div', { class: 'pcw-field-hint' }, "Leave blank if you're not sure — we'll also check by your email."),
      pinInput,
      el('div', { class: 'pcw-field-hint' }, 'If this chat already has a PIN, enter it here to reopen it. Setting a new PIN on a new chat keeps others from reopening it with just your email.'),
      pinConfirmInput,
    ]);
    pinToggle.addEventListener('click', () => {
      const isOpen = pinPanel.classList.toggle('open');
      pinToggle.classList.toggle('open', isOpen);
    });

    const pinWarning = el('div', { class: 'pcw-prechat-pin-warning' }, [
      el('div', {}, "If this chat doesn't already have a PIN, anyone who has your email or chat ID could reopen it."),
      el('div', { class: 'pcw-pin-warning-actions' }, [
        (() => {
          const b = el('button', { type: 'button', class: 'pcw-pin-warning-setup' }, 'Set up a PIN');
          b.addEventListener('click', () => {
            pinWarning.classList.remove('show');
            if (!pinPanel.classList.contains('open')) { pinToggle.click(); }
            pinInput.focus();
          });
          return b;
        })(),
        (() => {
          const b = el('button', { type: 'button', class: 'pcw-pin-warning-skip' }, 'Continue without a PIN');
          b.addEventListener('click', () => {
            pinWarningAcknowledged = true;
            pinWarning.classList.remove('show');
            form.requestSubmit ? form.requestSubmit(submitBtn) : submitBtn.click();
          });
          return b;
        })(),
      ]),
    ]);
    let pinWarningAcknowledged = false;
    const pinField = el('div', { class: 'pcw-field' }, [pinToggle, pinPanel, pinWarning]);
    // TASK-3 END

    // AP4-TASK-3 START — Chat Language Preference dropdown. Exact same
    // CUSTOM_DROPDOWN_DESIGN_DOCUMENTATION pattern as the reason dropdown
    // above (hidden input + custom div UI), reused rather than rebuilt, per
    // the "never recreate a feature from scratch" rule. Pre-selected via
    // resolveDefaultLanguage() (this browser's last choice -> sitewide
    // Settings Widget preference -> browser language -> configured default),
    // but the customer can still open the list and pick a different one.
    // Placed after PIN's section, before the error message — appended
    // alongside PIN's block per the shared-file merge instruction, without
    // touching or reordering anything PIN added above it.
    let selectedLanguage = resolveDefaultLanguage();
    const languageInput = el('input', { type: 'hidden', name: 'preferredLanguage', value: selectedLanguage });
    const langDropdownWrap = el('div', { class: 'pcw-dropdown' });
    const langDropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger has-value' }, [
      el('span', { class: 'pcw-dropdown-label' }, SUPPORTED_LANGUAGES[selectedLanguage] || SUPPORTED_LANGUAGES[DEFAULT_LANGUAGE]),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-dropdown-chevron' }),
    ]);
    const langDropdownList = el('div', { class: 'pcw-dropdown-list' });

    Object.keys(SUPPORTED_LANGUAGES).forEach(code => {
      const nativeName = SUPPORTED_LANGUAGES[code];
      const item = el('div', {
        class: 'pcw-dropdown-item' + (code === selectedLanguage ? ' selected' : ''),
        'data-value': code,
      }, [
        el('span', { class: 'pcw-dropdown-item-label' }, nativeName), // native name only — never the English name
        el('span', { class: 'pcw-dropdown-item-radio' }),
      ]);
      item.addEventListener('click', () => {
        selectedLanguage = code;
        languageInput.value = code;
        localStorage.setItem(LANGUAGE_STORAGE_KEY, code); // remember this browser's explicit choice for next time
        langDropdownTrigger.querySelector('.pcw-dropdown-label').textContent = nativeName;
        langDropdownList.querySelectorAll('.pcw-dropdown-item').forEach(i => {
          i.classList.toggle('selected', i.dataset.value === code);
        });
        closeLangDropdown();
      });
      langDropdownList.appendChild(item);
    });

    let langDropdownOpen = false;
    function openLangDropdown() {
      langDropdownOpen = true;
      langDropdownList.classList.add('open');
      langDropdownTrigger.classList.add('open');
    }
    function closeLangDropdown() {
      langDropdownOpen = false;
      langDropdownList.classList.remove('open');
      langDropdownTrigger.classList.remove('open');
    }
    langDropdownTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      langDropdownOpen ? closeLangDropdown() : openLangDropdown();
    });
    document.addEventListener('click', closeLangDropdown);

    langDropdownWrap.appendChild(languageInput);
    langDropdownWrap.appendChild(langDropdownTrigger);
    langDropdownWrap.appendChild(langDropdownList);

    const languageField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Preferred language'),
      langDropdownWrap,
      // Directly-under-the-picker, verbatim required text — not to be
      // reworded, per the task's exact-text directive. The sentence before
      // it (also not boilerplate — required by the task brief) tells the
      // customer two specific things: (1) this is changeable later from the
      // options panel, which is also where PIN Protection (Admin-Project
      // #1's Task 3) and Lock Toggle (Admin-Project #1's Task 4) live as
      // their own sections, and (2) a change made there also updates what
      // the admin side sees — both were explicitly required, not just the
      // "changeable later" half.
      el('div', { class: 'pcw-field-hint' },
        'You can change your language anytime from the chat options panel, and doing so will also update what our team sees on their end. ' +
        'We always try our absolute best to provide ease of communications to our user\'s of all nationality, ' +
        'however on some occasions during peak hours we might have mostly English speaking customer care on standby ' +
        'whom might be able to chat with your selected language only through text(via our auto-translate) and not verbally.'
      ),
    ]);
    // AP4-TASK-3 END

    const errorMsg = el('div', { class: 'pcw-error-msg' });
    const submitBtn = el('button', { type: 'submit', class: 'pcw-primary-btn' }, 'Start Chat');

    form.appendChild(nameField);
    form.appendChild(emailField);
    // TASK-9 START
    // TASK-9b: mount the new phone field directly after email, before the
    // reason dropdown — grouping it with the other plain text-style fields.
    form.appendChild(phoneField);
    // TASK-9 END
    form.appendChild(reasonField);
    form.appendChild(chatIdField);
    // TASK-6 START — forgot-password click handler: posts { chatId, email }
    // to chat-password-reset-request.php, which always returns the identical
    // generic success shape regardless of match (anti-enumeration). Shows the
    // server's generic message on success, or an error on network failure.
    chatIdField.querySelector('.pcw-forgot-password-link').addEventListener('click', async (e) => {
      e.preventDefault();
      errorMsg.classList.remove('show');
      errorMsg.className = 'pcw-error-msg';
      const chatIdVal = chatIdInput.value.trim();
      const emailVal = emailInput.value.trim();
      if (chatIdVal === '' || emailVal === '') {
        errorMsg.textContent = 'Please enter both your chat ID and email to request a password reset.';
        errorMsg.classList.add('show');
        return;
      }
      try {
        const json = await apiPost('chat-password-reset-request.php', { chatId: chatIdVal, email: emailVal });
        if (json.success) {
          errorMsg.textContent = json.message || 'If that chat ID and contact information are on file, a temporary password has been sent to the contact on file.';
          errorMsg.classList.add('show');
        } else {
          errorMsg.textContent = json.error || 'Unable to process reset request. Please try again.';
          errorMsg.classList.add('show');
        }
      } catch (err) {
        errorMsg.textContent = 'Network error. Please try again.';
        errorMsg.classList.add('show');
      }
    });
    // TASK-6 END
    // TASK-3 START — pinField appended to form after chatIdField, before errorMsg
    form.appendChild(pinField);
    // TASK-3 END
    form.appendChild(languageField); // AP4-TASK-3
    form.appendChild(errorMsg);
    form.appendChild(submitBtn);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorMsg.classList.remove('show');

      // Validate custom dropdown — native required doesn't apply to hidden input
      if (!selectedReason) {
        errorMsg.textContent = 'Please select a reason for contacting us.';
        errorMsg.classList.add('show');
        dropdownTrigger.classList.add('pcw-field-error');
        return;
      }
      dropdownTrigger.classList.remove('pcw-field-error');

      // TASK-3 START — PIN section validation + risk-warning gate
      const pinVal = pinInput.value.trim();
      const pinConfirmVal = pinConfirmInput.value.trim();
      if (pinVal !== '' || pinConfirmVal !== '') {
        if (!/^\d{6}$/.test(pinVal)) {
          errorMsg.textContent = 'PIN must be exactly 6 digits.';
          errorMsg.classList.add('show');
          return;
        }
        if (pinVal !== pinConfirmVal) {
          errorMsg.textContent = 'PINs do not match.';
          errorMsg.classList.add('show');
          return;
        }
      } else if (!pinWarningAcknowledged) {
        pinWarning.classList.add('show');
        return;
      }
      // TASK-3 END

      submitBtn.disabled = true;
      submitBtn.textContent = 'Starting...';

      const fd = new FormData(form);
      const payload = {
        fullName: fd.get('fullName').trim(),
        email: fd.get('email').trim(),
        /* TASK-9 START */
        // TASK-9b: optional phone field — sent along with the rest of
        // the pre-chat payload; empty string if the customer left it blank.
        phone: fd.get('phone').trim(),
        /* TASK-9 END */
        reason: selectedReason,  // use the tracked value directly, not fd.get (more reliable)
        chatId: fd.get('chatId').trim(),
        /* TASK-3 START */
        pin: pinVal,
        /* TASK-3 END */
        preferredLanguage: selectedLanguage, // AP4-TASK-3 — tracked value, same reasoning as selectedReason above
      };

      // Clean up the outside-click listener once form is submitted
      document.removeEventListener('click', closeDropdown);
      document.removeEventListener('click', closeLangDropdown); // AP4-TASK-3

      dlog('submitting pre-chat gate: ' + payload.email);

      try {
        const json = await apiPost('chat-start.php', payload);
        /* TASK-3 START — PIN gate response handling
           chat-start.php responds success:true, authRequired:true (no
           sessionToken) when the resolved thread needs a PIN this request
           didn't supply/didn't get right — show AuthGate instead of
           treating it as a normal success or a hard error. */
        if (json.authRequired) {
          renderPreChatAuthGate(payload, json);
          return;
        }
        /* TASK-3 END */
        if (json.success) {
          // TASK-9 START
          // TASK-9c: true here — this is the fresh pre-chat submission
          // path, the one moment the entrance animation should play.
          /* TASK-1 START — pass through the sessionToken chat-start.php's
             response now includes on every success path. */
          // AP4-TASK-3: keep widget state in sync with whatever the server
          // actually stored (falls back to what we sent if the server, for
          // some reason, didn't echo it — never leave this undefined).
          state.preferredLanguage = json.preferredLanguage || selectedLanguage;
          openLiveThread(json.chatId, json.fullName, json.email, json.status, undefined, true, json.sessionToken);
          /* TASK-1 END */
          // TASK-9 END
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
  }

  // TASK-3 START — renderPreChatAuthGate() and shared pcwRenderAuthGate()
  // The real Shared Contract AuthGate (tier, principalId, onVerifySuccess, onVerifyFail).
  // renderPreChatAuthGate() wraps it for the pre-chat gate's specific payload/response shape.
  function renderPreChatAuthGate(originalPayload, json) {
    // originalPayload has { fullName, email, reason, chatId, pin, phone }
    // json has { chatId, status, throttled?, delaySeconds?, error? }
    bodyEl.innerHTML = '';
    bodyEl.appendChild(renderBackToLauncher());

    /* TASK-1 START — tier-aware AuthGate (INTEGRATOR FIX, Worker 08 gap
       adopted in main-report.md UNIVERSALLY ACCEPTED): this used to
       hardcode tier:'pin' and always resubmit { pin }, so a
       password-protected thread's password was sent in the pin field,
       ignored by chat-start.php's password branch, and looped forever.
       The gate tier now comes from chat-start.php's authTier response
       field, and the retry resubmits under the matching field name. */
    /* SYNC NOTE (Task-6 reset): admin/chat-password-reset-request.php is
       live (temp password by email, timing-padded generic response), but
       Task 6's completion doc scoped no widget UI for it — there is
       deliberately no "forgot password" trigger here yet. Wiring one into
       this AuthGate (placement/copy) needs a product/UX decision, not a
       silent invention during sync. Endpoint contract when UI lands:
       POST { chatId, email } -> always the same generic success shape. */
    const gateTier = (json.authTier === 'password') ? 'password' : 'pin';
    const authGateEl = pcwRenderAuthGate({
      tier: gateTier,
      principalId: json.chatId,
      /* TASK-1 START — thread the full pre-chat payload into the gate so the
         verify resubmit includes name/email/reason (chat-start.php validates
         them before reaching the gate). Without it a password/PIN resume
         from the widget rejects with "A valid name is required." */
      originalPayload,
      onVerifySuccess: (secret, json) => {
        // Gate verified and chat-start already issued a session token — open
        // the live thread directly from the response (no redundant re-post).
        dlog('AuthGate verified with ' + gateTier + ' for: ' + json.chatId);
        openLiveThread(json.chatId, json.fullName, json.email, json.status, undefined, true, json.sessionToken);
      },
      onVerifyFail: (errMsg, throttled, delaySeconds) => {
        // Re-render the pre-chat gate with the error shown, preserving entered fields
        renderPreChatGateWithError(originalPayload, errMsg, throttled, delaySeconds);
      },
    });
    bodyEl.appendChild(authGateEl);
  }

  // Shared AuthGate renderer — called by renderPreChatAuthGate() above and
  // by Task 4/5a for lock/password overlays. Returns a DOM element.
  function pcwRenderAuthGate({ tier, principalId, originalPayload, verify, onVerifySuccess, onVerifyFail }) {
    /* TASK-4 SYNC FIX — optional `verify(secret)` callback (Task-4-Completion.md
       Block 3 / Task-3-Completion.md §B2 design: the gate posts to whatever
       endpoint the caller owns). When supplied, the gate calls it instead of
       posting to chat-start.php — the locked overlay uses this to unlock via
       chat-lock.php directly (single PIN verification, clears the server-side
       `locked` flag, reissues the session token). When omitted (pre-chat
       resume gate), behavior is exactly the previous chat-start.php path. */
    const wrapper = el('div', { class: 'pcw-authgate' });
    const title = el('h3', { class: 'pcw-authgate-title' }, tier === 'pin' ? 'Enter your PIN' : 'Enter your password');
    const msg = el('div', { class: 'pcw-authgate-msg' });
    const input = el('input', {
      type: 'password',
      inputmode: tier === 'pin' ? 'numeric' : 'text',
      /* TASK-1 START — password policy has no upper length limit (Task 5a
         CEO decision), so 64 would silently truncate longer passwords and
         make them unverifiable here. 256 keeps this input from ever being
         the binding constraint. */
      maxlength: tier === 'pin' ? '6' : '256',
      /* TASK-1 END */
      placeholder: tier === 'pin' ? '6-digit PIN' : 'Password',
      class: 'pcw-authgate-input',
    });
    const submitBtn = el('button', { type: 'button', class: 'pcw-primary-btn pcw-authgate-submit' }, tier === 'pin' ? 'Verify PIN' : 'Verify');

    let submitted = false;
    async function doSubmit() {
      if (submitted) return;
      submitted = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verifying...';
      const secret = input.value.trim();
      if (tier === 'pin' && !/^\d{6}$/.test(secret)) {
        msg.textContent = 'PIN must be exactly 6 digits.';
        msg.className = 'pcw-authgate-msg error';
        submitBtn.disabled = false;
        submitBtn.textContent = 'Verify PIN';
        submitted = false;
        return;
      }
      try {
        /* TASK-1 START — send the secret under the field this tier checks
           (INTEGRATOR FIX, see renderPreChatAuthGate() above): a password
           sent as `pin` is invisible to chat-start.php's password branch.
           Merge the full pre-chat payload when available so chat-start's
           name/email/reason validation passes before the gate runs. */
        const secretField = tier === 'password' ? 'password' : 'pin';
        const gateBody = originalPayload
          ? { ...originalPayload, [secretField]: secret }
          : { chatId: principalId, [secretField]: secret };
        const json = typeof verify === 'function' ? await verify(secret) : await apiPost('chat-start.php', gateBody);
        /* TASK-1 END */
        /* TASK-4 SYNC FIX — re-enable the submit button + clear `submitted`
           before every failure callback. Previously neither failure branch
           reset them: the pre-chat caller survives only because its
           onVerifyFail re-renders the whole form, but the lock overlay's
           onVerifyFail merely writes an error line, leaving the gate stuck
           on "Verifying..." (disabled) after a single wrong PIN — a dead
           end with no retry possible. Harmless for the pre-chat caller
           (its re-rendered form is a fresh gate either way). */
        const resetSubmit = () => {
          submitted = false;
          submitBtn.disabled = false;
          submitBtn.textContent = tier === 'pin' ? 'Verify PIN' : 'Verify';
        };
        if (typeof verify === 'function') {
          if (json && json.success) {
            onVerifySuccess(secret, json);
          } else {
            resetSubmit();
            onVerifyFail((json && json.error) || (tier === 'password' ? 'Incorrect password. Please try again.' : 'Incorrect PIN. Please try again.'), json && json.throttled, json && json.delaySeconds);
          }
        } else if (json.authRequired) {
          // Still needs verification — wrong secret or throttled
          resetSubmit();
          onVerifyFail(json.error || (tier === 'password' ? 'Incorrect password. Please try again.' : 'Incorrect PIN. Please try again.'), json.throttled, json.delaySeconds);
        } else if (json.success) {
          onVerifySuccess(secret, json);
        } else {
          resetSubmit();
          onVerifyFail(json.error || 'Verification failed.');
        }
      } catch (err) {
        submitted = false;
        submitBtn.disabled = false;
        submitBtn.textContent = tier === 'pin' ? 'Verify PIN' : 'Verify';
        onVerifyFail('Network error. Please try again.');
      }
    }
    submitBtn.addEventListener('click', doSubmit);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSubmit(); });
    wrapper.append(title, msg, input, submitBtn);
    input.focus();
    return wrapper;
  }

  // Helper: re-render pre-chat gate with error, preserving user's entered data
  function renderPreChatGateWithError(payload, errMsg, throttled, delaySeconds) {
    // Reuse the existing renderPreChatGate but with pre-filled values and error
    state.mode = 'pre-chat';
    headerTitleEl.textContent = 'Chat Live';
    headerSubEl.textContent = 'A few details to get started';

    bodyEl.innerHTML = '';
    bodyEl.appendChild(renderBackToLauncher());

    const form = el('form', {});
    const nameField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Your name'),
      el('input', { type: 'text', name: 'fullName', required: 'required', maxlength: '255', value: payload.fullName }),
    ]);
    const emailField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Email'),
      el('input', { type: 'email', name: 'email', required: 'required', value: payload.email }),
    ]);
    // TASK-9 START
    const phoneField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Phone number (optional)'),
      el('input', { type: 'tel', name: 'phone', maxlength: '30', placeholder: 'e.g. (555) 123-4567', value: payload.phone || '' }),
    ]);
    // TASK-9 END
    let selectedReason = payload.reason || '';
    const reasonInput = el('input', { type: 'hidden', name: 'reason', value: selectedReason });
    const dropdownWrap = el('div', { class: 'pcw-dropdown' });
    const dropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger' + (selectedReason ? ' has-value' : '') }, [
      el('span', { class: 'pcw-dropdown-label' }, selectedReason ? REASONS.find(r => r.value === selectedReason)?.label || 'Select a reason...' : 'Select a reason...'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-dropdown-chevron' }),
    ]);
    const dropdownList = el('div', { class: 'pcw-dropdown-list' });
    REASONS.forEach(r => {
      const item = el('div', { class: 'pcw-dropdown-item' + (r.value === selectedReason ? ' selected' : ''), 'data-value': r.value }, [
        el('span', { class: 'pcw-dropdown-item-label' }, r.label),
        el('span', { class: 'pcw-dropdown-item-radio' }),
      ]);
      item.addEventListener('click', () => {
        selectedReason = r.value;
        reasonInput.value = r.value;
        dropdownTrigger.querySelector('.pcw-dropdown-label').textContent = r.label;
        dropdownTrigger.classList.add('has-value');
        dropdownList.querySelectorAll('.pcw-dropdown-item').forEach(i => {
          i.classList.toggle('selected', i.dataset.value === r.value);
        });
        closeDropdown();
      });
      dropdownList.appendChild(item);
    });
    let dropdownOpen = false;
    function openDropdown() { dropdownOpen = true; dropdownList.classList.add('open'); dropdownTrigger.classList.add('open'); }
    function closeDropdown() { dropdownOpen = false; dropdownList.classList.remove('open'); dropdownTrigger.classList.remove('open'); }
    dropdownTrigger.addEventListener('click', (e) => { e.stopPropagation(); dropdownOpen ? closeDropdown() : openDropdown(); });
    document.addEventListener('click', closeDropdown);
    dropdownWrap.appendChild(reasonInput);
    dropdownWrap.appendChild(dropdownTrigger);
    dropdownWrap.appendChild(dropdownList);
    const reasonField = el('div', { class: 'pcw-field' }, [el('label', {}, 'Reason for contacting us'), dropdownWrap]);

    const chatIdField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Already have a chat ID? (optional)'),
      el('input', { type: 'text', name: 'chatId', placeholder: 'e.g. PC-7F3A1B2C', value: payload.chatId || '' }),
      el('div', { class: 'pcw-field-hint' }, "Leave blank if you're not sure — we'll also check by your email."),
    ]);

    // Pre-fill PIN fields if they were entered
    const pinVal = payload.pin || '';
    const pinToggle = el('div', { class: 'pcw-prechat-pin-toggle' + (pinVal ? ' open' : '') }, [
      el('span', {}, 'Set up or enter a PIN'),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: pinVal ? 'pcw-chevron-open' : '' }),
    ]);
    const pinInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: '6-digit PIN', name: 'pcwPin', value: pinVal });
    const pinConfirmInput = el('input', { type: 'password', inputmode: 'numeric', maxlength: '6', placeholder: 'Confirm PIN', name: 'pcwPinConfirm', value: pinVal });
    const pinPanel = el('div', { class: 'pcw-prechat-pin-panel' + (pinVal ? ' open' : '') }, [
      el('div', { class: 'pcw-field-hint' }, "Leave blank if you're not sure — we'll also check by your email."),
      pinInput,
      el('div', { class: 'pcw-field-hint' }, 'If this chat already has a PIN, enter it here to reopen it. Setting a new PIN on a new chat keeps others from reopening it with just your email.'),
      pinConfirmInput,
    ]);
    pinToggle.addEventListener('click', () => {
      const isOpen = pinPanel.classList.toggle('open');
      pinToggle.classList.toggle('open', isOpen);
    });
    const pinWarning = el('div', { class: 'pcw-prechat-pin-warning' }, [
      el('div', {}, "If this chat doesn't already have a PIN, anyone who has your email or chat ID could reopen it."),
      el('div', { class: 'pcw-pin-warning-actions' }, [
        (() => { const b = el('button', { type: 'button', class: 'pcw-pin-warning-setup' }, 'Set up a PIN'); b.addEventListener('click', () => { pinWarning.classList.remove('show'); if (!pinPanel.classList.contains('open')) pinToggle.click(); pinInput.focus(); }); return b; })(),
        (() => { const b = el('button', { type: 'button', class: 'pcw-pin-warning-skip' }, 'Continue without a PIN'); b.addEventListener('click', () => { pinWarningAcknowledged = true; pinWarning.classList.remove('show'); form.requestSubmit ? form.requestSubmit(submitBtn) : submitBtn.click(); }); return b; })(),
      ]),
    ]);
    let pinWarningAcknowledged = false;
    const pinField = el('div', { class: 'pcw-field' }, [pinToggle, pinPanel, pinWarning]);

    // AP4-TASK-3 START — Chat Language Preference dropdown in the
    // error/retry pre-chat gate (same dropdown as renderPreChatGate).
    let selectedLanguage = payload.preferredLanguage || resolveDefaultLanguage();
    const languageInput = el('input', { type: 'hidden', name: 'preferredLanguage', value: selectedLanguage });
    const langDropdownWrap = el('div', { class: 'pcw-dropdown' });
    const langDropdownTrigger = el('button', { type: 'button', class: 'pcw-dropdown-trigger has-value' }, [
      el('span', { class: 'pcw-dropdown-label' }, SUPPORTED_LANGUAGES[selectedLanguage] || SUPPORTED_LANGUAGES[DEFAULT_LANGUAGE]),
      el('span', { 'aria-hidden': 'true', html: chevronDownSvg, class: 'pcw-dropdown-chevron' }),
    ]);
    const langDropdownList = el('div', { class: 'pcw-dropdown-list' });

    Object.keys(SUPPORTED_LANGUAGES).forEach(code => {
      const nativeName = SUPPORTED_LANGUAGES[code];
      const item = el('div', {
        class: 'pcw-dropdown-item' + (code === selectedLanguage ? ' selected' : ''),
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
        langDropdownList.querySelectorAll('.pcw-dropdown-item').forEach(i => {
          i.classList.toggle('selected', i.dataset.value === code);
        });
        closeLangDropdown();
      });
      langDropdownList.appendChild(item);
    });

    let langDropdownOpen = false;
    function openLangDropdown() {
      langDropdownOpen = true;
      langDropdownList.classList.add('open');
      langDropdownTrigger.classList.add('open');
    }
    function closeLangDropdown() {
      langDropdownOpen = false;
      langDropdownList.classList.remove('open');
      langDropdownTrigger.classList.remove('open');
    }
    langDropdownTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      langDropdownOpen ? closeLangDropdown() : openLangDropdown();
    });
    document.addEventListener('click', closeLangDropdown);

    langDropdownWrap.appendChild(languageInput);
    langDropdownWrap.appendChild(langDropdownTrigger);
    langDropdownWrap.appendChild(langDropdownList);

    const languageField = el('div', { class: 'pcw-field' }, [
      el('label', {}, 'Preferred language'),
      langDropdownWrap,
      el('div', { class: 'pcw-field-hint' },
        'You can change your language anytime from the chat options panel, and doing so will also update what our team sees on their end. ' +
        'We always try our absolute best to provide ease of communications to our user\'s of all nationality, ' +
        'however on some occasions during peak hours we might have mostly English speaking customer care on standby ' +
        'whom might be able to chat with your selected language only through text(via our auto-translate) and not verbally.'
      ),
    ]);
    // AP4-TASK-3 END

    const errorMsg = el('div', { class: 'pcw-error-msg' + (errMsg ? ' show' : '') });
    if (errMsg) errorMsg.textContent = errMsg;
    if (throttled && delaySeconds) {
      const mins = Math.ceil(delaySeconds / 60);
      errorMsg.textContent = (errMsg ? errMsg + ' ' : '') + 'Please wait ' + mins + ' minute' + (mins > 1 ? 's' : '') + ' before trying again.';
      errorMsg.classList.add('show');
    }
    const submitBtn = el('button', { type: 'submit', class: 'pcw-primary-btn' }, 'Start Chat');

    form.appendChild(nameField);
    form.appendChild(emailField);
    form.appendChild(phoneField);
    form.appendChild(reasonField);
    form.appendChild(chatIdField);
    form.appendChild(pinField);
    form.appendChild(languageField); // AP4-TASK-3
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
      const pinVal2 = pinInput.value.trim();
      const pinConfirmVal2 = pinConfirmInput.value.trim();
      if (pinVal2 !== '' || pinConfirmVal2 !== '') {
        if (!/^\d{6}$/.test(pinVal2)) { errorMsg.textContent = 'PIN must be exactly 6 digits.'; errorMsg.classList.add('show'); return; }
        if (pinVal2 !== pinConfirmVal2) { errorMsg.textContent = 'PINs do not match.'; errorMsg.classList.add('show'); return; }
      } else if (!pinWarningAcknowledged) {
        pinWarning.classList.add('show'); return;
      }
      submitBtn.disabled = true;
      submitBtn.textContent = 'Starting...';
      const fd = new FormData(form);
      const retryPayload = {
        fullName: fd.get('fullName').trim(),
        email: fd.get('email').trim(),
        phone: fd.get('phone').trim(),
        reason: selectedReason,
        chatId: fd.get('chatId').trim(),
        pin: pinVal2,
        preferredLanguage: selectedLanguage, // AP4-TASK-3
      };
      document.removeEventListener('click', closeDropdown);
      document.removeEventListener('click', closeLangDropdown); // AP4-TASK-3
      dlog('submitting pre-chat gate (retry): ' + retryPayload.email);
      try {
        const json = await apiPost('chat-start.php', retryPayload);
        if (json.authRequired) {
          renderPreChatAuthGate(retryPayload, json);
          return;
        }
        if (json.success) {
          // AP4-TASK-3: keep widget state in sync with whatever the server
          // actually stored (falls back to what we sent if the server, for
          // some reason, didn't echo it — never leave this undefined).
          state.preferredLanguage = json.preferredLanguage || retryPayload.preferredLanguage;
          openLiveThread(json.chatId, json.fullName, json.email, json.status, undefined, true, json.sessionToken);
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
  }
  // TASK-3 END

  // ============================================
  // RESUME A STORED SESSION (Tier 1 item 22 — persistence across navigation)
  // ============================================
  function resumeStoredChat(storedChatId) {
    dlog('resuming stored chat: ' + storedChatId);
    /* TASK-1 START — load the token stored by a prior openLiveThread()
       call BEFORE polling, since apiGet() (see its own TASK-1 comment
       above) only attaches whatever's already in state.sessionToken. This
       endpoint no longer works on storedChatId alone — see chat-poll.php's
       own TASK-1 hardening — so a resume with no stored token, or an
       expired one, now correctly falls into the same "no longer resolves"
       branch below as a deleted thread would, sending the customer back
       through the pre-chat gate rather than silently failing. Using the
       SAME email there resumes this exact thread and issues a fresh
       token (chat-start.php Path 2), so no history is actually lost —
       only a rare, safe extra step. */
    state.sessionToken = localStorage.getItem(CONFIG.storageKeyToken) || null;
    /* TASK-1 END */
    // Always fetch from message 0 on resume so the full history loads —
    // using the stored lastMessageId would skip all existing messages and
    // show an empty panel, which is the bug that was reported.
    return apiGet('chat-poll.php', { chatId: storedChatId, lastMessageId: 0, lastEventId: 0 }).then(json => {
      if (json.success) {
        const storedName = localStorage.getItem('pc_chat_name') || '';
        const storedEmail = localStorage.getItem('pc_chat_email') || '';
        // Pass skipRestore=false so openLiveThread also starts from 0.
        // No sessionToken arg needed here — state.sessionToken was already
        // set above, and openLiveThread() only overwrites it when a real
        // one is passed (see that function's own TASK-1 comment).
        openLiveThread(storedChatId, storedName, storedEmail, json.status, false);
        /* TASK-4 FIX — after openLiveThread() sets state.chatId and
           pcwLockSyncFromServer() reconciles prefs, run the authoritative
           lock check so a full page reload on a locked chat goes straight
           to the overlay instead of the pre-chat gate (Task-4-Completion.md
           Bugs Found Outside Task Scope #1). */
        pcwLockCheckOnPanelOpen();
      } else {
        // Stored chat no longer resolves — either genuinely deleted by an
        // admin, or (TASK-1) the stored session token was missing/expired.
        // Same safe fallback either way: clear the stale pointers and
        // return to the launcher.
        localStorage.removeItem(CONFIG.storageKeyChatId);
        localStorage.removeItem(CONFIG.storageKeyLastMsg);
        localStorage.removeItem('pc_chat_name');
        localStorage.removeItem('pc_chat_email');
        /* TASK-1 START */
        localStorage.removeItem(CONFIG.storageKeyToken);
        state.sessionToken = null;
        /* TASK-1 END */
        renderLauncher();
      }
    }).catch(() => renderLauncher());
  }

  // ============================================
  // LIVE CHAT VIEW
  // ============================================
  let messagesEl, composerInputEl, sendBtnEl, attachRowEl, recordingBarEl, recordingTimeEl, voicePreviewEl, micBtnEl;
  let mediaRecorder = null, recordedChunks = [], recordingStartTime = null, recordingTimer = null;
  let recordedBlob = null, recordedMime = '';

  // TASK-9 START
  // TASK-9c: fires the one-time "lovely amoeba" entrance animation on
  // top of the panel. Purely decorative and non-blocking — appended
  // after the live thread's real content is already in the DOM, and
  // self-removes on animationend (with a timeout fallback in case that
  // event doesn't fire) so it never lingers or intercepts input via its
  // pointer-events:none overlay in the meantime.
  function triggerBlobIntro() {
    const overlay = el('div', { class: 'pcw-blob-intro' }, [
      el('div', { class: 'pcw-blob pcw-blob-1' }),
      el('div', { class: 'pcw-blob pcw-blob-2' }),
      el('div', { class: 'pcw-blob pcw-blob-3' }),
    ]);
    const cleanup = () => { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    overlay.addEventListener('animationend', cleanup);
    panelEl.appendChild(overlay);
    setTimeout(cleanup, 1400); // fallback in case animationend is missed
  }
  // TASK-9 END

  // TASK-9 START
  // TASK-9c: added the trailing `playIntroAnimation` parameter to this
  // pre-existing function (default undefined/falsy, so every other
  // caller is unaffected) — set true only by the fresh pre-chat-submit
  // call site, read below to decide whether to fire triggerBlobIntro().
  /* TASK-1 START — added the trailing `sessionToken` parameter, same
     append-at-the-end approach as TASK-9c took just above: every existing
     caller that doesn't pass one gets undefined, which the guard below
     treats as "keep whatever's already in state" rather than clobbering
     it with nothing. */
  function openLiveThread(chatId, fullName, email, status, skipRestore, playIntroAnimation, sessionToken) {
  // TASK-9 END
  /* TASK-1 END */
    state.mode = 'live';
    state.chatId = chatId;
    /* TASK-1 START — only overwrite state.sessionToken when a real one was
       passed in. rebuildLiveView()/pollOnce() etc. never call
       openLiveThread() again mid-session, so in practice this only matters
       for resumeStoredChat(), which already sets state.sessionToken itself
       from localStorage BEFORE calling openLiveThread() — passing
       undefined here must not blank that back out. */
    if (sessionToken) state.sessionToken = sessionToken;
    /* TASK-1 END */
    state.fullName = fullName;
    state.email = email;
    state.status = status;
    state.lastMessageId = skipRestore ? (parseInt(localStorage.getItem(CONFIG.storageKeyLastMsg), 10) || 0) : 0;
    state.lastEventId = 0;
    state.draftKey = chatId;
    state.pollHasRunOnce = false; // suppress receive sound spam on initial history load

    localStorage.setItem(CONFIG.storageKeyChatId, chatId);
    if (fullName) localStorage.setItem('pc_chat_name', fullName);
    if (email) localStorage.setItem('pc_chat_email', email);
    /* TASK-1 START — persist the session token the same way chatId/name/
       email already are, so a page reload can send it straight back to
       chat-poll.php via resumeStoredChat() without needing a fresh
       chat-start.php round-trip. */
    if (state.sessionToken) localStorage.setItem(CONFIG.storageKeyToken, state.sessionToken);
    /* TASK-1 END */
    pcwLockSyncFromServer(); // TASK-4 FIX — reconcile this device's lock-preference mirror against the real per-thread server row now that chatId is known; see that function's own comment for why this was missing
    updateLauncherButtonState();

    headerTitleEl.textContent = fullName || 'Live Chat';
    headerSubEl.textContent = chatId;

    // Add a back/options button to the right of the header title
    // so users can exit the persistent session and return to the launcher
    // (to switch to Chat by Email, start a fresh chat, or use a different email/chatId)
    const existingBackBtn = panelEl.querySelector('.pcw-header-back');
    if (existingBackBtn) existingBackBtn.remove();
    const backBtn = el('button', { class: 'pcw-icon-btn pcw-header-back', type: 'button', title: 'Back to options / Start different chat' });
    backBtn.innerHTML = arrowLeftSvg;
    backBtn.addEventListener('click', () => {
      // Clear stored session so the launcher shows fresh choices
      if (confirm('Go back to the start? Your current chat will still be saved under your chat ID — you can return to it anytime.')) {
        stopPolling();
        state.mode = null;
        renderLauncher();
      }
    });
    // Insert back button before the close button in the header
    const headerBtns = panelEl.querySelector('.pcw-header-btns');
    if (headerBtns) headerBtns.insertBefore(backBtn, headerBtns.firstChild);

    bodyEl.innerHTML = '';
    bodyEl.classList.add('pcw-chat-body');

    messagesEl = el('div', { class: 'pcw-messages' });
    const idPill = el('div', { class: 'pcw-chat-id-pill' }, chatId);
    messagesEl.appendChild(idPill);
    bodyEl.appendChild(messagesEl);

    bodyEl.appendChild(buildComposer());

    dlog('live thread opened: ' + chatId);

    // No need to manually pre-insert a ticket-closed notice here — lastEventId
    // is 0 on every fresh open, so the first poll naturally replays the real
    // ticket_closed event (along with all messages) in correct chronological
    // order. Pre-inserting it here was the bug: it landed before history
    // loaded, then got pushed to the top once messages appended after it.

    // TASK-9 START
    // TASK-9c: fire the entrance animation only for a genuinely fresh
    // pre-chat submission (see the call site in the pre-chat gate's
    // submit handler below) — never on resumeStoredChat(), so returning
    // to an already-open session on page reload doesn't replay it.
    // Placed after the composer/messages are already appended above, so
    // it never delays the panel becoming usable.
    if (playIntroAnimation) triggerBlobIntro();
    // TASK-9 END

    loadDraft();
    loadUnreadCount();
    startPolling();
  }

  function avatarNode(name, photoUrl, isUser) {
    if (photoUrl) {
      // photo_url is stored as a relative path (e.g. 'chat-admin-photos/file.jpg')
      // Widget loads from public root, so must prefix with /admin/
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
    const linkIcon = el('span', { 'aria-hidden': 'true', html: linkSvg, class: 'pcw-jb-link-icon' });
    const adminPerson = el('div', { class: 'pcw-jb-person' }, [
      avatarNode(adminName, adminPhoto, false),
      el('span', {}, [
        adminName,
        blueCheck ? el('span', { 'aria-hidden': 'true', html: circleCheckSvg, class: 'pcw-jb-bluecheck' }) : null,
      ]),
      el('span', { class: 'pcw-jb-position' }, `· ${adminPosition}`),
    ]);
    line2.appendChild(userPerson);
    line2.appendChild(linkIcon);
    line2.appendChild(adminPerson);
    banner.appendChild(line2);

    return banner;
  }

  // TASK-8 START (8a — bot response pacing)
  // ── Task 8a: believable bot-reply pacing. The bot's message is already
  //    inserted into chat_messages exactly as before (chat-send.php /
  //    chat-start.php are untouched) — this only changes how an
  //    already-arrived bot message is revealed to the customer: a short
  //    "processing" pause (shown as the same typing-dots already used for
  //    a human admin) followed by a typewriter-style reveal of the text.
  //    Purely cosmetic, and never delays anything else in the merge loop
  //    since the placeholder is appended synchronously to hold the
  //    message's correct chronological position immediately. ──
  function appendBotMessageWithDelay(msg) {
    const placeholder = el('div', { class: 'pcw-typing-dots pcw-bot-processing' }, [el('span'), el('span'), el('span')]);
    const wasBottom = isScrolledToBottom();
    messagesEl.appendChild(placeholder);
    if (wasBottom) messagesEl.scrollTop = messagesEl.scrollHeight;

    // Understated pause, randomized slightly so it doesn't feel mechanical —
    // long enough to read as "thinking", short enough not to feel like a stall.
    const delay = 700 + Math.random() * 700;
    setTimeout(() => {
      // The panel may have been closed and rebuilt (rebuildLiveView) while
      // we were waiting, tearing this placeholder out of the live DOM —
      // if so, that rebuild will already render the message normally, so
      // bail out here rather than risk inserting a duplicate.
      if (!placeholder.isConnected) return;
      // Re-check scroll position live rather than reusing the `wasBottom`
      // captured before the pause: the customer may have deliberately
      // scrolled up to reread something during the ~1s delay, and forcing
      // them back down at reveal time would fight that on-purpose action.
      const stillBottom = isScrolledToBottom();
      const row = renderMessage(msg);
      placeholder.replaceWith(row);
      if (stillBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
      // The notification sound fires HERE, at the moment the message
      // actually becomes visible — not back when it silently arrived
      // (see the caller in handlePollResult, which deliberately skips
      // its own immediate pcwPlayReceiveSound() call for a bot message
      // for this exact reason). Playing the "ding" during the silent
      // processing pause, seconds before anything is visible, would
      // undercut the whole point of the pause.
      pcwPlayReceiveSound();
      if (msg.msg_type === 'text') {
        const textEl = row.querySelector('.pcw-msg-bubble > span');
        typewriterReveal(textEl, msg.body || '', () => {
          if (stillBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
        });
      }
    }, delay);
  }

  // ── Reveals text progressively instead of popping in all at once.
  //    Speed scales with message length so even a long reply finishes in
  //    well under a second — modern and understated, not a slow gimmicky
  //    letter-by-letter crawl. ──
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
  // TASK-8 END (8a — bot response pacing)

  function renderMessage(msg) {
    // Defensive normalization: if from_type is somehow not one of the four
    // known values (e.g. 'bot' was rejected by a database that hasn't had
    // chat-migrate.php run yet, silently truncating to an empty string
    // under certain SQL modes), treat it as 'admin' rather than falling
    // through with no matching CSS class and rendering unstyled.
    const knownTypes = ['user', 'admin', 'system', 'bot'];
    if (!knownTypes.includes(msg.from_type)) {
      dlog('unexpected from_type "' + msg.from_type + '" on message ' + msg.id + ' — check that chat-migrate.php has been run (adds "bot" to the from_type ENUM)', 'error');
      msg.from_type = 'admin';
    }

    const row = el('div', { class: 'pcw-msg-row ' + msg.from_type });

    if (msg.from_type === 'system') {
      row.appendChild(el('div', { class: 'pcw-msg-bubble' }, msg.body));
      return row;
    }

    const isUser = msg.from_type === 'user';
    const avatar = isUser
      ? avatarNode(state.fullName, null, true)
      : avatarNode(msg.admin_name, msg.admin_photo, false);
    row.appendChild(avatar);

    const col = el('div', {});
    if (!isUser && msg.admin_name) {
      // Admin sender name with blue checkmark inline — always visible on every admin bubble
      const senderRow = el('div', { class: 'pcw-msg-sender' });
      senderRow.appendChild(document.createTextNode(msg.admin_name));
      if (msg.admin_blue_check) {
        senderRow.appendChild(el('span', { 'aria-hidden': 'true', html: circleCheckSvg, class: 'pcw-jb-bluecheck', style: 'margin-inline-start:4px;font-size:11px;' }));
      }
      col.appendChild(senderRow);
    }

    const bubble = el('div', { class: 'pcw-msg-bubble' });
    const bodyTextEl = el('span', {});
    if (msg.msg_type === 'text') {
      bodyTextEl.textContent = msg.body;
      bubble.appendChild(bodyTextEl);
      // TASK-1b START — read-aloud only makes sense for messages the
      // customer is reading, i.e. from the admin/bot side (!isUser) —
      // there'd be nothing useful in reading the customer's own words
      // back to them. Also skips empty/deleted bodies implicitly since
      // pcwSpeak() no-ops on falsy text.
      if (!isUser && msg.body) {
        bubble.appendChild(buildReadAloudButton(() => msg.body));
      }
      // TASK-1b END
    } else if (msg.msg_type === 'image') {
      const p = msg.media_path ? '/admin/' + msg.media_path : '';
      const img = el('img', { src: p, style: 'max-width:220px;border-radius:8px;display:block;cursor:pointer;' });
      img.addEventListener('click', () => window.open(p, '_blank'));
      bubble.appendChild(img);
    } else if (msg.msg_type === 'video') {
      const p = msg.media_path ? '/admin/' + msg.media_path : '';
      const vid = el('video', { src: p, controls: 'controls', style: 'max-width:220px;border-radius:8px;display:block;' });
      bubble.appendChild(vid);
    } else if (msg.msg_type === 'audio') {
      bubble.appendChild(buildAudioBar('/admin/' + msg.media_path, msg));
    }
    col.appendChild(bubble);
    // TASK-1a START — transcript control only applies to this task's
    // direction: an admin's own voice message, viewed by the customer.
    // 'bot' never sends audio (text-only, per v2.1), so admin-only here
    // is the complete set for this task's scope. Placed after the bubble
    // so it renders directly beneath the audio player, not above it.
    if (msg.msg_type === 'audio' && msg.from_type === 'admin') {
      col.appendChild(buildTranscriptControl(msg));
    }
    // TASK-1a END

    // ── Meta row: timestamp + persistent "Edited" tag (clickable to reveal
    //    the original pre-edit text). This row fades out and is replaced by
    //    the edit/delete action buttons when the bubble is tapped, then
    //    fades back in once editing is cancelled or saved.
    const metaRow = el('div', { class: 'pcw-msg-meta-row' });
    const timeEl = el('span', { class: 'pcw-msg-time' }, formatTime(msg.created_at));
    metaRow.appendChild(timeEl);

    let editedBtn = null;
    let originalRevealEl = null;
    if (msg.msg_type === 'text' && msg.edited_at) {
      editedBtn = el('button', { type: 'button', class: 'pcw-edited-tag-btn' }, 'Edited');
      metaRow.appendChild(editedBtn);

      // Clicking "Edited" toggles a fade-in reveal of the original text,
      // stored server-side in original_body from the very first edit.
      if (msg.original_body) {
        originalRevealEl = el('div', { class: 'pcw-original-reveal' }, [
          el('div', { class: 'pcw-original-reveal-label' }, 'Original message'),
          el('div', { class: 'pcw-original-reveal-text' }, msg.original_body),
        ]);
        editedBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const isShown = originalRevealEl.classList.toggle('show');
          editedBtn.classList.toggle('active', isShown);
        });
      }
    }
    col.appendChild(metaRow);
    if (originalRevealEl) col.appendChild(originalRevealEl);

    // ── Edit/delete: tap the bubble to fade out the meta row and fade in
    //    edit/delete buttons in its place. Works identically on mobile and
    //    desktop (no time window — can edit/delete anytime, per decision).
    if (isUser && msg.msg_type === 'text' && !msg.deleted_at) {
      const actions = el('div', { class: 'pcw-msg-actions' });
      const editBtn = el('button', { type: 'button', class: 'pcw-msg-action-btn' }, [el('span', { 'aria-hidden': 'true', html: penSvg }), ' Edit']);
      const deleteBtn = el('button', { type: 'button', class: 'pcw-msg-action-btn' }, [el('span', { 'aria-hidden': 'true', html: trashSvg }), ' Delete']);
      editBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleActionsVisible(false);
        startInlineEdit(msg, bubble, bodyTextEl, metaRow, timeEl, editedBtn, originalRevealEl);
      });
      deleteBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteOwnMessage(msg, row); });
      actions.appendChild(editBtn);
      actions.appendChild(deleteBtn);
      col.appendChild(actions);

      function toggleActionsVisible(show) {
        actions.classList.toggle('show', show);
        metaRow.classList.toggle('faded', show);
        if (originalRevealEl) originalRevealEl.classList.remove('show'); // hide original preview while editing
        if (editedBtn) editedBtn.classList.remove('active');
      }

      let autoHideTimer;
      bubble.style.cursor = 'pointer';
      bubble.addEventListener('click', (e) => {
        e.stopPropagation();
        const willShow = !actions.classList.contains('show');
        toggleActionsVisible(willShow);
        clearTimeout(autoHideTimer);
        if (willShow) {
          autoHideTimer = setTimeout(() => toggleActionsVisible(false), 4000);
        }
      });

      // Expose the toggle so startInlineEdit's save/cancel can call it back
      bubble._pcwHideActions = () => toggleActionsVisible(false);
    }

    row.appendChild(col);

    return row;
  }

  function startInlineEdit(msg, bubble, bodyTextEl, metaRow, timeEl, editedBtn, originalRevealEl) {
    const textarea = el('textarea', { class: 'pcw-edit-input', rows: '2' });
    textarea.value = msg.body;
    bubble.innerHTML = '';
    bubble.appendChild(textarea);
    textarea.focus();

    const restoreNormalView = () => {
      bubble.innerHTML = '';
      bubble.appendChild(bodyTextEl);
      if (bubble._pcwHideActions) bubble._pcwHideActions();
    };

    const finishEdit = async (save) => {
      if (!save) {
        restoreNormalView();
        return;
      }
      const newBody = textarea.value.trim();
      if (!newBody || newBody === msg.body) {
        restoreNormalView();
        return;
      }
      try {
        const json = await apiPost('chat-message-edit.php', { chatId: state.chatId, messageId: msg.id, body: newBody });
        if (json.success) {
          // Capture original_body locally on the FIRST edit only, mirroring
          // the server's own first-edit-only preservation logic, so the
          // reveal-original feature works immediately without a re-poll.
          if (!msg.original_body) {
            msg.original_body = msg.body;
          }
          bodyTextEl.textContent = newBody;
          msg.body = newBody;
          msg.edited_at = new Date().toISOString();
          restoreNormalView();

          // Add the persistent "Edited" tag now if this was the first edit
          // (it wasn't rendered originally since msg.edited_at was empty then)
          if (!editedBtn) {
            editedBtn = el('button', { type: 'button', class: 'pcw-edited-tag-btn' }, 'Edited');
            metaRow.appendChild(editedBtn);
            const reveal = el('div', { class: 'pcw-original-reveal' }, [
              el('div', { class: 'pcw-original-reveal-label' }, 'Original message'),
              el('div', { class: 'pcw-original-reveal-text' }, msg.original_body),
            ]);
            metaRow.parentNode.insertBefore(reveal, metaRow.nextSibling);
            editedBtn.addEventListener('click', (e) => {
              e.stopPropagation();
              const isShown = reveal.classList.toggle('show');
              editedBtn.classList.toggle('active', isShown);
            });
          }
          dlog('message edited: ' + msg.id);
        } else {
          alert('Could not edit message: ' + (json.error || 'unknown error'));
          restoreNormalView();
        }
      } catch (err) {
        alert('Network error — could not edit message.');
        restoreNormalView();
      }
    };

    textarea.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finishEdit(true); }
      if (e.key === 'Escape') { finishEdit(false); }
    });
    textarea.addEventListener('blur', () => finishEdit(true));
  }

  /* TASK-admin234-1a START — Voice message transcription handler */
  async function handleTranscriptClick(btn, msg, chatId, sessionToken) {
    const messageId = msg.id;
    const mediaPath = btn.dataset.mediaPath;
    const hasTranscript = btn.dataset.hasTranscript === '1';

    // If we already have a transcript, show it
    if (hasTranscript && msg.transcript) {
      showTranscriptPanel(btn, msg.transcript, msg.preferred_chat_language || 'en');
      return;
    }

    // Otherwise, fetch from server (might have been generated by admin side)
    btn.disabled = true;
    btn.innerHTML = spinnerSvg + ' Loading...';;

    try {
      const r = await apiGet('chat-transcript.php', {
        messageId: messageId,
        chatId: chatId,
        sessionToken: sessionToken
      });
      if (r.success && r.transcript) {
        // Update message object and button state
        msg.transcript = r.transcript;
        btn.dataset.hasTranscript = '1';
        btn.classList.add('transcribed');
        btn.innerHTML = fileAltSvg + ' View Transcript';
        btn.disabled = false;
        showTranscriptPanel(btn, r.transcript, r.preferred_chat_language || 'en');
      } else if (r.success && !r.transcript) {
        // No transcript yet - generate it client-side using Transformers.js
        btn.innerHTML = spinnerSvg + ' Transcribing...';;
        await generateTranscriptClientSide(btn, msg, mediaPath, chatId, sessionToken);
      } else {
        throw new Error(r.error || 'Failed to load transcript');
      }
    } catch (e) {
      dlog('Transcript load failed: ' + e.message, 'error');
      btn.innerHTML = fileAltSvg + ' View Transcript';
      btn.disabled = false;
      alert('Could not load transcript: ' + e.message);
    }
  }

  async function generateTranscriptClientSide(btn, msg, mediaPath, chatId, sessionToken) {
    // Load Transformers.js dynamically
    if (!window.TransformersLoaded) {
      btn.innerHTML = spinnerSvg + ' Loading AI model...';;
      try {
        // Load Transformers.js from CDN - exposes global pipeline()
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2';
        script.onload = () => { window.TransformersLoaded = true; };
        script.onerror = () => { throw new Error('Failed to load Transformers.js'); };
        document.head.appendChild(script);
        await new Promise((resolve, reject) => {
          script.onload = resolve;
          script.onerror = reject;
        });
      } catch (e) {
        btn.innerHTML = fileAltSvg + ' View Transcript';
        btn.disabled = false;
        alert('Failed to load transcription engine. Please try again.');
        return;
      }
    }

    // Use global pipeline function exposed by Transformers.js CDN script
    const pipeline = window.pipeline;
    if (!pipeline) {
      btn.innerHTML = fileAltSvg + ' View Transcript';
      btn.disabled = false;
      alert('Transcription engine not available.');
      return;
    }

    btn.innerHTML = '<span class="pcw-transcript-loading"><span class="pcw-transcript-loading__spinner"></span> Transcribing audio...</span>';

    try {
      // Fetch audio file
      const audioResponse = await fetch(mediaPath);
      const audioBlob = await audioResponse.blob();
      const audioArrayBuffer = await audioBlob.arrayBuffer();

      // Create Whisper pipeline (English model)
      btn.innerHTML = '<span class="pcw-transcript-loading"><span class="pcw-transcript-loading__spinner"></span> Loading Whisper model...</span>';
      const transcriber = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', {
        progress_callback: (progress) => {
          if (progress.status === 'downloading') {
            btn.innerHTML = `<span class="pcw-transcript-loading"><span class="pcw-transcript-loading__spinner"></span> Downloading model: ${Math.round(progress.progress * 100)}%</span>`;
          }
        }
      });

      btn.innerHTML = '<span class="pcw-transcript-loading"><span class="pcw-transcript-loading__spinner"></span> Transcribing...</span>';
      const result = await transcriber(audioArrayBuffer, {
        language: 'english',
        task: 'transcribe'
      });

      const transcript = result.text?.trim() || '';

      if (!transcript) {
        throw new Error('No speech detected in audio');
      }

      // Save transcript to server
      const saveResponse = await apiPost('chat-transcript.php', {
        messageId: msg.id,
        chatId: chatId,
        transcript: transcript,
        sessionToken: sessionToken
      });

      if (!saveResponse.success) {
        throw new Error(saveResponse.error || 'Failed to save transcript');
      }

      // Update message and button
      msg.transcript = transcript;
      btn.dataset.hasTranscript = '1';
      btn.classList.add('transcribed');
      btn.innerHTML = fileAltSvg + ' View Transcript';
      btn.disabled = false;

      // Show transcript panel
      showTranscriptPanel(btn, transcript, 'en');

    } catch (e) {
      dlog('Transcription failed: ' + e.message, 'error');
      btn.innerHTML = fileAltSvg + ' View Transcript';
      btn.disabled = false;
      alert('Transcription failed: ' + e.message);
    }
  }

  function showTranscriptPanel(btn, transcript, preferredLanguage) {
    // Remove any existing transcript panel
    const existingPanel = btn.parentNode.querySelector('.pcw-transcript-panel');
    if (existingPanel) existingPanel.remove();

    // Create transcript panel
    const panel = document.createElement('div');
    panel.className = 'pcw-transcript-panel';
    panel.innerHTML = `
      <div class="pcw-transcript-panel__header">
        <span>Transcript</span>
        <span class="pcw-transcript-panel__lang">Language: ${preferredLanguage.toUpperCase()}</span>
      </div>
      <div class="pcw-transcript-panel__text">${escapeHtml(transcript)}</div>
      <div class="pcw-transcript-panel__actions">
        <button type="button" class="pcw-transcript-panel__btn" data-action="copy">
          ${copySvg} Copy
        </button>
        <button type="button" class="pcw-transcript-panel__btn secondary" data-action="close">
          ${timesSvg} Close
        </button>
      </div>
    `;

    // Add click handlers
    panel.querySelector('[data-action="copy"]').addEventListener('click', () => {
      navigator.clipboard.writeText(transcript).then(() => {
        const copyBtn = panel.querySelector('[data-action="copy"]');
        const originalText = copyBtn.innerHTML;
        copyBtn.innerHTML = checkSvg + ' Copied!';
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

    // Insert after the button
    btn.parentNode.insertBefore(panel, btn.nextSibling);
  }
  /* TASK-admin234-1a END */

  async function deleteOwnMessage(msg, row) {
    if (!confirm('Delete this message?')) return;
    try {
      const json = await apiPost('chat-message-delete.php', { chatId: state.chatId, messageId: msg.id });
      if (json.success) {
        pcwPlayDeleteSound();
        row.querySelector('.pcw-msg-bubble').outerHTML = '<div class="pcw-msg-bubble pcw-msg-deleted-tombstone">This message was deleted</div>';
        const actions = row.querySelector('.pcw-msg-actions');
        if (actions) actions.remove();
        const metaRow = row.querySelector('.pcw-msg-meta-row');
        if (metaRow) metaRow.remove();
        const reveal = row.querySelector('.pcw-original-reveal');
        if (reveal) reveal.remove();
        dlog('message deleted: ' + msg.id);
      } else {
        alert('Could not delete message: ' + (json.error || 'unknown error'));
      }
    } catch (err) {
      alert('Network error — could not delete message.');
    }
  }

  function buildAudioBar(src, msg) {
    // Use a DOM <audio> element — cross-browser safe including iOS Safari.
    // The detached Audio() object used previously can be blocked by mobile browsers.
    const wrap = el('div', { class: 'pcw-audio-bar' });
    const audioEl = document.createElement('audio');
    audioEl.src = src;
    audioEl.controls = true;
    audioEl.style.cssText = 'flex:1;min-width:0;height:36px;';
    wrap.appendChild(audioEl);
    return wrap;
  }

  function buildDownloadChip(mediaPath, type, iconClass) {
    // Renders sent images/videos as a downloadable link rather than
    // inline media — reduces storage load, speeds up previous-chat history
    // loading, and works consistently across all browsers without inline
    // rendering quirks. (Option 3 decision, confirmed in planning.)
    const absPath = mediaPath ? '/admin/' + mediaPath : '#';
    const filename = mediaPath ? mediaPath.split('/').pop() : (type === 'image' ? 'image' : 'video');
    const chip = el('a', {
      href: absPath,
      download: filename,
      class: 'pcw-download-chip',
      target: '_blank',
    }, [
      el('span', { 'aria-hidden': 'true', html: a11yIconSvg(iconClass) }),
      el('span', { class: 'pcw-download-name' }, filename),
      el('span', { 'aria-hidden': 'true', html: downloadSvg, class: 'pcw-download-arrow' }),
    ]);
    return chip;
  }

  // TASK-1a START — "View transcript" control for an admin's voice message,
  // shown to the customer. Fetches (and server-side caches) a text
  // transcription via chat-transcribe.php. Read-only and self-contained:
  // per Directive 17, this never translates anything — it just presents
  // the admin's own English speech as readable, selectable/copyable text,
  // since a human still has to manually translate it for the customer.
  function buildTranscriptControl(msg) {
    const wrap = el('div', { class: 'pcw-transcript-wrap' });
    const btn = el('button', { type: 'button', class: 'pcw-transcript-btn' }, [
      el('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', html:
        '<path d="M4 6h16M4 12h10M4 18h7"/>' }),
      document.createTextNode('View transcript'),
    ]);
    wrap.appendChild(btn);

    let box = null; // built lazily on first click, then just toggled
    // TASK-1a REVISED (second verification round, part 2) — handle to the
    // most recent failure message, so a retry can remove it first. Before
    // this, every failed attempt appended a fresh error box that nothing
    // ever removed, so three failed clicks left three stacked error boxes.
    let errBox = null;

    btn.addEventListener('click', async () => {
      if (box) {
        // Already fetched once — just toggle visibility, no re-fetch.
        const showing = box.style.display !== 'none';
        box.style.display = showing ? 'none' : '';
        btn.textContent = '';
        btn.appendChild(el('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', html:
          '<path d="M4 6h16M4 12h10M4 18h7"/>' }));
        btn.appendChild(document.createTextNode(showing ? 'View transcript' : 'Hide transcript'));
        return;
      }

      if (errBox) { errBox.remove(); errBox = null; } // TASK-1a REVISED — clear the previous failure first

      btn.disabled = true;
      btn.textContent = 'Transcribing...';

      try {
        const json = await apiPost('chat-transcribe.php', { chatId: state.chatId, messageId: msg.id });
        btn.disabled = false;

        if (!json.success) {
          errBox = el('div', { class: 'pcw-transcript-box pcw-transcript-error' },
            'Could not transcribe this voice message: ' + (json.error || 'unknown error'));
          wrap.appendChild(errBox);
          btn.textContent = '';
          btn.appendChild(document.createTextNode('Try again'));
          // box stays null on purpose: a failure is never cached client-side, so the next click is a real retry
          return;
        }

        box = el('div', { class: 'pcw-transcript-box' });
        const textEl = el('div', {}, json.transcript);
        box.appendChild(textEl);

        // TASK-1a REVISED — low-confidence warning, shown only when the
        // backend actually computed a heuristic (see chat-config.php) and
        // it came back under 0.5. Absent/null confidence (e.g. no usable
        // segments) shows nothing here rather than a false "low confidence"
        // claim — this is "uncertain," not "known to be inaccurate."
        if (typeof json.confidence === 'number' && json.confidence < 0.5) {
          // TASK-1a REVISED (design-system compliance pass) — icon added
          // alongside the matching CSS fix above; see that comment for why.
          // Section 11's "INFO/ALERT ICON (Warning Box)" SVG, via
          // currentColor so it inherits the tag's #f59e0b text color.
          box.appendChild(el('div', { class: 'pcw-transcript-lowconf-tag' }, [
            el('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', html:
              '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>' }),
            document.createTextNode('This transcript may be inaccurate — the audio was hard to make out clearly.'),
          ]));
        }

        // TASK-1b START — read-aloud on top of the transcribed text, same
        // as this task adds to plain text bubbles above. Placed here too
        // since the task explicitly asks for read-aloud "on top of
        // whatever text is on-screen (transcribed or eventually
        // translated)" — a transcript is exactly that.
        box.appendChild(buildReadAloudButton(() => json.transcript));
        // TASK-1b END

        if (json.preferredChatLanguage) {
          box.appendChild(el('div', { class: 'pcw-transcript-lang' },
            'Your selected chat language: ' + json.preferredChatLanguage));
        }

        const copyBtn = el('button', { type: 'button', class: 'pcw-transcript-copy' }, [
          el('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', html:
            '<rect x="9" y="9" width="11" height="11" rx="1"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>' }),
          document.createTextNode('Copy'),
        ]);
        // TASK-1a REVISED (second verification round) — added .catch(),
        // matching this project's own existing clipboard-copy pattern
        // (the debug-log copy button in admin-dashboard.html already pairs
        // every navigator.clipboard.writeText() with a .catch()). Without
        // it, a denied clipboard permission or an insecure (non-HTTPS)
        // context throws an unhandled promise rejection and the button
        // silently does nothing — the person clicking "Copy" never finds
        // out it didn't work.
        copyBtn.addEventListener('click', () => {
          navigator.clipboard.writeText(json.transcript).then(() => {
            copyBtn.lastChild.textContent = 'Copied';
            setTimeout(() => { copyBtn.lastChild.textContent = 'Copy'; }, 1500);
          }).catch(() => {
            dlog('transcript copy to clipboard failed', 'warn');
            copyBtn.lastChild.textContent = 'Copy failed';
            setTimeout(() => { copyBtn.lastChild.textContent = 'Copy'; }, 1500);
          });
        });
        box.appendChild(copyBtn);

        wrap.appendChild(box);
        btn.textContent = '';
        btn.appendChild(document.createTextNode('Hide transcript'));
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'Try again';
        dlog('transcript fetch failed: ' + err, 'error');
      }
    });

    return wrap;
  }
  // TASK-1a END

  function formatTime(isoStr) {
    if (!isoStr) return '';
    const d = new Date(isoStr.replace(' ', 'T'));
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  // ============================================
  // POLLING (Tier 1 item 8 — 2-3s focused, ~15s blurred)
  // ============================================
  let tabFocused = !document.hidden;
  document.addEventListener('visibilitychange', () => {
    tabFocused = !document.hidden;
    dlog('tab visibility changed, focused=' + tabFocused);
  });

  function startPolling() {
    stopPolling();
    pollOnce();
  }

  function stopPolling() {
    if (state.pollTimer) {
      clearTimeout(state.pollTimer);
      state.pollTimer = null;
    }
  }

  async function pollOnce() {
    if (!state.chatId || state.mode !== 'live' || state.pollInFlight) {
      scheduleNextPoll();
      return;
    }
    state.pollInFlight = true;
    try {
      const json = await apiGet('chat-poll.php', {
        chatId: state.chatId,
        lastMessageId: state.lastMessageId,
        lastEventId: state.lastEventId,
      });
      if (json.success) {
        handlePollResult(json);
      } else {
        pcwLockOnPollRejected(); // TASK-4 FIX — a rejected poll on an open panel may mean the server just locked this chat (token invalidated)
      }
    } catch (err) {
      dlog('poll failed: ' + err.message, 'error');
    }
    pcwLockBackgroundCheck(); // TASK-4 FIX — piggyback the delayed-lock server check on this existing poll tick; see its own comment above for why this is required, not cosmetic
    state.pollInFlight = false;
    scheduleNextPoll();
  }

  function scheduleNextPoll() {
    if (state.mode !== 'live') return;
    // Keep polling even while the panel is closed (at the slower blurred
    // interval) so the unread badge and launcher dot can reflect new
    // activity without requiring the user to reopen the panel first.
    const interval = (tabFocused && state.panelOpen) ? CONFIG.pollIntervalFocused : CONFIG.pollIntervalBlurred;
    state.pollTimer = setTimeout(pollOnce, interval);
  }

  function handlePollResult(json) {
    let scrolledToBottom = isScrolledToBottom();

    // v2.0: bot messages don't have a chat_admin_profiles row to LEFT JOIN
    // against, so attach the bot's public name/photo here before rendering —
    // renderMessage() then treats a 'bot' message exactly like an 'admin'
    // one (avatar + name shown), no separate render branch needed.
    const botInfo = json.botProfile || null;
    if (botInfo && json.messages) {
      json.messages.forEach(m => {
        if (m.from_type === 'bot') {
          m.admin_name = botInfo.name;
          m.admin_photo = botInfo.photoUrl;
        }
      });
    }

    /* TASK-admin234-1a START — Attach preferred_chat_language to each message for transcript display */
    const preferredLang = json.preferred_chat_language || 'en';
    if (json.messages) {
      json.messages.forEach(m => {
        m.preferred_chat_language = preferredLang;
      });
    }
    /* TASK-admin234-1a END */

    // Merge events and messages into one true chronological sequence by
    // created_at (id is the tiebreaker within the same array, since IDs are
    // independent auto-increment sequences across the two different tables
    // and can't be compared directly against each other). This is what
    // fixes the ticket_closed card always landing at the top — previously
    // ALL events were rendered in one pass, then ALL messages in a second
    // pass, regardless of actual timing.
    const events = (json.events || []).map(e => ({ ...e, _kind: 'event', _time: new Date((e.created_at || '').replace(' ', 'T')).getTime() || 0 }));
    const messages = (json.messages || []).map(m => ({ ...m, _kind: 'message', _time: new Date((m.created_at || '').replace(' ', 'T')).getTime() || 0 }));
    const merged = [...events, ...messages].sort((a, b) => {
      if (a._time !== b._time) return a._time - b._time;
      // Same timestamp (second-resolution ties are common) — events from
      // the events table and messages from the messages table can't be
      // ordered against each other by id, so fall back to insertion order
      // (events array was concatenated first, preserving a stable sort).
      return 0;
    });

    merged.forEach(item => {
      if (item._kind === 'event') {
        const evt = item;
        state.lastEventId = Math.max(state.lastEventId, evt.id);
        if (!messagesEl) return;
        const existingBanner = messagesEl.querySelector('.pcw-joined-banner');
        if (evt.event_type === 'admin_joined') {
          // Update or add the joined banner — never remove it first,
          // so there's no flicker if admin_joined fires more than once
          // (e.g. auto-claim on first reply while thread was waiting).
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
          // TASK-8 START (8c — rating-notification persistence bug)
          // Task 8c: a stale, never-rated/never-dismissed prompt from a
          // PRIOR Done cycle should already have been cleared client-side
          // the moment the customer reopened this thread (see
          // dismissStaleTicketClosedPrompt(), called from
          // sendComposedMessage()) — this querySelector should normally
          // find nothing left over at this point. It's kept anyway as a
          // defensive fallback (e.g. a second tab, or a full-history
          // replay where the reopen-time removal never had a chance to
          // run) so a leftover card is still swapped rather than stacked.
          // TASK-8 END (8c — rating-notification persistence bug)
          const existing = messagesEl.querySelector('.pcw-ticket-closed');
          const card = buildTicketClosedCard(evt);
          if (existing) {
            existing.replaceWith(card);
          } else {
            messagesEl.appendChild(card);
          }
          activeDotEl.classList.remove('show');
        }
      } else {
        const msg = item;
        const isGenuinelyNew = msg.id > state.lastMessageId;
        state.lastMessageId = Math.max(state.lastMessageId, msg.id);
        // TASK-8 START (8a — bot response pacing)
        // Task 8a: whether a bot message's notification sound plays here
        // (immediately) or is deferred until it's actually revealed.
        // Must mirror the exact same condition used below to decide
        // whether appendBotMessageWithDelay() actually runs — including
        // messagesEl/panelOpen — otherwise a bot message arriving while
        // the panel is closed (where the delayed-reveal branch never
        // executes at all) would silently lose its notification sound
        // entirely, since neither branch would end up playing it.
        const isDelayedBotReveal = !!(messagesEl && state.panelOpen) &&
          msg.from_type === 'bot' && isGenuinelyNew && state.pollHasRunOnce;
        if (messagesEl && state.panelOpen) {
          // Task 8a: a bot reply gets a believable "processing" pause +
          // typewriter reveal instead of popping in instantly — but only
          // on a genuinely live update, never on a full-history replay
          // (state.pollHasRunOnce is false on the first load/reopen —
          // same gate the receive-sound check below already uses, for
          // the identical reason: don't re-animate old history).
          if (isDelayedBotReveal) {
            appendBotMessageWithDelay(msg); // plays the receive sound itself, at reveal time
          } else {
            messagesEl.appendChild(renderMessage(msg));
          }
        }
        // Play the receive sound only for a truly new incoming admin/bot
        // message (not the customer's own message echoing back, and not
        // historical messages replayed on a fresh full-history load) —
        // EXCEPT a bot message going through the delayed reveal above,
        // which plays its own sound once actually visible instead of
        // here, so the "ding" doesn't fire during the silent pause,
        // seconds before the message appears.
        if (isGenuinelyNew && (msg.from_type === 'admin' || msg.from_type === 'bot') && state.pollHasRunOnce && !isDelayedBotReveal) {
          pcwPlayReceiveSound();
        }
        // TASK-8 END (8a — bot response pacing)
        if (!state.panelOpen && msg.from_type === 'admin') {
          state.unreadCount++;
          showUnreadBadge(state.unreadCount);
          // Persist unread count server-side so it survives browser close/reopen
          saveUnreadCount(state.unreadCount);
        }
      }
    });
    state.pollHasRunOnce = true;

    if (json.messages && json.messages.length) {
      localStorage.setItem(CONFIG.storageKeyLastMsg, String(state.lastMessageId));
    }

    state.status = json.status;
    // Keep online/offline dot in sync with thread status on every poll
    if (state.status === 'active') {
      activeDotEl.classList.add('show');
      activeDotEl.style.background = '#10b981';
    } else {
      activeDotEl.classList.remove('show');
    }

    // TASK-8 START (8b — live typing + recording indicator, admin → customer)
    // Task 8b: live typing + voice-recording indicator, admin → customer.
    // adminTyping/adminRecording both come from chat-poll.php reading
    // chat_typing (who='admin' / who='admin_recording' respectively —
    // see chat-typing.php). Recording takes visual priority over plain
    // typing when both are somehow true, since the mic icon is the more
    // specific/useful signal to show.
    //
    // NOTE: excludes .pcw-bot-processing — that placeholder reuses the
    // same .pcw-typing-dots look-and-feel (Task 8a) but represents a
    // completely different, independently-timed thing (a pending bot
    // reply, tracked by its own setTimeout closure). Without this
    // exclusion, an admin typing at the same moment a bot reply is
    // pending could have this block seize and replace the bot's
    // placeholder, permanently orphaning that reply (its setTimeout
    // checks placeholder.isConnected and silently bails once true).
    let typingEl = messagesEl ? messagesEl.querySelector('.pcw-typing-dots:not(.pcw-bot-processing)') : null;
    const wantsRecordingUI = !!json.adminRecording;
    const wantsTypingUI = !!json.adminTyping || wantsRecordingUI;
    if (wantsTypingUI) {
      const isRecordingUI = typingEl ? typingEl.classList.contains('pcw-typing-dots--recording') : null;
      if (!typingEl || isRecordingUI !== wantsRecordingUI) {
        const replacement = wantsRecordingUI
          ? el('div', { class: 'pcw-typing-dots pcw-typing-dots--recording' }, [
              el('span', { 'aria-hidden': 'true', html: microphoneSvg }),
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
    // TASK-8 END (8b — live typing + recording indicator, admin → customer)

    if (scrolledToBottom && messagesEl) {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  }

  // TASK-8 START (8c — rating-notification persistence bug)
  // ── Task 8c: forcibly clears any leftover, unresolved Ticket Closed +
  //    rating card the moment the customer reopens a Done thread by
  //    sending into it, so it never lingers across a subsequent Done
  //    cycle. See the call site in sendComposedMessage(). ──
  function dismissStaleTicketClosedPrompt() {
    if (messagesEl) {
      const stale = messagesEl.querySelector('.pcw-ticket-closed');
      if (stale) stale.remove();
    }
    if (state.chatId) localStorage.removeItem('pc_ticket_closed_' + state.chatId);
  }
  // TASK-8 END (8c — rating-notification persistence bug)

  function buildTicketClosedCard(evt) {
    // Mark this ticket as closed in localStorage so it persists across sessions
    if (state.chatId) {
      localStorage.setItem('pc_ticket_closed_' + state.chatId, '1');
    }

    const wrap = el('div', { class: 'pcw-ticket-closed' });

    const closedNotice = el('div', { class: 'pcw-ticket-closed-notice' }, [
      el('span', { 'aria-hidden': 'true', html: circleCheckSvg, style: 'color:#10b981;margin-inline-end:7px;' }),
      el('strong', {}, 'Ticket Closed'),
      el('span', { style: 'color:#7a6d5f;font-size:12px;margin-inline-start:6px;' },
        'This conversation has been marked resolved, you can start a new chat below'),
    ]);
    wrap.appendChild(closedNotice);

    const adminName = evt.admin_name || 'our team';
    const ratingPrompt = el('div', { class: 'pcw-rating-prompt' });
    ratingPrompt.appendChild(el('div', { class: 'pcw-rating-prompt-title' },
      `How was your experience with ${adminName}?`));

    const btnRow = el('div', { class: 'pcw-rating-btn-row' });
    const dismissBtn = el('button', { type: 'button', class: 'pcw-rating-dismiss-btn' }, 'Dismiss');
    const rateBtn = el('button', { type: 'button', class: 'pcw-primary-btn', style: 'width:auto;padding:8px 18px;font-size:13px;' }, 'Rate');

    dismissBtn.addEventListener('click', () => {
      ratingPrompt.remove();
      // TASK-8 START (8c — rating-notification persistence bug)
      // Task 8c: dismissing genuinely resolves this prompt — clear the
      // persistence flag so a stale, already-handled prompt is never
      // mistaken for an unresolved one later.
      if (state.chatId) localStorage.removeItem('pc_ticket_closed_' + state.chatId);
      // TASK-8 END (8c — rating-notification persistence bug)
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
      el('span', { 'aria-hidden': 'true', html: timesSvg }));
    closeBtn.addEventListener('click', () => form.remove());
    form.appendChild(closeBtn);
    form.appendChild(el('div', { class: 'pcw-rating-form-title' }, 'Share your experience'));

    // Face icon ratings using FA6 outline style (far) — matches screenshot 1
    // FA 6.4.2 is already loaded on the site
    const faces = [
      { score: 1, icon: 'far fa-face-tired',    label: 'Bad' },
      { score: 2, icon: 'far fa-face-frown',     label: 'Poor' },
      { score: 3, icon: 'far fa-face-meh',       label: 'Okay' },
      { score: 4, icon: 'far fa-face-smile',     label: 'Good' },
      { score: 5, icon: 'far fa-face-grin-beam', label: 'Perfect' },
    ];

    let selectedRating = 0;
    const faceRow = el('div', { class: 'pcw-rating-faces' });
    const faceBtns = faces.map(f => {
      const btn = el('button', { type: 'button', class: 'pcw-rating-face', 'data-score': f.score });
      btn.appendChild(el('span', { 'aria-hidden': 'true', html: faceSvgMap[f.icon], class: 'pcw-face-icon' }));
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

    const errMsg = el('div', { style: 'color:#ef4444;font-size:12px;margin-top:6px;display:none;' });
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
        const res = await fetch(CONFIG.apiBase + 'chat-rate.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'submit',
            chatId: state.chatId,
            email: state.email,
            adminId: evt.admin_id || 0,
            adminName: evt.admin_name || '',
            rating: selectedRating,
            comment: textarea.value.trim(),
            /* TASK-1 START — chat-rate.php's submit action now requires a
               valid session token for this chatId, same as every other
               customer-facing write. */
            sessionToken: state.sessionToken,
            /* TASK-1 END */
          }),
        });
        const json = await res.json();
        if (json.success) {
          form.innerHTML = '<div style="text-align:center;padding:16px;color:#10b981;">' + circleCheckSvg + '<strong>Thank you for your feedback!</strong></div>';
          setTimeout(() => form.remove(), 3000);
          // TASK-8 START (8c — rating-notification persistence bug)
          // Task 8c: a submitted rating genuinely resolves this prompt —
          // clear the persistence flag, same as the dismiss path.
          if (state.chatId) localStorage.removeItem('pc_ticket_closed_' + state.chatId);
          // TASK-8 END (8c — rating-notification persistence bug)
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

  // ── Unread count server-side persistence ─────────────────────────────
  async function saveUnreadCount(count) {
    // Store unread count server-side keyed by chatId so it survives browser close.
    // We reuse chat_drafts table with a special key prefix rather than adding a new table.
    if (!state.chatId) return;
    try {
      await fetch(CONFIG.apiBase + 'chat-draft.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        /* TASK-1 START — draftKey 'unread:{chatId}' is one of the two real-
           chat-id shapes chat-draft.php now requires a token for (see that
           file's own TASK-1 comment on the 3 draftKey shapes). */
        body: JSON.stringify({ action: 'save', draftKey: 'unread:' + state.chatId, body: String(count), sessionToken: state.sessionToken }),
        /* TASK-1 END */
      });
    } catch (e) { /* non-critical */ }
  }

  async function loadUnreadCount() {
    if (!state.chatId) return;
    try {
      /* TASK-1 START — same reasoning as saveUnreadCount() above; GET so
         the token goes in the querystring, matching every other GET
         endpoint in this file. */
      const tokenQs = state.sessionToken ? '&sessionToken=' + encodeURIComponent(state.sessionToken) : '';
      const res = await fetch(CONFIG.apiBase + 'chat-draft.php?action=get&draftKey=' + encodeURIComponent('unread:' + state.chatId) + tokenQs);
      /* TASK-1 END */
      const json = await res.json();
      if (json.success && json.draft) {
        const count = parseInt(json.draft, 10) || 0;
        if (count > 0 && !state.panelOpen) {
          state.unreadCount = count;
          showUnreadBadge(count);
        }
      }
    } catch (e) { /* non-critical */ }
  }

  function isScrolledToBottom() {
    if (!messagesEl) return true;
    return messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 60;
  }

  // ============================================
  // COMPOSER — grouped multi-media send (Tier 1 item 12)
  // ============================================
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
    // Enter adds a newline — only the Send button sends (removed Enter-to-send per user request)

    const imageBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Attach images (max 10)' }, el('span', { 'aria-hidden': 'true', html: imageSvg }));
    const imageInput = el('input', { type: 'file', accept: 'image/jpeg,image/png', multiple: 'multiple', style: 'display:none' });
    imageInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      const remaining = 10 - state.composer.imageTokens.length;
      files.slice(0, remaining).forEach(f => handleAttach('image', f));
      if (files.length > remaining) alert(`You can attach up to 10 images. ${files.length - remaining} file(s) were skipped.`);
      imageInput.value = '';
    });
    imageBtn.addEventListener('click', () => imageInput.click());

    const videoBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Attach videos (max 5)' }, el('span', { 'aria-hidden': 'true', html: videoSvg }));
    const videoInput = el('input', { type: 'file', accept: 'video/*', multiple: 'multiple', style: 'display:none' });
    videoInput.addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      const remaining = 5 - state.composer.videoTokens.length;
      files.slice(0, remaining).forEach(f => handleAttach('video', f));
      if (files.length > remaining) alert(`You can attach up to 5 videos. ${files.length - remaining} file(s) were skipped.`);
      videoInput.value = '';
    });
    videoBtn.addEventListener('click', () => videoInput.click());

    micBtnEl = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Record voice message' }, el('span', { 'aria-hidden': 'true', html: microphoneSvg }));
    micBtnEl.addEventListener('click', toggleRecording);

    sendBtnEl = el('button', { type: 'button', class: 'pcw-send-btn', title: 'Send' }, el('span', { 'aria-hidden': 'true', html: paperPlaneSvg }));
    sendBtnEl.addEventListener('click', sendComposedMessage);

    const row = el('div', { class: 'pcw-composer-row' }, [
      el('div', { class: 'pcw-composer-tools' }, [imageBtn, videoBtn, micBtnEl]),
      composerInputEl,
      sendBtnEl,
    ]);

    composer.appendChild(attachRowEl);
    composer.appendChild(voicePreviewEl);
    composer.appendChild(recordingBarEl);
    composer.appendChild(row);
    composer.appendChild(imageInput);
    composer.appendChild(videoInput);

    updateSendButtonState();
    return composer;
  }

  function updateSendButtonState() {
    const uploading = state.composer.uploadingCount > 0;
    sendBtnEl.disabled = uploading;
    if (sendBtnEl) sendBtnEl.style.opacity = uploading ? '0.5' : '1';
  }

  // ── Attach an image or video: stage immediately, show chip, block Send until ready ──
  async function handleAttach(kind, file) {
    const chip = el('div', { class: 'pcw-attach-chip uploading' }, [
      el('span', { 'aria-hidden': 'true', html: kind === 'image' ? imageSvg : videoSvg }),
      el('span', {}, file.name.length > 18 ? file.name.slice(0, 15) + '...' : file.name),
      el('span', { class: 'pcw-chip-status' }, 'Uploading...'),
    ]);

    // Show a small thumbnail preview inside the chip for images
    if (kind === 'image') {
      const thumb = document.createElement('img');
      thumb.className = 'pcw-attach-thumb';
      const objUrl = URL.createObjectURL(file);
      thumb.src = objUrl;
      thumb.onload = () => URL.revokeObjectURL(objUrl);
      chip.insertBefore(thumb, chip.firstChild);
    }

    const removeBtn = el('button', { type: 'button' }, el('span', { 'aria-hidden': 'true', html: timesSvg }));
    chip.appendChild(removeBtn);
    attachRowEl.appendChild(chip);

    state.composer.uploadingCount++;
    state.activeUploadCount++;
    updateSendButtonState();
    dlog(`attaching ${kind}: ${file.name}`);

    let tokenSlot = null; // reference to the slot in the tokens array for removal

    removeBtn.addEventListener('click', () => {
      chip.remove();
      // Remove this token from the array if it was already added
      if (tokenSlot !== null) {
        const arr = kind === 'image' ? state.composer.imageTokens : state.composer.videoTokens;
        const idx = arr.indexOf(tokenSlot);
        if (idx > -1) arr.splice(idx, 1);
      }
      if (chip.classList.contains('uploading')) {
        // Still uploading — decrement count
        state.composer.uploadingCount = Math.max(0, state.composer.uploadingCount - 1);
        state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
        updateSendButtonState();
      }
    });

    try {
      if (kind === 'video') {
        // Video uses chunked upload — single POST fails on Hostinger's
        // upload_max_filesize limit. 512KB chunks stay well within limits.
        const token = await uploadVideoChunked(file, (pct) => {
          chip.querySelector('.pcw-chip-status').textContent = Math.round(pct) + '%';
        });
        state.composer.uploadingCount = Math.max(0, state.composer.uploadingCount - 1);
        state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
        if (token) {
          tokenSlot = token;
          state.composer.videoTokens.push(token);
          chip.classList.remove('uploading'); chip.classList.add('ready');
          chip.querySelector('.pcw-chip-status').textContent = 'Ready';
        } else {
          chip.classList.remove('uploading'); chip.classList.add('failed');
          chip.querySelector('.pcw-chip-status').textContent = 'Upload failed';
        }
        updateSendButtonState();
      } else {
        // Image and audio: single POST, small enough for PHP limits
        const fd = new FormData();
        fd.append('file', file);
        fd.append('kind', kind);
        /* TASK-1 START — chat-upload-temp.php now verifies these when
           present (see that file's own TASK-1 comment on why it can't
           require them outright yet) — sending them here closes that gap
           for real, for this widget, going forward. */
        if (state.chatId) fd.append('chatId', state.chatId);
        if (state.sessionToken) fd.append('sessionToken', state.sessionToken);
        /* TASK-1 END */
        const res = await fetch(CONFIG.apiBase + 'chat-upload-temp.php', { method: 'POST', body: fd });
        const json = await res.json();
        state.composer.uploadingCount = Math.max(0, state.composer.uploadingCount - 1);
        state.activeUploadCount = Math.max(0, state.activeUploadCount - 1);
        if (json.success) {
          tokenSlot = json.token;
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

  // ── Chunked video upload — splits into 512KB chunks for Hostinger compatibility ──
  async function uploadVideoChunked(file, onProgress) {
    const CHUNK_SIZE = 512 * 1024; // 512KB per chunk
    const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
    const uploadId = 'chat_' + Date.now() + '_' + Math.random().toString(36).slice(2);
    const sessionId = uploadId;

    dlog(`Video chunked upload: ${file.name} (${(file.size/1024/1024).toFixed(1)}MB) ${totalChunks} chunks`);

    // Upload each chunk sequentially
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
      /* TASK-1 START — see chat-upload-temp.php's TASK-1 comment above;
         same reasoning applies here. Sent on every chunk, not just
         finalize, since chat-upload-video-chunk.php checks admin-token/
         session-token on both actions independently. */
      if (state.chatId) fd.append('chatId', state.chatId);
      if (state.sessionToken) fd.append('sessionToken', state.sessionToken);
      /* TASK-1 END */

      try {
        const res = await fetch(CONFIG.apiBase + 'chat-upload-video-chunk.php', { method: 'POST', body: fd });
        const json = await res.json();
        if (!json.success) {
          dlog('Chunk ' + i + ' failed: ' + json.error, 'error');
          return null;
        }
        if (onProgress) onProgress(((i + 1) / totalChunks) * 90); // 90% for upload phase
      } catch (err) {
        dlog('Chunk ' + i + ' network error: ' + err.message, 'error');
        return null;
      }
    }

    // Finalize — assemble chunks into a staged token
    try {
      const fd = new FormData();
      fd.append('action', 'finalize');
      fd.append('uploadId', uploadId);
      fd.append('sessionId', sessionId);
      fd.append('totalChunks', totalChunks);
      fd.append('fileName', file.name);
      /* TASK-1 START — same as the upload-action chunk loop above. */
      if (state.chatId) fd.append('chatId', state.chatId);
      if (state.sessionToken) fd.append('sessionToken', state.sessionToken);
      /* TASK-1 END */
      const res = await fetch(CONFIG.apiBase + 'chat-upload-video-chunk.php', { method: 'POST', body: fd });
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

  // ── Voice recording: tap to start/stop, 10-minute countdown, preview before send ──
  async function toggleRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      stopRecording();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunks = [];
      // Detect the best supported audio format — iOS Safari requires mp4,
      // Chrome/Android use webm. Some Android browsers (e.g. Brave Beta) 
      // report video/webm even for audio-only recordings — we accept this
      // and handle it correctly on the server side.
      const preferredMime = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'video/webm', // fallback: some Android browsers only support this even for audio-only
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
      // TASK-8 START (8b — outgoing recording ping)
      startRecordingPing(); // let the admin side see "recording a voice message..."
      // TASK-8 END (8b — outgoing recording ping)

      recordingTimer = setInterval(() => {
        const elapsed = Math.floor((Date.now() - recordingStartTime) / 1000);
        const mins = Math.floor(elapsed / 60), secs = elapsed % 60;
        recordingTimeEl.textContent = `${mins}:${String(secs).padStart(2, '0')} / 10:00`;
        if (elapsed >= 600) { // 10 minute hard limit, auto-stop into preview (item 8 confirmed decision)
          stopRecording();
        }
      }, 500);
    } catch (err) {
      dlog('microphone access failed: ' + err.message, 'error');
      alert("Couldn't access your microphone. Please check your browser permissions.");
    }
  }

  function stopRecording() {
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      mediaRecorder.stream.getTracks().forEach(t => t.stop());
      pcwPlayRecordStopSound();
    }
    clearInterval(recordingTimer);
    // TASK-8 START (8b — outgoing recording ping)
    stopRecordingPing(); // stop refreshing the recording ping; existing row just expires (6s)
    // TASK-8 END (8b — outgoing recording ping)
    micBtnEl.classList.remove('recording');
    recordingBarEl.classList.remove('active');
  }

  function onRecordingStopped() {
    recordedBlob = new Blob(recordedChunks, { type: recordedMime || 'audio/webm' });
    dlog('voice recording stopped, size=' + recordedBlob.size);

    voicePreviewEl.innerHTML = '';
    voicePreviewEl.classList.add('active');
    const url = URL.createObjectURL(recordedBlob);

    // Use a real DOM <audio> element — detached Audio() objects are blocked
    // by iOS Safari and some Android browsers unless created in a direct
    // user-gesture context. A DOM <audio controls> element is universally
    // supported and also gives a native scrubber without extra code.
    const audioEl = document.createElement('audio');
    audioEl.src = url;
    audioEl.controls = true;
    audioEl.style.cssText = 'flex:1;min-width:0;height:36px;';

    const reRecordBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Re-record' }, el('span', { 'aria-hidden': 'true', html: rotateLeftSvg }));
    reRecordBtn.addEventListener('click', () => {
      URL.revokeObjectURL(url);
      voicePreviewEl.classList.remove('active');
      voicePreviewEl.innerHTML = '';
      recordedBlob = null;
      toggleRecording();
    });
    const discardBtn = el('button', { type: 'button', class: 'pcw-tool-btn', title: 'Discard' }, el('span', { 'aria-hidden': 'true', html: trashSvg }));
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

  // ── Send: uploads the recorded voice note (if any) at send time, then
  //    sends text + image + audio + video together in one grouped call ──
  async function sendComposedMessage(retryPayload) {
    // Guard: the send button's click event passes a MouseEvent as the first
    // argument. Only treat retryPayload as a real payload if it's a plain
    // object with a chatId property — never a browser Event object.
    const isRealRetry = retryPayload && typeof retryPayload === 'object' &&
                        !(retryPayload instanceof Event) && retryPayload.chatId;
    const c = state.composer;
    let payload;

    // TASK-8 START (8c — rating-notification persistence bug)
    // Task 8c fix: sending a genuinely new message while the thread's
    // current status is 'done' is exactly the client-side signal that the
    // customer is reopening it — chat-send.php flips status done→waiting
    // server-side on this same send ($wasReopenedFromDone). Any stale,
    // never-rated/never-dismissed Ticket Closed + rating prompt from the
    // PREVIOUS Done cycle must disappear right now: left alone, it sits
    // there forever, and because nothing ever resolved it, the next Done
    // cycle can't tell its own new prompt apart from that old one either.
    if (!isRealRetry && state.status === 'done') {
      dismissStaleTicketClosedPrompt();
    }
    // TASK-8 END (8c — rating-notification persistence bug)

    if (isRealRetry) {
      payload = retryPayload;
      dlog('retrying failed send');
    } else {
      const text = composerInputEl.value.trim();
      const c = state.composer;
      if (!text && !c.imageTokens.length && !c.audioToken && !c.videoTokens.length && !recordedBlob) return;
      if (c.uploadingCount > 0) return; // guard, button should already be disabled

      sendBtnEl.disabled = true;

      let audioToken = c.audioToken;
      if (recordedBlob && !audioToken) {
        try {
          const fd = new FormData();
          const voiceExt = recordedMime.includes('mp4') ? 'mp4' : recordedMime.includes('ogg') ? 'ogg' : 'webm';
          fd.append('file', recordedBlob, 'voice-message.' + voiceExt);
          fd.append('kind', 'audio');
          /* TASK-1 START — same as the other chat-upload-temp.php call
             site above. */
          if (state.chatId) fd.append('chatId', state.chatId);
          if (state.sessionToken) fd.append('sessionToken', state.sessionToken);
          /* TASK-1 END */
          const res = await fetch(CONFIG.apiBase + 'chat-upload-temp.php', { method: 'POST', body: fd });
          const json = await res.json();
          if (json.success) {
            audioToken = json.token;
          } else {
            alert('Voice message upload failed: ' + (json.error || 'unknown error'));
            sendBtnEl.disabled = false;
            return;
          }
        } catch (err) {
          alert('Voice message upload failed. Please try again.');
          sendBtnEl.disabled = false;
          return;
        }
      }

      payload = {
        chatId: state.chatId,
        text,
        imageTokens: [...c.imageTokens],   // array — up to 10
        audioToken: audioToken || '',
        videoTokens: [...c.videoTokens],   // array — up to 5
        idempotencyKey: uuid(),
      };
    }

    dlog('sending composed message');
    sendBtnEl.disabled = true;

    try {
      const json = await apiPost('chat-send.php', payload);
      if (json.success) {
        pcwPlaySendSound();
        if (!isRealRetry) {
          composerInputEl.value = '';
          attachRowEl.innerHTML = '';
          voicePreviewEl.classList.remove('active');
          voicePreviewEl.innerHTML = '';
          recordedBlob = null;
          state.composer.imageTokens = [];
          state.composer.audioToken = null;
          state.composer.videoTokens = [];
          clearDraft();
        }
        removeFailedBubble(payload);
        pollOnce();
      } else {
        showFailedBubble(payload, json.error || 'unknown error');
      }
    } catch (err) {
      dlog('send failed: ' + err.message, 'error');
      showFailedBubble(payload, 'Network error');
    }
    sendBtnEl.disabled = false;
  }

  // ── Retry-on-failed-send: persistent inline indicator with a tap-to-retry
  //    affordance, replacing the earlier one-shot alert() approach ──
  function showFailedBubble(payload, errorText) {
    if (!messagesEl) return; // panel may be closed; the retry option appears next time it's opened and re-attempted manually
    const row = el('div', { class: 'pcw-msg-row user' });
    const bubble = el('div', { class: 'pcw-msg-bubble pcw-msg-failed' });
    bubble.appendChild(el('div', {}, payload.text || '(attachment)'));
    const failRow = el('div', { class: 'pcw-msg-fail-row' });
    failRow.appendChild(el('span', { 'aria-hidden': 'true', html: triangleExclamationSvg }));
    failRow.appendChild(el('span', {}, 'Not sent — ' + errorText));
    const retryBtn = el('button', { type: 'button', class: 'pcw-retry-btn' }, [el('span', { 'aria-hidden': 'true', html: rotateRightSvg }), ' Retry']);
    retryBtn.addEventListener('click', () => {
      row.remove();
      sendComposedMessage(payload);
    });
    failRow.appendChild(retryBtn);
    bubble.appendChild(failRow);
    row.appendChild(bubble);
    row.dataset.failedPayload = JSON.stringify(payload);
    messagesEl.appendChild(row);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function removeFailedBubble(payload) {
    if (!messagesEl) return;
    const matching = messagesEl.querySelector(`[data-failed-payload='${JSON.stringify(payload).replace(/'/g, "\\'")}']`);
    if (matching) matching.remove();
  }

  // ============================================
  // DRAFTS (Tier 1 item 14 — 10s debounce, pre-thread temp key handoff)
  // ============================================
  function onComposerInput() {
    if (state.draftTimer) clearTimeout(state.draftTimer);
    state.draftTimer = setTimeout(saveDraft, CONFIG.draftDebounceMs);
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
      if (json.success && json.draft && composerInputEl) {
        composerInputEl.value = json.draft;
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
  // UPLOAD INTERRUPTION HANDLING (Tier 1 item 13 — three precise behaviors)
  // ============================================
  window.addEventListener('beforeunload', (e) => {
    // Only warn if something is ACTIVELY uploading right now — never just
    // because something finished uploading and is merely sitting unsent
    // (that case clears silently with no warning, per item 13).
    if (state.activeUploadCount > 0) {
      e.preventDefault();
      e.returnValue = '';
      return '';
    }
    // Nothing in flight: if there were finished-but-unsent attachments,
    // they're simply lost on reload — no warning needed, by design.
  });

  // ============================================
  // INIT
  // ============================================
  // TASK (Widget Positioning) START =================================
  // Position-sync with the accessibility/settings widget ONLY -- the one
  // thing this task asked to be touched in this file. Reads/writes the
  // same 'pc_widget_positions' localStorage key the settings widget owns
  // (see assets/js/accessibility-widget.js); this widget never initiates
  // a move itself (no drag/D-pad here, by design -- out of this task's
  // scope), it only ever reacts to what that key says its own 'chat'
  // field currently is, including when the settings widget's own drag/
  // D-pad swaps this widget out of a spot it occupied.
  const WIDGET_POS_KEY = 'pc_widget_positions';
  function readChatPosition() {
    try {
      const raw = localStorage.getItem(WIDGET_POS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed.chat || 'bottom-right';
    } catch (e) { return 'bottom-right'; }
  }
  function applyChatPosition() {
    const parts = readChatPosition().split('-');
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
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragging = true; moved = false; startX = e.clientX; startY = e.clientY;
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
      reset();
      if (!wasMoved) return;
      justDragged = true;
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

  function init() {
    injectStyle();
    buildScaffold();
    updateLauncherButtonState();
    wireChatPositionSync();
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
