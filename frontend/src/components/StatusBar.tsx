import { useStore } from '../state'

// The TUI's footer: 工作区路径 · 输出 tokens / 上下文占比 · 模型 · 思考等级.

export function StatusBar() {
  const status = useStore((s) => s.status)
  const hostState = useStore((s) => s.hostState)
  const usage = useStore((s) => s.usage)

  const left = status?.workspace ?? ''
  const model = hostState?.model
  const window = model?.contextWindow
  const promptTokens = usage ? (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0) : null
  const context = window && promptTokens ? ` · 上下文 ${(100 * promptTokens / window).toFixed(0)}%` : ''
  const tokens = usage?.output != null ? `输出 ${usage.output.toLocaleString()} tok` : ''

  return (
    <div className="statusbar">
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{left}</span>
      <span style={{ marginLeft: 'auto', flex: 'none' }}>
        {tokens && <span style={{ marginRight: 14 }}>{tokens}</span>}
        {context && promptTokens ? <span style={{ marginRight: 14 }}>{promptTokens.toLocaleString()} tok{context}</span> : ''}
        <span style={{ color: 'var(--fg-dim)' }}>
          {model ? `${model.provider ?? ''} ${model.id ?? ''}` : (status?.defaultModel ?? '未配置模型')}
          {hostState?.thinkingLevel ? ` · 思考 ${hostState.thinkingLevel}` : ''}
        </span>
      </span>
    </div>
  )
}
