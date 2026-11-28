"""``python -m misaka_web``: start the backend server.

    python -m misaka_web --workspace ~/research --password hunter2 --port 8787
"""
from __future__ import annotations

import argparse
import os


def main() -> None:
    parser = argparse.ArgumentParser(prog="misaka-web", description="Web UI for MISAKA")
    parser.add_argument("--host", default="127.0.0.1", help="bind address (default 127.0.0.1; use 0.0.0.0 on a server)")
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--workspace", default=None, help="project folder research runs and chat work in")
    parser.add_argument("--password", default=None, help="access password; MISAKA_WEB_PASSWORD also works")
    args = parser.parse_args()

    if args.workspace:
        os.environ["MISAKA_WEB_WORKSPACE"] = str(args.workspace)
    if args.password:
        os.environ["MISAKA_WEB_PASSWORD"] = args.password

    import uvicorn

    uvicorn.run("misaka_web.app:app", host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
