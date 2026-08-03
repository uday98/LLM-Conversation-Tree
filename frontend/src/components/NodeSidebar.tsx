import { useState, useRef, useEffect, useMemo } from 'react'
import type { TreeData } from '../types'
import ChatInput from './ChatInput'
import MessageBubble from './MessageBubble'
import InjectPanel from './InjectPanel'
import { useTypewriter } from '../hooks/useTypewriter'
import { buildPathMessages } from '../lib/path'
import { actionBtn } from '../lib/buttonStyle'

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
  const bottomRef = useRef<HTMLDivElement>(null)

  const revealed = useTypewriter(pendingAssistantReply, TYPEWRITER_MS_PER_CHAR, onRevealComplete)

  // Memoized so the typewriter's per-frame state update (see useTypewriter)
  // doesn't rebuild this array — and hand every history bubble a new object
  // identity — 60 times a second while a reply is revealing.
  const messages = useMemo(
    () => buildPathMessages(treeData, selectedNodeId),
    [treeData, selectedNodeId]
  )
  const node = treeData.nodes[selectedNodeId]

  // The backend rejects branching from an empty node — it would just produce a
  // second placeholder under the first. Disable the buttons so that never happens.
  const isEmpty = !node?.messages?.length

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, pendingUserMessage, revealed])

  async function handleInjectSubmit(ctx: string) {
    await onInjectContext(ctx)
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
        <InjectPanel onSubmit={handleInjectSubmit} onCancel={() => setInjectOpen(false)} loading={loading} />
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
          return <MessageBubble key={i} role={m.role} content={m.content} isInjected={isInjected} />
        })}

        {/* Shown immediately on submit, independent of treeData — see App.tsx */}
        {pendingUserMessage && (
          <MessageBubble role="user" content={pendingUserMessage} renderMarkdown={false} />
        )}

        {/* The reply has already been received in full — this reveals it at a fixed
            pace. onRevealComplete (fired from useTypewriter above) is what triggers
            the actual treeData refresh, so the canvas node appears only once this
            finishes, never before. */}
        {pendingAssistantReply !== null ? (
          <MessageBubble role="assistant" content={revealed} />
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
