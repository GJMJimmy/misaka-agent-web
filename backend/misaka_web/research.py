"""Research runs over REST: the board database behind the dashboard, and API-driven runs.

Reads (runs, graph, artifacts, usage) go straight to SQLite -- safe from any number
of readers. Writes that drive the workflow (start, resume) spawn a subprocess
(``misaka_web.driver``) so the driver lease and environment window are isolated,
the way ``misaka research`` gets from the shell. Stop/limits/tell are direct board
writes and socket sends, matching what ``/research stop`` and friends do.
"""
from __future__ import annotations

import asyncio
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from .events import Hub
from .settings import workspace as workspace_dir


def _jsonable(value: Any) -> Any:
    """JSON-safe conversion; sqlite3.Row rows (runs.tasks/artifacts) need dict() first."""
    import sqlite3

    if isinstance(value, sqlite3.Row):
        return {key: _jsonable(item) for key, item in dict(value).items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    from misaka.modes.json_event import to_jsonable

    return to_jsonable(value)


def board():
    """The shared board connection; one per process, initialized once."""
    from misaka.config import CFG
    from misaka.core.platform import tasks as task_store
    from misaka.core.research import runs

    global _BOARD
    if _BOARD is None:
        _BOARD = task_store.connect(CFG["db"])
        runs.init(_BOARD)
    return _BOARD


_BOARD: Any = None


def _run_or_404(run_id: str) -> dict[str, Any]:
    from misaka.core.research import runs

    run = runs.get(board(), run_id)
    if run is None:
        raise HTTPException(404, f"Research run not found: {run_id}")
    return run


def _ensure_configured() -> None:
    try:
        import misaka  # noqa: F401
        from misaka.config import current_config

        current_config()
    except Exception as error:  # noqa: BLE001
        raise HTTPException(503, f"MISAKA is not ready: {error}. Run `misaka setup` first.") from error


# ---- subprocess drivers ----------------------------------------------------------


@dataclass
class RunDrivers:
    """One subprocess per API-started run; stdout JSON lines relayed to the browser."""

    hub: Hub
    processes: dict[str, asyncio.subprocess.Process] = field(default_factory=dict)
    tasks: dict[str, asyncio.Task] = field(default_factory=dict)

    async def start(self, run_id: str, mode: str, clarification: str = "") -> None:
        if run_id in self.tasks and not self.tasks[run_id].done():
            raise HTTPException(409, f"Run {run_id} already has a driver in this backend.")
        self.tasks[run_id] = asyncio.create_task(self._drive(run_id, mode, clarification))

    async def _drive(self, run_id: str, mode: str, clarification: str) -> None:
        args = [sys.executable, "-m", "misaka_web.driver", mode, run_id,
                *( [clarification] if clarification else [] )]
        try:
            process = await asyncio.create_subprocess_exec(
                *args, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
        except OSError as error:
            self.hub.publish("research", {"type": "driver_error", "runId": run_id,
                                          "message": str(error)})
            return
        self.processes[run_id] = process
        assert process.stdout is not None
        async for line in process.stdout:
            try:
                payload = json.loads(line.decode("utf-8", "replace"))
            except ValueError:
                continue
            self.hub.publish("research", {"type": "driver", "runId": run_id, "data": payload})
        code = await process.wait()
        self.processes.pop(run_id, None)
        self.hub.publish("research", {"type": "driver_exit", "runId": run_id, "code": code})

    def stop_process(self, run_id: str) -> None:
        process = self.processes.get(run_id)
        if process is not None and process.returncode is None:
            process.terminate()


# ---- models ----------------------------------------------------------------------


class StartRun(BaseModel):
    question: str
    depth: int | None = None
    parallel: int | None = None
    sister_parallel: int | None = None
    followups: int | None = None
    revisions: int | None = None
    max_nodes: int | None = None
    plan_approval: bool | None = None
    context_threshold: float | None = None
    max_output_tokens: int | None = None
    diagnostics: bool = False


class ResumeRun(BaseModel):
    answer: str = ""


class TellRun(BaseModel):
    text: str
    node_id: str | None = None


class LimitsRun(BaseModel):
    depth: int | None = None
    parallel: int | None = None
    sister_parallel: int | None = None
    followups: int | None = None
    revisions: int | None = None
    max_nodes: int | None = None


# ---- router ----------------------------------------------------------------------


def research_router(hub: Hub, drivers: RunDrivers) -> APIRouter:
    router = APIRouter(prefix="/api/runs", tags=["research"])

    @router.get("")
    async def list_runs() -> dict[str, Any]:
        _ensure_configured()
        from misaka.core.research import runs

        rows = runs.listing(board(), workspace=str(workspace_dir()))
        return {"runs": [_jsonable(row) for row in rows]}

    @router.get("/{run_id}")
    async def run_detail(run_id: str) -> dict[str, Any]:
        from misaka.core.research import runs

        run = _run_or_404(run_id)
        con = board()
        return {"run": _jsonable(run), "summary": _jsonable(runs.summary(con, run_id)),
                "nodes": _jsonable(runs.nodes(con, run_id)),
                "tasks": _jsonable(runs.tasks(con, run_id))}

    @router.get("/{run_id}/graph")
    async def run_graph(run_id: str) -> dict[str, Any]:
        from misaka.core.research import views

        run = _run_or_404(run_id)
        return _jsonable(views.snapshot(board(), run))

    @router.get("/{run_id}/usage")
    async def run_usage(run_id: str) -> dict[str, Any]:
        from misaka.core.research import usage

        run = _run_or_404(run_id)
        return _jsonable(usage.run_usage(board(), run))

    @router.get("/{run_id}/artifacts")
    async def run_artifacts(run_id: str) -> dict[str, Any]:
        from misaka.core.research import runs

        _run_or_404(run_id)
        rows = runs.artifacts(board(), run_id, run_level=True)
        return {"artifacts": [_jsonable(row) for row in rows]}

    @router.get("/{run_id}/file")
    async def run_file(run_id: str, path: str) -> dict[str, Any]:
        """Read one workspace file for the artifact viewer (nodes/, final/, SOURCES.md)."""
        _run_or_404(run_id)
        root = workspace_dir()
        candidate = (root / path).resolve()
        if not candidate.is_relative_to(root):
            raise HTTPException(400, "Path escapes the workspace.")
        allowed = candidate.is_relative_to(root / "nodes") or candidate.is_relative_to(root / "final") \
            or candidate.name in {"PROJECT.md", "MISAKA.md"}
        if not allowed or not candidate.is_file():
            raise HTTPException(404, f"No such artifact: {path}")
        try:
            return {"path": path, "content": candidate.read_text(encoding="utf-8", errors="replace")}
        except OSError as error:
            raise HTTPException(500, str(error)) from error

    @router.post("/start")
    async def start_run(spec: StartRun) -> dict[str, Any]:
        from misaka.core.platform import budget, cards as card_files
        from misaka.core.research import planner, runs

        _ensure_configured()
        con = board()
        roster = {sister["id"] for sister in planner.sister_catalog(
            planner_cfg().get("profiles_root"))}
        if not roster:
            raise HTTPException(400, "The Sister roster is empty; create one first "
                                     "(misaka create 10032) or start the run from chat.")
        root = workspace_dir()
        if not root.is_dir():
            raise HTTPException(400, f"Workspace does not exist: {root}")
        limits = {key: value for key, value in {
            "max_depth": spec.depth, "parallel": spec.parallel,
            "sister_parallel": spec.sister_parallel, "max_followups": spec.followups,
            "max_revisions": spec.revisions, "max_nodes": spec.max_nodes,
            "plan_approval": spec.plan_approval, "context_threshold": spec.context_threshold,
            "max_output_tokens": spec.max_output_tokens,
            **({"diagnostics": True} if spec.diagnostics else {})}.items() if value is not None}
        try:
            normalized = runs.normalize_limits(limits)
            card_files.init_project(str(root), draft_brief=False, git=False)
            run = runs.create(con, workspace=str(root), question=spec.question,
                              limits=normalized, token_start=budget.spent(con))
        except ValueError as error:
            raise HTTPException(400, str(error)) from error
        hub.publish("research", {"type": "created", "runId": run["id"]})
        await drivers.start(run["id"], "start")
        return {"run": _jsonable(run)}

    @router.post("/{run_id}/stop")
    async def stop_run(run_id: str) -> dict[str, Any]:
        from misaka.core.research import runs

        _run_or_404(run_id)
        runs.request_stop(board(), run_id)
        return {"ok": True}

    @router.post("/{run_id}/resume")
    async def resume_run(run_id: str, body: ResumeRun) -> dict[str, Any]:
        from misaka.core.research import runs

        run = _run_or_404(run_id)
        if run["status"] == "done":
            raise HTTPException(400, "This run is done; start a new one.")
        runs.resume(board(), run_id, clarification=body.answer)
        await drivers.start(run_id, "resume", body.answer)
        return {"ok": True}

    @router.post("/{run_id}/tell")
    async def tell_run(run_id: str, body: TellRun) -> dict[str, Any]:
        from misaka.core.research import window

        run = _run_or_404(run_id)
        try:
            path = await window.tell(board(), run, body.text, node_id=body.node_id)
        except ValueError as error:
            raise HTTPException(400, str(error)) from error
        return {"ok": True, "session": path}

    @router.post("/{run_id}/limits")
    async def change_limits(run_id: str, body: LimitsRun) -> dict[str, Any]:
        from misaka.core.research import runs

        _run_or_404(run_id)
        changes = {key: value for key, value in body.model_dump().items() if value is not None}
        if not changes:
            raise HTTPException(400, "Name the limits to change.")
        try:
            before, after = runs.update_limits(board(), run_id, changes)
        except ValueError as error:
            raise HTTPException(400, str(error)) from error
        return {"before": _jsonable(before), "after": _jsonable(after)}

    return router


def planner_cfg() -> dict[str, Any]:
    from misaka.config import current_config

    return current_config()
