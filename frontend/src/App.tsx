import { useEffect, useState } from 'react'
import { useStore } from './state'
import { ChatView } from './components/ChatView'
import { Dialogs } from './components/Dialogs'
import { SettingsDialog } from './components/SettingsDialog'
import { SistersDialog } from './components/SistersDialog'
import { HelpDialog } from './components/HelpDialog'
import { FilesTab } from './components/FilesTab'
import { WorkspacesDialog } from './components/WorkspacesDialog'
import { RenameDialog } from './components/RenameDialog'
import { Sidebar } from './components/Sidebar'
import { StatusBar } from './components/StatusBar'
import { TabBar } from './components/TabBar'
import { Dashboard } from './components/research/Dashboard'
import { RunForm } from './components/research/RunForm'

export function App() {
  const authenticated = useStore((s) => s.authenticated)
  const authEnabled = useStore((s) => s.authEnabled)
  const status = useStore((s) => s.status)
  const tab = useStore((s) => s.tab)
  const setTab = useStore((s) => s.setTab)
  const toasts = useStore((s) => s.toasts)
  const connected = useStore((s) => s.connected)
  const runs = useStore((s) => s.runs)
  const sidebarOpen = useStore((s) => s.sidebarOpen)
  const setSidebarOpen = useStore((s) => s.setSidebarOpen)

  useEffect(() => {
    useStore.getState().init().catch(() => {})
  }, [])

  // Poll runs so the sidebar dots stay honest even without WS driver traffic.
  // Hooks stay unconditional: the login gate is an ordinary return below.
  useEffect(() => {
    if (authEnabled && !authenticated) return
    const timer = window.setInterval(() => useStore.getState().refreshRuns().catch(() => {}), 4000)
    return () => window.clearInterval(timer)
  }, [authEnabled, authenticated])

  if (authEnabled && !authenticated) return <Login />

  return (
    <div className="app">
      {sidebarOpen && (
        <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />
      )}
      <Sidebar onPickRun={(id) => setTab(`run:${id}`)} />
      <div className="main">
        <div className="mobile-bar">
          <button className="burger" onClick={() => setSidebarOpen(!sidebarOpen)} aria-label="菜单">☰</button>
          <span className="brand">MISAKA</span>
        </div>
        <TabBar />
        {tab === 'chat' ? <ChatView />
          : tab === 'files' ? <FilesTab />
          : <RunTab runId={tab.slice(4)} runs={runs} />}
        <StatusBar />
      </div>
      <Dialogs />
      <RunForm />
      <SettingsDialog />
      <SistersDialog />
      <HelpDialog />
      <RenameDialog />
      <WorkspacesDialog />
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>{t.message}</div>
      ))}
      {!connected && <div className="toast warning">连接已断开 —— 正在重试…</div>}
      {status && !status.configured && (
        <div className="toast warning">misaka 尚未配置：{status.configError ?? '请在服务器上运行 misaka setup'}</div>
      )}
    </div>
  )
}

function RunTab({ runId, runs }: { runId: string; runs: ReturnType<typeof useStore.getState>['runs'] }) {
  const exists = runs.some((r) => r.id === runId)
  return exists ? <Dashboard runId={runId} />
    : <div className="chat" style={{ color: 'var(--fg-faint)' }}>找不到运行 {runId}</div>
}

function Login() {
  const login = useStore((s) => s.login)
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      await login(password)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-screen">
      <div className="login-box">
        <h1>MISAKA</h1>
        <div className="sub">Misaka Network · Web 面板</div>
        <input type="password" placeholder="访问密码"
               value={password}
               onChange={(e) => setPassword(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
               autoFocus />
        {error && <div style={{ color: 'var(--error)', fontSize: 12.5 }}>{error}</div>}
        <button className="primary" disabled={busy || !password} onClick={submit}>
          {busy ? '登录中…' : '登录'}
        </button>
      </div>
    </div>
  )
}
