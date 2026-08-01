import { useState, useCallback, useEffect, useRef } from 'react'
import { ReactFlowProvider } from '@xyflow/react'
import type { TreeData } from './types'
import { createTree, getTree, sendMessage, branchNode } from './api/client'
import TreeCanvas from './components/TreeCanvas'
import NodeSidebar from './components/NodeSidebar'

export default function App() {
  const [treeId, setTreeId] = useState<string | null>(null)
  const [treeData, setTreeData] = useState<TreeData | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Issue 2: when on, the canvas draws each exchange as a separate user and
  // assistant card. Off by default so the default view stays compact.
  const [showUserNodes, setShowUserNodes] = useState(false)
  // Bumped by Auto-arrange. Manual node positions are otherwise preserved across
  // selection, branch and inject, so this is the only way to force a clean layout.
  const [layoutVersion, setLayoutVersion] = useState(0)
  // The user's own message, shown immediately on submit — before treeData reflects it.
  const [pendingUserMessage, setPendingUserMessage] = useState<string | null>(null)
  // The assistant's full reply, already received from the backend but revealed to the
  // user at a fixed pace by NodeSidebar. The node this reply belongs to is held here
  // too, since it isn't selected/shown until the reveal finishes.
  const [pendingAssistantReply, setPendingAssistantReply] = useState<string | null>(null)
  const pendingNodeIdRef = useRef<string | null>(null)

  // ── Init ──────────────────────────────────────────────────────────────────

  useEffect(() => {
    async function init() {
      try {
        const { tree_id, root_node_id } = await createTree()
        setTreeId(tree_id)
        const data = await getTree(tree_id)
        setTreeData(data)
        setSelectedNodeId(root_node_id)
      } catch (e) {
        setError('Could not connect to backend. Make sure the server is running on port 8000.')
      }
    }
    init()
  }, [])

  const refreshTree = useCallback(async (tid: string) => {
    const data = await getTree(tid)
    setTreeData(data)
    return data
  }, [])

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleSendMessage = useCallback(async (content: string) => {
    if (!treeId || !selectedNodeId) return
    setLoading(true)
    setError(null)
    setPendingUserMessage(content)   // shown immediately, independent of treeData
    try {
      const { node } = await sendMessage(treeId, selectedNodeId, content)
      // node.messages is always exactly [user, assistant] here — true for a freshly
      // created child and for a placeholder filled in place (Issue 1), since both
      // start from zero prior messages.
      pendingNodeIdRef.current = node.id
      setPendingAssistantReply(node.messages[node.messages.length - 1].content)
      // loading stays true and refreshTree is deferred to handleRevealComplete below:
      // the canvas node must not appear until the reply finishes typing out.
    } catch (e: any) {
      setError(e?.response?.data?.detail ?? 'Failed to send message')
      setPendingUserMessage(null)
      setLoading(false)
    }
  }, [treeId, selectedNodeId])

  // Fired once by NodeSidebar's typewriter when the reply has finished revealing.
  const handleRevealComplete = useCallback(async () => {
    const nodeId = pendingNodeIdRef.current
    if (treeId && nodeId) {
      await refreshTree(treeId)
      setSelectedNodeId(nodeId)
    }
    setPendingUserMessage(null)
    setPendingAssistantReply(null)
    pendingNodeIdRef.current = null
    setLoading(false)
  }, [treeId, refreshTree])

  const handleBranch = useCallback(async () => {
    if (!treeId || !selectedNodeId) return
    setLoading(true)
    setError(null)
    try {
      const { node } = await branchNode(treeId, selectedNodeId)
      await refreshTree(treeId)
      setSelectedNodeId(node.id)
    } catch (e: any) {
      setError(e?.response?.data?.detail ?? 'Failed to branch')
    } finally {
      setLoading(false)
    }
  }, [treeId, selectedNodeId, refreshTree])

  const handleInjectContext = useCallback(async (ctx: string) => {
    if (!treeId || !selectedNodeId) return
    setLoading(true)
    setError(null)
    try {
      const { node } = await branchNode(treeId, selectedNodeId, ctx)
      await refreshTree(treeId)
      setSelectedNodeId(node.id)
    } catch (e: any) {
      setError(e?.response?.data?.detail ?? 'Failed to inject context')
    } finally {
      setLoading(false)
    }
  }, [treeId, selectedNodeId, refreshTree])

  // ── Render ────────────────────────────────────────────────────────────────

  if (error && !treeData) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <div style={{ textAlign: 'center', color: '#ef4444', maxWidth: 400 }}>
          <div style={{ fontSize: 24, marginBottom: 12 }}>⚠</div>
          <div>{error}</div>
        </div>
      </div>
    )
  }

  if (!treeData) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
        <div style={{ color: '#6366f1', fontSize: 16 }}>Starting conversation tree…</div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', height: '100%', width: '100%' }}>
      {/* Tree canvas — 65% */}
      <div style={{ flex: '0 0 65%', position: 'relative', borderRight: '1px solid #1e293b' }}>
        {/* Header bar */}
        <div
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            zIndex: 10,
            padding: '10px 16px',
            background: 'rgba(15,17,23,0.85)',
            backdropFilter: 'blur(8px)',
            borderBottom: '1px solid #1e293b',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span style={{ fontSize: 16, fontWeight: 700, color: '#e2e8f0' }}>Conversation Tree</span>
          <span style={{ fontSize: 12, color: '#475569' }}>
            {Object.keys(treeData.nodes).length} nodes · {treeData.edges.length} edges
          </span>
          <button
            onClick={() => setShowUserNodes((v) => !v)}
            title="Draw each exchange as a separate user and assistant card"
            style={{
              background: showUserNodes ? '#10b98122' : 'transparent',
              border: `1px solid ${showUserNodes ? '#10b981' : '#334155'}`,
              borderRadius: 6,
              color: showUserNodes ? '#10b981' : '#64748b',
              cursor: 'pointer',
              fontSize: 11,
              fontWeight: 600,
              padding: '4px 9px',
              transition: 'background 0.15s, color 0.15s, border-color 0.15s',
            }}
          >
            {showUserNodes ? '◉' : '○'} User turns
          </button>
          <button
            onClick={() => setLayoutVersion((v) => v + 1)}
            title="Reset the tree to an automatic layout, discarding manual positions"
            style={{
              background: 'transparent',
              border: '1px solid #334155',
              borderRadius: 6,
              color: '#64748b',
              cursor: 'pointer',
              fontSize: 11,
              fontWeight: 600,
              padding: '4px 9px',
              transition: 'background 0.15s, color 0.15s, border-color 0.15s',
            }}
          >
            ⤢ Auto-arrange
          </button>
          {error && (
            <span style={{ marginLeft: 'auto', fontSize: 12, color: '#ef4444' }}>{error}</span>
          )}
        </div>

        <ReactFlowProvider>
          <TreeCanvas
            treeData={treeData}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            showUserNodes={showUserNodes}
            layoutVersion={layoutVersion}
          />
        </ReactFlowProvider>
      </div>

      {/* Sidebar — 35% */}
      <div style={{ flex: '0 0 35%', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {selectedNodeId ? (
          <NodeSidebar
            treeData={treeData}
            selectedNodeId={selectedNodeId}
            onSendMessage={handleSendMessage}
            onBranch={handleBranch}
            onInjectContext={handleInjectContext}
            loading={loading}
            pendingUserMessage={pendingUserMessage}
            pendingAssistantReply={pendingAssistantReply}
            onRevealComplete={handleRevealComplete}
          />
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 1, color: '#475569', fontSize: 14 }}>
            Click a node on the tree to begin
          </div>
        )}
      </div>
    </div>
  )
}
