# CLAUDE.md

This file directs AI coding agents to the canonical repository rules.

**Read [`AGENTS.md`](AGENTS.md) and [`CONTRIBUTING.md`](CONTRIBUTING.md) before making any changes.**

Quick reminder:
- **Multi-agent rule:** Work on a feature/fix branch (`feat/...`, `fix/...`). Do **NOT** commit directly to `main`, bump versions, edit `CHANGELOG.md` release headers, push tags, or deploy to production — hand off to the Integration & Release Lead with verification results.
- Only the Integration & Release Lead bumps all 5 version locations + `CHANGELOG.md` + `README.md` badge (`backend/tests/test_versions.py`), tags `vX.Y.Z`, and deploys.
- Run `ruff check anvil tests alembic ../runner/anvil_runner`, `pytest -q -p no:warnings`, and frontend `npm run typecheck && npm run build` before finishing.
- Handle `4Kn`, `512e`, and `512n` cleanly — skip incompatible `O_DIRECT` phases with `status="skipped"` and `NULL` metrics; never fabricate results.
- Preserve queue durability across restarts/upgrades (`reconcile_on_startup()` + idempotent `JobQueue.submit()`).
- Never overwrite production `.env`, `deploy/tls/*`, or host-customized `frontend/nginx.conf`.
- Keep `en` and `zh` i18n keys in sync.
