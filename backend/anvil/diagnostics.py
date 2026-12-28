"""Pure diagnostics helpers for explaining run failures inside the UI.

Works for both newly captured runs (which persist per-phase `status`,
`exit_code`, `error_message`, and `stderr`) and historical runs recorded
before those columns existed (inferring the failing phase from `started_at`
without `finished_at` and inspecting device sector size, SMART health logs,
and sampled temperatures).
"""
from __future__ import annotations

from collections.abc import Iterable, Sequence
from typing import Any

# Mirror runner/anvil_runner/server.py thermal protection constants so the UI
# can tell at a glance whether a failed run was close to thermal abort.
THERMAL_ABORT_THRESHOLD_C = 75
THERMAL_ABORT_CONSECUTIVE = 6


def _extract_nvme_health(smart: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(smart, dict):
        return {}
    smartctl = smart.get("smartctl")
    if isinstance(smartctl, dict):
        log = smartctl.get("nvme_smart_health_information_log")
        if isinstance(log, dict):
            return log
    nvme_log = smart.get("nvme_smart_log")
    if isinstance(nvme_log, dict):
        return nvme_log
    return {}


def _extract_sector_size_logical(
    device: Any | None, smart_before: dict[str, Any] | None
) -> int | None:
    if device is not None and getattr(device, "sector_size_logical", None):
        return int(device.sector_size_logical)
    if isinstance(smart_before, dict):
        smartctl = smart_before.get("smartctl")
        if isinstance(smartctl, dict):
            lbs = smartctl.get("logical_block_size")
            if isinstance(lbs, int) and lbs > 0:
                return lbs
            for ns in smartctl.get("nvme_namespaces") or []:
                if isinstance(ns, dict) and isinstance(ns.get("formatted_lba_size"), int):
                    return ns["formatted_lba_size"]
    return None


def _extract_sector_size_physical(
    device: Any | None, smart_before: dict[str, Any] | None
) -> int | None:
    if device is not None and getattr(device, "sector_size_physical", None):
        return int(device.sector_size_physical)
    return None


def classify_sector_format(
    logical_sector_size: int | None, physical_sector_size: int | None
) -> str | None:
    """Classify a drive's sector format as 4Kn, 512e, or 512n."""
    if not logical_sector_size or logical_sector_size <= 0:
        return None
    phys = physical_sector_size if physical_sector_size and physical_sector_size > 0 else logical_sector_size
    if logical_sector_size == 4096:
        return "4Kn"
    if logical_sector_size == 512 and phys > 512:
        return "512e"
    if logical_sector_size == 512 and phys == 512:
        return "512n"
    if phys != logical_sector_size:
        return f"{logical_sector_size}e/{phys}"
    return f"{logical_sector_size}n"


def infer_phase_status(phase: Any, run_status: str) -> str:
    """Return an effective status for a phase, covering legacy rows where
    `phase.status` is NULL."""
    explicit = getattr(phase, "status", None)
    if explicit:
        return explicit
    finished_at = getattr(phase, "finished_at", None)
    started_at = getattr(phase, "started_at", None)
    if finished_at is not None:
        return "complete"
    if started_at is not None:
        if run_status == "failed":
            return "failed"
        if run_status == "aborted":
            return "aborted"
        return "running"
    return "pending"


def find_failed_phase(phases: Sequence[Any], run_status: str) -> Any | None:
    """Find the phase that failed or was interrupted during a non-complete run."""
    ordered = sorted(phases, key=lambda p: p.phase_order)
    for p in ordered:
        if getattr(p, "status", None) == "failed":
            return p
    if run_status == "failed":
        for p in ordered:
            if p.started_at is not None and p.finished_at is None:
                return p
    if run_status == "aborted":
        for p in ordered:
            if getattr(p, "status", None) == "aborted":
                return p
        for p in ordered:
            if p.started_at is not None and p.finished_at is None:
                return p
    return None


def build_thermal_summary(
    temp_values: Iterable[float],
    *,
    run_status: str,
    error_message: str | None,
    smart_before: dict[str, Any] | None = None,
    smart_after: dict[str, Any] | None = None,
) -> dict[str, Any]:
    vals = [float(v) for v in temp_values]
    before_health = _extract_nvme_health(smart_before)
    after_health = _extract_nvme_health(smart_after)
    err = error_message or ""
    triggered = run_status == "aborted" and err.startswith("thermal_abort")
    return {
        "threshold_c": THERMAL_ABORT_THRESHOLD_C,
        "consecutive_samples_required": THERMAL_ABORT_CONSECUTIVE,
        "triggered": triggered,
        "sample_count": len(vals),
        "min_temp_c": round(min(vals), 1) if vals else None,
        "max_temp_c": round(max(vals), 1) if vals else None,
        "avg_temp_c": round(sum(vals) / len(vals), 1) if vals else None,
        "warning_temp_time_before": before_health.get("warning_temp_time"),
        "warning_temp_time_after": after_health.get("warning_temp_time"),
        "critical_comp_time_before": before_health.get("critical_comp_time"),
        "critical_comp_time_after": after_health.get("critical_comp_time"),
    }


def _phase_snapshot(phase: Any, run_status: str) -> dict[str, Any]:
    return {
        "id": phase.id,
        "phase_order": phase.phase_order,
        "phase_name": phase.phase_name,
        "status": infer_phase_status(phase, run_status),
        "pattern": phase.pattern,
        "block_size": phase.block_size,
        "iodepth": phase.iodepth,
        "numjobs": phase.numjobs,
        "runtime_s": phase.runtime_s,
        "exit_code": getattr(phase, "exit_code", None),
        "error_message": getattr(phase, "error_message", None),
        "stderr": getattr(phase, "stderr", None),
        "fio_jobfile": getattr(phase, "fio_jobfile", None),
    }


def _sector_mismatch_reason(
    block_size: int | None, logical_sector_size: int | None
) -> bool:
    if not block_size or not logical_sector_size:
        return False
    return block_size < logical_sector_size or block_size % logical_sector_size != 0


def diagnose_run(
    run: Any,
    device: Any | None,
    phases: Sequence[Any],
    temp_values: Iterable[float],
) -> dict[str, Any]:
    """Produce a structured diagnostic report for any run."""
    run_status = run.status
    err = (run.error_message or "").strip()
    logical_sec = _extract_sector_size_logical(device, getattr(run, "smart_before", None))
    physical_sec = _extract_sector_size_physical(device, getattr(run, "smart_before", None))
    sector_fmt = classify_sector_format(logical_sec, physical_sec)
    thermal = build_thermal_summary(
        temp_values,
        run_status=run_status,
        error_message=err,
        smart_before=getattr(run, "smart_before", None),
        smart_after=getattr(run, "smart_after", None),
    )
    failed_phase_obj = find_failed_phase(phases, run_status)
    failed_phase = (
        _phase_snapshot(failed_phase_obj, run_status) if failed_phase_obj is not None else None
    )
    skipped_phases = [
        {
            "phase_order": p.phase_order,
            "phase_name": p.phase_name,
            "block_size": p.block_size,
            "message": getattr(p, "error_message", None),
        }
        for p in sorted(phases, key=lambda x: x.phase_order)
        if getattr(p, "status", None) == "skipped"
    ]

    category: str | None = None
    summary: str | None = None
    hint: str | None = None

    if run_status == "complete" and skipped_phases:
        category = "completed_with_skips"
        fmt_label = sector_fmt or f"{logical_sec} B"
        summary = (
            f"Completed with {len(skipped_phases)} phase(s) skipped due to "
            f"{fmt_label} sector compatibility under O_DIRECT."
        )
        hint = (
            "Skipped phases keep NULL metrics so they do not skew comparisons or "
            "fabricate smaller-than-sector results."
        )
    elif run_status == "aborted":
        if thermal["triggered"]:
            category = "thermal_abort"
            summary = err or (
                f"thermal_abort: temperature ≥ {THERMAL_ABORT_THRESHOLD_C} °C "
                f"for {THERMAL_ABORT_CONSECUTIVE} consecutive SMART samples"
            )
            hint = (
                "Drive reached the thermal safety threshold and was stopped automatically. "
                "Improve airflow/cooling or allow cool-down between runs."
            )
        else:
            category = "user_abort"
            summary = err or "Run was aborted."
            hint = None
    elif run_status == "failed":
        bs = failed_phase_obj.block_size if failed_phase_obj is not None else None
        phase_err = (getattr(failed_phase_obj, "error_message", None) or "").strip()
        phase_stderr = (getattr(failed_phase_obj, "stderr", None) or "").strip()
        combined_err = f"{err}\n{phase_err}\n{phase_stderr}".lower()

        if _sector_mismatch_reason(bs, logical_sec):
            category = "sector_size_mismatch"
            phase_label = (
                f"#{failed_phase_obj.phase_order} {failed_phase_obj.phase_name}"
                if failed_phase_obj is not None
                else "phase"
            )
            detail_tag = ""
            if "invalid argument" in combined_err or "err=22" in combined_err:
                detail_tag = " (fio EINVAL / Invalid argument)"
            summary = (
                f"Phase {phase_label} requested {bs} B block size on a "
                f"{logical_sec} B logical-sector drive with O_DIRECT{detail_tag}."
            )
            hint = (
                f"Linux O_DIRECT (direct=1) requires block size to be a multiple of the "
                f"device logical block size ({logical_sec} B). Reformat the namespace to "
                f"512 B LBA if supported, or choose a profile whose block sizes are ≥ {logical_sec} B."
            )
        elif "runner read timeout" in err.lower():
            category = "runner_timeout"
            summary = err
            hint = (
                "The API stopped receiving events from the runner. Check runner host "
                "connectivity, system logs (dmesg), and whether the drive hung."
            )
        elif "api restarted" in err.lower():
            category = "api_restart"
            summary = err
            hint = "Re-queue the run to execute it again."
        elif failed_phase_obj is not None:
            category = "phase_failed"
            summary = phase_err or err or f"Phase #{failed_phase_obj.phase_order} {failed_phase_obj.phase_name} failed."
            if "invalid argument" in combined_err or "err=22" in combined_err:
                hint = (
                    "fio returned EINVAL (Invalid argument). Check the phase block size against "
                    "the device logical sector size, io_uring support, and jobfile parameters."
                )
            elif not phase_stderr and err == "phase failed":
                hint = (
                    "This run was recorded before per-phase stderr capture was enabled. "
                    "Re-running with an updated runner will capture the exact fio error output."
                )
        else:
            category = "failed"
            summary = err or "Run failed."

    return {
        "category": category,
        "summary": summary,
        "hint": hint,
        "thermal": thermal,
        "failed_phase": failed_phase,
        "skipped_phases": skipped_phases,
        "skipped_phase_count": len(skipped_phases),
        "device_sector_size_logical": logical_sec,
        "device_sector_size_physical": physical_sec,
        "device_sector_format": sector_fmt,
    }


def check_profile_compatibility(device: Any, profile: Any) -> list[dict[str, Any]]:
    """Return pre-flight compatibility notices for a device x profile pair.

    Distinguishes:
    - Logical sector mismatch (e.g. 4Kn vs 512 B/1 KiB/2 KiB): runner skips
      incompatible phases under O_DIRECT (severity=warning; error if all skip).
    - Physical sector alignment (e.g. 512e 512/4096 or 512/16384): runnable
      under O_DIRECT, but sub-physical writes incur RMW overhead (severity=info).
    """
    warnings: list[dict[str, Any]] = []
    logical_sec = getattr(device, "sector_size_logical", None)
    physical_sec = getattr(device, "sector_size_physical", None)
    if not isinstance(logical_sec, int) or logical_sec <= 0:
        return warnings

    phases = list(getattr(profile, "phases", ()))
    sector_fmt = classify_sector_format(logical_sec, physical_sec)

    incompatible = [
        p for p in phases
        if _sector_mismatch_reason(p.block_size, logical_sec)
    ]
    if incompatible:
        min_bs = min(p.block_size for p in incompatible)
        all_incompatible = len(incompatible) == len(phases) and len(phases) > 0
        warnings.append({
            "code": "sector_size_mismatch",
            "severity": "error" if all_incompatible else "warning",
            "sector_format": sector_fmt,
            "logical_sector_size": logical_sec,
            "physical_sector_size": physical_sec,
            "min_block_size": min_bs,
            "phase_count": len(incompatible),
            "total_phases": len(phases),
            "first_phase": incompatible[0].name,
            "message": (
                f"{sector_fmt or f'{logical_sec} B'}: all {len(incompatible)} phase(s) are incompatible "
                f"with {logical_sec} B logical sector size under O_DIRECT."
                if all_incompatible
                else (
                    f"{sector_fmt or f'{logical_sec} B'}: {len(incompatible)}/{len(phases)} phase(s) "
                    f"use block sizes smaller than or unaligned to {logical_sec} B logical sectors "
                    f"(starting at {incompatible[0].name}, min {min_bs} B). Anvil runner will skip "
                    f"those phases and execute the remaining {len(phases) - len(incompatible)} phase(s)."
                )
            ),
        })
    elif (
        isinstance(physical_sec, int)
        and physical_sec > logical_sec
    ):
        sub_phys = [
            p for p in phases
            if p.block_size < physical_sec or p.block_size % physical_sec != 0
        ]
        if sub_phys:
            min_bs = min(p.block_size for p in sub_phys)
            warnings.append({
                "code": "sector_unaligned_physical",
                "severity": "info",
                "sector_format": sector_fmt,
                "logical_sector_size": logical_sec,
                "physical_sector_size": physical_sec,
                "min_block_size": min_bs,
                "phase_count": len(sub_phys),
                "total_phases": len(phases),
                "first_phase": sub_phys[0].name,
                "message": (
                    f"{sector_fmt}: logical {logical_sec} B / physical {physical_sec} B. "
                    f"{len(sub_phys)} phase(s) (min {min_bs} B) are runnable under O_DIRECT "
                    f"but smaller than the physical sector size — writes may incur RMW overhead."
                ),
            })
    return warnings
