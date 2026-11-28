import { useState } from 'react'
import { api } from '../../api'
import { useStore } from '../../state'

// The web counterpart of the /research picker (research.py's nine questions),
// with a free-form question box instead of "your next message".

const QUESTIONS = [
  { key: 'depth', label: 'Research depth', def: 3, options: [
    { v: 2, d: 'Quick pass: branches go at most 2 levels deep.' },
    { v: 3, d: 'Default depth.' },
    { v: 5, d: 'Standard deep research.' },
    { v: 10, d: 'Exhaustive: slow and costly.' }] },
  { key: 'parallel', label: 'LO parallelism', def: 4, options: [
    { v: 1, d: 'One Last Order node at a time.' },
    { v: 4, d: 'Default: up to 4 LO nodes at once.' },
    { v: 8, d: 'Up to 8 nodes at once; more concurrent sessions.' }] },
  { key: 'sister_parallel', label: 'Sister cards per LO', def: 4, options: [
    { v: 1, d: 'One active Sister card per node.' },
    { v: 4, d: 'Default: up to 4 active cards per node.' },
    { v: 8, d: 'Up to 8 cards per node.' }] },
  { key: 'followups', label: 'Follow-ups', def: 2, options: [
    { v: 0, d: 'None: nodes conclude from their first cards.' },
    { v: 2, d: 'Default: up to two extra rounds of cards per node.' },
    { v: 4, d: 'Up to four extra rounds; thorough and slow.' }] },
  { key: 'revisions', label: 'Revisions', def: 2, options: [
    { v: 0, d: 'None: every issue is answered, conceded or left open.' },
    { v: 2, d: 'Default: a node may rework its conclusion twice.' },
    { v: 4, d: 'Up to four reworks per node.' }] },
  { key: 'max_nodes', label: 'Nodes', def: 30, options: [
    { v: 12, d: 'A small graph: few alternatives, in depth.' },
    { v: 30, d: 'Default: up to 30 nodes, the root included.' },
    { v: 80, d: 'A large graph; slow and costly.' }] },
]

export function RunForm() {
  const open = useStore((s) => s.runFormOpen)
  const setOpen = useStore((s) => s.setRunForm)
  const setTab = useStore((s) => s.setTab)
  const refreshRuns = useStore((s) => s.refreshRuns)
  const status = useStore((s) => s.status)
  const sisters = status?.sisters ?? []
  const [question, setQuestion] = useState('')
  const [choices, setChoices] = useState<Record<string, number>>(Object.fromEntries(QUESTIONS.map((q) => [q.key, q.def])))
  const [planApproval, setPlanApproval] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (!open) return null

  async function start() {
    if (!question.trim()) { setError('请填写研究问题'); return }
    setBusy(true)
    setError(null)
    try {
      const { run } = await api.startRun({ question: question.trim(), ...choices, plan_approval: planApproval })
      setOpen(false)
      setQuestion('')
      await refreshRuns()
      setTab(`run:${run.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog" style={{ width: 'min(720px, 94vw)' }}>
        <h3>发起研究运行</h3>
        {sisters.length === 0 && (
          <div className="setup-note">
            {`Sister 名册为空——运行无法派卡。\n请在服务器上运行：misaka create 10032`}
          </div>
        )}
        <textarea
          rows={3}
          style={{ width: '100%', marginTop: 8 }}
          placeholder="your research question…"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          autoFocus
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 18px', marginTop: 12 }}>
          {QUESTIONS.map((q) => (
            <div key={q.key}>
              <div style={{ color: 'var(--fg-dim)', fontSize: 12, marginBottom: 4 }}>{q.label}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {q.options.map((o) => (
                  <button key={o.v}
                          className={choices[q.key] === o.v ? 'primary' : ''}
                          title={o.d}
                          onClick={() => setChoices((c) => ({ ...c, [q.key]: o.v }))}>
                    {o.v}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <div>
            <div style={{ color: 'var(--fg-dim)', fontSize: 12, marginBottom: 4 }}>Plan approval</div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className={planApproval ? 'primary' : ''} onClick={() => setPlanApproval(true)}>需要审批</button>
              <button className={!planApproval ? 'primary' : ''} onClick={() => setPlanApproval(false)}>自动执行</button>
            </div>
          </div>
        </div>
        {error && <div style={{ color: 'var(--error)', marginTop: 10, fontSize: 12.5 }}>{error}</div>}
        <div className="dialog-actions">
          <button onClick={() => setOpen(false)}>取消</button>
          <button className="primary" disabled={busy} onClick={start}>
            {busy ? '启动中…' : '启动运行'}
          </button>
        </div>
      </div>
    </div>
  )
}
