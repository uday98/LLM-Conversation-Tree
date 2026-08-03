import { useState, useEffect } from 'react'

// Reveals fullText at a fixed pace and calls onDone once, when the reveal
// reaches the end. Timestamp-based rather than setInterval, so a long reply
// doesn't drift off pace.
export function useTypewriter(fullText: string | null, msPerChar: number, onDone: () => void): string {
  const [revealed, setRevealed] = useState('')
  useEffect(() => {
    if (fullText === null) {
      setRevealed('')
      return
    }
    let raf: number
    const start = performance.now()
    const tick = (now: number) => {
      const count = Math.min(fullText.length, Math.floor((now - start) / msPerChar))
      setRevealed(fullText.slice(0, count))
      if (count < fullText.length) {
        raf = requestAnimationFrame(tick)
      } else {
        onDone()
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullText, msPerChar])
  return revealed
}
