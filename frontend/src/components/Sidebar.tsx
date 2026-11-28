import { statusLabel, useStore } from '../state'

// The panel's left rail: sessions and agents with the TUI's status dots
// (红 阻塞 · 黄 工作中 · 青 完成 · 绿 空闲).

export type DotKind = 'red' | 'yellow' | 'teal' | 'green' | 'hollow'

export function Dot({ kind }: { kind: DotKind }) {
  return <span className={`dot ${kind}`} />
}

export function Sidebar({ onPickRun }: { onPickRun: (id: string) => void }) {
  const status = useStore((s) => s.status)
  const runs = useStore((s) => s.runs)
  const savedSessions = useStore((s) => s.savedSessions)
  const hostState = useStore((s) => s.hostState)
  const openSession = useStore((s) => s.openSession)
  const closeSession = useStore((s) => s.closeSession)
  const setTab = useStore((s) => s.setTab)
  const tab = useStore((s) => s.tab)
  const setSettingsOpen = useStore((s) => s.setSettingsOpen)
  const setSistersOpen = useStore((s) => s.setSistersOpen)
  const setHelpOpen = useStore((s) => s.setHelpOpen)
  const setRenameOpen = useStore((s) => s.setRenameOpen)
  const setWorkspacesOpen = useStore((s) => s.setWorkspacesOpen)
  const theme = useStore((s) => s.theme)
  const toggleTheme = useStore((s) => s.toggleTheme)
  const sidebarOpen = useStore((s) => s.sidebarOpen)
  const setSidebarOpen = useStore((s) => s.setSidebarOpen)

  const activeRuns = runs.filter((r) => !['done', 'stopped', 'failed'].includes(r.status))
  const pastRuns = runs.filter((r) => ['done', 'stopped', 'failed'].includes(r.status))

  function dotForRun(status: string): DotKind {
    if (['awaiting_approval', 'waiting_input'].includes(status)) return 'red'
    if (['active', 'stopping'].includes(status)) return 'yellow'
    if (status === 'done') return 'teal'
    return 'green'
  }

  return (
    <aside
      className={`sidebar ${sidebarOpen ? 'open' : ''}`}
      // on phones the rail is a drawer: any tap inside it closes it again
      onClickCapture={() => { if (window.matchMedia('(max-width: 860px)').matches) setSidebarOpen(false) }}
    >
      <div className="side-section">
        <div className="side-heading"><span>工作区</span></div>
        <div className="side-item active" onClick={() => setWorkspacesOpen(true)}
             title={status?.workspace}>
          <Dot kind="hollow" />
          <span className="label">{status?.workspace.split(/[\\/]/).filter(Boolean).pop() ?? '工作区'}</span>
          <span className="meta">切换</span>
        </div>
        {!status?.configured && <div style={{ padding: '6px 14px', color: 'var(--warn)', fontSize: 11.5 }}>misaka 尚未配置</div>}
      </div>

      <div className="side-section">
        <div className="side-item" onClick={() => setSistersOpen(true)}>
          <Dot kind="hollow" />
          <span className="label">👥 Sister 名册</span>
          <span className="meta">{status?.sisters.length ?? 0} 位</span>
        </div>
      </div>

      <div className="side-section">
        <div className="side-heading"><span>研究运行</span><span>{activeRuns.length} 个进行中</span></div>
        {activeRuns.map((run) => (
          <div key={run.id} className={`side-item ${tab === `run:${run.id}` ? 'active' : ''}`}
               onClick={() => onPickRun(run.id)}>
            <Dot kind={dotForRun(run.status)} />
            <span className="label">{run.question.slice(0, 30) || run.id}</span>
            <span className="meta">{statusLabel(run.status)}</span>
          </div>
        ))}
        {pastRuns.slice(0, 8).map((run) => (
          <div key={run.id} className={`side-item ${tab === `run:${run.id}` ? 'active' : ''}`}
               onClick={() => onPickRun(run.id)}>
            <Dot kind={dotForRun(run.status)} />
            <span className="label" style={{ color: 'var(--fg-dim)' }}>{run.question.slice(0, 28) || run.id}</span>
            <span className="meta">{statusLabel(run.status)}</span>
          </div>
        ))}
        {runs.length === 0 && <div className="side-item" style={{ color: 'var(--fg-faint)', cursor: 'default' }}>还没有运行</div>}
      </div>

      <div className="side-section">
        <div className="side-heading"><span>对话</span><span>{hostState ? '在线' : '空闲'}</span></div>
        {hostState ? (
          <>
            <div className="side-item active" onClick={() => setTab('chat')}>
              <Dot kind={hostState.isStreaming ? 'yellow' : 'green'} />
              <span className="label">
                {hostState.who && hostState.who !== 'last-order' ? `Sister ${hostState.who}` : 'Last Order'}
              </span>
              <span className="meta">已打开</span>
            </div>
            {hostState.who && hostState.who !== 'last-order' ? (
              <div className="side-item" onClick={() => openSession(null, 'last-order')}>
                <Dot kind="hollow" />
                <span className="label">↩ 切换到 Last Order</span>
              </div>
            ) : (
              <div className="side-item" onClick={() => openSession(null)}>
                <Dot kind="hollow" />
                <span className="label">新对话</span>
              </div>
            )}
            {(!hostState.who || hostState.who === 'last-order') && (
              <div className="side-item" onClick={() => setSistersOpen(true)}>
                <Dot kind="hollow" />
                <span className="label">💬 Sister 对话…</span>
              </div>
            )}
          </>
        ) : (
          <div className="side-item" onClick={() => openSession(null)}>
            <Dot kind="hollow" />
            <span className="label">新对话</span>
          </div>
        )}
      </div>

      <div className="side-section">
        <div className="side-heading">
          <span>会话记录</span>
          <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {hostState && (
              <span style={{ cursor: 'pointer', color: 'var(--teal)' }} onClick={() => setRenameOpen(true)}
                    title="命名当前对话">✏️</span>
            )}
            <span>已保存</span>
          </span>
        </div>
        {savedSessions.slice(0, 12).map((s) => (
          <div key={s.id} className="side-item" onClick={() => openSession(s.path).catch(() => {})}>
            <Dot kind="hollow" />
            <span className="label" style={{ color: 'var(--fg-dim)' }}>{s.name}</span>
            <span className="meta">{age(s.mtime)}</span>
          </div>
        ))}
        {savedSessions.length === 0 && <div className="side-item" style={{ color: 'var(--fg-faint)', cursor: 'default' }}>还没有记录</div>}
        {hostState && (
          <div className="side-item" onClick={() => closeSession().catch(() => {})}>
            <Dot kind="hollow" />
            <span className="label" style={{ color: 'var(--error)' }}>关闭对话</span>
          </div>
        )}
      </div>

      <div className="side-section">
        <div className="side-item" onClick={() => toggleTheme()}>
          <Dot kind="hollow" />
          <span className="label">{theme === 'light' ? '🌙 暗色模式' : '🌓 亮色模式'}</span>
        </div>
        <div className="side-item" onClick={() => setSettingsOpen(true)}>
          <Dot kind="hollow" />
          <span className="label">⚙ 模型与密钥</span>
        </div>
        <div className="side-item" onClick={() => setHelpOpen(true)}>
          <Dot kind="hollow" />
          <span className="label">❓ 帮助</span>
        </div>
      </div>
    </aside>
  )
}

function age(mtime: number): string {
  const minutes = Math.floor((Date.now() - mtime * 1000) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时`
  return `${Math.floor(hours / 24)} 天`
}
