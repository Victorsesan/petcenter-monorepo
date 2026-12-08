/* ============================================================
   TASK-F1 START — Favorite-toggle component (reconciliation target)
   ------------------------------------------------------------
   SCOPE NOTE: F1's "bookmark icon on listing cards" lives visually
   on cards rendered by Task A3 (browse/search page) and on
   pet-detail.html — both outside this task's file zone
   (`visitor account area`, `listing data model` read-only). Per
   Scope Lock (Directive 8b) this file is NOT inserted into either
   of those pages by this task. It is a self-contained, documented
   component for whoever owns those files to drop in at the
   integration checkpoint.

   INSERTION CONTRACT:
   1. Include this script on the browse/search page and pet-detail.html.
   2. For each listing card, render this markup where the bookmark
      icon should appear (swap LISTING_ID for the real listing id):

        <button class="pc-bookmark-btn"
                data-listing-id="LISTING_ID"
                onclick="PCFavorites.toggle(this.dataset.listingId, this)"
                aria-label="Save to favorites">
          <!-- icon swapped by PCFavorites.render() below -->
        </button>

   3. Call `PCFavorites.render(buttonEl, listingId)` once per card on
      page load to set the correct filled/outline icon state.
   4. `PCFavorites.toggle()` already calls the shared `showAuthPrompt()`
      (Task A4 contract) for logged-out visitors — no extra gating
      needed at the call site.
   ============================================================ */

(function (global) {
  const FILLED_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"/></svg>';
  const OUTLINE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M19 21l-7-5-7 5V5a2 2 0 012-2h10a2 2 0 012 2z"/></svg>';

  // Same login-state placeholder used in visitor-account.html — see the
  // NOTE there on why the real session mechanism isn't owned by this task.
  function isLoggedIn() {
    return localStorage.getItem('pc_visitor_logged_in') === 'true';
  }

  // Stub, mirrors Task A4's locked showAuthPrompt(contextMessage) signature.
  // Delete this stub and rely on the page's real A4 component once wired in.
  function showAuthPromptFallback(contextMessage) {
    if (typeof global.showAuthPrompt === 'function') {
      global.showAuthPrompt(contextMessage);
    } else {
      console.warn('[TASK-F1 STUB] showAuthPrompt() not found on page — A4 not yet reconciled in.');
      alert(contextMessage);
    }
  }

  function getFavorites() {
    return JSON.parse(localStorage.getItem('pc_favorites') || '[]');
  }

  function setFavorites(favs) {
    localStorage.setItem('pc_favorites', JSON.stringify(favs));
  }

  const PCFavorites = {
    isFavorited: function (listingId) {
      return getFavorites().includes(listingId);
    },
    // Sets a button's icon to match current favorite state. Call once per
    // card on page load/render.
    render: function (buttonEl, listingId) {
      buttonEl.innerHTML = PCFavorites.isFavorited(listingId) ? FILLED_ICON : OUTLINE_ICON;
      buttonEl.classList.toggle('pc-bookmark-active', PCFavorites.isFavorited(listingId));
    },
    // Toggles favorite state for a listing. Gated behind login per the
    // VISIBILITY & ACCESS MODEL — logged-out visitors get showAuthPrompt()
    // instead of the action silently failing or proceeding.
    toggle: function (listingId, buttonEl) {
      if (!isLoggedIn()) {
        showAuthPromptFallback('Sign up to save your favorites');
        return;
      }
      let favs = getFavorites();
      favs = favs.includes(listingId) ? favs.filter(id => id !== listingId) : [...favs, listingId];
      setFavorites(favs);
      if (buttonEl) PCFavorites.render(buttonEl, listingId);
    }
  };

  global.PCFavorites = PCFavorites;
})(window);

/* TASK-F1 END */
