"""Model & key administration: switch the default provider/model, store API keys.

Reads the provider catalog through misaka's own registry, writes ``settings.json``
(the engine re-reads it at use) and ``credentials/auth.json`` through misaka's
locked ``AuthStorage``. Keys are write-only here: the API never returns one.
"""
from __future__ import annotations

import json
import os
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from . import auth


def _home_path(key: str):
    from misaka.config import home

    return home.path(key)


def _catalog() -> list[dict[str, Any]]:
    """Every built-in provider with its chat models, in catalog order."""
    from misaka.ai.providers.all import builtinProviders, getBuiltinModels

    providers = []
    for provider in builtinProviders():
        models = [
            {"id": model.id, "name": getattr(model, "name", model.id),
             "contextWindow": getattr(model, "contextWindow", None)}
            for model in getBuiltinModels(provider.id)
        ]
        providers.append({
            "id": provider.id,
            "name": provider.name,
            "authKind": "apiKey" if provider.auth.apiKey else ("oauth" if provider.auth.oauth else "none"),
            "models": models,
        })
    return providers


def _settings_path() -> str:
    return str(_home_path("settings"))


def _read_settings() -> dict[str, Any]:
    try:
        with open(_settings_path(), encoding="utf-8-sig") as handle:
            value = json.load(handle)
            return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_settings(update: dict[str, Any]) -> dict[str, Any]:
    document = _read_settings()
    document.update(update)
    tmp = f"{_settings_path()}.tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(document, handle, indent=2, ensure_ascii=False)
    os.replace(tmp, _settings_path())
    return document


def _mask(key: str | None) -> str | None:
    if not key:
        return None
    return f"…{key[-4:]}" if len(key) > 4 else "…"


async def _credentials_store():
    from misaka.config.engine import get_auth_path
    from misaka.core.auth_storage import AuthStorage

    return AuthStorage.create(get_auth_path())


async def _configured_credentials() -> dict[str, dict[str, Any]]:
    """Provider -> {type, keyTail} for every stored credential (never the key itself)."""
    store = await _credentials_store()
    result: dict[str, Any] = {}
    for info in await store.list():
        credential = await store.read(info.providerId)
        key = getattr(credential, "key", None)
        result[info.providerId] = {"type": info.type, "keyTail": _mask(key)}
    return result


class ModelBody(BaseModel):
    provider: str
    model: str


def _describe_text(profile_dir: str) -> str:
    """DESCRIBE.md's usable text: the frontmatter's description, or the body."""
    import re

    describe_path = os.path.join(profile_dir, "DESCRIBE.md")
    try:
        with open(describe_path, encoding="utf-8") as handle:
            content = handle.read().strip()
    except OSError:
        return ""
    if content.startswith("---"):
        match = re.search(r'^description:\s*["\']?(.+?)["\']?\s*$', content, re.MULTILINE)
        if match:
            return match.group(1).strip()
        body = re.split(r"^---\s*$", content, maxsplit=2, flags=re.MULTILINE)
        if len(body) >= 3:
            content = body[2].strip()
        else:
            return ""
    return content


def _sisters_detail() -> list[dict[str, Any]]:
    """The roster with each Sister's specialty, voice, pinned model and thinking level."""
    from misaka.config import CFG, profiles, sisters

    detail: list[dict[str, Any]] = []
    for sid in sorted(sisters()):
        profile_dir = os.path.join(CFG["profiles_root"], sid)
        specialty = _describe_text(profile_dir)
        try:
            with open(os.path.join(profile_dir, "SOUL.md"), encoding="utf-8") as handle:
                voice = handle.read().strip()
        except OSError:
            voice = ""
        try:
            pin = profiles.pinned_model(profile_dir)
        except Exception:  # noqa: BLE001 - a broken profile still lists
            pin = ""
        thinking = ""
        try:
            with open(os.path.join(profile_dir, "settings.json"), encoding="utf-8-sig") as handle:
                data = json.load(handle)
            thinking = str(data.get("defaultThinkingLevel") or "")
        except (OSError, ValueError):
            pass
        detail.append({"id": sid, "specialty": specialty, "voice": voice,
                       "model": pin or "", "thinking": thinking})
    return detail


class SisterEditBody(BaseModel):
    specialty: str | None = None
    voice: str | None = None
    model: str | None = None       # "" clears the pin (follows the global default)
    thinking: str | None = None    # "" clears the pin (follows the global default)


def sisters_router() -> APIRouter:
    router = APIRouter(prefix="/api/sisters", tags=["sisters"])

    @router.get("")
    async def list_sisters(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
        try:
            return {"sisters": _sisters_detail()}
        except Exception as error:  # noqa: BLE001
            raise HTTPException(503, f"MISAKA is not ready: {error}") from error

    @router.patch("/{sid}")
    async def edit_sister(sid: str, body: SisterEditBody,
                          _: None = Depends(auth.require_auth)) -> dict[str, Any]:
        from misaka.cli.args import VALID_THINKING_LEVELS
        from misaka.config import CFG, profiles, sisters

        if sid not in sisters():
            raise HTTPException(404, f"Sister {sid} 不在名册中。")
        profile_dir = os.path.join(CFG["profiles_root"], sid)
        updated: dict[str, str] = {}

        if body.specialty is not None:
            _atomic_write(os.path.join(profile_dir, "DESCRIBE.md"), body.specialty.strip() + "\n")
            updated["specialty"] = "saved"
        if body.voice is not None:
            _atomic_write(os.path.join(profile_dir, "SOUL.md"), body.voice.strip() + "\n")
            updated["voice"] = "saved"

        if body.model is not None:
            pin = body.model.strip()
            if not pin:
                _clear_role_model_pin(profile_dir)
                updated["model"] = "cleared"
            else:
                catalog_ids = {f"{p['id']}/{m['id']}" for p in _catalog() for m in p["models"]}
                if pin not in catalog_ids:
                    raise HTTPException(400, f"目录里没有模型 {pin}（格式 provider/model）。")
                profiles.persist_role_default_model(profile_dir, pin)
                updated["model"] = "saved"

        if body.thinking is not None:
            level = body.thinking.strip()
            if level and level not in VALID_THINKING_LEVELS:
                raise HTTPException(400, f"思考等级必须是 {'/'.join(VALID_THINKING_LEVELS)} 或留空（跟随全局）。")
            if not level:
                _clear_role_thinking_pin(profile_dir)
                updated["thinking"] = "cleared"
            else:
                profiles.persist_role_thinking_level(profile_dir, level)
                updated["thinking"] = "saved"

        fresh = next(item for item in _sisters_detail() if item["id"] == sid)
        return {"ok": True, "updated": updated, "sister": fresh}

    return router


def _atomic_write(path: str, text: str) -> None:
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        handle.write(text)
    os.replace(tmp, path)


def _clear_role_model_pin(profile_dir: str) -> None:
    """Remove defaultProvider/defaultModel so the role follows the global default."""
    from filelock import FileLock

    from misaka.config.profiles import role_settings, settings_path

    path = settings_path(profile_dir)
    with FileLock(path + ".lock"):
        data = role_settings(profile_dir, strict=True)
        data.pop("defaultProvider", None)
        data.pop("defaultModel", None)
        _atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2))


def _clear_role_thinking_pin(profile_dir: str) -> None:
    from filelock import FileLock

    from misaka.config.profiles import role_settings, settings_path

    path = settings_path(profile_dir)
    with FileLock(path + ".lock"):
        data = role_settings(profile_dir, strict=True)
        data.pop("defaultThinkingLevel", None)
        _atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2))


class KeyBody(BaseModel):
    provider: str
    key: str


def admin_router() -> APIRouter:
    router = APIRouter(prefix="/api/settings", tags=["settings"])

    @router.get("")
    async def get_settings(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
        try:
            document = _read_settings()
            credentials = await _configured_credentials()
        except Exception as error:  # noqa: BLE001
            raise HTTPException(503, f"MISAKA is not ready: {error}") from error
        provider = str(document.get("defaultProvider") or "")
        model = str(document.get("defaultModel") or "")
        if not (provider and model):
            provider, model = "anthropic", "claude-sonnet-4-5"
        return {"defaultProvider": provider, "defaultModel": model,
                "credentials": credentials}

    @router.get("/providers")
    async def list_providers(_: None = Depends(auth.require_auth)) -> dict[str, Any]:
        try:
            return {"providers": _catalog()}
        except Exception as error:  # noqa: BLE001
            raise HTTPException(503, f"MISAKA is not ready: {error}") from error

    @router.post("/model")
    async def set_model(body: ModelBody, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
        catalog = {entry["id"]: entry for entry in _catalog()}
        entry = catalog.get(body.provider)
        if entry is None:
            raise HTTPException(400, f"Unknown provider: {body.provider}")
        if entry["authKind"] == "oauth":
            raise HTTPException(400, f"{body.provider} 只支持 OAuth 登录，请在服务器终端运行 misaka setup 配置。")
        if body.model not in {m["id"] for m in entry["models"]}:
            preview = ", ".join(m["id"] for m in entry["models"][:8])
            raise HTTPException(400, f"{body.provider} 没有模型 {body.model}；可用：{preview} …")
        document = _write_settings({"defaultProvider": body.provider, "defaultModel": body.model})
        return {"ok": True, "defaultProvider": document["defaultProvider"],
                "defaultModel": document["defaultModel"]}

    @router.post("/apikey")
    async def set_apikey(body: KeyBody, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
        catalog = {entry["id"]: entry for entry in _catalog()}
        entry = catalog.get(body.provider)
        if entry is None:
            raise HTTPException(400, f"Unknown provider: {body.provider}")
        if entry["authKind"] != "apiKey":
            raise HTTPException(400, f"{body.provider} 不使用 API key（auth: {entry['authKind']}）。")
        key = body.key.strip()
        if not key:
            raise HTTPException(400, "API key 不能为空。")
        from misaka.ai.auth.types import ApiKeyCredential

        store = await _credentials_store()

        async def update(_current: Any) -> Any:
            return ApiKeyCredential(type="api_key", key=key)

        try:
            await store.modify(body.provider, update)
        except Exception as error:  # noqa: BLE001
            raise HTTPException(500, f"写入凭证失败：{error}") from error
        return {"ok": True, "provider": body.provider, "keyTail": _mask(key)}

    @router.delete("/apikey/{provider}")
    async def delete_apikey(provider: str, _: None = Depends(auth.require_auth)) -> dict[str, Any]:
        store = await _credentials_store()
        try:
            await store.delete(provider)
        except Exception as error:  # noqa: BLE001
            raise HTTPException(500, f"删除凭证失败：{error}") from error
        return {"ok": True}

    return router
