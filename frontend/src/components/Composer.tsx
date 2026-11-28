import { useEffect, useRef, useState } from 'react'
import { SLASH_COMMANDS, useStore } from '../state'

// The editor with slash-command autocomplete and submission history — the web
// counterpart of the TUI's Editor component.

export function Composer() {
  const hostState = useStore((s) => s.hostState)
  const send = useStore((s) => s.send)
  const abort = useStore((s) => s.abort)
  const [text, setText] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [historyAt, setHistoryAt] = useState(-1)
  const [acIndex, setAcIndex] = useState(0)
  const ref = useRef<HTMLTextAreaElement>(null)

  const streaming = !!hostState?.isStreaming
  const acQuery = text.startsWith('/') && !text.includes(' ') ? text.slice(1).toLowerCase() : null
  const acItems = acQuery !== null
    ? SLASH_COMMANDS.filter((c) => c.cmd.slice(1).toLowerCase().startsWith(acQuery))
    : []

  useEffect(() => { setAcIndex(0) }, [acQuery])

  useEffect(() => {
    ref.current?.focus()
  }, [hostState?.sessionId])

  function submit() {
    const value = text.trim()
    if (!value) return
    if (acItems.length > 0 && text.startsWith('/') && !text.includes(' ')) {
      const picked = acItems[Math.min(acIndex, acItems.length - 1)]
      if (picked) { setText(picked.cmd + ' '); return }
    }
    setText('')
    setHistory((h) => [value, ...h])
    setHistoryAt(-1)
    send(value)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (acItems.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setAcIndex((i) => Math.min(i + 1, acItems.length - 1)); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setAcIndex((i) => Math.max(i - 1, 0)); return }
      if (e.key === 'Tab') { e.preventDefault(); const p = acItems[Math.min(acIndex, acItems.length - 1)]; if (p) setText(p.cmd + ' '); return }
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
      return
    }
    if (e.key === 'ArrowUp' && !text.includes('\n') && history.length > 0) {
      e.preventDefault()
      const at = Math.min(historyAt + 1, history.length - 1)
      setHistoryAt(at)
      setText(history[at])
      return
    }
    if (e.key === 'ArrowDown' && historyAt >= 0) {
      e.preventDefault()
      const at = historyAt - 1
      setHistoryAt(at)
      setText(at >= 0 ? history[at] : '')
    }
  }

  return (
    <div className="composer">
      <div className="composer-box">
        {acItems.length > 0 && (
          <div className="autocomplete">
            {acItems.map((c, i) => (
              <div key={c.cmd}
                   className={`ac-item ${i === acIndex ? 'selected' : ''}`}
                   onMouseEnter={() => setAcIndex(i)}
                   onClick={() => { setText(c.cmd + ' '); ref.current?.focus() }}>
                <span className="cmd">{c.cmd}</span>
                <span className="desc">{c.desc}</span>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={ref}
          className="composer-input"
          rows={text.split('\n').length > 2 ? Math.min(6, text.split('\n').length) : 1}
          placeholder={streaming ? '她正在工作——输入会排队跟进，回车发送' :
            hostState ? '给 Last Order 发消息 —— 输入 / 使用命令' : '先打开会话（侧边栏 → 新对话）'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={!hostState}
        />
      </div>
      <div className="composer-hint">
        <span>回车发送 · shift+回车换行 · / 命令 · ! 执行 bash</span>
        {streaming && (
          <button className="danger" style={{ marginLeft: 'auto' }} onClick={abort}>中断</button>
        )}
      </div>
    </div>
  )
}
