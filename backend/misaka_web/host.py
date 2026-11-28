"""Hosted sessions: the web backend's equivalent of ``misaka chat``.

Assembles Last Order's role session exactly as the CLI does (``cli/chat.py::launch``
for the role/env setup, ``cli/engine.py`` + ``core/platform/session.py::open_session``
for the runtime), then binds the web UI context instead of a terminal and forwards
every engine event to the browser. One hosted session lives in this process at a
time -- the same identity a foreground ``misaka chat`` has.
"""
from __future__ import annotations

import asyncio
import os
from pathlib import Path
from typing import Any

from .events import Hub
from .settings import workspace as workspace_dir
from .webui import WebUIContext


class SessionError(RuntimeError):
    pass


def _jsonable(value: Any) -> Any:
    from misaka.modes.json_event import to_jsonable

    return to_jsonable(value)


class SessionHost:
    """One live Last Order conversation, owned by this process."""

    def __init__(self, hub: Hub, webui: WebUIContext) -> None:
        self.hub = hub
        self.webui = webui
        self.runtime: Any = None
        self.session: Any = None
        self._turn_task: asyncio.Task | None = None
        self._env_stamped = False
        self._env_who: str | None = None

    # ---- lifecycle ---------------------------------------------------------------

    @property
    def is_open(self) -> bool:
        return self.session is not None

    def _stamp_env(self, who: str | None = None) -> None:
        """Set the role environment once, as ``chat.py::launch`` does before the engine."""
        if self._env_stamped and self._env_who == who:
            return
        from misaka.config import current_config, home
        from misaka.cli.chat import assembly

        cfg = current_config()
        if who is not None and not os.path.isdir(os.path.join(cfg["profiles_root"], who)):
            raise SessionError(f"Unknown Sister {who!r}.")
        # NB: chat.py's assembly() sys.exits on an unknown Sister -- validate before it.
        profile, model_default = assembly(who, cfg)
        sender = "last-order" if who is None else who
        env = role_env(profile, workspace_dir(), sender)
        if who is None:
            tagline = ("Last Order, Misaka Network coordinator, standing by. "
                       "She asks questions, splits work into cards, and calls Sisters "
                       "once you approve. /research starts a run.")
        else:
            from misaka.core.network.roster import describe_line

            blurb = describe_line(who, root=cfg["profiles_root"]) or "Ask her to read papers, look things up, or get work done."
            tagline = f"Sister {who} online: {blurb}"
        os.environ.update({
            "MISAKA_APP_TITLE": f"MISAKA · {'Last Order' if who is None else who} (web)",
            "MISAKA_TAGLINE": tagline,
            "MISAKA_INPUT_HISTORY": str(home.path("input_history") / f"{sender}.json"),
            **env,
        })
        self._env_who = who
        self._env_stamped = True

    async def open(self, session_file: str | None = None, who: str | None = None) -> dict[str, Any]:
        """Open a fresh conversation (Last Order by default, or a named Sister),
        or resume a saved one by its JSONL path."""
        if who in ("", "last-order"):
            who = None  # Last Order's canonical representation here is None
        if self.is_open:
            await self.close()
        self._stamp_env(who)

        from misaka.cli.args import parseArgs
        from misaka.cli.engine import createRuntimeFactory, resolveCliPaths
        from misaka.config import current_config, get_agent_dir, sessions
        from misaka.core.agent_session_runtime import createAgentSessionRuntime
        from misaka.core.session_manager import SessionManager
        from misaka.core.wiring import role_session_setup
        from misaka.utils.paths import normalizePath

        cfg = current_config()
        profile, _model_default = role_profile(cfg, who)
        flags, session_assembly, _env = role_session_setup(
            profile, str(workspace_dir()), receive_messages=True)
        flags += ["--session-dir", str(sessions.chat_dir(who, str(workspace_dir())))]
        if session_file:
            flags += ["--session", session_file]

        parsed = parseArgs(list(flags))
        errors = [d.message for d in parsed.diagnostics if d.type == "error"]
        if errors:
            raise SessionError("; ".join(errors))
        session_dir = normalizePath(parsed.sessionDir) if parsed.sessionDir else None
        if session_file:
            manager = SessionManager.open(normalizePath(session_file), session_dir, str(workspace_dir()))
        else:
            manager = SessionManager.create(str(workspace_dir()), session_dir)

        runtime = await createAgentSessionRuntime(
            createRuntimeFactory(
                parsed,
                extensionFactories=list(session_assembly.extension_factories),
                customTools=list(session_assembly.custom_tools),
                parts=list(session_assembly.parts),
                modelProfile=session_assembly.model_profile,
                modelDefaultsReadOnly=session_assembly.model_defaults_read_only,
            ),
            {"cwd": manager.getCwd(), "agentDir": get_agent_dir(), "sessionManager": manager},
        )
        hard = [d.message for d in runtime.diagnostics if d.type == "error"]
        if hard:
            await dispose_runtime(runtime)
            raise SessionError("; ".join(hard))
        if runtime.session.model is None:
            await dispose_runtime(runtime)
            raise SessionError("No model is available; check provider, model, and credentials.")
        try:
            await runtime.session.bindExtensions({"mode": "tui", "uiContext": self.webui})
        except Exception as error:  # noqa: BLE001 - surface binding failures verbatim
            await dispose_runtime(runtime)
            raise SessionError(f"{type(error).__name__}: {error}") from error

        self.runtime = runtime
        self.session = runtime.session
        self.session.subscribe(self.hub.publish_event)
        self.hub.publish("session", {"type": "host_state", "data": self.info()})
        return self.info()

    async def close(self) -> None:
        if self._turn_task is not None:
            self._turn_task.cancel()
            try:
                await self._turn_task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001 - shutdown best-effort
                pass
            self._turn_task = None
        runtime, self.runtime, self.session = self.runtime, None, None
        if runtime is not None:
            try:
                await asyncio.wait_for(runtime.dispose(), 30)
            except Exception:  # noqa: BLE001,S110 - dispose is best-effort with a hard timeout
                pass
        self.hub.publish("session", {"type": "host_state", "data": None})

    # ---- driving -----------------------------------------------------------------

    async def send(self, text: str) -> None:
        """Submit user input; while a turn runs, the engine queues it (steer/followUp)."""
        if self.session is None:
            raise SessionError("No session is open.")
        stripped = text.strip()
        if stripped.lower().startswith("/sister"):
            # Upstream resolves a role switch by os.execv-ing the process into
            # `misaka chat` when no panel is present -- which would replace this
            # web server. Sister chat is a phase-2 feature; direct the user out.
            raise SessionError(
                "/sister 在 Web 界面不可用（上游会直接替换本进程）。"
                "请在服务器终端用 misaka chat --as <编号>，或编辑 profiles 目录。")
        if self._turn_task is not None and not self._turn_task.done():
            await self.session.prompt(text, {"streamingBehavior": "followUp"})
            self.hub.publish_state()
            return

        async def run_turn() -> None:
            try:
                await self.session.prompt(text)
            except asyncio.CancelledError:
                raise
            except Exception as error:  # noqa: BLE001 - turns report through the event stream
                self.hub.notify(f"Turn failed: {error}", "error")
            finally:
                self.publish_state()

        self._turn_task = asyncio.create_task(run_turn())

    async def abort(self) -> None:
        if self.session is None:
            raise SessionError("No session is open.")
        await self.session.abort()

    def info(self) -> dict[str, Any] | None:
        """Footer/session facts for the browser, or ``None`` when nothing is open."""
        if self.session is None:
            return None
        session = self.session
        model = getattr(session, "model", None)
        return {
            "sessionId": getattr(getattr(session, "sessionManager", None), "sessionId", None),
            "sessionFile": getattr(getattr(session, "sessionManager", None), "sessionFile", None),
            "cwd": getattr(getattr(session, "sessionManager", None), "getCwd", lambda: None)(),
            "who": "last-order" if self._env_who is None else self._env_who,
            "model": {"id": getattr(model, "id", None), "provider": getattr(model, "provider", None),
                      "contextWindow": getattr(model, "contextWindow", None)} if model else None,
            "thinkingLevel": getattr(session, "thinkingLevel", None),
            "isStreaming": bool(getattr(session, "isStreaming", False)),
            "isIdle": bool(getattr(session, "isIdle", True)),
        }

    def replay(self) -> dict[str, Any]:
        """The saved transcript, for a browser that (re)connects mid-conversation."""
        if self.session is None:
            return {"header": None, "entries": []}
        from misaka.core.session_manager import _parse_jsonl_entries, buildContextEntries
        from misaka.utils.ansi import stripAnsi

        path = getattr(self.session.sessionManager, "sessionFile", None)
        if not path or not Path(path).exists():
            return {"header": None, "entries": []}
        data = Path(path).read_bytes()
        entries = _parse_jsonl_entries(data[:data.rfind(b"\n") + 1].decode("utf-8"), strict=True)
        if not entries:
            return {"header": None, "entries": []}
        header, *rest = entries
        return {"header": _jsonable(header), "entries": [_clean(entry) for entry in
                                                          buildContextEntries([_clean(e) for e in rest])]}

    def publish_state(self) -> None:
        self.hub.publish("session", {"type": "host_state", "data": self.info()})


def _clean(entry: Any) -> Any:
    """Saved strings are content, not terminal control instructions (chat.py's rule)."""
    from misaka.utils.ansi import stripAnsi

    if isinstance(entry, dict):
        return {key: _clean(item) for key, item in entry.items()}
    if isinstance(entry, list):
        return [_clean(item) for item in entry]
    if isinstance(entry, str):
        return "".join(ch for ch in stripAnsi(entry) if ch in "\n\t" or ch.isprintable())
    return entry


async def dispose_runtime(runtime: Any) -> None:
    if runtime is None:
        return
    try:
        await asyncio.wait_for(runtime.dispose(), 30)
    except Exception:  # noqa: BLE001,S110 - best-effort
        pass


def role_profile(cfg: dict[str, Any], who: str | None = None) -> tuple[str, str | None]:
    from misaka.cli.chat import assembly

    profile, model_default = assembly(who, cfg)
    return profile, model_default


def role_env(profile: str, workspace: Path, sender: str = "last-order") -> dict[str, str]:
    """The role overlay env vars, shared by every hosted session in this process."""
    from misaka.config import env as env_file

    return {**env_file.role_overlay(profile),
            "MISAKA_PROFILE_DIR": str(profile),
            "MISAKA_WHO": sender,
            "MISAKA_MCP_ROLE": sender,
            "MISAKA_WORKSPACE": str(workspace)}
