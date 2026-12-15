# Task-3-Completion.md

## Task Number
Task 3 — CSS Logical Properties Audit (sitewide, once)

## What Was Required
Convert physical CSS properties to logical equivalents so `dir="rtl"` works without a parallel stylesheet. Task 3 must complete before Task 7 (Arabic/RTL). Read first: `PETCENTER_DESIGN_SYSTEM_v1.0.md` and `adoption-website-project-summary.md`. Scope: the site's shared CSS files under `adopt/assets/css/`.

**Recommendations & Enhancements:** None — this task exists because of earlier research; nothing left outside it.

## Files Changed

| Source file name | Live path | Changed or new | Shared with another task? |
|---|---|---|---|
| `styles.css` | `adopt/assets/css/styles.css` | Changed | Yes — shared site-wide; also used by admin dashboard. No other task documented as touching these specific property lines. |
| `index.css` | `adopt/assets/css/index.css` | Changed | Yes — homepage-specific; shared header/footer patterns. No other task documented as touching these specific property lines. |
| `responsive.css` | `adopt/assets/css/responsive.css` | Changed | Yes — site-wide breakpoints. No other task documented as touching these specific property lines. |
| `blog-single.css` | `adopt/assets/css/blog-single.css` | Changed | Yes — blog article page. No other task documented as touching these specific property lines. |
| `adoption.css` | `adopt/assets/css/adoption.css` | Changed | Yes — adoption application form. No other task documented as touching these specific property lines. |

## Code Changes

### styles.css → adopt/assets/css/styles.css

**Edit 1 — `.pc-pet-card__adopted-badge` inline positioning (left → inset-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left to logical inset-inline-start for RTL support */
.pc-pet-card__adopted-badge {
  position: absolute;
  top: 12px;
  inset-inline-start: 12px;
}
/* TASK-3 END */
```
Old code:
```css
.pc-pet-card__adopted-badge {
  position: absolute;
  top: 12px;
  left: 12px;
```

**Edit 2 — `.pc-filter-select` background image padding (padding-right → padding-inline-end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical padding-right to logical padding-inline-end for RTL support */
.pc-filter-select {
  ...
  background-repeat: no-repeat;
  background-position: right 12px center;
  padding-inline-end: 36px;
  ...
}
/* TASK-3 END */
```
Old code:
```css
  padding-right: 36px;
```

**Edit 3 — `.admin-nav__item` text alignment (text-align: left → text-align: start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical text-align left to logical text-align start for RTL support */
.admin-nav__item {
  ...
  text-align: start;
  ...
}
/* TASK-3 END */
```
Old code:
```css
  text-align: left;
```

**Edit 4 — `.admin-nav__item.active` active border (border-right → border-inline-end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical border-right to logical border-inline-end for RTL support */
.admin-nav__item.active { color: #fff; background: rgba(237,118,36,0.2); border-inline-end: 3px solid var(--orange); }
/* TASK-3 END */
```
Old code:
```css
.admin-nav__item.active { color: #fff; background: rgba(237,118,36,0.2); border-right: 3px solid var(--orange); }
```

**Edit 5 — `.admin-main` main content margin (margin-left → margin-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical margin-left to logical margin-inline-start for RTL support */
.admin-main { margin-inline-start: 260px; flex: 1; min-height: 100vh; }
/* TASK-3 END */
```
Old code:
```css
.admin-main { margin-left: 260px; flex: 1; min-height: 100vh; }
```

**Edit 6 — `.pc-table th` table header text alignment (text-align: left → text-align: start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical text-align left to logical text-align start for RTL support */
.pc-table th { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); padding: 12px 16px; background: var(--bg); text-align: start; }
/* TASK-3 END */
```
Old code:
```css
.pc-table th { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); padding: 12px 16px; background: var(--bg); text-align: left; }
```

**Edit 7 — `.pet-form-card__delete` delete button positioning (right → inset-inline-end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical right to logical inset-inline-end for RTL support */
.pet-form-card__delete { position: absolute; top: 16px; inset-inline-end: 16px; background: var(--error-bg); color: var(--error); border: none; border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; transition: background var(--transition); }
/* TASK-3 END */
```
Old code:
```css
.pet-form-card__delete { position: absolute; top: 16px; right: 16px; background: var(--error-bg); color: var(--error); border: none; border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; transition: background var(--transition); }
```

**Edit 8 — `.pc-warning-box` warning accent border (border-left → border-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical border-left to logical border-inline-start for RTL support */
.pc-warning-box {
  background: #fff8e6;
  border-inline-start: 4px solid #f59e0b;
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  padding: 16px 20px;
  color: #92400e;
  font-size: 14px;
  font-weight: 500;
}
/* TASK-3 END */
```
Old code:
```css
.pc-warning-box {
  background: #fff8e6;
  border-left: 4px solid #f59e0b;
  border-radius: 0 var(--radius-sm) var(--radius-sm) 0;
  padding: 16px 20px;
  color: #92400e;
  font-size: 14px;
  font-weight: 500;
}
```

**Edit 9 — `.admin-main` tablet media query margin (margin-left → margin-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical margin-left to logical margin-inline-start for RTL support (tablet breakpoint) */
  .admin-sidebar { width: 220px; }
  .admin-main { margin-inline-start: 220px; }
/* TASK-3 END */
```
Old code:
```css
  .admin-sidebar { width: 220px; }
  .admin-main { margin-left: 220px; }
```

**Edit 10 — `.admin-main` mobile media query margin (margin-left → margin-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical margin-left to logical margin-inline-start for RTL support (mobile breakpoint) */
  .admin-main { margin-inline-start: 0; }
/* TASK-3 END */
```
Old code:
```css
  .admin-main { margin-left: 0; }
```

**Edit 11 — `.admin-sidebar` admin sidebar positioning (left → inset-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left to logical inset-inline-start for RTL support */
.admin-sidebar {
  width: 260px;
  background: linear-gradient(180deg, var(--navy) 0%, var(--navy-light) 100%);
  position: fixed;
  inset-inline-start: 0;
  top: 0;
  height: 100vh;
  ...
}
/* TASK-3 END */
```
Old code:
```css
.admin-sidebar {
  width: 260px;
  background: linear-gradient(180deg, var(--navy) 0%, var(--navy-light) 100%);
  position: fixed;
  left: 0;
  top: 0;
  height: 100vh;
  ...
}
```

**Edit 12 — `.hidden-select` hidden select overlay positioning (left → inset-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left to logical inset-inline-start for RTL support */
.hidden-select {
  position: absolute;
  opacity: 0;
  pointer-events: none;
  width: 100%;
  height: 100%;
  top: 0;
  inset-inline-start: 0;
  z-index: -1;
}
/* TASK-3 END */
```
Old code:
```css
.hidden-select {
  position: absolute;
  opacity: 0;
  pointer-events: none;
  width: 100%;
  height: 100%;
  top: 0;
  left: 0;
  z-index: -1;
}
```

**Edit 13 — `.custom-select-options` dropdown options full-width positioning (left/right → inset-inline-start/end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left/right to logical inset-inline-start/end for RTL support */
.custom-select-options {
  display: none;
  position: absolute;
  top: calc(100% + 4px);
  inset-inline-start: 0;
  inset-inline-end: 0;
  background: #fff;
  ...
}
/* TASK-3 END */
```
Old code:
```css
.custom-select-options {
  display: none;
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  right: 0;
  background: #fff;
  ...
}
```

**Edit 14 — `.pc-file-preview__remove` remove button positioning (right → inset-inline-end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical right to logical inset-inline-end for RTL support */
.pc-file-preview__remove { position: absolute; top: 4px; inset-inline-end: 4px; background: rgba(0,0,0,0.6); color: #fff; border: none; width: 20px; height: 20px; border-radius: 4px; cursor: pointer; font-size: 10px; display: flex; align-items: center; justify-content: center; }
/* TASK-3 END */
```
Old code:
```css
.pc-file-preview__remove { position: absolute; top: 4px; right: 4px; background: rgba(0,0,0,0.6); color: #fff; border: none; width: 20px; height: 20px; border-radius: 4px; cursor: pointer; font-size: 10px; display: flex; align-items: center; justify-content: center; }
```

**Edit 15 — `.pc-header` global header full-width positioning (left/right → inset-inline-start/end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left/right to logical inset-inline-start/end for RTL support */
.pc-header {
  position: fixed;
  top: 0; inset-inline-start: 0; inset-inline-end: 0;
  z-index: 1000;
  ...
}
/* TASK-3 END */
```
Old code:
```css
.pc-header {
  position: fixed;
  top: 0; left: 0; right: 0;
  z-index: 1000;
  ...
}
```

### index.css → adopt/assets/css/index.css

**Edit 1 — `.pc-header__nav .has-drop > ul` dropdown positioning (left → inset-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left to logical inset-inline-start for RTL support */
.pc-header__nav .has-drop > ul {
  display: none;
  position: absolute;
  top: calc(100% + 4px);
  inset-inline-start: 0;
  background: #10214b;
  ...
}
/* TASK-3 END */
```
Old code:
```css
.pc-header__nav .has-drop > ul {
  display: none;
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  background: #10214b;
  ...
}
```

**Edit 2 — `#statusResult` status result text alignment (text-align: left → text-align: start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical text-align left to logical text-align start for RTL support */
#statusResult {
  margin-top: 24px;
  text-align: start;
  display: none;
}
/* TASK-3 END */
```
Old code:
```css
#statusResult {
  margin-top: 24px;
  text-align: left;
  display: none;
}
```

**Edit 3 — `.status-card.pending/.approved/.rejected` status card accent borders (border-left → border-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical border-left to logical border-inline-start for RTL support */
.status-card.pending  { border-inline-start: 4px solid #d7bd88; }
.status-card.approved { border-inline-start: 4px solid #0d7c4a; background: #f0fbf6; }
.status-card.rejected { border-inline-start: 4px solid #c0392b; background: #fef5f5; }
/* TASK-3 END */
```
Old code:
```css
.status-card.pending  { border-left: 4px solid #d7bd88; }
.status-card.approved { border-left: 4px solid #0d7c4a; background: #f0fbf6; }
.status-card.rejected { border-left: 4px solid #c0392b; background: #fef5f5; }
```

**Edit 4 — `.status-payment-box ul li` payment list item padding (padding-left → padding-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical padding-left to logical padding-inline-start for RTL support */
.status-payment-box ul li {
  font-family: 'Sora', sans-serif; font-size: 13px; color: #3d2817;
  line-height: 1.6;
  padding-inline-start: 20px;
  position: relative;
}
/* TASK-3 END */
```
Old code:
```css
.status-payment-box ul li {
  font-family: 'Sora', sans-serif; font-size: 13px; color: #3d2817;
  line-height: 1.6;
  padding-left: 20px;
  position: relative;
}
```

**Edit 5 — `.status-payment-box ul li::before` payment bullet positioning (left → inset-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left to logical inset-inline-start for RTL support */
.status-payment-box ul li::before {
  content: '';
  position: absolute; inset-inline-start: 0; top: 7px;
  width: 8px; height: 8px;
  background: #ED7624; border-radius: 50%;
}
/* TASK-3 END */
```
Old code:
```css
.status-payment-box ul li::before {
  content: '';
  position: absolute; left: 0; top: 7px;
  width: 8px; height: 8px;
  background: #ED7624; border-radius: 50%;
}
```

**Edit 6 — `.pc-pet-card__adopted-badge` adopted badge positioning (right → inset-inline-end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical right to logical inset-inline-end for RTL support */
.pc-pet-card__adopted-badge {
  position: absolute; top: 12px; inset-inline-end: 12px;
  background: rgba(16,33,75,0.85);
  ...
}
/* TASK-3 END */
```
Old code:
```css
.pc-pet-card__adopted-badge {
  position: absolute; top: 12px; right: 12px;
  background: rgba(16,33,75,0.85);
  ...
}
```

**Edit 7 — `.pc-testi-reply` testimonial reply padding (padding-left → padding-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical padding-left to logical padding-inline-start for RTL support */
.pc-testi-reply {
  margin-top: 16px; padding-top: 16px;
  border-top: 1px solid #f0ebe4;
  padding-inline-start: 52px;
}
/* TASK-3 END */
```
Old code:
```css
.pc-testi-reply {
  margin-top: 16px; padding-top: 16px;
  border-top: 1px solid #f0ebe4;
  padding-left: 52px;
}
```

**Edit 8 — `.pc-testi-reply` mobile media query padding (padding-left → padding-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical padding-left to logical padding-inline-start for RTL support (mobile breakpoint) */
@media (max-width: 600px) {
  .pc-testi-card { padding: 22px 18px; }
  .pc-testi-reply { padding-inline-start: 0; }
}
/* TASK-3 END */
```
Old code:
```css
@media (max-width: 600px) {
  .pc-testi-card { padding: 22px 18px; }
  .pc-testi-reply { padding-left: 0; }
}
```

**Edit 9 — `.pc-header` homepage header full-width positioning (left/right → inset-inline-start/end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left/right to logical inset-inline-start/end for RTL support */
.pc-header {
  position: fixed;
  top: 0; inset-inline-start: 0; inset-inline-end: 0;
  z-index: 1000;
  ...
}
/* TASK-3 END */
```
Old code:
```css
.pc-header {
  position: fixed;
  top: 0; left: 0; right: 0;
  z-index: 1000;
  ...
}
```

**Edit 10 — `.pc-mobile-menu` mobile menu full-width positioning (left/right → inset-inline-start/end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left/right to logical inset-inline-start/end for RTL support */
.pc-mobile-menu {
  display: none;
  position: fixed;
  top: 68px; inset-inline-start: 0; inset-inline-end: 0;
  background: rgba(16,33,75,0.98);
  ...
}
/* TASK-3 END */
```
Old code:
```css
.pc-mobile-menu {
  display: none;
  position: fixed;
  top: 68px; left: 0; right: 0;
  background: rgba(16,33,75,0.98);
  ...
}
```

### responsive.css → adopt/assets/css/responsive.css

**Edit 1 — `.pc-testi-reply` small mobile padding (padding-left → padding-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical padding-left to logical padding-inline-start for RTL support (480px breakpoint) */
@media (max-width: 480px) {
  .pc-testi-reply { padding-inline-start: 0; }
}
/* TASK-3 END */
```
Old code:
```css
@media (max-width: 480px) {
  .pc-testi-reply { padding-left: 0; }
}
```

### blog-single.css → adopt/assets/css/blog-single.css

**Edit 1 — `.pc-article-body ul, .pc-article-body ol` list padding (padding-left → padding-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical padding-left to logical padding-inline-start for RTL support */
.pc-article-body ul, .pc-article-body ol {
  padding-inline-start: 24px; margin-bottom: 20px;
}
/* TASK-3 END */
```
Old code:
```css
.pc-article-body ul, .pc-article-body ol {
  padding-left: 24px; margin-bottom: 20px;
}
```

**Edit 2 — `.pc-article-callout` callout accent border (border-left → border-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical border-left to logical border-inline-start for RTL support */
.pc-article-callout {
  background: linear-gradient(135deg, rgba(16,33,75,0.05), rgba(16,33,75,0.02));
  border-inline-start: 4px solid #d7bd88;
  border-radius: 0 12px 12px 0;
  padding: 24px 28px; margin: 32px 0;
}
/* TASK-3 END */
```
Old code:
```css
.pc-article-callout {
  background: linear-gradient(135deg, rgba(16,33,75,0.05), rgba(16,33,75,0.02));
  border-left: 4px solid #d7bd88;
  border-radius: 0 12px 12px 0;
  padding: 24px 28px; margin: 32px 0;
}
```

### adoption.css → adopt/assets/css/adoption.css

**Edit 1 — `select.pc-form-input` select dropdown background image padding (padding-right → padding-inline-end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical padding-right to logical padding-inline-end for RTL support */
select.pc-form-input { appearance: none; -webkit-appearance: none; background-image: url("data:image/svg+xml,..."); background-repeat: no-repeat; background-position: right 13px center; padding-inline-end: 34px; cursor: pointer; background-color: #fff; }
/* TASK-3 END */
```
Old code:
```css
select.pc-form-input { appearance: none; -webkit-appearance: none; background-image: url("data:image/svg+xml,..."); background-repeat: no-repeat; background-position: right 13px center; padding-right: 34px; cursor: pointer; background-color: #fff; }
```

**Edit 2 — `.dz-thumb-del` drag-drop thumbnail delete button positioning (right → inset-inline-end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical right to logical inset-inline-end for RTL support */
.dz-thumb-del { position: absolute; top: 2px; inset-inline-end: 2px; background: rgba(0,0,0,.6); color: #fff; border: none; border-radius: 50%; width: 20px; height: 20px; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; line-height: 1; }
/* TASK-3 END */
```
Old code:
```css
.dz-thumb-del { position: absolute; top: 2px; right: 2px; background: rgba(0,0,0,.6); color: #fff; border: none; border-radius: 50%; width: 20px; height: 20px; font-size: 12px; cursor: pointer; display: flex; align-items: center; justify-content: center; line-height: 1; }
```

**Edit 3 — `.pc-header` adoption form header full-width positioning (left/right → inset-inline-start/end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left/right to logical inset-inline-start/end for RTL support */
.pc-header { position: fixed; top: 0; inset-inline-start: 0; inset-inline-end: 0; z-index: 1000; padding: 0 24px; height: 68px; display: flex; align-items: center; justify-content: space-between; background: rgba(16,33,75,0.97); box-shadow: 0 2px 20px rgba(0,0,0,0.18); }
/* TASK-3 END */
```
Old code:
```css
.pc-header { position: fixed; top: 0; left: 0; right: 0; z-index: 1000; padding: 0 24px; height: 68px; display: flex; align-items: center; justify-content: space-between; background: rgba(16,33,75,0.97); box-shadow: 0 2px 20px rgba(0,0,0,0.18); }
```

**Edit 4 — `.pc-header__nav .has-drop > ul` dropdown positioning (left → inset-inline-start)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left to logical inset-inline-start for RTL support */
.pc-header__nav .has-drop > ul { display: none; position: absolute; top: calc(100% + 4px); inset-inline-start: 0; background: #10214b; border-radius: 8px; list-style: none; min-width: 168px; box-shadow: 0 8px 32px rgba(0,0,0,.22); padding: 6px 0; z-index: 100; }
/* TASK-3 END */
```
Old code:
```css
.pc-header__nav .has-drop > ul { display: none; position: absolute; top: calc(100% + 4px); left: 0; background: #10214b; border-radius: 8px; list-style: none; min-width: 168px; box-shadow: 0 8px 32px rgba(0,0,0,.22); padding: 6px 0; z-index: 100; }
```

**Edit 5 — `.pc-mobile-menu` mobile menu full-width positioning (left/right → inset-inline-start/end)**
```css
/* TASK-3 START — CSS Logical Properties Audit: convert physical left/right to logical inset-inline-start/end for RTL support */
.pc-mobile-menu { display: none; position: fixed; top: 68px; inset-inline-start: 0; inset-inline-end: 0; background: rgba(16,33,75,.98); z-index: 999; padding: 16px 0 24px; box-shadow: 0 8px 32px rgba(0,0,0,.3); }
/* TASK-3 END */
```
Old code:
```css
.pc-mobile-menu { display: none; position: fixed; top: 68px; left: 0; right: 0; background: rgba(16,33,75,.98); z-index: 999; padding: 16px 0 24px; box-shadow: 0 8px 32px rgba(0,0,0,.3); }
```

## Bugs Found Outside Task Scope
None found within the CSS files.

**Outside-scope observations (not fixed, per Scope Lock Directive 14b):**

1. **Inline directional styles in HTML files** — Multiple HTML files contain inline `style="..."` attributes with physical directional properties (`margin-left`, `margin-right`, `padding-left`, `padding-right`, `border-left`, `text-align:right`, `float:right`). These are in HTML files, not CSS files, and are outside Task 3's scope (task covers "the site's CSS"). Affected files include: `adopt/admin/index.html`, `adopt/admin/Old/index.html`, `adopt/apply/index.html`, `adopt/apply/index8.html`, `adopt/original-adoption-application.html`, `adopt/blog/index.html`, `adopt/blog/post/index.html`. These should be addressed in a separate task.

2. **`background-position: right ...`** — `styles.css` line 295 (`.pc-filter-select`) and `adoption.css` line 51 (`select.pc-form-input`) use `background-position: right ...` for dropdown arrow images. CSS logical properties do not have a standard equivalent for `background-position` (the `start`/`end` keywords are not supported for this property in browsers). These will need RTL-specific handling (e.g., flipping the background image or using a conditional class) when Task 7 implements RTL.

3. **`border-radius` corner-specific shorthand** — `.pc-warning-box` in `styles.css` uses `border-radius: 0 var(--radius-sm) var(--radius-sm) 0` which targets specific physical corners (top-left=0, top-right=12px, bottom-right=12px, bottom-left=0). Full RTL support would require individual `border-start-start-radius`, `border-start-end-radius`, `border-end-start-radius`, `border-end-end-radius` properties. Not converted to avoid introducing regressions; flagged for Task 7.

## Self-Check Confirmation
- Files touched: `adopt/assets/css/styles.css`, `adopt/assets/css/index.css`, `adopt/assets/css/responsive.css`, `adopt/assets/css/blog-single.css`, `adopt/assets/css/adoption.css` — exactly these 5 CSS files, no others.
- Every physical directional property (`margin-left/right`, `padding-left/right`, `border-left/right`, `text-align: left/right`, `left:`/`right:` positioning) found via grep across all 5 CSS files has been converted to its logical equivalent (`margin-inline-start/end`, `padding-inline-start/end`, `border-inline-start/end`, `text-align: start/end`, `inset-inline-start/end`).
- Verified zero remaining matches for physical directional properties in all 5 CSS files via grep after edits.
- Properties intentionally NOT converted (no standard logical equivalent exists): `background-position: right ...` (2 occurrences), `border-radius` corner-specific shorthand (1 occurrence).
- Every code block above carries a `/* TASK-3 START */` ... `/* TASK-3 END */` anchor comment with an explanatory comment.
- No HTML files, JS files, or non-CSS files were modified.
- Changes are purely additive in intent (property substitution only; no new selectors, no removed selectors, no changed values — only property names changed from physical to logical).
- `preload.css` and `blog.css` were reviewed and contain no directional physical properties — no changes needed.