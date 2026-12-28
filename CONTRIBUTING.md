# Contributing to Anvil

This document defines Anvil's development standards, CI pipeline, versioning
rules, release procedure, and production deployment checklist. AI agents should
also read [`AGENTS.md`](AGENTS.md).

---

## 1. Development standards

### Roles & Multi-Agent Workflow
- **Developer Agents / Contributors**:
  - Work on short-lived branches (`feat/...`, `fix/...`, `docs/...`, `chore/...`) or separate git worktrees; never push or commit directly to `main`.
  - Leave version numbers, `CHANGELOG.md` release sections, `README.md` badge, git tags, and production deployments untouched.
  - Before handing off, run the local checks in Section 2 and summarize: (a) user-visible changes, (b) verification results, (c) whether `runner/` or `backend/alembic/` changed, (d) `en`/`zh` i18n status.
- **Integration & Release Lead (single owner)**:
  - Reviews and integrates branches into `main`, resolving conflicts and ensuring a single linear Alembic migration head.
  - Owns SemVer bumps (all 7 locations), `CHANGELOG.md`, `vX.Y.Z` tagging, CI verification, and production deployments across all hosts.

### Branching & Commits
- Default branch: `main`. Keep `main` always green and deployable.
- Commit style:
  - Release commits: `X.Y.Z: concise summary` (matches repo history, e.g. `1.14.0: in-product run diagnostics, 4Kn/512e/512n support, queue hardening`)
  - Regular commits: `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `ci:`, `chore:`

### Backend (`backend/`)
- Python >= 3.11, FastAPI, SQLAlchemy 2 async, Pydantic v2, structlog.
- Ruff config lives in `backend/pyproject.toml` (keep `ruff>=0.7,<0.16` pinned per CI).
- Database migrations live in `backend/alembic/versions/` named `YYYYMMDD_NNNN_<slug>.py`.
  - Every schema change MUST include both `upgrade()` and `downgrade()`.
  - Keep migrations compatible with both PostgreSQL (prod) and SQLite (tests).
  - Prefer additive, nullable columns so restarts/upgrades stay backward-safe.
- Public HTML exports (`backend/anvil/reports.py`) MUST escape every dynamic value via `_e()`.
- Diagnostic helpers belong in `backend/anvil/diagnostics.py` (pure functions, no DB imports) so both API responses and tests can reuse them without import cycles.

### Runner (`runner/`)
- Privileged worker running on each benchmark host (`local` + remote TCP hosts).
- Never leave orphaned `fio` processes on cancellation, disconnect, or error (`contextlib.aclosing` + `_terminate`).
- Always preserve structured failure context on `phase_failed` / `run_failed` (`phase_name`, `returncode`, `error`, head+tail `stderr`, `fio_errno`).
- Never emit spurious `thermal_abort_triggered` warnings or `thermal_abort_armed` events during normal shutdown.
- Sector-format execution contract:
  - Read kernel `logical_block_size` from `/sys/block/<dev>/queue/logical_block_size`.
  - For `block_size < logical_block_size` or unaligned under `direct=1`: emit `phase_skipped` and continue; only fail the run if zero phases are compatible.

### Frontend (`frontend/`)
- React 18, TypeScript (`strict`), Vite, TanStack Query, ECharts, i18next.
- All user-visible strings belong in both:
  - `frontend/src/i18n/locales/en/common.json`
  - `frontend/src/i18n/locales/zh/common.json`
- Run `npm run typecheck && npm run build` with zero errors.
- Show absolute date + time (`MM-DD HH:mm:ss` or `YYYY-MM-DD HH:mm`) on multi-day lists/reports so overnight batches are unambiguous.

### Tests
- Unit & integration tests live in `backend/tests/` (using in-memory `aiosqlite`).
- Every bug fix must add a regression test.
- Every new API field, migration, diagnostic category, or runner event must have test coverage.

---

## 2. CI pipeline

Defined in [`.github/workflows/ci.yml`](.github/workflows/ci.yml), running on PRs to `main`, pushes to `main`, and `v*` tags:

1. **Backend (Python 3.11 & 3.12)**: `ruff check backend runner` + `pytest --cov=anvil`.
2. **Runner (Python 3.11 & 3.12)**: `ruff check .` + import smoke test.
3. **Frontend (Node 22)**: `npm run typecheck` + `npm run build` + upload `web-dist`.
4. **Version sync**: verifies all 5 version fields match identically.
5. **Docker**: builds `backend`, `runner`, and `frontend` images (runs after the jobs above pass).

### Local equivalent

```bash
cd backend
../.venv/bin/ruff check anvil tests alembic ../runner/anvil_runner
../.venv/bin/pytest -q -p no:warnings
cd ../frontend
npm run typecheck && npm run build
```

---

## 3. Versioning rules (SemVer)

Anvil follows [Semantic Versioning](https://semver.org/) (`MAJOR.MINOR.PATCH`):

- **MAJOR (`X.0.0`)**: Breaking REST/RPC API changes, breaking DB format, or incompatible runner protocol.
- **MINOR (`1.X.0`)**: New user-visible features, new benchmark profiles, schema additions (migrations), or significant behavioral improvements.
- **PATCH (`1.X.Y`)**: Backward-compatible bug fixes, UI polish, docs/CI updates.

Every bump MUST update all 7 places in the same commit:

1. `backend/pyproject.toml` → `version`
2. `backend/anvil/__init__.py` → `__version__`
3. `runner/pyproject.toml` → `version`
4. `runner/anvil_runner/__init__.py` → `__version__`
5. `frontend/package.json` → `version`
6. `CHANGELOG.md` → new `## X.Y.Z — YYYY-MM-DD` section at the top
7. `README.md` → version badge (`version-X.Y.Z-orange`)

---

## 4. Release process

1. Confirm all CI checks pass locally (`ruff`, `pytest`, `typecheck`, `build`).
2. Bump version across all 7 locations and finalize `CHANGELOG.md` (`Added` / `Changed` / `Fixed`).
3. Commit with `X.Y.Z: <summary>`.
4. Tag and push:
   ```bash
   git tag -a vX.Y.Z -m "Anvil vX.Y.Z"
   git push origin main --tags
   ```
5. [`.github/workflows/release.yml`](.github/workflows/release.yml) verifies tag/version parity, extracts the matching `CHANGELOG.md` section, and publishes the GitHub Release.
6. Note in the release description if `runner/` changed so operators upgrade remote runner hosts as well.

---

## 5. Production deployment & upgrade checklist

1. **Check active runs before restarting:**
   ```sql
   SELECT status, COUNT(*) FROM runs GROUP BY status;
   SELECT id, status, runner_id, profile_name, queued_at
   FROM runs WHERE status IN ('queued', 'preflight', 'running')
   ORDER BY queued_at;
   ```
   - `queued` runs **auto-resume** after API restart in `(queued_at ASC, id ASC)` order on their pinned `runner_id`.
   - `running` / `preflight` runs cannot resume mid-`fio` safely; wait for them to finish when possible. If interrupted, they are marked `failed` with a clear message and can be re-queued from the Run Detail page.
2. **Preserve host-local configuration & secrets:**
   - Do NOT overwrite `.env`, `deploy/tls/*`, `*.pem`, `*.csr`, or host-customized `frontend/nginx.conf` (HTTPS/HSTS config).
   - Take a quick DB backup (`pg_dump`) before schema migrations on major/minor upgrades.
3. **Sync code & rebuild containers:**
   ```bash
   docker compose build api runner web
   docker compose up -d runner api web
   ```
   (`api` runs `alembic upgrade head` automatically on startup; do NOT touch the `db` container or `anvil-pgdata` volume.)
4. **Post-deploy verification:**
   - Check `docker compose ps` and logs for `api` (`alembic`, `anvil_starting`, `anvil_reconciled`) and `runner`.
   - Verify `GET /api/status` reports the new `version` and connected runners.
   - Verify `alembic current` is at `head`.
   - Confirm queued runs resumed (if any existed) and the web UI serves the new bundle.
   - Upgrade any remote runner hosts (e.g. `cobalt003`) separately if `runner/` changed.
5. **Rollback:**
   - Check out the previous tag, rebuild `api runner web`, and (if required) run `alembic downgrade <prev_rev>` after restoring the DB backup.
