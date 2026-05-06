import { useCallback, useEffect } from 'react'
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

function layoutGraph(
  rfNodes: RFNode[],
  rfEdges: RFEdge[]
): RFNode[] {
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

interface ConvNodeData extends Record<string, unknown> {
  preview: string
  role: string
  isSelected: boolean
  hasInjected: boolean
  onSelect: (id: string) => void
}

function ConvNode({ id, data }: NodeProps) {
  const d = data as ConvNodeData
  const roleColor = d.role === 'assistant' ? '#6366f1' : d.role === 'system' ? '#f59e0b' : '#10b981'
  const borderColor = d.isSelected ? '#60a5fa' : '#334155'

  return (
    <div
      onClick={() => d.onSelect(id)}
      style={{
        width: NODE_W,
        height: NODE_H,
        border: `2px solid ${borderColor}`,
        borderRadius: 10,
        background: '#1e293b',
        cursor: 'pointer',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '8px 12px',
        boxShadow: d.isSelected ? '0 0 0 3px rgba(96,165,250,0.3)' : 'none',
        transition: 'border-color 0.15s, box-shadow 0.15s',
      }}
    >
      <Handle type="target" position={Position.Top} style={{ background: '#475569' }} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <span
          style={{
            fontSize: 10,
            fontWeight: 700,
            color: roleColor,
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

interface TreeCanvasProps {
  treeData: TreeData
  selectedNodeId: string | null
  onSelectNode: (id: string) => void
}

export default function TreeCanvas({ treeData, selectedNodeId, onSelectNode }: TreeCanvasProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<RFEdge>([])

  const buildGraph = useCallback(() => {
    const rawNodes: RFNode[] = Object.values(treeData.nodes).map((n) => ({
      id: n.id,
      type: 'conv',
      position: { x: 0, y: 0 },
      data: {
        preview: n.preview,
        role: n.last_role,
        isSelected: n.id === selectedNodeId,
        hasInjected: !!n.injected_context,
        onSelect: onSelectNode,
      } satisfies ConvNodeData,
    }))

    const rawEdges: RFEdge[] = treeData.edges.map((e) => ({
      id: `${e.source}-${e.target}`,
      source: e.source,
      target: e.target,
      style: { stroke: '#475569', strokeWidth: 2 },
    }))

    const laid = layoutGraph(rawNodes, rawEdges)
    setNodes(laid)
    setEdges(rawEdges)
  }, [treeData, selectedNodeId, onSelectNode, setNodes, setEdges])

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
          nodeColor="#334155"
        />
      </ReactFlow>
    </div>
  )
}
