import { memo } from 'react'
import ReactMarkdown from 'react-markdown'

const roleStyle: Record<string, React.CSSProperties> = {
  user: { background: '#1e293b', borderLeft: '3px solid #10b981' },
  assistant: { background: '#172033', borderLeft: '3px solid #6366f1' },
  injected: { background: '#1c1a0f', borderLeft: '3px solid #f59e0b' },
}

interface MessageBubbleProps {
  role: string
  content: string
  isInjected?: boolean
  // The pending-user bubble in NodeSidebar has never rendered markdown (it
  // shows the raw text the user just typed) — preserved here rather than
  // changed, since that's a pre-existing behavior this extraction doesn't
  // touch. Every other bubble renders markdown, which stays the default.
  renderMarkdown?: boolean
}

// Wrapped in memo so the typewriter's per-frame re-render (see useTypewriter)
// doesn't re-parse markdown for every historical message on every frame —
// only the one bubble whose props actually changed re-renders.
function MessageBubble({ role, content, isInjected, renderMarkdown = true }: MessageBubbleProps) {
  const style = isInjected ? roleStyle.injected : roleStyle[role] ?? roleStyle.user
  return (
    <div
      style={{
        ...style,
        borderRadius: 8,
        padding: '10px 14px',
        fontSize: 14,
        lineHeight: 1.6,
        color: '#cbd5e1',
      }}
    >
      <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>
        {isInjected ? '⚡ injected context' : role}
      </div>
      <div className="markdown-body">
        {renderMarkdown ? <ReactMarkdown>{content}</ReactMarkdown> : content}
      </div>
    </div>
  )
}

export default memo(MessageBubble)
