import { useState, useRef, useEffect } from 'react'

interface ChatInputProps {
  onSend: (content: string) => void
  disabled?: boolean
  placeholder?: string
}

export default function ChatInput({ onSend, disabled, placeholder }: ChatInputProps) {
  const [text, setText] = useState('')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, 160) + 'px'
    }
  }, [text])

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  function submit() {
    const trimmed = text.trim()
    if (!trimmed || disabled) return
    onSend(trimmed)
    setText('')
  }

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={handleKeyDown}
        disabled={disabled}
        placeholder={placeholder ?? 'Message… (Enter to send, Shift+Enter for newline)'}
        rows={1}
        style={{
          flex: 1,
          resize: 'none',
          background: '#0f1117',
          border: '1px solid #334155',
          borderRadius: 8,
          color: '#e2e8f0',
          fontSize: 14,
          padding: '10px 12px',
          outline: 'none',
          fontFamily: 'inherit',
          lineHeight: 1.5,
        }}
      />
      <button
        onClick={submit}
        disabled={disabled || !text.trim()}
        style={{
          background: disabled || !text.trim() ? '#334155' : '#6366f1',
          border: 'none',
          borderRadius: 8,
          color: '#fff',
          cursor: disabled || !text.trim() ? 'not-allowed' : 'pointer',
          fontSize: 14,
          fontWeight: 600,
          padding: '10px 18px',
          transition: 'background 0.15s',
          whiteSpace: 'nowrap',
        }}
      >
        Send
      </button>
    </div>
  )
}
