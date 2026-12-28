# Anvil Visual Identity — Foundry Lab (Option A)

Anvil is an NVMe validator and IOps laboratory console. Its UI avoids generic SaaS
templates and aims for the clarity of a precision hardware bench: calm graphite
surfaces, hairline borders, strict tabular numerals, and restrained tempered-amber
accents.

## 1. Color System

All colors are defined as semantic CSS variables in `src/styles/tokens.css`.
Components and ECharts options MUST consume tokens (via CSS `var(--...)` or
`useChartPalette()` from `src/lib/chartTheme.ts`) — never hardcode dark hex values.

- **Default theme**: follows browser `prefers-color-scheme` (`auto`), with manual
  `auto / dark / light` override persisted to `localStorage["anvil-theme-pref"]`.
- **Dark (Foundry Lab)**: `#0c0e12` canvas, `#101318` rail, `#151920` elevated
  card, `#252b36` hairline border, `#e6962c` tempered amber accent.
- **Light (Engineering Paper)**: `#f1f3f6` canvas, `#f8f9fb` rail, `#ffffff` card,
  `#d8dee7` hairline border, `#be6608` tempered amber accent.
- **Chart semantics**: Read = teal (`--chart-read`), Write = tempered amber
  (`--chart-write`), Complete = green (`--chart-ok`), Warning/Abort = gold
  (`--chart-warn`), Failed/Danger = crimson (`--chart-err`).

## 2. Typography (Self-Hosted)

No external CDNs are used. Fonts are bundled via `@fontsource`:
- **Sans**: `IBM Plex Sans` (400, 500, 600, 700, Latin) + `Noto Sans SC`
  (400, 600, simplified Chinese).
- **Mono**: `IBM Plex Mono` (400, 500, 600, Latin), always paired with
  `font-variant-numeric: tabular-nums` for KPIs, tables, serials, and chart axes.

## 3. Logo & Favicon

- `public/favicon.svg` and `src/components/ui/AnvilLogo.tsx` depict a compact
  geometric side-profile anvil topped with a single tempered-amber strike bar.
- Legible down to `16px` favicon and usable in monochrome.

## 4. Layout & Primitives

- Fixed-height desktop shell (`height: 100dvh; overflow: hidden`) with a
  sticky/independent sidebar rail (`236px`, collapsible to `64px`) and an
  independently scrolling `<main>` workspace.
- Mobile viewports (`<= 900px`) switch to a compact top header + slide-over drawer.
- Reusable primitives live in `src/components/ui/`: `AnvilLogo`, `Badge`,
  `Banner`, `Button`, `Card`, `ConfirmDialog`, `EmptyState`, `PageHeader`,
  `StatTile`, `StatusDot`.
- Icons use `lucide-react` exclusively (stroke `1.75`).

## 5. Geometry & Interaction States

- Cards: `6px` radius, hairline border (`1px solid var(--border)`).
- Controls (buttons/inputs/selects): `4px` radius; primary buttons maintain
  >= 4.5:1 WCAG AA contrast in both themes (Light accent `#a85605` on `#ffffff`
  = 5.25:1; Dark `#140d02` on `#e6962c` = 8.05:1).
- Focus rings use the dedicated `--focus-ring` token (`2px solid`, `2px` offset).
- Status badges: `999px` pill for short statuses, crisp muted fills matching the theme.
- All wide data tables MUST sit inside `.table-scroll` so `.main`'s
  `overflow-x: hidden` never clips rightmost columns on narrow viewports.
- Async views distinguish `loading`, `error` (with retry), `empty`, and `success`.
- Responsive breakpoint: `<= 900px` switches the desktop collapsible rail to a
  slide-over drawer (`inert` when closed, Escape & focus-return supported).
- Motion honors `prefers-reduced-motion: reduce`.

## 6. Chart Palette & Tooltip Security

- `src/lib/chartTheme.ts` exports pure theme palettes (`DARK_PALETTE` and
  `LIGHT_PALETTE`) synchronized with `tokens.css` so ECharts never reads stale
  DOM styles on theme switch.
- Heatmap cell labels pick `#ffffff` or `#141820` per cell by WCAG luminance.
- Every dynamic value interpolated into an ECharts HTML tooltip formatter MUST
  pass through `escapeHtml()`.
