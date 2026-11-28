import { useEffect, useState } from 'react'
import { api, type ProviderInfo, type SisterInfo } from '../api'
import { useStore } from '../state'

// The Sister roster dialog: view and edit each Sister's 职责 (DESCRIBE.md),
// 人设口吻 (SOUL.md), pinned model and default thinking level. The sidebar keeps
// only a compact entry; details live here so the rail never grows with roster size.

const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

interface Draft {
  specialty: string
  voice: string
  model: string
  thinking: string
}

export function SistersDialog() {
  const open = useStore((s) => s.sistersOpen)
  const setOpen = useStore((s) => s.setSistersOpen)
  const openSession = useStore((s) => s.openSession)
  const setTab = useStore((s) => s.setTab)
  const [roster, setRoster] = useState<SisterInfo[] | null>(null)
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)

  async function reload() {
    setError(null)
    try {
      const r = await api.sisterRoster()
      setRoster(r.sisters)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    if (!open) return
    setError(null)
    setNotice(null)
    setRoster(null)
    setEditingId(null)
    reload()
    api.providers().then((p) => setProviders(p.providers)).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  const modelOptions = providers.flatMap((p) => p.models.map((m) => `${p.id}/${m.id}`))

  function startEdit(s: SisterInfo) {
    setEditingId(s.id)
    setDraft({ specialty: s.specialty, voice: s.voice, model: s.model, thinking: s.thinking })
    setNotice(null)
    setError(null)
  }

  function cancelEdit() {
    setEditingId(null)
    setDraft(null)
  }

  async function saveEdit(s: SisterInfo) {
    if (!draft) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const res = await api.editSister(s.id, draft)
      setRoster((r) => r?.map((item) => (item.id === s.id ? res.sister : item)) ?? r)
      setEditingId(null)
      setDraft(null)
      setNotice(`${s.id} 的资料已更新（新会话生效）。`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog" style={{ width: 'min(700px, 94vw)' }}>
        <h3>Sister 名册{roster ? ` · ${roster.length} 位` : ''}</h3>
        {error && <div style={{ color: 'var(--error)', fontSize: 12.5, marginBottom: 8 }}>{error}</div>}
        {notice && <div style={{ color: 'var(--ok)', fontSize: 12.5, marginBottom: 8 }}>{notice}</div>}
        {roster === null && !error && (
          <div style={{ color: 'var(--fg-faint)', fontSize: 12.5 }}>加载中…</div>
        )}
        {roster?.length === 0 && (
          <div className="setup-note">
            {`还没有 Sister——聊天输入 /create，或在服务器运行：\n\n  misaka create 10032`}
          </div>
        )}
        {roster?.map((s) => {
          const editing = editingId === s.id && draft !== null
          return (
            <div key={s.id} className="node-card" style={{ cursor: 'default' }}>
              <div className="row" style={{ marginBottom: 6 }}>
                <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{s.id}</span>
                {!editing && (
                  <>
                    <span className="badge">{s.model ? `模型 ${s.model}` : '跟随全局默认模型'}</span>
                    <span className="badge">{s.thinking ? `思考 ${s.thinking}` : '思考跟随全局'}</span>
                    <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                      <button onClick={async () => {
                        setOpen(false)
                        await openSession(null, s.id)
                        setTab('chat')
                      }}>💬 对话</button>
                      <button onClick={() => startEdit(s)}>编辑</button>
                    </span>
                  </>
                )}
              </div>
              {!editing && (
                <>
                  {s.specialty ? (
                    <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>
                      <div style={sectionLabelStyle}>职责（DESCRIBE.md）</div>
                      {s.specialty}
                    </div>
                  ) : (
                    <div style={{ color: 'var(--fg-faint)', fontSize: 12 }}>（没有职责描述）</div>
                  )}
                  {s.voice && (
                    <div style={{ color: 'var(--fg-dim)', fontSize: 12, marginTop: 8, whiteSpace: 'pre-wrap' }}>
                      <div style={sectionLabelStyle}>人设口吻（SOUL.md）</div>
                      {s.voice}
                    </div>
                  )}
                </>
              )}
              {editing && draft && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div>
                    <div style={sectionLabelStyle}>职责（DESCRIBE.md）</div>
                    <textarea rows={3} style={{ width: '100%' }} value={draft.specialty}
                              onChange={(e) => setDraft({ ...draft, specialty: e.target.value })} />
                  </div>
                  <div>
                    <div style={sectionLabelStyle}>人设口吻（SOUL.md）</div>
                    <textarea rows={3} style={{ width: '100%' }} value={draft.voice}
                              onChange={(e) => setDraft({ ...draft, voice: e.target.value })} />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
                      <div style={sectionLabelStyle}>固定模型（留空 = 跟随全局默认）</div>
                      <input list="sister-model-options" style={{ width: '100%', boxSizing: 'border-box' }}
                             placeholder="provider/model"
                             value={draft.model}
                             onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
                    </div>
                    <div>
                      <div style={sectionLabelStyle}>默认思考等级（留空 = 跟随全局）</div>
                      <select value={draft.thinking} style={{ width: '100%', boxSizing: 'border-box' }}
                              onChange={(e) => setDraft({ ...draft, thinking: e.target.value })}>
                        <option value="">跟随全局默认</option>
                        {THINKING_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
                      </select>
                    </div>
                  </div>
                  <datalist id="sister-model-options">
                    {modelOptions.map((m) => <option key={m} value={m} />)}
                  </datalist>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <button onClick={cancelEdit} disabled={busy}>取消</button>
                    <button className="primary" disabled={busy} onClick={() => saveEdit(s)}>
                      {busy ? '保存中…' : '保存'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
        <div className="dialog-actions">
          <button onClick={() => setOpen(false)}>关闭</button>
        </div>
      </div>
    </div>
  )
}

const sectionLabelStyle = {
  color: 'var(--fg-faint)', fontSize: 11, letterSpacing: '0.05em', marginBottom: 2,
} as const
