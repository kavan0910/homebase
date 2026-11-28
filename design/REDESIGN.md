# Homebase redesign — brief

Branch `redesign`, worktree `~/Documents/Code/homebase-redesign` (the live app keeps serving `main`).
Preview with demo data: `HOMEBASE_DIR=<this worktree> node ~/Documents/Code/homebase-promo/capture/mock-server.mjs`
then `node design/shoot.mjs <tag> home,split,phone light,dark`.

## Audit (before)
1. No overview: opening the app lands inside a session; "what needs me" is a small sidebar list.
2. Phone: four stacked chrome bars (header, tab chip, pane title, controls row) ≈200px before content; "Skills & agents" truncated; status reads ", 1 other need you".
3. Navigation hidden behind a hamburger on phone.
4. Status shown by colour dots only (tabs, pane titles) — fails "don't convey information by colour alone".
5. Approving a permission requires opening that session.
6. Body text on frosted glass over a busy photo: low contrast.
7. Desktop repeats the session title three times (sidebar, tab, pane head, plus session head).

## Direction: "Calm command centre"
One place that answers "what needs me, what's running, what finished", reachable in one tap on every device.

**Information architecture.** Four destinations, always one tap away:
- **Home** — the inbox: *Needs you* (with Allow / Decline inline), *Working* (live activity), *Finished*, quick projects.
- **Projects** — every project, search, open or start a session.
- **History** — past sessions to continue.
- **Search** — the existing ⌘K palette ("jump anywhere").
Settings lives in the header (desktop nav foot, phone Home header).

**Layout.**
- Desktop (>860px): slim icon+label nav (76px) | context panel (300px, the destination's list) | stage (tabs + panes).
- Phone: bottom tab bar (Home, Projects, History, Search; ≥48px targets, safe-area aware). Opening a session goes full screen with a back button (browser Back works) and a single compact header; session controls fold into a "⋯" row.

**Visual system (tokens in `public/redesign.css`).**
- Keep the brand: the room photo behind everything, one cobalt accent, status colours with meaning.
- Readability first: reading surfaces are near-solid (paper / graphite at 92–96%), glass only on chrome (nav, headers, tab bar).
- Type: system SF Pro (Inter fallback); scale 12/13/15/17/20/24/30; 15px body, 1.5 line height; tabular numbers for counts.
- Radius 10/14/20/28; one shadow ramp; 4px spacing grid.
- Status = colour + icon + word everywhere (pill: ● Working / ⚑ Needs you / ✓ Done / ⚠ Error).
- Motion: 160–240ms ease-out (product ease `cubic-bezier(.22,1,.36,1)`), list stagger 40ms on Home, all disabled under `prefers-reduced-motion`.
- Accessibility: 4.5:1 text contrast, visible focus rings, labelled icon buttons, `aria-current` on nav, live region for the Needs-you count.

## Art (Higgsfield)
Higgsfield's tools were not loaded in the session that built this, so art slots use placeholders:
- `--photo` backdrop (light + dark) — placeholder: existing `bg.jpg` / `bg-dark.jpg`.
- Home empty state ("all quiet") illustration — placeholder: CSS/SVG.
- App icon refresh — placeholder: current `icon.svg`.
Swap in generated assets under `public/art/` when Higgsfield is available; no code change beyond the file names in `redesign.css`.
