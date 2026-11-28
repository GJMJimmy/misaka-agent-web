// Bridge translations for engine-provided dialog text (titles, placeholders,
// descriptions). These are display-only. NEVER translate select option labels or
// ask_user question texts / option labels: the engine reads those back verbatim
// (answers are keyed by question text; labels are parsed, e.g. "require approval").

const EXACT: Record<string, string> = {
  // /create flow (misaka/core/network/roster.py)
  'New Sister ID': '新 Sister 的编号',
  'Model (provider/model)': '模型（格式 provider/model）',
  'Choose a Sister to remove': '选择要移除的 Sister',
  // ask_user headers (research picker; keys are the question TEXT, not headers)
  'Research depth': '研究深度',
  'LO parallelism': 'Last Order 并发数',
  'Sister cards per LO': '每个 LO 节点的 Sister 卡数',
  'Follow-ups': '追加卡片轮数',
  'Revisions': '结论修订次数',
  'Nodes': '节点数上限',
  'Plan approval': '计划审批',
  'Compaction': '上下文压缩阈值',
  'Output limit': '单次输出上限',
}

const RULES: [RegExp, string][] = [
  [/^For example: (.+)$/, '例如：$1'],
  [/^Describe Sister (\S+)'s specialty for Last Order's task routing\.$/,
   '描述 Sister $1 的专长，供 Last Order 分派任务时参考。'],
  [/^Choose a model for Sister (\S+)$/, '为 Sister $1 选择模型'],
  [/^Choose Sister (\S+)'s default thinking level$/, '选择 Sister $1 的默认思考等级'],
  [/^Create Sister (\S+)\?$/, '确认创建 Sister $1？'],
]

export function zh(text: string | null | undefined): string {
  if (!text) return ''
  const exact = EXACT[text]
  if (exact) return exact
  for (const [pattern, replacement] of RULES) {
    if (pattern.test(text)) return text.replace(pattern, replacement)
  }
  return text
}

// ask_user option descriptions for the /research picker (labels stay English: they
// are parsed back by the engine).
const OPTION_DESCRIPTIONS: Record<string, string> = {
  'Quick pass: branches go at most 2 levels deep.': '快速模式：分支最多展开 2 层。',
  'Standard deep research: branches go at most 5 levels deep.': '标准深度研究：分支最多展开 5 层。',
  'Exhaustive: branches go at most 10 levels deep. Slow and costly.': '穷尽模式：分支最多 10 层。缓慢且昂贵。',
  'Default: up to 4 LO nodes at once; independent of Sister cards per LO.':
    '默认：最多 4 个 Last Order 节点同时运行；与每节点 Sister 卡数无关。',
  'One LO node at a time; lowest concurrent resource use.': '一次只运行一个 Last Order 节点；并发资源占用最低。',
  'Up to 8 LO nodes at once; more simultaneous sessions and requests.':
    '最多 8 个节点同时运行；更多并发会话与请求。',
  'Default: up to 4 active Sister cards per LO; global admission limits still apply.':
    '默认：每个 LO 最多 4 张活跃卡片；全局准入限制仍然生效。',
  'One active Sister card per LO at a time.': '每个 LO 同时只有一张活跃卡片。',
  'Up to 8 active Sister cards per LO, including multiple sessions of the same Sister.':
    '每个 LO 最多 8 张活跃卡片（同一 Sister 可开多个会话）。',
  'Default: up to two more rounds of cards after the first, per node.':
    '默认：每个节点首轮之后最多再追加两轮卡片。',
  'None: every node concludes from its first cards.': '不追加：每个节点用首轮卡片直接得出结论。',
  'Up to four more rounds per node; thorough and slow, with more plans to review if approval is required.':
    '每个节点最多追加四轮；更彻底也更慢，需要审批时计划评审也更多。',
  'Default: a node may rework its conclusion twice; each version is reviewed again.':
    '默认：节点可以把结论重写两次；每个版本都会再被评审。',
  'None: every issue is answered by rebuttal, concession, another node, or left open.':
    '不修订：所有异议通过反驳/承认/交给其他节点处理，或保持开放。',
  'Up to four reworks per node; thorough and slow.': '每个节点最多重写四次；更彻底也更慢。',
  'Default: up to 30 nodes in the research graph, the root included.':
    '默认：研究图最多 30 个节点（含根节点）。',
  'A small graph: a few alternatives explored in depth.': '小图谱：少量替代路径，各自深入。',
  'A large graph for questions with many genuine alternatives; slow and costly.':
    '大图谱：适合有许多真正替代答案的问题；缓慢且昂贵。',
  'Each plan and each reconciliation of the graph waits for your go-ahead before execution.':
    '每份计划与每次图谱重排都等待你放行后才执行。',
  'Accepted plans proceed without an extra approval wait; genuine clarification and a reframed question still need your input.':
    '通过的计划直接执行，不再额外等待；真正的澄清与改写问题的计划仍会询问你。',
  'Default: the global setting every other session uses.': '默认：使用所有会话共用的全局设置。',
  'Compact at half the window: smaller requests, earlier summaries.': '到一半窗口就压缩：请求更小、摘要更早。',
  'Compact late: more of the conversation stays verbatim; larger, costlier requests.':
    '较晚压缩：更多对话保持原文；请求更大、成本更高。',
}

export function zhOptionDescription(text: string | null | undefined): string | null {
  if (!text) return text ?? null
  return OPTION_DESCRIPTIONS[text] ?? text
}
