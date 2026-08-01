import { useState, useRef, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import type { TreeData, Message } from '../types'
import ChatInput from './ChatInput'

// ~65 chars/sec. Single tunable constant for the typewriter reveal speed.
const TYPEWRITER_MS_PER_CHAR = 15

interface NodeSidebarProps {
  treeData: TreeData
  selectedNodeId: string
  onSendMessage: (content: string) => Promise<void>
  onBranch: () => Promise<void>
  onInjectContext: (ctx: string) => Promise<void>
  loading: boolean
  // The user's own message, shown immediately on submit — independent of treeData,
  // which hasn't been refreshed yet at that point.
  pendingUserMessage: string | null
  // The assistant's full reply, already received in full from the backend (there is
  // no token streaming) but revealed here at a fixed speed. onRevealComplete fires
  // once, when the reveal reaches the end — App.tsx uses it to refresh treeData and
  // select the new node, so the canvas node cannot appear before the text finishes.
  pendingAssistantReply: string | null
  onRevealComplete: () => void
}

// Timestamp-based rather than setInterval, so a long reply doesn't drift off pace.
function useTypewriter(fullText: string | null, msPerChar: number, onDone: () => void): string {
  const [revealed, setRevealed] = useState('')
  useEffect(() => {
    if (fullText === null) {
      setRevealed('')
      return
    }
    let raf: number
    const start = performance.now()
    const tick = (now: number) => {
      const count = Math.min(fullText.length, Math.floor((now - start) / msPerChar))
      setRevealed(fullText.slice(0, count))
      if (count < fullText.length) {
        raf = requestAnimationFrame(tick)
      } else {
        onDone()
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullText, msPerChar])
  return revealed
}

function buildPathMessages(treeData: TreeData, nodeId: string): Array<Message & { injected?: string }> {
  const path: string[] = []
  let cur: string | null = nodeId
  while (cur) {
    path.unshift(cur)
    cur = treeData.nodes[cur]?.parent_id ?? null
  }

  const result: Array<Message & { injected?: string }> = []
  for (const id of path) {
    const node = treeData.nodes[id]
    if (!node) continue
    if (node.injected_context) {
      result.push({ role: 'user', content: node.injected_context, injected: 'true' })
    }
    for (const m of node.messages) {
      result.push(m)
    }
  }
  return result
}

const roleStyle: Record<string, React.CSSProperties> = {
  user: { background: '#1e293b', borderLeft: '3px solid #10b981' },
  assistant: { background: '#172033', borderLeft: '3px solid #6366f1' },
  injected: { background: '#1c1a0f', borderLeft: '3px solid #f59e0b' },
}

export default function NodeSidebar({
  treeData,
  selectedNodeId,
  onSendMessage,
  onBranch,
  onInjectContext,
  loading,
  pendingUserMessage,
  pendingAssistantReply,
  onRevealComplete,
}: NodeSidebarProps) {
  const [injectOpen, setInjectOpen] = useState(false)
  const [injectText, setInjectText] = useState('')
  const bottomRef = useRef<HTMLDivElement>(null)

  const revealed = useTypewriter(pendingAssistantReply, TYPEWRITER_MS_PER_CHAR, onRevealComplete)

  const messages = buildPathMessages(treeData, selectedNodeId)
  const node = treeData.nodes[selectedNodeId]

  // The backend rejects branching from an empty node — it would just produce a
  // second placeholder under the first. Disable the buttons so that never happens.
  const isEmpty = !node?.messages?.length

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, pendingUserMessage, revealed])

  async function handleInjectSubmit() {
    const txt = injectText.trim()
    if (!txt) return
    await onInjectContext(txt)
    setInjectText('')
    setInjectOpen(false)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      {/* Header */}
      <div
        style={{
          padding: '14px 16px',
          borderBottom: '1px solid #1e293b',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexShrink: 0,
        }}
      >
        <div>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 2 }}>Selected node</div>
          <div style={{ fontSize: 13, color: '#94a3b8', fontFamily: 'monospace' }}>
            {selectedNodeId.slice(0, 8)}…
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={onBranch}
            disabled={loading || isEmpty}
            style={actionBtn('#10b981', loading || isEmpty)}
            title={isEmpty ? 'Send a message here first' : 'Start a new branch from this node'}
          >
            ⑂ Branch
          </button>
          <button
            onClick={() => setInjectOpen((v) => !v)}
            disabled={loading || isEmpty}
            style={actionBtn('#f59e0b', loading || isEmpty)}
            title={isEmpty ? 'Send a message here first' : 'Inject context and create a new branch'}
          >
            ⚡ Inject
          </button>
        </div>
      </div>

      {/* Inject context panel */}
      {injectOpen && !isEmpty && (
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
            value={injectText}
            onChange={(e) => setInjectText(e.target.value)}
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
            <button onClick={handleInjectSubmit} disabled={loading || !injectText.trim()} style={actionBtn('#f59e0b')}>
              Inject & Branch
            </button>
            <button onClick={() => setInjectOpen(false)} style={actionBtn('#475569')}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Message history */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {messages.length === 0 && (
          <div style={{ color: '#475569', fontSize: 13, textAlign: 'center', marginTop: 40 }}>
            No messages yet. Send one below.
          </div>
        )}
        {messages.map((m, i) => {
          const isInjected = !!(m as { injected?: string }).injected
          const style = isInjected ? roleStyle.injected : roleStyle[m.role] ?? roleStyle.user
          return (
            <div
              key={i}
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
                {isInjected ? '⚡ injected context' : m.role}
              </div>
              <div className="markdown-body"><ReactMarkdown>{m.content}</ReactMarkdown></div>
            </div>
          )
        })}

        {/* Shown immediately on submit, independent of treeData — see App.tsx */}
        {pendingUserMessage && (
          <div style={{ ...roleStyle.user, borderRadius: 8, padding: '10px 14px', fontSize: 14, lineHeight: 1.6, color: '#cbd5e1' }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>
              user
            </div>
            <div className="markdown-body">{pendingUserMessage}</div>
          </div>
        )}

        {/* The reply has already been received in full — this reveals it at a fixed
            pace. onRevealComplete (fired from useTypewriter above) is what triggers
            the actual treeData refresh, so the canvas node appears only once this
            finishes, never before. */}
        {pendingAssistantReply !== null ? (
          <div style={{ ...roleStyle.assistant, borderRadius: 8, padding: '10px 14px', fontSize: 14, lineHeight: 1.6, color: '#cbd5e1' }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 1 }}>
              assistant
            </div>
            <div className="markdown-body"><ReactMarkdown>{revealed}</ReactMarkdown></div>
          </div>
        ) : (
          loading && (
            <div style={{ color: '#6366f1', fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ animation: 'spin 1s linear infinite', display: 'inline-block' }}>◌</span>
              Claude is thinking…
            </div>
          )
        )}
        <div ref={bottomRef} />
      </div>

      {/* Chat input */}
      <div style={{ padding: '12px 16px', borderTop: '1px solid #1e293b', flexShrink: 0 }}>
        <ChatInput onSend={onSendMessage} disabled={loading} />
      </div>

      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        .markdown-body p { margin: 0 0 8px; }
        .markdown-body p:last-child { margin-bottom: 0; }
        .markdown-body ul, .markdown-body ol { margin: 0 0 8px; padding-left: 20px; }
        .markdown-body li { margin-bottom: 2px; }
        .markdown-body a { color: #6366f1; }
        .markdown-body strong { color: #e2e8f0; }
        .markdown-body code {
          background: #0f1117;
          border-radius: 4px;
          padding: 1px 5px;
          font-size: 0.9em;
          font-family: ui-monospace, monospace;
        }
        .markdown-body pre {
          background: #0f1117;
          border-radius: 6px;
          padding: 10px 12px;
          overflow-x: auto;
          margin: 0 0 8px;
        }
        .markdown-body pre code { background: none; padding: 0; }
      `}</style>
    </div>
  )
}

function actionBtn(color: string, disabled = false): React.CSSProperties {
  return {
    background: 'transparent',
    border: `1px solid ${disabled ? '#334155' : color}`,
    borderRadius: 6,
    color: disabled ? '#475569' : color,
    cursor: disabled ? 'not-allowed' : 'pointer',
    fontSize: 12,
    fontWeight: 600,
    padding: '5px 10px',
    transition: 'background 0.15s, color 0.15s, border-color 0.15s',
  }
}
