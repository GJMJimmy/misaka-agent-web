// REST client and the WebSocket bridge with auto-reconnect + replay.

export interface HostState {
  sessionId?: string | null
  sessionFile?: string | null
  cwd?: string | null
  who?: string
  model?: { id: string; provider: string; contextWindow: number } | null
  thinkingLevel?: string | null
  isStreaming?: boolean
  isIdle?: boolean
}

export interface WorkspaceListing {
  dir: string
  entries: { name: string; type: 'dir' | 'file'; size: number; mtime: number }[]
}

export interface StatusInfo {
  configured: boolean
  configError?: string | null
  workspace: string
  authEnabled: boolean
  defaultModel?: string | null
  sisters: { id: string }[]
  session: HostState | null
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    let detail = `${res.status}`
    try {
      const data = await res.json()
      detail = data.detail || detail
    } catch { /* not json */ }
    throw new Error(detail)
  }
  return res.json() as Promise<T>
}

export const api = {
  me: () => request<{ authenticated: boolean; authEnabled: boolean }>('GET', '/api/me'),
  login: (password: string) => request<{ ok: boolean }>('POST', '/api/login', { password }),
  logout: () => request<{ ok: boolean }>('POST', '/api/logout'),
  status: () => request<StatusInfo>('GET', '/api/status'),
  sessions: (who?: string) =>
    request<{ sessions: SavedSession[] }>(
      'GET', `/api/sessions${who && who !== 'last-order' ? `?who=${encodeURIComponent(who)}` : ''}`),
  openSession: (sessionFile?: string | null, who?: string | null) =>
    request<HostState>('POST', '/api/session', { sessionFile: sessionFile ?? null, who: who ?? null }),
  closeSession: () => request<{ ok: boolean }>('DELETE', '/api/session'),
  replay: () => request<{ header: unknown; entries: SessionEntry[] }>('GET', '/api/session/replay'),
  runs: () => request<{ runs: RunRow[] }>('GET', '/api/runs'),
  run: (id: string) => request<RunDetail>('GET', `/api/runs/${id}`),
  runGraph: (id: string) => request<GraphSnapshot>('GET', `/api/runs/${id}/graph`),
  runUsage: (id: string) => request<unknown>('GET', `/api/runs/${id}/usage`),
  runArtifacts: (id: string) =>
    request<{ artifacts: ArtifactRow[] }>('GET', `/api/runs/${id}/artifacts`),
  runFile: (id: string, path: string) =>
    request<{ path: string; content: string }>(
      'GET', `/api/runs/${id}/file?path=${encodeURIComponent(path)}`),
  startRun: (spec: Record<string, unknown>) => request<{ run: RunRow }>('POST', '/api/runs/start', spec),
  stopRun: (id: string) => request<{ ok: boolean }>('POST', `/api/runs/${id}/stop`, {}),
  resumeRun: (id: string, answer: string) =>
    request<{ ok: boolean }>('POST', `/api/runs/${id}/resume`, { answer }),
  tellRun: (id: string, text: string, nodeId?: string | null) =>
    request<{ ok: boolean; session?: string }>('POST', `/api/runs/${id}/tell`, { text, node_id: nodeId ?? null }),
  limitsRun: (id: string, changes: Record<string, number>) =>
    request<unknown>('POST', `/api/runs/${id}/limits`, changes),
  renameSession: (name: string) => request<{ ok: boolean; name: string }>('POST', '/api/session/rename', { name }),
  workspaceFiles: (dir: string) =>
    request<WorkspaceListing>('GET', `/api/workspace/files?dir=${encodeURIComponent(dir)}`),
  workspaceFile: (path: string) =>
    request<{ path: string; content: string }>('GET', `/api/workspace/file?path=${encodeURIComponent(path)}`),
  workspaces: () => request<{ current: string; workspaces: string[] }>('GET', '/api/workspaces'),
  switchWorkspace: (path: string) =>
    request<{ ok: boolean; workspace: string }>('POST', '/api/workspaces', { path }),
  settings: () => request<ModelSettings>('GET', '/api/settings'),
  providers: () => request<{ providers: ProviderInfo[] }>('GET', '/api/settings/providers'),
  sisterRoster: () => request<{ sisters: SisterInfo[] }>('GET', '/api/sisters'),
  editSister: (id: string, patch: Partial<Pick<SisterInfo, 'specialty' | 'voice' | 'model' | 'thinking'>>) =>
    request<{ ok: boolean; updated: Record<string, string>; sister: SisterInfo }>('PATCH', `/api/sisters/${id}`, patch),
  setModel: (provider: string, model: string) =>
    request<{ ok: boolean; defaultProvider: string; defaultModel: string }>('POST', '/api/settings/model',
      { provider, model }),
  setApiKey: (provider: string, key: string) =>
    request<{ ok: boolean; provider: string; keyTail: string }>('POST', '/api/settings/apikey',
      { provider, key }),
  deleteApiKey: (provider: string) =>
    request<{ ok: boolean }>('DELETE', `/api/settings/apikey/${provider}`),
}

export interface ModelSettings {
  defaultProvider: string
  defaultModel: string
  credentials: Record<string, { type: string; keyTail?: string }>
}

export interface ProviderInfo {
  id: string
  name: string
  authKind: 'apiKey' | 'oauth' | 'none'
  models: { id: string; name: string; contextWindow?: number | null }[]
}

export interface SisterInfo {
  id: string
  specialty: string
  voice: string
  model: string
  thinking: string
}

// ---- types shared with the backend -------------------------------------------

export interface SavedSession {
  id: string
  name: string
  path: string
  mtime: number
  cwd?: string
  size: number
}

export interface RunRow {
  id: string
  workspace: string
  question: string
  status: string
  phase: string
  wave?: number
  created_at?: string
  final_artifact?: string | null
  last_error?: string | null
  limits?: Record<string, unknown>
  [key: string]: unknown
}

export interface RunDetail {
  run: RunRow
  summary: {
    id: string
    status: string
    phase: string
    wave: number
    limits: { max_depth: number; parallel: number; sister_parallel: number; max_followups: number; max_revisions: number; max_nodes: number } & Record<string, unknown>
    tasks: number
    nodes: number
    undisposed_issues: number
    pending_options: number
    stop_requested: boolean
    final_artifact: string | null
    last_error: string | null
  }
  nodes: RunNode[]
  tasks: RunTask[]
}

export interface RunNode {
  id: string
  question: string
  depth: number
  status: string
  kind?: string
  parents?: string[]
  children?: string[]
  session_file?: string | null
  last_error?: string | null
  [key: string]: unknown
}

export interface RunTask {
  id: string
  run_id: string
  node_id?: string
  title?: string
  assignee?: string | null
  status: string
  round?: number
  attempt?: number
  kind?: string
  [key: string]: unknown
}

export interface ArtifactRow {
  id?: string
  kind?: string
  title?: string
  path?: string
  sha256?: string
  [key: string]: unknown
}

export interface GraphSnapshot {
  run: { id: string; question: string; status: string; phase: string } & Record<string, unknown>
  nodes: {
    id: string
    question: string
    depth: number
    status: string
    kind: string
    parents: string[]
    children: string[]
    reached_by?: string[]
    issues?: { disposition: string }[]
    red_team?: string | null
    cards?: { id: string; title: string; status: string; kind?: string; assignee?: string | null }[]
    files?: Record<string, string>
    dissolves?: boolean
  }[]
  decisions?: {
    id: string
    node: string
    question?: string
    options: { id: string; label: string; premise?: string; outcome?: string; opened?: string | null }[]
  }[]
  relations?: unknown[]
  reconciles?: unknown[]
  [key: string]: unknown
}

// ---- session entries (JSONL transcript) ---------------------------------------

export type SessionEntry = Record<string, any> & { id?: string; type?: string; timestamp?: number }

// ---- WebSocket ----------------------------------------------------------------

export type ServerMessage =
  | { type: 'event'; data: Record<string, any> }
  | { type: 'host_state'; data: HostState | null }
  | { type: 'toast'; message: string; kind?: string }
  | { type: 'dialog'; dialogId: string; kind: string; [key: string]: unknown }
  | { type: 'dialog_closed'; dialogId: string }
  | { type: 'status'; key: string; text: string | null }
  | { type: 'working'; message?: string | null; visible?: boolean }
  | { type: 'widget'; key: string; content?: unknown }
  | { type: 'title'; title: string }
  | { type: 'pong' }
  | { type: 'driver'; runId: string; data: Record<string, any> }
  | { type: 'driver_exit'; runId: string; code: number }
  | { type: 'created'; runId: string }

export class Socket {
  private ws: WebSocket | null = null
  private retry = 0
  private timer: number | null = null
  onMessage: ((msg: ServerMessage) => void) | null = null
  onDown: (() => void) | null = null

  connect() {
    this.disconnect()
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${proto}://${location.host}/ws`)
    this.ws = ws
    ws.onmessage = (ev) => {
      try {
        this.onMessage?.(JSON.parse(ev.data) as ServerMessage)
      } catch { /* malformed frame */ }
    }
    ws.onopen = () => { this.retry = 0 }
    ws.onclose = () => {
      if (this.ws !== ws) return
      this.ws = null
      this.onDown?.()
      const delay = Math.min(8000, 500 * 2 ** this.retry++)
      this.timer = window.setTimeout(() => this.connect(), delay)
    }
    ws.onerror = () => ws.close()
  }

  disconnect() {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null }
    const ws = this.ws
    if (ws) { this.ws = null; ws.close() }
  }

  send(msg: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg))
    }
  }
}
