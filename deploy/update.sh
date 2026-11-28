#!/bin/sh
# 服务器上的一键更新：拉取 ghcr.io 最新镜像并重建容器。
# 用法：sh update.sh   （在任意目录执行均可）
set -e

IMAGE=ghcr.io/gjmjimmy/misaka-agent-web:latest

echo "==> 拉取最新镜像..."
docker pull "$IMAGE"

echo "==> 重建容器..."
docker rm -f misaka-web 2>/dev/null || true

docker run -d --name misaka-web --restart unless-stopped -p 8787:8787 \
  -e MISAKA_WEB_PASSWORD="${MISAKA_WEB_PASSWORD:?请先 export MISAKA_WEB_PASSWORD=你的密码}" \
  -e MISAKA_WEB_WORKSPACE=/workspace \
  -e MISAKA_HOME=/data/misaka-home \
  -v misaka-data:/data/misaka-home \
  -v /www/wwwroot/misaka-web-workspace:/workspace \
  "$IMAGE"

echo "==> 完成：http://服务器IP:8787"
