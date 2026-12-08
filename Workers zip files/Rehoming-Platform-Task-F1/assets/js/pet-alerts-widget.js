/* ============================================================
   TASK-F1 START — "Save this search" component (reconciliation target)
   ------------------------------------------------------------
   SECOND VERIFICATION ROUND: this file replaces an earlier, buggy
   approach where visitor-account.html opened its own modal with a
   hand-built, PARTIAL copy of A3's filter set (species/size/urgent/
   verified-only only — missing age range, distance, good-with-kids,
   good-with-other-pets, and listing type), using plain checkboxes.
   That violated Rule 7 (never recreate a feature from scratch — A3's
   Bottom Sheet filter UI already exists) and Section 24's explicit
   redirect notice (any filter/sort UI must use Section 30's Bottom
   Sheet, never an invented checkbox form). Fixed by NOT rebuilding
   filter selection at all: this component only captures whatever
   filter state A3's real Bottom Sheet already holds and asks for a
   name — the actual filter criteria always come from A3's one real
   implementation, never a second copy.

   SCOPE NOTE: like favorites-widget.js, this lives on A3's
   browse/search page (outside this task's file zone: `visitor
   account area`, `listing data model` read-only) and is therefore
   NOT inserted into A3's file by this task — a documented component
   for A3's owner to wire in at integration, per Scope Lock (8b).

   INSERTION CONTRACT:
   1. Include this script on the browse/search page, after A3's
      Bottom Sheet component.
   2. Add a "Save this search" button/icon inside or beside the
      Bottom Sheet (placement is A3's call), wired to:

        PCPetAlerts.promptSaveSearch(currentFilterState)

      where `currentFilterState` is a plain object built from
      whatever the visitor currently has selected in the Bottom
      Sheet, using these field names (A3's own filter list, so the
      saved-search summary on the account page renders correctly):
        {
          species: string[],                 // e.g. ["Dog","Cat"]
          ageMin: number|null, ageMax: number|null,
          size: string[],                     // e.g. ["small","medium"]
          distanceRadius: number|null, distanceUnit: string|null,
          goodWithKids: boolean,
          goodWithOtherPets: boolean,
          urgentOnly: boolean,
          verifiedOnly: boolean,
          listingType: string|null            // "permanent" | "foster"
        }
   3. This component handles login-gating (`showAuthPrompt()`, Task
      A4's contract) and the name-only confirmation step itself — the
      call site doesn't need to check login state first.
   4. Saved searches land in the same `pc_alerts` localStorage key
      visitor-account.html's Pet Alerts tab reads from, so a search
      saved here shows up there immediately (both are placeholders
      for the real shared backend — swap storage, not the call
      shape, once that exists).
   ============================================================ */

(function (global) {
  function isLoggedIn() {
    return localStorage.getItem('pc_visitor_logged_in') === 'true';
  }

  function showAuthPromptFallback(contextMessage) {
    if (typeof global.showAuthPrompt === 'function') {
      global.showAuthPrompt(contextMessage);
    } else {
      console.warn('[TASK-F1 STUB] showAuthPrompt() not found on page — A4 not yet reconciled in.');
      alert(contextMessage);
    }
  }

  function getAlerts() {
    return JSON.parse(localStorage.getItem('pc_alerts') || '[]');
  }

  function setAlerts(alerts) {
    localStorage.setItem('pc_alerts', JSON.stringify(alerts));
  }

  // Minimal, self-contained Section-5-pattern modal built at call time —
  // just a name field, since the actual filter criteria is already decided
  // by whatever's passed in from A3's real Bottom Sheet state.
  function buildNamePromptModal(onConfirm) {
    const overlay = document.createElement('div');
    overlay.setAttribute('style', 'position:fixed;inset:0;background:rgba(16,33,75,0.45);display:flex;align-items:center;justify-content:center;z-index:9999;');
    overlay.innerHTML =
      '<div style="background:#fff;border-radius:14px;width:100%;max-width:380px;padding:20px;box-shadow:0 20px 60px rgba(16,33,75,0.25);font-family:Sora,sans-serif;">' +
        '<h3 style="font-family:\'Cormorant Garamond\',serif;color:#10214b;margin:0 0 12px;font-size:18px;">Save this search</h3>' +
        '<label style="display:block;font-size:13px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#10214b;margin-bottom:6px;">Alert name</label>' +
        '<input type="text" id="pcAlertNameInput" placeholder="e.g. Small dogs near me" style="width:100%;padding:10px 12px;border:1.5px solid rgba(16,33,75,0.12);border-radius:9px;font-family:Sora,sans-serif;font-size:14px;box-sizing:border-box;margin-bottom:14px;">' +
        '<div style="display:flex;gap:8px;">' +
          '<button id="pcAlertCancel" style="flex:1;padding:10px;border-radius:9px;border:1.5px solid rgba(16,33,75,0.12);background:transparent;color:#10214b;font-weight:700;cursor:pointer;">Cancel</button>' +
          '<button id="pcAlertConfirm" style="flex:1;padding:10px;border-radius:9px;border:none;background:#10214b;color:#fff;font-weight:700;cursor:pointer;">Save</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(overlay);

    const input = overlay.querySelector('#pcAlertNameInput');
    input.focus();

    function close() { document.body.removeChild(overlay); }

    overlay.querySelector('#pcAlertCancel').addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.querySelector('#pcAlertConfirm').addEventListener('click', function () {
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      onConfirm(name);
      close();
    });
  }

  const PCPetAlerts = {
    // Gated per VISIBILITY & ACCESS MODEL — logged-out visitors get
    // showAuthPrompt() instead of the name-prompt modal.
    promptSaveSearch: function (currentFilterState) {
      if (!isLoggedIn()) {
        showAuthPromptFallback('Sign up to set up a Pet Alert');
        return;
      }
      buildNamePromptModal(function (name) {
        const alerts = getAlerts();
        alerts.push(Object.assign({ name: name, createdAt: new Date().toISOString() }, currentFilterState || {}));
        setAlerts(alerts);
      });
    }
  };

  global.PCPetAlerts = PCPetAlerts;
})(window);

/* TASK-F1 END */
