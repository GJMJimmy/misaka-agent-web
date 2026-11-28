import { useEffect, useState, type CSSProperties } from 'react'
import { api, type ModelSettings, type ProviderInfo } from '../api'
import { useStore } from '../state'

// The model & key settings panel: switch the default provider/model and store
// API keys. Keys are write-only — the API only ever shows their last 4 chars.
// A saved model takes effect for new sessions; reopen the chat to apply it now.

export function SettingsDialog() {
  const open = useStore((s) => s.settingsOpen)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const closeSession = useStore((s) => s.closeSession)
  const openSession = useStore((s) => s.openSession)
  const hostState = useStore((s) => s.hostState)

  const [settings, setSettings] = useState<ModelSettings | null>(null)
  const [providers, setProviders] = useState<ProviderInfo[] | null>(null)
  const [provider, setProvider] = useState('')
  const [model, setModel] = useState('')
  const [keyInput, setKeyInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setNotice(null)
    setSettings(null)
    setProviders(null)
    Promise.all([api.settings(), api.providers()])
      .then(([s, p]) => {
        setSettings(s)
        setProviders(p.providers)
        setProvider(s.defaultProvider)
        setModel(s.defaultModel)
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [open])

  if (!open) return null

  const current = providers?.find((p) => p.id === provider)
  const credential = settings?.credentials[provider]

  async function saveModel() {
    if (!provider || !model) return
    setBusy(true); setError(null); setNotice(null)
    try {
      const res = await api.setModel(provider, model)
      setSettings((s) => s ? { ...s, defaultProvider: res.defaultProvider, defaultModel: res.defaultModel } : s)
      setNotice(`默认模型已保存：${res.defaultProvider} / ${res.defaultModel}。对新会话生效。`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  async function saveKey() {
    if (!provider || !keyInput.trim()) return
    setBusy(true); setError(null); setNotice(null)
    try {
      const res = await api.setApiKey(provider, keyInput.trim())
      setKeyInput('')
      setSettings((s) => s ? {
        ...s,
        credentials: { ...s.credentials, [res.provider]: { type: 'api_key', keyTail: res.keyTail } },
      } : s)
      setNotice(`${res.provider} 的 API key 已保存（尾号 ${res.keyTail}）。`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  async function removeKey(id: string) {
    setBusy(true); setError(null); setNotice(null)
    try {
      await api.deleteApiKey(id)
      setSettings((s) => {
        if (!s) return s
        const next = { ...s.credentials }
        delete next[id]
        return { ...s, credentials: next }
      })
      setNotice(`${id} 的凭证已删除。`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  async function reopenSession() {
    setBusy(true); setError(null)
    try {
      await closeSession()
      await openSession(null)
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally { setBusy(false) }
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog" style={{ width: 'min(680px, 94vw)' }}>
        <h3>模型与密钥</h3>

        {settings && (
          <div style={{ color: 'var(--fg-dim)', fontSize: 12.5, marginBottom: 10 }}>
            当前默认：<span style={{ color: 'var(--accent)' }}>{settings.defaultProvider} / {settings.defaultModel}</span>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={labelStyle}>服务商（provider）</div>
            <select value={provider} disabled={providers === null}
                    style={inputStyle}
                    onChange={(e) => { setProvider(e.target.value); setModel('') }}>
              {providers === null && <option>加载中…</option>}
              {providers?.map((p) => (
                <option key={p.id} value={p.id} disabled={p.authKind !== 'apiKey'}>
                  {p.name}（{p.id}）{p.authKind !== 'apiKey' ? ' — 需终端 OAuth 登录' : ` · ${p.models.length} 个模型`}
                </option>
              ))}
            </select>
            {credential && (
              <div style={{ color: 'var(--ok)', fontSize: 12, marginTop: 4 }}>
                已配置 key（尾号 {credential.keyTail}）
                <button className="danger" style={{ marginLeft: 8, fontSize: 11, padding: '1px 8px' }}
                        disabled={busy} onClick={() => removeKey(provider)}>删除</button>
              </div>
            )}
          </div>

          <div>
            <div style={labelStyle}>API key（写入后不再显示完整内容）</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="password" style={{ ...inputStyle, flex: 1 }}
                     placeholder={credential ? `覆盖 ${provider} 的现有 key` : `粘贴 ${provider} 的 API key`}
                     value={keyInput} onChange={(e) => setKeyInput(e.target.value)} />
              <button className="primary" disabled={busy || !keyInput.trim() || !provider} onClick={saveKey}>
                保存 key
              </button>
            </div>
          </div>

          <div>
            <div style={labelStyle}>默认模型（model）</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input list="model-options" style={{ ...inputStyle, flex: 1 }}
                     placeholder={current ? `从 ${current.models.length} 个模型中选择或输入` : '先选服务商'}
                     value={model} onChange={(e) => setModel(e.target.value)} />
              <datalist id="model-options">
                {current?.models.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}{m.contextWindow ? ` · ${(m.contextWindow / 1000).toFixed(0)}k ctx` : ''}</option>
                ))}
              </datalist>
              <button className="primary" disabled={busy || !provider || !model} onClick={saveModel}>
                保存模型
              </button>
            </div>
          </div>

          {error && <div style={{ color: 'var(--error)', fontSize: 12.5 }}>{error}</div>}
          {notice && <div style={{ color: 'var(--ok)', fontSize: 12.5 }}>{notice}</div>}

          <div style={{ borderTop: '1px solid var(--border-soft)', paddingTop: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ color: 'var(--fg-faint)', fontSize: 12, flex: 1 }}>
              模型变更对新会话生效{hostState ? '；当前会话空闲时可直接重开' : ''}
            </span>
            {hostState && !hostState.isStreaming && (
              <button disabled={busy} onClick={reopenSession}>用新模型重开会话</button>
            )}
          </div>
        </div>

        <div className="dialog-actions">
          <button onClick={() => setOpen(false)}>关闭</button>
        </div>
      </div>
    </div>
  )
}

const labelStyle: CSSProperties = {
  color: 'var(--fg-dim)', fontSize: 12, marginBottom: 4,
}

const inputStyle: CSSProperties = {
  width: '100%', boxSizing: 'border-box',
}
