import { useCallback, useEffect, useState } from 'react'
import { api, type GraphSnapshot, type RunDetail } from '../../api'
import { statusLabel, useStore } from '../../state'
import { Markdown } from '../Markdown'
import { DagView } from './DagView'

// One run: status and limits, live nodes and cards, the DAG, artifacts.

export function Dashboard({ runId }: { runId: string }) {
  const [detail, setDetail] = useState<RunDetail | null>(null)
  const [graph, setGraph] = useState<GraphSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refreshRuns = useStore((s) => s.refreshRuns)

  const refresh = useCallback(async () => {
    try {
      const detail = await api.run(runId)
      setDetail(detail)
      setError(null)
      const graph = await api.runGraph(runId).catch(() => null)
      if (graph) setGraph(graph)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [runId])

  useEffect(() => {
    setDetail(null)
    setGraph(null)
    refresh()
    const timer = window.setInterval(refresh, 2500)
    return () => window.clearInterval(timer)
  }, [refresh])

  if (error) return <div className="chat"><div className="setup-note">{error}</div></div>
  if (!detail) return <div className="chat" style={{ color: 'var(--fg-faint)' }}>正在加载运行 {runId}…</div>

  const { run, summary, nodes, tasks } = detail
  const active = !['done', 'stopped', 'failed'].includes(run.status)

  return (
    <div className="run-grid">
      <div className="run-col" style={{ flex: 1.2 }}>
        <div className="panel">
          <h3>run {run.id.slice(0, 14)}</h3>
          <div style={{ margin: '4px 0 10px 0' }}>{run.question}</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className={`badge ${run.status === 'done' ? 'done' : run.status === 'failed' ? 'failed' : run.status === 'stopped' ? '' : 'running'}`}>
              {statusLabel(run.status)} / {statusLabel(run.phase)}
            </span>
            <span className="badge">深度 {summary.wave}/{summary.limits.max_depth}</span>
            <span className="badge">节点 {summary.nodes}/{summary.limits.max_nodes}</span>
            <span className="badge">卡片 {summary.tasks}</span>
            {summary.stop_requested && <span className="badge awaiting">已请求停止</span>}
            {summary.last_error && <span className="badge failed" title={summary.last_error}>有错误</span>}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            {active && <button className="danger" onClick={async () => { await api.stopRun(runId); refresh(); refreshRuns() }}>停止</button>}
            {['stopped', 'failed', 'waiting_input'].includes(run.status) && (
              <button className="primary" onClick={async () => {
                await api.resumeRun(runId, '').catch((e) => setError(String(e)))
                refresh()
              }}>恢复运行</button>
            )}
            <LimitChanger runId={runId} limits={summary.limits as Record<string, number>} onChanged={refresh} />
          </div>
          {summary.last_error && (
            <div style={{ color: 'var(--error)', fontSize: 12, marginTop: 8, whiteSpace: 'pre-wrap' }}>{summary.last_error}</div>
          )}
        </div>

        <div className="panel">
          <h3>图谱 · {nodes.length} 个节点</h3>
          {graph ? <DagView graph={graph} /> : <div style={{ color: 'var(--fg-faint)' }}>图谱尚未生成</div>}
        </div>

        <div className="panel">
          <h3>任务卡 · {tasks.length}</h3>
          <div style={{ maxHeight: 260, overflowY: 'auto' }}>
            {tasks.map((task) => (
              <div key={task.id} className="task-row">
                <span className={`badge ${task.status === 'done' ? 'done' : task.status === 'failed' ? 'failed' : ['claimed', 'running'].includes(task.status) ? 'running' : 'queued'}`}>
                  {statusLabel(task.status)}
                </span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {task.title ?? task.id}
                </span>
                {task.assignee && <span className="assignee">→ {task.assignee}</span>}
              </div>
            ))}
            {tasks.length === 0 && <div style={{ color: 'var(--fg-faint)' }}>还没有任务卡</div>}
          </div>
        </div>
      </div>

      <div className="run-col" style={{ overflowY: 'auto', minHeight: 0 }}>
        <div className="panel">
          <h3>节点</h3>
          <div style={{ maxHeight: 400, overflowY: 'auto' }}>
            {nodes.map((node) => (
              <NodeCard key={node.id} runId={runId} node={node} onChanged={refresh} />
            ))}
          </div>
          {nodes.length === 0 && <div style={{ color: 'var(--fg-faint)' }}>还没有节点</div>}
        </div>
        <FinalReportPanel runId={runId} finalArtifact={summary.final_artifact} />
      </div>
    </div>
  )
}

function FinalReportPanel({ runId, finalArtifact }: { runId: string; finalArtifact: string | null }) {
  const [path, setPath] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setPath(null)
    setError(null)
    if (!finalArtifact) return
    // final_artifact stores an artifact id; resolve its file path from the artifacts list
    api.runArtifacts(runId)
      .then(({ artifacts }) => {
        const row = artifacts.find((a) => a.id === finalArtifact)
          ?? artifacts.find((a) => a.kind === 'final' || a.kind === 'partial')
        setPath(row?.path ?? null)
        if (!row) setError('产物清单里没有最终报告的路径。')
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [runId, finalArtifact])
  if (!finalArtifact) return null
  return (
    <div className="panel">
      <h3>最终报告</h3>
      {error && <div style={{ color: 'var(--fg-faint)', fontSize: 12 }}>{error}</div>}
      {path && <ArtifactFile runId={runId} path={path} />}
    </div>
  )
}

function LimitChanger({ runId, limits, onChanged }: {
  runId: string
  limits: Record<string, number>
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const [sisterParallel, setSisterParallel] = useState(limits.sister_parallel)
  if (!open) return <button onClick={() => setOpen(true)}>限额…</button>
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <span style={{ color: 'var(--fg-dim)', fontSize: 12 }}>每节点并发卡数</span>
      <input type="text" style={{ width: 46 }} value={sisterParallel}
             onChange={(e) => setSisterParallel(Number(e.target.value) || 0)} />
      <button className="primary" onClick={async () => {
        await api.limitsRun(runId, { sister_parallel: sisterParallel }).catch(() => {})
        setOpen(false)
        onChanged()
      }}>应用</button>
      <button onClick={() => setOpen(false)}>×</button>
    </span>
  )
}

function NodeCard({ runId, node, onChanged }: {
  runId: string
  node: { id: string; question: string; depth: number; status: string; [key: string]: unknown }
  onChanged: () => void
}) {
  const [open, setOpen] = useState(false)
  const awaiting = node.status === 'awaiting_approval' || node.status === 'waiting_input'
  return (
    <div className="node-card" onClick={() => setOpen(!open)}>
      <div className="row">
        <span className={`badge ${node.status === 'done' ? 'done' : node.status === 'failed' ? 'failed' : awaiting ? 'awaiting' : node.status === 'queued' ? 'queued' : 'running'}`}>
          {statusLabel(node.status)}
        </span>
        <span>深度 {node.depth}</span>
        <span style={{ marginLeft: 'auto' }}>{node.id.slice(0, 8)}</span>
      </div>
      <div className="q">{node.question}</div>
      {open && (
        <div onClick={(e) => e.stopPropagation()} style={{ borderTop: '1px solid var(--border-soft)', marginTop: 6, paddingTop: 8 }}>
          <ArtifactPicker runId={runId} nodeId={node.id} />
          {awaiting && node.status === 'awaiting_approval' && (
            <div style={{ marginTop: 8 }}>
              <div style={{ color: 'var(--error)', fontSize: 12, marginBottom: 6 }}>
                该节点的计划在等待你的放行——直接给她的 Last Order 递话
              </div>
              <TellBox runId={runId} nodeId={node.id} onSent={onChanged} />
            </div>
          )}
          {node.last_error ? <div style={{ color: 'var(--error)', fontSize: 12, marginTop: 6 }}>{String(node.last_error)}</div> : null}
        </div>
      )}
    </div>
  )
}

const NODE_FILES = ['plan.md', 'synthesis.md', 'critique.md', 'divergence.md', 'NODE.md', 'SOURCES.md']

function ArtifactPicker({ runId, nodeId }: { runId: string; nodeId: string }) {
  const [path, setPath] = useState<string | null>(null)
  const FILE_LABELS: Record<string, string> = {
    'plan.md': '计划', 'synthesis.md': '结论', 'critique.md': '红队审查',
    'divergence.md': '分歧评审', 'NODE.md': '节点说明', 'SOURCES.md': '来源清单',
  }
  return (
    <div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {NODE_FILES.map((file) => (
          <button key={file} className={path?.endsWith(file) ? 'primary' : ''}
                  onClick={() => setPath(`nodes/${nodeId}/${file}`)}>
            {FILE_LABELS[file] ?? file}
          </button>
        ))}
      </div>
      {path && <ArtifactFile runId={runId} path={path} />}
    </div>
  )
}

function ArtifactFile({ runId, path }: { runId: string; path: string }) {
  const [content, setContent] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    setContent(null)
    setError(null)
    api.runFile(runId, path)
      .then((res) => setContent(res.content))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
  }, [runId, path])
  if (error) return <div style={{ color: 'var(--fg-faint)', fontSize: 12 }}>{error}</div>
  if (content === null) return <div style={{ color: 'var(--fg-faint)', fontSize: 12 }}>加载中…</div>
  return <div style={{ borderTop: '1px solid var(--border-soft)', marginTop: 6, paddingTop: 8, maxHeight: 420, overflowY: 'auto' }}>
    <Markdown text={content} />
  </div>
}

function TellBox({ runId, nodeId, onSent }: { runId: string; nodeId?: string; onSent: () => void }) {
  const [text, setText] = useState('')
  return (
    <div style={{ display: 'flex', gap: 6 }}>
      <input type="text" style={{ flex: 1 }} placeholder={`给这个节点的 Last Order 递话…`}
             value={text} onChange={(e) => setText(e.target.value)}
             onKeyDown={async (e) => {
               if (e.key === 'Enter' && text.trim()) {
                 await api.tellRun(runId, text.trim(), nodeId ?? null).catch(() => {})
                 setText('')
                 onSent()
               }
             }} />
      <button className="primary" onClick={async () => {
        if (text.trim()) { await api.tellRun(runId, text.trim(), nodeId ?? null).catch(() => {}); setText(''); onSent() }
      }}>发送</button>
    </div>
  )
}
