# misaka-web

[MISAKA](https://github.com/Luciole-Studio/Misaka-Agent)（人文社科多智能体研究系统）的 Web 面板。界面以 MISAKA 自带的终端面板为蓝本：左侧是 workspace / 研究运行 / 会话（带状态圆点），顶部是 Last Order 与研究运行标签页，底部是工作区路径与模型状态栏；暗色主题、玫红强调色、等宽字体。

上游引擎不做任何改动——Web 后端以 `misaka chat` 同样的方式在进程内托管 Last Order 会话、以 `misaka research` 同样的方式驱动研究运行，只是把 TUI 换成了浏览器。

## 功能（v1）

- **与 Last Order 聊天**：流式输出、思考块、工具调用折叠卡、`/` 命令自动补全、输入历史、排队消息、中断
- **研究运行**：
  - 从聊天输入 `/research ...`（与 TUI 完全同构，进度以卡片流入对话），或点 `＋` 用 Web 表单发起（9 项参数与 `/research` 选择器一致）
  - 运行看板：状态/阶段/wave/节点数/卡片数、节点列表（depth、状态、last_error）、任务卡列表
  - **DAG 图谱**：从引擎 `views.snapshot()` 渲染分层 SVG（按 status 着色，点击看节点详情）
  - 产物查看：plan.md / synthesis.md / critique.md / divergence.md / 最终报告（Markdown 渲染）
  - 操作：停止 / 恢复（可带澄清回答）/ tell（向某节点的 Last Order 递话）/ 改限额
  - 计划审批：awaiting_approval 状态节点显示红色圆点，通过 tell 对话放行
- **对话框桥接**：上游 `ExtensionUIContext` 协议的实现——`/research` 参数选择器、ask_user 提问等自动变成浏览器弹窗
- **模型与密钥管理**：侧边栏 `⚙ 模型与密钥` ——切换默认 provider/model（从引擎目录里选，42 家服务商）、写入/删除 API key（只显示尾号）；经引擎的 `AuthStorage` 加锁写入 `credentials/auth.json`，模型写 `settings.json`，新会话生效，可一键重开
- **认证**：服务器密码（cookie 会话），通过 `MISAKA_WEB_PASSWORD` 开关

## 目录

```
misaka-web/
├── upstream/Misaka-Agent/   上游源码克隆（只读参考）
├── backend/misaka_web/      FastAPI 后端
│   ├── app.py               路由 / 静态托管 / WebSocket
│   ├── host.py              进程内托管 Last Order 会话（role_session_setup 组装）
│   ├── webui.py             ExtensionUIContext 的浏览器实现
│   ├── research.py          研究 REST（runs/snapshot/artifacts/usage + 操作）
│   ├── driver.py            无头研究驱动子进程（JSON 进度线）
│   ├── events.py            引擎事件 → WebSocket 桥
│   └── auth.py              密码登录 + 签名 cookie
├── frontend/                React + TS + Vite 单页应用
├── deploy/                  Dockerfile + docker-compose.yml
└── workspace/               默认工作区（本项目文件夹里留了一个示例）
```

## 部署到 Linux 服务器（Docker）

前置：已装 Docker 与 docker compose 插件。

```bash
git clone <你的仓库> misaka-web && cd misaka-web   # 或直接把本目录传上服务器
cd deploy
cp .env.example .env                                # 设置 MISAKA_WEB_PASSWORD
mkdir -p workspace
docker compose up -d --build
```

首次初始化（配置模型凭证、创建 Sister）：

```bash
docker compose exec misaka-web misaka setup     # 交互式：选 provider、填 API key
docker compose exec misaka-web misaka create 10032
```

然后访问 `http://服务器IP:8787`，输入密码即可。数据全部落在两个卷里：`misaka-data`（`~/.misaka`：凭证、会话、看板数据库）和 `./workspace`（研究产物）。

反向代理（可选）：在 nginx/caddy 前置 HTTPS；WebSocket 路径是 `/ws`，记得转发升级头。

## 本地开发（不依赖 Docker）

需要 Python ≥3.12 与 Node ≥20（本仓库 `tools/` 下有一份便携版 Node）：

```bash
python -m venv .venv
.venv/Scripts/pip install fastapi "uvicorn[standard]" itsdangerous
# 按所用 provider 装对应 extra：anthropic / openai / google / bedrock（全部用 [providers]）
# 例：DeepSeek 走 openai-completions API，需要 openai extra
.venv/Scripts/pip install -e "./upstream/Misaka-Agent[openai]"
(cd frontend && npm install && npm run build)
.venv/Scripts/python -m misaka_web --workspace ./workspace --password test123
# 开发时另开前端热更新：(cd frontend && npm run dev)，代理已指向 :8787
```

模型凭证写在 `~/.misaka/credentials/auth.json`（如 `{"deepseek": {"type": "api_key", "key": "sk-…"}}`），默认模型写在 `~/.misaka/settings.json`（`{"defaultProvider": "deepseek", "defaultModel": "deepseek-flash"}`）；`misaka setup` 可代替手工编辑。研究运行至少需要一个 Sister：`misaka create 10032`。

## 安全与已知边界

- 密码认证是单用户共享口令，适合个人服务器；要公网暴露请务必设置强密码并前置 HTTPS
- 后端进程重启会中断正在驱动的研究运行（与退出 TUI 面板同性质）；租约 300s 后可在看板里 resume
- API 直接发起的运行在独立子进程中驱动（驱动租约隔离）；从聊天发起的运行由托管会话进程驱动（与 TUI 同构）
- `custom()` 对话框完整支持 ask_user 形态；其他自定义 TUI 组件会降级为提示并取消
- Sister 直接聊天、文件浏览器、多 workspace 在二期

## 与上游的接缝（改上游版本时检查）

| 接缝 | 位置 |
|---|---|
| 会话组装 | `misaka.cli.chat::assembly`、`misaka.core.wiring::role_session_setup` |
| 无头运行时 | `misaka.cli.engine::createRuntimeFactory`、`misaka.core.agent_session_runtime::createAgentSessionRuntime` |
| UI 注入 | `AgentSession.bindExtensions({"uiContext": …, "mode": "tui"})` |
| 事件线格式 | `misaka.modes.json_event::toJsonEvent`（`platform/session.py::event_line`） |
| 研究状态 | `misaka.core.research`：`runs.listing/summary/nodes/tasks/artifacts`、`views.snapshot`、`usage.run_usage` |
| 运行操作 | `runs.request_stop/resume/update_limits`、`window.tell`、`workflow.run(resume=…)` |
