import { useCallback, useEffect, useMemo } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  type Node as RFNode,
  type Edge as RFEdge,
  Handle,
  Position,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import dagre from 'dagre'
import type { TreeData } from '../types'

const NODE_W = 200
const NODE_H = 70

// ── Feature 1: role → background color ───────────────────────────────────────
const ROLE_BG: Record<string, string> = {
  assistant: '#1e1b4b',   // indigo-950
  user:      '#052e16',   // green-950
  system:    '#1c1400',   // amber-950
  none:      '#1e293b',   // slate-800 (empty/root node)
}

const ROLE_BORDER: Record<string, string> = {
  assistant: '#6366f1',   // indigo-500
  user:      '#10b981',   // emerald-500
  system:    '#f59e0b',   // amber-500
  none:      '#334155',   // slate-700
}

function roleBg(role: string, colorOverride?: string): string {
  return colorOverride ?? ROLE_BG[role] ?? ROLE_BG.none
}

function roleBorder(role: string, isSelected: boolean, isOnPath: boolean, colorOverride?: string): string {
  if (isSelected)  return '#60a5fa'               // bright blue — selected
  if (isOnPath)    return colorOverride ?? ROLE_BORDER[role] ?? ROLE_BORDER.none
  return '#334155'                                 // dimmed border for off-path nodes
}

// ── Layout ────────────────────────────────────────────────────────────────────

function layoutGraph(rfNodes: RFNode[], rfEdges: RFEdge[]): RFNode[] {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'TB', ranksep: 80, nodesep: 40 })
  g.setDefaultEdgeLabel(() => ({}))
  rfNodes.forEach((n) => g.setNode(n.id, { width: NODE_W, height: NODE_H }))
  rfEdges.forEach((e) => g.setEdge(e.source, e.target))
  dagre.layout(g)
  return rfNodes.map((n) => {
    const { x, y } = g.node(n.id)
    return { ...n, position: { x: x - NODE_W / 2, y: y - NODE_H / 2 } }
  })
}

// ── Feature 2: compute ancestor path ─────────────────────────────────────────

function getAncestorPath(
  selectedId: string | null,
  nodes: TreeData['nodes']
): Set<string> {
  if (!selectedId) return new Set()
  const path = new Set<string>()
  let cur: string | null = selectedId
  while (cur) {
    path.add(cur)
    cur = nodes[cur]?.parent_id ?? null
  }
  return path
}

// ── Custom node component ─────────────────────────────────────────────────────

interface ConvNodeData extends Record<string, unknown> {
  preview: string
  role: string
  isSelected: boolean
  isOnPath: boolean      // Feature 2: true if on root→selected path
  hasInjected: boolean
  colorOverride?: string // Feature 1: optional per-node color override
  onSelect: (id: string) => void
}

function ConvNode({ id, data }: NodeProps) {
  const d = data as ConvNodeData
  const opacity = (!d.isSelected && !d.isOnPath) ? 0.3 : 1  // Feature 2: dim off-path

  return (
    <div
      onClick={() => d.onSelect(id)}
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

const nodeTypes = { conv: ConvNode }

// ── Main component ────────────────────────────────────────────────────────────

interface TreeCanvasProps {
  treeData: TreeData
  selectedNodeId: string | null
  onSelectNode: (id: string) => void
}

export default function TreeCanvas({ treeData, selectedNodeId, onSelectNode }: TreeCanvasProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<RFEdge>([])

  // Feature 2: recompute ancestor set whenever selection changes
  const ancestorPath = useMemo(
    () => getAncestorPath(selectedNodeId, treeData.nodes),
    [selectedNodeId, treeData.nodes]
  )

  const buildGraph = useCallback(() => {
    const rawNodes: RFNode[] = Object.values(treeData.nodes).map((n) => ({
      id: n.id,
      type: 'conv',
      position: { x: 0, y: 0 },
      data: {
        preview: n.preview,
        role: n.last_role,
        isSelected: n.id === selectedNodeId,
        isOnPath: ancestorPath.has(n.id),         // Feature 2
        hasInjected: !!n.injected_context,
        colorOverride: n.metadata?.color_override, // Feature 1
        onSelect: onSelectNode,
      } satisfies ConvNodeData,
    }))

    const hasSelection = selectedNodeId !== null

    const rawEdges: RFEdge[] = treeData.edges.map((e) => {
      // Feature 2: highlight edges that are on the ancestor path, dim others
      const onPath = ancestorPath.has(e.source) && ancestorPath.has(e.target)
      return {
        id: `${e.source}-${e.target}`,
        source: e.source,
        target: e.target,
        style: {
          stroke: onPath ? '#60a5fa' : '#334155',
          strokeWidth: onPath ? 3 : 2,
          opacity: hasSelection && !onPath ? 0.2 : 1,
          transition: 'opacity 0.2s, stroke 0.15s',
        },
      }
    })

    const laid = layoutGraph(rawNodes, rawEdges)
    setNodes(laid)
    setEdges(rawEdges)
  }, [treeData, selectedNodeId, ancestorPath, onSelectNode, setNodes, setEdges])

  useEffect(() => {
    buildGraph()
  }, [buildGraph])

  return (
    <div style={{ width: '100%', height: '100%' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.3 }}
        minZoom={0.2}
        maxZoom={2}
      >
        <Background color="#1e293b" gap={20} />
        <Controls style={{ background: '#1e293b', border: '1px solid #334155' }} />
        <MiniMap
          style={{ background: '#0f1117', border: '1px solid #334155' }}
          nodeColor={(n) => {
            const role = (n.data as ConvNodeData).role
            return ROLE_BG[role] ?? ROLE_BG.none
          }}
        />
      </ReactFlow>
    </div>
  )
}
