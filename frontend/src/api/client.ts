import axios from 'axios'
import type { TreeData, TreeNode } from '../types'

const api = axios.create({ baseURL: import.meta.env.VITE_API_URL ?? '/api' })

export async function createTree(): Promise<{ tree_id: string; root_node_id: string }> {
  const res = await api.post('/tree/create')
  return res.data
}

export async function getTree(treeId: string): Promise<TreeData> {
  const res = await api.get(`/tree/${treeId}`)
  return res.data
}

export async function sendMessage(
  treeId: string,
  nodeId: string,
  content: string
): Promise<{ node: TreeNode }> {
  const res = await api.post(`/node/${nodeId}/message`, { tree_id: treeId, content })
  return res.data
}

export async function branchNode(
  treeId: string,
  nodeId: string,
  injectedContext?: string
): Promise<{ node: TreeNode }> {
  const res = await api.post(`/node/${nodeId}/branch`, {
    tree_id: treeId,
    injected_context: injectedContext ?? null,
  })
  return res.data
}
