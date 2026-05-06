export interface Message {
  role: 'user' | 'assistant'
  content: string
}

export interface TreeNode {
  id: string
  parent_id: string | null
  children: string[]
  messages: Message[]
  injected_context: string | null
  cumulative_summary: string | null
  local_summary: string | null
  metadata: Record<string, string>
  preview: string
  last_role: string
}

export interface TreeData {
  tree_id: string
  root_id: string
  nodes: Record<string, TreeNode>
  edges: Array<{ source: string; target: string }>
}
