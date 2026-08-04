interface HeaderProps {
  nodeCount: number
  edgeCount: number
  showUserNodes: boolean
  onToggleUserNodes: () => void
  onAutoArrange: () => void
  error: string | null
}

export default function Header({
  nodeCount,
  edgeCount,
  showUserNodes,
  onToggleUserNodes,
  onAutoArrange,
  error,
}: HeaderProps) {
  return (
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
        {nodeCount} nodes · {edgeCount} edges
      </span>
      <button
        onClick={onToggleUserNodes}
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
        onClick={onAutoArrange}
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
  )
}
