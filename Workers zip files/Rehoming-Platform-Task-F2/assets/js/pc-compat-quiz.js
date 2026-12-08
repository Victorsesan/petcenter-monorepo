/* ════════════════════════════════════════════════════════════════════════════
   TASK-F2 START — Compatibility Quiz: shared question data + scoring engine.

   Loaded by BOTH the standalone quiz page (compatibility-quiz.html, deployed
   at /quiz/) and all 7 pet category listing pages (cats.html, dogs.html,
   birds.html, reptiles.html, small-mammals.html, livestocks.html,
   aquariums.html), so the scoring logic lives in exactly one place per
   Warning & Instructions Rule 7 (never recreate/duplicate a feature) — the
   quiz page and the listing cards must always agree on what "Good match"
   means for the same pet + the same answers.

   Design (locked, per Rehoming-Platform-Task-Assignments.md TASK F2):
     - A simple weighted-match POINT system, not a black-box algorithm.
     - Hard-constraint mismatches (kids / other pets vs. the pet's own
       compatible_* fields) drop the score SHARPLY rather than excluding
       the listing outright — merchants may under-describe a pet, so a
       soft signal beats a hard filter here.
     - Displayed to the visitor as a label only (Good match / Might work /
       Less likely) — never the raw numeric score, to avoid false
       precision on an inherently rough signal.

   Access model (VISIBILITY & ACCESS MODEL section of the task doc): the
   quiz itself, and the match labels it produces, are available to every
   visitor, logged in or not, for the current session. Only *saving*
   results or applying them to a specific enquiry requires an account —
   see showAuthPrompt() call sites in compatibility-quiz.html (Task A4's
   shared component; this file does not implement or stub that UI itself).

   Field sourcing note: `size`, `personality` (array), `compatible_kids`,
   `compatible_dogs`, `compatible_cats`, and `compatible_other_pets` are
   REAL fields already present on every pet.json record today (see
   adoption-website-project-summary.md Section 13/15 and the sample
   pet.json). `temperament` is Task A1's new field (owned contract, not
   yet real on disk) — read defensively (falls back to '' when absent) so
   this scores correctly today AND continues working unmodified once A1's
   real listings carry it, matching the exact stub pattern already used
   for A1/A2/A3's fields elsewhere in these same 7 files (e.g.
   `p.is_urgent`, `p.needs_extra_love`, `p.rehoming_status`).
   ════════════════════════════════════════════════════════════════════════════ */
'use strict';

/* The 5 quiz questions, in the exact order/wording locked by the task doc.
   `key` is the answer's storage key inside the saved answers object;
   `options` pairs a machine value with the human-readable label shown on
   each answer card. */
var PC_QUIZ_QUESTIONS = [
  {
    key: 'energy_level',
    question: 'What energy level fits your lifestyle?',
    options: [
      { value: 'low',    label: 'Low — calm, relaxed days' },
      { value: 'medium', label: 'Medium — a good daily walk or two' },
      { value: 'high',   label: 'High — very active, loves a workout' }
    ]
  },
  {
    key: 'home_type',
    question: 'What best describes your home?',
    options: [
      { value: 'apartment',        label: 'Apartment / condo' },
      { value: 'house-with-yard',  label: 'House with a yard' },
      { value: 'house-no-yard',    label: 'House without a yard' }
    ]
  },
  {
    key: 'experience',
    question: 'How much pet experience do you have?',
    options: [
      { value: 'first-time',  label: 'First-time owner' },
      { value: 'some',        label: 'Some experience' },
      { value: 'experienced', label: 'Very experienced' }
    ]
  },
  {
    key: 'other_pets',
    question: 'Do you have other pets at home?',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no',  label: 'No' }
    ]
  },
  {
    key: 'kids',
    question: 'Are there kids in your home?',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'no',  label: 'No' }
    ]
  }
];

/* sessionStorage key for the visitor's saved answers. Deliberately
   sessionStorage, not localStorage: per the Access Gate, an unsaved quiz
   result is only good "for that session" — persisting it across browser
   sessions before the visitor has an account would silently grant more
   than the spec intends. */
var PC_QUIZ_STORAGE_KEY = 'pcQuizAnswers';

/**
 * Persists the visitor's completed quiz answers for this session so every
 * category listing page can read them back and render match labels
 * without asking the visitor to retake the quiz on every page.
 */
function pcSaveQuizAnswers(answers) {
  try {
    sessionStorage.setItem(PC_QUIZ_STORAGE_KEY, JSON.stringify(answers));
  } catch (e) {
    // Private-browsing/storage-disabled fallback: quiz still works for the
    // current page view, it just won't carry over to other pages this
    // session. Not fatal, so fail silently rather than breaking the quiz.
    console.warn('pcSaveQuizAnswers: sessionStorage unavailable', e);
  }
}

/**
 * Reads back the visitor's quiz answers for this session, if any.
 * Returns null when no quiz has been taken yet (or storage is blocked) so
 * every call site can cleanly no-op ("don't show match badges") instead of
 * needing its own try/catch.
 */
function pcGetQuizAnswers() {
  try {
    var raw = sessionStorage.getItem(PC_QUIZ_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

/* Keyword sets used to derive a pet's energy level from its free-text
   `personality` field (real, existing field) and `temperament` string
   (Task A1's new field — read defensively, see file header note).
   THESE ARE NOT A NEW TAXONOMY — they are the exact keyword lists for
   'The Adventure Buddy' (high-energy) and 'The Gentle Soul' (low-energy)
   archetypes from the Personality Vibe Badge's VIBE_ARCHETYPES array,
   copied verbatim (adoption-website-project-summary.md Section 13.5),
   per Rule 7 ("never recreate a feature from scratch... copy the exact
   same code"). This file does not reimplement the Vibe Badge itself (that
   stays pet-detail.html's own feature, 9 archetypes, presentational) — it
   reuses only these two archetypes' already-established keyword sets as
   the input to a completely different, numeric scoring purpose. Other
   personality traits (e.g. 'intelligent', 'loyal', 'cuddly') don't map to
   either energy extreme in the source taxonomy, so they correctly fall
   through to pcDeriveEnergyLevel's 'medium' default below. */
var PC_HIGH_ENERGY_WORDS = ['playful', 'energetic', 'active', 'athletic', 'high-energy'];
var PC_LOW_ENERGY_WORDS  = ['gentle', 'calm', 'quiet', 'shy', 'timid', 'reserved'];

/**
 * Derives a rough 'low' | 'medium' | 'high' energy read for a pet from
 * whatever free-text descriptors it has. Defaults to 'medium' when nothing
 * matches, which is deliberately neutral (no bonus/penalty either way)
 * rather than guessing toward either extreme on missing data.
 */
function pcDeriveEnergyLevel(pet) {
  var text = '';
  // Section 13.5 describes `personality` as "a comma-separated trait
  // list," but the real pet.json data (see the uploaded sample) stores it
  // as a JSON array of strings — handle both so this doesn't silently
  // read nothing if a future record stores it the other way.
  if (Array.isArray(pet.personality)) text += pet.personality.join(' ').toLowerCase();
  else if (typeof pet.personality === 'string') text += pet.personality.toLowerCase();
  if (typeof pet.temperament === 'string') text += ' ' + pet.temperament.toLowerCase();

  var highHit = PC_HIGH_ENERGY_WORDS.some(function (w) { return text.indexOf(w) !== -1; });
  var lowHit  = PC_LOW_ENERGY_WORDS.some(function (w) { return text.indexOf(w) !== -1; });

  // If a pet's own description hits both word sets (a mixed personality
  // list), don't force a pick either way — treat as medium rather than
  // letting whichever keyword happened to match first win arbitrarily.
  if (highHit && !lowHit) return 'high';
  if (lowHit && !highHit) return 'low';
  return 'medium';
}

/**
 * Core weighted-match scoring function (Task F2's locked design). Takes a
 * pet.json object and the visitor's quiz answers, returns a plain number —
 * NEVER shown to the visitor directly (see pcMatchLabel below), used only
 * to pick which of the 3 label buckets a listing falls into.
 *
 * BASE = 10 is a neutral starting point so a pet with no usable data at
 * all (blank personality, all compatible_* fields 'unknown') still lands
 * solidly in the middle "Might work" bucket rather than being penalized
 * for a merchant's under-description — exactly the "soft signal beats a
 * hard filter" principle the task spec calls for.
 */
function pcScoreListing(pet, answers) {
  var score = 10; // BASE

  // ── Energy level: exact match is a solid bonus; the two extremes
  //    (low vs. high) actively working against each other is the only
  //    case that gets a real penalty — medium adjacency is left neutral
  //    since "medium" is inherently a fuzzy middle ground on both sides.
  var petEnergy = pcDeriveEnergyLevel(pet);
  if (answers.energy_level === petEnergy) {
    score += 3;
  } else if (
    (answers.energy_level === 'low' && petEnergy === 'high') ||
    (answers.energy_level === 'high' && petEnergy === 'low')
  ) {
    score -= 2;
  }

  // ── Home type vs. size: a real, physical-space constraint, but still
  //    treated as a soft signal (small bonuses/penalties), not a hard cut —
  //    plenty of large dogs do fine in apartments with enough exercise.
  var size = (pet.size || '').toLowerCase();
  if (answers.home_type === 'apartment') {
    if (size === 'small') score += 2;
    else if (size === 'large') score -= 3;
    // medium/unknown size: neutral
  } else if (answers.home_type === 'house-with-yard') {
    score += 2; // a yard helps regardless of size
  }
  // 'house-no-yard' is left neutral — closer to an apartment for space
  // purposes but without apartment's building/noise constraints, so it
  // doesn't cleanly inherit either bonus/penalty above.

  // ── Experience vs. energy: a first-time owner paired with a high-energy
  //    pet is the one combination worth a mild nudge down; experienced
  //    owners are assumed comfortable with any energy level.
  if (answers.experience === 'first-time' && petEnergy === 'high') {
    score -= 2;
  }

  // ── Other pets in the home — HARD CONSTRAINT per spec: an explicit "no"
  //    on any of the pet's own compatibility fields drops the score
  //    sharply (not an exclusion — the listing still appears, just
  //    labeled accordingly). 'unknown' is left neutral since it's a real,
  //    common state on real listings (see pet.json sample data), not a
  //    stand-in for "no."
  if (answers.other_pets === 'yes') {
    var otherPetFields = [pet.compatible_dogs, pet.compatible_cats, pet.compatible_other_pets];
    if (otherPetFields.indexOf('no') !== -1) {
      score -= 5;
    } else if (otherPetFields.indexOf('yes') !== -1) {
      score += 2;
    }
  }

  // ── Kids in the home — the sharpest hard constraint, called out
  //    explicitly in the task spec's own example ("not good with kids" vs.
  //    visitor has kids). Bigger swing than the other-pets check above
  //    since a household with children weighs this far more heavily in
  //    practice.
  if (answers.kids === 'yes') {
    if (pet.compatible_kids === 'no') score -= 6;
    else if (pet.compatible_kids === 'yes') score += 3;
    // 'unknown': neutral, same reasoning as other_pets above
  }

  return score;
}

/**
 * Converts a raw score into the visitor-facing label per the task spec —
 * "not a raw numeric score (avoids false precision on an inherently rough
 * signal)". Thresholds are placed around the BASE=10 neutral point in
 * pcScoreListing so a pet with no disqualifying signals and no bonuses
 * lands in "Might work," not "Good match" or "Less likely."
 */
function pcMatchLabel(score) {
  if (score >= 14) return { key: 'good',     text: 'Good match' };
  if (score >= 8)  return { key: 'maybe',    text: 'Might work' };
  return               { key: 'unlikely', text: 'Less likely' };
}

/**
 * Convenience one-call helper for the 7 listing pages: returns ready-to-
 * insert badge HTML for a single pet card, or '' when no quiz has been
 * taken this session (so the card renders exactly as it did before this
 * task when the visitor hasn't opted into the quiz at all).
 *
 * Also returns '' for a pet that's already Adopted (legacy `status` field,
 * Section 15.5) or non-active per the Rehoming Platform's canonical status
 * enum (the same forward-compatible `rehoming_status` stub Task A3 already
 * reads elsewhere in these same 7 files — a no-op today, activates once
 * D1 ships). A "Good match" pill next to that same card's own "ADOPTED"
 * badge would read as a contradiction — the category pages keep showing
 * these pets at all for browsing transparency (per 15.5), but a
 * compatibility label on a pet nobody can actually pursue right now isn't
 * useful information, just confusing next to the other badge.
 */
function pcQuizMatchBadgeHTML(pet) {
  var answers = pcGetQuizAnswers();
  if (!answers) return '';
  if (pet.status === 'Adopted') return '';
  if (pet.rehoming_status && pet.rehoming_status !== 'active') return '';
  var score = pcScoreListing(pet, answers);
  var label = pcMatchLabel(score);
  return '<div class="pc-pet-card__match-badge pc-pet-card__match-badge--' + label.key + '">' + label.text + '</div>';
}

/* Exposed as globals (this file is loaded as a plain <script>, matching
   every other JS file on this site — no bundler/module system per
   adoption-website-project-summary.md's "no build step" project
   description) so both the quiz page and the 7 listing pages can call
   these directly. */
window.PC_QUIZ_QUESTIONS = PC_QUIZ_QUESTIONS;
window.pcSaveQuizAnswers = pcSaveQuizAnswers;
window.pcGetQuizAnswers = pcGetQuizAnswers;
window.pcScoreListing = pcScoreListing;
window.pcMatchLabel = pcMatchLabel;
window.pcQuizMatchBadgeHTML = pcQuizMatchBadgeHTML;
/* TASK-F2 END */
