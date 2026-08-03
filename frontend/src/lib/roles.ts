// Feature 1: role → background color
export const ROLE_BG: Record<string, string> = {
  assistant: '#1e1b4b',   // indigo-950
  user:      '#052e16',   // green-950
  system:    '#1c1400',   // amber-950
  none:      '#1e293b',   // slate-800 (empty/root node)
}

export const ROLE_BORDER: Record<string, string> = {
  assistant: '#6366f1',   // indigo-500
  user:      '#10b981',   // emerald-500
  system:    '#f59e0b',   // amber-500
  none:      '#334155',   // slate-700
}

export function roleBg(role: string, colorOverride?: string): string {
  return colorOverride ?? ROLE_BG[role] ?? ROLE_BG.none
}

export function roleBorder(role: string, isSelected: boolean, isOnPath: boolean, colorOverride?: string): string {
  if (isSelected)  return '#60a5fa'               // bright blue — selected
  if (isOnPath)    return colorOverride ?? ROLE_BORDER[role] ?? ROLE_BORDER.none
  return '#334155'                                 // dimmed border for off-path nodes
}
