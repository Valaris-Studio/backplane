# Backplane Frontend Styles

All tokens live in `src/index.css`. The `@theme` block is the light theme; dark overrides live twice, in `:root[data-theme="dark"]` and in the `prefers-color-scheme: dark` mirror, and the two must stay identical token for token. `src/components/ui/__tests__/theme-tokens.readable-and-complete.contract.test.ts` resolves both themes from the file and fails on any contrast pair below its floor, any drift between the two dark blocks, any light literal with no dark value, a missing shared token, a hardcoded prose face, tracking below -0.04em, or a decorative body layer. Components use semantic tokens; never hardcode a colour, font or radius.

## The three voices

The design assigns voices by layer, not by screen.

- **Mesa** (structure): the rail, top bar, breadcrumbs, titles, tabs, rows, columns, toolbars. Space Grotesk names places and objects; 1px rules separate things instead of boxes.
- **Cabina** (state): the status sentence under a title, lamps, counts, feedback. Colour plus shape plus word; B612 Mono for figures and machine values.
- **Cuaderno** (reading): text a person wrote (card description, note, definition, decision). Warm `paper` surface, Newsreader at 17 to 18px, a reading measure, facts in the margin.

Rows, not walls of cards: collections are tables or row lists on fine rules. A boxed card is for a kanban card and for things that genuinely float. Never a box inside a box. No eyebrows (small uppercase labels above headings).

## Colour

Colour means state, and only three states get it: **live** (in progress, green), **waiting on you** (mustard), **failure** (blocked, overdue, error; red). Everything else is ink. The primary action also uses the primary green. No decorative colour, no gradients on data, no glow, no background grid.

### Surfaces and ink

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `background` | `#f4eee0` | `oklch(0.17 0.012 150)` | app canvas |
| `card` | `#f8f3e7` | `oklch(0.205 0.013 150)` | raised things only |
| `popover` | `#fbf7ee` | `oklch(0.215 0.013 150)` | menus, dialogs, tooltips |
| `paper` / `paper-rule` | `#fbf7ed` / `#ddd6c4` | `oklch(0.222 0.007 95)` / `oklch(0.32 0.008 95)` | Cuaderno reading page |
| `surface-1..3` | `#f1ebdc`, `#ebe7d4`, `#e6e3cf` | `0.19`, `0.215`, `0.25` (oklch L) | steps for fills and placeholders |
| `foreground` | `#1e2d1a` | `oklch(0.95 0.008 140)` | body text |
| `ink-2` | `#3f4a37` | `oklch(0.8 0.012 145)` | secondary text |
| `muted-foreground` | `#566049` | `oklch(0.67 0.014 145)` | tertiary text; never lighter |
| `border` | `#ccc6b8` | `oklch(0.31 0.012 148)` | fine rule, decorative separation only |
| `rule-strong` | `#283e27` | `oklch(0.46 0.014 148)` | rule under titles and table headers |
| `control` (`input` aliases it) | `#7f836b` | `oklch(0.54 0.016 148)` | boundary of inputs, selects, outlined buttons, chosen chips: 3:1 or more |
| `primary` / `primary-foreground` | `#274b2f` / `#f4eee0` | `oklch(0.85 0.27 142)` / `oklch(0.2 0.06 145)` | primary action; `ring` follows it |

Every body and secondary ink holds 4.5:1 on every reading surface; `control` and `ring` hold 3:1 on the canvas, card, popover and paper. On the light rail `control` is 2.9:1, so a field on the rail carries its own `bg-sidebar-field` fill.

### State

| Token | Light | Dark |
| --- | --- | --- |
| `live` (ink) | `#2c6a37` | `oklch(0.85 0.27 142)` |
| `live-soft` / `-foreground` | `#d9e1bb` / `#2f4a2a` | `oklch(0.29 0.06 145)` / `oklch(0.88 0.19 143)` |
| `waiting` (ink) | `#6b5215` | `oklch(0.84 0.15 85)` |
| `waiting-fill` / `-foreground` | `#e4cd86` / `#5c4510` | `oklch(0.84 0.15 85)` / `oklch(0.24 0.05 80)` |
| `failure` (ink) | `#9b3521` | `oklch(0.74 0.17 27)` |
| `failure-fill` / `-foreground` | `#a03a24` / `#fdf6ea` | `oklch(0.74 0.17 27)` / `oklch(0.2 0.04 27)` |
| `failure-soft` / `-foreground` | `#efd2c4` / `#7d2a18` | `oklch(0.3 0.07 27)` / `oklch(0.86 0.09 27)` |
| `info` (rare ink) | `#2d5a68` | `oklch(0.8 0.09 232)` |

Each ink reads at 4.5:1 on the canvas, card, popover and paper; each fill reads at 4.5:1 under its own `-foreground`.

The legacy names keep working on the new palette: `success` is the live ink, `warning` the waiting ink, `error` and `destructive` the failure ink, so all four read as text. `success-foreground`, `warning-foreground` and `info-foreground` are the ink that reads on that status's own tint (`bg-success/16` and so on). `error-foreground` (and `destructive-foreground`) is the ink on a solid error fill in light and the luminous failure ink in dark; `error-ink` is error as text on a page surface. `destructive-fill` is `failure-fill`.

`share-done`, `share-backlog`, `share-review` are a hueless ink ramp for the column-type distribution bar; active uses `live`, blocked uses `failure`.

Categories never borrow the state hues. Chart series (`series-1..6`, `series-other`), from bottom to top, follow the comps' categorical family: blue, teal, indigo, a pale ink, violet, a deep ink, and the catch-all as a mid ink. In the light theme they are muted (chroma at most 0.07) so the chart sits on the cream and reads mainly by lightness; the dark theme keeps them bright. Bars render in place: no chart animates in. Neighbours alternate deeper and paler. Every series holds 3:1 against the card and the canvas in both themes, stays 0.2 apart from its neighbour in OKLab and apart under deuteranopia and protanopia, and no coloured series sits within 35° of the live, primary, waiting or failure hue (`stacked-bars.series-contrast.contract.test.ts`).

`data-1..8` are the category colours for timeline actors and kinds, owners and channel types: teal, cyan, indigo, magenta, purple, blue, rose and slate. They stay off the state hues, hold 3:1 on their theme's canvas, and stay at least 0.06 apart. On the cream canvas they are muted (chroma at most 0.07) and told apart mainly by lightness; the dark theme keeps the brighter set. `kind-work` uses `data-1` instead of the primary green.

Coding agents (`agent-claude`, `agent-codex`, `agent-pi`, `agent-other`) keep the hue the Companion desktop app gives them (Claude orange, Codex blue, Pi purple, others green). An agent's colour is its identity, always beside its name or mark and never a state, so it is exempt from the state-hue rule. Each has its own value per theme, decoupled from `data-*`, darkened in light to hold 3:1 on the canvas, card and popover; the theme contract test checks all of this.

### Lamps

State is shape plus word, never colour alone (`@/components/signal`): plane glyph = live; half-filled circle = waiting on you; solid square = failure; triangle = overdue; ring with dot = in review; hollow ring = idle or incomplete; check = done. Only live, waiting and failure (overdue counts as failure) take colour. `Badge` status variants draw their lamp before the word: `success` the check, `warning` the half circle, `destructive` the square; a caller that passes its own glyph keeps it, and `lamp` overrides or removes the default.

### The rail

Light sage in light, the dark plate in dark.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `sidebar-background` | `#dfdeca` | `oklch(0.115 0.012 150)` | the plate |
| `sidebar-foreground` | `#33402b` | `oklch(0.8 0.012 145)` | item text |
| `sidebar-muted-foreground` | `#566049` | `oklch(0.67 0.014 145)` | group labels (sentence case, 12px, 600) |
| `sidebar-primary` / `-foreground` | `#274b2f` / `#f4eee0` | `oklch(0.85 0.27 142)` / `oklch(0.2 0.06 145)` | the rail's signal ink, and the dark active marker |
| `sidebar-accent` / `-foreground` | `#d3d3bb` / `#1e2d1a` | `oklch(0.195 0.013 150)` / `oklch(0.95 0.008 140)` | hover |
| `sidebar-active` / `-foreground` | `#274b2f` / `#f4eee0` | `oklch(0.25 0.014 150)` / `oklch(0.95 0.008 140)` | current destination, plus weight 700 |
| `sidebar-field` | `#f4eee0` | `oklch(0.195 0.013 150)` | fill of a field on the rail (the go-to trigger), bounded by `border-control` |
| `sidebar-border` | `#c1c0ac` | `oklch(0.3 0.012 148)` | rail rules and the rail/page edge |

Text on the rail holds 4.5:1 only at full strength: an opacity modifier on `sidebar-foreground` (`/70`, `/55`) drops below it on the light rail.

### Brand ramp

`brand-50..950` is forest and sage in light (`brand-500` is the mid green `#5e774f`, for large or non-text marks; `brand-600` is the primary green) and the luminous ramp in dark. Prefer semantic tokens; the ramp is for the rare tint that has no semantic name.

## Type

| Token | Face | Use |
| --- | --- | --- |
| `font-display` | Space Grotesk 500/600/700 | names of places and objects: page titles (600, 28/34), section titles, sheet and dialog titles, column names |
| `font-sans` | Manrope 400 to 800 | all UI text; times and relative dates (tabular numerals) |
| `font-data` | B612 Mono 400/700 | figures, counts, ids, machine values. Never prose, never a "technical" costume, no thousands separators |
| `font-prose` | Newsreader (variable, optical size) | prose written by people, 17 to 18px on `paper`. This token is the single switch: nothing else may name the face |
| `font-mono` | system monospace stack | code |

All fonts are self-hosted through `@fontsource`; no CDN. Tracking never goes below -0.04em (headings sit at -0.01 to -0.015em). The body sets tabular numerals.

### The scale by role

Use these names, not `text-sm`, `text-lg`, `text-xl` (see Units). The theme contract test checks that each computes to these pixels.

| Utility | Size / line | For |
| --- | --- | --- |
| `text-title` | 28 / 34px | page titles (display, 600) |
| `text-section` | 18 / 24px | section headings, dialog titles (display, 600) |
| `text-prose` | 17.5 / 27px | prose written by people (`font-prose`) |
| `text-lead` | 15 / 24px | the status sentence |
| `text-row` | 14.5 / 19px | the name that leads a row (Manrope 600) |
| `text-body` | 14 / 20px | body, controls, navigation (`text-base` is the same size) |
| `text-small` | 13 / 18px | secondary text, relative times, meta |
| `text-figure` | 12.5 / 18px | figures in `font-data` |
| `text-fine` | 12 / 16px | labels, column headers, hints; the floor (`text-xs` is the same size) |

Sizes the comps give that sit between steps are written in pixels: buttons and tabs 13.5px, chips and badges 12.5px, sheet titles 24/30px, empty-state headings 17/23px. These names are registered with `cn()` (`src/lib/utils.ts`) as font sizes, so a colour class next to them never drops them.

## Units

The root is 14px (`html { font-size: 87.5% }`) and one spacing step is 3.08px (`--spacing: 0.22rem`), so Tailwind's default steps compute smaller than they read: `h-11` is 33.9px, `text-sm` 12.25px, `p-4` 12.3px. Sizes that must be exact are written in pixels or come from tokens:

- Shell: `--sidebar-width` 244px, `--sidebar-collapsed-width` 56px (icon-only), `--topbar-height` 56px. The shell is flush: no outer gutter around the rail and bar.
- Controls: `--control-height-sm|md|lg` are 30, 36 and 40px; chips and segmented toggles 28px; menu and option rows 34px; tabs 36px; icons 16px (14px small).
- Touch: on a coarse pointer every button, field, menu row, tab, chip and close control grows to 44px (`pointer-coarse:min-h-[44px]`).
- Rows in lists and tables: 40 to 44px (`min-h-[44px]`).

`src/components/ui/__tests__/primitives.units.contract.test.ts` keeps the shared primitives off the default steps.

## Spacing

This is a workbench: information density over whitespace. Page rhythm comes from CSS variables in `src/index.css`: `--page-gutter` (outer shell padding), `--page-shell-max` (max routed width), `--page-section-gap` (between page sections; use `gap-[var(--page-section-gap)]`), `--card-padding` (inside cards and editors; `p-[var(--card-padding)]`), and the dense-surface tokens `--row-padding-x`/`-y`. Rows are at least 44px tall. Keep groups tight and separation generous, with more space above a heading than below it.

## Rules, surfaces and elevation

- Radius is capped at `--radius-cap` (0.2rem); circles (avatars, dots) use `rounded-full`.
- Flat by default: `Card` is `bg-card` on a fine `border`, with no shadow, gradient or hover lift. `shadow-soft` and `shadow-glow` resolve to nothing, so legacy boxes stay flat.
- Only floating things lift: `shadow-float` (alias `shadow-panel`), an offset plus a soft blur coloured by `--elevation-ink`, for dialogs, sheets, menus, popovers, tooltips, toasts and a dragged card. A modal lays `--veil` over the page: dimmed, never blurred.
- Controls are bounded by `border-control`, with a visible 2px `ring` on keyboard focus (sizes under Units).
- Overlay headers (`DialogHeader`, `SheetHeader`) are left-aligned at every width.
- Unavailable is a quiet neutral, never a dimmed action: a disabled or `aria-disabled` button takes `surface-3` with the muted ink (ghost and link keep only the muted ink), and shows the not-allowed cursor.
- Selection is weight plus a boundary or fill at 3:1 or more, never hue alone: a chosen chip, toggle, view mode or option gets `font-bold` and `ring-control` (or `border-control`); the active tab gets weight plus a 2px primary underline and `aria-current`.
- A coloured `border-left` or `border-right` above 1px is never used.

Browser surfaces are themed from the palette: selection (`primary` at 30%), caret (`primary`), scrollbars (`control`), focus outline (`ring`), link underline offset (0.25em, 1px) and placeholders (`muted-foreground`).

## Motion

120 to 240ms, only for state changes the person caused, exponential ease-out (`ease-out-expo`). Nothing moves on its own: the self-running animation tokens (`animate-pulse`, `-ping`, `-shimmer`, `-float`, `-marquee`, `-loop-turn`, `-rainbow-drift`, `-connector-travel`) resolve to none, `CountUp` shows its final value at once, and `Marquee` truncates and reveals its full text on hover (title) or keyboard focus. Skeletons (`animate-skeleton`) stay hidden for the first 300ms so a fast load never flashes them, then breathe four times and settle; under reduced motion they only appear. Wrap a group of them in `SkeletonRegion` with a `label` that says what is loading ("Cargando el tablero…"): the placeholders sit in an `aria-busy` region, and after two seconds the label appears as text in a status region beside it, so assistive technology hears it too. Spinners (`animate-spin`) stay as the progress cue for an action the person started, slowed under reduced motion. The one authored moment is `playPlaneArrival` (`@/components/signal`) when the person moves a card to Done or sends a decision; under reduced motion it highlights the destination instead. Respect reduced motion with `useReducedMotion()` or the helpers in `src/lib/animations.ts`.

## Component patterns

- `PageHeader`: title in Space Grotesk 600 (28/34; `compact` 24/30, balanced), the description and the status sentence (`status`), and the actions, no box. From 768px the actions sit on the title's row and come right after the title; on a phone the state reads first and the actions come after it (comp 06). Reading and Tab order follow the screen at both widths with no CSS order: the one copy of the actions is rendered where it is seen, chosen with `useMediaQuery("(min-width: 768px)")`, so nothing is duplicated in the DOM. The title and the description wrap at every width and are never clipped; from 768px the actions still drop under the title when the two no longer fit. `slim` is the compact bar for board tabs. `eyebrow` is accepted and never rendered.
- `EmptyState`: the one shape for empty, error and no-access states (comp 09): `title` (the heading), `description` (one sentence), `action` (the one primary), an optional `secondaryAction`, and `headingLevel` (2 or 3). `variant="error"` announces itself (`role="alert"`) and, given `onRetry`, renders Retry as the primary action (held while `retrying`). Left-aligned, no icon tile, nothing animated.
- `TabNav`: words on a bottom rule; `tone: "secondary"` tabs are quieter and sit after a rule, still one click away.
- `Badge` and `Pill`: a status is a word (state ink, weight 600, lamp first); neutral labels are quiet text with at most a fine boundary. No pills, no uppercase.
- `Stat`: a compact figure in `font-data` with its label inline. No hero metric.
- Collections (`CollectionLayout`): list view is rows on fine rules with no box around them.
- Status sentences, totals lines, section headings, row lists, the reading page and prose come from `@/components/signal`.

## Overlays

Dialogs, sheets and the expanded rich tooltip lock the document's scroll while open (`useScrollLock`, counted for nested overlays, with the scrollbar's width paid back as padding so nothing shifts). The focus trap (`useFocusTrap`) cycles only through stops a person can reach: nothing disabled, aria-hidden, inside an `inert` subtree or hidden by `display`/`visibility`, and one stop per radio group. An Escape that ends a text composition (IME) never closes a dialog, sheet, menu or select. The trap records what had focus during the render that opens it, before a field with `autoFocus` inside takes focus, so closing returns focus to the opener. Focus an overlay moves by itself (its first stop on open, the opener on close, a select or rich tooltip handing focus back) goes through `moveFocusAsOverlay`, and no help tip opens for it: one Escape closes the overlay unless the person opened a tip.

A sheet's close button sits over its top-right corner at `--sheet-close-size` (32px, 44px with a coarse pointer). Its room, `--sheet-close-room` (inset, size and a 0.5rem gap), is kept clear as right padding on any direct `<header>` child and any `SheetHeader`, ahead of a caller's padding class, so nothing in a sheet's header sits under the close.

Tooltips follow ruling 29.2 (corrected), three cases. 1: around a focusable child (a button, link, tab or field, or a wrapper holding only that control) the child is the trigger: no wrapper role, no extra Tab stop, `aria-describedby` on the child only while the tip shows, and a detail panel reads inside the tip as text only (links stay on the page; the tip stays open 150ms so the pointer can reach it). 2: around plain content with a text tip, the wrapper is the one stop (`tabIndex=0`, no role); content that holds a control of its own (a badge's remove button) is always this case, its panel text in the tip. 3: around plain content whose click, Enter or Space opens the panel dialog, the wrapper is a control and says so: `role="button"`, `aria-expanded`, `aria-haspopup="dialog"`, named by its own content, on a `span` (a native button inside a `<label>` captures the label), nothing interactive inside. Escape closes the open tip or panel and is spent there, so the dialog behind needs a second Escape. `Tooltip` shows one tip at a time, beside its trigger, and also closes on Escape.

A control that shows its current value has a name that contains it (WCAG 2.5.3). `SelectTrigger` names itself by its field's words followed by the `SelectValue` it shows ("Status All statuses"): a `<label for>` or `aria-labelledby` is kept and the value is added after it; an `aria-label` becomes sr-only words inside the trigger, labelling it the same way. Words that read exactly as the text shown (a placeholder used as the label) are said once. The theme control reads "Theme: Dark". Sonner's region and close buttons are named in the reader's language.

## Dark mode

`ThemeProvider` (`src/hooks/use-theme.tsx`) manages the mode; the default is `system`, explicit `light`/`dark` persist in `localStorage` under `valaris-theme`. The active theme sets `data-theme` on `<html>`; the `dark:` variant matches both that attribute and the system preference, mirroring how the tokens resolve.

## Asset replacement

- Full logo: `src/assets/logo.svg`
- Icon mark: `src/assets/logo-icon.svg`
- Favicon: `public/favicon.svg`

Replace the SVG files directly. Search for `BRAND: Replace logo` to find the live usage points.
