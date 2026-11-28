"""Process settings: what the web backend needs besides misaka's own ``~/.misaka``."""
from __future__ import annotations

import os
from pathlib import Path


def workspace() -> Path:
    """The project folder research runs and chat sessions work in."""
    return Path(os.environ.get("MISAKA_WEB_WORKSPACE") or os.getcwd()).resolve()


def password() -> str | None:
    """The access password; ``None`` disables auth (development / LAN behind a proxy)."""
    return os.environ.get("MISAKA_WEB_PASSWORD") or None


def frontend_dist() -> Path | None:
    """The built SPA, when present."""
    override = os.environ.get("MISAKA_WEB_DIST")
    if override:
        path = Path(override)
        return path if path.is_dir() else None
    default = Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
    return default if default.is_dir() else None


def secret_key_path() -> Path:
    """Where the cookie-signing key is kept. Workspace-independent on purpose:
    switching workspaces must not invalidate the browser's session cookie."""
    override = os.environ.get("MISAKA_WEB_KEY_PATH")
    if override:
        return Path(override)
    return Path.home() / ".misaka-web" / "secret_key"
