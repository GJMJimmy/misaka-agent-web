"""The FastAPI application: auth, hosted session control, research REST, WebSocket hub."""
from __future__ import annotations

import asyncio
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import auth
from .events import Hub
from .host import SessionError, SessionHost
from .settings import frontend_dist, workspace as workspace_dir
from .webui import WebUIContext


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        from misaka.utils import loop_watchdog

        loop_watchdog.configure("misaka-web", exit_on_stall=False)
    except Exception:  # noqa: BLE001 - misaka may be absent; the UI still boots to a setup screen
        pass
    yield
    await app.state.host.close()


# App state lives at module level so the API routes register ahead of the static
# SPA mount below (route order is match order in Starlette).
hub = Hub()
app = FastAPI(title="misaka-web", lifespan=lifespan)
app.state.hub = hub
app.state.webui = WebUIContext(hub)
app.state.host = SessionHost(hub, app.state.webui)
from .research import RunDrivers, research_router  # noqa: E402 - needs the package context

app.state.drivers = RunDrivers(hub)
app.include_router(research_router(hub, app.state.drivers))
from .admin import admin_router, sisters_router  # noqa: E402 - needs the package context

app.include_router(admin_router())
app.include_router(sisters_router())


# ---- auth ------------------------------------------------------------------------


class LoginBody(BaseModel):
    password: str


@app.post("/api/login")
async def login(body: LoginBody, response: JSONResponse) -> dict[str, Any]:
    auth.login(response, body.password)
    return {"ok": True}


@app.post("/api/logout")
async def logout(response: JSONResponse) -> dict[str, Any]:
    auth.logout(response)
    return {"ok": True}


@app.get("/api/me")
async def me(request: Request) -> dict[str, Any]:
    return {"authenticated": auth.is_authenticated(request), "authEnabled": auth.auth_enabled()}


# ---- status & sessions -----------------------------------------------------------


@app.get("/api/status")
async def status() -> dict[str, Any]:
    configured, detail = True, None
    model = None
    try:
        from misaka.config import current_config

        cfg = current_config()
        model = cfg.get("default_model") or cfg.get("lo_model")
    except Exception as error:  # noqa: BLE001 - report setup state instead of failing
        configured, detail = False, str(error)
    host: SessionHost = app.state.host
    return {
        "configured": configured, "configError": detail,
        "workspace": str(workspace_dir()),
        "authEnabled": auth.auth_enabled(),
        "defaultModel": model,
        "sisters": _sisters(),
        "session": host.info(),
    }


def _sisters() -> list[dict[str, Any]]:
    try:
        from misaka.config import sisters

        return [{"id": name} for name in sorted(sisters())]
    except Exception:  # noqa: BLE001
        return []


def research_board():
    """The shared board connection (runs table lives in the global MISAKA home)."""
    from misaka.config import CFG
    from misaka.core.platform import tasks as task_store
    from misaka.core.research import runs

    if getattr(app.state, "_board", None) is None:
        app.state._board = task_store.connect(CFG["db"])
        runs.init(app.state._board)
    return app.state._board


@app.get("/api/sessions")
async def saved_sessions(who: str | None = None,
                         _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    """Saved conversations in this workspace's bucket for the role (Last Order by default)."""
    role = None if who in (None, "", "last-order") else who
    try:
        from misaka.config import sessions

        bucket = Path(sessions.chat_dir(role, str(workspace_dir())))
    except Exception as error:  # noqa: BLE001
        raise HTTPException(503, f"MISAKA is not ready: {error}") from error
    found = []
    if bucket.is_dir():
        for path in bucket.glob("*.jsonl"):
            header = _session_header(path)
            if header:
                found.append(header)
    found.sort(key=lambda item: item["mtime"], reverse=True)
    return {"sessions": found}


def _session_header(path: Path) -> dict[str, Any] | None:
    try:
        name = None
        with path.open(encoding="utf-8") as handle:
            data = json.loads(handle.readline())
            if data.get("type") != "session":
                return None
            # renames arrive as appended session_info entries; the latest one wins
            for line in handle:
                try:
                    entry = json.loads(line)
                except ValueError:
                    continue
                if entry.get("type") == "session_info" and entry.get("name"):
                    name = entry["name"]
        stat = path.stat()
        return {"id": data.get("id"), "name": name or "(unnamed)",
                "path": str(path), "mtime": int(stat.st_mtime),
                "cwd": data.get("cwd"), "size": stat.st_size}
    except (OSError, ValueError):
        return None


class OpenSessionBody(BaseModel):
    sessionFile: str | None = None
    who: str | None = None   # "last-order" (default) or a Sister id


def _active_run_blocks_host() -> str | None:
    """When a research run rooted in the currently hosted session is live,
    closing/switching that session would strand the driver -- say so instead."""
    host: SessionHost = app.state.host
    info = host.info()
    if info is None or not info.get("sessionFile"):
        return None
    try:
        from misaka.core.research import runs

        for run in runs.listing(research_board(), workspace=str(workspace_dir())):
            if run.get("root_session") != info["sessionFile"]:
                continue
            if run["status"] in ("active", "waiting_input", "stopping"):
                return run["id"]
    except Exception:  # noqa: BLE001 - a board hiccup must not block opening chats
        return None
    return None


@app.post("/api/session")
async def open_session(body: OpenSessionBody, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    host: SessionHost = app.state.host
    if body.who is not None and body.who != "last-order":
        blocker = _active_run_blocks_host()
        if blocker:
            raise HTTPException(409, f"研究运行 {blocker} 正在这个窗口里进行；等它结束（或停止/恢复为部分报告）后再切换对话。")
    try:
        info = await host.open(body.sessionFile, body.who)
    except SessionError as error:
        raise HTTPException(400, str(error)) from error
    return info or {}


@app.delete("/api/session")
async def close_session(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
    blocker = _active_run_blocks_host()
    if blocker:
        raise HTTPException(409, f"研究运行 {blocker} 正在这个窗口里进行；先停止运行（看板里有按钮）再关闭对话。")
    await app.state.host.close()
    return {"ok": True}


class RenameBody(BaseModel):
    name: str


@app.post("/api/session/rename")
async def rename_session(body: RenameBody, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    """Name the hosted conversation -- the web counterpart of the terminal's /name."""
    host: SessionHost = app.state.host
    if not host.is_open:
        raise HTTPException(400, "No session is open.")
    name = body.name.strip()
    if not name:
        raise HTTPException(400, "名称不能为空。")
    manager = getattr(host.session, "sessionManager", None)
    try:
        manager.appendSessionInfo(name)
    except ValueError as error:
        raise HTTPException(400, str(error)) from error
    except Exception as error:  # noqa: BLE001
        raise HTTPException(500, f"命名失败：{error}") from error
    host.publish_state()
    return {"ok": True, "name": name}


class InputBody(BaseModel):
    text: str


@app.post("/api/session/input")
async def session_input(body: InputBody, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    host: SessionHost = app.state.host
    if not host.is_open:
        raise HTTPException(400, "No session is open.")
    try:
        await host.send(body.text)
    except SessionError as error:
        raise HTTPException(400, str(error)) from error
    return {"ok": True}


@app.post("/api/session/abort")
async def session_abort(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
    host: SessionHost = app.state.host
    if not host.is_open:
        raise HTTPException(400, "No session is open.")
    await host.abort()
    return {"ok": True}


@app.get("/api/session/replay")
async def session_replay(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
    return app.state.host.replay()


# ---- workspace files & switching --------------------------------------------------


def _in_workspace(candidate: Path) -> bool:
    root = workspace_dir()
    try:
        candidate.resolve().is_relative_to(root)
    except OSError:
        return False
    return candidate.resolve().is_relative_to(root)


@app.get("/api/workspace/files")
async def workspace_files(dir: str = "", _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    """List one directory of the workspace (relative path; '' = root)."""
    root = workspace_dir()
    target = (root / dir).resolve()
    if not target.is_relative_to(root):
        raise HTTPException(400, "路径越出了工作区。")
    if not target.exists():
        raise HTTPException(404, f"目录不存在: {dir}")
    if not target.is_dir():
        raise HTTPException(400, f"不是目录: {dir}")
    entries = []
    try:
        for entry in sorted(target.iterdir(), key=lambda e: (e.is_file(), e.name.lower())):
            if entry.name.startswith("."):
                continue
            stat = entry.stat()
            entries.append({"name": entry.name, "type": "dir" if entry.is_dir() else "file",
                            "size": stat.st_size, "mtime": int(stat.st_mtime)})
    except OSError as error:
        raise HTTPException(500, str(error)) from error
    return {"dir": dir, "entries": entries}


@app.get("/api/workspace/file")
async def workspace_file(path: str, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    """Read one text file of the workspace for the viewer."""
    root = workspace_dir()
    candidate = (root / path).resolve()
    if not candidate.is_relative_to(root):
        raise HTTPException(400, "路径越出了工作区。")
    if not candidate.is_file():
        raise HTTPException(404, f"没有这个文件: {path}")
    if candidate.stat().st_size > 2_000_000:
        raise HTTPException(400, "文件超过 2MB，暂不支持预览。")
    try:
        content = candidate.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        raise HTTPException(400, "二进制文件暂不支持预览。")
    return {"path": path, "content": content}


@app.get("/api/workspace/download")
async def workspace_download(path: str, _: None = Depends(auth.require_auth)) -> FileResponse:
    """Stream one workspace file as a download (any size, binary friendly)."""
    root = workspace_dir()
    candidate = (root / path).resolve()
    if not candidate.is_relative_to(root):
        raise HTTPException(400, "路径越出了工作区。")
    if not candidate.is_file():
        raise HTTPException(404, f"没有这个文件: {path}")
    return FileResponse(candidate, filename=candidate.name)


class SwitchWorkspaceBody(BaseModel):
    path: str


@app.get("/api/workspaces")
async def list_workspaces(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
    """Remembered workspaces plus the one in use."""
    import json as _json

    remembered_file = Path.home() / ".misaka-web" / "workspaces.json"
    remembered: list[str] = []
    try:
        remembered = _json.loads(remembered_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    current = str(workspace_dir())
    if current not in remembered:
        remembered = [current, *remembered]
    return {"current": current, "workspaces": remembered[:12]}


@app.post("/api/workspaces")
async def switch_workspace(body: SwitchWorkspaceBody,
                           _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    """Switch the whole panel to another workspace folder (created when missing)."""
    import json as _json

    path = Path(body.path).expanduser()
    if not path.is_absolute():
        raise HTTPException(400, "工作区必须是绝对路径。")
    path.mkdir(parents=True, exist_ok=True)

    await app.state.host.close()  # a hosted session belongs to the old workspace
    os.environ["MISAKA_WEB_WORKSPACE"] = str(path.resolve())

    remembered_file = Path.home() / ".misaka-web" / "workspaces.json"
    remembered_file.parent.mkdir(parents=True, exist_ok=True)
    try:
        remembered = _json.loads(remembered_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        remembered = []
    remembered = [str(path.resolve()), *(w for w in remembered if w != str(path.resolve()))][:12]
    remembered_file.write_text(_json.dumps(remembered), encoding="utf-8")

    await app.state.host.close()
    return {"ok": True, "workspace": str(path.resolve())}


# ---- WebSocket -------------------------------------------------------------------


@app.websocket("/ws")
async def ws_endpoint(websocket: WebSocket) -> None:
    if not auth.is_authenticated(websocket):  # a WebSocket exposes .cookies the same way
        await websocket.close(code=4401)
        return
    await websocket.accept()
    hub: Hub = app.state.hub
    queue = hub.subscribe()
    host: SessionHost = app.state.host

    async def pump_out() -> None:
        while True:
            payload = await queue.get()
            await websocket.send_json(payload)

    sender = asyncio.create_task(pump_out())
    try:
        await websocket.send_json({"type": "host_state", "data": host.info()})
        while True:
            message = await websocket.receive_json()
            kind = message.get("type")
            try:
                if kind == "input":
                    await host.send(str(message.get("text", "")))
                elif kind == "abort":
                    await host.abort()
                elif kind == "dialog_response":
                    app.state.webui.resolve(str(message.get("dialogId", "")), message.get("value"))
                elif kind == "ping":
                    await websocket.send_json({"type": "pong"})
            except SessionError as error:
                hub.notify(str(error), "warning")
    except WebSocketDisconnect:
        pass
    finally:
        sender.cancel()
        try:
            await sender
        except asyncio.CancelledError:
            pass
        hub.unsubscribe(queue)


# ---- static SPA -------------------------------------------------------------------

_dist = frontend_dist()
if _dist is not None:
    app.mount("/", StaticFiles(directory=str(_dist), html=True), name="spa")
else:  # development: the Vite dev server fronts the API on another port

    @app.get("/")
    async def index() -> dict[str, str]:
        return {"name": "misaka-web",
                "hint": "frontend not built; use the Vite dev server or run `npm run build`"}
