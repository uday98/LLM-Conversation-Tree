import { useState } from 'react'
import { actionBtn } from '../lib/buttonStyle'

interface InjectPanelProps {
  // Caller decides what "submit" means end to end (send to backend, close the
  // panel) — this component only owns its own text field.
  onSubmit: (ctx: string) => Promise<void>
  onCancel: () => void
  loading: boolean
}

export default function InjectPanel({ onSubmit, onCancel, loading }: InjectPanelProps) {
  const [text, setText] = useState('')

  async function handleSubmit() {
    const txt = text.trim()
    if (!txt) return
    await onSubmit(txt)
    setText('')
  }

  return (
    <div
      style={{
        padding: '12px 16px',
        borderBottom: '1px solid #1e293b',
        background: '#1c1a0f',
        flexShrink: 0,
      }}
    >
      <div style={{ fontSize: 12, color: '#f59e0b', marginBottom: 8 }}>
        Inject context — creates a new branch
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        placeholder="e.g. You are a helpful pirate. Speak only in pirate dialect."
        style={{
          width: '100%',
          background: '#0f1117',
          border: '1px solid #f59e0b55',
          borderRadius: 6,
          color: '#e2e8f0',
          fontSize: 13,
          padding: '8px 10px',
          outline: 'none',
          fontFamily: 'inherit',
          resize: 'vertical',
        }}
      />
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button onClick={handleSubmit} disabled={loading || !text.trim()} style={actionBtn('#f59e0b')}>
          Inject & Branch
        </button>
        <button onClick={onCancel} style={actionBtn('#475569')}>
          Cancel
        </button>
      </div>
    </div>
  )
}
