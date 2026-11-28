"""Headless research driver: one process per API-started run, JSON progress on stdout.

The web backend spawns ``python -m misaka_web.driver start|resume ...`` so the
workflow's driver lease and the environment window belong to their own process --
exactly the isolation ``misaka research`` gets from the shell. The parent reads
stdout lines and relays them to the browser.
"""
from __future__ import annotations

import asyncio
import json
import sys


def _emit(payload: dict) -> None:
    print(json.dumps(payload, ensure_ascii=False, default=str), flush=True)


def _progress(event: dict) -> None:
    _emit({"kind": "progress", **{key: value for key, value in event.items() if key != "kind"}})


def main(argv: list[str]) -> int:
    mode = argv[0] if argv else ""
    if mode not in {"start", "resume"}:
        print(json.dumps({"kind": "error", "message": "mode must be start or resume"}), flush=True)
        return 1
    from misaka.config import current_config
    from misaka.core.platform import tasks as task_store
    from misaka.core.research import node as research_node
    from misaka.core.research import runs, workflow
    from misaka.utils import loop_watchdog

    run_id = argv[1]
    clarification = argv[2] if len(argv) > 2 else ""
    loop_watchdog.configure("misaka-web-driver", exit_on_stall=False)

    cfg = current_config()
    con = task_store.connect(cfg["db"])
    runs.init(con)
    run = runs.get(con, run_id)
    if run is None:
        _emit({"kind": "error", "message": f"Research run not found: {run_id}"})
        return 1
    _emit({"kind": "started", "run_id": run_id, "workspace": run["workspace"]})
    try:
        result = asyncio.run(loop_watchdog.watched(workflow.run(
            con, dict(cfg), research_node.ProcessSpawner(show_output=False),
            run_id=run_id, poll_seconds=2.0, resume=(mode == "resume"),
            clarification=clarification, progress=_progress)))
    except Exception as error:  # noqa: BLE001 - the parent surfaces the message
        _emit({"kind": "error", "message": f"{type(error).__name__}: {error}", "run_id": run_id})
        return 1
    summary = result.get("run") or {}
    _emit({"kind": "result", "run_id": run_id, "reason": result.get("reason"),
           "questions": result.get("questions") or [],
           "final": {key: value for key, value in (result.get("final") or {}).items()
                     if key in {"path", "artifact", "reason", "content"}},
           "run": {"status": summary.get("status"), "phase": summary.get("phase"),
                   "final_artifact": summary.get("final_artifact"),
                   "last_error": summary.get("last_error")}})
    return {"done": 0, "waiting_input": 2, "stopped": 3}.get(result.get("reason"), 1)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
