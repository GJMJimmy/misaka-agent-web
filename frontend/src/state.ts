// The chat model: saved JSONL entries replayed into items, live engine events folded in
// exactly the way the terminal's InteractiveMode.handleEvent does.
import { create } from 'zustand'
import { api, Socket, type HostState, type RunRow, type SavedSession, type ServerMessage,
         type SessionEntry, type StatusInfo } from './api'

export interface Usage {
  input?: number
  output?: number
  cacheRead?: number
  cacheWrite?: number
  [key: string]: number | undefined
}

export interface ToolResult {
  text: string
  isError: boolean
  detail?: any[]
}

export type ChatItem =
  | { kind: 'user'; id: string; text: string }
  | { kind: 'assistant'; id: string; thinking: string; text: string; streaming: boolean;
      stopReason?: string; errorMessage?: string }
  | { kind: 'tool'; id: string; toolCallId: string; name: string; args: string;
      argsComplete: boolean; running: boolean; result?: ToolResult; durationMs?: number | null }
  | { kind: 'custom'; id: string; customType: string; content: string; details?: any }
  | { kind: 'compaction'; id: string; summary: string; tokensBefore?: number }
  | { kind: 'system'; id: string; text: string }

export interface DialogState {
  dialogId: string
  kind: string
  title?: string
  message?: string
  placeholder?: string
  prefill?: string
  options?: string[]
  questions?: { header: string; question: string; multiSelect: boolean;
                options: { label: string; description?: string; preview?: string }[] }[]
}

export interface Toast { id: number; message: string; kind: string }

interface Store {
  connected: boolean
  status: StatusInfo | null
  authEnabled: boolean
  authenticated: boolean
  hostState: HostState | null
  items: ChatItem[]
  usage: Usage | null
  working: string | null
  dialogs: DialogState[]
  toasts: Toast[]
  tab: string            // 'chat' or 'run:<id>'
  runs: RunRow[]
  savedSessions: SavedSession[]
  runFormOpen: boolean
  setRunForm: (open: boolean) => void
  settingsOpen: boolean
  setSettingsOpen: (open: boolean) => void
  sistersOpen: boolean
  setSistersOpen: (open: boolean) => void
  helpOpen: boolean
  setHelpOpen: (open: boolean) => void
  renameOpen: boolean
  setRenameOpen: (open: boolean) => void
  workspacesOpen: boolean
  setWorkspacesOpen: (open: boolean) => void
  theme: 'dark' | 'light'
  toggleTheme: () => void
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean) => void
  localToast: (message: string, kind?: string) => void
  login: (password: string) => Promise<void>
  logout: () => Promise<void>
  refreshRuns: () => Promise<void>
  refreshSessions: () => Promise<void>
  openSession: (path?: string | null, who?: string | null) => Promise<void>
  closeSession: () => Promise<void>
  renameSession: (name: string) => Promise<void>
  switchWorkspace: (path: string) => Promise<void>
  send: (text: string) => void
  abort: () => void
  answerDialog: (dialogId: string, value: unknown) => void
  setTab: (tab: string) => void
  socket: Socket
  init: () => Promise<void>
}

let toastId = 0

// Theme: remembered choice, falling back to the system preference on first visit.
function initialTheme(): 'dark' | 'light' {
  const stored = localStorage.getItem('misaka-theme')
  if (stored === 'light' || stored === 'dark') return stored
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function applyTheme(theme: 'dark' | 'light') {
  document.documentElement.dataset.theme = theme
}

function textOf(content: any): string {
  if (!Array.isArray(content)) return typeof content === 'string' ? content : ''
  return content.filter((b: any) => b?.type === 'text').map((b: any) => b.text ?? '').join('')
}

function argText(args: any): string {
  if (typeof args === 'string') return args
  try { return JSON.stringify(args, null, 1) } catch { return String(args) }
}

function resultOf(result: any): ToolResult {
  const parts = Array.isArray(result) ? result : result?.content
  const text = Array.isArray(parts)
    ? parts.map((b: any) => (typeof b === 'string' ? b : b?.text ?? '')).join('\n').trim()
    : textOf(result)
  return { text: text || '(empty)', isError: !!result?.isError, detail: Array.isArray(parts) ? parts : undefined }
}

export const useStore = create<Store>((set, get) => {
  function pushItem(item: ChatItem) {
    set((s) => ({ items: [...s.items, item] as ChatItem[] }))
  }
  function patchItem(id: string, patch: any) {
    set((s) => ({
      items: s.items.map((it) => (it.id === id ? (typeof patch === 'function' ? patch(it) : { ...it, ...patch }) as ChatItem : it)),
    }))
  }
  function findTool(toolCallId: string): ChatItem | undefined {
    return get().items.find((it) => it.kind === 'tool' && it.toolCallId === toolCallId)
  }

  // ---- JSONL entry -> item -----------------------------------------------------

  function applyEntry(entry: SessionEntry) {
    const type = entry.type
    if (type === 'message') {
      const message = entry.message
      if (!message) return
      const role = message.role
      if (role === 'user') {
        pushItem({ kind: 'user', id: entry.id ?? crypto.randomUUID(), text: textOf(message.content) })
      } else if (role === 'assistant') {
        pushItem(assistantFromMessage(entry.id ?? crypto.randomUUID(), message, false))
      } else if (role === 'toolResult') {
        const callId = message.toolCallId ?? (Array.isArray(message.content)
          ? message.content.find((b: any) => b?.toolCallId)?.toolCallId : undefined)
        const tool = callId ? findTool(callId) : undefined
        if (tool) patchItem(tool.id, { result: resultOf(message), running: false } as any)
      }
    } else if (type === 'custom_message' && entry.display !== false) {
      pushItem({ kind: 'custom', id: entry.id ?? crypto.randomUUID(),
                 customType: entry.customType ?? '', content: entry.content ?? '', details: entry.details })
    } else if (type === 'compaction' && entry.summary) {
      pushItem({ kind: 'compaction', id: entry.id ?? crypto.randomUUID(),
                 summary: entry.summary, tokensBefore: entry.tokensBefore })
    }
  }

  function assistantFromMessage(id: string, message: any, streaming: boolean): ChatItem {
    const blocks = Array.isArray(message.content) ? message.content : []
    let thinking = ''
    let text = ''
    for (const block of blocks) {
      if (block?.type === 'thinking') thinking += block.thinking ?? ''
      if (block?.type === 'text') text += block.text ?? ''
    }
    return { kind: 'assistant', id, thinking, text, streaming,
             stopReason: message.stopReason, errorMessage: message.errorMessage }
  }

  // ---- live engine events --------------------------------------------------------

  function handleEvent(ev: Record<string, any>) {
    const type = ev.type
    const streamingId = get().items.filter((it) => it.kind === 'assistant' && it.streaming).at(-1)?.id
    switch (type) {
      case 'agent_start':
        break
      case 'message_start': {
        const message = ev.message
        const role = message?.role
        if (role === 'user') {
          pushItem({ kind: 'user', id: crypto.randomUUID(), text: textOf(message.content) })
        } else if (role === 'assistant') {
          pushItem({ kind: 'assistant', id: crypto.randomUUID(), thinking: '', text: '', streaming: true })
        } else if (role === 'custom') {
          pushItem({ kind: 'custom', id: crypto.randomUUID(),
                     customType: message.customType ?? '', content: message.content ?? '',
                     details: message.details })
        }
        break
      }
      case 'message_update': {
        if (ev.usage) set({ usage: ev.usage })
        const ame = ev.assistantMessageEvent
        if (!ame || !streamingId) break
        const ameType = ame.type
        if (ameType === 'text_delta') {
          patchItem(streamingId, (it: any) => ({ ...it, text: it.text + ame.delta }))
        } else if (ameType === 'thinking_delta') {
          patchItem(streamingId, (it: any) => ({ ...it, thinking: it.thinking + ame.delta }))
        } else if (ameType === 'toolcall_start') {
          const callId = ame.id ?? crypto.randomUUID()
          if (!findTool(callId)) {
            pushItem({ kind: 'tool', id: crypto.randomUUID(), toolCallId: callId,
                       name: ame.toolName ?? '?', args: '', argsComplete: false, running: false })
          }
        } else if (ameType === 'toolcall_delta') {
          const tool = get().items.filter((it: ChatItem) => it.kind === 'tool').at(-1)
          if (tool) patchItem(tool.id, (it: any) => ({ ...it, args: it.args + ame.delta }))
        } else if (ameType === 'toolcall_end') {
          const callId = ame.toolCall?.id
          const tool = callId ? findTool(callId) : undefined
          if (tool) patchItem(tool.id, { args: argText(ame.toolCall?.arguments), argsComplete: true } as any)
        } else if (ameType === 'error') {
          patchItem(streamingId, { errorMessage: ame.error?.errorMessage ?? 'stream error' } as any)
        }
        break
      }
      case 'message_end': {
        const message = ev.message
        const role = message?.role
        if (role === 'assistant' && streamingId) {
          const item = assistantFromMessage(streamingId, message, false)
          patchItem(streamingId, item)
        } else if (role === 'toolResult') {
          const callId = message.toolCallId ?? (Array.isArray(message.content)
            ? message.content.find((b: any) => b?.toolCallId)?.toolCallId : undefined)
          const tool = callId ? findTool(callId) : undefined
          if (tool) patchItem(tool.id, { result: resultOf(message), running: false } as any)
        }
        break
      }
      case 'tool_execution_start': {
        if (ev.parentToolCallId) break
        const tool = findTool(ev.toolCallId)
        if (tool) patchItem(tool.id, { running: true, args: argText(ev.args) ?? (tool as any).args } as any)
        else pushItem({ kind: 'tool', id: crypto.randomUUID(), toolCallId: ev.toolCallId,
                        name: ev.toolName, args: argText(ev.args), argsComplete: true, running: true })
        break
      }
      case 'tool_execution_update': {
        const tool = findTool(ev.toolCallId)
        if (tool) patchItem(tool.id, { result: resultOf(ev.partialResult) } as any)
        break
      }
      case 'tool_execution_end': {
        const tool = findTool(ev.toolCallId)
        if (tool) patchItem(tool.id, { result: resultOf(ev.result), running: false,
                                       durationMs: ev.durationMs } as any)
        break
      }
      case 'agent_end': {
        // a turn's streaming item is finalized by message_end; sweep any stragglers
        set((s) => ({ items: s.items.map((it): ChatItem => it.kind === 'assistant' && it.streaming
          ? { ...it, streaming: false, stopReason: it.stopReason ?? 'aborted' } : it) }))
        get().refreshRuns().catch(() => {})
        break
      }
      case 'entry_appended': {
        applyEntry(ev.entry)
        break
      }
      case 'auto_retry_start':
        pushItem({ kind: 'system', id: crypto.randomUUID(),
                   text: ev.message ?? 'Retrying after an error…' })
        break
      case 'auto_retry_end':
        pushItem({ kind: 'system', id: crypto.randomUUID(), text: 'Retry succeeded.' })
        break
      default:
        break
    }
  }

  const socket = new Socket()
  socket.onMessage = (msg: ServerMessage) => {
    switch (msg.type) {
      case 'event':
        handleEvent(msg.data)
        break
      case 'host_state':
        set({ hostState: msg.data })
        break
      case 'toast':
        set((s) => ({ toasts: [...s.toasts.slice(-4), { id: ++toastId, message: msg.message, kind: msg.kind ?? 'info' }] }))
        window.setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== toastId) })), 6000)
        break
      case 'dialog':
        set((s) => ({ dialogs: [...s.dialogs, msg as unknown as DialogState] }))
        break
      case 'dialog_closed':
        set((s) => ({ dialogs: s.dialogs.filter((d) => d.dialogId !== msg.dialogId) }))
        break
      case 'working':
        set({ working: msg.visible === false ? null : (msg.message ?? get().working) })
        break
      case 'title':
        document.title = msg.title || 'MISAKA'
        break
      case 'driver':
      case 'driver_exit':
      case 'created':
        get().refreshRuns().catch(() => {})
        break
      default:
        break
    }
  }
  socket.onDown = () => set({ connected: false })

  return {
    connected: false,
    status: null,
    authEnabled: true,
    authenticated: false,
    hostState: null,
    items: [],
    usage: null,
    working: null,
    dialogs: [],
    toasts: [],
    tab: 'chat',
    runs: [],
    savedSessions: [],
    runFormOpen: false,
    settingsOpen: false,
    sistersOpen: false,
    helpOpen: false,
    renameOpen: false,
    workspacesOpen: false,
    theme: initialTheme(),
    sidebarOpen: false,

    socket,

    async init() {
      applyTheme(get().theme)
      const me = await api.me().catch(() => ({ authenticated: false, authEnabled: true }))
      set({ authEnabled: me.authEnabled, authenticated: me.authenticated })
      socket.connect()
      if (me.authenticated || !me.authEnabled) {
        const status = await api.status().catch(() => null)
        set({ status, connected: true })
        if (status?.session) {
          const replay = await api.replay().catch(() => null)
          if (replay) {
            set({ items: [], hostState: status.session })
            replay.entries.forEach(applyEntry)
          }
        }
        get().refreshRuns().catch(() => {})
        get().refreshSessions().catch(() => {})
      }
    },

    async login(password) {
      await api.login(password)
      set({ authenticated: true })
      await get().init()
    },

    async logout() {
      await api.logout()
      set({ authenticated: false, items: [], hostState: null, runs: [], savedSessions: [] })
    },

    async refreshRuns() {
      try {
        const { runs } = await api.runs()
        set({ runs })
      } catch { /* backend not ready */ }
    },

    async refreshSessions() {
      try {
        const who = get().hostState?.who
        const { sessions } = await api.sessions(who)
        set({ savedSessions: sessions })
      } catch { /* backend not ready */ }
    },

    async openSession(path, who) {
      try {
        const info = await api.openSession(path ?? null, who ?? null)
        set({ hostState: info, items: [], usage: null, tab: 'chat' })
        const replay = await api.replay().catch(() => null)
        if (replay) replay.entries.forEach(applyEntry)
        get().refreshSessions().catch(() => {})
      } catch (e) {
        const raw = e instanceof Error ? e.message : String(e)
        const setupHint = /no model|no configured authentication|not ready/i.test(raw)
        get().localToast(setupHint
          ? '还没有配置可用的模型——在 ⚙ 模型与密钥 里选服务商并保存 API key，然后在容器里运行 misaka create 10032。'
          : `打开对话失败：${raw}`, 'error')
      }
    },

    async renameSession(name) {
      await api.renameSession(name)
      get().localToast(`对话已命名为「${name}」。`, 'info')
      get().refreshSessions().catch(() => {})
    },

    async switchWorkspace(path) {
      await api.switchWorkspace(path)
      set({ hostState: null, items: [], usage: null, runs: [], savedSessions: [], tab: 'chat' })
      const status = await api.status().catch(() => null)
      set({ status })
      get().refreshRuns().catch(() => {})
      get().refreshSessions().catch(() => {})
      get().localToast(`已切换工作区：${path}`, 'info')
    },

    async closeSession() {
      await api.closeSession()
      set({ hostState: null, items: [], usage: null, tab: 'chat' })
    },

    send(text) { get().socket.send({ type: 'input', text }) },
    abort() { get().socket.send({ type: 'abort' }) },
    answerDialog(dialogId, value) { get().socket.send({ type: 'dialog_response', dialogId, value }) },
    setTab(tab) { set({ tab }) },
    setRunForm(open) { set({ runFormOpen: open }) },
    setSettingsOpen(open) { set({ settingsOpen: open }) },
    setSistersOpen(open) { set({ sistersOpen: open }) },
    setHelpOpen(open) { set({ helpOpen: open }) },
    setRenameOpen(open) { set({ renameOpen: open }) },
    setWorkspacesOpen(open) { set({ workspacesOpen: open }) },

    toggleTheme() {
      const theme = get().theme === 'light' ? 'dark' : 'light'
      localStorage.setItem('misaka-theme', theme)
      applyTheme(theme)
      set({ theme })
    },

    setSidebarOpen(open) { set({ sidebarOpen: open }) },

    // Frontend-raised toast (backend toasts arrive over WS with the same shape).
    localToast(message: string, kind: string = 'error') {
      const id = ++toastId
      set((s) => ({ toasts: [...s.toasts.slice(-4), { id, message, kind }] }))
      window.setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 9000)
    },
  }
})

// ---- slash commands -------------------------------------------------------------
// Only engine-side commands are listed: they dispatch inside session.prompt and
// therefore work in the web backend. TUI builtins (/model, /new, /name, /fork,
// /compact, …) live in the terminal's onSubmit and would reach the model as plain
// text here; /sister would execv the process and is blocked server-side.

// Engine status values rendered in badges/dots, in Chinese.
export const STATUS_CN: Record<string, string> = {
  active: '运行中', executing: '执行中', running: '执行中', claimed: '已认领',
  ready: '待执行', todo: '待启动', queued: '排队中', planned: '已规划',
  awaiting_approval: '待审批', waiting_input: '等待输入', stopping: '停止中',
  done: '完成', stopped: '已停止', failed: '失败', error: '出错', killed: '已终止',
  cancelled: '已取消', paused: '已暂停', reviewing: '评审中',
}

export function statusLabel(status: string | undefined | null): string {
  if (!status) return ''
  return STATUS_CN[status] ?? status
}

export const SLASH_COMMANDS: { cmd: string; desc: string }[] = [
  { cmd: '/research', desc: '发起研究运行，或查看状态/停止/恢复/递话/改限额/关闭' },
  { cmd: '/create', desc: '新建一个 Sister（弹出浏览器表单填写编号/职责/模型）' },
  { cmd: '/remove', desc: '移除一个 Sister（其任务历史与工作区保留）' },
  { cmd: '/agents', desc: '查看后台运行的子代理' },
  { cmd: '/commit', desc: '把工作区的改动提交到 git（会先让你确认文件）' },
  { cmd: '/reload-skills', desc: '重新加载技能' },
]
