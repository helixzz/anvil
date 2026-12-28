# AGENTS.md — Anvil Engineering & Integration Rules

Every AI agent and human contributor working in this repository MUST read this
file first, along with [`CONTRIBUTING.md`](CONTRIBUTING.md).

## 1. Repository overview

| Path | Responsibility |
| --- | --- |
| `backend/` | FastAPI API, SQLAlchemy 2 async ORM, Alembic migrations, job orchestrator, diagnostics, report exporters |
| `runner/` | Privileged worker (`anvil-runner`) executing `fio`, SMART polling, device discovery, and sysfs queries |
| `frontend/` | React 18 + TypeScript + Vite + ECharts web UI (`en` & `zh` i18n) |
| `deploy/` | TLS assets, systemd / compose deployment helpers |
| `.github/workflows/` | CI (`ci.yml`), release drafting (`release.yml`), docs (`docs.yml`) |

## 2. Multi-agent collaboration & release-lead rules (MUST FOLLOW)

Anvil has **one Integration & Release Lead** who owns merging, versioning,
tagging, and production deployment.

### If you are a feature / fix developer agent:
- **DO work on a dedicated branch or worktree** (e.g. `feat/<topic>`, `fix/<topic>`, `docs/<topic>`). Do **NOT** commit directly to `main`.
- **DO NOT** bump version numbers, edit `CHANGELOG.md` release headers, update the `README.md` version badge, push to `origin/main`, create `v*` tags, or run production deploys (`rsync` / `docker compose up` on live hosts / remote runner upgrades).
- **DO NOT** start a parallel Alembic migration chain without checking the current single head in `backend/alembic/versions/`.
- **DO** run the local checks in Section 4 before handing off.
- **DO** hand off a clean branch/PR with:
  1. Summary of changes and user-visible impact
  2. Verification output (`ruff`, `pytest`, `typecheck`, `build` as applicable)
  3. Whether `runner/` or `backend/alembic/` was modified (so the lead knows whether to upgrade remote runners and take a DB backup)
  4. Any new UI copy confirmed present in both `en` and `zh` locales

### Only the Integration & Release Lead may:
- Review and merge branches into `main` (resolving conflicts and linearizing Alembic heads if multiple branches add migrations).
- Decide the SemVer bump, update all 7 version locations and `CHANGELOG.md`.
- Push `main`, create annotated `vX.Y.Z` tags, and confirm GitHub CI + Release pass.
- Deploy to production (`jqadmin@10.201.10.92` and remote runner hosts such as `cobalt003`) after checking active runs and taking backups.

## 3. Hard invariants (do NOT break)

1. **Single synchronized version across all components.**
   Every release bumps ALL of these together (enforced by `backend/tests/test_versions.py` and CI `version-sync`):
   - `backend/pyproject.toml`
   - `backend/anvil/__init__.py`
   - `runner/pyproject.toml`
   - `runner/anvil_runner/__init__.py`
   - `frontend/package.json`
   - `CHANGELOG.md` (add `## X.Y.Z — YYYY-MM-DD` section at the top)
   - `README.md` version badge
2. **Never fabricate or alter benchmark measurements.**
   - On 4Kn drives, phases with `block_size < logical_block_size` (or unaligned) MUST be recorded as `status = "skipped"` with `NULL` metrics — never silently rounded up to 4 KiB.
   - Do not modify existing profile definitions in a way that breaks historical cross-drive comparability without a major/documented rationale.
3. **512n, 512e, and 4Kn must all be handled cleanly.**
   - `4Kn` (`logical = 4096`): runner skips incompatible `O_DIRECT` phases and finishes the rest; fails only if 0 phases are compatible.
   - `512e` (`logical = 512, physical > 512`): runnable under `O_DIRECT`; surface RMW alignment info notices without skipping.
   - `512n` (`logical = 512, physical = 512`): full compatibility, no warnings.
4. **Queue durability across restarts and upgrades.**
   - Every `queued` run MUST survive API restarts/upgrades and auto-resume in `(queued_at ASC, id ASC)` order on its pinned `runner_id` via `reconcile_on_startup()`.
   - `JobQueue.submit()` must stay idempotent (deduplicated via `queued_ids`).
   - Do not hold destructive in-memory-only queue state without committing the DB row first.
5. **Security & safety guards.**
   - Never weaken the system-disk guard (mounted devices, swap, root FS, DM/LVM/MD holders).
   - Destructive profiles require explicit last-6 serial confirmation on create and re-queue.
   - Every interpolated string in `backend/anvil/reports.py` (served on public share links) MUST go through `_e()`.
   - Never commit secrets, `.env`, TLS private keys (`*.key`, `privkey.pem`, `*.csr`), or production DB dumps.
6. **Alembic migrations must work on both PostgreSQL and SQLite.**
   - Use `.with_variant(sa.JSON(), "sqlite")` for JSONB columns and `.with_variant(sa.Integer(), "sqlite")` for autoincrement BigInteger PKs where needed.
   - New columns added to existing tables should be nullable or have safe defaults so upgrades work online with historical rows.
7. **Complete i18n parity.**
   - Every new UI key MUST be added to both `frontend/src/i18n/locales/en/common.json` and `frontend/src/i18n/locales/zh/common.json`.
8. **Preserve production-only files when deploying.**
   - On the live host, NEVER overwrite `.env`, `deploy/tls/*`, `*.pem`/`*.csr`, or host-customized `frontend/nginx.conf` (HTTPS/HSTS/redirect config) without explicit diff review and approval.

## 4. Required local verification before handoff / committing

```bash
# Backend + Runner lint & tests (from repo root)
cd backend
../.venv/bin/ruff check anvil tests alembic ../runner/anvil_runner
../.venv/bin/pytest -q -p no:warnings

# Frontend typecheck & production build
cd ../frontend
npm run typecheck
npm run build
```

All three checks (`ruff`, `pytest`, `typecheck` + `build`) must pass cleanly before merging, tagging, or deploying.

## 5. Commit, versioning, and release workflow

See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the full specification:
- SemVer (`MAJOR.MINOR.PATCH`)
- Commit message format (`X.Y.Z: concise summary` or Conventional Commits)
- Tagging & GitHub Release automation (`vX.Y.Z` → `.github/workflows/release.yml`)
- Production deployment & post-deploy verification checklist (including Alembic migration and queue resume check).

## 6. Runner changes note

Remember that `anvil-runner` runs on **every** host (both the co-located `local` runner container and remote hosts like `cobalt003`). After changing `runner/`, note in the release notes / handoff which runner hosts need upgrading and ensure the API stays backward-compatible with older runner versions whenever practical.
