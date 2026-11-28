import { useStore } from '../state'

// The help dialog: detailed usage for every command that actually works in the
// web backend (engine-side dispatch), plus the web-only controls and a note
// about TUI-only commands. Content mirrors upstream research.py USAGE etc.

interface HelpSection {
  cmd: string
  summary: string
  usage?: string
  items: { syntax: string; desc: string }[]
  notes?: string[]
}

const SECTIONS: HelpSection[] = [
  {
    cmd: '通用输入',
    summary: '输入框的基本规则',
    items: [
      { syntax: '直接文字', desc: '作为消息发给 Last Order（或当前对话的角色）。' },
      { syntax: '/命令', desc: '引擎命令，见下方各条目；输入 / 会弹出自动补全。' },
      { syntax: '!命令', desc: '在工作区目录执行 bash，输出进入对话上下文。' },
      { syntax: '!!命令', desc: '同上，但输出不进入上下文（不占对话记忆）。' },
      { syntax: '排队消息', desc: '她正在工作时输入会排队（followUp），当前轮结束后依次处理；"中断"按钮可打断当前轮。' },
    ],
  },
  {
    cmd: '/research',
    summary: '发起研究运行；查看、停止、恢复、递话、改限额',
    usage: '/research [--depth N] [--parallel N] [--sister-parallel N] [--followups N] [--revisions N] [--max-nodes N] [--diagnostics] QUESTION',
    items: [
      { syntax: '/research QUESTION', desc: '立即发起。默认：深度 3、LO 并发 4、每节点卡数 4、追加轮 2、修订 2、节点 30。' },
      { syntax: '/research 3 QUESTION', desc: '行首的裸数字是深度（如 3）。' },
      { syntax: '/research', desc: '裸命令弹出九问选择器（深度/并发/卡数/追加轮/修订/节点数/计划审批/压缩阈值/输出上限），选完后的下一条消息就是研究问题。' },
      { syntax: '/research status [RUN_ID]', desc: '查看运行进度：状态/阶段/深度波次/全部限额/审批模式/任务与节点数/未处置异议/token 花费。' },
      { syntax: '/research stop [RUN_ID]', desc: '请求停止运行，写出部分报告（final/<run>-partial.md）；之后可 resume 继续。' },
      { syntax: '/research close [RUN_ID]', desc: '把该对话中停止/失败的运行移出（研究规则解除）；之后 /research resume 仍可接续。' },
      { syntax: '/research tell [RUN_ID] [--to NODE_ID] MESSAGE', desc: '给某个节点（默认根节点）的 Last Order 递话，如同在她的窗口里打字；她正在流式输出时是转向（steer），等卡时是新的一轮。' },
      { syntax: '/research limits [RUN_ID] --sister-parallel N …', desc: '修改运行中的限额（同发起参数）。卡数即时生效；LO 并发下一层生效；深度/节点数下次调和生效；追加轮/修订在每个节点的下次决策生效。限额不会低于图谱已有规模。' },
      { syntax: '/research resume [RUN_ID] [ANSWER]', desc: '恢复停止/失败的运行，可附带对澄清问题的回答。已完成的部分不会重跑。' },
      { syntax: '/research start QUESTION', desc: '当问题以特殊词开头（如 tell/start）时，用 start 强制其作为研究问题。' },
    ],
    notes: [
      '计划审批模式（默认开启）：每份计划在对话里等你确认——和 Last Order 用自然语言商量或直接说"开始吧"；跳过某节点、终止整个运行也在对话里说。',
      '每个节点会经历：计划 → Sisters 跑卡 → 结论 → 红队审查 → 回应异议 → 分歧评审 → 决策分叉；最终报告写到 final/ 目录，看板可随时查看。',
      '运行需要至少一个 Sister（名册为空时先 /create 或 misaka create 10032）。',
    ],
  },
  {
    cmd: '/create',
    summary: '创建一个 Sister',
    usage: '/create [ID]',
    items: [
      { syntax: '/create 10034', desc: '带编号直接开始；依次询问：职责描述（供 Last Order 派卡参考）→ 固定模型 → 默认思考等级 → 确认创建。' },
      { syntax: '/create', desc: '不带编号会先弹出编号输入框。' },
    ],
    notes: ['创建后可在 👥 Sister 名册 对话框里随时编辑她的职责、口吻、模型和思考等级。'],
  },
  {
    cmd: '/remove',
    summary: '移除一个 Sister',
    usage: '/remove [ID]',
    items: [
      { syntax: '/remove 10034', desc: '移除她的 profile；历史任务卡、工作区和对话记录都会保留。' },
      { syntax: '/remove', desc: '不带编号会弹出名册选择。' },
    ],
    notes: ['有未完成卡片的 Sister 会被保护，先停掉或重派她的卡。'],
  },
  {
    cmd: '/agents',
    summary: '查看后台运行的子代理',
    items: [
      { syntax: '/agents', desc: '列出后台 agent 及其状态。' },
    ],
  },
  {
    cmd: '/commit',
    summary: '把工作区改动提交到 git',
    usage: '/commit MESSAGE',
    items: [
      { syntax: '/commit 信息', desc: '先展示待提交文件让你确认，再用你自己的 git 身份提交。MISAKA 只在你要求时提交。' },
    ],
  },
  {
    cmd: '/reload-skills',
    summary: '重新加载技能',
    items: [
      { syntax: '/reload-skills', desc: '重新扫描技能目录；之后的新会话使用新技能表。' },
    ],
  },
  {
    cmd: 'Web 独有操作',
    summary: '不通过斜杠命令的面板功能',
    items: [
      { syntax: '＋ 标签页', desc: '打开"发起研究运行"表单——等效于带显式参数的 /research（九项参数 + 计划审批开关）。' },
      { syntax: '运行看板', desc: '停止 / 恢复运行、递话给节点 Last Order、修改并发限额、查看图谱/节点/任务卡/产物。' },
      { syntax: '⚙ 模型与密钥', desc: '切换默认 provider/model、写入或删除 API key；对新会话生效，可一键重开会话。' },
      { syntax: '👥 Sister 名册', desc: '查看并编辑每位 Sister 的职责、人设口吻、固定模型和思考等级。' },
    ],
  },
  {
    cmd: '仅限终端的命令',
    summary: '这些在 Web 输入会被当作普通文字',
    items: [
      { syntax: '/model /thinking /new /name /fork /clone /compact /export /settings /session /tree /clear /quit …',
        desc: '它们是终端 TUI 的内置命令，引擎不处理。改模型请用 ⚙ 模型与密钥；改思考等级请用 👥 Sister 名册（Last Order 的思考等级暂在服务器 settings.json / profile 中调整）。' },
      { syntax: '/sister <编号>', desc: '在 Web 中被禁用——上游会在无终端时直接替换本进程。Sister 直接聊天属二期功能。' },
    ],
  },
]

export function HelpDialog() {
  const open = useStore((s) => s.helpOpen)
  const setOpen = useStore((s) => s.setHelpOpen)
  if (!open) return null

  return (
    <div className="dialog-overlay">
      <div className="dialog" style={{ width: 'min(780px, 94vw)' }}>
        <h3>帮助 · Web 端命令用法</h3>
        <div style={{ color: 'var(--fg-dim)', fontSize: 12, marginBottom: 10 }}>
          只列出在 Web 端真正生效的命令。输入 <code style={{ color: 'var(--accent)' }}>/</code> 时的自动补全也是这份清单。
        </div>
        <div style={{ maxHeight: '46vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {SECTIONS.map((section) => (
            <details key={section.cmd} className="help-section" open={section.cmd === '/research'}>
              <summary>
                <span style={{ color: section.cmd.startsWith('/') ? 'var(--accent)' : 'var(--fg)' }}>{section.cmd}</span>
                <span style={{ color: 'var(--fg-dim)', fontSize: 12, marginLeft: 8 }}>{section.summary}</span>
              </summary>
              <div style={{ padding: '8px 4px 2px 4px' }}>
                {section.usage && (
                  <div className="help-usage">{section.usage}</div>
                )}
                {section.items.map((item) => (
                  <div key={item.syntax} style={{ margin: '7px 0' }}>
                    <code style={{ color: 'var(--teal)', fontSize: 12.5 }}>{item.syntax}</code>
                    <div style={{ color: 'var(--fg-dim)', fontSize: 12.5, marginTop: 2 }}>{item.desc}</div>
                  </div>
                ))}
                {section.notes?.map((note) => (
                  <div key={note} style={{ color: 'var(--fg-faint)', fontSize: 12, marginTop: 6,
                                           borderLeft: '2px solid var(--border)', paddingLeft: 8 }}>
                    {note}
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>
        <div className="dialog-actions">
          <button onClick={() => setOpen(false)}>关闭</button>
        </div>
      </div>
    </div>
  )
}
