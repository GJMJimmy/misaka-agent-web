"""The FastAPI application: auth, hosted session control, research REST, WebSocket hub."""
from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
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


@app.get("/api/sessions")
async def saved_sessions(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
    """Saved conversations in this workspace's Last Order bucket, newest first."""
    try:
        from misaka.config import sessions

        bucket = Path(sessions.chat_dir(None, str(workspace_dir())))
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
        with path.open(encoding="utf-8") as handle:
            data = json.loads(handle.readline())
        if data.get("type") != "session":
            return None
        stat = path.stat()
        return {"id": data.get("id"), "name": data.get("name") or "(unnamed)",
                "path": str(path), "mtime": int(stat.st_mtime),
                "cwd": data.get("cwd"), "size": stat.st_size}
    except (OSError, ValueError):
        return None


class OpenSessionBody(BaseModel):
    sessionFile: str | None = None


@app.post("/api/session")
async def open_session(body: OpenSessionBody, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
    host: SessionHost = app.state.host
    try:
        info = await host.open(body.sessionFile)
    except SessionError as error:
        raise HTTPException(400, str(error)) from error
    return info or {}


@app.delete("/api/session")
async def close_session(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
    await app.state.host.close()
    return {"ok": True}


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
