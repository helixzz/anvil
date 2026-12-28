from __future__ import annotations

import asyncio
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import ulid
from httpx import AsyncClient

RUNNER_ROOT = Path(__file__).resolve().parents[2] / "runner"
if str(RUNNER_ROOT) not in sys.path:
    sys.path.insert(0, str(RUNNER_ROOT))

from anvil_runner.fio import _extract_fio_error, _truncate_stderr  # noqa: E402
from anvil_runner.server import _run_benchmark_stream  # noqa: E402

from anvil import db as anvil_db  # noqa: E402
from anvil.diagnostics import (  # noqa: E402
    THERMAL_ABORT_THRESHOLD_C,
    check_profile_compatibility,
    classify_sector_format,
    diagnose_run,
)
from anvil.models import Device, Run, RunMetric, RunPhase, RunStatus  # noqa: E402
from anvil.orchestrator import _handle_event  # noqa: E402
from anvil.profiles import get_profile  # noqa: E402
from anvil.reports import render_run_html  # noqa: E402

# ---- Runner helpers ----------------------------------------------------------

def test_extract_fio_error_prefers_summary_and_first_io_u_error() -> None:
    stderr = "\n".join([
        "fio: io_u error on file /dev/nvme4n1: Invalid argument: read offset=0, buflen=512",
        "fio: io_u error on file /dev/nvme4n1: Invalid argument: read offset=512, buflen=512",
        "fio: pid=42, err=22/file:io_u.c:1976, func=io_u error, error=Invalid argument",
    ])
    msg = _extract_fio_error(stderr, 1)
    assert "exit" in msg
    assert "err=22" in msg
    assert "Invalid argument" in msg
    assert "offset=0, buflen=512" in msg


def test_truncate_stderr_keeps_head_and_tail() -> None:
    text = "HEAD_LINE\n" + ("middle line\n" * 400) + "TAIL_SUMMARY"
    out = _truncate_stderr(text, head=80, tail=80)
    assert out.startswith("HEAD_LINE")
    assert out.endswith("TAIL_SUMMARY")
    assert "chars omitted" in out


def test_extract_fio_error_falls_back_to_fio_errno() -> None:
    msg = _extract_fio_error("", 1, {"jobs": [{"error": 22}]})
    assert "errno=22" in msg


class _FakeWriter:
    def __init__(self) -> None:
        self.events: list[dict[str, Any]] = []

    def write(self, data: bytes) -> None:
        for line in data.decode().splitlines():
            if line.strip():
                self.events.append(json.loads(line))

    async def drain(self) -> None:
        return None


class _FakeFioRunner:
    simulation = False

    def __init__(self, events: list[dict[str, Any]]) -> None:
        self._events = events

    async def run_phase(self, _run_id: str, _device: str, _phase: Any):
        for ev in self._events:
            yield ev


async def test_runner_stream_does_not_emit_false_thermal_abort_on_phase_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _cool_smart(_device: str, _is_nvme: bool) -> dict[str, Any]:
        return {"temperature_c": 58}

    monkeypatch.setattr("anvil_runner.server._read_smart_sample", _cool_smart)

    runner = _FakeFioRunner([
        {"event": "phase_started", "payload": {"phase_name": "p0", "jobfile": "[global]\n"}},
        {
            "event": "phase_failed",
            "payload": {
                "phase_name": "p0",
                "returncode": 1,
                "error": "fio exited with code 1: Invalid argument",
                "stderr": "fio: io_u error: Invalid argument",
                "fio_errno": 22,
            },
        },
    ])
    writer = _FakeWriter()
    await _run_benchmark_stream(
        runner,  # type: ignore[arg-type]
        {
            "run_id": "r1",
            "device_path": "/dev/nvme4n1",
            "profile": {
                "phases": [{
                    "name": "p0",
                    "pattern": "read",
                    "block_size": 512,
                    "iodepth": 256,
                    "numjobs": 1,
                    "runtime_s": 60,
                }],
            },
        },
        writer,  # type: ignore[arg-type]
    )
    event_names = [e["event"] for e in writer.events]
    assert "thermal_abort_armed" not in event_names
    assert "run_aborted" not in event_names
    assert "run_failed" in event_names
    failed = next(e for e in writer.events if e["event"] == "run_failed")
    assert failed["payload"]["phase_name"] == "p0"
    assert failed["payload"]["returncode"] == 1
    assert "Invalid argument" in failed["payload"]["error"]
    assert "Invalid argument" in failed["payload"]["stderr"]
    assert failed["payload"]["fio_errno"] == 22


async def test_runner_stream_does_not_emit_false_thermal_abort_on_complete(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _cool_smart(_device: str, _is_nvme: bool) -> dict[str, Any]:
        return {"temperature_c": 55}

    monkeypatch.setattr("anvil_runner.server._read_smart_sample", _cool_smart)

    runner = _FakeFioRunner([
        {"event": "phase_started", "payload": {"phase_name": "p0", "jobfile": "[global]\n"}},
        {"event": "phase_complete", "payload": {"phase_name": "p0", "summary": {}, "fio_result": {}}},
    ])
    writer = _FakeWriter()
    await _run_benchmark_stream(
        runner,  # type: ignore[arg-type]
        {
            "run_id": "r2",
            "device_path": "/dev/nvme4n1",
            "profile": {
                "phases": [{
                    "name": "p0",
                    "pattern": "read",
                    "block_size": 4096,
                    "iodepth": 1,
                    "numjobs": 1,
                    "runtime_s": 10,
                }],
            },
        },
        writer,  # type: ignore[arg-type]
    )
    event_names = [e["event"] for e in writer.events]
    assert "thermal_abort_armed" not in event_names
    assert event_names[-1] == "run_complete"
    await asyncio.sleep(0)


# ---- Backend diagnostics -----------------------------------------------------

def test_check_profile_compatibility_flags_4kn_ezfio() -> None:
    profile = get_profile("ezfio_comprehensive")
    assert profile is not None

    dev_4kn = Device(
        id="d1",
        fingerprint="fp1",
        model="YMTC YMES3XJ26H19AE",
        serial="YMG9",
        protocol="nvme",
        sector_size_logical=4096,
    )
    warnings = check_profile_compatibility(dev_4kn, profile)
    assert len(warnings) == 1
    assert warnings[0]["code"] == "sector_size_mismatch"
    assert warnings[0]["min_block_size"] == 512
    assert warnings[0]["phase_count"] == 12

    dev_512 = Device(
        id="d2",
        fingerprint="fp2",
        model="INAGILE",
        serial="IGG9",
        protocol="nvme",
        sector_size_logical=512,
    )
    assert check_profile_compatibility(dev_512, profile) == []


def test_diagnose_legacy_4kn_phase_failed_run() -> None:
    dev = Device(
        id="d1",
        fingerprint="fp1",
        model="YMTC YMES3XJ26H19AE",
        serial="YMG9",
        protocol="nvme",
        sector_size_logical=4096,
        sector_size_physical=16384,
    )
    run = Run(
        id="r1",
        device_id="d1",
        profile_name="ezfio_comprehensive",
        profile_snapshot={},
        status=RunStatus.FAILED.value,
        error_message="phase failed",
        device_path_at_run="/dev/nvme4n1",
        smart_before={"smartctl": {"nvme_smart_health_information_log": {"warning_temp_time": 0, "critical_comp_time": 0}}},
    )
    phases = [
        RunPhase(
            id="p0", run_id="r1", phase_order=0, phase_name="precond",
            pattern="write", block_size=131072, iodepth=64, numjobs=1, runtime_s=120,
            started_at=datetime.now(UTC), finished_at=datetime.now(UTC),
        ),
        RunPhase(
            id="p2", run_id="r1", phase_order=2, phase_name="ezfio_g1_seq_read_512b_q256",
            pattern="read", block_size=512, iodepth=256, numjobs=1, runtime_s=60,
            started_at=datetime.now(UTC), finished_at=None,
        ),
    ]
    diag = diagnose_run(run, dev, phases, [54.0, 58.0, 60.0])
    assert diag["category"] == "sector_size_mismatch"
    assert diag["thermal"]["triggered"] is False
    assert diag["thermal"]["max_temp_c"] == 60.0
    assert diag["thermal"]["threshold_c"] == THERMAL_ABORT_THRESHOLD_C
    assert diag["failed_phase"]["phase_name"] == "ezfio_g1_seq_read_512b_q256"
    assert diag["failed_phase"]["status"] == "failed"


def test_diagnose_thermal_abort_run() -> None:
    run = Run(
        id="r2",
        device_id="d1",
        profile_name="snia_quick_pts",
        profile_snapshot={},
        status=RunStatus.ABORTED.value,
        error_message="thermal_abort: temperature ≥ 75 °C for 6 consecutive SMART samples",
        device_path_at_run="/dev/nvme1n1",
    )
    diag = diagnose_run(run, None, [], [62.0, 75.0, 78.0])
    assert diag["category"] == "thermal_abort"
    assert diag["thermal"]["triggered"] is True
    assert diag["thermal"]["max_temp_c"] == 78.0


async def test_phase_failed_persisted_and_exposed_via_api(app_client: AsyncClient) -> None:
    dev_id = str(ulid.ULID())
    run_id = str(ulid.ULID())
    p0_id = str(ulid.ULID())
    async with anvil_db.session_scope() as session:
        session.add(
            Device(
                id=dev_id,
                fingerprint="fp-4kn-test",
                model="YMTC YMES3XJ26H19AE",
                serial="YMG9TEST0001",
                protocol="nvme",
                sector_size_logical=4096,
                sector_size_physical=16384,
                is_testable=True,
                current_device_path="/dev/nvme4n1",
            )
        )
        session.add(
            Run(
                id=run_id,
                device_id=dev_id,
                profile_name="ezfio_comprehensive",
                profile_snapshot={},
                status=RunStatus.FAILED.value,
                error_message="fio exited with code 1: err=22 error=Invalid argument",
                device_path_at_run="/dev/nvme4n1",
                started_at=datetime.now(UTC),
                finished_at=datetime.now(UTC),
            )
        )
        session.add(
            RunPhase(
                id=p0_id,
                run_id=run_id,
                phase_order=2,
                phase_name="ezfio_g1_seq_read_512b_q256",
                pattern="read",
                block_size=512,
                iodepth=256,
                numjobs=1,
                runtime_s=60,
                started_at=datetime.now(UTC),
                fio_jobfile="[global]\ndirect=1\nbs=512\n",
            )
        )
        session.add(
            RunMetric(
                id=1,
                run_id=run_id,
                metric_name="temperature_c",
                value=59.0,
            )
        )

    await _handle_event(
        run_id,
        {"ezfio_g1_seq_read_512b_q256": p0_id},
        "phase_failed",
        {
            "phase_name": "ezfio_g1_seq_read_512b_q256",
            "returncode": 1,
            "error": "fio exited with code 1: err=22 error=Invalid argument",
            "stderr": "fio: io_u error: Invalid argument: read offset=0, buflen=512",
        },
    )

    detail = await app_client.get(f"/api/runs/{run_id}")
    assert detail.status_code == 200
    body = detail.json()
    assert body["diagnostics"]["category"] == "sector_size_mismatch"
    assert body["diagnostics"]["thermal"]["triggered"] is False
    assert body["diagnostics"]["thermal"]["max_temp_c"] == 59.0
    assert body["diagnostics"]["failed_phase"]["exit_code"] == 1
    assert "buflen=512" in body["diagnostics"]["failed_phase"]["stderr"]

    phases_resp = await app_client.get(f"/api/runs/{run_id}/phases")
    assert phases_resp.status_code == 200
    p0 = phases_resp.json()[0]
    assert p0["status"] == "failed"
    assert p0["exit_code"] == 1
    assert "Invalid argument" in p0["error_message"]
    assert "buflen=512" in p0["stderr"]
    assert "direct=1" in p0["fio_jobfile"]

    list_resp = await app_client.get("/api/runs")
    assert list_resp.status_code == 200
    item = next(x for x in list_resp.json()["items"] if x["id"] == run_id)
    assert item["failed_phase_name"] == "ezfio_g1_seq_read_512b_q256"
    assert "Invalid argument" in item["error_message"]


def test_render_run_html_escapes_diagnostics_stderr() -> None:
    html = render_run_html(
        run={
            "id": "r-xss",
            "profile_name": "quick",
            "status": "failed",
            "error_message": "<script>alert(1)</script>",
            "diagnostics": {
                "category": "phase_failed",
                "summary": "<img src=x onerror=alert(1)>",
                "hint": "<b>hint</b>",
                "thermal": {"max_temp_c": 60.0, "threshold_c": 75, "triggered": False},
                "failed_phase": {
                    "phase_order": 0,
                    "phase_name": "p0",
                    "block_size": 512,
                    "exit_code": 1,
                    "stderr": "<svg onload=alert(1)>",
                },
            },
        },
        phases=[],
        timeseries=[],
        device=None,
    )
    assert "<script>" not in html
    assert "<img src=x" not in html
    assert "<svg onload" not in html
    assert "&lt;img src=x onerror=alert(1)&gt;" in html
    assert "&lt;svg onload=alert(1)&gt;" in html
    assert "&lt;b&gt;hint&lt;/b&gt;" in html


# ---- 4Kn / 512e / 512n & phase skipping --------------------------------------

def test_classify_sector_format_handles_4kn_512e_512n() -> None:
    assert classify_sector_format(4096, 4096) == "4Kn"
    assert classify_sector_format(4096, 16384) == "4Kn"
    assert classify_sector_format(512, 4096) == "512e"
    assert classify_sector_format(512, 16384) == "512e"
    assert classify_sector_format(512, 512) == "512n"
    assert classify_sector_format(None, None) is None


def test_check_profile_compatibility_512e_info_notice() -> None:
    profile = get_profile("ezfio_comprehensive")
    assert profile is not None
    dev_512e = Device(
        id="d3",
        fingerprint="fp3",
        model="INAGILE",
        serial="IGG9",
        protocol="nvme",
        sector_size_logical=512,
        sector_size_physical=16384,
    )
    warnings = check_profile_compatibility(dev_512e, profile)
    assert len(warnings) == 1
    assert warnings[0]["code"] == "sector_unaligned_physical"
    assert warnings[0]["severity"] == "info"
    assert warnings[0]["sector_format"] == "512e"


async def test_runner_skips_incompatible_4kn_phases_and_completes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _cool_smart(_device: str, _is_nvme: bool) -> dict[str, Any]:
        return {"temperature_c": 52}

    monkeypatch.setattr("anvil_runner.server._read_smart_sample", _cool_smart)
    monkeypatch.setattr("anvil_runner.server._read_logical_sector_size", lambda _p: 4096)

    executed: list[str] = []

    class _TrackingRunner:
        simulation = False

        async def run_phase(self, _run_id: str, _device: str, phase: Any):
            executed.append(phase.name)
            yield {"event": "phase_started", "payload": {"phase_name": phase.name, "jobfile": ""}}
            yield {"event": "phase_complete", "payload": {"phase_name": phase.name, "summary": {}, "fio_result": {}}}

    writer = _FakeWriter()
    await _run_benchmark_stream(
        _TrackingRunner(),  # type: ignore[arg-type]
        {
            "run_id": "r-4kn",
            "device_path": "/dev/nvme4n1",
            "profile": {
                "phases": [
                    {"name": "p_512", "pattern": "read", "block_size": 512, "iodepth": 1, "numjobs": 1, "runtime_s": 5},
                    {"name": "p_4k", "pattern": "read", "block_size": 4096, "iodepth": 1, "numjobs": 1, "runtime_s": 5},
                ],
            },
        },
        writer,  # type: ignore[arg-type]
    )
    assert executed == ["p_4k"]
    event_names = [e["event"] for e in writer.events]
    assert "phase_skipped" in event_names
    assert event_names[-1] == "run_complete"
    skipped = next(e for e in writer.events if e["event"] == "phase_skipped")
    assert skipped["payload"]["phase_name"] == "p_512"
    assert skipped["payload"]["logical_sector_size"] == 4096


async def test_runner_fails_when_all_phases_incompatible(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    async def _cool_smart(_device: str, _is_nvme: bool) -> dict[str, Any]:
        return {"temperature_c": 52}

    monkeypatch.setattr("anvil_runner.server._read_smart_sample", _cool_smart)
    monkeypatch.setattr("anvil_runner.server._read_logical_sector_size", lambda _p: 4096)

    writer = _FakeWriter()
    await _run_benchmark_stream(
        _FakeFioRunner([]),  # type: ignore[arg-type]
        {
            "run_id": "r-all-skip",
            "device_path": "/dev/nvme4n1",
            "profile": {
                "phases": [
                    {"name": "p_512", "pattern": "read", "block_size": 512, "iodepth": 1, "numjobs": 1, "runtime_s": 5},
                ],
            },
        },
        writer,  # type: ignore[arg-type]
    )
    event_names = [e["event"] for e in writer.events]
    assert event_names[-1] == "run_failed"
    assert "incompatible" in writer.events[-1]["payload"]["error"]


# ---- Queue idempotency & requeue API -----------------------------------------

async def test_queue_submit_deduplicates_duplicate_ids() -> None:
    from anvil.orchestrator import JobQueue

    q = JobQueue()
    await q.submit("run-a", "runner-1")
    await q.submit("run-a", "runner-1")
    await q.submit("run-b", "runner-1")
    lane = q._lanes["runner-1"]
    assert lane.queue.qsize() == 2
    assert lane.queue.get_nowait() == "run-a"
    assert lane.queue.get_nowait() == "run-b"


async def test_requeue_api_creates_new_queued_run(
    app_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    submitted: list[tuple[str, str | None]] = []

    class _StubQueue:
        async def submit(self, run_id: str, runner_id: str | None = None) -> None:
            submitted.append((run_id, runner_id))

    monkeypatch.setattr("anvil.api.runs.get_queue", lambda: _StubQueue())

    dev_id = str(ulid.ULID())
    run_id = str(ulid.ULID())
    async with anvil_db.session_scope() as session:
        session.add(
            Device(
                id=dev_id,
                fingerprint="fp-requeue",
                model="TEST SSD",
                serial="SN123456",
                protocol="nvme",
                sector_size_logical=512,
                sector_size_physical=512,
                is_testable=True,
                current_device_path="/dev/nvme9n1",
                runner_id="local",
            )
        )
        session.add(
            Run(
                id=run_id,
                device_id=dev_id,
                profile_name="quick",
                profile_snapshot={},
                status=RunStatus.FAILED.value,
                error_message="API restarted",
                device_path_at_run="/dev/nvme9n1",
                runner_id="local",
            )
        )

    resp = await app_client.post(f"/api/runs/{run_id}/requeue")
    assert resp.status_code == 201
    new_run = resp.json()
    assert new_run["status"] == "queued"
    assert new_run["device_id"] == dev_id
    assert new_run["profile_name"] == "quick"
    assert submitted == [(new_run["id"], "local")]

    # Non-terminal runs cannot be re-queued.
    conflict = await app_client.post(f"/api/runs/{new_run['id']}/requeue")
    assert conflict.status_code == 409


async def test_phase_skipped_persisted_and_diagnoses_completed_with_skips() -> None:
    run = Run(
        id="r-skip-diag",
        device_id="d1",
        profile_name="ezfio_comprehensive",
        profile_snapshot={},
        status=RunStatus.COMPLETE.value,
        device_path_at_run="/dev/nvme4n1",
    )
    dev = Device(
        id="d1",
        fingerprint="fp1",
        model="YMTC",
        serial="YMG9",
        protocol="nvme",
        sector_size_logical=4096,
        sector_size_physical=16384,
    )
    phases = [
        RunPhase(
            id="p0", run_id="r-skip-diag", phase_order=0, phase_name="p_512",
            pattern="read", block_size=512, iodepth=1, numjobs=1, runtime_s=5,
            status="skipped", error_message="skipped: 512 B < 4096 B",
        ),
        RunPhase(
            id="p1", run_id="r-skip-diag", phase_order=1, phase_name="p_4k",
            pattern="read", block_size=4096, iodepth=1, numjobs=1, runtime_s=5,
            status="complete",
        ),
    ]
    diag = diagnose_run(run, dev, phases, [55.0])
    assert diag["category"] == "completed_with_skips"
    assert diag["skipped_phase_count"] == 1
    assert diag["device_sector_format"] == "4Kn"
