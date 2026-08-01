import { useCallback, useEffect, useMemo, useRef } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Node as RFNode,
  type Edge as RFEdge,
  type NodeChange,
  Handle,
  Position,
  type NodeProps,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import dagre from 'dagre'
import type { TreeData } from '../types'

const NODE_W = 200
const NODE_H = 70
const NODE_GAP = 40   // vertical gap used when placing a new node below its anchor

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

function layoutGraph(rfNodes: RFNode[], rfEdges: RFEdge[], ranksep = 80): RFNode[] {
  const g = new dagre.graphlib.Graph()
  g.setGraph({ rankdir: 'TB', ranksep, nodesep: 40 })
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
  // Issue 2: the backend node this card belongs to. When user turns are shown a
  // single backend node is drawn as several cards, so the React Flow node id is a
  // synthetic display id — every lookup must go through backendId instead.
  backendId: string
  onSelect: (id: string) => void
}

function ConvNode({ data }: NodeProps) {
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

const nodeTypes = { conv: ConvNode }

// ── Main component ────────────────────────────────────────────────────────────

interface TreeCanvasProps {
  treeData: TreeData
  selectedNodeId: string | null
  onSelectNode: (id: string) => void
  showUserNodes: boolean   // Issue 2: draw one card per message instead of per node
  layoutVersion: number    // bumped by Auto-arrange to force a full dagre re-layout
}

export default function TreeCanvas({
  treeData,
  selectedNodeId,
  onSelectNode,
  showUserNodes,
  layoutVersion,
}: TreeCanvasProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<RFNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<RFEdge>([])

  // Last known position of every DISPLAY node (bare backend id when unsplit,
  // `${id}::m${i}` when split). Dagre has no memory of manual drags, and setNodes
  // replaces the array wholesale, so without this every re-render — including a
  // plain selection change — would snap the user's arrangement back to default.
  // In-memory only: a page reload starts from a fresh dagre layout.
  const positionsRef = useRef<Record<string, { x: number; y: number }>>({})

  // A full dagre re-layout is correct only on a structural reset: the split toggle
  // (every display id changes shape) or an explicit Auto-arrange. Everything else —
  // selection, branch, inject, send — must preserve what the user arranged.
  const prevSplitRef = useRef(showUserNodes)
  const prevLayoutVersionRef = useRef(layoutVersion)
  const hasLaidOutRef = useRef(false)

  // Record drags so a manually moved node keeps its position on the next rebuild
  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      onNodesChange(changes)
      for (const c of changes) {
        if (c.type === 'position' && c.position) {
          positionsRef.current[c.id] = c.position
        }
      }
    },
    [onNodesChange]
  )

  // Feature 2: recompute ancestor set whenever selection changes
  const ancestorPath = useMemo(
    () => getAncestorPath(selectedNodeId, treeData.nodes),
    [selectedNodeId, treeData.nodes]
  )

  const buildGraph = useCallback(() => {
    const hasSelection = selectedNodeId !== null

    // Issue 2: a backend node is split into one card per message when the toggle is
    // on. Nodes with no messages (the root, an unfilled branch placeholder) always
    // render as a single card carrying the backend's own label.
    const isSplit = (n: TreeData['nodes'][string]) =>
      showUserNodes && n.messages.length > 0

    const displayId = (n: TreeData['nodes'][string], i: number) =>
      isSplit(n) ? `${n.id}::m${i}` : n.id

    // Structural edges connect the LAST card of the parent to the FIRST card of the
    // child, so the chain reads parent's reply → child's question.
    const firstDisplayId = (nodeId: string) => {
      const n = treeData.nodes[nodeId]
      return n && isSplit(n) ? `${n.id}::m0` : nodeId
    }
    const lastDisplayId = (nodeId: string) => {
      const n = treeData.nodes[nodeId]
      return n && isSplit(n) ? `${n.id}::m${n.messages.length - 1}` : nodeId
    }

    const edgeStyle = (onPath: boolean, internal: boolean) => ({
      stroke: onPath ? '#60a5fa' : '#334155',
      strokeWidth: onPath ? 3 : 2,
      opacity: hasSelection && !onPath ? 0.2 : 1,
      // Dashed inside a single backend node, solid between nodes
      ...(internal ? { strokeDasharray: '4 4', strokeWidth: onPath ? 2 : 1.5 } : {}),
      transition: 'opacity 0.2s, stroke 0.15s',
    })

    const rawNodes: RFNode[] = []
    const rawEdges: RFEdge[] = []
    // display id → which backend node and message it belongs to, so placement never
    // has to parse an id string apart
    const metaById = new Map<string, { backendId: string; msgIndex: number | null }>()

    for (const n of Object.values(treeData.nodes)) {
      const onPath = ancestorPath.has(n.id)          // Feature 2 — always a backend id
      const common = {
        isSelected: n.id === selectedNodeId,          // both halves light up: one node
        isOnPath: onPath,
        colorOverride: n.metadata?.color_override,    // Feature 1
        backendId: n.id,
        onSelect: onSelectNode,
      }

      if (!isSplit(n)) {
        metaById.set(n.id, { backendId: n.id, msgIndex: null })
        rawNodes.push({
          id: n.id,
          type: 'conv',
          position: { x: 0, y: 0 },
          data: {
            // Full text when there are messages; CSS ellipsis handles the width.
            // Falls back to the backend label for empty nodes ([start], placeholder).
            preview: n.messages.length ? n.messages[n.messages.length - 1].content : n.preview,
            role: n.last_role,
            hasInjected: !!n.injected_context,
            ...common,
          } satisfies ConvNodeData,
        })
        continue
      }

      n.messages.forEach((msg, i) => {
        metaById.set(displayId(n, i), { backendId: n.id, msgIndex: i })
        rawNodes.push({
          id: displayId(n, i),
          type: 'conv',
          position: { x: 0, y: 0 },
          data: {
            preview: msg.content,
            role: msg.role,
            // Injected context precedes the messages, so badge the first card only
            hasInjected: i === 0 && !!n.injected_context,
            ...common,
          } satisfies ConvNodeData,
        })

        if (i > 0) {
          rawEdges.push({
            id: `${displayId(n, i - 1)}-${displayId(n, i)}`,
            source: displayId(n, i - 1),
            target: displayId(n, i),
            style: edgeStyle(onPath, true),
          })
        }
      })
    }

    for (const e of treeData.edges) {
      // Feature 2: on-path test always uses backend ids, never display ids
      const onPath = ancestorPath.has(e.source) && ancestorPath.has(e.target)
      const source = lastDisplayId(e.source)
      const target = firstDisplayId(e.target)
      rawEdges.push({
        id: `${source}-${target}`,
        source,
        target,
        style: edgeStyle(onPath, false),
      })
    }

    // ── Placement ────────────────────────────────────────────────────────────
    // A structural reset means every display id changed shape (the split toggle) or
    // the user explicitly asked for a clean slate (Auto-arrange). Only then is a
    // full dagre pass correct — it is a global re-optimisation and would otherwise
    // discard manual arrangement.
    const structuralReset =
      !hasLaidOutRef.current ||
      prevSplitRef.current !== showUserNodes ||
      prevLayoutVersionRef.current !== layoutVersion
    prevSplitRef.current = showUserNodes
    prevLayoutVersionRef.current = layoutVersion
    hasLaidOutRef.current = true

    if (structuralReset) {
      // Tighter ranks when split, otherwise the extra cards make the tree very tall
      const laid = layoutGraph(rawNodes, rawEdges, showUserNodes ? 50 : 80)
      positionsRef.current = {}
      for (const n of laid) positionsRef.current[n.id] = n.position
      setNodes(laid)
      setEdges(rawEdges)
      return
    }

    // Incremental update: dagre is not consulted at all. Anything already known keeps
    // its exact position; anything new is placed relative to the node it descends
    // from, the way graph editors spawn a node next to the pin it came from. The new
    // node is independent from that point on — this is only its birth position.
    const place = (id: string): { x: number; y: number } => {
      const known = positionsRef.current[id]
      if (known) return known

      const meta = metaById.get(id)
      if (!meta) return { x: 0, y: 0 }

      // A later card in the same node stacks under the previous one
      if (meta.msgIndex !== null && meta.msgIndex > 0) {
        const prev = place(`${meta.backendId}::m${meta.msgIndex - 1}`)
        const pos = { x: prev.x, y: prev.y + NODE_H + NODE_GAP }
        positionsRef.current[id] = pos
        return pos
      }

      // Placeholder filled in place: send_message reuses the same backend id, so a
      // node that was one bare card becomes two split cards without the toggle ever
      // changing. Grow it where it already sits rather than teleporting to the parent.
      if (meta.msgIndex === 0) {
        const bare = positionsRef.current[meta.backendId]
        if (bare) {
          positionsRef.current[id] = bare
          return bare
        }
      }

      const parentId = treeData.nodes[meta.backendId]?.parent_id
      const anchor = parentId ? positionsRef.current[lastDisplayId(parentId)] : undefined
      if (!anchor) {
        const pos = { x: 0, y: 0 }
        positionsRef.current[id] = pos
        return pos
      }

      // Fan siblings out horizontally so a second branch off the same parent does not
      // land exactly on top of the first
      const siblings = parentId ? treeData.nodes[parentId]?.children ?? [] : []
      const placedSiblings = siblings.filter(
        (sid) => sid !== meta.backendId && positionsRef.current[firstDisplayId(sid)] !== undefined
      ).length
      const pos = {
        x: anchor.x + placedSiblings * (NODE_W + NODE_GAP),
        y: anchor.y + NODE_H + NODE_GAP,
      }
      positionsRef.current[id] = pos
      return pos
    }

    setNodes(rawNodes.map((n) => ({ ...n, position: place(n.id) })))
    setEdges(rawEdges)
  }, [
    treeData,
    selectedNodeId,
    ancestorPath,
    onSelectNode,
    showUserNodes,
    layoutVersion,
    setNodes,
    setEdges,
  ])

  useEffect(() => {
    buildGraph()
  }, [buildGraph])

  // Refit only after a structural reset — toggling changes the node count sharply and
  // Auto-arrange repositions everything, so both need a new viewport. Deliberately not
  // keyed on treeData or selection: refitting on those would fight the user's own
  // panning and zooming.
  const { fitView } = useReactFlow()
  useEffect(() => {
    const t = setTimeout(() => fitView({ padding: 0.3, duration: 300 }), 50)
    return () => clearTimeout(t)
  }, [showUserNodes, layoutVersion, fitView])

  return (
    <div style={{ width: '100%', height: '100%' }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={handleNodesChange}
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
