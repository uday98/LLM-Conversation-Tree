import type { TreeData, Message } from '../types'

// Walks parent_id from nodeId to the root and flattens every node's messages
// (plus any injected_context, surfaced as a synthetic user turn) into a single
// chronological list — the linear conversation view for the sidebar.
export function buildPathMessages(treeData: TreeData, nodeId: string): Array<Message & { injected?: string }> {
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

// Walks parent_id from selectedId to the root and returns the set of node ids
// on that path — used to highlight the active branch on the canvas.
export function getAncestorPath(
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
