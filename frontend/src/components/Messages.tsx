import { useState } from 'react'
import { Markdown } from './Markdown'
import type { ChatItem } from '../state'

// Message renderers mirroring the TUI's components: 用户消息、流式助手 markdown、
// 可展开的工具卡、研究进度卡。

const PROGRESS_STAGES: Record<string, string> = {
  planning: '规划中', plan_ready: '计划就绪', plan_review: '计划评审',
  plan_revised: '计划修订', assigned: '已派卡', tasks: '任务卡', card_failed: '卡片失败',
  cards_failed: '卡片失败', synthesizing: '撰写结论', followup_planned: '追加轮次',
  red_team: '红队审查', review_returned: '审查返回', disposed: '异议处置',
  divergence: '分歧评审', deciding: '决策中', decided: '已决策', node: '节点',
  node_failed: '节点失败', node_skipped: '节点跳过', reconciling: '全局调和中',
  reconciled: '调和完成', reconcile_review: '调和评审', roster_changed: '名册变动',
  dissolution: '问题消解', finalizing: '撰写最终报告', final_review: '终稿评审',
  adjudicating: '裁决中', level: '推进下一层',
}

function stageOf(details: any): string | null {
  const stage = details?.stage
  return stage ? (PROGRESS_STAGES[stage] ?? String(stage)) : null
}

const CARD_TITLES: Record<string, string> = {
  'research-progress': '研究进度',
  'research-clarification': '需要澄清',
  'research-final': '研究完成',
  'research-error': '研究暂停',
  'research-question': '研究问题',
  'research-discipline': '研究模式已开启',
}

function ToolCard({ item }: { item: Extract<ChatItem, { kind: 'tool' }> }) {
  const [open, setOpen] = useState(false)
  const status = item.result?.isError ? 'error'
    : item.running ? 'running'
    : item.result ? 'done' : 'queued'
  const statusText = status === 'running' ? '执行中…' : status === 'done'
    ? `${((item.durationMs ?? 0) / 1000).toFixed(1)}s` : status === 'error' ? '出错' : '排队中'
  return (
    <div className="tool">
      <div className="tool-head" onClick={() => setOpen(!open)}>
        <span className="tool-name">{item.name}</span>
        <span className="mono" style={{ color: 'var(--fg-faint)', overflow: 'hidden',
          textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
          {item.args.slice(0, 120).replace(/\s+/g, ' ')}
        </span>
        <span className={`status ${status}`}>{statusText}</span>
      </div>
      {open && (
        <div className="tool-body">
          <div className="label">参数</div>
          <div>{item.args}</div>
          {item.result && (
            <>
              <div className="label">结果{item.result.isError ? '（出错）' : ''}</div>
              <div style={item.result.isError ? { color: 'var(--error)' } : undefined}>
                {item.result.text}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function MessageView({ item }: { item: ChatItem }) {
  switch (item.kind) {
    case 'user':
      return (
        <div className="msg msg-user">
          {item.text || '（空）'}
        </div>
      )
    case 'assistant':
      return (
        <div className="msg msg-assistant">
          {item.thinking && <div className="thinking">{item.thinking}</div>}
          {item.text && <Markdown text={item.text} />}
          {item.streaming && <span className="cursor">▍</span>}
          {!item.streaming && item.stopReason === 'aborted' && (
            <div className="msg-system">已中断{item.errorMessage ? ` —— ${item.errorMessage}` : ''}</div>
          )}
          {!item.streaming && item.stopReason === 'error' && (
            <div className="msg-system" style={{ color: 'var(--error)' }}>
              出错{item.errorMessage ? ` —— ${item.errorMessage}` : ''}
            </div>
          )}
        </div>
      )
    case 'tool':
      return <ToolCard item={item} />
    case 'custom': {
      const stage = stageOf(item.details)
      const kind = item.customType
      const tone = kind === 'research-error' ? 'error' : kind === 'research-final' ? 'final' : ''
      const title = CARD_TITLES[kind] ?? (kind === 'research-progress' ? (stage ?? '研究进度') : kind || '备注')
      const subtitle = kind === 'research-progress' && stage && CARD_TITLES[kind] ? stage : null
      return (
        <div className={`progress-card ${tone}`}>
          <div className="stage">{subtitle ? `${title} · ${subtitle}` : title}</div>
          <Markdown text={item.content} />
        </div>
      )
    }
    case 'compaction':
      return (
        <div className="msg-system">
          上下文已压缩{item.tokensBefore ? ` · 压缩前 ${item.tokensBefore.toLocaleString()} tokens` : ''}
        </div>
      )
    case 'system':
      return <div className="msg-system">{item.text}</div>
    default:
      return null
  }
}
