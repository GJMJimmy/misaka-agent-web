import { useState } from 'react'
import { useStore } from '../state'

// Name the hosted conversation -- the web counterpart of the terminal's /name.

export function RenameDialog() {
  const open = useStore((s) => s.renameOpen)
  const setOpen = useStore((s) => s.setRenameOpen)
  const renameSession = useStore((s) => s.renameSession)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!open) return null

  async function submit() {
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    try {
      await renameSession(name.trim())
      setOpen(false)
      setName('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog" style={{ width: 'min(460px, 92vw)' }}>
        <h3>命名当前对话</h3>
        <input type="text" style={{ width: '100%' }} placeholder="例如：1918 流感与日本公共卫生法"
               value={name} onChange={(e) => setName(e.target.value)}
               onKeyDown={(e) => { if (e.key === 'Enter') submit() }} autoFocus />
        {error && <div style={{ color: 'var(--error)', fontSize: 12.5, marginTop: 8 }}>{error}</div>}
        <div className="dialog-actions">
          <button onClick={() => setOpen(false)}>取消</button>
          <button className="primary" disabled={busy || !name.trim()} onClick={submit}>
            {busy ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
