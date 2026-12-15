# Task 2 — Admin Dashboard Dark/Light Mode Toggle

## Task Number
Task 2 — Admin Dashboard Dark/Light Mode Toggle (branch `task/admin234-2`, report `reports/task-admin234-2.md`)

## What Was Required
Build a dark/light mode toggle for the admin dashboard as a three-state cycle — Light / Dark / System (not a plain on/off switch). Admin-side only; do not touch any public-facing toggle. Implement Light/Dark as a class on the root element that JS sets and CSS keys off — not a bare `prefers-color-scheme` media query. Add a blocking script in `<head>`, before any stylesheet loads, that reads the saved preference (falling back to system) and applies the theme class immediately to prevent a flash of the wrong theme. Confirm WCAG AA (4.5:1 text, 3:1 icons/borders) on the dark palette. Respect `prefers-reduced-motion` on the toggle transition. Build generically (the merchant dashboard copies it verbatim): concept-named localStorage key, root classes, and CSS custom properties. Deliverable: this short report listing the exact localStorage key, class names, CSS variable names, and core JS/CSS file(s).

## Files Changed
| File | Change | Shared? |
|---|---|---|
| `adopt/admin/index.html` | Added blocking head theme script, dark-mode CSS variables + rules, three-state segmented toggle control, and its JS wiring | No other Task 2/234 worker flagged this file; admin234 Tasks 1a/1b/3 touch different files |
| `reports/task-admin234-2.md` | New: this completion report | New file |

## Theme contract (for the merchant-dashboard worker to copy verbatim)
- localStorage key: `theme` (values: `light` | `dark` | `system`)
- Root element classes: `.light` and `.dark` on `<html>`; "System" resolves via `matchMedia('(prefers-color-scheme: dark)')` and applies `.light` or `.dark`, with a live change listener while the dashboard is open
- CSS custom properties (concept-named, overridden under `html.dark`): `--bg`, `--surface`, `--text`, `--muted`, `--navy`, `--gold`, `--orange`, `--success`, `--error`, `--warning`, `--shadow-sm`, `--shadow-md`, `--shadow-lg`, `--color-border`
- Core JS/CSS location: `adopt/admin/index.html`
  - Blocking head script: `<!-- TASK-admin234-2 START — Blocking theme initializer ... END -->`
  - Dark CSS block: `<!-- TASK-admin234-2 START — Dark mode theme ... END -->`
  - Toggle HTML: `<!-- TASK-admin234-2 START — Theme toggle ... END -->`
  - Toggle control JS: `// TASK-admin234-2 START — Theme toggle control ... END -->`

## Dark palette (Design System Section 19)
Background `#121212`, surface `#1c1c1c`, text `#F2F2F2`, muted `#a39b91`, border `rgba(255,255,255,0.4)`, navy accent `#6d85c4`, gold `#d7bd88`, orange `#f0925a`. Shadows use pure black per Section 19 Rule 1.

## WCAG AA verification (measured in a real browser, headless Chromium)
Dark mode, measured via getComputedStyle:
- Text `#F2F2F2` on `#121212`: 16.73:1 (>= 4.5:1)
- Muted `#a39b91` on `#121212`: 6.83:1 (>= 4.5:1)
- Navy `#6d85c4` on `#121212`: 5.18:1 (>= 4.5:1 text; >= 3:1 accent/border)
- Toggle active text `#F2F2F2` on active surface `#1c1c1c`: 15.22:1
- Toggle border light `rgba(16,33,75,0.5)` on `#f9f7f4`: 3.14:1 (>= 3:1)
- Toggle border dark `rgba(255,255,255,0.4)` on `#121212`: 3.83:1 (>= 3:1)

Screenshots saved to `/artifacts/task-admin234/` (initial, dark, system, light, reduced-motion, dark-contrast).

## Toggle behavior (verified live)
- Blocking head script applies the theme class before any stylesheet loads (no flash of wrong theme)
- Light / Dark / System selectable via segmented toggle; choice persisted to `localStorage`
- "System" follows the OS preference; a manual Light/Dark choice always wins over the OS default
- `prefers-reduced-motion: reduce` disables the toggle's 0.3s cubic-bezier transition
- No emojis used; text labels only

## Bugs Found Outside Task Scope
None found.

## Self-Check Confirmation
Only `adopt/admin/index.html` and this report were modified. Every addition is wrapped in `<!-- TASK-admin234-2 START/END -->` anchor comments. No public-facing toggle was touched. Checks: inline JS syntax verified with `node --check`; live behavior and contrast verified with Playwright/Chromium; self-audit scan hits are all pre-existing code unrelated to this task.
