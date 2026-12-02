import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/Button'
import type { Script } from '@/types'

interface ScriptEditorProps {
  content: string
  onChange: (content: string) => void
  approvedVoiceEdit: Script['approvedVoiceEdit']
  draftSaved: boolean
  onVoiceEdit: (sample: Script['approvedVoiceEdit']) => void
  highlightRange?: { start: number; end: number } | null
}

export function ScriptEditor({ content, onChange, highlightRange, approvedVoiceEdit, onVoiceEdit, draftSaved }: ScriptEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [original, setOriginal] = useState('')
  const [selection, setSelection] = useState('')
  const [baseline, setBaseline] = useState('')
  const eligible = selection.length >= 2 && selection.length <= 280 &&
    !/身份证|手机号|家庭住址|女朋友|男朋友|伴侣|老婆|老公|孩子|父母|家人|1[3-9]\d{9}/u.test(selection)
  const canConfirm = draftSaved && eligible && original && !baseline.includes(selection) && content.includes(selection)

  // 当外部传入高亮范围时，选中并滚动到对应文本
  useEffect(() => {
    if (!highlightRange || !textareaRef.current) return
    const ta = textareaRef.current
    ta.focus()
    ta.setSelectionRange(highlightRange.start, highlightRange.end)

    // 滚动到选区可见：将光标位置滚动到可视区域
    // 通过临时设置 scrollTop 近似实现
    const lineHeight = 25.2 // 14px * 1.8
    const estimatedLine = Math.floor(highlightRange.start / 40) // 粗略估算每行40字符
    const estimatedScroll = Math.max(0, estimatedLine * lineHeight - 100)
    ta.scrollTop = estimatedScroll
  }, [highlightRange])

  return (
    <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column', background: 'var(--bg-base)' }}>
      {(selection || original || approvedVoiceEdit) && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '4px 16px' }}>
        {!original && eligible && <Button size="sm" onClick={() => { setOriginal(selection); setBaseline(content) }}>用选中原句对照改写</Button>}
        {original && <Button size="sm" disabled={!canConfirm} onClick={() => {
          if (!canConfirm || !window.confirm(`确认这两段均可公开？仅改句用于学习口吻。\n\n原句：${original}\n\n改句：${selection}`)) return
          onVoiceEdit({ original, text: selection, publicSafe: true, approvedAt: new Date().toISOString() })
          setOriginal(''); setBaseline(''); setSelection('')
        }}>确认改句为公开口吻样本</Button>}
        {original && <Button size="sm" onClick={() => { setOriginal(''); setBaseline('') }}>取消对照</Button>}
        {approvedVoiceEdit && <Button size="sm" onClick={() => onVoiceEdit(null)}>撤回本稿口吻样本</Button>}
      </div>}
      <textarea
        ref={textareaRef}
        value={content}
        onChange={e => { setSelection(''); onChange(e.target.value) }}
        onSelect={e => setSelection(e.currentTarget.value.slice(e.currentTarget.selectionStart, e.currentTarget.selectionEnd).trim())}
        spellCheck={false}
        style={{
          flex: 1,
          width: '100%',
          boxSizing: 'border-box',
          resize: 'none',
          border: 'none',
          outline: 'none',
          padding: '24px 40px',
          maxWidth: 720,
          margin: '0 auto',
          display: 'block',
          fontFamily: '"Inter", "PingFang SC", sans-serif',
          fontSize: 14,
          lineHeight: 1.8,
          background: 'var(--bg-base)',
          color: 'var(--text-primary)',
          overflowY: 'auto',
          height: '100%',
        }}
      />
    </div>
  )
}
