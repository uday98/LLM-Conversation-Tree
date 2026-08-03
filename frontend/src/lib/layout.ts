import dagre from 'dagre'
import type { Node as RFNode, Edge as RFEdge } from '@xyflow/react'

export const NODE_W = 200
export const NODE_H = 70

// One-shot dagre layout: lays out every node fresh, ignoring any existing
// position. Correct only for a full structural reset (first render or an
// explicit re-layout) — see TreeCanvas.tsx for the incremental placement used
// everywhere else, which preserves manual arrangement.
export function layoutGraph(rfNodes: RFNode[], rfEdges: RFEdge[], ranksep = 80): RFNode[] {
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
