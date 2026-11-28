"""The web UI context: misaka's extension-dialog protocol answered by the browser.

Implements the ``ExtensionUIContext`` protocol (``misaka/core/extensions/types.py``)
the way the TUI's ``_ExtensionUIContext`` does, but every dialog is pushed to the
browser over WebSocket and its future is resolved by the user's reply there. With
this bound via ``AgentSession.bindExtensions({"uiContext": ..., "mode": "tui"})``,
the ``/research`` option picker, the ask-user tool and every extension dialog
become browser dialogs with no further changes.
"""
from __future__ import annotations

import asyncio
import uuid
from typing import Any

from .events import Hub


class _ThemeShim:
    """Stands in for the TUI theme; dialogs carry structure, not colors."""

    def __getattr__(self, name: str) -> Any:
        raise AttributeError(f"the web UI has no theme.{name}")


class WebUIContext:
    def __init__(self, hub: Hub) -> None:
        self.hub = hub
        self.theme = _ThemeShim()
        self._pending: dict[str, asyncio.Future] = {}
        self._dialog_seen: dict[str, Any] = {}

    # ---- dialog plumbing ---------------------------------------------------------

    async def _ask(self, payload: dict[str, Any]) -> Any:
        dialog_id = uuid.uuid4().hex
        loop = asyncio.get_running_loop()
        future: asyncio.Future = loop.create_future()
        self._pending[dialog_id] = future
        self.hub.dialog({"dialogId": dialog_id, **payload})
        try:
            return await future
        finally:
            self._pending.pop(dialog_id, None)
            self.hub.dialog_gone(dialog_id)

    def resolve(self, dialog_id: str, value: Any) -> bool:
        """A browser reply arrived; ``True`` when it belonged to a live dialog."""
        future = self._pending.get(dialog_id)
        if future is None or future.done():
            return False
        future.set_result(value)
        return True

    # ---- ExtensionUIContext protocol --------------------------------------------

    async def select(self, title: str, options: list[str], opts: Any = None) -> str | None:
        return await self._ask({"kind": "select", "title": title, "options": options,
                                **(opts or {})})

    async def confirm(self, title: str, message: str, opts: Any = None) -> bool:
        return bool(await self._ask({"kind": "confirm", "title": title, "message": message,
                                     **(opts or {})}))

    async def input(self, title: str, placeholder: str | None = None, opts: Any = None) -> str | None:
        return await self._ask({"kind": "input", "title": title, "placeholder": placeholder,
                                **(opts or {})})

    async def editor(self, title: str, prefill: str | None = None) -> str | None:
        return await self._ask({"kind": "editor", "title": title, "prefill": prefill})

    async def custom(self, factory: Any, options: Any = None) -> Any:
        """Run a TUI dialog factory against the browser.

        The factory builds a TUI component with ``(tui, theme, keybindings, done)``.
        The one dialog that matters here -- ``AskUserQuestionComponent`` -- keeps its
        questions as data, so the browser renders them and its answer is fed back
        through ``onDone`` exactly as the terminal would. Anything else resolves
        ``None`` and says so, rather than hanging the engine.
        """
        loop = asyncio.get_running_loop()
        future: asyncio.Future = loop.create_future()

        def done(value: Any = None) -> None:
            if not future.done():
                future.set_result(value)

        component = factory(None, self.theme, None, done)
        questions = getattr(component, "questions", None)
        on_done = getattr(component, "onDone", None)
        if not isinstance(questions, list) or not callable(on_done):
            self.hub.notify("This dialog can only be answered in a terminal; cancelled.", "warning")
            done(None)
            return await future

        payload_questions = [_question_json(question) for question in questions]
        answer = await self._ask({"kind": "ask_user", "questions": payload_questions})
        try:
            on_done(answer)
        except Exception:  # noqa: BLE001 - report through the same channel the TUI would
            done(None)
        if not future.done():
            done(answer)
        return await future

    def notify(self, message: str, type: str | None = None) -> None:  # noqa: A002 - protocol name
        self.hub.notify(message, type)

    def onTerminalInput(self, handler: Any) -> Any:
        return lambda: None

    def setStatus(self, key: str, text: str | None) -> None:
        self.hub.publish("ui", {"type": "status", "key": key, "text": text})

    def setWorkingMessage(self, message: str | None = None) -> None:
        self.hub.publish("ui", {"type": "working", "message": message})

    def setWorkingVisible(self, visible: bool) -> None:  # noqa: FBT001 - protocol shape
        self.hub.publish("ui", {"type": "working", "visible": visible})

    def setWorkingIndicator(self, options: Any = None) -> None:
        self.hub.publish("ui", {"type": "working", "options": _safe(options)})

    def setHiddenThinkingLabel(self, label: str | None) -> None:  # noqa: ARG002 - protocol shape
        pass

    def setWidget(self, key: str, content: Any, options: Any = None) -> None:
        self.hub.publish("ui", {"type": "widget", "key": key, "content": _safe(content),
                                "options": _safe(options)})

    def setFooter(self, factory: Any) -> None:  # noqa: ARG002 - the browser owns its footer
        pass

    def setHeader(self, factory: Any) -> None:  # noqa: ARG002
        pass

    def setTitle(self, title: str) -> None:
        self.hub.publish("ui", {"type": "title", "title": title})

    def pasteToEditor(self, text: str) -> None:  # noqa: ARG002 - no hosted editor yet
        pass

    def setEditorText(self, text: str) -> None:  # noqa: ARG002
        pass

    def getEditorText(self) -> str:
        return ""

    def addAutocompleteProvider(self, factory: Any) -> None:  # noqa: ARG002
        pass


def _question_json(question: Any) -> dict[str, Any]:
    """One ask-user question as the browser renders it (mirrors the TUI's picker)."""
    options = []
    for option in (question.get("options") if isinstance(question, dict) else None) or []:
        options.append({"label": str(option.get("label", "")),
                        "description": option.get("description"),
                        "preview": option.get("preview")})
    return {"header": str(question.get("header", "")) if isinstance(question, dict) else "",
            "question": str(question.get("question", "")) if isinstance(question, dict) else "",
            "multiSelect": bool(question.get("multiSelect")) if isinstance(question, dict) else False,
            "options": options}


def _safe(value: Any) -> Any:
    """Best-effort JSON-safety for protocol payloads we merely display."""
    try:
        import json

        json.dumps(value)
        return value
    except (TypeError, ValueError):
        return repr(value)
