import { useMemo, useState } from 'react'
import { statusLabel } from '../../state'
import type { GraphSnapshot } from '../../api'

// The research graph as layered SVG — the web version of final/<run>-graph.md's
// mermaid chart, laid out like the repo's research-graph.svg (levels, curved edges).

interface LaidNode {
  id: string
  question: string
  depth: number
  status: string
  kind: string
  parents: string[]
  reached_by?: string[]
  x: number
  y: number
}

const COLORS: Record<string, string> = {
  active: 'var(--warn)',
  done: 'var(--ok)',
  failed: 'var(--error)',
  stopped: 'var(--fg-faint)',
  awaiting_approval: 'var(--error)',
  waiting_input: 'var(--error)',
  queued: 'var(--fg-faint)',
}

function shortLabel(question: string): string {
  if (question.length <= 14) return question
  return `${question.slice(0, 7)}…${question.slice(-5)}`
}

export function DagView({ graph, onPick }: { graph: GraphSnapshot; onPick?: (id: string) => void }) {
  const [selected, setSelected] = useState<string | null>(null)

  const layout = useMemo(() => {
    const nodes = graph.nodes ?? []
    const byDepth = new Map<number, GraphSnapshot['nodes']>()
    for (const node of nodes) {
      const list = byDepth.get(node.depth) ?? []
      list.push(node)
      byDepth.set(node.depth, list)
    }
    const depths = [...byDepth.keys()].sort((a, b) => a - b)
    const laid: LaidNode[] = []
    const COL_W = 210
    const ROW_H = 74
    const xFor = (depth: number) => (depths.indexOf(depth) + 0.5) * COL_W
    for (const depth of depths) {
      const list = byDepth.get(depth)!
      list.forEach((node, i) => {
        laid.push({ id: node.id, question: node.question, depth: node.depth, status: node.status,
                    kind: node.kind ?? '', parents: node.parents ?? [], reached_by: node.reached_by,
                    x: xFor(depth), y: 30 + i * ROW_H })
      })
    }
    const width = depths.length * COL_W + 60
    const height = Math.max(2, ...laid.map((n) => n.y)) + 100
    return { laid, width, height }
  }, [graph])

  const byId = new Map(layout.laid.map((n) => [n.id, n]))
  const edges = layout.laid.flatMap((node) =>
    node.parents.map((parent: string) => ({ from: byId.get(parent), to: node }))
      .filter((e: { from: LaidNode | undefined }) => e.from))

  const node = selected ? byId.get(selected) : null

  return (
    <div>
      <svg className="dag-svg" viewBox={`0 0 ${layout.width} ${layout.height}`}>
        {edges.map(({ from, to }, i) => {
          if (!from) return null
          const midX = (from.x + to.x) / 2
          return (
            <path key={i}
                  d={`M${from.x + 8},${from.y} C${midX},${from.y} ${midX},${to.y} ${to.x - 8},${to.y}`}
                  fill="none" stroke="var(--border)" strokeWidth="1.5" strokeLinecap="round" />
          )
        })}
        {layout.laid.map((n) => {
          const color = COLORS[n.status] ?? 'var(--fg-faint)'
          const big = n.kind === 'root'
          return (
            <g key={n.id} className="dag-node"
               onClick={() => { setSelected(n.id === selected ? null : n.id); onPick?.(n.id) }}>
              <circle cx={n.x} cy={n.y} r={big ? 10 : 6} fill={color} opacity={n.status === 'done' ? 0.9 : 0.85} />
              {big && <circle cx={n.x} cy={n.y} r={15} fill="none" stroke={color} opacity={0.4} />}
              <text x={n.x} y={n.y + (big ? 30 : 24)} textAnchor="middle">
                {shortLabel(n.question)}
              </text>
              <text x={n.x} y={n.y - (big ? 20 : 14)} textAnchor="middle" opacity={0.7}>
                {`${n.depth} · ${statusLabel(n.status)}`}
              </text>
            </g>
          )
        })}
      </svg>
      {node && (
        <div className="panel" style={{ marginTop: 10 }}>
          <h3>节点 {node.id.slice(0, 10)} · 深度 {node.depth} · {statusLabel(node.status)}</h3>
          <div>{node.question}</div>
          {node.reached_by && node.reached_by.length > 0 && (
            <div style={{ color: 'var(--fg-dim)', fontSize: 12, marginTop: 6 }}>
              来自分支：{node.reached_by.join(' · ')}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
