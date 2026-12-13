# Ascendence: design research and brief

Researched 2026-12-13. Web content was treated as data. Contrast ratios below were computed with the WCAG 2.x relative-luminance formula, not estimated.

---

## 1. Sources

### Reviewed

| # | Source | Takeaway for Ascendence |
|---|---|---|
| 1 | https://chatgpt.com/features/dots/ | The dot does the work and asks for approval on sensitive steps. Copy is short, first-person and framed as "ready for review". Channels and the user's control (pause, allow/approve/block rules) get as much space as features. |
| 2 | https://openai.com/index/bringing-dots-to-more-people-in-chatgpt/ | A weekday morning brief covers what changed, decisions pending, and tasks the dot can take on. An Activity view shows in-progress tasks and background monitoring. Sends, purchases and logins always need approval. |
| 3 | https://help.openai.com/en/articles/20001530-getting-started-with-your-dot | The UI has three parts: Profile (Customize: Behavior, Plugins, Memory, Computers), Activity (per-task timeline, flags input needed) and Scheduled (in the sidebar). The conversation shows a live browser preview with Take over and Return control. Pause stops everything. The dot keeps its own memory, separate from ChatGPT's. |
| 4 | https://emilkowal.ski/ | The index lists 7 writing items, all read below. The site's text gave no visual tokens. |
| 5 | https://emilkowal.ski/ui/you-dont-need-animations | Every animation needs a purpose. The more often something is used, the less it should move. Never animate keyboard-initiated actions. Keep UI motion under 300ms. When in doubt, don't animate. |
| 6 | https://emilkowal.ski/ui/7-practical-animation-tips | Press with `scale(0.97)`. Enter from 0.9 or more, never 0. Later tooltips open instantly. Use ease-out with custom curves. Popovers scale from their origin. Keep it fast. Use about 2px blur as a last resort. |
| 7 | https://emilkowal.ski/ui/developing-taste | Taste is trained: study great work, ask why something works, make things, and seek critique. |
| 8 | https://emilkowal.ski/ui/the-magic-of-clip-path | Use `inset()` reveals instead of height animation (avoids layout shift). The tab indicator is a clipped duplicate. Theme-switch reveal. Reveals use 1s with `cubic-bezier(0.77,0,0.175,1)`. |
| 9 | https://emilkowal.ski/ui/building-a-toast-component | Toasts enter from `translateY(100%)` over 400ms `ease` using transitions, not keyframes. Stacked toasts step 14px and 0.05 scale per index. Auto-dismiss at 4s, paused on hover and when the tab is hidden. Dismiss when velocity is above 0.11. An `:after` element fills the gaps so hover holds. |
| 10 | https://emilkowal.ski/ui/building-a-drawer-component | Vaul uses `cubic-bezier(0.32,0.72,0,1)` over 500ms. It writes `transform` directly rather than a CSS variable. It only drags when scrolled to the top, then waits 100ms. Extra touches are ignored. Built on Radix Dialog for focus handling. |
| 11 | https://aiforui.dev/agents-with-taste | Exits about 20% faster than entrances. 44px minimum hit area via a pseudo-element. Body text at 65ch. `tabular-nums`. Ellipsis via CSS. Underlines only on links. Rules should be strict and state their why. |
| 12 | https://github.com/emilkowalski/skills (cloned, all web-relevant SKILL.md files and references read) | emil-design-eng, animate and RECIPES, review-animations/STANDARDS, choreograph, remove-animations, interrupt-ui, gestures, apple-design, fix-layout-shift, break-ui, mobile-native, ask-sonner, learn-taste, ui-cheatsheet and performance-cheatsheet. Source of the curve tokens, duration table, "one entrance per container" and "never stagger high-frequency UI". |
| 13 | ~/.claude/skills/emil-design-eng → ~/.agents/skills/emil-design-eng/SKILL.md (local) | Same as the repo version except for one trailing docs link. Confirms the frequency gate, curves, durations, popover origin and reduced-motion rules. |
| 14 | https://aiforui.dev/skills, /skills/emil-design-eng, /polish.md, /mental-models.md | The skill catalog was last updated 2026-12-08. The polish loop is: break UI, then fix layout shift, then mobile native, then review animations, then design engineering. Keep friction where it builds depth. |
| 15 | https://animations.dev/ (public page) | Module outline: theory, CSS, Motion, and good vs great. The course stresses choosing the "ingredients" (easing, duration) and knowing when not to animate. |

### Inaccessible or partial (disclosed)
- **animations.dev:** lessons, walkthroughs, custom easing curves and the course's AI skills are for enrolled students only. Enrollment is closed until 2027. Nothing past the public page was read, and no paywall was bypassed.
- **Dots visuals:** the fetched pages came through as text only. Screenshots, the mascot and the palette (yellow, coral, blue and pink, going by image filenames) were not viewed. No Dots layout pixels are copied here. Ascendence borrows the interaction model only.
- **emilkowal.ski:** only these 7 posts are listed. No newer posts were found; "Agents with Taste" is hosted on aiforui.dev. The site's own visual styling could not be seen through text extraction.

---

## 2. Design brief

### 2.1 Product stance (from Dots, re-expressed for Ascendence)
- **Conversation first, with work running beside it.** Home is one chat column. Proactive updates arrive as messages labelled `Ascendence · 8:02`, not as cards, banners or modals.
- **Approval inline.** Any send, purchase, login, deletion or policy publish shows an inline approval block in the thread: `Approve` (primary), `Edit`, `Not now`. Approvals never appear as toasts.
- **Activity is visible.** The header shows a quiet `2 running` pill that opens the evidence drawer's Activity tab. Every task has a timeline (step, time, evidence link).
- **Control is always one click away.** Global `Pause` sits in the sidebar footer. Settings get per-action rules: Allow / Ask first / Block. Take over / Return control for live browser sessions.
- **Morning brief.** One message per weekday covering: what changed, decisions waiting, what I can take on. It contains at most 5 items, each with one action.
- **Voice:** first person, short, plain, and calm. "I found a cheaper flight. Want me to rebook?" Not "🎉 Great news!". Sentence case everywhere and no exclamation marks. Use numerals ("3 tasks"), pluralize with `Intl.PluralRules`, and switch to absolute dates ("Dec 4") after 7 days.

### 2.2 Layout
| Region | Spec |
|---|---|
| Sidebar | 248px, `--bg-sidebar`, 1px right border `--border`. Collapses to 0 (hidden), not to an icon rail. The toggle stays in the top bar. Collapse and expand are **instant** (frequent, often from ⌘\\). Sections: New chat, Home, Dreams, Tasks, Collective, Memory; Recents list; footer with Pause, Settings, Benchmarks. |
| Top bar | 52px, transparent over canvas, 1px bottom border only once scrolled (`scrollTop > 0`). Holds the title, activity pill and the drawer toggle. |
| Chat column | `max-width: 760px`, centered in the main area, `padding-inline: 24px` (16px under 640px). Message body `max-width: 65ch` for prose; tables and code may use the full 760. |
| Composer | Sticky bottom, same 760 width, radius 16, min-height 56, max 40vh then scrolls. Bottom gap 16px plus `env(safe-area-inset-bottom)`. |
| Evidence drawer | Right side, 400px (min 360, max 560, drag-resizable on the left edge). At 1280px and wider it is **non-modal**: no scrim, chat stays interactive, and the main area shrinks so the column re-centers. Under 1280px it overlays with a scrim. Under 768px it becomes a bottom sheet (Vaul) at 90dvh. Tabs: Evidence, Trace, Receipts, Activity. |
| Pages (Dreams, Tasks, Collective, Memory, Settings, Benchmarks) | Content `max-width: 1040px` (Settings 680px), left-aligned title row: H1, then one-line description, then right-aligned primary action. Lists are rows with dividers, not cards. |
| Grid | 4px base. Gutters 24 (desktop) and 16 (mobile). Row height 44 (lists) and 36 (dense tables). Hit areas at least 44×44 via a `::before` hitbox when the visual is smaller. |

### 2.3 Color tokens (all text pairs verified ≥ 4.5:1, non-text UI ≥ 3:1)
| Token | Light | Dark | Use / worst-case contrast |
|---|---|---|---|
| `--bg` | `#FAFAF8` | `#141519` | Canvas |
| `--bg-sidebar` | `#F2F2EF` | `#1A1B20` | Sidebar, drawer header |
| `--surface` | `#FFFFFF` | `#1F2026` | Composer, popovers, dialogs, drawer |
| `--hover` | `#EAEAE6` | `#2A2B32` | Row and menu-item hover and selected |
| `--border` | `#E3E3DE` | `#2C2D35` | Dividers (decorative, no ratio needed) |
| `--border-strong` | `#C9C9C2` | `#45464F` | Composer border, table header rule |
| `--control` | `#84868F` | `#787A86` | Input borders, checkbox outlines, icons: ≥3.2:1 light, ≥3.3:1 dark (on `--hover`: 3.31) |
| `--text` | `#20212A` | `#ECECEF` | 13.3–16.0 / 11.9–15.5 |
| `--text-2` | `#565865` | `#A6A8B3` | Secondary: 5.8 / 6.0 minimum |
| `--text-3` | `#666873` | `#9395A1` | Meta, timestamps: 4.59 / 4.73 minimum (incl. `--hover`) |
| `--accent` | `#5456B8` | `#9A9CF2` | Links, focus ring, active nav text: 5.1 / 5.7 minimum |
| `--accent-solid` | `#5456B8` | `#5B5DC4` | Primary button background; `#FFFFFF` text 6.18 / 5.52 |
| `--accent-solid-hover` | `#4648A6` | `#4E50B0` | White text 7.67 / 6.78 |
| `--accent-subtle` | `#EEEEF9` | `#22233A` | Selected nav, accent chips (text `--accent`: 5.36 / 6.14) |
| `--dream` | `#6650B0` | `#B9A9F2` | Dream text and icons: 5.2 / 6.7 minimum |
| `--dream-subtle` | `#F1EEFA` | `#221E33` | Dream surfaces (session header band, chips) |
| `--dream-muted` | `#E7E1F7` | `#2E2845` | Dream progress track; `--dream` on it is 4.94 / 6.66 |
| `--success` | `#2A7349` | `#62C28D` | 4.77 / 6.5 minimum |
| `--warning` | `#8F5B0A` | `#E2AA4E` | 4.75 / 6.8 minimum |
| `--danger` | `#BE3A31` | `#F2847A` | 4.54 / 5.6 minimum |
| `--scrim` | `rgb(20 21 25 / .32)` | `rgb(0 0 0 / .56)` | Modal and overlay drawer only |

Rules: the accent appears only on primary action, links, focus, active nav and progress. Lavender (`--dream*`) appears **only** on Dreams surfaces. Status colors carry an icon or label as well as color. Set `color-scheme: light dark` on `:root`. System theme follows `prefers-color-scheme`, and the explicit choice is stored as `data-theme`. Disable all transitions for one frame while the theme switches; theme switching is not animated.

Elevation (no glass, no gradients):
- Light popover: `0 0 0 1px rgb(32 33 42 / .06), 0 4px 12px rgb(32 33 42 / .06), 0 12px 32px -8px rgb(32 33 42 / .12)`.
- Dark popover: `0 0 0 1px #2C2D35, 0 8px 24px rgb(0 0 0 / .45)`.
- Drawer: border-left only, no shadow when docked. When overlaid, use the popover shadow and the scrim.

### 2.4 Typography (Geist Sans / Geist Mono via `next/font`, `adjustFontFallback` on)
| Token | Size/line | Weight | Tracking | Use |
|---|---|---|---|---|
| `text-xs` | 12/16 | 500 | 0.01em | Badges, overlines (sentence case, not caps) |
| `text-sm` | 13/20 | 400/500 | 0 | Meta, table cells, sidebar items |
| `text-base` | 14/22 | 400/500 | 0 | UI default, buttons, inputs |
| `text-chat` | 15/24 | 400 | 0 | Message prose (16/26 under 640px; inputs ≥16px on mobile to stop iOS zoom) |
| `text-lg` | 17/26 | 500 | -0.005em | Section titles, drawer title |
| `text-xl` | 20/28 | 600 | -0.01em | Page H1 (app pages) |
| `text-2xl` | 24/32 | 600 | -0.015em | Home greeting, empty states |
| `text-3xl` | 30/38 | 600 | -0.02em | Benchmark headline number only |

- Use only 400, 500 and 600. Never 700+.
- Geist Mono 13/20 for IDs, hashes, policy versions (`policy v14`), trace spans and code.
- `font-variant-numeric: tabular-nums` on every number that changes or aligns: progress, timers, costs, receipts, tables, benchmark scores, step counts.
- Truncate with CSS ellipsis. Use middle truncation for file names and hashes. Never truncate amounts or dates.

### 2.5 Spacing and radii
- Spacing scale (px): `2 4 6 8 12 16 20 24 32 40 48 64`. Message gap 24. Paragraph gap 12. Section gap 40. Page top padding 40.
- Radii: `--r-xs 4` (badges, kbd), `--r-sm 6` (buttons, inputs, menu items), `--r-md 8` (popovers, menus, tooltips: 6), `--r-lg 12` (dialogs, approval blocks, code blocks), `--r-xl 16` (composer, mobile sheet top corners), `--r-full` (avatars, status pills).
- Nested radius rule: inner radius = outer radius − padding (a menu item inside an 8px menu with 4px padding gets 4px).

### 2.6 Motion tokens
```css
:root {
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);      /* enter/exit */
  --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);  /* on-screen move/morph */
  --ease-drawer: cubic-bezier(0.32, 0.72, 0, 1);   /* drawers/sheets */
  --dur-press: 120ms;   --dur-color: 150ms;  /* hover/color: plain `ease` */
  --dur-tooltip: 125ms; --dur-popover: 180ms; --dur-popover-exit: 140ms;
  --dur-dialog: 220ms;  --dur-dialog-exit: 180ms;
  --dur-drawer: 280ms;  --dur-drawer-exit: 220ms;  --dur-sheet: 500ms; /* mobile Vaul */
  --dur-toast: 400ms;   /* Sonner: `ease` */
}
```
| Element | Enter | Exit | Origin / notes |
|---|---|---|---|
| Button, icon button, nav row press | `scale(.97)` on `:active`, `transform 120ms var(--ease-out)` | release same | Icon buttons ≤32px use `.96`. Large rows and list items: **no scale**, background only. |
| Tooltip | 400ms delay, then opacity + `scale(.97→1)` 125ms | 100ms | Origin is the trigger side. Once any tooltip is open, neighbors use `data-instant` with 0ms delay and 0ms duration. |
| Dropdown, popover, select, composer "+" menu | opacity + `scale(.95→1)` 180ms `--ease-out` | 140ms | `transform-origin: var(--radix-*-transform-origin)` / Base UI `var(--transform-origin)`. The composer menu opens upward from the bottom-left. Context menus open from the cursor. |
| Dialog (confirm delete, publish policy) | opacity + `scale(.96→1)` 220ms | 180ms | Centered origin; dialogs are exempt from trigger origin. Scrim fades with the same timing. |
| Evidence drawer (desktop) | `translateX(100%)→0` 280ms `--ease-drawer` | 220ms `--ease-out`, same path | Content does not stagger. Switching items inside an open drawer crossfades content in 120ms, opacity only. When opened by keyboard (`]`), it opens with no animation. |
| Mobile sheet | `translateY(100%)→0` 500ms `--ease-drawer` | Same path; velocity > 0.11 px/ms dismisses | Vaul: drag only when scrolled to the top. No transition while `data-swiping`. |
| Toast | `translateY(100%)→0` + opacity, 400ms `ease`, via transitions or `@starting-style` | Swipe or fade 200ms | Details in 2.7. |
| Accordion (trace step, memory item) | Height via Radix `--radix-collapsible-content-height`, 200ms `--ease-out` | 160ms | The one sanctioned height animation. |
| Training progress bar | `transform: scaleX(p)` with `transition: transform 250ms linear` | — | `transform-origin: left`. The track is `--dream-muted` and the fill is `--dream`. |
| Hover color | `background-color, color 150ms ease` | — | Gate with `@media (hover:hover) and (pointer:fine)`. |
| First-run delight (first Dream completes) | One check-draw, 400ms, once | — | The only "delight" budget. |

### 2.7 Drawer and toast behavior
- **Drawer:** built on Radix Dialog (`modal={false}` when docked). Esc closes it and focus returns to the trigger. Focus moves to the drawer heading on open, and is not trapped when non-modal. URL state is `?evidence=<id>`, so the drawer survives reloads and can be linked. The resize handle is 8px wide with a 1px visible line, and the width persists in localStorage. On close, the docked layout reflows without animation. The drawer animates `transform` only, never `width`.
- **Toast (Sonner):** one `<Toaster theme={resolvedTheme} position="bottom-right" offset={24} mobileOffset={16} visibleToasts={3} />` in the root `layout.tsx`. Styled headless via `toast.custom` with our tokens: `--surface`, popover shadow, radius 12, width 356. Durations: 4s by default, 6s with an action (`Undo`), `Infinity` only for in-flight `toast.promise`. Pause on hover and on hidden tabs (built in). Use toasts only for system acknowledgments ("Dream scheduled for 2:00 am", "Moved to trash · Undo"). Never use them for approvals, errors that block work (show those inline), or proactive agent messages (those go in the thread). `aria-live="polite"`.

### 2.8 Reduced motion (`prefers-reduced-motion: reduce`)
- Keep opacity and color changes. Drop every translate and scale. Popover, dialog, drawer and toast become **opacity-only, 150ms**.
- Press scale is off. Hover color stays.
- No stagger: groups appear together.
- The progress bar fill updates without a transition. The live "running" dot is static.
- Skeletons are a static `--hover` block with no shimmer.
- Implement once in global CSS (`@media` overriding the tokens) and with `useReducedMotion()` for any Motion code. Do not set a blanket `* { animation: none }`, which breaks state visibility.

### 2.9 Do NOT animate
1. ⌘K command palette open and close, and any keyboard-triggered UI (sidebar toggle, drawer `]`, send on Enter).
2. Route changes, page tabs (Dreams: Overview / Schedules / History), segmented controls.
3. Streaming tokens. Text appears as it arrives: no per-token fade, no typewriter, no fake delay. Auto-scroll only while the user is pinned within 80px of the bottom. Otherwise show a "Jump to latest" button.
4. The user's sent message. It appears instantly.
5. Numbers: no count-up for benchmark scores, costs or metrics. Live counters change in place, held steady by tabular figures.
6. Charts and loss curves on mount. New points append without redrawing from zero.
7. List row and table row entrances on data load. Hover-lift, hover-scale or shadow growth on rows or cards.
8. Infinite loops on persistent UI (pulsing badges, glowing borders). The only exception is the 6px "running" dot on an active Dream or task: opacity 1→.4, 1.6s `ease-in-out`, alternate. It is removed when the work stops and under reduced motion.
9. Theme switching, sidebar width, the drawer's docked reflow (anything layout: `width`, `height` except accordions, `margin`, `top`).
10. Spinners for actions under 300ms. Show a spinner only after 300ms, then keep it at least 500ms to avoid a flash.
11. `transition: all`, anywhere. Name the properties.

### 2.10 Screen notes
- **Home:** the empty state is a 24px greeting ("Good morning, Sam") plus three quiet suggestion rows (text buttons, not cards). Proactive messages carry `Ascendence · time` meta in `--text-3`.
- **Dreams:** the session detail has a `--dream-subtle` header band holding the name, status pill, `Step 1,240 / 5,000`, ETA and elapsed time, all in tabular figures. Below it: progress bar, loss sparkline, and an event log in mono. The builder is a single-column form (680px) with a live summary at the right on wide screens.
- **Tasks:** each row shows status, title, the evidence count ("4 items") and cost. Opening a row opens the drawer. Receipts show line items right-aligned in tabular figures, with a total rule above.
- **Collective:** "Opt in" is an explicit switch with a plain-language explainer. Policy versions use mono `v14`, with a diff view and a publish dialog that names the change.
- **Memory:** a list of items with source, date and Forget. Forgetting takes an undo toast, not a confirm dialog. "Forget all" uses a typed-confirm dialog.
- **Benchmarks:** a dense table at 36px rows, sortable headers, and the best result per column in weight 600. No color-only meaning.

### 2.11 Tailwind v4 wiring (sketch)
```css
@import "tailwindcss";
@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));
@theme inline { --color-bg: var(--bg); --color-surface: var(--surface); --color-fg: var(--text);
  --color-fg-2: var(--text-2); --color-accent: var(--accent); --font-sans: var(--font-geist-sans);
  --font-mono: var(--font-geist-mono); --ease-out: cubic-bezier(0.23,1,0.32,1); }
:root { color-scheme: light; /* light tokens */ }
[data-theme=dark] { color-scheme: dark; /* dark tokens */ }
@media (prefers-color-scheme: dark) { :root:not([data-theme=light]) { /* dark tokens */ } }
```
Use `next-themes` (`attribute="data-theme"`, `disableTransitionOnChange`) to avoid flash and to suppress transitions during the switch.

---

## 3. Visual QA checklist

**Color and theme**
1. Every text/background pair meets ≥4.5:1 in light and dark. Check `--text-3` on `--hover`.
2. Icons, input borders and focus rings meet ≥3:1 against the adjacent surface.
3. No raw hex values in components; tokens only. Grep for `#[0-9a-f]{3,6}` in `app/` and `components/`.
4. Lavender appears only on Dreams surfaces. Indigo appears only on primary action, links, focus, active nav and progress.
5. No gradients, `backdrop-filter`, glass, or decorative cards anywhere.
6. System theme follows the OS live. An explicit choice persists and there is no flash of the wrong theme on load.
7. Sonner toasts, scrollbars (`color-scheme`) and native inputs follow the active theme.

**Layout**
8. Sidebar is 248px. Collapse is instant and the toggle stays reachable. The chat column never exceeds 760px and stays centered with the drawer open or closed.
9. The drawer docks at 1280px and wider, overlays with a scrim below 1280, and becomes a bottom sheet below 768. Check 390, 768, 1024, 1280 and 1440 widths.
10. The composer clears `env(safe-area-inset-bottom)`, and inputs are ≥16px on mobile (no iOS zoom).
11. No layout shift on a Slow 4G cold load: fonts use metric-matched fallback, and images and avatars have set size with `flex-shrink: 0`.
12. No layout shift after interaction: validation messages, "Copied" labels and counters changing 9→10 do not move siblings.
13. Prose is ≤65ch, and pages use their max-widths (1040 / 680).
14. Hit targets are ≥44×44 on touch, using pseudo-element hitboxes on small icons.

**Typography and content**
15. Only Geist weights 400, 500 and 600 appear. Headings ≥20px have negative tracking per the scale.
16. `tabular-nums` is on all changing or aligned numbers (progress, costs, receipts, timers, benchmark tables).
17. Mono is used for IDs, hashes and policy versions. Middle-truncation is used for file names and hashes, and amounts and dates are never truncated.
18. Sentence case everywhere (buttons, titles, menu items, toasts). No exclamation marks.
19. Plurals are correct at 0, 1 and 2 ("1 task", "0 tasks"). Dates switch to absolute after 7 days.
20. Worst-case data (long names, empty lists, 1,000 rows, a missing avatar) renders without overflow. Every list has a designed empty state.

**Motion**
21. No `transition: all`. Only transform, opacity, color and background, plus accordion height, are transitioned.
22. All enter and exit motion uses `--ease-out`, `--ease-drawer`, or `ease` for toasts. There is no `ease-in` anywhere.
23. Durations match the 2.6 table. Nothing outside drawers, sheets, dialogs and toasts exceeds 300ms, and exits are shorter than enters.
24. Buttons scale to .97 (icon buttons .96) on `:active`. Rows do not scale.
25. Nothing enters from `scale(0)`. The minimum is .95 for popovers and .96 for dialogs.
26. Popovers, menus and tooltips grow from their trigger. Dialogs grow from the center.
27. Tooltips have a 400ms first delay, and adjacent tooltips are instant.
28. Keyboard-triggered UI (⌘K, ⌘\\, `]`, Enter-to-send) shows no animation.
29. There is no entrance animation for streamed text, sent messages, list rows, charts or numbers.
30. Rapid double toggles (drawer, popover, accordion) retarget smoothly without restarting or jumping. State changes on click, not on animation end.
31. Drawer content does not stagger, and switching evidence items crossfades in 120ms.
32. Hover effects are gated by `(hover:hover) and (pointer:fine)`, with no sticky hover on touch.
33. With reduced motion on, there is no translate or scale anywhere, overlays fade in 150ms, and the running dot and skeleton shimmer are static.
34. Animations hold 60fps under load (DevTools Performance, 4× CPU throttle). Drag writes `transform` directly, not a parent CSS variable.

**Components and behavior**
35. Approvals appear inline in the thread with Approve / Edit / Not now. They never appear as toasts or auto-expire.
36. Toasts: at most 3 visible, 4s (6s with Undo), paused on hover and hidden tab, swipe-dismiss works, and they never sit behind the drawer or a dialog.
37. Drawer: Esc closes it, focus returns to the trigger, the `?evidence=` URL restores state, and width persists.
38. Focus-visible ring (2px `--accent`, 2px offset) is on every interactive element. Tab order follows the visual order, and the skip link goes to the composer.
39. Spinners only appear after 300ms and stay at least 500ms. The global Pause state is visible in the sidebar and in the header activity pill.
40. Live training: the step counter, ETA and progress bar update in place without jitter. A finished Dream shows its one-time check animation only once.
41. Dark mode is reviewed as its own design, not an inversion. Look at each screen in both themes the next day, and at 2–5× slowed animation in DevTools.
