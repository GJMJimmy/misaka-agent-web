import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { Markdown } from './Markdown'

// The workspace file browser: breadcrumbs, directory listing, and a viewer that
// renders markdown files (everything else falls back to a plain text preview).

const TEXT_VIEW_MAX = 200_000

export function FilesTab() {
  const [dir, setDir] = useState('')
  const [entries, setEntries] = useState<{ name: string; type: 'dir' | 'file'; size: number }[] | null>(null)
  const [viewPath, setViewPath] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (d: string) => {
    setError(null)
    setViewPath(null)
    try {
      const res = await api.workspaceFiles(d)
      setEntries(res.entries)
      setDir(res.dir)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  useEffect(() => { load('') }, [load])

  async function openFile(path: string, size: number) {
    setError(null)
    if (size > TEXT_VIEW_MAX) {
      setError('文件超过 200KB，只列出不预览。')
      return
    }
    try {
      const res = await api.workspaceFile(path)
      setViewPath(path)
      setEntries(null)
      setContentText(res.content)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const [contentText, setContentText] = useState<string>('')
  const isMd = viewPath?.endsWith('.md')

  return (
    <div className="chat" style={{ maxWidth: 980, margin: '0 auto', width: '100%' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ color: 'var(--fg-dim)', fontSize: 12.5 }}>工作区：</span>
        <button onClick={() => load('')}>根目录</button>
        {dir && dir.split('/').filter(Boolean).map((part, i, arr) => (
          <button key={i} onClick={() => load(arr.slice(0, i + 1).join('/'))}>{part}</button>
        ))}
        {viewPath && <button className="primary" onClick={() => load(dir || '')}>← 返回列表</button>}
      </div>

      {error && <div className="setup-note" style={{ marginBottom: 10 }}>{error}</div>}

      {viewPath ? (
        <div className="panel">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span>{viewPath}</span>
            <a href={`/api/workspace/download?path=${encodeURIComponent(viewPath)}`} download
               style={{ marginLeft: 'auto', fontSize: 12 }}>⬇ 下载</a>
          </h3>
          <div style={{ maxHeight: 'calc(100vh - 320px)', overflowY: 'auto' }}>
            {isMd ? <Markdown text={contentText} /> : (
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12.5, color: 'var(--fg-dim)' }}>{contentText}</pre>
            )}
          </div>
        </div>
      ) : (
        <div className="panel">
          <h3>{dir || '根目录'}</h3>
          {entries === null && !error && <div style={{ color: 'var(--fg-faint)', fontSize: 12.5 }}>加载中…</div>}
          {entries !== null && entries.length === 0 && (
            <div style={{ color: 'var(--fg-faint)', fontSize: 12.5 }}>空目录</div>
          )}
          {entries?.map((e) => {
            const rel = dir ? `${dir}/${e.name}` : e.name
            return (
              <div key={e.name} className="task-row" style={{ cursor: 'pointer' }}
                   onClick={() => e.type === 'dir' ? load(rel) : openFile(rel, e.size)}>
                <span>{e.type === 'dir' ? '📁' : '📄'}</span>
                <span>{e.name}</span>
                <span style={{ marginLeft: 'auto', color: 'var(--fg-faint)', fontSize: 11.5 }}>
                  {e.type === 'file' ? `${(e.size / 1024).toFixed(1)} KB` : ''}
                </span>
                {e.type === 'file' && (
                  <a href={`/api/workspace/download?path=${encodeURIComponent(rel)}`} download
                     title="下载"
                     onClick={(ev) => ev.stopPropagation()}
                     style={{ color: 'var(--teal)', textDecoration: 'none', padding: '0 4px' }}>⬇</a>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
