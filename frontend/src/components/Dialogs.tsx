import { useState } from 'react'
import { useStore } from '../state'
import { zh, zhOptionDescription } from '../i18n'

// Browser dialogs for misaka's ExtensionUIContext — the seam that turns the
// /research picker, ask-user questions and confirmations into web forms.
// Engine-provided titles/placeholders/descriptions pass through the zh() bridge;
// labels and question texts are protocol values and stay verbatim.

export function Dialogs() {
  const dialogs = useStore((s) => s.dialogs)
  const answer = useStore((s) => s.answerDialog)
  const active = dialogs[0]
  if (!active) return null
  return <DialogShell key={active.dialogId} dialog={active} onAnswer={(v) => answer(active.dialogId, v)} />
}

function DialogShell({ dialog, onAnswer }: { dialog: any; onAnswer: (value: unknown) => void }) {
  switch (dialog.kind) {
    case 'select':
      return <SelectDialog dialog={dialog} onAnswer={onAnswer} />
    case 'confirm':
      return <ConfirmDialog dialog={dialog} onAnswer={onAnswer} />
    case 'input':
    case 'editor':
      return <InputDialog dialog={dialog} onAnswer={onAnswer} />
    case 'ask_user':
      return <AskUserDialog dialog={dialog} onAnswer={onAnswer} />
    default:
      return null
  }
}

function SelectDialog({ dialog, onAnswer }: { dialog: any; onAnswer: (v: unknown) => void }) {
  return (
    <div className="dialog-overlay">
      <div className="dialog">
        <h3>{zh(dialog.title)}</h3>
        {(dialog.options ?? []).map((opt: string) => (
          <button key={opt} className="opt" onClick={() => onAnswer(opt)}>{opt}</button>
        ))}
        <div className="dialog-actions">
          <button onClick={() => onAnswer(null)}>取消</button>
        </div>
      </div>
    </div>
  )
}

function ConfirmDialog({ dialog, onAnswer }: { dialog: any; onAnswer: (v: unknown) => void }) {
  return (
    <div className="dialog-overlay">
      <div className="dialog">
        <h3>{zh(dialog.title)}</h3>
        <div style={{ whiteSpace: 'pre-wrap' }}>{dialog.message}</div>
        <div className="dialog-actions">
          <button onClick={() => onAnswer(false)}>否</button>
          <button className="primary" onClick={() => onAnswer(true)}>是</button>
        </div>
      </div>
    </div>
  )
}

function InputDialog({ dialog, onAnswer }: { dialog: any; onAnswer: (v: unknown) => void }) {
  const [value, setValue] = useState<string>(dialog.prefill ?? '')
  return (
    <div className="dialog-overlay">
      <div className="dialog">
        <h3>{zh(dialog.title)}</h3>
        <textarea
          rows={dialog.kind === 'editor' ? 8 : 2}
          style={{ width: '100%' }}
          placeholder={zh(dialog.placeholder ?? '')}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          autoFocus
        />
        <div className="dialog-actions">
          <button onClick={() => onAnswer(null)}>取消</button>
          <button className="primary" onClick={() => onAnswer(value)}>确定</button>
        </div>
      </div>
    </div>
  )
}

// The /research picker and the ask-user tool: per-question single/multi select
// with descriptions and a free-form "Other". The answer shape mirrors the TUI's
// AskUserQuestionComponent._finish: {action, answers: {questionKey: label}}.
function AskUserDialog({ dialog, onAnswer }: { dialog: any; onAnswer: (v: unknown) => void }) {
  const questions: any[] = dialog.questions ?? []
  const [index, setIndex] = useState(0)
  const [single, setSingle] = useState<Record<string, string>>({})
  const [multi, setMulti] = useState<Record<string, string[]>>({})
  const [other, setOther] = useState<Record<string, string>>({})

  if (questions.length === 0) {
    onAnswer({ action: 'cancel', answers: {} })
    return null
  }
  const question = questions[index]
  const key: string = question.question
  const isMulti = !!question.multiSelect
  const selectedSingle = single[key]
  const selectedMulti = multi[key] ?? []
  const otherValue = other[key] ?? ''

  function pick(label: string) {
    if (isMulti) {
      setMulti((m) => ({ ...m, [key]: selectedMulti.includes(label)
        ? selectedMulti.filter((l) => l !== label) : [...selectedMulti, label] }))
    } else {
      setSingle((s) => ({ ...s, [key]: label }))
      // "Other" stays on the question so the free-text field can be typed into;
      // advancing happens on Enter in that field or via the next button.
      if (label !== '__other__') setIndex((i) => i + 1)
    }
  }

  function answerValue(q: any): string {
    const qKey = q.question
    if (q.multiSelect) {
      const values = [...(multi[qKey] ?? [])]
      const extra = (other[qKey] ?? '').trim()
      if (extra) values.push(extra)
      return values.join(', ')
    }
    const chosen = single[qKey]
    if (chosen === '__other__') return (other[qKey] ?? '').trim()
    return chosen ?? ''
  }

  function finish(action = 'submit') {
    const answers: Record<string, string> = {}
    for (const q of questions) {
      const value = answerValue(q)
      if (value) answers[q.question] = value
    }
    onAnswer({ action, answers })
  }

  const canFinish = index >= questions.length
  const hasAnswer = isMulti
    ? (selectedMulti.length > 0 || otherValue.trim() !== '')
    : (selectedSingle !== undefined || otherValue.trim() !== '')

  if (canFinish) {
    return (
      <div className="dialog-overlay">
        <div className="dialog">
          <h3>答案确认</h3>
          {questions.map((q) => (
            <div key={q.question} style={{ margin: '6px 0' }}>
              <div style={{ color: 'var(--fg-dim)', fontSize: 12 }}>{zh(q.header) || q.question}</div>
              <div>{answerValue(q) || '—'}</div>
            </div>
          ))}
          <div className="dialog-actions">
            <button onClick={() => onAnswer({ action: 'cancel', answers: {} })}>取消</button>
            <button onClick={() => setIndex(0)}>修改</button>
            <button className="primary" onClick={() => finish()}>提交</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="dialog-overlay">
      <div className="dialog">
        <h3>{zh(question.header) || `第 ${index + 1} 题 / 共 ${questions.length} 题`}</h3>
        <div style={{ margin: '4px 0 12px 0' }}>{question.question}</div>
        {(question.options ?? []).map((opt: any) => (
          <button key={opt.label}
                  className={`opt ${(!isMulti && selectedSingle === opt.label) || (isMulti && selectedMulti.includes(opt.label)) ? 'selected' : ''}`}
                  onClick={() => pick(opt.label)}>
            {opt.label}
            {opt.description && <span className="desc">{zhOptionDescription(opt.description)}</span>}
            {opt.preview && <span className="desc" style={{ fontFamily: 'var(--mono)', whiteSpace: 'pre-wrap' }}>{opt.preview}</span>}
          </button>
        ))}
        {!isMulti && (
          <button className="opt" onClick={() => pick('__other__')}>其他（自行输入）</button>
        )}
        {(!isMulti && selectedSingle === '__other__') || isMulti || hasAnswer ? (
          <input type="text" style={{ width: '100%', marginTop: 6 }}
                 placeholder="自己填写…"
                 value={otherValue}
                 onChange={(e) => setOther((o) => ({ ...o, [key]: e.target.value }))}
                 onKeyDown={(e) => {
                   if (e.key === 'Enter' && otherValue.trim()) {
                     if (isMulti) { e.preventDefault() } else { setSingle((s) => ({ ...s, [key]: '__other__' })); setIndex((i) => i + 1) }
                   }
                 }}
                 autoFocus={!isMulti && selectedSingle === '__other__'}
          />
        ) : null}
        <div className="dialog-actions">
          <button onClick={() => onAnswer({ action: 'cancel', answers: {} })}>取消</button>
          {index > 0 && <button onClick={() => setIndex((i) => i - 1)}>上一题</button>}
          {(isMulti || selectedSingle === '__other__') && (
            <button className="primary"
                    disabled={isMulti ? !hasAnswer : !otherValue.trim()}
                    onClick={() => setIndex((i) => i + 1)}>下一题</button>
          )}
        </div>
      </div>
    </div>
  )
}
