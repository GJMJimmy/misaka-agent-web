import { useEffect, useState } from 'react'
import { api } from '../api'
import { useStore } from '../state'

// Workspace switching: pick a remembered folder or type a new absolute path.
// Switching closes the hosted session (it belongs to the old workspace) and
// refreshes runs/sessions/status for the new one.

export function WorkspacesDialog() {
  const open = useStore((s) => s.workspacesOpen)
  const setOpen = useStore((s) => s.setWorkspacesOpen)
  const switchWorkspace = useStore((s) => s.switchWorkspace)
  const [list, setList] = useState<string[] | null>(null)
  const [path, setPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    api.workspaces().then((r) => setList(r.workspaces)).catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [open])

  if (!open) return null

  async function go(target: string) {
    setBusy(true)
    setError(null)
    try {
      await switchWorkspace(target)
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog">
        <h3>切换工作区</h3>
        {list?.map((w) => (
          <button key={w} className="opt" disabled={busy} onClick={() => go(w)}>
            {w}
          </button>
        ))}
        <div style={{ marginTop: 10 }}>
          <div style={{ color: 'var(--fg-dim)', fontSize: 12, marginBottom: 4 }}>
            新的绝对路径（不存在会自动创建）
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input type="text" style={{ flex: 1 }} placeholder="/home/user/research"
                   value={path} onChange={(e) => setPath(e.target.value)} />
            <button className="primary" disabled={busy || !path.trim()} onClick={() => go(path.trim())}>
              切换
            </button>
          </div>
        </div>
        {error && <div style={{ color: 'var(--error)', fontSize: 12.5, marginTop: 8 }}>{error}</div>}
        <div className="dialog-actions">
          <button onClick={() => setOpen(false)}>取消</button>
        </div>
      </div>
    </div>
  )
}
