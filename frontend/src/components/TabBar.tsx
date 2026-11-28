import { useStore } from '../state'
import { Dot } from './Sidebar'
import type { RunRow } from '../api'

// The panel's tab row: Last Order's window, one tab per open research run, "+".

export function TabBar() {
  const hostState = useStore((s) => s.hostState)
  const tab = useStore((s) => s.tab)
  const setTab = useStore((s) => s.setTab)
  const setRunForm = useStore((s) => s.setRunForm)
  const runs = useStore((s) => s.runs)

  const chatLabel = hostState?.who && hostState.who !== 'last-order' ? hostState.who : 'Last Order'
  const openRuns = runs.filter((r) => !['done', 'failed'].includes(r.status))
  const dotFor = (run: RunRow) =>
    ['awaiting_approval', 'waiting_input'].includes(run.status) ? 'red'
      : ['active', 'stopping'].includes(run.status) ? 'yellow' : 'teal'

  return (
    <div className="tabbar">
      <div className={`tab ${tab === 'chat' ? 'active' : ''}`} onClick={() => setTab('chat')}>
        <Dot kind={hostState ? (hostState.isStreaming ? 'yellow' : 'green') : 'hollow'} />
        {chatLabel}
      </div>
      <div className={`tab ${tab === 'files' ? 'active' : ''}`} onClick={() => setTab('files')}>
        📁 文件
      </div>
      {openRuns.map((run) => (
        <div key={run.id} className={`tab ${tab === `run:${run.id}` ? 'active' : ''}`}
             onClick={() => setTab(`run:${run.id}`)}>
          <Dot kind={dotFor(run) as 'red' | 'yellow' | 'teal'} />
          {run.id.slice(0, 14)}
        </div>
      ))}
      <div className="tab" onClick={() => setRunForm(true)} title="start a research run">＋</div>
    </div>
  )
}
