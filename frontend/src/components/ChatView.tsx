import { useEffect, useRef } from 'react'
import { useStore } from '../state'
import { MessageView } from './Messages'
import { Composer } from './Composer'

export function ChatView() {
  const items = useStore((s) => s.items)
  const hostState = useStore((s) => s.hostState)
  const openSession = useStore((s) => s.openSession)
  const status = useStore((s) => s.status)
  const bottomRef = useRef<HTMLDivElement>(null)
  const scrollerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // follow the stream unless the reader scrolled up
    const el = scrollerRef.current
    if (!el) return
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140
    if (nearBottom) bottomRef.current?.scrollIntoView({ block: 'end' })
  })

  if (!hostState) {
    return (
      <div className="chatwrap">
        <div className="chat" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 12 }}>
          <div style={{ color: 'var(--fg-dim)' }}>还没有打开的对话。</div>
          <div style={{ color: 'var(--fg-faint)', fontSize: 12, maxWidth: 460, textAlign: 'center' }}>
            Last Order 在这里等你：她负责厘清问题、把工作拆成卡片，经你确认后派出 Sisters。
            配好模型和 Sister 后，输入 <code style={{ color: 'var(--accent)' }}>/research</code> 即可发起研究运行。
          </div>
          {status?.configured
            ? <button className="primary" onClick={() => openSession(null)}>打开与 Last Order 的对话</button>
            : <div className="setup-note" style={{ maxWidth: 460 }}>
                {`MISAKA 还没有配置。请在服务器上运行：\n\n  misaka setup\n\n然后刷新本页。研究运行还需要至少一个 Sister：\n\n  misaka create 10032`}
              </div>}
        </div>
      </div>
    )
  }

  return (
    <div className="chatwrap">
      <div className="chat" ref={scrollerRef}>
        {items.map((item) => <MessageView key={item.id} item={item} />)}
        <div ref={bottomRef} />
      </div>
      <Composer />
    </div>
  )
}
