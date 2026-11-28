# misaka-web: the MISAKA research agent with a browser panel.
# Two stages: build the React SPA with Node, then ship it with the FastAPI
# backend and the misaka engine (misaka[providers]) in one Python image.

# ---- stage 1: frontend ----------------------------------------------------------
FROM node:22-slim AS frontend
# China servers: build with --build-arg NPM_REGISTRY=https://registry.npmmirror.com
ARG NPM_REGISTRY=https://registry.npmjs.org
WORKDIR /build
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm config set registry $NPM_REGISTRY && npm install --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# ---- stage 2: backend + engine ---------------------------------------------------
FROM python:3.12-slim

# China servers: build with --build-arg PIP_INDEX_URL=https://pypi.tuna.tsinghua.edu.cn/simple
ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=${PIP_INDEX_URL}

# Engine externals: git, ripgrep (grep tool), fd (find tool), poppler (PDF text).
# LibreOffice/ocrmypdf are optional; the engine degrades without them.
RUN apt-get update && apt-get install -y --no-install-recommends \
        git ripgrep fd-find poppler-utils tini \
    && rm -rf /var/lib/apt/lists/* \
    && ln -s /usr/bin/fdfind /usr/local/bin/fd

WORKDIR /app
COPY backend/pyproject.toml ./backend/
COPY backend/misaka_web ./backend/misaka_web
RUN pip install --no-cache-dir "misaka[providers] @ git+https://github.com/Luciole-Studio/Misaka-Agent.git" \
        fastapi "uvicorn[standard]" itsdangerous \
    && pip install --no-cache-dir --no-deps ./backend

COPY --from=frontend /build/dist ./frontend-dist

# State that should persist across rebuilds: mount a volume on these.
ENV MISAKA_WEB_WORKSPACE=/workspace \
    MISAKA_WEB_DIST=/app/frontend-dist \
    PYTHONUNBUFFERED=1
RUN mkdir -p /workspace /data/misaka-home && chmod 777 /workspace
VOLUME /workspace

EXPOSE 8787
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["python", "-m", "misaka_web", "--host", "0.0.0.0", "--port", "8787"]
