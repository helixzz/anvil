from __future__ import annotations

import csv
import io
import re
from datetime import UTC, datetime, timedelta

import ulid
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import HTMLResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from anvil.api import require_bearer
from anvil.auth import Principal, require_admin, require_operator, resolve_principal
from anvil.db import get_session
from anvil.diagnostics import (
    check_profile_compatibility,
    diagnose_run,
    find_failed_phase,
    infer_phase_status,
)
from anvil.models import LOCAL_RUNNER_ID, Device, Run, RunMetric, RunPhase, RunStatus
from anvil.orchestrator import audit, get_queue
from anvil.profiles import Profile, get_profile, list_profiles
from anvil.profiles.snia import RoundObservation, evaluate_steady_state
from anvil.reports import render_run_html, render_run_json_bundle
from anvil.schemas import MetricPoint, ProfileOut, RunCreate, RunOut
from anvil.shares import generate_slug

router = APIRouter(prefix="/runs", tags=["runs"], dependencies=[Depends(require_bearer)])


@router.get("/profiles", response_model=list[ProfileOut])
async def profiles() -> list[ProfileOut]:
    return [ProfileOut(**p.as_dict()) for p in list_profiles()]


@router.get("")
async def list_runs(
    session: AsyncSession = Depends(get_session),
    offset: int = 0,
    limit: int = 50,
    status: str | None = None,
    device_id: str | None = None,
    profile_name: str | None = None,
) -> dict:
    from sqlalchemy import func as sql_func

    base = select(Run).options(selectinload(Run.device), selectinload(Run.phases))
    if status:
        base = base.where(Run.status == status)
    if device_id:
        base = base.where(Run.device_id == device_id)
    if profile_name:
        base = base.where(Run.profile_name == profile_name)

    total = (await session.execute(
        select(sql_func.count()).select_from(base.subquery())
    )).scalar_one()

    rows = (await session.execute(
        base.order_by(Run.queued_at.desc()).offset(offset).limit(limit)
    )).scalars()

    items: list[dict] = []
    for run in rows:
        device = run.device
        failed_phase_name: str | None = None
        if run.status in (RunStatus.FAILED.value, RunStatus.ABORTED.value):
            fp = find_failed_phase(run.phases, run.status)
            if fp is not None:
                failed_phase_name = fp.phase_name
        skipped_phase_count = sum(1 for p in run.phases if p.status == "skipped")
        items.append({
            "id": run.id,
            "device_id": run.device_id,
            "device_model": device.model if device else "?",
            "device_serial": device.serial if device else "?",
            "runner_id": run.runner_id,
            "profile_name": run.profile_name,
            "status": run.status,
            "queued_at": run.queued_at.isoformat() if run.queued_at else None,
            "started_at": run.started_at.isoformat() if run.started_at else None,
            "finished_at": run.finished_at.isoformat() if run.finished_at else None,
            "error_message": run.error_message,
            "failed_phase_name": failed_phase_name,
            "skipped_phase_count": skipped_phase_count,
        })

    return {"items": items, "total": total, "offset": offset, "limit": limit}


@router.post("", response_model=RunOut, status_code=status.HTTP_201_CREATED,
              dependencies=[Depends(require_operator)])
async def create_run(
    payload: RunCreate, session: AsyncSession = Depends(get_session)
) -> Run:
    device = await session.get(Device, payload.device_id)
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")

    profile = get_profile(payload.profile_name)
    if profile is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown profile")

    if not device.is_testable:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Device is not testable: {device.exclusion_reason or 'unknown reason'}",
        )

    if profile.destructive:
        supplied = (payload.confirm_serial_last6 or "").strip().lower()
        expected = device.serial.strip().lower()[-6:]
        if not expected or supplied != expected:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Destructive run requires last-6 of device serial for confirmation",
            )

    device_path = device.current_device_path
    if not device_path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Device has no current path; rescan before running",
        )

    run = Run(
        id=str(ulid.ULID()),
        device_id=device.id,
        profile_name=profile.name,
        profile_snapshot=profile.as_dict(),
        status=RunStatus.QUEUED.value,
        device_path_at_run=device_path,
        runner_id=device.runner_id or LOCAL_RUNNER_ID,
    )
    session.add(run)
    await session.commit()
    await session.refresh(run, ["phases"])

    await audit(
        actor="api",
        action="run_queued",
        target=run.id,
        details={"device_id": device.id, "profile": profile.name},
    )

    await get_queue().submit(run.id, run.runner_id)
    return run


MAX_BATCH_RUNS = 2000


class BatchRunRequest(BaseModel):
    device_ids: list[str] = Field(min_length=1, max_length=500)
    profile_names: list[str] = Field(min_length=1, max_length=50)
    repeat: int = Field(default=1, ge=1, le=100)
    confirm_serial: dict[str, str] = Field(default_factory=dict)


@router.post("/batch", dependencies=[Depends(require_operator)])
async def batch_create_runs(
    payload: BatchRunRequest,
    session: AsyncSession = Depends(get_session),
) -> dict:
    """Create `repeat` runs for every device x profile combination.

    Returns the list of created run IDs plus a `skipped` list for any
    combination that was rejected (device not testable, unknown profile,
    missing serial confirmation for destructive profile).

    Runs are queued round by round: every device x profile combination
    once, then the whole set again. On a host (which executes serially)
    this spreads the repeats of one drive apart instead of running them
    back to back, and an interrupted batch leaves complete rounds.
    """
    device_ids = list(dict.fromkeys(payload.device_ids))
    profile_names = list(dict.fromkeys(payload.profile_names))
    total = len(device_ids) * len(profile_names) * payload.repeat
    if total > MAX_BATCH_RUNS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Batch would create {total} runs; the limit is {MAX_BATCH_RUNS} per request",
        )

    combos: list[tuple[Device, Profile]] = []
    skipped: list[dict] = []

    for device_id in device_ids:
        device = await session.get(Device, device_id)
        if device is None:
            for pn in profile_names:
                skipped.append({"device_id": device_id, "profile_name": pn, "reason": "device not found"})
            continue
        if not device.is_testable:
            for pn in profile_names:
                skipped.append({"device_id": device_id, "profile_name": pn, "reason": device.exclusion_reason or "not testable"})
            continue
        if not device.current_device_path:
            for pn in profile_names:
                skipped.append({"device_id": device_id, "profile_name": pn, "reason": "no current device path"})
            continue

        for profile_name in profile_names:
            profile = get_profile(profile_name)
            if profile is None:
                skipped.append({"device_id": device_id, "profile_name": profile_name, "reason": "unknown profile"})
                continue

            if profile.destructive:
                supplied = (payload.confirm_serial.get(device_id, "")).strip().lower()
                expected = device.serial.strip().lower()[-6:]
                if not expected or supplied != expected:
                    skipped.append({"device_id": device_id, "profile_name": profile_name, "reason": "destructive: serial confirmation required"})
                    continue

            combos.append((device, profile))

    created: list[tuple[str, str]] = []
    warnings: list[dict] = []
    for device, profile in combos:
        for w in check_profile_compatibility(device, profile):
            warnings.append({
                "device_id": device.id,
                "device_serial": device.serial,
                "profile_name": profile.name,
                **w,
            })
    queued_at = datetime.now(UTC)
    for _round in range(payload.repeat):
        for device, profile in combos:
            # Strictly increasing timestamps keep the queue order stable
            # when it is rebuilt from the database after an API restart.
            queued_at += timedelta(microseconds=1)
            run = Run(
                id=str(ulid.ULID()),
                device_id=device.id,
                profile_name=profile.name,
                profile_snapshot=profile.as_dict(),
                status=RunStatus.QUEUED.value,
                queued_at=queued_at,
                device_path_at_run=device.current_device_path or "",
                runner_id=device.runner_id or LOCAL_RUNNER_ID,
            )
            session.add(run)
            created.append((run.id, run.runner_id))

    await session.commit()

    for run_id, run_runner_id in created:
        await get_queue().submit(run_id, run_runner_id)
        await audit(
            actor="api",
            action="run_queued",
            target=run_id,
            details={"batch": True},
        )

    return {
        "created": len(created),
        "repeat": payload.repeat,
        "run_ids": [rid for rid, _ in created],
        "skipped": skipped,
        "warnings": warnings,
    }


@router.post("/{run_id}/abort", dependencies=[Depends(require_operator)])
async def abort_run(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> dict[str, str]:
    run = await session.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    if run.status in (RunStatus.COMPLETE.value, RunStatus.FAILED.value, RunStatus.ABORTED.value):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Run already in terminal status: {run.status}",
        )
    if run.status == RunStatus.QUEUED.value and run_id not in get_queue().running_run_ids.values():
        # Not started yet: cancel it in place. The lane worker skips any
        # run that is no longer queued when it reaches it.
        run.status = RunStatus.ABORTED.value
        run.error_message = "cancelled before start"
        run.finished_at = datetime.now(UTC)
        await session.commit()
        result = "aborted_queued"
    else:
        result = await get_queue().abort(run_id)
    await audit(actor="api", action="run_aborted", target=run_id, details={"result": result})
    return {"run_id": run_id, "result": result}


class RequeueRequest(BaseModel):
    confirm_serial_last6: str | None = None


@router.post("/{run_id}/requeue", response_model=RunOut, status_code=status.HTTP_201_CREATED,
              dependencies=[Depends(require_operator)])
async def requeue_run(
    run_id: str,
    payload: RequeueRequest | None = None,
    session: AsyncSession = Depends(get_session),
) -> Run:
    """Create a fresh queued run copying the device/profile/runner of a failed or aborted run."""
    old_run = await session.get(Run, run_id)
    if old_run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    if old_run.status not in (RunStatus.FAILED.value, RunStatus.ABORTED.value):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only failed or aborted runs can be re-queued (got {old_run.status})",
        )
    device = await session.get(Device, old_run.device_id)
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")
    if not device.is_testable:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Device is not testable: {device.exclusion_reason or 'unknown reason'}",
        )
    if not device.current_device_path:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Device has no current path; rescan before running",
        )
    profile = get_profile(old_run.profile_name)
    if profile is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown profile")
    if profile.destructive:
        supplied = ((payload.confirm_serial_last6 if payload else None) or "").strip().lower()
        expected = device.serial.strip().lower()[-6:]
        if not expected or supplied != expected:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Destructive run requires last-6 of device serial for confirmation",
            )

    new_run = Run(
        id=str(ulid.ULID()),
        device_id=device.id,
        profile_name=profile.name,
        profile_snapshot=profile.as_dict(),
        status=RunStatus.QUEUED.value,
        device_path_at_run=device.current_device_path,
        runner_id=device.runner_id or old_run.runner_id or LOCAL_RUNNER_ID,
    )
    session.add(new_run)
    await session.commit()
    await session.refresh(new_run, ["phases"])

    await audit(
        actor="api",
        action="run_requeued",
        target=new_run.id,
        details={"source_run_id": old_run.id, "device_id": device.id, "profile": profile.name},
    )
    await get_queue().submit(new_run.id, new_run.runner_id)
    return new_run


@router.get("/{run_id}", response_model=RunOut)
async def get_run(run_id: str, session: AsyncSession = Depends(get_session)) -> RunOut:
    stmt = (
        select(Run)
        .options(selectinload(Run.phases), selectinload(Run.device))
        .where(Run.id == run_id)
    )
    result = await session.execute(stmt)
    run = result.scalar_one_or_none()
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    temp_rows = (
        await session.execute(
            select(RunMetric.value).where(
                RunMetric.run_id == run_id,
                RunMetric.metric_name == "temperature_c",
            )
        )
    ).scalars().all()
    diag = diagnose_run(run, run.device, run.phases, temp_rows)
    out = RunOut.model_validate(run)
    out.diagnostics = diag
    for p_out, p_orm in zip(out.phases, sorted(run.phases, key=lambda x: x.phase_order), strict=False):
        p_out.status = infer_phase_status(p_orm, run.status)
    return out


@router.get("/{run_id}/timeseries", response_model=list[MetricPoint])
async def get_timeseries(
    run_id: str,
    metric: str | None = None,
    session: AsyncSession = Depends(get_session),
) -> list[MetricPoint]:
    run = await session.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    stmt = select(RunMetric).where(RunMetric.run_id == run_id)
    if metric:
        stmt = stmt.where(RunMetric.metric_name == metric)
    stmt = stmt.order_by(RunMetric.ts.asc())
    result = await session.execute(stmt)
    return [
        MetricPoint(ts=m.ts, metric_name=m.metric_name, value=m.value)
        for m in result.scalars()
    ]


@router.get("/{run_id}/phases")
async def get_run_phases(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> list[dict]:
    """Compact phase summary with timing info, used by the UI to annotate charts."""
    run = await session.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    result = await session.execute(
        select(RunPhase)
        .where(RunPhase.run_id == run_id)
        .order_by(RunPhase.phase_order.asc())
    )
    out: list[dict] = []
    for p in result.scalars():
        out.append(
            {
                "id": p.id,
                "phase_order": p.phase_order,
                "phase_name": p.phase_name,
                "pattern": p.pattern,
                "block_size": p.block_size,
                "iodepth": p.iodepth,
                "numjobs": p.numjobs,
                "rwmix_write_pct": p.rwmix_write_pct,
                "runtime_s": p.runtime_s,
                "status": infer_phase_status(p, run.status),
                "exit_code": p.exit_code,
                "error_message": p.error_message,
                "stderr": p.stderr,
                "fio_jobfile": p.fio_jobfile,
                "started_at": p.started_at,
                "finished_at": p.finished_at,
                "read_iops": p.read_iops,
                "read_bw_bytes": p.read_bw_bytes,
                "read_clat_mean_ns": p.read_clat_mean_ns,
                "read_clat_p99_ns": p.read_clat_p99_ns,
                "read_clat_p9999_ns": p.read_clat_p9999_ns,
                "write_iops": p.write_iops,
                "write_bw_bytes": p.write_bw_bytes,
                "write_clat_mean_ns": p.write_clat_mean_ns,
                "write_clat_p99_ns": p.write_clat_p99_ns,
                "write_clat_p9999_ns": p.write_clat_p9999_ns,
            }
        )
    return out


def _extract_clat_bins(fio_result: dict | None) -> dict[str, list[tuple[int, int]]]:
    """Return {"read": [(bin_ns, count), ...], "write": [...]} from a fio json+ result.

    fio's json+ output nests latency bins at jobs[].read.clat_ns.bins as a
    {bin_ns_str: count} dict. We aggregate across every job in the result to
    handle numjobs > 1 runs where each job reports its own histogram.
    """
    out: dict[str, list[tuple[int, int]]] = {"read": [], "write": []}
    if not fio_result:
        return out
    jobs = fio_result.get("jobs") or []
    agg: dict[str, dict[int, int]] = {"read": {}, "write": {}}
    for job in jobs:
        for direction in ("read", "write"):
            section = job.get(direction)
            if not isinstance(section, dict):
                continue
            clat = section.get("clat_ns")
            if not isinstance(clat, dict):
                continue
            bins = clat.get("bins")
            if not isinstance(bins, dict):
                continue
            for k, v in bins.items():
                try:
                    bin_ns = int(k)
                    count = int(v)
                except (TypeError, ValueError):
                    continue
                if count <= 0:
                    continue
                agg[direction][bin_ns] = agg[direction].get(bin_ns, 0) + count
    for d in ("read", "write"):
        out[d] = sorted(agg[d].items(), key=lambda kv: kv[0])
    return out


@router.get("/{run_id}/phases/{phase_id}/histogram")
async def get_phase_histogram(
    run_id: str,
    phase_id: str,
    session: AsyncSession = Depends(get_session),
) -> dict:
    """Latency histogram + exceedance CDF for one phase, derived from fio json+ bins."""
    phase = await session.get(RunPhase, phase_id)
    if phase is None or phase.run_id != run_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Phase not found")
    bins = _extract_clat_bins(phase.fio_result)

    directions: dict[str, dict] = {}
    for direction, arr in bins.items():
        if not arr:
            continue
        total = sum(c for _, c in arr)
        if total <= 0:
            continue
        histogram = [{"bin_ns": b, "count": c} for b, c in arr]
        running = 0
        cdf: list[dict] = []
        for b, c in arr:
            running += c
            cdf.append(
                {
                    "bin_ns": b,
                    "cdf": running / total,
                    "exceedance": max(0.0, 1.0 - running / total),
                }
            )
        directions[direction] = {
            "total_ios": total,
            "histogram": histogram,
            "cdf": cdf,
        }

    return {
        "run_id": run_id,
        "phase_id": phase_id,
        "phase_name": phase.phase_name,
        "directions": directions,
    }


_SNIA_PHASE_RE = re.compile(r"^snia_r(\d+)_bs([^_]+)_w(\d+)$")


@router.get("/{run_id}/snia-analysis")
async def get_snia_analysis(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> dict:
    """Fit SNIA-PTS steady-state math over a run's round-structured phases.

    Groups completed phases by round index parsed from the phase name
    (snia_r<N>_bs<BS>_w<WPCT>), extracts the 4 KiB 100% write IOPS per
    round as the SNIA canonical convergence metric, and returns both the
    per-round raw data (every cell in the matrix) and the
    `evaluate_steady_state` output. Works for the static snia_quick_pts
    profile; later adaptive SNIA profiles can emit the same phase-name
    shape and light this up automatically.
    """
    run = await session.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")

    result = await session.execute(
        select(RunPhase)
        .where(RunPhase.run_id == run_id)
        .order_by(RunPhase.phase_order.asc())
    )
    by_round: dict[int, list[dict]] = {}
    for p in result.scalars():
        m = _SNIA_PHASE_RE.match(p.phase_name)
        if not m:
            continue
        rnd = int(m.group(1))
        bs_label = m.group(2)
        wpct = int(m.group(3))
        cell = {
            "phase_id": p.id,
            "phase_name": p.phase_name,
            "block_size_label": bs_label,
            "rwmix_write_pct": wpct,
            "iodepth": p.iodepth,
            "numjobs": p.numjobs,
            "runtime_s": p.runtime_s,
            "read_iops": p.read_iops,
            "write_iops": p.write_iops,
            "read_bw_bytes": p.read_bw_bytes,
            "write_bw_bytes": p.write_bw_bytes,
            "read_clat_p99_ns": p.read_clat_p99_ns,
            "write_clat_p99_ns": p.write_clat_p99_ns,
        }
        by_round.setdefault(rnd, []).append(cell)

    rounds_summary: list[dict] = []
    observations: list[RoundObservation] = []
    for rnd in sorted(by_round.keys()):
        cells = by_round[rnd]
        canonical = next(
            (c for c in cells if c["block_size_label"] == "4k" and c["rwmix_write_pct"] == 100),
            None,
        )
        metric_value = canonical["write_iops"] if canonical else None
        rounds_summary.append(
            {
                "round_idx": rnd,
                "cells": cells,
                "canonical_4k_100w_iops": metric_value,
            }
        )
        if metric_value is not None:
            observations.append(RoundObservation(round_idx=rnd, metric=float(metric_value)))

    ss = evaluate_steady_state(observations)
    return {
        "run_id": run_id,
        "profile": run.profile_name,
        "rounds": rounds_summary,
        "steady_state": {
            "steady": ss.steady,
            "reason": ss.reason,
            "rounds_observed": ss.rounds_observed,
            "window": ss.window,
            "window_mean": ss.window_mean,
            "window_range": ss.window_range,
            "range_limit": ss.range_limit,
            "range_ok": ss.range_ok,
            "slope_per_round": ss.slope_per_round,
            "slope_across_window": ss.slope_across_window,
            "slope_limit": ss.slope_limit,
            "slope_ok": ss.slope_ok,
        },
    }


async def _assemble_export(
    run_id: str, session: AsyncSession
) -> tuple[dict, list[dict], list[dict], dict | None]:
    stmt = select(Run).options(selectinload(Run.phases)).where(Run.id == run_id)
    run = (await session.execute(stmt)).scalar_one_or_none()
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    run_dict = {
        "id": run.id,
        "device_id": run.device_id,
        "profile_name": run.profile_name,
        "status": run.status,
        "queued_at": run.queued_at,
        "started_at": run.started_at,
        "finished_at": run.finished_at,
        "error_message": run.error_message,
        "device_path_at_run": run.device_path_at_run,
        "host_system": run.host_system,
        "smart_before": run.smart_before,
        "smart_after": run.smart_after,
    }
    phases = [
        {
            "id": p.id,
            "phase_order": p.phase_order,
            "phase_name": p.phase_name,
            "pattern": p.pattern,
            "block_size": p.block_size,
            "iodepth": p.iodepth,
            "numjobs": p.numjobs,
            "runtime_s": p.runtime_s,
            "status": infer_phase_status(p, run.status),
            "exit_code": p.exit_code,
            "error_message": p.error_message,
            "stderr": p.stderr,
            "started_at": p.started_at,
            "finished_at": p.finished_at,
            "read_iops": p.read_iops,
            "read_bw_bytes": p.read_bw_bytes,
            "read_clat_mean_ns": p.read_clat_mean_ns,
            "read_clat_p99_ns": p.read_clat_p99_ns,
            "read_clat_p9999_ns": p.read_clat_p9999_ns,
            "write_iops": p.write_iops,
            "write_bw_bytes": p.write_bw_bytes,
            "write_clat_mean_ns": p.write_clat_mean_ns,
            "write_clat_p99_ns": p.write_clat_p99_ns,
        }
        for p in sorted(run.phases, key=lambda x: x.phase_order)
    ]
    ts_rows = (
        await session.execute(
            select(RunMetric).where(RunMetric.run_id == run_id).order_by(RunMetric.ts.asc())
        )
    ).scalars()
    timeseries = [
        {"ts": m.ts.isoformat(), "metric_name": m.metric_name, "value": m.value}
        for m in ts_rows
    ]
    device = None
    dev = await session.get(Device, run.device_id)
    if dev is not None:
        device = {
            "id": dev.id,
            "model": dev.model,
            "serial": dev.serial,
            "firmware": dev.firmware,
            "vendor": dev.vendor,
            "protocol": dev.protocol,
            "capacity_bytes": dev.capacity_bytes,
            "sector_size_logical": dev.sector_size_logical,
            "sector_size_physical": dev.sector_size_physical,
            "pcie": (dev.metadata_json or {}).get("pcie"),
        }
    temp_values = [
        float(m["value"])
        for m in timeseries
        if m.get("metric_name") == "temperature_c"
    ]
    run_dict["diagnostics"] = diagnose_run(run, dev, run.phases, temp_values)
    return run_dict, phases, timeseries, device


@router.get("/{run_id}/export.html", response_class=HTMLResponse)
async def export_run_html(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> HTMLResponse:
    """Self-contained, printable HTML report for one run. Zero JS."""
    run_dict, phases, timeseries, device = await _assemble_export(run_id, session)
    html = render_run_html(
        run=run_dict, phases=phases, timeseries=timeseries, device=device,
    )
    return HTMLResponse(
        content=html,
        headers={
            "Content-Disposition": f'inline; filename="anvil-run-{run_id}.html"',
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": (
                "default-src 'none'; style-src 'unsafe-inline'; img-src data:; "
                "font-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
            ),
        },
    )


@router.get("/{run_id}/export.json")
async def export_run_json(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> Response:
    """Lossless JSON bundle of every persisted artefact for one run."""
    run_dict, phases, timeseries, device = await _assemble_export(run_id, session)
    payload = render_run_json_bundle(
        run=run_dict, phases=phases, timeseries=timeseries, device=device,
    )
    return Response(
        content=payload,
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="anvil-run-{run_id}.json"',
        },
    )


@router.get("/{run_id}/export.csv")
async def export_run_csv(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> Response:
    """CSV export: one row per phase, all metrics as columns.

    The first row contains run-level metadata (id, profile, status,
    device model/serial, timestamps); subsequent rows are per-phase
    metrics. Excel-compatible: starts with UTF-8 BOM (\\ufeff) and
    uses CRLF line endings.
    """
    run_dict, phases, _timeseries, device = await _assemble_export(run_id, session)

    fields = [
        "phase_order", "phase_name", "pattern", "block_size", "iodepth",
        "numjobs", "rwmix_write_pct", "runtime_s",
        "read_iops", "write_iops",
        "read_bw_bytes", "write_bw_bytes",
        "read_clat_mean_ns", "read_clat_p99_ns", "read_clat_p9999_ns",
        "write_clat_mean_ns", "write_clat_p99_ns",
    ]

    buf = io.StringIO(newline="")
    buf.write("\ufeff")
    writer = csv.DictWriter(buf, fieldnames=fields, extrasaction="ignore", lineterminator="\r\n")

    meta = {
        "phase_order": "run_id",
        "phase_name": run_dict.get("id", ""),
        "pattern": run_dict.get("profile_name", ""),
        "block_size": run_dict.get("status", ""),
        "iodepth": run_dict.get("started_at", "") or "",
        "numjobs": run_dict.get("finished_at", "") or "",
    }
    if device:
        meta["rwmix_write_pct"] = device.get("model", "")
        meta["runtime_s"] = device.get("serial", "")

    writer.writerow(meta)
    writer.writeheader()
    for p in phases:
        row = {k: p.get(k, "") for k in fields}
        writer.writerow(row)

    return Response(
        content=buf.getvalue().encode("utf-8-sig"),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="anvil-run-{run_id}.csv"',
        },
    )


@router.get("/{run_id}/share")
async def get_run_share(
    run_id: str,
    session: AsyncSession = Depends(get_session),
    principal: Principal = Depends(resolve_principal),
) -> dict:
    run = await session.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    if principal.has_role("operator"):
        return {"run_id": run.id, "share_slug": run.share_slug, "is_shared": run.share_slug is not None}
    return {"run_id": run.id, "is_shared": run.share_slug is not None}


@router.post("/{run_id}/share", dependencies=[Depends(require_operator)])
async def create_run_share(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> dict:
    run = await session.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    run.share_slug = generate_slug()
    await session.commit()
    return {"run_id": run.id, "share_slug": run.share_slug}


@router.delete("/{run_id}/share", dependencies=[Depends(require_operator)])
async def revoke_run_share(
    run_id: str, session: AsyncSession = Depends(get_session)
) -> dict:
    run = await session.get(Run, run_id)
    if run is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    run.share_slug = None
    await session.commit()
    return {"run_id": run.id, "share_slug": None}


class BatchDeleteRequest(BaseModel):
    run_ids: list[str] = Field(min_length=1, max_length=200)


@router.delete("/batch", dependencies=[Depends(require_admin)])
async def batch_delete_runs(
    body: BatchDeleteRequest, session: AsyncSession = Depends(get_session)
) -> dict:
    stmt = select(Run).where(Run.id.in_(body.run_ids))
    rows = (await session.execute(stmt)).scalars().all()
    deleted = 0
    for row in rows:
        await session.delete(row)
        deleted += 1
    await session.commit()
    return {"deleted": deleted, "requested": len(body.run_ids)}
