"""The event bridge: engine session events and app notices fanned out to WebSocket clients."""
from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from typing import Any

# Per-topic client queues; "session" carries engine events, "ui" carries dialogs/toasts,
# "research" carries run progress for dashboards that are not watching the chat.
TOPICS = ("session", "ui", "research")


class Hub:
    def __init__(self) -> None:
        self._clients: dict[str, set[asyncio.Queue]] = defaultdict(set)

    def subscribe(self, *topics: str) -> asyncio.Queue:
        queue: asyncio.Queue = asyncio.Queue(maxsize=2000)
        for topic in topics or TOPICS:
            self._clients[topic].add(queue)
        return queue

    def unsubscribe(self, queue: asyncio.Queue) -> None:
        for clients in self._clients.values():
            clients.discard(queue)

    def publish(self, topic: str, payload: dict[str, Any]) -> None:
        for queue in list(self._clients.get(topic, ())):
            try:
                queue.put_nowait(payload)
            except asyncio.QueueFull:  # a stuck client must not stall the engine
                pass

    # ---- helpers used from engine callbacks -------------------------------------

    def publish_event(self, event: Any) -> None:
        """Serialize one engine session event onto the ``session`` topic."""
        try:
            from misaka.core.platform.session import event_line

            data = json.loads(event_line(event))
        except Exception:  # noqa: BLE001 - a bad event must never break the engine
            return
        self.publish("session", {"type": "event", "data": data})

    def notify(self, message: str, kind: str | None = None) -> None:
        self.publish("ui", {"type": "toast", "message": message, "kind": kind or "info"})

    def dialog(self, payload: dict[str, Any]) -> None:
        self.publish("ui", {"type": "dialog", **payload})

    def dialog_gone(self, dialog_id: str) -> None:
        self.publish("ui", {"type": "dialog_closed", "dialogId": dialog_id})
