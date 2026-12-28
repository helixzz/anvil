# Changelog

All notable changes to Anvil are recorded here. Versioning follows
[Semantic Versioning](https://semver.org/):

- **MAJOR** bumps for breaking API or on-disk format changes.
- **MINOR** bumps for user-visible feature additions and schema changes.
- **PATCH** bumps for internal-only fixes and polish.

## 1.16.2 — 2026-12-28

### Fixed
- **Show zero-duration `skipped` phases in the RunTelemetryChart phase strip.**
  Skipped phases (e.g. `< 4 KiB` phases on 4Kn drives where `started_at ==
  finished_at`) are now rendered as slim amber tick markers ordered by
  `phase_order` with their skip reason on hover, without distorting time
  proportions, stacking duplicate boundary lines, or polluting crosshair phase
  lookup.

## 1.16.1 — 2026-12-28

### Fixed
- **RunTelemetryChart & KPI polish** (merged from `fix/ui-visual-polish`):
  - Added synchronized 4-grid Linked Stack + toggleable Composite Overlay mode
    with shared crosshair, HTML-escaped tooltip, phase strip, and slider zoom;
    also rendered the thermal-abort threshold line in Composite mode.
  - Replaced misleading trailing-second zeros on finished runs with
    phase-attributed peak/best KPI cards and active-phase fallback during live
    runs.
  - Restored semantic colors on the Dashboard Total Runs subtitle (`complete`
    green, `failed > 0` red, `aborted` neutral) instead of coloring the whole
    line green.
  - Fixed `TimeseriesChart` title/Y-axis collisions and clipping,
    `LatencyHistogramChart` undefined title, and `DeviceDetail` firmware marker
    spacing/`barMaxWidth`.
- **Cross-page UI/UX polish:** Compact Account Popover in sidebar footer
  (language, theme, copyable version, sign-out), RunDetail Export dropdown and
  aligned lifecycle timeline, non-wrapping sticky phase table, Dashboard mobile
  stacked cards, 8-column Inventory bay grid with brand dedup, collapsible
  AuditLog JSON, and `en` / `zh` i18n parity (657 keys).

## 1.16.0 — 2026-12-28

### Added
- **Foundry Lab VI frontend rebuild** (integrated from `d54fc7f`):
  - Design tokens (`frontend/src/styles/tokens.css`), `frontend/VI.md`, and
    redesigned anvil logo/favicon.
  - System-aware theme switcher (`auto` / `dark` / `light`) with pre-paint
    init script and theme-synced ECharts palettes (`src/lib/chartTheme.ts`).
  - Self-hosted `@fontsource` fonts (IBM Plex Sans/Mono + Noto Sans SC) and
    `lucide-react` icons.
  - Fixed `100dvh` AppShell with collapsible scrolling sidebar, accessible
    mobile drawer, split TokenGate sign-in view, native `<dialog>`
    `ConfirmDialog`, and `.table-scroll` wrappers on wide tables.
- **Explicit multi-agent collaboration & release-lead rules** in `AGENTS.md`,
  `CLAUDE.md`, and `CONTRIBUTING.md`.

### Changed
- Luminance-aware heatmap labels, HTML-escaped ECharts tooltips, WCAG AA
  contrast fixes on light primary buttons, and error/retry/offset/selection
  hardening on Runs and Dashboard. Full `en` / `zh` i18n parity (583 keys).
- All 1.15.0 diagnostics, `4Kn`/`512e`/`512n` sector-format badges/filters,
  phase-skip notices, temperature threshold line, and re-queue button verified
  preserved without regressions.

## 1.15.0 — 2026-12-28

### Added
- **4Kn, 512e, and 512n sector-format support end to end.**
  - Classified every device as `4Kn`, `512e`, or `512n` across `DeviceOut`,
    device history, run diagnostics, and UI badges/filters (`Devices` page
    adds Sector column + sector/availability filters + summary counts).
  - Runner reads `/sys/block/<dev>/queue/logical_block_size` before each phase
    and emits `phase_skipped` (instead of crashing mid-run with `EINVAL`) for
    block sizes incompatible with `O_DIRECT`. Skipped phases keep `NULL`
    metrics and never fabricate data. Only fails the run if zero phases are
    compatible.
  - `check_profile_compatibility()` and the New Run page now distinguish
    `4Kn` partial skip (`warning`), all-skipped (`error`), and `512e`
    sub-physical RMW overhead (`info`).
- **Queue durability & one-click re-queue.**
  - `JobQueue.submit()` is now idempotent via per-lane `queued_ids`
    deduplication.
  - `reconcile_on_startup()` sorts queued runs deterministically by
    `(queued_at ASC, id ASC)`, pins and passes `runner_id` explicitly, guards
    each item independently, and logs the real `previous_status` for
    interrupted `preflight`/`running` runs.
  - `Schedule` runs now persist a full `profile_snapshot` and real device path.
  - Added `POST /api/runs/{id}/requeue` (preserving destructive serial
    confirmation) and a **Re-queue run** button inside the Run Detail
    diagnostics card.
- **Repository governance & onboarding docs.** Added `AGENTS.md`,
  `CLAUDE.md`, and `CONTRIBUTING.md` covering architecture invariants, CI,
  SemVer rules, release tagging, and safe production deployment; updated
  `README.md`.

### Changed
- **UI/UX polish.** Runs list and Run Detail timestamps now include calendar
  dates (`MM-DD HH:mm:ss`) so overnight batches are unambiguous. Runs list
  shows skipped-phase badges; Device Detail shows sector format, capacity,
  localized status badges (fixing `aborted` styling), and failure summaries.

## 1.14.0 — 2026-12-28

### Fixed
- **Runner no longer swallows fio failure details.** `phase_failed` and
  `run_failed` now include a concise error summary, exit code, `fio_errno`,
  and a head+tail `stderr` excerpt so the first failing `io_u error` line is
  preserved instead of being truncated to `"phase failed"`.
- **Runner no longer logs false `thermal_abort_triggered` warnings on normal
  exit or phase failure.** The shutdown path previously called
  `thermal_abort.set()`, waking the thermal watcher and emitting spurious
  `thermal_abort_armed` events; it now cancels the watcher task cleanly.

### Added
- **In-product run diagnostics.** Added `run_phases` columns (`status`,
  `exit_code`, `error_message`, `stderr`; migration `20261228_0009`) and
  `anvil.diagnostics.diagnose_run()` to explain both new and historical failed
  runs directly in the UI and HTML/JSON exports — including 4Kn logical sector
  size mismatches (`block_size < logical_block_size` with `O_DIRECT`), thermal
  abort status with max temperature vs threshold, and SMART thermal counters.
- **Run detail UI:** Diagnostics card at the top of failed/aborted runs (with
  category, root-cause hint, thermal safety bar, expandable `stderr` and
  `fio_jobfile`), per-phase **Status** column with inline failure details, and
  a 75 °C thermal-abort threshold line on the temperature chart.
- **Runs list UI:** Shows the failing phase name and error summary inline on
  failed/aborted rows.
- **Pre-flight sector size compatibility warning:** New Run page warns when
  selected 4Kn drives are paired with profiles containing smaller/unaligned
  block sizes (e.g. `ezfio_comprehensive` 512 B / 1 KiB / 2 KiB phases). Batch
  creation returns a matching `warnings` list without blocking submission.

## 1.13.0 — 2026-10-30

### Changed
- **Profile Compare compares product models by default.** Pick a profile,
  then one or more models; each model is one series aggregated over every
  drive of that model with complete runs. Each drive is first reduced to the
  median of its own runs, then the model value is the median across drives,
  so a drive with more repeats does not dominate. "Individual drive" mode is
  still available and now uses the median of all of a drive's complete runs
  (previously only its latest run).
- Only models / drives that actually have complete runs of the selected
  profile are offered, with drive and run counts and firmware.

### Added
- Hover a cell or point to see the spread behind each median: the
  drive-to-drive range for models (exposes a weak unit), the run-to-run range
  for single drives.
- A **Samples** table lists, per series, the drives (serial × runs), total
  runs and firmware, flagging mixed firmware within a model.
- API: `GET /api/profile-compare/candidates?profile_name=`;
  `GET /api/profile-compare` accepts `model_slugs` or `device_ids` (exactly
  one) and returns `spread` per point.

## 1.12.1 — 2026-10-14

### Fixed
- Dashboard **Run activity (last 30 days)** bucketed runs by UTC date, so in
  UTC+8 anything queued before 08:00 landed on the previous day and the
  current local day could show up empty. `GET /api/dashboard/activity` now
  takes `tz` (IANA name, sent automatically by the web UI from the browser)
  and counts calendar days in that zone; unknown zones return 400.

## 1.12.0 — 2026-10-09

### Added
- **Batch runs with a repeat count.** New run → *Repeat count* queues every
  device × profile combination N times (1–100) in one go, e.g. 24 drives ×
  1 profile × 5 repeats = 120 runs. `POST /api/runs/batch` accepts `repeat`.
  Runs are queued round by round (every drive once, then the whole set
  again), so repeats of one drive are spread apart rather than back to back.
- Device and profile pickers have a filter box (model, serial, host, path);
  **All / None** act on the filtered subset, e.g. filter by host name, then
  select all its drives.
- The New run page shows the total run count and an estimated wall-clock
  time (serial per host, hosts in parallel), and lists skipped combinations
  instead of silently dropping them.
- Aborting a run that is still **queued** now cancels it (previously a
  no-op); the queue skips it when its turn comes.

### Changed
- Batch limits raised from 50 devices / 10 profiles to 500 devices / 50
  profiles, capped at 2000 runs per request.

## 1.11.0 — 2026-10-09

### Added
- **Multiple runner hosts.** Anvil can now drive benchmarks on additional
  test servers besides the co-located runner. See
  `docs/operator-guide/remote-runners.md`.
  - New `runners` table and admin API (`GET/POST/PATCH/DELETE /api/runners`)
    with live status (online / busy / host facts) and a Runners page.
  - Remote runners listen on TCP (`anvil-runner --listen HOST:PORT`) with
    TLS (certificate SHA-256 pinned by the API, trust-on-first-use if no
    fingerprint is supplied) and a per-runner token checked on every request.
  - `scripts/install-runner.sh` + `deploy/systemd/anvil-runner.service`
    install a native runner service (no Docker), offline-capable via
    `--wheelhouse`.
  - Devices, runs and tune receipts record their `runner_id`; every existing
    row is migrated to the `local` runner (migration `20261009_0008`).
  - `POST /api/devices/rescan?runner_id=` rescans one host or all enabled
    hosts. Missing-device marking is scoped to the scanned host; unreachable
    hosts are reported in `X-Anvil-Rescan-Errors` and keep their devices.
  - Environment checks / auto-tune accept `runner_id`; revert always goes to
    the host that applied the change.
  - `GET /api/status` lists runners with their online state;
    `runner_connected` is true only when every enabled runner answers.

### Changed
- Job queue is now one serial lane **per runner host**: runs on the same host
  still execute one at a time, different hosts run in parallel. Runs are
  pinned to their device's host when queued.
- `run.host_system` now describes the test host (hostname, kernel, CPU
  model, cores, memory, runner version) as reported by the runner, instead
  of the API container.

### Fixed
- If the API connection drops mid-phase, the runner now terminates fio
  immediately instead of leaving it running unobserved.
- A second benchmark sent to a runner that is already busy is rejected
  instead of running concurrently.
- Scheduled runs are committed before being enqueued, so a lane worker can
  never pick up a run row it cannot see yet.

## 1.10.4 — 2026-06-09

### Changed
- 3D Profile Compare: removed the vertical "side walls" that were
  rendered along the front and left edges of each device's surface.
  When multiple devices were overlaid, each one drew its own wall at
  the same X=first-data-column position, creating visual clutter
  (multiple translucent rectangles stacking at the X=1 edge). Now
  each device renders as a clean surface only, with no extra walls,
  matching what a contour/surface plot should look like.

## 1.10.3 — 2026-06-09

### Fixed
- 3D Profile Compare: dark "holes" appearing on surfaces at certain
  rotation angles. The dark cube floor was being painted in
  back-to-front order alongside the surface quads, so when its
  centroid happened to land between two surface tiles it would draw
  on top of an earlier surface tile and look like a void.
- Decoupled the floor from painter's-algorithm sorting: render
  floor + axis lines in fixed order first, then sorted surface
  quads on top, then tick labels last.
- Switched per-quad depth metric from centroid Z to min-Z (closest
  corner) so quads with steep slopes occlude correctly.
- Increased surface and side-wall opacity (0.78 → 0.92, 0.55 → 0.7)
  and raised the Lambert shading floor (0.55 → 0.7) so back-facing
  tiles no longer fade into near-black.

## 1.10.2 — 2026-06-09

### Fixed
- 3D Profile Compare surfaces no longer touch the cube's outer
  frame. Added an 8% inset on both X and Y so the data surface (and
  its side walls) sits cleanly inside the axis frame instead of
  visually fusing with it. Tick labels and per-data gridlines move
  with the inset so they still align with the actual data points.

## 1.10.1 — 2026-06-09

### Fixed
- **Profile Compare 3D view no longer requires WebGL.** The previous
  Plotly-based 3D chart hit the same WebGL shader compilation error
  as echarts-gl on some browser/GPU combos (`gl-shader: Error
  compiling shader: null`). Replaced with a pure-SVG 3D surface
  renderer (orthographic projection + painter's algorithm), so 3D
  works on every browser regardless of GPU/driver state.
- The 3D view now correctly renders the data as a **horizontally
  connected surface** (mesh of quadrilaterals between adjacent grid
  points) rather than vertical stems, matching user expectation for
  multi-dimensional sweep data.
- Drag to rotate, "Reset view" button to restore default angle,
  hover any quad to see the device, axis values, and metric.

### Changed
- Removed `plotly.js-dist-min` and `react-plotly.js` dependencies
  (saved 1.46 MB gzipped from the lazy-loaded 3D chunk).
- 3D component is now ~2 KB inlined into the main bundle (no extra
  network round-trip when switching to 3D mode).

## 1.10.0 — 2026-06-09

### Added
- **3D view mode** for Profile Compare. Users can toggle between
  Heatmap (per-device matrix) and 3D (cross-device overlay).
  - 3D mode renders all devices in a single 3D scene (X = primary
    dimension, Y = secondary dimension, Z = metric value), making
    cross-device comparison straightforward.
  - Each device gets a distinct color; bars are rendered as
    stems-with-markers so visually similar devices remain
    distinguishable even at overlapping data points.
  - Powered by Plotly.js, lazy-loaded only when the user picks 3D
    mode (kept out of the main bundle via `manualChunks`).
- **Selection persistence.** Profile Compare now remembers the last
  selected profile, devices, and view mode (heatmap / 3D) in
  localStorage, so users no longer need to re-pick after each page
  refresh.

### Changed
- Added 4 new i18n keys (`viewMode`, `viewHeatmap`, `view3D`,
  `loading3D`) in en + zh (341 keys per locale, zero drift).

## 1.9.1 — 2026-06-09

### Changed
- **Replaced 3D bar charts with 2D heatmap matrices.** The echarts-gl
  3D renderer crashed on some browsers/GPUs with a WebGL shader
  validation error. Multi-dimensional sweeps (e.g. Queue Depth ×
  Threads) now render as side-by-side 2D heatmaps — one matrix per
  device. X-axis = first dimension, Y-axis = second dimension,
  cell color = metric value, with the actual number rendered inside
  each cell. All devices share the same color scale for direct
  visual comparison.
- Removed `echarts-gl` dependency.

## 1.9.0 — 2026-06-09

### Changed
- **Profile Compare uses 3D bar charts** when two dimensions vary
  (e.g. Queue Depth × Threads). The X-axis and Y-axis represent the
  two categorical dimensions, and the Z-axis (bar height) represents
  the performance metric. Each device is a separate colored bar3D
  series. This replaces the previous 2D multi-line approach (solid /
  dashed / dotted) which was hard to read.
- When only one dimension varies, the page still uses clean 2D line
  charts with proper axis labels.
- Added `echarts-gl` dependency for WebGL-accelerated 3D rendering
  (interactive rotation, zoom, pan on the 3D charts).

## 1.8.0 — 2026-06-09

### Changed
- **Profile Compare charts now render all data dimensions.** Previously,
  when a profile swept two dimensions (e.g. `sr_deep_sweep` varies QD ×
  threads), the X-axis only showed unique values of one dimension and
  silently dropped the other. Each chart now picks the primary varying
  dimension as the X-axis and emits one line per device × secondary
  dimension value (line style differentiates secondary values, color
  differentiates devices).
- Charts now display X-axis and Y-axis titles describing the dimension
  and metric, plus an explanatory hint above each group when two
  dimensions are present.
- Group titles for dynamic SR groups (`sr_4k_read`, `sr_128k_write`,
  etc.) are now formatted as e.g. "4K Sequential Read" instead of the
  raw key.

## 1.7.2 — 2026-06-09

### Changed
- Full i18n coverage for the Profile Compare page (25 new keys in both
  English and Chinese; total 333 keys per locale, zero drift).

## 1.7.1 — 2026-06-09

### Fixed
- Profile Compare device picker now lists all historical devices, not
  just currently testable ones (Anvil's host swaps drives frequently).
- Fixed bearer token lookup — page now uses the canonical `getToken()`
  helper, matching the rest of the app.

## 1.7.0 — 2026-06-09

### Added
- **Profile performance comparison page** (`/profile-compare`). New
  endpoint `GET /api/profile-compare` returns multi-dimensional run
  data (block size × queue depth × threads × pattern) for any profile
  across any number of devices. Frontend renders ECharts line charts
  grouped by phase family (sequential read, random write, etc.) with
  dimension parsers for `ezfio`, `sr_deep_sweep`, `sr_four_corners`,
  SNIA, and generic naming conventions.

## 1.6.5 — 2026-06-09

### Fixed
- ADFS SSO: relaxed `wantMessagesSigned` to false. ADFS only signs the
  inner `<Assertion>`, not the outer `<Response>`.

## 1.6.4 — 2026-06-09

### Fixed
- ADFS SSO: `_make_request()` now constructs request context from
  `sp_acs_url` instead of hardcoded `localhost:8080`, fixing
  destination/audience mismatches behind a reverse proxy.

## 1.6.3 — 2026-06-09

### Fixed
- ADFS SSO: ACS endpoint now reads `SAMLResponse` from the POST body
  via `Form()` instead of `Query()`. Added `python-multipart`
  dependency.

## 1.6.2 — 2026-06-09

### Fixed
- ADFS SSO: disable TLS verify on IdP metadata fetch (enterprise CA
  chain not present in the container's trust store; LAN-only
  deployment).

## 1.6.1 — 2026-06-09

### Fixed
- ADFS SSO: replaced nonexistent
  `OneLogin_Saml2_Settings._load_idp_metadata_from_xml` with
  `OneLogin_Saml2_IdPMetadataParser.parse()`.

## 1.6.0 — 2026-06-08

### Added
- **HTTPS support** via `scripts/enable-tls.sh` and
  `frontend/nginx-tls.conf`. Certs go in `deploy/tls/` and are mounted
  into the web container.
- **ADFS integration guide** at `docs/operator-guide/adfs.md`
  describing Relying Party Trust setup, claim rules, and group→role
  mapping.

### Fixed
- `resolve_sso_role()` now returns `None` when no group mappings are
  configured, signalling callers to preserve the user's existing role.
  This prevents admin promotions from being reverted on every SSO
  re-login.

## 1.5.5 — 2026-06-08

### Fixed
- PCIe-degraded dashboard now excludes devices with
  `current_device_path IS NULL` (i.e. removed since last rescan).

## 1.5.4 — 2026-06-08

### Fixed
- `rescan` now clears `current_device_path` on devices that are
  no longer present, fixing stale device records after hot-swap.

## 1.5.3 — 2026-06-08

### Fixed
- Batch run submission committed the run records *after* enqueueing,
  causing transient "queued" rows that the worker couldn't load. Commit
  now happens before queue submission.

## 1.5.2 — 2026-06-08

### Changed
- New Run page: replaced the device pill list with the standard
  `MultiSelect` dropdown component used elsewhere.

## 1.5.1 — 2026-06-08

### Added
- Batch task submission on New Run page: multi-select devices and
  multi-select profiles, expanding to one run per (device × profile)
  pair.

## 1.5.0 — 2026-06-08

### Added
- Three new benchmark profiles (13 total):
  - `sr_four_corners` — 4K random read/write × seq read/write at QD=1
    and QD=32, suited for headline numbers.
  - `sr_deep_sweep` — full SNIA-style sweep across BS ∈ {4K, 16K, 64K,
    128K} × QD ∈ {1,2,4,8,16,32} × threads ∈ {1,2,4,8} for read and
    write.
  - `ezfio_comprehensive` — ezfio's classic 8-group sweep covering
    sequential and random across 7 block sizes plus the 4K stability
    long-run.

## 1.4.6 — 2026-04-27

### Added
- **Scheduled / periodic benchmarks.** New `schedules` table
  (migration `20260427_0007`) stores admin-configured recurring runs
  with device, profile, interval (hours), and enabled flag.
  - `GET/POST /api/schedules`, `GET/PUT/DELETE /api/schedules/{id}`
    (admin only).
  - `JobQueue._scheduler_loop` checks every 60s for due schedules
    and creates + queues the run automatically, then advances
    `next_run_at` by `interval_hours`. Queued runs respect
    single-run serialization; a schedule that fires while another
    run is in progress waits behind it.
  - Frontend page at `/admin/schedules` with create/edit/delete
    form, device picker, profile dropdown, interval selector
    (1h/6h/daily/weekly/monthly), and enabled toggle.

### Changed
- `JobQueue` gains `_scheduler` task and `start/stop` manages it
  alongside the worker.

### Migrations
- **`20260427_0007_schedules`** — new `schedules` table with FK
  to devices and users.

## 1.4.5 — 2026-04-27

### Added
- **Batch delete** for runs (`DELETE /api/runs/batch`, admin only).
  Accepts `{run_ids: […]}` (1–200 IDs) and returns deleted/requested
  counts.
- **Checkbox selection** on the Runs page: check rows individually,
  select-all header checkbox, and a "Delete N" button that appears
  when any rows are selected. Selection resets on pagination or filter
  changes.

## 1.4.4 — 2026-04-27

### Added
- **CSV export** for runs (`GET /api/runs/{id}/export.csv`). Returns
  a wide CSV with a metadata header row (run ID, profile, status,
  device model/serial) followed by one row per phase with all numeric
  metrics. Excel-compatible: UTF-8 BOM + CRLF line endings.
- **"Export CSV" button** on RunDetail page alongside HTML and JSON
  exports. i18n keys for en/zh.

## 1.4.3 — 2026-04-27

### Changed
- **Sidebar menu restructured into functional groups:** Monitor
  (Dashboard, System, Audit Log), Inventory (Devices, Models),
  Benchmark (Runs, New Run, Compare), and Access (Users, SSO) for
  admin. Items are no longer listed in a flat unsorted stack.
- **Dark/light theme toggle** added to the sidebar. Light theme uses
  a soft gray/white palette; dark theme (default) retains the
  existing deep-blue branding. Preference persists in localStorage.

## 1.4.2 — 2026-04-27

### Added
- 12 new unit tests for fio helper functions (`test_fio_helpers.py`):
  `_safe_float`, `_safe_int`, `_nested_float`, `_summarise`,
  `_snapshot_to_sample`, `_parse_last_json_object`. Covers numeric
  parsing, nested-value extraction, fio result summary generation,
  snapshot-to-sample mapping, and JSON extraction from fio log output.

## 1.4.1 — 2026-04-27

### Added
- **Backup and restore scripts** for PostgreSQL and configuration
  files (`scripts/backup.sh`, `scripts/restore.sh`):
  - `backup.sh [output-dir]` creates a timestamped tarball containing
    a `pg_dump --clean` of the database plus a copy of `.env`,
    `docker-compose.yml`, `mkdocs.yml`, and the `deploy/` directory.
    Safe to run online.
  - `restore.sh <tarball>` stops the stack, restores the database
    from the SQL dump, and restarts the service. Requires interactive
    confirmation before overwriting.

## 1.4.0 — 2026-04-27

### Changed
- **`GET /api/runs` now supports pagination and filtering.** New
  query parameters: `offset` (default 0), `limit` (default 50),
  `status`, `device_id`, `profile_name`. Response shape changed from
  a plain list to `{"items": [...], "total": N, "offset": N, "limit": N}`
  with ISO 8601 timestamps. When all filters are omitted and
  `offset=0`, the response is equivalent to the old list (plus
  metadata).
- **Runs page**: gained a status dropdown filter (queued / preflight /
  running / complete / failed / aborted), a profile-name text filter,
  and Previous / Next pagination controls. Row range indicator shows
  "1–25 of 50" format.
- **Dashboard**: `recentRuns` table updated to the new response shape.

### Fixed
- `api.listRuns`uin API client accepts optional filter/offset params;
  the dashboard and Runs page call it correctly.

## 1.3.1 — 2026-04-27

### Added
- **Audit log viewer** at `/admin/audit-log` (admin only).
  - `GET /api/admin/audit-log` returns cursor-paginated entries
    sorted newest-first, with optional filtering by `action` and
    `actor`. Includes the full list of distinct action names so the
    UI can offer a dropdown filter.
  - Frontend page: table view (timestamp / actor / action / target /
    details JSON), dropdown action filter, text actor filter, and
    Previous / Next pagination controls. Row count and "has more"
    indicator for long scroll-back.
- **Docs**: hosted docs site automatically rebuilt on push.

### Changed
- SSO login endpoint error message clarified.

## 1.3.0 — 2026-04-27

### Added
- **Production SAML SSO via python3-saml.** New `anvil.saml_sp` module
  wraps the OneLogin python3-saml library to handle the full SAML
  cryptographic protocol:
  - `build_sp_settings()` — constructs OneLogin settings from
    admin-configurable SSO fields (entity ID, ACS URL, IdP metadata
    URL), auto-generates a self-signed SP certificate / key pair on
    first boot in `ANVIL_DATA_DIR`.
  - `prepare_login()` — SP-initiated SSO flow: generates an
    AuthnRequest and returns the IdP redirect URL.
  - `process_acs()` — validates IdP-signed AuthnResponse (signature,
    issuer, NotOnOrAfter window, audience), extracts user attributes.
  - `generate_metadata_xml()` — produces the SP metadata XML for IdP
    administrator upload.
  - When no IdP metadata is configured yet, a placeholder config with
    `strict=False` is used so the SP metadata XML can still be
    generated and downloaded — the chicken-and-egg setup where the
    IdP admin needs SP metadata before configuring the IdP side.
- **`GET /api/auth/sso/status`** (public) — returns `{enabled,
  sp_entity_id, idp_entity_id}`. The frontend uses this on the login
  page to decide whether to show the SSO button as primary CTA.
- **`GET /api/auth/sso/login`** (public) — SP-initiated SSO: redirects
  the browser to the IdP's single-sign-on URL with a signed
  AuthnRequest. Gated behind the SSO config's `enabled` flag (returns
  403 when SSO is off). Respects forwarded headers for ACS URL
  construction behind reverse proxies.
- **`POST /api/auth/sso/acs`** (public) — Assertion Consumer Service.
  Receives the SAML AuthnResponse POST from the IdP, validates it
  cryptographically, extracts the username + group attributes,
  provisions or syncs the Anvil User row via `provision_sso_user()`,
  issues a JWT, and redirects the browser back to the frontend with
  `?token=<jwt>` in the URL. On validation failure, returns a
  human-readable HTML error page with a "Return to Anvil" link.
- **`GET /api/auth/sso/metadata`** (public) — serves the SP metadata
  XML with Content-Type `application/xml` for IdP admin download.
- **Login page SSO toggle**. When SSO is enabled (as reported by
  `/api/auth/sso/status`), the login page shows a prominent "Sign in
  with SSO" button, with an "or use a local account" link underneath
  that reveals the standard username/password + bearer token forms.
  When SSO is disabled, the page falls back to local login only.
  After SSO ACS completes, the frontend detects `?token=` in the URL,
  stores the JWT, strips the query param from the browser history, and
  proceeds as authenticated.
- **Docker**: `openssl` added to the backend image for SP certificate
  generation.

### Migrations
- None. All changes are application-layer; the existing
  `app_settings.sso` JSONB row and `users` table are reused. On first
  boot, SP cert/key are written to `ANVIL_DATA_DIR/saml_sp.{crt,key}`.

### Tests
- 5 new tests for the SSO endpoints (`test_sso_endpoints.py`):
  status reports enabled=false by default, status reflects admin
  config changes, login returns 403 when disabled, metadata returns
  valid XML with correct entity ID, metadata includes the constructed
  ACS URL. 109 total tests.

## 1.2.3 — 2026-04-23

### Fixed
- **Auto-tune apply silently rolled back all changes when even one
  tunable hit a kernel EINVAL.** On the production server with 128
  CPUs and 7 NVMe namespaces, clicking "Apply" would:
  1. Successfully write `performance` to all 128 cpu_governor paths
  2. Successfully set pcie_aspm_policy to `performance`
  3. Successfully set `scheduler=none` on all 7 NVMe namespaces
  4. **Fail** writing `nr_requests=2048` on the first NVMe drive
     because the driver caps that drive at 1023 (`OSError: [Errno 22]
     Invalid argument`)
  5. The old all-or-nothing transaction triggered a full rollback:
     every previously-successful write was undone in reverse order,
     the host kernel ended up exactly where it started, the receipt
     claimed `reverted: true` with `ok_count: 136`, and the UI showed
     no error popup.

  Fix: transaction boundaries are now **per tunable key**, not per
  batch. If `nvme_nr_requests` fails, only that key's partial writes
  are rolled back — `cpu_governor`, `pcie_aspm_policy`, and
  `nvme_scheduler` stay applied. The receipt's `reverted` flag is
  now True only when *every* key failed (all-or-nothing). Mixed
  outcomes leave `reverted: false` and the per-result `ok` field
  tells the operator exactly which tunables stuck and which didn't.
  4 new tests cover per-key isolation, the all-failed→reverted case,
  the all-succeeded case, and intra-key partial failure rollback.

- **Apply / revert errors are now visible in the UI.** The
  `applyMut` and `revertMut` mutations previously had no `onError`
  handler; a network failure, 500 error, or SSO-revoked-admin 403
  would silently disappear and the user would be left wondering why
  the button "did nothing." The System page now shows a red error
  banner with the server's error message on any mutation failure.
- **Apply/revert receipts now show counts** alongside the result
  table: `N ok`, `M failed`, plus a specific callout when a full
  rollback happened so it's impossible to mistake a no-op apply for
  a successful one.

### Notes
- The old `_revert_partial()` helper has been replaced by
  `_revert_results(results)` which operates on a per-key result
  list instead of the whole receipt. Public API (`apply`,
  `revert`, the `/api/environment/tune/*` endpoints) is unchanged.

## 1.2.2 — 2026-04-23

### Fixed
- **One-click environment auto-tune was silently no-op on every
  live deployment since v0.14.0.** The security hardening that
  introduced `_path_is_tunable()` as an allowlist used
  `fnmatch(path, glob)` against bare globs like
  `/sys/devices/system/cpu/cpu*/cpufreq/scaling_governor`. But the
  runner writes every sysfs path through `_host_path()`, which
  prepends `/proc/1/root/` to reach the host namespace via
  `pid=host`, so real write paths look like
  `/proc/1/root/sys/devices/...`. The allowlist rejected every
  prefixed path with `PermissionError`, the transactional apply
  reverted immediately, the receipt came back with `reverted: true`
  and all `ok: false` — and the host CPU governor / NVMe scheduler
  / PCIe ASPM stayed exactly where they were.
  Fix: strip the `/proc/1/root` prefix (only when present as a full
  path segment, never as a substring-prefix of a longer directory
  name) before the fnmatch check, then re-validate that the
  resulting path still does not contain `..`. The fix preserves the
  security guarantee (can't smuggle writes to `/etc/passwd` or
  `/proc/sysrq-trigger`) while allowing the legitimate host-prefixed
  paths the runner actually uses.
- 5 new regression tests cover: prefixed cpu / nvme / pcie writes
  all pass; prefixed traversal (`/proc/1/root/../../../etc/shadow`)
  refuses; and a bogus prefix like `/proc/1/rootsys/...` correctly
  falls through to the bare-path branch (not treated as prefixed).
  105 total tests, 5 new.

### Notes
- **This affects every production Anvil deployment running 0.14.0
  through 1.2.1.** Operators who "applied auto-tune" on those
  releases should verify their host tunables are actually at the
  expected values — they almost certainly are not. After upgrading
  to 1.2.2, click "Apply" again and the receipt will show real
  `before → after` transitions.

## 1.2.1 — 2026-04-23

### Fixed
- **Cross-model comparison page was always blank.** The backend
  routes `GET /api/models/compare` and
  `GET /api/models/compare/common-phases` were declared AFTER
  `GET /api/models/{slug}` in `backend/anvil/api/models.py`, so
  FastAPI matched `/compare` against the slug route and returned
  `404 "Model not found"` instead of running the comparison query.
  The frontend's compareQ silently received the 404, the chart
  gate (`compareQ.data && chartOption`) stayed falsy, and the page
  rendered nothing after model + metric selection. Relocated both
  `/compare*` routes to be declared BEFORE `/{slug}` with an inline
  NOTE docstring warning future refactors not to move them back.
  Regression covered by 4 new tests (99 total): common-phases
  intersection, compare samples, and two explicit guards asserting
  that the static routes return `422` (missing required query
  param) rather than `404` when called without arguments.
- **Compare page now surfaces fetch errors.** When the compareQ
  fails, the page shows a red error card with the response message
  instead of rendering nothing. Makes bugs like the above
  immediately diagnosable in the UI.

### i18n
- **Full sweep of missing translation keys across the site.** 60
  previously undefined keys that UI code was requesting (and
  falling back to the raw key string) are now provided in both
  English and Chinese:
  - `dashboard.*` (17 keys) — overview KPI cards, leaderboards,
    alarms section, PCIe-degraded card, recent runs, activity
    chart axis labels.
  - `pcie.*` (12 keys) — PcieLinkCard headers, capability vs.
    runtime state column labels, degraded/optimal badges, speed
    and width warnings, BDF address label.
  - `compare.*` (14 keys) — Cross-model page title, subtitle, all
    picker labels (models / phase / metric), summary table
    headers, and the mean/best/sample legend labels.
  - `admin.*` (17 keys) — Users page title, subtitle, form fields,
    table headers, yes/no, delete-confirm dialog with
    `{{username}}` interpolation.
  - Total defined keys in both locales: **307**. `en` and `zh` are
    now perfectly in sync (zero drift, verified by an audit script).

## 1.2.0 — 2026-04-23

### Added
- **Physical slot / tray mapping per device.** Every device now has
  an operator-editable `physical_location` field holding
  `{chassis, bay, tray, port, notes}`. A new
  `PhysicalLocationCard` on the Device Detail page lets operators
  annotate where each drive lives in the rack and surfaces the
  auto-detected PCIe BDF address (stable across reboots) so a drive
  can be physically identified without opening the chassis.
- New endpoint `PATCH /api/devices/{id}/location` (operator+admin)
  accepts the five fields; empty strings are treated as "unset" and
  an empty payload clears the location. Persisted via new column
  `devices.physical_location` (nullable JSONB, migration
  `20260423_0006_physical_location`).
- `DeviceOut` schema + API client gain `physical_location`.
- 5 new tests covering set / clear / 404 / empty-string handling /
  round-trip read (96 total).

### Migrations
- **`20260423_0006_physical_location`** — adds nullable JSONB
  column `devices.physical_location`.

## 1.1.0 — 2026-04-23

### Added
- **Hosted documentation site** at
  <https://helixzz.github.io/anvil/>. Built with MkDocs Material,
  deployed from `main` on any `docs/**` or `mkdocs.yml` change via a
  new `docs` GitHub Actions workflow that publishes to GitHub Pages.
  Contents:
  - Getting Started: installation, first run
  - User Guide: profiles, running, reading reports, compare,
    public share links
  - Operator Guide: RBAC, SSO, env-tune, crash recovery, security
  - Reference: HTTP API summary, CHANGELOG, design doc
- README gains a badge and direct link to the docs site.

## 1.0.1 — 2026-04-23

### Added
- **"Share view" button on the Compare page.** Copies the current URL
  (with `models=`, `phase=`, `metric=` query-string state) to the
  clipboard so anyone with access to the lab can reproduce the same
  comparison view. Falls back to a prompt when the Clipboard API is
  blocked (non-HTTPS LAN deployments, older browsers).

## 1.0.0 — 2026-04-23

First stable release. Anvil 1.0.0 is the culmination of 17 cycles of
feature and hardening work. The public HTTP API, the runner RPC, the
on-disk schema (including all Alembic migrations through
`20260423_0005_tune_receipts`), the profile contract, and the report
export formats are now considered stable; backwards-incompatible
changes to any of these will force a MAJOR bump.

### What's in the box
- **Benchmark profiles**: `sweep_quick`, `sweep_full`,
  `snia_quick_pts`, `endurance_soak`, plus the standard precondition
  / measurement / cleanup phase model. Every profile runs
  `fio --output-format=json+` in the privileged runner container.
- **SNIA SSS-PTS v2.0.2 steady-state**: automatic IOPS / latency /
  bandwidth steady-state evaluation on eligible profiles with slope
  + range gates and a SniaAnalysisCard on Run Detail.
- **Thermal auto-abort**: runs that exceed 75 °C for 6 consecutive
  SMART samples are cancelled with a `thermal_abort` reason.
- **PCIe link reporting**: every run captures device capability vs.
  runtime link state from `lspci -vvv`; degraded-link warning on
  Run, Device, and Dashboard.
- **Cross-model comparison** (`/compare`): multi-select runs,
  common-phase intersection, bar + scatter overlay, URL-state sync.
- **Saved comparisons + public share links** (`/r/runs/{slug}`,
  `/r/compare/{slug}`): serial-redacted, zero-JS, strict-CSP public
  HTML views; revocable.
- **Run report exports**: self-contained HTML (SVG charts, print to
  PDF) and lossless JSON bundle per run; via authenticated API and
  revocable public share links.
- **Overview dashboard**: 6 KPI cards, PCIe-degraded alert,
  alarms, 30-day activity, 4 leaderboards, recent runs.
- **RBAC**: viewer / operator / admin with bcrypt passwords and
  12 h HS256 JWTs. Bootstrap `admin` user auto-created on first
  boot; `/admin/users` CRUD for admins.
- **Admin-configurable SSO** with group→role mapping and
  optimistic-locking on concurrent config edits. Note: the
  production SAML ACS is out of scope for 1.0.0; the
  `/api/auth/sso/assertion` endpoint is an admin-only smoke test
  that never accepts unauthenticated callers.
- **One-click environment auto-tune**: 5 host tunables
  (cpu governor, PCIe ASPM, NVMe scheduler / nr_requests /
  read-ahead) with server-side persisted receipts; revert by
  opaque `receipt_id`, path-allowlist enforced inside the runner.
- **Crash-safe orchestrator**: explicit terminal-event contract with
  the runner (EOF / timeout → failed, never silently complete), DB
  outage fault-isolation in the worker loop, and startup
  reconciliation for stranded `queued` / `preflight` / `running`
  rows.
- **i18n**: English + Chinese across every UI string.
- **CI**: ruff + 86 pytest tests on Python 3.11 + 3.12, full
  frontend build, Compose integration smoke test, version-sync gate.

### Security posture at 1.0.0
- Every interpolated value in report HTML is `html.escape()`'d.
- Public share responses carry a strict Content-Security-Policy plus
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex`.
- Share slugs are 128-bit `secrets.token_urlsafe(16)` tokens; the
  active slug is disclosed only to operator+admin roles.
- Env-tune revert never accepts client-supplied paths; the runner
  refuses any write outside a sysfs-glob allowlist.
- CORS defaults to an empty origin list (middleware not installed);
  wildcard + credentials is downgraded with a warning.

### Backwards-compatibility notes for operators
- Alembic heads: `20260423_0005`. Upgrade from any 0.x with
  `alembic upgrade head`.
- The legacy bearer token (`ANVIL_BEARER_TOKEN`) remains a valid
  admin credential for automation.
- The frontend vendor bundle is now code-split; deployments behind a
  cache must invalidate the `dist/assets/` prefix on upgrade.

## 0.17.0 — 2026-04-23

### Security
- **CORS default tightened.** `cors_origins` previously defaulted to
  `["*"]` with `allow_credentials=True`, a combination browsers
  silently refuse to honor for credentialed XHR; the default is now
  an empty list so the CORS middleware is not installed at all
  unless an operator explicitly lists the origins they need. If an
  operator still sets `["*"]`, `allow_credentials` is forced to
  `False` and a warning log is emitted. Allowed methods/headers were
  also narrowed from `["*"]` to `["GET","POST","PUT","PATCH",
  "DELETE","OPTIONS"]` and `["Authorization","Content-Type"]`.
- **Share-slug disclosure to viewers is fixed.**
  `GET /api/runs/{id}/share` previously returned the active slug to
  any authenticated user, so a viewer could enumerate and
  redistribute every active public URL. The endpoint now returns
  `{"is_shared": bool}` to viewers and the full
  `{"share_slug", "is_shared"}` only to operator+admin. Saved
  comparisons list/get apply the same filter: `share_slug` in the
  response body is masked to `null` for viewers; the new
  `is_shared` boolean is always present.
- **SSO config writes are now optimistically versioned.**
  `PUT /api/auth/sso/config` accepts an `expected_version` field;
  `GET` returns `version` (ISO timestamp of the current row). If an
  admin PUTs with a stale `expected_version`, the endpoint returns
  409 Conflict instead of silently clobbering a concurrent edit. A
  sentinel-based contract in `save_sso_config()` distinguishes
  "omitted → force save (tooling only)" from "None → expects no row
  yet" from "string → expects this exact version". The Sso admin
  page automatically forwards the loaded `version` as
  `expected_version` on save.

### Tests
- 3 new tests (89 total) covering: viewer cannot see share_slug in
  `/api/runs/{id}/share`; SSO config 409 on stale version; SSO
  config first-write without version is accepted.

## 0.16.0 — 2026-04-23

### Added
- **End-to-end API integration tests.** New test infrastructure spins
  up the real FastAPI app against an in-memory aiosqlite engine per
  test (via a StaticPool) and drives it through httpx + ASGITransport
  so every test exercises real routing, auth, and ORM paths without
  needing a live Postgres:
  - **RBAC enforcement (`test_rbac_e2e.py`, 9 tests)**: viewer cannot
    POST `/api/runs` (403), operator cannot `GET /api/admin/users`
    (403), admin can, viewer can list runs, missing token → 401,
    invalid token → 403, wrong password → 401, unknown user → 401,
    disabled user → 401.
  - **SSO / share / env-tune contract (`test_api_integration.py`,
    8 tests)**: SSO assertion endpoint rejects unauth callers with
    401 and viewer tokens with 403; responds 403 with a clear
    `SSO is not enabled` message when SSO is off; share create →
    public GET → revoke → public GET returns 404; public share
    redacts the device serial (full serial not in HTML body, last 4
    chars still visible); nonexistent slugs return 404; env-tune
    revert with unknown `receipt_id` returns 404; missing body is
    a 422.
  - **Startup reconciliation (`test_reconcile.py`, 4 tests)**: stale
    `preflight`/`running` rows are marked `failed` with the "API
    restarted" reason; `queued` rows are re-enqueued; `complete`
    rows are untouched; the function is idempotent across repeated
    calls.

### Changed
- SQLAlchemy `JSONB` column type now uses a `with_variant(JSON(),
  "sqlite")` wrapper so tests can run against aiosqlite while
  production deployments keep native Postgres JSONB semantics
  (indexing, operators, etc.).
- `AuditLog.id` likewise uses `BigInteger().with_variant(Integer(),
  "sqlite")` so autoincrement works under SQLite (which only
  autoincrements INTEGER PKs, not BIGINT).

### Notes
- Tests now cover every Oracle audit finding from the 1.0.0
  pre-release security pass: RBAC (finding 8), SSO endpoint gate
  (finding 1), share revoke behavior (finding 7 baseline), env-tune
  receipt handling (finding 3), and startup reconciliation (finding
  5). Runner terminal-event coverage was added in 0.15.0.
- Total backend test count: **83** (was 62).

## 0.15.0 — 2026-04-23

### Fixed
- **Runner disconnect no longer records a crashed run as `complete`.**
  `RunnerClient.run_benchmark()` previously returned silently on EOF
  or read-timeout, so a truncated stream let `_execute_run()` fall
  straight into the smart-after / `RunStatus.COMPLETE` path — silent
  result corruption. The stream now tracks whether it observed a
  terminal event (`run_complete`, `run_failed`, or `run_aborted`) and
  raises a new `RunnerStreamTruncated` exception if it did not. The
  orchestrator's worker catches that exception and marks the run
  `failed` with an explicit reason. A 3600 s read timeout also raises
  instead of silently breaking out of the loop. Five new tests cover
  the terminal-event contract (each of the three terminal kinds
  accepted; missing-terminal and immediate-EOF both raise).
- **Worker loop survives Postgres outages mid-run.** The except
  branches in `JobQueue._run_forever()` previously called
  `_mark_failed()` / `_mark_aborted()` directly, so a database error
  during failure-marking propagated out of the worker task and the
  entire queue stopped scheduling. Wrapped both calls in
  `_safe_mark_failed()` / `_safe_mark_aborted()` that log the
  persistence error but never raise, so a transient DB outage leaves
  the worker loop intact to resume work when the DB returns. The
  queue-get loop also catches and retries non-cancel exceptions with
  a 1 s backoff.
- **Defense-in-depth: `_execute_run()` refuses to mark a run
  `complete` without having observed a `run_complete` event.** Even
  if a future refactor breaks the stream-truncation guard, the
  orchestrator now independently tracks `saw_complete` across the
  event loop and raises if the generator exits cleanly without the
  expected terminal event.

### Added
- **Startup reconciliation of in-flight runs.** New
  `reconcile_on_startup()` runs in the FastAPI lifespan before the
  queue worker takes its first job:
  - `queued` rows are re-enqueued so an API restart between the
    `INSERT` and the in-memory `asyncio.Queue.put()` no longer
    strands a run forever.
  - `preflight` / `running` rows are marked `failed` with the message
    "API restarted while this run was in progress; partial state is
    unrecoverable. Re-queue the run to try again." because the fio
    process inside the runner container is gone and mid-phase state
    cannot be recovered safely.
  - Idempotent; safe to call more than once; failures during
    reconciliation are logged but do not block startup.

## 0.14.0 — 2026-04-23

### Security
- **SSO assertion endpoint is now admin-gated.** Previously
  `POST /api/auth/sso/assertion` trusted caller-supplied `username` and
  `groups` behind only the SSO-enabled flag, which meant once SSO was
  turned on any caller on the LAN could mint a JWT for any username and
  escalate to admin via group mapping. The endpoint is now explicitly
  an admin-only provisioning smoke test; it is not a login path. A
  real ACS that validates signature, issuer, NotOnOrAfter, audience,
  and replay must still be built before SSO can be a production login
  flow. Docstrings on the handler and on `SsoAssertionRequest`
  document the trust boundary so the `require_admin` gate does not get
  removed by a future refactor.
- **env-tune revert no longer trusts client-supplied paths.** Apply
  now persists the receipt server-side in the new `tune_receipts`
  table and returns a `receipt_id`; revert takes only `{receipt_id}`
  and loads the stored `results` list from the database, so a
  malicious admin request cannot redirect the privileged sysfs write
  to arbitrary paths. The runner additionally enforces an explicit
  sysfs-glob allowlist inside `_write_sysfs()` — any write that falls
  outside the known tunable globs is rejected with `PermissionError`
  (defense-in-depth; previously the allowlist was only checked in
  `apply()`). Attempts to use `..` traversal or to point at
  `/etc/passwd` / `/proc/sysrq-trigger` are refused.
- **Stored XSS in HTML reports is fixed.** Every interpolated string
  in `anvil.reports.render_run_html()` (profile name, device model,
  firmware, vendor, PCIe metadata, phase name/pattern, SVG legends and
  axes, comparison name/description) now flows through
  `html.escape(..., quote=True)` via the new `_e()` helper. A hostile
  device model or comparison name cannot execute script on the public
  `/r/runs/{slug}` or `/r/compare/{slug}` pages any more. Four
  regression tests cover the escape paths for profile, device, phase,
  and the redacted code path.
- **Strict Content-Security-Policy on every report response.**
  Public share endpoints and the authenticated HTML export now set
  `Content-Security-Policy: default-src 'none'; style-src
  'unsafe-inline'; img-src data:; font-src data:; frame-ancestors
  'none'; base-uri 'none'; form-action 'none'`, plus
  `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`
  on public responses. Because the exports are self-contained (no
  external scripts, images, fonts, or forms) a strict CSP costs
  nothing and hard-stops any future XSS vector if an escape is missed.

### Changed
- `_bootstrap_admin()` is now idempotent against a pre-existing `admin`
  user. If a disabled or non-admin user named `admin` already exists,
  startup promotes that row (active=true, role=admin, password reset
  to the bearer-token bootstrap value) instead of blindly inserting
  and hitting the unique-constraint on `users.username`.
- Frontend vite build now splits vendor bundles
  (echarts / react / query / i18n / router) so the entrypoint chunk is
  under 110 KB gzipped instead of 465 KB. ECharts remains its own
  ~350 KB gzipped lazy-loadable chunk. Chunk-size warning threshold
  raised to 1200 KB so a regression still fires.

### API
- `POST /api/environment/tune/apply` response now includes
  `receipt_id` (a ULID). Old callers that read `.results` still work.
- `POST /api/environment/tune/revert` now accepts `{receipt_id}`
  instead of `{results}`. A second revert of the same receipt
  returns 409 Conflict. A missing receipt returns 404.

### Migrations
- **`20260423_0005_tune_receipts`** — new `tune_receipts` table
  (`id`, `results` JSONB, `reverted`, `created_at`, `created_by` FK
  to users with ON DELETE SET NULL).

## 0.13.0 — 2026-04-23

### Added
- **Public share links for runs**. Operators and admins can generate a
  revocable, redacted-serial public URL for any run via the Share
  button on the Run Detail page:
  - `POST /api/runs/{id}/share` generates (or rotates) a 128-bit
    url-safe slug.
  - `DELETE /api/runs/{id}/share` revokes the slug — the URL stops
    working immediately.
  - `GET /api/runs/{id}/share` reports the current slug (viewer-readable).
  - `GET /r/runs/{slug}` serves an unauthenticated HTML report
    identical to the private HTML export but with the device serial
    masked (last 4 chars visible). Responses carry `X-Robots-Tag:
    noindex` to keep shared runs out of search engines.
- **Saved comparisons** with shareable links. New `saved_comparisons`
  table lets operators name a selection of runs and revisit / share it:
  - `GET  /api/comparisons` — list all saved comparisons.
  - `POST /api/comparisons` — create (operator+admin).
  - `GET  /api/comparisons/{id}` — fetch one.
  - `PUT  /api/comparisons/{id}` — update (operator+admin).
  - `DELETE /api/comparisons/{id}` — delete (operator+admin).
  - `POST /api/comparisons/{id}/share` / `DELETE .../share` —
    generate or revoke the public slug.
  - `GET /r/compare/{slug}` — public, serial-redacted multi-run
    report that stitches together one redacted run section per run ID.
- **Slug helpers** in the new `anvil.shares` module: 128-bit
  `secrets.token_urlsafe(16)` slugs with a unique index per column to
  guarantee no collisions at scale.
- **Nginx routing** for the new public path: `/r/` is proxied to the
  API service with standard forwarded headers and a 60s read timeout
  (no long-poll semantics needed; reports are one-shot).

### Changed
- `render_run_html()` now takes a `redact: bool = False` parameter.
  When true, device serials are masked via `_redact_serial()` (all but
  last 4 characters replaced with bullets); the public share endpoint
  always renders with `redact=True`.

### Migrations
- **`20260423_0004_share_slugs`** — adds `runs.share_slug`
  (nullable, unique index) and creates the `saved_comparisons` table
  with its own `share_slug` unique index and a nullable
  `created_by` FK to `users.id` with `ON DELETE SET NULL`.

### Notes
- Share slugs are opaque random tokens, not sequential IDs; an attacker
  cannot enumerate shared runs. Revocation is immediate (the slug is
  nulled; the URL 404s on the next request).
- A shared run's chart axes, phase table, and time-series data are
  included verbatim — only the device serial is redacted. If you
  consider model name or firmware sensitive, do not share publicly.

## 0.12.1 — 2026-04-23

### Fixed
- **Admin bootstrap crash on multi-admin deployments**. The startup
  `_bootstrap_admin()` used `scalar_one_or_none()` to check whether any
  admin user already exists, which raised `MultipleResultsFound` and
  crash-looped the API container on live deployments that already had
  more than one active admin (e.g. the bootstrap `admin` row plus one
  SSO-provisioned admin). Switched to a `SELECT COUNT(*) > 0` check so
  the presence of any admins short-circuits the bootstrap regardless
  of how many exist.

## 0.12.0 — 2026-04-23

### Added
- **Run report exports**. Every completed run can now be exported as a
  self-contained, zero-JavaScript HTML document or a lossless JSON
  bundle:
  - `GET /api/runs/{id}/export.html` returns a printable HTML report
    with embedded CSS, server-side SVG line charts (IOPS / bandwidth /
    latency / temperature over time), the full phase table, SMART
    before/after diffs, the PCIe link card (capability vs. runtime
    state with degraded-link warning), host environment snapshot, and
    SNIA steady-state analysis where applicable. Suitable for
    archival, email attachment, or print-to-PDF.
  - `GET /api/runs/{id}/export.json` returns a complete JSON archive
    containing the run record, all phases, per-phase fio samples, the
    captured SMART before/after snapshots, the PCIe snapshot at run
    time, the device metadata, and the SNIA analysis output (when
    eligible) — a machine-readable sibling of the HTML report.
- **"Export HTML" and "Export JSON" buttons** on the Run Detail page
  topbar (with zh/en i18n) that open the report directly in a new
  tab, passing the session token via `?token=…` query parameter so
  anchor-based GET downloads work without custom fetch plumbing.

### Changed
- `resolve_principal()` now accepts the session token via an optional
  `?token=…` query parameter in addition to the `Authorization:
  Bearer …` header. Header auth remains preferred for API callers;
  the query form exists specifically to enable browser-initiated GET
  downloads (anchor tags, `window.open`, file-save prompts) that
  cannot set custom headers.

### Notes
- The HTML export renders SVG charts server-side with hand-rolled path
  math (no JS runtime dependency, no external chart libs), so the
  exported file displays identically across browsers and survives
  print-to-PDF conversion.
- The JSON bundle includes every raw fio sample point, which can be
  large (hundreds of KB) for long-running endurance soaks; the HTML
  export downsamples the time series to ~400 points per metric for
  readability while keeping peaks visible.

## 0.11.0 — 2026-04-22

### Added
- **Admin-configurable SSO integration points**. New module
  `anvil.sso` defines an IdP-agnostic policy layer: an `SsoConfig`
  dataclass (enabled flag, IdP metadata URL, entity IDs, attribute
  name overrides, default role, and a group→role mapping list) plus
  `resolve_sso_role()` which takes the groups asserted by the IdP and
  returns the highest matching Anvil role (admin > operator > viewer)
  or the config's default role when nothing matches.
- **`app_settings` table** via Alembic migration `20260422_0003`, for
  JSONB config entries keyed by string. SSO config lives under key
  `sso`; future app-level config can share the table.
- **`provision_sso_user()`** upserts a User row for an SSO-authenticated
  username, syncs the role from the current mapping on every login
  (so role revocations propagate without manual cleanup), and never
  sets a password hash — SSO-only users can't sign in via the
  username+password form.
- **New admin API endpoints**:
  - `GET /api/auth/sso/config` — fetch current settings.
  - `PUT /api/auth/sso/config` — save settings (validates every role
    name against the UserRole enum).
  - `POST /api/auth/sso/assertion` — consume a pre-validated assertion
    (username + display_name + groups), provision the user, issue a
    JWT. Guarded by the `enabled` flag: 403 if SSO is off. Crypto
    validation is explicitly out of scope for this endpoint — it's
    the hook point for a real SAML library integration, not a
    self-contained IdP.
- **`/admin/sso` page** (admin nav entry): form for every config field,
  a group→role mapping editor (add/remove/reorder/edit rows), save
  button with server-side validation surfacing, plus a "test
  assertion" smoke-test panel so admins can verify their mapping
  resolves to the expected role before connecting a real IdP.

### Why this shape
SAML parsing libraries (`python3-saml`, `pysaml2`) change APIs across
versions and cover overlapping but distinct feature sets (AD FS vs
Azure AD vs Okta vs Keycloak). The user asked to "reserve the SSO
capability with interactive admin config", so this release ships the
parts Anvil controls (storage, policy, admin UI) with a clean
integration point for the IdP-specific crypto library. When a concrete
library is chosen, only the `/auth/sso/assertion` handler is edited —
`provision_sso_user()` and the mapping logic stay unchanged.

## 0.10.0 — 2026-04-22

### Added
- **One-click environment auto-tune (admin-only)**. New runner module
  `anvil_runner/env_tune.py` writes an explicit allow-list of host
  sysfs paths via `/proc/1/root/sys/...`:
  - `cpu_governor` → `performance` (all cores)
  - `pcie_aspm_policy` → `performance`
  - `nvme_scheduler` → `none` (all NVMe namespaces)
  - `nvme_nr_requests` → `2048`
  - `nvme_read_ahead_kb` → `128`
  Every tunable has a human-readable description baked into the module
  so the UI can render the preview table without any frontend-side
  lookup table.
- **Transactional apply**. The `apply()` function records a per-path
  before/after receipt. If any write raises `OSError`, every previously-
  successful write in the batch is reverted automatically in reverse
  order. The receipt is returned to the caller so they can pass it back
  to `revert()` later for a deterministic undo.
- **New backend endpoints** under `/api/environment/tune/`:
  - `GET /preview` — dry-run: which paths would change to which values.
  - `POST /apply` — admin-only, returns the receipt + audits to
    `audit_log`.
  - `POST /revert` — admin-only, replays `before` values from a prior
    receipt.
- **New runner RPC methods**: `tune_preview`, `tune_apply`,
  `tune_revert` over the existing UDS JSON-RPC channel.
- **System page Auto-tune card** (admin-only). Shows a preview table
  of every tunable path with current vs desired and a "will change" /
  "already ok" badge. Apply and Revert buttons. After apply, the
  receipt renders with before / after / ok for every path, including
  any revert_error from a partial rollback.

### Changed
- `/system` now refetches its environment report automatically after
  a successful apply / revert so you can see the checks flip from
  warn → pass without reloading.

## 0.9.0 — 2026-04-22

### Added
- **RBAC with three roles** (Viewer / Operator / Administrator).
  - `users` table added via Alembic migration `20260422_0002`. Rows
    carry username, bcrypt password hash, role, active flag,
    last-login timestamp, and metadata JSONB.
  - New module `anvil.auth` with bcrypt password hashing, short-lived
    (12 h) HS256 JWT issuance, and `require_viewer` /
    `require_operator` / `require_admin` dependency factories.
  - Legacy `ANVIL_BEARER_TOKEN` continues to work as a synthetic
    "operator-token" principal with admin role so every existing CI
    integration test and curl script keeps functioning unchanged.
- **New API endpoints**:
  - `POST /api/auth/login` (username + password → JWT).
  - `GET /api/auth/me` (introspection).
  - `GET /api/admin/users`, `POST /api/admin/users`,
    `PATCH /api/admin/users/{id}`, `DELETE /api/admin/users/{id}` for
    administrator-only user CRUD.
- **Endpoint role enforcement**:
  - `POST /api/runs`, `POST /api/runs/{id}/abort`, and
    `POST /api/devices/rescan` now require the Operator role.
  - All admin user-management endpoints require Administrator.
  - Everything else is Viewer (any authenticated caller).
- **Bootstrap admin**. On first startup with no admin user present, a
  `admin` user is auto-created with a password equal to the first 16
  characters of `ANVIL_BEARER_TOKEN`. A warning is logged; operators
  should rotate the password immediately from the new Users page.
- **Login form on the auth gate**. Two tabs — username+password and
  legacy bearer-token — so both humans and automation can authenticate.
  The sidebar now shows the signed-in username plus a role-coloured
  badge (admin red, operator yellow, viewer default).
- **Users admin page (`/admin/users`)** visible in the sidebar only
  to admins (and the legacy token principal). Supports creating,
  role-changing, deactivating, and deleting users; audit log records
  every operation.

### Notes
- Existing SSO / SAML integration is prepared for but not yet wired;
  that's the next cycle.

## 0.8.0 — 2026-04-22

### Added
- **Redesigned dashboard** with 8 panels across two levels of storytelling:
  operator (what's going wrong right now) + external-visitor (what the
  lab has done). New panels:
  - **KPI strip** (6 cards): testable drives / fleet size, brands seen,
    total runs with ok/fail/aborted breakdown, cumulative approximate
    bytes-written (Σ write BW × runtime), runner connection status with
    coloured dot, environment health status with click-through to
    `/system`.
  - **PCIe-degraded drives alert** (highlighted yellow): any testable
    device whose `LnkSta < LnkCap`. Direct link to the device detail
    page for forensics.
  - **Recent alarms** (highlighted red): runs that failed or were aborted
    in the last 24 hours, with the `error_message` column so operators
    can spot thermal-abort reasons at a glance.
  - **30-day activity timeline**: stacked-bar chart of complete / failed /
    aborted runs per day.
  - **4 leaderboards**: top-5 by 4 K QD1 random read IOPS, top-5 by
    4 K QD32 random read IOPS, top-5 by 1 MiB QD8 sequential read BW,
    top-5 by 4 K QD32 random read p99 latency (lowest is best). Every
    entry links both to the device detail page and the specific run.
  - **Recent runs** (kept and polished): last 10 runs with click-through
    to both run and device pages.

### Added (backend)
- New `/api/dashboard/*` endpoints powering the above: `fleet-stats`,
  `leaderboards?limit=N`, `pcie-degraded`, `activity?days=N`,
  `alarms?hours=N`. All are cheap aggregations; the dashboard page
  parallelises them via TanStack Query.

## 0.7.1 — 2026-04-22

### Fixed
- **PCIe probe silently returned None for every NVMe device.** The
  controller-name extraction used `kname.split("n", 1)[0]`, which on
  `nvme1n1` splits on the FIRST `n` and returns an empty string. The
  Python probe still worked when called directly with `"nvme0"`, but
  discovery's call-site got `""` → `lspci` had no address to query → no
  pcie data ever reached the Device row. Replaced with
  `re.match(r"^(nvme\\d+)", kname)` which correctly handles
  `nvme0n1` → `nvme0`, `nvme12n3` → `nvme12`, and multipath
  `nvme0c0n1` → `nvme0`.

## 0.7.0 — 2026-04-22

### Added
- **PCIe link capability + current state recorded for every NVMe
  device**, fulfilling the "device supports PCIe 5.0 x4 but this test
  ran at PCIe 4.0 x4" requirement. New `anvil_runner/pcie.py` module
  reads `/sys/class/nvme/<n>/address` for each NVMe controller, runs
  `lspci -vvv -s <bdf>` in the host namespace, and parses the `LnkCap`
  and `LnkSta` lines into a structured
  `{capability, status, degraded, speed_degraded, width_degraded}`
  object.
- PCIe probe output is persisted in three places:
  - `Device.metadata_json.pcie` — always reflects the latest rescan
  - `DeviceSnapshot.pcie` — historical record per rescan
  - `Run.host_system.pcie_at_run` — snapshot taken at the moment the
    run started, so the report shows the exact link state that was in
    effect when the benchmark collected its numbers (immune to later
    hot-swaps / re-insertions)
- New `PcieLinkCard` component auto-renders on:
  - Run detail page, underneath the SMART diff, so every report shows
    the link state that was actually active while fio was running
  - Device detail page, so even before a run the user can see how the
    drive is currently connected
  The card shows a green "optimal" badge when `LnkSta == LnkCap` and a
  yellow "degraded" badge otherwise, with sub-badges for
  speed-downgraded and width-downgraded so the reader can tell
  immediately which dimension is mis-matched. The raw `lspci` lines
  are shown in a dim monospace column for operator forensics.

### Changed
- `GET /api/devices/{id}/history` now also returns `pcie` so the
  device detail page renders the card with one fetch.

## 0.6.0 — 2026-04-22

### Added
- **`endurance_soak` profile**. 2-hour sustained 4 KiB random write at
  QD 32 with 8 jobs, preceded by a 60 s sequential-write
  preconditioning pass. Preset for long-duration wear / thermal
  behavior characterization.
- **Thermal auto-abort**. The existing SMART-temperature poller now
  tracks a consecutive-overheat counter during every run. If the drive
  sustains ≥ 75 °C for 6 consecutive samples (≈ 30 s at the 5 s poll
  interval) the runner cancels the currently-executing phase and emits
  a `run_aborted` event with `reason: "thermal_abort"`. The
  orchestrator surfaces this in the run's `error_message` column as
  `thermal_abort: temperature ≥ 75 °C for 6 consecutive SMART samples`
  so it's obvious why the run stopped. Applies to every profile, not
  just endurance — a Quick run that overheats will still be aborted
  safely.
- New RPC event `thermal_abort_armed` broadcast to the WebSocket the
  moment the threshold is breached (before the actual phase cancel
  completes), so the UI can surface a red banner immediately.

### Implementation notes
- The phase loop in `_run_benchmark_stream` now runs each phase's
  event-drain inside its own `asyncio.Task`. That task is cancelled
  by the thermal watcher if the abort event fires; a `CancelledError`
  is caught and translated to a graceful `run_aborted` emission, not
  re-raised. This also lays the groundwork for per-phase user abort
  (where the orchestrator can cancel a specific task rather than the
  whole runner connection).

## 0.5.0 — 2026-04-22

### Added
- **SNIA SSS PTS v2.0.2 steady-state analysis**. New module
  `backend/anvil/profiles/snia.py` implements `evaluate_steady_state()`:
  takes the last 5 round observations of the canonical 4 KiB 100 %
  write IOPS metric and applies the spec's two simultaneous
  criteria — `range ≤ 20 % × mean` and `|slope| × window_span ≤ 10 %
  × mean`. Pure math, 8 pytest cases covering flat / range-violation /
  slope-violation / sliding-window / degenerate / custom-threshold
  paths. Spec references baked into the module docstring so tolerances
  can't silently drift.
- **`snia_quick_pts` benchmark profile**. 5 rounds × (3 block sizes ×
  3 R/W mixes) = 45 cells at 45 s each plus a 60 s sequential-write
  preconditioning pass. ~35 min total, destructive. Cells are named
  `snia_r<round>_bs<bs>_w<writePct>` so the analysis endpoint can
  parse the round structure back out deterministically.
- **`GET /api/runs/{id}/snia-analysis`**. Groups a run's completed
  phases by round, extracts the canonical metric, runs
  `evaluate_steady_state`, and returns both the full round-by-round
  matrix and the steady-state verdict (steady flag, range/slope
  diagnostics, reason code).
- **SNIA analysis card on Run detail**. Auto-renders whenever the run
  profile name starts with `snia_`. Shows the canonical IOPS metric
  as a line chart across rounds with ±20 % tolerance band, a verdict
  badge (steady / range_exceeded / slope_exceeded / warming_up), and
  a criteria table with observed vs limit values per criterion.

### Notes
- This cycle ships a fully-static 5-round SNIA profile, not the
  adaptive run-rounds-until-convergence loop described in the design
  doc. Adaptive SNIA requires rewriting the orchestrator's phase
  iteration to consume tracker output mid-run; that work belongs in a
  follow-up cycle. The math core shipped here is reusable for that
  future adaptive runner — it's deliberately isolated from any I/O.

## 0.4.0 — 2026-04-22

### Added
- **Cross-model comparison workbench** at `/compare`. Multi-select any
  tested device models, pick a benchmark phase they all share (the
  selector is populated via the new
  `GET /api/models/compare/common-phases?slugs=...` endpoint so phases
  that aren't common to all selections never appear), pick a metric
  (read/write IOPS / BW / mean / p99 latency), and see:
  - A combined bar + scatter chart: two bar series per model (mean and
    best) plus individual-sample scatter points in per-model colour so
    outliers stand out.
  - A per-model summary table with sample count, mean, median, and best.
  Selection is reflected in the URL query string (`?models=...&phase=
  ...&metric=...`) so a comparison view is shareable/bookmarkable.
- `GET /api/models/compare?slugs=...&phase_name=...` returns full samples
  plus a per-model summary (mean/median/best) for each numeric metric.

## 0.3.1 — 2026-04-22

### Changed
- **GitHub Actions CI overhauled**. The workflow now fails loudly on any
  ruff / pytest / typecheck regression (previously pytest was marked
  `continue-on-error` and silently hid failures). New jobs and tightenings:
  - `backend` runs under a Python matrix of 3.11 + 3.12, produces a
    coverage report via `pytest-cov`, and uploads `coverage.xml` as a
    14-day artifact.
  - `runner` runs the same Python matrix and now does an import-smoke that
    imports `server`, `fio`, `discovery`, and the new `env` modules to
    catch NameError / ImportError regressions the ruff pass misses.
  - `frontend` now uploads the Vite `dist/` build as a 14-day artifact.
  - New `version-sync` job asserts that every version string
    (`backend/pyproject.toml`, `runner/pyproject.toml`,
    `frontend/package.json`, plus the two `__version__` dunders) agrees,
    so tag-triggered releases can't ship a mismatched set.
  - New `integration` job stands up the full Docker Compose stack with
    `ANVIL_SIMULATION_MODE=true` (fio `null` ioengine, so the job is
    hermetic and needs no real block devices), waits for the API health
    endpoint, and curls `/api/status`, `/api/runs/profiles`,
    `/api/devices`, `/api/models`, `/api/environment`, and the nginx
    SPA route. This catches Compose/env wiring regressions that unit
    tests can't.
  - Docker builds now use `type=gha` caching for massive cache-hit speedups
    on repeat runs.
- **New `Release` workflow triggers on `v*` tag push**. It first
  re-verifies that the tag's version matches every component (fails the
  release early if versions drift), then extracts the CHANGELOG section
  for the tag, and publishes a proper GitHub Release with the changelog
  as the release body. Pre-release tags (`v1.2.3-rc1`) are marked as
  pre-releases automatically.
- README now carries CI + Release status badges.

### Ops
- This is the first tagged release. Every subsequent milestone will be
  cut as `vX.Y.Z` and tracked in the Releases tab.

## 0.3.0 — 2026-04-22

### Added
- **Latency-distribution chart on run detail**. Picks a phase and renders
  its PDF, CDF, or Exceedance (inverse CDF) curve on a log-log scale,
  overlaying read and write directions. Backed by
  `GET /api/runs/{id}/phases/{phase_id}/histogram`, which parses the
  already-persisted `fio json+` `clat_ns.bins` into histogram + CDF +
  exceedance triples. Requires a fio build with `json+` support
  (installed in the runner image).
- **System environment page** (`/system`). The privileged runner walks
  host `/proc`, `/sys`, and `/proc/1/root` paths (nsenter -t 1 -m) and
  probes CPU frequency governor, turbo/boost state, SMT state, PCIe
  ASPM policy, NVMe APST (`default_ps_max_latency_us`), block-layer
  scheduler and `nr_requests` per attached NVMe, load average, swap
  activity, and the presence + version of `fio`, `nvme`, `smartctl`.
  Each check is surfaced with category, severity, expected value,
  and (where safe) a copy-pastable remediation command. The UI groups
  checks by category with pass/warn/fail/info counts up top, plus a
  "Show issues only" filter. **Read-only for now**; auto-remediation
  is a later roadmap item.
- **Device history page** (`/devices/{id}`). For the selected device,
  plots best read IOPS / write IOPS as bars and best read BW / write
  BW as lines across every completed run, with vertical dashed
  annotations at every firmware change captured in
  `device_snapshots`. Powers the promised regression-tracking flow
  from the design doc.
- **Run abort**. Red "Abort run" button on any non-terminal run detail
  page. Routes through `POST /api/runs/{id}/abort` → orchestrator
  cancels the active `asyncio` task, which closes the RPC stream, which
  makes the runner's fio subprocess receive SIGTERM through
  `os.killpg`. The run is marked `aborted` with `error_message =
  "aborted by user"` and a `run_aborted` event is broadcast to the
  WebSocket so live viewers see the transition immediately.
- **SMART before / after diff** on run detail. Extracts every numeric
  field from `nvme_smart_log`, computes the delta, and renders it with
  colour-coded Δ column (green for "got better", yellow for "went up").
  Temperature values auto-convert from Kelvin to °C for display.
- **Run detail live IOPS / BW / latency / temperature charts updated
  mid-run**, not just after reload. (This line was already shipped in
  0.2.2 but is restated here as part of the 0.3.0 summary because the
  feature set it enables — live observation of long endurance runs —
  matters for every new chart added in this release.)

### Changed
- Devices page model column is now a link into `/devices/{id}` so an
  operator can jump from "which drives are plugged in" straight to
  "how have they performed historically".
- `RunnerClient._call` now accepts a per-call `timeout` kwarg (default
  30 s) so the environment probe can get 60 s to walk `/sys`.

### Notes
- The latency-histogram chart is populated only when fio emits
  `clat_ns.bins`, which is gated by `--output-format=json+`. Older
  runs taken before 0.1.0 may not have the bins; the chart renders a
  "No json+ histogram bins available for this phase" placeholder for
  those.

## 0.2.2 — 2026-04-22

### Fixed
- **Run detail live-update loop that triggered `ERR_INSUFFICIENT_RESOURCES`
  and froze the browser tab.** On a page with an active run, every incoming
  WebSocket frame (a new `phase_sample` every second, a `smart_sample` every
  5 s) fired a React effect whose dependency array included the
  TanStack Query result objects (`runQ`, `phasesQ`, `timeseriesQ`). Those
  objects get a new identity on every render, so calling `.refetch()` inside
  the effect produced a new render, which produced a new dep array, which
  re-ran the effect… 27,254 `/api/runs/{id}/timeseries` requests were fired
  in the first 15 seconds, exhausting the browser's socket pool and
  preventing any follow-up network I/O (including the 2-second polling
  that would otherwise have updated the charts). The user saw stale charts
  that only moved after a manual browser reload.

  The effect now depends only on `events.length` (a primitive), tracks the
  last-processed index in a `useRef`, and uses `queryClient.invalidateQueries()`
  to request a single refetch per `phase_complete` / `run_complete` event
  instead of calling `.refetch()` on captured query objects. Per-second
  chart updates flow through TanStack Query's regular `refetchInterval`
  polling (2 s), plus the WebSocket fast-path nudge for terminal events.
  A long comment in `RunDetail.tsx` documents the exact infinite-loop trap
  so a future maintainer can't accidentally reintroduce it by adding query
  objects back to the dep array.

## 0.2.1 — 2026-04-22

### Added
- **Multi-line profile picker** on the New Run page. The native `<select>`
  truncated profile descriptions (previously clamped to 80 characters
  and collapsed onto a single line). Replaced with a custom
  combobox-style dropdown that shows, on three lines per option:
  - Title (bold) + destructive / read-only badge + estimated duration
    and phase count
  - Full profile description (`.dim`, 12 px)
  The trigger button mirrors the same layout in compact form so the
  closed state remains one row tall. Fully keyboard-accessible: arrow
  keys navigate, Home/End jump to ends, Enter / Space selects, Escape
  closes, Tab closes and moves focus, and clicks outside close the
  popover. ARIA: `role="combobox"` trigger, `role="listbox"` popover,
  `role="option"` items with `aria-selected`, `aria-activedescendant`
  tracking on the listbox. Translations added to both English and
  Chinese locales (`newRun.phasesUnit`, `newRun.destructiveFlag`,
  `newRun.nonDestructiveFlag`).

## 0.2.0 — 2026-04-22

### Added
- **Per-run time-series charts** on the run detail page: live IOPS,
  bandwidth, mean latency, and drive temperature over time. Each chart
  annotates the phase boundaries as vertical dashed lines and now shows
  its current sample count in the chart title for at-a-glance
  diagnostics.
- **Phase-sweep charts** auto-derived from the phase list: block-size
  sweep and queue-depth sweep with log-2 axes and per-pattern colour
  coding. Rendered when three or more phases share the same
  pattern/QD/jobs (or pattern/BS/jobs) tuple.
- **Runner-side SMART polling** every 5 s during a run; NVMe and SATA
  drives both supported. Temperature is persisted into `run_metrics` as
  a run-level series that spans phase transitions.
- **Device model library** under `/models`: indexed by brand and model
  (brand extracted from nvme-cli `ProductName`, so Huawei, Samsung OEM
  drives, DapuStor, and so on are recognised correctly).
- **Model detail page** with device roll-up, all run history, headline
  metrics per phase, a cross-run bar+line comparison chart for any test
  case, and **stability/thermal score cards** (IOPS coefficient of
  variation and temperature range remapped to 0-100).
- **Expanded profile catalog**: in addition to `quick`, the picker now
  offers `standard_read`, `standard`, `mysql_oltp`, `olap_scan`,
  `video_editing`, `desktop_general`, and `stability` — covering the
  non-destructive and destructive tiers described in `docs/DESIGN.md`.
- **Devices page mount-points column** showing every mountpoint (disk
  level and partition level) reported by lsblk for the host's mount
  namespace.
- **Whole-disk-mount exclusion** with a specific reason (e.g. "whole
  device is mounted at /mnt/p4510_4tb") so drives that are formatted and
  mounted directly (no partition table) are clearly non-testable in the
  UI.
- Sidebar now prints both the API version and the web bundle version, so
  a stale cached bundle is obvious at a glance.

### Changed
- Nginx now serves hashed `/assets/` with `Cache-Control: public,
  max-age=31536000, immutable` and `index.html` (plus `/api/`) with
  `Cache-Control: no-store, must-revalidate`. This guarantees a newly
  deployed bundle is picked up on the next page load without manual
  hard-refresh.
- Device fingerprint is now always `sha256(model|serial)`; the WWID is
  still recorded as metadata but no longer affects identity. This
  prevents duplicate rows when a change in tool visibility (e.g.
  switching to nsenter) suddenly starts reporting WWIDs that used to be
  null.
- Discovery runs inside the privileged runner and uses `nsenter -t 1 -m`
  to see the host mount namespace. `lsblk`, `findmnt`, `nvme list`, and
  the `/proc/1/mounts` + `/proc/1/swaps` reads all pick up the host view
  rather than the container's own empty namespace.

### Fixed
- fio's `--status-interval=1` snapshots were being written into the
  `--output=FILE` destination rather than stdout, so the runner's
  depth-tracking parser never saw them and never emitted `phase_sample`
  events. As a result per-second IOPS/BW/latency metrics were not
  persisted. Dropped `--output=FILE`; tee fio's stdout through both the
  live parser and a cumulative buffer that feeds the final summary.
- SQLAlchemy `DateTime` columns were timezone-naive while the codebase
  uses `datetime.now(UTC)`. Every timestamp column is now
  `DateTime(timezone=True)`.
- Host-NS probe previously tried `Path.resolve(strict=True)` on the
  nsfs magic symlink `/proc/1/ns/mnt`, which raised, so the probe always
  returned an empty prefix and `nsenter` was effectively disabled. The
  probe now just checks the symlink and the presence of the `nsenter`
  binary, and short-circuits when the process is already in the host
  mount namespace (bare-metal dev).

## 0.1.0 — 2026-04-22

Initial proof-of-concept release.

- FastAPI backend with SQLAlchemy async + PostgreSQL + WebSocket.
- Privileged runner with Unix-socket JSON-RPC: fio invocation, nvme-cli
  + smartctl wrappers, simulation mode.
- React + TypeScript + Vite + ECharts web UI with English + Chinese
  i18n from day one.
- Quick profile (non-destructive 1 MiB QD8 + 4 KiB QD32 reads).
- Device discovery with partition / mount / swap / DM-stack exclusion.
- docker-compose stack (postgres, api, runner, web) deployable as a
  single unit.
