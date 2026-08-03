import { Handle, Position, type NodeProps } from '@xyflow/react'
import { NODE_W, NODE_H } from '../lib/layout'
import { ROLE_BORDER, roleBg, roleBorder } from '../lib/roles'

export interface ConvNodeData extends Record<string, unknown> {
  preview: string
  role: string
  isSelected: boolean
  isOnPath: boolean      // Feature 2: true if on root→selected path
  hasInjected: boolean
  colorOverride?: string // Feature 1: optional per-node color override
  // Issue 2: the backend node this card belongs to. When user turns are shown a
  // single backend node is drawn as several cards, so the React Flow node id is a
  // synthetic display id — every lookup must go through backendId instead.
  backendId: string
  onSelect: (id: string) => void
}

export default function ConvNode({ data }: NodeProps) {
  const d = data as ConvNodeData
  const opacity = (!d.isSelected && !d.isOnPath) ? 0.3 : 1  // Feature 2: dim off-path

  return (
    <div
      onClick={() => d.onSelect(d.backendId)}
      title={d.preview}
      style={{
        width: NODE_W,
        height: NODE_H,
        border: `2px solid ${roleBorder(d.role, d.isSelected, d.isOnPath, d.colorOverride)}`,
        borderRadius: 10,
        background: roleBg(d.role, d.colorOverride),          // Feature 1: role color
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '8px 12px',
        opacity,                                               // Feature 2: dim off-path
        boxShadow: d.isSelected ? '0 0 0 3px rgba(96,165,250,0.3)' : 'none',
        transition: 'border-color 0.15s, box-shadow 0.15s, opacity 0.2s',
      }}
    >
      <Handle type="target" position={Position.Top} style={{ background: '#475569' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: ROLE_BORDER[d.role] ?? ROLE_BORDER.none,
            textTransform: 'uppercase',
            letterSpacing: 1,
          }}
        >
          {d.hasInjected ? '⚡ injected' : d.role}
        </span>
      </div>
      <div
        style={{
          fontSize: 12,
          color: '#94a3b8',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {d.preview}
      </div>
      <Handle type="source" position={Position.Bottom} style={{ background: '#475569' }} />
    </div>
  )
}
