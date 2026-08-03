import type { CSSProperties } from 'react'

// Shared small-outlined-button look used by the sidebar's action buttons
// (Branch/Inject) and the inject panel's own submit/cancel buttons.
export function actionBtn(color: string, disabled = false): CSSProperties {
  return {
    background: 'transparent',
    border: `1px solid ${disabled ? '#334155' : color}`,
    borderRadius: 6,
    color: disabled ? '#475569' : color,
    cursor: disabled ? 'not-allowed' : 'pointer',
    fontSize: 12,
    fontWeight: 600,
    padding: '5px 10px',
    transition: 'background 0.15s, color 0.15s, border-color 0.15s',
  }
}
