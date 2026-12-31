/*
  WEBSITE-ISSUES TASK-25A (Claude, worker 25), issue 30.
  Shared image and video protection for public pages, the chat widget and the
  dashboard. Loaded by accessibility-widget.js.

  No save option from right-click, long-press or drag; no download, remote
  playback or picture-in-picture on videos. Text, links, scrolling, playing
  and tap actions are not touched. Nothing is drawn over any picture or video.

  This deters ordinary saving only; a browser cannot block screenshots.
*/
(function () {
  'use strict';
  if (window.__pcMediaProtect) return;
  window.__pcMediaProtect = true;

  // Logos and icons are left alone.
  var BRAND = /(logo|favicon|\/fav\.|icon)/i;

  function isProtected(node) {
    if (!node || node.nodeType !== 1) return false;
    var tag = node.tagName;
    if (tag === 'VIDEO' || tag === 'PICTURE') return true;
    if (tag === 'IMG') return !BRAND.test(node.getAttribute('src') || '');
    if (tag === 'image') return true; // <image> inside SVG
    return false;
  }

  // contextmenu covers right-click and Android long-press; dragstart covers
  // drag-to-desktop. Capture phase, and no stopPropagation, so page handlers
  // still run.
  function block(e) {
    var target = e.composedPath ? e.composedPath()[0] : e.target;
    if (isProtected(target)) e.preventDefault();
  }
  document.addEventListener('contextmenu', block, true);
  document.addEventListener('dragstart', block, true);

  var style = document.createElement('style');
  style.textContent =
    // iPhone ignores contextmenu and needs touch-callout.
    'img:not([src*="logo"]):not([src*="icon"]),video,picture{' +
    '-webkit-touch-callout:none;-webkit-user-drag:none;}';
  (document.head || document.documentElement).appendChild(style);

  function guardVideo(video) {
    var list = 'nodownload noremoteplayback';
    if (video.getAttribute('controlsList') !== list) video.setAttribute('controlsList', list);
    if (!video.hasAttribute('disablepictureinpicture')) video.setAttribute('disablepictureinpicture', '');
    if (!video.hasAttribute('disableremoteplayback')) video.setAttribute('disableremoteplayback', '');
  }

  function refresh() {
    var videos = document.getElementsByTagName('video');
    for (var i = 0; i < videos.length; i++) guardVideo(videos[i]);
    var images = document.getElementsByTagName('img');
    // Firefox ignores -webkit-user-drag, so set the attribute as well.
    for (var j = 0; j < images.length; j++) {
      if (isProtected(images[j]) && images[j].getAttribute('draggable') === null) {
        images[j].setAttribute('draggable', 'false');
      }
    }
  }

  // Media added or re-sourced after load (galleries, chat, dashboard).
  var queued = false;
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; refresh(); });
  }
  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['src']
  });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh);
  refresh();
})();
